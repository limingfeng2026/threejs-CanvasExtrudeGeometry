# threejs-CanvasExtrudeGeometry

**在 canvas 上画什么，就挤出什么形状。** 一条字符串、一张随手画的画布，进来；一块带洞、带倒角的白膜 `BufferGeometry`，出去。

- **不需要字体文件，不需要 `typeface.json`。** 传字符串时走浏览器自己的字体栈，中文 / 日文 / 韩文开箱即用。
- **一种输入，一套参数。** 字符串和画布共用同一组参数，没有两套 API。
- **轮廓不是像素。** 先把 alpha 通道描成多边形，再简化、再 `ExtrudeGeometry`，所以墙面和倒角都是真几何。
- **洞还是洞。** 封闭的透明区域会变成真正的孔，能透视过去。
- **每个字/每块轮廓一套 0~1 的 UV。** 贴图不会因为整体尺寸变化而错位。

在线案例：<https://limingfeng2026.github.io/threejs-CanvasExtrudeGeometry/>

## 安装

### npm

```bash
npm install three-canvas-extrude three
```

`three` 是 peer 依赖（`>= 0.150`），请自己装一份，别让项目里出现两个 three 实例。

Vite / Webpack / Rollup 这类打包器直接用 ESM，包名就能引：

```js
import * as THREE from 'three';
import { CanvasExtrudeGeometry } from 'three-canvas-extrude';

const geo = new CanvasExtrudeGeometry('你好 Three.js', { size: 1.2, depth: 0.2 });
```

想改插件源码本身，可以绕过构建产物直接引源文件：`three-canvas-extrude/src`。

### CDN / 直接 `<script>`

不打包的页面用 UMD 构建，全局变量 `CanvasExtrudeGeometry`，从 `globalThis.THREE` 取 three：

```html
<script src="https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/three-canvas-extrude/dist/three-canvas-extrude.min.js"></script>
<script>
  const geo = new CanvasExtrudeGeometry('你好', { depth: 0.2 });
  scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff })));
</script>
```

### 手抄

不想装包也不想用 CDN，就把 `src/CanvasExtrudeGeometry.js` 拷进项目，或者拿 `dist/` 里的两个文件——它唯一的依赖是 `three`。

## 用法

```js
import * as THREE from 'three';
import { CanvasExtrudeGeometry } from 'three-canvas-extrude';

// 1. 直接传字符串
const geo = new CanvasExtrudeGeometry('threejs', { size: 1.6, depth: 0.16, bevel: 0.01 });
scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 })));
```

```js
// 2. 传一张自己画的画布
const pad = document.createElement('canvas');
pad.width = pad.height = 512;
const ctx = pad.getContext('2d');
ctx.fillStyle = '#fff';
ctx.beginPath();
ctx.arc(256, 256, 200, 0, Math.PI * 2);
ctx.fill();
ctx.globalCompositeOperation = 'destination-out'; // 挖眼睛
ctx.beginPath();
ctx.arc(190, 210, 28, 0, Math.PI * 2);
ctx.arc(322, 210, 28, 0, Math.PI * 2);
ctx.fill();

const face = new CanvasExtrudeGeometry(pad, { depth: 0.3, simplify: 0.4 });
```

只读 **alpha** 通道：随便用什么颜色画都行，但画布底色必须是透明的。提前铺满背景会被描成一整块实心。

## 参数

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `font` | 系统黑体 700 | 字体简写，只有 `px` 部分会被 `precision` 覆盖 |
| `size` | `1` | 内容最高处的世界尺寸（按轮廓包围盒算，不是画布尺寸） |
| `depth` | `0.2` | 挤出厚度，`0` 就是一张双面片 |
| `precision` | `640` | 描边分辨率，越高越细腻、越慢 |
| `simplify` | `0.5` | 轮廓简化容差，抖动的手绘线可以调大 |
| `smooth` | `0` | 轮廓平滑迭代次数 |
| `bevel` | `0` | 倒角大小，`0` 表示不倒角 |
| `bevelSegments` | `2` | 倒角分段 |
| `groups` | `false` | `true` 时按外轮廓拆成几何数组返回，`false` 合并成一整块 |
| `lineHeight` | `1.45` | 多行文字的行走高度 |
| `threshold` | `0.5` | alpha 阈值，低一点能留住细线 |

`groups: true` 时构造函数返回 `Geometry[]`，用 `THREE.Group` 或材质数组自己组装；默认返回单块 `BufferGeometry`，`geometry.groups` 里按轮廓分了材质槽，可以直接喂材质数组上色。

## 兼容性

- three `>= 0.150`，ESM / UMD 都有构建产物。
- 浏览器里用 `document.createElement('canvas')`，Node 里自动找 `OffscreenCanvas`——但 Node 端要自己装 canvas 实现（测试用 `@napi-rs/canvas`）。
- 手机上跑得动，`precision` 建议压到 512 以下。

## 开发

```bash
npm install
npm test          # 13 个几何用例
```

## License

MIT