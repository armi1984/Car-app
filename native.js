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
  const Geo = plugin('BackgroundGeolocation'), Fs = plugin('Filesystem'), Share = plugin('Share'), Auth = plugin('DriveAuth'), Upd = plugin('CapacitorUpdater'), Apk = plugin('ApkUpdate'), Car = plugin('CarTrips');

  // Адрес, где лежит последняя версия APK и её номер сборки
  const UPDATE_BASE = 'https://armi1984.github.io/Car-app/apk/';
  const PLAY_URL = 'https://play.google.com/store/apps/details?id=io.github.armi1984.carapp';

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

  // Обновления. version.json: build — номер программы, web — архив с программой (обновление без APK),
  // apkBuild — с какой сборки нужен новый APK (когда менялась Android-часть), file — сам APK.
  let nativeBuild = null;
  async function getNativeBuild() {
    if (nativeBuild == null) {
      try { nativeBuild = parseInt(((await Upd.getBuiltinVersion()).version || '').replace(/\D/g, ''), 10) || 0; } catch (e) { nativeBuild = 0; }
    }
    return nativeBuild;
  }
  async function checkUpdate(build) {
    const r = await fetch(`${UPDATE_BASE}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('нет связи');
    const v = await r.json();
    if (!(v.build > build)) return null;
    const nb = await getNativeBuild();
    // Версия из Google Play (с Build 26 в ней нет модуля ApkUpdate): Android-часть обновляется только через Play
    const store = nb >= 26 && !!(cap.isPluginAvailable && !cap.isPluginAvailable('ApkUpdate'));
    if (store && (v.apkBuild || 0) > nb) return (v.playBuild || 0) > nb ? { ...v, needApk: true, store: true, url: PLAY_URL } : null;
    const needApk = !v.web || !v.checksum || (v.apkBuild || 0) > nb;
    const apkUrl = UPDATE_BASE + (v.file || 'car-app.apk') + '?v=' + v.build;
    // С Build 22 в APK есть свой модуль ApkUpdate: скачивает APK и сразу открывает окно «Обновить приложение?»
    return { ...v, needApk, apkUrl, inApp: nb >= 22, url: needApk ? apkUrl : UPDATE_BASE + v.web };
  }
  // Скачать новую программу и сразу перезапуститься в ней. Данные не трогаются.
  async function applyWeb(u) {
    const b = await Upd.download({ url: u.url, version: String(u.build), checksum: u.checksum });
    await Upd.set({ id: b.id });
  }
  // Скачать новый APK внутри программы и открыть системное окно установки (одно нажатие «Обновить»)
  async function installApk(u, onProgress) {
    let sub = null;
    try { if (onProgress && Apk.addListener) sub = await Apk.addListener('progress', p => onProgress(p.percent)); } catch (e) { /* без процентов */ }
    try { await Apk.install({ url: u.apkUrl, sha256: u.apkChecksum || '' }); }
    finally { try { if (sub) Promise.resolve(sub.remove()).catch(() => {}); } catch (e) { /* ничего */ } }
  }
  // С Build 23: поездки по Bluetooth, ярлык «Поездка» и ежедневная копия в Google Диск (модуль CarTrips)
  const hasTrips = async () => is && (await getNativeBuild()) >= 23;
  // С Build 29: пауза поездки (служба записи, уведомление, виджет)
  const hasPause = async () => is && (await getNativeBuild()) >= 29;
  const trips = new Proxy({}, { get: (_, m) => async o => {
    if (!(await hasTrips())) throw Object.assign(new Error('нужен новый APK'), { code: 'OLD_APK' });
    return Car[m](o || {});
  } });
  // При каждом запуске: сообщить, что программа запустилась нормально (иначе откат), и проверить обновления
  async function startup(build) {
    if (!is) return null;
    try { await Upd.notifyAppReady(); } catch (e) { /* старый APK без модуля обновлений */ }
    try { return await checkUpdate(build); } catch (e) { return null; }
  }

  // Вход Google средствами Android для копии в Google Диск
  async function driveToken() {
    try { return (await Auth.authorize()).accessToken; }
    catch (e) {
      const c = String(e.code || '');
      if (c === 'CANCELED' || c === '12501' || c === '16') throw new Error('окно входа закрыто');
      if (c === '10') throw new Error('Google не узнал приложение: проверьте Android-клиент в Google Cloud (пакет и SHA-1)');
      if (c === '7') throw new Error('нет интернета');
      throw new Error(e.message || 'не удалось войти в Google');
    }
  }
  const driveSignOut = (token, email) => Auth.signOut({ token, email }).catch(() => {});

  return { is, startup, applyWeb, installApk, hasTrips, hasPause, trips, driveToken, driveSignOut, watch, unwatch, openSettings, shareFile, checkUpdate };
})();
