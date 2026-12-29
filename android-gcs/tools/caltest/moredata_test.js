// More flight data: 5 Hz detail, target vs actual (tuning), servos, cells, ESC, packet loss.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const bin = fs.readFileSync('/home/claude/logsamples/synthetic.bin').toString('base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 1180, height: 820 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);
  await page.evaluate(() => { localStorage.removeItem('gcs.flights'); delete Android.logOpen; });

  console.log('▶ .bin import: 5 Hz detail + targets');
  const id = await page.evaluate(async b64 => { const r = await _floRun(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), 'synthetic.bin', 'review', { name: 'CODx' }); return r.id; }, bin);
  await sleep(500);
  const st = await page.evaluate(async i => { const d = _flLoad(i), det = await flDetailGet(i); return { light: d.samples.length, lstep: d.step, det: det && det.samples.length, dstep: det && det.step, w: det && det.samples[1000].length, row: det && det.samples[1000].slice(25) }; }, id);
  check('light track once a second, detail 5 a second in IndexedDB', Math.abs(st.light - 506) <= 3 && Math.abs(st.det - 2526) <= 12 && st.dstep === 0.2 && st.lstep === 1, JSON.stringify({ l: st.light, d: st.det, s: st.dstep }));
  check('46 fields per sample + 3 ESC lists, extras filled from CTUN/NTUN/RCOU/BCL/ESC', st.w === 49 && st.row[1] != null && st.row[4] != null && st.row[5] != null && st.row[8] != null && st.row[9] != null && st.row[13] > 1000, JSON.stringify(st.row));
  await page.evaluate(i => flOpenReport(i), id);
  await page.waitForFunction(() => _fr.d && _fr.d.detail, null, { timeout: 8000 }).catch(() => {});
  const rp = await page.evaluate(() => ({ det: !!_fr.d.detail, n: _fr.d.samples.length, tune: $id('fr-tune').textContent, show: $id('fr-tune-card').style.display !== 'none', batt: $id('fr-batt').textContent, mot: $id('fr-mot').textContent, nav: $id('fr-nav').textContent,
    charts: [...document.querySelectorAll('#fr-charts .fr-ch b')].map(b => b.textContent), a: { roll: _fr.a.tune.roll, alt: _fr.a.tune.alt, as: _fr.a.tune.as, sv: _fr.a.tune.servos } }));
  check('report switches to the 5 Hz detail', rp.det && rp.n > 2000, rp.n);
  check('tuning card: roll/pitch/airspeed/height vs target', rp.show && /Roll vs target±\d/.test(rp.tune) && /Airspeed vs target±/.test(rp.tune) && /Height vs target±/.test(rp.tune), rp.tune.slice(0, 220));
  check('height held ±2.1 m (3 m sine round 100 m)', rp.a.alt && Math.abs(rp.a.alt.rms - 2.12) < 0.25, rp.a.alt && rp.a.alt.rms.toFixed(2));
  check('airspeed ±1.06 m/s (1.5 m/s sine round 28)', rp.a.as && Math.abs(rp.a.as.rms - 1.06) < 0.15, rp.a.as && rp.a.as.rms.toFixed(2));
  check('roll: 0.3 s lag shows as a few degrees, worst near the hard bank', rp.a.roll && rp.a.roll.rms > 0.5 && rp.a.roll.rms < 6 && rp.a.roll.worst > 10, rp.a.roll && JSON.stringify([rp.a.roll.rms.toFixed(2), rp.a.roll.worst.toFixed(1), rp.a.roll.worstT]));
  check('servo channels that moved are listed', rp.a.sv.length >= 2 && rp.a.sv[0].ch === 1 && rp.a.sv[0].hi === 1900, JSON.stringify(rp.a.sv.map(x => [x.ch, x.lo, x.hi, Math.round(x.sat * 1000) / 10])));
  check('power: lowest cell, hottest ESC, RPM', /Lowest cell3\.\d\d V/.test(rp.batt) && /Motor11,\d{3}12,5007\d35\.0/.test(rp.mot), rp.batt.slice(-120) + ' ' + rp.mot);
  check('charts: roll/pitch/airspeed/height targets, servos, cell, ESC, RPM', ['Roll: target vs actual', 'Pitch: target vs actual', 'Airspeed: target vs actual', 'Height: target vs actual', 'Servo outputs', 'Lowest cell', 'ESC temperature', 'Motor RPM'].every(t => rp.charts.includes(t)), rp.charts.join(', '));
  check('samples row says 5 per second', /Samples\d+ · 5 per second/.test(rp.nav), rp.nav.slice(-60));
  await page.evaluate(() => { const ch = [...document.querySelectorAll('#fr-charts .fr-chart')].find(c => /Roll: target/.test(c.textContent)); ch.scrollIntoView({ block: 'start' }); frZoomTo(280, 320); frCursor(300); });
  await sleep(300);
  await page.screenshot({ path: path.join(__dirname, 'moredata_tuning.png') });
  await page.evaluate(() => $id('fr-tune-card').scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(__dirname, 'moredata_card.png') });

  console.log('▶ replay uses the detail');
  await page.evaluate(i => flReview(i, 'report'), id);
  await page.waitForFunction(() => _fl.rv && _fl.rv.d.detail, null, { timeout: 8000 }).catch(() => {});
  check('replay track at 5 Hz, roll-error colour option', await page.evaluate(() => _fl.rv.d.samples.length > 2000 && [...$id('fl-rv-col').options].some(o => o.value === 'rollErr') && [...$id('fl-rv-col').options].some(o => o.value === 'escT')));
  await page.evaluate(() => flCloseReview());

  console.log('▶ .bin → .tlog carries targets and servos');
  await page.evaluate(async b64 => { await _floRun(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), 'synthetic.bin', 'tlog', {}); }, bin);
  const tb = await page.evaluate(() => { let s = ''; const a = _flo.lastTlog; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); });
  fs.writeFileSync('/tmp/md.tlog', Buffer.from(tb, 'base64'));
  const py = execFileSync('python3', ['-I', '-c', `
from pymavlink import mavutil
m=mavutil.mavlink_connection('/tmp/md.tlog', dialect='ardupilotmega'); n={'NAV_CONTROLLER_OUTPUT':0,'SERVO_OUTPUT_RAW':0,'BAD_DATA':0}; asp=0; s1=0
while True:
    x=m.recv_match()
    if x is None: break
    t=x.get_type()
    if t in n: n[t]+=1
    if t=='NAV_CONTROLLER_OUTPUT': asp=max(asp, abs(x.aspd_error))
    if t=='SERVO_OUTPUT_RAW': s1=max(s1, x.servo1_raw)
print(n['NAV_CONTROLLER_OUTPUT'], n['SERVO_OUTPUT_RAW'], n['BAD_DATA'], round(asp), s1)`]).toString().trim().split(' ').map(Number);
  check('NAV_CONTROLLER_OUTPUT + SERVO_OUTPUT_RAW at 5 Hz, valid', py[0] > 2500 && py[1] > 2500 && py[2] === 0, py.join(' '));
  check('aspd_error in cm/s like ArduPlane (1.5 m/s → 150)', py[3] >= 140 && py[3] <= 160 && py[4] === 1900, 'max ' + py[3] + ', servo1 max ' + py[4]);

  console.log('▶ live recording at 5 Hz');
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  const frames = await page.evaluate(async () => {
    const got = []; const o = buildFrame; buildFrame = function (id, pl) { if (id === 66) got.push([pl[4], pl[0] | (pl[1] << 8)]); return o.apply(this, arguments); };
    trSet('high'); buildFrame = o; return got;
  });
  check('telemetry rate 5/s asks for faster streams (attitude 10 Hz, position/HUD/servos 5 Hz, status 4 Hz)', JSON.stringify(frames) === JSON.stringify([[10, 10], [6, 5], [11, 5], [2, 4], [3, 5], [12, 2]]), JSON.stringify(frames));
  const live = await page.evaluate(async () => {
    const H = [-26.65, 153.06], m = 1 / 111320;
    Object.assign(tele, { homeLat: H[0], homeLon: H[1], lat: H[0], lon: H[1], altRel: 50, volts: 16.4, battPct: 90, currentA: 12, modeName: 'AUTO', airspeed: 20, groundspeed: 20 });
    __sim.armed = true;
    await new Promise(r => { const t = setInterval(() => { if (_fl.rec.size) { clearInterval(t); r(); } }, 50); });
    const r = [..._fl.rec.values()][0];
    const f32 = (a, b, c, d, e) => { const p = new Uint8Array(26), v = new DataView(p.buffer); [a, b, c, d, e].forEach((x, k) => v.setFloat32(k * 4, x, true)); return p; };
    for (let i = 1; i <= 100; i++) {                               // 20 s at 5 Hz
      tele.lat = H[0] + i * 4 * m; tele.roll = 25 * Math.sin(i / 6); tele.pitch = 3;
      _flNavOn(tele, f32(25 * Math.sin((i + 1) / 6), 4, 2.5, 150, 1.5));   // target roll leads, alt 2.5 m low, airspeed 1.5 m/s slow (cm/s on the wire)
      tele.servos = [0, 1500 + i, 1400, 1700, 1500, 0, 0, 0, 0];
      const bp = new Uint8Array(41); const bv = new DataView(bp.buffer); [4100, 4080, 4105, 4110].forEach((mv, k) => bv.setUint16(10 + k * 2, mv, true)); for (let k = 4; k < 10; k++) bv.setUint16(10 + k * 2, 65535, true);
      _flBattCells(tele, bp);
      tele.escs = [{ at: Date.now(), rpm: 10000, temp: 60 + i / 10 }, { at: Date.now(), rpm: 10200, temp: 58 }];
      r.start -= 200; r.lastT -= 200;
      _flSample(r);
    }
    __sim.armed = false;
    await new Promise(res => { const t = setInterval(() => { if (!_fl.rec.size) { clearInterval(t); res(); } }, 50); });
    await new Promise(res => setTimeout(res, 400));
    const det = await flDetailGet(r.id), d = _flLoad(r.id), s = det && det.samples[50];
    return { id: r.id, fast: det && det.samples.length, light: d.samples.length, s: s && s.slice(25) };
  });
  check('20 s armed → ~100 detail samples, ~20 once-a-second', live.fast >= 95 && live.fast <= 110 && live.light >= 18 && live.light <= 26, JSON.stringify([live.fast, live.light]));
  const L = live.s || [];
  check('live extras: roll×10, target roll, target height = alt + 2.5, target airspeed = 20 + 1.5 (cm/s handled)', L[1] != null && L[4] === 525 && L[5] === 215 && L[6] === 15, JSON.stringify(L.slice(0, 7)));
  check('live extras: lowest cell 4.08 V, hottest ESC, avg RPM, servos', L[8] === 408 && L[9] >= 60 && L[10] === 10100 && L[13] > 1500 && L[14] === 1400, JSON.stringify(L.slice(7)));
  const loss = await page.evaluate(() => {
    const v = { fcSysId: 77, sysid: 77 }, rec = {}; let seq = 0, out = null;
    const t0 = Date.now(), realNow = Date.now;
    for (let k = 0; k < 12; k++) { Date.now = () => t0 + k * 100; for (let j = 0; j < 10; j++) { seq = (seq + (j === 9 ? 2 : 1)) & 255; _seqNote(77, 1, seq); } out = _flExtra(v, rec)[11]; }
    Date.now = realNow; return out;
  });
  check('packet loss from sequence gaps: 1 in 10 lost → ~9%', loss >= 85 && loss <= 100, loss);

  console.log('▶ backup carries the detail');
  const bk = await page.evaluate(async i => {
    const w = []; Android.backupWrite = (n, t) => { w.push([n, t.length, /"detail":/.test(t)]); return true; }; Android.backupFolder = () => 'Flights';
    _flBackupOne(i); await new Promise(r => setTimeout(r, 600));
    const last = w[w.length - 1]; return { n: w.length, detail: last && last[2], big: last && last[1] };
  }, id);
  check('backup file rewritten with the 5 Hz detail in it', bk.n === 2 && bk.detail, JSON.stringify(bk));
  const rs = await page.evaluate(async i => {
    const d = _flLoad(i), det = await flDetailGet(i);
    const text = JSON.stringify(Object.assign({ format: 'aeronav-flight', version: 1 }, d, { id: 'restored1', detail: det }));
    Android.backupRead = () => text; flRestore('x.json', true); await new Promise(r => setTimeout(r, 400));
    const back = await flDetailGet('restored1'); return back && back.samples.length;
  }, id);
  check('restoring puts the detail back', rs > 2000, rs);
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
