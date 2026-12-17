// Учёт автомобиля — основной код приложения.
'use strict';

// Номер сборки: увеличивается на 1 при каждом изменении приложения.
const APP_BUILD = 2;
const APP_VERSION = `Build ${APP_BUILD}`;

// ---------- Справочники ----------
const TYPES = {
  fuel: { ico: '⛽', name: 'Заправка' },
  expense: { ico: '💳', name: 'Расход' },
  service: { ico: '🛠️', name: 'ТО' },
  repair: { ico: '🔧', name: 'Ремонт' },
};
const EXPENSE_CATS = ['Мойка', 'Парковка', 'Платная дорога', 'Штраф', 'Шиномонтаж', 'Страховка', 'Налог', 'Техосмотр', 'Запчасти и аксессуары', 'Кредит', 'Прочее'];
const FUEL_TYPES = ['Бензин', 'Дизель', 'Газ', 'Электро', 'Гибрид'];
const REMINDER_TEMPLATES = [
  { title: 'Замена масла и масляного фильтра', intervalKm: 10000, intervalMonths: 12 },
  { title: 'Воздушный фильтр', intervalKm: 20000, intervalMonths: 24 },
  { title: 'Салонный фильтр', intervalKm: 15000, intervalMonths: 12 },
  { title: 'Свечи зажигания', intervalKm: 30000, intervalMonths: 36 },
  { title: 'Тормозная жидкость', intervalMonths: 24 },
  { title: 'Антифриз', intervalKm: 60000, intervalMonths: 48 },
  { title: 'Ремень ГРМ', intervalKm: 90000, intervalMonths: 60 },
  { title: 'Страховка', byDate: true },
  { title: 'Техосмотр', byDate: true },
  { title: 'Переобувка шин', byDate: true },
];
const CURRENCIES = ['₪', '₽', '$', '€', '₴', '₸', 'BYN'];

// ---------- Состояние ----------
const S = {
  cars: [], entries: [], reminders: [], docs: [],
  settings: { currency: '₪', theme: 'auto', customCats: [], lastBackup: null, carId: null },
  tab: 'home', logFilter: 'all', logSearch: '', statsPeriod: 'year',
};

// ---------- Помощники ----------
const $ = sel => document.querySelector(sel);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => Calc.toISO(new Date());
const h = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = Calc.parseNum;
const fmtNum = (n, d = 0) => n == null || isNaN(n) ? '—' : Number(n).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
const money = n => n == null || isNaN(n) ? '—' : `${Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ${S.settings.currency}`;
const km = n => n == null || isNaN(n) ? '—' : `${fmtNum(n)} км`;
const fmtDate = iso => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
const monthName = key => new Date(key + '-01T00:00:00').toLocaleString('ru-RU', { month: 'long', year: 'numeric' });
const shortMonth = key => new Date(key + '-01T00:00:00').toLocaleString('ru-RU', { month: 'short' }).replace('.', '');

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2500);
}

const car = () => S.cars.find(c => c.id === S.settings.carId) || null;
const carEntries = () => S.entries.filter(e => e.carId === S.settings.carId);
const carReminders = () => S.reminders.filter(r => r.carId === S.settings.carId);
const carDocs = () => S.docs.filter(d => d.carId === S.settings.carId || !d.carId);
const odoNow = () => Calc.currentOdo(car(), carEntries());
const expenseCats = () => [...EXPENSE_CATS.slice(0, -1), ...S.settings.customCats, 'Прочее'];
const entryCat = e => e.type === 'expense' ? (e.category || 'Прочее') : TYPES[e.type].name === 'Заправка' ? 'Топливо' : TYPES[e.type].name;

async function saveSettings() { await DB.setKV('settings', S.settings); }

async function save(store, obj) {
  const list = S[store];
  const i = list.findIndex(x => x.id === obj.id);
  if (i >= 0) list[i] = obj; else list.push(obj);
  await DB.put(store, obj);
}

async function remove(store, id) {
  S[store] = S[store].filter(x => x.id !== id);
  await DB.del(store, id);
}

// ---------- Фото: сжимаем, чтобы не занимать много места ----------
function readPhoto(file, maxSide = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось прочитать фото')); };
    img.src = url;
  });
}

// ---------- Нижняя шторка (формы) ----------
function openSheet(html, onReady) {
  $('#sheetBody').innerHTML = html;
  $('#sheet').classList.remove('hidden');
  $('#sheetBody').scrollTop = 0;
  if (onReady) onReady($('#sheetBody'));
}
function closeSheet() { $('#sheet').classList.add('hidden'); $('#sheetBody').innerHTML = ''; }

// Поле формы
function field(name, label, value, opts = {}) {
  const type = opts.type || 'text';
  const v = value == null ? '' : value;
  const attrs = `name="${name}" ${opts.required ? 'required' : ''} ${opts.placeholder ? `placeholder="${h(opts.placeholder)}"` : ''}`;
  let input;
  if (type === 'select') {
    input = `<select ${attrs}>${opts.options.map(o => {
      const [val, txt] = Array.isArray(o) ? o : [o, o];
      return `<option value="${h(val)}" ${String(val) === String(v) ? 'selected' : ''}>${h(txt)}</option>`;
    }).join('')}</select>`;
  } else if (type === 'textarea') {
    input = `<textarea ${attrs}>${h(v)}</textarea>`;
  } else if (type === 'number') {
    input = `<input type="text" inputmode="decimal" autocomplete="off" ${attrs} value="${h(v)}">`;
  } else {
    input = `<input type="${type}" ${attrs} value="${h(v)}">`;
  }
  return `<label class="f"><span>${h(label)}</span>${input}</label>`;
}

function photoField(name, value, label = 'Фото (чек, документ)') {
  return `<div class="f photo-field" data-name="${name}">
    <label class="f"><span>${h(label)}</span><input type="file" accept="image/*" data-photo-input></label>
    <input type="hidden" name="${name}" value="${h(value || '')}">
    <img class="photo-prev ${value ? '' : 'hidden'}" src="${h(value || '')}" alt="">
    <button type="button" class="btn secondary small ${value ? '' : 'hidden'}" data-act="photo-clear">Убрать фото</button>
  </div>`;
}

function bindPhotoFields(root) {
  root.querySelectorAll('[data-photo-input]').forEach(inp => {
    inp.addEventListener('change', async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      const wrap = inp.closest('.photo-field');
      try {
        const data = await readPhoto(file);
        wrap.querySelector('input[type=hidden]').value = data;
        const img = wrap.querySelector('img'); img.src = data; img.classList.remove('hidden');
        wrap.querySelector('[data-act=photo-clear]').classList.remove('hidden');
      } catch (e) { toast(e.message); }
    });
  });
}

function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') { if (el.name.endsWith('[]')) { (o[el.name] = o[el.name] || []); if (el.checked) o[el.name].push(el.value); } else o[el.name] = el.checked; }
    else o[el.name] = el.value.trim();
  }
  return o;
}

function sheetForm(title, inner, { onSubmit, onDelete, submitText = 'Сохранить' }) {
  openSheet(`<h3>${h(title)}</h3><form id="sf" novalidate>${inner}
    <button class="btn block" type="submit">${h(submitText)}</button>
    <button class="btn secondary block" type="button" data-act="close">Отмена</button>
    ${onDelete ? '<button class="btn danger block" type="button" data-act="del">Удалить</button>' : ''}
  </form>`, root => {
    bindPhotoFields(root);
    const form = root.querySelector('#sf');
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const ok = await onSubmit(formData(form), form);
      if (ok !== false) { closeSheet(); render(); }
    });
    const del = root.querySelector('[data-act=del]');
    if (del) del.addEventListener('click', async () => {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'Точно удалить? Нажмите ещё раз'; return; }
      await onDelete(); closeSheet(); render(); toast('Удалено');
    });
  });
}

// ---------- Машины ----------
function carForm(c) {
  const isNew = !c;
  c = c || {};
  const first = S.cars.length === 0;
  sheetForm(isNew ? 'Новая машина' : 'Машина', `
    ${field('name', 'Название (как будете её называть)', c.name, { placeholder: 'Например: Моя Мазда', required: true })}
    <div class="two">${field('make', 'Марка', c.make)}${field('model', 'Модель', c.model)}</div>
    <div class="two">${field('year', 'Год выпуска', c.year, { type: 'number' })}${field('plate', 'Госномер', c.plate)}</div>
    ${field('vin', 'VIN', c.vin)}
    <div class="two">${field('fuelType', 'Топливо', c.fuelType || 'Бензин', { type: 'select', options: FUEL_TYPES })}${field('tank', 'Объём бака, л', c.tank, { type: 'number' })}</div>
    ${field('engine', 'Двигатель (объём, тип)', c.engine)}
    ${field('color', 'Цвет', c.color)}
    <div class="two">${field('purchaseDate', 'Дата покупки', c.purchaseDate, { type: 'date' })}${field('purchasePrice', 'Цена покупки', c.purchasePrice, { type: 'number' })}</div>
    ${isNew ? field('odoNow', 'Пробег сейчас, км', '', { type: 'number' }) : field('purchaseOdo', 'Пробег при покупке, км', c.purchaseOdo, { type: 'number' })}
    ${first ? field('currency', 'Валюта', S.settings.currency, { type: 'select', options: CURRENCIES }) : ''}
    ${!isNew ? `<label class="check"><input type="checkbox" name="sold" ${c.sold ? 'checked' : ''}> Машина продана</label>
      <div class="two">${field('soldDate', 'Дата продажи', c.soldDate, { type: 'date' })}${field('soldPrice', 'Цена продажи', c.soldPrice, { type: 'number' })}</div>` : ''}
    ${photoField('photo', c.photo, 'Фото машины')}
  `, {
    onSubmit: async d => {
      if (!d.name) { toast('Введите название машины'); return false; }
      const obj = { ...c, id: c.id || uid(), name: d.name, make: d.make, model: d.model, year: num(d.year), plate: d.plate, vin: d.vin,
        fuelType: d.fuelType, tank: num(d.tank), engine: d.engine, color: d.color, purchaseDate: d.purchaseDate, purchasePrice: num(d.purchasePrice),
        purchaseOdo: isNew ? null : num(d.purchaseOdo), photo: d.photo || null, sold: !!d.sold, soldDate: d.soldDate || null, soldPrice: num(d.soldPrice) };
      if (isNew && num(d.odoNow)) obj.manualOdo = { odo: num(d.odoNow), date: today() };
      await save('cars', obj);
      if (first && d.currency) S.settings.currency = d.currency;
      if (isNew) { S.settings.carId = obj.id; }
      await saveSettings();
      toast(isNew ? 'Машина добавлена' : 'Сохранено');
    },
    onDelete: isNew ? null : async () => {
      for (const st of ['entries', 'reminders', 'docs']) for (const x of S[st].filter(x => x.carId === c.id)) await remove(st, x.id);
      await remove('cars', c.id);
      S.settings.carId = (S.cars.find(x => !x.sold) || S.cars[0] || {}).id || null;
      await saveSettings();
    },
  });
}

function carSwitcher() {
  const items = S.cars.map(c => `<button class="list-item" data-act="pick-car" data-id="${c.id}">
      <span class="ico">${c.id === S.settings.carId ? '✅' : '🚗'}</span>
      <span class="grow"><div class="t">${h(c.name)}${c.sold ? ' <span class="badge soon">продана</span>' : ''}</div><div class="s">${h([c.make, c.model, c.year, c.plate].filter(Boolean).join(' · '))}</div></span>
    </button>`).join('');
  openSheet(`<h3>Мои машины</h3>${items}
    <button class="btn block" data-act="add-car">+ Добавить машину</button>
    ${car() ? '<button class="btn secondary block" data-act="edit-car">Изменить текущую машину</button>' : ''}
    <button class="btn secondary block" data-act="close">Закрыть</button>`);
}

// ---------- Записи ----------
function entryForm(type, e) {
  const isNew = !e;
  e = e || {};
  const date = e.date || today();
  const odoPh = odoNow() ? `сейчас ${fmtNum(odoNow())}` : '';
  let inner = `<div class="two">${field('date', 'Дата', date, { type: 'date' })}${field('odo', 'Пробег, км', e.odo, { type: 'number', placeholder: odoPh })}</div>`;
  if (type === 'fuel') {
    inner += `<div class="two">${field('liters', 'Литров', e.liters, { type: 'number' })}${field('price', 'Цена за литр', e.price, { type: 'number' })}</div>
      ${field('amount', 'Сумма', e.amount, { type: 'number', placeholder: 'посчитается сама' })}
      <div class="hint">Заполните любые два поля из трёх, третье посчитается само.</div>
      <label class="check"><input type="checkbox" name="full" ${e.full !== false ? 'checked' : ''}> Залил полный бак</label>
      <div class="hint">Для точного расхода отмечайте полный бак.</div>
      ${field('station', 'АЗС', e.station, { placeholder: 'Например: Paz, Lukoil' })}
      ${field('fuelBrand', 'Марка топлива', e.fuelBrand, { placeholder: '95, ДТ...' })}`;
  } else if (type === 'expense') {
    inner += `${field('category', 'Категория', e.category || 'Мойка', { type: 'select', options: expenseCats() })}
      ${field('amount', 'Сумма', e.amount, { type: 'number', required: true })}`;
  } else if (type === 'service' || type === 'repair') {
    if (type === 'repair') inner += field('problem', 'Что сломалось', e.problem);
    inner += `${field('place', 'Сервис', e.place)}
      ${field('works', type === 'service' ? 'Что сделали (работы и запчасти)' : 'Что сделали', e.works, { type: 'textarea', placeholder: 'Например: масло Motul 5W30 4 л, масляный фильтр' })}
      <div class="two">${field('amountParts', 'Запчасти, сумма', e.amountParts, { type: 'number' })}${field('amountLabor', 'Работа, сумма', e.amountLabor, { type: 'number' })}</div>`;
    if (type === 'repair') inner += field('warrantyUntil', 'Гарантия до', e.warrantyUntil, { type: 'date' });
    const rems = carReminders().filter(r => r.intervalKm || r.intervalMonths);
    if (rems.length) {
      inner += `<div class="card"><div class="t" style="font-weight:600;margin-bottom:6px">Что из регламента сделали?</div>
        <div class="hint" style="margin:0 0 6px">Отмеченные напоминания начнут отсчёт заново с этой даты и пробега.</div>
        ${rems.map(r => `<label class="check"><input type="checkbox" name="done[]" value="${r.id}" ${(e.done || []).includes(r.id) ? 'checked' : ''}> ${h(r.title)}</label>`).join('')}</div>`;
    }
  }
  inner += field('note', 'Заметка', e.note, { type: 'textarea' }) + photoField('photo', e.photo);
  sheetForm(`${TYPES[type].ico} ${isNew ? 'Новая запись: ' : ''}${TYPES[type].name}`, inner, {
    onSubmit: async d => {
      const o = { ...e, id: e.id || uid(), carId: e.carId || S.settings.carId, type, date: d.date || today(), odo: num(d.odo), note: d.note, photo: d.photo || null };
      if (type === 'fuel') {
        let L = num(d.liters), p = num(d.price), a = num(d.amount);
        if (L && p && !a) a = Math.round(L * p * 100) / 100;
        else if (L && a && !p) p = Math.round(a / L * 100) / 100;
        else if (p && a && !L) L = Math.round(a / p * 100) / 100;
        if (!a) { toast('Заполните хотя бы литры и цену или сумму'); return false; }
        Object.assign(o, { liters: L, price: p, amount: a, full: !!d.full, station: d.station, fuelBrand: d.fuelBrand });
      } else if (type === 'expense') {
        const a = num(d.amount);
        if (a == null) { toast('Введите сумму'); return false; }
        Object.assign(o, { category: d.category, amount: a });
      } else {
        const parts = num(d.amountParts) || 0, labor = num(d.amountLabor) || 0;
        Object.assign(o, { place: d.place, works: d.works, amountParts: num(d.amountParts), amountLabor: num(d.amountLabor), amount: parts + labor, done: d['done[]'] || [] });
        if (type === 'repair') Object.assign(o, { problem: d.problem, warrantyUntil: d.warrantyUntil || null });
        for (const rid of o.done) {
          const r = S.reminders.find(x => x.id === rid);
          if (r) await save('reminders', { ...r, lastDate: o.date, lastOdo: o.odo != null ? o.odo : r.lastOdo });
        }
      }
      if (o.odo != null && o.odo < odoNow() - 100000) toast('Проверьте пробег: он сильно меньше текущего');
      await save('entries', o);
      toast('Сохранено');
    },
    onDelete: isNew ? null : () => remove('entries', e.id),
  });
}

function odoForm() {
  const c = car();
  sheetForm('Обновить пробег', `${field('odo', 'Пробег сейчас, км', '', { type: 'number', placeholder: odoNow() ? `было ${fmtNum(odoNow())}` : '', required: true })}`, {
    onSubmit: async d => {
      const v = num(d.odo);
      if (!v) { toast('Введите пробег'); return false; }
      await save('cars', { ...c, manualOdo: { odo: v, date: today() } });
      toast('Пробег обновлён');
    },
  });
}

function entryLine(e, fc) {
  const t = TYPES[e.type];
  let title = t.name, sub = [];
  if (e.type === 'fuel') { title = `Заправка${e.liters ? ` ${fmtNum(e.liters, 1)} л` : ''}`; if (fc && fc.perFill.has(e.id)) sub.push(`${fmtNum(fc.perFill.get(e.id), 1)} л/100 км`); if (e.station) sub.push(e.station); }
  if (e.type === 'expense') title = e.category || 'Расход';
  if (e.type === 'service') { if (e.works) sub.push(e.works.split('\n')[0]); }
  if (e.type === 'repair') { if (e.problem) title = `Ремонт: ${e.problem}`; }
  if (e.odo) sub.unshift(km(e.odo));
  sub.unshift(fmtDate(e.date));
  if (e.note) sub.push(e.note);
  return `<button class="list-item" data-act="edit-entry" data-id="${e.id}">
    <span class="ico">${t.ico}</span>
    <span class="grow"><div class="t">${h(title)}${e.photo ? ' 📷' : ''}</div><div class="s">${h(sub.join(' · '))}</div></span>
    <span class="amt">${money(e.amount)}</span></button>`;
}

function addMenu() {
  if (!car()) return carForm();
  openSheet(`<h3>Что добавить?</h3>
    ${[['fuel', '⛽', 'Заправка'], ['expense', '💳', 'Расход'], ['service', '🛠️', 'ТО'], ['repair', '🔧', 'Ремонт']].map(([t, i, n]) =>
      `<button class="list-item" data-act="new-entry" data-type="${t}"><span class="ico">${i}</span><span class="grow t">${n}</span></button>`).join('')}
    <button class="list-item" data-act="odo"><span class="ico">🔢</span><span class="grow t">Обновить пробег</span></button>
    <button class="list-item" data-act="new-reminder"><span class="ico">🔔</span><span class="grow t">Напоминание</span></button>
    <button class="list-item" data-act="new-doc"><span class="ico">📄</span><span class="grow t">Документ</span></button>
    <button class="btn secondary block" data-act="close">Отмена</button>`);
}

// ---------- Напоминания ----------
function reminderForm(r) {
  const isNew = !r;
  r = r || {};
  const mode = r.dueDate && !r.intervalKm && !r.intervalMonths ? 'date' : (isNew ? 'interval' : (r.intervalKm || r.intervalMonths ? 'interval' : 'date'));
  sheetForm(isNew ? 'Новое напоминание' : 'Напоминание', `
    ${field('title', 'Что сделать', r.title, { required: true, placeholder: 'Например: Замена масла' })}
    ${field('mode', 'Как напоминать', mode, { type: 'select', options: [['interval', 'Регулярно: каждые N км или месяцев'], ['date', 'Один раз к дате или пробегу']] })}
    <div data-mode="interval">
      <div class="two">${field('intervalKm', 'Каждые, км', r.intervalKm, { type: 'number' })}${field('intervalMonths', 'Каждые, месяцев', r.intervalMonths, { type: 'number' })}</div>
      <div class="hint">Когда делали последний раз:</div>
      <div class="two">${field('lastDate', 'Дата', r.lastDate, { type: 'date' })}${field('lastOdo', 'Пробег, км', r.lastOdo, { type: 'number' })}</div>
    </div>
    <div data-mode="date">
      <div class="two">${field('dueDate', 'К дате', r.dueDate, { type: 'date' })}${field('dueOdo', 'К пробегу, км', r.dueOdo, { type: 'number' })}</div>
    </div>
    ${field('note', 'Заметка', r.note, { type: 'textarea' })}
  `, {
    onSubmit: async d => {
      if (!d.title) { toast('Напишите, что сделать'); return false; }
      const o = { ...r, id: r.id || uid(), carId: r.carId || S.settings.carId, title: d.title, note: d.note };
      if (d.mode === 'interval') Object.assign(o, { intervalKm: num(d.intervalKm), intervalMonths: num(d.intervalMonths), lastDate: d.lastDate || null, lastOdo: num(d.lastOdo), dueDate: null, dueOdo: null });
      else Object.assign(o, { dueDate: d.dueDate || null, dueOdo: num(d.dueOdo), intervalKm: null, intervalMonths: null });
      await save('reminders', o);
      toast('Сохранено');
    },
    onDelete: isNew ? null : () => remove('reminders', r.id),
  });
  const sel = $('#sf [name=mode]');
  const sync = () => document.querySelectorAll('#sf [data-mode]').forEach(el => el.classList.toggle('hidden', el.dataset.mode !== sel.value));
  sel.addEventListener('change', sync); sync();
}

function allReminderRows() {
  const odo = odoNow(), t = today();
  const rows = carReminders().map(r => ({ kind: 'rem', r, st: Calc.reminderStatus(r, odo, t) }));
  for (const d of carDocs()) if (d.expires) rows.push({ kind: 'doc', r: { id: d.id, title: `Документ: ${d.title}`, dueDate: d.expires }, st: Calc.reminderStatus({ dueDate: d.expires }, odo, t) });
  for (const e of carEntries()) if (e.type === 'repair' && e.warrantyUntil && e.warrantyUntil >= t)
    rows.push({ kind: 'warranty', e, r: { id: e.id, title: `Гарантия: ${e.problem || e.works || 'ремонт'}`, dueDate: e.warrantyUntil }, st: Calc.reminderStatus({ dueDate: e.warrantyUntil }, odo, t, 14) });
  const order = { over: 0, soon: 1, ok: 2, none: 3 };
  return rows.sort((a, b) => order[a.st.status] - order[b.st.status] || (a.st.rank || 0) - (b.st.rank || 0));
}

function reminderLine(row) {
  const { r, st } = row;
  const parts = [];
  if (st.dueDate) parts.push(st.daysLeft < 0 ? `просрочено на ${-st.daysLeft} дн.` : st.daysLeft === 0 ? 'сегодня' : `${fmtDate(st.dueDate)} (через ${st.daysLeft} дн.)`);
  if (st.dueOdo) parts.push(st.kmLeft < 0 ? `пробег превышен на ${fmtNum(-st.kmLeft)} км` : `на ${fmtNum(st.dueOdo)} км (осталось ${fmtNum(st.kmLeft)})`);
  if (st.status === 'none') parts.push(r.intervalKm || r.intervalMonths ? 'Нажмите, чтобы указать, когда делали последний раз' : 'Нажмите, чтобы указать дату');
  const badge = { over: '<span class="badge over">пора</span>', soon: '<span class="badge soon">скоро</span>', ok: '<span class="badge ok">ок</span>', none: '' }[st.status];
  const act = row.kind === 'rem' ? `data-act="edit-reminder" data-id="${r.id}"` : row.kind === 'doc' ? `data-act="edit-doc" data-id="${r.id}"` : `data-act="edit-entry" data-id="${r.id}"`;
  const cal = st.dueDate ? `<a class="btn secondary small" target="_blank" rel="noopener" href="${calendarLink(r.title, st.dueDate)}" title="В Google Календарь">📅</a>` : '';
  return `<div class="row" style="margin-bottom:8px"><button class="list-item grow" style="margin:0" ${act}>
    <span class="ico">${row.kind === 'doc' ? '📄' : row.kind === 'warranty' ? '🛡️' : '🔔'}</span>
    <span class="grow"><div class="t">${h(r.title)} ${badge}</div><div class="s" style="white-space:normal">${h(parts.join(' · '))}</div></span></button>${cal}</div>`;
}

function calendarLink(title, date) {
  const d = date.replace(/-/g, '');
  const next = Calc.toISO(new Date(new Date(date + 'T00:00:00').getTime() + 86400000)).replace(/-/g, '');
  const c = car();
  const p = new URLSearchParams({ action: 'TEMPLATE', text: `${title}${c ? ` — ${c.name}` : ''}`, dates: `${d}/${next}`, details: 'Напоминание из приложения «Учёт автомобиля»' });
  return `https://calendar.google.com/calendar/render?${p}`;
}

function templatesForm() {
  const have = new Set(carReminders().map(r => r.title));
  const list = REMINDER_TEMPLATES.filter(t => !have.has(t.title));
  if (!list.length) return toast('Все стандартные напоминания уже добавлены');
  sheetForm('Стандартные напоминания', `<div class="hint">Отметьте нужные. Интервалы примерные, их можно поменять, открыв напоминание.</div>
    ${list.map((t, i) => `<label class="check"><input type="checkbox" name="t[]" value="${i}" checked> ${h(t.title)}${t.intervalKm ? ` — ${fmtNum(t.intervalKm)} км` : ''}${t.intervalMonths ? ` / ${t.intervalMonths} мес.` : ''}${t.byDate ? ' — по дате' : ''}</label>`).join('')}`, {
    submitText: 'Добавить',
    onSubmit: async d => {
      for (const i of d['t[]'] || []) {
        const t = list[Number(i)];
        await save('reminders', { id: uid(), carId: S.settings.carId, title: t.title, intervalKm: t.intervalKm || null, intervalMonths: t.intervalMonths || null, lastDate: null, lastOdo: null, dueDate: null, dueOdo: null });
      }
      toast('Добавлено. Укажите, когда что делали последний раз');
    },
  });
}

// ---------- Документы ----------
function docForm(d) {
  const isNew = !d;
  d = d || {};
  sheetForm(isNew ? 'Новый документ' : 'Документ', `
    ${field('title', 'Название', d.title, { required: true, placeholder: 'СТС, полис, права...' })}
    ${field('number', 'Номер', d.number)}
    ${field('expires', 'Действует до (будет напоминание)', d.expires, { type: 'date' })}
    ${field('note', 'Заметка', d.note, { type: 'textarea' })}
    ${photoField('photo', d.photo, 'Фото документа')}
  `, {
    onSubmit: async v => {
      if (!v.title) { toast('Введите название'); return false; }
      await save('docs', { ...d, id: d.id || uid(), carId: d.carId || S.settings.carId, title: v.title, number: v.number, expires: v.expires || null, note: v.note, photo: v.photo || null });
      toast('Сохранено');
    },
    onDelete: isNew ? null : () => remove('docs', d.id),
  });
}

function showDoc(d) {
  openSheet(`<h3>${h(d.title)}</h3>
    ${d.number ? `<p><b>Номер:</b> ${h(d.number)}</p>` : ''}
    ${d.expires ? `<p><b>Действует до:</b> ${fmtDate(d.expires)}</p>` : ''}
    ${d.note ? `<p>${h(d.note)}</p>` : ''}
    ${d.photo ? `<img class="big-photo" src="${h(d.photo)}" alt="">` : '<p class="muted">Фото нет</p>'}
    <button class="btn block" data-act="edit-doc" data-id="${d.id}">Изменить</button>
    <button class="btn secondary block" data-act="close">Закрыть</button>`);
}

// ---------- Экспорт / импорт ----------
async function exportJSON() {
  const data = { app: 'car-app', format: 1, appVersion: APP_VERSION, appBuild: APP_BUILD, exportedAt: new Date().toISOString(),
    cars: S.cars, entries: S.entries, reminders: S.reminders, docs: S.docs,
    settings: { currency: S.settings.currency, theme: S.settings.theme, customCats: S.settings.customCats } };
  const name = `avto-kopiya-${today()}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  await shareOrDownload(blob, name);
  S.settings.lastBackup = today();
  await saveSettings();
  render();
}

async function shareOrDownload(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); toast('Файл отправлен'); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Файл сохранён в «Загрузки»');
}

function exportCSV() {
  const cols = ['Машина', 'Дата', 'Тип', 'Категория', 'Пробег', 'Литры', 'Цена за литр', 'Сумма', 'Где', 'Описание', 'Заметка'];
  const q = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const carName = id => (S.cars.find(c => c.id === id) || {}).name || '';
  const rows = [...S.entries].sort((a, b) => a.date < b.date ? -1 : 1).map(e => [carName(e.carId), fmtDate(e.date), TYPES[e.type].name, entryCat(e), e.odo, e.liters, e.price, e.amount,
    e.station || e.place || '', [e.problem, e.works].filter(Boolean).join(': '), e.note].map(v => typeof v === 'number' ? String(v).replace('.', ',') : v).map(q).join(';'));
  const csv = '\ufeff' + [cols.join(';'), ...rows].join('\r\n');
  shareOrDownload(new Blob([csv], { type: 'text/csv' }), `avto-rashody-${today()}.csv`);
}

function importStart(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let data;
    try { data = JSON.parse(reader.result); } catch { return toast('Это не файл копии приложения'); }
    if (!data || data.app !== 'car-app' || !Array.isArray(data.cars)) return toast('Это не файл копии приложения');
    const n = (data.entries || []).length;
    openSheet(`<h3>Загрузить копию</h3>
      <p>В файле: машин — ${data.cars.length}, записей — ${n}, напоминаний — ${(data.reminders || []).length}, документов — ${(data.docs || []).length}.</p>
      <p class="muted">Копия от ${data.exportedAt ? fmtDate(data.exportedAt.slice(0, 10)) : '—'}</p>
      <button class="btn block" data-act="import-replace">Заменить всё, что есть в телефоне</button>
      <div class="hint">Подходит для переезда на новый телефон.</div>
      <button class="btn secondary block" data-act="import-merge">Добавить к тому, что есть</button>
      <div class="hint">Одинаковые записи не задвоятся.</div>
      <button class="btn secondary block" data-act="close">Отмена</button>`);
    importStart.data = data;
  };
  reader.readAsText(file);
}

async function importApply(replace) {
  const data = importStart.data;
  if (!data) return;
  for (const st of DB.STORES) {
    const incoming = Array.isArray(data[st]) ? data[st].filter(x => x && x.id) : [];
    if (replace) { await DB.clear(st); S[st] = []; }
    await DB.putMany(st, incoming);
    const map = new Map(S[st].map(x => [x.id, x]));
    for (const x of incoming) map.set(x.id, x);
    S[st] = [...map.values()];
  }
  if (data.settings) {
    if (replace || !S.cars.length) Object.assign(S.settings, { currency: data.settings.currency || S.settings.currency, theme: data.settings.theme || S.settings.theme });
    S.settings.customCats = [...new Set([...(S.settings.customCats || []), ...(data.settings.customCats || [])])];
  }
  if (!S.cars.find(c => c.id === S.settings.carId)) S.settings.carId = (S.cars.find(c => !c.sold) || S.cars[0] || {}).id || null;
  await saveSettings();
  importStart.data = null;
  closeSheet(); render();
  toast('Данные загружены');
}

// ---------- Настройки ----------
function settingsForm() {
  sheetForm('Настройки', `
    ${field('currency', 'Валюта', S.settings.currency, { type: 'select', options: CURRENCIES })}
    ${field('theme', 'Тема', S.settings.theme, { type: 'select', options: [['auto', 'Как в телефоне'], ['light', 'Светлая'], ['dark', 'Тёмная']] })}
    ${field('customCats', 'Свои категории расходов (через запятую)', S.settings.customCats.join(', '), { placeholder: 'Например: Детское кресло, Видеорегистратор' })}
  `, {
    onSubmit: async d => {
      S.settings.currency = d.currency; S.settings.theme = d.theme;
      S.settings.customCats = d.customCats.split(',').map(s => s.trim()).filter(Boolean);
      await saveSettings(); applyTheme(); toast('Сохранено');
    },
  });
}

function applyTheme() {
  const t = S.settings.theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

// ---------- Экраны ----------
function viewWelcome() {
  return `<div class="card" style="text-align:center;padding:28px 16px">
    <div style="font-size:54px">🚗</div>
    <h2 style="margin:8px 0">Добро пожаловать!</h2>
    <p class="muted">Здесь будут заправки, расходы, ТО и напоминания по вашей машине. Все данные хранятся только в этом телефоне.</p>
    <button class="btn block" data-act="add-car">Добавить машину</button>
    <button class="btn secondary block" data-act="import">У меня есть файл копии</button>
  </div>`;
}

function viewHome() {
  const c = car(); if (!c) return viewWelcome();
  const es = carEntries();
  const month = today().slice(0, 7);
  const monthSum = Calc.sum(es.filter(e => e.date && e.date.startsWith(month)));
  const fc = Calc.fuelConsumption(es);
  const cpk = Calc.costPerKm(es, c);
  const rem = allReminderRows().filter(x => x.st.status === 'over' || x.st.status === 'soon').slice(0, 5);
  const last = [...es].sort((a, b) => b.date.localeCompare(a.date) || (b.odo || 0) - (a.odo || 0)).slice(0, 5);
  let html = '';
  const lb = S.settings.lastBackup;
  const daysSince = lb ? Math.round((new Date(today()) - new Date(lb)) / 86400000) : null;
  if (S.entries.length >= 3 && (daysSince == null || daysSince > 30)) {
    html += `<div class="banner">💾 ${lb ? `Резервной копии не было ${daysSince} дн.` : 'Вы ещё не делали резервную копию.'} Данные хранятся только в телефоне.
      <button class="btn small" style="margin-top:8px" data-act="export">Сделать копию</button></div>`;
  }
  html += `<div class="grid2">
    <button class="kpi" style="border:0;text-align:left" data-act="odo"><div class="l">Пробег</div><div class="v">${km(odoNow())}</div></button>
    <div class="kpi"><div class="l">Средний расход</div><div class="v">${fc.avg ? `${fmtNum(fc.avg, 1)} л` : '—'}</div><div class="l">на 100 км</div></div>
    <div class="kpi"><div class="l">Расходы за месяц</div><div class="v">${money(monthSum)}</div></div>
    <div class="kpi"><div class="l">Цена 1 км</div><div class="v">${cpk ? money(Math.round(cpk * 100) / 100) : '—'}</div></div>
  </div>`;
  html += `<h2>Скоро</h2>`;
  html += rem.length ? rem.map(reminderLine).join('') : `<div class="card muted">Ничего срочного. ${carReminders().length ? '' : '<br><button class="btn small" style="margin-top:8px" data-act="templates">Добавить стандартные напоминания</button>'}</div>`;
  html += `<h2>Последние записи</h2>`;
  html += last.length ? last.map(e => entryLine(e, fc)).join('') : `<div class="card muted">Пока пусто. Нажмите «+» внизу, чтобы добавить заправку или расход.</div>`;
  return html;
}

function viewLog() {
  if (!car()) return viewWelcome();
  const f = S.logFilter, q = S.logSearch.toLowerCase();
  let es = carEntries().filter(e => f === 'all' || e.type === f);
  if (q) es = es.filter(e => [e.note, e.station, e.place, e.works, e.problem, e.category, e.fuelBrand, TYPES[e.type].name].join(' ').toLowerCase().includes(q));
  es.sort((a, b) => b.date.localeCompare(a.date) || (b.odo || 0) - (a.odo || 0));
  const chips = [['all', 'Все'], ['fuel', 'Заправки'], ['expense', 'Расходы'], ['service', 'ТО'], ['repair', 'Ремонты']]
    .map(([k, n]) => `<button class="chip ${f === k ? 'on' : ''}" data-act="log-filter" data-f="${k}">${n}</button>`).join('');
  let html = `<div class="chips">${chips}</div>
    <label class="f"><input type="search" id="logSearch" placeholder="Поиск по записям" value="${h(S.logSearch)}"></label>`;
  if (!es.length) return html + '<div class="empty">Записей нет</div>';
  const fc = Calc.fuelConsumption(carEntries());
  let cur = '';
  for (const e of es) {
    const m = e.date.slice(0, 7);
    if (m !== cur) {
      cur = m;
      const total = Calc.sum(es.filter(x => x.date.startsWith(m)));
      html += `<div class="month-head">${monthName(m)} · ${money(total)}</div>`;
    }
    html += entryLine(e, fc);
  }
  return html;
}

function viewReminders() {
  if (!car()) return viewWelcome();
  const rows = allReminderRows();
  let html = `<div class="row"><button class="btn grow" data-act="new-reminder">+ Напоминание</button><button class="btn secondary" data-act="templates">Стандартные</button></div><div style="height:10px"></div>`;
  html += rows.length ? rows.map(reminderLine).join('') : '<div class="empty">Напоминаний нет. Нажмите «Стандартные», чтобы добавить готовый список ТО.</div>';
  html += `<h2>Документы</h2>`;
  const docs = carDocs();
  html += docs.length ? docs.map(d => `<button class="list-item" data-act="show-doc" data-id="${d.id}"><span class="ico">📄</span>
    <span class="grow"><div class="t">${h(d.title)}${d.photo ? ' 📷' : ''}</div><div class="s">${h([d.number, d.expires ? `до ${fmtDate(d.expires)}` : ''].filter(Boolean).join(' · '))}</div></span></button>`).join('')
    : '<div class="card muted">Сфотографируйте СТС, полис, права, чтобы всегда были под рукой.</div>';
  html += `<button class="btn secondary block" data-act="new-doc">+ Документ</button>`;
  return html;
}

function viewStats() {
  const c = car(); if (!c) return viewWelcome();
  const p = S.statsPeriod, t = today();
  const from = p === 'month' ? t.slice(0, 7) + '-01' : p === 'year' ? t.slice(0, 4) + '-01-01' : null;
  const all = carEntries();
  const es = all.filter(e => Calc.inPeriod(e, from, null));
  const total = Calc.sum(es);
  const cats = Calc.byCategory(es, entryCat);
  const months = Calc.monthly(all, 12, t);
  const maxM = Math.max(1, ...months.map(m => m.total));
  const fuel = es.filter(e => e.type === 'fuel');
  const liters = fuel.reduce((s, e) => s + (e.liters || 0), 0);
  const fuelSum = Calc.sum(fuel);
  const fc = Calc.fuelConsumption(all);
  const cpk = Calc.costPerKm(es, c);
  const chips = [['month', 'Этот месяц'], ['year', 'Этот год'], ['all', 'Всё время']]
    .map(([k, n]) => `<button class="chip ${p === k ? 'on' : ''}" data-act="stats-period" data-p="${k}">${n}</button>`).join('');
  let html = `<div class="chips">${chips}</div>
    <div class="grid2">
      <div class="kpi"><div class="l">Всего потрачено</div><div class="v">${money(total)}</div></div>
      <div class="kpi"><div class="l">Цена 1 км</div><div class="v">${cpk ? money(Math.round(cpk * 100) / 100) : '—'}</div></div>
      <div class="kpi"><div class="l">Топливо</div><div class="v">${fmtNum(liters, 0)} л</div><div class="l">${money(fuelSum)}</div></div>
      <div class="kpi"><div class="l">Средняя цена литра</div><div class="v">${liters ? money(Math.round(fuelSum / liters * 100) / 100) : '—'}</div></div>
    </div>`;
  html += `<h2>По категориям</h2><div class="card">${cats.length ? cats.map(([n, v]) => `<div class="catrow"><div class="row"><span class="grow">${h(n)}</span><b>${money(v)}</b></div>
    <div class="bar"><i style="width:${(v / cats[0][1] * 100).toFixed(1)}%"></i></div></div>`).join('') : '<span class="muted">Нет расходов за этот период</span>'}</div>`;
  html += `<h2>Расходы по месяцам</h2><div class="card"><div class="bars">${months.map(m => `<div class="b" title="${h(monthName(m.key))}: ${h(money(m.total))}">
    <i style="height:${(m.total / maxM * 100).toFixed(1)}%"></i><small>${h(shortMonth(m.key))}</small></div>`).join('')}</div>
    <div class="muted" style="margin-top:6px">Последние 12 месяцев, максимум ${money(maxM === 1 ? 0 : maxM)}</div></div>`;
  const fills = [...fc.perFill.entries()].map(([id, v]) => ({ e: all.find(x => x.id === id), v })).filter(x => x.e).sort((a, b) => a.e.date.localeCompare(b.e.date)).slice(-12);
  if (fills.length) {
    const maxF = Math.max(...fills.map(f => f.v)) * 1.15;
    html += `<h2>Расход топлива, л/100 км</h2><div class="card"><div class="bars">${fills.map(f => `<div class="b"><i style="height:${(f.v / maxF * 100).toFixed(1)}%"></i><small>${fmtNum(f.v, 1)}</small></div>`).join('')}</div>
      <div class="muted" style="margin-top:6px">Средний: ${fmtNum(fc.avg, 1)} л/100 км. Считается между заправками до полного бака.</div></div>`;
  }
  if (p === 'all' && c.purchasePrice) {
    const own = total + c.purchasePrice - (c.sold && c.soldPrice ? c.soldPrice : 0);
    html += `<div class="card"><b>Полная стоимость владения</b><div class="muted">покупка + все расходы${c.sold ? ' − продажа' : ''}</div><div class="kpi" style="padding:6px 0 0"><div class="v">${money(own)}</div></div></div>`;
  }
  return html;
}

function viewMore() {
  const c = car();
  const lb = S.settings.lastBackup;
  return `<h2>Машины</h2>
    ${S.cars.map(x => `<button class="list-item" data-act="edit-car-id" data-id="${x.id}"><span class="ico">🚗</span><span class="grow"><div class="t">${h(x.name)}${x.sold ? ' <span class="badge soon">продана</span>' : ''}</div><div class="s">${h([x.make, x.model, x.year, x.plate].filter(Boolean).join(' · '))}</div></span></button>`).join('')}
    <button class="btn secondary block" data-act="add-car">+ Добавить машину</button>
    <h2>Резервная копия и перенос</h2>
    <div class="card">
      <div class="muted">Последняя копия: ${lb ? fmtDate(lb) : 'ещё не делали'}</div>
      <button class="btn block" data-act="export">💾 Сохранить копию всех данных</button>
      <div class="hint" style="margin-top:6px">Получится один файл. Отправьте его себе в Google Диск, почту или Telegram.</div>
      <button class="btn secondary block" data-act="import">📥 Загрузить копию из файла</button>
      <div class="hint" style="margin-top:6px">На новом телефоне: установите приложение и загрузите сюда этот файл.</div>
      <button class="btn secondary block" data-act="csv">📊 Таблица расходов для Excel</button>
    </div>
    <h2>Прочее</h2>
    <button class="list-item" data-act="settings"><span class="ico">⚙️</span><span class="grow t">Настройки: валюта, тема, свои категории</span></button>
    <div class="muted" style="text-align:center;margin:16px 0">Учёт автомобиля, ${APP_VERSION}<br>Данные хранятся только в этом телефоне</div>`;
}

const VIEWS = { home: viewHome, log: viewLog, reminders: viewReminders, stats: viewStats, more: viewMore };

function render() {
  const c = car();
  $('#carSwitch').textContent = c ? `🚗 ${c.name}` : '🚗 Учёт автомобиля';
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  $('#fab').classList.toggle('hidden', !c || S.tab === 'more');
  $('#view').innerHTML = VIEWS[S.tab]() + '<input type="file" id="importFile" accept=".json,application/json" class="hidden">';
  const s = $('#logSearch');
  if (s) s.addEventListener('input', () => { S.logSearch = s.value; const pos = s.selectionStart; render(); const n = $('#logSearch'); n.focus(); n.setSelectionRange(pos, pos); });
}

// ---------- Обработка нажатий ----------
document.addEventListener('click', async ev => {
  const tabBtn = ev.target.closest('.tabs button');
  if (tabBtn) { S.tab = tabBtn.dataset.tab; render(); window.scrollTo(0, 0); return; }
  if (ev.target.classList.contains('sheet-backdrop')) return closeSheet();
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, id = el.dataset.id;
  switch (act) {
    case 'close': return closeSheet();
    case 'add-car': return carForm();
    case 'edit-car': return carForm(car());
    case 'edit-car-id': return carForm(S.cars.find(c => c.id === id));
    case 'pick-car': S.settings.carId = id; await saveSettings(); closeSheet(); return render();
    case 'new-entry': return entryForm(el.dataset.type);
    case 'edit-entry': { const e = S.entries.find(x => x.id === id); return e && entryForm(e.type, e); }
    case 'odo': return car() && odoForm();
    case 'new-reminder': return reminderForm();
    case 'edit-reminder': return reminderForm(S.reminders.find(x => x.id === id));
    case 'templates': return templatesForm();
    case 'new-doc': return docForm();
    case 'show-doc': return showDoc(S.docs.find(x => x.id === id));
    case 'edit-doc': return docForm(S.docs.find(x => x.id === id));
    case 'log-filter': S.logFilter = el.dataset.f; return render();
    case 'stats-period': S.statsPeriod = el.dataset.p; return render();
    case 'export': return exportJSON();
    case 'csv': return exportCSV();
    case 'import': { const f = $('#importFile'); f.value = ''; return f.click(); }
    case 'import-replace': return importApply(true);
    case 'import-merge': return importApply(false);
    case 'settings': return settingsForm();
    case 'photo-clear': {
      const wrap = el.closest('.photo-field');
      wrap.querySelector('input[type=hidden]').value = '';
      wrap.querySelector('img').classList.add('hidden');
      wrap.querySelector('[data-photo-input]').value = '';
      el.classList.add('hidden');
      return;
    }
  }
});

document.addEventListener('change', ev => {
  if (ev.target.id === 'importFile' && ev.target.files[0]) importStart(ev.target.files[0]);
});

$('#fab').addEventListener('click', addMenu);
$('#carSwitch').addEventListener('click', () => S.cars.length ? carSwitcher() : carForm());

// ---------- Запуск ----------
async function start() {
  try {
    const [cars, entries, reminders, docs, settings] = await Promise.all([
      DB.getAll('cars'), DB.getAll('entries'), DB.getAll('reminders'), DB.getAll('docs'), DB.getKV('settings', null)]);
    Object.assign(S, { cars, entries, reminders, docs });
    if (settings) S.settings = { ...S.settings, ...settings };
    if (!S.cars.find(c => c.id === S.settings.carId)) S.settings.carId = (S.cars.find(c => !c.sold) || S.cars[0] || {}).id || null;
  } catch (e) {
    $('#view').innerHTML = `<div class="card">Не удалось открыть данные: ${h(e.message)}</div>`;
    return;
  }
  applyTheme();
  render();
  // Просим браузер не удалять данные при нехватке места
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

start();
