// Getting out of the replay (‹ Report, ×, Android back) and zooming the report charts.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const bin = fs.readFileSync('/home/claude/logsamples/synthetic.bin').toString('base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);
  const id = await page.evaluate(async b64 => { localStorage.removeItem('gcs.flights'); delete Android.logOpen;
    const r = await _floRun(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), 'synthetic.bin', 'review', { name: 'CODx' }); return r.id; }, bin);
  await page.evaluate(i => flOpenReport(i), id);
  await sleep(400);
  const where = () => page.evaluate(() => ({ page: _openPage, rv: !!_fl.rv, menu: document.body.classList.contains('menu-open') }));

  console.log('▶ out of the replay');
  check('report open after import', (await where()).page === 'flight');
  await page.click('#page-flight .pg-btn.primary');           // ▶ Replay on map
  await sleep(300);
  check('replay on the map, bar says ‹ Report', (await where()).rv && (await page.textContent('#fl-rv-back')).trim() === 'Report');
  const backBox = await page.evaluate(() => { const r = $id('fl-rv-back').getBoundingClientRect(), x = document.querySelector('#fl-rv .x-btn').getBoundingClientRect(); return { w: r.width, h: r.height, vis: r.right < innerWidth && x.right <= innerWidth && r.top > 0 }; });
  check('back button visible and tappable on a phone', backBox.vis && backBox.h >= 32, JSON.stringify(backBox));
  await page.click('#fl-rv-back');
  await sleep(300);
  let w = await where();
  check('‹ Report: one tap back to the report', w.page === 'flight' && !w.rv && await page.evaluate(i => _fr.id === i, id), JSON.stringify(w));
  await page.click('#page-flight .pg-btn.primary'); await sleep(300);
  await page.click('#fl-rv .x-btn'); await sleep(200);
  w = await where();
  check('× closes to the live map', !w.page && !w.rv, JSON.stringify(w));

  console.log('▶ Android back gesture (window.onBack)');
  await page.evaluate(() => { openMenu(); openPage('flights'); });          // the way in for a person: menu → Flights → a flight
  await page.evaluate(i => flOpenReport(i), id); await sleep(200);
  await page.click('#page-flight .pg-btn.primary'); await sleep(300);
  check('back in replay → report', await page.evaluate(() => window.onBack()) && (await where()).page === 'flight' && !(await where()).rv);
  check('back in report → flight list', await page.evaluate(() => window.onBack()) && (await where()).page === 'flights');
  check('back in a page opened from the menu → menu', await page.evaluate(() => window.onBack()) && !(await where()).page && (await where()).menu);
  await page.evaluate(() => window.onBack());
  check('back on the bare map → not handled (app goes to background)', (await page.evaluate(() => window.onBack())) === false);
  await page.evaluate(() => openMenu());
  check('back closes the menu', await page.evaluate(() => window.onBack()) && !(await where()).menu);
  await page.evaluate(() => askConfirm('Test?', 'x', 'OK', () => {}));
  check('back dismisses a dialog first', await page.evaluate(() => window.onBack() && !$id('ask-modal').classList.contains('open')));

  console.log('▶ export menu');
  await page.evaluate(i => { flOpenReport(i); }, id); await sleep(200);
  await page.click('#page-flight .pg-btn.primary'); await sleep(300);
  await page.click('.fl-rv-exw > .fl-rv-b');
  const em = await page.evaluate(() => { const m = $id('fl-rv-exm'), r = m.getBoundingClientRect(); return { open: m.classList.contains('open'), n: m.querySelectorAll('button').length, inView: r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth }; });
  check('Export ▾ opens CSV / KML / .tlog, on screen', em.open && em.n === 3 && em.inView, JSON.stringify(em));
  await page.screenshot({ path: path.join(__dirname, 'navzoom_export.png') });
  await page.click('.fl-rv-exm button:has-text(".tlog")'); await sleep(200);
  check('picking .tlog exports and closes the menu', await page.evaluate(() => !!_flo.lastTlog && !$id('fl-rv-exm').classList.contains('open')));
  await page.click('#fl-rv-ev'); 
  check('back closes an open export menu before leaving', await page.evaluate(() => { flExportMenu({ stopPropagation() {} }); return window.onBack() && !!_fl.rv; }));

  console.log('▶ chart zoom');
  await page.click('#fl-rv-back'); await sleep(300);
  const st = () => page.evaluate(() => ({ v0: Math.round(_fr.v0), v1: Math.round(_fr.v1), T: Math.round(_fr.T), lbl: $id('fr-zlbl').textContent, fit: $id('fr-zfit').disabled }));
  let z = await st();
  check('starts on the whole flight', z.v0 === 0 && z.v1 === z.T && z.fit, JSON.stringify(z));
  await page.evaluate(() => frCursor(300));
  await page.click('#fr-zin'); await page.click('#fr-zin');
  z = await st();
  check('+ twice: ×4 around the cursor (300 s)', Math.abs((z.v1 - z.v0) - z.T / 4) <= 1 && z.v0 < 300 && z.v1 > 300 && /×4/.test(z.lbl) && !z.fit, JSON.stringify(z));
  const px = await page.evaluate(() => { const ch = _fr.charts[0], W = ch.cv.clientWidth; return [_frX(_fr.v0, W), _frX(_fr.v1, W), W]; });
  check('charts map the window to their full width', Math.abs(px[0]) < 0.01 && Math.abs(px[1] - px[2]) < 0.01, JSON.stringify(px));
  // pinch: two fingers on a chart moving apart
  const cv = await page.evaluate(() => { const r = _fr.charts[2].cv.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; });
  const before = z.v1 - z.v0;
  await page.evaluate(c => { const el = _fr.charts[2].cv, ev = (t, id, x) => el.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: x, clientY: c.y, bubbles: true, pointerType: 'touch', buttons: 1 }));
    ev('pointerdown', 11, c.x + c.w * 0.4); ev('pointerdown', 12, c.x + c.w * 0.6);
    for (let k = 1; k <= 5; k++) { ev('pointermove', 11, c.x + c.w * (0.4 - k * 0.04)); ev('pointermove', 12, c.x + c.w * (0.6 + k * 0.04)); }
    ev('pointerup', 11, 0); ev('pointerup', 12, 0); }, cv);
  z = await st();
  check('pinch apart zooms in (≈ ×3 more)', (z.v1 - z.v0) < before / 2.5 && (z.v1 - z.v0) > before / 3.5, before + ' → ' + (z.v1 - z.v0));
  // ctrl + wheel zooms out
  const w0 = z.v1 - z.v0;
  // (Playwright's mouse.wheel ignores held modifiers, so send the trackpad-pinch style event directly)
  await page.evaluate(c => _fr.charts[2].cv.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, ctrlKey: true, clientX: c.x + c.w / 2, clientY: c.y, bubbles: true, cancelable: true })), cv);
  z = await st();
  check('ctrl + scroll zooms out', z.v1 - z.v0 > w0 * 1.5, w0 + ' → ' + (z.v1 - z.v0));
  // drag the zoom bar window to pan
  const span = z.v1 - z.v0, zb = await page.evaluate(() => { const r = $id('fr-zbar').getBoundingClientRect(), wr = $id('fr-zwin').getBoundingClientRect(); return { x: wr.left + wr.width / 2, y: r.top + r.height / 2, bw: r.width, left: r.left }; });
  await page.mouse.move(zb.x, zb.y); await page.mouse.down(); await page.mouse.move(zb.left + zb.bw * 0.15, zb.y, { steps: 5 }); await page.mouse.up();
  z = await st();
  check('dragging the zoom bar pans, keeping the zoom', Math.abs((z.v1 - z.v0) - span) <= 1 && (z.v0 + z.v1) / 2 < z.T * 0.25, JSON.stringify(z));
  await page.evaluate(() => frCursor(_fr.T - 5));
  z = await st();
  check('jumping to a moment outside the window slides to it', z.v1 >= z.T - 5 && z.v0 <= z.T - 5, JSON.stringify(z));
  await page.evaluate(() => frZoom(0.001));
  z = await st();
  check('can’t zoom past 10 s', z.v1 - z.v0 >= 10 - 0.5 && z.v1 - z.v0 <= 10.5 && (await page.evaluate(() => $id('fr-zin').disabled)), JSON.stringify(z));
  await page.evaluate(() => frZoomTo(200, 260));
  await page.click('#page-flight .pg-btn.primary'); await sleep(300);
  await page.click('#fl-rv-back'); await sleep(300);
  z = await st();
  check('zoom kept when coming back from the replay', z.v0 === 200 && z.v1 === 260, JSON.stringify(z));
  await page.evaluate(() => { const ch = [...document.querySelectorAll('#fr-charts .fr-chart')].find(c => /Bank/.test(c.textContent)); ch.scrollIntoView({ block: 'center' }); });
  await sleep(200);
  await page.screenshot({ path: path.join(__dirname, 'navzoom_phone.png') });
  await page.click('#fr-zfit');
  z = await st();
  check('Fit shows the whole flight again', z.v0 === 0 && z.v1 === z.T && z.fit, JSON.stringify(z));
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
