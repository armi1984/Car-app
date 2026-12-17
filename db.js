// Хранилище данных в телефоне (IndexedDB). Данные никуда не отправляются.
const DB = (() => {
  const NAME = 'car-app';
  const VERSION = 2;
  const STORES = ['cars', 'entries', 'reminders', 'docs', 'tires', 'kv'];
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const st = t.objectStore(store);
      let result;
      Promise.resolve(fn(st)).then(r => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  return {
    STORES: STORES.filter(s => s !== 'kv'),
    getAll: store => tx(store, 'readonly', st => reqP(st.getAll())),
    put: (store, obj) => tx(store, 'readwrite', st => { st.put(obj); }),
    del: (store, id) => tx(store, 'readwrite', st => { st.delete(id); }),
    clear: store => tx(store, 'readwrite', st => { st.clear(); }),
    async putMany(store, list) {
      return tx(store, 'readwrite', st => { for (const o of list) st.put(o); });
    },
    async getKV(key, def) {
      const r = await tx('kv', 'readonly', st => reqP(st.get(key)));
      return r ? r.value : def;
    },
    setKV: (key, value) => tx('kv', 'readwrite', st => { st.put({ id: key, value }); }),
  };
})();
