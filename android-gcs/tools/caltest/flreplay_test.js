// Flight replay drives the main screen; track colour choice (height, speed, RSSI, mode, …) + legend.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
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
  await page.evaluate(() => { localStorage.removeItem('gcs.flights'); localStorage.removeItem('gcs.flColor'); delete Android.logOpen; __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  // A pre-arm complaint on the live link, like the screenshot
  await page.evaluate(() => { _notePrearm('PreArm: AHRS: waiting for home'); _notePrearm('PreArm: Compass 1 not healthy'); _renderPrearm(); });
  check('live: pre-arm banner showing', await page.evaluate(() => $id('prearm').classList.contains('show')));
  const liveAlt = await page.evaluate(() => $id('hc-alt').textContent);
  const id = await page.evaluate(async b64 => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const r = await _floRun(u, 'synthetic.bin', 'review', { name: 'CODx' }); return r.id; }, bin);
  await page.evaluate(i => { closePage(); flReview(i); }, id);
  await sleep(300);

  console.log('▶ replay drives the main screen');
  const at = async T => page.evaluate(T => { const rv = _fl.rv; flSeek(T / rv.sum.dur); return { alt: $id('hc-alt').textContent, spd: $id('hc-spd').textContent, spdl: $id('hc-spd-lbl').textContent, unit: $id('hc-spd-unit').textContent,
    home: $id('hc-home').textContent + ' ' + $id('hc-home-unit').textContent, hz: $id('hz-att').getAttribute('transform'), hdg: $id('hz-hdg').textContent, batt: $id('tb-batt').textContent, volts: $id('tb-volts').textContent,
    sats: $id('tb-sats').textContent, fix: $id('tb-fix').textContent, ft: $id('tb-ftime').textContent, left: $id('tb-left').textContent, wind: $id('hc-wind').style.display !== 'none' ? $id('hc-wind').textContent : '', clb: $id('hc-clb').textContent }; }, T);
  let h = await at(200);
  check('ALT card shows the replayed height (100 m ± 3 m wobble)', +h.alt >= 97 && +h.alt <= 103, h.alt + ' (live was ' + liveAlt + ')');
  check('AIRSPEED card: 28 ± 1.5 m/s ≈ 96–106 km/h, GS 113', h.spdl === 'AIRSPEED' && +h.spd >= 96 && +h.spd <= 107 && /GS 113/.test(h.unit), h.spd + ' ' + h.unit);
  check('HOME distance from the flight’s home', /^\d+ m$/.test(h.home) && +h.home.split(' ')[0] > 100, h.home);
  check('horizon rolled to the replayed bank', /rotate\(-\d+(\.\d)? 62 62\)/.test(h.hz) && Math.abs(parseFloat(h.hz.match(/rotate\((-?[\d.]+)/)[1])) > 15, h.hz);
  check('heading, battery, volts, sats from the flight', /HDG \d{3}°/.test(h.hdg) && /%$/.test(h.batt) && /V$/.test(h.volts) && h.sats === '14' && h.fix === '3D', [h.hdg, h.batt, h.volts, h.sats, h.fix].join(' '));
  check('flight clock = replay time (200 s = 3:20)', h.ft === '3:20' || h.ft === '3:19', h.ft);
  check('…with the mode', /replay · AUTO/.test(h.left), h.left);
  check('wind chip from the flight', /Wind \d+ km\/h/.test(h.wind) && /18 km\/h/.test(h.wind), h.wind);
  const h2 = await at(10);
  check('climbing early on: ▲ climb shown', /▲3\.0/.test(h2.clb), h2.clb);
  check('REPLAY badge, pre-arm banner hidden', await page.evaluate(() => getComputedStyle($id('hc'), '::after').content.includes('REPLAY') && getComputedStyle($id('prearm')).display === 'none'));
  // Live telemetry keeps arriving while reviewing: must not overwrite the replay
  await sleep(1500);
  check('live telemetry doesn’t overwrite it', (await page.evaluate(() => $id('hc-alt').textContent)) !== liveAlt || liveAlt === '100', await page.evaluate(() => $id('hc-alt').textContent));
  check('real tele untouched (still the live aircraft)', await page.evaluate(() => tele.fcSysId === 1 && tele !== _fl.rv.tele));

  console.log('▶ track colours');
  const opts = await page.evaluate(() => [...document.querySelectorAll('#fl-rv-col option')].map(o => o.value));
  check('choices offered for what the flight has', ['alt', 'gs', 'as', 'rssi', 'radio', 'volts', 'amps', 'climb', 'mode'].every(k => opts.includes(k)), opts.join());
  const cols = () => page.evaluate(() => { const c = new Map(); _fl.rv.track.eachLayer(l => c.set(l.options.color, (c.get(l.options.color) || 0) + l.getLatLngs().length)); return [...c.entries()]; });
  const leg = () => page.evaluate(() => $id('fl-rv-leg').textContent.replace(/\s+/g, ' '));
  let c = await cols();
  check('height by default: blue low → red high', c.some(x => x[0] === '#58a6ff') && c.some(x => x[0] === '#f85149'), JSON.stringify(c.map(x => x[0])));
  check('legend 0 m → 103 m', /0 m.*10[0-4] m/.test(await leg()), await leg());
  await page.selectOption('#fl-rv-col', 'rssi');
  c = await cols();
  check('RC RSSI: red at the failsafe, green when strong', c.some(x => x[0] === '#f85149') && c.some(x => x[0] === '#3fb9a0' || x[0] === '#3fb950'), JSON.stringify(c));
  check('legend 0 % → 100 %', /0 %.*100 %/.test(await leg()), await leg());
  const fsCol = await page.evaluate(() => { const S = _fl.rv.d.samples, s = S.find(x => x[0] > 342.5 && x[0] < 344); return _fl.rv.scale.col(s); });
  check('the failsafe stretch is red', fsCol === '#f85149', fsCol);
  await page.screenshot({ path: path.join(__dirname, 'flreplay_rssi.png') });
  await page.selectOption('#fl-rv-col', 'mode');
  check('flight mode legend: FBWA, AUTO, RTL', /FBWA.*AUTO.*RTL/.test(await leg()), await leg());
  c = await cols();
  check('AUTO stretch green, RTL red', c.some(x => x[0] === '#3fb950') && c.some(x => x[0] === '#f85149') && c.some(x => x[0] === '#58a6ff'), JSON.stringify(c.map(x => x[0])));
  await page.selectOption('#fl-rv-col', 'climb');
  check('climb/sink legend runs negative → positive', /-3 m\/s.*3 m\/s/.test(await leg()), await leg());
  await page.selectOption('#fl-rv-col', 'volts');
  check('battery legend in volts', /14\.9 V.*16\.6 V/.test(await leg()), await leg());
  check('only one track layer group on the map after switching', await page.evaluate(() => { let n = 0; map.eachLayer(l => { if (l instanceof L.Polyline && !(l instanceof L.Polygon) && l.options.weight === 4) n++; }); return n === _fl.rv.track.getLayers().length; }));
  await page.selectOption('#fl-rv-col', 'rssi');

  console.log('▶ remembered, and back to live');
  await page.evaluate(i => { flCloseReview(); flReview(i); }, id);
  check('choice remembered next time', await page.evaluate(() => _fl.rv.colorBy === 'rssi' && $id('fl-rv-col').value === 'rssi'));
  await page.evaluate(() => flCloseReview());
  await sleep(200);
  const back = await page.evaluate(() => ({ alt: $id('hc-alt').textContent, left: $id('tb-left').textContent, track: (() => { let n = 0; map.eachLayer(l => { if (l instanceof L.Polyline && l.options.weight === 4) n++; }); return n; })(), pa: $id('prearm').classList.contains('show') }));
  check('closing: HUD back to live, track gone, pre-arm banner back', back.alt === liveAlt && !/replay/.test(back.left) && back.track === 0 && back.pa, JSON.stringify(back));

  console.log('▶ phone size');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(i => flReview(i), id);
  await page.evaluate(() => flSeek(0.45));
  await sleep(300);
  const fit = await page.evaluate(() => { const r = $id('fl-rv-leg').getBoundingClientRect(), bar = $id('fl-rv').getBoundingClientRect(); return { legH: Math.round(r.height), barTop: Math.round(bar.top), barH: Math.round(bar.height) }; });
  check('legend row fits on a phone (one line, bar under 60% of the height)', fit.legH <= 30 && fit.barH < 390 * 0.6, JSON.stringify(fit));
  await page.screenshot({ path: path.join(__dirname, 'flreplay_phone.png') });
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
