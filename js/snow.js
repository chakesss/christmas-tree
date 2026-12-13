/* snow.js —— 画在最前面的两层飘雪（远景细雪 + 近景大雪）和几个虚焦光斑，在 2D 画布上 */
(function () {
  'use strict';
  const CT = (window.CT = window.CT || {});

  function sprite(size, tint, stops) {
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const c = cv.getContext('2d');
    const h = size / 2;
    const g = c.createRadialGradient(h, h, 0, h, h, h);
    const col = (a) => 'rgba(' + tint[0] + ',' + tint[1] + ',' + tint[2] + ',' + a + ')';
    stops.forEach((s) => g.addColorStop(s[0], col(s[1])));
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return cv;
  }

  // 雪花：中间一个实心亮点，外面一圈柔和的边
  const FLAKE = sprite(64, [255, 255, 255], [[0, 1], [0.2, 0.85], [0.34, 0.22], [0.7, 0.05], [1, 0]]);
  const BOKEH = [
    sprite(128, [159, 216, 255], [[0, 0.85], [0.6, 0.55], [0.92, 0.12], [1, 0]]),
    sprite(128, [255, 240, 214], [[0, 0.85], [0.6, 0.55], [0.92, 0.12], [1, 0]]),
    sprite(128, [200, 182, 255], [[0, 0.85], [0.6, 0.55], [0.92, 0.12], [1, 0]]),
  ];

  CT.createSnow = function (reduced) {
    const speed = reduced ? 0.25 : 1;
    let W = 1;
    let H = 1;
    let time = 0;
    let far = [];
    let near = [];
    let bokeh = [];

    function flake(layer) {
      const f = { x: Math.random() * W, y: Math.random() * (H + 40) - 20, ph: Math.random() * 6.28, f: 0.4 + Math.random() * 0.8 };
      if (layer === 0) {
        // 远景：细小、缓慢、成片
        f.r = 0.9 + Math.random() * 1.2;
        f.v = (12 + Math.random() * 16) * speed;
        f.a = 0.3 + Math.random() * 0.35;
        f.amp = 6 + Math.random() * 10;
      } else {
        // 近景：大一些、快一些
        f.r = 1.5 + Math.random() * 1.9;
        f.v = (30 + Math.random() * 38) * speed;
        f.a = 0.45 + Math.random() * 0.4;
        f.amp = 10 + Math.random() * 22;
      }
      return f;
    }

    function resize(w, h) {
      W = w;
      H = h;
      const area = w * h;
      const nFar = Math.max(90, Math.min(900, Math.round(area / 4200)));
      const nNear = Math.max(50, Math.min(520, Math.round(area / 7600)));
      far = [];
      near = [];
      for (let i = 0; i < nFar; i++) far.push(flake(0));
      for (let i = 0; i < nNear; i++) near.push(flake(1));
      bokeh = [];
      const nB = Math.max(5, Math.min(14, Math.round(area / 150000)));
      for (let i = 0; i < nB; i++) {
        bokeh.push({
          x: Math.random() * W,
          y: Math.random() * H,
          r: 34 + Math.random() * 80,
          vx: (Math.random() - 0.5) * 8,
          vy: -(3 + Math.random() * 7) * speed,
          a: 0.018 + Math.random() * 0.024,
          img: BOKEH[i % BOKEH.length],
        });
      }
    }

    function step(list, dt) {
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        f.y += f.v * dt;
        f.x += Math.cos(time * f.f + f.ph) * f.amp * dt;
        if (f.y > H + 8) {
          f.y = -8;
          f.x = Math.random() * W;
        }
        if (f.x < -8) f.x = W + 8;
        else if (f.x > W + 8) f.x = -8;
      }
    }

    function drawFlakes(ctx, list) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        ctx.globalAlpha = f.a;
        ctx.drawImage(FLAKE, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
    }

    return {
      resize,
      drawBack(ctx, dt) {
        time += dt;
        step(far, dt);
        drawFlakes(ctx, far);
      },
      drawFront(ctx, dt) {
        step(near, dt);
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < bokeh.length; i++) {
          const b = bokeh[i];
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (b.y < -b.r * 2) {
            b.y = H + b.r * 2;
            b.x = Math.random() * W;
          }
          if (b.x < -b.r * 2) b.x = W + b.r * 2;
          else if (b.x > W + b.r * 2) b.x = -b.r * 2;
          ctx.globalAlpha = b.a;
          ctx.drawImage(b.img, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
        }
        drawFlakes(ctx, near);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      },
    };
  };
})();
