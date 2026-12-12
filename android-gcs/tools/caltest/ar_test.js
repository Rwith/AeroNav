const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await sleep(300);

  console.log('▶ aircraft on the ground 2 m away, GPS wandering ±1.5 m (like the video)');
  // Freeze the sim's own position updates by taking over tele directly.
  const r = await page.evaluate(async () => {
    const H = [-26.65, 153.06], m = 1 / 111320, cosL = Math.cos(H[0] * Math.PI / 180);
    Object.assign(tele, { armed: false, groundspeed: 0, homeLat: H[0], homeLon: H[1], altRel: 0 });
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    const raw = [], sm = [];
    let wN = 0, wE = 0;
    for (let i = 0; i < 120; i++) {           // 120 fixes ≈ 24 s at 5 Hz; slow random-walk wander
      wN = Math.max(-1.5, Math.min(1.5, wN + rnd() * 0.6)); wE = Math.max(-1.5, Math.min(1.5, wE + rnd() * 0.6));
      tele.lat = H[0] + (-2 * Math.cos(Math.PI / 4) + wN) * m;   // 2 m south-west of home + wander
      tele.lon = H[1] + (-2 * Math.sin(Math.PI / 4) + wE) * m / cosL;
      raw.push(bearingDeg(H[0], H[1], tele.lat, tele.lon));
      sm.push(_arTarget(tele).az);
    }
    const spread = a => { const t = a.slice(20); return Math.max(...t) - Math.min(...t); };
    return { raw: spread(raw), sm: spread(sm), tgt: _arTarget(tele) };
  });
  check('raw GPS swings the bearing a lot', r.raw > 40, r.raw.toFixed(1) + '°');
  check('averaged bearing is much steadier (under half of raw)', r.sm < r.raw / 2, r.sm.toFixed(1) + '° vs ' + r.raw.toFixed(1) + '°');
  check('error estimate at 2 m is large', r.tgt.errDeg > 45, r.tgt.errDeg.toFixed(0) + '°');

  console.log('▶ close-range warning and uncertainty ring');
  await page.evaluate(() => openAR());
  await page.evaluate(() => {
    const t = _arTarget(tele);
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: (360 - t.az) % 360, beta: 90 + t.el, gamma: 0, absolute: true }));
  });
  await sleep(300);
  const ui = await page.evaluate(() => ({ hint: document.getElementById('ar-hint').textContent, ring: document.getElementById('ar-ring').style.display, box: document.getElementById('ar-box').style.display }));
  check('hint explains close range', /Close range/.test(ui.hint) && /30 m/.test(ui.hint), ui.hint);
  check('dashed ring shows the possible error', ui.ring !== 'none' && ui.box !== 'none', JSON.stringify(ui));

  console.log('▶ phone jitter is smoothed');
  await page.evaluate(() => {
    Object.assign(tele, { lat: -26.65 + 300 / 111320, lon: 153.06, altRel: 50, armed: true, groundspeed: 0 });
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: 0, beta: 90 + 9, gamma: 0, absolute: true }));
  });
  await sleep(300);
  const jit = await page.evaluate(async () => {
    const xs = [], rawx = [];
    for (let i = 0; i < 60; i++) {
      const a = (i % 2 ? 2 : -2);                 // ±2° shake at ~60 Hz
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: (360 + a) % 360, beta: 99, gamma: 0, absolute: true }));
      rawx.push(arSolve({ a: (360 + a) % 360, b: 99, g: 0 }, _arTarget(tele), innerWidth, innerHeight, 0, _ar.cal).px);
      await new Promise(r => setTimeout(r, 16));
      xs.push(_ar.box ? _ar.box.x : NaN);
    }
    const sp = a => Math.max(...a.slice(20)) - Math.min(...a.slice(20));
    return { raw: sp(rawx), sm: sp(xs) };
  });
  check('box shake much smaller than the raw sensor shake', jit.sm < jit.raw / 3, jit.sm.toFixed(1) + ' px vs ' + jit.raw.toFixed(1) + ' px');
  check('far away: no close-range hint, no big ring', await page.evaluate(() => !/Close range/.test(document.getElementById('ar-hint').textContent) && document.getElementById('ar-ring').style.display === 'none'));
  const snap = await page.evaluate(async () => {
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: 90, beta: 90, gamma: 0, absolute: true }));
    await new Promise(r => setTimeout(r, 50));
    return Math.round(__ar.camAz);
  });
  check('a fast 90° turn is followed straight away', snap === 270, snap);

  console.log('▶ in flight: carried forward between GPS fixes');
  const dr = await page.evaluate(async () => {
    __sim.armed = true; Object.assign(tele, { lat: -26.65 + 400 / 111320, lon: 153.06, armed: true, groundspeed: 20, hdg: 0, climbRate: 0 });
    _arTarget(tele);
    await new Promise(r => setTimeout(r, 200)); tele.lat += 4 / 111320; _arTarget(tele);    // 20 m/s north
    await new Promise(r => setTimeout(r, 150));
    const t = _arTarget(tele);
    return t.dist - Math.hypot(404, 50 - 1.5);
  });
  check('position extrapolated ≈ 3 m ahead after 150 ms at 20 m/s', dr > 1.5 && dr < 4.5, dr.toFixed(2) + ' m');
  await page.evaluate(() => closeAR());
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
