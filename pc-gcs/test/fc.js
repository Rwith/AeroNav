// The simulated ArduPilot from the page's own tests, on a real UDP socket (or anything with send / on data)
const dgram = require('dgram'), fs = require('fs'), vm = require('vm');
function makeFc(out, setup) {
  const w = { setInterval, setTimeout, clearInterval, clearTimeout, console, Date, Math, performance, atob, btoa, localStorage: { getItem: () => null, setItem() {} }, crypto: require('crypto').webcrypto, TextEncoder, URL, Uint8Array, DataView };
  w.window = w; w.document = { addEventListener() {}, visibilityState: 'visible' }; w.onUdpData = b => out(Buffer.from(b, 'base64')); Object.assign(w, { TextDecoder, TextEncoder }); vm.createContext(w);
  vm.runInContext(fs.readFileSync(require('path').join(__dirname, 'fcsim.js'), 'utf8'), w); if (setup) setup(w);
  return { w, sim: w.__sim, rx: d => w.window.Android.sendToVehicles ? w.window.Android.sendToVehicles(d.toString('base64')) : w.window.Android.sendBroadcast(d.toString('base64')) };
}
function udpFc(port, to) { const s = dgram.createSocket('udp4'); let peer = null, n = 0; const fc = makeFc(d => { if (peer) s.send(d, peer.port, peer.address); }); s.on('message', (d, r) => { peer = r; n++; fc.rx(d); }); s.bind(port); fc.sock = s; Object.defineProperty(fc, 'got', { get: () => n }); return fc; }
module.exports = { makeFc, udpFc };
