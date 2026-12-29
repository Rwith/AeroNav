// Linux AppImage, named with the page's version like everything else. npm run dist:linux
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), run = (c, a) => execFileSync(c, a, { stdio: 'inherit', cwd: root });
run(process.execPath, [path.join(__dirname, 'sync.js')]); run('npx', ['electron-builder', '--linux', '--publish', 'never']);
const ver = /<meta name="aeronav" content="([\d.]+)">/.exec(fs.readFileSync(path.join(root, 'app/web/gcs.html'), 'utf8'))[1];
fs.renameSync(path.join(root, 'dist/AeroNav_Linux.AppImage'), path.join(root, `dist/AeroNav_${ver}_Linux.AppImage`));
