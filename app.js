// Учёт автомобиля — основной код приложения.
'use strict';

// Номер сборки: увеличивается на 1 при каждом изменении приложения.
const APP_BUILD = 32;
const APP_VERSION = `Build ${APP_BUILD}`;

// ---------- Справочники ----------
const TYPES = {
  fuel: { ico: '⛽', name: 'Заправка' },
  charge: { ico: '🔌', name: 'Зарядка' },
  trip: { ico: '🧭', name: 'Поездка' },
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
  cars: [], entries: [], reminders: [], docs: [], tires: [],
  settings: { currency: '₪', theme: 'auto', customCats: [], tripTypes: [], lastBackup: null, carId: null, distUnit: 'km', volUnit: 'l', tiresEnabled: false, hwKmh: 70, notifications: false, driveEnabled: false, driveAccount: null, lastDrive: null, lastChange: null },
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
// Единицы измерения. Внутри всё хранится в км и литрах, на экране — как выбрано в настройках.
const MI = 1.609344, GAL = 3.785411784;
const U = {
  mi: () => S.settings.distUnit === 'mi',
  gal: () => S.settings.volUnit === 'gal',
  d: v => U.mi() ? v / MI : v, dIn: v => U.mi() ? v * MI : v,
  v: v => U.gal() ? v / GAL : v, vIn: v => U.gal() ? v * GAL : v,
  pv: p => U.gal() ? p * GAL : p, pvIn: p => U.gal() ? p / GAL : p,
  dl: () => U.mi() ? 'mi' : 'км',
  vl: () => U.gal() ? 'gal' : 'л',
};
// Время записи: у поездки — когда закончилась, у остальных — когда создана (в начале id зашито Date.now())
const entryTime = e => e.endTime || parseInt(String(e.id || '').slice(0, -6), 36) || 0;
// Новые сверху: по дате; в один день — по пробегу, а если он почти одинаковый (заправка сразу после поездки) — по времени
const newestFirst = (a, b) => b.date.localeCompare(a.date)
  || (a.odo != null && b.odo != null && Math.abs(a.odo - b.odo) >= 1 ? b.odo - a.odo : 0)
  || entryTime(b) - entryTime(a);
const rnd = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const km = n => n == null || isNaN(n) ? '—' : `${fmtNum(U.d(n))} ${U.dl()}`;
const vol = n => n == null || isNaN(n) ? '—' : `${fmtNum(U.v(n), 1)} ${U.vl()}`;
const cons = l100 => l100 == null ? '—' : (!U.mi() && !U.gal()) ? `${fmtNum(l100, 1)} л/100 км` : `${fmtNum(U.d(100) / U.v(l100), 1)} ${U.dl()}/${U.vl()}`;
const consE = k => k == null ? '—' : `${fmtNum(U.mi() ? k * MI : k, 1)} кВт·ч/100 ${U.dl()}`;
const costDist = c => c ? money(rnd(U.mi() ? c * MI : c, 2)) : '—';
const dispD = v => v == null ? '' : rnd(U.d(v), 0);
const dispD2 = v => v == null ? '' : rnd(U.d(v), 2);
// Километры поездки: с сотыми, как у одометра поездки
const kmT = n => { if (n == null || isNaN(n)) return '—'; const v = rnd(U.d(n), 2); return `${fmtNum(v, Number.isInteger(v) || v >= 1000 ? 0 : 2)} ${U.dl()}`; };
const hhmm = ms => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dispV = v => v == null ? '' : rnd(U.v(v), 2);
const dispP = v => v == null ? '' : rnd(U.pv(v), 3);
// Если число на экране не меняли, оставляем исходное значение без потерь на пересчёте
function keep(orig, inp, toDisp, fromDisp, d) {
  if (inp == null) return null;
  if (orig != null && rnd(toDisp(orig), d) === rnd(inp, d)) return orig;
  return rnd(fromDisp(inp), 3);
}
const keepD = (orig, inp) => keep(orig, inp, U.d, U.dIn, 0);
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
// Типы поездок: две встроенные + свои (Настройки → Типы поездок или «＋» в поездке)
const TRIP_ICONS = ['🏠', '💼', '🛒', '🏥', '🎓', '👶', '👨‍👩‍👧', '🏖️', '🏕️', '✈️', '🚚', '📦', '🔧', '⛽', '🏋️', '⚽', '🎣', '🎉', '🍽️', '☕', '🐕', '🏦', '🏛️', '⛪', '🕍', '🕌', '💇', '🎭', '🚕', '❤️', '⭐', '📍'];
const TRIP_BASE = [{ id: 'personal', name: 'Личная', icon: '🏠' }, { id: 'work', name: 'По работе', icon: '💼' }];
const tripTypes = () => [...TRIP_BASE, ...(S.settings.tripTypes || [])];
const tripType = tag => tripTypes().find(t => t.id === tag) || TRIP_BASE[0];
const tripChip = (t, on) => `<label class="chip"><input type="radio" name="tag" value="${h(t.id)}" ${on ? 'checked' : ''} hidden>${h(t.icon)} ${h(t.name)}</label>`;
const iconGrid = (cur, name = 'icon') => `<div class="icon-grid">${TRIP_ICONS.map(i => `<label><input type="radio" name="${name}" value="${i}" ${i === cur ? 'checked' : ''} hidden><span>${i}</span></label>`).join('')}</div>`;
const entryCat = e => e.type === 'expense' ? (e.category || 'Прочее') : e.type === 'fuel' ? 'Топливо' : e.type === 'charge' ? 'Электричество' : TYPES[e.type].name;
const isElectric = c => !!c && c.fuelType === 'Электро';
const canCharge = c => !!c && (c.fuelType === 'Электро' || !!c.canCharge);
const hasLiquid = c => !isElectric(c);
const hasGas = c => !!c && c.secondFuel === 'Газ' && c.fuelType !== 'Газ';
const mainFuelName = c => c && c.fuelType && c.fuelType !== 'Гибрид' ? c.fuelType : 'Бензин';
// Расход по каждому виду топлива машины
function consumptions(entries, c = car()) {
  const out = [];
  if (hasLiquid(c)) {
    out.push({ key: 'main', label: mainFuelName(c), ...Calc.fuelConsumption(entries, { kind: 'main' }) });
    if (hasGas(c)) out.push({ key: 'gas', label: 'Газ', ...Calc.fuelConsumption(entries, { kind: 'gas' }) });
  }
  if (canCharge(c)) out.push({ key: 'charge', label: 'Электричество', electric: true, ...Calc.fuelConsumption(entries, { type: 'charge', qty: 'kwh' }) });
  return out;
}
const consText = x => x.avg == null ? '—' : x.electric ? consE(x.avg) : cons(x.avg);
function perFillAll(list) {
  const m = new Map();
  for (const x of list) for (const [k, v] of x.perFill) m.set(k, x.electric ? consE(v) : cons(v));
  return m;
}
function triple(q, p, a) {
  if (q != null && p != null && a == null) a = rnd(q * p, 2);
  else if (q && a != null && p == null) p = rnd(a / q, 3);
  else if (p && a != null && q == null) q = rnd(a / p, 2);
  return [q, p, a];
}

async function saveSettings() { await DB.setKV('settings', S.settings); }

async function save(store, obj) {
  const list = S[store];
  const i = list.findIndex(x => x.id === obj.id);
  if (i >= 0) list[i] = obj; else list.push(obj);
  await DB.put(store, obj);
  dataChanged();
}

async function remove(store, id) {
  S[store] = S[store].filter(x => x.id !== id);
  await DB.del(store, id);
  dataChanged();
}

// После изменений: отметка времени и тихое сохранение в Google Диск, если вход уже выполнен
function dataChanged() {
  S.settings.lastChange = new Date().toISOString();
  clearTimeout(dataChanged._t);
  dataChanged._t = setTimeout(async () => {
    await saveSettings();
    if (S.settings.driveEnabled && GDrive.hasToken()) driveSave(true);
    if (S.autoBackup && S.autoBackup.autoBackup) Native.trips.saveBackup({ json: JSON.stringify(backupData()) }).catch(() => {});
  }, 3000);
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
  Back.arm();
  if (onReady) onReady($('#sheetBody'));
}
function hideSheet() { $('#sheet').classList.add('hidden'); $('#sheetBody').innerHTML = ''; }
function closeSheet() { hideSheet(); Back.disarm(); }

// Кнопка «Назад» телефона: закрывает открытое окно, потом возвращает на главную, и только потом сворачивает программу.
// Пока что-то открыто, в истории лежит одна лишняя запись; «Назад» снимает её, а мы закрываем окно.
const Back = (() => {
  let skip = 0;
  const sheetOpen = () => !$('#sheet').classList.contains('hidden');
  const open = () => sheetOpen() || (typeof S !== 'undefined' && S.tab !== 'home');
  const armed = () => !!(history.state && history.state.carBack);
  const arm = () => { if (open() && !armed()) history.pushState({ carBack: 1 }, ''); };
  const disarm = () => { if (!open() && armed()) { skip++; history.back(); } };
  addEventListener('popstate', () => {
    if (skip) { skip--; arm(); return; }
    if (sheetOpen()) hideSheet();
    else if (S.tab !== 'home') { S.tab = 'home'; render(); window.scrollTo(0, 0); }
    arm();
  });
  return { arm, disarm };
})();
// В Android-версии кнопку «Назад» сначала спрашивают здесь: true — закрыли окно или вернулись на главную, false — можно сворачивать
window.carBack = () => {
  if (!$('#sheet').classList.contains('hidden')) { closeSheet(); return true; }
  if (typeof S !== 'undefined' && S.tab !== 'home') { S.tab = 'home'; render(); window.scrollTo(0, 0); Back.disarm(); return true; }
  return false;
};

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
    if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else if (el.type === 'checkbox') { if (el.name.endsWith('[]')) { (o[el.name] = o[el.name] || []); if (el.checked) o[el.name].push(el.value); } else o[el.name] = el.checked; }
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
    <div class="two">${field('fuelType', 'Топливо', c.fuelType || 'Бензин', { type: 'select', options: FUEL_TYPES })}${field('tank', `Объём бака, ${U.vl()}`, dispV(c.tank), { type: 'number' })}</div>
    ${field('secondFuel', 'Второе топливо', c.secondFuel || '', { type: 'select', options: [['', 'Нет'], ['Газ', 'Газ (ГБО)']] })}
    <label class="check"><input type="checkbox" name="canCharge" ${c.canCharge ? 'checked' : ''}> Заряжается от розетки (подключаемый гибрид)</label>
    ${field('engine', 'Двигатель (объём, тип)', c.engine)}
    ${field('color', 'Цвет', c.color)}
    <div class="two">${field('purchaseDate', 'Дата покупки', c.purchaseDate, { type: 'date' })}${field('purchasePrice', 'Цена покупки', c.purchasePrice, { type: 'number' })}</div>
    ${isNew ? field('odoNow', `Пробег сейчас, ${U.dl()}`, '', { type: 'number' }) : field('purchaseOdo', `Пробег при покупке, ${U.dl()}`, dispD(c.purchaseOdo), { type: 'number' })}
    ${first ? field('currency', 'Валюта', S.settings.currency, { type: 'select', options: CURRENCIES }) : ''}
    ${!isNew ? `<label class="check"><input type="checkbox" name="sold" ${c.sold ? 'checked' : ''}> Машина продана</label>
      <div class="two">${field('soldDate', 'Дата продажи', c.soldDate, { type: 'date' })}${field('soldPrice', 'Цена продажи', c.soldPrice, { type: 'number' })}</div>` : ''}
    ${photoField('photo', c.photo, 'Фото машины')}
  `, {
    onSubmit: async d => {
      if (!d.name) { toast('Введите название машины'); return false; }
      const obj = { ...c, id: c.id || uid(), name: d.name, make: d.make, model: d.model, year: num(d.year), plate: d.plate, vin: d.vin,
        fuelType: d.fuelType, tank: keep(c.tank, num(d.tank), U.v, U.vIn, 2), secondFuel: d.secondFuel || null, canCharge: !!d.canCharge, engine: d.engine, color: d.color, purchaseDate: d.purchaseDate, purchasePrice: num(d.purchasePrice),
        purchaseOdo: isNew ? null : keepD(c.purchaseOdo, num(d.purchaseOdo)), photo: d.photo || null, sold: !!d.sold, soldDate: d.soldDate || null, soldPrice: num(d.soldPrice) };
      if (isNew && num(d.odoNow)) obj.manualOdo = { odo: keepD(null, num(d.odoNow)), date: today() };
      await save('cars', obj);
      if (first && d.currency) S.settings.currency = d.currency;
      if (isNew) { S.settings.carId = obj.id; }
      await saveSettings();
      toast(isNew ? 'Машина добавлена' : 'Сохранено');
    },
    onDelete: isNew ? null : async () => {
      for (const st of ['entries', 'reminders', 'docs', 'tires']) for (const x of S[st].filter(x => x.carId === c.id)) await remove(st, x.id);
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

// ---------- Пробег по фото ----------
function ocrBlock() {
  return `<div class="ocr"><label class="btn secondary small">📷 Пробег по фото<input type="file" accept="image/*" capture="environment" data-ocr class="hidden"></label>
    <div class="ocr-out hint" style="margin:6px 2px 10px"></div></div>`;
}

async function runOcr(input) {
  const out = input.closest('.ocr').querySelector('.ocr-out');
  const file = input.files && input.files[0];
  if (!file) return;
  out.textContent = 'Распознаю цифры… В первый раз дольше: загружается модуль распознавания.';
  try {
    const res = await OdoOCR.read(file, odoNow() ? U.d(odoNow()) : null);
    out.innerHTML = res.length
      ? `Нажмите на правильное число:<div class="chips">${res.map(v => `<button type="button" class="chip" data-act="ocr-pick" data-v="${v}">${fmtNum(v)}</button>`).join('')}</div>`
      : 'Не удалось разобрать цифры. Снимите ближе и ровнее, без бликов, или введите пробег вручную.';
  } catch (e) {
    out.textContent = `Не получилось распознать: ${e.message}. Введите пробег вручную.`;
  }
  input.value = '';
}

// ---------- Записи ----------
function entryForm(type, e, pre) {
  const isNew = !e;
  e = e || pre || {};
  const date = e.date || today();
  const odoPh = odoNow() ? `сейчас ${fmtNum(U.d(odoNow()))}` : '';
  const c = car();
  const isFill = type === 'fuel' || type === 'charge';
  // Для заправки пробег берётся из истории поездок, вписывать его не нужно
  const odoVal = isNew && isFill && odoNow() ? odoNow() : e.odo;
  const dd = type === 'trip' ? dispD2 : dispD;
  let inner = (type === 'trip' && (e.startTime || (e.route && e.route.length))) ? tripInfo(e) : '';
  inner += `<div class="two">${field('date', 'Дата', date, { type: 'date' })}${field('odo', type === 'trip' ? `Одометр в конце, ${U.dl()}` : `Пробег, ${U.dl()}`, dd(odoVal), { type: 'number', placeholder: odoPh })}</div>${isFill ? '<div class="hint">Пробег взят из ваших поездок. Менять не нужно.</div>' : ocrBlock()}`;
  if (type === 'trip') {
    const start = e.startOdo != null ? e.startOdo : (odoNow() || null);
    inner += `${field('startOdo', `Одометр в начале, ${U.dl()}`, dispD2(start), { type: 'number' })}
      <div class="hint">Подставлен последний известный пробег. Если нужно, исправьте.</div>
      <div class="card"><div>Пройдено: <b id="tripDist">—</b></div>
        <label class="f" style="margin:10px 0 4px"><span>Сколько ехали по городу: двигайте ползунок</span><input type="range" min="0" max="100" step="5" name="cityPct" value="${e.cityPct != null ? e.cityPct : 50}"></label>
        <div class="row muted" style="font-size:12px;margin:-2px 2px 8px"><span class="grow">🛣️ вся по трассе</span><span>вся по городу 🏙️</span></div>
        <div class="two">${field('cityKm', `Город, ${U.dl()}`, dispD2(e.cityKm), { type: 'number' })}${field('hwKm', `Трасса, ${U.dl()}`, dispD2(e.hwKm), { type: 'number' })}</div>
      </div>
      <div class="f"><span>Тип поездки</span><div class="chips" id="tagChips">${tripTypes().map(t => tripChip(t, tripType(e.tag).id === t.id)).join('')}<button type="button" class="chip" data-act="tt-inline">＋ Свой тип</button></div></div>
      <div id="ttInline" class="card hidden"><b>Новый тип поездки</b>
        <label class="f"><span>Название</span><input type="text" id="ttName" placeholder="Например: Магазин, Дача, Врач" maxlength="30"></label>
        <span class="muted">Значок</span>${iconGrid(TRIP_ICONS[2], 'ttIcon')}
        <button type="button" class="btn small" data-act="tt-inline-add">Добавить</button></div>
      ${field('purpose', 'Куда / зачем', e.purpose, { placeholder: 'Например: к клиенту, на дачу' })}`;
  } else if (type === 'charge') {
    inner += `<div class="two">${field('kwh', 'кВт·ч', e.kwh, { type: 'number' })}${field('price', 'Цена за кВт·ч', e.price, { type: 'number' })}</div>
      ${field('amount', 'Сумма', e.amount, { type: 'number', placeholder: 'посчитается сама' })}
      <div class="hint">Заполните любые два поля из трёх, третье посчитается само. Бесплатная зарядка: цена 0.</div>
      <label class="check"><input type="checkbox" name="full" ${e.full !== false ? 'checked' : ''}> Зарядил до 100%</label>
      <div class="hint">Для точного расхода отмечайте полную зарядку.</div>
      <div class="card" id="fillInfo" hidden></div>
      ${field('station', 'Где заряжал', e.station, { placeholder: 'Дом, станция...' })}`;
  } else if (type === 'fuel') {
    inner += (hasGas(c) ? field('fuelKind', 'Что заправили', e.fuelKind || 'main', { type: 'select', options: [['main', mainFuelName(c)], ['gas', 'Газ']] }) : '') +
      `<div class="two">${field('liters', U.gal() ? 'Галлонов' : 'Литров', dispV(e.liters), { type: 'number' })}${field('price', U.gal() ? 'Цена за галлон' : 'Цена за литр', dispP(e.price), { type: 'number' })}</div>
      ${field('amount', 'Сумма', e.amount, { type: 'number', placeholder: 'посчитается сама' })}
      <div class="hint">Заполните любые два поля из трёх, третье посчитается само.</div>
      <label class="check"><input type="checkbox" name="full" ${e.full !== false ? 'checked' : ''}> Залил полный бак</label>
      <div class="hint">Для точного расхода отмечайте полный бак.</div>
      <div class="card" id="fillInfo" hidden></div>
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
      const o = { ...e, id: e.id || uid(), carId: e.carId || S.settings.carId, type, date: d.date || today(), odo: keepD(isNew ? null : e.odo, num(d.odo)), note: d.note, photo: d.photo || null };
      if (isFill && o.odo == null && odoNow()) o.odo = odoNow();
      if (type === 'trip') {
        const start = keepD(e.startOdo, num(d.startOdo));
        if (o.odo == null || start == null || o.odo <= start) { toast('Одометр в конце должен быть больше, чем в начале'); return false; }
        const dist = o.odo - start;
        let city = keepD(e.cityKm, num(d.cityKm));
        city = city == null ? dist * (num(d.cityPct) || 0) / 100 : Math.max(0, Math.min(dist, city));
        Object.assign(o, { startOdo: start, distance: rnd(dist, 2), cityKm: rnd(city, 2), hwKm: rnd(dist - city, 2), cityPct: num(d.cityPct), purpose: d.purpose, tag: tripType(d.tag).id, amount: 0 });
      } else if (type === 'charge') {
        const [q, p, a] = triple(num(d.kwh), num(d.price), num(d.amount));
        if (a == null) { toast('Заполните хотя бы кВт·ч и цену или сумму'); return false; }
        Object.assign(o, { kwh: q, price: p, amount: a, full: !!d.full, station: d.station });
      } else if (type === 'fuel') {
        const [q, p, a] = triple(num(d.liters), num(d.price), num(d.amount));
        if (a == null) { toast('Заполните хотя бы объём и цену или сумму'); return false; }
        Object.assign(o, { liters: keep(e.liters, q, U.v, U.vIn, 2), price: keep(e.price, p, U.pv, U.pvIn, 3), amount: a, full: !!d.full, station: d.station, fuelBrand: d.fuelBrand, fuelKind: d.fuelKind || 'main' });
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
      if (pre && pre.gps) GpsTrip.clear();
      const pv = isFill && o.full && o.odo ? Calc.fillPreview(carEntries(), fillOpts(type, o.fuelKind), o.odo, type === 'charge' ? o.kwh : o.liters, true, o.id) : null;
      toast(pv && pv.per != null ? `Сохранено. Пройдено ${km(pv.km)}, расход ${type === 'charge' ? consE(pv.per) : cons(pv.per)}` : 'Сохранено');
    },
    onDelete: isNew ? null : () => remove('entries', e.id),
  });
  if (type === 'trip') bindTrip(isNew && !pre);
  if (type === 'trip' && e.route && e.route.length > 1) showRoute('tripMap', e.route);
  if (type === 'trip' && e.route && e.route.length && e.addrV !== 2) fillAddresses(e);
  if (isFill) bindFill(type, e);
}

const fillOpts = (type, kind) => type === 'charge' ? { type: 'charge', qty: 'kwh' } : { kind: kind || 'main' };

// Форма заправки: сколько проехали с прошлой полной заправки (по поездкам) и какой расход
function bindFill(type, e) {
  const f = $('#sf'), g = n => f.querySelector(`[name=${n}]`), box = $('#fillInfo');
  const upd = () => {
    const odoIn = num(g('odo').value);
    const odo = odoIn != null ? U.dIn(odoIn) : odoNow();
    if (!odo) { box.hidden = true; return; }
    let q = num(g(type === 'charge' ? 'kwh' : 'liters').value);
    if (q == null) {
      const p = num(g('price').value), a = num(g('amount').value);
      if (p && a != null) q = a / p;
    }
    if (q != null && type === 'fuel') q = U.vIn(q);
    const kind = g('fuelKind') ? g('fuelKind').value : 'main';
    const pv = Calc.fillPreview(carEntries(), fillOpts(type, kind), odo, q, g('full').checked, e.id);
    if (!pv) { box.hidden = false; box.innerHTML = '<div class="muted">Это первая полная заправка. Расход посчитается со следующей.</div>'; return; }
    const split = pv.n && (pv.city || pv.hw) ? `<div class="muted">город ${km(pv.city)}, трасса ${km(pv.hw)}</div>` : '';
    box.hidden = false;
    box.innerHTML = `<div>С прошлой полной заправки (${fmtDate(pv.prev.date)}): <b>${km(pv.km)}</b></div>
      <div class="muted">${pv.n ? `по ${pv.n} ${(pv.n === 1 ? 'поездке' : 'поездкам')}` : 'поездок не записано, по одометру'}</div>${split}
      <div style="margin-top:6px">Расход: <b>${pv.per != null ? (type === 'charge' ? consE(pv.per) : cons(pv.per)) : g('full').checked ? 'введите объём' : 'посчитается, когда зальёте полный бак'}</b></div>`;
  };
  f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
}

// Ползунок «город / трасса» и поля с километрами связаны между собой
function bindTrip(isNew) {
  const f = $('#sf'), g = n => f.querySelector(`[name=${n}]`);
  const dist = () => { const a = num(g('startOdo').value), b = num(g('odo').value); return a != null && b != null && b > a ? b - a : null; };
  const showDist = () => { const d = dist(); $('#tripDist').textContent = d ? `${fmtNum(d, Number.isInteger(d) ? 0 : 2)} ${U.dl()}` : 'введите одометр в конце'; return d; };
  const fromSlider = () => { const d = showDist(); if (d) { const c = rnd(d * g('cityPct').value / 100, 2); g('cityKm').value = c; g('hwKm').value = rnd(d - c, 2); } };
  const fromField = (own, other, ownIsCity) => {
    const d = showDist(), v = num(g(own).value);
    if (!d || v == null) return;
    const x = Math.max(0, Math.min(d, v));
    g(other).value = rnd(d - x, 2);
    g('cityPct').value = Math.round((ownIsCity ? x : d - x) / d * 100);
  };
  g('cityPct').addEventListener('input', fromSlider);
  g('odo').addEventListener('input', fromSlider);
  g('startOdo').addEventListener('input', fromSlider);
  g('cityKm').addEventListener('input', () => fromField('cityKm', 'hwKm', true));
  g('hwKm').addEventListener('input', () => fromField('hwKm', 'cityKm', false));
  if (isNew) fromSlider(); else showDist();
}

function odoForm() {
  const c = car();
  sheetForm('Обновить пробег', `${field('odo', `Пробег сейчас, ${U.dl()}`, '', { type: 'number', placeholder: odoNow() ? `было ${fmtNum(U.d(odoNow()))}` : '', required: true })}${ocrBlock()}`, {
    onSubmit: async d => {
      const v = num(d.odo);
      if (!v) { toast('Введите пробег'); return false; }
      await save('cars', { ...c, manualOdo: { odo: keepD(null, v), date: today() } });
      toast('Пробег обновлён');
    },
  });
}

function entryLine(e, pf) {
  const t = TYPES[e.type];
  let title = t.name, sub = [];
  if (e.type === 'fuel') { title = `${e.fuelKind === 'gas' ? 'Газ' : 'Заправка'}${e.liters ? ` ${vol(e.liters)}` : ''}`; if (pf && pf.has(e.id)) sub.push(pf.get(e.id)); if (e.station) sub.push(e.station); }
  if (e.type === 'charge') { title = `Зарядка${e.kwh ? ` ${fmtNum(e.kwh, 1)} кВт·ч` : ''}`; if (pf && pf.has(e.id)) sub.push(pf.get(e.id)); if (e.station) sub.push(e.station); }
  if (e.type === 'expense') title = e.category || 'Расход';
  if (e.type === 'trip') {
    title = `Поездка ${kmT(e.distance)}${e.tag && e.tag !== 'personal' ? ' ' + tripType(e.tag).icon : ''}`;
    if (e.startTime) sub.push(`${hhmm(e.startTime)}–${hhmm(e.endTime)}`);
    if (e.purpose) sub.push(e.purpose);
    sub.push(`город ${kmT(e.cityKm)}, трасса ${kmT(e.hwKm)}`);
  }
  if (e.type === 'service') { if (e.works) sub.push(e.works.split('\n')[0]); }
  if (e.type === 'repair') { if (e.problem) title = `Ремонт: ${e.problem}`; }
  if (e.odo) sub.unshift(km(e.odo));
  sub.unshift(fmtDate(e.date));
  if (e.note) sub.push(e.note);
  return `<button class="list-item" data-act="edit-entry" data-id="${e.id}">
    <span class="ico">${t.ico}</span>
    <span class="grow"><div class="t">${h(title)}${e.photo ? ' 📷' : ''}</div><div class="s">${h(sub.join(' · '))}</div></span>
    <span class="amt">${e.type === 'trip' ? '' : money(e.amount)}</span></button>`;
}

// ---------- Поездка по GPS ----------
const fmtDur = ms => { const m = Math.floor(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`; };
function gpsBody(t, err) {
  if (!t) return `<p>Нажмите «Начать». Программа сама посчитает километры, а по скорости поделит их на город и трассу (быстрее ${GpsTrip.getHwKmh()} км/ч считается трассой, это меняется в настройках).</p>
    ${Native.is ? `<div class="hint">Можно гасить экран и открыть навигатор: пока в шторке висит «Идёт запись поездки», километры считаются.</div>
    <div class="card"><b>Один раз настройте телефон</b>, иначе Xiaomi/POCO остановит запись при погашенном экране:
      <ol style="margin:6px 0 6px 18px;padding:0">
        <li>Местоположение: <b>Разрешить всегда</b>.</li>
        <li>Контроль активности (батарея): <b>Нет ограничений</b>.</li>
        <li>Автозапуск: <b>включить</b>.</li>
      </ol>
      <button type="button" class="btn secondary small" data-act="gps-settings">Открыть настройки приложения</button></div>`
    : '<div class="hint">Пока идёт запись, программа должна быть открыта, экран не гаснет сам. Браузер не даёт записывать GPS при выключенном экране. В Android-версии этого ограничения нет.</div>'}`;
  const tot = t.city + t.hw;
  return `<div class="kpi" style="padding:0"><div class="l">Пройдено</div><div class="v">${km(tot)}</div></div>
    <div class="row muted" style="margin:6px 0"><span class="grow">🏙️ город ${km(t.city)}</span><span>🛣️ трасса ${km(t.hw)}</span></div>
    <div class="muted">В пути ${fmtDur(Date.now() - t.startedAt)}${GpsTrip.running() ? ' · 🟢 запись идёт' : ' · ⏸ на паузе'}</div>
    ${t.gapSec > 60 ? `<div class="hint">Сигнал пропадал или экран гас примерно ${Math.round(t.gapSec / 60)} мин. Этот кусок посчитан по прямой, проверьте одометр в конце.</div>` : ''}
    ${err ? `<div class="hint" style="color:#dc2626">${err.code === 1 ? 'Нет доступа к местоположению. Разрешите его в настройках браузера для этого сайта.' : 'GPS пока не ловит, подождите на открытом месте.'}</div>` : ''}`;
}
function gpsSheet() {
  if (!navigator.geolocation && !Native.is) return toast('Этот телефон не даёт доступ к GPS');
  const t = GpsTrip.load();
  openSheet(`<h3>📍 Поездка по GPS</h3><div id="gpsBody">${gpsBody(t)}</div>
    ${!t ? '<button class="btn block" data-act="gps-start">▶️ Начать</button>'
      : `${GpsTrip.running() ? '<button class="btn secondary block" data-act="gps-pause">⏸ Пауза</button>' : '<button class="btn secondary block" data-act="gps-start">▶️ Продолжить</button>'}
      <button class="btn block" data-act="gps-finish">🏁 Закончить поездку</button>
      <button class="btn danger block" data-act="gps-cancel">Удалить поездку</button>`}
    <button class="btn secondary block" data-act="gps-hide">Свернуть</button>`);
}
function gpsUpdate(t, err) {
  const b = $('#gpsBody'); if (b) b.innerHTML = gpsBody(t, err);
  const hb = $('#gpsHome'); if (hb && t) hb.textContent = `${km(t.city + t.hw)} · ${fmtDur(Date.now() - t.startedAt)}`;
}
// ---------- Подробности поездки по GPS: время, скорость, адреса, карта ----------
const fmtSec = sec => { sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return h ? `${h} ч ${m} мин ${s} с` : `${m} мин ${s} с`; };
function tripInfo(e) {
  const kmh = v => v == null ? '—' : `${fmtNum(U.mi() ? v / MI : v, 1)} ${U.mi() ? 'mph' : 'км/ч'}`;
  const addr = (a, which) => a ? h(a) : `<span class="muted" data-addr="${which}">${e.route && e.route.length ? 'определяю адрес…' : '—'}</span>`;
  return `<div class="card">
    ${e.route && e.route.length > 1 ? `<div id="tripMap" class="tripmap"></div>${routeHasHw(e.route) ? '<div class="muted map-legend"><span class="ln city"></span> город <span class="ln hw"></span> трасса</div>' : ''}` : ''}
    <div class="two" style="margin-top:8px"><div><div class="muted">Расстояние</div><b>${kmT(e.distance != null ? e.distance : rnd((e.odo || 0) - (e.startOdo || 0), 2))}</b></div>
      <div><div class="muted">В пути</div><b>${e.durationSec ? fmtSec(e.durationSec) : '—'}</b></div></div>
    <div class="two" style="margin-top:6px"><div><div class="muted">Средняя скорость</div><b>${kmh(e.avgKmh)}</b></div>
      <div><div class="muted">Максимальная</div><b>${kmh(e.maxKmh)}</b></div></div>
    <div style="margin-top:8px">▶️ ${e.startTime ? hhmm(e.startTime) : ''} <span id="addrStart">${addr(e.startAddr, 'start')}</span></div>
    <div style="margin-top:4px">⏹ ${e.endTime ? hhmm(e.endTime) : ''} <span id="addrEnd">${addr(e.endAddr, 'end')}</span></div>
  </div>`;
}

// Карта маршрута: MapLibre (грузится только когда нужна) и бесплатная карта OpenFreeMap с русскими подписями
let mapLibP = null;
function loadMapLib() {
  if (window.maplibregl) return Promise.resolve();
  if (mapLibP) return mapLibP;
  mapLibP = new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'vendor/maplibre/maplibre-gl.css'; document.head.appendChild(css);
    const sc = document.createElement('script'); sc.src = 'vendor/maplibre/maplibre-gl.js';
    sc.onload = () => res(); sc.onerror = () => { mapLibP = null; rej(new Error('карта не загрузилась')); };
    document.head.appendChild(sc);
  });
  return mapLibP;
}
// Маршрут кусками: подряд идущие точки с одинаковой отметкой (город/трасса) — одна линия своего цвета
function routeSegments(pts) {
  const features = [];
  let cur = null;
  for (let i = 1; i < pts.length; i++) {
    const hw = pts[i][2] === 1 ? 1 : 0, a = [pts[i - 1][1], pts[i - 1][0]], b = [pts[i][1], pts[i][0]];
    if (cur && cur.properties.hw === hw) cur.geometry.coordinates.push(b);
    else { cur = { type: 'Feature', properties: { hw }, geometry: { type: 'LineString', coordinates: [a, b] } }; features.push(cur); }
  }
  return { type: 'FeatureCollection', features };
}
const routeHasHw = pts => !!pts && pts.some(p => p.length > 2);
async function showRoute(id, pts) {
  try { await loadMapLib(); } catch (e) { return; }
  const el = document.getElementById(id);
  if (!el || !window.maplibregl) return;
  const coords = pts.map(([lat, lon]) => [lon, lat]);
  const b = coords.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
  let map;
  try {
    map = new maplibregl.Map({ container: el, style: 'https://tiles.openfreemap.org/styles/liberty', bounds: b, fitBoundsOptions: { padding: 30 },
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
  } catch (e) { el.innerHTML = '<div class="muted" style="padding:12px">Карта не поддерживается на этом телефоне</div>'; return; }
  el._map = map;
  map.on('load', () => {
    // Подписи по-русски, где они есть в OpenStreetMap
    for (const l of map.getStyle().layers) {
      const tf = l.type === 'symbol' && map.getLayoutProperty(l.id, 'text-field');
      if (tf && /name/.test(JSON.stringify(tf)) && !/ref/.test(JSON.stringify(tf))) {
        try { map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ru'], ['get', 'name:latin'], ['get', 'name_en'], ['get', 'name']]); } catch (e) { /* слой без названий */ }
      }
    }
    map.addSource('route', { type: 'geojson', data: routeSegments(pts) });
    map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['case', ['==', ['get', 'hw'], 1], '#f97316', '#2563eb'], 'line-width': 5 } });
    map.addSource('ends', { type: 'geojson', data: { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { c: '#16a34a' }, geometry: { type: 'Point', coordinates: coords[0] } },
      { type: 'Feature', properties: { c: '#dc2626' }, geometry: { type: 'Point', coordinates: coords[coords.length - 1] } }] } });
    map.addLayer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': 7, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  });
}

// Адрес по координатам (OpenStreetMap Nominatim). Нужен интернет; без него адрес определится при следующем открытии.
async function reverseGeocode(lat, lon) {
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=ru&lat=${lat}&lon=${lon}`);
  if (!r.ok) throw new Error('нет адреса');
  const j = await r.json(), a = j.address || {};
  const street = [a.road || a.pedestrian || a.neighbourhood, a.house_number].filter(Boolean).join(' ');
  const city = a.city || a.town || a.village || a.suburb || '';
  return [street, city].filter(Boolean).join(', ') || j.display_name || null;
}
async function fillAddresses(e) {
  const pts = e.route; if (!pts || !pts.length) return;
  const put = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  try {
    const fresh = e.addrV === 2;
    const a1 = (fresh && e.startAddr) || await reverseGeocode(pts[0][0], pts[0][1]);
    put('addrStart', a1 || '—');
    await new Promise(r => setTimeout(r, 1100)); // правило сервиса: не чаще 1 запроса в секунду
    const last = pts[pts.length - 1];
    const a2 = (fresh && e.endAddr) || await reverseGeocode(last[0], last[1]);
    put('addrEnd', a2 || '—');
    e.startAddr = a1; e.endAddr = a2; e.addrV = 2;
    const saved = S.entries.find(x => x.id === e.id);
    if (saved && saved.addrV !== 2) await save('entries', { ...saved, startAddr: a1, endAddr: a2, addrV: 2 });
  } catch (err) {
    put('addrStart', e.startAddr || 'адрес не определён (нет интернета?)'); put('addrEnd', e.endAddr || '');
  }
}

async function checkUpdate() {
  toast('Проверяю…');
  try {
    const u = await Native.checkUpdate(APP_BUILD);
    if (!u) return toast(`У вас последняя версия, Build ${APP_BUILD}`);
    S.update = u; updateSheet(u);
  } catch (e) { toast(`Не удалось проверить: ${e.message}`); }
}
function updateSheet(u) {
  const apkBtn = u.store
    ? `<p class="muted">Это обновление приходит через Google Play. Откройте Play и нажмите «Обновить». Данные сохранятся.</p>
      <a class="btn block" href="${h(u.url)}" target="_blank" rel="noopener">▶️ Открыть Google Play</a>`
    : u.inApp
    ? `<p class="muted">Это обновление меняет Android-часть. Программа скачает его сама, а Android спросит «Обновить приложение?». Нажмите «Обновить». Данные сохранятся.</p>
      <button class="btn block" data-act="do-apk-update">🔄 Обновить</button><div class="muted" id="apkProgress" style="text-align:center"></div>`
    : `<p class="muted">Это обновление меняет Android-часть, поэтому скачается файл APK. Откройте его и нажмите «Обновить». Данные сохранятся.</p>
      <a class="btn block" href="${h(u.url)}" target="_blank" rel="noopener">⬇️ Скачать APK</a>`;
  openSheet(`<h3>Есть обновление: Build ${u.build}</h3>${u.notes ? `<p>${h(u.notes)}</p>` : ''}
    ${u.needApk ? apkBtn
    : `<p class="muted">Программа скачает обновление и перезапустится. Данные сохранятся.</p>
      <button class="btn block" data-act="do-update">🔄 Обновить</button>`}
    <button class="btn secondary block" data-act="close">Позже</button>`);
}
async function doUpdate() {
  const u = S.update; if (!u) return;
  toast('Скачиваю обновление…');
  try { await Native.applyWeb(u); } catch (e) {
    // Не вышло без APK: предлагаем APK, чтобы человек не застрял
    toast('Не удалось обновить без APK, нужен APK');
    if (u.apkUrl) updateSheet({ ...u, needApk: true, url: u.apkUrl });
  }
}
async function doApkUpdate() {
  const u = S.update; if (!u) return;
  const btn = $('#sheet [data-act=do-apk-update]'), pr = $('#apkProgress');
  if (btn) btn.disabled = true;
  if (pr) pr.textContent = 'Скачиваю…';
  try {
    await Native.installApk(u, p => { const el = $('#apkProgress'); if (el) el.textContent = `Скачиваю… ${p}%`; });
    if (pr) pr.textContent = 'Нажмите «Обновить» в окне Android';
  } catch (e) {
    if (pr) pr.textContent = '';
    toast(e.code === 'NO_PERMISSION' ? 'Разрешите программе устанавливать обновления и нажмите ещё раз' : (e.message || 'Не удалось обновить'));
    // Запасной путь: скачать APK через браузер
    if (e.code !== 'NO_PERMISSION') updateSheet({ ...u, inApp: false, url: u.apkUrl });
  } finally { const b = $('#sheet [data-act=do-apk-update]'); if (b) b.disabled = false; }
}

// Из записанного трека: готовая поездка (одометр в начале — последний известный пробег)
function tripFromTrack(t, note) {
  const dist = rnd(t.city + t.hw, 2);
  if (dist < 0.1) return null;
  const start = odoNow() || 0;
  const t0 = (t.first && t.first.t) || t.startedAt, t1 = (t.last && t.last.t) || Date.now();
  const sec = Math.max(1, Math.round((t1 - t0 - (t.pausedMs || 0)) / 1000));
  return { gps: true, id: uid(), date: Calc.toISO(new Date(t0)), startOdo: start, odo: rnd(start + dist, 2), cityKm: rnd(t.city, 2), hwKm: rnd(t.hw, 2),
    cityPct: Math.round(t.city / dist * 100), note, startTime: t0, endTime: t1, durationSec: sec, distance: dist, tag: 'personal',
    avgKmh: rnd(dist / (sec / 3600), 1), maxKmh: t.maxKmh ? rnd(t.maxKmh, 1) : null, route: t.pts || [] };
}
function gpsFinish() {
  const t = GpsTrip.load(); GpsTrip.stop();
  if (!t) return closeSheet();
  const pre = tripFromTrack(t, 'Записано по GPS');
  if (!pre) { GpsTrip.clear(); closeSheet(); render(); return toast('Поездка слишком короткая, не сохранена'); }
  delete pre.distance;
  entryForm('trip', null, pre);
  toast('Проверьте одометр в конце и сохраните');
}

// ---------- Поездки, записанные без открытой программы (Bluetooth магнитолы или ярлык «Поездка») ----------
let importing = false;
const NT_NOTE = { bt: 'Записано автоматически (Bluetooth)', widget: 'Записано по GPS (виджет)', shortcut: 'Записано по GPS (ярлык)' };
async function importNativeTrips() {
  if (importing || !car() || !(await Native.hasTrips())) return;
  importing = true;
  try {
    const { trips } = await Native.trips.pending();
    let added = 0, km = 0;
    for (const nt of trips || []) {
      let t = { startedAt: nt.startedAt || +nt.id, city: 0, hw: 0, gapSec: 0, last: null, pausedMs: nt.pausedMs || 0 };
      let afterPause = false;
      for (const p of nt.points || []) {
        if (p.lat == null) { if (p.pause) afterPause = true; continue; } // отметки паузы
        // Первая точка после паузы: путь, который проехали на паузе, не считаем
        if (afterPause && t.last) { t.last = p; afterPause = false; continue; }
        afterPause = false;
        t = GpsTrip.addPoint(t, p);
      }
      const o = tripFromTrack(t, NT_NOTE[nt.source] || 'Записано по GPS');
      if (o) {
        await save('entries', { ...o, carId: S.settings.carId, type: 'trip', amount: 0 });
        added++; km += o.distance;
      }
      await Native.trips.clear({ id: nt.id });
    }
    if (added) { toast(added === 1 ? `Добавлена поездка ${kmT(km)}` : `Добавлено поездок: ${added}, всего ${kmT(km)}`); render(); }
  } catch (e) { /* старый APK или нет файлов */ } finally { importing = false; }
}
// Время в пути без пауз (старый APK не знает про паузы — тогда от начала)
const ntDrive = st => st.driveMs != null ? st.driveMs + (st.paused ? 0 : Date.now() - (st.polledAt || Date.now())) : Date.now() - st.startedAt;
const ntLine = st => `${kmT(rnd(st.distKm, 2))} · ${fmtDur(ntDrive(st))}${st.paused ? ' · на паузе' : ''}`;
const ntCanPause = st => st && st.paused != null && st.source !== 'bt';
function ntBody() {
  const st = S.nativeTrip;
  if (!st || !st.active) return '<div class="hint">Запись идёт и при выключенном экране. Поставить на паузу или закончить можно здесь, в уведомлении или на виджете «Поездка» на рабочем столе.</div>';
  return `<div class="kpi" style="padding:0"><div class="l">Пройдено</div><div class="v">${kmT(rnd(st.distKm, 2))}</div></div>
    <div class="muted" style="margin:6px 0">В пути ${fmtDur(ntDrive(st))}${st.paused ? ' · ⏸ на паузе' : ' · 🟢 запись идёт'}</div>`;
}
// Поездка по GPS в Android-версии: пишет служба записи (как виджет), с паузой
function ntSheet() {
  const st = S.nativeTrip, on = st && st.active;
  openSheet(`<h3 id="ntHead">📍 Поездка по GPS${on && st.source === 'bt' ? ' (Bluetooth)' : ''}</h3><div id="ntBody">${ntBody()}</div>
    ${!on ? '<button class="btn block" data-act="nt-start">▶️ Начать</button>'
      : `${ntCanPause(st) ? (st.paused ? '<button class="btn block" data-act="nt-resume">▶️ Продолжить</button>' : '<button class="btn secondary block" data-act="nt-pause">⏸ Пауза</button>') : ''}
      <button class="btn ${st.paused ? 'secondary' : ''} block" data-act="nt-stop">🏁 Закончить поездку</button>`}
    <button class="btn secondary block" data-act="close">Свернуть</button>`);
}
async function ntCmd(m, msg) {
  try { await Native.trips[m](m === 'start' ? { source: 'manual' } : {}); } catch (e) { return toast('Не получилось: ' + (e.message || e)); }
  if (msg) toast(msg);
  setTimeout(pollNativeTrip, 700);
}
async function pollNativeTrip() {
  if (!(await Native.hasTrips())) return;
  try {
    const st = await Native.trips.status();
    const prev = S.nativeTrip || {};
    st.polledAt = Date.now();
    S.nativeTrip = st;
    if (prev.active && !st.active) setTimeout(importNativeTrips, 800);
    const changed = !!prev.active !== !!st.active || !!prev.paused !== !!st.paused;
    if ($('#ntHead')) { if (changed) ntSheet(); else $('#ntBody').innerHTML = ntBody(); }
    const el = document.getElementById('ntHome');
    if (el && st.active && !changed) el.textContent = ntLine(st);
    else if ((changed || !!el !== !!st.active) && S.tab === 'home' && $('#sheet').classList.contains('hidden')) render();
  } catch (e) { /* ничего */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  importNativeTrips(); pollNativeTrip();
  // вернулись из настроек телефона — обновить галочки разрешений
  if (document.getElementById('autoTripHead')) autoTripSheet();
});
setInterval(() => { if (document.visibilityState === 'visible') pollNativeTrip(); }, 5000);

// Настройка автозаписи: магнитола и разрешения
async function autoTripSheet() {
  let st;
  try { st = await Native.trips.setup(); } catch (e) { return toast(e.code === 'OLD_APK' ? 'Нужно обновить программу (новый APK)' : e.message); }
  const row = (ok, text, act, btn) => `<div class="row" style="margin:8px 0"><span class="grow">${ok ? '✅' : '⚠️'} ${text}</span>${ok ? '' : `<button class="btn secondary small" data-act="${act}">${btn}</button>`}</div>`;
  openSheet(`<h3 id="autoTripHead">🚗 Автозапись поездок</h3>
    <p class="muted">Телефон подключился к магнитоле по Bluetooth — запись поездки начинается сама. Отключился больше чем на 2 минуты — поездка заканчивается и появляется в журнале, когда вы откроете программу.</p>
    <div class="card"><div class="row"><span class="grow">Магнитола: <b>${st.name ? h(st.name) : 'не выбрана'}</b></span><button class="btn secondary small" data-act="bt-pick">${st.name ? 'Сменить' : 'Выбрать'}</button></div>
      ${st.name ? '<button class="btn secondary small" data-act="bt-off" style="margin-top:8px">Выключить автозапись</button>' : ''}</div>
    <div class="card"><b>Разрешения</b>
      ${row(st.bgLocation, 'Геолокация «Разрешить всегда»', 'bt-loc', 'Разрешить')}
      ${row(st.battery, 'Батарея без ограничений', 'bt-battery', 'Снять')}
      ${row(st.notifications, 'Уведомления', 'bt-appsettings', 'Открыть')}
      <div class="hint">На Xiaomi/POCO ещё включите «Автозапуск»: Настройки → Приложения → Учёт автомобиля → Автозапуск.</div>
      <button class="btn secondary block" data-act="bt-appsettings">Открыть настройки приложения</button></div>
    <div class="hint">Ещё можно начать запись без Bluetooth: виджет «Поездка» на рабочем столе (подержите палец на пустом месте экрана → «Виджеты» → «Учёт автомобиля») или ярлык — подержите палец на значке программы и выберите «Поездка».</div>
    <button class="btn secondary block" data-act="close">Готово</button>`);
}
// Пояснение перед запросом геолокации «всегда» (так требует Google Play)
function locDisclosure() {
  openSheet(`<h3>📍 Доступ к местоположению</h3>
    <p>«Учёт автомобиля» использует ваше местоположение, <b>даже когда программа закрыта или не используется</b>, чтобы:</p>
    <ul><li>автоматически записывать поездку, когда телефон подключается к магнитоле по Bluetooth;</li>
      <li>записывать поездку, начатую ярлыком «Поездка» или кнопкой GPS.</li></ul>
    <p class="muted">Из точек маршрута считаются километры, город/трасса и скорость. Они хранятся только в телефоне (и в вашей копии на Google Диске, если она включена). Пока идёт запись, в шторке видно уведомление «Идёт поездка». Рекламы нет.</p>
    <p class="muted">Дальше Android спросит разрешение — выберите «Разрешить в любом режиме» (или «Всегда»).</p>
    <button class="btn block" data-act="bt-loc-ok">Продолжить</button>
    <button class="btn secondary block" data-act="bt-setup">Не сейчас</button>`);
}
async function btPick() {
  try {
    const r = await Native.trips.devices();
    if (!r.devices.length) return toast(r.enabled ? 'Нет сопряжённых устройств. Сначала подключите телефон к магнитоле.' : 'Включите Bluetooth и нажмите ещё раз');
    openSheet(`<h3>Выберите магнитолу</h3><p class="muted">Список устройств, с которыми телефон уже соединялся.</p>
      ${r.devices.map(d => `<button class="list-item" data-act="bt-set" data-mac="${h(d.mac)}" data-name="${h(d.name)}"><span class="ico">🔊</span><span class="grow t">${h(d.name)}</span></button>`).join('')}
      <button class="btn secondary block" data-act="bt-setup">Назад</button>`);
  } catch (e) { toast(e.code === 'NO_PERMISSION' ? 'Разрешите доступ к Bluetooth (устройства поблизости)' : e.message); }
}

function addMenu() {
  const c = car();
  if (!c) return carForm();
  const items = [];
  items.push(['trip', '🧭', 'Поездка (вписать пробег)']);
  if (hasLiquid(c)) items.push(['fuel', '⛽', 'Заправка']);
  if (canCharge(c)) items.push(['charge', '🔌', 'Зарядка']);
  items.push(['expense', '💳', 'Расход'], ['service', '🛠️', 'ТО'], ['repair', '🔧', 'Ремонт']);
  openSheet(`<h3>Что добавить?</h3>
    ${items.map(([t, i, n]) =>
      `<button class="list-item" data-act="new-entry" data-type="${t}"><span class="ico">${i}</span><span class="grow t">${n}</span></button>`).join('')}
    <button class="list-item" data-act="gps-open"><span class="ico">📍</span><span class="grow t">Поездка по GPS<div class="muted" style="font-size:12px">километры, город и трасса посчитаются сами</div></span></button>
    <button class="list-item" data-act="odo"><span class="ico">🔢</span><span class="grow t">Обновить пробег</span></button>
    <button class="list-item" data-act="new-reminder"><span class="ico">🔔</span><span class="grow t">Напоминание</span></button>
    <button class="list-item" data-act="new-doc"><span class="ico">📄</span><span class="grow t">Документ</span></button>
    <button class="btn secondary block" data-act="close">Отмена</button>`);
}

// ---------- Напоминания ----------
function reminderForm(r) {
  const isNew = !r || !r.id;
  r = r || {};
  const mode = r.mode || (r.dueDate && !r.intervalKm && !r.intervalMonths ? 'date' : (isNew ? 'interval' : (r.intervalKm || r.intervalMonths ? 'interval' : 'date')));
  sheetForm(isNew ? 'Новое напоминание' : 'Напоминание', `
    ${field('title', 'Что сделать', r.title, { required: true, placeholder: 'Например: Замена масла' })}
    ${field('mode', 'Как напоминать', mode, { type: 'select', options: [['interval', `Регулярно: каждые N ${U.dl()} или месяцев`], ['date', 'Один раз к дате или пробегу']] })}
    <div data-mode="interval">
      <div class="two">${field('intervalKm', `Каждые, ${U.dl()}`, dispD(r.intervalKm), { type: 'number' })}${field('intervalMonths', 'Каждые, месяцев', r.intervalMonths, { type: 'number' })}</div>
      <div class="hint">Когда делали последний раз:</div>
      <div class="two">${field('lastDate', 'Дата', r.lastDate, { type: 'date' })}${field('lastOdo', `Пробег, ${U.dl()}`, dispD(r.lastOdo), { type: 'number' })}</div>
    </div>
    <div data-mode="date">
      <div class="two">${field('dueDate', 'К дате', r.dueDate, { type: 'date' })}${field('dueOdo', `К пробегу, ${U.dl()}`, dispD(r.dueOdo), { type: 'number' })}</div>
    </div>
    ${field('note', 'Заметка', r.note, { type: 'textarea' })}
  `, {
    onSubmit: async d => {
      if (!d.title) { toast('Напишите, что сделать'); return false; }
      const o = { ...r, id: r.id || uid(), carId: r.carId || S.settings.carId, title: d.title, note: d.note };
      delete o.mode;
      if (d.mode === 'interval') Object.assign(o, { intervalKm: keepD(r.intervalKm, num(d.intervalKm)), intervalMonths: num(d.intervalMonths), lastDate: d.lastDate || null, lastOdo: keepD(r.lastOdo, num(d.lastOdo)), dueDate: null, dueOdo: null });
      else Object.assign(o, { dueDate: d.dueDate || null, dueOdo: keepD(r.dueOdo, num(d.dueOdo)), intervalKm: null, intervalMonths: null });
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
  if (st.dueOdo) parts.push(st.kmLeft < 0 ? `пробег превышен на ${km(-st.kmLeft)}` : `на ${km(st.dueOdo)} (осталось ${km(st.kmLeft)})`);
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
    ${list.map((t, i) => `<label class="check"><input type="checkbox" name="t[]" value="${i}" checked> ${h(t.title)}${t.intervalKm ? ` — ${km(t.intervalKm)}` : ''}${t.intervalMonths ? ` / ${t.intervalMonths} мес.` : ''}${t.byDate ? ' — по дате' : ''}</label>`).join('')}`, {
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

// ---------- Шины ----------
const SEASONS = ['Летние', 'Зимние', 'Всесезонные'];
const carTires = () => S.tires.filter(t => t.carId === S.settings.carId);
const tireMounted = t => !!t && (t.mounts || []).length > 0 && !t.mounts[t.mounts.length - 1].offDate;
const tireName = t => [t.season, t.brand, t.model].filter(Boolean).join(' ') || 'Шины';
function tireKm(t) {
  const now = odoNow();
  return (t.mounts || []).reduce((s, m) => s + Math.max(0, (m.offOdo != null ? m.offOdo : now) - (m.onOdo || 0)), 0);
}

async function unmountAll(date, odo) {
  for (const t of carTires().filter(tireMounted)) {
    const mounts = t.mounts.slice();
    mounts[mounts.length - 1] = { ...mounts[mounts.length - 1], offDate: date, offOdo: odo };
    await save('tires', { ...t, mounts });
  }
}

function tiresView() {
  const list = carTires().sort((a, b) => tireMounted(b) - tireMounted(a));
  openSheet(`<h3>🛞 Шины</h3>
    ${list.length ? list.map(t => `<button class="list-item" data-act="edit-tire" data-id="${t.id}"><span class="ico">🛞</span>
      <span class="grow"><div class="t">${h(tireName(t))} ${tireMounted(t) ? '<span class="badge ok">на машине</span>' : ''}</div>
      <div class="s">${h([t.size, t.dot ? `${t.dot} г.` : '', `пробег ${km(tireKm(t))}`].filter(Boolean).join(' · '))}</div></span></button>`).join('')
      : '<div class="card muted">Добавьте летний и зимний комплект, и приложение будет считать пробег каждого.</div>'}
    <button class="btn block" data-act="new-tire">+ Комплект шин</button>
    <button class="btn secondary block" data-act="tire-reminder">🔔 Напомнить о переобувке</button>
    <button class="btn secondary block" data-act="close">Закрыть</button>`);
}

function tireForm(t) {
  const isNew = !t;
  t = t || {};
  const mounted = tireMounted(t);
  sheetForm(isNew ? 'Новый комплект шин' : tireName(t), `
    ${!isNew ? `<div class="card"><div>Пробег на этом комплекте: <b>${km(tireKm(t))}</b></div>
      ${(t.mounts || []).slice().reverse().map(m => `<div class="muted">${fmtDate(m.onDate)} — ${m.offDate ? fmtDate(m.offDate) : 'сейчас'}</div>`).join('')}
      <button type="button" class="btn small" style="margin-top:8px" data-act="${mounted ? 'unmount-tire' : 'mount-tire'}" data-id="${t.id}">${mounted ? 'Снять с машины' : 'Поставить на машину'}</button></div>` : ''}
    ${field('season', 'Сезон', t.season || 'Летние', { type: 'select', options: SEASONS })}
    <div class="two">${field('brand', 'Марка', t.brand)}${field('model', 'Модель', t.model)}</div>
    <div class="two">${field('size', 'Размер', t.size, { placeholder: '205/55 R16' })}${field('dot', 'Год выпуска', t.dot, { type: 'number' })}</div>
    <div class="two">${field('purchaseDate', 'Дата покупки', t.purchaseDate, { type: 'date' })}${field('price', 'Цена комплекта', t.price, { type: 'number' })}</div>
    ${isNew ? `<label class="check"><input type="checkbox" name="addExpense" checked> Добавить покупку в расходы</label>
      <label class="check"><input type="checkbox" name="mountNow"> Сейчас стоят на машине</label>` : ''}
    ${field('note', 'Заметка', t.note, { type: 'textarea' })}
    ${photoField('photo', t.photo, 'Фото шин')}
  `, {
    onSubmit: async d => {
      const o = { ...t, id: t.id || uid(), carId: t.carId || S.settings.carId, season: d.season, brand: d.brand, model: d.model, size: d.size, dot: num(d.dot),
        purchaseDate: d.purchaseDate || null, price: num(d.price), note: d.note, photo: d.photo || null, mounts: t.mounts || [] };
      if (isNew && d.mountNow) { await unmountAll(today(), odoNow()); o.mounts = [{ onDate: today(), onOdo: odoNow() }]; }
      await save('tires', o);
      if (isNew && d.addExpense && o.price) await save('entries', { id: uid(), carId: o.carId, type: 'expense', category: 'Запчасти и аксессуары', date: o.purchaseDate || today(), amount: o.price, note: `Шины: ${tireName(o)}` });
      toast('Сохранено');
    },
    onDelete: isNew ? null : () => remove('tires', t.id),
  });
}

function mountForm(t) {
  sheetForm(`Поставить: ${tireName(t)}`, `
    <div class="two">${field('date', 'Дата', today(), { type: 'date' })}${field('odo', `Пробег, ${U.dl()}`, dispD(odoNow()), { type: 'number' })}</div>
    ${field('cost', 'Стоимость шиномонтажа (если был)', '', { type: 'number' })}
    <div class="hint">Комплект, который стоял на машине, будет снят с этой датой и пробегом.</div>`, {
    submitText: 'Поставить',
    onSubmit: async d => {
      const date = d.date || today();
      const odo = keepD(odoNow(), num(d.odo)) || odoNow();
      await unmountAll(date, odo);
      const fresh = S.tires.find(x => x.id === t.id);
      await save('tires', { ...fresh, mounts: [...(fresh.mounts || []), { onDate: date, onOdo: odo }] });
      const cost = num(d.cost);
      if (cost) await save('entries', { id: uid(), carId: t.carId, type: 'expense', category: 'Шиномонтаж', date, odo, amount: cost, note: `Поставили: ${tireName(t)}` });
      toast('Шины поставлены');
    },
  });
}

async function unmountTire(t) {
  const mounts = t.mounts.slice();
  mounts[mounts.length - 1] = { ...mounts[mounts.length - 1], offDate: today(), offOdo: odoNow() };
  await save('tires', { ...t, mounts });
  closeSheet(); render(); toast('Шины сняты');
}

// ---------- Экспорт / импорт ----------
function backupData() {
  return { app: 'car-app', format: 1, appVersion: APP_VERSION, appBuild: APP_BUILD, exportedAt: new Date().toISOString(),
    cars: S.cars, entries: S.entries, reminders: S.reminders, docs: S.docs, tires: S.tires,
    settings: { currency: S.settings.currency, theme: S.settings.theme, customCats: S.settings.customCats, tripTypes: S.settings.tripTypes || [], distUnit: S.settings.distUnit, volUnit: S.settings.volUnit, tiresEnabled: S.settings.tiresEnabled } };
}

async function exportJSON() {
  const data = backupData();
  const name = `avto-kopiya-${today()}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  await shareOrDownload(blob, name);
  S.settings.lastBackup = today();
  await saveSettings();
  render();
}

async function shareOrDownload(blob, name) {
  if (Native.is) {
    try { await Native.shareFile(name, await blob.text()); } catch (e) { if (!/cancel/i.test(e.message || '')) toast(`Не удалось: ${e.message}`); }
    return;
  }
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
  const cols = ['Машина', 'Дата', 'Тип', 'Категория', `Пробег, ${U.dl()}`, 'Количество', 'Единица', 'Цена за единицу', 'Сумма', 'Где', 'Описание', 'Заметка'];
  const q = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const carName = id => (S.cars.find(c => c.id === id) || {}).name || '';
  const rows = [...S.entries].sort((a, b) => a.date < b.date ? -1 : 1).map(e => [carName(e.carId), fmtDate(e.date), TYPES[e.type].name, entryCat(e), e.odo != null ? rnd(U.d(e.odo), 0) : null,
    e.type === 'charge' ? e.kwh : e.liters != null ? rnd(U.v(e.liters), 2) : null, e.type === 'charge' ? 'кВт·ч' : e.type === 'fuel' ? U.vl() : '',
    e.type === 'charge' ? e.price : e.price != null ? rnd(U.pv(e.price), 3) : null, e.amount,
    e.station || e.place || '', [e.problem, e.works, e.purpose, e.type === 'trip' ? `${e.tag && e.tag !== 'personal' ? tripType(e.tag).name.toLowerCase() + ', ' : ''}город ${rnd(U.d(e.cityKm || 0), 0)}, трасса ${rnd(U.d(e.hwKm || 0), 0)} ${U.dl()}` : ''].filter(Boolean).join(': '), e.note].map(v => typeof v === 'number' ? String(v).replace('.', ',') : v).map(q).join(';'));
  const csv = '\ufeff' + [cols.join(';'), ...rows].join('\r\n');
  shareOrDownload(new Blob([csv], { type: 'text/csv' }), `avto-rashody-${today()}.csv`);
}

function importStart(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let data;
    try { data = JSON.parse(reader.result); } catch { return toast('Это не файл копии приложения'); }
    showImport(data);
  };
  reader.readAsText(file);
}

function showImport(data) {
  {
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
  }
}

// ---------- Google Диск ----------
// Вход: в первый раз пользователь сам выбирает аккаунт, потом используется тот же
async function driveLogin(choose) {
  await GDrive.signIn({ choose, hint: S.settings.driveAccount });
  try {
    const email = await GDrive.account();
    if (email && email !== S.settings.driveAccount) {
      if (S.settings.driveAccount) S.settings.lastDrive = null; // другой Диск: копии там ещё нет
      S.settings.driveAccount = email; await saveSettings();
    }
  } catch (e) { /* email не обязателен */ }
}

async function driveSwitch() {
  await GDrive.signOut(S.settings.driveAccount);
  try {
    await driveLogin(true);
    toast(`Google Диск: ${S.settings.driveAccount || 'аккаунт выбран'}`);
  } catch (e) { toast(`Не удалось: ${e.message}`); }
  render();
}

async function driveSave(silent) {
  try {
    if (!silent) { await driveLogin(false); toast('Сохраняю в Google Диск…'); }
    await GDrive.save(backupData(), today());
    S.settings.lastDrive = new Date().toISOString();
    S.settings.lastBackup = today();
    await saveSettings();
    if (!silent) { toast(`Копия сохранена в Google Диск, папка «${GDrive.FOLDER}»`); render(); }
  } catch (e) {
    if (!silent) toast(`Не удалось: ${e.message}`);
  }
}

// Ежедневная автокопия в Google Диск в фоне (APK Build 23+): программа кладёт свежую копию в файл, Android отправляет её раз в день
async function syncAutoBackupFile() {
  S.hasTrips = await Native.hasTrips();
  if (!S.hasTrips) return;
  try {
    const st = await Native.trips.setup();
    S.autoBackup = st;
    if (st.autoBackup) await Native.trips.saveBackup({ json: JSON.stringify(backupData()) });
    if (st.driveLast && (!S.settings.lastDrive || st.driveLast > S.settings.lastDrive)) { S.settings.lastDrive = st.driveLast; S.settings.lastBackup = st.driveLast.slice(0, 10); await saveSettings(); }
  } catch (e) { /* ничего */ }
  if ($('#sheet').classList.contains('hidden')) render();
}
async function toggleAutoBackup(on) {
  try {
    if (on) {
      await driveLogin(false); // доступ к Диску выдаётся один раз здесь, дальше Android берёт его сам
      await Native.trips.saveBackup({ json: JSON.stringify(backupData()) });
    }
    await Native.trips.setAutoBackup({ on, account: S.settings.driveAccount || '' });
    if (on) await Native.trips.backupNow();
    S.autoBackup = { ...(S.autoBackup || {}), autoBackup: on };
    toast(on ? 'Автокопия включена: раз в день, даже если программа закрыта' : 'Автокопия выключена');
  } catch (e) { toast(`Не удалось: ${e.message}`); }
  render();
}

async function driveLoad() {
  try {
    await driveLogin(false);
    toast('Загружаю из Google Диска…');
    const data = await GDrive.load();
    if (!data) return toast('В Google Диске пока нет копии');
    showImport(data);
  } catch (e) { toast(`Не удалось: ${e.message}`); }
}

const driveDue = () => S.settings.driveEnabled && GDrive.configured() && S.entries.length > 0 &&
  (!S.settings.lastDrive || (S.settings.lastChange && S.settings.lastChange > S.settings.lastDrive && Date.now() - new Date(S.settings.lastDrive) > 3 * 86400000));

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
    if (replace || !S.cars.length) {
      Object.assign(S.settings, { currency: data.settings.currency || S.settings.currency, theme: data.settings.theme || S.settings.theme });
      for (const k of ['distUnit', 'volUnit', 'tiresEnabled']) if (data.settings[k] != null) S.settings[k] = data.settings[k];
    }
    S.settings.customCats = [...new Set([...(S.settings.customCats || []), ...(data.settings.customCats || [])])];
    const tts = [...(S.settings.tripTypes || [])];
    for (const t of data.settings.tripTypes || []) if (t && t.id && !tts.find(x => x.id === t.id)) tts.push(t);
    S.settings.tripTypes = tts;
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
    ${field('distUnit', 'Расстояние', S.settings.distUnit, { type: 'select', options: [['km', 'Километры'], ['mi', 'Мили']] })}
    ${field('volUnit', 'Объём топлива', S.settings.volUnit, { type: 'select', options: [['l', 'Литры'], ['gal', 'Галлоны (США)']] })}
    ${field('hwKmh', 'Трасса начинается со скорости, км/ч', S.settings.hwKmh || 70, { type: 'number' })}
    <div class="hint">Для поездок по GPS: участки быстрее этой скорости считаются трассой, медленнее — городом.</div>
    <label class="check"><input type="checkbox" name="tiresEnabled" ${S.settings.tiresEnabled ? 'checked' : ''}> Раздел «Шины»</label>
    ${GDrive.configured() ? `<label class="check"><input type="checkbox" name="driveEnabled" ${S.settings.driveEnabled ? 'checked' : ''}> Копия в Google Диск</label>
      <div class="hint">Копия сохраняется в ваш собственный Google Диск: при первом сохранении выберите свой аккаунт. При открытии приложения, если пора, появится кнопка сохранить копию. После неё все изменения сохраняются в Диск сами, пока приложение открыто.</div>` : ''}
    ${Native.is ? '' : `<label class="check"><input type="checkbox" name="notifications" ${S.settings.notifications ? 'checked' : ''}> Уведомления на телефоне</label>
    <div class="hint">Телефон сам проверяет сроки примерно раз в день и присылает уведомление: о ТО, документах и других напоминаниях. Работает, если приложение установлено на главный экран.</div>
    ${S.settings.notifications ? '<button type="button" class="btn secondary small" data-act="test-notify">Прислать проверочное уведомление</button><div style="height:10px"></div>' : ''}`}
    <button type="button" class="btn secondary block" data-act="trip-types">🏷️ Типы поездок</button>
    ${field('customCats', 'Свои категории расходов (через запятую)', S.settings.customCats.join(', '), { placeholder: 'Например: Детское кресло, Видеорегистратор' })}
  `, {
    onSubmit: async d => {
      S.settings.currency = d.currency; S.settings.theme = d.theme;
      S.settings.distUnit = d.distUnit; S.settings.volUnit = d.volUnit; S.settings.tiresEnabled = !!d.tiresEnabled;
      const hw = num(d.hwKmh); if (hw >= 20 && hw <= 200) { S.settings.hwKmh = hw; GpsTrip.setHwKmh(hw); }
      S.settings.driveEnabled = !!d.driveEnabled; if (S.settings.driveEnabled) GDrive.preload();
      if (Native.is) { /* в APK уведомления о сроках пока не поддерживаются */ }
      else if (d.notifications && !S.settings.notifications) S.settings.notifications = await enableNotifications();
      else if (!d.notifications && S.settings.notifications) { S.settings.notifications = false; await disableNotifications(); }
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

// ---------- Уведомления ----------
async function enableNotifications() {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) { toast('Этот браузер не умеет показывать уведомления'); return false; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Уведомления запрещены. Разрешите их в настройках Chrome для этого сайта'); return false; }
  await registerPeriodic();
  return true;
}

async function registerPeriodic() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if ('periodicSync' in reg) await reg.periodicSync.register('check-reminders', { minInterval: 12 * 3600 * 1000 });
  } catch (e) { /* фоновая проверка доступна только установленному приложению */ }
}

async function disableNotifications() {
  try { const reg = await navigator.serviceWorker.ready; if ('periodicSync' in reg) await reg.periodicSync.unregister('check-reminders'); } catch (e) { /* ничего */ }
}

async function testNotification() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return toast('Сначала разрешите уведомления');
  const reg = await navigator.serviceWorker.ready;
  const n = await Notify.check(today(), (t, o) => reg.showNotification(t, o), true);
  if (!n) await reg.showNotification('Учёт автомобиля', { body: 'Уведомления работают. Сейчас срочных дел нет.', icon: 'icons/icon-192.png', tag: 'car-test' });
  toast('Уведомление отправлено');
}

// ---------- Экраны ----------
function viewWelcome() {
  return `<div class="card" style="text-align:center;padding:28px 16px">
    <div style="font-size:54px">🚗</div>
    <h2 style="margin:8px 0">Добро пожаловать!</h2>
    <p class="muted">Здесь будут заправки, расходы, ТО и напоминания по вашей машине. Все данные хранятся только в этом телефоне.</p>
    <button class="btn block" data-act="add-car">Добавить машину</button>
    <button class="btn secondary block" data-act="import">У меня есть файл копии</button>
    ${GDrive.configured() ? (GDrive.preload(), '<button class="btn secondary block" data-act="drive-load">☁️ Загрузить из Google Диска</button>') : ''}
  </div>`;
}

function viewHome() {
  const c = car(); if (!c) return viewWelcome();
  const es = carEntries();
  const month = today().slice(0, 7);
  const monthSum = Calc.sum(es.filter(e => e.date && e.date.startsWith(month)));
  const cs = consumptions(es);
  const pf = perFillAll(cs);
  const cpk = Calc.costPerKm(es, c);
  const rem = allReminderRows().filter(x => x.st.status === 'over' || x.st.status === 'soon').slice(0, 5);
  const last = [...es].sort(newestFirst).slice(0, 5);
  let html = '';
  if (S.update) html += `<button class="card list-item" data-act="show-update" style="width:100%"><span class="ico">🆕</span><span class="grow t">Есть обновление: Build ${S.update.build}<div class="muted">Нажмите, чтобы обновить</div></span></button>`;
  const gt = GpsTrip.load();
  const nt = S.nativeTrip;
  if (nt && nt.active) html += `<div class="card list-item" style="width:100%"><span class="ico" data-act="nt-open">🚗</span><span class="grow t" data-act="nt-open">${nt.paused ? '⏸ Поездка на паузе' : '🟢 Идёт поездка'}${nt.source === 'bt' ? ' (Bluetooth)' : ''}<div class="muted" id="ntHome">${ntLine(nt)}</div></span>${ntCanPause(nt) ? `<button class="btn small secondary" data-act="${nt.paused ? 'nt-resume' : 'nt-pause'}">${nt.paused ? 'Продолжить' : 'Пауза'}</button> ` : ''}<button class="btn small" data-act="nt-stop">Закончить</button></div>`;
  if (gt) html += `<button class="card list-item" data-act="gps-open" style="width:100%"><span class="ico">📍</span><span class="grow t">${GpsTrip.running() ? '🟢 Идёт поездка по GPS' : '⏸ Поездка по GPS не закончена'}<div class="muted" id="gpsHome">${km(gt.city + gt.hw)} · ${fmtDur(Date.now() - gt.startedAt)}</div></span></button>`;
  const lb = S.settings.lastBackup;
  const daysSince = lb ? Math.round((new Date(today()) - new Date(lb)) / 86400000) : null;
  if (driveDue()) {
    html += `<div class="banner">☁️ ${S.settings.lastDrive ? 'Есть изменения, которых нет в Google Диске.' : 'Копии в Google Диске ещё нет.'}
      <button class="btn small" style="margin-top:8px" data-act="drive-save">Сохранить в Google Диск</button></div>`;
  } else if (!S.settings.driveEnabled && S.entries.length >= 3 && (daysSince == null || daysSince > 30)) {
    html += `<div class="banner">💾 ${lb ? `Резервной копии не было ${daysSince} дн.` : 'Вы ещё не делали резервную копию.'} Данные хранятся только в телефоне.
      <button class="btn small" style="margin-top:8px" data-act="export">Сделать копию</button></div>`;
  }
  html += `<div class="grid2">
    <button class="kpi" style="border:0;text-align:left" data-act="odo"><div class="l">Пробег</div><div class="v">${km(odoNow())}</div></button>
    <div class="kpi"><div class="l">Средний расход</div>${cs.length ? cs.map(x => `${cs.length > 1 ? `<div class="l" style="margin-top:4px">${h(x.label)}</div>` : ''}<div class="v" style="font-size:17px">${consText(x)}</div>`).join('') : '<div class="v">—</div>'}</div>
    <div class="kpi"><div class="l">Расходы за месяц</div><div class="v">${money(monthSum)}</div></div>
    <div class="kpi"><div class="l">Цена 1 ${U.dl()}</div><div class="v">${costDist(cpk)}</div></div>
  </div>`;
  if (S.settings.tiresEnabled) {
    const on = carTires().find(tireMounted);
    html += `<button class="list-item" style="margin-top:10px" data-act="tires"><span class="ico">🛞</span><span class="grow"><div class="t">${on ? `На машине: ${h(tireName(on))}` : 'Шины'}</div>
      <div class="s">${on ? `пробег на комплекте ${km(tireKm(on))}` : 'Добавьте комплекты шин'}</div></span></button>`;
  }
  html += `<h2>Скоро</h2>`;
  html += rem.length ? rem.map(reminderLine).join('') : `<div class="card muted">Ничего срочного. ${carReminders().length ? '' : '<br><button class="btn small" style="margin-top:8px" data-act="templates">Добавить стандартные напоминания</button>'}</div>`;
  html += `<h2>Последние записи</h2>`;
  html += last.length ? last.map(e => entryLine(e, pf)).join('') : `<div class="card muted">Пока пусто. Нажмите «+» внизу, чтобы добавить заправку или расход.</div>`;
  return html;
}

function viewLog() {
  if (!car()) return viewWelcome();
  const f = S.logFilter, q = S.logSearch.toLowerCase();
  let es = carEntries().filter(e => f === 'all' || e.type === f);
  if (q) es = es.filter(e => [e.note, e.station, e.place, e.works, e.problem, e.category, e.fuelBrand, e.purpose, TYPES[e.type].name].join(' ').toLowerCase().includes(q));
  es.sort(newestFirst);
  const chips = [['all', 'Все'], ...(hasLiquid(car()) ? [['fuel', 'Заправки']] : []), ...(canCharge(car()) ? [['charge', 'Зарядки']] : []), ['expense', 'Расходы'], ['service', 'ТО'], ['repair', 'Ремонты'], ...(carEntries().some(e => e.type === 'trip') ? [['trip', 'Поездки']] : [])]
    .map(([k, n]) => `<button class="chip ${f === k ? 'on' : ''}" data-act="log-filter" data-f="${k}">${n}</button>`).join('');
  let html = `<div class="chips">${chips}</div>
    <label class="f"><input type="search" id="logSearch" placeholder="Поиск по записям" value="${h(S.logSearch)}"></label>`;
  if (!es.length) return html + '<div class="empty">Записей нет</div>';
  const pf = perFillAll(consumptions(carEntries()));
  let cur = '';
  for (const e of es) {
    const m = e.date.slice(0, 7);
    if (m !== cur) {
      cur = m;
      const total = Calc.sum(es.filter(x => x.date.startsWith(m)));
      html += `<div class="month-head">${monthName(m)} · ${money(total)}</div>`;
    }
    html += entryLine(e, pf);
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

// Период статистики: 'month' | 'year' | 'all' | 'ГГГГ' (прошлый год) | 'ГГГГ-ММ' (месяц).
// Годы и месяцы предлагаются только те, в которых у машины есть записи.
function viewStats() {
  const c = car(); if (!c) return viewWelcome();
  const t = today(), thisYear = t.slice(0, 4);
  const all = carEntries();
  const recMonths = [...new Set(all.map(e => (e.date || '').slice(0, 7)).filter(Boolean))].sort();
  const years = [...new Set(recMonths.map(m => m.slice(0, 4)))].filter(y => y !== thisYear).reverse();
  let p = S.statsPeriod;
  // Записей за выбранный период больше нет (удалены или выбрана другая машина)
  if (/^\d/.test(p) && !recMonths.some(m => m.startsWith(p))) p = S.statsPeriod = 'year';
  const picked = /^\d/.test(p); // выбран конкретный год или месяц
  const selYear = picked ? p.slice(0, 4) : p === 'year' ? thisYear : null;
  const from = p === 'month' ? t.slice(0, 7) + '-01' : p === 'year' ? thisYear + '-01-01' : picked ? (p + '-01-01').slice(0, 10) : null;
  const to = picked ? (p.length === 4 ? p + '-12-31' : p + '-31') : null;
  // Графики по месяцам: для другого года — его январь–декабрь, иначе последние 12 месяцев
  const otherYear = selYear && selYear !== thisYear;
  const chartEnd = otherYear ? selYear + '-12-01' : t;
  const es = all.filter(e => Calc.inPeriod(e, from, to));
  const total = Calc.sum(es);
  const cats = Calc.byCategory(es, entryCat);
  const months = Calc.monthly(all, 12, chartEnd);
  const maxM = Math.max(1, ...months.map(m => m.total));
  const fuel = es.filter(e => e.type === 'fuel');
  const liters = fuel.reduce((s, e) => s + (e.liters || 0), 0);
  const fuelSum = Calc.sum(fuel);
  const charges = es.filter(e => e.type === 'charge');
  const kwh = charges.reduce((s, e) => s + (e.kwh || 0), 0);
  const cs = consumptions(all);
  const cpk = Calc.costPerKm(es, c);
  const chip = (k, n, on) => `<button class="chip ${on ? 'on' : ''}" data-act="stats-period" data-p="${k}">${n}</button>`;
  const chips = chip('month', 'Этот месяц', p === 'month') + chip('year', 'Этот год', selYear === thisYear) + chip('all', 'Всё время', p === 'all')
    + years.map(y => chip(y, y, selYear === y)).join('');
  const yearMonths = selYear ? recMonths.filter(m => m.startsWith(selYear)) : [];
  const monthChips = yearMonths.length ? `<div class="chips sub" aria-label="Месяцы ${selYear} года">${chip(otherYear ? selYear : 'year', 'Весь год', p === 'year' || p === selYear)}${yearMonths.map(m => chip(m, h(shortMonth(m)), p === m)).join('')}</div>` : '';
  let html = `<div class="chips">${chips}</div>${monthChips}
    <div class="grid2">
      <div class="kpi"><div class="l">Всего потрачено</div><div class="v">${money(total)}</div></div>
      <div class="kpi"><div class="l">Цена 1 ${U.dl()}</div><div class="v">${costDist(cpk)}</div></div>`;
  if (hasLiquid(c)) html += `
      <div class="kpi"><div class="l">Топливо</div><div class="v">${fmtNum(U.v(liters), 0)} ${U.vl()}</div><div class="l">${money(fuelSum)}</div></div>
      <div class="kpi"><div class="l">Средняя цена ${U.gal() ? 'галлона' : 'литра'}</div><div class="v">${liters ? money(rnd(fuelSum / U.v(liters), 2)) : '—'}</div></div>`;
  if (canCharge(c)) html += `
      <div class="kpi"><div class="l">Электричество</div><div class="v">${fmtNum(kwh, 0)} кВт·ч</div><div class="l">${money(Calc.sum(charges))}</div></div>
      <div class="kpi"><div class="l">Средняя цена кВт·ч</div><div class="v">${kwh ? money(rnd(Calc.sum(charges) / kwh, 2)) : '—'}</div></div>`;
  html += `</div>`;
  const trips = es.filter(e => e.type === 'trip');
  if (trips.length) {
    const tot = trips.reduce((a, e) => a + (e.distance || 0), 0), city = trips.reduce((a, e) => a + (e.cityKm || 0), 0);
    const pc = tot ? Math.round(city / tot * 100) : 0;
    html += `<h2>Поездки</h2><div class="card"><div class="row"><span class="grow">Поездок: <b>${trips.length}</b></span><span>всего <b>${km(tot)}</b></span></div>
      <div class="split"><i style="width:${pc}%"></i><i style="width:${100 - pc}%;background:#94a3b8"></i></div>
      <div class="row muted"><span class="grow">🏙️ Город: ${km(city)} (${pc}%)</span><span>🛣️ Трасса: ${km(tot - city)} (${100 - pc}%)</span></div>
      <div style="margin-top:8px">${tripTypes().map(tt => { const ts = trips.filter(e => tripType(e.tag).id === tt.id); const k = ts.reduce((a, e) => a + (e.distance || 0), 0);
        return ts.length ? `<div class="row"><span class="grow">${h(tt.icon)} ${h(tt.name)} <span class="muted">(${ts.length})</span></span><b>${kmT(k)}</b></div>` : ''; }).join('')}</div>
      <button class="btn secondary block" data-act="work-report" style="margin-top:10px">📋 Отчёт по типу поездок за месяц</button></div>`;
  }
  // Графики за 12 месяцев: пробег (город/трасса) и средний расход
  const mkeys = Calc.monthly([], 12, chartEnd).map(m => m.key);
  const allTrips = all.filter(e => e.type === 'trip');
  if (allTrips.length) {
    const mk = mkeys.map(k => { const ts = allTrips.filter(e => (e.date || '').startsWith(k));
      const c = ts.reduce((a, e) => a + (e.cityKm || 0), 0), w = ts.reduce((a, e) => a + (e.hwKm || 0), 0); return { k, c, w }; });
    const mx = Math.max(1, ...mk.map(m => m.c + m.w));
    html += `<h2>Пробег по месяцам, ${U.dl()}</h2><div class="card"><div class="bars">${mk.map(m => `<div class="b" title="${h(monthName(m.k))}: ${h(km(m.c + m.w))}">
      ${m.c + m.w ? `<small class="v">${fmtNum(U.d(m.c + m.w), 0)}</small>` : ''}${m.w ? `<i class="hw" style="height:${(m.w / mx * 100).toFixed(1)}%"></i>` : ''}${m.c ? `<i style="height:${(m.c / mx * 100).toFixed(1)}%;border-radius:${m.w ? 0 : '6px 6px 0 0'}"></i>` : ''}<small>${h(shortMonth(m.k))}</small></div>`).join('')}</div>
      <div class="row muted" style="margin-top:6px;font-size:13px"><span class="grow"><span class="dot"></span> город</span><span><span class="dot hw"></span> трасса</span></div></div>`;
  }
  for (const x of cs) {
    const metric = x.electric || (!U.mi() && !U.gal());
    const val = v => x.electric ? (U.mi() ? v * MI : v) : metric ? v : U.d(100) / U.v(v);
    const unit = x.electric ? `кВт·ч/100 ${U.dl()}` : metric ? 'л/100 км' : `${U.dl()}/${U.vl()}`;
    const by = mkeys.map(k => { const vs = [...x.perFill.entries()].map(([id, v]) => ({ e: all.find(y => y.id === id), v })).filter(f => f.e && f.e.date.startsWith(k)).map(f => val(f.v));
      return { k, v: vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null }; });
    if (by.filter(m => m.v != null).length < 2) continue;
    const mx = Math.max(...by.map(m => m.v || 0)) * 1.15;
    html += `<h2>Расход по месяцам: ${h(x.label.toLowerCase())}, ${unit}</h2><div class="card"><div class="bars">${by.map(m => `<div class="b">
      ${m.v != null ? `<small class="v">${fmtNum(m.v, 1)}</small><i style="height:${(m.v / mx * 100).toFixed(1)}%"></i>` : ''}<small>${h(shortMonth(m.k))}</small></div>`).join('')}</div>
      <div class="muted" style="margin-top:6px">Среднее по заправкам за месяц.</div></div>`;
  }
  html += `<h2>По категориям</h2><div class="card">${cats.length ? cats.map(([n, v]) => `<div class="catrow"><div class="row"><span class="grow">${h(n)}</span><b>${money(v)}</b></div>
    <div class="bar"><i style="width:${(v / cats[0][1] * 100).toFixed(1)}%"></i></div></div>`).join('') : '<span class="muted">Нет расходов за этот период</span>'}</div>`;
  html += `<h2>Расходы по месяцам</h2><div class="card"><div class="bars">${months.map(m => `<div class="b" title="${h(monthName(m.key))}: ${h(money(m.total))}">
    <i style="height:${(m.total / maxM * 100).toFixed(1)}%"></i><small>${h(shortMonth(m.key))}</small></div>`).join('')}</div>
    <div class="muted" style="margin-top:6px">${otherYear ? `${selYear} год` : 'Последние 12 месяцев'}, максимум ${money(maxM === 1 ? 0 : maxM)}</div></div>`;
  for (const x of cs) {
    const metric = x.electric || (!U.mi() && !U.gal());
    const val = v => x.electric ? (U.mi() ? v * MI : v) : metric ? v : U.d(100) / U.v(v);
    const unit = x.electric ? `кВт·ч/100 ${U.dl()}` : metric ? 'л/100 км' : `${U.dl()}/${U.vl()}`;
    const fills = [...x.perFill.entries()].map(([id, v]) => ({ e: all.find(y => y.id === id), v: val(v) })).filter(f => f.e && (!picked || Calc.inPeriod(f.e, from, to))).sort((a, b) => a.e.date.localeCompare(b.e.date)).slice(-12);
    if (!fills.length) continue;
    const maxF = Math.max(...fills.map(f => f.v)) * 1.15;
    html += `<h2>Расход: ${h(x.label.toLowerCase())}, ${unit}</h2><div class="card"><div class="bars">${fills.map(f => `<div class="b"><i style="height:${(f.v / maxF * 100).toFixed(1)}%"></i><small>${fmtNum(f.v, 1)}</small></div>`).join('')}</div>
      <div class="muted" style="margin-top:6px">Средний${picked ? ' за всё время' : ''}: ${consText(x)}. Считается между ${x.electric ? 'зарядками до 100%' : 'заправками до полного бака'}.</div></div>`;
  }
  if (p === 'all' && c.purchasePrice) {
    const own = total + c.purchasePrice - (c.sold && c.soldPrice ? c.soldPrice : 0);
    html += `<div class="card"><b>Полная стоимость владения</b><div class="muted">покупка + все расходы${c.sold ? ' − продажа' : ''}</div><div class="kpi" style="padding:6px 0 0"><div class="v">${money(own)}</div></div></div>`;
  }
  if (S.cars.length > 1) {
    const rows = S.cars.map(cc => {
      const ce = S.entries.filter(e => e.carId === cc.id);
      const pe = ce.filter(e => Calc.inPeriod(e, from, to));
      const ccs = consumptions(ce, cc);
      return `<tr class="${cc.id === c.id ? 'cur' : ''}"><td>${h(cc.name)}</td><td>${money(Calc.sum(pe))}</td><td>${costDist(Calc.costPerKm(pe, cc))}</td><td>${ccs.length ? consText(ccs[0]) : '—'}</td></tr>`;
    }).join('');
    html += `<h2>Сравнение машин</h2><div class="card" style="overflow-x:auto"><table class="cmp"><tr><th>Машина</th><th>Потрачено</th><th>1 ${U.dl()}</th><th>Расход</th></tr>${rows}</table>
      <div class="muted" style="margin-top:6px">За выбранный период вверху, расход — за всё время.</div></div>`;
  }
  return html;
}

// ---------- Свои типы поездок ----------
// Enter в названии нового типа внутри поездки добавляет тип, а не сохраняет поездку
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'ttName') { ev.preventDefault(); inlineTripType(); } });
function tripTypesSheet() {
  const own = S.settings.tripTypes || [];
  openSheet(`<h3>🏷️ Типы поездок</h3>
    <p class="muted">Тип выбирается в каждой поездке. По типу можно смотреть статистику и отчёт за месяц.</p>
    ${TRIP_BASE.map(t => `<div class="list-item"><span class="ico">${t.icon}</span><span class="grow t">${h(t.name)}<div class="muted" style="font-size:12px">встроенный</div></span></div>`).join('')}
    ${own.map(t => `<button class="list-item" data-act="tt-edit" data-id="${h(t.id)}"><span class="ico">${h(t.icon)}</span><span class="grow t">${h(t.name)}</span><span class="muted">✏️</span></button>`).join('')}
    <button class="btn block" data-act="tt-edit">＋ Добавить тип</button>
    <button class="btn secondary block" data-act="settings">Назад</button>`);
}
function tripTypeForm(id) {
  const t = (S.settings.tripTypes || []).find(x => x.id === id);
  const used = t ? S.entries.filter(e => e.type === 'trip' && e.tag === t.id).length : 0;
  openSheet(`<h3>${t ? 'Изменить тип' : 'Новый тип поездки'}</h3>
    <form id="ttf">${field('name', 'Название', t ? t.name : '', { required: true, placeholder: 'Например: Магазин, Дача, Врач' })}
    <div class="f"><span>Значок</span>${iconGrid(t ? t.icon : TRIP_ICONS[2])}</div>
    <button class="btn block" type="submit">Сохранить</button></form>
    ${t ? `<button class="btn danger block" data-act="tt-del" data-id="${h(t.id)}">Удалить тип</button>${used ? `<div class="hint">Поездок с этим типом: ${used}. После удаления они станут «Личными».</div>` : ''}` : ''}
    <button class="btn secondary block" data-act="trip-types">Назад</button>`, root => {
    root.querySelector('#ttf').addEventListener('submit', async ev => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      const name = String(d.name || '').trim().slice(0, 30);
      if (!name) return toast('Введите название');
      if (tripTypes().some(x => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) return toast('Такой тип уже есть');
      addTripType(name, d.icon || '📍', id);
      await saveSettings(); tripTypesSheet(); toast('Сохранено');
    });
  });
}
function addTripType(name, icon, id) {
  const list = [...(S.settings.tripTypes || [])];
  if (id) { const i = list.findIndex(x => x.id === id); if (i >= 0) list[i] = { ...list[i], name, icon }; }
  else { id = 't' + uid(); list.push({ id, name, icon }); }
  S.settings.tripTypes = list;
  return id;
}
async function delTripType(id, btn) {
  const t = (S.settings.tripTypes || []).find(x => x.id === id); if (!t) return;
  if (btn && !btn.dataset.sure) { btn.dataset.sure = '1'; btn.textContent = 'Точно удалить? Нажмите ещё раз'; return; }
  for (const e of S.entries.filter(e => e.type === 'trip' && e.tag === id)) await save('entries', { ...e, tag: 'personal' });
  S.settings.tripTypes = S.settings.tripTypes.filter(x => x.id !== id);
  await saveSettings(); tripTypesSheet(); render(); toast('Тип удалён');
}
async function inlineTripType() {
  const name = ($('#ttName').value || '').trim().slice(0, 30);
  if (!name) return toast('Введите название');
  const ex = tripTypes().find(x => x.name.toLowerCase() === name.toLowerCase());
  const icon = ($('#ttInline input[name=ttIcon]:checked') || {}).value || '📍';
  const id = ex ? ex.id : addTripType(name, icon);
  if (!ex) { await saveSettings(); $('#tagChips [data-act=tt-inline]').insertAdjacentHTML('beforebegin', tripChip({ id, name, icon }, false)); }
  const r = $(`#tagChips input[value="${id}"]`); if (r) r.checked = true;
  $('#ttInline').classList.add('hidden'); $('#ttName').value = '';
  toast(ex ? 'Такой тип уже есть, выбран он' : `Добавлен тип «${name}»`);
}

// Отчёт: поездки по работе за выбранный месяц (для компенсации от работодателя)
function workReport(month, tag) {
  month = month || today().slice(0, 7);
  const tt = tripType(tag || (S.workReport && S.workReport.tag) || 'work');
  const trips = carEntries().filter(e => e.type === 'trip' && tripType(e.tag).id === tt.id && (e.date || '').startsWith(month))
    .sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')));
  const tot = trips.reduce((a, e) => a + (e.distance || 0), 0);
  const route = e => [e.startAddr, e.endAddr].filter(Boolean).join(' → ');
  openSheet(`<h3>${h(tt.icon)} Поездки: ${h(tt.name.toLowerCase())}</h3>
    <label class="f"><span>Тип поездок</span><select id="wrTag">${tripTypes().map(t => `<option value="${h(t.id)}" ${t.id === tt.id ? 'selected' : ''}>${h(t.icon)} ${h(t.name)}</option>`).join('')}</select></label>
    <label class="f"><span>Месяц</span><input type="month" id="wrMonth" value="${month}"></label>
    <div class="card"><div class="row"><span class="grow">${h(monthName(month))}</span><b>${kmT(tot)}</b></div><div class="muted">Поездок: ${trips.length}</div></div>
    ${trips.length ? trips.map(e => `<div class="list-item" style="display:block"><div class="row"><span class="grow t">${fmtDate(e.date)}${e.startTime ? ` · ${hhmm(e.startTime)}–${hhmm(e.endTime)}` : ''}</span><b>${kmT(e.distance)}</b></div>
      <div class="s" style="white-space:normal">${h([route(e), e.purpose].filter(Boolean).join(' · ') || '—')}</div></div>`).join('')
      : `<div class="muted" style="margin:10px 0">В этом месяце нет поездок с типом «${h(tt.name)}».</div>`}
    ${trips.length ? '<button class="btn block" data-act="work-report-csv">📊 Таблица для Excel</button>' : ''}
    <button class="btn secondary block" data-act="close">Закрыть</button>`, root => {
    root.querySelector('#wrMonth').addEventListener('change', ev => { if (ev.target.value) workReport(ev.target.value, tt.id); });
    root.querySelector('#wrTag').addEventListener('change', ev => workReport(month, ev.target.value));
    S.workReport = { month, trips, tot, tag: tt.id };
  });
}
function workReportCSV() {
  const r = S.workReport; if (!r) return;
  const q = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const n = v => v == null ? '' : String(rnd(U.d(v), 2)).replace('.', ',');
  const rows = r.trips.map(e => [fmtDate(e.date), e.startTime ? hhmm(e.startTime) : '', e.endTime ? hhmm(e.endTime) : '', e.startAddr || '', e.endAddr || '', e.purpose || '',
    n(e.startOdo), n(e.odo), n(e.distance)].map(q).join(';'));
  const head = ['Дата', 'Начало', 'Конец', 'Откуда', 'Куда', 'Цель', `Одометр в начале, ${U.dl()}`, `Одометр в конце, ${U.dl()}`, `Расстояние, ${U.dl()}`].join(';');
  const total = ['Итого', '', '', '', '', '', '', '', n(r.tot)].join(';');
  const tn = tripType(r.tag).name.toLowerCase();
  const csv = '\ufeff' + [`${car().name}: поездки (${tn}), ${monthName(r.month)}`, head, ...rows, total].join('\r\n');
  shareOrDownload(new Blob([csv], { type: 'text/csv' }), `poezdki-${r.tag}-${r.month}.csv`);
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
      ${S.settings.driveEnabled && GDrive.configured() ? `<div class="muted" style="margin-top:12px">Аккаунт Google: ${S.settings.driveAccount ? h(S.settings.driveAccount) : 'выберите при первом сохранении'}</div>
        <div class="muted">Google Диск: ${S.settings.lastDrive ? `последняя копия ${fmtDate(S.settings.lastDrive.slice(0, 10))}` : 'копии ещё нет'}</div>
        <button class="btn block" data-act="drive-save">☁️ Сохранить в Google Диск</button>
        <button class="btn secondary block" data-act="drive-load">☁️ Загрузить из Google Диска</button>
        ${S.hasTrips ? `<label class="check" style="margin-top:10px"><input type="checkbox" data-act="auto-backup" ${S.autoBackup && S.autoBackup.autoBackup ? 'checked' : ''}> Автокопия раз в день, даже если программа закрыта</label>
          ${S.autoBackup && S.autoBackup.driveError && S.autoBackup.autoBackup ? `<div class="hint">Последняя автокопия не удалась: ${h(S.autoBackup.driveError)}</div>` : ''}` : ''}
        <button class="btn secondary block" data-act="drive-switch">🔄 ${S.settings.driveAccount ? 'Сменить аккаунт Google' : 'Выбрать аккаунт Google'}</button>` : ''}
    </div>
    <h2>Прочее</h2>
    ${S.hasTrips ? '<button class="list-item" data-act="auto-trip"><span class="ico">🚗</span><span class="grow t">Автозапись поездок по Bluetooth<div class="muted" style="font-size:12px">магнитола, разрешения, ярлык «Поездка»</div></span></button>' : ''}
    ${S.settings.tiresEnabled && car() ? '<button class="list-item" data-act="tires"><span class="ico">🛞</span><span class="grow t">Шины</span></button>' : ''}
    <button class="list-item" data-act="settings"><span class="ico">⚙️</span><span class="grow t">Настройки: валюта, единицы, шины, тема</span></button>
    ${Native.is ? '<button class="btn secondary block" data-act="check-update">🔄 Проверить обновления</button>' : ''}
    <div class="muted" style="text-align:center;margin:16px 0">Учёт автомобиля, ${APP_VERSION}${Native.is ? ' (Android)' : ''}<br>Данные хранятся только в этом телефоне</div>`;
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
  if (tabBtn) { S.tab = tabBtn.dataset.tab; render(); window.scrollTo(0, 0); Back.arm(); Back.disarm(); return; }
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
    case 'gps-open': return !GpsTrip.load() && await Native.hasPause() ? ntSheet() : gpsSheet();
    case 'auto-trip': return autoTripSheet();
    case 'bt-setup': return autoTripSheet();
    case 'bt-pick': return btPick();
    case 'bt-set': await Native.trips.setDevice({ mac: el.dataset.mac, name: el.dataset.name }); toast(`Магнитола: ${el.dataset.name}`); return autoTripSheet();
    case 'bt-off': await Native.trips.setDevice({ mac: '' }); toast('Автозапись выключена'); return autoTripSheet();
    case 'bt-loc': return locDisclosure();
    case 'bt-loc-ok': try { await Native.trips.requestLocation(); } catch (e) { toast('Нужен доступ к геолокации'); } return autoTripSheet();
    case 'bt-battery': await Native.trips.requestBattery().catch(() => {}); return;
    case 'bt-appsettings': await Native.trips.openAppSettings().catch(() => {}); return;
    case 'nt-stop': await Native.trips.stop().catch(() => {}); toast('Заканчиваю поездку…'); if ($('#ntHead')) closeSheet(); setTimeout(() => { pollNativeTrip(); importNativeTrips(); }, 1200); return;
    case 'nt-open': return ntSheet();
    case 'nt-start': return ntCmd('start', 'Запись поездки началась');
    case 'nt-pause': return ntCmd('pause', 'Поездка на паузе');
    case 'nt-resume': return ntCmd('resume', 'Поездка продолжается');
    case 'auto-backup': return toggleAutoBackup(el.checked);
    case 'gps-start': GpsTrip.start(gpsUpdate); return gpsSheet();
    case 'gps-pause': GpsTrip.stop(); return gpsSheet();
    case 'gps-finish': return gpsFinish();
    case 'gps-hide': closeSheet(); return render();
    case 'gps-settings': return Native.openSettings();
    case 'check-update': return checkUpdate();
    case 'show-update': return S.update && updateSheet(S.update);
    case 'do-update': return doUpdate();
    case 'do-apk-update': return doApkUpdate();
    case 'gps-cancel': GpsTrip.clear(); closeSheet(); toast('Поездка удалена'); return render();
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
    case 'work-report': return workReport(/^\d{4}-\d\d$/.test(S.statsPeriod) ? S.statsPeriod : undefined);
    case 'trip-types': return tripTypesSheet();
    case 'tt-edit': return tripTypeForm(id);
    case 'tt-del': return delTripType(id, el);
    case 'tt-inline': $('#ttInline').classList.toggle('hidden'); if (!$('#ttInline').classList.contains('hidden')) $('#ttName').focus(); return;
    case 'tt-inline-add': return inlineTripType();
    case 'work-report-csv': return workReportCSV();
    case 'import': { const f = $('#importFile'); f.value = ''; return f.click(); }
    case 'import-replace': return importApply(true);
    case 'import-merge': return importApply(false);
    case 'settings': return settingsForm();
    case 'test-notify': return testNotification();
    case 'drive-save': return driveSave(false);
    case 'drive-load': return driveLoad();
    case 'drive-switch': return driveSwitch();
    case 'ocr-pick': {
      const odoField = el.closest('form').querySelector('[name=odo]');
      odoField.value = el.dataset.v;
      odoField.dispatchEvent(new Event('input', { bubbles: true }));
      el.closest('.ocr-out').textContent = `Подставлено ${fmtNum(Number(el.dataset.v))}. Проверьте число.`;
      return;
    }
    case 'tires': return tiresView();
    case 'new-tire': return tireForm();
    case 'edit-tire': return tireForm(S.tires.find(x => x.id === id));
    case 'mount-tire': return mountForm(S.tires.find(x => x.id === id));
    case 'unmount-tire': return unmountTire(S.tires.find(x => x.id === id));
    case 'tire-reminder': return reminderForm({ title: 'Переобувка шин', mode: 'date' });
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
  if (ev.target.matches('[data-ocr]')) return runOcr(ev.target);
  if (ev.target.id === 'importFile' && ev.target.files[0]) importStart(ev.target.files[0]);
});

$('#fab').addEventListener('click', addMenu);
$('#carSwitch').addEventListener('click', () => S.cars.length ? carSwitcher() : carForm());

// ---------- Запуск ----------
async function start() {
  try {
    const [cars, entries, reminders, docs, tires, settings] = await Promise.all([
      DB.getAll('cars'), DB.getAll('entries'), DB.getAll('reminders'), DB.getAll('docs'), DB.getAll('tires'), DB.getKV('settings', null)]);
    Object.assign(S, { cars, entries, reminders, docs, tires });
    if (settings) S.settings = { ...S.settings, ...settings };
    if (!S.cars.find(c => c.id === S.settings.carId)) S.settings.carId = (S.cars.find(c => !c.sold) || S.cars[0] || {}).id || null;
  } catch (e) {
    $('#view').innerHTML = `<div class="card">Не удалось открыть данные: ${h(e.message)}</div>`;
    return;
  }
  applyTheme();
  GpsTrip.setHwKmh(S.settings.hwKmh || 70);
  render();
  Native.startup(APP_BUILD).then(u => { if (u) { S.update = u; render(); } }).catch(() => {});
  importNativeTrips(); pollNativeTrip(); syncAutoBackupFile();
  if (S.settings.notifications && 'serviceWorker' in navigator && !Native.is) registerPeriodic();
  if (S.settings.driveEnabled) GDrive.preload();
  // Просим браузер не удалять данные при нехватке места
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

// Ошибки показываем на экране: так проще понять, что пошло не так на телефоне
window.addEventListener('error', e => { try { toast(`Ошибка: ${e.message}`); } catch (x) { /* ничего */ } });
window.addEventListener('unhandledrejection', e => { try { toast(`Ошибка: ${(e.reason && e.reason.message) || e.reason}`); } catch (x) { /* ничего */ } });

start();

try {
  if ('serviceWorker' in navigator && !Native.is) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
} catch (e) { /* без офлайн-режима программа всё равно работает */ }
