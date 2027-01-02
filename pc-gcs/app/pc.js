// AeroNav for PC: the page's PC layout and video. Loaded after the page itself, so everything it defines is here to
// use or replace. No flight logic lives here: modes, commands, missions and warnings are the page's own.
/* global PC */
const $c = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const _pcIcon = (d, n = 26) => `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 20 20"><path d="${d}" stroke="${n === 28 ? '#f1f2f0' : 'currentColor'}" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
document.body.classList.add('pc');

// ── The five screens ─────────────────────────────────────────────────────────
const PC_TABS = [['fly', 'Fly', 'M2 5 L7 3 L13 5 L18 3 V15 L13 17 L7 15 L2 17 Z M7 3 V15 M13 5 V17'], ['plan', 'Plan', 'M3 16 L7 6 L13 12 L17 4'], ['video', 'Video', 'M2 6 H13 V14 H2 Z M13 9 L18 6 V14 L13 11'],
  ['flights', 'Flights', 'M3 15 C6 15 6 6 10 6 C14 6 14 12 17 12 M3 18 H17 M15 10 L17 12 L15 14'], ['setup', 'Setup', 'M4 3 V17 M10 3 V17 M16 3 V17 M2 7 H6 M8 13 H12 M14 9 H18']];
{
  const r = $c('nav'); r.id = 'rail'; r.setAttribute('aria-label', 'Menu');
  r.innerHTML = '<div class="logo"><svg aria-hidden="true" width="44" height="44" viewBox="20 20 68 72"><path d="M54 25 L83 80 L54 67 L25 80 Z" fill="#39ff14" stroke="#39ff14" stroke-width="3" stroke-linejoin="round"/><path d="M41 62 L54 56 L67 62" fill="none" stroke="#141514" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><g fill="#39ff14" fill-opacity=".6"><circle cx="31.68" cy="86.16" r="1.6"/><circle cx="40.19" cy="84.78" r="1.6"/><circle cx="49.33" cy="84.09" r="1.6"/><circle cx="58.67" cy="84.09" r="1.6"/><circle cx="67.81" cy="84.78" r="1.6"/><circle cx="76.32" cy="86.16" r="1.6"/></g></svg><b>AeroNav</b></div>' +
    PC_TABS.map(([k, n, d], i) => `<button data-t="${k}" title="${n} (Ctrl+${i + 1})"${k === 'setup' ? ' class="end"' : ''}>${_pcIcon(d)}${n}</button>`).join('');
  document.body.appendChild(r);
  r.addEventListener('click', e => { const b = e.target.closest('button'); if (b) pcGo(b.dataset.t); });
}
const _pcUp = id => { const e = $id(id); return !!e && e.classList.contains('open'); };
function pcTab() {
  const b = document.body.classList;
  if (_pcUp('missions-drawer')) return 'plan';
  if (_pcV.view) return 'video';
  if (_openPage === 'weather') return 'fly';
  if (_openPage === 'flights' || _openPage === 'flight' || _openPage === 'graphs' || _fl.rv) return 'flights';
  if (_openPage || _pcUp('params-drawer') || _compassCal.open || _accelCal.open || $id('cal-pick-modal').style.display === 'flex') return 'setup';
  return b.contains('planning') ? 'plan' : 'fly';
}
function _pcMark() { const t = pcTab(); document.querySelectorAll('#rail button').forEach(b => { const on = b.dataset.t === t; if (b.classList.contains('on') !== on) { b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); } }); document.body.classList.toggle('pc-flights', _openPage === 'flights' || !!_fl.rv); }
function _pcLeave() {                                       // close whatever is open, the way its own Back button would
  blkClose(); findClose(); plPickClose(); closeModePicker();
  if (_accelCal.open) cancelAccelCal();
  if (_compassCal.open) cancelCompassCal();
  if ($id('cal-pick-modal').style.display === 'flex') closeCalibrationsPicker();
  if (_pcUp('params-drawer')) closeParams();
  if (_pcUp('missions-drawer')) closeMissions();
  if (_pcV.view) exitVideoFull();
  if (_fl.rv) flCloseReview();
  if (_openPage) closePage();
  _nav.root = 'map'; _nav.stack = [];
}
function pcGo(t) {
  _pcLeave();
  if (t === 'plan') openPage('mission'); else if (t === 'video') enterVideoFull(); else if (t === 'flights') openPage('flights'); else if (t === 'setup') openPage('setup');
  _pcMark(); _pcSize(); _navLabel();
  if (t === 'flights') { const l = _flIndex().filter(f => !_fl.rec.has(f.id)).sort((a, b) => b.start - a.start)[0]; if (l) setTimeout(() => { if (_openPage === 'flights' && !_fl.rv) flOpenReport(l.id); }, 60); }
}
let _pcSz = '';
function _pcSize() { const m = $id('main'), k = m.clientWidth + 'x' + m.clientHeight; if (k !== _pcSz) { _pcSz = k; try { map.invalidateSize({ animate: false }); } catch {} } }
setInterval(() => { _pcMark(); _pcSize(); _pcStats(); _pcReads(); }, 300);
window.addEventListener('resize', _pcSize);

// The menu is always there, so "open the menu" (from Back, and from pages opened out of it) means the Setup page
openMenu = function () { if (_openPage !== 'setup') openPage('setup'); };
_NAV_NAMES.setup = 'Setup';
{ const o = _navLabel; _navLabel = function () { o();
  document.querySelectorAll('.pg-back').forEach(b => { const t = b.lastChild; if (!t) return; if (/^(Menu|Map)$/.test(t.textContent)) t.textContent = _openPage === 'setup' || t.textContent === 'Menu' ? 'Setup' : 'Fly'; }); }; }
{ const o = pgBack; pgBack = function (close) { o(close); _navLabel(); _pcMark(); }; }

// ── Top bar ──
{ const s = $c('div'); s.id = 'pc-stats'; $id('topbar').appendChild(s); }
const _tx = (h, cls, v) => `<span>${h} <b class="${cls}">${v}</b></span>`;
function _pcStats() {
  const v = vehicles.get(activeSysId), up = v && _linkUp(), p = tele.battPct, left = $id('h-btime').textContent, loss = v ? _blkLoss(v) : null; let h = '';
  if (v) {
    if (tele.gpsFix < 3) h += _tx('GPS', 'bad', 'No fix');
    if (p != null || tele.volts != null) h += `<button onclick="openPage('aircraft')" title="Batteries">` + _tx('Battery', p == null ? '' : p > 30 ? '' : p > 15 ? 'warn' : 'bad', p != null ? p + '%' : tele.volts.toFixed(1) + ' V') + '</button>';
    h += left && left !== '—' ? _tx('Time left', '', _esc(left)) : tele.armedAt ? _tx('Flying', '', _mmss(Date.now() - tele.armedAt)) : '';
  }
  if (window.wxStat) h = wxStat() + h;
  h += `<button onclick="openPage('conn')" title="Connection">` + _tx('Link', !v ? '' : !up ? 'bad' : loss > 20 ? 'warn' : 'good', !v ? 'None yet' : !up ? 'Lost' : loss > 20 ? 'Weak' : 'Good') + '</button>';
  const e = $id('pc-stats'); if (e._h !== h) { e._h = h; e.innerHTML = h; }
  PC.linked(!!up, !!(v && v.armed && up));
}

// ── Fly: height, speed, home. The rest under More readings ──
document.querySelector('#hc .hc-lbl').textContent = 'Height';
{ const o = _renderHud; _renderHud = function () { o.apply(this, arguments); if (!_fl.rv) { _txt('hc-spd-lbl', 'Speed'); _txt('hc-spd-unit', 'km/h'); } }; }
{ const e = $c('div', 'ovl', '<button class="pc-btn" aria-expanded="false">More readings</button><div id="pc-reads"></div>'); e.id = 'pc-more'; $id('main').appendChild(e);
  const set = on => { e.classList.toggle('open', on); const b = e.firstChild; b.textContent = on ? 'Hide readings' : 'More readings'; b.setAttribute('aria-expanded', on); try { localStorage.setItem('pc.reads', on ? 1 : ''); } catch {} _pcReads(); };
  e.firstChild.onclick = () => set(!e.classList.contains('open')); setTimeout(() => { try { if (localStorage.getItem('pc.reads')) set(true); } catch {} }, 0); }
const PC_READS = [['Voltage', () => tele.volts != null ? tele.volts.toFixed(1) + ' V' : null], ['Current', () => tele.currentA != null ? tele.currentA.toFixed(1) + ' A' : null], ['Climb', () => tele.climbRate != null ? (tele.climbRate > 0 ? '+' : '') + tele.climbRate.toFixed(1) + ' m/s' : null],
  ['Heading', () => tele.hdg != null ? String(Math.round(tele.hdg) % 360).padStart(3, '0') + '°' : null], ['Ground speed', () => tele.groundspeed != null ? (tele.groundspeed * 3.6).toFixed(0) + ' km/h' : null],
  ['Wind', () => tele.windSpd > 0.3 ? (tele.windSpd * 3.6).toFixed(0) + ' km/h from ' + faCompass(tele.windDir) : null], ['Satellites', () => tele.mavType >= 0 ? String(tele.gpsSats || 0) : null],
  ['Next waypoint', () => { const c = (tele.missionItems || []).find(x => x.seq === tele.wpCur); if (!c || tele.lat == null || !/AUTO/.test(tele.modeName || '')) return null; const [a, u] = _distTxt(haversineDist(tele.lat, tele.lon, c.lat, c.lon)); return tele.wpCur + ' in ' + a + ' ' + u; }]];
function _pcReads() {
  if (!$id('pc-more').classList.contains('open')) return;
  const rows = PC_READS.map(([n, f]) => [n, f()]).concat(_blk.panel.map(k => { const b = BLOCK[k], x = _blkVal(b); return [b.name, x == null ? null : Array.isArray(x) ? x.join(' ') : x + (b.unit ? ' ' + b.unit : '')]; })).filter(r => r[1] != null || !vehicles.size);
  const h = rows.map(([n, x]) => `<div><span>${_esc(n)}</span><b>${_esc(x == null ? '—' : x)}</b></div>`).join('') + '<button onclick="blkPick()">Choose what shows here</button>', e = $id('pc-reads');
  if (e._h !== h) { e._h = h; const y = e.scrollTop; e.innerHTML = h; e.scrollTop = y; }
}
$id('follow-btn').title = 'Keep the aircraft in the middle';

// ── Setup: everything else, in two groups ──
const PC_SETUP = [['On the aircraft', [['cal', 'Calibrate', 'Compass and level'], ['radio', 'Radio Calibration', 'Sticks and switches'], ['fmodes', 'Flight Modes', 'What the mode switch does'], ['servos', 'Servo Output', 'Function, reverse, trim'], ['failsafe', 'FailSafe', 'Lost radio, low battery'], ['battmon', 'Battery Monitor', 'Voltage and current'], ['motors', 'Motor Test', 'Spin one at a time'], ['serial', 'Serial Ports', 'What’s plugged in where'], ['tune', 'Tuning', 'How it handles'], ['params', 'Parameters', 'Every setting on it'], ['osd', 'OSD', 'What your goggles show']]],
  ['In the app', [['conn', 'Connection'], ['aircraft', 'Aircraft', 'Names and batteries'], ['voice', 'Voice', 'What it says out loud'], ['offline', 'Offline maps', 'For flying without signal'], ['logs', 'Logs', 'Messages and downloads'], ['settings', 'Settings', 'Everything else']]]];
$id('page-settings').insertAdjacentHTML('beforebegin', '<section class="page" id="page-setup"><div class="pg-body"><div class="su"><div class="su-h"><h1>Setup</h1><button onclick="findOpen()">Search for any setting</button></div><div id="su-l"></div><div class="su-f"><button class="pc-link" onclick="rebootFromSetup()">Restart the flight controller</button><button class="pc-link" id="su-v" onclick="openPage(\'update\')"></button></div></div></div></section>');
function _pcSetup() {
  const by = Object.fromEntries(_menuItems().map(i => [i[0], i]));
  const u = _upd.avail && _updPrefs.skip !== _upd.ver, ue = $id('su-v'); ue.textContent = u ? 'Update ready: ' + _upd.ver : 'AeroNav for PC ' + _updCur() + ' · Updates'; ue.classList.toggle('on', u);
  const h = PC_SETUP.map(([g, l]) => `<section style="margin-bottom:16px"><h2>${g}</h2><div class="su-g">` + l.map(([k, n, s]) => { const m = by[k], bad = m && /warn|bad/.test(m[3] || ''); const sub = k === 'conn' || bad ? m[2] : s;
    return `<button onclick="openPage('${k}')">${_pcIcon(MENU_ICONS[k] || MENU_ICONS.settings, 28)}<span><b>${n}</b><small class="${bad ? m[3] : ''}">${_esc(sub)}</small></span></button>`; }).join('') + '</div></section>').join('');
  const e = $id('su-l'); if (e._h !== h) { e._h = h; e.innerHTML = h; }
}
{ const o = openPage; openPage = function (n) { if (n === 'setup') _pcSetup(); if (n !== 'video' && _pcV.view) exitVideoFull(); const r = o.apply(this, arguments); if (n === 'conn') _pcUsb(); _pcMark(); _navLabel(); return r; }; }
setInterval(() => { if (_openPage === 'setup') _pcSetup(); }, 1000);
{ const o = _findIndex; _findIndex = function () { return o().filter(x => !/^(Lock screen numbers|Vibrate on warnings)$/.test(x.name)); }; }

// ── Flights: click one and it plays on the map beside the list ──
let _pcFull = false;
{ const o = flOpenReport; flOpenReport = function (id) { if (_openPage === 'flights' && !_pcFull) { flReview(id, 'flights'); return; } return o.apply(this, arguments); }; }
function _pcList() { closePage(); $id('page-flights').classList.add('open'); _openPage = 'flights'; document.body.classList.add('pc-flights'); renderFlights(); _pcSize(); }
{ const o = flReview; flReview = function (id) { document.body.classList.add('pc-flights'); _pcSize(); const r = o.apply(this, arguments); if (_fl.rv) _pcList(); return r; }; }
{ const o = renderFlights; renderFlights = function () { o.apply(this, arguments); document.querySelectorAll('#fl-list .fl-item').forEach(e => { const m = e.querySelector('.fl-main'); e.classList.toggle('pc-on', !!_fl.rv && (m.getAttribute('onclick') || '').includes("'" + _fl.rv.id + "'")); }); }; }
{ const b = $c('button', 'pc-link', 'Recording and backup'); b.id = 'pc-fl-more'; b.onclick = () => { b.textContent = $id('page-flights').classList.toggle('pc-all') ? 'Hide recording and backup' : 'Recording and backup'; }; $id('fl-open').after(b); }
function pcReport() { const id = _fl.rv && _fl.rv.id; if (!id) return; flCloseReview(); _pcFull = true; try { flOpenReport(id); } finally { _pcFull = false; } }
{ const x = document.querySelector('.fl-rv-exw'), b = $c('button', 'fl-rv-b', 'Full report'); b.onclick = pcReport; x.parentNode.insertBefore(b, x); $id('fl-rv-back').style.display = 'none'; const c = document.querySelector('#fl-rv .x-btn'); if (c) c.style.display = 'none'; }

// ── Connection: USB ──
let _pcSt = null;
document.querySelector('#page-conn .note.plain').outerHTML = '<div class="note plain">Wi-Fi connects by itself: join the radio’s Wi-Fi, or your home Wi-Fi if the radio is on it.</div><div class="card-t" style="margin-top:14px">PLUGGED IN BY USB</div><div id="pc-usb"></div>';
let _pcBaud = 57600;
function _pcUsb() {
  const e = $id('pc-usb'), s = _pcSt; if (!e) return; let h = '';
  if (s) { h = s.ports.map(p => { const on = p.st === 'on', li = p.st === 'listen', sub = on ? (s.heard ? 'Connected' : 'Open, waiting for the aircraft…') : li ? 'Listening. It connects when the aircraft talks' : p.st === 'other' ? 'No aircraft on this one' : p.st === 'hand' ? 'Off until you plug it in again' : 'USB serial device';
      return `<div class="row"><span class="lab"><b>${_esc(p.name || p.path)}</b><small>${sub}</small></span><span class="pc-usb">` +
      (on || li ? `<button class="pg-btn" data-p="${_plEsc(p.path)}" onclick="PC.usbClose(this.dataset.p)">${on ? 'Disconnect' : 'Stop'}</button>` : (p.fc ? '' : `<select aria-label="Speed" onchange="_pcBaud=+this.value">${[57600, 115200, 230400, 460800, 921600, 420000, 400000].map(b => `<option${b === (_pcBaud || 57600) ? ' selected' : ''}>${b}</option>`).join('')}</select>`) + `<button class="pg-btn" data-p="${_plEsc(p.path)}" onclick="PC.usbOpen(this.dataset.p,${p.fc ? 115200 : '_pcBaud'})">Connect</button>`) + '</span></div>'; }).join('') ||
      '<div class="note plain">Nothing yet. Plug in a flight controller or a radio and it connects by itself.</div>';
    if (s.err) h += `<div class="note amber">${_esc(s.err)}</div>`; if (s.udp) h += `<div class="note amber">${_esc(s.udp)}</div>`; }
  if (e._h !== h) { e._h = h; e.innerHTML = h; }
}

// ── Video ────────────────────────────────────────────────────────────────────
// Three ways in, one <video>: a USB device (VRX, capture card), or pictures from the network that the PC's own decoder
// turns into a stream. A VRX just appears: anything plugged in while the app runs, anything you've used before, and
// anything that's plainly a receiver or capture card. Never the laptop's own camera.
const _pcV = { view: false, stream: null, kind: '', dev: '', gen: null, w: null, dec: null, cfg: '', needKey: true, busy: false, rec: null, win: null, msg: '', auto: true, seen: null, last: 0, ts: 0 };
const PCV_KEY = 'pc.video', _pcVs = (() => { try { return JSON.parse(localStorage.getItem(PCV_KEY)) || {}; } catch { return {}; } })(); _pcVs.known = _pcVs.known || []; _pcVs.at = _pcVs.at || {};
const _pcvSave = () => { try { localStorage.setItem(PCV_KEY, JSON.stringify(_pcVs)); } catch {} };
const VRX = /capture|hdmi|uvc(?!.*cam)|usb ?video|usb3\.?0 (?:video|hd)|av to usb|video grabber|grabber|easy ?cap|macro ?silicon|cam ?link|elgato|magewell|avermedia|vrx|walksnail|ascent|caddx|avatar|hdzero|\bdji\b|skydroid|eachine|rotg|usb2\.0 pc camera|openipc|goggles/i;
const OWNCAM = /integrated|built-?in|facetime|front|rear|\bir\b|infrared|obs virtual|virtual cam|windows hello|laptop/i;
const PCV_NET = [['udp', 'Network video (OpenIPC, OpenHD, Raspberry Pi)', 'Port', '5600'], ['herelink', 'Herelink', 'Address', 'rtsp://192.168.43.1:8554/fpv_stream'], ['siyi', 'SIYI', 'Address', 'rtsp://192.168.144.25:8554/main.264'],
  ['rtsp', 'Any RTSP address', 'Address', 'rtsp://'], ['mjpeg', 'MJPEG address', 'Address', 'http://'], ['gst', 'GStreamer pipeline', 'Pipeline, as in Mission Planner', 'udpsrc port=5600 buffer-size=90000 ! application/x-rtp ! rtph264depay ! avdec_h264 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink']];
{
  const v = $c('video'); v.id = 'pc-vid'; v.muted = true; v.autoplay = true; v.playsInline = true; v.disablePictureInPicture = true; v.title = 'Make the video big'; v.onclick = () => { if (!_pcV.view) pcGo('video'); }; $id('main').insertBefore(v, $id('main').firstChild);
  const o = $c('div', '', '<button class="pc-btn" aria-expanded="false">Video options</button><div id="pc-vp"></div>'); o.id = 'pc-vo'; $id('main').appendChild(o); const rb = $c('button', 'pc-btn rec-b', '<i></i><span>Record</span>'); rb.id = 'pc-rec'; rb.onclick = recToggle; o.appendChild(rb); o.firstChild.onclick = () => { const on = o.classList.toggle('open'); o.firstChild.setAttribute('aria-expanded', on); if (on) _pcvMenu(); };
  const n = $c('div', '', '<b id="pc-nv-t">No video yet</b><span id="pc-nv-s"></span>'); n.id = 'pc-nv'; $id('main').appendChild(n);
}
function enterVideoFull_() { _pcV.view = true; window.onVideoMode(true, true, false); document.body.classList.add('video-ui'); _pcvShow(); }
enterVideoFull = function () { if (_pcUp('missions-drawer') || _openPage || _fl.rv) _pcLeave(); enterVideoFull_(); _pcMark(); };
exitVideoFull = function () { _pcV.view = false; $id('pc-vo').classList.remove('open'); window.onVideoMode(!!_pcV.stream, false, false); _pcvShow(); _pcMark(); };
_vidUiArm = function () {}; videoTap = function () {};
function _pcvShow() {
  const on = !!_pcV.stream, b = document.body.classList;
  b.toggle('video-live', on || _pcV.view); b.toggle('pc-novid', _pcV.view && !on);
  $id('pc-nv-t').textContent = _pcV.msg && _pcV.kind && _pcV.kind !== 'usb' ? 'No picture yet' : 'No video yet';
  $id('pc-nv-s').textContent = _pcV.msg || 'Plug in your VRX or capture card and it appears here by itself. For video over the network, use Video options.';
}
function _pcvAttach(stream, kind) {
  _pcV.stream = stream; _pcV.kind = kind; _pcV.msg = ''; const v = $id('pc-vid'); v.srcObject = stream; v.play().catch(() => {});
  if (_pcV.win && !_pcV.win.closed) { const w = _pcV.win.document.querySelector('video'); if (w) { w.srcObject = stream; w.play().catch(() => {}); } }
  if (!_pcV.view) window.onVideoMode(true, false, false); _pcvShow(); if ($id('pc-vo').classList.contains('open')) _pcvMenu();
}
function _pcvDrop() {                                        // stop showing what's on now
  pcRec(false, 'The video stopped'); const s = _pcV.stream; _pcV.stream = null; _pcV.kind = ''; _pcV.dev = '';
  if (s) s.getTracks().forEach(t => { t.onended = null; t.stop(); });
  if (_pcV.dec) { try { _pcV.dec.close(); } catch {} } _pcV.dec = null; _pcV.gen = null; _pcV.w = null; _pcV.cfg = ''; _pcV.needKey = true;
  $id('pc-vid').srcObject = null; if (!_pcV.view) window.onVideoMode(false, false, false); _pcvShow();
}
// USB
const _pcvId = d => (d.label || '').trim() || d.deviceId;
async function _pcvDevs() { try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch { return []; } }
async function _pcvUsb(d, byHand) {
  _pcvDrop(); PC.vidWant(false); _pcV.msg = 'Starting ' + (d.label || 'the video') + '…'; _pcV.kind = 'usb'; _pcvShow();
  try {
    // Ask for the best it has: capture cards often offer 1080p60 only when asked, and analog receivers 720×576
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: d.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } } });
    _pcV.dev = d.deviceId; _pcvAttach(s, 'usb'); s.getVideoTracks()[0].onended = () => { if (_pcV.stream === s) { _pcvDrop(); showToast('Video unplugged'); _pcvNet(); setTimeout(_pcvScan, 500); } };
    const id = _pcvId(d); if (!_pcVs.known.includes(id)) _pcVs.known = [..._pcVs.known, id].slice(-12); if (byHand) _pcVs.src = 'usb'; _pcvSave(); return true;
  } catch (e) { _pcvDrop(); _pcV.msg = /NotReadable|TrackStart/.test(e.name) ? 'Another program is using ' + (d.label || 'that device') + '. Close it, then unplug the receiver and plug it back in.' : 'Couldn’t start ' + (d.label || 'that device') + '.'; _pcvShow(); if (byHand || _pcV.view) showToast(_pcV.msg); return false; }
}
async function _pcvScan() {
  if (_pcV.busy) return; _pcV.busy = true;
  try {
    const l = await _pcvDevs(), first = !_pcV.seen, was = _pcV.seen || new Set(); _pcV.seen = new Set(l.map(d => d.deviceId));
    if ($id('pc-vo').classList.contains('open')) _pcvMenu();
    if (_pcV.stream || !_pcV.auto) return;
    const fresh = d => !first && !was.has(d.deviceId), pick = l.find(d => fresh(d) && !OWNCAM.test(d.label)) || l.find(d => _pcVs.known.includes(_pcvId(d)) && !OWNCAM.test(d.label)) || l.find(d => VRX.test(d.label) && !OWNCAM.test(d.label));
    if (pick && await _pcvUsb(pick)) { if (!first) showToast('Video: ' + (pick.label || 'USB receiver').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)/i, '')); }
  } finally { _pcV.busy = false; }
}
if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', () => { clearTimeout(_pcvScan.t); _pcvScan.t = setTimeout(_pcvScan, 600); });
// Network
function _pcvNet() { if (_pcVs.src && _pcVs.src !== 'usb') return pcvStart(_pcVs.src, _pcVs.at[_pcVs.src], true); _pcV.auto = true; PC.vidAuto(); PC.vidWant(!_pcV.stream); }
function pcvStart(src, at, quiet) {
  const p = PCV_NET.find(x => x[0] === src); if (!p) return; at = String(at || p[3]).trim();
  _pcvDrop(); _pcV.auto = false; _pcVs.src = src; _pcVs.at[src] = at; _pcvSave(); _pcV.kind = src; _pcV.msg = 'Connecting…'; _pcvShow();
  PC.vidWant(true); PC.vidStart(src === 'herelink' || src === 'siyi' ? 'rtsp' : src, at);
}
function pcvAuto() { _pcvDrop(); _pcVs.src = ''; _pcvSave(); _pcV.msg = ''; _pcV.auto = true; _pcV.seen = null; _pcvNet(); _pcvShow(); _pcvScan(); }
function _pcvStatus(t, stop, auto) {
  if (auto) return;                                          // listening on 5600 in the background: say nothing
  _pcV.msg = t; if (t && _pcV.stream && _pcV.kind !== 'usb') { const k = _pcV.kind; _pcvDrop(); _pcV.kind = k; _pcV.msg = t; } _pcvShow(); if (stop && t && !_pcV.view) showToast(t);
}
async function _pcvFrame(kind, key, codec, data) {
  if (_pcV.kind === 'usb') return;
  if (!_pcV.gen) { const g = new MediaStreamTrackGenerator({ kind: 'video' }); _pcV.gen = g; _pcV.w = g.writable.getWriter(); _pcV.first = true; }
  const w = _pcV.w, show = f => { if (_pcV.w !== w) { f.close(); return; } if (_pcV.first) { _pcV.first = false; _pcvAttach(new MediaStream([_pcV.gen]), _pcV.kind || 'udp'); } _pcV.last = Date.now(); if (w.desiredSize <= 0) { f.close(); return; } w.write(f).catch(() => {}); };
  const ts = _pcV.ts = Math.max(_pcV.ts + 1, Math.round(performance.now() * 1000));
  if (kind === 'jpeg') { try { const b = await createImageBitmap(new Blob([data], { type: 'image/jpeg' })); show(new VideoFrame(b, { timestamp: ts })); b.close(); } catch {} return; }
  if (!_pcV.dec || _pcV.cfg !== codec && key) {
    if (!key) return;
    if (_pcV.dec) try { _pcV.dec.close(); } catch {}
    const cfg = { codec, optimizeForLatency: true }; _pcV.cfg = codec;
    if (kind === 'h265' && !_pcV.h265) { const ok = await VideoDecoder.isConfigSupported(cfg).then(r => r.supported, () => false); if (!ok) { _pcvDrop(); _pcV.msg = 'This PC can’t play H.265 video. Set the camera or link to H.264 if you can.'; _pcvShow(); return; } _pcV.h265 = true; _pcV.cfg = ''; return; }
    const d = _pcV.dec = new VideoDecoder({ output: show, error: () => { if (_pcV.dec === d) { _pcV.dec = null; _pcV.cfg = ''; } } }); d.configure(cfg);
  }
  const d = _pcV.dec; if (d.state !== 'configured') return;
  if (d.decodeQueueSize > 8 && !key) { _pcV.skip = true; return; }                          // this PC can't keep up: jump ahead at the next whole picture instead of falling behind
  if (_pcV.skip) { if (!key) return; _pcV.skip = false; }
  try { d.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: ts, data })); } catch { _pcV.dec = null; _pcV.cfg = ''; }
}
setInterval(() => { if (_pcV.gen && _pcV.stream && _pcV.last && Date.now() - _pcV.last > 5000) { const k = _pcV.kind; _pcvDrop(); if (!_pcV.auto) { _pcV.kind = k; _pcV.msg = 'The video stopped. Waiting for it to come back…'; } _pcvShow(); _pcV.last = 0; } }, 1000);
// Options
async function _pcvMenu() {
  const l = await _pcvDevs(), cur = _pcV.kind === 'usb' ? 'usb:' + _pcV.dev : _pcVs.src && _pcVs.src !== 'usb' ? _pcVs.src : 'auto', sel = _pcvMenu.sel || cur, p = PCV_NET.find(x => x[0] === sel), e = $id('pc-vp');
  const opt = (v, t) => `<option value="${_plEsc(v)}"${v === sel ? ' selected' : ''}>${_esc(t)}</option>`;
  e.innerHTML = '<label>Video from<select id="pcv-s"><option value="auto"' + (sel === 'auto' ? ' selected' : '') + '>Whatever is plugged in</option>' + (l.length ? '<optgroup label="USB">' + l.map((d, i) => opt('usb:' + d.deviceId, (d.label || 'Video device ' + (i + 1)).replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)/i, ''))).join('') + '</optgroup>' : '') + '<optgroup label="Network">' + PCV_NET.map(x => opt(x[0], x[1])).join('') + '</optgroup></select></label>' +
    (p ? `<label>${p[2]}${sel === 'gst' ? `<textarea id="pcv-a" spellcheck="false">${_esc(_pcVs.at[sel] || p[3])}</textarea>` : `<input id="pcv-a" spellcheck="false" value="${_plEsc(_pcVs.at[sel] || p[3])}">`}</label>` + (sel === 'gst' && !PC.gst() ? '<label>This one needs GStreamer installed on the PC.</label>' : '') + '<button class="go" id="pcv-go">Connect</button>' : '') +
    (_pcV.stream ? '<button class="it" onclick="pcPop()">Move to another screen</button>' : '') + `<div class="it sw-r" onclick="recAuto()"><span>Record every flight</span><button class="sw rec-s${_rec.auto ? ' on' : ''}" aria-label="Record every flight"></button></div>` + '<button class="it" onclick="PC.showFolder()">Open the recordings folder</button>';
  $id('pcv-s').onchange = ev => { const v = ev.target.value; _pcvMenu.sel = v; if (v === 'auto') { _pcvMenu.sel = null; pcvAuto(); } else if (v.startsWith('usb:')) { _pcvMenu.sel = null; const d = l.find(x => 'usb:' + x.deviceId === v); _pcV.auto = true; _pcvUsb(d, true).then(_pcvMenu); return; } _pcvMenu(); };
  const go = $id('pcv-go'); if (go) { go.onclick = () => { _pcvMenu.sel = null; pcvStart(sel, $id('pcv-a').value); $id('pc-vo').classList.remove('open'); }; $id('pcv-a').addEventListener('keydown', k => { if (k.key === 'Enter' && sel !== 'gst') go.onclick(); }); }
}
// Recording: rec.js decides when, this writes the stream as it comes
recDev = { can: () => true, stop: () => pcRec(false), start: name => {
  if (!_pcV.stream || _pcV.rec) return 'No video to record';
  const t = ['video/x-matroska;codecs=avc1', 'video/webm;codecs=h264', 'video/webm;codecs=vp8'].find(x => MediaRecorder.isTypeSupported(x)), f = PC.recOpen(name + (/matroska/.test(t) ? '.mkv' : '.webm')); if (!f) return 'Couldn’t create the video file';
  const set = _pcV.stream.getVideoTracks()[0].getSettings(), v = $id('pc-vid'), w = v.videoWidth || set.width || 1280, h = v.videoHeight || set.height || 720, track = _pcV.stream.getVideoTracks()[0].clone();
  const r = _pcV.rec = new MediaRecorder(new MediaStream([track]), { mimeType: t, videoBitsPerSecond: 12e6 }); let q = Promise.resolve(); r._why = '';
  r.ondataavailable = e => { q = q.then(async () => { if (e.data.size) PC.recWrite(new Uint8Array(await e.data.arrayBuffer())); }); };
  r.onstop = () => { track.stop(); q.then(() => { if (r._why === 'disk') return; PC.recClose(); window.onRec('saved', Android.backupFolder() + (r._why ? '\n' + r._why : '')); }); };
  r.onerror = () => { r._why = 'The recording stopped'; pcRec(false); };
  r.start(1000); setTimeout(() => window.onRec('on', w + 'x' + h), 0); return '';
} };
function pcRec(on, why) { if (on) { recStart('hand'); return; } const r = _pcV.rec; _pcV.rec = null; if (r) { r._why = why || r._why; try { r.stop(); } catch { r.onstop(); } } }
function pcPop() {
  if (_pcV.win && !_pcV.win.closed) { _pcV.win.focus(); return; }
  const w = _pcV.win = window.open('about:blank', 'aeronav-video'); if (!w) return;
  w.document.title = 'AeroNav video'; w.document.body.style.cssText = 'margin:0;background:#000;overflow:hidden'; const v = w.document.createElement('video'); v.muted = true; v.autoplay = true; v.style.cssText = 'width:100vw;height:100vh;object-fit:contain;display:block'; v.srcObject = _pcV.stream; w.document.body.appendChild(v); v.play().catch(() => {});
  exitVideoFull(); showToast('Drag it to the other screen, then press F11 there to fill it');
}

// ── Keys. None of them flies anything: modes and arming stay on the buttons ──
window.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
  if (e.ctrlKey && /^[1-5]$/.test(e.key)) { e.preventDefault(); pcGo(PC_TABS[e.key - 1][0]); } else if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); findOpen(); }
  else if (e.key === 'Escape') { if (typing) document.activeElement.blur(); if (_pcV.view && !document.querySelector('.open#blk-modal,.open#fnd')) { pcGo('fly'); return; } window.onBack(); _navLabel(); _pcMark(); }
});
document.addEventListener('contextmenu', e => { if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) e.preventDefault(); });

// ── From the PC side ──
PC.on((t, ...a) => {
  if (t === 'data') window.onUdpData(a[0], a[1]);
  else if (t === 'vf') _pcvFrame(...a);
  else if (t === 'vs') _pcvStatus(...a);
  else if (t === 'vfound') { if (!_pcV.stream && _pcV.auto) PC.vidWant(true); }
  else if (t === 'ready') { window.onGCSReady(a[0], a[1], a[2], false); }
  else if (t === 'up') window.onUdpStatus(true);
  else if (t === 'usb') showToast(a[0] ? 'Connected by USB' : 'USB unplugged. Listening on Wi-Fi again');
  else if (t === 'state') { _pcSt = a[0]; if (_openPage === 'conn') _pcUsb(); if (a[0].udp && _pcSt._t !== a[0].udp) addLog(a[0].udp, 4); }
  else if (t === 'file') window.onFileResult(...a);
  else if (t === 'upd') window.onUpdateStatus(a[0], a[1]);
  else if (t === 'upd-found') window.onUpdateAvailable(a[0], a[1]);
  else if (t === 'folder') window.onBackupFolder(a[0]);
  else if (t === 'rec-failed') { { const r = _pcV.rec; _pcV.rec = null; if (r) { r._why = 'disk'; try { r.stop(); } catch {} } } window.onRec('fail', 'The recording stopped: couldn’t write the file'); }
});
PC.ready(); _pcvNet(); setTimeout(_pcvScan, 800); _pcMark(); _pcvShow();
// ── Plan: the side panel can go, for the whole width of the map ──
{ const b = $c('button', '', ''); b.id = 'pl-hide'; $id('main').appendChild(b); let wide = false; try { wide = localStorage.getItem('pc.plWide') === '1'; } catch {}
  const show = () => { document.body.classList.toggle('pl-wide', wide); b.textContent = wide ? '‹' : '›'; b.title = wide ? 'Show the mission' : 'Bigger map'; b.setAttribute('aria-label', b.title); setTimeout(() => map.invalidateSize(), 30); };
  b.onclick = e => { e.stopPropagation(); wide = !wide; try { localStorage.setItem('pc.plWide', wide ? '1' : '0'); } catch {} show(); }; b.addEventListener('dblclick', e => e.stopPropagation()); show();
  setInterval(() => document.body.classList.toggle('pc-ac', vehicles.size > 0), 500); }

var _pcEnd = true;   // everything above loaded: the update check (pgup.js) looks for this
