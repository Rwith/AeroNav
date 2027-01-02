'use strict';
// Telemetry in and out. Same rules as the Android app: Wi-Fi (UDP) until a USB aircraft has really been heard.
const dgram = require('dgram'), dns = require('dns'), os = require('os'), { EventEmitter } = require('events');
const { HeartbeatFinder } = require('./mav');

/** Every network this PC is on (Wi-Fi to the radio, home Wi-Fi, Ethernet, …) */
const nets = () => Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal)
  .map(i => ({ ip: i.address.split('.').map(Number), m: i.netmask.split('.').map(Number) })).filter(i => i.m[3] !== 255);   // a /32 (VPN): nothing to broadcast to
const broadcasts = () => [...new Set(nets().map(({ ip, m }) => ip.map((v, k) => (v & m[k]) | (~m[k] & 255)).join('.')))];

// Places a radio on its own Wi-Fi can be, besides the address in Connection: the first address of every network this PC is on
// (10.0.0.1 for the ELRS backpack, 192.168.4.1 and the like for others), and the backpack by its name on the home Wi-Fi.
const firsts = () => [...new Set(nets().map(({ ip, m }) => ip.map((v, k) => (v & m[k]) | (k === 3 ? 1 : 0)).join('.')))];
const BACKPACK = 'elrs_txbp.local';

// USB IDs that are certainly a flight controller. The rest (radios, ELRS modules, other boards) is listened to as well, see Probe.
const FC_USB = [['1209', /^574[01]$/], ['2dae', /./], ['26ac', /./], ['3162', /./], ['1fc9', /^001c$/]];
const isNot = p => /^(2c99|27b1)$/i.test(p.vendorId || '');                     // 3D printers: opening the port stops the print
const isFc = p => FC_USB.some(([v, p2]) => (p.vendorId || '').toLowerCase() === v && p2.test((p.productId || '').toLowerCase()));

const BAUDS = [57600, 115200, 460800, 921600, 230400];

/**
 * Listens on a USB serial device until an aircraft is heard, at whatever speed it talks, then hands the open port to Link.
 * It never sends anything. Quiet: it keeps waiting (a radio says nothing until the aircraft has power). Talking, but not an
 * aircraft at any speed: it lets go of the port, so other programs can have it, until the device is plugged in again.
 */
class Probe {
  constructor(link, p, first) {
    Object.assign(this, { link, p, i: 0, tried: 0, bytes: 0, at: Date.now(), f: new HeartbeatFinder(), done: false });
    this.bauds = [...new Set([first, ...BAUDS].filter(Boolean))];
    const sp = this.sp = new link.Serial({ path: p.path, baudRate: this.bauds[0], autoOpen: false });
    sp.open(err => {
      if (this.done) { if (!err) sp.close(() => {}); return; }
      if (err) return this.end(/access denied|busy|lock/i.test(err.message) ? 'busy' : 'error', err);
      sp.set({ dtr: true, rts: true }, () => {});                 // both, together: that doesn't restart an ESP32, one of them would
      this.at = Date.now(); this.timer = setInterval(() => this.tick(), 300);
    });
    sp.on('data', d => {
      if (this.done) return; this.bytes += d.length;
      if (!this.f.feed(d)) return;
      this.stop(false); link._adopt(sp, p, this.bauds[this.i], d);
    });
    sp.on('close', () => this.end('gone')); sp.on('error', e => this.end('error', e));
  }
  tick() {
    if (!this.bytes) { this.at = Date.now(); return; }            // nothing at all yet: any speed is as good as another
    const wait = this.f.frames >= 3 ? 9000 : 2600;                // MAVLink going by: a heartbeat is on its way
    if (Date.now() - this.at < wait * (this.link.fast || 1)) return;
    if (++this.tried >= this.bauds.length) return this.end('other');
    this.i = (this.i + 1) % this.bauds.length; this.bytes = 1; this.f = new HeartbeatFinder(); this.at = Date.now();
    this.sp.update({ baudRate: this.bauds[this.i] }, () => {});   // same open port, so the board on the other end isn't restarted
  }
  stop(close) { if (this.done) return; this.done = true; clearInterval(this.timer); this.sp.removeAllListeners('data'); this.sp.removeAllListeners('close'); this.sp.removeAllListeners('error'); if (close) { this.sp.on('error', () => {}); try { if (this.sp.isOpen) this.sp.close(() => {}); } catch {} } }
  end(why, err) { if (this.done) return; this.stop(true); this.link._probed(this, why, err); }
}

class Link extends EventEmitter {
  constructor(cfg) {
    super();
    this.cfg = cfg;                       // { ip, recv, send, baud }
    this.peers = new Map();               // "ip:port" → { ip, port }
    this.finders = new Map();
    this.beats = 0; this.asks = 0; this.udp = null; this.udpState = ''; this.port = null; this.usbHeard = false; this.ports = [];
    this.probes = new Map();              // path → Probe
    this.skip = new Map();                // path → 'other' (not an aircraft) or 'hand' (closed by the person): until it's unplugged; or a time to try again
    this.found = '';                      // the backpack's address on the home Wi-Fi
    this.usbErr = '';
  }

  // ── Wi-Fi ──
  startUdp() {
    this.stopUdp();
    if (this.usbHeard) return;
    const s = this.udp = dgram.createSocket({ type: 'udp4' });
    s.on('error', e => {
      if (this.udp !== s) return;
      this.udpState = e.code === 'EADDRINUSE' ? 'Port ' + this.cfg.recv + ' is in use. Close Mission Planner or QGroundControl.' : e.message;
      this.emit('state');
      try { s.close(); } catch {}
      this.udp = null;
      this.udpTimer = setTimeout(() => this.startUdp(), 3000);
    });
    s.on('message', (d, r) => {
      const src = r.address + ':' + r.port;
      let f = this.finders.get(src); if (!f) this.finders.set(src, f = new HeartbeatFinder());
      if (!this.peers.has(src) && f.feed(d)) {
        const first = !this.peers.size;
        this.peers.set(src, { ip: r.address, port: r.port, at: 0 });   // only real aircraft become somewhere to send to
        if (first) this.emit('up', r.address);
        this.emit('state');
      }
      const p = this.peers.get(src); if (p) p.at = Date.now();
      this.emit('data', d, src);
    });
    s.bind(this.cfg.recv, () => { if (this.udp !== s) return; try { s.setBroadcast(true); } catch {} this.udpState = ''; this.emit('state'); });
  }
  stopUdp() {
    clearTimeout(this.udpTimer);
    const s = this.udp; this.udp = null; this.peers.clear(); this.finders.clear();
    if (s) try { s.close(); } catch {}
  }
  setConfig(ip, recv, send) { Object.assign(this.cfg, { ip, recv, send }); this.startUdp(); }

  _udp(d, ip, port) { const s = this.udp; if (s) try { s.send(d, port, ip, () => {}); } catch {} }   // no route yet: the next one may get through
  _toPeers(d) {
    for (const p of this.peers.values()) {
      this._udp(d, p.ip, p.port);
      if (p.port !== this.cfg.send) this._udp(d, p.ip, this.cfg.send);        // some bridges listen only on the configured port
    }
  }
  /** Commands: one copy to each aircraft */
  send(d) {
    this._usb(d); if (this.usbHeard) return;
    if (this.peers.size) this._toPeers(d); else this._udp(d, this.cfg.ip, this.cfg.send);
  }
  /** Our once-a-second heartbeat: to everyone until an aircraft is found, then every 5th only */
  beacon(d) {
    this._usb(d); if (this.usbHeard) return;
    // Gone quiet for a while: maybe this PC changed Wi-Fi. Look everywhere again
    for (const [k, p] of this.peers) if (Date.now() - p.at > 12000) { this.peers.delete(k); this.finders.delete(k); this.emit('state'); }
    if (!this.peers.size || ++this.beats % 5 === 0) for (const b of broadcasts()) this._udp(d, b, this.cfg.send);
    if (this.peers.size) { this._toPeers(d); return; }
    if (++this.asks % 5 === 1) dns.lookup(BACKPACK, 4, (e, ip) => { this.found = e ? '' : ip; });
    for (const ip of new Set([this.cfg.ip, this.found, ...firsts()])) if (ip) this._udp(d, ip, this.cfg.send);
  }

  // ── USB serial ── anything plugged in is listened to (Probe); the first with an aircraft on it takes over from Wi-Fi
  watchUsb() {
    this.Serial = this.Serial || require('serialport').SerialPort;
    const look = async () => {
      let l = []; try { l = await (this.list ? this.list() : this.Serial.list()); } catch (e) { if (!/ENOENT/.test(e.message)) this.usbErr = e.message; }
      this.ports = l.filter(p => p.vendorId || /USB|ACM/i.test(p.path)).map(p => ({ path: p.path, fc: isFc(p), no: isNot(p), id: [p.vendorId, p.productId, p.serialNumber].join(':'), name: p.friendlyName || [p.manufacturer, p.path].filter(Boolean).join(' · ') }));
      const here = k => this.ports.some(p => p.path === k);
      for (const k of this.skip.keys()) if (!here(k)) this.skip.delete(k);                        // unplugged: a fresh start
      for (const [k, b] of this.probes) if (!here(k)) { b.stop(true); this.probes.delete(k); }
      if (!this.skip.size && !this.port) this.usbErr = '';
      this._listen();
    };
    look(); this.usbTimer = setInterval(look, 1500);
  }
  _listen() {
    if (!this.port) for (const p of this.ports) {
      const s = this.skip.get(p.path); if (p.no || this.probes.has(p.path) || (s && !(typeof s === 'number' && Date.now() > s))) continue;
      this.skip.delete(p.path); this.probes.set(p.path, new Probe(this, p, (this.cfg.bauds || {})[p.id] || (p.fc ? 115200 : this.cfg.baud)));
    }
    this._tell();
  }
  _tell() { const s = JSON.stringify(this.state()); if (s !== this.told) { this.told = s; this.emit('state'); } }
  _probed(b, why, err) {
    this.probes.delete(b.p.path);
    this.skip.set(b.p.path, why === 'other' ? 'other' : Date.now() + 4000);
    if (why === 'busy') this.usbErr = 'Another program is using ' + b.p.path + '. Close it and AeroNav connects.'; else if (why === 'error' && err) this.usbErr = err.message;
    this._tell();
  }
  _quiet() { for (const b of this.probes.values()) b.stop(true); this.probes.clear(); }
  _adopt(sp, p, baud, d) {
    this.probes.delete(p.path); this._quiet(); this.closeUsb(false);
    this.cfg.bauds = Object.assign({}, this.cfg.bauds, { [p.id]: baud }); this.emit('learned');
    this.port = sp; this.portPath = p.path; this.usbErr = ''; this._attach(sp, p.path);
    this.usbHeard = true; this.stopUdp(); this.emit('usb', true); this.emit('state'); this.emit('data', d, 'usb');
  }
  /** The Connect button: this device at this speed, whatever it says */
  openUsb(path, baud) {
    this.Serial = this.Serial || require('serialport').SerialPort;
    this._quiet(); this.closeUsb(false); this.skip.delete(path);
    const sp = new this.Serial({ path, baudRate: baud, autoOpen: false }); this.port = sp; this.usbErr = ''; this.portPath = path;
    const gone = this._attach(sp, path);
    sp.open(err => {
      if (err) return gone(err);
      if (this.port !== sp) { sp.close(() => {}); return; }
      sp.set({ dtr: true, rts: true }, () => {}); this.emit('state');
    });
  }
  _attach(sp, path) {
    const f = new HeartbeatFinder();
    const gone = err => {
      if (this.port !== sp) return;
      this.port = null;
      if (err) { this.usbErr = /access denied|busy|lock/i.test(err.message) ? 'Another program is using ' + path + '. Close it and AeroNav connects.' : err.message; this.skip.set(path, Date.now() + 4000); }
      const heard = this.usbHeard; this.usbHeard = false;
      if (heard) { this.emit('usb', false); this.startUdp(); }
      this.emit('state');
    };
    sp.on('data', d => {
      if (this.port !== sp) return;
      if (!this.usbHeard) {
        if (!f.feed(d)) return;                                   // nothing from this port reaches the page until it's an aircraft
        this.usbHeard = true; this.stopUdp(); this.emit('usb', true); this.emit('state');
      }
      this.emit('data', d, 'usb');
    });
    sp.on('close', () => gone(null)); sp.on('error', e => { try { sp.close(() => {}); } catch {} gone(e); });
    return gone;
  }
  /** byHand: stays off until it's unplugged or connected again */
  closeUsb(byHand, path) {
    const b = byHand && this.probes.get(path); if (b) { b.stop(true); this.probes.delete(path); this.skip.set(path, 'hand'); this.emit('state'); return; }
    const sp = this.port; if (!sp) return;
    if (byHand) this.skip.set(this.portPath, 'hand');
    this.port = null;
    const heard = this.usbHeard; this.usbHeard = false;
    try { if (sp.isOpen) sp.close(() => {}); } catch {}
    if (heard) { this.emit('usb', false); this.startUdp(); }
    this.emit('state');
  }
  _usb(d) { const p = this.port; if (p && p.isOpen && p.writableLength < 65536) p.write(d); }

  // ── Antenna tracker: its own socket, so it works with USB telemetry too ──
  tracker(host, port, d) {
    if (!(port > 0 && port < 65536)) return;
    if (!this.trk) { this.trk = dgram.createSocket('udp4'); this.trkUp = false; this.trk.on('error', () => { try { this.trk.close(); } catch {} this.trk = null; this.trkUp = false; }); this.trk.bind(0, () => { try { this.trk.setBroadcast(true); } catch {} this.trkUp = true; }); return; }
    if (this.trkUp) for (const h of host === 'bcast' ? broadcasts() : [host]) try { this.trk.send(d, port, h, () => {}); } catch {}
  }

  state() {
    return { ip: this.cfg.ip, recv: this.cfg.recv, send: this.cfg.send, udp: this.udpState, peers: [...this.peers.keys()], ports: this.ports.map(p => Object.assign({ st: this.port && this.portPath === p.path ? 'on' : this.probes.has(p.path) ? 'listen' : typeof this.skip.get(p.path) === 'string' ? this.skip.get(p.path) : '' }, p)), usb: this.port ? this.portPath : '', heard: this.usbHeard, err: this.usbErr, baud: this.cfg.baud };
  }
  stop() { clearInterval(this.usbTimer); this._quiet(); if (this.trk) try { this.trk.close(); } catch {} this.closeUsb(false); this.stopUdp(); }
}
module.exports = { Link, Probe, broadcasts, firsts, isFc };
