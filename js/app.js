/* app.js —— 主程序：三种形态（圣诞树 / 照片展示 / 看大图）、相机、交互、手势、照片管理、主循环 */
(function () {
  'use strict';
  const CT = (window.CT = window.CT || {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, t) => a + (b - a) * t;
  const mod = (a, n) => ((a % n) + n) % n;
  const $ = (id) => document.getElementById(id);
  const fatalEl = $('fatal');
  const fatal = (msg) => {
    fatalEl.textContent = msg;
    fatalEl.style.display = 'block';
  };

  // ---------- 读取照片清单（photos.js）----------
  const raw = window.PHOTO_TREE || window.PHOTOS;
  const cfg = raw && !Array.isArray(raw) ? raw : {};
  const listPhotos = raw
    ? (Array.isArray(raw) ? raw : raw.photos || [])
        .map((p) => (typeof p === 'string' ? { src: p, caption: '' } : { src: String(p.src || p.url || '').trim(), caption: p.caption || p.title || '' }))
        .filter((p) => p.src)
    : [];
  const maxPhotos = clamp(Math.round(Number(cfg.maxPhotos) || 50), 1, 200);
  if (listPhotos.length > maxPhotos) {
    console.warn('清单里有 ' + listPhotos.length + ' 张照片，超过上限 ' + maxPhotos + ' 张，后面的会被忽略。');
    listPhotos.length = maxPhotos;
  }
  const query = new URLSearchParams(location.search);
  const want = Math.round(Number(query.get('n')) || 0); // ?n=50：只看前 n 张（不够时循环补足），方便预览不同数量的效果
  if (want > 0 && listPhotos.length) {
    const base = listPhotos.slice();
    const head = base.slice(0, Math.min(want, base.length));
    const target = Math.min(want, maxPhotos);
    while (head.length < target) head.push(base[head.length % base.length]);
    listPhotos.length = 0;
    head.forEach((p) => listPhotos.push(p));
  }
  const fast = query.has('fast'); // ?fast：跳过开场动画

  // ---------- 初始化 ----------
  const glCanvas = $('gl');
  const fx = $('fx');
  let renderer;
  try {
    renderer = CT.createRenderer(glCanvas);
  } catch (err) {
    fatal(err.message || 'WebGL 初始化失败');
    return;
  }
  const ctx = fx.getContext('2d');
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const AUTO_SPEED = 0.16; // 自动环绕的角速度（弧度/秒）
  const FOV = (35 * Math.PI) / 180;
  const F = 1 / Math.tan(FOV / 2);
  const POLAR_MIN = 0.6;
  const POLAR_MAX = 1.67;
  const HOME = [0, 0.61, 0]; // 默认注视点
  const HOME_AZ = 0.35; // 默认方位角
  const DMIN = 0.09;
  const NEAR_ZOOM = 0.7; // 视距拉到默认的 70% 以内算“凑近”，操作提示换成凑近后的那套（多一条“按住空格移动画面”）
  const PAN_R = 0.8; // 移动画面时，注视点最多离树心多远
  // 照片展示形态：照片排在光涡的中心前面，正中那张照片朝镜头方向挪出来一点
  const FLOW_C = [0, 0.52, 0];
  const FLOW_Z = 0.5;
  const PHOTO_DIST = 1.1; // 看大图时镜头离照片多远（照片约占画面高度的 77%）
  const CARD_H = 0.54; // 正中那张卡片的高度（和 flow.js 里的一致）。宽度 = 高度 × 卡片的宽高比，宽高比跟着照片的形状走（见 cards.js）
  const MORPH_TIME = 1.7; // 圣诞树和照片展示之间变身用多久（秒）
  let W = 1;
  let H = 1;
  let dpr = 1;
  let dprCap = 2;
  let D0 = 2.95; // 默认视距：整棵树连星星约占画面高度的七成
  let DMAX = D0 * 1.45;

  // ---------- 界面元素 ----------
  const loaderEl = $('loader');
  const hintEl = $('hint');
  const toastEl = $('toast');
  const dropEl = $('dropHint');
  const pickBtn = $('pickBtn');
  const resetBtn = $('resetBtn');
  const fileInput = $('fileInput');
  const flowBtn = $('flowBtn');
  const flowLabel = $('flowLabel');
  const counterEl = $('counter');
  const gestureBtn = $('gestureBtn');
  const camBox = $('camBox');
  const camView = $('camView');
  const camLabel = $('camLabel');
  const camCtx = camView.getContext('2d');
  // 标题排在左上角那排按钮的下面。窗口很窄时按钮会换成两行，所以把按钮那排的高度告诉样式表，标题跟着往下挪
  const toolsEl = $('tools');
  if (window.ResizeObserver) {
    new ResizeObserver(() => document.documentElement.style.setProperty('--tools-h', toolsEl.getBoundingClientRect().height + 'px')).observe(toolsEl);
  }
  // 操作提示：圣诞树形态分远近两套，另外两种形态各一套
  const HINT_FAR = coarse ? '双指放大 · 拖动旋转 · 双击看照片' : '滚动放大 · 拖动旋转 · 双击散开看照片';
  const HINT_NEAR = coarse ? '拖动旋转 · 双指旋转 · 双击看照片' : '拖动旋转 · 按住空格拖动移动画面 · 双击散开看照片';
  const HINT_SPACE = '移动画面：拖着走就行 · 松开空格恢复旋转';
  const HINT_FLOW = coarse ? '左右滑动切换照片 · 轻点照片放大 · 双击或点左上角「圣诞树」回去' : '左右拖动或滚动切换照片 · 点击照片放大 · 双击或按 Esc 回到圣诞树';
  const HINT_PHOTO = coarse ? '左右滑动翻页 · 轻点空白处或双击返回' : '← → 或滚动翻页 · 点击空白处、双击或按 Esc 返回';
  let mode = 'tree'; // 'tree' 圣诞树 | 'tornado' 照片展示（名字是以前叫“龙卷风”时留下的） | 'photo' 看大图
  const hintNow = () => (mode === 'photo' ? HINT_PHOTO : mode === 'tornado' ? HINT_FLOW : zoomedIn ? HINT_NEAR : HINT_FAR);
  hintEl.textContent = HINT_FAR;
  const titleEl = $('title');
  const headingEl = $('heading');
  titleEl.textContent = cfg.title || 'Merry Christmas';
  const subEl = $('subtitle');
  if (cfg.subtitle) subEl.textContent = cfg.subtitle;
  else subEl.parentNode.removeChild(subEl);

  let toastTimer = 0;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    // 窄窗口上说明条会长到好几行、顶到底部的操作提示：说明条在的时候先把提示让开
    hintEl.classList.toggle('cover', toastEl.getBoundingClientRect().top < hintEl.getBoundingClientRect().bottom + 8);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('show');
      hintEl.classList.remove('cover');
    }, ms || 3600);
  }

  // ---------- 场景：粒子 → 照片贴图 ----------
  // 照片不挂在树上：圣诞树只是一棵树，照片只出现在“照片展示”里。这里加载照片是为了生成贴图，给照片展示用
  let groups = [];
  let cards = null;
  let usingPicked = false; // 当前用的是页面里选择的照片（而不是清单）
  let pendingPersist = false; // 这一批照片处理完后要存起来

  const hooks = {
    onProgress(done, total) {
      loaderEl.textContent = (pendingPersist ? '正在处理照片 ' : '照片加载中 ') + done + ' / ' + total;
      loaderEl.classList.remove('hide');
    },
    onDone() {
      loaderEl.classList.add('hide');
      if (pendingPersist) {
        pendingPersist = false;
        persistPicked();
      }
    },
  };

  async function persistPicked() {
    const items = cards.records.map((r) => ({ file: r.shrunk || r.file, caption: r.caption }));
    const ok = items.every((it) => it.file) ? await CT.photos.savePicked(items) : false;
    toast(ok ? '已记住这 ' + items.length + ' 张照片，下次打开还在' : '浏览器不允许保存照片，下次打开需要重新选择', 5200);
  }

  function buildScene(list) {
    if (cards) cards.dispose();
    const built = CT.buildParticles({ quality: isMobile ? 0.55 : 1 });
    renderer.setParticles(built.data);
    groups = built.groups;
    cards = CT.createCards(list, hooks);
    // 换了一批照片：照片展示回到第一张，并且回到圣诞树形态（镜头留在原地）
    mode = 'tree';
    morphGoal = 0;
    flowPos = 0;
    flowTarget = 0;
    flowVel = 0;
    dragFrom = 0;
    savedCam = null;
    if (list.length) {
      loaderEl.textContent = (pendingPersist ? '正在处理照片 ' : '照片加载中 ') + '0 / ' + list.length;
      loaderEl.classList.remove('hide');
    } else {
      loaderEl.classList.add('hide');
    }
    resetBtn.classList.toggle('hide', !usingPicked);
    syncUi();
  }

  // ---------- 更换照片：选文件，或者直接把照片 / 文件夹拖进页面 ----------
  const IMAGE_RE = /^image\//;
  function filesToItems(fileList) {
    const files = Array.from(fileList).filter((f) => IMAGE_RE.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name));
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return files.map((f) => ({ file: f, caption: '' }));
  }
  function usePicked(fileList) {
    let items = filesToItems(fileList);
    if (!items.length) {
      toast('没有找到图片（支持 jpg / png / webp / gif）');
      return;
    }
    let extra = 0;
    if (items.length > maxPhotos) {
      extra = items.length - maxPhotos;
      items = items.slice(0, maxPhotos);
    }
    usingPicked = true;
    pendingPersist = true;
    buildScene(items);
    toast('正在载入 ' + items.length + ' 张照片' + (extra ? '（最多 ' + maxPhotos + ' 张，另有 ' + extra + ' 张没有使用）' : ''));
  }

  // 递归读取拖进来的文件和文件夹
  function readEntry(entry) {
    return new Promise((resolve) => {
      if (entry.isFile) {
        entry.file((f) => resolve([f]), () => resolve([]));
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const out = [];
        const next = () => reader.readEntries((ents) => {
          if (!ents.length) return resolve(out);
          Promise.all(ents.map(readEntry)).then((lists) => {
            lists.forEach((l) => out.push.apply(out, l));
            next(); // readEntries 每次最多返回 100 项，要读到空为止
          }, () => resolve(out));
        }, () => resolve(out));
        next();
      } else {
        resolve([]);
      }
    });
  }
  function droppedFiles(dt) {
    const items = dt.items ? Array.from(dt.items) : [];
    const entries = items.map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null));
    if (!entries.some(Boolean)) return Promise.resolve(Array.from(dt.files || []));
    return Promise.all(entries.map((e) => (e ? readEntry(e) : Promise.resolve([])))).then((lists) => {
      const all = [];
      lists.forEach((l) => all.push.apply(all, l));
      return all;
    });
  }
  const draggingFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0);
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    if (draggingFiles(e)) dropEl.classList.add('show');
  });
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (draggingFiles(e)) dropEl.classList.add('show');
  });
  window.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) dropEl.classList.remove('show');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dropEl.classList.remove('show');
    const dt = e.dataTransfer;
    if (!dt) return;
    droppedFiles(dt).then(usePicked, () => usePicked(dt.files || []));
  });
  pickBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length) usePicked(fileInput.files);
    fileInput.value = '';
  });
  resetBtn.addEventListener('click', async () => {
    usingPicked = false;
    pendingPersist = false;
    await CT.photos.clearPicked();
    buildScene(listPhotos);
    toast(listPhotos.length ? '已恢复清单里的 ' + listPhotos.length + ' 张照片' : '清单里还没有照片：可以运行「更新照片清单.bat」，或者点「更换照片」选择');
  });

  // ---------- 相机：注视点 + 方位角/俯仰角 + 距离 ----------
  const cam = {
    az: HOME_AZ - 0.9,
    polar: 1.4,
    dist: D0 * 1.9,
    target: HOME.slice(),
    goal: { az: HOME_AZ, polar: 1.4, dist: D0, target: HOME.slice() },
  };
  const view = {
    eye: [0, 0, 0],
    right: [1, 0, 0],
    up: [0, 1, 0],
    back: [0, 0, 1],
    kx: 1,
    ky: F,
    S: 1,
    dpr: 1,
    // 世界坐标 → 屏幕 CSS 像素，写入 out[o], out[o+1]；返回视深（沿视线的距离）
    project(x, y, z, out, o) {
      const px = x - this.eye[0];
      const py = y - this.eye[1];
      const pz = z - this.eye[2];
      const d = -(px * this.back[0] + py * this.back[1] + pz * this.back[2]);
      const s = this.S / Math.max(d, 1e-4);
      out[o] = W * 0.5 + (px * this.right[0] + py * this.right[1] + pz * this.right[2]) * s;
      out[o + 1] = H * 0.5 - (px * this.up[0] + py * this.up[1] + pz * this.up[2]) * s;
      return d;
    },
    depth(x, y, z) {
      return -((x - this.eye[0]) * this.back[0] + (y - this.eye[1]) * this.back[1] + (z - this.eye[2]) * this.back[2]);
    },
  };

  function resize() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    renderer.resize(W * dpr, H * dpr);
    fx.width = Math.round(W * dpr);
    fx.height = Math.round(H * dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // 竖屏时按宽度收纳整棵树
    const nd = Math.max(2.95, 1.98 / (W / H));
    const ratio = nd / D0;
    D0 = nd;
    DMAX = D0 * 1.45;
    cam.dist *= ratio;
    cam.goal.dist *= ratio;
    if (mode !== 'tree') applyModeCamera(); // 照片展示形态下镜头距离是按 D0 算的，窗口变了要跟着改
    snow.resize(W, H);
  }
  const snow = CT.createSnow(reduced);
  resize();
  window.addEventListener('resize', resize);

  function updateView() {
    const sp = Math.sin(cam.polar);
    const cp = Math.cos(cam.polar);
    const sa = Math.sin(cam.az);
    const ca = Math.cos(cam.az);
    const v = view;
    v.back[0] = sp * sa;
    v.back[1] = cp;
    v.back[2] = sp * ca;
    v.right[0] = ca;
    v.right[1] = 0;
    v.right[2] = -sa;
    v.up[0] = -sa * cp;
    v.up[1] = sp;
    v.up[2] = -ca * cp;
    for (let i = 0; i < 3; i++) v.eye[i] = cam.target[i] + v.back[i] * cam.dist;
    v.kx = (F * H) / W;
    v.ky = F;
    v.S = (F * H) / 2;
    v.dpr = dpr;
  }

  function eyeOf(az, polar, dist, target) {
    const sp = Math.sin(polar);
    return [target[0] + dist * sp * Math.sin(az), target[1] + dist * Math.cos(polar), target[2] + dist * sp * Math.cos(az)];
  }
  function insideTree(p) {
    return p[1] > -0.12 && p[1] < 1.04 && Math.hypot(p[0], p[2]) < CT.rVis(p[1]) * 1.02 + 0.09;
  }

  // ---------- 状态 ----------
  let time = fast ? 5 : 0;
  let idle = fast ? 99 : -5; // 开场动画结束后再停留几秒，才开始自动环绕
  let hintIntro = true; // 打开页面后还没人操作过：底部的操作提示不提前藏
  let autoVel = 0;
  let flick = 0;
  let velAz = 0;
  let dragging = false;
  let spaceHeld = false; // 空格按住时，拖动是移动画面而不是旋转
  let introCam = !fast;
  let hoverIndex = -1;
  let zoomedIn = false; // 镜头是不是已经凑近（拉近后操作提示多一条“按住空格移动画面”）

  // ---------- 形态：圣诞树 / 照片展示 / 看大图 ----------
  let morph = 0; // 0 = 圣诞树，1 = 被风吹散的光涡；粒子按它在两个形状之间过渡
  let morphGoal = 0;
  let flowPos = 0; // 照片排布的位置：整数 = 某一张正好在正中，越大越靠后
  let flowTarget = 0; // 松手后要停到的位置
  let flowVel = 0; // 拖动速度（张/秒），正数是往下一张的方向
  let flowSpin = 0; // 光涡累计转过的角度
  let flowBoost = 0; // 切换照片时光涡刮起的“一阵风”，慢慢衰减
  let dragFrom = 0; // 这一下拖动是从第几张开始的
  let photoK = 0; // 看大图的程度（0–1）：光涡和星星随之压暗
  let savedCam = null; // 离开圣诞树时的镜头，回来时还原
  let camEaseUntil = 0; // 在这个时刻之前镜头走得柔和一些（形态刚切换）
  let wheelAcc = 0; // 滚轮攒下的量，攒够一张的量才翻
  let wheelTimer = 0;
  let counterText = '';
  const flow = CT.createFlow();
  const photoCount = () => (cards ? cards.records.length : 0);
  const flowIndex = () => mod(Math.round(dragging ? flowPos : flowTarget), photoCount() || 1);
  const cardArOf = (i) => {
    const rec = cards && cards.records[i];
    return (rec && rec.ar) || 0.8; // 卡片的宽高比；照片还没加载好的时候是近方形的（0.8）
  };
  // 看大图时镜头离正中那张卡片多远：卡片高约占画面高度的 77%；窄长的画面（手机竖屏）里再退远一些，卡片的宽度不要超过画面宽度的 86%
  const photoDist = (ar) => Math.max(DMIN, PHOTO_DIST, (CARD_H * (ar || 0.8) * F) / (2 * 0.86 * (W / H)));
  let camFitAr = 0.8; // 看大图时镜头现在是按哪一种宽高比的卡片摆的（翻到宽窄不一样的另一张时要跟着挪）

  function interact() {
    idle = 0;
    hintIntro = false;
    introCam = false;
    clearTimeout(interact.timer);
    if (!spaceHeld) interact.timer = setTimeout(() => hintEl.classList.add('hide'), 2600); // 按着空格时提示要一直留着
  }
  interact.timer = 0;
  function showHint(text) {
    hintEl.textContent = text;
    hintEl.classList.remove('hide');
    clearTimeout(interact.timer);
    interact.timer = setTimeout(() => hintEl.classList.add('hide'), 3200);
  }

  // 界面上的文字跟着形态变：按钮、提示、张数
  function syncUi() {
    const inTree = mode === 'tree';
    flowLabel.textContent = inTree ? '照片展示' : '圣诞树';
    flowBtn.title = inTree ? '树被风吹散，一张张看照片（双击画面也行）' : '回到圣诞树';
    counterEl.classList.toggle('hide', inTree || !photoCount());
    hintEl.textContent = hintNow();
    hintEl.classList.remove('hide');
    clearTimeout(interact.timer);
    // 还没人操作过（刚打开页面）：提示按它自己的节奏在开场动画后淡入，一直留着；操作过以后，形态一变就把新提示亮一会儿再收起
    if (!hintIntro) interact.timer = setTimeout(() => hintEl.classList.add('hide'), inTree ? 1200 : 3800);
    if (spaceHeld) releaseSpace(); // 空格只在圣诞树形态下有用
  }

  // 各种形态下镜头该停在哪儿
  function applyModeCamera() {
    const g = cam.goal;
    if (mode === 'tree') {
      if (savedCam) {
        g.polar = savedCam.polar;
        g.dist = savedCam.dist;
        g.target = savedCam.target.slice();
      }
      return;
    }
    g.polar = mode === 'photo' ? Math.PI / 2 : 1.52; // 看大图时镜头放平，正对照片
    if (mode === 'photo') {
      g.target = [FLOW_C[0] + view.back[0] * FLOW_Z, FLOW_C[1] + view.back[1] * FLOW_Z, FLOW_C[2] + view.back[2] * FLOW_Z];
      // 按正中那一张卡片的宽窄算（卡片跟着照片的形状走：横的照片卡片宽，竖屏上就退远一些）
      camFitAr = cardArOf(flowIndex());
      g.dist = photoDist(camFitAr);
    } else {
      g.target = [FLOW_C[0], 0.62, FLOW_C[2]];
      g.dist = D0 * 0.95;
    }
  }

  // manual = 是人用按钮、键盘、鼠标点的（不是手势）
  function setMode(next, manual) {
    if (next === mode) return;
    if (next !== 'tree' && !photoCount()) {
      toast('还没有照片可以展示：先点「更换照片」选择，或者把照片拖进来');
      return;
    }
    cancelTap(); // 还没执行的轻点动作作废（比如等着的这一下里用手势或键盘切换了形态）
    if (mode === 'tree') savedCam = { polar: cam.goal.polar, dist: cam.goal.dist, target: cam.goal.target.slice() }; // 记住离开时的镜头，回来时还原
    const crosses = next === 'tree'; // 这次切换要跨过“树 ⇄ 照片展示”的变身吗
    mode = next;
    morphGoal = next === 'tree' ? 0 : 1;
    // 变身时镜头跟着粒子一起慢慢走；照片展示 ⇄ 看大图只是镜头推近拉远，快一些
    camEaseUntil = time + (crosses ? MORPH_TIME + 0.6 : 1.1);
    idle = 0;
    introCam = false;
    autoVel = 0;
    flick = 0;
    if (gestureCtl) gestureCtl.setMode(next, !!manual);
    applyModeCamera();
    syncUi();
  }

  // 翻一张。dir = 1 下一张，-1 上一张。上一张还没翻完时最多再排一张
  function stepFlow(dir) {
    if (mode === 'tree' || photoCount() < 2) return; // 只有一张照片时没有可翻的
    if (Math.abs(flowTarget - flowPos) > 1.6) return;
    flowTarget += dir > 0 ? 1 : -1;
    flowBoost = clamp(flowBoost + (dir > 0 ? 1 : -1), -3, 3);
    interact();
  }

  function releaseFlow(e) {
    const v = flowVel;
    let target = Math.round(flowPos);
    // 甩了一下：至少翻过一张
    if (Math.abs(v) > 1.3 && (v > 0 ? target <= dragFrom : target >= dragFrom)) target = dragFrom + (v > 0 ? 1 : -1);
    flowTarget = target;
    flowVel = 0;
    flowBoost = clamp(flowBoost + Math.sign(target - flowPos) * Math.min(1.5, Math.abs(target - flowPos)), -3, 3);
    idle = 0;
    if (e.type !== 'pointerup' || moved > 4) return;
    onTap(e.clientX, e.clientY);
  }

  // ---------- 轻点与双击 ----------
  // 双击画面 = 在圣诞树和照片展示之间变换（触屏双击一样）。为了不和轻点的动作（点照片放大、点旁边那张转过来……）
  // 打架，轻点的动作先等一下：这段时间里又点了一下，就只算双击
  const DOUBLE_MS = 300;
  let lastTap = null; // 上一下轻点的时间和位置
  let tapTimer = 0;
  let dblDoneAt = -1e9; // 最近一次已经当成双击处理掉的时间
  function cancelTap() {
    clearTimeout(tapTimer);
    tapTimer = 0;
  }
  function onTap(x, y) {
    const now = performance.now();
    if (lastTap && now - lastTap.t < DOUBLE_MS && Math.hypot(x - lastTap.x, y - lastTap.y) < 32) {
      lastTap = null;
      cancelTap();
      dblDoneAt = now;
      setMode(mode === 'tree' ? 'tornado' : 'tree', true);
      return;
    }
    cancelTap();
    lastTap = { t: now, x, y };
    if (mode === 'tree') return; // 圣诞树下单击没有别的动作，记下这一下只是为了分辨双击
    const hit = flow.hitTest(x, y);
    tapTimer = setTimeout(() => {
      tapTimer = 0;
      tapFlow(hit);
    }, DOUBLE_MS);
  }
  function tapFlow(hit) {
    if (mode === 'tree') return; // 等的这一下里形态已经变了
    if (mode === 'tornado') {
      if (!hit) return;
      if (Math.abs(hit.slot) < 0.5) setMode('photo', true); // 点正中那张：放大看
      else flowTarget = flowPos + hit.slot; // 点旁边那张：把它转到正中
    } else if (!hit) {
      setMode('tornado', true); // 看大图时点了空白处：退回去
    } else if (Math.abs(hit.slot) >= 0.5) {
      flowTarget = flowPos + hit.slot;
    }
  }
  // 浏览器自己判定的双击（dblclick 事件）也算：有的输入方式（一些自动化工具、辅助功能）只按了一下、再补发这个事件，
  // 没有第二下；而且系统允许的双击间隔比上面的 300 毫秒宽。正常的双击上面已经处理过，紧接着来的这个事件不重复算
  fx.addEventListener('dblclick', () => {
    if (performance.now() - dblDoneAt < 400) return;
    dblDoneAt = performance.now();
    lastTap = null;
    cancelTap();
    setMode(mode === 'tree' ? 'tornado' : 'tree', true);
  });

  // 屏幕上某点对应的树面位置：先和树的包围球求交，再沿线步进找到第一次进入树体的点
  function pickPivot(px, py) {
    const v = view;
    const tx = ((2 * px) / W - 1) * (W / H) / F;
    const ty = (1 - (2 * py) / H) / F;
    let dx = -v.back[0] + v.right[0] * tx + v.up[0] * ty;
    let dy = -v.back[1] + v.right[1] * tx + v.up[1] * ty;
    let dz = -v.back[2] + v.right[2] * tx + v.up[2] * ty;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;
    const ox = v.eye[0];
    const oy = v.eye[1] - 0.5;
    const oz = v.eye[2];
    const b = ox * dx + oy * dy + oz * dz;
    const disc = b * b - (ox * ox + oy * oy + oz * oz - 0.64);
    if (disc > 0) {
      const sq = Math.sqrt(disc);
      const t0 = Math.max(0, -b - sq);
      const t1 = -b + sq;
      for (let i = 0; i <= 64; i++) {
        const t = t0 + ((t1 - t0) * i) / 64;
        const x = v.eye[0] + dx * t;
        const y = v.eye[1] + dy * t;
        const z = v.eye[2] + dz * t;
        if (y > -0.12 && y < 1.04 && Math.hypot(x, z) < CT.rVis(y) * 1.02 + 0.01) return [x, y, z];
      }
    }
    // 没点到树：退回到经过注视点、垂直于视线的那张平面
    const t = cam.dist / Math.max(0.05, -(dx * v.back[0] + dy * v.back[1] + dz * v.back[2]));
    return [v.eye[0] + dx * t, v.eye[1] + dy * t, v.eye[2] + dz * t];
  }

  // 以屏幕上 (px, py) 对应的点为中心缩放：鼠标指哪儿，就朝哪儿放大
  function zoomAt(px, py, factor) {
    interact();
    const P = pickPivot(px, py);
    const g = cam.goal;
    let nd = clamp(g.dist * factor, DMIN, DMAX);
    const f = nd / g.dist;
    const nt = [P[0] + (g.target[0] - P[0]) * f, P[1] + (g.target[1] - P[1]) * f, P[2] + (g.target[2] - P[2]) * f];
    // 拉远时注视点慢慢回到树心，整棵树重新回到画面中间
    const k = smoothstep(D0 * 0.85, D0 * 1.3, nd);
    nt[0] = clamp(mix(nt[0], HOME[0], k), -0.7, 0.7);
    nt[1] = clamp(mix(nt[1], HOME[1], k), -0.1, 1.15);
    nt[2] = clamp(mix(nt[2], HOME[2], k), -0.7, 0.7);
    // 不让镜头钻进树里：停在树面外
    const curEye = eyeOf(cam.az, cam.polar, cam.dist, cam.target);
    const newEye = eyeOf(g.az, g.polar, nd, nt);
    if (insideTree(newEye)) {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        const ex = mix(curEye[0], newEye[0], mid);
        const ey = mix(curEye[1], newEye[1], mid);
        const ez = mix(curEye[2], newEye[2], mid);
        if (insideTree([ex, ey, ez])) hi = mid;
        else lo = mid;
      }
      for (let i = 0; i < 3; i++) nt[i] = mix(cam.target[i], nt[i], lo);
      const te = [mix(curEye[0], newEye[0], lo), mix(curEye[1], newEye[1], lo), mix(curEye[2], newEye[2], lo)];
      nd = Math.max(DMIN, Math.hypot(te[0] - nt[0], te[1] - nt[1], te[2] - nt[2]));
    }
    g.dist = nd;
    g.target = nt;
  }

  // 拖动平移：手下的画面跟着鼠标走。只挪动注视点，不改变朝向和距离
  function panBy(dx, dy) {
    const g = cam.goal;
    const s = g.dist / view.S; // 注视点那个深度上，一个像素对应多长
    const sp = Math.sin(g.polar);
    const cp = Math.cos(g.polar);
    const sa = Math.sin(g.az);
    const ca = Math.cos(g.az);
    // 相机的右、上方向（和 updateView 一致）。画面往右下走，注视点就往左上移
    const ox = (dx * ca + dy * sa * cp) * s;
    const oy = -dy * sp * s;
    const oz = (-dx * sa + dy * ca * cp) * s;
    const t = g.target;
    let nt = [clamp(t[0] - ox, -PAN_R, PAN_R), clamp(t[1] - oy, -0.15, 1.2), clamp(t[2] - oz, -PAN_R, PAN_R)];
    // 不让镜头因为平移钻进树里：停在树面外
    const from = eyeOf(g.az, g.polar, g.dist, t);
    if (insideTree(from) === false && insideTree(eyeOf(g.az, g.polar, g.dist, nt))) {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        if (insideTree(eyeOf(g.az, g.polar, g.dist, [mix(t[0], nt[0], mid), mix(t[1], nt[1], mid), mix(t[2], nt[2], mid)]))) hi = mid;
        else lo = mid;
      }
      nt = [mix(t[0], nt[0], lo), mix(t[1], nt[1], lo), mix(t[2], nt[2], lo)];
    }
    // 平移不经由缓动，直接跟手（旋转和缩放仍然有缓动）
    for (let i = 0; i < 3; i++) cam.target[i] += nt[i] - t[i];
    g.target = nt;
  }

  function updateCamera(dt) {
    const slow = time < camEaseUntil ? 2.4 : introCam ? 1.2 : 0;
    const kA = 1 - Math.exp(-dt * (slow || 18));
    const kD = 1 - Math.exp(-dt * (slow || 9));
    const g = cam.goal;
    cam.az += (g.az - cam.az) * kA;
    cam.polar += (g.polar - cam.polar) * kA;
    cam.dist += (g.dist - cam.dist) * kD;
    for (let i = 0; i < 3; i++) cam.target[i] += (g.target[i] - cam.target[i]) * kD;
    // 看大图时，正中那张照片的位置是相对镜头方向算的：镜头转向期间跟着重算
    if (mode === 'photo' && time < camEaseUntil + 0.6) applyModeCamera();
    // 看大图时翻到了宽窄不一样的另一张：镜头跟着挪一下，这一张也整个在画面里（人放大了多少保持不变）
    if (mode === 'photo') {
      const ar = cardArOf(flowIndex());
      if (ar !== camFitAr) {
        g.dist = clamp(g.dist + photoDist(ar) - photoDist(camFitAr), DMIN, DMAX);
        camFitAr = ar;
      }
    }

    // 自动环绕：只在圣诞树形态下；凑近时停下，拉远后恢复
    idle += dt;
    const gate = smoothstep(D0 * 0.7, D0 * 1.1, cam.dist);
    const want = mode === 'tree' && !reduced && !dragging && idle > 2.5 ? AUTO_SPEED * gate : 0;
    autoVel += (want - autoVel) * (1 - Math.exp(-dt * 1.5));
    if (!dragging) {
      g.az += (autoVel + flick) * dt;
      flick *= Math.exp(-dt * 3.2);
    }
  }

  // ---------- 交互 ----------
  const pointers = new Map();
  let moved = 0;
  let lastX = 0;
  let lastY = 0;
  let lastT = 0;
  let pinchD = 0;
  let pinchMid = [0, 0];
  const dragK = () => (2.4 / W) * clamp(cam.dist / D0, 0.3, 1); // 拖过整个画面宽度约转 137°，放大后拖动更精细
  const tiltK = () => (1.5 / H) * clamp(cam.dist / D0, 0.3, 1);
  const flowK = () => 1 / (0.3 * Math.min(W, 1100)); // 照片展示：拖过画面宽度的三成（最多 330 像素）翻一张

  function setHover(i) {
    if (i === hoverIndex) return;
    hoverIndex = i;
    fx.classList.toggle('hover', i >= 0);
  }

  fx.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      fx.setPointerCapture(e.pointerId);
    } catch (err) {
      /* ignore */
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    interact();
    if (pointers.size === 1) {
      dragging = true;
      moved = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      flick = 0;
      velAz = 0;
      lastT = performance.now();
      dragFrom = Math.round(flowPos);
      flowVel = 0;
      fx.classList.add('dragging');
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinchD = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      pinchMid = [(pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2];
    }
  });

  fx.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      // 鼠标悬停：照片展示、看大图时指到能点的照片上，指针变成可点击的样子（圣诞树下没有可点的东西）
      let hover = -1;
      if (e.pointerType === 'mouse') {
        if (mode === 'tornado') hover = flow.hitTest(e.clientX, e.clientY) ? 1 : -1;
        else if (mode === 'photo') {
          const hit = flow.hitTest(e.clientX, e.clientY);
          hover = hit && Math.abs(hit.slot) >= 0.5 ? 1 : -1;
        }
      }
      setHover(hover);
      return;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 1) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 4) {
        idle = 0;
        if (mode !== 'tree') {
          if (photoCount() > 1) {
            // 照片跟着手指走：往左拖 = 看下一张（只有一张照片时展示带不动）
            const before = flowPos;
            flowPos -= dx * flowK();
            const now = performance.now();
            const dt = Math.max(8, now - lastT) / 1000;
            lastT = now;
            flowVel = 0.75 * flowVel + 0.25 * ((flowPos - before) / dt);
          }
        } else if (spaceHeld) {
          panBy(dx, dy); // 按住空格：移动画面
        } else {
          cam.goal.az -= dx * dragK();
          cam.goal.polar = clamp(cam.goal.polar - dy * tiltK(), POLAR_MIN, POLAR_MAX);
          const now = performance.now();
          const dt = Math.max(8, now - lastT) / 1000;
          lastT = now;
          velAz = 0.75 * velAz + 0.25 * (-dx * dragK() / dt);
        }
      }
    } else if (pointers.size >= 2 && mode === 'tree') {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        const mid = [(pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2];
        if (pinchD > 0) zoomAt(mid[0], mid[1], pinchD / d);
      cam.goal.az -= (mid[0] - pinchMid[0]) * dragK();
      cam.goal.polar = clamp(cam.goal.polar - (mid[1] - pinchMid[1]) * tiltK(), POLAR_MIN, POLAR_MAX);
      pinchD = d;
      pinchMid = mid;
    }
  });

  function release(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      const wasDragging = moved > 4;
      dragging = false;
      fx.classList.remove('dragging');
      if (mode !== 'tree') {
        velAz = 0;
        releaseFlow(e);
        return;
      }
      if (performance.now() - lastT < 90) flick = clamp(velAz, -2.2, 2.2); // 甩动惯性
      velAz = 0;
      if (e.type === 'pointerup' && !wasDragging) onTap(e.clientX, e.clientY);
    } else if (pointers.size === 1) {
      const r = pointers.values().next().value;
      lastX = r.x;
      lastY = r.y;
      lastT = performance.now();
      pinchD = 0;
      velAz = 0;
    }
  }
  fx.addEventListener('pointerup', release);
  fx.addEventListener('pointercancel', release);

  fx.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (mode !== 'tree') {
        // 滚一下翻一张。滚轮和触控板给出的量差别很大，先攒够一定的量再翻；往左滑、往下滚都是下一张
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1;
        const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? -e.deltaX : e.deltaY) * unit;
        if (Math.sign(d) !== Math.sign(wheelAcc)) wheelAcc = 0;
        wheelAcc += d;
        clearTimeout(wheelTimer);
        wheelTimer = setTimeout(() => {
          wheelAcc = 0;
        }, 260);
        if (Math.abs(wheelAcc) >= 60) {
          stepFlow(wheelAcc > 0 ? 1 : -1);
          wheelAcc = 0;
        }
        return;
      }
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1;
      zoomAt(e.clientX, e.clientY, Math.exp(clamp(e.deltaY * unit, -150, 150) * 0.0024));
    },
    { passive: false },
  );

  // 按住空格：拖动从旋转变成移动画面，提示和鼠标指针跟着变（只在圣诞树形态下有用）
  const isSpace = (e) => e.key === ' ' || e.code === 'Space';
  function releaseSpace(e) {
    const wasHeld = spaceHeld;
    spaceHeld = false;
    fx.classList.remove('space');
    if (e) e.preventDefault();
    if (!wasHeld) return; // 本来就没按着空格（窗口失焦时也会走到这里）：提示不用动
    hintEl.textContent = hintNow();
    clearTimeout(interact.timer);
    interact.timer = setTimeout(() => hintEl.classList.add('hide'), 1200);
  }
  window.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      // 一层一层往回退：看大图 → 照片展示 → 圣诞树
      if (mode === 'photo') {
        setMode('tornado', true);
        return;
      }
      if (mode === 'tornado') {
        setMode('tree', true);
        return;
      }
      return;
    }
    if (mode !== 'tree') {
      if (e.key === 'ArrowRight') {
        stepFlow(1);
        e.preventDefault();
      } else if (e.key === 'ArrowLeft') {
        stepFlow(-1);
        e.preventDefault();
      }
      return;
    }
    if (!isSpace(e) || e.repeat) return;
    spaceHeld = true;
    fx.classList.add('space');
    hintEl.textContent = HINT_SPACE;
    hintEl.classList.remove('hide');
    clearTimeout(interact.timer);
    e.preventDefault(); // 空格不滚动页面，也不触发刚点过的按钮
  });
  window.addEventListener('keyup', (e) => {
    if (isSpace(e)) releaseSpace(e);
  });
  window.addEventListener('blur', () => releaseSpace()); // 按着空格时切走了窗口，就收不到松开事件

  flowBtn.addEventListener('click', () => setMode(mode === 'tree' ? 'tornado' : 'tree', true));

  // ---------- 手势控制 ----------
  let gestureCtl = null;
  $('camClose').addEventListener('click', () => {
    if (gestureCtl) gestureCtl.disable();
  });
  // 摄像头小窗下面一行字：现在认成什么手势，手放在边上时说明正在往哪边翻
  function gestureText(st) {
    if (st.starting) return st.status;
    if (!st.seen) return '把手举到摄像头前';
    const name = CT.gestureNames[st.gesture] || '';
    if (st.gesture !== CT.GESTURE_CONTROL[mode]) return name;
    const zone = gestureCtl ? gestureCtl.logic.state.zone : '';
    return zone === 'L' ? name + ' · 正在往左翻' : zone === 'R' ? name + ' · 正在往右翻' : name + ' · 放两边翻照片';
  }
  // 用不了手势控制的打开方式（软件自带的内置浏览器、直接双击打开的本地文件）不把按钮藏起来：点了就说明原因和做法
  gestureBtn.addEventListener('click', () => {
    const why = CT.gestureWhy();
    if (why) {
      toast(why, 10000);
      return;
    }
    if (!gestureCtl) {
      gestureCtl = CT.createGesture({
        getMode: () => mode,
        onMode: (m) => {
          if (m !== 'tree' && !photoCount()) {
            // 没有照片可展示：形态不变，手势那边也退回当前的形态
            toast('还没有照片可以展示：先点「更换照片」选择，或者把照片拖进来');
            gestureCtl.setMode(mode, true);
            return;
          }
          setMode(m, false);
        },
        onStep: (dir) => stepFlow(dir),
        onError: (msg) => toast(msg, 9000),
        onChange: (on) => {
          camBox.classList.toggle('hide', !on);
          gestureBtn.classList.toggle('on', on);
        },
        onStatus: (text, st) => {
          camLabel.textContent = text || gestureText(st);
        },
        onFrame: (st) => {
          const text = gestureText(st);
          if (camLabel.textContent !== text) camLabel.textContent = text;
        },
      });
    }
    if (gestureCtl.enabled) gestureCtl.disable();
    else {
      gestureCtl.enable();
      hintIntro = false; // 从这里起靠手势操作：之后形态一变，提示亮一会儿就收起（小窗里一直有图例）
      toast('握拳 = 圣诞树 · 张开手掌 = 照片展示 · 伸食指 = 放大看 · 手放在画面左边或右边，照片就不停地往那边翻', 7000);
    }
  });

  // ---------- 主循环 ----------
  let last = performance.now();
  let perfAcc = 0;
  let perfN = 0;
  let tuned = false;

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); // 切走再切回来时不要一下子跳太久
    last = now;
    time += dt;

    // 变身：粒子在树和光涡之间过渡；照片排布跟着淡入淡出
    const dm = dt / MORPH_TIME;
    morph += clamp(morphGoal - morph, -dm, dm);
    photoK += ((mode === 'photo' ? 1 : 0) - photoK) * (1 - Math.exp(-dt * 3));
    flowBoost *= Math.exp(-dt * 2.2);
    flowSpin += dt * 0.5 * (1 + flowBoost * 5); // 光涡转过的角度：切换照片时刮一阵风，转得快一些
    if (!dragging) flowPos += (flowTarget - flowPos) * (1 - Math.exp(-dt * 8));
    const n = photoCount();
    if (n && !dragging && Math.abs(flowTarget - flowPos) < 0.002) {
      // 停稳了就把位置收回到 0 到张数之间，免得越翻数字越大
      const k = Math.floor(flowTarget / n) * n;
      flowTarget -= k;
      flowPos -= k;
    }

    updateCamera(dt);
    updateView();
    // 镜头凑近、或者不在圣诞树形态时，标题淡出；从照片展示变回来时，等树基本成形、星星落到位了标题再出来
    headingEl.classList.toggle('hide', mode !== 'tree' || morph > 0.3 || cam.dist < D0 * 0.82);

    // 凑近 / 拉远时切换操作提示；凑近的那一刻把提示重新亮出来，告诉人按住空格可以移动画面
    const near = cam.goal.dist < D0 * NEAR_ZOOM;
    if (near !== zoomedIn) {
      zoomedIn = near;
      if (mode === 'tree' && !spaceHeld) {
        hintEl.textContent = near ? HINT_NEAR : HINT_FAR;
        if (near) showHint(HINT_NEAR);
      }
    }

    const centerDepth = view.depth(0, 0.5, 0);
    const distRef = D0 / 1.7;
    const appearIntro = fast ? 1 : smoothstep(0.2, 1.6, time);
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      g.distRef = g.name === 'stars' ? 1 : distRef;
      if (g.name === 'ground' || g.name === 'snow') g.alpha = appearIntro;
      else if (g.name === 'baseglow') g.alpha = appearIntro * (1 - smoothstep(0, 0.4, morph)); // 树脚的光晕跟着树一起收起来
      else if (g.billboard) {
        // 星星和它的光芒：照片展示形态下升到光涡上方悬着
        g.alpha = (fast ? 1 : smoothstep(2.3, 3.4, time)) * (1 - 0.85 * photoK);
        g.pivot = [0, mix(1.075 + Math.sin(time * 0.9) * 0.006, 1.24, morph), 0];
      } else if (g.name === 'tree') {
        g.alpha = 1 - 0.62 * photoK; // 看大图时光涡压暗，不抢照片
        g.morph = morph;
        g.sizeK = 1 + 0.35 * morph;
      } else g.alpha = 1;
    }

    renderer.render({
      time,
      reveal: fast ? 1 : smoothstep(0.25, 3.3, time),
      maxSize: Math.min(renderer.maxPointSize, 260 * dpr),
      centerDepth,
      view: { eye: view.eye, right: view.right, up: view.up, back: view.back, kx: view.kx, ky: view.ky, scale: view.S * dpr },
      spin: flowSpin,
      groups,
    });

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    snow.drawBack(ctx, dt);
    // 照片排布：树被吹散后淡入；变回圣诞树时一开始就收起来，这样照片不会和正在聚拢的树叠在一起
    if (cards && morph > 0.001 && n) {
      const idx = flowIndex();
      const text = idx + 1 + ' / ' + n;
      if (text !== counterText) {
        counterText = text;
        counterEl.textContent = text;
      }
      flow.drawLights(ctx, cards.records, view, { spin: flowSpin, index: idx, dim: (1 - 0.6 * photoK) * smoothstep(0.25, 0.6, morph), right: view.right, up: view.up, back: view.back });
      flow.draw(ctx, cards, view, {
        pos: flowPos,
        appear: mode === 'tree' ? smoothstep(0.55, 0.92, morph) : smoothstep(0.3, 0.8, morph),
        sideAlpha: 1 - 0.5 * photoK,
        glow: 1 - 0.6 * photoK,
        center: [FLOW_C[0] + view.back[0] * FLOW_Z, FLOW_C[1] + view.back[1] * FLOW_Z, FLOW_C[2] + view.back[2] * FLOW_Z],
        right: view.right,
        up: view.up,
        back: view.back,
      });
    }
    snow.drawFront(ctx, dt);
    if (gestureCtl) gestureCtl.drawPreview(camCtx, camView.width, camView.height);

    // 帧率偏低时降低渲染分辨率（只调一次）
    if (!tuned && time > 5) {
      perfAcc += dt;
      perfN++;
      if (perfN >= 90) {
        if (perfAcc / perfN > 0.03 && dpr > 1) {
          dprCap = 1;
          resize();
        }
        tuned = true;
      }
    }
    requestAnimationFrame(frame);
  }

  // ---------- 启动 ----------
  (async function init() {
    // 先看浏览器里有没有记住上次选择的照片
    let picked = [];
    try {
      picked = await Promise.race([CT.photos.loadPicked(), new Promise((r) => setTimeout(() => r([]), 1200))]);
    } catch (e) {
      picked = [];
    }
    if (picked.length) {
      usingPicked = true;
      picked = picked.slice(0, maxPhotos);
    }
    buildScene(picked.length ? picked : listPhotos);
    if (!picked.length && !listPhotos.length) {
      toast('还没有照片：点左上角「更换照片」选择，或者直接把照片拖进来', 9000);
    }
    // ?mode=tornado 或 ?mode=photo：一打开就是照片展示形态（分享某个形态的链接时用）
    const startMode = query.get('mode');
    if (startMode === 'tornado' || startMode === 'photo') {
      morph = 1;
      setMode(startMode, true);
    }
    requestAnimationFrame(frame);
  })();
})();
