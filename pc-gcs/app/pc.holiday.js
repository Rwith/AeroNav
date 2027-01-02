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
// One reindeer mid-leap, 50 wide, its girth strap at x 24, y 41: the traces run from strap to strap at that height
const HD_DEER = (x, lead) => `<g transform="translate(${x} 16)" stroke-linecap="round" stroke-linejoin="round"><g fill="none" stroke="#7d5532" stroke-width="3"><path d="M32 29 L40 34 L47 31"/><path d="M16 30 L10 37 L2 37"/></g>` +
  '<g fill="none" stroke="#a87547" stroke-width="3.2"><path d="M35 27 L43 29 L49 24"/><path d="M13 28 L6 33 L-2 31"/></g><path d="M47 31 L48.6 30.3 M2 37 L.6 37 M49 24 L50.4 22.8 M-2 31 L-3.4 30.6" fill="none" stroke="#2b1d12" stroke-width="3.2"/>' +
  '<path d="M9 23 Q3 18 3 22.500 Q4 26 10 26 Z" fill="#f3e6d4"/><path d="M8 26 C8 20 14 18 22 19 C28 19.500 32 18 34.500 14.500 L38 7 L45 13 C43 19 42 25 37.500 29 C32 33 20 32 14 32 C9 32 8 29 8 26 Z" fill="#a87547"/><path d="M12 30.500 C18 32.500 31 32.500 36.500 28.800 C39.500 26 41 22 42 18 C38 25 32 28 24 28.500 C18 29 14 29 12 30.500 Z" fill="#d9b489"/>' +
  '<g fill="none" stroke="#6b4526" stroke-width="1.700"><path d="M41 5 C38.500 0 38 -4 40.500 -10 M39 -1 L34.500 -3.500 M39.200 -5 L36 -9.500"/><path d="M43 5 C44 0 46 -3 50 -7 M44.500 -.500 L49.500 -1 M46.600 -3.400 L47 -9"/></g><path d="M38.500 7 L33 4.500 L38 10 Z" fill="#8a5d36"/><path d="M37 9.500 C37.500 4.500 42 3 45.500 5.200 L52 9.200 Q54.500 11.600 51.800 13.400 L44 14.800 Z" fill="#a87547"/><circle cx="45.200" cy="8.300" r="1" fill="#1a120b"/>' +
  `<circle cx="52.800" cy="11" r="${lead ? 2.7 : 1.5}" fill="${lead ? '#ff4d4d' : '#2b1d12'}"/><path d="M24 19 L24.600 32" stroke="#c0303a" stroke-width="2.600" fill="none"/><path d="M34.600 15 L42.500 20" stroke="#c0303a" stroke-width="3" fill="none"/><circle cx="41.800" cy="22.600" r="1.900" fill="#ffd23f"/><circle cx="24.300" cy="25" r="1.500" fill="#ffd23f"/></g>`;
const HD_SLEIGH = '<span><svg viewBox="-2 0 268 66" width="187" height="46"><path d="M57 41 H234" stroke="#e0b23c" stroke-width="1.600" fill="none"/><path d="M52 36 Q80 31 106 36" stroke="#8a5a34" stroke-width="1.300" fill="none"/>' + HD_DEER(84) + HD_DEER(147) + HD_DEER(210, true) +
  '<g transform="translate(0 11)"><path d="M4 52 H54 Q64 52 63 43" stroke="#ffd23f" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M14 45 V52 M44 45 V52" stroke="#ffd23f" stroke-width="2.4"/>' +
  '<path d="M5 20 Q1 44 14 45 H46 Q58 44 58 29 Q50 35 40 34 Q32 33 30 26 Q18 27 12 18 Q7 14 5 20 Z" fill="#c0303a"/><path d="M8 13 Q15 7 21 13 L26 27 L11 25 Z" fill="#8a5a34"/>' +
  '<path d="M30 34 Q28 17 37 17 Q46 18 45 34 Z" fill="#e5383b"/><path d="M42 24 L52 26" stroke="#e5383b" stroke-width="4.4" stroke-linecap="round"/><circle cx="38" cy="13" r="5" fill="#f2c9a5"/><path d="M33.4 14 Q34 21 38.5 21.4 Q43 20 42.8 14 Q38 17 33.4 14 Z" fill="#f5f5f5"/><path d="M32.6 10.6 Q34 2.6 42 3.4 Q41 6 43.4 10.4 Z" fill="#e5383b"/><path d="M32.4 10.8 H43.6" stroke="#f5f5f5" stroke-width="2.6" stroke-linecap="round"/><circle cx="33" cy="4.6" r="2" fill="#f5f5f5"/><path d="M34.4 5 L38 4" stroke="#e5383b" stroke-width="3"/></g></svg></span>';
const _hdStill = matchMedia('(prefers-reduced-motion: reduce)');
{ const st = document.createElement('style'); st.textContent = `
#rail .logo{position:relative}
body.xmas #rail{padding-top:24px}@media (max-height:640px){body.xmas #rail{padding-top:20px}}
#hd-hat{position:absolute;pointer-events:none;width:23px;height:19px;left:50%;top:-10px;margin-left:-8px;transform:rotate(14deg)}#hd-hat.nye{width:18px;height:15px;margin-left:-9px;top:-10px;transform:none}
#hd-snow{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:-1}
#rail{isolation:isolate}
#hd-snow i,#hd-nv i{position:absolute;top:-8px;border-radius:50%;background:#fff;opacity:var(--a);animation:hdfall var(--t) linear infinite;animation-delay:var(--w)}
#hd-snow.nye i{border-radius:1px;background:var(--c);animation-name:hdconf}
@keyframes hdfall{to{transform:translate(var(--x),calc(100vh + 16px))}}
@keyframes hdconf{to{transform:translate(var(--x),calc(100vh + 16px)) rotate(900deg)}}
#hd-snow svg{position:absolute;left:0;right:0;bottom:0;width:100%;height:26px}
.hd-cap{position:absolute;left:1px;width:calc(100% - 2px);top:-5px;height:14px;pointer-events:none}
#hd-tree{position:absolute;right:14px;bottom:14px;pointer-events:none}@media (max-width:1420px){#hd-tree{display:none}}
#hd-tree .tw{animation:hdtw 2.2s ease-in-out infinite}
@keyframes hdtw{0%,100%{opacity:1}50%{opacity:.35}}
#hd-sleigh{position:absolute;top:0;bottom:0;overflow:hidden;pointer-events:none;-webkit-mask-image:linear-gradient(90deg,transparent,#000 36px,#000 calc(100% - 36px),transparent)}#hd-sleigh>span{position:absolute;left:0;top:5px;animation:hdfly var(--t) linear forwards}
#hd-sleigh svg{display:block;animation:hdbob 2.6s ease-in-out infinite}
@keyframes hdfly{from{transform:translate(-190px,0)}to{transform:translate(var(--w),0)}}
@keyframes hdbob{0%,100%{transform:translateY(1.5px) rotate(-1deg)}50%{transform:translateY(-1.5px) rotate(.4deg)}}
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
// Santa crosses the top bar, in the empty stretch between "Disarmed" and the readings, and goes behind both ends of it.
// Never while armed (hdRender takes everything away), and not over live video, which gets all of the graphics.
const _hdSkip = () => _hdStill.matches || document.hidden || document.body.classList.contains('video-live');
function _hdLane() {
  const T = $id('topbar').getBoundingClientRect(), k = [...$id('topbar').children].filter(e => e.id !== 'hd-sleigh' && e.offsetWidth).map(e => [e.id, e.getBoundingClientRect()]), st = k.find(e => e[0] === 'pc-stats');
  const b = (st ? st[1].left : T.right) - T.left - 14, a = Math.max(0, ...k.filter(e => e[0] !== 'pc-stats').map(e => e[1].right - T.left)) + 14; return [a, b - a];
}
function _hdSleigh(th) {
  const e = $id('hd-sleigh'), [a, w] = th === 'xmas' ? _hdLane() : [0, 0], no = th !== 'xmas' || _hdSkip() || w < 330;
  if (e) { if (no) e.remove(); else { e.style.left = a + 'px'; e.style.width = w + 'px'; } return; }
  if (no || Date.now() < _hd.sleighAt) return;
  const t = Math.round((w + 190) / 65); _hd.sleighAt = Date.now() + t * 1000 + 60000; const d = $c('div', '', HD_SLEIGH); d.id = 'hd-sleigh'; d.setAttribute('aria-hidden', 'true'); d.style.cssText = `left:${a}px;width:${w}px;--w:${w}px;--t:${t}s`; d.addEventListener('animationend', ev => { if (ev.animationName === 'hdfly') d.remove(); }); $id('topbar').appendChild(d);
}
function _hdDay() {
  const d = new Date(), k = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); if (d.getMonth() !== 11 || (d.getDate() !== 24 && d.getDate() !== 25) || _hd.day === k) return; _hd.day = k;
  try { if (localStorage.getItem('pc.xmasDay') === k) return; localStorage.setItem('pc.xmasDay', k); } catch {}
  setTimeout(() => { if (!_xmArmed()) showToast(d.getDate() === 25 ? '🎄 Merry Christmas!' : '🎄 It’s Christmas Eve', 5000); }, 5000);
}
{ const o = xmRender; xmRender = function () { o.apply(this, arguments); hdRender(); }; }
{ const s = [...document.querySelectorAll('#page-settings .row')].find(r => r.querySelector('#set-xmas')); if (s) s.querySelector('small').textContent = 'Christmas 1 Dec – 6 Jan · New Year 31 Dec – 1 Jan · hidden while armed'; }
setInterval(hdRender, 500); hdRender();
