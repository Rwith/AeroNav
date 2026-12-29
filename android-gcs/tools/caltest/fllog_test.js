// Flights → Open a log: .bin / .tlog review, .bin → .tlog conversion (checked with pymavlink),
// flight → .tlog export, and opening/converting logs straight from the flight controller.
// Inputs: /home/claude/logsamples — synthetic.bin (gen_bin.py), test.BIN (pymavlink's real
// ArduPlane 3.8 log), flight.tlog (real Copter flight), vtol.tlog (UAV Log Viewer's QuadPlane).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const S = '/home/claude/logsamples';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
const tlogCheck = (bytesB64, name) => { const f = path.join('/tmp', name); fs.writeFileSync(f, Buffer.from(bytesB64, 'base64')); return JSON.parse(execFileSync('python3', ['-I', path.join(S, 'check_tlog.py'), f]).toString()); };
const utc0 = Date.UTC(2026, 11, 12, 0, 0, 0) / 1000 - 600;   // synthetic log's boot time
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);
  await page.evaluate(() => { localStorage.removeItem('gcs.flights'); delete Android.logOpen; });
  const open = async (file, act) => {
    await page.evaluate(a => { _flo.act = a; _flo.note = ''; _flo.err = ''; document.getElementById('fl-file').value = ''; }, act);
    await page.setInputFiles('#fl-file', file);
    await page.waitForFunction(() => !_flo.busy && (_flo.note || _flo.err), null, { timeout: 120000 });
    return page.evaluate(() => ({ note: _flo.note, err: _flo.err }));
  };
  const newest = () => page.evaluate(() => { const f = _flIndex().find(x => x.id === _flo.lastId); const d = f && _flLoad(f.id); return d && { f, d: { kind: d.kind, modes: d.modes, mAh: d.mAh, pk: d.pk, n: d.samples.length, step: d.samples.length > 1 ? d.samples[1][0] - d.samples[0][0] : 0,
    events: d.events.map(e => e[1]), wind: d.samples.find(s => s[17] >= 0), fsSample: d.samples.find(s => s[0] > 343 && s[0] < 345), rssi: [d.samples[3][20], d.samples[d.samples.length - 5][20]], home: d.home, start: d.start, src: d.src } }; });

  console.log('▶ Flights page');
  await page.evaluate(() => openPage('flights'));
  await sleep(200);
  check('Open a log card with Review and .bin → .tlog', await page.evaluate(() => /OPEN A LOG/.test(document.getElementById('fl-open').textContent) && document.querySelectorAll('#fl-open .fl-op-btns .pg-btn').length === 2));
  check('aircraft section asks to connect', /Connect the aircraft/.test(await page.textContent('#fl-fc-list')));

  console.log('▶ synthetic ArduPlane 4.5 .bin → review');
  let r = await open(path.join(S, 'synthetic.bin'), 'review');
  check('imported without error', !r.err && /Added/.test(r.note), r.err || r.note);
  let n = await newest();
  const sum = n.f;
  check('trimmed to the armed part (arm 60 s → disarm 560 s, ±2 s)', sum.dur >= 500 && sum.dur <= 507, sum.dur + ' s');
  check('start time from GPS week/ms (2 s before arming)', Math.abs(n.d.start - (utc0 + 58) * 1000) < 1500, new Date(n.d.start).toISOString());
  check('plane, modes FBWA/AUTO/RTL', n.d.kind === 'plane' && ['FBWA', 'AUTO', 'RTL'].every(m => n.d.modes.includes(m)), n.d.kind + ' ' + n.d.modes.join());
  check('max height 100 m (+3 m wobble), ~300 m out', sum.maxAlt >= 100 && sum.maxAlt <= 104 && sum.maxDist > 550 && sum.maxDist < 650, sum.maxAlt + ' m, ' + sum.maxDist + ' m');
  check('peak bank 58° caught from full-rate ATT (between 1 s samples)', n.d.pk.bank && Math.abs(n.d.pk.bank[0] - 58) < 0.5 && Math.abs(n.d.pk.bank[1] - 242) < 2, JSON.stringify(n.d.pk.bank));
  check('mAh from BAT.CurrTot over the flight ≈ 1990', Math.abs(n.d.mAh - 1991) < 40, n.d.mAh);
  check('events: armed, AUTO, radio failsafe, MSG, RTL, disarmed', ['Armed', 'Mode → AUTO', 'Error: Radio failsafe (code 1)', 'Radio failsafe on', 'Mode → RTL', 'Low battery, returning', 'Disarmed'].every(e => n.d.events.includes(e)), n.d.events.join(' | '));
  check('wind from XKF2: 5 m/s from 053°', n.d.wind && Math.abs(n.d.wind[17] - 53) <= 1 && n.d.wind[18] === 50, n.d.wind && n.d.wind[17] + '° ' + n.d.wind[18] / 10);
  check('RC lost during failsafe; RSSI from RSSI.RXRSSI', n.d.fsSample && n.d.fsSample[19] === 0 && n.d.rssi[0] === 90 && n.d.rssi[1] >= 60 && n.d.rssi[1] < 63, JSON.stringify([n.d.fsSample && n.d.fsSample[19], n.d.rssi]));
  check('home from ORGN', n.d.home && Math.abs(n.d.home[0] + 26.65) < 1e-6, JSON.stringify(n.d.home));
  check('starred, shown with its source', sum.pinned && /from synthetic\.bin/.test(await page.textContent('#fl-list')));
  check('report opens on it', await page.evaluate(() => _openPage === 'flight' && document.getElementById('page-flight').classList.contains('open')), await page.evaluate(() => _openPage));
  await page.screenshot({ path: path.join(__dirname, 'fllog_report.png') });

  console.log('▶ synthetic .bin → .tlog (pymavlink check)');
  await page.evaluate(() => openPage('flights'));
  r = await open(path.join(S, 'synthetic.bin'), 'tlog');
  check('converted', /Saved synthetic\.tlog/.test(r.note), r.err || r.note);
  let t = tlogCheck(await page.evaluate(() => { let s = ''; const a = _flo.lastTlog; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); }), 'synthetic.tlog');
  check('every frame passes pymavlink CRC', t.bad === 0 && t.count.HEARTBEAT > 500, 'bad ' + t.bad + ', ' + JSON.stringify(t.count));
  check('full rate kept (ATTITUDE ~25 Hz cap → ≥ 5000, positions 10 Hz)', t.count.ATTITUDE >= 5000 && t.count.GLOBAL_POSITION_INT >= 5000, t.count.ATTITUDE + ' / ' + t.count.GLOBAL_POSITION_INT);
  check('timestamps are real UTC from GPS, in order, whole log', Math.abs(t.first - utc0) < 2 && Math.abs(t.last - (utc0 + 600)) < 2 && t.backwards === 0, [t.first - utc0, t.last - utc0, t.backwards].join());
  check('heartbeat: fixed wing, MANUAL→FBWA→AUTO→RTL, armed 60 s → 560 s', JSON.stringify(t.hb.map(x => x[1]).sort((a, b) => a - b)) === '[0,5,10,11]' && t.hb.every(x => x[0] === 1) &&
    t.armed.some(a => a[1] && Math.abs(a[0] - utc0 - 60) < 1.5) && t.armed.some(a => !a[1] && Math.abs(a[0] - utc0 - 560) < 1.5), JSON.stringify(t.armed));
  check('position, home, STATUSTEXT, wind, RC, radio', Math.abs(t.gpi[0] + 26.65) < 0.01 && t.home && t.texts.some(x => /ArduPlane V4\.5\.7/.test(x)) && t.texts.some(x => /Radio failsafe/.test(x)) && t.count.WIND > 500 && t.count.RC_CHANNELS > 2000 && t.count.RADIO_STATUS > 500, JSON.stringify(t.texts.slice(0, 4)));

  console.log('▶ real logs');
  r = await open(path.join(S, 'test.BIN'), 'review');
  check('pymavlink test.BIN (ArduPlane 3.8, a 1 s fragment) is read; says it’s too short to review', /only covers 1 s with a position — too short/.test(r.err), r.err || r.note);
  r = await open(path.join(S, 'test.BIN'), 'tlog');
  t = tlogCheck(await page.evaluate(() => { let s = ''; const a = _flo.lastTlog; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); }), 'test.tlog');
  check('…and converts to a valid .tlog with its real GPS time (2017)', t.bad === 0 && t.count.ATTITUDE > 10 && new Date(t.first * 1000).getUTCFullYear() === 2017 && t.texts.some(x => /ArduPlane V3\.8\.2/.test(x)), JSON.stringify({ bad: t.bad, y: new Date(t.first * 1000).toISOString(), n: t.count.ATTITUDE }));
  r = await open(path.join(S, 'flight.tlog'), 'review');
  n = await newest();
  check('real Copter .tlog (41 min, 12 arm periods) → copter, first arm 365 s to last disarm 2206 s', !r.err && n.d.kind === 'copter' && n.f.dur > 1840 && n.f.dur < 1850, r.err || (n.d.kind + ' ' + n.f.dur + ' s'));
  check('copter mode names', ['STABILIZE', 'ALT_HOLD', 'AUTO', 'LOITER', 'RTL'].some(m => n.d.modes.includes(m)) && !n.d.modes.some(m => /MODE_/.test(m)), n.d.modes.join());
  check('long flight thinned to ≤ 3600 points', n.d.n <= 3600 && n.d.step >= 1, n.d.n + ' points, step ' + n.d.step);
  r = await open(path.join(S, 'vtol.tlog'), 'review');
  n = await newest();
  check('real QuadPlane .tlog → plane with Q modes', !r.err && n.d.kind === 'plane' && n.d.modes.some(m => /^Q/.test(m)) && n.f.dur > 150 && n.f.dur < 200, r.err || (n.d.modes.join() + ' ' + n.f.dur));
  r = await open(path.join(S, 'vtol.tlog'), 'tlog');
  check('.tlog → .tlog refused politely', /already a \.tlog/.test(r.err), r.err);
  await page.evaluate(() => { _flo.act = 'review'; _flo.err = ''; document.getElementById('fl-file').value = ''; });
  await page.setInputFiles('#fl-file', { name: 'notes.bin', mimeType: 'application/octet-stream', buffer: Buffer.from('hello this is not a log at all '.repeat(40)) });
  await page.waitForFunction(() => !_flo.busy && _flo.err, null, { timeout: 10000 }).catch(() => {});
  check('junk file gives a clear error', /isn’t an ArduPilot dataflash log/.test(await page.evaluate(() => _flo.err)), await page.evaluate(() => _flo.err));

  console.log('▶ export a flight as .tlog');
  await page.evaluate(() => { const f = _flIndex().find(x => /synthetic/.test(x.src || '')); flExport('tlog', _flLoad(f.id)); });
  t = tlogCheck(await page.evaluate(() => { let s = ''; const a = _flo.lastTlog; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); }), 'flight_export.tlog');
  check('flight → .tlog valid, one point a second, modes kept', t.bad === 0 && t.count.GLOBAL_POSITION_INT >= 500 && t.count.GLOBAL_POSITION_INT <= 510 && JSON.stringify(t.hb.map(x => x[1]).sort((a, b) => a - b)) === '[0,5,10,11]',
    JSON.stringify({ bad: t.bad, gpi: t.count.GLOBAL_POSITION_INT, hb: t.hb }));
  check('…events as STATUSTEXT', t.texts.includes('Mode -> AUTO') && t.texts.some(x => /Radio failsafe/.test(x)), t.texts.slice(0, 5).join(' | '));
  check('tlog buttons on the review bar and report', await page.evaluate(() => /flExport\('tlog'\)/.test(document.getElementById('fl-rv').innerHTML) && /frExport\('tlog'\)/.test(document.body.innerHTML)));

  console.log('▶ from the aircraft');
  const bin = fs.readFileSync(path.join(S, 'synthetic.bin')).toString('base64');
  await page.evaluate(b64 => {
    __sim.logs = [{ time: 1765497600, data: Uint8Array.from(atob(b64), c => c.charCodeAt(0)) }];
    __sim.scenario.logRate = 120;
    window.__files = []; let cur = null;
    Android.logOpen = name => { cur = { name, bytes: new Uint8Array(0), closed: null }; __files.push(cur); return 'Download/AeroNav'; };
    Android.logWrite = (ofs, s) => { const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)); if (cur.bytes.length < ofs + b.length) { const x = new Uint8Array(ofs + b.length); x.set(cur.bytes); cur.bytes = x; } cur.bytes.set(b, ofs); return true; };
    Android.logClose = keep => { cur.closed = keep ? 'kept' : 'deleted'; return keep ? 'Download/AeroNav' : ''; };
    Android.backupFolder = () => '';
    __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true);
  }, bin);
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await page.evaluate(() => { closePage(); openPage('flights'); });
  await page.waitForFunction(() => document.querySelectorAll('#fl-fc-list .fcl-row').length === 1, null, { timeout: 8000 }).catch(async () => console.log('    state', await page.evaluate(() => JSON.stringify({ ready: _fclReady(), listed: _fcl.listed, listing: _fcl.listing, n: _fcl.list.length, err: _fcl.err, op: _openPage, html: document.getElementById('fl-fc-list').textContent.slice(0, 120) }))), console.log('    errs', errs.slice(0, 3).join(' | ')));
  check('aircraft logs listed on the Flights page', await page.evaluate(() => /Log 1/.test(document.getElementById('fl-fc-list').textContent) && !!document.querySelector('#fl-fc-list .fcl-row .pg-btn')));
  const before = await page.evaluate(() => _flIndex().length);
  await page.click('#fl-fc-list .fcl-row .pg-btn:has-text("Review")');
  await sleep(400);
  check('shows download progress in the card', /\d+%/.test(await page.textContent('#fl-fc-list')));
  await page.screenshot({ path: path.join(__dirname, 'fllog_fc.png') });
  await page.waitForFunction(n0 => _flIndex().length > n0 && !_flo.busy, before, { timeout: 90000 }).catch(() => {});
  n = await newest();
  const fz = await page.evaluate(() => __files.map(f => ({ name: f.name, closed: f.closed, len: f.bytes.length })));
  const reqs = () => page.evaluate(() => __sim.logReq.filter(r => r.msg === 119).length);
  const file = i => page.evaluate(i => { const f = __files[i]; if (!f) return null; let s = ''; for (let k = 0; k < f.bytes.length; k += 8192) s += String.fromCharCode.apply(null, f.bytes.subarray(k, k + 8192)); return { name: f.name, closed: f.closed, b64: btoa(s) }; }, i);
  const row = () => page.evaluate(() => [...document.querySelectorAll('#fl-fc-list .fcl-row .pg-btn')].map(b => b.textContent).join());
  const tap = x => page.evaluate(x => [...document.querySelectorAll('#fl-fc-list .fcl-row .pg-btn')].find(b => b.textContent.includes(x)).click(), x);
  const back = async () => { await page.evaluate(() => { _flo.note = ''; openPage('flights'); }); await page.waitForSelector('#fl-fc-list .fcl-row .pg-btn', { state: 'visible', timeout: 8000 }); await sleep(300); };
  check('one download: .bin and .tlog saved, flight added from "aircraft log 1"', fz.length === 2 && fz.every(f => f.closed === 'kept') && fz[0].len === fs.statSync(path.join(S, 'synthetic.bin')).size && n && n.d.src === 'aircraft log 1' && n.f.dur > 500, JSON.stringify(fz) + ' ' + (n && n.d.src));
  check('…and its report opens', await page.evaluate(() => _openPage === 'flight'));
  let f1 = await file(1); t = f1 && tlogCheck(f1.b64, 'fc.tlog');
  check('that .tlog is full rate and valid', t && /_log1.*\.tlog$/.test(f1.name) && t.bad === 0 && t.count.ATTITUDE >= 5000, f1 && f1.name + ' ' + JSON.stringify(t).slice(0, 120));
  check('note says both', await page.evaluate(() => /^Added .*Also saved .*\.tlog to Download\/AeroNav\.$/.test(_flo.note)), await page.evaluate(() => _flo.note));
  await back();
  check('row now says Open and ✓ .tlog', (await row()) === 'Open,✓ .tlog', await row());
  let q0 = await reqs(), c0 = await page.evaluate(() => _flIndex().length);
  await tap('Open'); await sleep(200);
  check('Open goes straight to the report: no download, no second copy', await page.evaluate(() => _openPage === 'flight' && !_fcl.dl) && (await reqs()) === q0 && (await page.evaluate(() => _flIndex().length)) === c0);
  await back(); await tap('.tlog'); await sleep(200);
  check('.tlog tells you where it is instead of downloading', await page.evaluate(() => !_fcl.dl && __files.length === 2 && /Already saved: Download\/AeroNav\/.*\.tlog/.test(document.body.textContent)) && (await reqs()) === q0);
  await tap('.tlog'); await page.waitForFunction(() => __files.length === 4 && __files[3].closed && !_flo.busy, null, { timeout: 90000 }).catch(() => {});
  let f3 = await file(3);
  check('a second tap makes a new one, the same as the first', f3 && f3.closed === 'kept' && f3.b64 === f1.b64);
  await page.evaluate(() => { window.flDelete = id => { _flDrop(id); _flSetIndex(_flIndex().filter(x => x.id !== id)); renderFlights(); }; });   // no 'Delete?' question
  // the flight deleted and the app's note of it with it; .tlog first, then Review
  await page.evaluate(() => { flDelete(_flo.lastId); _fcl.done = {}; _flo.recs.clear(); __files.length = 0; }); await sleep(300);
  await page.evaluate(() => { const id = _flo.lastId; if (_flIndex().some(f => f.id === id)) flDelete(id); _floRender(); });
  await tap('.tlog'); await page.waitForFunction(() => __files.length === 2 && __files[1].closed && !_flo.busy, null, { timeout: 90000 }).catch(() => {});
  check('.tlog first: saved, no flight added unasked', await page.evaluate(() => /Saved .*\.tlog to Download\/AeroNav.*Review will open without/.test(_flo.note)) && (await page.evaluate(() => _flIndex().length)) === c0 - 1, await page.evaluate(() => _flo.note + ' ' + _flIndex().length) + ' ' + c0);
  q0 = await reqs(); await tap('Review'); await sleep(300);
  check('then Review opens without another download', await page.evaluate(() => _openPage === 'flight' && !_fcl.dl && __files.length === 2) && (await reqs()) === q0 && (await page.evaluate(() => _flIndex().length)) === c0);
  // storage fills up while the .tlog is written, and when it can't even be created
  for (const how of ['full', 'nofile']) {
    await back();
    await page.evaluate(h => { flDelete(_flIndex().find(f => f.id === _flo.lastId || /aircraft log/.test((_flLoad(f.id) || {}).src || '')).id); }, how); await sleep(200);
    await page.evaluate(h => { const f = _flIndex().find(f => /aircraft log/.test((_flLoad(f.id) || {}).src || '')); if (f) flDelete(f.id); _fcl.done = {}; _flo.recs.clear(); __files.length = 0; _floRender();
      window.__w = window.__w || Android.logWrite; window.__o = window.__o || Android.logOpen; let tl = false;
      Android.logOpen = n => { tl = /\.tlog$/.test(n); return tl && h === 'nofile' ? '' : __o(n); }; Android.logWrite = (o, s) => tl && o > 300000 ? false : __w(o, s); }, how);
    const c = await page.evaluate(() => _flIndex().length);
    await tap('Review'); await page.waitForFunction(c => _flIndex().length > c && !_flo.busy, c, { timeout: 90000 }).catch(() => {});
    const g = await page.evaluate(c => ({ added: _flIndex().length === c + 1, op: _openPage, note: _flo.note, err: _flo.err, files: __files.map(f => f.name.slice(-5) + f.closed).join() }), c);
    check(how === 'full' ? 'storage full part-way: the review still opens, the half .tlog is removed' : '.tlog can’t be created: the review still opens', g.added && g.op === 'flight' && !g.err && /couldn’t be saved/.test(g.note) && (how === 'full' ? /\.tlogdeleted$|tlogdeleted/.test(g.files) : !/tlog/.test(g.files)), JSON.stringify(g));
    await back(); check('  …and the .tlog isn’t marked as saved', (await row()) === 'Open,.tlog', await row());
  }
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
