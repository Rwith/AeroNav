const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
const near = (a, b, e = 1e-5) => Math.abs(a - b) < e;
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);
  await page.evaluate(() => {
    const s = __sim; s.mode = 5;
    s.mission = [{ lat: -26.65, lon: 153.06, alt: 0 },
      { lat: -26.646, lon: 153.063, alt: 60, cmd: 16, p: [5, 0, 0, 0] },
      { lat: 0, lon: 0, alt: 0, cmd: 178, p: [0, 22, -1, 0] },                       // DO_CHANGE_SPEED
      { lat: -26.643, lon: 153.07, alt: 120, cmd: 18, p: [3, 0, 80, 0] },             // loiter 3 turns r80
      { lat: 0, lon: 0, alt: 0, cmd: 20 }];
    window.onGCSReady('192.168.4.1', 14550, 14555, true);
  });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await page.evaluate(() => Object.assign(tele, { homeLat: -26.65, homeLon: 153.06, lat: -26.65, lon: 153.06 }));
  await sleep(400);

  console.log('▶ open + download');
  await page.evaluate(() => openPage('mission'));
  await page.waitForFunction(() => _plan.items.length === 4, null, { timeout: 8000 }).catch(() => {});
  check('opening the page loads the aircraft mission into the plan', await page.evaluate(() => _plan.items.map(i => i.cmd).join()) === '16,178,18,20');
  check('DO_CHANGE_SPEED kept with its params', await page.evaluate(() => _plan.items[1].p[1] === 22 && _plan.items[1].p[2] === -1));
  check('loiter turns/radius read', await page.evaluate(() => _plan.items[2].p[0] === 3 && _plan.items[2].p[2] === 80));
  check('status says downloaded / same as aircraft', /Same as the aircraft|Downloaded 4/.test(await page.textContent('#pl-status')));
  check('list shows 4 rows', (await page.$$('#pl-list .pl-row')).length === 4);
  check('map shows 2 draggable markers (+ midpoints)', (await page.$$('.pl-mk')).length === 2 && (await page.$$('.pl-mid')).length === 2);
  check('flight overlays hidden', await page.evaluate(() => getComputedStyle(document.getElementById('qb')).display === 'none'));
  check('flight route hidden while planning', await page.evaluate(() => wpMarkers.length === 0));

  console.log('▶ editing');
  await page.evaluate(() => { __sim.log.length = 0; tele.modeName = 'GUIDED'; guidedAltSet = true; });
  await page.mouse.click(200, 300);
  await sleep(200);
  check('tap on map appends a waypoint', await page.evaluate(() => _plan.items.length === 5 && _plan.items[4].cmd === 16 && _plan.sel === 4));
  check('new WP takes the previous altitude', await page.evaluate(() => _plan.items[4].alt === 120));
  check('GUIDED target not sent while planning', await page.evaluate(() => !__sim.rx.some(r => r.msg === 75 || r.msg === 86)));
  check('status says changed', /Changed/.test(await page.textContent('#pl-status')));
  check('editor open for the new item', (await page.$$('#pl-list .pl-row.sel .pl-type')).length === 1);
  await page.click('#pl-list .pl-row.sel .pl-type'); await page.fill('#plp-q', 'loiter turns'); await page.click('#plp .plp-r'); await sleep(150);
  check('type changed to loiter turns', await page.evaluate(() => _plan.items[4].cmd === 18 && _plan.items[4].p[0] === 1));
  await page.click('#pl-list .pl-row.sel .pl-step button:nth-child(6)');     // +10 alt
  check('+10 altitude', await page.evaluate(() => _plan.items[4].alt === 130));
  await page.fill('#pl-list .pl-row.sel .pl-f input >> nth=0', '87.5'); await page.press('#pl-list .pl-row.sel .pl-f input >> nth=0', 'Enter');
  await page.evaluate(() => document.activeElement.blur()); await sleep(100);
  check('typed altitude', await page.evaluate(() => _plan.items[4].alt === 87.5), await page.evaluate(() => _plan.items[4].alt));
  await page.evaluate(() => plSet(0, null, 1));
  check('turns +1', await page.evaluate(() => _plan.items[4].p[0] === 2));
  await page.evaluate(() => plUndo());
  check('undo', await page.evaluate(() => _plan.items[4].p[0] === 1));
  await page.evaluate(() => plRedo());
  check('redo', await page.evaluate(() => _plan.items[4].p[0] === 2));
  await page.evaluate(() => { plSelect(4); plSelect(4); plMove(-1); });
  check('move up', await page.evaluate(() => _plan.items.map(i => i.cmd).join() === '16,178,18,18,20' && _plan.sel === 3));
  await page.evaluate(() => plInsertAfter(0));
  check('insert after 1 puts a WP half-way to the next', await page.evaluate(() => { const a = _plan.items[0], m = _plan.items[1], c = _plan.items[3];
    return m.cmd === 16 && Math.abs(m.lat - (a.lat + c.lat) / 2) < 1e-9 && _plan.sel === 1; }));
  await page.evaluate(() => plDelete(1));
  check('delete', await page.evaluate(() => _plan.items.map(i => i.cmd).join() === '16,178,18,18,20'));
  const n0 = (await page.$$('.pl-mid')).length;
  await page.click('.pl-mid >> nth=0');
  check('tap a + handle inserts there', await page.evaluate(n => _plan.items.length === 6 && _plan.items[0].cmd === 16 && _plan.sel === 0, n0));
  await page.evaluate(() => plUndo());
  // drag the first marker
  const mk = await page.$('.pl-mk >> nth=0'); const bb = await mk.boundingBox();
  const before = await page.evaluate(() => [_plan.items[0].lat, _plan.items[0].lon]);
  await page.mouse.move(bb.x + 15, bb.y + 15); await page.mouse.down(); await page.mouse.move(bb.x + 45, bb.y + 55, { steps: 6 }); await page.mouse.up();
  await sleep(200);
  const after = await page.evaluate(() => [_plan.items[0].lat, _plan.items[0].lon]);
  check('dragging a marker moves the waypoint', after[0] !== before[0] && after[1] !== before[1], JSON.stringify([before, after]));
  check('drag did not add a waypoint', await page.evaluate(() => _plan.items.length === 5));
  await page.evaluate(() => plReverse());
  check('reverse keeps RTL last', await page.evaluate(() => _plan.items.map(i => i.cmd).join() === '18,18,178,16,20'));
  await page.evaluate(() => plUndo());

  console.log('▶ upload');
  const want = await page.evaluate(() => JSON.parse(JSON.stringify(_plan.items)));
  await page.evaluate(() => { __sim.dropItems = 2; plUpload(); });
  await page.waitForFunction(() => !_up, null, { timeout: 15000 }).catch(() => {});
  const up = await page.evaluate(() => __sim.mission);
  check('upload sent home + all items', up.length === want.length + 1, up.length + ' vs ' + (want.length + 1));
  check('items arrive as MISSION_ITEM_INT', up.slice(1).every(x => x.msg === 73));
  check('commands, params and positions match', want.every((w, i) => { const u = up[i + 1];
    return u && u.cmd === w.cmd && w.p.every((x, k) => near(u.p[k], x, 1e-4)) && (w.cmd === 20 || w.cmd === 178 || (near(u.lat, w.lat) && near(u.lon, w.lon) && near(u.alt, w.alt, 1e-3))); }));
  check('RTL / DO items sent without a position', up.filter(x => x.cmd === 20 || x.cmd === 178).every(x => x.lat === 0 && x.lon === 0));
  check('home is item 0', near(up[0].lat, -26.65) && up[0].cmd === 16 && up[0].frame === 0);
  check('survived 2 lost items (FC re-requested)', await page.evaluate(() => __sim.dropItems === 0));
  check('status: uploaded', /Uploaded 5 items/.test(await page.textContent('#pl-status')), await page.textContent('#pl-status'));
  check('vehicle mission updated (flight view)', await page.evaluate(() => tele.missionItems.length === 3 && tele.missionRaw.length === 5));
  await page.evaluate(() => { _plMsg = null; plRender(); });
  check('now same as aircraft', /Same as the aircraft/.test(await page.textContent('#pl-status')));

  await page.evaluate(() => { __sim.oldRequests = true; _plan.items[0].alt = 77; _plChanged(); plUpload(); });
  await page.waitForFunction(() => !_up, null, { timeout: 15000 }).catch(() => {});
  check('old firmware (MISSION_REQUEST) gets MISSION_ITEM', await page.evaluate(() => __sim.mission.slice(1).every(x => x.msg === 39) && Math.abs(__sim.mission[1].alt - 77) < 1e-3));
  await page.evaluate(() => { __sim.oldRequests = false; __sim.maxItems = 3; plUpload(); });
  await page.waitForFunction(() => !_up, null, { timeout: 15000 }).catch(() => {});
  check('rejection shown', /not enough space/.test(await page.textContent('#pl-status')), await page.textContent('#pl-status'));
  await page.evaluate(() => { __sim.maxItems = null; __sim.rejectSeq = 2; plUpload(); });
  await page.waitForFunction(() => !_up, null, { timeout: 15000 }).catch(() => {});
  check('FC error mid-upload shown', /Upload failed: error/.test(await page.textContent('#pl-status')));
  await page.evaluate(() => { __sim.rejectSeq = null; __sim.noFinalAck = true; plUpload(); });
  await page.waitForFunction(() => !_up, null, { timeout: 40000 }).catch(() => {});
  { const t = await page.textContent('#pl-status'); check('missing final ACK: reads the mission back and says how it went', /Uploaded|different mission|no reply when checking/.test(t) && !(await page.evaluate(() => !!_up)), t); }
  await page.evaluate(() => { __sim.noFinalAck = false; __sim.armed = true; });
  await sleep(1200);
  await page.evaluate(() => plUpload());
  check('armed: first tap asks to confirm', await page.evaluate(() => !_up && _plUpConfirm) && /armed/.test(await page.textContent('#pl-status')));
  await page.click('#pl-up');
  await page.waitForFunction(() => !_up, null, { timeout: 15000 }).catch(() => {});
  check('armed: second tap uploads', /Uploaded/.test(await page.textContent('#pl-status')));
  await page.evaluate(() => { __sim.armed = false; });

  console.log('▶ download with changes');
  await page.evaluate(() => { __sim.mission = [{ lat: -26.65, lon: 153.06, alt: 0 }, { lat: -26.64, lon: 153.05, alt: 50, cmd: 16 }]; _plan.items[0].alt = 99; _plChanged(); plDownload(); });
  check('download asks before replacing changes', await page.evaluate(() => _plan.items.length === 5) && /replaced/.test(await page.textContent('#pl-status')));
  await page.click('#pl-dl');
  await page.waitForFunction(() => _plan.items.length === 1, null, { timeout: 8000 }).catch(() => {});
  check('second tap downloads', await page.evaluate(() => _plan.items.length === 1 && _plan.items[0].alt === 50 && !_plan.dirty));

  console.log('▶ files + saved');
  const txt = await page.evaluate(() => { _plan.items = [ _plNewItem(22, 0, 0, 40), _plNewItem(16, -26.64, 153.05, 80), _plNewItem(17, -26.63, 153.04, 90), { cmd: 183, p: [9, 1900, 0, 0], lat: 0, lon: 0, alt: 0, frame: 3 }, _plNewItem(20, 0, 0, 0)];
    _plan.items[2].p[2] = -70; _plChanged(); return plToWaypoints(); });
  check('export is QGC WPL 110 with home + 5 lines', txt.startsWith('QGC WPL 110\n0\t1\t0\t16') && txt.trim().split('\n').length === 7);
  const rt = await page.evaluate(t => { const a = plParseWaypoints(t); return _plSig(a) === _plSig(_plan.items); }, txt);
  check('import(export(plan)) round-trips', rt);
  const mp = 'QGC WPL 110\r\n0\t1\t0\t16\t0\t0\t0\t0\t-35.363262\t149.165237\t584.09\t1\r\n1\t0\t3\t22\t15\t0\t0\t0\t0\t0\t30\t1\r\n2\t0\t3\t16\t0\t0\t0\t0\t-35.36\t149.16\t100\t1\r\n3\t0\t3\t21\t0\t0\t0\t0\t-35.3632\t149.1652\t0\t1\r\n';
  await page.evaluate(t => plImportText('content://x/primary:Download/field.waypoints', t), mp);
  check('imports a Mission Planner file (CRLF)', await page.evaluate(() => _plan.items.map(i => i.cmd).join() === '22,16,21' && _plan.name === 'field'));
  await page.evaluate(() => plImportText('x.txt', 'hello'));
  check('bad file rejected with a message', await page.evaluate(() => _plan.items.length === 3) && /Import failed/.test(await page.textContent('#pl-status')));
  await page.evaluate(() => { plTab('saved'); document.getElementById('mission-log-name').value = 'Field A'; saveCurrentMission(); });
  check('saved plan listed', /Field A/.test(await page.textContent('#missions-list-body')));
  await page.evaluate(() => { plTab('plan'); _plClearPending = true; plClear(); });
  check('clear', await page.evaluate(() => _plan.items.length === 0));
  await page.evaluate(() => { plTab('saved'); });
  await page.click('#missions-list-body .mission-card-view');
  check('load saved plan', await page.evaluate(() => _plan.items.map(i => i.cmd).join() === '22,16,21' && _plTabName === 'plan'));
  await page.evaluate(() => { window.Android.openFile = () => { window.__opened = 1; }; plImport(); });
  check('import uses the native file picker', await page.evaluate(() => window.__opened === 1));
  await page.evaluate(() => { window.Android.saveFile = (n, t) => { window.__saved = [n, t]; }; _plan.name = 'Field A'; plExport(); });
  check('export hands name + text to native', await page.evaluate(() => window.__saved && window.__saved[0] === 'Field A.waypoints' && window.__saved[1].startsWith('QGC WPL 110')));
  await page.evaluate(() => onFileResult(2, true, 'primary:Download/b.waypoints', 'QGC WPL 110\n0\t1\t0\t16\t0\t0\t0\t0\t1\t2\t0\t1\n1\t0\t3\t16\t0\t0\t0\t0\t-26.6\t153.1\t70\t1\n'));
  check('native open result imports', await page.evaluate(() => _plan.items.length === 1 && _plan.items[0].alt === 70 && _plan.name === 'b'));

  console.log('▶ close');
  await page.evaluate(() => closeMissions());
  check('closing restores flight route + overlays', await page.evaluate(() => wpMarkers.length === 1 && getComputedStyle(document.getElementById('qb')).display !== 'none' && !_plActive));
  await page.evaluate(() => { __sim.mode = 15; }); await sleep(1100);
  await page.evaluate(() => { __sim.log.length = 0; __sim.rx.length = 0; guidedAltSet = true; });
  await page.mouse.click(430, 200); await sleep(200);
  check('GUIDED tap works again after closing', await page.evaluate(() => __sim.rx.some(r => r.msg === 75 || r.msg === 86)));
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
