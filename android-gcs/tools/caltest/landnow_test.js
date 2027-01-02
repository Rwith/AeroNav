// The Land now button: when it shows, what it asks, and that it gets through a link that drops out
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
const plane = () => {
  const real = window.onUdpData; window.onUdpData = () => {};
  const P = window.__p = { mode: 5, armed: false, deafUntil: 0, lag: 60, loc: null, alt: null, par: { RTL_ALT: 10 }, rx: [], refuse: false, seq: 0, mis: null, dropAck: 0, boot: Date.now() - 100000 };
  const le = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const tx = (id, pl) => { if (Date.now() < P.deafUntil) return; const h = [0xFD, pl.length, 0, 0, P.seq++ & 255, 1, 1, id & 255, (id >> 8) & 255, 0, ...pl], c = crc16(new Uint8Array([...h.slice(1), CRC_EXTRA[id]])); setTimeout(() => real(btoa(String.fromCharCode(...h, c & 255, c >> 8)), '10.0.0.1:14555'), P.lag); };
  const ack = (cmd, r) => tx(77, [...u16b(cmd), r, 0, ...le(0), 255, 190]);
  const pv = n => tx(22, [...f32b(P.par[n]), ...u16b(1), ...u16b(0), ...paramId16(n), 9]);
  P.hb = () => tx(0, [...le(P.mode), 1, 3, P.armed ? 0xD1 : 0x51, 4, 3]);
  const setMode = m => { if (P.refuse) return 4; P.mode = m; return 0; };
  const on = (id, a) => { const d = new DataView(new Uint8Array(a).buffer);
    P.rx.push([Date.now(), id, id === 76 ? d.getUint16(28, true) : id === 75 ? d.getUint16(28, true) : 0, a]);
    if (Date.now() < P.deafUntil) return;
    if (id === 11) ack(11, setMode(d.getUint32(0, true)));
    if (id === 76) { const c = d.getUint16(28, true); if (c === 176) ack(176, setMode(d.getFloat32(4, true))); if (c === 189) { P.n189 = (P.n189 || 0) + 1; if (P.refuse) return ack(189, 4); P.mode = 10; P.cur = 4; ack(189, 0); } if (c === 400) { if (P.refuse) return ack(400, 4); P.armed = d.getFloat32(0, true) === 1; ack(400, 0); } }
    if (id === 23) { const n = decodeParamId(new Uint8Array(a), 6); P.par[n] = +d.getFloat32(0, true).toFixed(4); pv(n); }
    if (id === 20) { const n = decodeParamId(new Uint8Array(a), 4); if (P.par[n] != null) pv(n); }
    if (id === 86 && P.mode === 15) P.alt = d.getFloat32(12, true);                     // ArduPlane: height only, position ignored
    if (id === 75 && d.getUint16(28, true) === 192) { if (P.mode !== 15) return ack(192, 4); P.loc = [d.getInt32(16, true) / 1e7, d.getInt32(20, true) / 1e7]; P.alt = d.getFloat32(24, true); P.frame = a[32]; ack(192, 0); }
    if (id === 44) { P.mis = { n: d.getUint16(0, true), items: [], old: P.mis && P.mis.items }; tx(51, [0, 0, 255, 190, 0]); }
    if (id === 73 && P.mis) { const s = d.getUint16(28, true); P.mis.items[s] = a; if (s + 1 < P.mis.n) tx(51, [...u16b(s + 1), 255, 190, 0]); else if (P.dropAck > 0) P.dropAck--; else tx(47, [255, 190, 0, 0]); }
    if (id === 43 && P.mis) tx(44, [...u16b(P.mis.n), 255, 190, 0]);
    if (id === 51 && P.mis) { const s = d.getUint16(0, true), it = P.mis.items[s]; if (it) tx(73, [...it.slice(0, 32), 255, 190, ...it.slice(34)]); }
  };
  const b1 = buildFrame, b2 = buildFrameV2; let inner = false;
  buildFrame = function (id, a) { inner = true; try { return Object.assign(b1.apply(this, arguments), { __m: [id, a] }); } finally { inner = false; } };
  buildFrameV2 = function (id, a) { const f = b2.apply(this, arguments); if (!inner) f.__m = [id, a]; return f; };
  fcSend = f => { if (f.__m) setTimeout(() => on(f.__m[0], [...f.__m[1]]), P.lag); };
  P.t = setInterval(() => { P.hb(); tx(30, [...le(Date.now() - P.boot), ...new Array(24).fill(0)]); if (P.pos) tx(33, [...le(Date.now() - P.boot), ...i32b(Math.round(P.pos[0] * 1e7)), ...i32b(Math.round(P.pos[1] * 1e7)), ...i32b(Math.round((P.pos[2] + 20) * 1000)), ...i32b(Math.round(P.pos[2] * 1000)), 0, 0, 0, 0, 0, 0, 0, 0]); if (P.cur != null) tx(42, [...u16b(P.cur)]); }, 500);
  P.count = (id, cmd) => P.rx.filter(r => r[1] === id && (cmd == null || r[2] === cmd)).length;
  window.__toast = []; const st = showToast; showToast = function (m) { __toast.push(m); return st.apply(this, arguments); };
};
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true }); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort()); await page.addInitScript(sim); await page.goto('file://' + html);
  await page.evaluate(() => { try { _bootHide(true); } catch {} __sim.mode = 5; window.onGCSReady('10.0.0.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1); await sleep(2500);
  await page.evaluate(() => { clearInterval(_param.pollTimer); clearTimeout(_param.requestTimer); _param.downloading = false; _param.fresh = true; _param.store.set('RTL_ALT', { value: 10, type: 9, index: 0 }); startParamDownload = () => {}; tele.missionLoaded = true; tele.missionDl.active = false; clearTimeout(tele.missionDl.timer); });
  await page.evaluate(plane); await sleep(1200);
  const G = f => page.evaluate(f);

  const btn = () => G(() => { const b = $id('qb-land'); return b ? b.textContent + (b.offsetWidth && b.scrollWidth <= b.clientWidth ? '' : ' HIDDEN') : ''; }), n189 = () => G(() => __p.n189 || 0), ask = () => G(() => $id('ask-modal').classList.contains('open') ? $id('ask-t').textContent + ' | ' + $id('ask-b').textContent : '');
  const put = (its, alt, armed, mode = 5) => page.evaluate(([its, alt, armed, mode]) => { tele.missionRaw = its; tele.homeLat = -26.65; tele.homeLon = 153.06; __p.pos = [-26.655, 153.07, alt]; __p.armed = armed; __p.mode = mode; __p.cur = 2; __p.n189 = 0; __p.refuse = false; }, [its, alt, armed, mode]);
  const W = (cmd, lat, lon, alt, p) => ({ cmd, p: p || [0, 0, 0, 0], lat, lon, alt, frame: 3 }), M0 = [W(22, 0, 0, 50), W(16, -26.65, 153.07, 80), W(16, -26.66, 153.08, 90)], M1 = [...M0, W(189, -26.649, 153.061, 50), W(31, -26.649, 153.061, 50, [0, 60, 0, 1]), W(16, -26.654, 153.059, 45), W(16, -26.653, 153.0575, 35), W(16, -26.6507, 153.0595, 4.7), W(21, -26.65, 153.06, 0)];
  await G(() => { closePage && closePage(); }); console.log('▶ when it shows');
  await put(M1, 60, true); await sleep(1600); check('flying, with a landing on the plane', await btn() === 'LAND NOW', await btn()); await page.screenshot({ path: 'st_land.png' });
  await put(M0, 60, true); await sleep(1600); check('no landing in its mission: not there', await btn() === ''); await put(M1, 0, true); await sleep(1600); check('armed on the ground: not there', await btn() === ''); await put(M1, 60, false); await sleep(1600); check('disarmed: not there', await btn() === ''); await put([...M1.slice(0, 4)], 60, true); await sleep(1600); check('a landing start with no Land after it: not there', await btn() === '');
  await put(M1, 60, true); await G(() => { tele.mavType = 2; lnShow(); }); check('a copter: not there', await btn() === ''); await sleep(1600);
  console.log('▶ asking first'); await put(M1, 60, true); await sleep(1600); await page.click('#qb-land'); await sleep(150); let a = await ask(); check('says how far, how high, and how to stop it', /^Land now\? \| It flies 1\.1 km straight to the landing, going to 50 m on the way.*To stop it, change the flight mode/.test(a), a); await page.screenshot({ path: 'st_land2.png' }); await page.click('#ask-no'); await sleep(600); check('Cancel sends nothing', await n189() === 0 && await btn() === 'LAND NOW');
  console.log('▶ going'); await page.click('#qb-land'); await page.click('#ask-ok'); await sleep(1800); check('sent, taken, and shown', await n189() >= 1 && await btn() === 'LANDING' && await G(() => __toast.some(t => /^Landing\. Change the flight mode/.test(t))), [await n189(), await btn()].join()); const k = await n189(); await sleep(2500); check('not sent again once it’s landing', await n189() === k); await page.click('#qb-land'); await sleep(200); check('pressing it again only tells you', await ask() === '' && await n189() === k && await G(() => /already landing/.test(__toast[__toast.length - 1])));
  await G(() => { sendMode(12); }); await sleep(2500); check('changing mode stops it', await G(() => __p.mode) === 12 && await btn() === 'LAND NOW' && await n189() === k, await btn());
  console.log('▶ a bad link'); await put(M1, 60, true); await sleep(1500); await G(() => { __p.deafUntil = Date.now() + 2200; lnGo(); }); await sleep(400); check('shows it’s still sending', await btn() === 'SENDING…', await btn()); await sleep(4500); check('gets through once the link is back', await btn() === 'LANDING', await btn());
  await put(M1, 60, true); await sleep(1500); await G(() => { __p.deafUntil = Date.now() + 2500; lnGo(); }); await sleep(300); await G(() => sendMode(12)); await sleep(6500); check('a mode picked after it wins', await G(() => __p.mode) === 12 && await n189() === 0, [await G(() => __p.mode), await n189()].join()); await put(M1, 60, true); await sleep(1500); await G(() => { __p.refuse = true; lnGo(); }); await sleep(900); check('refused: says so', await G(() => __toast.some(t => /refused to land\. Use RTL/.test(t))));
  await put(M1, 60, true); await sleep(1500); await G(() => { __p.deafUntil = Date.now() + 14000; lnGo(); }); await sleep(10500); check('never answers: says so', await G(() => __toast.some(t => /Land now not confirmed\. Use RTL/.test(t))));
  await put(M1, 60, true); await sleep(1500); const r9 = await G(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)), o = fcSend, v = tele, was = v.customMode; let n = 0; fcSend = f => { const h = f[0] === 0xFD ? 10 : 6; if (f[h === 10 ? 7 : 5] === 76 && f[h + 28] === 189 && !f[h + 29]) n++; }; lnGo(); await wait(900); const a = n; __p.mode = 6; await wait(3600); const b = n, on = !!_sure.land; fcSend = o; __p.mode = 5; _sureEnd('land'); return [a, b, on]; }); check('the pilot changes mode while it’s still sending: it stops by the next heartbeat', r9[0] >= 2 && r9[1] <= r9[0] + 1 && !r9[2], JSON.stringify(r9));
  console.log('▶ an upright phone, three quick buttons'); await page.setViewportSize({ width: 390, height: 844 }); await G(() => { _qb.plane = [12, 10, 5]; _qbKey = ''; renderQuick(); }); await sleep(4500); await G(() => { const e = $id('comms-overlay'); if (e) e.style.display = 'none'; }); await put(M1, 60, true); await sleep(2500); const fit = await G(() => { const bs = [...document.querySelectorAll('.qb-btn')].map(b => b.getBoundingClientRect()), hit = $id('qb-land').getBoundingClientRect(), e = document.elementFromPoint(hit.x + hit.width / 2, hit.y + hit.height / 2); return { n: bs.length, right: Math.max(...bs.map(r => Math.max(r.right, r.left))), bottom: Math.max(...bs.map(r => r.bottom)), top: e && e.id, w: innerWidth, h: innerHeight, turned: getComputedStyle(document.body).transform !== 'none' }; }); check('all five fit and can be pressed', fit.n === 5 && fit.right <= fit.w && fit.bottom <= fit.h && fit.top === 'qb-land', JSON.stringify(fit)); await page.screenshot({ path: 'st_land3.png' });
  check('no page errors', !errs.length, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`); await b.close(); process.exit(pass === total ? 0 : 1);
})();
