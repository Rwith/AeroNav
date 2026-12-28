// Settings → Telemetry rate: Auto (ELRS → 1/s, radio → 5/s), Aircraft's own, fixed rates; recording follows it.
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
  await page.addInitScript(() => {   // record every stream / message-interval request the app sends
    window.__req = [];
    const hook = () => { if (typeof buildFrame !== 'function') return setTimeout(hook, 5); const o = buildFrame;
      buildFrame = function (id, pl) { if (id === 66) __req.push(['s', pl[4], pl[0] | (pl[1] << 8)]); if (id === 76 && (pl[28] | (pl[29] << 8)) === 511) __req.push(['i', Math.round(new DataView(new Uint8Array(pl).buffer).getFloat32(0, true))]); return o.apply(this, arguments); }; };
    hook();
  });
  await page.goto('file://' + html);
  await page.evaluate(() => { localStorage.removeItem('gcs.telemRate'); _param.store.delete('RSSI_TYPE'); });
  const streams = () => page.evaluate(() => __req.filter(r => r[0] === 's').map(r => r[1] + ':' + r[2]).join(' '));
  const clear = () => page.evaluate(() => { __req.length = 0; });

  console.log('▶ Settings page');
  await page.evaluate(() => openPage('settings')); await sleep(150);
  const seg = await page.evaluate(() => [...document.querySelectorAll('#set-trate button')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')).join(' '));
  check('Telemetry rate: Auto* Aircraft 915 MHz 1/s 2/s 5/s', seg === 'Auto* Aircraft 915 MHz 1/s 2/s 5/s', seg);
  const fit = await page.evaluate(() => { const r = $id('set-trate').getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0; });
  check('fits on a phone', fit);

  console.log('▶ Auto');
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1 && tele.streamsRequested);
  await sleep(300);
  check('before RSSI_TYPE is known: 2/s (the old behaviour), wind + battery 1/s', (await streams()) === '2:2 3:2 6:2 10:2 11:2 12:2' && await page.evaluate(() => __req.filter(r => r[0] === 'i').length === 2), await streams());
  check('never touches RAW_SENSORS, RAW_CONTROLLER, ADSB or PARAMS (no ALL either)', !/(^| )(0|1|4|5|7|8|9):/.test(await streams()));
  await clear();
  await page.evaluate(() => { _param.store.set('RSSI_TYPE', { value: 5, type: 9, index: 0 }); });
  await page.waitForFunction(() => __req.some(r => r[0] === 's'), null, { timeout: 5000 }).catch(() => {});
  check('ELRS receiver (RSSI_TYPE 5) → every stream 1/s, like ExpressLRS recommends', (await streams()) === '2:1 3:1 6:1 10:1 11:1 12:1', await streams());
  await page.evaluate(() => _renderSettings());
  check('note says why', /ELRS\/MAVLink receiver found.*1 a second/.test(await page.textContent('#set-trate-sub')), await page.textContent('#set-trate-sub'));
  await clear();
  await page.evaluate(() => { _param.store.set('RSSI_TYPE', { value: 0, type: 9, index: 0 }); });
  await page.waitForFunction(() => __req.some(r => r[0] === 's'), null, { timeout: 5000 }).catch(() => {});
  check('telemetry radio (RSSI_TYPE not 5) → 5/s, attitude 10/s', (await streams()) === '10:10 6:5 11:5 2:4 3:5 12:2', await streams());
  check('…and flights record 5 a second', await page.evaluate(() => trRecordsDetail()));

  console.log('▶ fixed choices');
  await page.evaluate(() => _param.store.set('RSSI_TYPE', { value: 5, type: 9, index: 0 }));
  await clear(); await page.click('#set-trate button:has-text("5/s")'); await sleep(100);
  check('5/s on an ELRS aircraft: sent, with a warning', (await streams()) === '10:10 6:5 11:5 2:4 3:5 12:2' && await page.evaluate(() => $id('set-trate-sub').classList.contains('warn') && /ExpressLRS recommends 1 a second/.test($id('set-trate-sub').textContent)));
  await clear(); await page.click('#set-trate button:has-text("1/s")'); await sleep(100);
  check('1/s: every stream at 1, no warning, recording once a second', (await streams()) === '2:1 3:1 6:1 10:1 11:1 12:1' && await page.evaluate(() => !$id('set-trate-sub').classList.contains('warn') && !trRecordsDetail()));
  await sleep(3500);
  check('a fixed choice isn’t re-sent by Auto’s check', (await streams()) === '2:1 3:1 6:1 10:1 11:1 12:1', await streams());
  await clear(); await page.click('#set-trate button:has-text("Aircraft")'); await sleep(100);
  check('Aircraft: asks for nothing at all', (await page.evaluate(() => __req.length)) === 0 && /aircraft’s own settings/.test(await page.textContent('#set-trate-sub')));
  const fresh = await page.evaluate(() => { __req.length = 0; const v = makeVehicle(9); v.mavType = 1; requestStreams(v); return __req.length; });
  check('…not even when a new connection asks for streams', fresh === 0, fresh);
  check('chosen setting remembered', await page.evaluate(() => localStorage.getItem('gcs.telemRate') === 'aircraft'));
  await page.screenshot({ path: path.join(__dirname, 'trate_settings.png') });

  console.log('▶ Flights page');
  await page.evaluate(() => { trSet('low'); openPage('flights'); }); await sleep(150);
  check('Flights → Detail follows the setting, with a Change button', /Once a second — follows Settings → Telemetry rate \(1\/s\)/.test(await page.textContent('#fl-detail-sub')));
  await page.click('#fl-detail-sub >> xpath=../.. >> button'); await sleep(100);
  check('Change opens Settings', await page.evaluate(() => _openPage === 'settings'));
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
