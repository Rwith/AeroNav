// OSD editor: HD grid size done automatically — 2026.12.12.13
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
const params = (type, type2) => `
  (() => { const P = [['OSD_TYPE', ${type}], ['OSD_CHAN', 8]${type2 != null ? `, ['OSD_TYPE2', ${type2}]` : ''}];
    const items = { ALTITUDE: [1, 2, 1], BAT_VOLT: [1, 23, 1], FLTMODE: [1, 12, 14], MESSAGE: [1, 2, 13], HORIZON: [1, 14, 7], SATS: [1, 23, 2], GSPEED: [0, 2, 10] };
    for (let n = 1; n <= 4; n++) {
      P.push(['OSD' + n + '_ENABLE', n === 2 ? 0 : 1], ['OSD' + n + '_TXT_RES', n === 3 ? 1 : 0]);
      for (const [k, v] of Object.entries(items)) P.push(['OSD' + n + '_' + k + '_EN', v[0]], ['OSD' + n + '_' + k + '_X', n === 4 && k === 'SATS' ? 44 : v[1]], ['OSD' + n + '_' + k + '_Y', v[2]]);
    }
    const add = () => { if (!window.__sim) return setTimeout(add, 5); __sim.params.push(...P); }; add(); })();`;
async function open(b, type, type2) {
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim); await page.addInitScript(params(type, type2));
  await page.goto('file://' + html);
  await page.evaluate(() => { try { _bootHide(true); } catch {} __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => vehicles.size > 0, null, { timeout: 15000 });
  await page.evaluate(() => startParamDownload());
  await page.waitForFunction(() => !_param.downloading && _param.store.has('OSD4_GSPEED_Y'), null, { timeout: 60000 });
  await page.evaluate(() => openPage('osd')); await sleep(400);
  return { page, errs };
}
const v = (page, n) => page.evaluate(n => _osdVal(n), n);
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  console.log('▶ HD goggles, screens still at 30×16');
  let { page, errs } = await open(b, 5);
  check('screen 1 set to 50×18 automatically', (await v(page, 'OSD1_TXT_RES')) === 1 && await page.evaluate(() => _osdGridSize(1)[0] === 50));
  const pos = await page.evaluate(() => Object.fromEntries(['ALTITUDE', 'BAT_VOLT', 'FLTMODE', 'MESSAGE', 'SATS'].map(k => [k, [_osdVal('OSD1_' + k + '_X'), _osdVal('OSD1_' + k + '_Y')]])));
  check('left items stay left, right items move to the right', pos.ALTITUDE[0] <= 4 && pos.BAT_VOLT[0] >= 38 && pos.SATS[0] >= 38, JSON.stringify(pos));
  check('rows spread: top stays top, bottom moves to the bottom', pos.ALTITUDE[1] === 1 && pos.FLTMODE[1] >= 16 && pos.MESSAGE[1] >= 14, JSON.stringify(pos));
  const fit = await page.evaluate(() => _osdItems(1).every(k => { const x = _osdVal('OSD1_' + k + '_X'), w = _osdCells(k).length + _osdOff(k); return x >= 0 && x + w <= 50 && _osdVal('OSD1_' + k + '_Y') <= 17; }));
  check('everything still fits on the 50×18 grid', fit);
  check('turned-off screen 2 left alone', (await v(page, 'OSD2_TXT_RES')) === 0);
  check('screen 3 already HD left alone', (await v(page, 'OSD3_TXT_RES')) === 1 && (await v(page, 'OSD3_BAT_VOLT_X')) === 23);
  check('screen 4 already laid out for HD: size only, items not moved', (await v(page, 'OSD4_TXT_RES')) === 1 && (await v(page, 'OSD4_SATS_X')) === 44 && (await v(page, 'OSD4_BAT_VOLT_X')) === 23);
  const foot = await page.textContent('#osd-foot');
  check('note says what happened and that Write sends it', /screens 1, 4 set to 50×18/.test(foot) && /Write/.test(foot), foot);
  check('waiting as changes on the Write button', await page.evaluate(() => /Write \d+/.test($id('osd-write').textContent) && !$id('osd-write').disabled));
  check('nothing sent to the FC yet', await page.evaluate(() => _param.store.get('OSD1_TXT_RES').value === 0));
  await page.screenshot({ path: '/tmp/osd_hd_auto.png' });
  await page.evaluate(() => osdWrite()); await sleep(2500);
  check('Write sends it', await page.evaluate(() => _param.store.get('OSD1_TXT_RES').value === 1 && _param.store.get('OSD1_BAT_VOLT_X').value >= 38 && !_osd.edits.size), await page.evaluate(() => _osd.edits.size));
  await page.evaluate(() => renderOsd());
  check('not done twice', await page.evaluate(() => !_osd.edits.size));
  console.log('▶ changing the grid by hand moves the items');
  const b50 = await v(page, 'OSD1_BAT_VOLT_X');
  await page.evaluate(() => { osdScreen(1); osdRes(2); });
  const b60 = await v(page, 'OSD1_BAT_VOLT_X'), y60 = await v(page, 'OSD1_FLTMODE_Y');
  check('50×18 → 60×22: right item moves right, bottom row to the bottom', b60 > b50 && b60 + 6 <= 60 && y60 >= 20, b50 + ' → ' + b60 + ', y ' + y60);
  await page.evaluate(() => osdRes(0));
  const back = await page.evaluate(() => [_osdVal('OSD1_ALTITUDE_X'), _osdVal('OSD1_BAT_VOLT_X'), _osdVal('OSD1_FLTMODE_Y')]);
  check('back to 30×16: items move back in', back[1] <= 25 && back[1] >= 20 && back[2] <= 15, JSON.stringify(back));
  await page.evaluate(() => osdUndo());
  check('no page errors', !errs.length, errs.join(' | '));
  await page.close();

  console.log('▶ switching the OSD type');
  ({ page, errs } = await open(b, 1));
  check('analog: nothing changed automatically', await page.evaluate(() => !_osd.edits.size) && (await v(page, 'OSD1_TXT_RES')) === 0);
  await page.evaluate(() => { window.__reboots = 0; const r = rebootFC; rebootFC = function () { __reboots++; }; osdSetType(5); });
  check('confirm says the grid goes to 50×18', /50×18/.test(await page.textContent('#ask-modal')));
  await page.evaluate(() => [...document.querySelectorAll('#ask-modal button')].find(x => /Set and reboot/.test(x.textContent)).click());
  await page.waitForFunction(() => window.__reboots > 0, null, { timeout: 25000 }).catch(() => {});
  const st = await page.evaluate(() => ({ t: _param.store.get('OSD_TYPE').value, r1: _param.store.get('OSD1_TXT_RES').value, bv: _param.store.get('OSD1_BAT_VOLT_X').value, reboots: __reboots }));
  check('type, grid and positions written, then reboot', st.t === 5 && st.r1 === 1 && st.bv >= 38 && st.reboots === 1, JSON.stringify(st));
  check('no page errors', !errs.length, errs.join(' | '));
  await page.close();

  console.log('▶ analog + HD together');
  ({ page, errs } = await open(b, 1, 5));
  check('left alone (can\'t tell which screen is which)', await page.evaluate(() => !_osd.edits.size));
  check('labelled Analog + HD, with the grid choice', /Analog \+ HD/.test(await page.textContent('#osd-foot')) && !!(await page.$('#osd-foot .osd-res')));
  check('no page errors', !errs.length, errs.join(' | '));
  await b.close();
  console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
})();
