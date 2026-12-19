const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
const NOTES = `# AeroNav GCS (Android) 2026.12.7.6

Mission planner, aircraft profiles and voice callouts.

## Mission planner (Menu → Mission)
- Tap the map to add a waypoint. **Drag** markers to move them.
- Tap a row to edit it:
  - Type, altitude and \`hold\` time
- Upload <script>alert(1)</script> safely

## Aircraft profiles (Menu → Aircraft)
- Recognised by its board ID

## Voice callouts (Menu → Voice)
- Altitude, battery, waypoints

## Updates
- Better updater
`;
const INFO = JSON.stringify({ name: 'AeroNav GCS Android 2026.12.7.6 — Mission planner, aircraft profiles & voice callouts', published_at: '2026-12-07T09:40:00Z',
  html_url: 'https://github.com/Rwith/AeroNav/releases/tag/android-v2026.12.7.6', assets: [{ name: 'AeroNav_GCS_2026.12.7.6.apk', size: 11322565 }] });
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.addInitScript(({ NOTES, INFO }) => {
    window.__upd = { calls: [] };
    const A = window.Android;
    A.getAppVersion = () => '2026.12.6';
    A.getUpdateInfo = () => INFO;
    A.checkForUpdates = () => { __upd.calls.push('check'); setTimeout(() => __upd.next === 'none' ? onUpdateStatus('up-to-date', '2026.12.6') : onUpdateAvailable('2026.12.7.6', NOTES), 30); };
    A.startUpdate = () => { __upd.calls.push('start'); };
    A.cancelUpdate = () => { __upd.calls.push('cancel'); setTimeout(() => onUpdateStatus('error', 'Cancelled'), 20); };
    A.openUrl = u => { __upd.calls.push('open:' + u); };
    window.__NOTES = NOTES;
  }, { NOTES, INFO });
  await page.goto('file://' + html);
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await sleep(300);
  const shown = () => page.evaluate(() => document.getElementById('upd-ready').classList.contains('show'));

  console.log('▶ card');
  await page.evaluate(() => onUpdateAvailable('2026.12.7.6', __NOTES));
  check('card shows on the ground', await shown());
  check('version, installed version and size', await page.textContent('#ur-ver') === 'AeroNav 2026.12.7.6' && /You have 2026\.12\.6 · 10\.8 MB/.test(await page.textContent('#ur-meta')), await page.textContent('#ur-meta'));
  check('release title (without the version prefix)', await page.textContent('#ur-title') === 'Mission planner, aircraft profiles & voice callouts');
  check('three highlights from the section headings', JSON.stringify(await page.$$eval('#ur-list li', l => l.map(x => x.textContent))) === JSON.stringify(['Mission planner', 'Aircraft profiles', 'Voice callouts']));
  check('menu button dot + version label', await page.evaluate(() => document.getElementById('menu-btn').classList.contains('upd') && /Update ready · 2026\.12\.7\.6/.test(document.getElementById('app-version').textContent)));
  check('old pop-up not used', await page.evaluate(() => getComputedStyle(document.getElementById('upd-overlay')).display === 'none'));
  await page.evaluate(() => { __sim.armed = true; }); await sleep(1300);
  check('hidden while armed (never interrupts a flight)', !(await shown()));
  await page.evaluate(() => { __sim.armed = false; }); await sleep(1300);
  check('comes back after disarming', await shown());
  await page.click('#upd-ready .ur-btns button:first-child');
  check('Not now hides it, dot stays', !(await shown()) && await page.evaluate(() => document.getElementById('menu-btn').classList.contains('upd')));

  console.log('▶ page');
  await page.evaluate(() => { openMenu(); }); await page.click('#app-version');
  check('version label opens the Updates page', await page.evaluate(() => _openPage === 'update'));
  check('installed → new, size, date', /Installed2026\.12\.6/.test(await page.textContent('#upd-left')) && /10\.8 MB · released 7 Dec 2026 · from GitHub/.test(await page.textContent('#upd-left')), await page.textContent('#upd-left'));
  check('notes rendered as headings and bullets', await page.evaluate(() => document.querySelectorAll('#upd-right .ud-notes h4').length === 4 && document.querySelectorAll('#upd-right .ud-notes ul ul li').length === 1 && !/##/.test(document.querySelector('#upd-right').textContent)));
  check('bold and code formatted, html escaped', await page.evaluate(() => !!document.querySelector('.ud-notes b') && !!document.querySelector('.ud-notes code') && !document.querySelector('.ud-notes script') && /<script>/.test(document.querySelector('.ud-notes').textContent)));
  await page.click('#upd-right .rh a');
  check('Full notes opens GitHub', await page.evaluate(() => __upd.calls.includes('open:https://github.com/Rwith/AeroNav/releases/tag/android-v2026.12.7.6')));
  await page.evaluate(() => { __sim.armed = true; }); await sleep(1300);
  check('armed: "Land and disarm to install", disabled', await page.evaluate(() => { const b = document.querySelector('#upd-left .ud-big'); return b.disabled && /Land and disarm/.test(b.textContent); }));
  await page.evaluate(() => { __sim.armed = false; }); await sleep(1300);

  console.log('▶ download');
  await page.click('#upd-left .ud-big');
  check('starts the native download', await page.evaluate(() => __upd.calls.includes('start') && _upd.state === 'downloading'));
  await page.evaluate(() => onUpdateStatus('downloading', 40));
  check('progress ring with MB', /40%/.test(await page.textContent('#upd-left')) && /4\.3 of 10\.8 MB/.test(await page.textContent('#upd-left')), await page.textContent('#upd-left'));
  check('steps: download now, the rest waiting', await page.evaluate(() => document.querySelectorAll('.ud-steps li.now').length === 1 && /Download/.test(document.querySelector('.ud-steps li.now').textContent)));
  await page.click('#upd-left .ud-big');
  await sleep(200);
  check('Cancel stops the download', await page.evaluate(() => __upd.calls.includes('cancel') && _upd.state === 'idle') && /Download and install/.test(await page.textContent('#upd-left')));
  await page.evaluate(() => { updStart(); onUpdateStatus('downloading', 100); onUpdateStatus('error', 'Permission required: enable install for AeroNav GCS, then try again'); });
  check('first-time permission: highlighted help + Try again', await page.evaluate(() => _upd.state === 'perm' && !!document.querySelector('.ud-perm.hot')) && /Try again/.test(await page.textContent('#upd-left')));
  await page.evaluate(() => { updStart(); onUpdateStatus('downloading', 100); onUpdateStatus('installing', ''); });
  check('installing: download done, install step active', await page.evaluate(() => document.querySelectorAll('.ud-steps li.done').length === 1 && document.querySelectorAll('.ud-steps li.now').length === 2));
  await page.evaluate(() => { onUpdateStatus('error', 'Download failed: HTTP 404'); });
  check('download error shown with retry', /Update failed: Download failed: HTTP 404/.test(await page.textContent('#upd-left')) && /Download and install/.test(await page.textContent('#upd-left')));

  console.log('▶ skip, auto, up to date');
  await page.evaluate(() => { _upd.state = 'idle'; renderUpdatePage(); });
  await page.click('#upd-left .pg-btn.ghost');
  await page.evaluate(() => { closePage(); _upd.dismissed = false; onUpdateAvailable('2026.12.7.6', __NOTES); });
  check('skipped version: no card, no dot', !(await shown()) && await page.evaluate(() => !document.getElementById('menu-btn').classList.contains('upd')));
  await page.evaluate(() => openPage('update'));
  check('…but still installable on the page', /You skipped this version/.test(await page.textContent('#upd-left')) && /Download and install/.test(await page.textContent('#upd-left')));
  await page.evaluate(() => { _updPrefs.skip = ''; _upd.avail = false; _upd.ver = ''; updToggleAuto(); closePage(); onUpdateAvailable('2026.12.7.6', __NOTES); });
  check('automatic checks off: launch result ignored', await page.evaluate(() => !_upd.avail) && !(await shown()));
  await page.evaluate(() => { openPage('update'); updCheckNow(); }); await sleep(200);
  check('Check now still works with automatic off', await page.evaluate(() => _upd.avail && __upd.calls.includes('check')) && /Download and install/.test(await page.textContent('#upd-left')));
  await page.evaluate(() => { updToggleAuto(); __upd.next = 'none'; updCheckNow(); }); await sleep(200);
  check("up to date: shown on the page", /You're up to date/.test(await page.textContent('#upd-left')) && /Checked just now/.test(await page.textContent('#upd-left')));
  check('settings saved', await page.evaluate(() => JSON.parse(localStorage.getItem('gcs.update')).auto === true));
  await page.evaluate(() => closePage());
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
