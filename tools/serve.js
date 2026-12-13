// 本机用的静态服务器：node tools/serve.js [端口]
// 由「打开圣诞树.bat」调用。只监听本机 127.0.0.1，局域网里的其它设备访问不到。
// photos.js 每次请求都现扫一遍 photos 文件夹，所以放进新照片后刷新网页就能看到。
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { buildList } = require('./update_photos.js');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.argv[2]) || 8791;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', // 手势识别引擎（lib 文件夹）用的是模块脚本
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream', // 手部识别模型
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

http
  .createServer((req, res) => {
    let p;
    try {
      p = decodeURIComponent(req.url.split('?')[0]);
    } catch (e) {
      p = '/';
    }
    if (p.endsWith('/')) p += 'index.html';

    // 照片清单：每次都按 photos 文件夹里现在的内容生成
    if (p === '/photos.js') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
      return res.end(buildList().text);
    }

    const file = path.normalize(path.join(ROOT, p));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const mtime = st.mtime.toUTCString();
      // 浏览器带着上次的时间来问“变了吗”：没变就回 304，不用再把整个文件发一遍
      if (req.headers['if-modified-since'] === mtime) {
        res.writeHead(304, { 'Last-Modified': mtime });
        return res.end();
      }
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': st.size,
        'Last-Modified': mtime,
        'Cache-Control': 'no-cache', // 每次都跟服务器确认一下有没有更新；没更新就继续用浏览器缓存
      });
      fs.createReadStream(file).pipe(res);
    });
  })
  .on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log('端口 ' + PORT + ' 已经被占用：可能圣诞树已经开着了，直接刷新浏览器里的页面即可。');
      console.log('如果打不开，请关掉占用这个端口的程序后重试。');
    } else {
      console.log('启动失败：' + err.message);
    }
    process.exit(0);
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log('圣诞树已启动： http://127.0.0.1:' + PORT + '/index.html');
    console.log('往 photos 文件夹里放了新照片后，刷新网页就能看到。');
    console.log('保持这个窗口开着；关掉它圣诞树就停止了。');
  });
