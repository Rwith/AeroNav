// Drives gcs.html in headless Chrome against fcsim.js and checks each calibration flow.
// usage: node run.js <path-to-gcs.html> [scenario-filter]
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const html = path.resolve(process.argv[2]);
const only = process.argv[3];
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function boot(browser, scenario, opts = {}) {
  const page = await browser.newPage({ viewport: { width: 900, height: 420 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.route(/^https?:/, r => r.abort());           // no network: tiles etc.
  if (opts.newJava) await page.addInitScript(() => { window.__newJava = true; });
  await page.addInitScript(sim);
  await page.addInitScript(s => { window.__scenario = s; }, scenario);
  await page.goto('file://' + html);
  await page.evaluate(() => {
    window.__sim.scenario = window.__scenario;
    if (window.__scenario.mission) window.__sim.mission = window.__scenario.mission;
    if (window.__scenario.missionCurrentTotal) window.__sim.missionCurrentTotal = true;
    window.onGCSReady('192.168.4.1', 14550, 14555, true);
  });
  await page.waitForFunction(() => typeof tele !== 'undefined' && tele && tele.fcSysId === 1, null, { timeout: 8000 });
  return { page, errors };
}
const txt = (page, id) => page.$eval('#' + id, e => e.textContent.trim());
const shown = (page, id) => page.$eval('#' + id, e => getComputedStyle(e).display !== 'none');
async function waitText(page, id, re, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const t = await txt(page, id);
    if (re.test(t)) return t;
    await sleep(150);
  }
  return null;
}

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? '  PASS ' : '  FAIL ') + name + (detail ? '  — ' + detail : ''));
}

const scenarios = {
  async compass_success_two_compasses(browser) {
    const { page, errors } = await boot(browser, { extra3: 2 });
    await page.evaluate(() => pickCalibration('compass'));
    const final = await waitText(page, 'cc-status', /Success|Failed|FAILED|No progress/, 20000);
    const log = await page.evaluate(() => window.__sim.log);
    const iv = log.filter(l => l.cmd === 511).map(l => l.p[0] + '@' + l.p[1]);
    check('report interval never set to -1 (stop)', !iv.includes('192@-1'), iv.join(', '));
    check('reaches success', final && /Success/.test(final), final);
    check('says reboot needed', final && /Reboot/i.test(final));
    check('Reboot FC button shown', await shown(page, 'cc-reboot'));
    check('both compasses listed done', /Compass 1: ✓.*Compass 2: ✓/.test(await txt(page, 'cc-comps')), await txt(page, 'cc-comps'));
    check('autosave start (p3=1), no retry', log.some(l => l.cmd === 42424 && l.p[1] === 0 && l.p[2] === 1));
    check('cal fitness param set before start', (() => {
      const i = log.findIndex(l => l.msg === 23 && l.name === 'COMPASS_CAL_FIT');
      const j = log.findIndex(l => l.cmd === 42424);
      return i >= 0 && j > i;
    })());
    check('streams handed back to default after finish', iv.includes('191@0') && iv.includes('192@0'), iv.join(', '));
    await page.evaluate(() => document.getElementById('cc-reboot').click());
    await sleep(300);
    const log2 = await page.evaluate(() => window.__sim.log);
    check('reboot command sent (246 p1=1)', log2.some(l => l.cmd === 246 && l.p[0] === 1));
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },

  async compass_extra3_off_link(browser) {
    // Telemetry link with EXTRA3 at 0 (e.g. a slow radio link)
    const { page, errors } = await boot(browser, { extra3: 0 });
    await page.evaluate(() => pickCalibration('compass'));
    const final = await waitText(page, 'cc-status', /Success|Failed|No progress/, 20000);
    check('progress + success arrive with EXTRA3 off', final && /Success/.test(final), final);
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },

  async compass_one_fails(browser) {
    const { page, errors } = await boot(browser, { extra3: 2, compasses: [{ id: 0, result: 4 }, { id: 1, result: 5, speed: 8 }] });
    await page.evaluate(() => pickCalibration('compass'));
    const mid = await waitText(page, 'cc-status', /keep rotating for the others|Failed/, 20000);
    check('first compass finishing does not end the cal', mid && /others/.test(mid), mid);
    const final = await waitText(page, 'cc-status', /^Failed/, 20000);
    check('failure reported with reason', final && /fit not good enough/.test(final), final);
    check('suggests RELAXED', final && /RELAXED/.test(final));
    check('Retry shown', await shown(page, 'cc-restart'));
    check('Reboot shown (compass 1 was saved)', await shown(page, 'cc-reboot'));
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },

  async compass_stale_report_on_retry(browser) {
    const { page, errors } = await boot(browser, { extra3: 2, compasses: [{ id: 0, result: 5 }], staleFailedReport: true });
    await page.evaluate(() => pickCalibration('compass'));
    await waitText(page, 'cc-status', /^Failed/, 20000);
    // FC still holds the failed report when we retry; the new run must not die instantly.
    await page.evaluate(() => { window.__sim.scenario.compasses = [{ id: 0, result: 4 }]; document.getElementById('cc-restart').click(); });
    await sleep(2500);
    const early = await txt(page, 'cc-status');
    check('retry not killed by stale report', !/^Failed/.test(early), early);
    const final = await waitText(page, 'cc-status', /Success|^Failed/, 20000);
    check('retry succeeds', final && /Success/.test(final), final);
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },

  async compass_armed(browser) {
    const { page } = await boot(browser, { extra3: 2 });
    await page.evaluate(() => { window.__sim.armed = true; });
    await sleep(1200);
    await page.evaluate(() => pickCalibration('compass'));
    const t = await waitText(page, 'cc-status', /ARMED|FAILED/, 5000);
    check('armed aircraft blocked with clear message', t && /ARMED/.test(t), t);
    await page.close();
  },

  async accel_full_6pos(browser) {
    const { page, errors } = await boot(browser, { dupFailAck: true, dropConfirmAtStep: 3 });
    await page.evaluate(() => pickCalibration('accel'));
    await sleep(300);
    await page.click('#ac-next');                       // Start (6-position is the default)
    const seen = [];
    for (let step = 1; step <= 6; step++) {
      const ok = await waitText(page, 'ac-pos-num', new RegExp('POSITION ' + step + ' OF 6'), 8000);
      if (!ok) break;
      seen.push(step);
      if (step === 1) {
        await sleep(700);    // let the duplicate FAILED ack arrive
        check('duplicate FAILED ack ignored', !/FAILED|Rejected/.test(await txt(page, 'ac-status')), await txt(page, 'ac-status'));
      }
      await page.waitForFunction(() => !document.getElementById('ac-next').disabled, null, { timeout: 6000 });
      await page.click('#ac-next');
      if (step === 3) {
        // confirm was dropped by the sim — UI should re-enable the button
        await page.waitForFunction(() => !document.getElementById('ac-next').disabled, null, { timeout: 8000 })
          .then(() => check('lost confirm → button re-enabled', true))
          .catch(() => check('lost confirm → button re-enabled', false));
        await page.click('#ac-next');
      }
    }
    check('walked all 6 positions', seen.length === 6, seen.join(','));
    const final = await waitText(page, 'ac-status', /saved|FAILED/i, 8000);
    check('6-position success', final && /saved/.test(final), final);
    check('Reboot shown after 6-position', await shown(page, 'ac-reboot'));
    const log = await page.evaluate(() => window.__sim.log);
    check('started with param5=1', log.some(l => l.cmd === 241 && l.p[4] === 1));
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },

  async accel_level(browser) {
    const { page, errors } = await boot(browser, {});
    await page.evaluate(() => pickCalibration('accel'));
    await sleep(300);
    await page.evaluate(() => setAccelMode('level'));
    await page.click('#ac-next');
    const final = await waitText(page, 'ac-status', /saved|FAILED/i, 8000);
    const log = await page.evaluate(() => window.__sim.log);
    check('level uses param5=2', log.some(l => l.cmd === 241 && l.p[4] === 2), log.filter(l => l.cmd === 241).map(l => l.p[4]).join(','));
    check('level success', final && /Level saved/.test(final), final);
    check('no reboot prompt for level', !(await shown(page, 'ac-reboot')));
    check('no "no response" false alarm at 4 s', !/No response|Still waiting/.test(final || ''));
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },

  async accel_simple(browser) {
    const { page } = await boot(browser, {});
    await page.evaluate(() => pickCalibration('accel'));
    await sleep(300);
    await page.evaluate(() => setAccelMode('simple'));
    await page.click('#ac-next');
    const final = await waitText(page, 'ac-status', /saved|FAILED/i, 8000);
    const log = await page.evaluate(() => window.__sim.log);
    check('simple uses param5=4', log.some(l => l.cmd === 241 && l.p[4] === 4));
    check('simple success + reboot prompt', final && /Reboot/.test(final) && await shown(page, 'ac-reboot'), final);
    await page.close();
  },

  async accel_full_unsupported(browser) {
    const { page } = await boot(browser, { noFullCal: true });
    await page.evaluate(() => pickCalibration('accel'));
    await sleep(300);
    await page.click('#ac-next');
    const final = await waitText(page, 'ac-status', /UNSUPPORTED/, 6000);
    check('unsupported 6-pos explained', final && /SIMPLE/.test(final), final);
    await page.close();
  },
};


const mkMission = n => Array.from({ length: n }, (_, i) => ({ lat: -26.6 - i * 0.001, lon: 153.0 + i * 0.001, alt: 50 + i }));
const missionReqs = page => page.evaluate(() => window.__sim.rx.filter(r => [43, 51, 40].includes(r.msg)).length);
async function waitMission(page, n, ms = 20000) {
  try {
    await page.waitForFunction(n => { const v = vehicles.get(1); return v && v.missionItems && v.missionItems.length === n; }, n, { timeout: ms });
    return true;
  } catch { return false; }
}

Object.assign(scenarios, {
  async mission_download_list(browser) {
    const { page, errors } = await boot(browser, { mission: mkMission(8) });
    check('mission downloaded via MISSION_REQUEST_LIST (7 WPs)', await waitMission(page, 7));
    await sleep(3000);
    const n = await missionReqs(page);
    check('no request flood (≤ 12 mission requests for 8 items)', n <= 12, n + ' requests');
    const bad = await page.evaluate(() => window.__sim.rx.filter(r => !r.ok && r.msg !== 0).map(r => r.msg));
    check('FC rejected none of our frames for bad CRC', !bad.length, bad.join(','));
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },
  async mission_download_current_total(browser) {
    const { page, errors } = await boot(browser, { mission: mkMission(21), missionCurrentTotal: true });
    check('mission downloaded via MISSION_CURRENT total (20 WPs)', await waitMission(page, 20));
    await sleep(3000);
    const n = await missionReqs(page);
    check('no request flood (≤ 26 mission requests for 21 items)', n <= 26, n + ' requests');
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },
  async mission_old_firmware_v1_only(browser) {
    const { page } = await boot(browser, { mission: mkMission(4) });
    // FC that ignores MISSION_REQUEST_INT and only answers MISSION_REQUEST
    await page.evaluate(() => { const orig = window.__sim.missionItem; window.__sim.ignoreInt = true; });
    await page.evaluate(() => {
      const A = window.Android, prev = A.sendBroadcast.bind(A);
      A.sendBroadcast = b64 => { const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); if (b[0] === 0xFD && (b[7] | (b[8] << 8)) === 51) return; prev(b64); };
    });
    check('falls back to MISSION_REQUEST on old firmware', await waitMission(page, 3, 25000));
    await page.close();
  },
  async mission_empty(browser) {
    const { page } = await boot(browser, { mission: [] });
    await sleep(9000);
    const n = await page.evaluate(() => window.__sim.rx.filter(r => r.msg === 43).length);
    check('empty mission: request list not repeated forever', n <= 2, n + ' MISSION_REQUEST_LIST sent');
    await page.close();
  },
  async parser_noise_and_corruption(browser) {
    const { page, errors } = await boot(browser, {});
    const seen = await page.evaluate(async () => {
      const S = window.__sim, vals = new Set();
      const gpi = lat => S.v2(33, [...S.u32(1000), ...S.u32((Math.round(lat * 1e7)) >>> 0), ...S.u32(1530000000 >>> 0), ...S.u32(50000), ...S.u32(20000), 0, 0, 0, 0, 0, 0, ...S.u16(9000)]);
      const poll = setInterval(() => vals.add(tele.lat), 5);
      const bad = Array.from(gpi(10.0)); bad[20] ^= 0x40;               // corrupt one payload byte
      // fake frame starts with impossible lengths for a known msg (v1 + v2)
      const noise = [0xFE, 0xFF, 1, 1, 1, 33, 0xFD, 0xF0, 0, 0, 9, 1, 1, 33, 0, 0, 0x55];
      S.sendRaw([...noise, ...bad, ...gpi(-27.0)]);
      await new Promise(r => setTimeout(r, 400));
      // fake start with an UNKNOWN msg id can't be judged until enough bytes arrive —
      // normal traffic afterwards must flush it and the frames behind it still parse
      S.sendRaw([0xFE, 0xC8, 7, 7, 7, 150, ...gpi(-28.0)]);
      for (let i = 0; i < 12; i++) S.send(0, [...S.u32(0), 1, 3, 1, 3, 3]);
      await new Promise(r => setTimeout(r, 500));
      clearInterval(poll);
      return [...vals];
    });
    check('corrupted frame never applied', !seen.some(x => x != null && Math.abs(x - 10) < 0.5), JSON.stringify(seen.map(x => x && +x.toFixed(3))));
    check('parser resyncs after noise (valid frame after garbage parsed)', seen.some(x => x != null && Math.abs(x + 27) < 1e-6), JSON.stringify(seen));
    check('unknown-id garbage flushed by following traffic', seen.some(x => x != null && Math.abs(x + 28) < 1e-6));
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },
  async gps_trimmed_zero_sats(browser) {
    const { page } = await boot(browser, {});
    const r = await page.evaluate(async () => {
      const S = window.__sim;
      const gps = (fix, sats) => S.send(24, [...new Array(8).fill(0), ...S.u32(-266000000 >>> 0), ...S.u32(1530000000), ...S.u32(10000), ...S.u16(120), ...S.u16(200), ...S.u16(0), ...S.u16(0), fix, sats, ...new Array(22).fill(0)]);
      gps(3, 12); await new Promise(r => setTimeout(r, 200));
      const before = [tele.gpsFix, tele.gpsSats];
      gps(0, 0); await new Promise(r => setTimeout(r, 200));
      return { before, after: [tele.gpsFix, tele.gpsSats] };
    });
    check('GPS loss shown even when MAVLink2 trims the packet', r.before[1] === 12 && r.after[0] === 0 && r.after[1] === 0, JSON.stringify(r));
    await page.close();
  },
  async battery_unknown(browser) {
    const { page } = await boot(browser, {});
    const r = await page.evaluate(async () => {
      const S = window.__sim;
      S.send(1, [...new Array(14).fill(0), ...S.u16(12600), ...S.u16(0), ...new Array(12).fill(0), 0xFF, ...new Array(12).fill(0)]);
      await new Promise(r => setTimeout(r, 200));
      return [tele.volts, tele.battPct];
    });
    check('battery % "unknown" (-1) not shown as 255%', r[0] === 12.6 && r[1] === null, JSON.stringify(r));
    await page.close();
  },
  async log_injection(browser) {
    const { page } = await boot(browser, {});
    const r = await page.evaluate(async () => {
      const S = window.__sim, t = '<img src=x onerror=window.__pwned=1>';
      const b = new Array(51).fill(0); b[0] = 6; for (let i = 0; i < t.length; i++) b[1 + i] = t.charCodeAt(i);
      S.send(253, b);
      await new Promise(r => setTimeout(r, 500));
      return { pwned: window.__pwned === 1, shown: document.getElementById('log-inner').textContent.includes('<img src=x') };
    });
    check('STATUSTEXT cannot inject script', !r.pwned, JSON.stringify(r));
    check('message still shown as text', r.shown);
    await page.close();
  },
  async param_name_injection(browser) {
    const { page } = await boot(browser, {});
    const r = await page.evaluate(async () => {
      const S = window.__sim;
      const pv = (name, val) => { const id = new Array(16).fill(0); for (let i = 0; i < name.length; i++) id[i] = name.charCodeAt(i);
        S.send(22, [...S.f32(val), ...S.u16(2), ...S.u16(0), ...id, 9]); };
      pv('<svg onload=a()>', 1); pv("'),alert(1),('", 2); pv('COMPASS_CAL_FIT', 16);
      await new Promise(r => setTimeout(r, 400));
      return { bad: _param.store.has('<svg onload=a()>') || _param.store.has("'),alert(1),('"), good: _param.store.has('COMPASS_CAL_FIT') };
    });
    check('spoofed param names with HTML/JS rejected', !r.bad, JSON.stringify(r));
    check('real param names still accepted', r.good);
    await page.close();
  },
  async signing_end_to_end(browser) {
    const inbound = JSON.parse(fs.readFileSync(path.join(__dirname, 'inbound_signed.json'), 'utf8'));
    const { page, errors } = await boot(browser, {});
    await page.evaluate(() => { setSigningPassphrase('field-test-passphrase'); sendKeyToAircraft(); });
    await page.click('#ask-ok');                        // in-app "send the signing key?" confirm
    await sleep(2000);
    let r = await page.evaluate(() => ({
      fcKey: window.__sim.signKey ? Array.from(window.__sim.signKey) : null,
      appKey: Array.from(_sign.key), signedLink: vehicles.get(1).signedLink,
      badge: document.getElementById('sign-badge').title }));
    check('aircraft got the passphrase key via SETUP_SIGNING', r.fcKey && r.fcKey.join() === r.appKey.join());
    check('app sees the aircraft signing (green lock)', r.signedLink === true && r.badge === 'Signed link', JSON.stringify({ s: r.signedLink, b: r.badge }));

    await page.evaluate(() => { window.__sim.rx.length = 0; fcSend(cmdLong(176, 1, 0)); });
    await sleep(300);
    r = await page.evaluate(() => window.__sim.rx.filter(x => x.msg === 76).map(x => ({ s: x.signed, rej: x.rejected })));
    check('signed command accepted by aircraft', r.length && r.every(x => x.s === true && !x.rej), JSON.stringify(r));

    // Someone without the key (simulated by the app forgetting it) can no longer command it
    await page.evaluate(() => { const k = _sign.key; _sign.key = null; window.__sim.rx.length = 0; fcSend(cmdLong(176, 1, 0)); _sign.key = k; });
    await sleep(300);
    r = await page.evaluate(() => window.__sim.rx.filter(x => x.msg === 76).map(x => x.rejected));
    check('unsigned command rejected by aircraft', r.length && r.every(x => x === true), JSON.stringify(r));

    // Inbound: pymavlink-signed frames (independent implementation)
    r = await page.evaluate(async (inb) => {
      const inj = b64 => window.onUdpData(b64, '192.168.4.1:14555');
      inj(inb.good); await new Promise(r => setTimeout(r, 100));
      const afterGood = tele.lat;
      inj(inb.wrong); inj(inb.unsigned); await new Promise(r => setTimeout(r, 150));
      return { afterGood, afterSpoof: tele.lat, log: document.getElementById('log-inner').textContent };
    }, inbound);
    check('pymavlink-signed frame verified and applied', Math.abs(r.afterGood + 26.5) < 1e-6, String(r.afterGood));
    check('forged (wrong-key) and unsigned spoof frames dropped', Math.abs(r.afterSpoof + 26.5) < 1e-6, String(r.afterSpoof));
    check('wrong-key frames reported in log', /different key/.test(r.log));

    await page.evaluate(() => { window.__sim.armed = true; });
    await sleep(1200);
    await page.evaluate(() => { window.__sim.log.length = 0; sendKeyToAircraft(); });
    await sleep(300);
    r = await page.evaluate(() => window.__sim.log.filter(x => x.msg === 256).length);
    check('key change blocked while armed', r === 0);
    await page.evaluate(() => { window.__sim.armed = false; });
    await sleep(1200);
    await page.evaluate(() => disableSigningOnAircraft());
    await page.click('#ask-ok');
    await sleep(800);
    r = await page.evaluate(() => window.__sim.signKey);
    check('disable on aircraft (all-zero key) works', r === null);
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },
  async fixed_wing_cells(browser) {
    const { page, errors } = await boot(browser, {});
    const r = await page.evaluate(async () => {
      const S = window.__sim, w = ms => new Promise(r => setTimeout(r, ms));
      const i32 = x => S.u32(x >>> 0);
      // home 1 km north of the plane, plane at 200 m
      tele.homeLat = -26.6; tele.homeLon = 153.0;
      S.send(33, [...S.u32(1000), ...i32(Math.round(-26.608993 * 1e7)), ...i32(1530000000), ...S.u32(250000), ...i32(200000), 0,0,0,0,0,0, ...S.u16(0)]);
      S.send(74, [...S.f32(15), ...S.f32(14), ...S.f32(250), ...S.f32(0), ...S.u16(0), ...S.u16(40)]);   // airspeed 15 m/s
      S.send(168, [...S.f32(0), ...S.f32(5), ...S.f32(0)]);                                                // 5 m/s from north = headwind going home
      S.send(147, [...i32(1000), ...i32(-1), ...S.u16(0), ...new Array(20).fill(0xFF), ...S.u16(2000), 0, 0, 0, 50, ...i32(600), 0, ...new Array(8).fill(0), 0, ...S.u32(0)]);
      S.armed = true; await w(2600);
      const read = id => document.getElementById(id).textContent;
      const a = { aspd: read('h-aspd'), wind: read('h-wind'), windU: read('h-wind-unit'), glide: read('h-glide'), glideU: read('h-glide-unit'),
                  glideCls: document.getElementById('glide-cell').className, ftime: read('h-ftime'), btime: read('h-btime'), btimeU: read('h-btime-unit') };
      // FC stops providing time_remaining → estimate from BATT_CAPACITY and current
      _param.store.set('BATT_CAPACITY', { value: 5000, type: 9, index: 0 });
      S.send(147, [...i32(1000), ...i32(-1), ...S.u16(0), ...new Array(20).fill(0xFF), ...S.u16(2000), 0, 0, 0, 50, ...i32(0), 0, ...new Array(8).fill(0), 0, ...S.u32(0)]);
      await w(300); scheduleUpdate(); await w(100);
      a.btime2 = read('h-btime'); a.btimeU2 = read('h-btime-unit');
      S.armed = false; await w(1200); a.ftimeAfter = read('h-ftime');
      return a;
    });
    check('airspeed shown (15 m/s = 54 km/h)', r.aspd === '54', r.aspd);
    check('wind speed + direction shown', r.wind === '18' && /from 000°/.test(r.windU), r.wind + ' ' + r.windU);
    check('glide margin with headwind (8×(15−5)/15 → 1.1×, amber)', r.glide === '1.1×' && / warn/.test(r.glideCls), r.glide + ' ' + r.glideU + ' ' + r.glideCls);
    check('flight timer runs when armed', /^0:0[2-3]$/.test(r.ftime), r.ftime);
    check('battery time from FC (600 s)', r.btime === '10:00' && r.btimeU === 'FC', r.btime + ' ' + r.btimeU);
    check('battery time estimated (4000 mAh @ 20 A = 12:00)', r.btime2 === '12:00' && /est/.test(r.btimeU2), r.btime2 + ' ' + r.btimeU2);
    check('flight time held after disarm', /^0:0[2-4]$/.test(r.ftimeAfter), r.ftimeAfter);
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.close();
  },
  async tuning_page(browser) {
    const { page, errors } = await boot(browser, {});
    let dialogs = [];
    page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
    const n = await page.evaluate(() => window.__sim.params.length);
    try { await page.waitForFunction(n => _param.store.size >= n, n, { timeout: 60000 }); } catch {}
    check('all params downloaded', await page.evaluate(n => _param.store.size >= n, n), String(await page.evaluate(() => _param.store.size)) + '/' + n);
    await page.evaluate(() => { openParams(); setSetupTab('tune'); });
    await sleep(300);
    const outFw = await page.evaluate(() => document.querySelectorAll('.tn-row.out').length);
    await page.evaluate(() => setTunePage('q')); await sleep(100);
    const outQ = await page.evaluate(() => document.querySelectorAll('.tn-row.out').length);
    await page.evaluate(() => setTunePage('fw')); await sleep(100);
    check('stock values never flagged out-of-range', outFw === 0 && outQ === 0, outFw + ' / ' + outQ);
    const q = sel => page.evaluate(s => [...document.querySelectorAll(s)].map(e => e.textContent.trim()), sel);
    const val = name => page.evaluate(nm => { const r = [...document.querySelectorAll('.tn-row')].find(x => x.querySelector('.tn-pname').textContent.startsWith(nm)); return r ? r.querySelector('.tn-val').value : null; }, name);
    check('drawer widens for tuning', await page.evaluate(() => document.getElementById('params-drawer').classList.contains('wide')));
    const titles = await q('.tn-title');
    check('fixed-wing cards shown', ['Roll', 'Pitch', 'Yaw / rudder', 'Speed & height (TECS)', 'Navigation (L1)', 'Airspeed & throttle'].every(t => titles.includes(t)), titles.join(' | '));
    check('old name TRIM_ARSPD_CM shown as m/s (1500 cm/s → 15)', (await val('TRIM_ARSPD_CM')) === '15');
    await page.evaluate(() => tuneNudge('RLL_RATE_P', 1));
    check('+ nudges ~5 % on a clean step (0.08 → 0.085)', (await val('RLL_RATE_P')) === '0.085');
    await page.evaluate(() => { const r = [...document.querySelectorAll('.tn-row')].find(x => x.querySelector('.tn-pname').textContent.startsWith('TRIM_ARSPD_CM')); const i = r.querySelector('.tn-val'); i.value = '16'; tuneTyped('TRIM_ARSPD_CM', i); });
    check('typed value stored in FC units (16 m/s → 1600)', await page.evaluate(() => _tune.edits.get('TRIM_ARSPD_CM') === 1600));
    check('changed rows marked and counted', (await q('.tn-bar span'))[0] === '2 changes not written' && (await page.evaluate(() => document.querySelectorAll('.tn-row.changed').length)) === 2);
    await page.evaluate(() => tuneWriteAll());
    await sleep(800);
    let r = await page.evaluate(() => ({ p: window.__sim.params.find(x => x[0] === 'RLL_RATE_P')[1], a: window.__sim.params.find(x => x[0] === 'TRIM_ARSPD_CM')[1] }));
    check('written to FC (RLL_RATE_P 0.085, TRIM_ARSPD_CM 1600)', Math.abs(r.p - 0.085) < 1e-6 && r.a === 1600, JSON.stringify(r));
    await sleep(2000); await page.evaluate(() => renderTune());
    check('edits clear once the FC echoes them', (await q('.tn-bar span'))[0] === 'No changes', (await q('.tn-bar span'))[0]);
    // out-of-range warning asks first (dialog dismissed → nothing written)
    await page.evaluate(() => { const r = [...document.querySelectorAll('.tn-row')].find(x => x.querySelector('.tn-pname').textContent.startsWith('RLL_RATE_P')); const i = r.querySelector('.tn-val'); i.value = '2'; tuneTyped('RLL_RATE_P', i); });
    check('out-of-range value flagged red', await page.evaluate(() => !!document.querySelector('.tn-row.out')));
    await page.evaluate(() => tuneWriteAll()); await sleep(200);
    dialogs.push(await page.evaluate(() => document.getElementById('ask-modal').classList.contains('open') ? document.getElementById('ask-b').textContent : ''));
    await page.click('#ask-no'); await sleep(300);
    r = await page.evaluate(() => window.__sim.params.find(x => x[0] === 'RLL_RATE_P')[1]);
    check('out-of-range write needs confirmation (cancelled → not written)', dialogs.some(m => /Outside the usual range/.test(m)) && Math.abs(r - 0.085) < 1e-6, String(r));
    await page.evaluate(() => tuneRevertAll());
    // VTOL page
    await page.evaluate(() => setTunePage('q')); await sleep(150);
    const qt = await q('.tn-title');
    check('VTOL cards shown when Q_ENABLE=1', ['Roll rate (VTOL)', 'Pitch rate (VTOL)', 'Yaw rate (VTOL)', 'Angle & feel (VTOL)', 'Position & altitude (VTOL)', 'Motors & filters (VTOL)'].every(t => qt.includes(t)), qt.join(' | '));
    check('new-style names used (Q_P_NE_VEL_P, Q_A_ACC_R_MAX)', (await val('Q_P_NE_VEL_P')) === '0.7' && (await val('Q_A_ACC_R_MAX')) === '1100');
    await page.evaluate(() => { toggleTuneLink(); tuneNudge('Q_A_RAT_RLL_P', 1); });
    check('link roll & pitch mirrors the change', (await val('Q_A_RAT_RLL_P')) === (await val('Q_A_RAT_PIT_P')) && (await val('Q_A_RAT_PIT_P')) !== '0.25', (await val('Q_A_RAT_RLL_P')) + ' / ' + (await val('Q_A_RAT_PIT_P')));
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.screenshot({ path: path.join(__dirname, 'tune_q.png') });
    await page.evaluate(() => { tuneRevertAll(); setTunePage('fw'); tuneNudge('RLL_RATE_P', 1); });
    await sleep(150);
    await page.screenshot({ path: path.join(__dirname, 'tune_fw.png') });
    await page.close();
  },
  async tuning_typing_and_reboot(browser) {
    const { page, errors } = await boot(browser, {});
    let lastDialog = '';
    page.on('dialog', d => { lastDialog = d.message(); d.accept(); });
    const n = await page.evaluate(() => window.__sim.params.length);
    await page.waitForFunction(n => _param.store.size >= n, n, { timeout: 60000 }).catch(() => {});
    await page.evaluate(() => { openParams(); setSetupTab('tune'); });
    await sleep(300);
    // Real typing: tap the box, type, press Enter
    const box = page.locator('.tn-row', { has: page.locator('.tn-pname', { hasText: /^RLL_RATE_I$/ }) }).locator('.tn-val');
    await box.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('0.2');
    await page.keyboard.press('Enter');
    await sleep(200);
    check('typed value + Enter is taken as a change', await page.evaluate(() => _tune.edits.get('RLL_RATE_I') === 0.2) &&
          (await page.locator('.tn-row.changed', { has: page.locator('.tn-pname', { hasText: /^RLL_RATE_I\b/ }) }).count()) === 1);
    check('Reboot FC button in Setup header', await page.locator('#params-reboot-btn').isVisible());
    await page.click('#params-reboot-btn');
    await sleep(200);
    lastDialog = await page.evaluate(() => document.getElementById('ask-t').textContent + '\n' + document.getElementById('ask-b').textContent);
    await page.click('#ask-ok');
    await sleep(400);
    let r = await page.evaluate(() => window.__sim.log.filter(x => false).length + window.__sim.rx.filter(x => x.msg === 76 && new DataView(new Uint8Array(x.raw).buffer).getUint16(x.raw[0] === 0xFE ? 6 + 28 : 10 + 28, true) === 246).length);
    check('reboot confirmed and MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN sent', r >= 1 && /Reboot the flight controller/.test(lastDialog), r + ' sent');
    check('warns that unwritten tuning changes will be lost', /tuning change\(s\) not written/.test(lastDialog));
    await page.evaluate(() => { window.__sim.armed = true; window.__sim.rx.length = 0; });
    await sleep(1200);
    await page.click('#params-reboot-btn'); await sleep(300);
    r = await page.evaluate(() => window.__sim.rx.filter(x => x.msg === 76).length);
    check('reboot blocked while armed', r === 0);
    check('no JS errors', !errors.length, errors.join(' | '));
    await page.screenshot({ path: path.join(__dirname, 'tune_reboot.png') });
    await page.close();
  },
  async gcs_heartbeat_and_send_paths(browser) {
    let { page } = await boot(browser, {}, { newJava: true });
    await page.evaluate(() => fcSend(cmdLong(176, 1, 0)));
    await sleep(300);
    let r = await page.evaluate(() => {
      const hb = window.__sim.rx.find(x => x.msg === 0);
      const cmd = window.__sim.rx.filter(x => x.msg === 76).map(x => x.via);
      return { autopilot: hb && hb.raw[11], hbVia: hb && hb.via, cmdVia: [...new Set(cmd)] };
    });
    check('GCS heartbeat autopilot = INVALID (8)', r.autopilot === 8, JSON.stringify(r));
    check('heartbeat still broadcast for discovery', r.hbVia === 'broadcast');
    check('new Java: commands sent once per vehicle (sendToVehicles)', r.cmdVia.length === 1 && r.cmdVia[0] === 'vehicles', r.cmdVia.join(','));
    await page.close();
    ({ page } = await boot(browser, {}));
    await page.evaluate(() => fcSend(cmdLong(176, 1, 0)));
    await sleep(300);
    r = await page.evaluate(() => [...new Set(window.__sim.rx.filter(x => x.msg === 76).map(x => x.via))]);
    check('current APK (old Java): falls back to sendBroadcast', r.length === 1 && r[0] === 'broadcast', r.join(','));
    await page.close();
  },
});

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const [name, fn] of Object.entries(scenarios)) {
    if (only && !name.includes(only)) continue;
    console.log('▶ ' + name);
    try { await fn(browser); } catch (e) { check(name + ' ran', false, String(e).split('\n')[0]); }
  }
  await browser.close();
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})();
