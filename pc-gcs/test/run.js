// Starts the real app against a simulated aircraft on real UDP. Usage: node test/run.js shots
const { _electron } = require('playwright'), fs = require('fs'), os = require('os'), path = require('path'), { udpFc } = require('./fc');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function launch(o = {}) {
  const tmp = o.keep || fs.mkdtempSync(path.join(os.tmpdir(), 'an-')), link = Object.assign({ ip: '127.0.0.1', recv: 24550, send: 24555 }, o.link); if (!o.keep) fs.mkdirSync(tmp + '/data'); if (!o.keep) fs.writeFileSync(tmp + '/data/pc.json', JSON.stringify({ link, win: { width: 1440, height: 900 } }));
  const app = await _electron.launch({ args: [...(process.getuid() === 0 ? ['--no-sandbox'] : []), ...(o.args || []), ...(process.env.EXE ? [] : [path.join(__dirname, '..')])], executablePath: process.env.EXE || require('electron'), env: Object.assign({}, process.env, { AERONAV_DATA: tmp + '/data', AERONAV_DOCS: tmp + '/docs', AERONAV_TEST: '1', AERONAV_VPORT: '25600' }, o.env) });
  const page = await app.firstWindow(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/net::|Failed to load|elevation-tiles.*CORS/.test(m.text())) errs.push('console: ' + m.text()); });
  await page.waitForFunction(() => typeof _pcV !== 'undefined', null, { timeout: 30000 }); return { app, page, errs, tmp, link };
}
module.exports = { launch, sleep };
if (require.main === module) (async () => {
  const fc = udpFc(24555); fc.sim.mode = 5; const { app, page, errs } = await launch(); const out = process.env.OUT || '/tmp/pcs'; fs.mkdirSync(out, { recursive: true });
  await sleep(1500); await page.screenshot({ path: out + '/0_wait.png' }); await page.waitForFunction(() => tele && tele.fcSysId === 1, null, { timeout: 15000 }).catch(() => {}); await sleep(3000);
  await page.evaluate(() => { try { _bootHide(true); } catch {} }); await sleep(500);
  console.log(await page.evaluate(() => ({ veh: vehicles.size, mode: tele.modeName, cfg: Android.getConfig(), src: _lastLinkSrc })), 'fc heard', fc.got);
  for (const t of ['fly', 'plan', 'video', 'flights', 'setup']) { await page.evaluate(t => pcGo(t), t); await sleep(900); await page.screenshot({ path: out + '/' + t + '.png' }); console.log(t, await page.evaluate(() => pcTab())); }
  for (const t of ['conn', 'params', 'cal', 'settings', 'aircraft']) { await page.evaluate(t => { pcGo('setup'); openPage(t); }, t); await sleep(700); await page.screenshot({ path: out + '/s_' + t + '.png' }); }
  console.log('errors:', errs); await app.close(); process.exit(0);
})();
