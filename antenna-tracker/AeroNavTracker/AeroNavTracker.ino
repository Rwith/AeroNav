// ─────────────────────────────────────────────────────────────────────────────
// AeroNav antenna tracker — ESP32-S3
//  • pan servo: 360° continuous-rotation (steered by the compass), or a 180°/270° position servo
//    (the pulse sets the angle; the compass only tells it which way the tracker faces)
//  • tilt servo
//  • compass (QMC5883L / HMC5883L / QMC5883P) and GPS (NMEA, any baud) on the tracker
//  • the plane's position comes from AeroNav over Wi-Fi (MAVLink GLOBAL_POSITION_INT, UDP 14560),
//    10 a second and already smoothed between real updates
//  • moves with a speed and acceleration limit, so it glides rather than jumps
//  • web page at http://tracker.local (or 192.168.4.1 on its own Wi-Fi) for setup, calibration and tests
// Wiring and starting values: config.h.  Needs esp32 Arduino core 3.0 or newer.
// ─────────────────────────────────────────────────────────────────────────────
#include <WiFi.h>
#include <WiFiUdp.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <Wire.h>
#include "config.h"
#include "tracker_core.h"
#include "compass.h"
#include "web_page.h"

using namespace trk;

// ── Settings (kept in flash) ─────────────────────────────────────────────────
struct Settings {
  String ssid, pass;
  float decl = DEF_DECLINATION, mount = 0, mast = DEF_MAST_HEIGHT, cable = DEF_CABLE_TURNS;
  bool mirror = false;
  int pmid = DEF_PAN_MID, pdead = DEF_PAN_DEAD, pmaxus = DEF_PAN_MAX_US, pdir = 1;
  float pgain = DEF_PAN_US_PER_DPS, prate = DEF_PAN_MAX_RATE, pacc = DEF_PAN_ACCEL, pkp = DEF_PAN_KP;
  int t0 = DEF_TILT_US_0, t90 = DEF_TILT_US_90;
  float tmax = DEF_TILT_MAX, trate = DEF_TILT_MAX_RATE, tacc = DEF_TILT_ACCEL, mind = DEF_MIN_DIST;
  float mox = 0, moy = 0, msx = 1, msy = 1; bool magCal = false;
  int ptype = DEF_PAN_TYPE; float ptrav = DEF_PAN_TRAVEL, pusd = DEF_PAN_US_PER_DEG, pface = NAN;   // pface: NAN = learn it from the compass
  bool pbase = false, pflip = false;                           // compass on the base (doesn't turn); tilt may flip over the top
} S;
Preferences prefs;
void loadSettings() {
  prefs.begin("trk", true);
  S.ssid = prefs.getString("ssid", ""); S.pass = prefs.getString("pass", "");
  S.decl = prefs.getFloat("decl", S.decl); S.mount = prefs.getFloat("mount", 0); S.mast = prefs.getFloat("mast", S.mast);
  S.cable = prefs.getFloat("cable", S.cable); S.mirror = prefs.getBool("mirror", false);
  S.pmid = prefs.getInt("pmid", S.pmid); S.pdead = prefs.getInt("pdead", S.pdead); S.pdir = prefs.getInt("pdir", 1);
  S.pgain = prefs.getFloat("pgain", S.pgain); S.prate = prefs.getFloat("prate", S.prate); S.pacc = prefs.getFloat("pacc", S.pacc);
  S.t0 = prefs.getInt("t0", S.t0); S.t90 = prefs.getInt("t90", S.t90); S.tmax = prefs.getFloat("tmax", S.tmax);
  S.trate = prefs.getFloat("trate", S.trate); S.mind = prefs.getFloat("mind", S.mind);
  S.mox = prefs.getFloat("mox", 0); S.moy = prefs.getFloat("moy", 0); S.msx = prefs.getFloat("msx", 1); S.msy = prefs.getFloat("msy", 1);
  S.magCal = prefs.getBool("magcal", false);
  S.ptype = prefs.getInt("ptype", S.ptype); S.ptrav = prefs.getFloat("ptrav", S.ptrav); S.pusd = prefs.getFloat("pusd", S.pusd);
  S.pface = prefs.getFloat("pface", NAN); S.pbase = prefs.getBool("pbase", false); S.pflip = prefs.getBool("pflip", false);
  int ver = prefs.getInt("ver", 1);
  prefs.end();
  if (ver < 2) {                                               // v4: quicker default response
    if (S.pacc <= 180.f) S.pacc = DEF_PAN_ACCEL;
    prefs.begin("trk", false); prefs.putFloat("pacc", S.pacc); prefs.putInt("ver", 2); prefs.end();
  }
}
void saveSettings() {
  prefs.begin("trk", false);
  prefs.putString("ssid", S.ssid); prefs.putString("pass", S.pass);
  prefs.putFloat("decl", S.decl); prefs.putFloat("mount", S.mount); prefs.putFloat("mast", S.mast); prefs.putFloat("cable", S.cable);
  prefs.putBool("mirror", S.mirror); prefs.putInt("pmid", S.pmid); prefs.putInt("pdead", S.pdead); prefs.putInt("pdir", S.pdir);
  prefs.putFloat("pgain", S.pgain); prefs.putFloat("prate", S.prate); prefs.putFloat("pacc", S.pacc);
  prefs.putInt("t0", S.t0); prefs.putInt("t90", S.t90); prefs.putFloat("tmax", S.tmax); prefs.putFloat("trate", S.trate);
  prefs.putFloat("mind", S.mind); prefs.putFloat("mox", S.mox); prefs.putFloat("moy", S.moy);
  prefs.putFloat("msx", S.msx); prefs.putFloat("msy", S.msy); prefs.putBool("magcal", S.magCal);
  prefs.putInt("ptype", S.ptype); prefs.putFloat("ptrav", S.ptrav); prefs.putFloat("pusd", S.pusd); prefs.putFloat("pface", S.pface);
  prefs.putBool("pbase", S.pbase); prefs.putBool("pflip", S.pflip);
  prefs.end();
}

// ── Servos (50 Hz, 14-bit LEDC) ──────────────────────────────────────────────
void servoAttach(int pin) { ledcAttach(pin, 50, 14); }
void servoUs(int pin, int us) { us = constrain(us, 500, 2500); ledcWrite(pin, (uint32_t)us * 16384UL / 20000UL); }
int tiltUs(float deg) { return (int)lroundf(S.t0 + (S.t90 - S.t0) * deg / 90.f); }
int posUs(float ang) { return (int)lroundf(S.pmid + S.pdir * ang * S.pusd); }        // position pan servo
bool flipOK() { int u = tiltUs(180); return S.pflip && u >= 500 && u <= 2500; }     // the tilt servo can reach 180°

// ── State ────────────────────────────────────────────────────────────────────
Compass mag; Nmea nmea; Gps gps; MavParser mav; MavMsg msg;
Plane plane; Home home;
WiFiUDP udp; WebServer web(80);
Follower panF, tiltF;
PanCtl panCtl; Wobble wob; CentreEst cen;
float heading = NAN, headingU = 0, lastHeadWrapped = NAN;     // filtered heading (°), and unwrapped for cable stops
float hs = 0, hc = 1;                                         // low-pass on sin/cos
float magRawX = 0, magRawY = 0;
int panUs = DEF_PAN_MID; float tgtBrg = NAN, tgtElev = 0, tgtDist = NAN;
float pointHdg = NAN, centreHdg = NAN; bool panFlipped = false, panReach = true;   // position servo: where the antenna and the pan's middle face
uint32_t posCount = 0, posCountAt = 0; float posHz = 0;
bool apStarted = false; uint32_t bootMs = 0;

// ── Wi-Fi that stays up ──────────────────────────────────────────────────────
// The ESP32 shares one radio between joining your Wi-Fi and running its own. While it hunts for your
// network it hops channels, which knocks phones off its own Wi-Fi and stops them rejoining. So:
//  • it looks first (a 2 s scan) and only joins once it can see your Wi-Fi, straight on the right channel:
//    every 15 s, or every 45 s while a phone is on its own Wi-Fi so the phone isn't knocked off
//  • its own Wi-Fi comes up whenever yours has been missing for 15 s, on a fixed channel
//  • once yours has worked for a minute and nobody is on its own, its own goes off (one channel, steadier)
//  • the page shows when and why Wi-Fi last dropped, and why the tracker last restarted (brownout = power)
struct WifiState { uint32_t lostAt = 0, tryAt = 0, upAt = 0, dropAt = 0; int dropReason = 0, drops = 0; bool everUp = false, gotIp = false;
  uint32_t scanAt = 0, joinAt = 0; bool scanning = false, scanJoin = false, joining = false; volatile int failReason = 0; } W;
String wifiWhy, wifiSeen = "[]";                               // why it hasn't joined; networks it can see (JSON)
void notice(const char* cls, const String& t);
String jesc(const String& t);
const char* dropWhy(int r);
#define ELRS_BASE "ExpressLRS TX Backpack"                     // update mode; in MAVLink mode it adds a space and 6 characters
const char* resetWhy = "";
void startOwnAp() {
  if (apStarted) return;
  WiFi.mode(S.ssid.length() ? WIFI_AP_STA : WIFI_AP);
  WiFi.softAP(TRK_AP_SSID, TRK_AP_PASS, 6, 0, 4);
  apStarted = true;
}
void stopOwnAp() { if (!apStarted) return; WiFi.softAPdisconnect(true); WiFi.mode(WIFI_STA); apStarted = false; }
void startScan(bool join) {
  if (W.scanning) { W.scanJoin |= join; return; }
  if (join) { W.joining = false; WiFi.disconnect(false, false); }   // it can't scan while it's half-way through joining
  WiFi.scanDelete(); WiFi.scanNetworks(true, false, false, 130);
  W.scanning = true; W.scanJoin = join; W.scanAt = millis();
}
void tryJoin() { W.tryAt = millis(); startScan(true); }
void joinNow(const String& name, int ch, const uint8_t* bssid) {
  W.failReason = 0; W.joining = true; W.joinAt = millis();
  if (bssid) WiFi.begin(name.c_str(), S.pass.c_str(), ch, bssid); else WiFi.begin(name.c_str(), S.pass.c_str());
}
void scanDone(int n) {
  String seen = "["; int best = -1, alt = -1, alts = 0;
  for (int i = 0; i < n; i++) {
    String id = WiFi.SSID(i); if (!id.length()) continue;
    bool dup = false; for (int k = 0; k < i; k++) if (WiFi.SSID(k) == id) dup = true;   // strongest first
    if (id == S.ssid && best < 0) best = i;
    if (S.ssid == ELRS_BASE && !dup && id.startsWith(ELRS_BASE " ")) { alt = i; alts++; }
    if (dup || seen.length() > 1500) continue;
    if (seen.length() > 1) seen += ",";
    seen += String("{\"n\":\"") + jesc(id) + "\",\"r\":" + WiFi.RSSI(i) + "}";
  }
  if (n >= 0) wifiSeen = seen + "]";
  if (!W.scanJoin || !S.ssid.length()) { WiFi.scanDelete(); return; }
  int pick = best >= 0 ? best : alts == 1 ? alt : -1;          // MAVLink-mode name, if only one backpack is about
  if (pick >= 0) {
    String id = WiFi.SSID(pick); uint8_t mac[6]; memcpy(mac, WiFi.BSSID(pick), 6); int ch = WiFi.channel(pick);
    WiFi.scanDelete(); joinNow(id, ch, mac); return;
  }
  WiFi.scanDelete();
  if (n >= 0) {
    wifiWhy = String("Can't see \"") + S.ssid + "\". ";
    if (S.ssid.startsWith(ELRS_BASE)) wifiWhy += alts > 1 ? "There's more than one ExpressLRS backpack here: pick yours from the list." : "The backpack's name changes with its mode: in MAVLink mode it has 6 extra characters. Is it on? Pick it from the list if it's there.";
    else wifiWhy += "Is it on, and 2.4 GHz? Pick it from the list if it's there.";
  }
  if (!apStarted || WiFi.softAPgetStationNum() == 0) joinNow(S.ssid, 0, nullptr);   // it may be hidden: ask for it by name
}
void onWifiEvent(WiFiEvent_t e, WiFiEventInfo_t info) {
  if (e == ARDUINO_EVENT_WIFI_STA_GOT_IP) { W.gotIp = true; }
  else if (e == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
    int r = info.wifi_sta_disconnected.reason;
    if (W.upAt) { W.dropAt = millis(); W.dropReason = r; W.drops++; }
    else if (r != 8) W.failReason = r;                         // 8 = we left on purpose
    W.upAt = 0;
  }
}
void wifiLoop() {
  uint32_t now = millis();
  if (W.scanning) {
    int n = WiFi.scanComplete();
    if (n == WIFI_SCAN_RUNNING && now - W.scanAt < 10000) return;
    W.scanning = false; scanDone(n);
    return;
  }
  if (!S.ssid.length()) { startOwnAp(); return; }                    // no network set: just its own
  bool up = WiFi.status() == WL_CONNECTED;
  if (W.gotIp) {                                                       // (re)joined: restart what listens
    W.gotIp = false; W.upAt = now; W.everUp = true; W.lostAt = 0; W.joining = false; wifiWhy = "";
    udp.stop(); udp.begin(TRK_UDP_PORT);
    MDNS.end(); MDNS.begin(TRK_HOSTNAME); MDNS.addService("http", "tcp", 80);
    if (apStarted) notice("ok", String("Joined ") + WiFi.SSID() + ". Write this down: on that Wi-Fi, this page is http://" + WiFi.localIP().toString());
  }
  if (up) {
    if (apStarted && W.upAt && now - W.upAt > 60000 && WiFi.softAPgetStationNum() == 0) stopOwnAp();
    return;
  }
  if (!W.lostAt) W.lostAt = now;
  if (W.joining && (W.failReason || now - W.joinAt > 15000)) {        // that try is over: say why
    W.joining = false; int r = W.failReason;
    if (r != 200 && r != 201 && r) wifiWhy = String("Found it, but couldn't join: ") + dropWhy(r) + ".";
    else if (!r) wifiWhy = "Found it, but it never gave an address. Restart the backpack or router.";
  }
  if (W.joining) return;
  if (now - W.lostAt > 15000) startOwnAp();
  bool phoneOnOwn = apStarted && WiFi.softAPgetStationNum() > 0;
  if (now - W.tryAt > (phoneOnOwn ? 45000u : 15000u)) tryJoin();
}
String ago(uint32_t t) { uint32_t s = (millis() - t) / 1000; return s < 90 ? String(s) + " s ago" : String(s / 60) + " min ago"; }
const char* dropWhy(int r) {
  switch (r) {
    case 2: case 15: case 204: return "the password looks wrong";
    case 8: return "left on purpose";
    case 200: case 201: return "network not found (out of range or off)";
    case 202: return "the password is wrong";
    case 203: case 5: return "it refused (it may have too many devices on it)";
    case 210: case 211: return "its security type isn't supported";
    case 3: case 4: case 34: case 205: return "signal lost";
    default: return "signal lost or network restarted";
  }
}
String stateText = "Starting"; const char* stateCls = "warn";
// A result worth reading (calibration, tests): shown on its own line for 2 minutes, as the state line changes 50 times a second
String noticeText; const char* noticeCls = "ok"; uint32_t noticeAt = 0;
void notice(const char* cls, const String& t) { noticeText = t; noticeCls = cls; noticeAt = millis(); }

enum Mode { TRACK, CAL_SPIN, CAL_SPEED, CAL_HAND, CAL_STILL, CAL_DIR, TEST_SWEEP, TEST_NORTH, TEST_EAST, TEST_TILT } mode = TRACK;
struct Cal { uint32_t t0 = 0; int phase = 0; float minx, maxx, miny, maxy, turned = 0, lastRaw = NAN; float r[4]; float h0 = 0, hu0 = 0; float ref = NAN; uint32_t refAt = 0; int n = 0, pct = 0; } cal;
uint32_t sweepAt = 0;

// ── Compass → heading of the antenna (° true) ────────────────────────────────
float rawAngle() { return wrap360(atan2f(magRawY, magRawX) / (float)DEG); }
void readCompass(float dt) {
  static uint32_t okAt = 0, tryAt = 0; uint32_t t = millis();
  float x, y, z;
  if (!mag.read(x, y, z)) {                                    // missing or unplugged: don't steer by an old reading, keep looking
    if (t - okAt > 1000) { heading = NAN; if (t - tryAt > 2000) { tryAt = t; mag.begin(); } }
    return;
  }
  okAt = t;
  magRawX = x; magRawY = y;
  float cx = (x - S.mox) * S.msx, cy = (y - S.moy) * S.msy;
  float h = atan2f(cy, cx) / (float)DEG;
  if (S.mirror) h = -h;
  h = wrap360(h + S.mount + S.decl);
  const float a = 0.15f;                                      // smooth the jitter (motor noise); ~0.3 s
  hs += a * (sinf(h * DEG) - hs); hc += a * (cosf(h * DEG) - hc);
  float hf = wrap360(atan2f(hs, hc) / (float)DEG);
  if (!isnan(lastHeadWrapped)) headingU += wrap180(hf - lastHeadWrapped); else headingU = hf;
  lastHeadWrapped = hf; heading = hf;
}

// ── Where the tracker is ─────────────────────────────────────────────────────
bool trackerPos(double& lat, double& lon, const char*& from) {
  uint32_t now = millis();
  if (gps.fix > 0 && gps.sats >= 6 && now - gps.rxMs < 3000) { lat = gps.lat; lon = gps.lon; from = "GPS"; return true; }
  if (home.valid) { lat = home.lat; lon = home.lon; from = "aircraft home"; return true; }
  return false;
}

// ── Messages from AeroNav ────────────────────────────────────────────────────
void pollUdp() {
  static uint8_t buf[600];
  int n;
  while ((n = udp.parsePacket()) > 0) {
    int len = udp.read(buf, sizeof buf);
    parseDatagram(buf, len, msg, [](const MavMsg& m) {
      if (m.id == 33) { onGlobalPos(m, plane, millis()); posCount++; }
      else if (m.id == 242) onHome(m, home, millis());
    });
  }
}

// ── Calibration: spin to find the compass's centre, then measure the pan servo's speed ─
void startCal() {
  cal = Cal(); cal.t0 = millis(); cal.phase = 0; cal.minx = cal.miny = 1e9; cal.maxx = cal.maxy = -1e9; noticeText = "";
  if (isnan(heading)) { notice("bad", "No compass found, so there's nothing to calibrate. Check its wiring (SDA to GPIO 8, SCL to GPIO 9)."); return; }
  if (S.ptype == 1) { panF.pos = 0; panF.rate = 0; tiltF.pos = 0; tiltF.rate = 0; panFlipped = false; }
  mode = S.ptype == 1 ? CAL_HAND : CAL_SPIN;
}
// How much of a full circle the compass readings cover, seen from the middle of them (%). Counting degrees
// turned doesn't work: noise adds up and "completes" a turn that never happened.
static int16_t calX[2250], calY[2250];
int calCoverage() {
  float rx = cal.maxx - cal.minx, ry = cal.maxy - cal.miny;
  if (rx < 120 || ry < 120 || rx > 3 * ry || ry > 3 * rx) return 0;
  float ox = (cal.maxx + cal.minx) / 2, oy = (cal.maxy + cal.miny) / 2; bool hit[36] = {}; int c = 0;
  for (int i = 0; i < cal.n; i++) {
    int k = (int)(wrap360(atan2f((calY[i] - oy) / ry, (calX[i] - ox) / rx) / (float)DEG) / 10.f) % 36;
    if (!hit[k]) { hit[k] = true; c++; }
  }
  return c * 100 / 36;
}
void calDone(const char* cls, const String& t) {
  mode = TRACK; panF.pos = 0; panF.rate = 0; cen.reset(); servoUs(PIN_PAN_SERVO, S.pmid); notice(cls, t);
}
void runCal(uint32_t now) {
  if (S.ptype == 1 && isnan(heading)) { calDone("bad", "Calibration stopped: lost the compass. Check its wiring."); return; }
  if (mode == CAL_HAND) {
    // position servo: it can't spin the compass round itself, so you turn the whole tracker once by hand
    servoUs(PIN_PAN_SERVO, posUs(0)); servoUs(PIN_TILT_SERVO, tiltUs(0));
    cal.minx = fminf(cal.minx, magRawX); cal.maxx = fmaxf(cal.maxx, magRawX);
    cal.miny = fminf(cal.miny, magRawY); cal.maxy = fmaxf(cal.maxy, magRawY);
    if (++cal.phase % 2 == 0 && cal.n < 2250) { calX[cal.n] = (int16_t)magRawX; calY[cal.n] = (int16_t)magRawY; cal.n++; }
    if (cal.phase % 25 == 0) cal.pct = calCoverage();
    stateText = String("Calibrating: turn the whole tracker slowly round once by hand (") + cal.pct + "%)"; stateCls = "warn";
    if (cal.pct >= 94) {
      float rx = cal.maxx - cal.minx, ry = cal.maxy - cal.miny, avg = (rx + ry) / 2;
      S.mox = (cal.maxx + cal.minx) / 2; S.moy = (cal.maxy + cal.miny) / 2;
      S.msx = avg / rx; S.msy = avg / ry; S.magCal = true;
      saveSettings();
      if (S.pbase) { calDone("ok", "Compass calibrated."); return; }
      mode = CAL_STILL; cal.t0 = now; cal.ref = NAN;
    } else if (now - cal.t0 > 90000)
      calDone("bad", "Calibration stopped: the compass didn't see a full turn. Press Calibrate and turn the whole tracker round once, slowly, within a minute and a half.");
    return;
  }
  if (mode == CAL_STILL) {
    // wait until it's been put down and has stopped moving
    servoUs(PIN_PAN_SERVO, posUs(0));
    stateText = "Compass done. Now put the tracker down and leave it still."; stateCls = "warn";
    if (isnan(cal.ref) || fabsf(wrap180(heading - cal.ref)) > 3.f) { cal.ref = heading; cal.refAt = now; }
    if (now - cal.refAt > 3000) { mode = CAL_DIR; cal.phase = 0; cal.t0 = now; }
    else if (now - cal.t0 > 60000) calDone("bad", "Compass calibrated, but the tracker never kept still, so the pan servo wasn't checked. Put it down and calibrate again.");
    return;
  }
  if (mode == CAL_DIR) {
    // move the pan one way, the other, and back again, watching the compass: which way it turns, and how many µs per degree
    float X = fminf(40.f, S.ptrav / 2 - 5.f); int dus = (int)lroundf(X * DEF_PAN_US_PER_DEG * 180.f / S.ptrav);
    servoUs(PIN_PAN_SERVO, S.pmid + (cal.phase == 1 ? -dus : dus));
    stateText = String("Calibrating: checking which way the pan turns (") + (cal.phase + 1) + " of 3). Leave it still."; stateCls = "warn";
    if (now - cal.t0 >= 2500) {
      cal.r[cal.phase++] = heading; cal.t0 = now;
      if (cal.phase == 3) {
        float d1 = wrap180(cal.r[0] - cal.r[1]), d2 = wrap180(cal.r[2] - cal.r[1]), d = (d1 + d2) / 2;
        if (fabsf(d1 - d2) > 10.f) { calDone("bad", "Compass calibrated, but the tracker moved while the pan servo was being checked. Leave it still and calibrate again."); return; }
        if (fabsf(d) < 2 * X * 0.3f) { calDone("bad", "Compass calibrated, but it didn't see the pan turn. If the pan did move, the compass is on the base: tick 'Compass on the base' in Setup. If it didn't, press Test pan servo and check its wiring and power."); return; }
        S.pdir = d > 0 ? 1 : -1; S.pusd = clampf(2.f * dus / fabsf(d), 4.f, 25.f);
        saveSettings();
        calDone("ok", String("Calibrated. Pan servo: ") + String(S.pusd, 1) + " µs per degree" + (S.pdir < 0 ? ", reversed" : "") + ".");
      }
    }
    return;
  }
  if (isnan(heading)) { mode = TRACK; servoUs(PIN_PAN_SERVO, S.pmid); notice("bad", "Calibration stopped: lost the compass. Check its wiring."); return; }
  if (mode == CAL_SPIN) {
    // one turn one way, one turn back (fine with a slip ring or a cable stop of 1 turn)
    int dir = cal.phase == 0 ? 1 : -1;
    servoUs(PIN_PAN_SERVO, S.pmid + dir * 180);
    cal.minx = fminf(cal.minx, magRawX); cal.maxx = fmaxf(cal.maxx, magRawX);
    cal.miny = fminf(cal.miny, magRawY); cal.maxy = fmaxf(cal.maxy, magRawY);
    float ra = rawAngle(); if (isnan(cal.lastRaw)) cal.lastRaw = ra;
    float dr = fabsf(wrap180(ra - cal.lastRaw)); if (dr > 4.f) { cal.turned += dr; cal.lastRaw = ra; }   // in steps, so noise doesn't count as turning
    stateText = String("Calibrating: turning ") + (cal.phase == 0 ? "one way" : "back") + " (" + (int)fminf(100, cal.turned / 3.6f) + "%)";
    stateCls = "warn";
    if (cal.turned >= 370.f || now - cal.t0 > (S.cable > 0 ? 8000u : 25000u)) {   // with a cable stop, never spin long
      if (cal.phase == 0) { cal.phase = 1; cal.turned = 0; cal.t0 = now; return; }
      float rx = cal.maxx - cal.minx, ry = cal.maxy - cal.miny;
      if (rx < 20 || ry < 20) { notice("bad", "Calibration failed: the compass didn't see it turn. Check the pan servo and compass wiring."); mode = TRACK; servoUs(PIN_PAN_SERVO, S.pmid); return; }
      S.mox = (cal.maxx + cal.minx) / 2; S.moy = (cal.maxy + cal.miny) / 2;
      float avg = (rx + ry) / 2; S.msx = avg / rx; S.msy = avg / ry; S.magCal = true;
      mode = CAL_SPEED; cal.phase = 0; cal.t0 = now; servoUs(PIN_PAN_SERVO, S.pmid);
    }
    return;
  }
  if (mode == CAL_SPEED) {
    // four steps of 2.5 s: +150 µs, +300 µs, −150 µs, −300 µs; measure °/s over the last 1.8 s of each
    static const int OFF[4] = { 150, 300, -150, -300 };
    uint32_t el = now - cal.t0;
    servoUs(PIN_PAN_SERVO, S.pmid + OFF[cal.phase]);
    if (el > 700 && cal.h0 == 0 && cal.hu0 == 0) { cal.hu0 = headingU; cal.h0 = 1; }
    stateText = String("Calibrating: measuring pan speed (") + (cal.phase + 1) + " of 4)"; stateCls = "warn";
    if (el >= 2500) {
      cal.r[cal.phase] = (headingU - cal.hu0) / 1.8f;
      cal.phase++; cal.t0 = now; cal.h0 = 0; cal.hu0 = 0;
      if (cal.phase == 4) {
        servoUs(PIN_PAN_SERVO, S.pmid); mode = TRACK;
        float r1 = (cal.r[0] - cal.r[2]) / 2, r2 = (cal.r[1] - cal.r[3]) / 2;   // average both directions
        if (fabsf(r2) < 5 || fabsf(r2) <= fabsf(r1)) { notice("bad", "Calibration: the pan servo turned too little to measure. Compass saved; check the servo."); saveSettings(); return; }
        S.pdir = r2 > 0 ? 1 : -1;                              // positive pulse turns the heading up (clockwise)?
        S.pgain = 150.f / (fabsf(r2) - fabsf(r1));
        S.pdead = constrain((int)lroundf(150 - fabsf(r1) * S.pgain), 0, 250);
        S.pmaxus = DEF_PAN_MAX_US;
        saveSettings();
        notice("ok", String("Calibrated. Pan: ") + String(fabsf(r2), 0) + "°/s at 300 µs, dead band " + S.pdead + " µs.");
        panF.pos = S.cable <= 0 ? heading : headingU; panF.rate = 0;
      }
    }
  }
}

// ── What to point at ─────────────────────────────────────────────────────────
// curBrg: where the antenna points now (used to hold still overhead and for the tilt test)
bool pickTarget(uint32_t now, float curBrg, float& brg, float& elev, float& dist) {
  bool have = false; brg = NAN; elev = 0; dist = NAN;
  if (mode == TEST_NORTH || mode == TEST_EAST || mode == TEST_TILT) {
    brg = mode == TEST_EAST ? 90 : 0; elev = mode == TEST_TILT ? 45 : 5; have = true;
    if (mode == TEST_TILT) brg = curBrg;
    stateText = mode == TEST_NORTH ? "Test: pointing north" : mode == TEST_EAST ? "Test: pointing east" : "Test: tilt 45°"; stateCls = "warn";
  } else {
    double tl, tn; const char* from;
    uint32_t age = now - plane.rxMs;
    if (!plane.valid) { stateText = "Waiting for AeroNav (turn on Settings → Antenna tracker)"; stateCls = "warn"; }
    else if (!trackerPos(tl, tn, from)) { stateText = "Don't know where the tracker is: waiting for a GPS fix or the plane's home"; stateCls = "warn"; }
    else if (age > 3000) { stateText = String("Holding: nothing from AeroNav for ") + (age / 1000) + " s"; stateCls = "warn"; }
    else {
      // a little extrapolation between AeroNav's 10-a-second updates
      float ex = fminf(age / 1000.f, 0.25f);
      double mE = 111320.0 * cos(plane.lat * DEG);
      double pl = plane.lat + plane.vn * ex / 111320.0, pn = plane.lon + plane.ve * ex / mE;
      Look L = look(tl, tn, pl, pn, plane.relAlt - plane.vd * ex - S.mast);
      dist = L.dist; elev = clampf(L.elev, 0, S.tmax); have = true;
      brg = L.dist < S.mind ? (isnan(tgtBrg) ? curBrg : tgtBrg) : L.bearing;   // overhead: hold the pan
      stateText = String("Tracking (tracker position from ") + from + ")"; stateCls = "ok";
    }
  }
  if (have && isnan(brg)) have = false;
  return have;
}

// ── Position pan servo (180°/270°) ───────────────────────────────────────────
// The servo holds whatever angle it's given, so no compass loop: the compass (or a typed direction)
// only says which way the middle of the pan's travel faces.
void controlPosition(float dt, uint32_t now, bool fresh) {
  float half = S.ptrav / 2;
  if (fresh) { panF = Follower(); panF.wrap = false; panF.pos = 0; panFlipped = false; cen.reset(); }
  bool fixed = !isnan(S.pface);
  if (fixed) centreHdg = wrap360(S.pface);
  else {
    if (!isnan(heading) && S.magCal) cen.add(S.pbase ? heading : wrap360(heading - panF.pos), fabsf(panF.rate) < 1.f, dt);
    centreHdg = cen.deg();
  }
  pointHdg = isnan(centreHdg) ? NAN : wrap360(centreHdg + panF.pos + (panFlipped ? 180.f : 0.f));
  if (mode == TEST_SWEEP) {                                    // moves the pan without needing a compass, position or plane
    float X = fminf(40.f, half - 5.f); uint32_t el = now - sweepAt;
    panF.step(el < 2000 ? X : el < 4500 ? -X : 0, dt, S.prate, S.pacc);
    panUs = posUs(panF.pos); servoUs(PIN_PAN_SERVO, panUs);
    stateText = String("Test: moving the pan (pulse ") + panUs + " µs on GPIO " + PIN_PAN_SERVO + ")"; stateCls = "warn";
    if (el > 6000) { mode = TRACK; notice("ok", String("Pan test finished: the pulse went from ") + posUs(-X) + " to " + posUs(X) + " µs. If the servo didn't move, it's the signal wire (GPIO " + PIN_PAN_SERVO + "), its power, or the ground not joined to the ESP32."); }
    return;
  }
  float brg, elev, dist;
  bool have = pickTarget(now, pointHdg, brg, elev, dist);
  tgtBrg = brg; tgtElev = elev; tgtDist = dist;
  if (isnan(centreHdg)) {
    have = false; stateCls = "warn";
    stateText = isnan(heading) ? "No compass found. Check its wiring, or type which way the middle of the pan faces in Setup."
              : !S.magCal ? "Calibrate the compass first (button below), or type which way the middle of the pan faces in Setup."
              : "Finding which way the tracker faces…";
  }
  if (have) {
    PanPick p = pickPan(brg - centreHdg, half, flipOK(), panFlipped, panF.pos);
    panFlipped = p.flipped; panReach = p.reach;
    panF.step(p.angle, dt, S.prate, S.pacc);
    tiltF.step(panFlipped ? 180.f - elev : elev, dt, S.trate, S.tacc);
    if (!p.reach) {
      stateText = String("Plane is behind the tracker, out of the pan's reach. Turn the tracker to face where you fly")
                + (S.pflip && !flipOK() ? String(" (flip-over is on, but the tilt servo can't reach 180° with these tilt pulses)") : String("")) + ".";
      stateCls = "warn";
    }
  } else { panF.hold(dt, S.pacc); tiltF.hold(dt, S.tacc); panReach = true; }
  panF.pos = clampf(panF.pos, -half, half);
  panUs = posUs(panF.pos);
  if (fabsf(panF.rate) < 1.f && !isnan(heading)) wob.add(heading); else wob.clear();
  servoUs(PIN_PAN_SERVO, panUs);
  servoUs(PIN_TILT_SERVO, tiltUs(clampf(tiltF.pos, 0, flipOK() ? 180.f : S.tmax)));
}

// ── The 50 Hz control loop ───────────────────────────────────────────────────
void control(float dt, uint32_t now) {
  readCompass(dt);
  if (mode == CAL_SPIN || mode == CAL_SPEED || mode == CAL_HAND || mode == CAL_STILL || mode == CAL_DIR) { runCal(now); return; }
  static int lastType = -1; bool fresh = S.ptype != lastType; lastType = S.ptype;
  if (S.ptype == 1) { controlPosition(dt, now, fresh); return; }
  if (isnan(heading)) { servoUs(PIN_PAN_SERVO, S.pmid); stateText = "No compass found. Check its wiring (SDA/SCL)."; stateCls = "bad"; return; }

  float brg, elev, dist;
  bool have = pickTarget(now, panF.pos, brg, elev, dist);
  tgtBrg = brg; tgtElev = elev; tgtDist = dist;

  // Glide towards it
  bool slip = S.cable <= 0;
  static bool panInit = false; static bool wasSlip = true; static float cableCentre = 0;
  if (fresh) panInit = false;
  if (!panInit || slip != wasSlip) {                          // start from where it's pointing; the cable is
    panInit = true; wasSlip = slip;                           // taken as untwisted at power-on
    panF = Follower(); panF.wrap = slip; panF.pos = slip ? heading : headingU; panCtl = PanCtl();
    if (!slip) cableCentre = headingU;
  }
  if (have) {
    float target = slip ? brg : cableCentre + cableTarget(wrap360(brg - cableCentre), panF.pos - cableCentre, S.cable);
    panF.step(target, dt, S.prate, S.pacc);
    tiltF.step(elev, dt, S.trate, S.tacc);
  } else { panF.hold(dt, S.pacc); tiltF.hold(dt, S.tacc); }

  PanServo ps { S.pmid, S.pdead, S.pmaxus, S.pdir, S.pgain, S.pkp };
  if (have && S.magCal) panUs = panPulse(ps, panCtl, panF.pos, panF.rate, slip ? heading : headingU, slip ? NAN : panF.pos - headingU, dt);
  else {                                                      // nothing to point at (or not calibrated): rest
    panCtl = PanCtl(); panUs = S.pmid;
    panF.pos = slip ? heading : headingU; panF.rate = 0;      // and don't chase compass wobble
  }
  pointHdg = heading; panFlipped = false; panReach = true;
  if (panUs == S.pmid) wob.add(heading); else wob.clear();
  servoUs(PIN_PAN_SERVO, panUs);
  servoUs(PIN_TILT_SERVO, tiltUs(clampf(tiltF.pos, 0, S.tmax)));
  if (!S.magCal && mode == TRACK) { stateText = "Calibrate the compass first (button below)"; stateCls = "warn"; }
}

// ── Web page ─────────────────────────────────────────────────────────────────
String jesc(const String& t) {                                   // text inside JSON quotes
  String o; for (unsigned i = 0; i < t.length(); i++) { char c = t[i]; if (c == '"' || c == '\\') { o += '\\'; o += c; } else if ((uint8_t)c >= 0x20) o += c; }
  return o;
}
String jnum(float v, int d = 1) { return isnan(v) ? "null" : String(v, d); }
void handleStatus() {
  String gpsTxt = gps.sentences == 0 ? "no data" : gps.fix > 0 ? String(gps.sats) + " sats" : "no fix (" + String(gps.sats) + " sats)";
  String wifiTxt = WiFi.status() == WL_CONNECTED ? WiFi.SSID() + " · " + WiFi.localIP().toString() + " · " + String(WiFi.RSSI()) + " dBm"
    : apStarted ? String("own Wi-Fi ") + TRK_AP_SSID + " · 192.168.4.1" + (S.ssid.length() ? String(W.scanning ? " · looking for " : W.joining ? " · joining " : " · not joined to ") + S.ssid : String(""))
    : "joining " + S.ssid + "…";
  if (apStarted && WiFi.status() == WL_CONNECTED) wifiTxt += String(" + own Wi-Fi");
  String health = String("Up ") + (millis() / 60000) + " min";
  if (*resetWhy) health += String(" · last restart: ") + resetWhy;
  if (W.drops) health += String(" · Wi-Fi dropped ") + W.drops + "×, last " + ago(W.dropAt) + " (" + dropWhy(W.dropReason) + ")";
  String j = "{\"state\":\"" + jesc(stateText) + "\",\"notice\":\"" + (noticeText.length() && millis() - noticeAt < 120000 ? jesc(noticeText) : String("")) + "\",\"ncls\":\"" + noticeCls + "\",\"cls\":\"" + stateCls + "\",\"hdg\":" + jnum(pointHdg, 1) + ",\"ptype\":" + S.ptype + ",\"pan\":" + (S.ptype == 1 ? jnum(panF.pos, 0) : String("null")) + ",\"flip\":" + (panFlipped ? 1 : 0) + ",\"brg\":" + jnum(tgtBrg, 1) +
    ",\"elev\":" + jnum(tgtElev, 1) + ",\"tilt\":" + jnum(tiltF.pos, 1) + ",\"dist\":" + jnum(tgtDist, 0) + ",\"hz\":" + jnum(posHz, 1) +
    ",\"gps\":\"" + gpsTxt + "\",\"mag\":\"" + String(mag.name) + (S.magCal ? " · calibrated" : " · not calibrated") + (isnan(wob.spread()) ? String("") : String(" · wobble ±") + String(wob.spread(), 1) + "°") + "\",\"wifi\":\"" + jesc(wifiTxt) + "\",\"why\":\"" + jesc(wifiWhy) + "\",\"seen\":" + wifiSeen + ",\"health\":\"" + jesc(health) + "\",\"wobble\":" + jnum(wob.spread(), 2) + ",\"pan_us\":" + panUs +
    ",\"cfg\":{\"ssid\":\"" + jesc(S.ssid) + "\",\"decl\":" + S.decl + ",\"mount\":" + S.mount + ",\"mirror\":" + (S.mirror ? 1 : 0) + ",\"mast\":" + S.mast +
    ",\"cable\":" + S.cable + ",\"pmid\":" + S.pmid + ",\"pdead\":" + S.pdead + ",\"pgain\":" + String(S.pgain, 3) + ",\"prate\":" + S.prate + ",\"pacc\":" + S.pacc +
    ",\"t0\":" + S.t0 + ",\"t90\":" + S.t90 + ",\"tmax\":" + S.tmax + ",\"trate\":" + S.trate + ",\"mind\":" + S.mind +
    ",\"ptype\":" + S.ptype + ",\"ptrav\":" + S.ptrav + ",\"pusd\":" + String(S.pusd, 2) + ",\"pface\":" + (isnan(S.pface) ? String("\"\"") : String(S.pface, 0)) +
    ",\"pbase\":" + (S.pbase ? 1 : 0) + ",\"pflip\":" + (S.pflip ? 1 : 0) + ",\"prev\":" + (S.pdir < 0 ? 1 : 0) + "}}";
  web.send(200, "application/json", j);
}
void handleSave() {
  auto f = [](const char* k, float& v) { if (web.hasArg(k) && web.arg(k).length()) v = web.arg(k).toFloat(); };
  auto i = [](const char* k, int& v) { if (web.hasArg(k) && web.arg(k).length()) v = web.arg(k).toInt(); };
  bool wifiChanged = false;
  if (web.hasArg("ssid")) { String n = web.arg("ssid"); n.trim(); if (n != S.ssid) { S.ssid = n; wifiChanged = true; } }   // phones add a space after a suggested word
  if (web.hasArg("pass") && web.arg("pass").length()) { S.pass = web.arg("pass"); wifiChanged = true; }
  bool mirrorWas = S.mirror;
  f("decl", S.decl); f("mount", S.mount); f("mast", S.mast); f("cable", S.cable);
  if (web.hasArg("mirror")) S.mirror = web.arg("mirror") != "0";
  i("pmid", S.pmid); i("pdead", S.pdead); f("pgain", S.pgain); f("prate", S.prate); f("pacc", S.pacc);
  i("t0", S.t0); i("t90", S.t90); f("tmax", S.tmax); f("trate", S.trate); f("mind", S.mind);
  int typeWas = S.ptype; i("ptype", S.ptype); S.ptype = S.ptype == 1 ? 1 : 0;
  f("ptrav", S.ptrav); S.ptrav = clampf(S.ptrav, 30, 360); f("pusd", S.pusd); S.pusd = clampf(S.pusd, 2, 40);
  if (web.hasArg("pface")) S.pface = web.arg("pface").length() ? wrap360(web.arg("pface").toFloat()) : NAN;
  if (web.hasArg("pbase")) S.pbase = web.arg("pbase") != "0";
  if (web.hasArg("pflip")) S.pflip = web.arg("pflip") != "0";
  if (S.ptype == 1 && web.hasArg("prev")) S.pdir = web.arg("prev") != "0" ? -1 : 1;
  if (S.mirror != mirrorWas) S.pdir = -S.pdir;                 // mirroring the compass flips which way "right" is
  if (S.ptype != typeWas) mode = TRACK;
  cen.reset();                                                 // relearn which way the middle faces with the new settings
  saveSettings();
  web.send(200, "text/plain", "ok");
  if (wifiChanged) { delay(300); W = WifiState(); wifiWhy = ""; WiFi.scanDelete(); if (S.ssid.length()) tryJoin(); }
}
void handleAct() {
  String a = web.arg("do");
  if (a == "cal") startCal();
  else if (a == "scan") startScan(false);
  else if (a == "join") { web.send(200, "text/plain", "ok"); if (WiFi.status() != WL_CONNECTED && S.ssid.length()) { wifiWhy = ""; W.joining = false; tryJoin(); } return; }
  else if (a == "sweep") { if (S.ptype == 1) { noticeText = ""; mode = TEST_SWEEP; sweepAt = millis(); } }
  else if (a == "stop") {
    mode = TRACK;
    if (S.ptype == 1) { panF.rate = 0; tiltF.rate = 0; }       // a position servo just stays where it is
    else { servoUs(PIN_PAN_SERVO, S.pmid); panF.pos = isnan(heading) ? 0 : (S.cable <= 0 ? heading : headingU); panF.rate = 0; }
  }
  else if (a == "north") mode = TEST_NORTH; else if (a == "east") mode = TEST_EAST; else if (a == "tilt45") mode = TEST_TILT;
  else if (a == "track") mode = TRACK;
  web.send(200, "text/plain", "ok");
}

// ── Status light (boards with an RGB LED) ───────────────────────────────────
void led(uint32_t now) {
#ifdef RGB_BUILTIN
  static uint32_t last = 0; if (now - last < 200) return; last = now;
  bool blink = (now / 400) % 2;
  if (mode != TRACK) rgbLedWrite(RGB_BUILTIN, blink ? 40 : 0, 0, blink ? 40 : 0);            // purple: calibrating / test
  else if (WiFi.status() != WL_CONNECTED && !apStarted) rgbLedWrite(RGB_BUILTIN, blink ? 40 : 0, 0, 0);   // red: no Wi-Fi
  else if (!plane.valid || now - plane.rxMs > 3000) rgbLedWrite(RGB_BUILTIN, 0, 0, 40);        // blue: waiting for AeroNav
  else rgbLedWrite(RGB_BUILTIN, 0, 40, 0);                                                      // green: tracking
#endif
}

// ── GPS: NMEA at whatever baud it uses ──────────────────────────────────────
static const uint32_t GPS_BAUDS[] = { 9600, 38400, 57600, 115200, 230400 };
int gpsBaudI = 0; uint32_t gpsTryAt = 0, gpsSentAt = 0;
void pollGps(uint32_t now) {
  while (Serial1.available()) if (nmea.feed((char)Serial1.read(), gps, now)) gpsSentAt = now;
  if (now - gpsSentAt > 3000 && now - gpsTryAt > 2500) {       // nothing readable: try the next speed
    gpsTryAt = now; gpsBaudI = (gpsBaudI + 1) % 5;
    Serial1.updateBaudRate(GPS_BAUDS[gpsBaudI]);
  }
}

void setup() {
  Serial.begin(115200);
  bootMs = millis();
  loadSettings();
  servoAttach(PIN_PAN_SERVO); servoAttach(PIN_TILT_SERVO);
  servoUs(PIN_PAN_SERVO, S.pmid); servoUs(PIN_TILT_SERVO, tiltUs(0));   // stops a 360° pan / centres a position pan
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, 400000);
  if (!mag.begin()) Serial.println("No compass found");
  Serial1.setRxBufferSize(1024);
  Serial1.begin(GPS_BAUDS[0], SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
  switch (esp_reset_reason()) {
    case ESP_RST_BROWNOUT: resetWhy = "brownout (the supply dipped: power the servos from their own BEC)"; break;
    case ESP_RST_PANIC: resetWhy = "crashed"; break;
    case ESP_RST_INT_WDT: case ESP_RST_TASK_WDT: case ESP_RST_WDT: resetWhy = "watchdog (froze)"; break;
    default: resetWhy = "";
  }
  WiFi.persistent(false);
  WiFi.setHostname(TRK_HOSTNAME);
  WiFi.onEvent(onWifiEvent);
  WiFi.setAutoReconnect(false);                                // it retries itself (see wifiLoop)
  WiFi.setMinSecurity(WIFI_AUTH_WPA_PSK);
  if (S.ssid.length()) { WiFi.mode(WIFI_STA); tryJoin(); }
  else startOwnAp();
  WiFi.setSleep(false);                                        // keep UDP latency low
  udp.begin(TRK_UDP_PORT);
  MDNS.begin(TRK_HOSTNAME); MDNS.addService("http", "tcp", 80);
  web.on("/", [] { web.send_P(200, "text/html; charset=utf-8", PAGE); });
  web.on("/status", handleStatus);
  web.on("/save", HTTP_POST, handleSave);
  web.on("/act", HTTP_POST, handleAct);
  web.begin();
  tiltF.wrap = false;
  Serial.printf("AeroNav tracker: compass %s, UDP %d\n", mag.name, TRK_UDP_PORT);
}

void loop() {
  uint32_t now = millis();
  static uint32_t lastCtl = 0;
  pollUdp();
  pollGps(now);
  web.handleClient();
  // Couldn't join your Wi-Fi in 15 s: also start its own, keep trying yours
  wifiLoop();
  if (now - posCountAt >= 2000) { posHz = posCount * 1000.f / (now - posCountAt); posCount = 0; posCountAt = now; }
  now = millis();                                              // the polls above may have stamped something newer
  if (now - lastCtl >= 20) {                                   // 50 Hz
    float dt = lastCtl ? (now - lastCtl) / 1000.f : 0.02f; lastCtl = now;
    control(fminf(dt, 0.1f), now);
  }
  led(now);
}
