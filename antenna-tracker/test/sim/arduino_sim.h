// Just enough of the Arduino/ESP32 API to run AeroNavTracker.ino on a PC against a simulated tracker.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cmath>
#include <cstdarg>
#include <string>
#include <map>
#include <deque>
#include <vector>
#include <functional>
#include <random>
#include <algorithm>
#define PROGMEM
#define SERIAL_8N1 0
#define constrain(v,a,b) ((v)<(a)?(a):(v)>(b)?(b):(v))
struct String {
  bool startsWith(const String& o) const { return s.rfind(o.s, 0) == 0; }
  void trim() { while (!s.empty() && isspace((unsigned char)s.back())) s.pop_back(); while (!s.empty() && isspace((unsigned char)s[0])) s.erase(0,1); }
  std::string s;
  String() {} String(const char* c) : s(c ? c : "") {} String(const std::string& c) : s(c) {}
  String(int v) : s(std::to_string(v)) {} String(unsigned v) : s(std::to_string(v)) {} String(long v) : s(std::to_string(v)) {} String(unsigned long v) : s(std::to_string(v)) {}
  String(float v, int d = 2) { fmt(v, d); } String(double v, int d = 2) { fmt(v, d); }
  void fmt(double v, int d) { char b[64]; snprintf(b, sizeof b, "%.*f", d, v); s = b; }
  unsigned length() const { return s.size(); } const char* c_str() const { return s.c_str(); }
  float toFloat() const { return (float)atof(s.c_str()); } long toInt() const { return atol(s.c_str()); }
  String& operator+=(const String& o) { s += o.s; return *this; } String& operator+=(char c) { s += c; return *this; }
  char operator[](unsigned i) const { return s[i]; }
  bool operator==(const char* o) const { return s == o; } bool operator==(const String& o) const { return s == o.s; } bool operator!=(const String& o) const { return s != o.s; }
};
template <class T> String operator+(String a, const T& b) { a += String(b); return a; }
inline String operator+(const char* a, const String& b) { return String(a) + b.s.c_str(); }
// ── simulated time: every millis() call costs a little, like real code ──
inline double simUs = 1000;
inline double callCostUs = 1.0;
inline uint32_t millis() { simUs += callCostUs; return (uint32_t)(simUs / 1000); }
inline void delay(int ms) { simUs += ms * 1000.0; }
// ── simulated tracker ──
struct SimHw {
  int us[64] = {0};
  float pan = 0, tilt = 0, base = 0;                  // servo angle (°), tilt, which way the base faces
  int panSign = 1; float usPerDeg = 11.11f, panTravel = 180; bool panStuck = false, compassOnBase = false, compassOk = true;
  float field = 900, hardX = 300, hardY = -200, noise = 4; float decl = 11;
  bool mirrored = false, continuous = false; float spd = 0;   // continuous: a 360° servo (±30 µs dead band, 2.5 µs per °/s)
  std::mt19937 rng{7};
  float heading() const { return base + (compassOnBase ? 0 : pan); }
  void step(double dt) {
    if (continuous) { float o = us[4]-1500, w = fabsf(o) <= 30 ? 0 : (o > 0 ? 1 : -1)*(fabsf(o)-30)/2.5f*panSign; spd += (w-spd)*std::min(1.0, dt/0.08); pan += spd*dt; }
    else if (us[4] && !panStuck) { float want = std::min(panTravel/2, std::max(-panTravel/2, panSign * (us[4]-1500)/usPerDeg)); float m = 300*dt; pan += std::min(m, std::max(-m, want-pan)); }
    float tw = (us[5]-1000)/11.11f; float m = 300*dt; tilt += std::min(m, std::max(-m, tw-tilt));
  }
  void mag(int16_t* o) {
    std::normal_distribution<float> n(0, noise);
    double h = (heading() - decl) * M_PI/180; if (mirrored) h = -h;
    o[0] = (int16_t)lround(field*cos(h) + hardX + n(rng)); o[1] = (int16_t)lround(field*sin(h) + hardY + n(rng)); o[2] = -1200;
  }
};
inline SimHw hw;
inline bool ledcAttach(int, int, int) { return true; }
inline void ledcWrite(int pin, uint32_t duty) { hw.us[pin] = (int)lround(duty * 20000.0 / 16384.0); }
// ── I2C with a QMC5883L on it ──
struct TwoWire {
  uint8_t a=0, reg=0, buf[8]; int n=0, i=0, w=0;
  void begin(int,int,int=0) {} void end() {} void setTimeOut(int) {}
  void beginTransmission(uint8_t x) { a = x; w = 0; } void write(uint8_t v) { if (w++ == 0) reg = v; }
  int endTransmission(bool=true) { return a == 0x0D && hw.compassOk ? 0 : 2; }
  int requestFrom(uint8_t, uint8_t c) { if (!hw.compassOk) return 0; i = 0; n = c; memset(buf,0xFF,8); if (reg == 0 && c == 6) { int16_t m[3]; hw.mag(m); memcpy(buf, m, 6); } simUs += 250; return c; }
  int available() { return n - i; } int read() { return buf[i++]; }
};
inline TwoWire Wire;
struct SerialT { void begin(int,int=0,int=0,int=0){} void println(const char*){} void printf(const char*,...){} int available(){return 0;} int read(){return -1;} void setRxBufferSize(int){} void updateBaudRate(int){} };
inline SerialT Serial, Serial1;
struct Preferences {
  static inline std::map<std::string,double> n; static inline std::map<std::string,std::string> t;
  void begin(const char*, bool) {} void end() {}
  double g(const char* k, double d) { return n.count(k) ? n[k] : d; }
  float getFloat(const char* k, float d) { return g(k,d); } int getInt(const char* k, int d) { return g(k,d); } bool getBool(const char* k, bool d) { return g(k,d); } String getString(const char* k, const char* d) { return t.count(k) ? String(t[k]) : String(d); }
  void putFloat(const char* k, float v) { n[k]=v; } void putInt(const char* k, int v) { n[k]=v; } void putBool(const char* k, bool v) { n[k]=v; } void putString(const char* k, const String& v) { t[k]=v.s; }
};
enum { WL_CONNECTED = 3, WIFI_STA = 1, WIFI_AP = 2, WIFI_AP_STA = 3 };
enum { WIFI_SCAN_RUNNING = -1, WIFI_SCAN_FAILED = -2, WIFI_AUTH_WPA_PSK = 2 };
enum WiFiEvent_t { ARDUINO_EVENT_WIFI_STA_GOT_IP, ARDUINO_EVENT_WIFI_STA_DISCONNECTED };
struct WiFiEventInfo_t { struct { int reason; } wifi_sta_disconnected; };
struct IPA { String toString() { return "10.0.0.5"; } };
struct SimNet { std::string ssid, pass; int rssi, ch; };
struct WiFiT {
  bool real = false, up = false, connecting = false; int phones = 0, begins = 0, scans = 0; bool ap = false;    // real=false: always connected
  std::vector<SimNet> nets, res; double scanEnd = 0, joinEnd = 0; bool scanRun = false, scanHave = false; std::string js, jp, cur; int jch = 0; uint8_t mac[6] = {0};
  void (*cb)(WiFiEvent_t, WiFiEventInfo_t) = nullptr;
  void ev(WiFiEvent_t e, int r) { WiFiEventInfo_t i; i.wifi_sta_disconnected.reason = r; if (cb) cb(e, i); }
  void tick() {
    if (!real) return;
    if (scanRun && simUs > scanEnd) { scanRun = false; scanHave = true; res = nets; std::sort(res.begin(), res.end(), [](const SimNet& a, const SimNet& b) { return a.rssi > b.rssi; }); }
    if (connecting && simUs > joinEnd) { connecting = false; const SimNet* f = nullptr; for (auto& n : nets) if (n.ssid == js) f = &n;
      if (!f) ev(ARDUINO_EVENT_WIFI_STA_DISCONNECTED, 201); else if (f->pass != jp) ev(ARDUINO_EVENT_WIFI_STA_DISCONNECTED, 15); else { up = true; cur = js; ev(ARDUINO_EVENT_WIFI_STA_GOT_IP, 0); } }
    if (up) { bool there = false; for (auto& n : nets) if (n.ssid == cur) there = true; if (!there) { up = false; ev(ARDUINO_EVENT_WIFI_STA_DISCONNECTED, 200); } }
  }
  int status(){ return !real || up ? WL_CONNECTED : 6; } String SSID(){ return real ? cur : std::string("net"); } String SSID(int i){ return res[i].ssid; } IPA localIP(){return {};} int RSSI(){return -50;} int RSSI(int i){return res[i].rssi;} int channel(int i){return res[i].ch;} uint8_t* BSSID(int){return mac;}
  int scanNetworks(bool,bool=false,bool=false,int=300){ scans++; if (connecting) return WIFI_SCAN_FAILED; scanRun = true; scanHave = false; scanEnd = simUs + 2e6; return WIFI_SCAN_RUNNING; }
  int scanComplete(){ return scanRun ? WIFI_SCAN_RUNNING : scanHave ? (int)res.size() : WIFI_SCAN_FAILED; } void scanDelete(){ scanHave = false; }
  void begin(const char* s,const char* p,int ch=0,const uint8_t* =nullptr){ begins++; js=s; jp=p; jch=ch; connecting=true; joinEnd=simUs+1.5e6; }
  void disconnect(bool,bool){ if (up || connecting) { up = connecting = false; if (real) ev(ARDUINO_EVENT_WIFI_STA_DISCONNECTED, 8); } }
  void mode(int){} void softAP(const char*,const char*,int,int,int){ap=true;} void softAPdisconnect(bool){ap=false;} int softAPgetStationNum(){return phones;} void onEvent(void(*f)(WiFiEvent_t,WiFiEventInfo_t)){cb=f;} void persistent(bool){} void setAutoReconnect(bool){} void setHostname(const char*){} void setSleep(bool){} void setMinSecurity(int){}
};
inline WiFiT WiFi;
struct MD { void begin(const char*){} void end(){} void addService(const char*,const char*,int){} }; inline MD MDNS;
struct WiFiUDP { static inline std::deque<std::vector<uint8_t>> q; std::vector<uint8_t> cur; void begin(int){} void stop(){} int parsePacket(){ if(q.empty()) return 0; cur=q.front(); q.pop_front(); simUs += 60; return cur.size(); } int read(uint8_t* b,int n){ int m=std::min<int>(n,cur.size()); memcpy(b,cur.data(),m); return m; } };
enum { HTTP_POST = 1 };
struct WebServer {
  static inline std::map<std::string,std::function<void()>> h; static inline std::map<std::string,std::string> args; static inline std::string out, pending; 
  WebServer(int) {}
  void on(const char* p, std::function<void()> f){h[p]=f;} void on(const char* p,int,std::function<void()> f){h[p]=f;} void begin(){}
  bool hasArg(const char* k){return args.count(k);} String arg(const char* k){return args.count(k)?String(args[k]):String("");}
  void send(int,const char*,const String& b){out=b.s; simUs += 3000;} void send_P(int,const char*,const char* b){out=b;}
  void handleClient(){ if(!pending.empty()){ auto p=pending; pending.clear(); h[p](); } }
};
enum { ESP_RST_BROWNOUT=1, ESP_RST_PANIC, ESP_RST_INT_WDT, ESP_RST_TASK_WDT, ESP_RST_WDT }; inline int esp_reset_reason(){return 0;}
