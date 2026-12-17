// Расчёты: расход топлива, статус напоминаний, статистика. Без работы с экраном.
const Calc = (() => {
  const DAY = 86400000;

  function byDateOdo(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.odo || 0) - (b.odo || 0);
  }

  // Расход по методу «от полного бака до полного бака».
  // Возвращает { perFill: Map(id -> л/100км), avg: л/100км | null }
  // opts: type ('fuel' | 'charge'), qty ('liters' | 'kwh'), kind ('main' | 'gas')
  function fuelConsumption(entries, opts = {}) {
    const type = opts.type || 'fuel', qty = opts.qty || 'liters', kind = opts.kind;
    const fills = entries.filter(e => e.type === type && e.odo > 0 && e[qty] > 0 && (!kind || (e.fuelKind || 'main') === kind)).sort(byDateOdo);
    const perFill = new Map();
    let lastFull = null;
    let litersSince = 0;
    let totalL = 0, totalKm = 0;
    for (const f of fills) {
      if (lastFull) litersSince += f[qty];
      if (f.full) {
        if (lastFull && f.odo > lastFull.odo && litersSince > 0) {
          // Пройдено: сумма поездок между заправками, а если поездок не записывали — по одометру
          const t = tripsBetween(entries, lastFull.odo, f.odo);
          const km = t.n ? t.km : f.odo - lastFull.odo;
          perFill.set(f.id, litersSince / km * 100);
          totalL += litersSince; totalKm += km;
        }
        lastFull = f; litersSince = 0;
      }
    }
    return { perFill, avg: totalKm > 0 ? totalL / totalKm * 100 : null };
  }

  // Поездки, сделанные между двумя показаниями одометра
  function tripsBetween(entries, fromOdo, toOdo) {
    let km = 0, city = 0, hw = 0, n = 0;
    for (const e of entries) {
      if (e.type !== 'trip' || !(e.distance > 0) || e.startOdo == null || e.odo == null) continue;
      if (e.startOdo >= fromOdo - 0.5 && e.odo <= toOdo + 0.5) { km += e.distance; city += e.cityKm || 0; hw += e.hwKm || 0; n++; }
    }
    return { km, city, hw, n };
  }

  // Для формы заправки: что пройдено с прошлой полной заправки и какой получится расход
  function fillPreview(entries, opts, odo, amountNow, full, excludeId) {
    const type = opts.type || 'fuel', qty = opts.qty || 'liters', kind = opts.kind;
    const fills = entries.filter(e => e.id !== excludeId && e.type === type && e.odo > 0 && e.odo <= odo && (!kind || (e.fuelKind || 'main') === kind)).sort(byDateOdo);
    let prev = null;
    for (const f of fills) if (f.full) prev = f;
    if (!prev) return null;
    let since = 0;
    for (const f of fills) if (f.odo > prev.odo && !f.full) since += f[qty] || 0;
    const t = tripsBetween(entries, prev.odo, odo);
    const km = t.n ? t.km : odo - prev.odo;
    const total = since + (amountNow || 0);
    return { prev, ...t, km, byOdo: !t.n, per: full && km > 0 && amountNow > 0 ? total / km * 100 : null };
  }

  function currentOdo(car, entries) {
    let m = car && car.purchaseOdo ? Number(car.purchaseOdo) : 0;
    for (const e of entries) if (e.odo > m) m = e.odo;
    if (car && car.manualOdo && car.manualOdo.odo > m) m = car.manualOdo.odo;
    return m;
  }

  function addMonths(iso, months) {
    const d = new Date(iso + 'T00:00:00');
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return toISO(d);
  }

  function toISO(d) {
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // Когда напоминание сработает: по дате и/или по пробегу.
  function reminderDue(r) {
    let dueDate = r.dueDate || null;
    let dueOdo = r.dueOdo ? Number(r.dueOdo) : null;
    if (r.intervalMonths && r.lastDate) dueDate = addMonths(r.lastDate, Number(r.intervalMonths));
    if (r.intervalKm && r.lastOdo != null && r.lastOdo !== '') dueOdo = Number(r.lastOdo) + Number(r.intervalKm);
    return { dueDate, dueOdo };
  }

  // status: 'over' | 'soon' | 'ok' | 'none'
  function reminderStatus(r, odoNow, today, soonDays = 30, soonKm = 1000) {
    const { dueDate, dueOdo } = reminderDue(r);
    if (!dueDate && !dueOdo) return { status: 'none', dueDate, dueOdo };
    const t = new Date(today + 'T00:00:00').getTime();
    let daysLeft = null, kmLeft = null;
    if (dueDate) daysLeft = Math.round((new Date(dueDate + 'T00:00:00').getTime() - t) / DAY);
    if (dueOdo) kmLeft = dueOdo - odoNow;
    let status = 'ok';
    if ((daysLeft != null && daysLeft < 0) || (kmLeft != null && kmLeft < 0)) status = 'over';
    else if ((daysLeft != null && daysLeft <= soonDays) || (kmLeft != null && kmLeft <= soonKm)) status = 'soon';
    // Порядок для сортировки: чем ближе срок, тем меньше число
    const rank = Math.min(daysLeft != null ? daysLeft : 1e9, kmLeft != null ? kmLeft / 50 : 1e9);
    return { status, dueDate, dueOdo, daysLeft, kmLeft, rank };
  }

  function sum(list) { return list.reduce((s, e) => s + (Number(e.amount) || 0), 0); }

  function inPeriod(e, from, to) { return (!from || e.date >= from) && (!to || e.date <= to); }

  function byCategory(entries, catOf) {
    const m = new Map();
    for (const e of entries) {
      const c = catOf(e);
      m.set(c, (m.get(c) || 0) + (Number(e.amount) || 0));
    }
    return [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  }

  function monthly(entries, monthsBack, today) {
    const d = new Date(today + 'T00:00:00');
    const out = [];
    for (let i = monthsBack - 1; i >= 0; i--) {
      const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const key = toISO(m).slice(0, 7);
      out.push({ key, total: sum(entries.filter(e => e.date && e.date.slice(0, 7) === key)) });
    }
    return out;
  }

  function costPerKm(entries, car) {
    const withOdo = entries.filter(e => e.odo > 0);
    if (withOdo.length < 2) return null;
    const odos = withOdo.map(e => e.odo);
    const km = Math.max(...odos) - Math.min(...odos);
    if (km <= 0) return null;
    return sum(entries) / km;
  }

  function parseNum(v) {
    if (v == null) return null;
    const s = String(v).replace(/\s/g, '').replace(',', '.');
    if (s === '') return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  return { fuelConsumption, tripsBetween, fillPreview, currentOdo, addMonths, toISO, reminderDue, reminderStatus, sum, inPeriod, byCategory, monthly, costPerKm, parseNum };
})();
if (typeof module !== 'undefined') module.exports = Calc;
