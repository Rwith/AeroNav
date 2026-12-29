// Every mission item type: against Mission Planner's own list, then made, sent, read back, saved and opened again.
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html', sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms)); let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d !== '' ? '  — ' + d : '')); };
const xml = fs.readFileSync(path.join(__dirname, 'mavcmd.xml'), 'utf8'), MP = {};
for (const [tag, k] of [['AC2', 'c'], ['APM', 'p'], ['APRover', 'r']]) { const s = xml.slice(xml.indexOf('<' + tag + '>') + tag.length + 2, xml.indexOf('</' + tag + '>')); MP[k] = [...s.matchAll(/^    <([A-Z_]+)>([\s\S]*?)^    <\/\1>/gm)].map(m => [m[1], [...m[2].matchAll(/<(P1|P2|P3|P4|X|Y|Z)[^>]*>([^<]*)</g)].map(x => [x[1], x[2].trim()]).filter(x => x[1])]); }
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); const errs = [];
  const open = async (o = {}) => { const page = await b.newPage({ viewport: o.vp || { width: 844, height: 390 } }); page.on('pageerror', e => errs.push(e.message)); await page.route(/^https?:/, r => r.abort()); await page.addInitScript(sim); await page.goto('file://' + html);
    await page.evaluate(() => { try { _bootHide(true); } catch {} __sim.mode = 5; window.onGCSReady('10.0.0.1', 14550, 14555, true); }); await page.waitForFunction(() => tele && tele.fcSysId === 1); await page.evaluate(() => Object.assign(tele, { homeLat: -26.65, homeLon: 153.06, lat: -26.65, lon: 153.06 })); await sleep(500); await page.evaluate(() => openPage('mission')); await sleep(1500); return page; };
  const page = await open();
  console.log('▶ the same list as Mission Planner');
  for (const [k, kind, type] of [['p', 'plane', 1], ['c', 'copter', 2], ['r', 'rover', 10]]) {
    const r = await page.evaluate(([k, list, type]) => { const v = _plV(), was = v.mavType; v.mavType = type; const by = Object.fromEntries(Object.entries(_PL_MP).map(([c, n]) => [n, +c])), miss = [], fld = [];
      for (const [n, f] of list) { const c = by[n]; if (!c || !PL_DEF[c].v.includes(k)) { miss.push(n); continue; } if (c === 177) continue; const have = _plFields(c).map(x => String(x[0])); const pos = PL_TYPE[c] || PL_DEF[c].pos;
        for (const [w, l] of f) { const at = { P1: '0', P2: '1', P3: '2', P4: '3', X: 'x', Y: 'y', Z: 'z' }[w]; if (have.includes(at) || (pos && 'xyz'.includes(at))) continue; fld.push(n + ' ' + w + ' ' + l); } }
      v.mavType = was; return { miss, fld, kind: list.length }; }, [k, MP[k], type]);
    check(kind + ': all ' + r.kind + ' types can be made', !r.miss.length && r.kind > 35, r.miss.join(', ')); check(kind + ': with every field', !r.fld.length, r.fld.join(' | '));
  }
  console.log('▶ through the picker');
  await page.evaluate(() => { _plan.items = [_plNewItem(22, -26.65, 153.06, 50), _plNewItem(16, -26.64, 153.07, 100), _plNewItem(16, -26.63, 153.08, 120)]; _plan.sel = 1; _plan.undo = []; _plChanged(); });
  await page.click('.pl-acts .wide'); await sleep(200); const n = await page.$$eval('#plp .plp-r', l => l.length); check('Add after opens the list', n > 45, n + ' for a plane');
  await page.screenshot({ path: 'wp_pick.png' });
  await page.fill('#plp-q', 'servo'); const s = await page.$$eval('#plp .plp-r', l => l.map(x => x.textContent)); check('search', s.length === 2 && /Move a servo/.test(s[0]), s.join(' | '));
  await page.fill('#plp-q', 'DO_SET_RELAY'); check('Mission Planner’s names work too', (await page.$$('#plp .plp-r')).length === 1);
  await page.fill('#plp-q', 'move a servo'); await page.click('#plp .plp-r'); await sleep(200);
  check('added after the waypoint', await page.evaluate(() => _plan.items.map(i => i.cmd).join() === '22,16,183,16' && _plan.sel === 2)); check('ready to use: servo 9 at 1500', await page.evaluate(() => _plan.items[2].p.join() === '9,1500,0,0'));
  await page.click('.pl-ed .pl-step button[aria-label=More] >> nth=1'); check('＋ on position', await page.evaluate(() => _plan.items[2].p[1] === 1550));
  await page.screenshot({ path: 'wp_servo.png' });
  check('its line says what it does', /Servo number 9 · Position 1550 µs/.test(await page.textContent('.pl-row.sel .pl-t small')), await page.textContent('.pl-row.sel .pl-t small'));
  await page.click('.pl-type'); await page.fill('#plp-q', 'gripper'); await page.click('#plp .plp-r'); await sleep(150); await page.selectOption('.pl-ed select', '1'); check('changed to another type; choices are words', await page.evaluate(() => _plan.items[2].cmd === 211 && _plan.items[2].p[1] === 1) && /Grab/.test(await page.textContent('.pl-row.sel .pl-t small')));
  await page.evaluate(() => plSetType(16)); check('and back to a waypoint near the last one', await page.evaluate(() => { const i = _plan.items[2]; return i.cmd === 16 && Math.abs(i.lat + 26.64) < 0.01 && i.alt === 100 && i.frame === 3; }));
  await page.evaluate(() => { const u = _plan.undo.length; plPick('add'); plPickDone(18); window.__u = _plan.undo.length - u; }); check('a loiter, half-way to the next one; one Undo', await page.evaluate(() => _plan.items[3].cmd === 18 && _plan.items[3].p[0] === 1 && __u === 1));
  await page.evaluate(() => { plPick('add'); plPickDone(201); }); await sleep(150); check('a camera target has a marker to drag', await page.evaluate(() => _plan.items[4].cmd === 201 && _plHasPos(_plan.items[4]) && document.querySelectorAll('.pl-mk').length === 6)); 
  await page.evaluate(() => { plPick('add'); }); await page.evaluate(() => window.onBack()); check('Back closes the list, not the planner', await page.evaluate(() => !$id('plp').classList.contains('open') && _plActive));

  console.log('▶ every type: to the aircraft and back');
  const res = await page.evaluate(async () => {
    const cmds = Object.keys(PL_DEF).map(Number).filter(c => c !== 177); const near = { lat: -26.64, lon: 153.07, alt: 80 };
    _plan.items = [_plNewItem(16, -26.64, 153.07, 100)]; for (const c of cmds) { const it = PL_TYPE[c] ? _plNewItem(c, -26.63, 153.08, 90) : _plNewAction(c, near); _plFields(c).forEach(([w, , , s], i) => { if (!Array.isArray(s)) _plPut(it, w, i + 3); }); _plan.items.push(it); }
    _plan.sel = -1; _plan.dirty = true; const want = _plClone(_plan.items); plUpload(); if (!_up) plUpload(); const t = Date.now(); while (_up && Date.now() - t < 60000) await new Promise(r => setTimeout(r, 100));
    const msg = _plMsg; _plan.dirty = false; _plan.items = []; plDownload(); const t2 = Date.now(); while (_plan.items.length < want.length && Date.now() - t2 < 60000) await new Promise(r => setTimeout(r, 100));
    const bad = want.map((w, i) => { const g = _plan.items[i]; if (!g || g.cmd !== w.cmd) return w.cmd + ' missing'; const f = _plFields(w.cmd).filter(([k]) => Math.abs(_plGet(w, k) - _plGet(g, k)) > 0.001); return f.length ? w.cmd + ' ' + f.map(x => x[1] + ' ' + _plGet(w, x[0]) + '→' + _plGet(g, x[0])) : null; }).filter(Boolean);
    const text = plToWaypoints(), back = plParseWaypoints(text); const fileBad = want.filter((w, i) => _plFields(w.cmd).some(([k]) => Math.abs(_plGet(w, k) - _plGet(back[i], k)) > 0.001)).map(w => w.cmd); const line = text.split('\n').find(l => l.split('\t')[3] === '203');
    return { n: want.length, msg, bad, fileBad, line };
  });
  check('all ' + res.n + ' uploaded', res.msg && res.msg[0] === 'good', JSON.stringify(res.msg)); check('all came back the same', !res.bad.length, res.bad.join(' | ')); check('…and through a .waypoints file', !res.fileBad.length, res.fileBad.join()); check('numbers in the file are Mission Planner’s (a photo is 1, not 0.0000001)', /\t203\t(\S+\t){4}\d+\t\d+\t/.test(res.line), res.line);
  check('after a download the status is “Same as the aircraft”', await page.evaluate(() => _plSig(_plan.items) === _plSig(_plV().missionRaw)), await page.textContent('#pl-status'));
  const wide = await page.evaluate(() => { const bad = []; for (let i = 0; i < _plan.items.length; i++) { _plan.sel = i; plRender(); const e = document.querySelector('.pl-ed'); if (!e) { bad.push(_plan.items[i].cmd + ' no editor'); continue; } const w = e.getBoundingClientRect().right; e.querySelectorAll('button,input,select,label,.pl-step').forEach(x => { if (x.getBoundingClientRect().right > w + 1) bad.push(_plan.items[i].cmd + ' ' + (x.textContent || x.tagName).slice(0, 20)); }); } return [...new Set(bad)]; });
  check('every editor fits', !wide.length, wide.join(' | '));
  console.log('▶ firmware that doesn’t know a type');
  const m = await page.evaluate(async () => { _plan.items = [_plNewItem(16, -26.64, 153.07, 100), _plNewItem(36, -26.63, 153.08, 100)]; const o = window._upOnRequest; let n = 0; window._upOnRequest = function (v, p, a) { if (u16(p, 0) === 2 && !n++) { const f = fcSend; fcSend = () => {}; o.apply(this, arguments); fcSend = f; setTimeout(() => window._upOnAck(v, [GCS_SYS, 0, 3]), 5); return; } return o.apply(this, arguments); }; _plan.dirty = true; plUpload(); if (!_up) plUpload(); await new Promise(r => setTimeout(r, 1500)); window._upOnRequest = o; return _plMsg; });
  check('says which one', /doesn’t know item 2 \(Arc\)/.test(m[1]), m[1]);
  check('no page errors', !errs.length, errs.join(' | ')); console.log(`\n${pass}/${total} passed`); await b.close(); process.exit(pass === total ? 0 : 1);
})();
