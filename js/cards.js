/* cards.js —— 照片贴图：加载照片、生成多级贴图，给“照片展示”用（画到屏幕上是 flow.js 的事）
 *
 * 每张照片准备好以后有：
 *   · 几级分辨率不同的拍立得卡片贴图（下方印着说明文字），画多大就取够用的那一级
 *   · 一颗按照片主色调发光的小圆点和一圈光晕，光涡里“每张照片一颗”的光点用的是它
 * 照片不挂在树上，这个文件不往圣诞树上画东西 */
(function () {
  'use strict';
  const CT = (window.CT = window.CT || {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const FONT = "'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', 'STSong', 'SimSun', Georgia, serif";
  const BASE_H = 380; // 预先生成的最大贴图高度（像素），下面两级依次减半
  const BIG_H = [760, 1520]; // 放大细看时按需生成的高清贴图
  const PHOTO_H = 0.755; // 照片在卡片里占多高（卡片高的多少）
  const MARGIN = 0.04; // 相纸四周留多宽的边（卡片高的多少）
  const AR_MIN = 0.46; // 卡片最窄（宽 ÷ 高）：再窄的照片（很长的截图）卡片就不到头了，照片缩在里面，左右留边
  const AR_MAX = 1.18; // 卡片最宽：再宽的照片（全景）上下留边

  // 卡片的宽高比，按照片的形状来：横的照片卡片就宽，竖的就窄，照片整个画在里面、不裁
  // （以前卡片是固定的形状，照片按“铺满”裁着画，横的左右少一截、竖的上下少一截，放大细看也只是把这张卡片放大，裁掉的部分哪儿都看不到）
  function cardAr(sw, sh) {
    if (!sw || !sh) return 0.8; // 还不知道照片长什么样（显示不了）：近方形的
    return clamp(PHOTO_H * (sw / sh) + 2 * MARGIN, AR_MIN, AR_MAX);
  }

  function placeholder(c, x, y, w, h, H) {
    const g = c.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#cfd6df');
    g.addColorStop(1, '#a9b3bf');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.font = '500 ' + Math.round(H * 0.045) + 'px ' + FONT;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('无法显示这张照片', x + w / 2, y + h / 2);
  }

  /** 把一张照片画成高度为 H 像素的拍立得卡片贴图（source 是图片/位图/画布，null 画占位图）。ar 是卡片的宽高比（cardAr 算的） */
  function renderCard(source, caption, H, ar) {
    const W = Math.round(H * (ar || 0.8));
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const c = cv.getContext('2d');
    const m = H * MARGIN;
    const imgBottom = H * 0.795;
    const lw = Math.max(1, H * 0.0035);

    // 相纸
    c.fillStyle = '#fffaf2';
    c.fillRect(0, 0, W, H);
    const g = c.createLinearGradient(0, imgBottom, 0, H);
    g.addColorStop(0, 'rgba(70,50,30,0)');
    g.addColorStop(1, 'rgba(70,50,30,0.11)');
    c.fillStyle = g;
    c.fillRect(0, imgBottom, W, H - imgBottom);

    // 照片：整个画在相纸中间的框里，不裁、不出框。卡片的宽高比是跟着照片来的，所以正好填满；
    // 照片比卡片能到的范围还宽或者还窄的（全景、很长的截图），缩在里面，上下或者左右留相纸的边
    const iw = W - 2 * m;
    const ih = imgBottom - m;
    let px = m;
    let py = m;
    let pw = iw;
    let ph = ih; // 照片实际画在哪一块
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    if (source && (source.naturalWidth || source.width)) {
      const sw = source.naturalWidth || source.width;
      const sh = source.naturalHeight || source.height;
      const sc = Math.min(iw / sw, ih / sh);
      pw = sw * sc;
      ph = sh * sc;
      px = m + (iw - pw) * 0.5;
      py = m + (ih - ph) * 0.5;
      c.drawImage(source, px, py, pw, ph);
    } else {
      placeholder(c, px, py, pw, ph, H);
    }
    c.strokeStyle = 'rgba(30,20,10,0.16)';
    c.lineWidth = lw;
    c.strokeRect(px, py, pw, ph); // 沿着照片的边描一圈
    c.strokeStyle = 'rgba(30,20,10,0.10)';
    c.strokeRect(lw / 2, lw / 2, W - lw, H - lw);

    // 说明文字：放不下就先缩小字号，再截断加省略号
    if (caption) {
      const text = String(caption);
      const maxW = W - 2 * m;
      let fs = H * 0.054;
      const setFont = () => {
        c.font = '500 ' + fs.toFixed(1) + 'px ' + FONT;
      };
      setFont();
      while (c.measureText(text).width > maxW && fs > H * 0.03) {
        fs -= H * 0.002;
        setFont();
      }
      let shown = text;
      while (shown.length > 1 && c.measureText(shown + '…').width > maxW) shown = shown.slice(0, -1);
      if (shown !== text) shown += '…';
      c.fillStyle = '#6a5a4e';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(shown, W / 2, (imgBottom + H) / 2 + H * 0.006);
    }
    return cv;
  }

  // 缩小一半、四分之一。卡片不一定是 0.8 的宽高比了，宽跟着原图走
  function downsample(src, H) {
    const cv = document.createElement('canvas');
    cv.width = Math.round((src.width * H) / src.height);
    cv.height = H;
    const c = cv.getContext('2d');
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(src, 0, 0, cv.width, cv.height);
    return cv;
  }

  // 照片的平均色（RMS），用来给光点和光晕配色；画布被污染读不了时返回 null
  function averageColor(source) {
    try {
      const cv = document.createElement('canvas');
      cv.width = 24;
      cv.height = 24;
      const c = cv.getContext('2d');
      c.drawImage(source, 0, 0, 24, 24);
      const d = c.getImageData(0, 0, 24, 24).data;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < d.length; i += 4) {
        r += d[i] * d[i];
        g += d[i + 1] * d[i + 1];
        b += d[i + 2] * d[i + 2];
      }
      const n = d.length / 4;
      return [Math.sqrt(r / n) / 255, Math.sqrt(g / n) / 255, Math.sqrt(b / n) / 255];
    } catch (e) {
      return null;
    }
  }

  function radialSprite(size, tint, stops) {
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const c = cv.getContext('2d');
    const h = size / 2;
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    const col = (a) => 'rgba(' + Math.round(tint[0] * 255) + ',' + Math.round(tint[1] * 255) + ',' + Math.round(tint[2] * 255) + ',' + a + ')';
    stops.forEach((s) => g.addColorStop(s[0], col(s[1])));
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return cv;
  }

  // 光涡里的照片光点：左上一点高光，中间亮、边缘透出照片的颜色
  function ballSprite(tint) {
    const S = 64;
    const cv = document.createElement('canvas');
    cv.width = S;
    cv.height = S;
    const c = cv.getContext('2d');
    const h = S / 2;
    const rgb = (t) => tint.map((v) => Math.round(255 + (v * 255 - 255) * t)).join(','); // t=0 是白，t=1 是照片色
    const g = c.createRadialGradient(h * 0.8, h * 0.76, 1, h, h, h);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.22, 'rgba(' + rgb(0.3) + ',1)');
    g.addColorStop(0.72, 'rgba(' + rgb(0.85) + ',0.92)');
    g.addColorStop(1, 'rgba(' + rgb(1) + ',0)');
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
    return cv;
  }

  const WARM_TINT = [1, 0.9, 0.72];
  // 读不到照片颜色时（例如直接双击打开 index.html，浏览器不允许网页读取本地图片的像素）轮流用这几种节日色
  const PALETTE = [
    [1, 0.86, 0.55], // 金
    [1, 0.74, 0.76], // 粉红
    [0.62, 0.9, 1], // 冰蓝
    [0.72, 1, 0.84], // 薄荷
    [1, 0.94, 0.82], // 暖白
    [0.86, 0.76, 1], // 淡紫
  ];
  const GLOW = radialSprite(128, [0.85, 0.93, 1], [[0, 1], [0.18, 0.55], [0.5, 0.14], [1, 0]]);
  const HALO_STOPS = [[0, 1], [0.18, 0.55], [0.5, 0.14], [1, 0]];

  /**
   * photos：[{ src, caption, file?, ready? }]
   * hooks：{ onProgress(done, total), onDone() }
   */
  CT.createCards = function (photos, hooks) {
    hooks = hooks || {};
    const records = photos.map((p, i) => ({
      i,
      src: p.src || '',
      caption: p.caption || '',
      file: p.file || null,
      ready: !!p.ready,
      shrunk: null,
      source: null,
      state: 'loading', // 'loading' | 'ok' | 'error' | 'broken'
      levels: [], // 贴图，按高度从小到大
      building: false,
      srcW: 0, // 照片本身有多少像素宽、多少像素高：决定放大细看时最多生成多大的贴图
      srcH: 0,
      ar: 0.8, // 卡片的宽高比（宽 ÷ 高）。照片加载好以前是近方形的，加载好以后跟着照片的形状走（flow.js 排卡片、app.js 看大图时要用）
      halo: GLOW,
      ball: null,
    }));

    // ---- 加载：同时最多 2 张，逐张生成贴图 ----
    const CONCURRENCY = 2;
    let next = 0;
    let active = 0;
    let done = 0;
    let stopped = false;
    let reported = false;

    function pump() {
      while (!stopped && active < CONCURRENCY && next < records.length) {
        const rec = records[next++];
        active++;
        loadOne(rec).then(
          () => finish(rec, true),
          () => finish(rec, false),
        );
      }
    }
    async function loadOne(rec) {
      const drawable = await CT.photos.load(rec);
      try {
        rec.srcW = drawable.naturalWidth || drawable.width || 0;
        rec.srcH = drawable.naturalHeight || drawable.height || 0;
        buildBase(rec, drawable);
      } finally {
        CT.photos.release(drawable);
      }
    }
    function finish(rec, ok) {
      if (stopped) return;
      active--;
      done++;
      rec.state = ok ? 'ok' : 'error';
      if (!ok) {
        try {
          buildBase(rec, null);
        } catch (e) {
          rec.state = 'broken';
        }
      }
      if (hooks.onProgress) hooks.onProgress(done, records.length);
      if (done === records.length && !reported) {
        reported = true;
        if (hooks.onDone) hooks.onDone();
      }
      pump();
    }

    function buildBase(rec, drawable) {
      rec.ar = cardAr(rec.srcW, rec.srcH);
      const top = renderCard(drawable, rec.caption, BASE_H, rec.ar);
      const mid = downsample(top, BASE_H / 2);
      const low = downsample(mid, BASE_H / 4);
      rec.levels = [low, mid, top];
      let tint = WARM_TINT;
      if (drawable) {
        const avg = averageColor(drawable);
        if (avg) tint = [avg[0] * 0.6 + 0.4, avg[1] * 0.6 + 0.36, avg[2] * 0.6 + 0.24];
        else tint = PALETTE[rec.i % PALETTE.length];
      }
      rec.halo = radialSprite(128, tint, HALO_STOPS);
      rec.ball = ballSprite(tint.map((v) => clamp(v, 0, 1)));
    }

    // 选一张分辨率刚好够用的贴图；都不够时安排生成更大的，这一帧先用现有的
    function pickLevel(rec, needPx) {
      const lv = rec.levels;
      let best = lv[0];
      for (let i = 0; i < lv.length; i++) {
        if (lv[i].height >= needPx) return lv[i];
        best = lv[i];
      }
      // 再大的贴图，只在照片本身的像素还够用时才有意义：把小照片拉大了再画并不会更清楚。
      // 卡片高 H 时照片最多画到 fw·H 宽、（fw / 照片宽高比）·H 高（fw 见下），所以 H 最多是照片的像素除以这两个比例里较小的那个
      const par = rec.srcW / rec.srcH; // 照片的宽高比
      const fw = Math.min(rec.ar - 2 * MARGIN, PHOTO_H * par); // 照片画出来最多占卡片高的多少（宽）
      const cap = rec.srcW ? Math.min(rec.srcW / fw, rec.srcH / (fw / par)) : BIG_H[BIG_H.length - 1];
      let target = 0;
      for (let i = 0; i < BIG_H.length; i++) {
        if (BIG_H[i] >= needPx) {
          target = BIG_H[i];
          break;
        }
      }
      if (target > cap) target = 0;
      if (target > best.height && !rec.building) {
        rec.building = true;
        const use = target;
        CT.photos.getDrawable(rec).then(
          (d) => {
            try {
              if (d) {
                rec.levels.push(renderCard(d, rec.caption, use, rec.ar));
                rec.levels.sort((x, y) => x.height - y.height);
              }
            } catch (e) {
              /* 生成失败就继续用低清贴图 */
            } finally {
              CT.photos.release(d);
            }
            rec.building = false;
          },
          () => {
            rec.building = false;
          },
        );
      }
      return best;
    }

    function dispose() {
      stopped = true;
      records.length = 0;
    }

    if (records.length) setTimeout(pump, 0);
    return { records, dispose, level: pickLevel }; // level：照片展示（flow.js）贴图时用
  };

  // 用四个投影角拟合一个平行四边形（仿射变换）后贴图。返回的 m 给命中测试用（见 insideQuad）。
  // shadow = true 时在卡片后面加一圈投影（照片展示时卡片浮在光涡前面，靠它和背景分开）
  function paintQuad(ctx, lvl, q, alpha, facing, dpr, shadow) {
    const lw = lvl.width;
    const lh = lvl.height;
    const mx = ((q[2] - q[0]) + (q[6] - q[4])) * 0.5 / lw;
    const my = ((q[3] - q[1]) + (q[7] - q[5])) * 0.5 / lw;
    const nx = ((q[4] - q[0]) + (q[6] - q[2])) * 0.5 / lh;
    const ny = ((q[5] - q[1]) + (q[7] - q[3])) * 0.5 / lh;
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(dpr * mx, dpr * my, dpr * nx, dpr * ny, dpr * q[0], dpr * q[1]);
    if (shadow) {
      ctx.shadowColor = 'rgba(2, 6, 18, 0.62)';
      ctx.shadowBlur = 30 * dpr;
      ctx.shadowOffsetY = 9 * dpr;
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(lvl, 0, 0);
    if (shadow) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
    // 转向侧面时略微变暗
    const shade = 0.3 * (1 - facing);
    if (shade > 0.02) {
      ctx.fillStyle = 'rgba(8,12,28,' + shade.toFixed(3) + ')';
      ctx.fillRect(0, 0, lw, lh);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    return [mx, my, nx, ny, q[0], q[1], lw, lh];
  }

  // 屏幕上的点 (x, y) 是否落在 paintQuad 刚画过的那张卡片里
  function insideQuad(m, x, y) {
    const px = x - m[4];
    const py = y - m[5];
    const det = m[0] * m[3] - m[1] * m[2];
    if (Math.abs(det) < 1e-9) return false;
    const lx = (px * m[3] - py * m[2]) / det;
    const ly = (py * m[0] - px * m[1]) / det;
    return lx >= 0 && lx <= m[6] && ly >= 0 && ly <= m[7];
  }
  CT.cardsUtil = { paintQuad, insideQuad, renderCard, cardAr };
})();
