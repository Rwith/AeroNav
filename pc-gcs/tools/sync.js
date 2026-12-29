// Copies the app page from the Android project, so both apps always run the same one. PC-only code lives in app/pc.*
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '../../android-gcs/app/src/main/assets'), dst = path.join(__dirname, '../app/web');
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src)) if (f !== 'minimap.html') fs.copyFileSync(path.join(src, f), path.join(dst, f));
console.log('page copied:', (fs.statSync(path.join(dst, 'gcs.html')).size / 1024).toFixed(0) + ' kB');
