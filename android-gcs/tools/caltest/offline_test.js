// Offline map cache — 2026.12.12.9
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const JPG = fs.readFileSync(path.join(__dirname, 'tile_test.jpg')), PNG = fs.readFileSync(path.join(__dirname, 'label_test.png'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
const net = { online: true, hits: 0, imagery: 0, labels: 0 };
const CENTER = [-26.65, 153.07];          // somewhere on the Sunshine Coast
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 } });
  await ctx.route(/^https?:/, r => {
    const u = r.request().url();
    if (!/arcgisonline/.test(u)) return r.abort();
    if (!net.online) return r.abort('internetdisconnected');
    net.hits++; const lab = /Reference/.test(u); lab ? net.labels++ : net.imagery++;
    return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': lab ? 'image/png' : 'image/jpeg' }, body: lab ? PNG : JPG });
  });
  await ctx.addInitScript(sim);
  await ctx.addInitScript(() => {                       // an old-style cache to move across (first load only)
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    const r = indexedDB.open('aeronav-tiles-v1', 1);
    r.onupgradeneeded = e => e.target.result.createObjectStore('tiles');
    r.onsuccess = e => { const tx = e.target.result.transaction('tiles', 'readwrite'); const st = tx.objectStore('tiles');
      for (const k of ['3/7/4', '3/7/5', '4/14/9']) st.put(new Blob([new Uint8Array(1000)], { type: 'image/jpeg' }), k); tx.oncomplete = () => e.target.result.close(); };
  });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + html);
  await sleep(800);
  await page.evaluate(() => { try { _bootHide && _bootHide(true); } catch {} });

  console.log('Saving as you look');
  const moved = await page.evaluate(async () => { for (let i = 0; i < 30 && !(await indexedDB.databases()).every(d => d.name !== 'aeronav-tiles-v1'); i++) await new Promise(r => setTimeout(r, 100));
    return { v1: (await indexedDB.databases()).map(d => d.name), k: !!(await _tcGet('i/3/7/4')) }; });
  check('old cache moved across and deleted', moved.k && !moved.v1.includes('aeronav-tiles-v1'), JSON.stringify(moved));
  await page.evaluate(c => map.setView(c, 16, { animate: false }), CENTER);
  await sleep(1500);
  const s1 = await page.evaluate(() => ({ count: _tc.count, bytes: _tc.bytes, ready: _tc.sumReady }));
  check('imagery and labels fetched', net.imagery > 4 && net.labels > 4, JSON.stringify(net));
  check('tiles saved with a running total', s1.ready && s1.count >= net.imagery + net.labels && s1.bytes > 10000, JSON.stringify(s1));
  const hasL = await page.evaluate(async () => { const z = 16, c = map.project(map.getCenter(), z).divideBy(256).floor(); return !!(await _tcGet(`l/${z}/${c.x}/${c.y}`)) && !!(await _tcGet(`i/${z}/${c.x}/${c.y}`)); });
  check('place names are saved too', hasL);
  const blobs = await page.evaluate(() => [...document.querySelectorAll('#map .leaflet-tile')].filter(i => i.complete && i.naturalWidth).length);
  check('tiles show on the map', blobs > 4, blobs);
  for (let n = -1, same = 0, k = 0; same < 4 && k < 40; k++) { const c = await page.evaluate(() => _tc.count); same = c === n ? same + 1 : 0; n = c; await sleep(300); }      // until the last tiles are in
  await sleep(500); s1.count = await page.evaluate(async () => { _tc.dirty = true; await _tcFlushSum(); return _tc.count; }); await sleep(200);

  console.log('No signal');
  net.online = false; const before = net.hits;
  await page.reload(); await sleep(900);
  await page.evaluate(() => { try { _bootHide(true); } catch {} });
  await page.evaluate(c => map.setView(c, 16, { animate: false }), CENTER); await sleep(1200);
  const off = await page.evaluate(() => ({ shown: [...document.querySelectorAll('#map .leaflet-tile')].filter(i => i.complete && i.naturalWidth > 1).length, sum: [_tc.count, _tc.sumReady] }));
  check('saved view shows with no signal', off.shown > 4, JSON.stringify(off));
  check('total kept across restarts', off.sum[1] && off.sum[0] === s1.count, JSON.stringify(off.sum) + ' vs ' + s1.count);
  await page.evaluate(() => map.setZoom(18, { animate: false })); await sleep(1500);
  const oz = await page.evaluate(() => { const t = [...document.querySelectorAll('#map .leaflet-tile-container img')].filter(i => i.src.startsWith('data:image/jpeg')); return t.length; });
  check('closer than saved → enlarged from the saved zoom', oz > 4, oz);
  check('"No internet" toast', await page.evaluate(() => /No internet/.test(document.body.innerText)));
  check('nothing reached the network', net.hits === before);

  console.log('Offline maps page');
  net.online = true;
  await page.evaluate(() => { map.setZoom(16, { animate: false }); openMenu(); }); await sleep(200);
  check('menu tile with the saved size', await page.evaluate(() => /Offline maps/.test($id('menu-tiles').innerText) && /MB saved/.test($id('menu-tiles').innerText)), await page.evaluate(() => $id('menu-tiles').innerText.split('\n').slice(-3).join(' | ')));
  await page.evaluate(() => openPage('offline')); await sleep(600);
  const pg = await page.evaluate(() => ({ size: $id('om-size').textContent, count: $id('om-count').textContent, keep: $id('om-keep').classList.contains('on'), lim: $id('om-limit').querySelector('.on').textContent, rows: document.querySelectorAll('#om-cov .om-z').length, sum: (document.querySelector('#om-cov .om-sum') || {}).textContent }));
  check('page shows size, tiles, setting and limit', /MB/.test(pg.size) && /tiles/.test(pg.count) && pg.keep && pg.lim === '1 GB', JSON.stringify(pg));
  check('area check runs on open', pg.rows >= 3 && /zoom 16/.test(pg.sum), JSON.stringify(pg));
  const cov = await page.evaluate(() => [...document.querySelectorAll('#om-cov .om-z em')].map(e => e.textContent));
  check('zoom 16 all saved, deeper zooms not', cov[cov.length - 4] === 'All' && cov[cov.length - 1] !== 'All', JSON.stringify(cov));
  await page.screenshot({ path: '/tmp/offline_page.png' });

  console.log('Gaps on the map');
  await page.evaluate(() => { closePage(); map.setZoom(17, { animate: false }); }); await sleep(100);
  await page.evaluate(() => omGaps(true)); await sleep(150);
  const g0 = await page.evaluate(() => document.querySelectorAll('.om-gap').length);
  await sleep(1500);
  const g1 = await page.evaluate(() => document.querySelectorAll('.om-gap').length);
  check('gaps marked, then cleared as the tiles save', g1 < g0 || (g0 === 0 && g1 === 0), g0 + ' → ' + g1);
  await page.evaluate(() => map.setZoom(19, { animate: false })); await sleep(120);
  net.online = false; await sleep(50);
  await page.evaluate(() => map.panBy([2000, 0], { animate: false })); await sleep(900);
  const g2 = await page.evaluate(() => document.querySelectorAll('.om-gap').length);
  check('unsaved tiles stay marked', g2 > 0, g2);
  check('chip with Done', await page.evaluate(() => $id('om-gaps-chip').classList.contains('show')));
  await page.screenshot({ path: '/tmp/offline_gaps.png' });
  await page.evaluate(() => omGaps(false));
  check('Done removes the boxes', await page.evaluate(() => !document.querySelectorAll('.om-gap').length && !$id('om-gaps-chip').classList.contains('show')));
  net.online = true;

  console.log('Limit, setting, delete');
  const ev = await page.evaluate(async () => {
    const before = _tc.count; _tc.limitMB = (_tc.bytes * 0.5) / 1048576;
    await _tcPut('i/1/0/0', new Blob([new Uint8Array(100)]));
    await new Promise(r => setTimeout(r, 400)); await _tcEvict();
    const res = { before, after: _tc.count, bytes: _tc.bytes, lim: _tc.limitMB * 1048576, newest: !!(await _tcGet('i/1/0/0')) };
    _tc.limitMB = 1024; return res;
  });
  check('over the limit → oldest go first, down to 90 %', ev.after < ev.before && ev.bytes <= ev.lim * 0.9 + 1 && ev.newest, JSON.stringify(ev));
  const keep = await page.evaluate(async () => { _tc.keep = false; const c = _tc.count; await _tcPut('i/2/1/1', new Blob([new Uint8Array(50)])); const r = _tc.count === c && !(await _tcGet('i/2/1/1')); _tc.keep = true; return r; });
  check('saving switched off → nothing new kept', keep);
  await page.evaluate(() => openPage('offline')); await sleep(150);
  await page.evaluate(() => omSetLimit(512)); 
  check('space limit choice remembered', await page.evaluate(() => JSON.parse(localStorage.getItem('gcs.tiles')).limitMB === 512 && $id('om-limit').querySelector('.on').textContent === '512 MB'));
  await page.evaluate(() => omClear()); await sleep(100);
  await page.evaluate(() => { const b = [...document.querySelectorAll('#ask-modal button')].find(x => /Delete/.test(x.textContent)); b.click(); }); await sleep(400);
  check('delete empties it', await page.evaluate(() => _tc.count === 0 && _tc.bytes === 0 && /^0\.0 MB/.test($id('om-size').textContent)), await page.evaluate(() => $id('om-size').textContent));

  console.log('Stale tiles refresh');
  await page.evaluate(() => { closePage(); map.setView([-26.7, 153.1], 15, { animate: false }); }); await sleep(1200);
  const st = await page.evaluate(async () => { const z = 15, c = map.project(map.getCenter(), z).divideBy(256).floor(), k = `i/${z}/${c.x}/${c.y}`;
    const db = await _tcOpen; const v = await _tcReq(db.transaction('tiles').objectStore('tiles').get(k)); v.f = Date.now() - 200 * 864e5;
    await _tcReq(db.transaction('tiles', 'readwrite').objectStore('tiles').put(v, k)); return k; });
  const h0 = net.imagery;
  await page.evaluate(() => { map.setView([20, 20], 15, { animate: false }); }); await sleep(300);
  await page.evaluate(() => { map.setView([-26.7, 153.1], 15, { animate: false }); }); await sleep(1200);
  const fresh = await page.evaluate(async k => { const db = await _tcOpen; const v = await _tcReq(db.transaction('tiles').objectStore('tiles').get(k)); return Date.now() - v.f < 60000; }, st);
  check('tile older than 180 days fetched again in the background', fresh && net.imagery > h0, String(fresh));
  check('no page errors', !errs.length, errs.join(' | '));
  await b.close();
  console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
})();
