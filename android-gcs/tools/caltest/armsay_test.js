// Spoken reasons when arming is refused — 2026.12.16.1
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
  await page.evaluate(() => { try { _bootHide(true); } catch {} __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => vehicles.size > 0 && _linkUp(), null, { timeout: 15000 });
  await sleep(1500);
  const said = () => page.evaluate(() => (window.__said || []).map(x => x[0]));
  const clear = () => page.evaluate(() => { window.__said = []; });

  console.log('▶ words for common ArduPilot messages');
  const w = await page.evaluate(() => ['PreArm: GPS 1: Bad fix', 'PreArm: High GPS HDOP', 'PreArm: Compass not calibrated', 'PreArm: 3D Accel calibration needed', 'PreArm: Throttle (RC3) is not neutral',
    'PreArm: Radio failsafe on', 'PreArm: Hardware safety switch', 'PreArm: AHRS: waiting for home', 'Arm: Mode not armable', 'PreArm: Battery 1 below minimum arming voltage', 'PreArm: Something unusual here'].map(armWhyWords));
  check('GPS / HDOP / compass / accel', w[0] === 'GPS not ready' && w[1] === 'GPS accuracy too low' && w[2] === 'compass not calibrated' && w[3] === 'accelerometer not calibrated', JSON.stringify(w.slice(0, 4)));
  check('throttle / radio / safety / estimate / mode / battery', w[4] === 'throttle stick not at the bottom' && w[5] === 'no radio signal' && w[6] === 'safety switch not pressed' && w[7] === 'waiting for the position estimate' && w[8] === 'not allowed in this flight mode' && w[9] === 'battery low', JSON.stringify(w.slice(4, 10)));
  check('anything else: its own words, cleaned up', w[10] === 'something unusual here', w[10]);

  console.log('▶ Hold to arm, refused');
  await clear();
  await page.evaluate(() => { __sim.armRefuse = ['PreArm: GPS 1: Bad fix', 'PreArm: Compass not calibrated']; commitArm(); });
  await sleep(1400);
  let s = await said();
  check('says the first reason and how many more', s.includes("Can't arm: GPS not ready, and 1 more"), JSON.stringify(s));
  check('toast too', await page.evaluate(() => /Can't arm: GPS not ready/.test(document.body.innerText)));
  check('said once', s.filter(x => /Can't arm/.test(x)).length === 1, JSON.stringify(s));

  console.log('▶ refused with no message this time');
  await sleep(4200); await clear();
  await page.evaluate(() => { __sim.armRefuse = null; __sim.refuseSilent = true; });
  await page.evaluate(() => { const o = __sim; _armSay.tryAt = Date.now(); _armOnAck(4); });
  await sleep(1000); s = await said();
  check('falls back to the latest pre-arm reason', s.some(x => /^Can't arm: (GPS not ready|compass not calibrated), and 1 more/.test(x)), JSON.stringify(s));

  console.log('▶ transmitter switch: out-of-cycle PreArm burst');
  await sleep(4200); await clear();
  await page.evaluate(() => __sim.statusTextSend(2, 'PreArm: Throttle (RC3) is not neutral')); await sleep(1200);
  check('first sighting of a message alone: not spoken', !(await said()).some(x => /Can't arm/.test(x)), JSON.stringify(await said()));
  await sleep(2000);
  await page.evaluate(() => __sim.statusTextSend(2, 'PreArm: Throttle (RC3) is not neutral')); await sleep(1200);
  s = await said();
  check('same message again well before its 30 s repeat → someone tried to arm → spoken', s.includes("Can't arm: throttle stick not at the bottom"), JSON.stringify(s));
  await sleep(4200); await clear();
  await page.evaluate(() => __sim.statusTextSend(2, 'Arm: Mode not armable')); await sleep(1200);
  check('"Arm:" message → spoken', (await said()).includes("Can't arm: not allowed in this flight mode"));

  console.log('▶ arms fine');
  await sleep(4200); await clear();
  await page.evaluate(() => { __sim.armRefuse = null; commitArm(); }); await sleep(1500);
  check('armed: nothing about not arming', !(await said()).some(x => /Can't arm/.test(x)) && await page.evaluate(() => tele.armed), JSON.stringify(await said()));
  await page.evaluate(() => commitArm()); await sleep(1200);

  console.log('▶ switched off in Voice');
  await clear();
  await page.evaluate(() => { voiceSet('armWhy', false); __sim.armRefuse = ['PreArm: GPS 1: Bad fix']; commitArm(); }); await sleep(1400);
  check('not spoken, toast still shows', !(await said()).some(x => /Can't arm/.test(x)) && await page.evaluate(() => /Can't arm/.test(document.body.innerText)));
  await page.evaluate(() => { voiceSet('armWhy', true); openPage('voice'); }); await sleep(200);
  check('Voice page has the "Why it won\'t arm" switch', await page.evaluate(() => /Why it won.t arm/.test(document.body.innerText)));
  check('no page errors', !errs.length, errs.join(' | '));
  await b.close();
  console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
})();
