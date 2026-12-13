/* tree.js —— 圣诞树的几何：塔形轮廓、粒子生成（树被风吹散后光涡的形状也在这里定义） */
(function () {
  'use strict';
  const CT = (window.CT = window.CT || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  // 可复现的伪随机数：每次打开，树的样子都一样
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 四层塔形：每层是从 (yTop, rTop) 张开到 (yBot, rBot) 的旋转面，下层顶部藏在上层里面
  const RSCALE = 0.82;
  const TIERS = [
    { yTop: 1.0, rTop: 0.0, yBot: 0.69, rBot: 0.175 },
    { yTop: 0.735, rTop: 0.075, yBot: 0.465, rBot: 0.3 },
    { yTop: 0.51, rTop: 0.13, yBot: 0.24, rBot: 0.415 },
    { yTop: 0.285, rTop: 0.19, yBot: 0.05, rBot: 0.535 },
  ];
  TIERS.forEach((t) => {
    t.rTop *= RSCALE;
    t.rBot *= RSCALE;
  });

  // 第 s∈[0,1] 个参数处（0 = 层顶，1 = 层底边缘）的半径与高度；边缘微微下垂
  function tierProfile(tier, s) {
    const rho = tier.rTop + (tier.rBot - tier.rTop) * Math.pow(s, 0.9);
    const d = smoothstep(0.72, 1, s);
    return { rho, y: tier.yTop - (tier.yTop - tier.yBot) * s - tier.rBot * 0.1 * d * d };
  }

  // 每层预采样成查表，并按侧面积做累积分布，之后可以在层面上按面积均匀取点
  const SEG = 256;
  TIERS.forEach((tier) => {
    tier.rho = new Float64Array(SEG + 1);
    tier.yy = new Float64Array(SEG + 1);
    tier.kk = new Float64Array(SEG + 1);
    tier.cdf = new Float64Array(SEG + 1);
    let acc = 0;
    for (let i = 0; i <= SEG; i++) {
      const p = tierProfile(tier, i / SEG);
      tier.rho[i] = p.rho;
      tier.yy[i] = p.y;
      tier.cdf[i] = acc;
      if (i < SEG) {
        const q = tierProfile(tier, (i + 1) / SEG);
        acc += 0.5 * (p.rho + q.rho) * Math.hypot(q.rho - p.rho, q.y - p.y);
      }
    }
    for (let i = 0; i <= SEG; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(SEG, i + 1);
      tier.kk[i] = clamp((tier.rho[a] - tier.rho[b]) / Math.max(1e-4, tier.yy[b] - tier.yy[a]), 0.2, 3);
    }
    tier.area = acc;
  });
  const TOTAL_AREA = TIERS.reduce((sum, t) => sum + t.area, 0);

  // 查表版的轮廓：结果写进 out（省略时用共享的临时对象，调用方用完即弃）
  const TP = { rho: 0, y: 0 };
  function tierPoint(tier, s, out) {
    const o = out || TP;
    const f = clamp(s, 0, 1) * SEG;
    const i = Math.floor(f);
    const j = i < SEG ? i + 1 : SEG;
    const t = f - i;
    o.rho = tier.rho[i] + (tier.rho[j] - tier.rho[i]) * t;
    o.y = tier.yy[i] + (tier.yy[j] - tier.yy[i]) * t;
    return o;
  }

  function sampleTier(tier, u) {
    const v = u * tier.area;
    let lo = 0;
    let hi = SEG;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (tier.cdf[mid] <= v) lo = mid;
      else hi = mid;
    }
    const span = tier.cdf[lo + 1] - tier.cdf[lo];
    return (lo + (span > 0 ? (v - tier.cdf[lo]) / span : 0)) / SEG;
  }

  // 半径随高度的变化率（正值）：决定表面的朝向
  function slopeAt(tier, s) {
    const f = clamp(s, 0, 1) * SEG;
    const i = Math.floor(f);
    const j = i < SEG ? i + 1 : SEG;
    return tier.kk[i] + (tier.kk[j] - tier.kk[i]) * (f - i);
  }

  // 整棵树在高度 y 处的外轮廓半径 rVis(y)：取所有层里最靠外的那个
  const RT_N = 512;
  const RT_Y0 = -0.14;
  const RT_Y1 = 1.02;
  const RT = new Float32Array(RT_N);
  TIERS.forEach((tier) => {
    for (let i = 0; i <= SEG * 2; i++) {
      const p = tierProfile(tier, i / (SEG * 2));
      const b = Math.floor(((p.y - RT_Y0) / (RT_Y1 - RT_Y0)) * (RT_N - 1));
      if (b >= 0 && b < RT_N && p.rho > RT[b]) RT[b] = p.rho;
    }
  });
  function rVis(y) {
    const fy = clamp(((y - RT_Y0) / (RT_Y1 - RT_Y0)) * (RT_N - 1), 0, RT_N - 1);
    const i = Math.floor(fy);
    const a = RT[i];
    const b = i + 1 < RT_N ? RT[i + 1] : a;
    return a + (b - a) * (fy - i);
  }
  CT.rVis = rVis;

  // 枝叶配色：暗处偏蓝绿，枝梢偏薄荷绿（蓝分量压低，叠亮后不会发青）
  const C0 = [0.02, 0.13, 0.11];
  const C1 = [0.03, 0.46, 0.21];
  const C2 = [0.38, 1.0, 0.52];
  function foliage(t) {
    const a = t < 0.5 ? C0 : C1;
    const b = t < 0.5 ? C1 : C2;
    const u = t < 0.5 ? t * 2 : (t - 0.5) * 2;
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  }

  // 风散：树被旋风吹散之后的样子——一片倾斜着慢转的光涡。着色器按这里的数字算每颗粒子在光涡上的位置，
  // flow.js 里的照片光点也用它们，几处的数字要一致
  const SW = {
    c: [0, 0.5, 0], // 中心
    rIn: 0.27, // 内圈半径：中间留空，放照片
    rOut: 1.05, // 外圈半径
    twist: TAU * 0.9, // 从内圈到外圈角度拧过去多少：树上的每一圈在光涡里变成一道螺旋
    tilt: (52 * Math.PI) / 180, // 盘面立起来多少度：0 是平躺着（侧面看只是一条线），90 度是正对镜头
    thick0: 0.02, // 内圈的厚度
    thick1: 0.11, // 外圈比内圈厚多少
  };
  CT.swirl = SW;

  // 半径的换算表：树上的颗粒越靠下越密（周长越长），光涡却是越靠外越宽。按两边的面积做个换算，
  // 让颗粒在光涡上疏密均匀（否则外圈会挤成一圈亮边）。只做单调的拉伸，连成线的粒子不会断
  const RH_N = 256;
  const RH = new Float32Array(RH_N + 1);
  (function () {
    const cumTree = new Float64Array(RH_N + 1);
    const cumDisc = new Float64Array(RH_N + 1);
    for (let i = 0; i < RH_N; i++) {
      const u = i / RH_N;
      const u2 = (i + 1) / RH_N;
      const at = (t) => Math.max(rVis(-0.1 + 1.1 * t), 0.02); // 树在高度 t 处每单位高度的颗粒数 ∝ 周长
      const r = (t) => SW.rIn + (SW.rOut - SW.rIn) * t; // 光涡上半径 t 处每单位半径的面积 ∝ 半径
      cumTree[i + 1] = cumTree[i] + ((at(u) + at(u2)) * 0.5) / RH_N;
      cumDisc[i + 1] = cumDisc[i] + ((r(u) + r(u2)) * 0.5) / RH_N;
    }
    let j = 0;
    for (let i = 0; i <= RH_N; i++) {
      const v = (cumTree[i] / cumTree[RH_N]) * cumDisc[RH_N];
      while (j < RH_N && cumDisc[j + 1] < v) j++;
      const span = cumDisc[j + 1] - cumDisc[j];
      RH[i] = (j + (span > 0 ? (v - cumDisc[j]) / span : 0)) / RH_N;
    }
  })();
  // 树上的高度（0 = 树底，1 = 树尖）→ 光涡上离中心多远（0 = 中心，1 = 外圈）
  function swirlRadial(h) {
    const f = clamp(1 - h, 0, 1) * RH_N;
    const i = Math.floor(f);
    return RH[i] + (RH[Math.min(RH_N, i + 1)] - RH[i]) * (f - i);
  }

  /**
   * 生成全部粒子。
   * opts.quality  粒子数量比例（手机上可以调低）
   * 返回 { data, groups }，data 每个粒子 16 个 float，groups 是按绘制方式分的段
   */
  CT.buildParticles = function (opts) {
    opts = opts || {};
    const q = opts.quality == null ? 1 : opts.quality;
    const rnd = mulberry32(opts.seed || 20261225);
    const gauss = () => rnd() + rnd() + rnd() - 1.5;
    const STRIDE = 16; // 每个粒子的浮点数
    // 预分配一块 Float32Array 直接按下标写，比往数组里 push 快好几倍
    let cap = 100000 * STRIDE;
    let data = new Float32Array(cap);
    let n = 0;
    const groups = [];
    let start = 0;
    const CY4 = [0, 0, 0, 0]; // 共用的一组光涡位置参数（一颗灯泡的灯芯和光晕要用同一组）

    // 每颗粒子在光涡上的位置参数，写进它最后四个数：角度、离中心多远（0 = 中心，1 = 外圈）、离盘面多远、变身时的先后顺序。
    // 角度沿用颗粒在树上的方位角，再加上随半径的扭转：树上同一高度的点落到光涡的同一圈上，
    // 所以灯带这种连成线的粒子在光涡上还连着，只是被拧成了螺旋。kind 决定这一类粒子被风吹散多少
    function swirl(x, y, z, kind, out) {
      const h = clamp((y + 0.1) / 1.1, 0, 1); // 0 = 树底，1 = 树尖
      const rho = swirlRadial(1 - h); // 树尖落到中心，树底铺到外圈
      let th = Math.atan2(z, x) + SW.twist * rho;
      let spread = 0.012 + 0.03 * rho;
      let thick = 0.5;
      if (kind === 'leaf') {
        th += gauss() * (0.24 + 0.5 * rho);
        spread += 0.03 + 0.1 * rho;
        thick = 1 + rnd() * 1.5;
        if (rnd() < 0.1) {
          spread += 0.2; // 少数颗粒被甩到外围，像卷在风里的碎屑
          thick = 3;
        }
      } else if (kind === 'fill') {
        th += gauss() * (0.5 + 0.6 * rho);
        spread += 0.12;
        thick = 2.4;
      } else if (kind === 'ball') {
        th += gauss() * 0.3;
        spread += 0.1;
        thick = 2.2;
      } else if (kind === 'trunk') {
        th += gauss() * 0.6;
        spread += 0.15;
        thick = 2;
      } else {
        th += gauss() * 0.035; // 灯线、灯泡：基本上还连成线
      }
      out[0] = th;
      out[1] = rho + gauss() * spread;
      out[2] = (rnd() * 2 - 1) * thick;
      out[3] = clamp(rnd() * 0.7 + h * 0.3, 0, 1); // 风从树脚往上扫：越靠下越先动身
    }

    // cycl 是已经算好的光涡位置参数；kind 是“这是哪一类粒子”，给了就现算
    function put(x, y, z, r, g, b, size, tw, phase, s0, s1, s2, cycl, kind) {
      if (n + STRIDE > cap) {
        const bigger = new Float32Array(cap * 2);
        bigger.set(data);
        data = bigger;
        cap *= 2;
      }
      data[n] = x;
      data[n + 1] = y;
      data[n + 2] = z;
      data[n + 3] = r;
      data[n + 4] = g;
      data[n + 5] = b;
      data[n + 6] = size;
      data[n + 7] = tw;
      data[n + 8] = phase;
      // 中间三个是“参数”：树的入场起点；雪花的相位和速度
      data[n + 9] = s0 === undefined ? gauss() * 1.5 : s0;
      data[n + 10] = s1 === undefined ? gauss() * 1.5 : s1;
      data[n + 11] = s2 === undefined ? gauss() * 1.5 : s2;
      const c = cycl || (kind ? swirl(x, y, z, kind, CY4) : null);
      if (c) {
        data[n + 12] = c[0];
        data[n + 13] = c[1];
        data[n + 14] = c[2];
        data[n + 15] = c[3];
      } else {
        data[n + 12] = 0;
        data[n + 13] = 0;
        data[n + 14] = 0;
        data[n + 15] = 0;
      }
      n += STRIDE;
    }
    function begin() {
      start = n / STRIDE;
    }
    function end(extra) {
      groups.push(Object.assign({ start, count: n / STRIDE - start }, extra));
    }

    // 给枝叶打光用的小格子：灯泡、装饰球的位置登记进去，之后每个枝叶颗粒只查它周围的格子
    const CELL = 0.24;
    const grid = new Map();
    const keyOf = (ix, iy, iz) => (ix + 16) * 1024 + (iy + 16) * 32 + (iz + 16);
    function addLight(x, y, z, r, g, b, k, reach) {
      const key = keyOf(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL));
      let cell = grid.get(key);
      if (!cell) grid.set(key, (cell = []));
      cell.push({ x, y, z, r, g, b, k, rr: reach * reach });
    }
    // 附近所有的灯照到 (x, y, z) 这一点上的光，累加进 out[0..2]
    function lightAt(x, y, z, out) {
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
      const cx = Math.floor(x / CELL);
      const cy = Math.floor(y / CELL);
      const cz = Math.floor(z / CELL);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            const cell = grid.get(keyOf(cx + dx, cy + dy, cz + dz));
            if (!cell) continue;
            for (let i = 0; i < cell.length; i++) {
              const L = cell[i];
              const ddx = x - L.x;
              const ddy = y - L.y;
              const ddz = z - L.z;
              const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
              if (d2 >= L.rr) continue;
              const t = 1 - d2 / L.rr;
              const k = L.k * t * t;
              out[0] += L.r * k;
              out[1] += L.g * k;
              out[2] += L.b * k;
            }
          }
        }
      }
    }

    // ---- 星空（不随树转动，只在很远的地方微微视差）----
    begin();
    const nStars = Math.round(700 * q);
    for (let i = 0; i < nStars; i++) {
      const yd = 0.03 + rnd() * 0.95;
      const ph = rnd() * TAU;
      const rr = 11 + rnd() * 3;
      const rh = Math.sqrt(1 - yd * yd);
      const I = 0.22 + Math.pow(rnd(), 2) * 0.6;
      put(rr * rh * Math.cos(ph), rr * yd, rr * rh * Math.sin(ph), 0.78 * I, 0.86 * I, I, 0.012 + Math.pow(rnd(), 2) * 0.03, 0.45 + rnd() * 0.4, rnd() * TAU);
    }
    end({ name: 'stars', reveal: false, depthK: 0 });

    // ---- 雪地：一片发亮的雪粒 + 零星的闪光 + 树底的薄雾和灯光 ----
    begin();
    const nGround = Math.round(16000 * q);
    for (let i = 0; i < nGround; i++) {
      const th = rnd() * TAU;
      const rr = 1.7 * Math.sqrt(rnd());
      const I = (0.05 + rnd() * 0.085) * (1 - rr / 2.0);
      put(rr * Math.cos(th), -0.095 + gauss() * 0.004, rr * Math.sin(th), 0.62 * I, 0.78 * I, I, 0.004 + rnd() * 0.0035, 0.15, rnd() * TAU);
    }
    const nSpark = Math.round(520 * q);
    for (let i = 0; i < nSpark; i++) {
      const th = rnd() * TAU;
      const rr = 1.6 * Math.sqrt(rnd());
      const I = 0.45 + rnd() * 0.35;
      put(rr * Math.cos(th), -0.09, rr * Math.sin(th), 0.85 * I, 0.93 * I, I, 0.009 + rnd() * 0.008, 0.85, rnd() * TAU);
    }
    end({ name: 'ground', reveal: false, depthK: 0 });

    // ---- 树脚的光晕：薄雾 + 青绿色的一圈 + 中间一点暖光（树被吹散时跟着收起来，单独成一组）----
    begin();
    put(0, 0.0, 0, 0.014, 0.03, 0.034, 0.5, 0, 0);
    put(0, -0.01, 0, 0.010, 0.021, 0.024, 0.78, 0, 0);
    put(0, 0.02, 0, 0.03, 0.056, 0.06, 0.24, 0, 0);
    put(0, -0.085, 0, 0.05, 0.105, 0.09, 0.34, 0.1, 0); // 树底一圈青绿色的光
    put(0, -0.085, 0, 0.12, 0.09, 0.05, 0.15, 0.14, 0); // 正中间一点暖光，像灯带照在雪地上
    end({ name: 'baseglow', reveal: false, depthK: 0 });

    // ---- 飘雪 + 光尘：树前树后一片立体空间里，下落（上升）动画在着色器里算 ----
    begin();
    const nSnow = Math.round(1700 * q);
    for (let i = 0; i < nSnow; i++) {
      const th = rnd() * TAU;
      const rr = 1.55 * Math.sqrt(rnd());
      const I = 0.3 + rnd() * 0.5;
      put(rr * Math.cos(th), 0.5, rr * Math.sin(th), 0.85 * I, 0.92 * I, I, 0.0045 + rnd() * 0.0065, 0.2 + rnd() * 0.3, rnd() * TAU, rnd(), 0.05 + rnd() * 0.08, 0);
    }
    // 光尘：从树脚慢慢往上升的金色小点。和飘雪用同一套动画，只是速度是负的（往上走）
    const nMote = Math.round(420 * q);
    for (let i = 0; i < nMote; i++) {
      const th = rnd() * TAU;
      const rr = 0.3 + 0.75 * Math.sqrt(rnd());
      const I = 0.3 + rnd() * 0.45;
      put(rr * Math.cos(th), 0.5, rr * Math.sin(th), 1.0 * I, (0.78 + rnd() * 0.14) * I, (0.42 + rnd() * 0.2) * I, 0.004 + rnd() * 0.005, 0.5 + rnd() * 0.4, rnd() * TAU, rnd(), -(0.025 + rnd() * 0.04), 0);
    }
    end({ name: 'snow', reveal: false, depthK: 0, snow: true });

    // ---- 树体 ----
    begin();

    // 灯带：每层绕着枝叶盘旋。先只定位（灯泡要给周围的枝叶打光），粒子等枝叶生成完再写
    const TURNS = [1.3, 1.75, 2.15, 2.5];
    const BULB = [
      [1.0, 0.93, 0.78], // 暖白
      [1.0, 0.74, 0.36], // 金
      [1.0, 0.36, 0.34], // 红
      [0.52, 0.8, 1.0], // 冰蓝
      [1.0, 0.58, 0.76], // 粉
    ];
    const wire = [];
    const bulbs = [];
    TIERS.forEach((tier, ti) => {
      const sc = 0.5 + tier.rBot;
      const turns = TURNS[ti];
      const s0 = 0.12;
      const p = { rho: 0, y: 0 };
      const pa = { rho: 0, y: 0 };
      const pb = { rho: 0, y: 0 };
      let s = s0;
      let idx = 0;
      while (s < 1) {
        tierPoint(tier, s, p);
        const k = slopeAt(tier, s);
        const inv = 1 / Math.sqrt(1 + k * k);
        const e = 0.004;
        tierPoint(tier, Math.max(0, s - e), pa);
        tierPoint(tier, Math.min(1, s + e), pb);
        // 沿灯带走一小段弧长对应的参数步长
        const speed = Math.hypot((pb.rho - pa.rho) / (2 * e), (pb.y - pa.y) / (2 * e), (p.rho * TAU * turns) / (1 - s0)) + 0.02;
        const ds = Math.min(0.02, 0.0045 / speed);
        const th = 0.6 + ti * 1.3 + (TAU * turns * (s - s0)) / (1 - s0);
        const off = (0.012 + 0.05 * s * s) * sc * 0.5 + 0.006;
        const R = p.rho + off * inv;
        const y = p.y + off * k * inv;
        const ct = Math.cos(th);
        const st = Math.sin(th);
        wire.push([R * ct, y, R * st]);
        if (idx % 6 === 0) {
          const c = BULB[(idx / 6 + ti) % BULB.length];
          const I = 0.85 + rnd() * 0.25;
          bulbs.push([R * ct, y, R * st, c[0] * I, c[1] * I, c[2] * I, idx * 0.45]);
        }
        s += ds;
        idx++;
      }
    });
    bulbs.forEach((b) => addLight(b[0], b[1], b[2], b[3], b[4], b[5], 0.05, 0.12));

    // 装饰球：各种颜色的小球挂在枝叶上。同样先定位
    const ORN = [[1.0, 0.35, 0.43], [1.0, 0.78, 0.29], [0.36, 0.71, 1.0], [0.79, 0.55, 1.0], [1.0, 0.6, 0.84], [1.0, 0.95, 0.84]];
    const orn = [];
    const N_ORN = 64;
    for (let placed = 0; placed < N_ORN; placed++) {
      const tier = TIERS[Math.floor(rnd() * TIERS.length)];
      const s = 0.4 + 0.6 * (1 - Math.sqrt(rnd()));
      const p = tierPoint(tier, s);
      const th = rnd() * TAU;
      const k = slopeAt(tier, s);
      const inv = 1 / Math.sqrt(1 + k * k);
      const off = (0.012 + 0.05 * s * s) * (0.5 + tier.rBot) * 0.5 + 0.012;
      const R = p.rho + off * inv;
      const x = R * Math.cos(th);
      const z = R * Math.sin(th);
      const y = p.y + off * k * inv;
      const c = ORN[placed % ORN.length];
      const I = 0.85 + rnd() * 0.2;
      orn.push([x, y, z, c[0] * I, c[1] * I, c[2] * I]);
      addLight(x, y, z, c[0] * I, c[1] * I, c[2] * I, 0.25, 0.16);
    }

    // 枝叶外壳：颜色由枝梢的明暗决定，再加上附近灯泡、装饰球照上来的光；少数是闪亮的冰晶
    const nShell = Math.round(46000 * q);
    const nInner = Math.round(15000 * q);
    const NB = [5, 7, 9, 11]; // 每层的枝条数
    const LIT = [0, 0, 0];
    TIERS.forEach((tier, ti) => {
      const sc = 0.5 + tier.rBot;
      const nB = NB[ti];
      const share = tier.area / TOTAL_AREA;
      const ns = Math.round(nShell * share);
      for (let i = 0; i < ns; i++) {
        const s = sampleTier(tier, rnd());
        const p = tierPoint(tier, s);
        const th = rnd() * TAU;
        const ct = Math.cos(th);
        const st = Math.sin(th);
        const k = slopeAt(tier, s);
        const inv = 1 / Math.sqrt(1 + k * k);
        // 枝条的起伏：越靠层底边缘越明显
        const ridge = ((0.5 + 0.5 * Math.cos(th * nB + 1.1 * s * 3 + 0.7 * ti)) * 0.6 + (0.5 + 0.5 * Math.cos(th * (nB * 2 + 1) - s * 5 + 1.4 * ti)) * 0.3) * s * s * 0.02 * sc;
        const fluff = (0.012 + 0.05 * s * s) * sc;
        const out = Math.pow(rnd(), 1.6) * fluff;
        const off = out + ridge - rnd() * 0.025 * sc;
        const j = (0.0035 + 0.011 * s) * sc;
        const R = p.rho + off * inv;
        const tip = clamp(s * 0.8 + (out / fluff) * 0.3 + (rnd() - 0.5) * 0.35, 0, 1);
        const c = foliage(tip);
        const I = (0.11 + 0.31 * tip * tip) * (0.78 + 0.44 * rnd());
        const px = R * ct + gauss() * j;
        const py = p.y + off * k * inv + gauss() * j * 0.7;
        const pz = R * st + gauss() * j;
        lightAt(px, py, pz, LIT);
        // 被灯照到的枝叶主要是变亮（还是自己的绿色），再沾一点灯的颜色
        const lit = 1 + 0.9 * ((LIT[0] + LIT[1] + LIT[2]) / 3);
        let cr = c[0] * I * lit + LIT[0] * 0.25;
        let cg = c[1] * I * lit + LIT[1] * 0.25;
        let cb = c[2] * I * lit + LIT[2] * 0.25;
        let size = 0.0042 + rnd() * 0.0042 + tip * 0.0022;
        let tw = 0.12 + rnd() * 0.28;
        if (rnd() < 0.025) {
          // 冰晶：亮、偏白、闪得厉害
          cr = cr * 0.3 + 0.5;
          cg = cg * 0.3 + 0.62;
          cb = cb * 0.3 + 0.5;
          tw = 0.5 + rnd() * 0.35;
          size *= 1.15;
        }
        put(px, py, pz, cr, cg, cb, size, tw, rnd() * TAU, undefined, undefined, undefined, null, 'leaf');
      }
      const ni = Math.round(nInner * share);
      for (let i = 0; i < ni; i++) {
        const s = sampleTier(tier, rnd());
        const p = tierPoint(tier, s);
        const th = rnd() * TAU;
        const rr = p.rho * Math.sqrt(rnd()) * 0.97;
        const c = foliage(0.2 + rnd() * 0.35);
        const I = 0.045 + rnd() * 0.05;
        put(rr * Math.cos(th), p.y + gauss() * 0.01, rr * Math.sin(th), c[0] * I, c[1] * I, c[2] * I, 0.0035 + rnd() * 0.0035, 0.1, rnd() * TAU, undefined, undefined, undefined, null, 'fill');
      }
    });

    // 灯线和灯泡：灯芯外面包一圈光晕，一亮一暗是同步的
    wire.forEach((w) => put(w[0], w[1], w[2], 0.06, 0.05, 0.035, 0.0042, 0, 0, undefined, undefined, undefined, null, 'line'));
    bulbs.forEach((b) => {
      put(b[0], b[1], b[2], b[3], b[4], b[5], 0.012 + rnd() * 0.0025, 0.7, b[6], undefined, undefined, undefined, null, 'line'); // 灯芯
      put(b[0], b[1], b[2], b[3] * 0.2, b[4] * 0.2, b[5] * 0.07, 0.036, 0.7, b[6], undefined, undefined, undefined, CY4); // 光晕
    });

    // 装饰球：亮实的球心 + 一圈柔光
    orn.forEach((o) => {
      put(o[0], o[1], o[2], o[3], o[4], o[5], 0.028, 0.1, rnd() * TAU, undefined, undefined, undefined, null, 'ball'); // 球心
      put(o[0], o[1], o[2], o[3] * 0.34, o[4] * 0.34, o[5] * 0.34, 0.064, 0.1, rnd() * TAU, undefined, undefined, undefined, CY4); // 光晕
    });

    // 树干
    const nTrunk = Math.round(900 * q);
    for (let i = 0; i < nTrunk; i++) {
      const th = rnd() * TAU;
      const rr = 0.03 * (0.75 + rnd() * 0.25);
      const I = 0.06 + rnd() * 0.08;
      put(rr * Math.cos(th), -0.1 + rnd() * 0.17, rr * Math.sin(th), 0.62 * I, 0.38 * I, 0.2 * I, 0.005 + rnd() * 0.004, 0.08, rnd() * TAU, undefined, undefined, undefined, null, 'trunk');
    }
    end({ name: 'tree', reveal: true, depthK: 0.35 });

    // ---- 树顶星星：始终正对镜头（billboard），坐标是镜头坐标系下的偏移 ----
    begin();
    const Ro = 0.062;
    const Ri = 0.027;
    const starPut = (x, y, I, size) => put(x, y, gauss() * 0.004, I, 0.92 * I, 0.64 * I, size, 0.18, rnd() * TAU);
    for (let i = 0; i < 5; i++) {
      const a0 = Math.PI / 2 + (i * TAU) / 5;
      const a1 = a0 + TAU / 10;
      const a2 = a0 + TAU / 5;
      const tipP = [Ro * Math.cos(a0), Ro * Math.sin(a0)];
      const innP = [Ri * Math.cos(a1), Ri * Math.sin(a1)];
      const nxtP = [Ro * Math.cos(a2), Ro * Math.sin(a2)];
      for (let k = 0; k < 240; k++) {
        const t = rnd();
        starPut(tipP[0] + (innP[0] - tipP[0]) * t + gauss() * 0.0016, tipP[1] + (innP[1] - tipP[1]) * t + gauss() * 0.0016, 0.42 + 0.5 * (1 - t) + rnd() * 0.2, 0.0032 + rnd() * 0.0022);
        const t2 = rnd();
        starPut(innP[0] + (nxtP[0] - innP[0]) * t2 + gauss() * 0.0016, innP[1] + (nxtP[1] - innP[1]) * t2 + gauss() * 0.0016, 0.42 + 0.5 * t2 + rnd() * 0.2, 0.0032 + rnd() * 0.0022);
      }
    }
    for (let i = 0; i < 800; i++) {
      // 以中心为扇心，把星星拆成 10 个三角形（尖角、内凹交替）均匀填点
      const seg = Math.floor(rnd() * 10);
      const a = Math.PI / 2 + (seg * TAU) / 10;
      const b = a + TAU / 10;
      const ra = seg % 2 === 0 ? Ro : Ri;
      const rb = seg % 2 === 0 ? Ri : Ro;
      let u = rnd();
      let v = rnd();
      if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
      }
      starPut(u * ra * Math.cos(a) + v * rb * Math.cos(b), u * ra * Math.sin(a) + v * rb * Math.sin(b), 0.2 + 0.3 * (u + v) + rnd() * 0.12, 0.0034 + rnd() * 0.002);
    }
    // 中心光晕
    [[0.04, 1.0], [0.09, 0.45], [0.18, 0.16], [0.34, 0.05], [0.6, 0.018]].forEach((gl, i) => put(0, 0, 0, gl[1], 0.95 * gl[1], 0.8 * gl[1], gl[0], i === 0 ? 0.2 : 0.12, i));
    end({ name: 'star', reveal: false, depthK: 0, billboard: true, pulse: 0.1 });

    // 光芒：四长四短，单独一组，慢慢地转
    begin();
    const D7 = Math.SQRT1_2;
    const SPIKE = [[0, 1, 0.24], [0, -1, 0.12], [1, 0, 0.26], [-1, 0, 0.26], [D7, D7, 0.12], [-D7, D7, 0.12], [D7, -D7, 0.12], [-D7, -D7, 0.12]];
    SPIKE.forEach((sp, si) => {
      const cnt = si < 4 ? 260 : 150;
      for (let i = 0; i < cnt; i++) {
        const t = Math.pow(rnd(), 1.8);
        const along = 0.012 + t * sp[2];
        const lat = gauss() * (0.0012 + 0.0034 * t);
        starPut(sp[0] * along - sp[1] * lat, sp[1] * along + sp[0] * lat, (si < 4 ? 0.5 : 0.34) * Math.pow(1 - t, 1.6) + 0.03, 0.0034 + rnd() * 0.0022);
      }
    });
    end({ name: 'starray', reveal: false, depthK: 0, billboard: true, spin: 0.1 });

    return { data: data.subarray(0, n), groups };
  };
})();
