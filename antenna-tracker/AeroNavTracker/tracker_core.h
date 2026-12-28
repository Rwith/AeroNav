// AeroNav antenna tracker — the parts that don't touch hardware (also built on a PC for tests):
// MAVLink parsing, NMEA parsing, pointing maths, and the smooth motion follower.
#pragma once
#include <stdint.h>
#include <string.h>
#include <math.h>
#include <stdlib.h>

namespace trk {

static const double DEG = M_PI / 180.0;
inline float wrap180(float a) { while (a > 180.f) a -= 360.f; while (a <= -180.f) a += 360.f; return a; }
inline float wrap360(float a) { while (a >= 360.f) a -= 360.f; while (a < 0.f) a += 360.f; return a; }
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : v > hi ? hi : v; }

// ── Positions ────────────────────────────────────────────────────────────────
struct Plane { double lat = 0, lon = 0; float relAlt = 0, vn = 0, ve = 0, vd = 0; uint32_t rxMs = 0; bool valid = false; };
struct Home  { double lat = 0, lon = 0; uint32_t rxMs = 0; bool valid = false; };

// Bearing (° from north), ground distance (m) and elevation (°) from the tracker to a point.
// Flat-earth maths: accurate to well under 0.1° within tens of km.
struct Look { float bearing, dist, elev; };
inline Look look(double fromLat, double fromLon, double toLat, double toLon, float heightAboveAntenna) {
  const double mN = 111320.0, mE = 111320.0 * cos(fromLat * DEG);
  const double dN = (toLat - fromLat) * mN, dE = (toLon - fromLon) * mE;
  Look l;
  l.dist = (float)sqrt(dN * dN + dE * dE);
  l.bearing = wrap360((float)(atan2(dE, dN) / DEG));
  l.elev = (float)(atan2((double)heightAboveAntenna, fmax(l.dist, 0.5)) / DEG);
  return l;
}

// ── MAVLink (v1 and v2, signed frames accepted) — only what a tracker needs ──
inline uint16_t crcAcc(uint8_t b, uint16_t c) { uint8_t t = b ^ (uint8_t)(c & 0xFF); t ^= (uint8_t)(t << 4);
  return (uint16_t)((c >> 8) ^ ((uint16_t)t << 8) ^ ((uint16_t)t << 3) ^ (t >> 4)); }
struct MavMsg { uint32_t id; uint8_t sys, comp, len; uint8_t p[255]; };
class MavParser {
 public:
  // Returns true when a whole, CRC-checked message is in `out` (payload zero-extended to 255 bytes).
  bool feed(uint8_t b, MavMsg& out) {
    switch (st) {
      case 0: if (b == 0xFE || b == 0xFD) { v2 = b == 0xFD; i = 0; st = 1; } return false;
      case 1: hdr[i++] = b; if (i == (v2 ? 9 : 5)) { len = hdr[0]; got = 0; st = len ? 2 : 3; } return false;
      case 2: pay[got++] = b; if (got == len) { st = 3; ci = 0; } return false;
      case 3: crcb[ci++] = b; if (ci < 2) return false;
        if (v2 && (hdr[1] & 0x01)) { st = 4; si = 0; return false; }      // 13-byte signature follows
        st = 0; return finish(out);
      case 4: if (++si < 13) return false; st = 0; return finish(out);
    }
    st = 0; return false;
  }
  uint32_t bad = 0, good = 0;
 private:
  int st = 0, i = 0, ci = 0, si = 0; bool v2 = false; uint8_t hdr[9], pay[255], crcb[2], len = 0, got = 0;
  static int crcExtra(uint32_t id) { switch (id) { case 0: return 50; case 33: return 104; case 242: return 104; default: return -1; } }
  bool finish(MavMsg& out) {
    uint32_t id = v2 ? (hdr[6] | (hdr[7] << 8) | ((uint32_t)hdr[8] << 16)) : hdr[4];
    int ex = crcExtra(id); if (ex < 0) return false;                     // not one we use
    uint16_t c = 0xFFFF; int hl = v2 ? 9 : 5;
    for (int k = 0; k < hl; k++) c = crcAcc(hdr[k], c);
    for (int k = 0; k < len; k++) c = crcAcc(pay[k], c);
    c = crcAcc((uint8_t)ex, c);
    if ((c & 0xFF) != crcb[0] || (c >> 8) != crcb[1]) { bad++; return false; }
    good++;
    out.id = id; out.len = len; out.sys = v2 ? hdr[4] : hdr[2]; out.comp = v2 ? hdr[5] : hdr[3];
    memset(out.p, 0, sizeof out.p); memcpy(out.p, pay, len);
    return true;
  }
};
// A whole UDP datagram: scan it for frames, re-syncing after anything that isn't one.
template <typename F> inline int parseDatagram(const uint8_t* b, int n, MavMsg& out, F onMsg) {
  int found = 0;
  for (int i = 0; i < n; ) {
    if ((b[i] != 0xFE && b[i] != 0xFD) || i + 1 >= n) { i++; continue; }
    bool v2 = b[i] == 0xFD;
    int total = (v2 ? 12 : 8) + b[i + 1];
    if (v2 && i + 2 < n && (b[i + 2] & 0x01)) total += 13;          // signed
    if (i + total > n) { i++; continue; }
    MavParser p; bool ok = false;
    for (int j = i; j < i + total; j++) ok = p.feed(b[j], out);       // exactly one frame
    if (ok) { onMsg(out); found++; i += total; } else i++;
  }
  return found;
}
inline int32_t rd32(const uint8_t* p) { int32_t v; memcpy(&v, p, 4); return v; }
inline int16_t rd16(const uint8_t* p) { int16_t v; memcpy(&v, p, 2); return v; }
// GLOBAL_POSITION_INT → plane
inline void onGlobalPos(const MavMsg& m, Plane& pl, uint32_t nowMs) {
  pl.lat = rd32(m.p + 4) / 1e7; pl.lon = rd32(m.p + 8) / 1e7; pl.relAlt = rd32(m.p + 16) / 1000.f;
  pl.vn = rd16(m.p + 20) / 100.f; pl.ve = rd16(m.p + 22) / 100.f; pl.vd = rd16(m.p + 24) / 100.f;
  pl.rxMs = nowMs; pl.valid = !(pl.lat == 0 && pl.lon == 0);
}
inline void onHome(const MavMsg& m, Home& h, uint32_t nowMs) {
  h.lat = rd32(m.p + 0) / 1e7; h.lon = rd32(m.p + 4) / 1e7; h.rxMs = nowMs; h.valid = !(h.lat == 0 && h.lon == 0);
}

// ── NMEA (GGA + RMC) ─────────────────────────────────────────────────────────
struct Gps { double lat = 0, lon = 0; int fix = 0, sats = 0; float hdop = 99; uint32_t rxMs = 0, sentences = 0; };
class Nmea {
 public:
  bool feed(char c, Gps& g, uint32_t nowMs) {
    if (c == '$') { n = 0; return false; }
    if (c == '\r' || c == '\n') { if (n < 6) { n = 0; return false; } buf[n] = 0; n = 0; return parse(g, nowMs); }
    if (n < (int)sizeof(buf) - 1) buf[n++] = c; else n = 0;
    return false;
  }
 private:
  char buf[100]; int n = 0;
  static double coord(const char* v, const char* hemi) {
    if (!*v) return 0;
    double x = atof(v); int d = (int)(x / 100); double m = x - d * 100;
    double r = d + m / 60.0; if (*hemi == 'S' || *hemi == 'W') r = -r; return r;
  }
  bool parse(Gps& g, uint32_t nowMs) {
    char* star = strchr(buf, '*'); if (!star) return false;
    uint8_t cs = 0; for (char* p = buf; p < star; p++) cs ^= (uint8_t)*p;
    if (strtol(star + 1, nullptr, 16) != cs) return false;
    *star = 0;
    const char* f[20]; int nf = 0; f[nf++] = buf;
    for (char* p = buf; *p && nf < 20; p++) if (*p == ',') { *p = 0; f[nf++] = p + 1; }
    if (strlen(f[0]) < 5) return false;
    const char* type = f[0] + 2;
    if (!strcmp(type, "GGA") && nf >= 9) {
      g.fix = atoi(f[6]); g.sats = atoi(f[7]); g.hdop = *f[8] ? (float)atof(f[8]) : 99.f;
      if (g.fix > 0) { g.lat = coord(f[2], f[3]); g.lon = coord(f[4], f[5]); g.rxMs = nowMs; }
      g.sentences++; return true;
    }
    if (!strcmp(type, "RMC") && nf >= 7) {
      if (*f[2] == 'A') { g.lat = coord(f[3], f[4]); g.lon = coord(f[5], f[6]); g.rxMs = nowMs; if (!g.fix) g.fix = 1; }
      g.sentences++; return true;
    }
    return false;
  }
};

// ── Smooth motion: follows a moving target with a speed and acceleration limit ─
// (what keeps the tracker gliding instead of jumping when updates arrive)
struct Follower {
  float pos = 0, rate = 0;        // where it's commanding the antenna to be, and how fast that moves
  bool wrap = true;               // pan: 0–360 wraps round; tilt: doesn't
  float lastTarget = NAN, tRate = 0;   // how fast the target itself is moving (smoothed), fed forward so it doesn't lag
  void step(float target, float dt, float maxRate, float accel, float k = 5.0f) {
    if (!isnan(lastTarget) && dt > 0) {
      float d = wrap ? wrap180(target - lastTarget) : target - lastTarget;
      if (fabsf(d) > 30.f) tRate = 0;                       // a jump (first fix, overhead): don't chase its "speed"
      else tRate += (d / dt - tRate) * clampf(dt / 0.2f, 0.f, 1.f);
    }
    lastTarget = target;
    float err = wrap ? wrap180(target - pos) : target - pos;
    // brake in time: never faster than lets it stop at the target
    float stopRate = sqrtf(2.f * accel * fabsf(err));
    float want = clampf(tRate + clampf(k * err, -stopRate, stopRate), -maxRate, maxRate);
    rate += clampf(want - rate, -accel * dt, accel * dt);
    pos += rate * dt;
    if (wrap) pos = wrap360(pos);
  }
  void hold(float dt, float accel) { tRate = 0; lastTarget = NAN; rate += clampf(-rate, -accel * dt, accel * dt); pos += rate * dt; if (wrap) pos = wrap360(pos); }
};

// Continuous-rotation pan servo: commanded angle/rate + measured heading → pulse (µs)
struct PanServo { int mid, dead, maxUs, dir; float usPerDps, kp; };
// The pan servo's moving/resting state. A 360° servo only moves once the pulse is past its dead band,
// so every correction is a small jump: if it corrected every degree of compass wobble it would twitch
// for ever. Instead it rests until the antenna is clearly off (START_DEG) or the target is moving,
// then drives until it's well within STOP_DEG, and eases the pulse in rather than jumping to it.
struct PanCtl {
  bool moving = false; float us = 0, offFor = 0;            // us = offset from the stop pulse, µs; offFor = how long it's been off
  static constexpr float START_DEG = 4.0f, STOP_DEG = 2.0f, START_RATE = 0.8f, STOP_RATE = 0.4f;   // a moving plane keeps it moving
  static constexpr float RAMP_US_PER_S = 900.f;             // how fast the pulse may change (no jolts)
};
inline int panPulse(const PanServo& s, PanCtl& c, float cmdPos, float cmdRate, float heading, float cableErr /* NAN = slip ring */, float dt = 0.02f) {
  float err = isnan(cableErr) ? wrap180(cmdPos - heading) : cableErr;
  if (!c.moving) {
    c.offFor = fabsf(err) > PanCtl::START_DEG ? c.offFor + dt : 0;   // a wobble spike isn't "off": it must stay off 0.25 s
    if (c.offFor > 0.25f || fabsf(cmdRate) > PanCtl::START_RATE) { c.moving = true; c.offFor = 0; }
  }
  else if (fabsf(err) < PanCtl::STOP_DEG && fabsf(cmdRate) < PanCtl::STOP_RATE) c.moving = false;
  float want = 0;
  if (c.moving) {
    float speed = cmdRate + s.kp * err;                      // °/s wanted
    float mag = fabsf(speed) < 0.3f ? 0.f : s.dead + fabsf(speed) * s.usPerDps;
    if (mag > s.maxUs) mag = (float)s.maxUs;
    want = (speed > 0 ? 1 : -1) * mag;
  }
  // ease towards it: from rest, start just past the dead band (so it doesn't sit buzzing inside it)
  if (want == 0) c.us = 0;                                    // stopping: straight to the stop pulse
  else {
    if (c.us == 0 || (c.us > 0) != (want > 0)) c.us = (want > 0 ? 1 : -1) * fminf((float)s.dead, fabsf(want));
    float step = PanCtl::RAMP_US_PER_S * dt;
    c.us += clampf(want - c.us, -step, step);
  }
  return s.mid + (int)lroundf(s.dir * c.us);
}

// Compass wobble: spread (±°) of the heading over the last couple of seconds while the pan is resting
struct Wobble {
  float buf[100]; int n = 0, i = 0;
  void add(float h) { buf[i] = h; i = (i + 1) % 100; if (n < 100) n++; }
  void clear() { n = 0; i = 0; }
  float spread() const {
    if (n < 25) return NAN;
    float s = 0, c = 0; for (int k = 0; k < n; k++) { s += sinf(buf[k] * (float)DEG); c += cosf(buf[k] * (float)DEG); }
    float mean = atan2f(s, c) / (float)DEG, v = 0;
    for (int k = 0; k < n; k++) { float d = wrap180(buf[k] - mean); v += d * d; }
    return sqrtf(v / n);
  }
};

// ── Position pan servo (180° / 270°): the pulse sets the angle, the servo holds it ─────────
// rel = where the plane is, relative to the middle of the pan's travel (°). half = half the travel.
// With "flip" the tilt can go past straight up to 180°, so a plane behind is reached by turning the
// pan the other way and tilting over the top. A few degrees of overlap stop it flipping back and forth.
struct PanPick { float angle; bool flipped; bool reach; };
inline PanPick pickPan(float rel, float half, bool canFlip, bool wasFlipped, float prevAngle) {
  const float H = 4.f;
  float a = wrap180(rel), b = wrap180(rel + 180.f);
  bool flip = canFlip && wasFlipped;
  if (canFlip) {
    if (!flip && fabsf(a) > half + H && fabsf(b) <= half) flip = true;
    else if (flip && fabsf(b) > half + H && fabsf(a) <= half) flip = false;
  }
  float t = flip ? b : a;
  // out of reach, right behind: stay at the end it's at rather than swinging across for every degree
  if (fabsf(t) > 180.f - H && (t > 0) != (prevAngle > 0)) t = prevAngle > 0 ? 180.f : -180.f;
  PanPick p; p.flipped = flip; p.reach = fabsf(t) <= half + H; p.angle = clampf(t, -half, half);
  return p;
}
// Which way the middle of the pan's travel faces, learned from the compass while the pan is still.
// (Compass on the turning part: that's the compass heading minus the pan angle.) Slow, so a moving
// servo or a wobble doesn't drag it, but it follows if the tripod gets bumped.
struct CentreEst {
  float s = 0, c = 1, still = 0; bool ok = false;
  void reset() { ok = false; still = 0; }
  void add(float centreDeg, bool settled, float dt) {
    still = settled ? still + dt : 0;
    if (isnan(centreDeg) || still < 0.6f) return;
    float sn = sinf(centreDeg * (float)DEG), cs = cosf(centreDeg * (float)DEG);
    if (!ok) { s = sn; c = cs; ok = true; return; }
    float a = clampf(dt / 4.f, 0.f, 1.f);
    s += a * (sn - s); c += a * (cs - c);
  }
  float deg() const { return ok ? wrap360(atan2f(s, c) / (float)DEG) : NAN; }
};

// Cable stop: keep the antenna within ±turns of where it started, choosing the target
// copy (±360°) that stays inside the limit. Returns the unwrapped target.
inline float cableTarget(float targetDeg, float unwrappedNow, float turns) {
  float best = unwrappedNow + wrap180(targetDeg - wrap360(unwrappedNow));
  float lim = turns * 360.f;
  while (best > lim) best -= 360.f;
  while (best < -lim) best += 360.f;
  return best;
}

}  // namespace trk
