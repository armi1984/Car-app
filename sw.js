importScripts('db.js', 'calc.js', 'notify.js');

// Работа без интернета: файлы приложения сохраняются в телефоне.
// При наличии интернета всегда берётся свежая версия, поэтому обновления приходят сами.
// Номер должен совпадать с APP_BUILD в app.js
const CACHE = 'car-app-build-17';
const FILES = ['./', 'index.html', 'vendor/capacitor/capacitor.js', 'native.js', 'styles.css', 'db.js', 'calc.js', 'notify.js', 'ocr.js', 'gdrive.js', 'gps.js', 'app.js', 'vendor/maplibre/maplibre-gl.js', 'vendor/maplibre/maplibre-gl.css', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});

// Фоновая проверка сроков (Chrome, установленное приложение): примерно раз в день
self.addEventListener('periodicsync', e => {
  if (e.tag === 'check-reminders') e.waitUntil(Notify.check(Calc.toISO(new Date()), (t, o) => self.registration.showNotification(t, o)));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => ws.length ? ws[0].focus() : clients.openWindow('./')));
});
