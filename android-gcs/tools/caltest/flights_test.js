const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const html = process.argv[2] || '/home/claude/AeroNav_GCS/app/src/main/assets/gcs.html';
const sim = fs.readFileSync(path.join(__dirname, 'fcsim.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const _secsHalf = () => 45.5;
const check = (n, ok, d = '') => { total++; if (ok) pass++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (d ? '  — ' + d : '')); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^https?:/, r => r.abort());
  await page.addInitScript(sim);
  await page.goto('file://' + html);
  await page.evaluate(() => { localStorage.removeItem('gcs.flights'); __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1);
  await sleep(600);

  // Fly a simulated flight: each step pretends one second passed.
  const fly = (o) => page.evaluate(async (o) => {
    const H = [-26.65, 153.06], m = 1 / 111320, c = Math.cos(H[0] * Math.PI / 180);
    Object.assign(tele, { homeLat: H[0], homeLon: H[1], lat: H[0], lon: H[1], altRel: 0, volts: 12.4, battPct: 100, currentA: 15, modeName: 'MANUAL' });
    __sim.mode = 0;                                  // the simulator's heartbeat sets the mode, so fly the modes there too
    __sim.armed = true;
    await new Promise(r => { const t = setInterval(() => { if (_fl.rec.size) { clearInterval(t); r(); } }, 50); });
    const r = [..._fl.rec.values()][0];
    for (let i = 1; i <= o.secs; i++) {
      const R = Math.min(o.out, i * 10), a = i / o.secs * 2 * Math.PI;
      tele.lat = H[0] + R * Math.cos(a) * m; tele.lon = H[1] + R * Math.sin(a) * m / c;
      tele.altRel = o.alt * Math.sin(Math.PI * i / o.secs); tele.groundspeed = 18; tele.hdg = (a * 180 / Math.PI + 90) % 360;
      tele.battPct = Math.round(100 - 40 * i / o.secs); tele.volts = 12.4 - 1.2 * i / o.secs;
      if (o.rich) {
        tele.currentA = (i % 6 < 3) ? 8 : 26; tele.volts = 12.4 - 1.0 * i / o.secs - 0.03 * tele.currentA;
        tele.airspeed = 16; tele.windDir = 270; tele.windSpd = 4; tele.rcOk = true; tele.gpsSats = (i > 40 && i < 46) ? 5 : 12;
        tele.roll = i === 25 ? 65 : 20 * Math.sin(i / 5); tele.pitch = 5; tele.throttle = tele.currentA > 10 ? 80 : 30; tele.climbRate = i < 30 ? 2.5 : -2.5;
        if (i === 50) addLog('[CRIT] Radio Failsafe', 2);
        const dd = Math.min(o.out, i * 10);
        tele.rcRssi = Math.max(8, Math.round(96 - dd * 0.2));                      // 96% at home → 16% at 400 m
        const rs = Math.max(40, 200 - Math.round(dd * 0.3));
        _radioOnStatus(new Uint8Array([0, 0, 0, 0, rs, rs - 10, 100, 57 + i % 4, 62 + i % 4]), 51);   // SiK noise wanders a little
      }
      if (i === 10) { tele.modeName = 'FBWA'; __sim.mode = 5; }
      if (i === 30) { tele.modeName = 'RTL'; __sim.mode = 11; addLog('[WARN] Low battery', 4); }
      r.start -= 1000; r.lastT -= 1000;
      _flSample(r);
    }
    __sim.armed = false;
    await new Promise(res => { const t = setInterval(() => { if (!_fl.rec.size) { clearInterval(t); res(); } }, 50); });
    window.__lastHome = r.home; window.__lastS = r.samples[5];
    return r.id;
  }, o);

  console.log('▶ recording');
  const id1 = await fly({ secs: 60, out: 300, alt: 80 });
  let f = await page.evaluate(id => _flIndex().find(x => x.id === id), id1);
  check('flight saved after disarm', f && !f.live, JSON.stringify(f));
  check('summary: duration, height, distance out', f && Math.abs(f.dur - 60) < 2 && Math.abs(f.maxAlt - 80) < 1 && Math.abs(f.maxDist - 300) < 3, f && `${f.dur}s ${f.maxAlt}m ${f.maxDist}m`);
  check('battery used integrated (15 A for 60 s ≈ 250 mAh)', f && Math.abs(f.mAh - 250) < 15, f && f.mAh);
  const d1 = await page.evaluate(id => _flLoad(id), id1);
  check('mode changes and warnings recorded as events', d1.events.some(e => e[1] === 'Mode → FBWA') && d1.events.some(e => e[1] === 'Mode → RTL') && d1.events.some(e => /Low battery/.test(e[1])) && d1.events.some(e => e[1] === 'Disarmed'),
    JSON.stringify(d1.events.map(e => e[1])));
  check('one sample a second', d1.samples.length >= 60 && d1.samples.length <= 63, d1.samples.length);

  console.log('▶ bench arm/disarm is not kept');
  await page.evaluate(async () => { __sim.armed = true; await new Promise(r => setTimeout(r, 1800)); __sim.armed = false; await new Promise(r => setTimeout(r, 1800)); });
  check('short arm without moving discarded', await page.evaluate(() => _flIndex().length === 1 && !_fl.rec.size));

  console.log('▶ keeps the last N');
  const ids = [id1];
  for (let i = 0; i < 6; i++) ids.push(await fly({ secs: 25, out: 50, alt: 20 + i }));
  check('default keeps 5', await page.evaluate(() => _flIndex().length) === 5);
  check('oldest went first', await page.evaluate(id => !_flIndex().some(x => x.id === id) && !localStorage.getItem('gcs.flight.' + id), id1));
  await page.evaluate(id => flPin(id), ids[2]);
  await page.evaluate(() => flSetKeep(3));
  const kept = await page.evaluate(() => _flIndex().map(f => f.id));
  check('keep 3 + a starred older one', kept.length === 4 && kept.includes(ids[2]) && kept.includes(ids[6]), kept.join(','));

  console.log('▶ flight cut off by the app closing');
  await page.evaluate(() => { const idx = _flIndex(); idx[0].live = true; _flSetIndex(idx); });
  await page.reload();
  await sleep(500);
  f = await page.evaluate(() => _flIndex()[0]);
  check('recovered and marked cut short', f && !f.live && f.cut, JSON.stringify(f));

  console.log('▶ page');
  await page.evaluate(() => { __sim.mode = 5; window.onGCSReady('192.168.4.1', 14550, 14555, true); });
  await page.waitForFunction(() => tele && tele.fcSysId === 1); await sleep(300);
  await page.evaluate(() => { openMenu(); });
  check('Flights tile in the menu', await page.evaluate(() => [...document.querySelectorAll('#menu-tiles .m-tile .t')].some(e => e.textContent === 'Flights')));
  await page.evaluate(() => openPage('flights'));
  const pg = await page.evaluate(() => ({ items: document.querySelectorAll('#fl-list .fl-item').length, stars: document.querySelectorAll('#fl-list .fl-star.on').length, keep: document.querySelector('#fl-keep button.on').textContent, rec: document.getElementById('fl-rec').classList.contains('on'), cut: document.querySelectorAll('#fl-list .fl-cut').length }));
  check('list shows flights, star, keep setting, recording on', pg.items === 4 && pg.stars === 1 && pg.keep === '3' && pg.rec && pg.cut === 1, JSON.stringify(pg));

  console.log('▶ review');
  await page.evaluate(() => { localStorage.setItem('gcs.flightPrefs', JSON.stringify({ on: true, keep: 5 })); _fl.prefs.keep = 5; });
  const rid = await fly({ secs: 60, out: 300, alt: 80 });
  await page.evaluate(id => flReview(id), rid);
  await sleep(200);
  const rv = await page.evaluate(() => ({ cls: document.body.classList.contains('fl-reviewing'), page: !!document.querySelector('.page.open'), lines: _fl.rv.track ? _fl.rv.track.getLayers().length : 0,
    stats: document.getElementById('fl-rv-stats').textContent, bar: getComputedStyle(document.getElementById('fl-rv')).display }));
  check('review bar over the map, page closed', rv.cls && !rv.page && rv.bar === 'block', JSON.stringify(rv));
  check('track drawn in height colours', rv.lines >= 3, rv.lines);
  check('stats shown', /1:0\d/.test(rv.stats) && /80 m/.test(rv.stats) && /300 m/.test(rv.stats), rv.stats);
  const mid = await page.evaluate(() => { flSeek(0.5); const ll = _fl.rv.plane.getLatLng(); return { d: haversineDist(-26.65, 153.06, ll.lat, ll.lng), txt: document.getElementById('fl-rv-ev').textContent, time: document.getElementById('fl-rv-time').textContent }; });
  check('scrub to the middle: plane 300 m out at 80 m, RTL', Math.abs(mid.d - 300) < 5 && /80 m up/.test(mid.txt) && /RTL/.test(mid.txt), JSON.stringify(mid));
  const ev = await page.evaluate(() => { flSeek(30.5 / 60); return document.getElementById('fl-rv-ev').textContent; });
  check('warning shown at the moment it happened', /Low battery/.test(ev), ev);
  await page.evaluate(() => { flSeek(0); _fl.rv.speed = 64; flPlay(); });
  await sleep(500);
  const t = await page.evaluate(() => _fl.rv.t);
  check('play moves the plane', t > 0.2 && t < 0.9, t);
  await page.evaluate(() => flPlay());
  await page.evaluate(() => { window.Android.saveFile = (n, t) => { window.__saved = [n, t]; }; flExport('csv'); });
  let sv = await page.evaluate(() => window.__saved);
  check('CSV export: header + one row a second', sv && /\.csv$/.test(sv[0]) && sv[1].startsWith('time_s,lat,lon,alt_m') && sv[1].trim().split('\n').length >= 61, sv && sv[0]);
  await page.evaluate(() => flExport('kml'));
  sv = await page.evaluate(() => window.__saved);
  check('KML export: track line', sv && /\.kml$/.test(sv[0]) && /<LineString>/.test(sv[1]) && (sv[1].match(/153\.\d+,-26\.\d+,/g) || []).length >= 60);
  await page.evaluate(() => onFileResult(1, true, 'x.csv'));
  check('export toast says flight', /Flight exported/.test(await page.textContent('#toast')));
  await page.evaluate(() => flCloseReview());
  check('close removes the track', await page.evaluate(() => !document.body.classList.contains('fl-reviewing') && !_fl.rv));
  console.log('▶ detailed report');
  const xid = await fly({ secs: 90, out: 400, alt: 120, rich: true });
  await page.evaluate(() => openPage('flights'));
  await page.click(`#fl-list .fl-main[onclick*="${xid}"]`);
  await sleep(400);
  const rep = await page.evaluate(() => ({ open: document.getElementById('page-flight').classList.contains('open'), tiles: document.querySelectorAll('#fr-tiles .fr-tile').length,
    flags: [...document.querySelectorAll('#fr-flags .fr-flag')].map(e => e.textContent), charts: document.querySelectorAll('#fr-charts canvas').length,
    batt: document.getElementById('fr-batt').textContent, nav: document.getElementById('fr-nav').textContent, perf: document.getElementById('fr-perf').textContent,
    modes: document.getElementById('fr-modes').textContent, phases: document.getElementById('fr-phases').textContent, moments: document.querySelectorAll('#fr-moments .fr-li').length,
    events: document.querySelectorAll('#fr-events .fr-ev').length, map: !!document.querySelector('#fr-map .leaflet-pane') }));
  check('report opens from the list', rep.open && rep.tiles === 8, JSON.stringify(rep.tiles));
  check('flags the radio failsafe, GPS dip and steep bank', rep.flags.some(t => /Radio Failsafe/.test(t)) && rep.flags.some(t => /under 6 satellites/.test(t)) && rep.flags.some(t => /Banked to 65/.test(t)), rep.flags.join(' | '));
  check('all charts drawn (height … signal, telemetry radio, margin, battery used, sats + mode strip; packet loss when timed)', rep.charts === 15 || rep.charts === 16, rep.charts);
  check('battery: mAh, Wh, sag, pack resistance ≈ 30 mΩ', /mAh/.test(rep.batt) && /Wh/.test(rep.batt) && /Sag under load/.test(rep.batt) && /Pack resistance≈ (2\d|3\d) mΩ/.test(rep.batt), rep.batt);
  check('wind from the aircraft: from 270° 4 m/s', /from 270° · 4\.0 m\/s/.test(rep.nav), rep.nav);
  check('handling: hardest bank 65°, best climb +2.5', /Hardest bank65°/.test(rep.perf) && /Best climb\+2\.5/.test(rep.perf), rep.perf);
  check('phases and mode times', /Climb out/.test(rep.phases) && /Cruise/.test(rep.phases) && /FBWA/.test(rep.modes) && /RTL/.test(rep.modes), rep.phases + ' / ' + rep.modes);
  check('key moments and event log listed', rep.moments >= 8 && rep.events >= 4, rep.moments + ' / ' + rep.events);
  check('mini map drawn', rep.map);
  console.log('▶ signal strength');
  const sig = await page.evaluate(() => ({ nav: document.getElementById('fr-nav').textContent, flags: [...document.querySelectorAll('#fr-flags .fr-flag')].map(e => e.textContent).join(' | '),
    chart: [...document.querySelectorAll('#fr-charts .fr-ch b')].map(b => b.textContent).includes('Signal'), sd: getComputedStyle(document.getElementById('fr-sdwrap')).display,
    moment: document.getElementById('fr-moments').textContent, csv: (() => { let t; const o = Android.saveFile; Android.saveFile = (n, x) => { t = x; }; frExport('csv'); Android.saveFile = o; return t.split('\n').slice(0, 2); })() }));
  check('RC signal summary: lowest 16%, at furthest point', /RC signallowest 16% · avg \d+%/.test(sig.nav) && /RC signal at furthest point16% at 400 m/.test(sig.nav), sig.nav);
  check('signal loss per 100 m ≈ 20%', /Signal loss with distance20\.0% per 100 m/.test(sig.nav), sig.nav);
  check('telemetry RSSI ground / aircraft', /Telemetry RSSI · ground radio \(local\)lowest 80 · avg \d+ · best 197/.test(sig.nav) && /Telemetry RSSI · aircraft radio \(remote\)lowest 70 · avg \d+ · best 187/.test(sig.nav), sig.nav);
  check('noise ground / aircraft and margins', /Noise · ground radio \(local\)avg 5[89] · 57–60/.test(sig.nav) && /Noise · aircraft radio \(remote\)avg 6[34] · 62–65/.test(sig.nav) && /Margin over noise · groundlowest 2[0-3]/.test(sig.nav) && /Margin over noise · aircraftlowest [5-8]\b/.test(sig.nav), sig.nav);
  const tr = await page.evaluate(() => { const ch = [...document.querySelectorAll('#fr-charts .fr-chart')].find(c => /^Telemetry radio/.test(c.querySelector('b').textContent)); return ch ? ch.querySelector('.fr-ch').textContent + ' | ' + (ch.querySelector('.fr-note') || {}).textContent : null; });
  check('Telemetry radio chart: RSSI + noise both ends, with the local/remote explanation', tr && /RSSI ground.*RSSI aircraft.*noise ground.*noise aircraft/.test(tr) && /plugged into your phone/.test(tr), tr);
  // A radio like the one in the screenshot: remote noise always 0, local noise on another scale
  const odd = await page.evaluate(() => { const d = JSON.parse(JSON.stringify(_fr.d)); d.samples.forEach((x, i) => { x[21] = 35 + (i * 37) % 220; x[22] = 70 + i % 42; x[23] = 147; x[24] = 0; });
    const a = flAnalyze(d); return { rn: a.radioRN, ml: a.margL, fl: a.fadeL, fr: a.fadeR, odd: a.radioNoiseOdd }; });
  const fixed = await page.evaluate(() => { const d = JSON.parse(JSON.stringify(_fr.d)); d.samples.forEach(x => { x[23] = 60; }); const a = flAnalyze(d); return { fix: a.noiseFixL, fl: a.fadeL }; });
  check('noise stuck on one value all flight is not treated as a reading', fixed.fix === true && fixed.fl === undefined, JSON.stringify(fixed));
  check('radio that doesn’t report remote noise / uses another noise scale: no bogus margin', odd.rn === null && odd.fl === undefined && odd.fr === undefined && odd.odd === true, JSON.stringify(odd));
  check('flag: RC signal dropped', /RC signal dropped to 16% \(400 m out\)/.test(sig.flags), sig.flags);
  check('signal chart, scatter and moment', sig.chart && sig.sd === 'block' && /Weakest RC signal16%/.test(sig.moment), JSON.stringify([sig.chart, sig.sd]));
  check('CSV has signal columns', /rc_rssi_pct,radio_rssi,radio_remrssi,radio_noise,radio_remnoise$/.test(sig.csv[0]), sig.csv[0]);
  await page.click('#fr-mapmode button:has-text("Signal")'); await sleep(200);
  check('track can be coloured by signal', await page.evaluate(() => _fr.mapMode === 'sig' && /Signal/.test(document.getElementById('fr-maplegend').textContent) && _fr.layers.getLayers().some(l => l.options && l.options.color === '#f85149')));
  await page.screenshot({ path: '/home/claude/caltest/fr_signal_map.png' });
  await page.evaluate(() => document.getElementById('fr-sdwrap').scrollIntoView({ block: 'center' })); await sleep(200);
  await page.screenshot({ path: '/home/claude/caltest/fr_signal.png' });
  const parse = await page.evaluate(() => {
    const p65 = new Uint8Array(42); p65[40] = 16; p65[41] = 127; _rcRssiOn(tele, 65, p65); const a = tele.rcRssi;
    p65[41] = 255; _rcRssiOn(tele, 65, p65); const b = tele.rcRssi;
    const save = _lastSysId; _lastSysId = 51; handleMAV(109, new Uint8Array([1, 0, 2, 0, 150, 140, 90, 50, 55]), true); _lastSysId = save;
    return { a, b, radio: _radio.rssi, rsys: _radio.sysid, phantom: vehicles.has(51) };
  });
  check('RC_CHANNELS rssi 127 → 50%, 255 → unknown', parse.a === 50 && parse.b === null, JSON.stringify(parse));
  check('RADIO_STATUS read from the radio\'s own system ID without adding a vehicle', parse.radio === 150 && parse.rsys === 51 && !parse.phantom, JSON.stringify(parse));
  await page.evaluate(() => document.getElementById('fr-c0').scrollIntoView({ block: 'center' })); await sleep(200);
  const box = await page.locator('#fr-c0').boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + 20);
  await sleep(150);
  const cur = await page.evaluate(() => ({ t: _fr.cur, txt: document.getElementById('fr-cursor').textContent, v0: document.getElementById('fr-cv0').textContent, here: document.getElementById('fr-here').disabled }));
  check('hovering a chart reads values across all charts', Math.abs(cur.t - _secsHalf(cur)) < 3 && /m up/.test(cur.txt) && /m$/.test(cur.v0.trim()) && !cur.here, JSON.stringify(cur));
  await page.click('#fr-moments .fr-li >> text=Highest');
  check('tapping a moment moves the cursor there', await page.evaluate(() => Math.abs(_fr.cur - _fr.a.maxAltT) < 0.01));
  await page.screenshot({ path: '/home/claude/caltest/fr_top.png' });
  await page.evaluate(() => document.querySelector('#fr-charts').closest('.card').scrollIntoView());
  await sleep(200);
  await page.screenshot({ path: '/home/claude/caltest/fr_charts.png' });
  await page.setViewportSize({ width: 412, height: 860 }); await sleep(400);
  await page.evaluate(() => document.querySelector('#page-flight .pg-body').scrollTo(0, 0)); await sleep(200);
  await page.screenshot({ path: '/home/claude/caltest/fr_phone.png' });
  await page.setViewportSize({ width: 844, height: 390 }); await sleep(300);
  await page.click('#fr-here');
  await sleep(300);
  check('replay from here opens the map review at that moment', await page.evaluate(() => document.body.classList.contains('fl-reviewing') && Math.abs(_fl.rv.t * _fl.rv.sum.dur - _fr.a.maxAltT) < 1.5));
  await page.evaluate(() => flCloseReview());
  await page.evaluate(id => { openPage('flights'); flDelete(id); }, rid);
  await sleep(100);
  await page.click('#ask-ok');
  check('delete (with in-app confirm)', await page.evaluate(id => !_flIndex().some(x => x.id === id) && !localStorage.getItem('gcs.flight.' + id), rid));
  await page.screenshot({ path: '/home/claude/caltest/fl_page.png' });
  const rid2 = await page.evaluate(() => _flIndex()[0].id);
  await page.evaluate(id => { flReview(id); flSeek(0.42); }, rid2);
  await sleep(300);
  await page.screenshot({ path: '/home/claude/caltest/fl_review.png' });
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass}/${total} passed`);
  await b.close();
  process.exit(pass === total ? 0 : 1);
})();
