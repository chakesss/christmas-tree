# -*- coding: utf-8 -*-
"""本机用的静态服务器（没装 Node.js 时的备选）：python tools/serve.py [端口]

由「打开圣诞树.bat」调用。只监听本机 127.0.0.1，局域网里的其它设备访问不到。
photos.js 每次请求都现扫一遍 photos 文件夹，所以放进新照片后刷新网页就能看到。
"""
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

sys.dont_write_bytecode = True  # 不在 tools 里留下 __pycache__ 文件夹
import update_photos

PORT = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 8791
LIST_PATH = "/photos.js"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # 项目根目录


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        if urlsplit(self.path).path == LIST_PATH:
            body = update_photos.build_list()["text"].encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self._cache_set = True
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def end_headers(self):
        # 每次都跟服务器确认一下文件有没有更新；没更新就走 304，继续用浏览器缓存
        if not getattr(self, "_cache_set", False):
            self.send_header("Cache-Control", "no-cache")
            self._cache_set = True
        super().end_headers()

    def list_directory(self, path):
        # 不提供文件夹列表（和 Node 版保持一致）
        self.send_error(404, "Not found")
        return None

    def log_message(self, *args):
        pass


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    Handler.extensions_map[".js"] = "application/javascript; charset=utf-8"
    Handler.extensions_map[".mjs"] = "text/javascript; charset=utf-8"  # 手势识别引擎用的是模块脚本
    Handler.extensions_map[".wasm"] = "application/wasm"
    Handler.extensions_map[".task"] = "application/octet-stream"  # 手部识别模型
    Handler.extensions_map[".html"] = "text/html; charset=utf-8"
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError as e:
        print("端口 %d 启动失败：%s" % (PORT, e))
        print("可能圣诞树已经开着了，直接刷新浏览器里的页面即可。")
        return
    print("圣诞树已启动： http://127.0.0.1:%d/index.html" % PORT)
    print("往 photos 文件夹里放了新照片后，刷新网页就能看到。")
    print("保持这个窗口开着；关掉它圣诞树就停止了。")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
