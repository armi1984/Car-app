// Запись поездки по GPS, пока программа открыта. Расстояние и деление на город/трассу по скорости.
const GpsTrip = (() => {
  const KEY = 'gpsTrack';
  let hwKmh = 70;           // быстрее этого считаем трассой (меняется в настройках)
  const MAX_ACC = 50;       // точки с погрешностью больше 50 м не берём
  const MAX_MS = 70;        // скачок быстрее 250 км/ч — ошибка GPS
  let watchId = null, lock = null, onUpdate = null;

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
  const store = t => localStorage.setItem(KEY, JSON.stringify(t));
  const clear = () => { stop(); localStorage.removeItem(KEY); };
  const active = () => !!load();
  const running = () => watchId != null;

  const rnd5 = x => Math.round(x * 1e5) / 1e5;

  function meters(a, b) {
    const R = 6371000, r = x => x * Math.PI / 180;
    const dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  // Добавить точку к поездке. Возвращает поездку (изменённую или ту же).
  function addPoint(t, p) {
    if (p.acc != null && p.acc > MAX_ACC) return t;
    if (!t.last) { t.last = p; t.first = { lat: p.lat, lon: p.lon, t: p.t }; t.pts = [[rnd5(p.lat), rnd5(p.lon)]]; return t; }
    const d = meters(t.last, p), dt = (p.t - t.last.t) / 1000;
    if (dt <= 0) return t;
    const v = d / dt;
    if (v > MAX_MS) return t;
    // Дрожание на месте: сдвиг меньше погрешности не считаем
    if (d < Math.max(5, (p.acc || 10) * 0.5)) { if (dt > 5) t.last = { ...t.last, t: p.t }; return t; }
    const kmh = p.speed != null && dt < 30 ? p.speed * 3.6 : v * 3.6;
    const km = d / 1000;
    if (kmh >= hwKmh) t.hw += km; else t.city += km;
    // Для раскраски карты: сколько из пути до следующей точки маршрута — трасса
    t.seg = t.seg || { km: 0, hw: 0 }; t.seg.km += km; if (kmh >= hwKmh) t.seg.hw += km;
    if (dt > 60) t.gapSec += dt; // экран гас или пропал сигнал: участок посчитан по прямой
    else if (kmh > (t.maxKmh || 0) && kmh < 250) t.maxKmh = kmh;
    t.last = p;
    // Точки маршрута для карты: не чаще чем через 25 м, не больше 1500 штук
    t.pts = t.pts || [];
    const lp = t.pts[t.pts.length - 1];
    if (!lp || meters({ lat: lp[0], lon: lp[1] }, p) >= 25) {
      // Третье число: 1 — участок до этой точки ехали по трассе, 0 — по городу
      t.pts.push([rnd5(p.lat), rnd5(p.lon), t.seg.hw * 2 >= t.seg.km ? 1 : 0]);
      t.seg = { km: 0, hw: 0 };
      if (t.pts.length > 1500) t.pts = t.pts.filter((_, i) => i % 2 === 0 || i === t.pts.length - 1);
    }
    return t;
  }

  function start(cb) {
    let t = load();
    if (!t) { t = { startedAt: Date.now(), city: 0, hw: 0, gapSec: 0, last: null }; store(t); }
    resume(cb);
    return t;
  }

  function resume(cb) {
    onUpdate = cb || onUpdate;
    if (watchId != null) return;
    const feed = p => {
      const t = addPoint(load() || { startedAt: Date.now(), city: 0, hw: 0, gapSec: 0, last: null }, p);
      store(t);
      if (onUpdate) onUpdate(t, null);
    };
    const fail = err => { if (onUpdate) onUpdate(load(), err); };
    if (typeof Native !== 'undefined' && Native.is) {
      // APK: запись в фоне, экран можно гасить и открыть навигатор
      watchId = 'native';
      Native.watch(feed, e => fail({ code: e && e.code === 'NOT_AUTHORIZED' ? 1 : 2 })).then(id => { if (watchId === 'native') watchId = id; else Native.unwatch(id); }).catch(() => { watchId = null; fail({ code: 1 }); });
      return;
    }
    if (!navigator.geolocation) return;
    watchId = navigator.geolocation.watchPosition(pos => {
      const c = pos.coords;
      feed({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, speed: c.speed, t: pos.timestamp || Date.now() });
    }, fail, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    keepAwake();
  }

  function stop() {
    if (watchId != null && typeof Native !== 'undefined' && Native.is) Native.unwatch(watchId === 'native' ? null : watchId);
    else if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    if (lock) { lock.release().catch(() => {}); lock = null; }
  }

  // Экран не гаснет, пока идёт запись (браузер не пишет GPS при выключенном экране)
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !lock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch (e) { /* нет поддержки */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && watchId != null) keepAwake(); });

  const setHwKmh = v => { if (v > 0) hwKmh = v; };
  const getHwKmh = () => hwKmh;
  return { load, start, resume, stop, clear, active, running, addPoint, meters, setHwKmh, getHwKmh };
})();
if (typeof module !== 'undefined') module.exports = GpsTrip;
