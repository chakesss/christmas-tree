// 扫描 photos 文件夹里的图片，自动生成照片清单 photos.js（标题等设置原样保留）。
// 由「更新照片清单.bat」「打开圣诞树.bat」和 tools/serve.js 调用；需要 Node.js。
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PHOTO_DIR = path.join(ROOT, 'photos');
const SAMPLE_DIRNAME = '示例照片';
const SAMPLE_DIR = path.join(ROOT, SAMPLE_DIRNAME); // photos 里没有照片时，先用这里的示例照片
const LIST_FILE = path.join(ROOT, 'photos.js');
const EXTS = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

// 匹配   key: "字符串"   （字符串里允许转义的引号和反斜杠）
const SETTING = /^[ \t]*(\w+)[ \t]*:[ \t]*"((?:[^"\x5c]|\x5c.)*)"/gm;
const ENTRY = /\{[^{}]*\}/g;
const SRC = /\bsrc[ \t]*:[ \t]*"([^"]+)"/;
const CAPTION = /\bcaption[ \t]*:[ \t]*"((?:[^"\x5c]|\x5c.)*)"/;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;

const unquote = (s) => {
  try {
    return JSON.parse('"' + s + '"');
  } catch (e) {
    return s;
  }
};

// 从旧的 photos.js 里读出标题等设置，以及手工写过的照片说明（按路径对应）。
const readOld = (text) => {
  const settings = {};
  const captions = {};
  const body = text.replace(BLOCK_COMMENT, ''); // 注释里的示例不算
  SETTING.lastIndex = 0;
  for (let m; (m = SETTING.exec(body)); ) if (!(m[1] in settings)) settings[m[1]] = unquote(m[2]);
  for (const block of body.match(ENTRY) || []) {
    const src = SRC.exec(block);
    const cap = CAPTION.exec(block);
    if (src && cap) captions[src[1]] = unquote(cap[1]);
  }
  return { settings, captions };
};
const readNumber = (text, key) => {
  const m = new RegExp('^[ \\t]*' + key + '[ \\t]*:[ \\t]*([0-9]+(?:[.][0-9]+)?)', 'm').exec(text);
  return m ? m[1] : null;
};

// 按文件名里的数字大小排序：DSC2 < DSC10
const naturalKey = (name) => name.toLowerCase().split(/([0-9]+)/).map((t) => (/^[0-9]+$/.test(t) ? Number(t) : t));
const byNatural = (a, b) => {
  const ka = naturalKey(a);
  const kb = naturalKey(b);
  for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
    const x = ka[i];
    const y = kb[i];
    if (x === y) continue;
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    return typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : 1;
  }
  return 0;
};

function scanDir(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => EXTS.test(name) && !name.startsWith('.') && fs.statSync(path.join(dir, name)).isFile())
      .sort(byNatural);
  } catch (e) {
    return []; // 文件夹不存在
  }
}

// 用哪个文件夹的照片：photos 里有照片就用它；没有（刚下载下来、还没放自己的照片）就先用示例照片
function pickSource() {
  const files = scanDir(PHOTO_DIR);
  if (files.length) return { dir: PHOTO_DIR, prefix: 'photos/', files, sample: false };
  const sample = scanDir(SAMPLE_DIR);
  if (sample.length) return { dir: SAMPLE_DIR, prefix: encodeURIComponent(SAMPLE_DIRNAME) + '/', files: sample, sample: true };
  return { dir: PHOTO_DIR, prefix: 'photos/', files, sample: false };
}

// 生成清单内容：photos 是文件名数组（已经排好序）
function buildList(photos) {
  const source = photos ? { dir: PHOTO_DIR, prefix: 'photos/', files: photos, sample: false } : pickSource();
  const files = source.files;
  let old = '';
  let settings = {};
  let captions = {};
  try {
    old = fs.readFileSync(LIST_FILE, 'utf8');
    ({ settings, captions } = readOld(old));
  } catch (e) {
    /* 首次运行，或者旧文件读不了：全部用默认值 */
  }
  const title = 'title' in settings ? settings.title : 'Merry Christmas';
  const subtitle = 'subtitle' in settings ? settings.subtitle : '把回忆交给冬夜的风';
  const maxText = readNumber(old, 'maxPhotos') || '50';
  const maxPhotos = Math.max(1, Number(maxText) || 50);

  const used = files.slice(0, maxPhotos);
  const lines = [
    '/* ==========================================================',
    ' * 照片清单 —— 这个文件由「更新照片清单.bat」自动生成，不用手动改。',
    ' *',
    ' * 换照片的步骤：',
    ' *   1. 把照片放进 photos 文件夹（不想要的删掉或移走）',
    ' *   2. 双击「更新照片清单.bat」（或者直接双击「打开圣诞树.bat」，它会顺手更新）',
    ' *   3. 刷新网页',
    ' *',
    ' * 也可以在网页里点左上角「更换照片」，或者把照片/整个文件夹拖进网页。',
    ' *',
    ' * photos 文件夹里没有照片时，会先用「示例照片」文件夹里的示例照片。',
    ' *',
    ' * 想给某张照片配一句话：在它那一行的 } 前面加上   , caption: "要写的话"',
    ' *   重新生成清单时说明会保留。',
    ' *',
    ' * 标题、副标题、照片上限可以改（改完刷新网页即可，再运行本工具也会保留）：',
    ' * ========================================================== */',
    'window.PHOTO_TREE = {',
    '  title: ' + JSON.stringify(title) + ',',
    '  subtitle: ' + JSON.stringify(subtitle) + ',',
    '  maxPhotos: ' + maxPhotos + ',',
  ];
  lines.push('  photos: [');
  for (const name of used) {
    const src = source.prefix + encodeURIComponent(name);
    const caption = captions[src];
    lines.push(
      caption === undefined
        ? '    { src: "' + src + '" },'
        : '    { src: "' + src + '", caption: ' + JSON.stringify(caption) + ' },',
    );
  }
  lines.push('  ],', '};');
  const total = used.reduce((s, n) => s + fs.statSync(path.join(source.dir, n)).size, 0);
  return { text: lines.join('\n') + '\n', files, used, maxPhotos, total, sample: source.sample };
}

// 把清单写进 photos.js；返回这次扫描到的信息
function writeList() {
  const r = buildList();
  fs.writeFileSync(LIST_FILE, r.text, 'utf8');
  return r;
}

if (require.main === module) {
  const r = writeList();
  if (r.sample) {
    console.log('photos 文件夹里没有照片，先用「示例照片」里的 ' + r.files.length + ' 张（上限 ' + r.maxPhotos + ' 张）。');
    console.log('把照片放进 photos 文件夹再运行一次，就换成你自己的照片。');
  } else {
    console.log('photos 文件夹里找到 ' + r.files.length + ' 张图片，已写入 photos.js（上限 ' + r.maxPhotos + ' 张）。');
  }
  r.used.slice(0, 8).forEach((name) => console.log('  - ' + name));
  if (r.used.length > 8) console.log('  ... 还有 ' + (r.used.length - 8) + ' 张');
  if (r.files.length > r.maxPhotos) console.log('注意：超过上限 ' + r.maxPhotos + ' 张，后面的 ' + (r.files.length - r.maxPhotos) + ' 张没有列入。');
  if (!r.files.length) console.log('没有找到图片：请把 jpg / png / webp 照片放进 photos 文件夹。');
  if (r.total > 60 * 1024 * 1024) {
    console.log('提示：这些照片共 ' + Math.round(r.total / 1048576) + ' MB。本机看没问题；如果要发给别人或放到网上，建议先压缩到每张 1MB 以内。');
  }
}

module.exports = { buildList, writeList };
