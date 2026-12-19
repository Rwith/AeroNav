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
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.dismiss(); });
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);
  await page.evaluate(() => { __sim.mode = 5; __sim.sysStatus = true; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await sleep(1200);
  const sent256 = () => page.evaluate(() => __sim.log.filter(l => l.msg === 256).map(l => l.enabled));
  const modal = () => page.evaluate(() => ({ open: document.getElementById('ask-modal').classList.contains('open'), t: document.getElementById('ask-t').textContent, b: document.getElementById('ask-b').textContent, ok: document.getElementById('ask-ok').textContent }));

  console.log('▶ SYS_STATUS RC health');
  check('RC receiver healthy read from SYS_STATUS', await page.evaluate(() => tele.rcOk === true));

  console.log('▶ risk check (ELRS MAVLink mode: RSSI_TYPE = 5)');
  await page.evaluate(() => { __sim.params.push(['RSSI_TYPE', 5]); __sim.rcViaMavlink = true; });
  await page.evaluate(() => openPage('signing')); await sleep(1500);
  const risk = await page.evaluate(() => ({ c: document.getElementById('sg-risk').className, t: document.getElementById('sg-risk').textContent }));
  check('page asks the FC for RSSI_TYPE and flags it red', /red/.test(risk.c) && /RSSI_TYPE is 5/.test(risk.t), JSON.stringify(risk));
  await page.evaluate(() => setSigningPassphrase('correct horse battery'));
  await page.click('#page-signing button:has-text("Send key to aircraft")'); await sleep(200);
  let m = await modal();
  check('send shows in-app warning, not a native dialog', m.open && /cut off your radio/.test(m.t) && m.ok === 'Send anyway' && dialogs === 0, JSON.stringify(m));
  await page.click('#ask-no'); await sleep(300);
  check('cancel sends nothing', (await sent256()).length === 0 && !(await modal()).open);

  console.log('▶ auto-revert when the radio drops');
  await page.evaluate(() => { __spoken = []; window.Android.speakWith = (t, u) => __spoken.push(t); window.Android.speak = (t, u) => __spoken.push(t); });
  await page.click('#page-signing button:has-text("Send key to aircraft")'); await sleep(200);
  await page.click('#ask-ok');
  await sleep(400);
  check('key reached the FC', (await sent256())[0] === true);
  await sleep(2500);
  const r = await page.evaluate(() => ({ key: !!__sim.signKey, s: __sim.log.filter(l => l.msg === 256).map(l => l.enabled), w: document.getElementById('sg-watch').textContent, wc: document.getElementById('sg-watch').className,
    log: _logs.map(l => l.text).filter(t => /turned back OFF/.test(t)).length, rx: __sim.rx.filter(x => x.msg === 256).map(x => x.signed) }));
  check('FC signing turned back off automatically', r.key === false && r.s.includes(false), JSON.stringify(r.s));
  check('disable frames were signed (FC would accept them on the radio link)', r.rx[1] === true, JSON.stringify(r.rx));
  check('explained on the page and in the log', /turned signing back off/.test(r.w) && /red/.test(r.wc) && r.log === 1, r.w);
  check('spoken alert', await page.evaluate(() => __spoken.some(t => /Radio lost/.test(t))));
  check('radio healthy again', await page.evaluate(() => tele.rcOk === true));

  console.log('▶ safe setup (receiver not on MAVLink)');
  await page.evaluate(() => { __sim.params.find(p => p[0] === 'RSSI_TYPE')[1] = 3; __sim.rcViaMavlink = false; _param.store.delete('RSSI_TYPE'); _ss.lastRiskReq = 0; __sim.log.length = 0; });
  await page.evaluate(() => openPage('signing')); await sleep(1500);
  check('risk shows OK', await page.evaluate(() => /good/.test(document.getElementById('sg-risk').className)));
  await page.click('#page-signing button:has-text("Send key to aircraft")'); await sleep(200);
  m = await modal();
  check('plain confirm', m.open && m.t === 'Send the signing key?' && m.ok === 'Send key', JSON.stringify(m));
  await page.click('#ask-ok'); await sleep(3500);
  check('signing stays on when the radio is fine', await page.evaluate(() => !!__sim.signKey && __sim.log.filter(l => l.msg === 256).length === 1));
  check('aircraft verified signing', await page.evaluate(() => [...vehicles.values()].some(v => v.signedLink)));

  console.log('▶ RC lost later (outside the watch window)');
  await page.evaluate(() => { _ss.watchUntil = 0; __sim.log.length = 0; __sim.rcViaMavlink = true; }); await sleep(1500);
  const late = await page.evaluate(() => ({ key: !!__sim.signKey, n: __sim.log.filter(l => l.msg === 256).length, warn: _logs.some(l => /Radio failsafe while signing is on/.test(l.text)) }));
  check('warns but does not change the FC on its own', late.key && late.n === 0 && late.warn, JSON.stringify(late));
  await page.evaluate(() => { __sim.rcViaMavlink = false; });

  console.log('▶ turn off on aircraft');
  await page.click('#page-signing button:has-text("Turn off on aircraft")'); await sleep(200);
  m = await modal();
  check('in-app confirm', m.open && /Turn signing off/.test(m.t), JSON.stringify(m));
  await page.click('#ask-ok'); await sleep(800);
  check('FC signing off', await page.evaluate(() => !__sim.signKey));

  console.log('▶ unknown receiver setup');
  await page.evaluate(() => { __sim.params = __sim.params.filter(p => p[0] !== 'RSSI_TYPE'); _param.store.delete('RSSI_TYPE'); });
  await page.click('#page-signing button:has-text("Send key to aircraft")'); await sleep(200);
  m = await modal();
  check('says it could not check', m.open && /couldn't check/.test(m.b), m.b);
  await page.click('#ask-no');

  console.log('▶ other confirms');
  await page.evaluate(() => { closePage(); rebootFromSetup(); }); await sleep(200);
  m = await modal();
  check('reboot uses the in-app confirm', m.open && /Reboot/.test(m.t) && m.ok === 'Reboot', JSON.stringify(m));
  await page.click('#ask-no');
  check('no native dialogs at all', dialogs === 0, dialogs);
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
