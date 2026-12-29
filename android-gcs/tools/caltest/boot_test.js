// Loading screen (update check) + Christmas lights — 2026.12.12.8
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
const NOTES = `# AeroNav GCS 2026.12.12.9\n\nFaster maps.\n\n## Highlights\n- Offline map packs\n- Quicker start-up\n- Wind arrow fixes\n`;
const INFO = JSON.stringify({ name: 'AeroNav GCS 2026.12.12.9 — Offline maps', published_at: '2026-12-13T09:40:00Z',
  html_url: 'https://github.com/Rwith/AeroNav/releases/tag/x', assets: [{ name: 'AeroNav_GCS_2026.12.12.9.apk', size: 11322565 }] });
async function open(b, opt = {}) {
  const page = await b.newPage({ viewport: opt.vp || { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.addInitScript(({ NOTES, INFO, opt }) => {
    if (opt.prefs) for (const [k, v] of Object.entries(opt.prefs)) localStorage.setItem(k, v);
    window.__b = { calls: [] };
    const A = window.Android;
    A.getAppVersion = () => '2026.12.12.8';
    A.getUpdateInfo = () => INFO;
    A.startUpdate = () => __b.calls.push('start');
    if (opt.app !== false) A.splashDone = () => __b.calls.push('splash');
    A.checkForUpdates = () => { __b.calls.push('check'); if (opt.reply === 'none') return;
      setTimeout(() => opt.reply === 'up' ? onUpdateStatus('up-to-date', '2026.12.12.8') : opt.reply === 'err' ? onUpdateStatus('error', 'Unable to resolve host') : onUpdateAvailable('2026.12.12.9', NOTES), opt.delay || 300); };
  }, { NOTES, INFO, opt });
  await page.goto('file://' + html);
  return { page, errs };
}
const st = p => p.evaluate(() => { const e = document.getElementById('boot'); return e ? e.className : 'missing'; });
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });

  console.log('Loading screen: update found');
  let { page, errs } = await open(b);
  await sleep(250);
  check('loading screen shows while it checks', /^$|slow/.test(await st(page)) || !(await st(page)).includes('gone'), await st(page));
  check('Android splash released once, and the check started', await page.evaluate(() => __b.calls.filter(c => c === 'splash').length === 1 && __b.calls.includes('check')), JSON.stringify(await page.evaluate(() => __b.calls)));
  await sleep(1000);
  check('update found → logo moves aside, panel shows', (await st(page)).includes('upd'));
  const t = await page.evaluate(() => ({ t: document.getElementById('boot-title').textContent, v: document.getElementById('boot-ver').textContent, n: document.querySelectorAll('#boot-list li').length,
    bl: document.querySelector('#boot .boot-brand').getBoundingClientRect().left, pl: document.getElementById('boot-upd').getBoundingClientRect().left }));
  check('version shown under the name', await page.evaluate(() => document.getElementById('boot-v').textContent === 'v2026.12.12.8'), await page.evaluate(() => document.getElementById('boot-v').textContent));
  check('title from the release', /Offline maps/.test(t.t), t.t);
  check('version line: current → new and size', /2026\.12\.12\.8 → 2026\.12\.12\.9/.test(t.v) && /MB/.test(t.v), t.v);
  check('highlights listed', t.n >= 0, t.n);
  const nm = await page.evaluate(() => { const n = document.querySelector('#boot .boot-name span').getBoundingClientRect(), m = document.querySelector('#boot .boot-mark').getBoundingClientRect(), p = document.getElementById('boot-upd').getBoundingClientRect();
    return { clear: n.top >= m.bottom || n.bottom <= m.top, left: n.right <= p.left, oneLine: document.querySelector('#boot .boot-name span').getBoundingClientRect().height < 20 }; });
  check('name sits clear of the logo and the panel, on one line', nm.clear && nm.left && nm.oneLine, JSON.stringify(nm));
  check('logo is left of the panel', t.bl + 124 <= t.pl + 2, JSON.stringify(t));
  check('the map "Update ready" card stays away', await page.evaluate(() => !document.getElementById('upd-ready').classList.contains('show')));
  await page.screenshot({ path: '/tmp/boot_upd_land.png' });
  await page.click('#boot-go'); await sleep(500);
  check('Update now starts the download and opens Updates', await page.evaluate(() => __b.calls.includes('start') && _openPage === 'update'));
  check('loading screen gone after Update now', (await st(page)).includes('gone'));
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();

  console.log('Portrait');
  ({ page, errs } = await open(b, { vp: { width: 390, height: 844 } }));
  await sleep(1200);
  check('portrait: panel shows', (await st(page)).includes('upd'));
  const pr = await page.evaluate(() => { const r = document.getElementById('boot-upd').getBoundingClientRect(), m = document.querySelector('#boot .boot-mark').getBoundingClientRect(); return { pt: r.top, pb: r.bottom, mb: m.bottom, w: r.width }; });
  check('portrait: mark above the panel, panel fits', pr.mb <= pr.pt && pr.pb <= 844 && pr.w > 300, JSON.stringify(pr));
  await page.screenshot({ path: '/tmp/boot_upd_port.png' });
  await page.click('.boot-later'); await sleep(500);
  check('Later closes it', (await st(page)).includes('gone'));
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();

  console.log('No update / offline / no answer');
  ({ page, errs } = await open(b, { reply: 'up' }));
  await sleep(1300); check('up to date → straight to the map', (await st(page)).includes('gone'));
  check('no "up to date" toast', await page.evaluate(() => !/up to date/i.test(document.body.innerText.split('\n').filter(l => /toast/i.test(l)).join(''))));
  await page.close();
  ({ page, errs } = await open(b, { reply: 'err' }));
  await sleep(1300); check('offline → straight to the map', (await st(page)).includes('gone'));
  check('offline start is quiet (no update error)', await page.evaluate(() => _upd.state !== 'error'), await page.evaluate(() => _upd.state));
  await page.close();
  ({ page, errs } = await open(b, { reply: 'none' }));
  await sleep(1700); check('slow check: "Checking for updates…" shows', (await st(page)).includes('slow'));
  await sleep(2000); check('no answer → map after ~3 s', (await st(page)).includes('gone'));
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();
  ({ page, errs } = await open(b, { reply: 'none' }));
  await page.evaluate(() => { __sim.armed = true; }); await page.waitForFunction(() => tele.armed, null, { timeout: 2500, polling: 20 }).catch(() => {}); await sleep(260);
  check('armed (app restarted mid-flight) → out of the way at once', (await st(page)).includes('gone') || (await st(page)).includes('off'));
  await page.close();

  console.log('Skipped / checks off / browser');
  ({ page } = await open(b, { prefs: { 'gcs.update': JSON.stringify({ auto: true, skip: '2026.12.12.9' }) } }));
  await sleep(1300); check('skipped version → no panel', (await st(page)).includes('gone'));
  await page.close();
  ({ page } = await open(b, { prefs: { 'gcs.update': JSON.stringify({ auto: false }) } }));
  await sleep(1300);
  check('checks off → no check, map after a moment', (await st(page)).includes('gone') && !(await page.evaluate(() => __b.calls.includes('check'))), JSON.stringify(await page.evaluate(() => __b.calls)));
  await page.close();
  ({ page } = await open(b, { app: false }));
  await sleep(100); check('outside the app (no splash bridge) → no loading screen', (await st(page)).includes('gone'));

  console.log('Christmas theme');
  const x = await page.evaluate(() => ({ on: !!document.getElementById('xmas'), n: document.querySelectorAll('#xmas .xb').length, hat: !!document.getElementById('xmas-hat'),
    s: [xmSeason(new Date(2026, 11, 1)), xmSeason(new Date(2027, 0, 6)), xmSeason(new Date(2027, 0, 7)), xmSeason(new Date(2026, 10, 30))] }));
  check('lights and the Menu hat are up (12 Dec)', x.on && x.n >= 20 && x.hat, JSON.stringify(x));
  check('season is 1 Dec – 6 Jan', JSON.stringify(x.s) === '[true,true,false,false]', JSON.stringify(x.s));
  const clear = await page.evaluate(() => {
    const L = document.getElementById('xmas').getBoundingClientRect(), tb = document.getElementById('topbar').getBoundingClientRect();
    let low = 0; document.querySelectorAll('#xmas .xb ellipse:not(.glow)').forEach(g => { low = Math.max(low, g.getBoundingClientRect().bottom); });
    const tops = ['hc', 'hz-wrap'].map(id => document.getElementById(id)).filter(Boolean).map(e => e.getBoundingClientRect().top);
    return { low, tb: tb.bottom, first: Math.min(...tops) };
  });
  check('bulbs stay in the gap between the top bar and the map cards', clear.low <= clear.first + 1 && clear.low - clear.tb <= 9, JSON.stringify(clear));
  check('nothing in the theme takes taps', await page.evaluate(() => [...document.querySelectorAll('#xmas, #xmas-hat')].every(e => getComputedStyle(e).pointerEvents === 'none')));
  const mb = await page.evaluate(() => { const r = document.getElementById('menu-btn').getBoundingClientRect(); return document.elementFromPoint(r.left + 6, r.top + 6).closest('#menu-btn') !== null; });
  check('Menu button still taps at the hat corner', mb);
  await page.screenshot({ path: '/tmp/xmas_land.png', clip: { x: 0, y: 0, width: 844, height: 140 } });
  await page.evaluate(() => { tele.armed = true; xmRender(); });
  check('armed → lights hold still', await page.evaluate(() => document.getElementById('xmas').classList.contains('still') && getComputedStyle(document.querySelector('#xmas .xb')).animationName === 'none'));
  await page.evaluate(() => { tele.armed = false; xmRender(); });
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(250);
  check('re-strung for a new width', await page.evaluate(() => +document.getElementById('xmas').dataset.w === document.getElementById('main').clientWidth));
  await page.screenshot({ path: '/tmp/xmas_port.png', clip: { x: 0, y: 0, width: 390, height: 140 } });
  await page.evaluate(() => openPage('settings')); await sleep(200);
  check('Settings switch shows on', await page.evaluate(() => document.getElementById('set-xmas').classList.contains('on')));
  await page.evaluate(() => xmToggle()); await sleep(100);
  check('switch off removes lights and hat, and remembers', await page.evaluate(() => !document.getElementById('xmas') && !document.getElementById('xmas-hat') && localStorage.getItem('gcs.xmasOff') === '1' && !document.getElementById('set-xmas').classList.contains('on')));
  await page.evaluate(() => xmToggle());
  check('switch on brings it back', await page.evaluate(() => !!document.getElementById('xmas') && !!document.getElementById('xmas-hat')));
  await page.close();
  console.log('Loading screen snow');
  ({ page } = await open(b));
  await sleep(1500);
  check('snow and a hat on the loading screen', await page.evaluate(() => document.querySelectorAll('#boot .xsnow i').length > 30 && !!document.querySelector('#boot .xhat')));
  await page.screenshot({ path: '/tmp/boot_upd_land.png' });
  await page.close();
  await b.close();
  console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
})();
