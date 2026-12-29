// Mission upload in flight: slow, lossy radio links with ArduPilot's own upload rules (sim.ap in fcsim.js).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html', OLD = process.argv[3] === 'old';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const errs = [];
  const one = async (name, ap, o = {}) => {
    const page = await b.newPage({ viewport: { width: 844, height: 390 } }); page.on('pageerror', e => errs.push(e.message));
    await page.route(/^https?:/, r => r.abort()); await page.addInitScript(sim); await page.goto('file://' + html);
    await page.evaluate(() => { try { _bootHide(true); } catch {} __sim.mode = 5; __sim.mission = Array.from({ length: 12 }, (_, i) => ({ lat: -26.65 - i / 1000, lon: 153.06, alt: 40, cmd: 16 })); window.onGCSReady('10.0.0.1', 14550, 14555, true); });
    await page.waitForFunction(() => tele && tele.fcSysId === 1);
    await page.evaluate(() => Object.assign(tele, { homeLat: -26.65, homeLon: 153.06, lat: -26.65, lon: 153.06 })); await sleep(700);
    await page.evaluate(([ap, o]) => { __sim.armed = true; openPage('mission'); clearTimeout(tele.missionDl.timer); tele.missionDl.active = false; tele.missionLoaded = true; _plWantDl = false; if (o.mode) __sim.mode = o.mode;
      _plan.items = Array.from({ length: 8 }, (_, i) => _plNewItem(16, -26.64 + i / 1000, 153.07, 100 + i)); _plan.dirty = true; __sim.noFinalAck = !!o.noAck; __sim.ap = ap; plRender(); }, [ap, { mode: o.mode, noAck: o.noAck }]);
    await sleep(1200);
    await page.evaluate(() => { plUpload(); if (!_up) plUpload(); });
    if (o.during) await o.during(page);
    const t = Date.now(); await page.waitForFunction(() => !_up, null, { timeout: 120000 }).catch(() => {});
    const r = await page.evaluate(() => ({ st: $id('pl-status').textContent, ok: __sim.mission.length === 9 && __sim.mission.slice(1).every((m, i) => m.alt === 100 + i), n: __sim.mission.length, counts: __sim.apCounts, bad: __sim.apBadSeq || 0, to: __sim.apTimeouts || 0 }));
    r.s = Math.round((Date.now() - t) / 1000); r.page = page;
    if (o.good !== false) check(name, r.ok && /Uploaded 8/.test(r.st), JSON.stringify([r.st, r.s + ' s', 'counts ' + r.counts, 'out of order ' + r.bad]));
    if (!o.keep) await page.close();
    return r;
  };
  await one('good link', { up: 30, down: 30 });
  await one('900 MHz ELRS: 0.7 s each way', { up: 700, down: 700, bps: 200 });
  await one('slow and full: 1.5 s up, 2.5 s down', { up: 1500, down: 2500, bps: 150 });
  await one('1 in 4 messages lost', { up: 500, down: 500, loss: 0.25, bps: 250 });
  for (let i = 1; i <= 2; i++) { const r = await one('', { up: 800, down: 800, loss: 0.4, bps: 250 }, { good: false }); check('weak, 40% lost: gets there or says it did not', r.ok ? !/fail/i.test(r.st) : !/✓/.test(r.st), r.st + ' ' + r.s + ' s'); }
  if (OLD) { console.log(`\n${pass}/${total} passed (old version)`); await b.close(); return; }
  await one('last reply lost: read back and compared', { up: 300, down: 300 }, { noAck: true });
  await one('radio cut for 12 s half-way: starts again by itself', { up: 200, down: 200 }, { during: async p => { await p.waitForFunction(() => _up && _up.max >= 3, null, { timeout: 20000 }); await p.evaluate(() => { __sim.ap.loss = 1; }); await sleep(12000); await p.evaluate(() => { __sim.ap.loss = 0; }); } });
  let r = await one('', { up: 200, down: 200, loss: 1 }, { good: false, keep: true });
  check('no answer at all: patient, then says so and what to do', r.s >= 25 && r.s <= 45 && /No answer|no answer/.test(r.st) && /AUTO/.test(r.st), r.s + ' s ' + r.st);
  check('  …and the text fits', await r.page.evaluate(() => { const e = $id('pl-status'); return e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().height < 80; })); await r.page.close();
  r = await one('', { up: 200, down: 200 }, { good: false, keep: true, during: async p => { await p.waitForFunction(() => _up && _up.max >= 3, null, { timeout: 20000 }); await p.evaluate(() => { __sim.ap.loss = 1; }); } });
  check('dies half-way: warns the aircraft may have a mix', /mix of the old and new/.test(r.st) && r.n === 9, r.s + ' s ' + r.st); await r.page.screenshot({ path: path.join(__dirname, 'up_fail.png') }); await r.page.close();
  r = await one('', { up: 200, down: 200, loss: 1 }, { good: false, during: async p => { await sleep(500); await p.click('#pl-up'); const a = await p.evaluate(() => !!_up); await sleep(2200); const l = await p.textContent('#pl-up'); await p.click('#pl-up'); check('Stop works, but not from an accidental extra tap', a && /Stop/.test(l) && await p.evaluate(() => !_up), l); } });
  // in AUTO: a clear question first
  const page = (await one('AUTO: uploads after a second tap', { up: 30, down: 30 }, { mode: 10, keep: true })).page;
  await page.evaluate(() => { _plan.items[0].alt = 55; _plChanged(); plUpload(); });
  check('AUTO: says it’s flying this mission now', /flying this mission now/.test(await page.textContent('#pl-status')), await page.textContent('#pl-status'));
  // leave the planner while it uploads: told by a message
  await page.evaluate(() => { window.__t = []; const o = showToast; showToast = (m, t) => { __t.push(m); return o(m, t); }; __sim.ap = { up: 400, down: 400 }; plUpload(); closeMissions(); });
  await page.waitForFunction(() => !_up, null, { timeout: 60000 }); check('left the planner: a message says it finished', (await page.evaluate(() => __t.join('|'))).includes('uploaded'), await page.evaluate(() => __t.join('|')));
  // background requests wait
  const n = await page.evaluate(async () => { __sim.ap = { up: 1500, down: 1500, bps: 150 }; openMissions(); _plan.items[0].alt = 56; _plan.dirty = true; _plUpConfirm = true; __sim.rx.length = 0; plUpload(); await new Promise(r => { const t = setInterval(() => { if (!_up) { clearInterval(t); r(); } }, 200); }); const c = {}; __sim.rx.forEach(x => c[x.msg] = (c[x.msg] || 0) + 1); return c; });
  check('nothing else is asked for meanwhile', !n[66] && !n[20] && !n[21] && !n[76], JSON.stringify(n));
  check('an item is sent about once, not once a second', n[73] <= 13, n[73] + ' for 9');
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close(); process.exit(pass === total ? 0 : 1);
})();
