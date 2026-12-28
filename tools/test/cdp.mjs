// 极简的 Chrome 调试协议客户端：无头浏览器 + 截图 + 鼠标键盘触摸（tools/test 里的检查用）。不需要任何 npm 依赖，要 Node.js 22 以上
// Chrome 装在别的地方的话，设环境变量 CHROME 为它的路径
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  const candidates = [
    process.env.CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch (e) {
      /* 换下一个 */
    }
  }
  throw new Error('找不到 Chrome。装在别的地方的话，设环境变量 CHROME 为它的路径');
}
const CHROME = findChrome();

export async function launch({ width = 1440, height = 900, port = 9333, dpr = 1, mobile = false, extra = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-chrome-'));
  const args = extra.concat(['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--window-size=' + width + ',' + height, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--enable-unsafe-swiftshader', 'about:blank']);
  const proc = spawn(CHROME, args, { stdio: 'ignore' });
  let list = null;
  for (let i = 0; i < 200 && !list; i++) {
    await sleep(100);
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/json/list');
      const j = await r.json();
      if (j.length) list = j;
    } catch (e) {
      /* 还没起来 */
    }
  }
  if (!list) {
    proc.kill();
    throw new Error('Chrome 没起来');
  }
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(m.error.message));
      else res(m.result);
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') errors.push('EXC ' + (m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE ' + m.params.args.map((a) => (a.value !== undefined ? a.value : a.description)).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('LOG ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id;
      pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
  if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); // 这样页面里的 pointer: coarse 才成立
  const api = {
    errors,
    send,
    async goto(url) {
      const loaded = new Promise((res) => {
        const h = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.method === 'Page.loadEventFired') {
            ws.removeEventListener('message', h);
            res();
          }
        };
        ws.addEventListener('message', h);
      });
      await send('Page.navigate', { url });
      await Promise.race([loaded, sleep(15000)]);
    },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('页面里的表达式出错：' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
      return r.result.value;
    },
    async shot(file) {
      const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    },
    async waitFor(expression, timeout = 15000, step = 100) {
      const t0 = Date.now();
      for (;;) {
        const v = await api.eval(expression).catch(() => false);
        if (v) return v;
        if (Date.now() - t0 > timeout) throw new Error('等不到：' + expression);
        await sleep(step);
      }
    },
    mouse(type, x, y, extra = {}) {
      return send('Input.dispatchMouseEvent', Object.assign({ type, x, y, button: 'left', clickCount: 1 }, extra));
    },
    async click(x, y) {
      await api.mouse('mousePressed', x, y);
      await sleep(40);
      await api.mouse('mouseReleased', x, y);
    },
    async dblclick(x, y) {
      await api.click(x, y);
      await sleep(60);
      await api.click(x, y);
    },
    async key(key, code, vk) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, text: key.length === 1 ? key : undefined });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
    },
    async touch(type, points) {
      return send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
    },
    async close() {
      try {
        ws.close();
      } catch (e) {
        /* ignore */
      }
      proc.kill();
      await sleep(300);
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch (e) {
        /* ignore */
      }
    },
  };
  return api;
}
