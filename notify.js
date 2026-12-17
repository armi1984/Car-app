// Уведомления о сроках: ТО, документы, гарантии. Работает и в приложении, и в фоне (sw.js).
const Notify = (() => {
  const DAY = 86400000;
  const SOON_DAYS = 14, SOON_KM = 500, REPEAT_OVER_DAYS = 7;

  function dueItems(data, today) {
    const { cars = [], entries = [], reminders = [], docs = [] } = data;
    const out = [];
    const add = (id, st, text) => { if (st.status === 'over' || st.status === 'soon') out.push({ id, status: st.status, text }); };
    for (const c of cars.filter(c => !c.sold)) {
      const es = entries.filter(e => e.carId === c.id);
      const odo = Calc.currentOdo(c, es);
      const name = cars.length > 1 ? ` — ${c.name}` : '';
      for (const r of reminders.filter(r => r.carId === c.id)) add(r.id, Calc.reminderStatus(r, odo, today, SOON_DAYS, SOON_KM), `${r.title}${name}`);
      for (const d of docs.filter(d => d.expires && d.carId === c.id)) add(d.id, Calc.reminderStatus({ dueDate: d.expires }, odo, today, SOON_DAYS), `Документ: ${d.title}${name}`);
    }
    for (const d of docs.filter(d => d.expires && !d.carId)) add(d.id, Calc.reminderStatus({ dueDate: d.expires }, 0, today, SOON_DAYS), `Документ: ${d.title}`);
    return out;
  }

  // Показывает одно общее уведомление о новых сроках. «Скоро» — один раз, «пора» — раз в неделю.
  async function check(today, show, force = false) {
    const settings = await DB.getKV('settings', null);
    if (!force && (!settings || !settings.notifications)) return 0;
    const [cars, entries, reminders, docs] = await Promise.all(['cars', 'entries', 'reminders', 'docs'].map(s => DB.getAll(s)));
    const items = dueItems({ cars, entries, reminders, docs }, today);
    const log = await DB.getKV('notifyLog', {});
    const fresh = items.filter(i => {
      const last = log[`${i.id}:${i.status}`];
      if (!last) return true;
      return i.status === 'over' && (new Date(today) - new Date(last)) / DAY >= REPEAT_OVER_DAYS;
    });
    if (!fresh.length) return 0;
    for (const i of fresh) log[`${i.id}:${i.status}`] = today;
    await DB.setKV('notifyLog', log);
    const over = fresh.some(i => i.status === 'over');
    await show(over ? 'Пора заняться машиной' : 'Скоро по машине', {
      body: fresh.map(i => `${i.status === 'over' ? '❗' : '•'} ${i.text}`).join('\n'),
      icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'car-reminders', lang: 'ru',
    });
    return fresh.length;
  }

  return { dueItems, check };
})();
