const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
// In-memory stand-in for the Android backup folder (SAF tree), installed after the sim's Android mock.
const folderMock = `
  window.__folder = { name: '', files: {}, picks: 0, failWrites: false };
  const _ins = () => { if (!window.Android) return setTimeout(_ins, 5);
    Object.assign(window.Android, {
      pickBackupFolder() { __folder.picks++; },
      backupFolder() { return __folder.name; },
      backupWrite(n, t) { if (!__folder.name || __folder.failWrites) return false; __folder.files[n] = { t, m: Date.now() }; return true; },
      backupList() { return Object.entries(__folder.files).map(([n, f]) => n + '\\t' + f.t.length + '\\t' + f.m).join('\\n'); },
      backupRead(n) { return __folder.files[n] ? __folder.files[n].t : ''; },
      safeArea() { return '0,0,0,0'; },
      getAppVersion() { return '2026.12.8.2'; },
    }); };
  _ins();`;
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.addInitScript(folderMock);
  await page.goto('file://' + html);
  await page.evaluate(() => { localStorage.removeItem('gcs.flights'); __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await sleep(500);
  const fly = (secs) => page.evaluate(async (secs) => {
    const H = [-26.65, 153.06], m = 1 / 111320;
    Object.assign(tele, { homeLat: H[0], homeLon: H[1], lat: H[0], lon: H[1], altRel: 0, battPct: 100, modeName: 'FBWA' });
    __sim.armed = true;
    await new Promise(r => { const t = setInterval(() => { if (_fl.rec.size) { clearInterval(t); r(); } }, 50); });
    const r = [..._fl.rec.values()][0];
    for (let i = 1; i <= secs; i++) { tele.lat = H[0] + i * 5 * m; tele.altRel = 30; r.start -= 1000; r.lastT -= 1000; _flSample(r); }
    __sim.armed = false;
    await new Promise(res => { const t = setInterval(() => { if (!_fl.rec.size) { clearInterval(t); res(); } }, 50); });
    await new Promise(res => setTimeout(res, 500));
    return r.id;
  }, secs);

  console.log('▶ no folder yet');
  await page.evaluate(() => openPage('flights'));
  let ui = await page.evaluate(() => ({ f: document.getElementById('fl-bk-folder').textContent, pick: document.getElementById('fl-bk-pick').textContent, all: document.getElementById('fl-bk-all').disabled }));
  check('says flights are only inside the app; buttons off', /only inside the app/.test(ui.f) && ui.pick === 'Choose folder' && ui.all, JSON.stringify(ui));
  const id0 = await fly(30);
  check('flight still saved without a folder, nothing written', await page.evaluate(() => _flIndex().length === 1 && Object.keys(__folder.files).length === 0));

  console.log('▶ choose a folder');
  await page.click('#fl-bk-pick');
  check('opens the system folder picker', await page.evaluate(() => __folder.picks === 1));
  await page.evaluate(() => { __folder.name = 'Documents/AeroNav'; onBackupFolder('Documents/AeroNav'); });
  await sleep(200);
  const files = await page.evaluate(() => Object.keys(__folder.files));
  check('existing flight backed up straight away', files.length === 1 && /^AeroNav_System_1_\d{8}_\d{4}_[a-z0-9]+-1\.json$/.test(files[0]), files.join());
  ui = await page.evaluate(() => ({ f: document.getElementById('fl-bk-folder').textContent, auto: document.getElementById('fl-bk-auto').classList.contains('on'), pick: document.getElementById('fl-bk-pick').textContent }));
  check('shows the folder, auto backup on', ui.f === 'Backing up to Documents/AeroNav' && ui.auto && ui.pick === 'Change', JSON.stringify(ui));
  const j = await page.evaluate(() => JSON.parse(Object.values(__folder.files)[0].t));
  check('file is a full flight (format, samples, events)', j.format === 'aeronav-flight' && j.version === 1 && j.samples.length >= 30 && Array.isArray(j.events) && j.app === '2026.12.8.2');

  console.log('▶ automatic backup after each flight');
  const id1 = await fly(25);
  check('new flight copied when disarmed', await page.evaluate(id => Object.keys(__folder.files).some(n => n.endsWith('_' + id + '.json')), id1));
  await page.evaluate(() => flSetBackupAuto(false));
  const id2 = await fly(25);
  check('auto backup can be switched off', await page.evaluate(id => !Object.keys(__folder.files).some(n => n.endsWith('_' + id + '.json')), id2));
  await page.evaluate(() => flSetBackupAuto(true));
  await page.evaluate(() => { __folder.failWrites = true; });
  await fly(25);
  check('a failed backup is reported', /Flight backup failed/.test(await page.textContent('#toast')));
  await page.evaluate(() => { __folder.failWrites = false; });
  await page.click('#fl-bk-all'); await sleep(200);
  check('"Back up all now" copies every flight', await page.evaluate(() => Object.keys(__folder.files).length === _flIndex().length && _flIndex().every(f => f.bk)), await page.evaluate(() => Object.keys(__folder.files).length + '/' + _flIndex().length));
  check('backups never pruned (rewriting the same flight overwrites its file)', await page.evaluate(() => { const n = Object.keys(__folder.files).length; flBackupAll(true); return Object.keys(__folder.files).length === n; }));

  console.log('▶ app removed and reinstalled (app storage wiped, folder kept)');
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('gcs.flight')) localStorage.removeItem(k); renderFlights(); });
  check('flights gone from the app', await page.evaluate(() => _flIndex().length === 0));
  await page.click('#fl-bk-rest'); await sleep(150);
  let rl = await page.evaluate(() => ({ items: document.querySelectorAll('#fl-bk-list .fl-item').length, btns: document.querySelectorAll('#fl-bk-list .fl-item .pg-btn').length, all: !!document.querySelector('#fl-bk-list .btn-row button') }));
  check('restore list shows every backed-up flight', rl.items === 4 && rl.btns === 4 && rl.all, JSON.stringify(rl));
  await page.click('#fl-bk-list .fl-item .pg-btn >> nth=0'); await sleep(150);
  const one = await page.evaluate(() => ({ n: _flIndex().length, pinned: _flIndex()[0].pinned, data: !!_flLoad(_flIndex()[0].id), here: document.querySelectorAll('#fl-bk-list .fl-bk-here').length }));
  check('restore one: back in the list, starred, marked "on this phone"', one.n === 1 && one.pinned && one.data && one.here === 1, JSON.stringify(one));
  await page.click('#fl-bk-list .btn-row button'); await sleep(200);
  check('restore all missing', await page.evaluate(() => _flIndex().length === 4 && _flIndex().every(f => f.pinned)));
  const rep = await page.evaluate(id => { flOpenReport(id); return { open: document.getElementById('page-flight').classList.contains('open'), t: document.getElementById('fr-tiles').textContent }; }, id0);
  check('restored flight opens in the full report', rep.open && /Max height30 m/.test(rep.t), rep.t.slice(0, 80));
  await page.evaluate(() => { __folder.files['notes.json'] = { t: '{"x":1}', m: 1 }; __folder.files['AeroNav_bad_20260101_0101_abc-1.json'] = { t: 'not json', m: 1 }; });
  check('ignores other files; rejects a broken one', await page.evaluate(() => _flBkFiles().every(f => f.name !== 'notes.json') && flRestore('AeroNav_bad_20260101_0101_abc-1.json', true) === false));

  console.log('▶ folder permission lost');
  await page.evaluate(() => { __folder.name = ''; openPage('flights'); });
  ui = await page.evaluate(() => ({ f: document.getElementById('fl-bk-folder').textContent, all: document.getElementById('fl-bk-all').disabled }));
  check('falls back to "not set"', /Not set/.test(ui.f) && ui.all, JSON.stringify(ui));

  console.log('▶ camera cut-out');
  const sa = await page.evaluate(() => { onSafeArea('38,0,0,0'); const e = getComputedStyle(document.documentElement).getPropertyValue('--edge'); const probe = document.createElement('div'); probe.style.width = 'var(--edge)'; document.body.appendChild(probe); const w = probe.getBoundingClientRect().width; probe.remove(); return w; });
  check('overlays move clear of a 38 px camera hole', sa === 38, sa);
  const sa2 = await page.evaluate(() => { onSafeArea('0,0,0,0'); const probe = document.createElement('div'); probe.style.width = 'var(--edge)'; document.body.appendChild(probe); const w = probe.getBoundingClientRect().width; probe.remove(); return w; });
  check('back to the normal 20 px margin with no cut-out', sa2 === 20, sa2);
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
