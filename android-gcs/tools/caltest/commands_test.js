// Commands must get there: mode, arm/disarm, tap-to-fly, parameters and mission upload over a link that drops out.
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
    if (id === 76) { const c = d.getUint16(28, true); if (c === 176) ack(176, setMode(d.getFloat32(4, true))); if (c === 400) { if (P.refuse) return ack(400, 4); P.armed = d.getFloat32(0, true) === 1; ack(400, 0); } }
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
  P.t = setInterval(() => { P.hb(); tx(30, [...le(Date.now() - P.boot), ...new Array(24).fill(0)]); }, 500);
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

  console.log('▶ RTL pressed during a 3 s dropout');
  await G(() => { __p.deafUntil = Date.now() + 3000; sendMode(11); }); await sleep(5500);
  check('RTL gets there once the link is back', await G(() => __p.mode === 11), 'mode ' + await G(() => __p.mode));
  const n1 = await G(() => __p.count(76, 176)); await sleep(2500); check('then it stops sending', (await G(() => __p.count(76, 176))) === n1, n1 + ' sent');

  console.log('▶ two modes in quick succession');
  await G(() => { sendMode(10); setTimeout(() => sendMode(5), 150); }); await sleep(250); await G(() => { __p.rx.length = 0; }); await sleep(2500);
  check('the first is never sent again after the second', await G(() => !__p.rx.some(r => (r[1] === 11 && r[3][0] === 10))), 'mode ' + await G(() => __p.mode));
  console.log('▶ the pilot flips a switch on the transmitter while the app is still trying');
  await G(() => { __p.refuse = true; sendMode(10); setTimeout(() => { __p.mode = 0; }, 700); }); await sleep(2500); await G(() => { __p.refuse = false; }); await sleep(3000);
  check('the app doesn’t take it back', await G(() => __p.mode === 0), 'mode ' + await G(() => __p.mode));
  console.log('▶ no answer at all');
  await G(() => { __toast.length = 0; __p.deafUntil = Date.now() + 60000; sendMode(10); }); await sleep(8000);
  check('says so on screen', await G(() => __toast.some(t => /not confirmed/i.test(t) && /transmitter/i.test(t))), await G(() => __toast.join(' | '))); await G(() => { __p.deafUntil = 0; }); await sleep(1500);

  console.log('▶ holding RTL down for a second');
  await G(() => { __p.mode = 5; __p.hb(); }); await sleep(700);
  const bx = await page.locator('.qb-btn.rtl').first().boundingBox(); await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down(); await sleep(1000); await page.mouse.up(); await sleep(1200);
  check('a long press still sends RTL', await G(() => __p.mode === 11), 'mode ' + await G(() => __p.mode));

  console.log('▶ RTL from the "communications lost" screen, link back 20 s later');
  await G(() => { __p.mode = 10; __p.armed = true; __p.hb(); }); await sleep(800); await G(() => { __p.deafUntil = Date.now() + 30000; }); await sleep(10000);
  const lb = page.locator('#comms-rtl'); check('the screen has its own RTL button', await lb.isVisible().catch(() => false)); await page.screenshot({ path: '/tmp/lost.png' });
  if (await lb.isVisible().catch(() => false)) await lb.click(); else await G(() => sendMode(11));
  await sleep(23000); check('RTL gets there when the link returns', await G(() => __p.mode === 11), 'mode ' + await G(() => __p.mode));
  await G(() => { __p.deafUntil = Date.now() + 10500; }); await sleep(11300); await page.screenshot({ path: '/tmp/regained.png' });
  check('"regained" doesn’t block the buttons', await G(() => { const e = document.querySelector('.qb-btn.rtl'), r = e.getBoundingClientRect(); return document.getElementById('comms-overlay').className === 'regained' && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; }));
  await G(() => { __p.armed = false; __p.hb(); }); await sleep(800);

  console.log('▶ arm and disarm with the first message lost');
  await G(() => { __p.mode = 0; __p.deafUntil = Date.now() + 400; commitArm(); }); await sleep(3000); check('arms', await G(() => __p.armed));
  await sleep(800); await G(() => { __p.deafUntil = Date.now() + 400; commitArm(); }); await sleep(3000); check('disarms', await G(() => !__p.armed));
  const na = await G(() => __p.count(76, 400)); await sleep(3000); check('doesn’t keep sending', (await G(() => __p.count(76, 400))) === na);
  await G(() => { __toast.length = 0; __p.refuse = true; commitArm(); }); await sleep(3500); check('a refusal isn’t repeated', (await G(() => __p.count(76, 400))) === na + 1); await G(() => { __p.refuse = false; });

  console.log('▶ tap-to-fly on a plane');
  await G(() => { __p.mode = 15; __p.hb(); guidedAlt = 80; guidedAltSet = true; __p.deafUntil = 0; }); await sleep(900);
  await G(() => { __p.deafUntil = Date.now() + 500; map.fire('click', { latlng: { lat: -26.65, lng: 153.07 } }); }); await sleep(3000);
  const go = await G(() => ({ loc: __p.loc, alt: __p.alt, frame: __p.frame })); check('flies to the spot you tapped', go.loc && Math.abs(go.loc[0] + 26.65) < 1e-6 && Math.abs(go.loc[1] - 153.07) < 1e-6 && go.alt === 80 && [3, 6].includes(go.frame), JSON.stringify(go));

  console.log('▶ a parameter changed twice quickly, 0.9 s delay each way');
  await G(() => { __p.lag = 900; setParamWithRetry('RTL_ALT', 50); setTimeout(() => setParamWithRetry('RTL_ALT', 70), 1200); }); await sleep(9000);
  const hist = await G(() => __p.rx.filter(r => r[1] === 23).map(r => new DataView(new Uint8Array(r[3]).buffer).getFloat32(0, true)));
  check('the old value is never sent after the new one', hist.lastIndexOf(50) < hist.indexOf(70), JSON.stringify(hist)); check('aircraft and app agree', await G(() => __p.par.RTL_ALT === 70 && _param.store.get('RTL_ALT').value === 70)); await G(() => { __p.lag = 60; });

  console.log('▶ mission upload where only the last reply is lost');
  await G(() => { __p.mode = 0; __p.hb(); _plan.items = [{ cmd: 22, p: [15, 0, 0, 0], lat: 0, lon: 0, alt: 50, frame: 3 }, { cmd: 16, p: [0, 0, 0, 0], lat: -26.65, lon: 153.07, alt: 80, frame: 3 }, { cmd: 16, p: [0, 0, 0, 0], lat: -26.66, lon: 153.08, alt: 90, frame: 3 }]; _plan.dirty = true; __p.dropAck = 1; plUpload(); });
  await sleep(9000); let m = await G(() => ({ msg: _plMsg, dirty: _plan.dirty, busy: !!_up })); check('checks the aircraft and reports success', m.msg && m.msg[0] === 'good' && !m.dirty && !m.busy, JSON.stringify(m));
  await G(() => { _plan.items[1].alt = 100; _plan.dirty = true; __p.dropAck = 1; plUpload(); let was = __p.mis; const t = setInterval(() => { __p.dropAck = 1; if (__p.mis !== was && __p.mis.items.length === 4) { was = __p.mis; __p.mis.items[2] = [...__p.mis.items[1]]; __p.mis.items[2][28] = 2; } }, 20); setTimeout(() => clearInterval(t), 40000); }); await page.waitForFunction(() => !_up, null, { timeout: 45000 }).catch(() => {}); await sleep(500);
  m = await G(() => ({ msg: _plMsg, dirty: _plan.dirty })); check('a mission that differs is reported as failed', m.msg && m.msg[0] === 'bad' && m.dirty, JSON.stringify(m));
  check('no page errors', !errs.length, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`); await b.close(); process.exit(pass === total ? 0 : 1);
})();
