'use strict';
// Flight backups and flight-controller logs, in one ordinary folder (Documents/AeroNav unless changed).
const fs = require('fs'), path = require('path');
class Files {
  constructor(getDir) { this.dir = getDir; this.log = null; }
  // Names come from the page (and partly from the aircraft): keep them to a plain file name inside the folder
  at(name) { const n = path.basename(String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')).replace(/^\.+/, '_'); return path.join(this.dir(), n || '_'); }
  write(name, text) { try { fs.mkdirSync(this.dir(), { recursive: true }); const f = this.at(name); fs.writeFileSync(f + '.part', text); fs.renameSync(f + '.part', f); return true; } catch { return false; } }
  read(name) { try { return fs.readFileSync(this.at(name), 'utf8'); } catch { return ''; } }
  list() {
    try { return fs.readdirSync(this.dir()).filter(n => !n.endsWith('.part')).map(n => { let s; try { s = fs.statSync(path.join(this.dir(), n)); } catch { return ''; } return s.isFile() ? n + '\t' + s.size + '\t' + Math.round(s.mtimeMs) + '\n' : ''; }).join(''); } catch { return ''; }
  }
  // Written as .part and renamed when complete, so a half-downloaded log never looks like a good one
  logOpen(name) { this.logClose(false); try { fs.mkdirSync(this.dir(), { recursive: true }); const f = this.at(name); this.log = { f, fd: fs.openSync(f + '.part', 'w') }; return this.dir(); } catch { this.log = null; return ''; } }
  logWrite(ofs, b64) { const l = this.log; if (!l) return false; try { const b = Buffer.from(b64, 'base64'); let n = 0; while (n < b.length) n += fs.writeSync(l.fd, b, n, b.length - n, ofs + n); return true; } catch { return false; } }
  logClose(keep) {
    const l = this.log; this.log = null; if (!l) return '';
    try { fs.closeSync(l.fd); if (keep) { fs.renameSync(l.f + '.part', l.f); return this.dir(); } fs.unlinkSync(l.f + '.part'); } catch {}
    return '';
  }
}
module.exports = { Files };
