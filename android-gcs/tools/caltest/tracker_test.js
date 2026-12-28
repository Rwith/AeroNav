// Antenna tracker output: curved prediction, frames, settings — 2026.12.17.1
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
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
  await page.goto('file://' + html);
  await page.evaluate(() => { try { _bootHide(true); } catch {} });

  console.log('▶ prediction between 1-a-second updates (orbit: 20 m/s, 45° bank, ~41 m radius)');
  const sim1 = await page.evaluate(() => {
    const run = (mode, rate) => {
      _trk.fix = null; _trk.prev = null; _trk.err = { n: 0, e: 0, a: 0, at: 0 };
      const lat0 = -26.65, lon0 = 153.07, V = 20, bank = 45, R = V * V / (9.81 * Math.tan(bank * Math.PI / 180)), w = V / R;
      const mE = 111320 * Math.cos(lat0 * Math.PI / 180);
      const truth = t => { const a = w * t; return { n: R * Math.sin(a), e: R - R * Math.cos(a), vn: V * Math.cos(a), ve: V * Math.sin(a) }; };   // clockwise from heading north
      let maxErr = 0, sum = 0, n = 0, maxJump = 0, last = null;
      for (let k = 0; k <= 200; k++) {
        const t = k / 10;
        if (k % Math.round(10 / rate) === 0) {
          const s = truth(t);
          const v = { lat: lat0 + s.n / 111320, lon: lon0 + s.e / mE, altRel: 100, roll: mode === 'straight' ? 0 : bank, airspeed: V, sysid: 1 };
          if (mode === 'straight') _trk.prev = null;
          trkOnFix(v, s.vn, s.ve, 0, t);
          if (mode === 'straight') _trk.prev = null;
        }
        const p = mode === 'none' ? { lat: _trk.fix.lat, lon: _trk.fix.lon } : trkPredict(t);
        const s = truth(t), pn = (p.lat - lat0) * 111320, pe = (p.lon - lon0) * mE;
        const e = Math.hypot(pn - s.n, pe - s.e);
        if (t >= 2) { maxErr = Math.max(maxErr, e); sum += e; n++; }
        if (last && t >= 2) { const step = Math.hypot(pn - last.n, pe - last.e); maxJump = Math.max(maxJump, step - V * 0.1); }
        last = { n: pn, e: pe };
      }
      return { max: +maxErr.toFixed(2), mean: +(sum / n).toFixed(2), jump: +maxJump.toFixed(2) };
    };
    return { none: run('none', 1), straight: run('straight', 1), curved: run('curved', 1), curved5: run('curved', 5) };
  });
  console.log('    no prediction:', JSON.stringify(sim1.none), ' straight:', JSON.stringify(sim1.straight), ' curved:', JSON.stringify(sim1.curved), ' curved @5Hz:', JSON.stringify(sim1.curved5));
  check('curved prediction far closer than straight-line', sim1.curved.mean < sim1.straight.mean / 3 && sim1.curved.max < 2, JSON.stringify(sim1));
  check('much better than no prediction', sim1.curved.mean < sim1.none.mean / 8);
  check('no jumps when a real update arrives (extra step under 0.5 m)', sim1.curved.jump < 0.5, String(sim1.curved.jump));

  console.log('▶ harder: S-turns, rolling 45° left/right every 6 s, 6 m/s crosswind, 1 update a second');
  const sim2 = await page.evaluate(() => {
    const lat0 = -26.65, lon0 = 153.07, Va = 20, g = 9.81, mE = 111320 * Math.cos(lat0 * Math.PI / 180), wind = { n: 0, e: 6 };
    const bankAt = t => { const ph = t % 12; const tgt = ph < 6 ? 45 : -45; const into = ph < 6 ? ph : ph - 6; return into < 1 ? tgt * into - (ph < 6 ? -45 : 45) * (1 - into) : tgt; };
    // integrate the truth at 1 ms
    const truth = []; let n = 0, e = 0, psi = 0;
    for (let k = 0; k <= 30000; k++) { const t = k / 1000, bank = bankAt(t);
      if (k % 100 === 0) truth.push({ t, n, e, bank, vn: Va * Math.cos(psi) + wind.n, ve: Va * Math.sin(psi) + wind.e });
      psi += g * Math.tan(bank * Math.PI / 180) / Va * 0.001; n += (Va * Math.cos(psi) + wind.n) * 0.001; e += (Va * Math.sin(psi) + wind.e) * 0.001; }
    const run = mode => {
      _trk.fix = null; _trk.prev = null; _trk.err = { n: 0, e: 0, a: 0, at: 0 };
      let sum = 0, cnt = 0, max = 0, maxDeg = 0;
      for (const s of truth) {
        if (Math.abs(s.t - Math.round(s.t)) < 1e-6) {
          const v = { lat: lat0 + s.n / 111320, lon: lon0 + s.e / mE, altRel: 80, roll: mode === 'straight' ? 0 : s.bank, airspeed: Va, sysid: 1 };
          if (mode === 'straight') _trk.prev = null;
          trkOnFix(v, s.vn, s.ve, 0, s.t);
          if (mode === 'straight') _trk.prev = null;
        }
        if (s.t < 3) continue;
        const p = mode === 'none' ? { lat: _trk.fix.lat, lon: _trk.fix.lon } : trkPredict(s.t);
        const er = Math.hypot((p.lat - lat0) * 111320 - s.n, (p.lon - lon0) * mE - s.e);
        sum += er; cnt++; max = Math.max(max, er); maxDeg = Math.max(maxDeg, Math.atan2(er, 100) * 180 / Math.PI);
      }
      return { mean: +(sum / cnt).toFixed(2), max: +max.toFixed(2), worstDegAt100m: +maxDeg.toFixed(1) };
    };
    return { none: run('none'), straight: run('straight'), curved: run('curved') };
  });
  console.log('    no prediction:', JSON.stringify(sim2.none), ' straight:', JSON.stringify(sim2.straight), ' curved:', JSON.stringify(sim2.curved));
  check('S-turns with wind: curved still clearly better than straight', sim2.curved.mean < sim2.straight.mean * 0.7, JSON.stringify(sim2));
  check('worst pointing error at 100 m stays small (under 6°)', sim2.curved.worstDegAt100m < 6, String(sim2.curved.worstDegAt100m));

  console.log('▶ positions arriving 1.2 s late (ELRS buffer): allowed for using the aircraft\'s own clock');
  const lag = await page.evaluate(() => {
    const run = useClock => {
      _trk.fix = null; _trk.prev = null; _trk.err = { n: 0, e: 0, a: 0, at: 0 }; _trkClk.base = []; _trkClk.boot = -1; _trkClk.age = 0;
      const lat0 = -26.65, lon0 = 153.07, V = 20, R = 120, w = V / R, mE = 111320 * Math.cos(lat0 * Math.PI / 180);
      const truth = t => { const a = w * t; return { n: R * Math.sin(a), e: R - R * Math.cos(a), vn: V * Math.cos(a), ve: V * Math.sin(a) }; };
      const bank = Math.atan(V * V / (9.81 * R)) * 180 / Math.PI;
      let sum = 0, cnt = 0, next = 0;
      const arrivals = [];
      for (let k = 0; k <= 30; k++) arrivals.push({ tp: k, rx: k + (k < 3 ? 0.1 : 1.2) });
      for (let i = 0; i <= 330; i++) {
        const t = i / 10;
        while (next < arrivals.length && arrivals[next].rx <= t + 1e-9) {
          const a = arrivals[next++], s = truth(a.tp);
          trkOnFix({ lat: lat0 + s.n / 111320, lon: lon0 + s.e / mE, altRel: 60, roll: bank, airspeed: V, sysid: 1 }, s.vn, s.ve, 0, a.rx, useClock ? a.tp * 1000 + 5000 : undefined);
        }
        if (t < 6 || !_trk.fix) continue;
        const p = trkPredict(t), s = truth(t);
        sum += Math.hypot((p.lat - lat0) * 111320 - s.n, (p.lon - lon0) * mE - s.e); cnt++;
      }
      return +(sum / cnt).toFixed(1);
    };
    return { without: run(false), with: run(true), age: +_trkClk.age.toFixed(2) };
  });
  console.log('    average error: without the clock', lag.without, 'm, with it', lag.with, 'm; measured delay', lag.age, 's');
  check('late positions: prediction catches up (error cut by over 75%)', lag.with < lag.without * 0.25 && Math.abs(lag.age - 1.25) < 0.1, JSON.stringify(lag));

  await page.evaluate(() => { _trkClk.base = []; _trkClk.boot = -1; _trkClk.age = 0; });
  console.log('▶ correction is eased in, not jumped');
  const ease = await page.evaluate(() => {
    _trk.fix = null; _trk.prev = null; _trk.err = { n: 0, e: 0, a: 0, at: 0 };
    const v = { lat: -26.65, lon: 153.07, altRel: 50, roll: 0, airspeed: 15, sysid: 1 };
    trkOnFix(v, 15, 0, 0, 0);
    const before = trkPredict(1.0);
    const v2 = Object.assign({}, v, { lat: -26.65 + 25 / 111320 });       // plane really went 25 m, not 15 m
    trkOnFix(v2, 15, 0, 0, 1.0);
    const at = trkPredict(1.0), later = trkPredict(1.5);
    const d = (a, c) => Math.abs(a.lat - c.lat) * 111320;
    return { atUpdate: +d(at, before).toFixed(2), after05: +((later.lat - (-26.65 + 25 / 111320)) * 111320).toFixed(2) };
  });
  check('on the update the output doesn\'t jump 10 m', ease.atUpdate < 0.5, JSON.stringify(ease));
  check('half a second later it has caught up', Math.abs(ease.after05 - 7.5) < 1.0, JSON.stringify(ease));

  console.log('▶ holds and stops');
  const hold = await page.evaluate(() => {
    _trk.fix = null; _trk.prev = null; _trk.err = { n: 0, e: 0, a: 0, at: 0 };
    trkOnFix({ lat: -26.65, lon: 153.07, altRel: 50, roll: 0, sysid: 1 }, 20, 0, 0, 0);
    const a = trkPredict(2), c = trkPredict(6);
    return Math.abs(a.lat - c.lat) * 111320;
  });
  check('no new data for 2 s → holds the last predicted position', hold < 0.01, String(hold));

  console.log('▶ frames and settings');
  await page.evaluate(() => { window.__trk = []; _trk.on = true; _trk.host = ''; _trk.fix = null;
    trkOnFix({ lat: -26.6512345, lon: 153.0798765, altRel: 123.4, roll: 10, sysid: 7, airspeed: 18 }, 3.5, -12.25, -1.5); });
  await sleep(1100);
  const fr = await page.evaluate(() => ({ n: __trk.length, first: __trk[0], ids: [...new Set(__trk.map(x => x.bytes[5]))] }));
  check('~10 a second to everyone on the Wi-Fi, port 14560', fr.n >= 8 && fr.n <= 12 && fr.first.host === 'bcast' && fr.first.port === 14560, JSON.stringify({ n: fr.n, host: fr.first && fr.first.host }));
  check('MAVLink v1 GLOBAL_POSITION_INT', fr.first.bytes[0] === 0xFE && fr.first.bytes[5] === 33 && fr.first.bytes[1] === 28 && fr.first.bytes[3] === 7, JSON.stringify(fr.first.bytes.slice(0, 6)));
  fs.writeFileSync('/tmp/trk_frames.json', JSON.stringify(await page.evaluate(() => {
    const h = trkHomeFrame(-26.65, 153.07, 7);
    return { pos: __trk[0].bytes, home: [...h] };
  })));
  await page.evaluate(() => openPage('settings')); await sleep(250);
  const ui = await page.evaluate(() => ({ card: /ANTENNA TRACKER/.test(document.body.innerText), on: $id('set-trk').classList.contains('on'), sub: $id('set-trk-sub').textContent }));
  check('Settings card, switch on, says what it\'s doing', ui.card && ui.on && /Sending \d+ a second to everyone on this Wi-Fi, port 14560/.test(ui.sub), JSON.stringify(ui));
  await page.evaluate(() => trkSetHost('10.0.0.20')); await page.evaluate(() => { __trk = []; }); await sleep(400);
  check('fixed address used when set', await page.evaluate(() => __trk.length && __trk.every(x => x.host === '10.0.0.20')));
  await page.evaluate(() => { _trk.fix.t = performance.now() / 1000 - 11; __trk = []; }); await sleep(400);
  check('nothing from the plane for 10 s → stops sending', await page.evaluate(() => __trk.length === 0));
  await page.evaluate(() => trkToggle()); await sleep(100);
  check('switch off', await page.evaluate(() => !_trk.on && !$id('set-trk').classList.contains('on')));
  check('no page errors', !errs.length, errs.join(' | '));
  await page.screenshot({ path: '/tmp/trk_settings.png' });
  await b.close();
  console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
})();
