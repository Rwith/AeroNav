'use strict';
// AeroNav for PC. The app itself is the same page as on Android (app/web/gcs.html, copied by tools/sync.js); this
// file gives it what Android gives it there: telemetry over Wi-Fi and USB, files, notifications. app/pc.* is the PC layout.
const { app, BrowserWindow, ipcMain, net, protocol, session, dialog, shell, powerSaveBlocker, Notification, Menu } = require('electron');
const fs = require('fs'), path = require('path');
const { Link } = require('./link'), { Files } = require('./files'), vid = require('./vid'), { PageUp } = require('./pageup');

const ORIGIN = 'aeronav://app';
app.setPath('userData', process.env.AERONAV_DATA || path.join(app.getPath('appData'), 'AeroNav GCS'));   // the folder keeps its first name, so settings survive the app's rename
app.commandLine.appendSwitch('enable-speech-dispatcher');                   // voices on Linux
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([{ scheme: 'aeronav', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// ── Settings of this PC (window, link, folder) ──
const cfgFile = () => path.join(app.getPath('userData'), 'pc.json');
let cfg = {};
const saveCfg = () => { try { fs.writeFileSync(cfgFile(), JSON.stringify(cfg, null, 1)); } catch {} };
function loadCfg() { try { cfg = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch { cfg = {}; } cfg.link = Object.assign({ ip: '10.0.0.1', recv: 14550, send: 14555, baud: 57600 }, cfg.link); }
const folder = () => cfg.folder || process.env.AERONAV_DOCS || path.join(app.getPath('documents'), 'AeroNav');

let win = null, link = null, files = null, rec = null, wake = null, awake = false, linked = false;
const S = v => String(v == null ? '' : v);
const say = (...a) => { if (win && !win.isDestroyed()) win.webContents.send('ev', ...a); };

// ── The page: files next to it, plus the PC layout added at the end ──
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const { words } = require('./app/words');
function serve(req) {
  const u = new URL(req.url), name = path.basename(decodeURIComponent(u.pathname)) || 'gcs.html';
  if (u.host !== 'app') return new Response('', { status: 404 });
  let body = pu.file(name); if (!body) return new Response('', { status: 404 });
  if (name === 'gcs.html') {
    let w = []; try { w = JSON.parse(pu.file('pc.words.json')); } catch {}
    const s = words(body.toString('utf8'), w), at = s.lastIndexOf('</body>');
    body = s.slice(0, at) + pu.extras().map(n => n.endsWith('.css') ? `<link rel="stylesheet" href="${n}">` : `<script src="${n}"></script>`).join('') + '\n' + s.slice(at);
  }
  return new Response(body, { headers: { 'content-type': TYPES[path.extname(name)] || 'application/octet-stream', 'cache-control': 'no-store' } });
}

// ── Which page: the one that came with the app, or a newer AeroNav.update (pageup.js) ──
let pu = null;
function loadPage() {
  vidStop(); if (rec) { rec.s.end(); rec = null; } armed = linked = false; setAwake(); BrowserWindow.getAllWindows().forEach(w => { if (w !== win) w.destroy(); });
  const sure = pu.start(), v = pu.v;
  win.loadURL(ORIGIN + '/gcs.html');
  if (!sure) setTimeout(() => { if (win && pu.v === v && !pu.st.ok) { pu.back(); loadPage(); } }, +process.env.AERONAV_WAIT || 20000);
}

function setAwake() {                                                        // screen stays on while an aircraft is connected or a log downloads
  const want = awake || linked;
  if (want && wake == null) wake = powerSaveBlocker.start('prevent-display-sleep');
  if (!want && wake != null) { powerSaveBlocker.stop(wake); wake = null; }
}

function createWindow() {
  const b = cfg.win || {};
  win = new BrowserWindow({ width: b.width || 1440, height: b.height || 900, x: b.x, y: b.y, minWidth: 1000, minHeight: 640, backgroundColor: '#111418', title: 'AeroNav', icon: path.join(__dirname, 'app', 'icon.png'), show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } });
  win.setMenuBarVisibility(false); win.on('page-title-updated', e => e.preventDefault());
  if (b.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  const keep = () => { if (win.isDestroyed() || win.isFullScreen()) return; cfg.win = Object.assign(win.isMaximized() ? cfg.win || {} : win.getBounds(), { max: win.isMaximized() }); clearTimeout(keep.t); keep.t = setTimeout(saveCfg, 500); };
  win.on('resize', keep); win.on('move', keep);
  win.on('close', e => {
    if (armed && !process.env.AERONAV_TEST) {
      const r = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Keep it open', 'Close anyway'], defaultId: 0, cancelId: 0, message: 'The aircraft is armed', detail: 'Closing AeroNav stops telemetry on this PC. The aircraft keeps flying in its current mode.' });
      if (r === 0) { e.preventDefault(); return; }
    }
    saveCfg();
  });
  win.on('closed', () => { win = null; BrowserWindow.getAllWindows().forEach(w => w.destroy()); });
  win.webContents.on('before-input-event', (e, k) => { if (k.type === 'keyDown' && k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  // Nothing but our own page is ever loaded here. The one window it may open is the video for a second screen.
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url, frameName }) => frameName === 'aeronav-video' && (url === 'about:blank' || url === '')
    ? { action: 'allow', overrideBrowserWindowOptions: { width: 1280, height: 720, title: 'AeroNav video', icon: path.join(__dirname, 'app', 'icon.png'), backgroundColor: '#000000', autoHideMenuBar: true, webPreferences: { backgroundThrottling: false } } } : { action: 'deny' });
  win.webContents.on('did-create-window', w => { w.setMenuBarVisibility(false); w.webContents.on('before-input-event', (e, k) => { if (k.type === 'keyDown' && k.key === 'F11') w.setFullScreen(!w.isFullScreen()); if (k.type === 'keyDown' && k.key === 'Escape' && w.isFullScreen()) w.setFullScreen(false); }); });
  win.webContents.on('render-process-gone', (e, d) => { if (pu.page && d.reason !== 'clean-exit' && win && !win.isDestroyed()) loadPage(); });
  loadPage();
}

// ── What the page asks for (preload.js) ──
let armed = false;
const mine = e => win && e.sender === win.webContents;                        // only our page may ask
const on = (ch, f) => ipcMain.on(ch, (e, ...a) => { if (mine(e)) f(...a); });
const sync = (ch, f) => ipcMain.on(ch, (e, ...a) => { let r = null; if (mine(e)) try { r = f(...a); } catch { r = null; } e.returnValue = r; });

on('ready', () => { const c = cfg.link; link.startUdp(); say('ready', c.ip, c.recv, c.send); say('state', link.state()); });
on('send', b64 => link.send(Buffer.from(b64, 'base64')));
on('beacon', b64 => link.beacon(Buffer.from(b64, 'base64')));
on('config', (ip, recv, send) => {
  const port = (n, d) => Number.isInteger(n) && n > 0 && n < 65536 ? n : d;
  link.setConfig(/^[\w.-]{1,253}$/.test(ip) ? ip : cfg.link.ip, port(recv, 14550), port(send, 14555)); saveCfg();
});
sync('get-config', () => [cfg.link.ip, cfg.link.recv, cfg.link.send].join(','));
sync('version', () => pu.v);
// Updates: found on GitHub or picked as a file, checked here, and only used once the page asks and nothing is armed
const upd = (st, x) => say('upd', st, x);
on('upd-check', async () => { try { const f = await pu.check(); if (f) say('upd-found', f.v, S(f.rel.body)); else upd('up-to-date', pu.v); } catch (e) { upd('error', e.message); } });
on('upd-start', async () => { try { upd('ready', await pu.download(p => upd('downloading', p))); } catch (e) { upd('error', e.message); } });
on('upd-cancel', () => pu.cancel());
sync('upd-info', () => pu.found ? JSON.stringify(pu.found.rel) : '');
sync('pg-info', () => pu.info()); sync('pg-install', b => pu.install(Buffer.from(S(b), 'base64')));
sync('pg-go', () => { if (armed || !pu.take()) return false; setImmediate(loadPage); return true; });
on('pg-ready', v => pu.ready(v));
on('usb-open', (p, baud) => { if (!link.ports.some(x => x.path === p) && !process.env.AERONAV_TEST) return; cfg.link.baud = +baud || 57600; saveCfg(); link.openUsb(p, cfg.link.baud); });
on('usb-close', p => link.closeUsb(true, p));
on('tracker', (host, port, b64) => link.tracker(host, port, Buffer.from(b64, 'base64')));
on('linked', (v, a) => { linked = !!v; armed = !!a; setAwake(); });
on('awake', v => { awake = !!v; setAwake(); });
let note = null;
on('notify', (title, text) => { if (note) { note.close(); note = null; } if (title && Notification.isSupported()) { note = new Notification({ title, body: text }); note.on('click', () => { if (win) { win.show(); win.focus(); } }); note.show(); } });
on('url', u => { if (/^https:\/\/github\.com\//.test(u)) shell.openExternal(u); });
on('maps', (la, lo) => { if (isFinite(la) && isFinite(lo)) shell.openExternal('https://www.google.com/maps/search/?api=1&query=' + (+la) + ',' + (+lo)); });
on('full', () => win.setFullScreen(!win.isFullScreen()));

on('save-as', async (name, text) => {
  let ok = false; try { const r = process.env.AERONAV_SAVE ? { filePath: process.env.AERONAV_SAVE } : await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), path.basename(name)) }); if (r.filePath) { fs.writeFileSync(r.filePath, text); ok = true; } } catch {}
  say('file', 1, ok, name, '');
});
on('open-file', async () => {
  let ok = false, name = '', text = '';
  try { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Missions', extensions: ['waypoints', 'txt', 'mission'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.filePaths[0] && fs.statSync(r.filePaths[0]).size < 4e6) { name = path.basename(r.filePaths[0]); text = fs.readFileSync(r.filePaths[0], 'utf8'); ok = true; } } catch {}
  say('file', 2, ok, name, text);
});
on('pick-folder', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: folder() }); if (r.filePaths[0]) { cfg.folder = r.filePaths[0]; saveCfg(); } say('folder', folder()); });
on('show-folder', () => { fs.mkdirSync(folder(), { recursive: true }); shell.openPath(folder()); });
sync('folder', () => folder());
sync('f-write', (n, t) => files.write(n, t)); sync('f-list', () => files.list()); sync('f-read', n => files.read(n));
sync('log-open', n => files.logOpen(n)); sync('log-write', (o, b) => files.logWrite(o, b)); sync('log-close', k => files.logClose(k));
// Video recording: written as it comes, so a crash or a flat laptop battery loses a second, not the flight
sync('rec-open', name => { fs.mkdirSync(folder(), { recursive: true }); const f = files.at(name); rec = { f, s: fs.createWriteStream(f) }; rec.s.on('error', () => { rec = null; say('rec-failed'); }); return f; });
on('rec-write', d => { if (rec) rec.s.write(Buffer.from(d)); });
on('rec-close', () => { if (rec) rec.s.end(); rec = null; });

// ── Network video ── port 5600 is always listened to (that's where OpenIPC, OpenHD and most senders go), so it just appears
let src = null, srcAuto = false, wantVid = false, told = 0;
function vidStop() { const s = src; src = null; if (s) { s.removeAllListeners(); s.stop(); } }
function vidStart(kind, at, auto) {
  vidStop(); srcAuto = !!auto; told = 0;
  try { src = vid.make(kind, at); } catch (e) { say('vs', e.message, true, auto); return; }
  const s = src; let live = false;
  s.on('frame', f => { if (src !== s) return; if (srcAuto && !wantVid) { if (Date.now() - told > 2000) { told = Date.now(); say('vfound', s.port); } return; } if (!live) { live = true; say('vs', '', false, srcAuto); } say('vf', f.kind, f.key, f.codec, f.data); });
  s.on('status', (t, stop) => { if (src !== s) return; live = false; say('vs', t, !!stop, srcAuto); });
  s.start();
}
on('vid-start', (kind, at) => vidStart(S(kind), S(at), false));
on('vid-auto', () => vidStart('udp', process.env.AERONAV_VPORT || '5600', true));
on('vid-want', v => { wantVid = !!v; });
sync('gst', () => vid.findGst());


app.setAppUserModelId('com.aeronav.gcs.pc');                                  // Windows needs it for notifications
app.whenReady().then(() => {
  loadCfg(); cfg.page = cfg.page || {};
  pu = new PageUp({ dir: app.getPath('userData'), app: path.join(__dirname, 'app'), st: cfg.page, save: saveCfg, get: (u, o) => net.fetch(u, o), test: !!process.env.AERONAV_TEST, list: process.env.AERONAV_TEST && process.env.AERONAV_LIST });
  files = new Files(folder); link = new Link(cfg.link);
  Menu.setApplicationMenu(null);
  protocol.handle('aeronav', serve);
  const ses = session.defaultSession, ok = (wc, p) => !!win && wc === win.webContents && ['media', 'notifications', 'fullscreen', 'clipboard-sanitized-write'].includes(p);
  ses.setPermissionRequestHandler((wc, p, cb) => cb(ok(wc, p))); ses.setPermissionCheckHandler((wc, p) => ok(wc, p));
  link.on('data', (d, src) => say('data', d.toString('base64'), src));
  link.on('up', ip => say('up', ip));
  link.on('usb', v => say('usb', v));
  link.on('state', () => say('state', link.state()));
  link.on('learned', saveCfg);
  if (process.env.AERONAV_TEST && process.env.AERONAV_PORTS) link.list = async () => JSON.parse(fs.readFileSync(process.env.AERONAV_PORTS, 'utf8'));
  link.watchUsb();
  createWindow();
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { vidStop(); if (link) link.stop(); app.quit(); });
