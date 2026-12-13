/* photostore.js —— 照片来源处理：读取、压缩到网页友好的尺寸、本地缓存、记住用户选的照片
 *
 * 相机原图动辄几十兆（三千万像素），直接交给浏览器会卡顿、占内存。这里统一把它缩成长边
 * 不超过 MAX_SIDE 的 JPEG，并存进浏览器的本地数据库（IndexedDB）：
 *   · cache  ：按文件路径 + 修改时间缓存压缩后的照片，刷新时不用重新解码原图
 *   · picked ：用户在页面里选择/拖入的照片，刷新、重启浏览器后依然保留
 * 所有存储都是“尽力而为”，浏览器不允许保存时页面照常工作，只是下次要重新处理。 */
(function () {
  'use strict';
  const CT = (window.CT = window.CT || {});
  const MAX_SIDE = 1800; // 压缩后的长边像素
  const QUALITY = 0.88;
  const DB_NAME = 'particle-xmas-tree';
  const STORE_CACHE = 'cache';
  const STORE_PICKED = 'picked';
  const canBitmap = typeof createImageBitmap === 'function';
  const isFilePage = location.protocol === 'file:';
  let dbPromise = null;
  let cacheChecked = false;

  // ---------- IndexedDB（尽力而为） ----------
  function openDB() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('no indexeddb'));
        let req;
        try {
          req = indexedDB.open(DB_NAME, 1);
        } catch (e) {
          return reject(e);
        }
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE);
          if (!db.objectStoreNames.contains(STORE_PICKED)) db.createObjectStore(STORE_PICKED, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('indexeddb error'));
      });
      dbPromise.catch(() => {
        dbPromise = null; // 下次再试
      });
    }
    return dbPromise;
  }

  function run(store, mode, op) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(store, mode);
          const req = op(tx.objectStore(store));
          tx.oncomplete = () => resolve(req ? req.result : undefined);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }),
    );
  }
  const quiet = (p, fallback) => p.catch(() => fallback);

  async function cacheGet(key) {
    const val = await quiet(run(STORE_CACHE, 'readonly', (s) => s.get(key)), undefined);
    return val && val.blob ? val : undefined;
  }
  async function cachePut(key, blob) {
    await quiet(run(STORE_CACHE, 'readwrite', (s) => s.put({ blob }, key)));
    if (!cacheChecked) {
      cacheChecked = true;
      const n = await quiet(run(STORE_CACHE, 'readonly', (s) => s.count()), 0);
      if (n > 600) await quiet(run(STORE_CACHE, 'readwrite', (s) => s.clear())); // 攒太多了就清空重来
    }
  }

  async function loadPicked() {
    const rows = await run(STORE_PICKED, 'readonly', (s) => s.getAll());
    return (rows || [])
      .filter((r) => r && r.blob)
      .sort((a, b) => a.id - b.id)
      .map((r) => ({ file: r.blob, caption: r.caption || '', ready: true }));
  }
  function savePicked(items) {
    return run(STORE_PICKED, 'readwrite', (s) => {
      s.clear();
      items.forEach((it, i) => s.put({ id: i, caption: it.caption || '', blob: it.file }));
    });
  }
  function clearPicked() {
    return quiet(run(STORE_PICKED, 'readwrite', (s) => s.clear()));
  }

  // ---------- 图片尺寸（直接读文件头，不必整张解码） ----------
  async function readSize(blob) {
    try {
      const buf = new Uint8Array(await blob.slice(0, 262144).arrayBuffer());
      const u16 = (o, be) => (be ? (buf[o] << 8) | buf[o + 1] : (buf[o + 1] << 8) | buf[o]);
      const u32 = (o, be) => (be ? (buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3] : (buf[o + 3] << 24) | (buf[o + 2] << 16) | (buf[o + 1] << 8) | buf[o]) >>> 0;
      if (buf[0] === 0xff && buf[1] === 0xd8) {
        // JPEG：逐段扫描到 SOF（帧头）
        let o = 2;
        while (o + 9 < buf.length) {
          if (buf[o] !== 0xff) break;
          const marker = buf[o + 1];
          if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            o += 2;
            continue;
          }
          const len = u16(o + 2, true);
          if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            return { w: u16(o + 7, true), h: u16(o + 5, true) };
          }
          o += 2 + len;
        }
      } else if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
        return { w: u32(16, true), h: u32(20, true) }; // PNG
      } else if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
        return { w: u16(6), h: u16(8) }; // GIF
      } else if (buf[0] === 0x42 && buf[1] === 0x4d) {
        return { w: u32(18), h: Math.abs(u32(22)) }; // BMP
      } else if (buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) {
        const kind = String.fromCharCode(buf[12], buf[13], buf[14], buf[15]);
        if (kind === 'VP8 ') return { w: u16(26) & 0x3fff, h: u16(28) & 0x3fff };
        if (kind === 'VP8L') {
          const b = buf[21] | (buf[22] << 8) | (buf[23] << 16) | (buf[24] << 24);
          return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
        }
        if (kind === 'VP8X') return { w: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), h: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)) };
      }
    } catch (e) {
      /* 读不出尺寸就交给浏览器 */
    }
    return null;
  }

  // ---------- 解码与缩放 ----------
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (!(img.naturalWidth || img.width)) reject(new Error('empty image'));
        else resolve(img);
      };
      img.onerror = () => reject(new Error('image load failed'));
      img.src = src;
    });
  }

  function resizeOptions(w, h, longSide) {
    const t = Math.min(longSide, Math.max(w, h));
    // 只给一边，另一边按比例自动算；解码和缩放都在后台线程完成
    return w >= h ? { resizeWidth: t, resizeQuality: 'high' } : { resizeHeight: t, resizeQuality: 'high' };
  }

  // 把一张图缩成长边不超过 longSide 的画布（统一的中转格式，之后既能贴图也能编码）
  async function toShrunkBlob(blob, size) {
    let bitmap;
    let url = '';
    if (canBitmap) {
      bitmap = await createImageBitmap(blob, size ? resizeOptions(size.w, size.h, MAX_SIDE) : {});
    } else {
      url = URL.createObjectURL(blob);
      bitmap = await loadImage(url);
    }
    try {
      let w = bitmap.width || bitmap.naturalWidth;
      let h = bitmap.height || bitmap.naturalHeight;
      const k = Math.min(1, MAX_SIDE / Math.max(w, h));
      w = Math.max(1, Math.round(w * k));
      h = Math.max(1, Math.round(h * k));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const c = cv.getContext('2d');
      c.fillStyle = '#fff'; // 透明像素铺白，转 JPEG 时不变黑
      c.fillRect(0, 0, w, h);
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.drawImage(bitmap, 0, 0, w, h);
      return await new Promise((r) => cv.toBlob(r, 'image/jpeg', QUALITY));
    } finally {
      if (bitmap.close) bitmap.close();
      if (url) URL.revokeObjectURL(url);
    }
  }

  // 压缩一张原图；已经足够小的常见格式原样返回 null（表示“直接用原图”）
  async function shrink(blob) {
    const size = await readSize(blob);
    if (size && Math.max(size.w, size.h) <= MAX_SIDE && /^(image\/jpeg|image\/png|image\/webp)$/.test(blob.type)) return null;
    const out = await toShrunkBlob(blob, size);
    if (out || !size) return out;
    return toShrunkBlob(blob, null); // 尺寸读错了：不指定尺寸再试一次
  }

  function drawableFromBlob(blob) {
    if (!canBitmap) {
      const url = URL.createObjectURL(blob);
      return loadImage(url).then((img) => {
        img.revoke = () => URL.revokeObjectURL(url);
        return img;
      });
    }
    return createImageBitmap(blob);
  }

  // file:// 下浏览器不允许网页读取本地文件内容，只能用 <img> 加载，再用 createImageBitmap 缩小
  async function drawableFromUrl(src, longSide) {
    const img = await loadImage(src);
    if (!canBitmap) return img;
    try {
      return await createImageBitmap(img, resizeOptions(img.naturalWidth, img.naturalHeight, longSide));
    } catch (e) {
      return img;
    }
  }

  function release(drawable) {
    if (!drawable) return;
    if (drawable.close) {
      try {
        drawable.close();
      } catch (e) {
        /* ignore */
      }
    } else if (drawable.revoke) drawable.revoke();
  }

  function cacheKey(url, res) {
    const h = res.headers;
    return url + '|' + (h.get('etag') || '') + '|' + (h.get('last-modified') || '') + '|' + (h.get('content-length') || '');
  }

  /**
   * 读取一张照片：记录下后续取高清图用的来源 rec.source，并返回一个用来生成贴图的可绘制对象。
   * 调用方用完要 release()。
   */
  async function load(rec) {
    let blob = rec.file;
    if (!rec.ready && blob) {
      const small = await shrink(blob);
      if (small) {
        blob = small;
        rec.ready = true;
        rec.shrunk = small; // 供外部持久化
      }
    }
    if (blob) {
      rec.source = { kind: 'blob', blob };
      return drawableFromBlob(blob);
    }

    const url = new URL(rec.src, location.href);
    if (url.protocol !== 'file:') {
      // 先问服务器文件有没有变（304 很便宜），再按“路径 + 修改时间”找本地缓存
      const res = await fetch(url.href, { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const key = cacheKey(url.href, res);
      const hit = await cacheGet(key);
      if (hit) {
        rec.source = { kind: 'blob', blob: hit.blob };
      } else {
        let big = await res.blob();
        const small = await shrink(big);
        if (small) big = small;
        rec.source = { kind: 'blob', blob: big };
        if (small) await cachePut(key, small);
      }
      return drawableFromBlob(rec.source.blob);
    }

    rec.source = { kind: 'url', src: rec.src };
    return drawableFromUrl(rec.src, 1100);
  }

  // 需要更高清的贴图时再取一次较大的图（可能要重新解码原图，所以是异步的）
  async function getDrawable(rec) {
    const s = rec.source;
    if (!s) return null;
    if (s.kind === 'blob') return drawableFromBlob(s.blob);
    return drawableFromUrl(s.src, MAX_SIDE);
  }

  CT.photos = {
    MAX_SIDE,
    isFilePage,
    loadPicked: () => quiet(loadPicked(), []),
    savePicked: (items) => quiet(savePicked(items).then(() => true), false),
    clearPicked,
    load,
    getDrawable,
    release,
  };
})();
