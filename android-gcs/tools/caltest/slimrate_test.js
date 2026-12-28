// 915 MHz telemetry setting: an ArduPlane-like sender behind a 435 bytes-a-second radio (ELRS 900 MHz, 100 Hz Full).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
const setup = CAP => {
  const real = window.onUdpData; window.onUdpData = () => {};
  // id: [stream, payload bytes] — ArduPlane 4.5's streams
  const M = { 0: [0, 9], 1: [2, 43], 125: [2, 6], 11039: [2, 9], 152: [2, 8], 42: [2, 6], 24: [2, 38], 62: [2, 26], 162: [2, 8], 87: [2, 51], 33: [6, 28], 32: [6, 28], 36: [3, 37], 65: [3, 42],
    30: [10, 28], 178: [10, 24], 11020: [10, 8], 74: [11, 20], 163: [12, 28], 168: [12, 12], 2: [12, 12], 136: [12, 22], 147: [12, 41], 193: [12, 22], 241: [12, 32] };
  const R = window.__radio = { q: [], qb: 0, iv: {}, next: {}, seq: 0, sent: {}, late: [], drop: 0, cmds: 0, saved: {}, cmdLoss: 0, credit: 0, boot: Date.now() - 100000, up: 0 };
  const rate = { 2: 1, 3: 1, 6: 1, 10: 1, 11: 1, 12: 1 };
  const init = s => { for (const id in M) if (M[id][0] === s) R.iv[id] = rate[s] ? 1000 / rate[s] : 0; };
  for (const s in rate) init(+s); R.iv[0] = 1000;
  // what the app sends: REQUEST_DATA_STREAM (saved) and SET_MESSAGE_INTERVAL (not saved)
  const obf = buildFrame; buildFrame = function (id, pl) {
    if (id === 66) { const s = pl[4]; rate[s] = pl[0] | (pl[1] << 8); R.saved[s] = rate[s]; init(s); }
    if (id === 76) { const d = new DataView(new Uint8Array(pl).buffer); if ((pl[28] | (pl[29] << 8)) === 511) { R.cmds++; const m = d.getFloat32(0, true), us = d.getFloat32(4, true); if (Math.random() >= R.cmdLoss) { if (!M[m]) R.unknown = m; else R.iv[m] = us < 0 ? 0 : us === 0 ? 1000 / rate[M[m][0]] : us / 1000; } } }
    return obf.apply(this, arguments); };
  const le = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const mk = id => { const pl = new Array(M[id][1]).fill(0); const now = Date.now();
    if (id == 0) pl.splice(0, 9, 5, 0, 0, 0, 1, 3, 0x51, 4, 3);
    if (id == 30 || id == 33) pl.splice(0, 4, ...le(now - R.boot));
    if (id == 2) pl.splice(8, 4, ...le(now - R.boot));
    if (id == 33) { pl.splice(4, 8, ...le(-266500000), ...le(1530700000 + (now % 100000))); }
    const n = +id, h = [0xFD, pl.length, 0, 0, R.seq++ & 255, 1, 1, n & 255, (n >> 8) & 255, 0, ...pl], c = crc16(new Uint8Array([...h.slice(1), CRC_EXTRA[n] ?? 0])); return [...h, c & 255, c >> 8]; };
  R.t = setInterval(() => { const now = Date.now(); if (R.mute) return;
    for (const id in M) { const iv = R.iv[id]; if (!iv) continue; if (!R.next[id]) R.next[id] = now + Math.random() * iv; if (now >= R.next[id]) { R.next[id] = Math.max(now, R.next[id] + iv); const f = mk(id); if (R.qb + f.length > 1200) R.drop++; else { R.q.push([now, id, f]); R.qb += f.length; } } }
    R.credit = Math.min(CAP * 0.2, R.credit + CAP * 0.05);
    while (R.q.length && R.credit >= R.q[0][2].length) { const [t, id, f] = R.q.shift(); R.credit -= f.length; R.qb -= f.length; R.sent[id] = (R.sent[id] || 0) + 1; if (id == 33) R.late.push(now - t); real(btoa(String.fromCharCode(...f)), '10.0.0.1:14555'); }
  }, 50);
};
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const open = async pref => {
    const page = await b.newPage({ viewport: { width: 390, height: 844 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.route(/^https?:/, r => r.abort()); await page.addInitScript(sim);
    await page.addInitScript(() => { const add = () => window.__sim ? __sim.params.push(['RSSI_TYPE', 5]) : setTimeout(add, 5); add(); });
    await page.goto('file://' + html);
    await page.evaluate(p => { try { _bootHide(true); } catch {} localStorage.setItem('gcs.telemRate', p); __sim.mode = 5; window.onGCSReady('10.0.0.1', 14550, 14555, true); }, pref);
    await page.waitForFunction(() => vehicles.size > 0 && tele.streamsRequested && _param.store.has('RSSI_TYPE'), null, { timeout: 20000 });
    await sleep(1500);
    await page.evaluate(() => { clearInterval(_param.pollTimer); _param.downloading = false; _param.fresh = true; tele.missionLoaded = true; startParamDownload = () => {}; });
    await page.evaluate(setup, 435); await page.evaluate(() => trSet(trPref()));
    return { page, errs };
  };
  const measure = async (page, s) => { await page.evaluate(() => { __radio.sent = {}; __radio.late = []; __radio.drop = 0; }); await sleep(s * 1000);
    return page.evaluate(s => { const r = __radio, l = r.late; return { pos: +((r.sent[33] || 0) / s).toFixed(2), late: l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null, worst: Math.max(0, ...l), drop: r.drop, bps: _trBps(), sent: r.sent, iv: r.iv }; }, s); };

  console.log('▶ 1/s (what Auto used before) over 435 bytes a second');
  let { page, errs } = await open('low'); await sleep(8000);
  const A = await measure(page, 15); check('overloads the link: positions late or missing', A.drop > 10 && A.late > 1000, JSON.stringify({ pos: A.pos, late: A.late, drop: A.drop })); await page.close();

  console.log('▶ 915 MHz, with 1 in 4 commands lost');
  ({ page, errs } = await open('slim')); await page.evaluate(() => { __radio.cmdLoss = 0.25; }); await sleep(40000);
  const B = await measure(page, 20);
  check('a position every second', B.pos >= 0.95, B.pos + ' a second');
  check('positions arrive promptly', B.late < 400 && B.worst < 1200, 'average ' + B.late + ' ms late, worst ' + B.worst + ' ms');
  check('nothing dropped', B.drop === 0, B.drop + '');
  check('leaves room to spare', B.bps > 150 && B.bps < 340, B.bps + ' of 435 bytes a second');
  check('still sends battery, GPS, RC and wind', [1, 24, 147, 65].every(i => B.sent[i] >= 8) && B.sent[168] >= 3, JSON.stringify([1, 24, 147, 65, 168].map(i => B.sent[i])));
  check('stopped what the app doesn’t use', [87, 32, 178, 163, 193, 241].every(i => !B.sent[i]), JSON.stringify(B.sent));
  const st = await page.evaluate(() => ({ saved: __radio.saved, unk: __radio.unknown, cmds: __radio.cmds }));
  check('saved on the aircraft: 1 a second, never 0', Object.values(st.saved).every(x => x === 1) && Object.keys(st.saved).length === 6, JSON.stringify(st.saved));
  check('only asks about messages this aircraft sends', st.unk === undefined, String(st.unk));
  const c0 = st.cmds; await sleep(8000); check('stops sending commands once settled', (await page.evaluate(() => __radio.cmds)) - c0 <= 1);
  await page.evaluate(() => openPage('settings')); await sleep(3500);
  const note = await page.textContent('#set-trate-sub'); check('Settings shows what’s arriving', /Arriving now: about \d+ bytes a second/.test(note) && /915 MHz/.test(note), note);
  check('buttons fit on a phone', await page.evaluate(() => { const s = document.getElementById('set-trate').getBoundingClientRect(); return s.right <= innerWidth && s.left >= 0 && [...document.querySelectorAll('#set-trate button')].every(b => b.getBoundingClientRect().right <= innerWidth && b.scrollWidth <= b.clientWidth + 1); }));
  await page.locator('#set-trate').scrollIntoViewIfNeeded(); await page.screenshot({ path: '/tmp/slim.png' });
  await page.evaluate(() => trSet('normal')); await sleep(500);
  check('choosing another rate undoes it', await page.evaluate(() => __radio.iv[87] === 500 && __radio.iv[33] === 500));
  check('no page errors', !errs.length, errs.join(' | ')); await page.close();

  console.log('▶ Auto on the same radio');
  ({ page, errs } = await open('auto')); await page.waitForFunction(() => trEffective() === 'slim', null, { timeout: 45000 }).catch(() => {});
  check('switches to it by itself', await page.evaluate(() => trEffective() === 'slim'), await page.evaluate(() => _trAd.why)); 
  check('no page errors', !errs.length, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`); await b.close(); process.exit(pass === total ? 0 : 1);
})();
