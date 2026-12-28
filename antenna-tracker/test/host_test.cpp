// PC tests for the tracker's core: MAVLink from AeroNav, NMEA, pointing maths, and a closed-loop
// simulation of the continuous-rotation pan servo with a noisy compass.
#include <cstdio>
#include <vector>
#include <random>
#include "../AeroNavTracker/tracker_core.h"
#include "frames.h"
using namespace trk;
int pass = 0, total = 0;
void check(const char* n, bool ok, const char* d = "") { total++; if (ok) pass++; printf("  %s %s %s\n", ok ? "PASS" : "FAIL", n, d); }

int main() {
  char buf[200];
  puts("▶ MAVLink frames exactly as AeroNav sends them");
  MavParser mp; MavMsg m; Plane pl; Home hm; int got = 0;
  for (unsigned char c : POS_FRAME) if (mp.feed(c, m)) { got++; onGlobalPos(m, pl, 1000); }
  for (unsigned char c : HOME_FRAME) if (mp.feed(c, m)) { got++; onHome(m, hm, 1000); }
  snprintf(buf, sizeof buf, "lat %.7f lon %.7f alt %.1f vn %.2f ve %.2f vd %.2f home %.4f,%.4f", pl.lat, pl.lon, pl.relAlt, pl.vn, pl.ve, pl.vd, hm.lat, hm.lon);
  check("both frames pass the CRC and decode", got == 2 && mp.bad == 0, buf);
  check("position matches (already predicted a few ms ahead)", fabs(pl.relAlt - 123.4) < 0.5 && fabs(pl.lat + 26.6512345) < 6e-6 && pl.valid, buf);
  check("home matches", fabs(hm.lat + 26.65) < 1e-6 && fabs(hm.lon - 153.07) < 1e-6);
  // corrupt one byte → rejected; garbage around frames → still found
  std::vector<unsigned char> v(POS_FRAME, POS_FRAME + sizeof POS_FRAME); v[10] ^= 0x55; int g2 = 0;
  for (auto c : v) if (mp.feed(c, m)) g2++;
  check("a damaged frame is rejected", g2 == 0 && mp.bad == 1);
  std::vector<unsigned char> dg = {1, 2, 0xFE, 3, 0x55};
  dg.insert(dg.end(), POS_FRAME, POS_FRAME + sizeof POS_FRAME); dg.insert(dg.end(), HOME_FRAME, HOME_FRAME + sizeof HOME_FRAME);
  int g3 = parseDatagram(dg.data(), (int)dg.size(), m, [](const MavMsg&) {});
  check("a datagram with junk then two frames: both found", g3 == 2);

  puts("▶ NMEA");
  Nmea nm; Gps gp; const char* s = "$GNGGA,061213.00,2639.0000,S,15304.2000,E,1,09,0.9,12.0,M,40.1,M,,*54\r\n";
  // fix the checksum so the test sentence is valid
  { unsigned cs = 0; const char* p = s + 1; while (*p != '*') cs ^= (unsigned char)*p++; static char t[120]; snprintf(t, sizeof t, "%.*s*%02X\r\n", (int)(p - s), s, cs); s = t; }
  for (const char* p = s; *p; p++) nm.feed(*p, gp, 500);
  snprintf(buf, sizeof buf, "fix %d sats %d lat %.5f lon %.5f", gp.fix, gp.sats, gp.lat, gp.lon);
  check("GGA position and satellites", gp.fix == 1 && gp.sats == 9 && fabs(gp.lat + 26.65) < 1e-5 && fabs(gp.lon - 153.07) < 1e-5, buf);

  puts("▶ pointing maths");
  Look L = look(-26.65, 153.07, -26.65 + 300 / 111320.0, 153.07, 100 - 1.5);
  snprintf(buf, sizeof buf, "brg %.1f dist %.1f elev %.1f", L.bearing, L.dist, L.elev);
  check("300 m north, 100 m up → 0°, 300 m, 18.2°", fabs(L.bearing) < 0.1 && fabs(L.dist - 300) < 0.5 && fabs(L.elev - 18.2) < 0.2, buf);
  double mE = 111320.0 * cos(-26.65 * DEG);
  L = look(-26.65, 153.07, -26.65, 153.07 - 500 / mE, 0);
  snprintf(buf, sizeof buf, "brg %.1f dist %.1f", L.bearing, L.dist);
  check("500 m west → 270°", fabs(L.bearing - 270) < 0.1 && fabs(L.dist - 500) < 0.5, buf);
  snprintf(buf, sizeof buf, "%.0f %.0f %.0f", cableTarget(10, 350, 1), cableTarget(10, 300, 2), cableTarget(350, -350, 1));
  check("cable stop: goes the long way round rather than past the limit", fabs(cableTarget(10, 350, 1) - 10) < 0.01 && fabs(cableTarget(10, 300, 2) - 370) < 0.01 && fabs(cableTarget(350, -350, 1) + 10) < 0.01, buf);

  puts("▶ closed loop: 360° servo + noisy compass, plane circling 150 m out at 20 m/s");
  // the servo as it really behaves: dead band 45 µs, 0.8 µs per °/s, reversed, with lag
  const float trueDead = 45, trueGain = 0.8f; const int trueDir = -1;
  PanServo ps{1500, 45, 350, trueDir, 0.8f, 2.0f};      // what calibration would have measured
  std::mt19937 rng(1); std::normal_distribution<float> noise(0, 0.8f);
  Follower f; f.pos = 0; PanCtl pc;
  float head = 0, speed = 0, sumSq = 0, maxErr = 0, sumDus = 0; int n = 0, lastUs = 1500;
  for (int k = 0; k < 50 * 60; k++) {
    float t = k / 50.f;
    float tgt = wrap360((float)(fmod((t - fmod(t, 0.1f)) * (20.0 / 150.0) / DEG, 360.0)));   // 10 a second, stepwise
    f.step(tgt, 0.02f, 90, 360);
    float meas = wrap360(head + noise(rng));
    int us = panPulse(ps, pc, f.pos, f.rate, meas, NAN);
    // plant
    float off = (us - 1500) * trueDir; float want = fabsf(off) <= trueDead ? 0 : (off > 0 ? 1 : -1) * (fabsf(off) - trueDead) / trueGain;
    speed += (want - speed) * (0.02f / 0.08f); head = wrap360(head + speed * 0.02f);
    if (t > 5) { float tr = (float)fmod(t * (20.0 / 150.0) / DEG, 360.0); float e = fabsf(wrap180(head - tr)); sumSq += e * e; maxErr = fmaxf(maxErr, e); sumDus += abs(us - lastUs); n++; }
    lastUs = us;
  }
  snprintf(buf, sizeof buf, "rms %.2f°  worst %.2f°  avg pulse change %.1f µs/step", sqrt(sumSq / n), maxErr, sumDus / n);
  check("follows a 7.6°/s target within a few degrees", sqrt(sumSq / n) < 3.0 && maxErr < 6, buf);
  check("smooth drive (pulse changes gently)", sumDus / n < 25, buf);

  puts("▶ step: plane suddenly 120° away (e.g. first update)");
  f = Follower(); f.pos = 0; head = 0; speed = 0; pc = PanCtl(); float peak = 0; float settle = -1;
  for (int k = 0; k < 50 * 8; k++) {
    float t = k / 50.f; f.step(120, 0.02f, 90, 360);
    int us = panPulse(ps, pc, f.pos, f.rate, head, NAN);
    float off = (us - 1500) * trueDir; float want = fabsf(off) <= trueDead ? 0 : (off > 0 ? 1 : -1) * (fabsf(off) - trueDead) / trueGain;
    speed += (want - speed) * (0.02f / 0.08f); head = wrap360(head + speed * 0.02f);
    peak = fmaxf(peak, wrap180(head - 0) ); if (settle < 0 && fabsf(wrap180(head - 120)) < 2 && fabsf(speed) < 3) settle = t;
  }
  snprintf(buf, sizeof buf, "overshoot %.1f°, settled in %.1f s", peak - 120, settle);
  check("glides there: under 3° overshoot, settles within 3 s", peak - 120 < 3 && settle > 0 && settle < 3.0, buf);
  puts("▶ sitting still with a noisy compass (±1.5°, the twitching case)");
  {
    std::normal_distribution<float> big(0, 1.5f);
    Follower g; g.pos = 0; PanCtl c; float h = 0, sp = 0; int starts = 0; bool wasMoving = false; float maxDrift = 0; int lastU = 1500, jumps = 0;
    for (int k = 0; k < 50 * 30; k++) {
      g.step(0, 0.02f, 90, 360);
      float meas = wrap360(h + big(rng));
      int us = panPulse(ps, c, g.pos, g.rate, meas, NAN);
      if (c.moving && !wasMoving) starts++;
      wasMoving = c.moving;
      if (abs(us - lastU) > 30 && us != 1500 && lastU != 1500) jumps++;   // big changes while already moving
      lastU = us;
      float off = (us - 1500) * trueDir; float want = fabsf(off) <= trueDead ? 0 : (off > 0 ? 1 : -1) * (fabsf(off) - trueDead) / trueGain;
      sp += (want - sp) * (0.02f / 0.08f); h = wrap360(h + sp * 0.02f); maxDrift = fmaxf(maxDrift, fabsf(wrap180(h)));
    }
    snprintf(buf, sizeof buf, "%d nudges in 30 s, %d pulse jumps, drifted at most %.1f°", starts, jumps, maxDrift);
    check("rests: at most a couple of nudges in 30 s, no jumps", starts <= 2 && jumps == 0 && maxDrift < 5, buf);
  }
  puts("▶ a far-off plane crossing slowly (1°/s) with compass noise: lag behind it");
  {
    std::normal_distribution<float> nz(0, 1.0f);
    Follower g; g.pos = 0; PanCtl c; float h = 0, sp = 0, worst = 0, sum = 0; int cnt = 0;
    for (int k = 0; k < 50 * 40; k++) {
      float t = k / 50.f, tg = (float)fmod(t * 1.0, 360.0), tq = tg - fmodf(tg, 0.1f);
      g.step(tq, 0.02f, 90, 360);
      int us = panPulse(ps, c, g.pos, g.rate, wrap360(h + nz(rng)), NAN);
      float off = (us - 1500) * trueDir; float want = fabsf(off) <= trueDead ? 0 : (off > 0 ? 1 : -1) * (fabsf(off) - trueDead) / trueGain;
      sp += (want - sp) * (0.02f / 0.08f); h = wrap360(h + sp * 0.02f);
      if (t > 5) { float e = fabsf(wrap180(h - tg)); worst = fmaxf(worst, e); sum += e; cnt++; }
    }
    snprintf(buf, sizeof buf, "average %.1f°, worst %.1f° behind", sum / cnt, worst);
    check("keeps up with a slow plane (worst under 5°)", worst < 5, buf);
  }
  puts("▶ before the fix: the old controller on the same noise");
  {
    std::normal_distribution<float> big(0, 1.5f); float h = 0, sp = 0; int rev = 0, lastSign = 0;
    for (int k = 0; k < 50 * 30; k++) {
      float meas = wrap360(h + big(rng)); float err = wrap180(0 - meas), speedw = 2.0f * err;
      int us = (fabsf(speedw) < 0.8f && fabsf(err) < 1.5f) ? 1500 : 1500 + (int)lroundf((speedw > 0 ? 1 : -1) * trueDir * fminf(350.f, 45 + fabsf(speedw) * 0.8f));
      int sg = us > 1500 ? 1 : us < 1500 ? -1 : 0;
      if (sg && lastSign && sg != lastSign) rev++;
      if (sg) lastSign = sg;
      float off = (us - 1500) * trueDir; float want = fabsf(off) <= trueDead ? 0 : (off > 0 ? 1 : -1) * (fabsf(off) - trueDead) / trueGain;
      sp += (want - sp) * (0.02f / 0.08f); h = wrap360(h + sp * 0.02f);
    }
    snprintf(buf, sizeof buf, "old: %d direction flips in 30 s", rev);
    check("(for comparison) the old controller twitched", rev > 50, buf);
  }
  puts("▶ position pan servo (180°)");
  {
    // in front: straight there
    PanPick a = pickPan(40, 90, false, false, 0), b = pickPan(-75, 90, false, false, 0);
    check("plane in front: pan goes to its angle", fabsf(a.angle - 40) < 0.01f && fabsf(b.angle + 75) < 0.01f && a.reach && !a.flipped);
    PanPick c = pickPan(130, 90, false, false, 80);
    check("plane behind, no flip: waits at the nearest end and says it can't reach", fabsf(c.angle - 90) < 0.01f && !c.reach);
    // right behind, wobbling either side of 180°: no swinging end to end
    float prev = 90; int swings = 0; PanPick q {90, false, false};
    for (int k = 0; k < 200; k++) { float r = 180 + 3.5f * sinf(k * 0.3f); q = pickPan(r, 90, false, false, prev); if (fabsf(q.angle - prev) > 90) swings++; prev = q.angle; }
    check("right behind: stays at one end, no swinging", swings == 0);
    // circling all the way round with flip-over: 2 flips a lap, always pointing at it
    bool fl = false; prev = 0; int flips = 0; float worst = 0;
    for (int k = 0; k <= 3600 * 2; k++) {
      float r = k * 0.1f; PanPick p = pickPan(r, 90, true, fl, prev);
      if (p.flipped != fl) flips++;
      fl = p.flipped; prev = p.angle;
      float dir = p.angle + (fl ? 180.f : 0.f);
      worst = fmaxf(worst, fabsf(wrap180(dir - r)));
    }
    snprintf(buf, sizeof buf, "%d flips in 2 laps, worst %.1f° off", flips, worst);
    check("circling with flip-over: points at it all the way round, flips only twice a lap", flips == 4 && worst <= 4.01f, buf);
    // the middle's direction, learned from a noisy compass on the turning part
    std::normal_distribution<float> nz(0, 1.5f); CentreEst ce; float trueCentre = 203; float angle = 0;
    for (int k = 0; k < 50 * 60; k++) {
      if (k % 400 == 0) angle = (float)((k / 400) % 5) * 30 - 60;      // the pan moves every 8 s
      bool settled = k % 400 > 25;                                      // servo has arrived after 0.5 s
      float hdg = wrap360(trueCentre + angle + (settled ? 0 : 20) + nz(rng));
      ce.add(wrap360(hdg - angle), settled, 0.02f);
    }
    snprintf(buf, sizeof buf, "learned %.1f°, true %.0f°", ce.deg(), trueCentre);
    check("learns which way the middle faces (within 1°), ignoring moves", fabsf(wrap180(ce.deg() - trueCentre)) < 1.0f, buf);
  }
  printf("\n%d/%d passed\n", pass, total);
  return pass == total ? 0 : 1;
}
