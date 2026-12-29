// ── Weather (PC): is it good to fly, and when ────────────────────────────────
// Forecast from Open-Meteo.com (CC BY 4.0, free for non-commercial use, no key). Judged against the wind you're happy
// to fly in. The last forecast is kept, so it's still there at the field with no internet.
{
  const VARS = 'temperature_2m,precipitation,precipitation_probability,weather_code,visibility,wind_speed_10m,wind_speed_80m,wind_speed_120m,wind_speed_180m,wind_direction_10m,wind_direction_80m,wind_direction_120m,wind_direction_180m,wind_gusts_10m';
  const PL = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250], AIR = 'dew_point_2m,surface_pressure,cape,' + PL.map(p => ['temperature_', 'dew_point_', 'geopotential_height_', 'wind_speed_', 'wind_direction_'].map(v => v + p + 'hPa').join()).join();
  const LV = [10, 80, 120, 180], KEY = 'pc.wx', HALF = 30 * 60e3;
  const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  let fc = get(KEY, null), busy = false, err = '', tried = 0, day = 0, pick = null, shown = '', top = 4000, un = get('pc.wx.un', 'm'), ft = un === 'ft';
  const lim = Object.assign({ h: 120, wind: 0, gust: 0 }, get('pc.wx.lim', {}));
  const save = () => { try { localStorage.setItem('pc.wx.lim', JSON.stringify(lim)); } catch {} };

  // Where: the aircraft, or the middle of the map
  const spot = () => { if (tele.lat != null && Math.abs(tele.lat) + Math.abs(tele.lon) > 0.01) return { lat: tele.lat, lon: tele.lon, at: 'where the aircraft is' }; const c = map.getCenter(); return { lat: c.lat, lon: L.Util.wrapNum(c.lng, [-180, 180], true), at: 'the middle of the map' }; };
  const far = () => { const s = spot(); return !fc || haversineDist(s.lat, s.lon, fc.lat, fc.lon) > 10000; };
  const unset = () => { const s = spot(); return map.getZoom() < 5 && s.at !== 'where the aircraft is'; };          // the whole world on the map: nowhere yet

  async function load(force) {
    if (busy || !force && (unset() || !far() && Date.now() - fc.got < HALF && (fc.s || _openPage !== 'weather') || Date.now() - tried < 60e3)) return; if (unset()) return; busy = true; tried = Date.now(); render();
    const s = spot(), la = s.lat.toFixed(2), lo = s.lon.toFixed(2), stop = new AbortController(), t = setTimeout(() => stop.abort(), 15000);
    try {
      const ask = (v, more) => fetch('https://api.open-meteo.com/v1/forecast?latitude=' + la + '&longitude=' + lo + '&hourly=' + v + more + '&wind_speed_unit=kmh&timeformat=unixtime&timezone=auto&forecast_days=3', { signal: stop.signal });
      const [r, air] = await Promise.all([ask(VARS, '&daily=sunrise,sunset'), ask(AIR, '').then(x => x.ok ? x.json() : null).catch(() => null)]);        // the diagram is an extra: the forecast shows without it
      if (!r.ok) throw new Error(r.status === 429 ? 'The forecast service is busy' : 'The forecast service answered ' + r.status);
      const j = await r.json(); if (!j.hourly || !Array.isArray(j.hourly.time) || !j.hourly.time.length) throw new Error('The forecast came back empty');
      const same = air && air.hourly && air.hourly.time && air.hourly.time[0] === j.hourly.time[0]; if (same) delete air.hourly.time;
      fc = { s: same ? air.hourly : null, el: same ? num(air.elevation) || 0 : 0, lat: +la, lon: +lo, at: s.at, got: Date.now(), off: j.utc_offset_seconds || 0, h: j.hourly, sun: (j.daily.sunrise || []).map((x, i) => [x, j.daily.sunset[i]]) }; err = ''; try { localStorage.setItem(KEY, JSON.stringify(fc)); } catch {}
    } catch (e) { err = e.name === 'AbortError' || /fetch|network/i.test(e.message) ? 'No internet' : e.message; } finally { clearTimeout(t); busy = false; shown = ''; render(); }
  }

  // Limits: yours, or a share of the cruise speed
  const cruise = () => { const e = n => { const x = _param.store.get(n); return x ? x.value : 0; }, ms = e('AIRSPEED_CRUISE') || e('TRIM_ARSPD_CM') / 100; return _kind() === 'plane' && ms > 4 ? ms * 3.6 : 0; };
  const r5 = (x, a, b) => Math.max(a, Math.min(b, Math.round(x / 5) * 5));
  const limits = () => { const c = cruise(); return { wind: lim.wind || (c ? r5(c * .5, 15, 60) : 30), gust: lim.gust || (c ? r5(c * .6, 20, 70) : 35), c, mine: !!(lim.wind || lim.gust) }; };

  // Wind at a height, between the forecast's levels
  const num = x => typeof x === 'number' && isFinite(x) ? x : null;
  function wind(i, m) {
    const p = LV.map(l => [l, num((fc.h['wind_speed_' + l + 'm'] || [])[i]), num((fc.h['wind_direction_' + l + 'm'] || [])[i])]).filter(x => x[1] != null && x[2] != null); if (!p.length) return null;
    let a = p[0], b = p[p.length - 1]; if (m <= a[0]) b = a; else if (m >= b[0]) a = b; else for (let k = 1; k < p.length; k++) if (p[k][0] >= m) { a = p[k - 1]; b = p[k]; break; }
    const f = a === b ? 0 : (m - a[0]) / (b[0] - a[0]), d = ((b[2] - a[2] + 540) % 360) - 180; return { v: a[1] + (b[1] - a[1]) * f, d: (a[2] + d * f + 360) % 360, at: a === b ? a[0] : m };
  }
  // 0 good, 1 careful, 2 no, 3 dark
  function judge(i) {
    const h = fc.h, L = limits(), w = wind(i, lim.h), g = num((h.wind_gusts_10m || [])[i]), r = num((h.precipitation || [])[i]) || 0, p = num((h.precipitation_probability || [])[i]) || 0, c = num((h.weather_code || [])[i]) || 0, vis = num((h.visibility || [])[i]), t = h.time[i], why = []; let s = 0;
    const say = (n, x) => { if (n > s) s = n; why.push([n, x]); };
    if (!w) say(1, 'No wind forecast'); else if (w.v > L.wind) say(2, `Wind ${Math.round(w.v)} km/h at ${lim.h} m`); else if (w.v > L.wind * .75) say(1, `Wind ${Math.round(w.v)} km/h at ${lim.h} m, close to your limit`);
    if (g != null) if (g > L.gust) say(2, `Gusts ${Math.round(g)} km/h near the ground`); else if (g > L.gust * .75) say(1, `Gusts ${Math.round(g)} km/h near the ground, close to your limit`);
    if (c >= 95) say(2, 'Thunderstorms'); else if (r >= .5 || c >= 61 && c <= 86 && r > .1) say(2, `Rain, ${r.toFixed(1)} mm`); else if (p >= 40 || r >= .1) say(1, `${Math.round(p)}% chance of rain`);
    if (vis != null && vis < 1500 || c === 45 || c === 48) say(2, 'Fog'); else if (vis != null && vis < 5000) say(1, `You can only see ${(vis / 1000).toFixed(1)} km`);
    const dark = !fc.sun.some(([a, b]) => t + 1800 >= a && t + 1800 <= b);
    return { s, dark, why: why.sort((a, b) => b[0] - a[0]).map(x => x[1]), w, g, r, p, t: num((h.temperature_2m || [])[i]) };
  }
  const local = t => new Date((t + fc.off) * 1000), hr = t => { const h = local(t).getUTCHours(); return (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); }, hm = t => { const d = local(t), h = d.getUTCHours(); return (h % 12 || 12) + ':' + String(d.getUTCMinutes()).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
  const dayOf = t => Math.floor((t + fc.off) / 86400), nowI = () => fc.h.time.findIndex(t => Date.now() / 1000 < t + 3600), stale = () => nowI() < 0;
  const dayN = (d, up) => { const k = d - dayOf(Date.now() / 1000), n = k === 0 ? 'today' : k === 1 ? 'tomorrow' : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][(d + 4) % 7]; return up ? n[0].toUpperCase() + n.slice(1) : n; };
  // The next good daylight stretch of 2 hours or more, otherwise the next good hour
  function best() { const n = fc.h.time.length, runs = []; for (let i = Math.max(0, nowI()); i < n; i++) { let j = i; while (j < n && dayOf(fc.h.time[j]) === dayOf(fc.h.time[i]) && (x => !x.s && !x.dark)(judge(j))) j++; if (j > i) { runs.push([i, j]); i = j; } } return runs.find(r => r[1] - r[0] >= 2) || runs[0] || null; }

  // ── Aerological diagram (skew-T): temperature and dew point by height ──
  const moist = (t, p, dp) => { const k = t + 273.15, w = .622 * 6.112 * Math.exp(17.67 * t / (t + 243.5)) / p, r = w / (1 - w / .622); return t + dp / p * (287 * k + 2.5e6 * r) / (1005 + 2.5e6 ** 2 * r * .622 / (287 * k * k)); };      // one small step along a saturated parcel's path
  const dryT = (t, p, q) => (t + 273.15) * (q / p) ** .2857 - 273.15;
  function sound(i) {                                        // [{ p, z above ground, t, d, v, dir }], ground first
    const s = fc.s, at = k => num((s[k] || [])[i]), ps = at('surface_pressure'), t0 = num((fc.h.temperature_2m || [])[i]), d0 = at('dew_point_2m'); if (ps == null || t0 == null || d0 == null) return null;
    const g = wind(i, 10), a = [{ p: ps, z: 2, t: t0, d: Math.min(t0, d0), v: g && g.v, dir: g && g.d }];
    for (const p of PL) { const z = at('geopotential_height_' + p + 'hPa'), t = at('temperature_' + p + 'hPa'), d = at('dew_point_' + p + 'hPa'); if (p > ps - 4 || z == null || t == null || d == null || z - fc.el < 30) continue; a.push({ p, z: z - fc.el, t, d: Math.min(t, d), v: at('wind_speed_' + p + 'hPa'), dir: at('wind_direction_' + p + 'hPa') }); }
    return a.length > 3 ? a : null;
  }
  const mix = (a, b, f) => a + (b - a) * f, r50 = z => ft ? (Math.round(z * 3.28084 / 100) * 100).toLocaleString('en-AU') + ' ft' : (Math.round(z / 50) * 50).toLocaleString('en-AU') + ' m';
  const atP = (a, p) => { for (let k = 1; k < a.length; k++) if (a[k].p <= p) { const f = Math.log(a[k - 1].p / p) / Math.log(a[k - 1].p / a[k].p); return { p, z: mix(a[k - 1].z, a[k].z, f), t: mix(a[k - 1].t, a[k].t, f), d: mix(a[k - 1].d, a[k].d, f) }; } return a[a.length - 1]; };
  function parcel(a) {                                       // air from the ground, lifted: dry to the cloud base, then saturated
    const o = [], e0 = a[0].d, w0 = 6.112 * Math.exp(17.67 * e0 / (e0 + 243.5)) / a[0].p; let t = a[0].t, wet = false, base = null, p = a[0].p; const end = a[a.length - 1].p;
    while (p > end) { o.push({ p, t }); const q = Math.max(end, p - 5); if (!wet) { const n = dryT(a[0].t, a[0].p, q); if (6.112 * Math.exp(17.67 * n / (n + 243.5)) / q <= w0) { wet = true; base = q; } t = n; } else t = moist(t, p, q - p); p = q; } o.push({ p, t }); return { o, base };
  }
  function airSay(a, i) {
    const P = parcel(a), out = [], cb = P.base ? atP(a, P.base).z : null; let th = 0, fr = null; const inv = [];
    for (const x of P.o) { const e = atP(a, x.p); if (P.base && x.p < P.base || x.t < e.t - .05 && e.z > 15) break; th = e.z; }
    for (let k = 1; k < a.length; k++) { const u = a[k - 1], w = a[k]; if (fr == null && u.t > 0 && w.t <= 0) fr = mix(u.z, w.z, u.t / (u.t - w.t)); if (w.t > u.t + .3 && u.z < 3000) { const l = inv[inv.length - 1]; if (l && l[1] === u.z) { l[1] = w.z; l[2] += w.t - u.t; } else inv.push([u.z, w.z, w.t - u.t]); } }
    out.push(['Cloud base', cb != null && cb < 6000 ? 'about ' + r50(Math.max(50, cb)) : 'no low cloud from here', cb != null && cb < 300 ? 'Low. Expect mist or very low cloud.' : 'If cumulus clouds form, this is roughly where they start.']);
    out.push(['Rising air', th > 200 ? 'up to about ' + r50(th) : 'very little', th > 200 ? 'The air mixes this high, so expect thermals and bumps below it.' : 'The air near the ground is stable, so it should be smooth.']);
    if (inv.length) { const v = inv[0]; out.push(['Inversion', v[0] < 40 ? `from the ground to ${r50(v[1])}` : `${r50(v[0])} to ${r50(v[1])}`, `${v[2].toFixed(0) === '0' ? 'Slightly' : v[2].toFixed(0) + '°'} warmer at the top. It holds haze down, and the wind can be quite different just above it.`]); }
    const cp = num((fc.s.cape || [])[i]); if (cp != null) out.push(['Storm energy (CAPE)', cp < 1 ? 'none, stable' : cp < 1000 ? 'marginally unstable' : cp < 2500 ? 'moderately unstable' : cp < 3500 ? 'very unstable' : 'extremely unstable', cp >= 1000 ? 'Storms can build quickly. Watch the sky and the rain chance.' : '']);
    out.push(['Freezing level', a[0].t <= 0 ? 'at the ground' : fr != null ? 'about ' + r50(fr) : 'above ' + r50(a[a.length - 1].z), '']); return { out, P, cb, cape: num((fc.s.cape || [])[i]) };
  }
  const hU = z => Math.round(ft ? z * 3.28084 : z).toLocaleString('en-AU'), uU = () => ft ? 'ft' : 'm';
  // Wind barb: the dot is the place, the staff points to where the wind comes from. Half barb 5 knots, full barb 10, flag 50.
  function barb(x, y, dir, kmh) {
    let k = Math.round(kmh / 1.852 / 5) * 5, d = '', f = '', at = -34; if (k < 5) return `<g transform="translate(${x} ${y})"><circle r="6.5" class="b0"/><circle r="2.5" class="b1"/></g>`;
    for (; k >= 50; k -= 50, at += 9) f += `M0 ${at}L13 ${at + 1}L0 ${at + 7}Z`; for (; k >= 10; k -= 10, at += 6) d += `M0 ${at}L13 ${at - 6}`; if (k) { if (at === -34) at += 6; d += `M0 ${at}L7 ${at - 3.2}`; }
    return `<g transform="translate(${x} ${y}) rotate(${Math.round(dir)})"><path d="M0 0V-34${d}" class="bb"/>${f ? `<path d="${f}" class="bf"/>` : ''}<circle r="3.5" class="b1"/></g>`;
  }
  // The strip on the left: how fast the temperature changes with height, in degrees a 100 m. Air that cools faster than
  // about 1° a 100 m turns over by itself; air that gets warmer with height (an inversion) holds everything below it.
  const GRAD = [[-3, '#ff0f6b'], [-2.5, '#f71f3f'], [-2, '#ff4a1c'], [-1.5, '#ff7a0d'], [-1, '#ffa51f'], [-.8, '#f7e948'], [-.6, '#c0ef4d'], [-.4, '#6dbf35'], [-.2, '#1fa63f'], [0, '#1fae8c'], [.2, '#25d3d6'], [.4, '#27c0ec'], [.6, '#2aa9f5'], [.8, '#2a8ff5'], [99, '#2f74f0']];
  const grad = (u, q) => (q.t - u.t) / Math.max(1, q.z - u.z) * 100, gcol = x => GRAD.find(c => x <= c[0] + 1e-9)[1], gword = x => x < -1.05 ? 'unstable' : x < -.6 ? 'lively' : x <= 0 ? 'stable' : 'inversion, very stable';
  const SK = { w: 820, h: 640, l: 104, r: 78, t: 16, b: 38 }, VIEW = { 2000: [40, 12, 5, 500], 4000: [55, 20, 10, 1000], 10000: [80, 52, 10, 2000] };
  function skew(a, P) {
    const { w, h, l, r, t, b } = SK, W = w - l - r, H = h - t - b, pt = Math.max(250, atZ(a, top)), p0 = a[0].p, [span, sl, step, zs] = VIEW[top], T0 = Math.floor((a[0].t - span * .7) / 5) * 5;
    const Y = p => t + H * Math.log(p / pt) / Math.log(p0 / pt), X = (c, p) => l + W * (c - T0 + sl * (1 - (Y(p) - t) / H)) / span, F = n => n.toFixed(1); let g = '', lab = '', ax = '';
    for (let c = Math.ceil((T0 - sl) / step) * step; c <= T0 + span; c += step) { g += `<path d="M${F(X(c, p0))} ${h - b}L${F(X(c, pt))} ${t}" class="iso${c === 0 ? ' z' : ''}"/>`; const x = X(c, p0); if (x >= l - 1 && x <= l + W - 14) lab += `<text x="${x.toFixed(0)}" y="${h - b + 24}" text-anchor="middle">${c}</text>`; }
    if (un === 'hPa') for (let p = 1000; p >= pt - .5; p -= top === 2000 ? 50 : 100) { if (p > p0 - 6) continue; const y = F(Y(p)); ax += `<path d="M${l} ${y}H${l + W}" class="lev"/><text x="${l - 34}" y="${+y + 4}" text-anchor="end">${p}</text>`; }
    else for (let z = zs; z <= top; z += zs) { const p = atZ(a, z); if (p < pt - .5) break; const y = F(Y(p)); ax += `<path d="M${l} ${y}H${l + W}" class="lev"/><text x="${l - 34}" y="${+y + 4}" text-anchor="end">${hU(z)}</text>`; }
    ax += `<text x="${l - 34}" y="${h - b + 4}" text-anchor="end">${un === 'hPa' ? Math.round(p0) : '0 ' + uU()}</text><text x="${l + W}" y="${h - b + 24}" text-anchor="middle">°C</text>`;
    const seen = a.filter(q => q.p >= pt), last = atP(a, pt), pts = seen[seen.length - 1].p > pt + 1 ? [...seen, last] : seen, path = k => pts.map((q, n) => (n ? 'L' : 'M') + F(X(q[k], q.p)) + ' ' + F(Y(q.p))).join('');
    const par = P.o.filter(q => q.p >= pt).map((q, n) => (n ? 'L' : 'M') + F(X(q.t, q.p)) + ' ' + F(Y(q.p))).join(''), pAt = p => { const k = P.o.findIndex(q => q.p <= p); return k < 1 ? P.o[0].t : mix(P.o[k - 1].t, P.o[k].t, (P.o[k - 1].p - p) / (P.o[k - 1].p - P.o[k].p || 1)); };
    const dots = f => seen.map(q => `<circle cx="${F(X(f(q), q.p))}" cy="${F(Y(q.p))}" r="4.5"/>`).join('');
    const strip = pts.slice(1).map((q, n) => { const u = pts[n]; return `<rect x="${l - 20}" y="${F(Y(q.p))}" width="14" height="${F(Y(u.p) - Y(q.p) - 1)}" fill="${gcol(grad(u, q))}"><title>${grad(u, q).toFixed(2)}° per 100 m: ${gword(grad(u, q))}</title></rect>`; }).join('');
    let ly = 1e9; const wd = seen.map(q => { const y = Math.min(h - b - 2, Math.max(t + 20, Y(q.p))); if (q.v == null || q.dir == null || ly - y < 46) return ''; ly = y; return barb(l + W + 44, F(y), q.dir, q.v); }).join('');
    const cb = P.base && P.base >= pt ? `<path d="M${l} ${F(Y(P.base))}H${l + W}" class="cb"/><text x="${l + 8}" y="${F(Y(P.base) - 7)}" class="cbt">LCL, cloud base</text>` : '';
    skew.geo = { Y, X, pt, p0, a, pAt };
    return `<svg id="wx-sk" viewBox="0 0 ${w} ${h}" role="img" aria-label="Aerological diagram: temperature, dew point and rising air by height"><defs><clipPath id="skc"><rect x="${l}" y="${t}" width="${W}" height="${H + 1}"/></clipPath></defs>${ax}<path d="M${l} ${t}V${h - b}H${l + W}V${t}" class="fr"/>${strip}<g clip-path="url(#skc)">${g}${cb}<path d="${path('d')}" class="ln d"/><path d="${path('t')}" class="ln t"/><path d="${par}" class="ln p"/></g>${lab}<g class="d">${dots(q => q.d)}</g><g class="t">${dots(q => q.t)}</g><g class="p">${dots(q => pAt(q.p))}</g>${wd}<g id="wx-ch" style="display:none"><path class="ch"/><circle r="6" class="t"/><circle r="6" class="d"/><circle r="6" class="p"/></g><rect x="${l}" y="${t}" width="${W}" height="${H}" fill="transparent" id="wx-hit"/></svg>`;
  }
  const atZ = (a, z) => { if (z <= a[0].z) return a[0].p; for (let k = 1; k < a.length; k++) if (a[k].z >= z) return a[k - 1].p * (a[k].p / a[k - 1].p) ** ((z - a[k - 1].z) / (a[k].z - a[k - 1].z)); return a[a.length - 1].p; };
  function airHtml(i, when) {
    const a = fc.s && sound(i); if (!a) return `<section class="wx-a"><h2>Aerological diagram</h2><p>${fc.s ? 'There’s no upper air forecast for this hour.' : busy ? 'Getting the upper air forecast…' : 'The upper air forecast isn’t here yet.'}</p></section>`; const s = airSay(a, i);
    return `<section class="wx-a"><div class="wx-ah"><h2>Aerological diagram, ${when}</h2><div class="wx-d">${[[2000, '2 km'], [4000, '4 km'], [10000, '10 km']].map(([z, n]) => `<button class="${top === z ? 'on' : ''}" aria-pressed="${top === z}" onclick="wxTop(${z})">${n}</button>`).join('')}<i class="wx-sp"></i>${[['m', 'm'], ['ft', 'ft'], ['hPa', 'mbar']].map(([k, n]) => `<button class="${un === k ? 'on' : ''}" aria-pressed="${un === k}" onclick="wxUn('${k}')">${n}</button>`).join('')}</div></div>
      <div class="wx-ab"><div><div class="wx-lg"><span><i class="t"></i>Temperature</span><span><i class="d"></i>Dew point</span><span><i class="p"></i>Rising air</span></div>${skew(a, s.P)}<div id="wx-ro">Point at the diagram to read a height</div><div class="wx-gr"><b>Temperature gradient<small>°C per 100 m</small></b><div><div class="g">${GRAD.map((c, k) => `<i style="background:${c[1]}"></i>`).join('')}</div><div class="n">${['-3', '-2.5', '-2', '-1.5', '-1', '-0.8', '-0.6', '-0.4', '-0.2', '0', '0.2', '0.4', '0.6', '0.8'].map(x => `<span>${x}</span>`).join('')}</div><div class="w"><span>← Unstable</span><span>Stable →</span></div></div></div><div class="wx-cl"><span>CAPE <b>${s.cape != null ? Math.round(s.cape) + ' J/kg' : '—'}</b></span><span>LCL <b>${s.cb != null ? hU(s.cb) + ' ' + uU() : '—'}</b></span></div></div>
      <div class="wx-as">${s.out.map(([n, v, x]) => `<div><span>${n}</span><b>${v}</b>${x ? `<small>${x}</small>` : ''}</div>`).join('')}<p>Where the two lines are close the air is damp, and cloud or fog is likely. Worked out from the forecast, so treat the heights as rough.</p>
      <details><summary>Show the numbers</summary><table><tr><th>Height</th><th>mbar</th><th>Temp</th><th>Dew pt</th><th>Wind</th></tr>${a.map(q => `<tr><td>${hU(q.z)} ${uU()}</td><td>${Math.round(q.p)}</td><td>${q.t.toFixed(1)}°</td><td>${q.d.toFixed(1)}°</td><td>${q.v != null ? Math.round(q.v) + ' ' + faCompass(q.dir) : '—'}</td></tr>`).join('')}</table></details></div></div><div class="wx-hs">${[0, 1, 2].map(k => { const T = fc.h.time, dd = dayOf(T[Math.max(0, nowI())]) + k, l = T.map((t, n) => n).filter(n => dayOf(T[n]) === dd && local(T[n]).getUTCHours() % 3 === 1); return l.length ? `<div><p>${dayN(dd, true)}</p>${l.map(n => `<button class="${n === i ? 'on' : ''}" aria-label="${dayN(dd, true)} ${hr(T[n])}" onclick="wxPick(${n},${k})">${String(local(T[n]).getUTCHours()).padStart(2, '0')}</button>`).join('')}</div>` : ''; }).join('')}</div></section>`;
  }
  window.wxPick = (n, k) => { pick = n; day = k; render(); }; window.wxUn = k => { un = k; ft = k === 'ft'; try { localStorage.setItem('pc.wx.un', JSON.stringify(k)); } catch {} shown = ''; render(); };
  window.wxTop = z => { top = z; shown = ''; render(); };
  function airHover(e) {
    const hit = e.target.closest && e.target.closest('#wx-hit'), c = $id('wx-ch'), ro = $id('wx-ro'); if (!c) return; if (!hit) { if (c.style.display !== 'none') { c.style.display = 'none'; ro.textContent = 'Point at the diagram to read a height'; } return; }
    const G = skew.geo, bx = $id('wx-sk').getBoundingClientRect(), y = Math.max(SK.t, Math.min(SK.h - SK.b, (e.clientY - bx.top) * SK.h / bx.height)), p = Math.min(G.p0, Math.max(G.pt, G.pt * (G.p0 / G.pt) ** ((y - SK.t) / (SK.h - SK.t - SK.b)))), q = p >= G.p0 ? G.a[0] : atP(G.a, p), k = G.a.findIndex(x => x.p <= p), u = G.a[Math.max(0, k - 1)], w = G.a[k < 0 ? G.a.length - 1 : k], near = Math.abs(u.p - p) < Math.abs(w.p - p) ? u : w;
    c.style.display = ''; c.children[0].setAttribute('d', `M${SK.l} ${y}H${SK.w - SK.r}`); [[q.t, 1], [q.d, 2], [G.pAt(p), 3]].forEach(([v, m]) => { c.children[m].setAttribute('cx', G.X(v, p)); c.children[m].setAttribute('cy', y); });
    ro.innerHTML = `<b>${hU(q.z)} ${uU()}</b> · ${q.t.toFixed(0)}° · dew point ${q.d.toFixed(0)}°${near.v != null ? ` · wind about ${Math.round(near.v)} km/h (${Math.round(near.v / 1.852)} kt) from ${faCompass(near.dir)}` : ''}${k > 0 ? ` · ${grad(G.a[k - 1], G.a[k]).toFixed(1)}° per 100 m` : ''} · ${Math.round(p)} mbar`;
  }

  const WORD = ['Good to fly', 'Take care', 'Not a good time to fly'], CLS = ['good', 'warn', 'bad'];
  const arrow = d => `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" style="transform:rotate(${Math.round(d + 180)}deg)"><path d="M8 2 V14 M8 2 L4 7 M8 2 L12 7" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const age = () => { const m = Math.round((Date.now() - fc.got) / 60000); return m < 2 ? 'just now' : m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };

  // The top bar
  window.wxStat = () => { if (!fc || stale() || far()) return `<button onclick="openPage('weather')" title="Weather">` + _tx('Weather', '', '›') + '</button>'; const j = judge(nowI()); return `<button onclick="openPage('weather')" title="${_esc(WORD[j.s])}">` + _tx('Wind', CLS[j.s], j.w ? Math.round(j.w.v) + ' km/h' : '—') + '</button>'; };

  function render() {
    if (_openPage !== 'weather') return; const e = $id('wx'); let h = '';
    const foot = `<div class="wx-f">A forecast, not a measurement: check the sky and the airspace before you fly. Weather data by Open-Meteo.com</div>`;
    if (!fc || stale() || far() && !busy && !err) {
      h = `<div class="wx-0"><b>${busy ? 'Getting the forecast…' : unset() ? 'Where are you flying?' : err ? 'No forecast' : 'Weather'}</b><span>${busy ? '' : unset() ? 'Move the map to your flying spot, or connect the aircraft, then come back here.' : err ? _esc(err) + '. It will try again by itself.' : ''}</span>${busy || unset() ? '' : '<button class="pc-btn" onclick="wxLoad()">Try again</button>'}</div>` + foot;
    } else {
      const n = Math.max(0, nowI()), i = pick == null || pick < n - 24 || pick >= fc.h.time.length ? n : pick, j = judge(i), L = limits(), d0 = dayOf(fc.h.time[n]), d = d0 + day, b = best(), T = fc.h.time, sun = fc.sun.find(s => dayOf(s[0]) === d);
      const when = i === n ? 'Now' : dayN(dayOf(T[i]), true) + ' ' + hr(T[i]), sel = j.w && L.c ? [Math.round(L.c - j.w.v), Math.round(L.c + j.w.v)] : null;
      const bt = b ? (b[0] === n ? 'Good until ' + hr(T[b[1] - 1] + 3600) : `${dayN(dayOf(T[b[0]]), true)}, ${hr(T[b[0]])} to ${hr(T[b[1] - 1] + 3600)}`) : 'Nothing inside your limits in the next 3 days';
      const cols = T.map((t, k) => k).filter(k => dayOf(T[k]) === d);
      const row = (name, f, u) => `<tr><th scope="row">${name}${u ? `<small>${u}</small>` : ''}</th>${cols.map(k => { const x = judge(k); return `<td data-k="${k}" class="${k === i ? 'sel ' : ''}${k < n ? 'past ' : ''}${x.dark ? 'dark' : ''}">${f(x, k)}</td>`; }).join('')}</tr>`;
      h = `<div class="wx-h"><div><p>${when}</p><h1 class="${CLS[j.s]}">${WORD[j.s]}${j.dark ? '<em>It’s dark</em>' : ''}</h1><span>${j.why.length ? j.why.slice(0, 3).map(_esc).join(' · ') : 'Wind, gusts and rain are all inside your limits'}</span></div><div class="wx-b"><p>Next good time</p><b>${bt}</b></div></div>
      <div class="wx-d">${[0, 1, 2].filter(k => T.some(t => dayOf(t) === d0 + k)).map(k => `<button class="${k === day ? 'on' : ''}" aria-pressed="${k === day}" onclick="wxDay(${k})">${dayN(d0 + k, true)}</button>`).join('')}<span>${sun ? 'Light from ' + hm(sun[0]) + ' to ' + hm(sun[1]) : ''}</span></div>
      <div class="wx-t"><table>${`<tr class="hd"><th></th>${cols.map(k => `<td data-k="${k}" class="${k === i ? 'sel' : ''}${k < n ? ' past' : ''}">${hr(T[k]).replace(' ', '<br>')}</td>`).join('')}</tr>`}
      ${row('To fly', x => `<i class="dot ${CLS[x.s]}" title="${WORD[x.s]}">${['✓', '!', '✕'][x.s]}</i>`)}${row('Wind', x => x.w ? `${Math.round(x.w.v)}${arrow(x.w.d)}` : '—', `km/h at ${lim.h} m`)}${row('Gusts', x => x.g != null ? Math.round(x.g) : '—', 'km/h near the ground')}${row('Rain', x => Math.round(x.p) + '%' + (x.r >= .1 ? `<small>${x.r.toFixed(1)} mm</small>` : ''))}${row('Temp', x => x.t != null ? Math.round(x.t) + '°' : '—')}</table></div>
      <div class="wx-c"><section><h2>Wind by height, ${i === n ? 'now' : when.toLowerCase().replace(/^(\w+day)/, m => m[0].toUpperCase() + m.slice(1))}</h2>${LV.slice().reverse().map(l => { const w = wind(i, l); return w && w.at === l ? `<div class="wx-l"><span>${l} m</span><i><u style="width:${Math.min(100, w.v / Math.max(60, L.wind * 1.3) * 100).toFixed(0)}%"></u></i><b>${Math.round(w.v)} km/h</b><em>from ${faCompass(w.d)}</em></div>` : ''; }).join('')}${sel ? `<p>At your ${Math.round(L.c)} km/h cruise and ${lim.h} m, that’s <b>${Math.max(0, sel[0])}</b> km/h over the ground into the wind and <b>${sel[1]}</b> with it.</p>` : ''}</section>
      <section><h2>Your limits</h2><label>Flying height<select onchange="wxLim('h',this.value)">${[30, 60, 80, 100, 120, 150].map(x => `<option value="${x}"${x === lim.h ? ' selected' : ''}>${x} m</option>`).join('')}</select></label><label>Most wind up there<span><input type="number" min="5" max="120" value="${L.wind}" onchange="wxLim('wind',this.value)"> km/h</span></label><label>Most gusts near the ground<span><input type="number" min="5" max="140" value="${L.gust}" onchange="wxLim('gust',this.value)"> km/h</span></label><p>${L.mine ? '<button class="pc-link" onclick="wxLim(\'reset\')">Go back to the suggested limits</button>' : L.c ? 'Suggested from your cruise speed: half of it for wind, 60% for gusts.' : 'General limits for a small aircraft. Connect it and they’ll be worked out from its cruise speed.'}</p></section></div>${airHtml(i, i === n ? 'now' : when.toLowerCase().replace(/^(\w+day)/, m => m[0].toUpperCase() + m.slice(1)))}
      <div class="wx-f">Forecast for ${fc.at}, from ${age()}${busy ? ', updating…' : err ? '. ' + _esc(err) + ', so this may be out of date' : ''} · <button class="pc-link" onclick="wxLoad()">Update</button></div>` + foot;
    }
    if (shown === h) return; const a = document.activeElement; if (e.contains(a) && /^(INPUT|SELECT)$/.test(a.tagName) && shown && fc) return; shown = h; const op = e.querySelector('details[open]'); e.innerHTML = h; if (op && e.querySelector('details')) e.querySelector('details').open = true;
  }
  window.wxLoad = () => { tried = 0; load(true); };
  window.wxDay = k => { day = k; pick = null; if (k) { const d = dayOf(fc.h.time[Math.max(0, nowI())]) + k, l = fc.h.time.map((t, i) => i).filter(i => dayOf(fc.h.time[i]) === d), g = l.find(i => { const x = judge(i); return !x.dark && !x.s; }); pick = g != null ? g : l.find(i => !judge(i).dark) ?? l[0]; } render(); };
  window.wxLim = (k, v) => { if (k === 'reset') lim.wind = lim.gust = 0; else { const x = Math.round(+v); if (!(x > 0)) { document.activeElement.blur(); shown = ''; render(); return; } lim[k] = k === 'h' ? x : Math.max(5, Math.min(140, x)); } save(); if (document.activeElement) document.activeElement.blur(); shown = ''; render(); };

  const st = document.createElement('style'); st.textContent = `#wx{max-width:1240px;margin:0 auto;padding:10px 28px 10px;font-variant-numeric:tabular-nums}#wx p{margin:0}#wx .good{color:#56d364}#wx .warn{color:#f0b429}#wx .bad{color:#ff8a82}
.wx-h{display:flex;justify-content:space-between;gap:30px;align-items:flex-end}.wx-h p{font-size:15px;color:#9aa4af}.wx-h h1{font-size:38px;line-height:1.15;margin:2px 0 6px}.wx-h h1 em{font:600 15px Inter,sans-serif;color:#9aa4af;margin-left:14px}.wx-h span{font-size:16px;color:#c9d1d9}.wx-b{text-align:right;flex:none;max-width:44%}.wx-b b{font-size:20px;line-height:1.4;color:#e6edf3}
.wx-d{display:flex;gap:8px;align-items:center;margin:16px 0 10px}.wx-d button{height:40px;padding:0 18px;border:none;border-radius:20px;background:#161b22;color:#c9d1d9;font:700 15px Inter,sans-serif;cursor:pointer}.wx-d button:hover{background:#1f2630}.wx-d button.on{background:#1f2f46;color:#fff}.wx-d span{margin-left:auto;font-size:14px;color:#9aa4af}
.wx-t{overflow-x:auto;background:#161b22;border-radius:18px;padding:8px 10px}.wx-t table{border-collapse:collapse;width:100%}.wx-t th{text-align:left;font-size:14px;color:#c9d1d9;padding:0 12px 0 8px;white-space:nowrap;position:sticky;left:0;background:#161b22}.wx-t small{display:block;font-weight:400;font-size:11.5px;color:#8b949e}
.wx-t td{text-align:center;height:46px;min-width:38px;padding:0 2px;font-size:14.5px;color:#e6edf3;cursor:pointer}.wx-t td svg{display:block;margin:1px auto 0;color:#8b949e}.wx-t .hd td{font-size:12px;line-height:1.25;color:#9aa4af}.wx-t td.past{opacity:.35}.wx-t td.dark{background:#10141a}.wx-t td.sel{background:#1f2f46}.wx-t td:hover{background:#262e39}
.dot{display:inline-flex;width:24px;height:24px;border-radius:50%;align-items:center;justify-content:center;font:800 13px Inter,sans-serif}#wx .dot.good{background:#1a4427;color:#7ee787}#wx .dot.warn{background:#4a3608;color:#f8d06b}#wx .dot.bad{background:#56201d;color:#ffb3ad}
.wx-c{display:grid;grid-template-columns:1.25fr 1fr;gap:16px;margin-top:16px}.wx-c section{background:#161b22;border-radius:18px;padding:18px 22px}.wx-c h2{font-size:16px;margin:0 0 12px}.wx-c section>p{margin-top:12px !important;font-size:14px;line-height:1.5;color:#b1bac4}
.wx-l{display:grid;grid-template-columns:56px 1fr 84px 84px;align-items:center;gap:10px;height:34px;font-size:15px}.wx-l span,.wx-l em{color:#9aa4af;font-style:normal;font-size:14px}.wx-l i{height:10px;border-radius:5px;background:#21262d;overflow:hidden}.wx-l u{display:block;height:100%;background:#58a6ff;border-radius:5px}.wx-l b{text-align:right}
.wx-c label{display:flex;justify-content:space-between;align-items:center;height:48px;font-size:15px;color:#c9d1d9}.wx-c input,.wx-c select{height:40px;width:86px;box-sizing:border-box;border:1px solid #30363d;border-radius:10px;background:#0d1117;color:#e6edf3;font:600 15px Inter,sans-serif;padding:0 10px}
.wx-f{font-size:13px;color:#8b949e;margin-top:14px}.wx-f+.wx-f{margin-top:2px}.wx-f .pc-link{display:inline;height:auto;line-height:inherit;font-size:13px}.wx-0{display:flex;flex-direction:column;align-items:center;gap:12px;padding:120px 20px;text-align:center}.wx-0 b{font-size:26px}.wx-0 span{font-size:16px;color:#b1bac4;max-width:460px;line-height:1.5}
.wx-a{background:#161b22;border-radius:18px;padding:18px 22px;margin-top:16px}.wx-a h2{font-size:16px;margin:0}.wx-ah{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.wx-ah .wx-d{margin:0}.wx-ah .wx-d button{height:34px;font-size:14px;background:#0d1117}.wx-ah .wx-d button.on{background:#1f2f46}
.wx-ab{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:26px}.wx-lg{display:flex;flex-wrap:wrap;gap:6px 22px;font-size:13.5px;color:#c9d1d9;padding-left:8%}.wx-lg span{display:flex;align-items:center;gap:8px}.wx-lg i{width:20px;height:0;border-top:4px solid #ef4444;border-radius:2px}.wx-lg i.d{border-color:#22d63a}.wx-lg i.p{border-color:#1e9bff}
#wx-sk{width:100%;height:auto;display:block}#wx-sk text{fill:#a3b1bf;font:14px Inter,sans-serif}#wx-sk path{fill:none}#wx-sk .iso{stroke:#3b4552;stroke-width:1.3}#wx-sk .iso.z{stroke:#66727f}#wx-sk .lev{stroke:#3b4552;stroke-width:1;stroke-dasharray:14 12}#wx-sk .fr{stroke:#3b4552;stroke-width:1.3}
#wx-sk .ln{stroke-width:3.4;stroke-linejoin:round;stroke-linecap:round}#wx-sk .ln.t{stroke:#ef4444}#wx-sk .ln.d{stroke:#22d63a}#wx-sk .ln.p{stroke:#1e9bff}#wx-sk .t circle,#wx-sk circle.t{fill:#ef4444}#wx-sk .d circle,#wx-sk circle.d{fill:#22d63a}#wx-sk .p circle,#wx-sk circle.p{fill:#1e9bff}#wx-ch circle{stroke:#fff;stroke-width:2}
#wx-sk .cb{stroke:#c9d1d9;stroke-width:1.2;stroke-dasharray:2 5}#wx-sk .cbt{fill:#c9d1d9}#wx-sk .bb{stroke:#e6edf3;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}#wx-sk .bf{fill:#e6edf3}#wx-sk .b1{fill:#e6edf3}#wx-sk .b0{fill:none;stroke:#e6edf3;stroke-width:1.6}#wx-sk .ch{stroke:#e6edf3;stroke-width:1;opacity:.6}
.wx-cl{display:flex;gap:28px;justify-content:center;font-size:20px;color:#9aa4af;font-weight:700;margin-top:10px}.wx-cl b{color:#e6edf3;margin-left:4px}.wx-sp{width:10px}.wx-gr{display:flex;gap:16px;align-items:flex-start;margin:12px 6% 4px}.wx-gr>b{font-size:13.5px;color:#c9d1d9;white-space:nowrap}.wx-gr small{display:block;font-weight:400;color:#8b949e}.wx-gr>div{flex:1;min-width:0}.wx-gr .g{display:flex;height:14px;border-radius:4px;overflow:hidden}.wx-gr .g i{flex:1}.wx-gr .n{display:flex;font-size:11px;color:#9aa4af;padding:3px 3.33% 0}.wx-gr .n span{flex:1;text-align:center}.wx-gr .w{display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;color:#c9d1d9}
.wx-hs{display:flex;gap:26px;border-top:1px solid #2a323c;margin-top:18px;padding-top:14px;overflow-x:auto}.wx-hs>div{white-space:nowrap}.wx-hs>div+div{border-left:1px solid #2a323c;padding-left:26px}.wx-hs p{font-size:14px;color:#9aa4af;margin:0 0 6px 8px !important}.wx-hs button{width:40px;height:40px;border:none;border-radius:10px;background:none;color:#e6edf3;font:700 16px Inter,sans-serif;cursor:pointer}.wx-hs button:hover{background:#262e39}.wx-hs button.on{background:#1f6feb;color:#fff}
#wx-ro{font-size:14px;color:#9aa4af;text-align:center;min-height:20px}#wx-ro b{color:#e6edf3}.wx-as>div{padding:9px 0;border-bottom:1px solid #222932}.wx-as span{display:block;font-size:13.5px;color:#9aa4af}.wx-as b{font-size:17px}.wx-as small{display:block;font-size:13px;line-height:1.45;color:#b1bac4;margin-top:2px}.wx-as p{font-size:13px;line-height:1.5;color:#9aa4af;margin:12px 0 !important}.wx-as summary{cursor:pointer;color:#79c0ff;font-weight:700;font-size:14px}.wx-as table{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px}.wx-as td,.wx-as th{text-align:right;padding:4px 2px;border-bottom:1px solid #222932}.wx-as td:first-child,.wx-as th:first-child{text-align:left}.wx-as th{color:#9aa4af;font-weight:600}
@media (max-width:1180px){.wx-t td{min-width:32px;font-size:13.5px}.wx-h h1{font-size:32px}}`; document.head.appendChild(st);
  $id('page-settings').insertAdjacentHTML('beforebegin', '<section class="page" id="page-weather"><div class="pg-body"><div id="wx"></div></div></section>');
  $id('wx').addEventListener('pointermove', airHover); $id('wx').addEventListener('pointerleave', airHover);
  $id('wx').addEventListener('click', e => { const c = e.target.closest('td[data-k]'); if (c) { pick = +c.dataset.k; render(); } });
  { const o = openPage; openPage = function (n) { const r = o.apply(this, arguments); if (n === 'weather') { shown = ''; day = 0; pick = null; render(); load(); } return r; }; }
  setInterval(() => { load(); render(); }, 5000); setTimeout(load, 2500);
}
