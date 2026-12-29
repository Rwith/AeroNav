'use strict';
// Just enough MAVLink to know a real aircraft is talking: finds CRC-valid heartbeats that aren't from a ground station.
// The page does the real decoding. One finder per source; feed() copes with frames split across reads (USB serial).
function crcX25(b, from, to, extra) {
  let crc = 0xFFFF;
  const add = v => { let t = (v ^ crc) & 0xFF; t = (t ^ (t << 4)) & 0xFF; crc = ((crc >> 8) ^ (t << 8) ^ (t << 3) ^ (t >> 4)) & 0xFFFF; };
  for (let i = from; i < to; i++) add(b[i]);
  add(extra);
  return crc;
}
class HeartbeatFinder {
  constructor() { this.buf = Buffer.alloc(0); this.frames = 0; }   // frames: whole ones that follow each other, so the speed is right
  /** true if this data completes a valid aircraft heartbeat */
  feed(data) {
    let b = this.buf.length ? Buffer.concat([this.buf, data]) : data, i = 0, seen = false;
    while (i < b.length) {
      const v2 = b[i] === 0xFD;
      if (!v2 && b[i] !== 0xFE) { i++; continue; }
      const hdr = v2 ? 10 : 6;
      if (b.length - i < hdr) break;
      const len = b[i + 1], id = v2 ? b[i + 7] | b[i + 8] << 8 | b[i + 9] << 16 : b[i + 5];
      const total = hdr + len + 2 + (v2 && (b[i + 2] & 1) ? 13 : 0);
      if (b.length - i < total) break;
      if (id !== 0) { i++; if (this._plausible(b, i - 1, total)) { i += total - 1; this.frames++; } continue; }
      const crc = crcX25(b, i + 1, i + hdr + len, 50);
      if (crc !== (b[i + hdr + len] | b[i + hdr + len + 1] << 8)) { i++; continue; }
      const type = b[i + hdr + 4], ap = len > 5 ? b[i + hdr + 5] : 0;
      if (len > 4 && type !== 6 && ap !== 8) seen = true;      // 6 = ground station, 8 = not an autopilot
      i += total;
    }
    this.buf = Buffer.from(b.subarray(Math.max(i, b.length - 600)));
    return seen;
  }
  // A frame we don't check is only skipped whole if another one (or the end) follows it; otherwise the marker was just data.
  _plausible(b, i, total) { const n = i + total; return n === b.length || b[n] === 0xFD || b[n] === 0xFE; }
}
module.exports = { HeartbeatFinder, crcX25 };
