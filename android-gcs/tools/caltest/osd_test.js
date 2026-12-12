const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
// ArduPilot-style OSD params: 4 screens, a handful of items each, screen 2 off, analog OSD.
const osdParams = `
  (() => { const P = [['OSD_TYPE', 1], ['OSD_CHAN', 8]];
    const items = { ALTITUDE: [1, 2, 1], BAT_VOLT: [1, 23, 1], FLTMODE: [1, 12, 14], RSSI: [0, 2, 3], MESSAGE: [1, 2, 13], HORIZON: [1, 10, 7], SATS: [1, 23, 2], GSPEED: [0, 2, 10], NEWTHING: [0, 1, 1] };
    for (let n = 1; n <= 4; n++) {
      P.push(['OSD' + n + '_ENABLE', n === 2 ? 0 : 1], ['OSD' + n + '_CHAN_MIN', 900 + 300 * n], ['OSD' + n + '_CHAN_MAX', 1199 + 300 * n], ['OSD' + n + '_TXT_RES', n === 3 ? 1 : 0]);
      for (const [k, v] of Object.entries(items)) P.push(['OSD' + n + '_' + k + '_EN', v[0]], ['OSD' + n + '_' + k + '_X', v[1]], ['OSD' + n + '_' + k + '_Y', v[2]]);
    }
    const add = () => { if (!window.__sim) return setTimeout(add, 5); __sim.params.push(...P); }; add(); })();`;
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.addInitScript(osdParams);
  await page.goto('file://' + html);

  console.log('▶ before connecting');
  await page.evaluate(() => { openMenu(); });
  check('OSD tile in the menu', await page.evaluate(() => [...document.querySelectorAll('#menu-tiles .m-tile .t')].some(e => e.textContent === 'OSD')));
  await page.evaluate(() => openPage('osd'));
  check('asks to connect first', /Connect the aircraft/.test(await page.textContent('#osd-stage')));

  console.log('▶ connected, parameters loading');
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await page.waitForFunction(() => _param.fresh || (_param.store.size > 0 && !_param.downloading), null, { timeout: 60000 }).catch(() => {});
  if (!(await page.evaluate(() => _param.store.has('OSD1_ENABLE')))) { await page.evaluate(() => startParamDownload()); await page.waitForFunction(() => !_param.downloading && _param.store.has('OSD4_NEWTHING_Y'), null, { timeout: 60000 }); }
  await sleep(800);
  const s1 = await page.evaluate(() => ({ items: [...document.querySelectorAll('#osd-grid .osd-it')].map(e => e.dataset.k), tabs: [...document.querySelectorAll('#osd-screens button')].map(b => b.textContent + (b.classList.contains('off') ? '(off)' : '')),
    foot: document.getElementById('osd-foot').textContent, cols: document.getElementById('osd-grid').dataset.cols, ar: getComputedStyle(document.getElementById('osd-grid')).aspectRatio, list: document.querySelectorAll('#osd-list .osd-row').length }));
  check('screen 1 shows its enabled items only', JSON.stringify(s1.items.sort()) === JSON.stringify(['ALTITUDE', 'BAT_VOLT', 'FLTMODE', 'HORIZON', 'MESSAGE', 'SATS']), s1.items.join());
  check('four screen tabs, screen 2 marked off', s1.tabs.join() === '1,2(off),3,4', s1.tabs.join());
  check('analog grid 30×16 at 4:3', s1.cols === '30' && /4 \/ 3/.test(s1.ar) && /30×16 · Analog \(MAX7456\)/.test(s1.foot), s1.foot);
  check('every item in the list (incl. unknown ones)', s1.list === 9, s1.list);
  check('unknown item gets a readable name', await page.evaluate(() => /Newthing/.test(document.getElementById('osd-list').textContent)));
  const pos = await page.evaluate(() => { const g = document.getElementById('osd-grid').getBoundingClientRect(), it = document.querySelector('.osd-it[data-k="BAT_VOLT"]').getBoundingClientRect(); return { dx: (it.left - g.left) / (g.width / 30), dy: (it.top - g.top) / (g.height / 16) }; });
  check('items placed on their character cells', Math.abs(pos.dx - 23) < 0.05 && Math.abs(pos.dy - 1) < 0.05, JSON.stringify(pos));
  const geo = await page.evaluate(() => { const g = document.getElementById('osd-grid').getBoundingClientRect(), cw = g.width / 30;
    const m = k => { const r = document.querySelector('.osd-it[data-k="' + k + '"]').getBoundingClientRect(); return [+((r.left - g.left) / cw).toFixed(2), +(r.width / cw).toFixed(2)]; };
    const cells = [...document.querySelectorAll('.osd-it[data-k="ALTITUDE"] .c')].map(c => +(c.getBoundingClientRect().width / cw).toFixed(2));
    return { alt: m('ALTITUDE'), hz: m('HORIZON'), volt: m('BAT_VOLT'), sats: m('SATS'), cells }; });
  check('one cell per character, every cell exactly one column wide', geo.cells.length === 5 && geo.cells.every(w => Math.abs(w - 1) < 0.02), JSON.stringify(geo.cells));
  check('widths match ArduPilot: altitude "%4d"+unit = 5, volts icon+"16.4"+V = 6, sats 2 icons+"%2u" = 4', Math.abs(geo.alt[1] - 5) < .03 && Math.abs(geo.volt[1] - 6) < .03 && Math.abs(geo.sats[1] - 4) < .03, JSON.stringify(geo));
  check('horizon centred on its x (drawn x−4…x+4)', Math.abs(geo.hz[0] - 6) < .03 && Math.abs(geo.hz[1] - 9) < .03, JSON.stringify(geo.hz));

  console.log('▶ drag, nudge, show/hide');
  const g = await page.locator('#osd-grid').boundingBox(), cw = g.width / 30, ch = g.height / 16;
  const it = await page.locator('.osd-it[data-k="ALTITUDE"]').boundingBox();
  await page.mouse.move(it.x + 5, it.y + 5); await page.mouse.down();
  await page.mouse.move(it.x + 5 + cw * 3.2, it.y + 5 + ch * 2.1, { steps: 6 }); await page.mouse.up();
  await sleep(200);
  let e = await page.evaluate(() => Object.fromEntries(_osd.edits));
  check('drag moves ALTITUDE 3 right, 2 down (snapped)', e.OSD1_ALTITUDE_X === 5 && e.OSD1_ALTITUDE_Y === 3, JSON.stringify(e));
  check('selected item shown with X/Y', /Altitude/.test(await page.textContent('#osd-sel')) && /X−5\+Y−3\+/.test((await page.textContent('#osd-sel')).replace(/\s/g, '')));
  await page.click('#osd-sel button[aria-label="Left"]'); await page.click('#osd-sel button[aria-label="Up"]');
  e = await page.evaluate(() => Object.fromEntries(_osd.edits));
  check('nudge buttons', e.OSD1_ALTITUDE_X === 4 && e.OSD1_ALTITUDE_Y === 2, JSON.stringify(e));
  for (let i = 0; i < 40; i++) await page.click('#osd-sel button[aria-label="Left"]');
  check('clamped at the screen edge', await page.evaluate(() => _osd.edits.get('OSD1_ALTITUDE_X') === 0));
  await page.click('#osd-sel button[aria-label="Right"]');
  await page.click('#osd-list .osd-row:has-text("RSSI") .sw');
  check('turning RSSI on shows it on the preview', await page.evaluate(() => !!document.querySelector('.osd-it[data-k="RSSI"]') && _osd.edits.get('OSD1_RSSI_EN') === 1));
  await page.click('#osd-list .osd-row:has-text("Satellites") .sw');
  check('turning Satellites off hides it', await page.evaluate(() => !document.querySelector('.osd-it[data-k="SATS"]') && _osd.edits.get('OSD1_SATS_EN') === 0));
  check('edited items highlighted, count on Write', await page.evaluate(() => document.querySelector('.osd-it[data-k="ALTITUDE"]').classList.contains('ch') && /Write 4/.test(document.getElementById('osd-write').textContent)));
  check('moving back to the original value drops the edit', await page.evaluate(() => { osdSelect('ALTITUDE'); for (let i = 0; i < 1; i++) osdNudge(1, 0); osdNudge(0, -1); return !_osd.edits.has('OSD1_ALTITUDE_X') && !_osd.edits.has('OSD1_ALTITUDE_Y'); }));
  await page.evaluate(() => { osdSelect('ALTITUDE'); osdNudge(3, 4); });

  console.log('▶ write to the FC');
  await page.click('#osd-write');
  await page.waitForFunction(() => _osd.edits.size === 0, null, { timeout: 15000 }).catch(() => {});
  const fc = await page.evaluate(() => Object.fromEntries(__sim.params.filter(p => /^OSD1_(ALTITUDE_[XY]|RSSI_EN|SATS_EN)$/.test(p[0]))));
  check('all edits written and confirmed by the FC', fc.OSD1_ALTITUDE_X === 5 && fc.OSD1_ALTITUDE_Y === 5 && fc.OSD1_RSSI_EN === 1 && fc.OSD1_SATS_EN === 0, JSON.stringify(fc));
  check('Write button back to idle', await page.evaluate(() => document.getElementById('osd-write').textContent === 'Write' && document.getElementById('osd-write').disabled));

  console.log('▶ other screens');
  await page.click('#osd-screens button:has-text("3")');
  const s3 = await page.evaluate(() => ({ cols: document.getElementById('osd-grid').dataset.cols, ar: getComputedStyle(document.getElementById('osd-grid')).aspectRatio, res: document.querySelector('.osd-res button.on') && document.querySelector('.osd-res button.on').textContent }));
  check('HD screen (TXT_RES 1): 50×18 at 16:9 with resolution picker', s3.cols === '50' && /16 \/ 9/.test(s3.ar) && s3.res === '50×18', JSON.stringify(s3));
  await page.click('.osd-res button:has-text("60×22")');
  check('change resolution', await page.evaluate(() => _osd.edits.get('OSD3_TXT_RES') === 2 && document.getElementById('osd-grid').dataset.cols === '60'));
  await page.evaluate(() => osdUndo());
  await page.click('#osd-screens button:has-text("2")');
  check('screen 2 says it is off, with Turn on', /Screen 2 is off/.test(await page.textContent('#osd-foot')));
  await page.click('#osd-foot button:has-text("Turn on")');
  check('turn on screen 2 (pending)', await page.evaluate(() => _osd.edits.get('OSD2_ENABLE') === 1));
  await page.evaluate(() => osdUndo());
  await page.click('#osd-screens button:has-text("1")');
  check('switch info for multi-screen', /Shown when RC 8 is 1200–1499 µs/.test(await page.textContent('#osd-foot')), await page.textContent('#osd-foot'));
  await page.screenshot({ path: '/home/claude/caltest/osd_phone.png' });
  await page.setViewportSize({ width: 1280, height: 800 }); await sleep(300);
  await page.evaluate(() => { osdSelect('HORIZON'); }); await sleep(200);
  await page.screenshot({ path: '/home/claude/caltest/osd_tablet.png' });
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
