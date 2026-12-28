# 粒子圣诞树 · Particle Christmas Tree

一棵用近九万个发光粒子组成的圣诞树。双击一下，冬夜的风把整棵树吹散成一片流转的光涡，照片在光涡前错落排开，像一本可以翻的相册；再双击，粒子又聚拢成树。支持鼠标、触屏，还能用手势控制（握拳、张开手掌、伸食指）。

纯原生 JavaScript + WebGL + Canvas 2D：没有框架，没有构建步骤，没有任何 npm 依赖。

![圣诞树](docs/screenshots/tree.jpg)

| 照片展示 | 看大图 |
| --- | --- |
| ![照片展示](docs/screenshots/gallery.jpg) | ![看大图](docs/screenshots/photo.jpg) |

## 功能

- **圣诞树**：彩灯一圈圈绕着树亮着，枝叶间挂着彩色装饰球，顶上一颗星星；停一会儿会自动慢慢环绕，可以放大、旋转、移动画面。
- **照片展示**：树被风吹散，粒子变成一片倾斜转动的光涡；照片沿着起伏的线高低错落地排开，正中一张最大，左右滑着一张张看。
- **照片卡片按照片的形状来**：横着拍的照片卡片就宽，竖着拍的就窄，整张照片印在相纸上，不裁边；特别长、特别宽的（很长的截图、全景）缩在相纸中间、留边。
- **看大图**：点正中那张照片，整张卡片放到差不多占满画面高度，四个角都在屏幕里。
- **手势控制**：用摄像头认手势，不用碰鼠标键盘。画面只在本机的浏览器里识别，不会上传。
- **冬季夜景**：渐变的夜空、月亮、闪烁的星星、飘雪。
- **换照片很省事**：把照片放进文件夹，或者直接拖进页面；可以给每张照片配一句话。

## 快速开始

**Windows**

1. 点右上角 **Code → Download ZIP**，解压（或者 `git clone`）。
2. 双击 `打开圣诞树.bat`。它会更新照片清单、启动一个只在本机运行的小服务器，再用默认浏览器打开页面。
3. 想用自己的照片：把它们放进 `photos` 文件夹，刷新网页。

需要 Node.js 或 Python 其中一个。两者都没有时，脚本会直接用浏览器打开 `index.html`，只是不能自动更新照片清单，也不能用手势控制。

**其它系统，或者不想用脚本**

```bash
cd christmas-tree
python3 -m http.server 8080     # 换成任意静态服务器都行
# 浏览器打开 http://localhost:8080/
```

手边没有服务器时，也可以直接用浏览器打开 `index.html`，功能基本都在，只是不能用手势控制。

需要支持 WebGL 的现代浏览器（Chrome、Edge、Firefox、Safari）。手势控制建议用 Chrome 或 Edge（只在 Chrome 里测试过）。

## 操作

| 操作 | 效果 |
| --- | --- |
| **双击画面**（触屏是双击屏幕） | 圣诞树 ⇄ 照片展示；看大图时双击直接回圣诞树 |
| 滚轮 / 双指捏合 | 放大缩小 |
| 拖动 | 旋转；圣诞树形态下按住 `空格` 再拖动是移动画面 |
| 照片展示里：左右拖动 / 滚轮 / `←` `→` | 切换照片（往左是下一张） |
| 点正中那张照片 | 放大看 |
| `Esc` | 一层一层往回退：看大图 → 照片展示 → 圣诞树 |

## 手势控制

<table>
<tr>
<td width="270"><img src="docs/screenshots/gesture.jpg" alt="手势控制的小窗：手停在右边，照片不停地往右翻" /></td>
<td>

点左上角「手势控制」，允许使用摄像头，右下角会出现一个镜像的小窗，里面画出手的骨架。

| 手势 | 效果 |
| --- | --- |
| 握拳 | 回到圣诞树 |
| 张开手掌 | 变成照片展示 |
| 伸出一根食指 | 看大图 |
| 手停在小窗左边 / 右边 | 照片不停地往左翻 / 往右翻 |
| 手回到中间，或者拿开 | 停下 |

小窗底部有一条轨道，左右两端是“放着就不停翻”的区域，手在哪一段，那一段就亮起来。手势要保持约 0.3 秒才生效，手从镜头前经过不会误触发。

手势控制要用网页方式打开（`http://localhost` 或 `https`），直接打开 `index.html` 不行。`lib` 文件夹里是 Google 开源的 MediaPipe 手部识别模型（约 24MB），删掉后只是手势控制用不了，其它功能不受影响。

<sub>截图里小窗中的“摄像头画面”是用一张测试图模拟的。</sub>

</td>
</tr>
</table>

## 放自己的照片

- **方法一**：把照片放进 `photos` 文件夹（jpg / png / webp / gif / bmp），刷新网页。照片按文件名排序，默认最多展示 50 张。
- **方法二**：在页面里点「更换照片」选几张，或者把照片、整个文件夹直接拖进页面。

`photos` 文件夹一开始只有一个说明文件，这时页面会先用 `示例照片` 文件夹里的 23 张示例照片；往 `photos` 里放了照片，就自动换成你的。

给照片配一句话、改标题和数量上限、常见问题，见[使用说明](使用说明.md)。

> **注意**：`photos` 文件夹里的内容不会上传到 GitHub（已经写进 `.gitignore`），往里面放自己的照片不用担心被提交上去。

## 隐私

- 照片只在浏览器里处理，不上传，也不保存到任何服务器。
- 摄像头画面只在本机识别，不会上传。识别用的 MediaPipe 自带的“使用情况统计”已经在代码里关掉了。

## 项目结构

```
index.html            页面
photos.js             照片清单（脚本生成，也可以手动改）
js/
  app.js              主程序：三种形态的切换、交互、界面
  tree.js             圣诞树的几何和粒子（树形、彩灯、装饰球、星星、地面光）
  gl.js               WebGL 粒子渲染器和冬夜背景
  flow.js             照片展示：光涡里的照片排布
  cards.js            照片贴图
  gesture.js          手势控制的运行部分（摄像头、后台线程、小窗）
  gesture-rules.js    手势的判断规则，以及“手势 → 操作”的规则
  hand-worker.js      在后台线程里运行的手部识别
  snow.js             飘雪
  photostore.js       照片的读取、缩放和缓存
photos/               你的照片（不进仓库）
示例照片/              23 张示例照片，附图片来源
lib/                  MediaPipe Tasks Vision（手势识别用）
tools/                生成照片清单和本机服务器的脚本，Node.js 和 Python 各一份
  test/              自测（tools/test/cards.mjs：照片卡片）
打开圣诞树.bat          Windows 下一键启动
更新照片清单.bat        只更新照片清单
docs/screenshots/     README 里的截图
使用说明.md            详细的使用说明
```

## 检查有没有改坏

改过程序以后，在项目文件夹里运行（需要 Node.js 22 以上和 Chrome；装在别的地方的话，设环境变量 `CHROME` 为它的路径）：

```
node tools/test/cards.mjs
```

它用一个临时文件夹当项目，放进七种形状的测试照片，在电脑（1440×900）和手机竖屏（412×915）两种尺寸上把照片卡片量一遍：卡片的宽窄跟着照片来、照片整张印在相纸上不出框、看大图时整张卡片都在屏幕里。不动你的 `photos` 文件夹。每项打印 PASS 或 FAIL，最后一行说一共多少项、有没有没通过的。

## 许可

- 本项目的代码以 [MIT License](LICENSE) 发布。
- `lib/` 里的 MediaPipe Tasks Vision 归 Google 所有，按 [Apache License 2.0](lib/LICENSE) 使用。
- `示例照片/` 里的照片来自 Unsplash，按 [Unsplash License](https://unsplash.com/license) 使用，拍摄者名单见[图片来源](示例照片/图片来源.md)。

---

## English

**Particle Christmas Tree** — a Christmas tree made of ~90,000 glowing particles. Double-click and a gust of wind scatters the tree into a slowly turning vortex of light, with your photos floating in front of it; double-click again and it reforms. Built with vanilla JavaScript, WebGL and Canvas 2D — no frameworks, no build step, no dependencies.

**Features** · three forms (tree / photo gallery / single photo) · polaroid cards that follow each photo's shape (the whole photo, never cropped) · mouse, touch and hand-gesture control (fist / open palm / index finger, recognised with MediaPipe) · winter night scene with falling snow · runs entirely in the browser; nothing is uploaded.

**Quick start** · Download the ZIP or clone the repository. On Windows, double-click `打开圣诞树.bat`. Elsewhere, serve the folder with any static server (for example `python3 -m http.server`) and open it in a browser. Put your own photos into `photos/` — that folder is git-ignored, so they are never committed; until you do, 23 sample photos are shown.

**Controls** · Double-click toggles tree ⇄ gallery · click the centre photo to enlarge it (the whole card fits on screen) · `Esc` steps back · wheel / pinch to zoom · drag to rotate (hold `Space` to pan) · arrow keys, wheel or drag to move between photos.

**Tests** · `node tools/test/cards.mjs` (Node.js 22+ and Chrome) checks the photo cards on desktop and phone-sized viewports.

**Gestures** (Chrome or Edge, served over http/https) · click the top-left gesture button and allow camera access: fist = back to the tree, open palm = gallery, index finger = enlarged photo; hold your hand at the left or right edge of the preview to keep flipping. Video is processed on-device and never uploaded.

**License** · Code: MIT. Bundled MediaPipe: Apache-2.0. Sample photos: Unsplash License — see the credits file. The interface is in Chinese; see [使用说明.md](使用说明.md) for the full manual.
