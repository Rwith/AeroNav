'use strict';
// Runs the app page from the newest AeroNav.update, or the one that came with this app. The same file updates the phone
// (tools/mkupdate.py makes it, PageFile.java and PageUpdate.java are the phone's side of this). It is only used if it was
// signed with the AeroNav key, it only takes over when the person asks and nothing is armed, and it has to report that
// it started: if it doesn't within 20 seconds, or twice in a row, the version before it comes back.
const crypto = require('crypto'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const SHELL = 1;                                                              // goes up when the page needs something new from main.js or preload.js
const MAX = 24 << 20, REPO = 'https://github.com/Rwith/AeroNav/', LIST = 'https://api.github.com/repos/Rwith/AeroNav/releases?per_page=30';
const KEY = crypto.createPublicKey({ format: 'der', type: 'spki', key: Buffer.from('MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAphC6YK7IZyQk3zI7H0ntbTZLtF6h3ZkcLcOZ0YnKrFOxOAyJc9JTycgG1NkHiOBoIFJFbW0pNF5bsy9U3uLKl3D7oBluchu5K5tqQNU41+YXMLUyiwwJB/FUcUl8n4wy/9Z9gHuQEqJngtr/fY5QUDtC+3ARbKRKDyX9jDyUgFlquFZ6A5Mysl6v9sMGE78Yo2oJUudvTfBs4RF1jdxgMvxC2uNNF1Jiuc+YqKJF4v0XGH99JdQrrrZ3Zokhk+nMDYOCyZkoE4i7EBQ8Z+/ekcMaESUeX29/61la713FVG/evNRuJnyvSoYKxMQW8/i1/dj3uAULRR2YZXAUJfNiyQIDAQAB', 'base64') });
const bad = () => new Error('The update file is damaged');

function head(b) {
  if (b.length < 12 || b.toString('latin1', 0, 8) !== 'AERONAV1') throw new Error('Not an AeroNav update file');
  const n = b.readUInt32BE(8); if (n < 1 || n > 65536 || b.length < 12 + n) throw bad();
  const h = { v: '', android: 0, pc: 0, list: [], at: 12 + n };
  for (const l of b.toString('utf8', 12, 12 + n).split('\n')) {
    const m = /^(v|android|pc|f)=(.*)$/.exec(l); if (!m) continue;
    if (m[1] === 'v') h.v = m[2]; else if (m[1] === 'f') { const f = /^([A-Za-z0-9_][A-Za-z0-9_.-]*) (\d{1,8})$/.exec(m[2]); if (!f) throw bad(); h.list.push([f[1], +f[2]]); } else h[m[1]] = +m[2];
  }
  if (!/^\d{1,6}(\.\d{1,6}){1,4}$/.test(h.v) || !Number.isInteger(h.android) || !Number.isInteger(h.pc)) throw bad();
  return h;
}
function open(b) {
  const h = head(b), end = b.length - 256; if (end <= h.at) throw bad();
  if (!crypto.verify('sha256', b.subarray(0, end), KEY, b.subarray(end))) throw new Error('This update is damaged or isn’t from AeroNav. Nothing was changed');
  let d; try { d = zlib.gunzipSync(b.subarray(h.at, end), { maxOutputLength: MAX }); } catch { throw bad(); }
  h.files = new Map(); let at = 0; for (const [n, s] of h.list) { if (at + s > d.length) throw bad(); h.files.set(n, d.subarray(at, at += s)); }
  if (!h.files.has('gcs.html') || !h.files.has('pc.js')) throw bad();
  return h;
}
const parts = v => (String(v).match(/\d+/g) || []).map(Number);
function newer(a, b) { const x = parts(a), y = parts(b); if (!x.length) return false; for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; }
const tagV = t => String(t || '').replace(/^\D+/, '');
function pick(list, ext) { let r = null; for (const x of Array.isArray(list) ? list : []) { const a = !x.draft && !x.prerelease && (x.assets || []).find(a => String(a.name).toLowerCase().endsWith(ext)); if (a && (!r || newer(tagV(x.tag_name), tagV(r.rel.tag_name)))) r = { rel: x, url: String(a.browser_download_url || '') }; } return r; }

class PageUp {
  // dir: where updates are kept · app: this app's own files · st/save: {cur, prev, tries, ok, bad} in the settings file · get: fetch
  constructor(o) { Object.assign(this, o); this.base = this.meta(fs.readFileSync(path.join(this.app, 'web', 'gcs.html'), 'utf8')); this.page = null; this.next = null; this.found = null; this.abort = null; }
  meta(s) { return (/<meta name="aeronav" content="([\d.]+)">/.exec(s) || [])[1] || '0'; }
  get v() { return this.page ? this.page.v : this.base; }
  at(v) { return path.join(this.dir, 'AeroNav-' + v + '.update'); }
  read(v) { try { const h = open(fs.readFileSync(this.at(v))); return h.v === v && h.pc <= SHELL ? h : null; } catch { return null; } }   // checked again at every start
  rm(v) { try { fs.unlinkSync(this.at(v)); } catch {} }

  start() {                                                                   // which page to run; counts the start until the page confirms it
    const s = this.st; this.page = null;
    for (let i = 0; i < 3 && s.cur; i++) {
      if (!newer(s.cur, this.base)) { [s.cur, s.prev].forEach(v => v && this.rm(v)); Object.assign(s, { cur: '', prev: '', bad: '', tries: 0, ok: true }); break; }   // a newer app was installed
      const h = (s.tries || 0) < (s.ok ? 4 : 2) ? this.read(s.cur) : null;
      if (h) { this.page = h; s.tries = (s.tries || 0) + 1; break; }
      this.back();
    }
    this.save(); return !this.page || !!s.ok;                                 // true: nothing to wait for
  }
  back() { const s = this.st, was = s.cur, had = s.prev && newer(s.prev, this.base) && fs.existsSync(this.at(s.prev)); Object.assign(s, { bad: was, cur: had ? s.prev : '', prev: '', tries: 0, ok: true }); this.rm(was); this.save(); }
  ready(v) { const s = this.st; if (!this.page || v !== this.page.v) return; Object.assign(s, { tries: 0, ok: true }); this.save(); try { for (const f of fs.readdirSync(this.dir)) if (/^AeroNav-.*\.update$/.test(f) && f !== path.basename(this.at(s.cur)) && f !== path.basename(this.at(s.prev || '-')) && !(this.next && f === path.basename(this.at(this.next)))) fs.unlinkSync(path.join(this.dir, f)); } catch {} }
  install(b) {                                                                // '' or what's wrong with it
    try {
      const h = open(b);
      if (h.pc > SHELL) return 'This update needs the new AeroNav installer first';
      if (!newer(h.v, this.v)) return 'You already have ' + this.v + ', and this file is ' + h.v;
      fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(this.at(h.v) + '.part', b); fs.renameSync(this.at(h.v) + '.part', this.at(h.v));
      this.next = h.v; return '';
    } catch (e) { return e.code ? 'Couldn’t save the update: ' + e.code : e.message; }
  }
  take() { if (!this.next || !this.read(this.next)) return false; const s = this.st; Object.assign(s, { prev: s.cur || '', cur: this.next, tries: 0, ok: false }); this.next = null; this.save(); return true; }
  info() { return JSON.stringify({ shell: SHELL, v: this.v, base: this.base, bad: this.st.bad || '', ok: !this.page || !!this.st.ok, kind: this.found ? this.found.kind : 'page' }); }

  file(name) {                                                                // a page file, from the update or from this app
    if (this.page) return this.page.files.get(name) || null;
    try { return fs.readFileSync(name.startsWith('pc.') ? path.join(this.app, name) : path.join(this.app, 'web', name)); } catch { return null; }
  }
  extras() { const l = this.page ? [...this.page.files.keys()] : fs.readdirSync(this.app); return l.filter(n => /^pc\..*(js|css)$/.test(n)).sort((a, b) => (b === 'pc.js') - (a === 'pc.js') || a.localeCompare(b)); }

  async load(url, part, step) {
    if (!url.startsWith(REPO) && !this.test) throw new Error('Not an AeroNav address');
    const c = this.abort = new AbortController(), t = setTimeout(() => c.abort(), part ? 8000 : 300000);
    try {
      const r = await this.get(url, { signal: c.signal, headers: { accept: 'application/octet-stream' } }); if (!r.ok) throw new Error('Download failed: HTTP ' + r.status);
      const total = +r.headers.get('content-length') || 0, l = []; let n = 0, last = -1;
      for await (const d of r.body) { l.push(Buffer.from(d)); n += d.length; if (part && n >= 16384) break; if (n > MAX) throw new Error('The update file is too big'); const p = total ? Math.min(100, Math.floor(n * 100 / total)) : 0; if (step && p !== last) step(last = p); }
      if (!part && total && n < total && !r.headers.get('content-encoding')) throw new Error('The download stopped early');
      return Buffer.concat(l);
    } catch (e) { throw c.signal.aborted ? new Error(this.stopped ? 'Cancelled' : 'No answer from GitHub') : e; } finally { clearTimeout(t); this.abort = null; }
  }
  async check() {                                                             // null: up to date
    const c = new AbortController(), t = setTimeout(() => c.abort(), 8000); let l; this.found = null;
    try { const r = await this.get(this.list || LIST, { signal: c.signal, headers: { accept: 'application/vnd.github+json' } }); if (r.status === 404) return null; if (!r.ok) throw new Error('GitHub returned HTTP ' + r.status); l = await r.json(); } catch (e) { throw c.signal.aborted ? new Error('No answer from GitHub') : e; } finally { clearTimeout(t); }
    const p = pick(l, '.update'); if (!p || !newer(tagV(p.rel.tag_name), this.v)) return null;
    const h = head(await this.load(p.url, true)); if (!newer(h.v, this.v) || h.v === this.st.bad) return null;
    const e = h.pc > SHELL ? pick(l, '.exe') : null; if (h.pc > SHELL && !e) return null;
    return this.found = e ? { kind: 'setup', v: tagV(e.rel.tag_name), rel: e.rel } : { kind: 'page', v: h.v, rel: p.rel, url: p.url };
  }
  async download(step) { this.stopped = false; if (!this.found || this.found.kind !== 'page') throw new Error('No update to download'); const e = this.install(await this.load(this.found.url, false, step)); if (e) throw new Error(e); return this.next; }
  cancel() { this.stopped = true; if (this.abort) this.abort.abort(); }
}
module.exports = { PageUp, SHELL, open, head, newer, pick };
