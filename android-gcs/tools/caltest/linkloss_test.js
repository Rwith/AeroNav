// "Telemetry lost" only when it really is, and no parameter/mission re-download storm after a gap.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('10.0.0.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await sleep(2500);
  // From here the simulator is cut off; the test feeds frames by hand.
  await page.evaluate(() => {
    const real = window.onUdpData; window.onUdpData = () => {};
    window.__beats = 0; Android.linkBeat = () => { __beats++; };
    window.__boot0 = Date.now() - 600000; window.__seq = 0;
    window.__v1 = (id, pl, sys = 1, comp = 1) => { const h = [0xFE, pl.length, __seq++ & 255, sys, comp, id, ...pl]; const c = crc16(new Uint8Array([...h.slice(1), CRC_EXTRA[id]])); const f = [...h, c & 255, c >> 8]; real(btoa(String.fromCharCode(...f)), '10.0.0.1:14555'); };
    const le = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    window.__hb = () => __v1(0, [...le(5), 1, 3, 0x51, 4, 3]);
    window.__att = () => __v1(30, [...le(Date.now() - __boot0), ...new Array(24).fill(0)]);
    window.__radio = () => __v1(109, new Array(9).fill(50));
    window.__starts = { p: 0, m: 0 };
    const sp = startParamDownload, sm = startMissionDownload;
    startParamDownload = function () { __starts.p++; }; startMissionDownload = function (v) { if (!v.missionLoaded) __starts.m++; };
    clearInterval(_param.pollTimer); clearTimeout(_param.requestTimer); _param.downloading = false; _param.fresh = true; _param.count = 900; _param.stopped = false;
    _param.store.clear(); for (let i = 0; i < 900; i++) _param.store.set('P' + i, { name: 'P' + i, value: i, index: i, type: 9 });
    tele.missionLoaded = true; __hb(); __att();
    window.__run = f => { clearInterval(window.__t); window.__t = f ? setInterval(f, 200) : 0; };
  });
  const S = () => page.evaluate(() => ({ lost: _commsLost, up: _linkUp(), overlay: document.getElementById('comms-overlay').className, p: __starts.p, m: __starts.m, store: _param.store.size, fresh: _param.fresh, beats: __beats, text: document.getElementById('comms-overlay').innerText.replace(/\s+/g, ' ').slice(0, 260) }));

  console.log('▶ heartbeats lost, everything else still arriving (12 s)');
  await page.evaluate(() => __run(__att)); await sleep(12000);
  let s = await S(); check('not called lost', !s.lost && s.up && s.overlay !== 'lost', JSON.stringify([s.lost, s.overlay]));
  check('the phone side is told the link is alive', s.beats > 5, s.beats + '');

  console.log('▶ real gap: only the radio is heard (11 s)');
  await page.evaluate(() => __run(__radio)); await sleep(11000);
  s = await S(); check('called lost', s.lost && s.overlay === 'lost');
  check('says the Wi-Fi is fine but the aircraft went quiet', /Wi-Fi is working/.test(s.text), s.text.slice(0, 160));
  await page.evaluate(() => { __hb(); __run(() => { __hb(); __att(); }); }); await sleep(2500);
  s = await S(); check('comes back', !s.lost && s.up);
  check('same flight: parameters kept, not downloaded again', s.p === 0 && s.store === 900 && s.fresh, JSON.stringify([s.p, s.store]));
  check('mission kept, not downloaded again', s.m === 0, s.m + '');

  console.log('▶ nothing at all over Wi-Fi (11 s)');
  await page.evaluate(() => __run(null)); await sleep(11000);
  s = await S(); check('called lost, and says nothing is arriving over Wi-Fi', s.lost && /Nothing is arriving over Wi-Fi/.test(s.text), s.text.slice(0, 200));

  console.log('▶ it comes back rebooted');
  await page.evaluate(() => { __boot0 = Date.now() - 4000; __hb(); __run(() => { __hb(); __att(); }); }); await sleep(3500);
  s = await S(); check('parameters and mission are read again', s.p >= 1 && s.m >= 1, JSON.stringify([s.p, s.m]));

  const odd = await page.evaluate(() => { const p0 = __starts.p, b = __boot0; __run(() => { __hb(); __att(); }); __boot0 = Date.now(); __att(); __boot0 = b; __att(); return new Promise(r => setTimeout(() => r(__starts.p - p0), 600)); });
  check('one odd clock reading isn’t taken for a restart', await page.evaluate(() => tele.bootNew == null), '');
  console.log('▶ the app froze for a moment (screen lock, busy phone)');
  const fz = await page.evaluate(async () => { _param.fresh = true; __run(null); __hb(); __att(); await new Promise(r => setTimeout(r, 1200)); const t = Date.now(); while (Date.now() - t < 9500); 
    await new Promise(r => setTimeout(r, 300)); const early = _commsLost; __hb(); await new Promise(r => setTimeout(r, 1500)); return { early, after: _commsLost }; });
  check('waits for the queued data before calling it lost', !fz.early && !fz.after, JSON.stringify(fz));

  console.log('▶ other devices');
  const od = await page.evaluate(async () => { __hb(); const a = tele.armed, m = tele.customMode; __v1(0, [9, 0, 0, 0, 26, 8, 0x80, 4, 3], 1, 154); return { same: tele.armed === a && tele.customMode === m }; });
  check('a gimbal’s heartbeat doesn’t change armed or mode', od.same);
  await page.evaluate(() => { __run(() => __v1(0, [0, 0, 0, 0, 26, 8, 0, 4, 3], 1, 154)); }); await sleep(11000);
  s = await S(); check('a gimbal alone doesn’t hide a lost aircraft', s.lost);
  const bg = await page.evaluate(() => { let n = 0; const o = Android.sendBroadcast; Android.sendBroadcast = x => { n++; }; clearInterval(_hbInterval); if (window.bgTick) { _hbSentAt = 0; bgTick(); } Android.sendBroadcast = o; return n; });
  check('background service sends our heartbeat', bg === 1, bg + '');
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close(); process.exit(pass === total ? 0 : 1);
})();
