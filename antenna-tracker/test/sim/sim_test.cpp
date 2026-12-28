// Runs the real AeroNavTracker.ino against a simulated 180° pan servo, compass, web page and plane.
#include "arduino_sim.h"
#include INO
static int total=0, passed=0;
static void check(const char* n, bool ok, const std::string& d="") { total++; passed+=ok; printf("  %s %s  %s\n", ok?"PASS":"FAIL", n, d.c_str()); }
static bool feedPlane=false; static double planeBrg=0; static float turnBase=0; static double nextPkt=0; static int holdingTicks=0;
static uint16_t crcx(const std::vector<uint8_t>& b, uint8_t extra){ uint16_t c=0xFFFF; auto f=[&](uint8_t x){uint8_t t=x^(c&0xFF);t^=t<<4;c=(c>>8)^(t<<8)^(t<<3)^(t>>4);}; for(size_t i=1;i<b.size();i++)f(b[i]); f(extra); return c; }
static std::vector<uint8_t> frame(uint8_t id, std::vector<uint8_t> pl){ static uint8_t s=0; std::vector<uint8_t> f{0xFE,(uint8_t)pl.size(),s++,1,1,id}; f.insert(f.end(),pl.begin(),pl.end()); uint16_t c=crcx(f,104); f.push_back(c&0xFF); f.push_back(c>>8); return f; }
static void put32(std::vector<uint8_t>& v,int o,int32_t x){memcpy(&v[o],&x,4);}
static const double LAT=-26.65, LON=153.07;
static void sendPlane(){ double r=300, la=LAT+r*cos(planeBrg*M_PI/180)/111320, lo=LON+r*sin(planeBrg*M_PI/180)/(111320*cos(LAT*M_PI/180));
  std::vector<uint8_t> p(28), h(52); put32(p,4,lround(la*1e7)); put32(p,8,lround(lo*1e7)); put32(p,16,100000); put32(h,0,lround(LAT*1e7)); put32(h,4,lround(LON*1e7));
  auto a=frame(33,p), b=frame(242,h); a.insert(a.end(),b.begin(),b.end()); WiFiUDP::q.push_back(a); }
static void run(double sec, std::function<void()> each=nullptr){
  double end=simUs+sec*1e6, last=simUs;
  while(simUs<end){ if(feedPlane && simUs>=nextPkt){ nextPkt=simUs+100000; sendPlane(); }
    loop(); simUs+=120; double dt=(simUs-last)/1e6; last=simUs; hw.base+=turnBase*dt; hw.step(dt);
    if(feedPlane && stateText.s.find("Holding")==0) holdingTicks++; if(each) each(); } }
static void act(const char* a){ WebServer::args={{"do",a}}; WebServer::pending="/act"; }
static void save(std::map<std::string,std::string> m){ WebServer::args=m; WebServer::pending="/save"; run(0.2); }
static std::string status(){ WebServer::pending="/status"; run(0.05); return WebServer::out; }
static bool jsonOk(const std::string& j){ FILE* f=fopen("/tmp/sim_status.json","w"); fputs(j.c_str(),f); fclose(f); return system("python3 -I -c \"import json;json.load(open('/tmp/sim_status.json'))\" 2>/dev/null")==0; }
static double off(double want){ return fabs(wrap180((float)(hw.base+hw.pan-want))); }
static std::string num(const char* f,double a,double b=0,double c=0){ char x[160]; snprintf(x,sizeof x,f,a,b,c); return x; }
static void turnByHand(double sec){ turnBase=360/sec; run(sec*1.06); turnBase=0; }
int main(){
  setup(); run(1);
  puts("▶ switch to the 180° servo, no calibration yet");
  hw.base=60; save({{"ptype","1"},{"ptrav","180"}}); run(1);
  act("east"); run(2); printf("    Point east: pan %.0f°, status: %s\n", hw.pan, stateText.c_str());
  act("sweep"); float lo=0,hi=0; run(8,[&]{lo=fminf(lo,hw.pan);hi=fmaxf(hi,hw.pan);});
  check("a pan servo test works before calibrating", lo<-30&&hi>30, num("moved %.0f° to %.0f°",lo,hi));
  act("track"); run(1);
  puts("▶ calibrate: left sitting still (nobody turns it)");
  hw.noise=8; act("cal"); run(30); std::string st=stateText.s;
  check("doesn't finish by itself from compass noise", mode==CAL_HAND, st); act("stop"); run(1); hw.noise=4;
  puts("▶ calibrate: turned by hand, then 3 s to put it down");
  act("cal"); run(1); turnByHand(20); turnBase=8; run(3); turnBase=0; hw.panSign=-1; run(25);
  printf("    status: %s\n", status().substr(0,300).c_str());
  check("learned the servo turns the other way", S.pdir==-1 && S.magCal);
  check("µs per degree within 10%", fabs(S.pusd-11.11)<1.1, num("%.2f",S.pusd));
  check("the result stays on the page long enough to read", status().find("Calibrated. Pan servo")!=std::string::npos);
  puts("▶ point north / east");
  hw.base=wrap360(hw.base); hw.base=40; cen.reset(); run(4);
  act("north"); run(4); check("Point north", off(0)<4, num("%.1f° off (pan %.0f°)",off(0),hw.pan));
  act("east"); run(4); check("Point east", off(90)<4, num("%.1f° off (pan %.0f°)",off(90),hw.pan));
  puts("▶ track a plane sweeping 330°→120° at 8°/s");
  act("track"); feedPlane=true; planeBrg=-30; run(4); double worst=0,sum=0; int n=0; holdingTicks=0;
  for(int k=0;k<190;k++){ planeBrg+=0.8; run(0.1); if(planeBrg>-10){worst=fmax(worst,off(planeBrg));sum+=off(planeBrg);n++;} }
  check("follows it", worst<6, num("average %.1f°, worst %.1f°",sum/n,worst));
  run(60); check("never says \"Holding\" while positions are arriving", holdingTicks==0, num("%.0f loop passes said Holding",holdingTicks));
  puts("▶ calibration when the servo is dead");
  feedPlane=false; hw.panStuck=true; act("cal"); run(1); turnByHand(20); std::string bad; bool json=true; 
  for(int k=0;k<60;k++){ run(0.5); std::string j=status(); if(!jsonOk(j)) json=false; size_t q=j.find("see the pan"); if(q!=std::string::npos) bad=j.substr(q,30); }
  check("says the pan didn't move", !bad.empty(), bad); check("the page can still read the status then", json);
  hw.panStuck=false;
  puts("▶ calibrate button pressed 200 times");
  int lost=0; for(int k=0;k<200;k++){ act("cal"); run(0.0503); if(mode!=CAL_HAND) lost++; act("stop"); run(0.0307); }
  check("calibration never drops out straight away", lost==0, num("%.0f of 200 dropped",lost));
  puts("▶ compass plugged in late");
  act("stop"); hw.compassOk=false; run(3); check("notices the compass is gone", isnan(heading)); hw.compassOk=true; run(4); check("finds it again without a restart", !isnan(heading));
  puts("▶ saving one setting keeps what calibration measured");
  float u=S.pusd; int d=S.pdir; save({{"mast","2"}}); check("kept", S.pusd==u&&S.pdir==d&&S.mast==2);
  puts("▶ Wi-Fi name with quotes in it");
  save({{"ssid","Bob\"s \\ net"}}); check("status is still readable", jsonOk(status()));
  puts("▶ back to the 360° servo: calibrate, point, track, lose the compass");
  hw.continuous=true; hw.panSign=1; hw.base=0; save({{"ptype","0"}}); feedPlane=false; act("cal"); run(45);
  check("360° calibration", mode==TRACK && status().find("Calibrated. Pan:")!=std::string::npos, num("%.2f µs per °/s, dead band %.0f",S.pgain,S.pdead));
  act("east"); run(6); check("360° Point east", off(90)<5, num("%.1f° off",off(90)));
  act("track"); feedPlane=true; planeBrg=90; run(4); worst=0; for(int k=0;k<300;k++){ planeBrg+=0.8; run(0.1); if(k>30) worst=fmax(worst,off(planeBrg)); }
  check("360° follows a plane at 8°/s", worst<6, num("worst %.1f°",worst));
  hw.compassOk=false; run(3); check("360° stops turning if the compass drops out", hw.us[4]>=1498&&hw.us[4]<=1501, num("pulse %.0f",hw.us[4])); 
  printf("\n%d/%d passed\n", passed, total); return passed==total?0:1;
}
