// New Year's Eve theme — 2026.12.12.15
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
async function open(b, when, app) {
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  if (when) await page.clock.install({ time: when });
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  if (app) await page.addInitScript(() => { const A = window.Android; A.splashDone = () => {}; A.checkForUpdates = () => setTimeout(() => onUpdateStatus('up-to-date', ''), 200); A.getAppVersion = () => '2026.12.15.1'; });
  await page.goto('file://' + html);
  return { page, errs };
}
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  console.log('▶ which theme when');
  let { page, errs } = await open(b);
  const th = await page.evaluate(() => [new Date(2026, 11, 30), new Date(2026, 11, 31), new Date(2027, 0, 1, 23), new Date(2027, 0, 2), new Date(2027, 0, 7)].map(d => xmTheme(d)));
  check('30 Dec Christmas, 31 Dec–1 Jan New Year, 2–6 Jan Christmas, then off', JSON.stringify(th) === '["xmas","nye","nye","xmas",null]', JSON.stringify(th));

  console.log('▶ preview from Settings');
  await page.evaluate(() => openPage('settings')); await sleep(150);
  check('Settings: Holiday themes switch and a New Year preview', await page.evaluate(() => /Holiday themes/.test(document.body.innerText) && $id('set-nye-row').style.display !== 'none'));
  await page.evaluate(() => [...document.querySelectorAll('#set-nye-row button')][0].click()); await sleep(700);
  const pv = await page.evaluate(() => ({ page: _openPage, lights: $id('xmas').dataset.theme, gold: document.querySelector('#xmas .xb ellipse:not(.glow)').getAttribute('fill'), hat: $id('xmas-hat').dataset.theme, cv: !!$id('xfw-cv'), toast: /Happy New Year/.test(document.body.innerText) }));
  check('back on the map with gold lights and a party hat', !pv.page && pv.lights === 'nye' && pv.gold === '#ffd23f' && pv.hat === 'nye', JSON.stringify(pv));
  check('fireworks and a toast', pv.cv && pv.toast, JSON.stringify(pv));
  const cvs = await page.evaluate(() => { const c = $id('xfw-cv'); const r = getComputedStyle(c); return { pe: r.pointerEvents, z: +r.zIndex, wz: +getComputedStyle($id('hz-wrap') || document.body).zIndex || 600 }; });
  check('fireworks sit behind the widgets and take no taps', cvs.pe === 'none' && cvs.z < cvs.wz, JSON.stringify(cvs));
  await sleep(1500); await page.screenshot({ path: '/tmp/nye_map.png' });
  await page.evaluate(() => { tele.armed = true; }); await sleep(200);
  check('armed → fireworks stop at once', await page.evaluate(() => !$id('xfw-cv')));
  check('armed → no new fireworks', await page.evaluate(() => xmFireworks() === false && !$id('xfw-cv')));
  await page.evaluate(() => { tele.armed = false; _xmArmedAt = 0; _xmPrev.until = 0; xmRender(); });
  check('after the preview: Christmas again', await page.evaluate(() => $id('xmas').dataset.theme === 'xmas' && $id('xmas-hat').dataset.theme === 'xmas'));
  await page.evaluate(() => xmToggle());
  check('switching themes off also hides the preview row', await page.evaluate(() => (openPage('settings'), $id('set-nye-row').style.display === 'none')));
  await page.evaluate(() => xmToggle());
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();

  console.log('▶ New Year\'s Eve, loading screen');
  ({ page, errs } = await open(b, new Date(2026, 11, 31, 20, 0), true));
  await sleep(300);
  const bt = await page.evaluate(() => ({ fw: document.querySelectorAll('#boot .xfw').length, ny: (document.querySelector('#boot .xny') || {}).textContent, hat: !!document.querySelector('#boot .xparty'), snow: !!document.querySelector('#boot .xsnow:not(.xfws) i') }));
  check('fireworks, a party hat and "Happy New Year 2027"', bt.fw >= 4 && bt.hat && bt.ny === 'Happy New Year 2027' && !bt.snow, JSON.stringify(bt));
  await page.screenshot({ path: '/tmp/nye_boot.png' });
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();

  console.log('▶ midnight');
  ({ page, errs } = await open(b, new Date(2026, 11, 31, 23, 59, 57)));
  await page.evaluate(() => { try { _bootHide(true); } catch {} });
  await page.clock.runFor(5000); await sleep(100);
  check('at midnight: fireworks and "Welcome to 2027"', await page.evaluate(() => !!$id('xfw-cv') && /Welcome to 2027/.test(document.body.innerText)));
  await page.close();
  ({ page, errs } = await open(b, new Date(2026, 11, 31, 23, 59, 57)));
  await page.evaluate(() => { try { _bootHide(true); } catch {} tele.armed = true; _xmArmed(); });
  await page.clock.runFor(5000); await sleep(100);
  const am = await page.evaluate(() => ({ cv: !!$id('xfw-cv'), body: document.body.innerText.split('\n').filter(l => /Welcome to 2027/.test(l)) }));
  check('armed at midnight: no fireworks, no toast', !am.cv && !am.body.some(l => /🎆/.test(l)), JSON.stringify(am));
  await page.evaluate(() => { tele.armed = false; });
  check('landed but armed in the last 10 minutes: still no fireworks', await page.evaluate(() => xmFireworks() === false));
  check('no page errors', !errs.length, errs.join(' | '));
  await b.close();
  console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
})();
