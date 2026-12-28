// Joining Wi-Fi: the real firmware against a pretend radio.
#include "arduino_sim.h"
#include INO
static int total=0, passed=0;
static void check(const char* n, bool ok, const std::string& d="") { total++; passed+=ok; printf("  %s %s  %s\n", ok?"PASS":"FAIL", n, d.c_str()); }
static void run(double sec){ double e=simUs+sec*1e6; while(simUs<e){ loop(); WiFi.tick(); simUs+=500; } }
static void save(const char* n,const char* p){ WebServer::args={{"ssid",n},{"pass",p}}; WebServer::pending="/save"; run(0.1); }
static std::string status(){ WebServer::args.clear(); WebServer::pending="/status"; run(0.05); return WebServer::out; }
static bool has(const char* t){ return status().find(t)!=std::string::npos; }
int main(){
  WiFi.real=true; setup(); run(2); check("no network set: runs its own", WiFi.ap); WiFi.phones=1;
  SimNet home{"Home","letmein1",-50,3}, upd{"ExpressLRS TX Backpack","expresslrs",-45,1}, mav{"ExpressLRS TX Backpack A1B2C3","expresslrs",-45,1};
  puts("▶ phone on the tracker's Wi-Fi; backpack off when Save is pressed, switched on 2 min later");
  WiFi.nets={home}; save("ExpressLRS TX Backpack A1B2C3 ","expresslrs"); run(8);
  check("trims the space a phone adds", S.ssid==String("ExpressLRS TX Backpack A1B2C3"));
  check("says it can't see it", has("Can't see")); check("lists what it can see", has("\"n\":\"Home\""));
  run(120); check("keeps looking while the phone is on its Wi-Fi", WiFi.scans>=3, std::to_string(WiFi.scans)+" looks"); check("never blind-joins with a phone on it", WiFi.begins==0);
  WiFi.nets.push_back(mav); run(60); check("joins once the backpack is on", WiFi.up); check("tells you the address to use", has("http://10.0.0.5")); check("the warning clears", !has("Can't see"));
  puts("▶ update-mode name saved, backpack in MAVLink mode");
  WiFi.nets={home,mav}; save("ExpressLRS TX Backpack","expresslrs"); run(8); check("joins the MAVLink-mode name", WiFi.up && WiFi.cur==mav.ssid, WiFi.cur);
  WiFi.nets={home,mav,{"ExpressLRS TX Backpack FFFFFF","expresslrs",-40,1}}; save("Home","letmein1"); run(8); check("joins home", WiFi.cur=="Home"&&WiFi.up);
  save("ExpressLRS TX Backpack","expresslrs"); run(8); check("two backpacks about: doesn't guess", !WiFi.up && has("more than one"));
  puts("▶ wrong password, and dropping out");
  save("Home","wrong"); run(8); check("says the password looks wrong", has("password looks wrong")); 
  save("Home","letmein1"); run(8); check("joins with the right one", WiFi.up); WiFi.phones=0; run(70); check("own Wi-Fi goes off once settled", !WiFi.ap);
  WiFi.nets={}; run(30); check("own Wi-Fi comes back when yours goes", WiFi.ap); WiFi.nets={home}; run(40); check("rejoins when yours is back", WiFi.up);
  printf("\n%d/%d passed\n",passed,total); return passed==total?0:1; }
