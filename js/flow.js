/* flow.js —— 照片展示（圣诞树被旋风吹散之后）
 *
 * 两部分：
 *   · 光涡里的照片光点：每张照片一颗，颜色取自照片，跟着粒子一起转
 *   · 照片排布：中间是正对着的那张（详情），前后几张在两侧高低错落地排开，越远越小越淡
 * 位置都是相对镜头算的（正右、正上、正对镜头三个方向），所以不管镜头在哪个方位，照片总是正对着人 */
(function () {
  'use strict';
  const CT = (window.CT = window.CT || {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const fract = (v) => v - Math.floor(v);
  const STEP = 0.4; // 相邻两张照片隔多远（世界单位）
  const CARD_H = 0.54; // 正中那张的高度
  const WAVE = 0.12; // 两侧的照片沿着一条起伏的线排开，高低差多少
  const SLOTS = 4; // 正中两侧各放几张
  const GA = Math.PI * (3 - Math.sqrt(5));

  // 每张照片固定的一点点高低、歪斜、大小的差别。离开正中以后才慢慢显现出来，所以翻页时不会跳
  const JIT = [];
  function jitter(i) {
    let j = JIT[i];
    if (!j) {
      const a = fract(Math.sin(i * 12.9898 + 78.233) * 43758.5453);
      const b = fract(Math.sin(i * 39.346 + 11.135) * 24634.6345);
      const c = fract(Math.sin(i * 73.156 + 53.721) * 56445.3453);
      j = JIT[i] = { y: (a - 0.5) * 0.1, roll: (b - 0.5) * 0.22, s: (c - 0.5) * 0.14 };
    }
    return j;
  }

  // 离正中第 d 张（可以是小数）的位置：横向偏移、高低、往后退多少、转多少角度、歪多少、缩放、不透明度。
  // 高低是一条正弦起伏线（三张一个来回），照片是沿着它滑过去的
  CT.flowSlot = function (d, jit) {
    const a = Math.abs(d);
    const s = d < 0 ? -1 : 1;
    const w = smoothstep(0.25, 0.9, a);
    return {
      x: s * STEP * a,
      y: WAVE * Math.sin((d * Math.PI * 2) / 3) + jit.y * w,
      z: -0.1 * Math.min(a, 2.2),
      yaw: -s * 0.9 * smoothstep(0.12, 1.25, a),
      roll: jit.roll * w,
      scale: (1 / (1 + 0.45 * a)) * (1 + jit.s * w),
      alpha: (1 - smoothstep(1.8, 3.6, a)) * (1 - 0.18 * Math.min(a, 1)),
    };
  };

  // 照片带首尾是循环的，照片不到 9 张时同一张会出现在带上的好几处。离正中最近的那一处照常显示，其余的按
  // “比最近的那一处远多少”淡掉（远出一张的距离就完全看不见）；两头一样远时各显示一半，所以翻页时是连续的。
  // 9 张及以上时可见范围内没有重复，这个值恒为 1
  function copyWeight(d, n) {
    const a = Math.abs(d);
    const w = Math.abs(d - n * Math.round(d / n)); // 同一张照片离正中最近的那一处有多远
    const b = w < a - 1e-9 ? w : n - a; // 离这一处最近的另一处有多远
    return clamp((b - a + 1) / 2, 0, 1);
  }

  // 一团柔光：垫在正中那张照片后面，让它从风里浮出来
  const GLOW = (function () {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,236,200,0.5)');
    g.addColorStop(0.45, 'rgba(255,226,180,0.2)');
    g.addColorStop(1, 'rgba(255,220,170,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
    return cv;
  })();

  CT.createFlow = function () {
    const q = new Float64Array(8);
    const hits = []; // 这一帧画过的照片，命中测试用（后画的在前面的下标更大）
    const ORDER = [];
    for (let k = SLOTS; k >= 1; k--) ORDER.push(-k, k); // 由远到近，最后画正中那张
    ORDER.push(0);

    // st: { spin, index, dim, right, up, back }。spin 是光涡累计转过的角度；index 是当前这张的编号，它的光点更亮。
    // 光点在光涡的盘面上各走各的圈；盘面的方向和着色器里算的一样（近的一边低、远的一边高）
    function drawLights(ctx, recs, view, st) {
      if (!recs.length) return;
      const sw = CT.swirl;
      const S = view.S * view.dpr;
      const ct = Math.cos(sw.tilt);
      const sn = Math.sin(sw.tilt);
      const R = st.right;
      const U = st.up;
      const B = st.back;
      const c = sw.c;
      const depth0 = view.depth(c[0], c[1], c[2]);
      ctx.globalCompositeOperation = 'lighter';
      for (let j = 0; j < recs.length; j++) {
        const rec = recs[j];
        if (!rec.ball || !rec.halo) continue;
        const k = (j + 0.5) / recs.length;
        const r = 0.5 + 0.42 * fract(j * 0.618); // 半径按黄金比错开，不会挤成一圈
        const ang = j * GA + st.spin * (0.75 + 0.5 * k);
        const u = Math.cos(ang) * r;
        const v = Math.sin(ang) * r;
        const h = (fract(j * 0.383) - 0.5) * 0.24;
        const x = c[0] + R[0] * u + (U[0] * sn + B[0] * ct) * v + (B[0] * sn - U[0] * ct) * h;
        const y = c[1] + R[1] * u + (U[1] * sn + B[1] * ct) * v + (B[1] * sn - U[1] * ct) * h;
        const z = c[2] + R[2] * u + (U[2] * sn + B[2] * ct) * v + (B[2] * sn - U[2] * ct) * h;
        const depth = view.project(x, y, z, q, 0);
        if (depth < 0.06) continue;
        const cur = j === st.index ? 1 : 0;
        const rr = clamp((0.016 * S) / depth, 3, 30) * (1 + 0.5 * cur);
        const behind = depth > depth0 ? 0.34 : 1; // 转到后面的光点被颗粒挡着，暗一些
        const a = st.dim * behind * (0.5 + 0.38 * cur);
        const hr = rr * 2.2;
        ctx.globalAlpha = a * 0.4;
        ctx.drawImage(rec.halo, q[0] - hr, q[1] - hr, hr * 2, hr * 2);
        ctx.globalAlpha = a;
        ctx.drawImage(rec.ball, q[0] - rr, q[1] - rr, rr * 2, rr * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // st: { pos, appear, sideAlpha, glow, center, right, up, back }。pos 是照片排布的位置，整数 = 某一张正好在正中
    function draw(ctx, cards, view, st) {
      hits.length = 0;
      if (!cards || st.appear <= 0.002) return;
      const recs = cards.records;
      const n = recs.length;
      if (!n) return;
      const base = Math.floor(st.pos + 0.5);
      const off = st.pos - base; // 正在两张之间移动时的偏移（−0.5 到 0.5）
      const grow = 0.82 + 0.18 * st.appear; // 刚出现时从八成大长到正常大小
      const glowK = st.glow == null ? 1 : st.glow;
      for (let i = 0; i < ORDER.length; i++) {
        const s = ORDER[i];
        const d = s - off; // 这一张离正中多远
        if (Math.abs(d) > SLOTS + 0.6) continue;
        const rec = recs[(((base + s) % n) + n) % n];
        if (rec.state === 'loading') continue;
        const sl = CT.flowSlot(d, jitter(rec.i));
        // 看大图时，旁边几张压暗一些，让正中这张最突出；从正中往外是渐变的，翻页时不会突然变亮变暗
        const side = 1 - (1 - st.sideAlpha) * smoothstep(0.3, 1, Math.abs(d));
        const alpha = sl.alpha * st.appear * side * copyWeight(d, n);
        if (alpha < 0.01) continue;
        const hh = (CARD_H * sl.scale * grow) / 2;
        const hw = hh * (rec.ar || 0.8); // 卡片的宽窄跟着照片的形状走（见 cards.js）；照片还没加载好时是近方形的
        const cs = Math.cos(sl.yaw);
        const sn = Math.sin(sl.yaw);
        const cr = Math.cos(sl.roll);
        const sr = Math.sin(sl.roll);
        const R = st.right;
        const B = st.back;
        const U = st.up;
        const cx = st.center[0] + R[0] * sl.x + B[0] * sl.z;
        const cyy = st.center[1] + U[1] * sl.y + B[1] * sl.z;
        const cz = st.center[2] + R[2] * sl.x + B[2] * sl.z;
        if (view.depth(cx, cyy, cz) < 0.06) continue;
        // 卡片的右方向、上方向：先绕竖直方向转 yaw（侧过来朝向正中），再在纸面里转 roll（歪一点）
        const tx0 = R[0] * cs - B[0] * sn;
        const ty0 = R[1] * cs - B[1] * sn;
        const tz0 = R[2] * cs - B[2] * sn;
        const tx = tx0 * cr + U[0] * sr;
        const ty = ty0 * cr + U[1] * sr;
        const tz = tz0 * cr + U[2] * sr;
        const ux = U[0] * cr - tx0 * sr;
        const uy = U[1] * cr - ty0 * sr;
        const uz = U[2] * cr - tz0 * sr;
        const ex = tx * hw;
        const ey = ty * hw;
        const ez = tz * hw;
        const nx = ux * hh;
        const ny = uy * hh;
        const nz = uz * hh;
        view.project(cx + nx - ex, cyy + ny - ey, cz + nz - ez, q, 0);
        view.project(cx + nx + ex, cyy + ny + ey, cz + nz + ez, q, 2);
        view.project(cx - nx - ex, cyy - ny - ey, cz - nz - ez, q, 4);
        view.project(cx - nx + ex, cyy - ny + ey, cz - nz + ez, q, 6);
        const sh = Math.hypot(q[4] - q[0], q[5] - q[1]);
        if (sh < 2) continue;
        // 正中那张的后面垫一团柔光；滑走时这团光跟着淡掉
        const gk = (1 - smoothstep(0, 0.6, Math.abs(d))) * glowK;
        if (gk > 0.01) {
          const gx = (q[0] + q[2] + q[4] + q[6]) / 4;
          const gy = (q[1] + q[3] + q[5] + q[7]) / 4;
          const gr = sh * 1.25;
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = gk * st.appear;
          ctx.drawImage(GLOW, gx - gr, gy - gr, gr * 2, gr * 2);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        const lvl = cards.level(rec, sh * view.dpr);
        const m = CT.cardsUtil.paintQuad(ctx, lvl, q, alpha, cs, view.dpr, true);
        hits.push({ index: rec.i, slot: d, m, alpha });
      }
    }

    // 点到了哪一张：返回 { index, slot }，没点到返回 null。slot 是它离正中多远（正中那张是 0）
    function hitTest(x, y) {
      for (let i = hits.length - 1; i >= 0; i--) {
        const h = hits[i];
        if (h.alpha > 0.35 && CT.cardsUtil.insideQuad(h.m, x, y)) return h;
      }
      return null;
    }

    return { draw, drawLights, hitTest };
  };
})();
