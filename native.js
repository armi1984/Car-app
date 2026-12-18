// Связь с Android, когда программа запущена как APK. В браузере Native.is = false и ничего не делает.
const Native = (() => {
  const cap = window.Capacitor;
  const is = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  // registerPlugin даёт vendor/capacitor/capacitor.js; без него — прямые вызовы моста
  const plugin = name => {
    if (!is) return null;
    try { if (cap.registerPlugin) return cap.registerPlugin(name); } catch (e) { /* ниже запасной путь */ }
    return new Proxy({}, { get: (_, m) => m === 'addWatcher'
      ? (o, cb) => Promise.resolve(cap.nativeCallback(name, m, o, cb))
      : o => cap.nativePromise(name, m, o || {}) });
  };
  const Geo = plugin('BackgroundGeolocation'), Fs = plugin('Filesystem'), Share = plugin('Share');

  // Адрес, где лежит последняя версия APK и её номер сборки
  const UPDATE_BASE = 'https://armi1984.github.io/Car-app/apk/';

  // Запись GPS в фоне: в шторке висит уведомление, работает при погашенном экране
  async function watch(onPoint, onError) {
    return Geo.addWatcher({
      backgroundTitle: 'Идёт запись поездки',
      backgroundMessage: 'Учёт автомобиля считает километры. Нажмите, чтобы открыть.',
      requestPermissions: true, stale: false, distanceFilter: 10,
    }, (loc, err) => {
      if (err) return onError && onError(err);
      if (loc) onPoint({ lat: loc.latitude, lon: loc.longitude, acc: loc.accuracy, speed: loc.speed, t: loc.time || Date.now() });
    });
  }
  const unwatch = id => id && Geo.removeWatcher({ id }).catch(() => {});
  const openSettings = () => Geo && Geo.openSettings().catch(() => {});

  // Сохранить файл и предложить, куда отправить (Диск, Telegram, почта...)
  async function shareFile(name, text) {
    const r = await Fs.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    await Share.share({ title: name, files: [r.uri], dialogTitle: 'Куда сохранить копию?' });
  }

  async function checkUpdate(build) {
    const r = await fetch(`${UPDATE_BASE}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('нет связи');
    const v = await r.json();
    return v.build > build ? { ...v, url: UPDATE_BASE + (v.file || 'car-app.apk') } : null;
  }

  return { is, watch, unwatch, openSettings, shareFile, checkUpdate };
})();
