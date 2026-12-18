// Копия данных в Google Диск пользователя. Доступ только к файлам, которые создало это приложение (drive.file).
const GDrive = (() => {
  // Client ID из Google Cloud: «паспорт» приложения для Google (это не пароль).
  // Диск у каждого пользователя свой: он сам выбирает аккаунт при входе.
  const CLIENT_ID = '231112593126-il6b2ht0oq8jtsv6ch2aq2jk2gorhal1.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  const FOLDER = 'Учёт автомобиля';
  const MAIN = 'avto-kopiya.json';
  let token = null, tokenExp = 0, gisP = null;

  // В APK вход идёт средствами Android (Android-клиент в Google Cloud), в браузере — через Google Identity
  const native = () => typeof Native !== 'undefined' && Native.is;
  const configured = () => !!CLIENT_ID;
  const hasToken = () => !!token && Date.now() < tokenExp - 60000;

  // Скрипт входа Google грузим заранее: окно входа должно открываться сразу по нажатию
  function preload() {
    if (native()) return Promise.resolve();
    if (!configured() || gisP) return gisP;
    gisP = new Promise((res, rej) => {
      if (window.google && google.accounts && google.accounts.oauth2) return res();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => res(); s.onerror = () => { gisP = null; rej(new Error('нет связи с Google')); };
      document.head.appendChild(s);
    });
    return gisP;
  }

  // choose: показать выбор аккаунта; hint: email аккаунта, выбранного раньше
  function signIn(opts = {}) {
    if (hasToken() && !opts.choose) return Promise.resolve(token);
    if (native()) return Native.driveToken().then(t => { token = t; tokenExp = Date.now() + 55 * 60000; return t; });
    if (!(window.google && google.accounts && google.accounts.oauth2)) { preload(); return Promise.reject(new Error('вход Google ещё загружается, нажмите ещё раз через пару секунд')); }
    return new Promise((res, rej) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID, scope: SCOPE,
        ...(opts.hint && !opts.choose ? { login_hint: opts.hint } : {}),
        callback: r => {
          if (r.error) return rej(new Error(r.error === 'access_denied' ? 'доступ не разрешён' : r.error));
          token = r.access_token; tokenExp = Date.now() + (Number(r.expires_in) || 3600) * 1000; res(token);
        },
        error_callback: e => rej(new Error(e && e.type === 'popup_closed' ? 'окно входа закрыто' : 'не удалось войти в Google')),
      });
      client.requestAccessToken({ prompt: opts.choose || !opts.hint ? 'select_account' : '' });
    });
  }

  // Выйти, чтобы потом выбрать другой аккаунт
  function signOut(email) {
    if (native()) { const t = token; token = null; tokenExp = 0; return Native.driveSignOut(t, email); }
    if (token && window.google && google.accounts && google.accounts.oauth2) { try { google.accounts.oauth2.revoke(token, () => {}); } catch (e) {} }
    token = null; tokenExp = 0;
  }

  async function call(url, opts = {}) {
    if (!hasToken()) throw new Error('нужно войти в Google');
    const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` } });
    if (r.status === 401) { token = null; throw new Error('вход в Google истёк, нажмите ещё раз'); }
    if (!r.ok) throw new Error(`Google Диск ответил ошибкой ${r.status}`);
    return r;
  }

  const q = s => encodeURIComponent(s);
  async function find(name, parent, folder) {
    const cond = [`name='${name.replace(/'/g, "\\'")}'`, 'trashed=false'];
    if (parent) cond.push(`'${parent}' in parents`);
    if (folder) cond.push("mimeType='application/vnd.google-apps.folder'");
    const r = await call(`${API}/files?q=${q(cond.join(' and '))}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&spaces=drive`);
    return (await r.json()).files || [];
  }

  async function folderId() {
    const f = await find(FOLDER, null, true);
    if (f.length) return f[0].id;
    const r = await call(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }) });
    return (await r.json()).id;
  }

  async function create(name, parent, text) {
    const boundary = 'b' + Math.random().toString(36).slice(2);
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent], mimeType: 'application/json' })}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
    await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  }

  // Основной файл перезаписывается, плюс одна копия на каждый месяц — на случай ошибки
  async function save(data, today) {
    const text = JSON.stringify(data);
    const parent = await folderId();
    const main = await find(MAIN, parent);
    if (main.length) await call(`${UPLOAD}/files/${main[0].id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text });
    else await create(MAIN, parent, text);
    const monthly = `avto-kopiya-${today.slice(0, 7)}.json`;
    if (!(await find(monthly, parent)).length) await create(monthly, parent, text);
  }

  // Email аккаунта, в чей Диск сохраняем
  async function account() {
    const r = await call(`${API}/about?fields=user(emailAddress)`);
    return ((await r.json()).user || {}).emailAddress || null;
  }

  async function load() {
    const parent = await folderId();
    const main = await find(MAIN, parent);
    if (!main.length) return null;
    const r = await call(`${API}/files/${main[0].id}?alt=media`);
    return r.json();
  }

  return { configured, hasToken, preload, signIn, signOut, account, save, load, FOLDER };
})();
