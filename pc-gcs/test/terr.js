// Made-up ground for the tests: terrarium tiles of a hill, a valley and the sea floor
const zlib = require('zlib');
const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
const ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
function png(f) { const raw = Buffer.alloc(256 * 769); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const v = Math.round((f(x, y) + 32768) * 256), o = y * 769 + 1 + x * 3; raw[o] = v >> 16; raw[o + 1] = v >> 8 & 255; raw[o + 2] = v & 255; }
  const h = Buffer.alloc(13); h.writeUInt32BE(256); h.writeUInt32BE(256, 4); h[8] = 8; h[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(raw, { level: 1 })), ch('IEND', Buffer.alloc(0))]); }
// 20 m plain; a 180 m hill 1.5 km east and 1 km north of home; sea floor (−40 m) west of 153.03
const HILL = [-26.641, 153.075], H = 180, S = 350;
const ground = (lat, lon) => { if (lon < 153.03) return -40; const y = (lat - HILL[0]) * 111320, x = (lon - HILL[1]) * 111320 * Math.cos(lat * Math.PI / 180); return 20 + H * Math.exp(-(x * x + y * y) / (2 * S * S)); };
function tile(z, X, Y) { const n = 2 ** z; return png((x, y) => { const lon = (X + (x + .5) / 256) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + (y + .5) / 256) / n))) * 180 / Math.PI; return ground(lat, lon); }); }
const cache = new Map();
module.exports = { ground, HILL, route: st => async r => { const m = /terrarium\/(\d+)\/(\d+)\/(\d+)\.png/.exec(r.request().url()); if (!m || st.off) return r.abort(); st.n = (st.n || 0) + 1; const k = m[0]; if (!cache.has(k)) cache.set(k, tile(+m[1], +m[2], +m[3])); r.fulfill({ body: cache.get(k), contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }); } };
