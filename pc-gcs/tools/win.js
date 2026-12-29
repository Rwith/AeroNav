// Windows installer without Wine: electron-builder makes the app folder, makensis packs it. npm run dist:win
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const root = path.join(__dirname, '..'), run = (c, a, o) => execFileSync(c, a, Object.assign({ stdio: 'inherit', cwd: root }, o));
run(process.execPath, [path.join(__dirname, 'sync.js')]); run('npx', ['electron-builder', '--win', 'dir', '--publish', 'never']);
const src = path.join(root, 'dist/win-unpacked'); fs.rmSync(path.join(src, 'resources/elevate.exe'), { force: true });
const cache = path.join(process.env.ELECTRON_BUILDER_CACHE || path.join(os.homedir(), '.cache/electron-builder')), find = d => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const p = path.join(d, e.name); if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (e.name === 'makensis' && /linux/.test(p)) return p; } return null; };
const nsis = process.env.MAKENSIS || find(cache) || 'makensis'; let kb = 0; const size = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); e.isDirectory() ? size(p) : kb += fs.statSync(p).size / 1024; }); size(src);
const list = path.join(root, 'dist/files.nsh'); fs.writeFileSync(list, fs.readdirSync(src, { withFileTypes: true }).filter(e => e.isFile()).map(e => `  Delete "$INSTDIR\\${e.name}"`).join('\n') + '\n');
const ver = /<meta name="aeronav" content="([\d.]+)">/.exec(fs.readFileSync(path.join(root, 'app/web/gcs.html'), 'utf8'))[1];   // the same number as the phone app
const out = path.join(root, `dist/AeroNav_${ver}_Setup.exe`), dir = process.env.NSISDIR || path.resolve(path.dirname(nsis), fs.existsSync(path.join(path.dirname(nsis), '../Include')) ? '..' : '../share/nsis');
run(nsis, ['-V2', `-DVERSION=${ver}`, `-DSRC=${src}`, `-DOUT=${out}`, `-DICON=${path.join(root, 'app/icon.ico')}`, `-DSIZEKB=${Math.round(kb)}`, `-DLIST=${list}`, path.join(__dirname, 'installer.nsi')], { env: Object.assign({}, process.env, { NSISDIR: dir }) });
console.log(out, (fs.statSync(out).size / 1e6).toFixed(1) + ' MB');
