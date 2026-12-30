// Telemetry rate Auto: ELRS found by its serial setting, and stepping down when the link struggles — 2026.12.12.14
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
async function open(b, P) {
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.addInitScript(P => { const add = () => { if (!window.__sim) return setTimeout(add, 5); for (const p of P) { const o = __sim.params.find(x => x[0] === p[0]); if (o) o[1] = p[1]; else __sim.params.push(p); } }; add();
    window.__req = []; const hook = () => { if (typeof buildFrame !== 'function') return setTimeout(hook, 5); const o = buildFrame;
      buildFrame = function (id, pl) { if (id === 66) __req.push([pl[4], pl[0] | (pl[1] << 8)]); return o.apply(this, arguments); }; }; hook(); }, P);
  await page.goto('file://' + html);
  await page.evaluate(() => { try { _bootHide(true); } catch {} localStorage.removeItem('gcs.telemRate'); __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => vehicles.size > 0 && [...vehicles.values()][0].streamsRequested, null, { timeout: 15000 });
  return { page, errs };
}
const rateOf = (page, sid) => page.evaluate(sid => { const r = __req.filter(x => x[0] === sid); return r.length ? r[r.length - 1][1] : null; }, sid);
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  console.log('▶ ELRS set up without RSSI_TYPE 5 (MAVLink port at 460800)');
  let { page, errs } = await open(b, [['RSSI_TYPE', 3], ['SERIAL2_PROTOCOL', 2], ['SERIAL2_BAUD', 460], ['SERIAL1_PROTOCOL', 5], ['SERIAL1_BAUD', 230]]);
  await page.waitForFunction(() => trEffective() === 'low', null, { timeout: 15000 }).catch(() => {});
  check('Auto picks 1 a second', await page.evaluate(() => trEffective() === 'low'));
  await sleep(3500);
  check('attitude asked for at 1 a second', (await rateOf(page, 10)) === 1, String(await rateOf(page, 10)));
  await page.evaluate(() => openPage('settings')); await sleep(150);
  check('Settings says why', /SERIAL2 is MAVLink at 460800/.test(await page.textContent('#set-trate-sub')), await page.textContent('#set-trate-sub'));
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();

  console.log('▶ telemetry radio (57600), then the link starts losing packets');
  ({ page, errs } = await open(b, [['RSSI_TYPE', 3], ['SERIAL2_PROTOCOL', 2], ['SERIAL2_BAUD', 57]]));
  await page.waitForFunction(() => trEffective() === 'high', null, { timeout: 15000 }).catch(() => {});
  check('Auto picks 5 a second', await page.evaluate(() => trEffective() === 'high'));
  await sleep(10500);
  await page.evaluate(() => { window.__lossT = setInterval(() => { const v = [...vehicles.values()][0], s = _seqStats(v.fcSysId || v.sysid); if (s) s.lost += 6; }, 500); });
  await page.waitForFunction(() => _trAd.cap === 'normal', null, { timeout: 16000 }).catch(() => {});
  check('packets going missing → down to 2 a second', await page.evaluate(() => trEffective() === 'normal'), await page.evaluate(() => trEffective() + ' / ' + _trAd.why));
  await sleep(600);
  check('aircraft asked for 2 a second', (await rateOf(page, 10)) === 2, String(await rateOf(page, 10)));
  check('told in the log and a toast', await page.evaluate(() => /Telemetry link struggling/.test(document.body.innerText)));
  await page.waitForFunction(() => _trAd.cap === 'low', null, { timeout: 26000 }).catch(() => {});
  check('still losing → down to 1 a second', await page.evaluate(() => trEffective() === 'low'));
  await page.evaluate(() => clearInterval(__lossT));
  await page.evaluate(() => openPage('settings')); await sleep(150);
  check('Settings says it stepped down and why', /Stepped down because \d+% of packets/.test(await page.textContent('#set-trate-sub')), await page.textContent('#set-trate-sub'));
  await page.evaluate(() => trSet('auto'));
  check('picking a rate starts fresh', await page.evaluate(() => _trAd.cap === null && trEffective() === 'high'));
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();

  console.log('▶ radio reports its buffer filling');
  ({ page, errs } = await open(b, [['RSSI_TYPE', 3]]));
  await page.waitForFunction(() => trEffective() === 'high', null, { timeout: 15000 }).catch(() => {});
  await sleep(10500);
  await page.evaluate(() => { window.__txT = setInterval(() => { _radio.txbuf = 25; _radio.at = Date.now(); }, 300); });
  await page.waitForFunction(() => _trAd.cap === 'normal', null, { timeout: 16000 }).catch(() => {});
  check('buffer 75% full → down to 2 a second', await page.evaluate(() => trEffective() === 'normal' && /buffer/.test(_trAd.why)), await page.evaluate(() => _trAd.why));
  await page.evaluate(() => clearInterval(__txT));
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();

  console.log('▶ a rate you picked is left alone');
  ({ page, errs } = await open(b, [['RSSI_TYPE', 3]]));
  await page.evaluate(() => trSet('high')); await sleep(10500);
  await page.evaluate(() => { setInterval(() => { const v = [...vehicles.values()][0], s = _seqStats(v.fcSysId || v.sysid); if (s) s.lost += 6; }, 500); });
  await sleep(12000);
  check('5 a second stays 5 a second', await page.evaluate(() => trEffective() === 'high' && !_trAd.cap));
  check('no page errors', !errs.length, errs.join(' | '));
  await b.close();
  console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
})();
