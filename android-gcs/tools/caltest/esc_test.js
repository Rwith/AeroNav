// Motor RPM and ESC data in the flight review: from logs old and new, live, in the report, replay, CSV and .tlog.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html); await page.addStyleTag({ content: '#toast,.toast{display:none!important}' });
  await page.evaluate(() => { localStorage.removeItem('gcs.flights'); delete Android.logOpen; delete Android.saveFile; });
  const load = async (m, act = 'review') => {
    if (m.startsWith('/')) var f = m; else { f = '/tmp/esc_' + m + '.bin'; execFileSync('python3', ['/home/claude/logsamples/gen_bin.py', f], { env: Object.assign({}, process.env, { ESC: m }) }); }
    return page.evaluate(async ([b64, act, n]) => { const r = await _floRun(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), n, act, { name: 'CODx' }); return r && r.id; }, [fs.readFileSync(f).toString('base64'), act, path.basename(f)]);
  };
  const report = async id => {
    await page.evaluate(i => flOpenReport(i), id);
    await page.waitForFunction(() => _fr.d && _fr.d.detail, null, { timeout: 8000 }).catch(() => {});
    await sleep(150);
    return page.evaluate(() => ({ mot: $id('fr-mot').textContent, rows: [...$id('fr-mot').querySelectorAll('.row')].map(r => r.textContent), mt: [...$id('fr-mot').querySelectorAll('tr')].map(r => [...r.children].map(c => c.textContent).join(',')), wide: [...$id('fr-mot').querySelectorAll('td')].every(c => c.getBoundingClientRect().width > 20) && $id('fr-mot').scrollWidth <= $id('fr-mot').clientWidth, esc: _fr.a.pw.esc, avg: _fr.a.pw.rpmAvg, w: _fr.d.samples[1000].length,
      at: t => 0, s250: _fr.d.samples.find(s => s[0] >= 200).slice(34, 36).concat(_fr.d.samples.find(s => s[0] >= 200).slice(46)), s262: _fr.d.samples.find(s => s[0] >= 250).slice(46), charts: [...document.querySelectorAll('#fr-charts .fr-ch')].map(b => b.textContent) }));
  };
  const lines = (r, t) => (r.charts.find(c => c.startsWith(t)) || '');

  console.log('▶ four motors');
  const id4 = await load('four'); let r = await report(id4);
  check('each motor has its own row', r.mt.length === 5 && r.mt[0] === ',Averagerpm,Toprpm,Hottest°C,PeakA' && /^Motor 4,11,\d{3},12,800,76,11\.8$/.test(r.mt[4]) && r.wide, r.mt.join(' | ') + ' ' + r.wide);
  check('RPM is right (cruise 45% throttle → 11,250 + 0/100/200/300)', JSON.stringify(r.s250[2]) === '[11250,11350,11450,11550]' && r.s250[1] === 11400, JSON.stringify(r.s250));
  check('average current per ESC: 14 A ÷ 4 + 0…3', JSON.stringify(r.s250[4]) === '[35,45,55,65]', JSON.stringify(r.s250[4]));
  check('an ESC that drops out shows a gap, not its last value', r.s262[0][2] === null && r.s262[0][3] === 11550, JSON.stringify(r.s262[0]));
  check('charts: a line for each', ['Motor RPM', 'ESC temperature', 'ESC current'].every(t => (lines(r, t).match(/●/g) || []).length === 4), lines(r, 'Motor RPM') + ' / ' + lines(r, 'ESC current'));
  await page.evaluate(() => $id('fr-mot').parentNode.scrollIntoView({ block: 'center' })); await sleep(200); await page.screenshot({ path: path.join(__dirname, 'esc_card.png') });
  await page.evaluate(() => [...document.querySelectorAll('#fr-charts .fr-chart')].find(c => /^Motor RPM/.test(c.textContent)).scrollIntoView({ block: 'start' })); await sleep(200); await page.screenshot({ path: path.join(__dirname, 'esc_chart.png') });
  const csv = await page.evaluate(async () => { let t; const o = URL.createObjectURL; URL.createObjectURL = x => { t = x; return o(x); }; frExport('csv'); URL.createObjectURL = o; return (await t.text()).split('\n'); });
  const H = csv[0].split(','), row = csv.find(l => l.startsWith('200,')).split(',');
  check('CSV: a column for each', H.length === 25 + 2 + 12 && csv.slice(1, -1).every(l => l.split(',').length === H.length) && row[H.indexOf('rpm_4')] === '11550' && row[H.indexOf('esc_a_2')] === '4.5', H.slice(25).join() + ' ' + row.slice(25).join());
  await page.evaluate(i => flReview(i, 'report'), id4); await page.waitForFunction(() => _fl.rv && _fl.rv.d.detail, null, { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => flSeek(200 / _fl.rv.d.samples[_fl.rv.d.samples.length - 1][0])); await sleep(150);
  const rp = await page.evaluate(() => ({ t: $id('fl-rv-ev').textContent, esc: _fl.rv.tele.escRpms.slice(0, 5), n: _fl.rv.tele.escCount, col: [...$id('fl-rv-col').options].map(o => o.value), fit: $id('fl-rv-ev').scrollWidth <= $id('fl-rv-ev').clientWidth + 1 }));
  check('replay bar shows RPM and ESC temperature', /avg 11,400 rpm · ESC \d\d °C/.test(rp.t), rp.t);
  check('replayed aircraft has all four; track can be coloured by RPM', rp.esc.join() === '11250,11350,11450,11550,' && rp.n === 4 && rp.col.includes('rpm'), JSON.stringify(rp.esc));
  await page.screenshot({ path: path.join(__dirname, 'esc_replay.png') });
  await page.evaluate(() => flCloseReview());

  console.log('▶ .bin → .tlog → review');
  await load('four', 'tlog');
  fs.writeFileSync('/tmp/esc4.tlog', Buffer.from(await page.evaluate(() => { let s = ''; const a = _flo.lastTlog; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); }), 'base64'));
  const py = JSON.parse(execFileSync('python3', ['-I', '-c', `
import json, os
os.environ['MAVLINK20']='1'
from pymavlink import mavutil
m=mavutil.mavlink_connection('/tmp/esc4.tlog', dialect='ardupilotmega'); n=bad=0; best=None; h=0
while True:
    x=m.recv_match()
    if x is None: break
    if x.get_type()=='BAD_DATA': bad+=1
    if x.get_type()=='HEARTBEAT': h+=1
    if x.get_type()=='ESC_TELEMETRY_1_TO_4':
        n+=1
        if n==1300: best=[list(x.rpm), list(x.temperature), list(x.current), list(x.voltage), list(x.totalcurrent)]
print(json.dumps([n,bad,h,best]))`]).toString());
  check('Mission Planner’s reader gets valid ESC messages', py[0] > 2500 && py[1] === 0 && py[2] > 500 && py[3][0].join() === '11250,11350,11450,11550' && py[3][4].join() === '5,5,5,5', JSON.stringify(py));
  r = await report(await load('/tmp/esc4.tlog'));
  check('and it reviews the same', r.mt.length === 5 && JSON.stringify(r.s250[2]) === '[11250,11350,11450,11550]', JSON.stringify(r.s250));
  check('drop-out still a gap', r.s262[0][2] == null, JSON.stringify(r.s262[0]));

  console.log('▶ other set-ups');
  r = await report(await load('one')); check('one ESC: one row, no number', r.mt.length === 2 && /^Motor,11,/.test(r.mt[1]) && !r.rows.length && !/No data/.test(r.mot) && r.s250[1] === 11250, r.mt.join(' | '));
  r = await report(await load('old')); check('old firmware’s ESC1/ESC2', JSON.stringify(r.s250[2]) === '[11250,11350]' && r.s250[3].join() === '50,51' && r.s250[4].join() === '70,70', JSON.stringify(r.s250));
  r = await report(await load('rpm')); check('RPM sensor, new format; the unhealthy one is left out', r.s250[2].slice(0, 1).join() === '11250' && r.s250[1] === 11250 && /Motor RPM in flight/.test(r.mot), JSON.stringify(r.s250) + r.rows.join(' | '));
  r = await report(await load('rpmold')); check('RPM sensor, old format', r.s250[1] === 11250 && !/Motor 2/.test(r.mot), JSON.stringify(r.s250));
  const idN = await load('none'); r = await report(idN);
  check('none: says why, no empty charts', /No motor RPM or ESC data.*bidirectional DShot/.test(r.mot) && !lines(r, 'Motor RPM') && r.w === 46 && !/recorded over/.test(r.mot), r.mot);
  const c0 = await page.evaluate(async () => { let t; const o = URL.createObjectURL; URL.createObjectURL = x => { t = x; return o(x); }; frExport('csv'); URL.createObjectURL = o; return (await t.text()).split('\n')[0].split(',').length; });
  check('CSV unchanged without it', c0 === 25, c0);
  // a flight saved by an older version: average and hottest only
  const old = await page.evaluate(i => { const d = _flLoad(i); d.id = 'oldone'; d.samples.forEach(s => { s[34] = 55; s[35] = 9000; }); localStorage.setItem('gcs.flight.oldone', JSON.stringify(d)); flOpenReport('oldone'); return { m: $id('fr-mot').textContent, c: [...document.querySelectorAll('#fr-charts .fr-ch b')].map(b => b.textContent) }; }, idN);
  check('older saved flights still show what they have', /Motor RPM in flight9,000/.test(old.m) && /Hottest ESC55 °C/.test(old.m) && old.c.includes('Motor RPM') && !old.c.includes('ESC current'), old.m);

  console.log('▶ live');
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  const live = await page.evaluate(() => {
    const esc = (cnt, rpms, temps, amps) => { const u = new Uint8Array(44), d = new DataView(u.buffer); rpms.forEach((r, k) => { const on = r || temps[k]; d.setUint16(k * 2, on ? 1600 : 0, true); d.setUint16(8 + k * 2, (amps[k] || 0) * 100, true); d.setUint16(24 + k * 2, r, true); d.setUint16(32 + k * 2, on ? cnt : 0, true); d.setUint8(40 + k, temps[k]); }); return u; };
    const v = tele, __feed = (id, pl) => handleMAV(id, pl, true), real = Date.now; let t = real(); Date.now = () => t;
    const x = () => { const e = _flExtra(v, null); return [e[9], e[10], ...e.slice(21)]; }, reset = () => { v.escs = []; v.escRpms.fill(null); v.escTemps.fill(null); v.escCount = 0; v.rpmSens = null; };
    const was = v.armed; v.armed = true; const o = {};
    reset(); __feed(11030, esc(1, [9000, 0, 0, 0], [40, 0, 0, 0], [12.3])); o.one = x(); o.n1 = v.escCount;
    reset(); __feed(11030, esc(1, [9000, 9100, 9200, 9300], [0, 0, 0, 0], [])); __feed(11031, esc(1, [5000, 0, 0, 0], [0, 0, 0, 0], [])); o.five = x(); o.n5 = v.escCount;
    t += 6000; o.stale = x();
    reset(); const r = new Uint8Array(8), dv = new DataView(r.buffer); dv.setFloat32(0, 7654.4, true); dv.setFloat32(4, -1, true); __feed(226, r); o.sens = x();
    reset(); o.none = x();
    v.armed = false; __feed(11030, esc(1, [9000, 0, 0, 0], [40, 0, 0, 0], [])); o.dis = x();
    v.armed = was; reset(); Date.now = real; return o;
  });
  check('one ESC: its true RPM, not a quarter of it', JSON.stringify(live.one) === '[40,9000,[9000],[40],[123]]' && live.n1 === 1, JSON.stringify(live.one));
  check('five, RPM only (DShot): all kept and counted', live.five[1] === 8320 && live.five[2].join() === '9000,9100,9200,9300,5000' && live.n5 === 5, JSON.stringify(live.five) + ' ' + live.n5);
  check('silent for 6 s: blank', live.stale[0] == null && live.stale[1] == null && live.stale.length === 2, JSON.stringify(live.stale));
  check('RPM sensor used when no ESC reports', JSON.stringify(live.sens) === '[null,7654,[7654,null],[],[]]', JSON.stringify(live.sens));
  check('none: nothing added; disarmed: temperature only', live.none.length === 2 && live.dis[1] == null && live.dis[0] === 40, JSON.stringify([live.none, live.dis]));
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
