/* gesture.js —— 手势控制的运行部分：打开摄像头、把画面交给后台线程识别、把结果交给规则判断（gesture-rules.js）、
 * 画右下角的摄像头小窗。画面只在本机的浏览器里处理，不会上传。 */
(function () {
  'use strict';
  const CT = (window.CT = window.CT || {});
  CT.gestureNames = CT.GESTURE_NAMES; // 名称表来自 gesture-rules.js
  const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

  const EMBEDDED = /Electron|ZCode/i.test(navigator.userAgent); // 软件自带的内置浏览器（ZCode、VS Code 这一类）：都不给用摄像头
  const HOWTO = '请双击文件夹里的「打开圣诞树.bat」，用 Chrome 或 Edge 打开页面，再点「手势控制」。';

  // 手势控制在这儿能不能用。不能用的话返回原因和做法（给界面显示），能用返回空字符串。
  // 要同时满足：是网页（不是直接双击打开的本地文件）、不是内置浏览器、浏览器有摄像头接口、支持后台线程和它要用的画布
  CT.gestureWhy = function () {
    if (EMBEDDED) return '这个内置浏览器不允许使用摄像头，手势控制在这儿用不了。' + HOWTO;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return '手势控制要用网页方式打开才能用，直接打开 index.html 不行。' + HOWTO;
    if (!window.isSecureContext) return '这个网址不是安全连接（既不是本机地址，也不是 https），浏览器不允许用摄像头。手势控制请在本机用「打开圣诞树.bat」打开。';
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') return '这个浏览器没有手势控制要用的摄像头接口，请换 Chrome 或 Edge。';
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function') return '这个浏览器版本太旧，手势控制用不了，请换新一点的 Chrome 或 Edge。';
    return '';
  };
  CT.gestureSupported = function () {
    return !CT.gestureWhy();
  };

  /**
   * hooks：{ getMode(), onMode(mode), onStep(dir), onError(提示文字), onChange(开着没有), onFrame(state), onStatus(文字, state) }
   */
  CT.createGesture = function (hooks) {
    hooks = hooks || {};
    const logic = CT.createGestureLogic({ onMode: hooks.onMode, onStep: hooks.onStep });
    const NAMES = CT.gestureNames;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    let enabled = false;
    let stream = null;
    let worker = null;
    let ready = false;
    let busy = false;
    let sentAt = 0;
    let timer = 0;
    let loadTimer = 0;
    let pts = null; // 最近一帧手上的 21 个点（x、y 交替，0–1）
    const st = { gesture: 'none', seen: false, starting: false, status: '' };

    function disable() {
      enabled = false;
      clearTimeout(timer);
      if (worker) {
        worker.terminate();
        worker = null;
      }
      clearTimeout(loadTimer);
      ready = false;
      busy = false;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      video.srcObject = null;
      pts = null;
      st.gesture = 'none';
      st.seen = false;
      st.starting = false;
      st.status = '';
      if (hooks.onStatus) hooks.onStatus('', st);
      if (hooks.onChange) hooks.onChange(false);
    }

    function fail(msg) {
      disable();
      if (hooks.onError) hooks.onError(msg);
    }

    async function enable() {
      if (enabled) return;
      enabled = true;
      st.starting = true;
      st.status = '正在打开摄像头…';
      if (hooks.onChange) hooks.onChange(true);
      if (hooks.onStatus) hooks.onStatus(st.status, st);
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        } catch (err) {
          const name = (err && err.name) || '';
          throw new Error(
            name === 'NotAllowedError'
              ? EMBEDDED
                ? '这个内置浏览器不允许使用摄像头，手势控制在这儿用不了。' + HOWTO
                : '浏览器没有允许使用摄像头。请点地址栏旁边的摄像头图标，把权限改成“允许”，再点一次「手势控制」；如果改不了，请用 Chrome 或 Edge 运行「打开圣诞树.bat」再试。'
              : name === 'NotFoundError'
                ? '没有找到摄像头，手势控制用不了。'
                : name === 'NotReadableError'
                  ? '摄像头被别的程序占用了，关掉那个程序再试。'
                  : '摄像头打不开（' + (name || '未知错误') + '）。',
          );
        }
        video.srcObject = stream;
        await video.play();
        st.status = '正在加载手势识别…';
        if (hooks.onStatus) hooks.onStatus(st.status, st);
        logic.setMode(hooks.getMode(), true);
        worker = new Worker('js/hand-worker.js', { type: 'module' });
        worker.onmessage = (e) => onMessage(e.data);
        worker.onerror = (e) => fail('手势识别没有加载成功：lib 文件夹里的文件可能不全（' + ((e && e.message) || '加载出错') + '）');
        worker.postMessage({ type: 'init' });
        loadTimer = setTimeout(() => fail('手势识别加载超时，请刷新页面再试。'), 30000);
      } catch (err) {
        fail(err.message || String(err));
      }
    }

    function onMessage(m) {
      if (!enabled) return;
      if (m.type === 'ready') {
        clearTimeout(loadTimer);
        ready = true;
        st.starting = false;
        st.status = '';
        schedule(0);
      } else if (m.type === 'result') {
        busy = false;
        pts = m.pts;
        st.seen = !!m.pts;
        st.gesture = m.pts && m.gesture ? m.gesture : 'none';
        const t = performance.now() / 1000;
        if (m.pts) {
          // 手的横向位置：手掌形态用手掌中心（手腕和四个指根的平均），食指形态用食指尖。
          // 小窗是镜像显示的（像照镜子），所以 x 要反过来：规则里“画面左边”就是人在小窗里看到的左边
          const x = m.gesture === 'point' ? m.pts[16] : (m.pts[0] + m.pts[10] + m.pts[18] + m.pts[26] + m.pts[34]) / 5;
          logic.feed({ seen: true, gesture: m.gesture, x: 1 - x }, t);
        } else {
          logic.feed({ seen: false, gesture: null, x: 0.5 }, t);
        }
        if (hooks.onFrame) hooks.onFrame(st);
      } else if (m.type === 'error') {
        fail('手势识别出错了：' + m.error);
      }
    }

    function schedule(ms) {
      clearTimeout(timer);
      timer = setTimeout(tick, ms);
    }

    // 约每秒 30 次：上一帧还没认完就不送新的，免得越积越多
    async function tick() {
      if (!enabled) return;
      if (busy && performance.now() - sentAt > 3000) busy = false; // 后台线程没回话：丢掉这一帧，别卡死
      if (!document.hidden && !busy && ready && video.readyState >= 2) {
        busy = true;
        sentAt = performance.now();
        try {
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          const k = Math.min(1, 640 / vw);
          const bmp = await createImageBitmap(video, k < 1 ? { resizeWidth: Math.round(vw * k), resizeHeight: Math.round(vh * k), resizeQuality: 'low' } : undefined);
          if (enabled && worker) worker.postMessage({ type: 'frame', bitmap: bmp, ts: sentAt }, [bmp]);
          else bmp.close();
        } catch (err) {
          busy = false;
        }
      }
      schedule(33);
    }

    // 把摄像头画面铺满小窗（多出来的裁掉）。返回画面在小窗里的位置和大小
    function cover(w, h) {
      const vw = video.videoWidth || 4;
      const vh = video.videoHeight || 3;
      const s = Math.max(w / vw, h / vh);
      const dw = vw * s;
      const dh = vh * s;
      return { dx: (w - dw) / 2, dy: (h - dh) / 2, dw, dh };
    }

    // 摄像头小窗：镜像的画面 + 手的骨架 + 底部一条轨道（左右两端是“放着就不停翻”的区域）
    function drawPreview(ctx, w, h) {
      if (!enabled || !stream) return;
      const c = cover(w, h);
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, c.dx, c.dy, c.dw, c.dh);
      ctx.restore();
      if (!pts) return;
      const X = (i) => w - (c.dx + pts[i * 2] * c.dw);
      const Y = (i) => c.dy + pts[i * 2 + 1] * c.dh;
      ctx.strokeStyle = 'rgba(125, 255, 208, 0.95)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < BONES.length; i++) {
        ctx.moveTo(X(BONES[i][0]), Y(BONES[i][0]));
        ctx.lineTo(X(BONES[i][1]), Y(BONES[i][1]));
      }
      ctx.stroke();
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 21; i++) {
        ctx.beginPath();
        ctx.arc(X(i), Y(i), 3.2, 0, 7);
        ctx.fill();
      }
      // 底部的轨道：一条细线，左右两端是“放着就不停翻”的区域（手现在放着的那一段亮起来），白点是手的位置，
      // 两个箭头画在轨道上方（左边往左、右边往右），免得手放在边上时和位置点叠在一起。都描一圈深色，浅色背景上也看得清
      const s = logic.state;
      if (s.zone) {
        const zw = logic.zone * w;
        const ly = h - 11; // 轨道的高度（这块画布是 2 倍分辨率，下面的尺寸都是画布像素）
        const mark = (fill) => {
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = 'rgba(8, 16, 34, 0.85)';
          ctx.lineWidth = 3;
          ctx.lineJoin = 'round';
          ctx.stroke();
        };
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(0, ly - 2, w, 4);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
        ctx.fillRect(0, ly - 4, zw, 8);
        ctx.fillRect(w - zw, ly - 4, zw, 8);
        // 手现在放着的那一段换成亮的金色
        ctx.fillStyle = 'rgba(255, 233, 168, 0.95)';
        if (s.zone === 'L') ctx.fillRect(0, ly - 4, zw, 8);
        else if (s.zone === 'R') ctx.fillRect(w - zw, ly - 4, zw, 8);
        const tri = (cx, dir) => {
          ctx.moveTo(cx - 12 * dir, ly - 22);
          ctx.lineTo(cx + 7 * dir, ly - 32);
          ctx.lineTo(cx + 7 * dir, ly - 12);
          ctx.closePath();
        };
        ctx.beginPath();
        tri(zw * 0.5, -1);
        tri(w - zw * 0.5, 1);
        mark('#fff');
        ctx.beginPath();
        ctx.arc(s.x * w, ly, 11, 0, 7);
        mark('#fff');
      }
    }

    return {
      enable,
      disable,
      state: st,
      logic,
      drawPreview,
      get enabled() {
        return enabled;
      },
      setMode(mode, manual) {
        logic.setMode(mode, manual);
      },
    };
  };
})();
