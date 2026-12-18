// Копирует файлы веб-версии в www/ — оттуда Capacitor берёт их в APK
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'www');
const ITEMS = ['index.html', 'styles.css', 'db.js', 'calc.js', 'notify.js', 'ocr.js', 'gdrive.js', 'gps.js', 'app.js', 'native.js', 'manifest.webmanifest', 'icons', 'vendor'];
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const it of ITEMS) fs.cpSync(path.join(root, it), path.join(out, it), { recursive: true });
console.log('www готов');
