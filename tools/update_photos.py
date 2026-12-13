# -*- coding: utf-8 -*-
"""扫描 photos 文件夹里的图片，自动生成照片清单 photos.js（标题等设置原样保留）。

用法：双击「更新照片清单.bat」，或者在命令行运行  python tools/update_photos.py
"""
import json
import os
import re
import sys
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PHOTO_DIR = os.path.join(ROOT, "photos")
SAMPLE_DIRNAME = "示例照片"
SAMPLE_DIR = os.path.join(ROOT, SAMPLE_DIRNAME)  # photos 里没有照片时，先用这里的示例照片
LIST_FILE = os.path.join(ROOT, "photos.js")
EXTS = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif")

# 匹配   key: "字符串"   （字符串里允许转义的引号和反斜杠）
SETTING = re.compile(r'^[ \t]*(\w+)[ \t]*:[ \t]*"((?:[^"\x5c]|\x5c.)*)"', re.M)
ENTRY = re.compile(r"\{[^{}]*\}")
SRC = re.compile(r'\bsrc[ \t]*:[ \t]*"([^"]+)"')
CAPTION = re.compile(r'\bcaption[ \t]*:[ \t]*"((?:[^"\x5c]|\x5c.)*)"')
BLOCK_COMMENT = re.compile(r"/\*[\s\S]*?\*/")


def unquote(s):
    try:
        return json.loads('"' + s + '"')
    except ValueError:
        return s


def natural_key(name):
    # 按文件名里的数字大小排序：DSC2 < DSC10
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", name)]


def read_old(text):
    """从旧的 photos.js 里读出标题等设置，以及手工写过的照片说明（按路径对应）。"""
    settings, captions = {}, {}
    body = BLOCK_COMMENT.sub("", text)  # 注释里的示例不算
    for m in SETTING.finditer(body):
        settings.setdefault(m.group(1), unquote(m.group(2)))
    for block in ENTRY.findall(body):
        src, cap = SRC.search(block), CAPTION.search(block)
        if src and cap:
            captions[src.group(1)] = unquote(cap.group(1))
    return settings, captions


def read_number(text, key):
    m = re.search(r"^[ \t]*" + key + r"[ \t]*:[ \t]*(\d+(?:\.\d+)?)", text, re.M)
    return m.group(1) if m else None


def scan_dir(d):
    files = []
    if os.path.isdir(d):
        for name in os.listdir(d):
            p = os.path.join(d, name)
            if os.path.isfile(p) and name.lower().endswith(EXTS) and not name.startswith("."):
                files.append(name)
    files.sort(key=natural_key)
    return files


def scan_photos():
    return scan_dir(PHOTO_DIR)


def pick_source():
    """用哪个文件夹的照片：photos 里有照片就用它；没有（刚下载下来、还没放自己的照片）就先用示例照片。

    返回 (文件夹, 清单里路径的前缀, 文件名列表, 是不是示例照片)。
    """
    files = scan_dir(PHOTO_DIR)
    if files:
        return PHOTO_DIR, "photos/", files, False
    sample = scan_dir(SAMPLE_DIR)
    if sample:
        return SAMPLE_DIR, quote(SAMPLE_DIRNAME) + "/", sample, True
    return PHOTO_DIR, "photos/", files, False


def build_list(photos=None):
    """生成清单内容。photos 是排好序的文件名列表，不传就现扫 photos 文件夹（里面没有照片时用示例照片）。"""
    if photos is None:
        src_dir, prefix, files, sample = pick_source()
    else:
        src_dir, prefix, files, sample = PHOTO_DIR, "photos/", photos, False
    settings, captions, old_text = {}, {}, ""
    if os.path.exists(LIST_FILE):
        try:
            with open(LIST_FILE, encoding="utf-8-sig") as f:
                old_text = f.read()
            settings, captions = read_old(old_text)
        except Exception:
            settings, captions = {}, {}

    title = settings.get("title", "Merry Christmas")
    subtitle = settings.get("subtitle", "把回忆交给冬夜的风")
    max_text = read_number(old_text, "maxPhotos") or "50"
    try:
        max_photos = max(1, int(max_text))
    except ValueError:
        max_photos, max_text = 50, "50"

    js = lambda s: json.dumps(s, ensure_ascii=False)
    used = files[:max_photos]
    out = [
        "/* ==========================================================",
        " * 照片清单 —— 这个文件由「更新照片清单.bat」自动生成，不用手动改。",
        " *",
        " * 换照片的步骤：",
        " *   1. 把照片放进 photos 文件夹（不想要的删掉或移走）",
        " *   2. 双击「更新照片清单.bat」（或者直接双击「打开圣诞树.bat」，它会顺手更新）",
        " *   3. 刷新网页",
        " *",
        " * 也可以在网页里点左上角「更换照片」，或者把照片/整个文件夹拖进网页。",
        " *",
        " * photos 文件夹里没有照片时，会先用「示例照片」文件夹里的示例照片。",
        " *",
        " * 想给某张照片配一句话：在它那一行的 } 前面加上   , caption: \"要写的话\"",
        " *   重新生成清单时说明会保留。",
        " *",
        " * 标题、副标题、照片上限可以改（改完刷新网页即可，再运行本工具也会保留）：",
        " * ========================================================== */",
        "window.PHOTO_TREE = {",
        "  title: %s," % js(title),
        "  subtitle: %s," % js(subtitle),
        "  maxPhotos: %s," % max_text,
    ]
    out.append("  photos: [")
    for name in used:
        src = prefix + quote(name, safe="")
        line = '    { src: "%s"' % src
        if src in captions:
            line += ", caption: %s" % js(captions[src])
        out.append(line + " },")
    out += ["  ],", "};"]
    total = sum(os.path.getsize(os.path.join(src_dir, n)) for n in used)
    return {"text": "\n".join(out) + "\n", "files": files, "used": used, "max": max_photos, "total": total, "sample": sample}


def write_list():
    r = build_list()
    with open(LIST_FILE, "w", encoding="utf-8", newline="\n") as f:
        f.write(r["text"])
    return r


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    r = write_list()
    files, used, max_photos = r["files"], r["used"], r["max"]
    if r["sample"]:
        print("photos 文件夹里没有照片，先用「示例照片」里的 %d 张（上限 %d 张）。" % (len(files), max_photos))
        print("把照片放进 photos 文件夹再运行一次，就换成你自己的照片。")
    else:
        print("photos 文件夹里找到 %d 张图片，已写入 photos.js（上限 %d 张）。" % (len(files), max_photos))
    for name in used[:8]:
        print("  - " + name)
    if len(used) > 8:
        print("  ... 还有 %d 张" % (len(used) - 8))
    if len(files) > max_photos:
        print("注意：超过上限 %d 张，后面的 %d 张没有列入。" % (max_photos, len(files) - max_photos))
    if not files:
        print("没有找到图片：请把 jpg / png / webp 照片放进 photos 文件夹。")
    if r["total"] > 60 * 1024 * 1024:
        print("提示：这些照片共 %.0f MB。本机看没问题；如果要发给别人或放到网上，建议先压缩到每张 1MB 以内。" % (r["total"] / 1048576.0))


if __name__ == "__main__":
    main()
