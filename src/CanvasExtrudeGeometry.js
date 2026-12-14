/**
 * CanvasExtrudeGeometry
 * Extrudes a string of text, or any canvas you have drawn on, into a single white
 * BufferGeometry. No colors, no materials, no scene objects.
 *
 *   new CanvasExtrudeGeometry('threejs', { size: 1.6, depth: 0.16, bevel: 0.01 });
 *   new CanvasExtrudeGeometry(canvas, { depth: 0.3 });
 *
 * With `groups: true` the constructor returns an array of geometries instead.
 */
import {
	BufferAttribute,
	BufferGeometry,
	ExtrudeGeometry,
	Path,
	Shape,
	ShapeGeometry,
	Vector2
} from 'three';

// Marching squares over the alpha mask: one segment wherever a cell edge crosses the threshold.
function traceAlpha(A, W, H, t) {
	const segs = [];
	const push = (x1, y1, x2, y2) => segs.push([x1, y1, x2, y2]);
	const k = (a, b) => {
		const d = b - a;
		return Math.abs(d) < 1e-9 ? 0.5 : (t - a) / d;
	};
	for (let y = 0; y < H - 1; y++) {
		for (let x = 0; x < W - 1; x++) {
			const a = A[y * W + x], b = A[y * W + x + 1], c = A[(y + 1) * W + x + 1], d = A[(y + 1) * W + x];
			const idx = (a > t ? 1 : 0) | (b > t ? 2 : 0) | (c > t ? 4 : 0) | (d > t ? 8 : 0);
			if (!idx || idx === 15) continue;
			const tp = [x + k(a, b), y], rt = [x + 1, y + k(b, c)], bt = [x + k(d, c), y + 1], lf = [x, y + k(a, d)];
			const mid = (a + b + c + d) / 4 > t;
			switch (idx) {
				case 1: push(tp[0], tp[1], lf[0], lf[1]); break;
				case 2: push(rt[0], rt[1], tp[0], tp[1]); break;
				case 3: push(rt[0], rt[1], lf[0], lf[1]); break;
				case 4: push(bt[0], bt[1], rt[0], rt[1]); break;
				case 5:
					if (mid) { push(tp[0], tp[1], rt[0], rt[1]); push(bt[0], bt[1], lf[0], lf[1]); } else { push(tp[0], tp[1], lf[0], lf[1]); push(bt[0], bt[1], rt[0], rt[1]); }
					break;
				case 6: push(bt[0], bt[1], tp[0], tp[1]); break;
				case 7: push(bt[0], bt[1], lf[0], lf[1]); break;
				case 8: push(lf[0], lf[1], bt[0], bt[1]); break;
				case 9: push(tp[0], tp[1], bt[0], bt[1]); break;
				case 10:
					if (mid) { push(tp[0], tp[1], lf[0], lf[1]); push(rt[0], rt[1], bt[0], bt[1]); } else { push(tp[0], tp[1], rt[0], rt[1]); push(lf[0], lf[1], bt[0], bt[1]); }
					break;
				case 11: push(rt[0], rt[1], bt[0], bt[1]); break;
				case 12: push(lf[0], lf[1], rt[0], rt[1]); break;
				case 13: push(tp[0], tp[1], rt[0], rt[1]); break;
				case 14: push(lf[0], lf[1], tp[0], tp[1]); break;
			}
		}
	}
	return stitch(segs);
}

// At a junction take the straightest continuation, otherwise two strokes merge into a self-intersecting loop.
function stitch(segs) {
	const K = (p) => Math.round(p[0] * 64) + ',' + Math.round(p[1] * 64);
	const adj = {}, items = [];
	segs.forEach((s, i) => {
		const a = [s[0], s[1]], b = [s[2], s[3]];
		items.push({ a, b, used: false });
		(adj[K(a)] || (adj[K(a)] = [])).push({ i, from: a, to: b });
		(adj[K(b)] || (adj[K(b)] = [])).push({ i, from: b, to: a });
	});
	const turn = (dir, from, to) => {
		const dx = to[0] - from[0], dy = to[1] - from[1];
		return Math.abs(Math.atan2(dir[0] * dy - dir[1] * dx, dir[0] * dx + dir[1] * dy));
	};
	const loops = [];
	for (let i = 0; i < items.length; i++) {
		if (items[i].used) continue;
		items[i].used = true;
		const pts = [items[i].a, items[i].b];
		let guard = 0;
		while (guard++ < 200000) {
			const tail = pts[pts.length - 1], prev = pts[pts.length - 2];
			if (pts.length > 3 && K(tail) === K(pts[0])) break;
			const dx = tail[0] - prev[0], dy = tail[1] - prev[1], len = Math.hypot(dx, dy) || 1e-9;
			const dir = [dx / len, dy / len];
			const cands = (adj[K(tail)] || []).filter((c) => !items[c.i].used);
			if (!cands.length) break;
			let best = cands[0], bestS = Infinity;
			cands.forEach((c) => {
				const s = turn(dir, c.from, c.to);
				if (s < bestS) { bestS = s; best = c; }
			});
			items[best.i].used = true;
			pts.push(best.to);
		}
		const last = pts[pts.length - 1];
		if (Math.abs(last[0] - pts[0][0]) < 1e-6 && Math.abs(last[1] - pts[0][1]) < 1e-6) pts.pop();
		if (pts.length > 8) loops.push(pts);
	}
	return loops;
}

// Douglas-Peucker.
function simplify(pts, eps) {
	if (pts.length < 4) return pts;
	const keep = new Array(pts.length).fill(false), stack = [[0, pts.length - 1]];
	keep[0] = keep[pts.length - 1] = true;
	while (stack.length) {
		const [i0, i1] = stack.pop();
		const p0 = pts[i0], p1 = pts[i1];
		const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy) || 1e-9;
		let maxD = -1, idx = -1;
		for (let i = i0 + 1; i < i1; i++) {
			const d = Math.abs((pts[i][0] - p0[0]) * dy - (pts[i][1] - p0[1]) * dx) / len;
			if (d > maxD) { maxD = d; idx = i; }
		}
		if (maxD > eps && idx > 0) { keep[idx] = true; stack.push([i0, idx], [idx, i1]); }
	}
	return pts.filter((_, i) => keep[i]);
}

function simplifyClosed(pts, eps) {
	if (pts.length < 8) return pts;
	let far = 0, fd = -1;
	for (let i = 1; i < pts.length; i++) {
		const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
		if (d > fd) { fd = d; far = i; }
	}
	const a = simplify(pts.slice(0, far + 1), eps);
	const b = simplify(pts.slice(far).concat([pts[0]]), eps);
	return a.concat(b.slice(1, -1));
}

function perimeter(pts) {
	let L = 0;
	for (let i = 0; i < pts.length; i++) {
		const a = pts[i], b = pts[(i + 1) % pts.length];
		L += Math.hypot(b[0] - a[0], b[1] - a[1]);
	}
	return L;
}

// Chaikin corner cutting, so curves stop showing pixel stair-steps.
function smoothClosed(pts, iterations) {
	let p = pts.slice();
	for (let it = 0; it < iterations; it++) {
		const out = [];
		for (let i = 0; i < p.length; i++) {
			const a = p[i], b = p[(i + 1) % p.length];
			out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
			out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
		}
		p = out;
	}
	return p;
}

function areaOf(pts) {
	let s = 0;
	for (let i = 0, n = pts.length; i < n; i++) {
		const a = pts[i], b = pts[(i + 1) % n];
		s += a[0] * b[1] - b[0] * a[1];
	}
	return s / 2;
}

function insidePoly(pt, poly) {
	const x = pt[0], y = pt[1];
	let inside = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
		if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
	}
	return inside;
}

const DEFAULT_FONT = '700 320px "PingFang SC","Microsoft YaHei","Noto Sans SC","Heiti SC",sans-serif';

function measureCanvas() {
	return createCanvas(1, 1).getContext('2d');
}

const PIXEL_BUDGET = 900000;

// Canvas box the raster would need for this text at a given glyph px.
function boxAt(text, px, font) {
	const pad = Math.round(px * 0.16) + 2;
	const probe = measureCanvas();
	probe.font = fontAt(font, px);
	const w = Math.ceil(probe.measureText(text).width) + pad * 2;
	const h = Math.ceil(px * 1.55) + pad * 2;
	return { w, h, area: w * h };
}

// Largest glyph px that still fits the pixel budget for this text.
function sharpPx(text, want, font, maxPx) {
	const cap = Math.min(maxPx, Math.max(64, want));
	if (boxAt(text, cap, font).area <= PIXEL_BUDGET) {
		// Short text can afford more detail than the caller asked for.
		let lo = cap, hi = maxPx;
		if (hi <= lo) return cap;
		let best = cap;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			if (boxAt(text, mid, font).area <= PIXEL_BUDGET) { best = mid; lo = mid + 1; } else hi = mid - 1;
		}
		return best;
	}
	let px = cap;
	for (let i = 0; i < 6; i++) {
		const b = boxAt(text, px, font);
		if (b.area <= PIXEL_BUDGET || px <= 64) return Math.max(64, px);
		px = Math.max(64, Math.floor(px * Math.sqrt(PIXEL_BUDGET / b.area)));
	}
	return Math.max(64, px);
}

// Only the px part of the font shorthand is replaced, so `precision` really drives glyph size.
function fontAt(font, px) {
	return /\d+(\.\d+)?px/.test(font) ? font.replace(/\d+(\.\d+)?px/, Math.max(1, Math.round(px)) + 'px') : font;
}

// Canvas area grows with text length; thin out the density when it blows the pixel budget.
function renderTextCanvas(text, opt) {
	const px = sharpPx(text, opt.precision, opt.font, opt.precision);
	const pad = Math.round(px * 0.16) + 2;
	const probe = measureCanvas();
	probe.font = fontAt(opt.font, px);
	const W = Math.ceil(probe.measureText(text).width) + pad * 2;
	const H = Math.ceil(px * 1.55) + pad * 2;
	const cv = createCanvas(W, H);
	const g = cv.getContext('2d');
	g.font = fontAt(opt.font, px);
	g.textBaseline = 'alphabetic';
	g.fillStyle = '#fff';
	g.fillText(text, pad, pad + px);
	return { cv, px, pad };
}

function pixels(cv) {
	const W = cv.width, H = cv.height;
	const data = cv.getContext('2d').getImageData(0, 0, W, H).data;
	const A = new Float32Array(W * H);
	for (let i = 0, n = W * H; i < n; i++) A[i] = data[i * 4 + 3] / 255;
	return { A, W, H };
}

// Pad one pixel around the mask, so a shape touching the border still closes into a loop.
function loopsFromA(A, W, H, opt) {
	const PW = W + 2, P = new Float32Array(PW * (H + 2));
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) P[(y + 1) * PW + x + 1] = A[y * W + x];
	}
	return traceAlpha(P, PW, H + 2, opt.threshold)
		.map((p) => {
			const q = p.map((v) => [v[0] - 1, v[1] - 1]);
			return simplifyClosed(q, Math.max(0.3, Math.min(opt.simplify, perimeter(q) / 60)));
		})
		.filter((p) => p.length > 3 && Math.abs(areaOf(p)) > 4);
}

// Every contour in a set shares one scale and one center, otherwise layers drift apart.
function normalizeSets(sets, opt) {
	let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
	sets.forEach((loops) => loops.forEach((p) => p.forEach((q) => {
		if (q[1] < top) top = q[1];
		if (q[1] > bottom) bottom = q[1];
		if (q[0] < left) left = q[0];
		if (q[0] > right) right = q[0];
	})));
	if (top === Infinity) return null;

	const glyphH = Math.max(1e-6, bottom - top);
	const scale = opt.scale || (opt.size / glyphH);
	const cx = (left + right) / 2;
	const base = opt.baseY == null ? bottom : opt.baseY;

	const out = sets.map((loops) => {
		const rings = loops.map((p) => {
			let pts = p.map((q) => [(q[0] - cx) * scale, (base - q[1]) * scale]);
			if (opt.smooth > 0) pts = smoothClosed(pts, opt.smooth);
			return { pts, area: Math.abs(areaOf(pts)), depth: 0 };
		});
		// Nesting depth decides what is solid and what is a hole: even levels solid, odd levels holes.
		rings.forEach((r1) => rings.forEach((r2) => {
			if (r1 !== r2 && insidePoly(r1.pts[0], r2.pts)) r1.depth++;
		}));
		const outers = rings.filter((r1) => r1.depth % 2 === 0);
		const holes = rings.filter((r1) => r1.depth % 2 === 1);
		outers.forEach((o) => { o.holes = []; });
		holes.forEach((h) => {
			let best = null;
			outers.forEach((o) => {
				if (insidePoly(h.pts[0], o.pts) && (!best || o.area < best.area)) best = o;
			});
			if (best) best.holes.push(h);
		});
		return {
			outers,
			rings: rings.length,
			points: rings.reduce((a, x) => a + x.pts.length, 0),
			area: outers.reduce((a, o) => a + o.area, 0)
		};
	});
	return { sets: out, width: (right - left) * scale, height: glyphH * scale };
}

// Trace on a downscaled copy: precision buys detail and costs time.
function resample(cv, longEdge) {
	const m = Math.max(cv.width, cv.height);
	if (m <= longEdge) return cv;
	const k = longEdge / m;
	const out = createCanvas(Math.max(8, Math.round(cv.width * k)), Math.max(8, Math.round(cv.height * k)));
	const g = out.getContext('2d');
	g.imageSmoothingEnabled = true;
	g.imageSmoothingQuality = 'high';
	g.drawImage(cv, 0, 0, out.width, out.height);
	return out;
}

// Only the alpha channel matters, which is why any fill color works on a transparent canvas.
function outlinesFromCanvas(cv, opt) {
	const px = pixels(cv);
	const loops = loopsFromA(px.A, px.W, px.H, opt);
	if (!loops.length) return null;
	const res = normalizeSets([loops], opt);
	if (!res.sets[0].outers.length) return null;
	const s = res.sets[0];
	return { outers: s.outers, rings: s.rings, points: s.points, width: res.width, height: res.height };
}

// OffscreenCanvas first, DOM canvas as the fallback.
function createCanvas(w, h) {
	if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
	if (typeof document !== 'undefined') {
		const c = document.createElement('canvas');
		c.width = w;
		c.height = h;
		return c;
	}
	throw new Error('CanvasExtrudeGeometry: needs OffscreenCanvas or a DOM canvas');
}

function norm(o) {
	return {
		font: o.font || DEFAULT_FONT,
		size: o.size == null ? 1 : o.size,
		depth: o.depth == null ? 0.2 : o.depth,
		precision: o.precision == null ? null : Math.max(64, +o.precision || 640),
		// Auto: derive the sharpest px per line, and fall back to per-glyph rasters when a line would blur.
		autoPrecision: o.autoPrecision !== false,
		perGlyph: o.perGlyph == null ? 'auto' : o.perGlyph,
		minGlyphPx: o.minGlyphPx == null ? 96 : Math.max(16, +o.minGlyphPx || 96),
		maxPrecision: o.maxPrecision == null ? 1024 : Math.min(4096, Math.max(64, +o.maxPrecision || 1024)),
		simplify: o.simplify == null ? 0.5 : o.simplify,
		smooth: o.smooth == null ? 0 : o.smooth,
		bevel: o.bevel == null ? 0 : o.bevel,
		bevelSegments: o.bevelSegments == null ? 2 : o.bevelSegments,
		groups: !!o.groups,
		lineHeight: o.lineHeight == null ? 1.45 : o.lineHeight,
		threshold: o.threshold == null ? 0.5 : o.threshold
	};
}

// One outer contour plus its holes, with the bbox its UVs are normalized against.
function shapeOf(r) {
	const shape = new Shape(r.pts.map((p) => new Vector2(p[0], p[1])));
	r.holes.forEach((h) => {
		shape.holes.push(new Path(h.pts.map((p) => new Vector2(p[0], p[1]))));
	});
	let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
	const scan = (arr) => arr.forEach((p) => {
		if (p[0] < minX) minX = p[0];
		if (p[0] > maxX) maxX = p[0];
		if (p[1] < minY) minY = p[1];
		if (p[1] > maxY) maxY = p[1];
	});
	scan(r.pts);
	r.holes.forEach((h) => scan(h.pts));
	return { shape, minX, maxX, minY, maxY };
}

// Each contour gets its own 0..1 island: bbox for caps, dominant axis plus depth for walls.
function ringUV(minX, maxX, minY, maxY, depth) {
	const w = Math.max(1e-9, maxX - minX);
	const h = Math.max(1e-9, maxY - minY);
	const d = Math.max(1e-9, depth);
	const box = (x, y) => new Vector2((x - minX) / w, (y - minY) / h);
	return {
		generateTopUV(g, v, a, b, c) {
			return [box(v[a * 3], v[a * 3 + 1]), box(v[b * 3], v[b * 3 + 1]), box(v[c * 3], v[c * 3 + 1])];
		},
		generateSideWallUV(g, v, a, b, c, e) {
			const at = (i) => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
			const A = at(a), B = at(b);
			const alongY = Math.abs(A[0] - B[0]) < Math.abs(A[1] - B[1]);
			// Bevels push vertices outside the bbox, so clamp both axes.
			const f = (p) => new Vector2(
				Math.min(1, Math.max(0, alongY ? (p[1] - minY) / h : (p[0] - minX) / w)),
				Math.min(1, Math.max(0, p[2] / d))
			);
			return [f(at(a)), f(at(b)), f(at(c)), f(at(e))];
		}
	};
}

// ShapeGeometry takes no UVGenerator, so its UVs are written afterwards from the bbox.
function boxUV(g, minX, maxX, minY, maxY) {
	const uv = g.getAttribute('uv');
	const pos = g.getAttribute('position');
	const w = Math.max(1e-9, maxX - minX);
	const h = Math.max(1e-9, maxY - minY);
	for (let i = 0; i < pos.count; i++) {
		uv.setXY(i, (pos.getX(i) - minX) / w, (pos.getY(i) - minY) / h);
	}
	uv.needsUpdate = true;
	return g;
}

// A flat sheet should face +Z no matter which way its outline was wound.
function orientFlat(g) {
	const n = g.getAttribute('normal');
	let sum = 0;
	for (let i = 0; i < n.count; i++) sum += n.getZ(i);
	if (sum >= 0) return g;
	if (g.index) {
		const idx = g.index.array;
		for (let i = 0; i < idx.length; i += 3) {
			const t = idx[i + 1];
			idx[i + 1] = idx[i + 2];
			idx[i + 2] = t;
		}
		g.index.needsUpdate = true;
	} else {
		const pos = g.getAttribute('position');
		const uv = g.getAttribute('uv');
		for (let i = 0; i < pos.count; i += 3) {
			const x = pos.getX(i + 1), y = pos.getY(i + 1), z = pos.getZ(i + 1);
			pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
			pos.setXYZ(i + 2, x, y, z);
			const nx = n.getX(i + 1), ny = n.getY(i + 1), nz = n.getZ(i + 1);
			n.setXYZ(i + 1, n.getX(i + 2), n.getY(i + 2), n.getZ(i + 2));
			n.setXYZ(i + 2, nx, ny, nz);
			if (uv) {
				const ux = uv.getX(i + 1), uy = uv.getY(i + 1);
				uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2));
				uv.setXY(i + 2, ux, uy);
				uv.needsUpdate = true;
			}
		}
		pos.needsUpdate = true;
	}
	g.computeVertexNormals();
	return g;
}

// One geometry per outer contour; `groups: true` hands these straight back.
function partsOf(out, o) {
	const flat = !(o.depth > 0);
	// Always pass bevelEnabled: three defaults it to true with a 0.2 bevel.
	const bevel = o.bevel > 0 ? o.bevel : 0;
	return out.outers.map((r) => {
		const s = shapeOf(r);
		const g = flat
			? boxUV(orientFlat(new ShapeGeometry(s.shape)), s.minX, s.maxX, s.minY, s.maxY)
			: new ExtrudeGeometry(s.shape, {
				depth: o.depth,
				bevelEnabled: bevel > 0,
				bevelThickness: bevel,
				bevelSize: bevel,
				bevelSegments: o.bevelSegments,
				steps: 1,
				UVGenerator: ringUV(s.minX, s.maxX, s.minY, s.maxY, o.depth)
			});
		g.userData = { points: out.points, rings: out.rings, width: out.width, height: out.height, flat };
		return g;
	});
}

function geometryOf(out, o) {
	const parts = partsOf(out, o);
	if (parts.length === 1) return parts[0];
	const g = mergeGeometries(parts);
	g.userData = { points: out.points, rings: out.rings, width: out.width, height: out.height, flat: !(o.depth > 0) };
	return g;
}

// Merge into one non-indexed geometry while keeping every part's groups, so material arrays still split faces.
function mergeGeometries(list) {
	if (list.length === 1) return list[0];
	const parts = list.map((g) => {
		const src = g.index ? g.toNonIndexed() : g;
		return { src, n: src.attributes.position.count };
	});
	const total = parts.reduce((a, p) => a + p.n, 0);
	const pos = new Float32Array(total * 3);
	const nor = new Float32Array(total * 3);
	const uv = new Float32Array(total * 2);
	const merged = new BufferGeometry();
	let off = 0;
	parts.forEach((p) => {
		pos.set(p.src.attributes.position.array.subarray(0, p.n * 3), off * 3);
		nor.set(p.src.attributes.normal.array.subarray(0, p.n * 3), off * 3);
		uv.set(p.src.attributes.uv.array.subarray(0, p.n * 2), off * 2);
		// ShapeGeometry has no groups of its own.
		const gs = p.src.groups.length ? p.src.groups : [{ start: 0, count: p.n, materialIndex: 0 }];
		gs.forEach((gr) => merged.addGroup(gr.start + off, gr.count, gr.materialIndex));
		off += p.n;
	});
	merged.setAttribute('position', new BufferAttribute(pos, 3));
	merged.setAttribute('normal', new BufferAttribute(nor, 3));
	merged.setAttribute('uv', new BufferAttribute(uv, 2));
	return merged;
}

// Bounding box of a list of geometries, used to put a line back on the origin.
function boundsOf(list) {
	let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
	list.forEach((g) => {
		const p = g.attributes.position;
		for (let i = 0; i < p.count; i++) {
			const x = p.getX(i), y = p.getY(i);
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
		}
	});
	return { minX, maxX, minY, maxY };
}

// One geometry per character, laid out along the line. Shared by groups:true and the auto fallback.
function perGlyphLine(line, li, o, list) {
	const px = o.precision || 640;
	const ctx = measureCanvas();
	// Measure at the same px the glyphs are rasterized at, otherwise advances and glyph size disagree.
	ctx.font = fontAt(o.font, px);
	// One scale per line, from font metrics rather than per-glyph boxes, so glyph sizes match.
	const m = ctx.measureText(line);
	const asc = m.actualBoundingBoxAscent || px * 0.8;
	const desc = m.actualBoundingBoxDescent || px * 0.2;
	const basePx = Math.round(px * 0.16) + 2 + px;
	const co = Object.assign({}, o, { precision: px, scale: o.size / Math.max(1e-6, asc + desc), baseY: basePx + desc });
	const step = co.scale;
	const row = [];
	let x = 0;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		const adv = ctx.measureText(ch).width;
		if (ch.trim()) {
			// The pixel budget may have lowered px; derive scale and baseline from the px actually used.
			const r = renderTextCanvas(ch, co);
			const k = r.px / px;
			const c2 = k === 1 ? co : Object.assign({}, co, {
				scale: co.scale / k,
				baseY: r.pad + r.px + desc * k
			});
			const out = outlinesFromCanvas(r.cv, c2);
			if (out) {
				const g = geometryOf(out, o);
				// Geometry is centered on its own bbox, so shift it to the middle of its advance slot.
				const gx = x + adv * step * 0.5;
				g.translate(gx, 0, 0);
				g.userData = Object.assign({}, g.userData, { char: ch, x: gx, y: 0 });
				row.push(g);
			}
		}
		x += adv * step;
	}
	// Center the line, sit it on y=0 and match `size`, exactly like the whole-line path.
	if (!row.length) return;
	let b = boundsOf(row);
	const k = o.size / Math.max(1e-6, b.maxY - b.minY);
	if (Math.abs(k - 1) > 0.002) {
		row.forEach((g) => {
			g.scale(k, k, 1);
			g.userData.x *= k;
			g.userData.y *= k;
		});
		b = boundsOf(row);
	}
	const dx = -(b.minX + b.maxX) / 2;
	const dy = -b.minY - li * o.size * o.lineHeight;
	row.forEach((g) => {
		g.translate(dx, dy, 0);
		g.userData.x += dx;
		g.userData.y += dy;
		list.push(g);
	});
}

// Whole line, or per-glyph when that is the only way to keep strokes above minGlyphPx.
function planForLine(line, o) {
	const want = o.precision == null ? o.maxPrecision : o.precision;
	const px = sharpPx(line, o.autoPrecision ? want : (o.precision || 640), o.font, o.autoPrecision ? o.maxPrecision : Math.max(want, 64));
	const glyphPx = px * 0.7;
	const auto = o.perGlyph === 'auto' || o.perGlyph === true;
	if (auto && glyphPx < o.minGlyphPx) return { mode: 'glyph', px: o.precision || 640, glyphPx: px * 0.7 };
	return { mode: 'line', px, glyphPx };
}

function textGeometry(str, o) {
	const lines = String(str).split('\n');
	const list = [];
	const stats = { mode: 'line', precision: 0, glyphPx: Infinity };
	if (o.groups) {
		lines.forEach((line, li) => perGlyphLine(line, li, o, list));
	} else {
		let per = 0;
		lines.forEach((line, li) => {
			if (!line.trim()) return;
			const plan = planForLine(line, o);
			stats.precision = Math.max(stats.precision, plan.px);
			stats.glyphPx = Math.min(stats.glyphPx, plan.glyphPx);
			if (plan.mode === 'glyph') {
				per++;
				perGlyphLine(line, li, Object.assign({}, o, { precision: plan.px }), list);
				return;
			}
			const lo = Object.assign({}, o, { precision: plan.px });
			const r = renderTextCanvas(line, lo);
			const out = outlinesFromCanvas(r.cv, lo);
			if (!out) return;
			const g = geometryOf(out, lo);
			if (li) g.translate(0, -li * o.size * o.lineHeight, 0);
			list.push(g);
		});
		if (per) stats.mode = 'per-glyph';
	}
	const info = {
		lines: lines.length,
		mode: o.groups ? 'per-glyph' : stats.mode,
		precision: stats.precision || (o.precision || 0),
		glyphPx: Number.isFinite(stats.glyphPx) ? Math.round(stats.glyphPx) : 0
	};
	if (o.groups) {
		list.forEach((g) => Object.assign(g.userData, { lines: lines.length, mode: 'per-glyph' }));
		return list;
	}
	if (!list.length) return emptyGeometry(o);
	const geo = mergeGeometries(list);
	// Per-glyph parts each carry their own stats, so add them up for the merged result.
	const agg = list.reduce((a, g) => {
		a.points += g.userData.points || 0;
		a.rings += g.userData.rings || 0;
		return a;
	}, { points: 0, rings: 0 });
	const b = boundsOf([geo]);
	geo.userData = Object.assign({}, info, {
		points: agg.points,
		rings: agg.rings,
		width: b.maxX - b.minX,
		height: b.maxY - b.minY,
		flat: !(o.depth > 0)
	});
	return geo;
}

function canvasGeometry(cv, o) {
	const out = outlinesFromCanvas(resample(cv, o.precision || 640), o);
	if (!out) return o.groups ? [] : emptyGeometry(o);
	return o.groups ? partsOf(out, o) : geometryOf(out, o);
}

// Blank input returns an empty geometry rather than throwing.
function emptyGeometry(o) {
	const g = new BufferGeometry();
	g.setAttribute('position', new BufferAttribute(new Float32Array(0), 3));
	g.setAttribute('normal', new BufferAttribute(new Float32Array(0), 3));
	g.setAttribute('uv', new BufferAttribute(new Float32Array(0), 2));
	g.userData = { points: 0, rings: 0, width: 0, height: 0, flat: !(o.depth > 0) };
	return g;
}

/**
 * Geometry from a string of text or a canvas that has already been drawn on.
 * Both paths produce a single white geometry; `groups: true` returns an array instead.
 */
export class CanvasExtrudeGeometry extends BufferGeometry {

	constructor(source, parameters = {}) {
		super();

		const isText = typeof source === 'string';
		if (!isText && (!source || !source.width)) throw new Error('CanvasExtrudeGeometry: pass a string or a drawn canvas');

		const o = norm(parameters);
		const geo = isText ? textGeometry(source, o) : canvasGeometry(source, o);

		if (Array.isArray(geo)) return geo;

		this.copy(geo);
		this.type = 'CanvasExtrudeGeometry';
		this.parameters = {
			width: geo.userData.width,
			height: geo.userData.height,
			depth: o.depth,
			flat: !!geo.userData.flat
		};
		this.userData = geo.userData;
	}

}
