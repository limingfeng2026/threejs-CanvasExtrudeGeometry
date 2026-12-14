# threejs-CanvasExtrudeGeometry

**Whatever you draw on a canvas is the shape you get.** Feed it a string or a canvas you scribbled on; get back a single white `BufferGeometry` with real holes and bevels.

- **No font files, no `typeface.json`.** Strings go through the browser's own font stack, so CJK works out of the box.
- **One input, one set of knobs.** A string and a canvas share the same parameters; there is no second API.
- **Contours, not pixels.** The alpha channel is traced into polygons, simplified, then handed to `ExtrudeGeometry`, so walls and bevels are real geometry.
- **Holes stay holes.** A closed transparent region becomes a genuine hole you can see through.
- **One 0–1 UV per contour.** A texture tiles each glyph or shape on its own instead of stretching across the whole bounding box.

Live demo: <https://limingfeng2026.github.io/threejs-CanvasExtrudeGeometry/>

## Install

### npm

```bash
npm install three-canvas-extrude three
```

`three` is a peer dependency (`>= 0.150`). Install it yourself so the project does not end up with two copies of three.

With Vite / Webpack / Rollup, import the ESM build straight from the package name:

```js
import * as THREE from 'three';
import { CanvasExtrudeGeometry } from 'three-canvas-extrude';

const geo = new CanvasExtrudeGeometry('Hello Three.js', { size: 1.2, depth: 0.2 });
```

If you want to edit the plugin itself, import the source instead of the build output: `three-canvas-extrude/src`.

### CDN / plain `<script>`

For pages without a bundler, use the UMD build. The global is `CanvasExtrudeGeometry`, and three is read from `globalThis.THREE`:

```html
<script src="https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/three-canvas-extrude/dist/three-canvas-extrude.min.js"></script>
<script>
  const geo = new CanvasExtrudeGeometry('Hello', { depth: 0.2 });
  scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff })));
</script>
```

### Copy the source

If you would rather not install a package and not use a CDN, copy `src/CanvasExtrudeGeometry.js` into your project, or take the two files in `dist/`. Its only dependency is `three`.

## Usage

```js
import * as THREE from 'three';
import { CanvasExtrudeGeometry } from 'three-canvas-extrude';

// 1. Pass a string
const geo = new CanvasExtrudeGeometry('threejs', { size: 1.6, depth: 0.16, bevel: 0.01 });
scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 })));
```

```js
// 2. Pass a canvas you drew on
const pad = document.createElement('canvas');
pad.width = pad.height = 512;
const ctx = pad.getContext('2d');
ctx.fillStyle = '#fff';
ctx.beginPath();
ctx.arc(256, 256, 200, 0, Math.PI * 2);
ctx.fill();
ctx.globalCompositeOperation = 'destination-out'; // punch the eyes out
ctx.beginPath();
ctx.arc(190, 210, 28, 0, Math.PI * 2);
ctx.arc(322, 210, 28, 0, Math.PI * 2);
ctx.fill();

const face = new CanvasExtrudeGeometry(pad, { depth: 0.3, simplify: 0.4 });
```

Only the **alpha** channel is read: paint in any colour you like, but the canvas must start transparent. Filling the background with a colour traces it as one solid block.

## Parameters

| Option | Default | Description |
| --- | --- | --- |
| `font` | system sans 700 | Font shorthand. Only the `px` part is overridden by `precision`. |
| `size` | `1` | World-space height of the content, measured from the contour bounds, not the canvas size. |
| `depth` | `0.2` | Extrusion depth. `0` gives a flat, double-sided sheet. |
| `precision` | auto | Glyph raster px. Leave it out and it is derived per line: sharpest px the pixel budget allows. Higher is smoother and slower. |
| `autoPrecision` | `true` | Derive `precision` from the text instead of using a fixed number. |
| `perGlyph` | `'auto'` | `'auto'` re-rasterises each glyph when a line cannot keep strokes above `minGlyphPx`; `false` always traces the whole line; `true` always goes per glyph. |
| `minGlyphPx` | `96` | Minimum glyph height in traced pixels. Below this, `perGlyph: 'auto'` switches to per-glyph rasters. |
| `maxPrecision` | `1024` | Ceiling for the auto-derived `precision`. |
| `simplify` | `0.5` | Contour simplification tolerance. Raise it for shaky hand-drawn lines. |
| `smooth` | `0` | Contour smoothing iterations. |
| `bevel` | `0` | Bevel size. `0` means no bevel. |
| `bevelSegments` | `2` | Bevel segments. |
| `groups` | `false` | When `true` the constructor returns an array with one geometry per outer contour; when `false` everything is merged into a single geometry. |
| `lineHeight` | `1.45` | Line advance for multi-line text. |
| `threshold` | `0.5` | Alpha threshold. Lower it to keep thin strokes. |

Small text is a raster problem, not a parameter problem: glyphs are traced from pixels, so a long line squeezed into the canvas budget loses stroke detail. Two things happen automatically.

1. **Precision is derived per line.** `sharpPx()` measures the string and returns the sharpest px that still fits the 900k-pixel budget, so short text gets more detail than the default ever did.
2. **Long lines fall back to per-glyph rasters.** When that px would leave glyphs under `minGlyphPx` tall, the line is rasterised one character at a time (each with its own full-resolution canvas) and then merged. You still get **one** `BufferGeometry` — the split is an internal detail, reported as `geometry.userData.mode === 'per-glyph'`.

```js
const geo = new CanvasExtrudeGeometry('The quick brown fox jumps over the lazy dog');
geo.userData.mode;        // 'per-glyph' — traced per character, merged into one geometry
geo.userData.precision;   // px actually used
geo.parameters;           // same as before
```

Pass `{ perGlyph: false }` to keep the old single-canvas behaviour, or `{ perGlyph: true }` to force the split.

With `groups: true` the constructor returns `Geometry[]`; assemble them with a `THREE.Group` or a material array. Otherwise you get one `BufferGeometry`, and its `geometry.groups` already splits the contours into material slots, so a material array colours it per contour.

## Compatibility

- three `>= 0.150`, with both ESM and UMD builds.
- In the browser it uses `document.createElement('canvas')`; in Node it looks for `OffscreenCanvas`, so bring your own canvas implementation (the tests use `@napi-rs/canvas`).
- It runs on phones. Keep `precision` at or below 512 there.

## Development

```bash
npm install
npm test          # 16 geometry cases
```

## License

MIT