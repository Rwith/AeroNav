// ── Weather (PC): is it good to fly, and when ────────────────────────────────
// Forecast from Open-Meteo.com (CC BY 4.0, free for non-commercial use, no key). Judged against the wind you're happy
// to fly in. The last forecast is kept, so it's still there at the field with no internet.
{
  const VARS = 'temperature_2m,precipitation,precipitation_probability,weather_code,visibility,wind_speed_10m,wind_speed_80m,wind_speed_120m,wind_speed_180m,wind_direction_10m,wind_direction_80m,wind_direction_120m,wind_direction_180m,wind_gusts_10m';
  const LV = [10, 80, 120, 180], KEY = 'pc.wx', HALF = 30 * 60e3;
  const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  let fc = get(KEY, null), busy = false, err = '', tried = 0, day = 0, pick = null, shown = '';
  const lim = Object.assign({ h: 120, wind: 0, gust: 0 }, get('pc.wx.lim', {}));
  const save = () => { try { localStorage.setItem('pc.wx.lim', JSON.stringify(lim)); } catch {} };

  // Where: the aircraft, or the middle of the map
  const spot = aeSpot;
  const far = () => { const s = spot(); return !fc || haversineDist(s.lat, s.lon, fc.lat, fc.lon) > 10000; };
  const unset = () => { const s = spot(); return map.getZoom() < 5 && s.at !== 'where the aircraft is'; };          // the whole world on the map: nowhere yet

  async function load(force) {
    if (busy || !force && (unset() || !far() && Date.now() - fc.got < HALF || Date.now() - tried < 60e3)) return; if (unset()) return; busy = true; tried = Date.now(); render();
    const s = spot(), la = s.lat.toFixed(2), lo = s.lon.toFixed(2), stop = new AbortController(), t = setTimeout(() => stop.abort(), 15000);
    try {
      const ask = (v, more) => fetch('https://api.open-meteo.com/v1/forecast?latitude=' + la + '&longitude=' + lo + '&hourly=' + v + more + '&wind_speed_unit=kmh&timeformat=unixtime&timezone=auto&forecast_days=3', { signal: stop.signal });
      const r = await ask(VARS, '&daily=sunrise,sunset');
      if (!r.ok) throw new Error(r.status === 429 ? 'The forecast service is busy' : 'The forecast service answered ' + r.status);
      const j = await r.json(); if (!j.hourly || !Array.isArray(j.hourly.time) || !j.hourly.time.length) throw new Error('The forecast came back empty');
      fc = { lat: +la, lon: +lo, at: s.at, got: Date.now(), off: j.utc_offset_seconds || 0, h: j.hourly, sun: (j.daily.sunrise || []).map((x, i) => [x, j.daily.sunset[i]]) }; err = ''; try { localStorage.setItem(KEY, JSON.stringify(fc)); } catch {}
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
      <section><h2>Your limits</h2><label>Flying height<select onchange="wxLim('h',this.value)">${[30, 60, 80, 100, 120, 150].map(x => `<option value="${x}"${x === lim.h ? ' selected' : ''}>${x} m</option>`).join('')}</select></label><label>Most wind up there<span><input type="number" min="5" max="120" value="${L.wind}" onchange="wxLim('wind',this.value)"> km/h</span></label><label>Most gusts near the ground<span><input type="number" min="5" max="140" value="${L.gust}" onchange="wxLim('gust',this.value)"> km/h</span></label><p>${L.mine ? '<button class="pc-link" onclick="wxLim(\'reset\')">Go back to the suggested limits</button>' : L.c ? 'Suggested from your cruise speed: half of it for wind, 60% for gusts.' : 'General limits for a small aircraft. Connect it and they’ll be worked out from its cruise speed.'}</p></section></div>${aeHtml(T[i])}
      <div class="wx-f">Forecast for ${fc.at}, from ${age()}${busy ? ', updating…' : err ? '. ' + _esc(err) + ', so this may be out of date' : ''} · <button class="pc-link" onclick="wxLoad()">Update</button></div>` + foot;
    }
    if (shown === h) return; const a = document.activeElement; if (e.contains(a) && /^(INPUT|SELECT)$/.test(a.tagName) && shown && fc) return; shown = h; aePut(e, h);
  }
  window.wxLoad = () => { tried = 0; load(true); aeLoad(true); };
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
@media (max-width:1180px){.wx-t td{min-width:32px;font-size:13.5px}.wx-h h1{font-size:32px}}`; document.head.appendChild(st);
  $id('page-settings').insertAdjacentHTML('beforebegin', '<section class="page" id="page-weather"><div class="pg-body"><div id="wx"></div></div></section>');
  _ae.pick = (t, k) => { const n = fc.h.time.indexOf(t); if (n >= 0) { pick = n; day = k; render(); } };
  $id('wx').addEventListener('click', e => { const c = e.target.closest('td[data-k]'); if (c) { pick = +c.dataset.k; render(); } });
  { const o = openPage; openPage = function (n) { if (n === 'aero') n = 'weather'; const r = o.call(this, n); if (n === 'weather') { shown = ''; day = 0; pick = null; _ae.draw = () => { shown = ''; render(); }; render(); load(); aeLoad(); } return r; }; }
  setInterval(() => { load(); if (_openPage === 'weather') aeLoad(); render(); }, 5000); setTimeout(load, 2500);
}
