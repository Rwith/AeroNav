// App icons from the AeroNav mark (the same drawing as the Android launcher icon). Run by hand after changing it: node tools/icons.js
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const mark = (n, ink, cut, size) => `<g transform="translate(54 ${size <= 48 ? 55 : 54}) scale(${size <= 32 ? 1.22 : size <= 48 ? 1.12 : 1}) translate(-54 -${size <= 48 ? 54 : 56.5})"><path d="M54 25 L83 80 L54 67 L25 80 Z" fill="${ink}" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/>` +
  (size <= 24 ? '' : `<path d="M41 62 L54 56 L67 62" fill="none" stroke="${cut}" stroke-width="${size <= 48 ? 4.5 : 3.5}" stroke-linecap="round" stroke-linejoin="round"/>`) + (size <= 48 ? '' : `<g fill="${ink}" fill-opacity=".55">${[[31.68, 86.16], [40.19, 84.78], [49.33, 84.09], [58.67, 84.09], [67.81, 84.78], [76.32, 86.16]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6"/>`).join('')}</g>`) + '</g>';
const svg = s => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="4 4 100 100"><rect x="4" y="4" width="100" height="100" rx="${s <= 32 ? 18 : 22}" fill="#39ff14"/>${mark(0, '#0d1117', '#39ff14', s)}</svg>`;
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' }), p = await b.newPage(), png = async s => { await p.setViewportSize({ width: s, height: s }); await p.setContent(`<body style="margin:0;line-height:0">${svg(s)}`); return p.screenshot({ omitBackground: true }); };
  fs.writeFileSync(path.join(__dirname, '../app/icon.png'), await png(512));
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256], imgs = []; for (const s of sizes) imgs.push(await png(s));
  const h = Buffer.alloc(6 + 16 * sizes.length); h.writeUInt16LE(1, 2); h.writeUInt16LE(sizes.length, 4); let o = h.length;
  sizes.forEach((s, i) => { const e = 6 + 16 * i; h[e] = h[e + 1] = s & 255; h.writeUInt16LE(1, e + 4); h.writeUInt16LE(32, e + 6); h.writeUInt32LE(imgs[i].length, e + 8); h.writeUInt32LE(o, e + 12); o += imgs[i].length; });
  fs.writeFileSync(path.join(__dirname, '../app/icon.ico'), Buffer.concat([h, ...imgs])); await b.close();
})();
