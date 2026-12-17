// Пробег по фото одометра. Распознавание идёт прямо в телефоне (Tesseract),
// модуль (~6 МБ) загружается при первом использовании и дальше работает без интернета.
const OdoOCR = (() => {
  let workerP = null;

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => rej(new Error('нет связи для загрузки модуля распознавания'));
      document.head.appendChild(s);
    });
  }

  async function getWorker() {
    if (!workerP) {
      workerP = (async () => {
        if (!window.Tesseract) await loadScript('vendor/tesseract/tesseract.min.js');
        const base = new URL('vendor/tesseract/', location.href).href;
        const w = await Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base + 'core', langPath: base + 'lang', workerBlobURL: false });
        await w.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '11' });
        return w;
      })();
    }
    try { return await workerP; } catch (e) { workerP = null; throw e; }
  }

  function loadImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); res(img); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('не удалось открыть фото')); };
      img.src = url;
    });
  }

  // Ч/б с растянутым контрастом; второй вариант — инверсия (светлые цифры на тёмном фоне)
  function prepare(img) {
    const k = Math.min(1600 / img.width, 1600 / img.height, 2);
    const W = Math.round(img.width * k), H = Math.round(img.height * k);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, W, H);
    const id = ctx.getImageData(0, 0, W, H), p = id.data;
    const g = new Uint8ClampedArray(W * H), hist = new Uint32Array(256);
    for (let i = 0; i < g.length; i++) { const v = (p[i * 4] * 299 + p[i * 4 + 1] * 587 + p[i * 4 + 2] * 114) / 1000; g[i] = v; hist[g[i]]++; }
    let lo = 0, hi = 255, acc = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > g.length * 0.02) { lo = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > g.length * 0.02) { hi = i; break; } }
    const span = Math.max(1, hi - lo);
    const make = invert => {
      const out = ctx.createImageData(W, H);
      for (let i = 0; i < g.length; i++) {
        let v = (g[i] - lo) * 255 / span; v = v < 0 ? 0 : v > 255 ? 255 : v;
        if (invert) v = 255 - v;
        out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255;
      }
      const cc = document.createElement('canvas'); cc.width = W; cc.height = H;
      cc.getContext('2d').putImageData(out, 0, 0);
      return cc;
    };
    return [make(false), make(true)];
  }

  function candidates(text) {
    const found = new Set();
    for (const line of text.split('\n')) {
      const t = line.split(/\s+/).filter(x => /^\d+$/.test(x));
      for (let i = 0; i < t.length; i++) {
        found.add(t[i]);
        if (i + 1 < t.length) found.add(t[i] + t[i + 1]);
      }
    }
    return [...found].filter(s => s.length >= 3 && s.length <= 7).map(Number).filter(n => n > 0);
  }

  // expected — текущий пробег (в единицах на экране), чтобы выбрать похожее число
  async function read(file, expected) {
    const img = await loadImage(file);
    const w = await getWorker();
    const all = new Set();
    for (const c of prepare(img)) {
      const { data } = await w.recognize(c);
      for (const n of candidates(data.text || '')) all.add(n);
    }
    let list = [...all];
    if (expected) {
      const plausible = list.filter(n => n >= expected * 0.95 && n <= expected * 1.5 + 20000);
      list = (plausible.length ? plausible : list).sort((a, b) => Math.abs(a - expected) - Math.abs(b - expected));
    } else {
      list.sort((a, b) => String(b).length - String(a).length || b - a);
    }
    return list.slice(0, 4);
  }

  return { read, candidates };
})();
