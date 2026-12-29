// Flight controller log (.bin) download: list, download with packet loss, native writer, queue,
// cancel, armed, lost link, erase.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
// Three logs with pseudo-random bytes (sizes not multiples of 90, one exact multiple).
const seedLogs = `(() => { const mk = (n, s) => { const a = new Uint8Array(n); let x = s; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; a[i] = x >>> 24; } return a; };
  const add = () => { if (!window.__sim) return setTimeout(add, 5); const t = Math.floor(Date.now() / 1000);
    __sim.logs = [{ time: t - 86400 * 3, data: mk(45000, 1) }, { time: 0, data: mk(90 * 700, 2) }, { time: t - 600, data: mk(181237, 3) }];
    // Native writer stub: records positional writes like LogFile.java
    window.__files = []; let cur = null;
    const A = () => window.Android;
    const hook = () => { if (!A()) return setTimeout(hook, 5);
      A().logOpen = name => { if (window.__openFail) return ''; cur = { name, bytes: new Uint8Array(0), writes: 0, closed: null }; __files.push(cur); return 'Download/AeroNav'; };
      A().logWrite = (ofs, b64) => { const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const need = ofs + b.length;
        if (cur.bytes.length < need) { const n = new Uint8Array(need); n.set(cur.bytes); cur.bytes = n; } cur.bytes.set(b, ofs); cur.writes++; return true; };
      A().logClose = keep => { cur.closed = keep ? 'kept' : 'deleted'; return keep ? 'Download/AeroNav' : ''; };
      A().backupFolder = () => ''; };
    hook(); }; add(); })();`;
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 }, acceptDownloads: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.addInitScript(seedLogs);
  await page.goto('file://' + html);
  await page.evaluate(() => localStorage.removeItem('fclDone'));

  console.log('▶ before connecting');
  await page.evaluate(() => openPage('logs'));
  await sleep(100);
  check('Logs page has Messages | Aircraft logs tabs', await page.evaluate(() => [...document.querySelectorAll('#logs-tabs button')].map(b => b.textContent).join() === 'Messages,Aircraft logs'));
  await page.click('#logs-tabs button[data-t="fc"]');
  check('asks to connect first', /Connect the aircraft/.test(await page.textContent('#fcl')));
  check('message chips/list hidden on the aircraft tab', await page.evaluate(() => getComputedStyle(document.getElementById('logs-list')).display === 'none' && getComputedStyle(document.querySelector('.lg-fc-btns')).display === 'flex'));

  console.log('▶ connected: listing');
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await page.evaluate(() => fclRefresh());
  await page.waitForFunction(() => document.querySelectorAll('#fcl .fcl-row').length === 3, null, { timeout: 8000 }).catch(() => {});
  const L = await page.evaluate(() => [...document.querySelectorAll('#fcl .fcl-row')].map(r => r.querySelector('.fcl-main').textContent.replace(/\s+/g, ' ').trim()));
  check('three logs listed, newest first', L.length === 3 && /^Log 3/.test(L[0]) && /^Log 1/.test(L[2]), JSON.stringify(L));
  check('latest marked, sizes shown', /Latest/.test(L[0]) && /177 KB/.test(L[0]) && /44 KB/.test(L[2]), L[0]);
  check('log with no GPS time says so', /No date/.test(L[1]), L[1]);
  check('list request was LOG_REQUEST_LIST 0..0xFFFF', await page.evaluate(() => __sim.logReq.some(r => r.msg === 117 && r.a === 0xFFFF0000)));

  console.log('▶ download with 4% packet loss (native writer)');
  await page.evaluate(() => { __sim.scenario.logDrop = 0.04; });
  await page.click('.fcl-row[data-id="3"] .pg-btn');
  await sleep(300);
  const mid = await page.evaluate(() => ({ bar: !!document.querySelector('.fcl-dl .fcl-bar i'), tile: _menuItems().find(t => t[0] === 'logs')[2] }));
  await page.screenshot({ path: path.join(__dirname, 'fcl_dl.png') });
  check('progress card and menu tile show the download', mid.bar && /^Downloading \d+%$/.test(mid.tile), JSON.stringify(mid));
  await page.waitForFunction(() => !_fcl.dl, null, { timeout: 30000 }).catch(() => {});
  const r1 = await page.evaluate(() => { const f = __files[0], src = __sim.logs[2].data; let same = f && f.bytes.length === src.length; if (same) for (let i = 0; i < src.length; i++) if (f.bytes[i] !== src[i]) { same = false; break; }
    return { same, name: f && f.name, closed: f && f.closed, writes: f && f.writes, gaps: __sim.logReq.filter(r => r.msg === 119).length, end: __sim.logReq.some(r => r.msg === 122), note: document.getElementById('fcl').textContent }; });
  check('file is byte-for-byte the log on the FC', r1.same, JSON.stringify({ n: r1.name, w: r1.writes }));
  check('lost chunks were re-requested', r1.gaps > 1, r1.gaps + ' requests');
  check('writes batched even with loss (far fewer than packets)', r1.writes > 0 && r1.writes < 2014 / 5, r1.writes + ' writes for 2014 packets');
  check('file kept, LOG_REQUEST_END sent', r1.closed === 'kept' && r1.end, r1.closed);
  check('file named AeroNav_<aircraft>_log3_<date>_<time>.bin', /^AeroNav_[\w.-]+_log3_\d{8}_\d{4}\.bin$/.test(r1.name || ''), r1.name);
  check('row marked saved, with where it went', /✓ Saved/.test(r1.note) && /saved to Download\/AeroNav/.test(r1.note), r1.note.slice(0, 160));

  await page.screenshot({ path: path.join(__dirname, 'fcl_done.png') });
  console.log('▶ queue two, exact multiple of 90, no loss');
  await page.evaluate(() => { __sim.scenario.logDrop = 0; __sim.logReq.length = 0; });
  await page.evaluate(() => { fclDownload(2); fclDownload(1); });
  await sleep(150);
  check('second one shows as queued', /Queued/.test(await page.textContent('.fcl-row[data-id="1"]')));
  await page.waitForFunction(() => !_fcl.dl && !_fcl.q.length && __files.length === 3 && __files[2].closed, null, { timeout: 30000 }).catch(() => {});
  const r2 = await page.evaluate(() => [1, 2].map(i => { const f = __files[i], src = __sim.logs[2 - i].data; if (!f || f.bytes.length !== src.length) return false; for (let k = 0; k < src.length; k++) if (f.bytes[k] !== src[k]) return false; return f.closed === 'kept'; }));
  check('both downloaded correctly, in order', r2[0] && r2[1], JSON.stringify(r2));
  check('clean link: big batched writes', await page.evaluate(() => __files[1].writes <= 4 && __files[2].writes <= 4), await page.evaluate(() => __files[1].writes + ',' + __files[2].writes));
  check('no date → name without a date', await page.evaluate(() => /_log2\.bin$/.test(__files[1].name)), await page.evaluate(() => __files[1].name));

  console.log('▶ cancel');
  await page.evaluate(() => { __sim.scenario.logRate = 2; __sim.logReq.length = 0; fclDownload(3); });
  await sleep(500);
  await page.click('.fcl-dl .pg-btn');
  await sleep(200);
  const r3 = await page.evaluate(() => ({ closed: __files[__files.length - 1].closed, end: __sim.logReq.some(r => r.msg === 122), dl: !!_fcl.dl }));
  check('cancel deletes the partial file and ends the transfer', r3.closed === 'deleted' && r3.end && !r3.dl, JSON.stringify(r3));

  console.log('▶ armed');
  await page.evaluate(() => { __sim.scenario.logRate = 1; fclDownload(1); });
  await sleep(400);
  await page.evaluate(() => { __sim.armed = true; });
  await page.waitForFunction(() => !_fcl.dl, null, { timeout: 5000 }).catch(() => {});
  const r4 = await page.evaluate(() => ({ t: document.getElementById('fcl').textContent, dis: document.querySelector('.fcl-row .pg-btn').disabled, ref: document.getElementById('fcl-refresh').disabled, closed: __files[__files.length - 1].closed }));
  check('arming stops the download and deletes the partial', /was armed/.test(r4.t) && r4.closed === 'deleted', r4.t.slice(0, 120));
  check('while armed: disarm note, buttons disabled', /Disarm to download/.test(r4.t) && r4.dis && r4.ref);
  await page.evaluate(() => { __sim.armed = false; __sim.scenario.logRate = 30; });
  await sleep(1200);

  console.log('▶ link lost mid-download');
  await page.evaluate(() => { __sim.scenario.logRate = 1; fclDownload(3); });
  await sleep(400);
  await page.evaluate(() => { __sim.scenario.logMute = true; });
  await page.waitForFunction(() => !_fcl.dl, null, { timeout: 25000 }).catch(() => {});
  check('gives up with a clear message after repeated retries', /Lost contact/.test(await page.textContent('#fcl')));
  await page.evaluate(() => { __sim.scenario.logMute = false; __sim.scenario.logRate = 30; });

  console.log('▶ in the background: page hidden, its own timers stopped, 4% loss');
  await page.evaluate(() => { window.__hid = false; Object.defineProperty(document, 'hidden', { get: () => __hid, configurable: true });
    window.__awake = []; window.__told = []; Android.keepAwake = on => __awake.push(on); Android.notifyDone = (t, x) => __told.push([t, x]);
    window.__notif = []; Android.setNotif = s => __notif.push(s.split('\u001f'));
    window.__hide = h => { __hid = h; document.dispatchEvent(new Event('visibilitychange')); };
    window.__stopTimers = () => { clearInterval(_fcl.timer); clearInterval(_hbInterval); _fcl.timer = 1; };
    _fcl.note = ''; __sim.scenario.logDrop = 0.04; __sim.scenario.logRate = 8; __files.length = 0; fclDownload(3); fclDownload(1); });
  check('page says you can leave', /turn the screen off/.test(await page.textContent('#fcl')));
  await page.evaluate(() => { openPage('settings'); __hide(true); __stopTimers(); window.__svc = setInterval(() => window.bgTick && bgTick(), 2000); });
  await sleep(1500);
  const n1 = await page.evaluate(() => __notif[__notif.length - 1]);
  check('notification shows the progress', n1 && n1.length === 14 && n1[12] === '0' && Math.floor(+n1[13] / 10) === parseInt(n1[4]) && /^Downloading log 3 · \d+%$/.test(n1[0]) && / of 177 KB/.test(n1[1]) && /1 more/.test(n1[2]) && /^\d+%$/.test(n1[3]) && n1[5] === '1' && +n1[6] <= 100, JSON.stringify(n1 && n1.slice(0, 7)));
  await page.waitForFunction(() => { if (_fcl.timer !== 1 && _fcl.dl) __stopTimers(); return !_fcl.dl && !_fcl.q.length; }, null, { timeout: 60000 }).catch(() => {});
  const bg = await page.evaluate(() => ({ ok: [[0, 2], [1, 0]].every(([f, l]) => { const a = __files[f], b = __sim.logs[l].data; return a && a.closed === 'kept' && a.bytes.length === b.length && a.bytes.every((x, i) => x === b[i]); }), awake: __awake.slice(), told: __told.slice() }));
  check('both logs finish and match, with no page timers', bg.ok);
  check('phone kept awake, then let go', bg.awake[0] === true && bg.awake[bg.awake.length - 1] === false, JSON.stringify(bg.awake));
  check('one notification when all are done', bg.told.length === 1 && bg.told[0][0] === '2 logs downloaded' && /Download\/AeroNav/.test(bg.told[0][1]), JSON.stringify(bg.told));
  await page.evaluate(() => __hide(false));
  check('it clears when you come back', await page.evaluate(() => __told.length === 2 && __told[1][0] === ''));
  check('normal notification returns', await page.evaluate(() => !/Downloading/.test(_composeNotif()[0])));
  await page.evaluate(() => { __told.length = 0; __sim.scenario.logDrop = 0; fclDownload(1); }); await page.waitForFunction(() => !_fcl.dl, null, { timeout: 20000 });
  check('no notification while you’re looking at the app', await page.evaluate(() => __told.length === 0));
  await page.evaluate(() => { __sim.scenario.logRate = 1; __hide(true); fclDownload(3); });
  await sleep(500); await page.evaluate(() => { __sim.scenario.logMute = true; });
  await page.waitForFunction(() => !_fcl.dl, null, { timeout: 40000 }).catch(() => {});
  check('tells you if it stops', await page.evaluate(() => __told.length === 1 && /didn’t finish/.test(__told[0][0]) && /Lost contact/.test(__told[0][1])), await page.evaluate(() => JSON.stringify(__told)));
  check('and stops keeping the phone awake', await page.evaluate(() => __awake[__awake.length - 1] === false));
  await page.evaluate(() => { clearInterval(__svc); __hide(false); __sim.scenario.logMute = false; __sim.scenario.logRate = 30; clearInterval(_hbInterval); _hbInterval = setInterval(sendHeartbeat, 1000); _fcl.err = ''; openPage('logs'); logsTab('fc'); });
  await sleep(1500);

  console.log('▶ file can’t be created');
  await page.evaluate(() => { window.__openFail = true; fclDownload(1); });
  check('explains what to do', /Choose a backup folder/.test(await page.textContent('#fcl')));
  await page.evaluate(() => { window.__openFail = false; });

  console.log('▶ browser fallback (no native writer)');
  await page.evaluate(() => { delete Android.logOpen; _fcl.err = ''; });
  const dlP = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await page.evaluate(() => fclDownload(1));
  const dl = await dlP;
  check('browser download of the .bin', dl && /_log1_\d{8}_\d{4}\.bin$/.test(dl.suggestedFilename()), dl && dl.suggestedFilename());
  check('buffer matches', await page.evaluate(() => _fcl.lastBuf && _fcl.lastBuf.length === __sim.logs[0].data.length && _fcl.lastBuf.every((x, i) => x === __sim.logs[0].data[i])));

  console.log('▶ erase');
  await page.click('#fcl-erase');
  await sleep(150);
  check('erase asks first', await page.evaluate(() => /Erase all logs/.test(document.body.textContent) && !!document.querySelector('#ss-modal.open, .ss-modal.open, [id*=confirm].open') || /can’t be undone/.test(document.body.innerText)));
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent === 'Erase all' && x.offsetParent && !x.closest('#page-logs')); b && b.click(); });
  await page.waitForFunction(() => /No logs on the flight controller/.test(document.getElementById('fcl').textContent), null, { timeout: 8000 }).catch(() => {});
  check('logs erased, list empty', /No logs on the flight controller/.test(await page.textContent('#fcl')) && await page.evaluate(() => __sim.logs.length === 0 && __sim.logReq.some(r => r.msg === 121)));

  console.log('▶ back to messages');
  await page.click('#logs-tabs button[data-t="msg"]');
  check('messages view back, Copy/Clear shown', await page.evaluate(() => getComputedStyle(document.getElementById('logs-list')).display !== 'none' && getComputedStyle(document.querySelector('.lg-msg-btns')).display === 'flex'));
  await page.evaluate(() => openPage('logs'));
  await page.screenshot({ path: path.join(__dirname, 'fcl_phone.png') });
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
