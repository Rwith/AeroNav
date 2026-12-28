// The tracker's web page: status, setup, calibration and tests. Served at http://tracker.local
#pragma once
static const char PAGE[] PROGMEM = R"HTML(<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>AeroNav Tracker</title><style>
body{margin:0;background:#0d1117;color:#e6edf3;font:15px system-ui,sans-serif}main{max-width:560px;margin:auto;padding:14px}
h1{font-size:20px;margin:6px 0 12px}h1 b{color:#39ff14}.card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:12px 14px;margin:0 0 12px}
.t{font-size:11px;font-weight:800;letter-spacing:1.4px;color:#8b949e;margin-bottom:8px}.g{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px}
.g div span{display:block;font-size:12px;color:#8b949e}.g div b{font-size:16px;font-variant-numeric:tabular-nums}
label{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:5px 0;font-size:14px}label small{display:block;color:#8b949e;font-size:12px}
input,select{width:110px;background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:8px;padding:7px 8px;font-size:14px}
input[type=checkbox]{width:22px;height:22px}select{width:128px}button{background:#21262d;color:#e6edf3;border:1px solid #30363d;border-radius:10px;padding:10px 14px;font-size:14px;font-weight:700;margin:4px 4px 0 0}
button.go{background:#238636;border-color:#2ea043}.st{font-size:14px;margin:4px 0 2px}.ok{color:#3fb950}.warn{color:#d29922}.bad{color:#f85149}
.note{font-size:12.5px;color:#8b949e;line-height:1.45;margin-top:6px}</style></head><body><main>
<h1><b>AeroNav</b> Tracker</h1>
<div class=card><div class=t>NOW</div><div class=st id=state>…</div><div class=st id=nt></div><div class=g>
<div><span>Pointing (pan)</span><b id=hd>–</b></div><div><span>Should point</span><b id=tb>–</b></div>
<div><span>Tilt</span><b id=tl>–</b></div><div><span>Plane distance</span><b id=ds>–</b></div>
<div><span>Plane updates</span><b id=rt>–</b></div><div><span>Tracker GPS</span><b id=gp>–</b></div>
<div><span>Compass</span><b id=cp>–</b></div><div><span>Wi-Fi</span><b id=wf>–</b></div></div><div class="st warn" id=wy></div><div class=note id=hl></div></div>
<div class=card><div class=t>CALIBRATE</div>
<button class=go id=calb onclick="act('cal')">Calibrate compass &amp; pan speed</button><button onclick="act('stop')">Stop</button>
<div class="note c360">Turns the tracker slowly round twice, then measures how fast the pan servo turns. Takes about 40 s. Do it where the tracker will be used, away from cars and steel, with the antenna free to spin. With a cable stop instead of a slip ring, power it on with the cable untwisted and watch the first calibration — press Stop if it winds more than a turn.</div>
<div class="note cpos">Press it, then pick the tracker up (or turn the tripod) and slowly turn the whole thing round once, about 20 s for the turn, until the page says to put it down. Leave it still: it moves the pan a little each way to see which way the servo turns. Do it where the tracker will be used, away from cars and steel.</div>
<div class=t style="margin-top:12px">CHECK IT</div>
<button class=cpos onclick="act('sweep')">Test pan servo</button><button onclick="act('north')">Point north</button><button onclick="act('east')">Point east</button><button onclick="act('tilt45')">Tilt 45°</button><button onclick="act('track')">Back to tracking</button>
<div class="note cpos">"Test pan servo" swings the pan each way. It needs no compass, GPS or plane, so if nothing moves it's the wiring or power. The Point buttons need the compass calibrated first.</div>
<div class=note>Compass "wobble" is how much the reading moves while the pan is resting. Under ±1° is good; over ±2° means something near the compass is disturbing it (motor, power wires, battery, steel) — move it further away.</div>
<div class=note>Check "Point north" with a phone compass. If it points the wrong way, tick "Compass mirrored" below, or fix "Compass turned by".</div></div>
<form class=card id=f onsubmit="save(event)"><div class=t>SETUP</div>
<label><span>Your Wi-Fi name<small>The network your phone uses with AeroNav</small></span><input name=ssid autocapitalize=off autocorrect=off spellcheck=false></label>
<div id=sn></div><button type=button onclick="act('scan')">Find networks</button><button type=button onclick="act('join')">Join now</button>
<div class=note>Tap a network to use its name, type its password, then Save. An ExpressLRS backpack's password is normally expresslrs.</div>
<label><span>Wi-Fi password</span><input name=pass type=password placeholder="unchanged"></label>
<label><span>Magnetic declination<small>° east (Sunshine Coast ≈ 11)</small></span><input name=decl type=number step=0.1></label>
<label><span>Compass turned by<small>° from the antenna's direction</small></span><input name=mount type=number step=1></label>
<label><span>Compass mirrored<small>Turns the wrong way round</small></span><input name=mirror type=checkbox></label>
<label><span>Antenna height<small>m above the ground</small></span><input name=mast type=number step=0.1></label>
<label><span>Pan servo<small>360° turns forever; 180°/270° goes to an angle</small></span><select name=ptype onchange="kind(this.value)"><option value=0>360° continuous</option><option value=1>180° / 270°</option></select></label>
<label class=c360><span>Cable turns each way<small>0 = slip ring, turns forever</small></span><input name=cable type=number step=0.25></label>
<label><span>Pan middle pulse<small>µs: stops a 360° servo, centres a 180°</small></span><input name=pmid type=number></label>
<label class=c360><span>Pan dead band<small>± µs (calibration measures it)</small></span><input name=pdead type=number></label>
<label class=c360><span>Pan µs per °/s<small>calibration measures it</small></span><input name=pgain type=number step=0.01></label>
<label class=cpos><span>Pan travel<small>° from one end to the other</small></span><input name=ptrav type=number></label>
<label class=cpos><span>Pan µs per degree<small>11.1 = 500–2500 µs over 180°; calibration measures it</small></span><input name=pusd type=number step=0.01></label>
<label class=cpos><span>Pan reversed<small>Turns the wrong way (calibration sets it)</small></span><input name=prev type=checkbox></label>
<label class=cpos><span>Compass on the base<small>It doesn't turn with the pan</small></span><input name=pbase type=checkbox></label>
<label class=cpos><span>Middle of the pan faces<small>° true. Blank = work it out from the compass</small></span><input name=pface type=number step=1 placeholder="compass"></label>
<label class=cpos><span>Flip over the top<small>Tilt goes past straight up to reach planes behind. Tilt servo must reach 180°</small></span><input name=pflip type=checkbox></label>
<label><span>Fastest pan<small>°/s</small></span><input name=prate type=number></label>
<label><span>Pan smoothness<small>°/s² — lower is smoother</small></span><input name=pacc type=number></label>
<label><span>Tilt pulse level<small>µs at 0°</small></span><input name=t0 type=number></label>
<label><span>Tilt pulse straight up<small>µs at 90°</small></span><input name=t90 type=number></label>
<label><span>Highest tilt<small>°</small></span><input name=tmax type=number></label>
<label><span>Fastest tilt<small>°/s</small></span><input name=trate type=number></label>
<label><span>Hold pan when closer than<small>m</small></span><input name=mind type=number></label>
<button class=go>Save</button><span id=sv class=note></span></form>
<div class=note style="text-align:center">AeroNav sends the plane's position to UDP port 14560. Turn it on in AeroNav: Settings → Antenna tracker.</div>
</main><script>
const $=i=>document.getElementById(i);let loaded=0,seenWas='';
function kind(t){t=+t;document.querySelectorAll('.c360').forEach(e=>e.style.display=t?'none':'');document.querySelectorAll('.cpos').forEach(e=>e.style.display=t?'':'none');
$('calb').textContent=t?'Calibrate compass':'Calibrate compass & pan speed'}
async function act(a){await fetch('/act?do='+a,{method:'POST'});tick()}
const val=e=>e.type=='checkbox'?(e.checked?'1':'0'):e.value,was={};
async function save(e){e.preventDefault();const f=$('f'),b=new URLSearchParams();for(const x of f.elements)if(x.name&&val(x)!==(was[x.name]??''))b.set(x.name,val(x));
const r=await fetch('/save',{method:'POST',body:b}).catch(()=>({}));if(r.ok){for(const k of b.keys())was[k]=val(f[k]);f.pass.value='';was.pass=''}
$('sv').textContent=r.ok?' Saved.':' Couldn\'t save.';setTimeout(()=>$('sv').textContent='',2500);tick()}
async function tick(){try{const s=await(await fetch('/status')).json();
$('state').innerHTML='<span class='+s.cls+'>'+s.state+'</span>';$('hd').textContent=s.hdg==null?'–':s.hdg.toFixed(0)+'°'+(s.pan==null?'':' (pan '+(s.pan>0?'+':'')+s.pan+'°'+(s.flip?', flipped':'')+')');
$('tb').textContent=s.brg==null?'–':s.brg.toFixed(0)+'° · up '+s.elev.toFixed(0)+'°';$('tl').textContent=s.tilt.toFixed(0)+'°';
$('ds').textContent=s.dist==null?'–':(s.dist>=1000?(s.dist/1000).toFixed(2)+' km':Math.round(s.dist)+' m');
$('rt').textContent=s.hz.toFixed(0)+' a second';$('gp').textContent=s.gps;$('cp').textContent=s.mag;$('cp').className=s.wobble>2?'warn':'';$('wf').textContent=s.wifi;$('hl').textContent=s.health||'';$('wy').textContent=s.why||'';const sj=JSON.stringify(s.seen||[]);if(sj!=seenWas){seenWas=sj;$('sn').textContent='';for(const n of s.seen||[]){const b=document.createElement('button');b.type='button';b.textContent=n.n+' · '+(n.r>-60?'strong':n.r>-75?'fair':'weak');b.onclick=()=>{$('f').ssid.value=n.n;$('f').pass.focus()};$('sn').append(b)}}
$('nt').className='st '+s.ncls;$('nt').textContent=s.notice||'';
const f=$('f');for(const k in s.cfg){const x=f[k];if(!x||(loaded&&(x===document.activeElement||val(x)!==was[k])))continue;if(x.type=='checkbox')x.checked=!!s.cfg[k];else x.value=s.cfg[k];was[k]=val(x);if(k=='ptype')kind(x.value)}loaded=1}catch(e){$('state').innerHTML='<span class=bad>Can\'t reach the tracker. Is your phone still on the same Wi-Fi?</span>'}}
tick();setInterval(tick,700);
</script></body></html>)HTML";
