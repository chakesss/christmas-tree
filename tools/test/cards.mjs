// 照片卡片的自测：卡片按照片的形状来（横的照片卡片宽、竖的窄），照片整张印在相纸上、不裁边也不出框；
// 看大图的时候整张卡片都在屏幕里。电脑（1440×900）和手机竖屏（412×915）各看一遍，七种形状的照片每种都翻到照片展示和看大图里量一遍。
// 用一个临时文件夹当项目（放进七张测试照片，不动真的 photos 文件夹）。用法（在项目文件夹里）：node tools/test/cards.mjs [截图放哪儿]
// 需要 Node.js 22 以上和 Chrome（装在别的地方的话，设环境变量 CHROME 为它的路径）
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.join(here, '..', '..');
const shots = process.argv[2] || '';
if (shots) fs.mkdirSync(shots, { recursive: true });

const SHAPES = [[1200, 900], [900, 1200], [540, 1170], [1600, 720], [450, 1350], [1800, 600], [1000, 1000]]; // 宽、高：4:3 横、3:4 竖、很长的截图、16:9、更长的截图、很宽的全景、方图
const wantAr = (w, h) => Math.min(1.18, Math.max(0.46, 0.755 * (w / h) + 0.08)); // js/cards.js 里卡片的宽高比
const COLORS = ['red', 'green', 'blue', 'yellow', 'gray'];
const looksLike = (c, want) => {
  if (!c) return false;
  const [r, g, b] = c;
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  if (want === 'gray') return spread < 30 && r > 70 && r < 200;
  if (want === 'yellow') return r > 140 && g > 140 && b < 110;
  return spread > 90 && { red: r, green: g, blue: b }[want] > 140 && ['red', 'green', 'blue'].every((k) => k === want || { red: r, green: g, blue: b }[k] < 110);
};

// 页面里的帮手：正中那张卡片在屏幕上的位置，和按位置取一小块的平均颜色。
// 卡片是不透明的：上下从屏幕正中扫到不透明为止，得到卡片的上边和下边。
// 左右不能这么扫（旁边几张加上卡片后面的柔光，有的行会连成一片不透明的）：在最上面一条相纸里（肯定在卡片里）每隔一行
// 从正中往左边扫到不透明为止，取中间那一次；正中那张卡片是摆在屏幕正中的，宽度就是“屏幕正中到左边”的两倍
const HELP = `
window.__cardBox = () => {
  const cv = document.getElementById('fx');
  const w = cv.width, h = cv.height;
  const d = cv.getContext('2d').getImageData(0, 0, w, h).data;
  const sx = Math.floor(w / 2), sy = Math.floor(h / 2);
  const opq = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] >= 250;
  if (!opq(sx, sy)) return null;
  let y0 = sy, y1 = sy;
  while (opq(sx, y0 - 1)) y0--;
  while (opq(sx, y1 + 1)) y1++;
  const xs = [];
  const bottom = y0 + Math.max(6, (y1 - y0) * 0.05);
  for (let y = y0 + 3; y <= bottom; y += 2) {
    if (!opq(sx, y)) continue;
    let a = sx;
    while (opq(a - 1, y)) a--;
    xs.push(a);
  }
  if (!xs.length) return null;
  const x0 = xs.sort((u, v) => u - v)[xs.length >> 1];
  const dpr = cv.width / innerWidth;
  return { x: x0 / dpr, y: y0 / dpr, w: (2 * sx - 2 * x0 + 1) / dpr, h: (y1 - y0 + 1) / dpr };
};
window.__patch = (x, y) => {
  const cv = document.getElementById('fx');
  const dpr = cv.width / innerWidth;
  const d = cv.getContext('2d').getImageData(Math.round(x * dpr) - 6, Math.round(y * dpr) - 6, 13, 13).data;
  const o = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map((v) => Math.round(v / (d.length / 4)));
};
window.__isPaper = (x, y) => { const c = window.__patch(x, y); return Math.abs(c[0] - 255) <= 6 && Math.abs(c[1] - 250) <= 6 && Math.abs(c[2] - 242) <= 6; };`;
// 测试照片：灰的，四个角各涂一块纯色（左上红、右上绿、左下蓝、右下黄），左上写着尺寸。在页面里用画布画出来
const MAKE = (i, w, h) =>
  `(() => { const cv = document.createElement('canvas'); cv.width = ${w}; cv.height = ${h}; const c = cv.getContext('2d'); c.fillStyle = 'rgb(128,128,128)'; c.fillRect(0, 0, ${w}, ${h});` +
  ` const s = Math.round(Math.min(${w}, ${h}) * 0.18); const cols = ['rgb(255,0,0)', 'rgb(0,255,0)', 'rgb(0,0,255)', 'rgb(255,255,0)']; const cx = [0, ${w} - s, 0, ${w} - s]; const cy = [0, 0, ${h} - s, ${h} - s];` +
  ` for (let k = 0; k < 4; k++) { c.fillStyle = cols[k]; c.fillRect(cx[k], cy[k], s, s); } c.fillStyle = '#000'; c.font = 'bold ' + Math.round(Math.min(${w}, ${h}) * 0.12) + 'px Arial'; c.fillText('${w}x${h}', ${w} * 0.2, ${h} * 0.32); return cv.toDataURL('image/jpeg', 0.9).split(',')[1]; })()`;

// 卡片上照片的四个角在屏幕的哪里：相纸的边是卡片高的 4%，照片放在边里面（高是卡片的 75.5%），按照片自己的长宽缩好摆在正中
const spots = (r, p) => {
  const m = r.h * 0.04;
  const fw = r.w - 2 * m;
  const fh = r.h * 0.755;
  const k = Math.min(fw / p[0], fh / p[1]);
  const w = p[0] * k;
  const h = p[1] * k;
  const x = r.x + m + (fw - w) / 2;
  const y = r.y + m + (fh - h) / 2;
  const b = 0.09 * Math.min(w, h);
  return { red: [x + b, y + b], green: [x + w - b, y + b], blue: [x + b, y + h - b], yellow: [x + w - b, y + h - b], gray: [x + w / 2, y + h / 2] };
};
const inScreen = (r, W, H) => !!r && r.x >= -1 && r.y >= -1 && r.x + r.w <= W + 1 && r.y + r.h <= H + 1;

let pass = 0;
let fail = 0;
const check = (name, ok, detail) => {
  if (ok) pass++;
  else fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  →  ' + JSON.stringify(detail)));
};

// 临时项目：网页 + 程序 + 本机服务器，照片文件夹里放七张测试照片
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-cards-'));
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) copyDir(path.join(from, e.name), path.join(to, e.name));
    else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name));
  }
}
for (const f of ['index.html']) fs.copyFileSync(path.join(PROJECT, f), path.join(root, f));
copyDir(path.join(PROJECT, 'js'), path.join(root, 'js'));
fs.mkdirSync(path.join(root, 'tools'));
for (const f of ['serve.js', 'update_photos.js']) fs.copyFileSync(path.join(PROJECT, 'tools', f), path.join(root, 'tools', f));
fs.mkdirSync(path.join(root, 'photos'));

const PORT = 9390 + Math.floor(Math.random() * 500);
const server = spawn(process.execPath, [path.join(root, 'tools', 'serve.js'), String(PORT)], { stdio: 'ignore' });
let debugPort = 9390 + Math.floor(Math.random() * 400);

async function run(tag, opts, touch, first) {
  const b = await launch(Object.assign({ port: debugPort++ }, opts));
  try {
    if (first) {
      // 先用这个浏览器把七张测试照片画出来
      for (let i = 0; i < SHAPES.length; i++) fs.writeFileSync(path.join(root, 'photos', 's' + i + '.jpg'), Buffer.from(await b.eval(MAKE(i, SHAPES[i][0], SHAPES[i][1])), 'base64'));
      await fetch('http://127.0.0.1:' + PORT + '/photos.js'); // 服务器每次请求都现扫一遍照片文件夹：这一次让它把清单生成好
    }
    await b.goto('http://127.0.0.1:' + PORT + '/index.html');
    await sleep(2500);
    await b.eval(HELP);
    const W = opts.width;
    const H = opts.height;
    const cx = Math.round(W / 2);
    const cy = Math.round(H / 2);
    if (touch) {
      await b.touch('touchStart', [[cx, cy]]);
      await b.touch('touchEnd', []);
      await sleep(80);
      await b.touch('touchStart', [[cx, cy]]);
      await b.touch('touchEnd', []);
    } else await b.dblclick(cx, cy); // 双击画面：圣诞树 → 照片展示
    await sleep(6000); // 等变身完、照片都加载好
    check(tag + '：双击以后进了照片展示', /1\s*\/\s*7/.test(await b.eval('document.getElementById("counter").textContent')), await b.eval('document.getElementById("counter").textContent'));
    for (let i = 0; i < SHAPES.length; i++) {
      const p = SHAPES[i];
      const want = wantAr(p[0], p[1]);
      if (i) {
        await b.key('ArrowRight', 'ArrowRight', 39); // 翻到下一张（看完一张退回来，还停在原来那一张）
        await sleep(900);
      }
      await sleep(1500);
      let r = await b.eval('window.__cardBox()');
      check(tag + '：照片展示里第 ' + (i + 1) + ' 张（' + p[0] + '×' + p[1] + '）：卡片按照片的宽窄来（' + want.toFixed(3) + '），整个在屏幕里', !!r && Math.abs(r.w / r.h - want) < 0.02 && inScreen(r, W, H), [r, want]);
      if (shots && (i === 0 || i === 2 || i === 3 || i === 4)) await b.shot(path.join(shots, tag + '-gallery-' + i + '.jpg'));
      if (touch) {
        await b.touch('touchStart', [[cx, cy]]);
        await b.touch('touchEnd', []);
      } else await b.click(cx, cy); // 轻点正中那张：看大图
      await sleep(3500);
      r = await b.eval('window.__cardBox()');
      check(tag + '：看大图（' + p[0] + '×' + p[1] + '）：卡片是 ' + (r ? Math.round(r.w) + '×' + Math.round(r.h) : '?') + '，上下左右都没出屏幕，也没缩得太小', !!r && Math.abs(r.w / r.h - want) < 0.02 && inScreen(r, W, H) && (r.w > 0.45 * W || r.h > 0.6 * H), [r, want]);
      const s = spots(r || { x: 0, y: 0, w: 0, h: 0 }, p);
      const seen = {};
      for (const k of COLORS) seen[k] = await b.eval('window.__patch(' + s[k][0] + ',' + s[k][1] + ')');
      check(tag + '：看大图（' + p[0] + '×' + p[1] + '）：照片的四个角都在屏幕上（左上红、右上绿、左下蓝、右下黄），中间是照片自己', COLORS.every((k) => looksLike(seen[k], k)), seen);
      // 相纸的边还在：照片没有画出框（左、右、上、照片和说明文字之间）
      const edge = r ? [[r.x + 0.02 * r.h, r.y + 0.42 * r.h], [r.x + r.w - 0.02 * r.h, r.y + 0.42 * r.h], [r.x + r.w / 2, r.y + 0.02 * r.h], [r.x + r.w / 2, r.y + 0.815 * r.h]] : [];
      const paperOk = [];
      for (const e of edge) paperOk.push(await b.eval('window.__isPaper(' + e[0] + ',' + e[1] + ')'));
      check(tag + '：看大图（' + p[0] + '×' + p[1] + '）：相纸四周的边都在，照片没有画出框', paperOk.length === 4 && paperOk.every(Boolean), paperOk);
      if (shots) await b.shot(path.join(shots, tag + '-photo-' + i + '.jpg'));
      await b.key('Escape', 'Escape', 27); // 退回照片展示
      await sleep(2500);
    }
    check(tag + '：页面没出错', b.errors.length === 0, b.errors.slice(0, 4));
  } finally {
    b.close();
  }
}

try {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + PORT + '/');
      if (r.ok) break;
    } catch (e) {
      /* 还没起来 */
    }
    await sleep(100);
  }
  await run('电脑', { width: 1440, height: 900, dpr: 1 }, false, true);
  await run('手机', { width: 412, height: 915, dpr: 2.6, mobile: true }, true, false);
} catch (e) {
  fail++;
  console.log('FAIL 检查自己出错了：' + (e && e.stack ? e.stack : e));
} finally {
  server.kill();
  await sleep(300);
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('\n' + (fail ? '有 ' + fail + ' 项没通过（共 ' + (pass + fail) + ' 项）' : '全部通过（' + pass + ' 项）'));
process.exit(fail ? 1 : 0);
