'use strict';
// The page calls the same functions as on Android (window.Android). Left out on purpose: the phone
// notification, and speech (the page uses the PC's own voices when Android.speak isn't there).
const { contextBridge, ipcRenderer: ipc } = require('electron');
const S = v => String(v == null ? '' : v), tell = (...a) => ipc.send(...a), ask = (...a) => ipc.sendSync(...a);
contextBridge.exposeInMainWorld('Android', {
  sendToVehicles: b => tell('send', S(b)), sendBytes: b => tell('send', S(b)), sendBroadcast: b => tell('beacon', S(b)),
  setConfig: (ip, r, s) => tell('config', S(ip), +r, +s), getConfig: () => ask('get-config'), getAppVersion: () => ask('version'),
  trackerSend: (h, p, b) => tell('tracker', S(h), +p, S(b)), linkBeat: () => {}, setLinkState: () => {}, splashDone: () => {},
  keepAwake: v => tell('awake', !!v), notifyDone: (t, x) => tell('notify', S(t), S(x)), openUrl: u => tell('url', S(u)), openMaps: (a, b) => tell('maps', +a, +b),
  saveFile: (n, t) => tell('save-as', S(n), S(t)), openFile: () => tell('open-file'),
  pickBackupFolder: () => tell('pick-folder'), backupFolder: () => ask('folder'), backupWrite: (n, t) => !!ask('f-write', S(n), S(t)), backupList: () => S(ask('f-list')), backupRead: n => S(ask('f-read', S(n))),
  checkForUpdates: () => tell('upd-check'), startUpdate: () => tell('upd-start'), cancelUpdate: () => tell('upd-cancel'), getUpdateInfo: () => S(ask('upd-info')),
  pageInfo: () => S(ask('pg-info')), pageInstall: b => S(ask('pg-install', S(b))), pageGo: () => !!ask('pg-go'), pageReady: v => tell('pg-ready', S(v)),
  logOpen: n => S(ask('log-open', S(n))), logWrite: (o, b) => !!ask('log-write', +o, S(b)), logClose: k => S(ask('log-close', !!k))
});
contextBridge.exposeInMainWorld('PC', {
  on: f => ipc.on('ev', (e, ...a) => f(...a)), ready: () => tell('ready'), linked: (v, a) => tell('linked', !!v, !!a),
  usbOpen: (p, b) => tell('usb-open', S(p), +b), usbClose: p => tell('usb-close', S(p)), showFolder: () => tell('show-folder'), full: () => tell('full'),
  vidStart: (k, a) => tell('vid-start', S(k), S(a)), vidAuto: () => tell('vid-auto'), vidWant: v => tell('vid-want', !!v), gst: () => S(ask('gst')),
  recOpen: n => S(ask('rec-open', S(n))), recWrite: d => tell('rec-write', d), recClose: () => tell('rec-close')
});
