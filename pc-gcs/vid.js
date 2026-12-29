'use strict';
// Network video, received here and handed to the page as whole frames (it decodes them with the PC's own decoder):
//   udp    RTP H.264 / H.265 or a raw H.264 / H.265 stream sent to a port (5600 is what most senders use)
//   rtsp   cameras and links with an rtsp:// address (Herelink, SIYI, IP cameras)
//   mjpeg  http:// cameras
//   gst    any GStreamer pipeline, as in Mission Planner. The only one that needs a program installed: GStreamer.
// Emits: 'frame' { kind: 'h264' | 'h265' | 'jpeg', key, data, codec }, 'status' text, 'live'
const dgram = require('dgram'), net = require('net'), http = require('http'), https = require('https'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const { spawn } = require('child_process'), { EventEmitter } = require('events');

const SC = Buffer.from([0, 0, 0, 1]), KEEP = 4 << 20;
const hex2 = n => n.toString(16).padStart(2, '0');

/** NAL units → whole pictures, with the parameter sets a decoder needs in front of every key frame */
class Pictures {
  constructor(out, kind) { this.out = out; this.kind = kind || null; this.nals = []; this.sets = {}; this.size = 0; this.bad = false; }
  type(n) { return this.kind === 'h265' ? (n[0] >> 1) & 63 : n[0] & 31; }
  nal(n) {
    if (n.length < 2 || !this.kind) return;
    const t = this.type(n), set = this.kind === 'h265' ? t >= 32 && t <= 34 : t === 7 || t === 8;
    if (set) { this.sets[t] = Buffer.from(n); return; }
    if (this.kind === 'h265' ? t === 35 || t === 39 || t === 40 : t === 9 || t === 6 || t === 12) return;      // delimiters, notes, filler
    this.size += n.length; if (this.size > KEEP) { this.nals = []; this.size = 0; this.bad = true; return; }
    this.nals.push(n);
  }
  isKey() { return this.nals.some(n => { const t = this.type(n); return this.kind === 'h265' ? t >= 16 && t <= 21 : t === 5; }); }
  end() {
    const nals = this.nals, bad = this.bad; const key = nals.length && this.isKey(); this.nals = []; this.size = 0; this.bad = false;
    if (!nals.length || bad || !(this.kind === 'h265' ? nals[0][2] & 128 : nals[0][1] & 128)) return;      // nothing, torn, or its start never came
    let l = nals;
    if (key) { const need = this.kind === 'h265' ? [32, 33, 34] : [7, 8]; if (!need.every(t => this.sets[t])) return; l = need.map(t => this.sets[t]).concat(nals); }
    const s = this.sets[7];
    this.out({ kind: this.kind, key: !!key, codec: this.kind === 'h265' ? 'hev1.1.6.L153.B0' : s ? 'avc1.' + hex2(s[1]) + hex2(s[2]) + hex2(s[3]) : 'avc1.42e01f', data: Buffer.concat(l.flatMap(n => [SC, n])) });
  }
}
/** Which codec an RTP payload is. Only says so when it's certain (null = wait for the next packet). */
function sniff(b) {
  if (b.length < 3) return null;
  const h4 = b[0] & 31, h5 = (b[0] >> 1) & 63, tid1 = (b[1] & 7) === 1 && !(b[1] >> 3) && !(b[0] & 0x81);
  if (tid1 && (h5 === 49 || h5 === 48 || (h5 >= 32 && h5 <= 34))) return 'h265';
  if (!(b[0] & 0x80) && (b[0] >> 5) && (h4 === 7 || h4 === 28 || h4 === 24 || h4 === 5)) return 'h264';
  return null;
}
/** RTP packets → NAL units. Only the piece that lost something is left out: for flying, a slightly torn picture now beats a whole one later. */
class Rtp {
  constructor(pics) { this.p = pics; this.seq = null; this.ts = null; this.fu = null; this.lost = 0; }
  push(b) {
    if (b.length < 13 || b[0] >> 6 !== 2) return false;
    let o = 12 + (b[0] & 15) * 4; if (b[0] & 16) { if (b.length < o + 4) return false; o += 4 + b.readUInt16BE(o + 2) * 4; }
    const end = b[0] & 32 ? b.length - b[b.length - 1] : b.length; if (end <= o) return false;
    const seq = b.readUInt16BE(2), ts = b.readUInt32BE(4), mark = b[1] & 128, d = b.subarray(o, end);
    if (this.seq != null) { const gap = (seq - this.seq) & 0xFFFF; if (!gap || gap > 0x8000) return true; if (gap > 1) { this.lost += gap - 1; this.fu = null; } }        // a copy, or too late to use
    this.seq = seq;
    if (this.ts != null && ts !== this.ts) this.p.end();
    this.ts = ts;
    if (!this.p.kind) { this.p.kind = sniff(d); if (!this.p.kind) return true; }
    this.p.kind === 'h265' ? this.h265(d) : this.h264(d);
    if (mark) { this.p.end(); this.ts = null; }
    return true;
  }
  split(d, o) { while (o + 2 <= d.length) { const n = d.readUInt16BE(o); o += 2; if (!n || o + n > d.length) break; this.p.nal(d.subarray(o, o + n)); o += n; } }
  part(start, end, head, body) { if (start) this.fu = [head]; if (!this.fu) return; this.fu.push(body); if (end) { this.p.nal(Buffer.concat(this.fu)); this.fu = null; } }
  h264(d) { const t = d[0] & 31; if (t === 24) this.split(d, 1); else if (t === 28 && d.length > 2) this.part(d[1] & 128, d[1] & 64, Buffer.from([(d[0] & 0xE0) | (d[1] & 31)]), d.subarray(2)); else if (t > 0 && t < 24) this.p.nal(d); }
  h265(d) { const t = (d[0] >> 1) & 63; if (t === 48) this.split(d, 2); else if (t === 49 && d.length > 3) this.part(d[2] & 128, d[2] & 64, Buffer.from([(d[0] & 0x81) | ((d[2] & 63) << 1), d[1]]), d.subarray(3)); else if (t < 48) this.p.nal(d); }
}
/** A raw byte stream (00 00 01 between NAL units), as OpenHD can send */
class AnnexB {
  constructor(pics) { this.p = pics; this.b = Buffer.alloc(0); }
  push(d) {
    this.b = Buffer.concat([this.b, d]); if (this.b.length > KEEP) this.b = Buffer.alloc(0);
    let a = this.next(0); if (a < 0) return;
    for (let z; (z = this.next(a + 3)) >= 0; a = z) this.one(this.b.subarray(a + 3, z && this.b[z - 1] === 0 ? z - 1 : z));
    this.b = Buffer.from(this.b.subarray(a));
  }
  next(from) { return this.b.indexOf(Buffer.from([0, 0, 1]), from); }
  one(n) {
    if (n.length < 2) return;
    if (!this.p.kind) { const k = sniff(n); if (!k) return; this.p.kind = k; }
    const t = this.p.type(n), slice = this.p.kind === 'h265' ? t < 32 : t >= 1 && t <= 5, first = slice && (this.p.kind === 'h265' ? n[2] & 128 : n[1] & 128);
    if (this.p.nals.length && (first || !slice)) this.p.end();       // a new picture starts here
    this.p.nal(n);
  }
}
/** Pictures out of a stream of JPEGs */
class Jpegs {
  constructor(out) { this.out = out; this.b = Buffer.alloc(0); }
  push(d) {
    this.b = Buffer.concat([this.b, d]);
    for (;;) {
      const a = this.b.indexOf(Buffer.from([0xFF, 0xD8, 0xFF])); if (a < 0) { this.b = Buffer.from(this.b.subarray(-2)); return; }
      const z = this.b.indexOf(Buffer.from([0xFF, 0xD9]), a + 3); if (z < 0) { this.b = this.b.length - a > KEEP ? Buffer.alloc(0) : Buffer.from(this.b.subarray(a)); return; }
      this.out({ kind: 'jpeg', key: true, codec: 'jpeg', data: Buffer.from(this.b.subarray(a, z + 2)) }); this.b = Buffer.from(this.b.subarray(z + 2));
    }
  }
}

/** Anything that arrives on a UDP port: works out by itself what it is */
class UdpVideo extends EventEmitter {
  constructor(port) { super(); this.port = port; }
  start() {
    const s = this.s = dgram.createSocket({ type: 'udp4' }); let rtp = null, raw = null, mode = null;
    const pics = new Pictures(f => this.emit('frame', f));
    s.on('error', e => { this.emit('status', e.code === 'EADDRINUSE' ? 'Port ' + this.port + ' is in use by another program.' : e.message, true); this.stop(); });
    s.on('message', d => {
      if (!mode) { if (d.length > 188 && d[0] === 0x47 && d[188] === 0x47) { this.emit('status', 'This is an MPEG-TS stream. Use a GStreamer pipeline for it, or set the sender to RTP.', true); return; }
        mode = d.length > 4 && !d[0] && !d[1] && (d[2] === 1 || (!d[2] && d[3] === 1)) ? 'raw' : d[0] >> 6 === 2 ? 'rtp' : null; if (!mode) return; }
      if (mode === 'raw') (raw || (raw = new AnnexB(pics))).push(d); else (rtp || (rtp = new Rtp(pics))).push(d);
    });
    s.bind(this.port, () => { try { s.setRecvBufferSize(4 << 20); } catch {} this.emit('status', 'Waiting for video on port ' + this.port + '…'); });
  }
  stop() { const s = this.s; this.s = null; if (s) try { s.close(); } catch {} }
}

class Rtsp extends EventEmitter {
  constructor(url) { super(); const m = /^rtsp:\/\/(?:([^:@/]*)(?::([^@/]*))?@)?(\[[^\]]+\]|[^:/]+)(?::(\d+))?(\/.*)?$/i.exec(url.trim()); if (!m) throw new Error('That isn’t an rtsp:// address'); this.user = m[1] ? decodeURIComponent(m[1]) : null; this.pass = m[2] ? decodeURIComponent(m[2]) : ''; this.host = m[3]; this.port = +m[4] || 554; this.url = 'rtsp://' + this.host + (m[4] ? ':' + m[4] : '') + (m[5] || '/'); }
  start() { this.on_ = true; this.connect(); }
  stop() { this.on_ = false; clearTimeout(this.retry); this.close(); }
  close() { clearInterval(this.alive); clearTimeout(this.quiet); const s = this.s; this.s = null; if (s) s.destroy(); if (this.udp) { this.udp.forEach(u => { try { u.close(); } catch {} }); this.udp = null; } }
  again(why) { if (!this.on_) return; this.close(); if (why) this.emit('status', why); clearTimeout(this.retry); this.retry = setTimeout(() => this.connect(), 2500); }
  hush() { clearTimeout(this.quiet); this.quiet = setTimeout(() => this.again('The video stopped. Trying again…'), 6000); }
  connect() {
    this.cseq = 0; this.wait = new Map(); this.auth = null; this.sess = null; this.b = Buffer.alloc(0); this.emit('status', 'Connecting to ' + this.host + '…');
    const s = this.s = net.connect(this.port, this.host.replace(/^\[|\]$/g, '')); s.setNoDelay(true);
    s.on('data', d => { if (this.s === s) this.data(d); }); s.on('error', e => { if (this.s === s) this.again('No video at ' + this.host + ' yet (' + (e.code === 'ECONNREFUSED' ? 'nothing is sending there' : 'can’t reach it') + '). Trying again…'); }); s.on('close', () => { if (this.s === s) this.again('The video stopped. Trying again…'); });
    s.on('connect', () => this.play().catch(e => { if (this.s === s) { if (e.stop) { this.on_ = false; this.close(); this.emit('status', e.message, true); } else this.again(e.message + ' Trying again…'); } }));
    this.hush();
  }
  data(d) {
    this.b = this.b.length ? Buffer.concat([this.b, d]) : d;
    while (this.b.length) {
      if (this.b[0] === 0x24) { if (this.b.length < 4) return; const n = this.b.readUInt16BE(2); if (this.b.length < 4 + n) return; if (this.b[1] === 0 && this.rtp) { this.hush(); this.rtp.push(this.b.subarray(4, 4 + n)); } this.b = this.b.subarray(4 + n); continue; }
      const i = this.b.indexOf('\r\n\r\n'); if (i < 0) { if (this.b.length > 65536) this.again('That address didn’t answer as a video source.'); return; }
      const head = this.b.subarray(0, i).toString(), len = +(/^content-length:\s*(\d+)/im.exec(head) || [0, 0])[1]; if (this.b.length < i + 4 + len) return;
      const body = this.b.subarray(i + 4, i + 4 + len).toString(); this.b = this.b.subarray(i + 4 + len);
      const cs = +(/^cseq:\s*(\d+)/im.exec(head) || [0, 0])[1], w = this.wait.get(cs); if (w) { this.wait.delete(cs); w({ code: +(/^RTSP\/\S+ (\d+)/.exec(head) || [0, 0])[1], head, body }); }
    }
  }
  sign(method, uri) {
    const a = this.auth; if (!a || this.user == null) return '';
    if (a.basic) return 'Authorization: Basic ' + Buffer.from(this.user + ':' + this.pass).toString('base64') + '\r\n';
    const md = x => crypto.createHash('md5').update(x).digest('hex'), h1 = md(this.user + ':' + a.realm + ':' + this.pass), h2 = md(method + ':' + uri);
    return `Authorization: Digest username="${this.user}", realm="${a.realm}", nonce="${a.nonce}", uri="${uri}", response="${md(h1 + ':' + a.nonce + ':' + h2)}"\r\n`;
  }
  ask(method, uri, extra = '', second) {
    return new Promise((ok, no) => {
      const n = ++this.cseq, s = this.s; if (!s) return no(new Error('Closed.'));
      const t = setTimeout(() => { this.wait.delete(n); no(new Error('It didn’t answer.')); }, 5000);
      this.wait.set(n, r => { clearTimeout(t);
        if (r.code === 401 && !second) { const g = /^www-authenticate:\s*digest (.*)$/im.exec(r.head), f = (k, x) => (new RegExp(k + '="([^"]*)"', 'i').exec(x) || [])[1]; if (this.user == null) return no(Object.assign(new Error('This video needs a user name and password: rtsp://name:password@address'), { stop: true })); this.auth = g ? { realm: f('realm', g[1]), nonce: f('nonce', g[1]) } : { basic: true }; return this.ask(method, uri, extra, true).then(ok, no); }
        if (r.code === 401) return no(Object.assign(new Error('The user name or password for the video is wrong.'), { stop: true }));
        ok(r); });
      s.write(`${method} ${uri} RTSP/1.0\r\nCSeq: ${n}\r\nUser-Agent: AeroNav\r\n${this.sess ? 'Session: ' + this.sess + '\r\n' : ''}${this.sign(method, uri)}${extra}\r\n`);
    });
  }
  async play() {
    await this.ask('OPTIONS', this.url);
    const d = await this.ask('DESCRIBE', this.url, 'Accept: application/sdp\r\n'); if (d.code === 404) throw new Error('There’s no video at that address.'); if (d.code !== 200) throw new Error('It said no (' + d.code + ').');
    const base = (/^content-base:\s*(\S+)/im.exec(d.head) || /^content-location:\s*(\S+)/im.exec(d.head) || [0, this.url])[1], part = d.body.split(/^m=/m).slice(1).find(x => x.startsWith('video')); if (!part) throw new Error('There’s no video in that stream.');
    const c = (/^a=control:(\S+)/m.exec(part) || [0, ''])[1], uri = /^rtsp:/i.test(c) ? c : !c || c === '*' ? this.url : base.replace(/\/?$/, '/') + c.replace(/^\//, '');
    const kind = /H265|HEVC/i.test(part) ? 'h265' : /H264/i.test(part) ? 'h264' : null; if (!kind) throw Object.assign(new Error('That stream isn’t H.264 or H.265. A GStreamer pipeline may be able to show it.'), { stop: true });
    const pics = new Pictures(f => this.emit('frame', f), kind), b64 = x => Buffer.from(x, 'base64');
    for (const m of part.matchAll(/sprop-(?:parameter-sets|vps|sps|pps)=([^;\s]+)/g)) m[1].split(',').forEach(x => { try { pics.nal(b64(x)); } catch {} });
    this.rtp = new Rtp(pics);
    let r = await this.ask('SETUP', uri, 'Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n');
    if (r.code !== 200) { const [a] = await this.udpPorts(); r = await this.ask('SETUP', uri, `Transport: RTP/AVP;unicast;client_port=${a}-${a + 1}\r\n`); if (r.code !== 200) throw new Error('It couldn’t start the video (' + r.code + ').'); }
    const ses = /^session:\s*([^;\s]+)(?:;timeout=(\d+))?/im.exec(r.head); if (ses) this.sess = ses[1];
    const p = await this.ask('PLAY', this.url, 'Range: npt=0.000-\r\n'); if (p.code !== 200) throw new Error('It couldn’t start the video (' + p.code + ').');
    this.emit('status', 'Connected. Waiting for the picture…'); this.alive = setInterval(() => { if (this.s) this.ask('GET_PARAMETER', this.url).catch(() => {}); }, Math.max(5, (ses && +ses[2] || 60) / 2) * 1000);
  }
  async udpPorts() {
    for (let i = 0; i < 20; i++) { const p = 20000 + Math.floor(Math.random() * 15000) * 2, l = [dgram.createSocket('udp4'), dgram.createSocket('udp4')];
      try { await Promise.all(l.map((s, k) => new Promise((ok, no) => { s.once('error', no); s.bind(p + k, ok); }))); l[0].on('message', d => { this.hush(); if (this.rtp) this.rtp.push(d); }); l.forEach(s => s.on('error', () => {})); this.udp = l; return [p]; } catch { l.forEach(s => { try { s.close(); } catch {} }); } }
    throw new Error('No free port for the video.');
  }
}

class Mjpeg extends EventEmitter {
  constructor(url) { super(); this.url = new URL(url.trim()); if (!/^https?:$/.test(this.url.protocol)) throw new Error('That isn’t an http:// address'); }
  start() { this.on_ = true; this.go(); }
  go() {
    const again = why => { if (!this.on_) return; clearTimeout(this.t); if (this.r) this.r.destroy(); this.r = null; this.emit('status', why + ' Trying again…'); this.t = setTimeout(() => this.go(), 2500); };
    this.emit('status', 'Connecting to ' + this.url.host + '…'); const auth = this.url.username ? decodeURIComponent(this.url.username) + ':' + decodeURIComponent(this.url.password) : undefined;
    const r = this.r = (this.url.protocol === 'https:' ? https : http).get(this.url, { auth, timeout: 6000 }, res => { if (res.statusCode !== 200) return again('It said no (' + res.statusCode + ').'); const j = new Jpegs(f => this.emit('frame', f)); res.on('data', d => j.push(d)); res.on('end', () => this.r === r && again('The video stopped.')); res.on('error', () => this.r === r && again('The video stopped.')); });
    r.on('timeout', () => this.r === r && again('No video.')); r.on('error', () => this.r === r && again('Can’t reach ' + this.url.host + '.'));
  }
  stop() { this.on_ = false; clearTimeout(this.t); const r = this.r; this.r = null; if (r) r.destroy(); }
}

/** GStreamer's launcher, wherever it is: installed, or the copy Mission Planner downloaded */
function findGst() {
  const exe = process.platform === 'win32' ? 'gst-launch-1.0.exe' : 'gst-launch-1.0', e = process.env, dirs = (e.PATH || '').split(path.delimiter);
  for (const r of [e.GSTREAMER_1_0_ROOT_MSVC_X86_64, e.GSTREAMER_1_0_ROOT_MINGW_X86_64, e.GSTREAMER_1_0_ROOT_X86_64]) if (r) dirs.push(path.join(r, 'bin'));
  if (process.platform === 'win32') for (const d of ['C:\\gstreamer', 'D:\\gstreamer', path.join(e.ProgramFiles || 'C:\\Program Files', 'gstreamer'), path.join(e.ProgramData || 'C:\\ProgramData', 'Mission Planner', 'gstreamer')]) for (const a of ['msvc_x86_64', 'mingw_x86_64', 'x86_64']) dirs.push(path.join(d, '1.0', a, 'bin'));
  return dirs.filter(Boolean).map(d => path.join(d, exe)).find(f => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || '';
}
/** The person's pipeline, with its ending swapped for one that hands us pictures. Never goes through a shell. */
function gstArgs(line) {
  let s = String(line).trim().replace(/^\S*gst-launch-1\.0(\.exe)?\s+/i, '').replace(/^(-[a-z]+\s+)+/i, '');
  const els = s.split(/\s!\s/).map(x => x.trim()).filter(Boolean), sink = x => /^(appsink|fakesink|tcpserversink|filesink|\w*videosink|glimagesink|d3d11videosink|xvimagesink|ximagesink|waylandsink|fpsdisplaysink)\b/i.test(x);
  while (els.length && (sink(els[els.length - 1]) || /^video\/x-raw,?\s*format=/i.test(els[els.length - 1]))) els.pop();
  if (!els.length) throw new Error('The pipeline is empty');
  if (!els.some(x => /^(avenc_mjpeg|jpegenc)\b/.test(x))) els.push('videoconvert', 'jpegenc quality=85');
  els.push('fdsink fd=1');
  return ['-q', ...els.join(' ! ').match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g).map(x => x.replace(/^(\w[\w-]*=)?["'](.*)["']$/, '$1$2'))];
}
class Gst extends EventEmitter {
  constructor(line) { super(); this.args = gstArgs(line); }
  start() {
    const exe = findGst(); if (!exe) { this.emit('status', 'Install GStreamer first (gstreamer.freedesktop.org), then try again. Your other video choices don’t need it.', true); return; }
    this.emit('status', 'Starting the pipeline…'); let err = ''; const j = new Jpegs(f => this.emit('frame', f));
    const c = this.c = spawn(exe, this.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    c.stdout.on('data', d => j.push(d)); c.stderr.on('data', d => { err = (err + d).slice(-2000); }); c.on('error', e => { if (this.c === c) this.emit('status', e.message, true); });
    c.on('exit', () => { if (this.c !== c) return; this.c = null; const m = /ERROR:?\s*(.*)|WARNING: erroneous pipeline: (.*)/.exec(err); this.emit('status', 'GStreamer stopped' + (m ? ': ' + (m[2] || m[1]).slice(0, 200) : '.'), true); });
  }
  stop() { const c = this.c; this.c = null; if (c) try { c.kill(); } catch {} }
}
/** kind + where → a source, or an Error that says what's wrong */
function make(kind, at) {
  if (kind === 'udp') { const p = +at || 5600; if (p < 1024 || p > 65535) throw new Error('Pick a port from 1024 to 65535'); return new UdpVideo(p); }
  if (kind === 'rtsp') return new Rtsp(at); if (kind === 'mjpeg') return new Mjpeg(/^https?:/i.test(at) ? at : 'http://' + at); if (kind === 'gst') return new Gst(at);
  throw new Error('Unknown video source');
}
module.exports = { make, UdpVideo, Rtp, AnnexB, Pictures, Jpegs, gstArgs, findGst, sniff };
