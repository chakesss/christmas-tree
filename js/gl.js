/* gl.js —— 极简 WebGL 点精灵渲染器：冬夜背景 + 加色混合的发光粒子
 * 不依赖任何第三方库；相机用「眼位 + 三个基向量」表示，和 2D 层的照片投影共用同一套数学 */
(function () {
  'use strict';
  const CT = (window.CT = window.CT || {});

  const BG_VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

  const BG_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform vec2 uResolution;
uniform float uTime;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / uResolution.y;

  // 冬夜：顶部深蓝，越往下越清冷，泛出冰蓝
  vec3 top = vec3(0.014, 0.030, 0.075);
  vec3 mid = vec3(0.038, 0.100, 0.185);
  vec3 low = vec3(0.105, 0.220, 0.310);
  vec3 col = mix(low, mid, smoothstep(0.0, 0.45, uv.y));
  col = mix(col, top, smoothstep(0.38, 1.0, uv.y));

  // 地平线附近的寒雾
  float haze = exp(-pow((uv.y - 0.14) * 5.5, 2.0));
  col += vec3(0.11, 0.18, 0.24) * haze * 0.55;

  // 树后的柔光：外面一圈青色，里层透出一点暖色
  vec2 c = (uv - vec2(0.5, 0.47)) * vec2(aspect, 1.0);
  float cd = dot(c, c);
  col += vec3(0.020, 0.080, 0.090) * exp(-cd * 4.0);
  col += vec3(0.040, 0.014, 0.050) * exp(-cd * 9.0);
  // 树后缓缓转动的几道柔光
  float ang = atan(c.y, c.x);
  float ray = pow(0.5 + 0.5 * cos(ang * 9.0 + uTime * 0.05 + sin(ang * 3.0 + uTime * 0.03)), 22.0);
  col += vec3(0.055, 0.11, 0.115) * ray * exp(-cd * 1.6) * 0.22;

  // 月亮：一圈很大的晕，中心一点亮
  vec2 m = (uv - vec2(0.80, aspect < 1.0 ? 0.905 : 0.82)) * vec2(aspect, 1.0); // 窄长的画面里月亮往上挪，别压着标题
  float md = dot(m, m);
  col += vec3(0.17, 0.22, 0.31) * exp(-md * 7.0) * 0.30;
  col += vec3(0.50, 0.58, 0.74) * exp(-md * 180.0) * 0.55;
  col += vec3(0.95, 0.97, 1.00) * exp(-md * 2400.0) * 0.85;

  // 缓缓流动的极光
  float ax = uv.x * 2.6 + uTime * 0.02;
  float band = 0.5 + 0.5 * sin(ax + sin(ax * 0.8 + uTime * 0.04) * 1.6);
  float ay = uv.y - 0.68 - band * 0.10;
  col += vec3(0.018, 0.090, 0.088) * exp(-ay * ay * 80.0) * band;
  float aur2 = uv.y - 0.60 - (1.0 - band) * 0.06;
  col += vec3(0.065, 0.028, 0.088) * exp(-aur2 * aur2 * 130.0) * (1.0 - band);

  // 四角结霜：泛起一层冷白，夹着细碎的冰晶闪光
  vec2 fq = (uv - 0.5) * 2.0;
  float frost = smoothstep(0.85, 2.1, dot(fq, fq));
  col = mix(col, vec3(0.50, 0.66, 0.80), frost * 0.26);
  float sp = hash(floor(uv * uResolution / 3.0));
  float tw = 0.6 + 0.4 * sin(uTime * 1.5 + sp * 40.0);
  col += vec3(0.65, 0.82, 1.0) * pow(sp, 14.0) * frost * 0.8 * tw;

  // 抖动，避免色带
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

  // 每个粒子 16 个 float：位置3 颜色3 尺寸/闪烁/相位3 参数3 光涡位置4
  // 参数3（aStart）：树的入场起点；雪花的 [初始相位, 下落速度(负数是往上升), 0]
  // 光涡位置4（aCycl）：角度、离中心多远(0–1)、离盘面多远、变身延迟（只有树体的粒子用到）
  const PT_VS = `
attribute vec3 aPos;
attribute vec3 aColor;
attribute vec3 aMisc;
attribute vec3 aStart;
attribute vec4 aCycl;
uniform vec3 uEye;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uBack;
uniform vec3 uPivot;
uniform vec2 uK;
uniform vec2 uViewScale;
uniform vec2 uNear;
uniform float uScale;
uniform float uTime;
uniform float uReveal;
uniform float uAlpha;
uniform float uMaxSize;
uniform float uDistRef;
uniform float uCenterDepth;
uniform float uDepthK;
uniform float uBillboard;
uniform float uSnow;
uniform float uMorph;
uniform float uSizeK;
uniform float uSpin; // 始终正对镜头的那一组（星星的光芒）转过多少弧度
uniform float uPulse; // 整组粒子一起慢慢地一亮一暗的幅度
uniform vec3 uSwirlC; // 光涡的中心
uniform vec4 uSwirl; // 光涡的形状：内圈半径、外圈半径、从内到外拧过去的角度、盘面立起来多少
uniform vec3 uSwirlT; // 内圈的厚度、外圈多出来的厚度、整片光涡已经转过的角度
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec3 p = aPos;
  float e = 1.0;
  float vb = 1.0; // 风里的明暗：一阵一阵的亮带
  if (uSnow > 0.5) {
    // 飘雪（光尘的速度是负的，所以是往上升）：循环下落，左右轻轻摆
    float fall = fract(aStart.x + uTime * aStart.y);
    p.y = 1.6 - fall * 1.78;
    p.x += sin(uTime * 0.9 + aMisc.z) * 0.05;
    p.z += cos(uTime * 0.7 + aMisc.z * 1.3) * 0.05;
  } else if (uReveal < 1.0) {
    // 入场：从下往上逐层汇聚成树，带一点旋绕
    float d = clamp((uReveal * 2.2 - p.y) / 0.6, 0.0, 1.0);
    e = d * d * (3.0 - 2.0 * d);
    float ang = (1.0 - e) * 4.0;
    float c = cos(ang);
    float s = sin(ang);
    p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z) + aStart * (1.0 - e);
    e *= clamp(uReveal * 8.0, 0.0, 1.0);
  }
  if (uMorph > 0.001) {
    // 树 → 光涡：颗粒按各自的延迟先后动身，被风卷着转半圈，落到光涡上自己的位置
    float m = clamp(uMorph * 1.7 - aCycl.w * 0.7, 0.0, 1.0);
    m = m * m * (3.0 - 2.0 * m);
    if (m > 0.001) {
      float rho = aCycl.y;
      float th = aCycl.x + uSwirlT.z; // 整片一起转
      float r = uSwirl.x + (uSwirl.y - uSwirl.x) * rho;
      // 盘面的两个方向和法线，都相对镜头来算：近的一边低、远的一边高，像略微俯视
      float ct = cos(uSwirl.w);
      float st = sin(uSwirl.w);
      vec3 d2 = uUp * st + uBack * ct;
      vec3 nn = uBack * st - uUp * ct;
      float h = aCycl.z * (uSwirlT.x + uSwirlT.y * max(rho, 0.0) * max(rho, 0.0)) + 0.02 * rho * sin(th * 2.0 + uTime * 0.8);
      vec3 tp = uSwirlC + uRight * (cos(th) * r) + d2 * (sin(th) * r) + nn * h;
      float gust = 0.5 + 0.5 * sin(th * 2.0 + uTime * 0.7 - rho * 4.0);
      float arc = sin(m * 3.14159265) * (1.3 + 1.2 * fract(aCycl.x * 13.7)); // 半路上多转一圈多，像被风卷进去
      float cc = cos(arc);
      float ss = sin(arc);
      p = mix(p, tp, m) - uSwirlC;
      p = vec3(cc * p.x + ss * p.z, p.y + sin(m * 3.14159265) * 0.08, -ss * p.x + cc * p.z) + uSwirlC;
      vb = 1.0 + m * (0.35 + 0.45 * gust);
    }
  }
  vec3 wp = p;
  if (uBillboard > 0.5) {
    vec2 lp = aPos.xy;
    float cs = cos(uSpin);
    float sn = sin(uSpin);
    lp = vec2(cs * lp.x - sn * lp.y, sn * lp.x + cs * lp.y);
    wp = uPivot + uRight * lp.x + uUp * lp.y + uBack * aPos.z;
  }
  vec3 pe = wp - uEye;
  float dist = max(-dot(uBack, pe), 0.001); // uBack 指向镜头，视深 = 沿视线的距离
  gl_Position = vec4(uK.x * dot(uRight, pe) * uViewScale.x, uK.y * dot(uUp, pe) * uViewScale.y, 0.0, dist);

  float tw = 1.0 - aMisc.y * (0.5 + 0.5 * sin(uTime * 2.4 + aMisc.z));
  if (uPulse > 0.0) tw *= 1.0 + uPulse * sin(uTime * 1.3);
  float sz = aMisc.x * uScale * uSizeK / dist;
  float atten = clamp(pow(dist / uDistRef, 0.7), 0.0, 1.0);   // 镜头凑近时整体变淡，避免糊成一片
  if (sz > uMaxSize) atten *= pow(uMaxSize / sz, 1.2);         // 被尺寸上限截断的大粒子相应减淡
  if (sz < 1.0) atten *= sz * sz;
  atten *= smoothstep(uNear.x, uNear.y, dist);                 // 贴到镜头前的粒子淡出
  atten *= 1.0 - uDepthK * clamp((dist - uCenterDepth) / 0.6, 0.0, 1.0);   // 树背面的粒子暗一些
  if (uSnow > 0.5) atten *= smoothstep(-0.14, 0.0, p.y) * (1.0 - smoothstep(1.45, 1.6, p.y));   // 落地 / 出顶时淡入淡出
  vColor = aColor * tw * vb;
  vAlpha = uAlpha * e * atten;
  gl_PointSize = clamp(sz, 1.0, uMaxSize);
}`;

  const PT_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  float a = (exp(-d2 * 4.5) + exp(-d2 * 1.5) * 0.22) * vAlpha;
  gl_FragColor = vec4(vColor * a, 1.0);
}`;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('着色器编译失败：' + log);
    }
    return sh;
  }

  function link(gl, vsSrc, fsSrc) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('着色器链接失败：' + gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  function uniformMap(gl, prog) {
    const map = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i);
      map[info.name] = gl.getUniformLocation(prog, info.name);
    }
    return map;
  }

  const STRIDE = 64; // 每个粒子 16 个 float

  CT.createRenderer = function (canvas) {
    const opts = {
      alpha: false, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: false, powerPreference: 'high-performance',
    };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('当前浏览器不支持 WebGL');

    const ptProg = link(gl, PT_VS, PT_FS);
    const bgProg = link(gl, BG_VS, BG_FS);
    const pt = uniformMap(gl, ptProg);
    const bg = uniformMap(gl, bgProg);
    const ptAttr = {
      aPos: gl.getAttribLocation(ptProg, 'aPos'),
      aColor: gl.getAttribLocation(ptProg, 'aColor'),
      aMisc: gl.getAttribLocation(ptProg, 'aMisc'),
      aStart: gl.getAttribLocation(ptProg, 'aStart'),
      aCycl: gl.getAttribLocation(ptProg, 'aCycl'),
    };
    const bgPos = gl.getAttribLocation(bgProg, 'aPos');
    const maxPointSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64;

    const bgBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bgBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    const ptBuf = gl.createBuffer();
    let ptCount = 0;
    let W = 1;
    let H = 1;

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    function attrib(loc, size, offset) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE, offset);
    }

    return {
      maxPointSize,
      setParticles(data) {
        gl.bindBuffer(gl.ARRAY_BUFFER, ptBuf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        ptCount = data.length / 16;
      },
      resize(w, h) {
        W = Math.max(1, Math.round(w));
        H = Math.max(1, Math.round(h));
        canvas.width = W;
        canvas.height = H;
      },
      /** state: { time, reveal, maxSize, centerDepth, view: { eye, right, up, back, kx, ky, scale }, groups: [...] }
       *  groups 里每一项可以带 morph（0 = 树，1 = 风散开的光涡）和 sizeK（光涡里颗粒放大多少倍） */
      render(state) {
        gl.viewport(0, 0, W, H);

        // 背景：关掉混合，直接覆盖上一帧（否则会不断叠加越来越亮）
        gl.disable(gl.BLEND);
        gl.useProgram(bgProg);
        gl.bindBuffer(gl.ARRAY_BUFFER, bgBuf);
        gl.enableVertexAttribArray(bgPos);
        gl.vertexAttribPointer(bgPos, 2, gl.FLOAT, false, 0, 0);
        gl.uniform2f(bg.uResolution, W, H);
        gl.uniform1f(bg.uTime, state.time);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disableVertexAttribArray(bgPos);
        gl.enable(gl.BLEND);

        // 粒子：视口向外扩一圈，这样大粒子在屏幕边缘不会被整颗裁掉
        const m = Math.ceil(state.maxSize);
        gl.viewport(-m, -m, W + 2 * m, H + 2 * m);
        gl.useProgram(ptProg);
        gl.bindBuffer(gl.ARRAY_BUFFER, ptBuf);
        attrib(ptAttr.aPos, 3, 0);
        attrib(ptAttr.aColor, 3, 12);
        attrib(ptAttr.aMisc, 3, 24);
        attrib(ptAttr.aStart, 3, 36);
        attrib(ptAttr.aCycl, 4, 48);

        const v = state.view;
        gl.uniform3fv(pt.uEye, v.eye);
        gl.uniform3fv(pt.uRight, v.right);
        gl.uniform3fv(pt.uUp, v.up);
        gl.uniform3fv(pt.uBack, v.back);
        gl.uniform2f(pt.uK, v.kx, v.ky);
        gl.uniform1f(pt.uScale, v.scale);
        gl.uniform2f(pt.uViewScale, W / (W + 2 * m), H / (H + 2 * m));
        gl.uniform1f(pt.uTime, state.time);
        gl.uniform2f(pt.uNear, 0.035, 0.16);
        const sw = CT.swirl;
        gl.uniform3fv(pt.uSwirlC, sw.c);
        gl.uniform4f(pt.uSwirl, sw.rIn, sw.rOut, sw.twist, sw.tilt);
        gl.uniform3f(pt.uSwirlT, sw.thick0, sw.thick1, state.spin || 0);

        const groups = state.groups;
        for (let i = 0; i < groups.length; i++) {
          const g = groups[i];
          gl.uniform1f(pt.uReveal, g.reveal ? state.reveal : 1);
          gl.uniform1f(pt.uAlpha, g.alpha);
          gl.uniform1f(pt.uMorph, g.morph || 0);
          gl.uniform1f(pt.uSizeK, g.sizeK || 1);
          gl.uniform1f(pt.uSpin, g.spin ? state.time * g.spin : 0);
          gl.uniform1f(pt.uPulse, g.pulse || 0);
          gl.uniform1f(pt.uMaxSize, state.maxSize);
          gl.uniform1f(pt.uDistRef, g.distRef);
          gl.uniform1f(pt.uCenterDepth, state.centerDepth);
          gl.uniform1f(pt.uDepthK, g.depthK || 0);
          gl.uniform1f(pt.uBillboard, g.billboard ? 1 : 0);
          gl.uniform1f(pt.uSnow, g.snow ? 1 : 0);
          if (g.billboard) gl.uniform3fv(pt.uPivot, g.pivot);
          gl.drawArrays(gl.POINTS, g.start, g.count);
        }
      },
    };
  };
})();
