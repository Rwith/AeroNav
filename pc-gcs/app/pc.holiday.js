// Holidays on the PC: the phone app's theme (lights, hats, fireworks, loading screen) plus some of its own.
// The rules are the phone's: same dates, same switch (Settings → Holiday themes), nothing on or near a flight control,
// nothing takes a click, and everything here is gone while an aircraft is armed.
const _hd = { th: null, sleighAt: Date.now() + 9000, day: '' };
const HD_TREE = '<svg viewBox="0 0 120 132" width="104" height="114"><rect x="53" y="106" width="14" height="15" rx="2" fill="#7a4b2a"/>' +
  '<path d="M60 14 L84 48 H73 L95 78 H82 L106 109 H14 L38 78 H25 L47 48 H36 Z" fill="#1f7a3d" stroke="#1f7a3d" stroke-width="4" stroke-linejoin="round"/>' +
  '<path d="M39 53 Q58 64 80 50 M29 83 Q60 99 91 81" stroke="#ffd23f" stroke-width="2.4" fill="none" stroke-linecap="round"/>' +
  [[60, 37, '#ff4d4d'], [50, 57, '#4da3ff'], [71, 56, '#ffd23f'], [60, 73, '#ff6ec7'], [39, 88, '#ffd23f'], [81, 87, '#ff4d4d'], [58, 95, '#4da3ff'], [30, 103, '#ff6ec7'], [92, 103, '#ff9f1c'], [74, 104, '#f5f5f5'], [47, 104, '#ff4d4d']].map(([x, y, c], i) => `<circle class="tw" style="animation-delay:${-i * 0.37}s" cx="${x}" cy="${y}" r="3.4" fill="${c}"/>`).join('') +
  '<path d="M60 2 L63 10.4 L72 10.6 L65 16 L67.5 24.6 L60 19.6 L52.5 24.6 L55 16 L48 10.6 L57 10.4 Z" fill="#ffd23f"/>' +
  '<rect x="6" y="112" width="24" height="18" rx="2" fill="#c0303a"/><path d="M18 112 V130 M6 119 H30" stroke="#ffd23f" stroke-width="3"/><path d="M18 112 C10 102 6 110 18 112 C30 110 26 102 18 112 Z" fill="none" stroke="#ffd23f" stroke-width="2.4"/>' +
  '<rect x="84" y="108" width="30" height="22" rx="2" fill="#2f6ea6"/><path d="M99 108 V130 M84 117 H114" stroke="#f5f5f5" stroke-width="3"/><path d="M99 108 C90 97 85 106 99 108 C113 106 108 97 99 108 Z" fill="none" stroke="#f5f5f5" stroke-width="2.4"/></svg>';
const HD_DEER = x => `<g transform="translate(${x} 0)" fill="none" stroke="#c89b6a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 25 C9 21 19 21 25 24 L30 15" stroke-width="6.5"/><path d="M30 14 L36 16" stroke-width="5"/><path d="M6 27 L0 34 M9 27 L6 36 M23 27 L29 34 M20 27 L22 36"/><path d="M30 12 L28 4 M29 8 L24 5 M31 12 L34 5 M33 8 L38 6" stroke-width="1.5"/><path d="M3 23 L0 20" stroke="#f5f5f5"/></g>`;
const HD_SLEIGH = '<svg viewBox="0 0 236 58" width="236" height="58">' +
  '<path d="M52 30 C84 38 118 34 150 27 S196 29 224 27" stroke="#ffd23f" stroke-width="1.3" fill="none"/>' + HD_DEER(92) + HD_DEER(140) + HD_DEER(188) + '<circle cx="225" cy="16" r="2.6" fill="#ff4d4d"/>' +
  '<path d="M4 52 H54 Q64 52 63 43" stroke="#ffd23f" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M14 45 V52 M44 45 V52" stroke="#ffd23f" stroke-width="2.4"/>' +
  '<path d="M5 20 Q1 44 14 45 H46 Q58 44 58 29 Q50 35 40 34 Q32 33 30 26 Q18 27 12 18 Q7 14 5 20 Z" fill="#c0303a"/><path d="M8 13 Q15 7 21 13 L26 27 L11 25 Z" fill="#8a5a34"/>' +
  '<path d="M30 34 Q28 17 37 17 Q46 18 45 34 Z" fill="#e5383b"/><path d="M42 24 L52 27" stroke="#e5383b" stroke-width="4.4" stroke-linecap="round"/><circle cx="38" cy="13" r="5" fill="#f2c9a5"/><path d="M33.4 14 Q34 21 38.5 21.4 Q43 20 42.8 14 Q38 17 33.4 14 Z" fill="#f5f5f5"/><path d="M32.6 10.6 Q34 2.6 42 3.4 Q41 6 43.4 10.4 Z" fill="#e5383b"/><path d="M32.4 10.8 H43.6" stroke="#f5f5f5" stroke-width="2.6" stroke-linecap="round"/><circle cx="33" cy="4.6" r="2" fill="#f5f5f5"/><path d="M34.4 5 L38 4" stroke="#e5383b" stroke-width="3"/></svg>';
const _hdStill = matchMedia('(prefers-reduced-motion: reduce)');
{ const st = document.createElement('style'); st.textContent = `
#rail .logo{position:relative}
#hd-hat{position:absolute;pointer-events:none;width:23px;height:19px;left:50%;top:-10px;margin-left:-8px;transform:rotate(14deg)}#hd-hat.nye{width:18px;height:15px;margin-left:-9px;top:-10px;transform:none}
#hd-snow{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:-1}
#rail{isolation:isolate}
#hd-snow i,#hd-nv i{position:absolute;top:-8px;border-radius:50%;background:#fff;opacity:var(--a);animation:hdfall var(--t) linear infinite;animation-delay:var(--w)}
#hd-snow.nye i{border-radius:1px;background:var(--c);animation-name:hdconf}
@keyframes hdfall{to{transform:translate(var(--x),calc(100vh + 16px))}}
@keyframes hdconf{to{transform:translate(var(--x),calc(100vh + 16px)) rotate(900deg)}}
#hd-snow svg{position:absolute;left:0;right:0;bottom:0;width:100%;height:26px}
.hd-cap{position:absolute;left:2px;right:2px;top:-5px;height:15px;pointer-events:none}
#hd-tree{position:absolute;right:14px;bottom:14px;pointer-events:none}@media (max-width:1420px){#hd-tree{display:none}}
#hd-tree .tw{animation:hdtw 2.2s ease-in-out infinite}
@keyframes hdtw{0%,100%{opacity:1}50%{opacity:.35}}
#hd-sleigh{position:absolute;left:0;top:24%;z-index:450;pointer-events:none;animation:hdfly 17s linear forwards}
#hd-sleigh svg{animation:hdbob 2.6s ease-in-out infinite;filter:drop-shadow(0 6px 8px rgba(0,0,0,.45))}
@keyframes hdfly{from{transform:translate(-250px,70px)}to{transform:translate(var(--w),-40px)}}
@keyframes hdbob{0%,100%{transform:translateY(0) rotate(-5deg)}50%{transform:translateY(-9px) rotate(-1deg)}}
#hd-nv{position:absolute;inset:0;z-index:2;overflow:hidden;pointer-events:none;display:none}body.video-full.pc-novid #hd-nv{display:block}
@media (prefers-reduced-motion:reduce){#hd-snow i,#hd-nv,#hd-sleigh{display:none!important}#hd-tree .tw{animation:none}}`; document.head.appendChild(st); }

function _hdFlakes(n, nye) {
  let h = ''; for (let i = 0; i < n; i++) { const s = 2 + (i * 37 % 10) / 3.4; h += `<i style="left:${(i * 53 + 7) % 100}%;width:${(nye ? s + 1 : s).toFixed(1)}px;height:${(nye ? s * 1.9 : s).toFixed(1)}px;--a:${(0.35 + (i % 5) * 0.12).toFixed(2)};--x:${(i % 7 - 3) * 6}px;--t:${(9 + i * 29 % 8).toFixed(1)}s;--w:${(-(i * 1.93 % 16)).toFixed(2)}s;--c:${XM_NYE_COLS[i % 5]}"></i>`; } return h;
}
const _hdRm = id => { const e = $id(id); if (e) e.remove(); };
function hdRender() {
  const th = xmOn() && !_xmArmed() ? xmTheme() : null, rail = $id('rail');
  if (_hd.th !== th) {
    _hd.th = th; ['hd-hat', 'hd-snow', 'hd-tree', 'hd-nv', 'hd-sleigh'].forEach(_hdRm); document.querySelectorAll('.hd-cap').forEach(e => e.remove());
    if (th) {
      const nye = th === 'nye', cls = nye ? ' class="nye"' : '';
      rail.querySelector('.logo').insertAdjacentHTML('beforeend', `<svg id="hd-hat"${cls} aria-hidden="true" viewBox="0 0 24 20">${nye ? XM_PARTY : XM_HAT}</svg>`);
      rail.insertAdjacentHTML('beforeend', `<div id="hd-snow"${cls} aria-hidden="true">${_hdFlakes(nye ? 14 : 18, nye)}${nye ? '' : '<svg viewBox="0 0 104 26" preserveAspectRatio="none"><path d="M0 26 V15 Q14 6 30 12 T62 10 T104 13 V26 Z" fill="#e8f0f8" opacity=".92"/></svg>'}</div>`);
      if (!nye) { $id('main').insertAdjacentHTML('beforeend', `<div id="hd-nv" aria-hidden="true">${_hdFlakes(40)}</div>`); _hd.sleighAt = Math.max(_hd.sleighAt, Date.now() + 6000); }
    }
  }
  if (!th) return;
  // a little snow on whichever menu button is lit
  if (th === 'xmas') { const b = rail.querySelector('button.on'), c = rail.querySelector('.hd-cap'); if (b && (!c || c.parentNode !== b)) { if (c) c.remove(); b.insertAdjacentHTML('beforeend', '<svg class="hd-cap" aria-hidden="true" viewBox="0 0 80 15" preserveAspectRatio="none"><path d="M3 8 Q2 3 10 3 Q20 0 32 2.4 Q44 0 56 2 Q66 0 72 3 Q79 3 77 8 Q74 11.5 70 8.4 Q64 7 60 10.6 Q55 13.6 50 8.6 Q42 6.6 34 9 Q28 12.6 23 8.6 Q16 7 12 9.4 Q6 12.6 3 8 Z" fill="#f2f7fc"/></svg>'); } }
  // the tree lives on the Setup page
  if (th === 'xmas' && !$id('hd-tree')) { const f = $id('page-setup'); if (f) f.insertAdjacentHTML('beforeend', `<span id="hd-tree" aria-hidden="true">${HD_TREE}</span>`); }
  _hdSleigh(th); _hdDay();
}
// Santa crosses the empty map while you wait for the aircraft. Only then: with an aircraft on the map, nothing else moves on it.
function _hdWaiting() { return !vehicles.size && !_openPage && !_fl.rv && pcTab() === 'fly' && !_hdStill.matches && !document.hidden; }
function _hdSleigh(th) {
  const e = $id('hd-sleigh'); if (e) { if (!_hdWaiting()) e.remove(); return; }
  if (th !== 'xmas' || !_hdWaiting() || Date.now() < _hd.sleighAt) return;
  _hd.sleighAt = Date.now() + 75000; const m = $id('main'), d = $c('div', '', HD_SLEIGH); d.id = 'hd-sleigh'; d.setAttribute('aria-hidden', 'true'); d.style.setProperty('--w', m.clientWidth + 20 + 'px'); d.addEventListener('animationend', ev => { if (ev.animationName === 'hdfly') d.remove(); }); m.appendChild(d);
}
function _hdDay() {
  const d = new Date(), k = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); if (d.getMonth() !== 11 || (d.getDate() !== 24 && d.getDate() !== 25) || _hd.day === k) return; _hd.day = k;
  try { if (localStorage.getItem('pc.xmasDay') === k) return; localStorage.setItem('pc.xmasDay', k); } catch {}
  setTimeout(() => { if (!_xmArmed()) showToast(d.getDate() === 25 ? '🎄 Merry Christmas!' : '🎄 It’s Christmas Eve', 5000); }, 5000);
}
{ const o = xmRender; xmRender = function () { o.apply(this, arguments); hdRender(); }; }
{ const s = [...document.querySelectorAll('#page-settings .row')].find(r => r.querySelector('#set-xmas')); if (s) s.querySelector('small').textContent = 'Christmas 1 Dec – 6 Jan · New Year 31 Dec – 1 Jan · hidden while armed'; }
setInterval(hdRender, 500); hdRender();
