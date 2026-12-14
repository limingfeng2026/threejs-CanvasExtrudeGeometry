import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';

// The plugin only needs a DOM canvas, so back it with the Node canvas here
globalThis.document = { createElement: () => createCanvas(1, 1) };

const mod = await import('../src/CanvasExtrudeGeometry.js');
const { CanvasExtrudeGeometry } = mod;

function bbox(geo) {
	const p = geo.attributes.position.array;
	const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
	for (let i = 0; i < p.length; i += 3) {
		b.minX = Math.min(b.minX, p[i]); b.maxX = Math.max(b.maxX, p[i]);
		b.minY = Math.min(b.minY, p[i + 1]); b.maxY = Math.max(b.maxY, p[i + 1]);
		b.minZ = Math.min(b.minZ, p[i + 2]); b.maxZ = Math.max(b.maxZ, p[i + 2]);
	}
	return b;
}

function triCount(geo) {
	return (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
}

// Split every triangle apart so we can test whether a point is covered
function triangles(geo) {
	const pos = geo.attributes.position.array;
	const idx = geo.index ? geo.index.array : null;
	const n = (idx ? idx.length : geo.attributes.position.count) / 3;
	const out = [];
	for (let t = 0; t < n; t++) {
		const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
		out.push([
			[pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]],
			[pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]],
			[pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]]
		]);
	}
	return out;
}

function covers(geo, x, y) {
	const s = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1]);
	return triangles(geo).some(([a, b, c]) => {
		const d1 = s({ 0: x, 1: y }, a, b), d2 = s({ 0: x, 1: y }, b, c), d3 = s({ 0: x, 1: y }, c, a);
		const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
		return !(neg && pos);
	});
}

function circleCanvas(w, h, r, withHole) {
	const cv = createCanvas(w, h);
	const g = cv.getContext('2d');
	g.fillStyle = '#fff';
	g.beginPath();
	g.arc(w / 2, h / 2, r, 0, Math.PI * 2);
	g.fill();
	if (withHole) {
		g.globalCompositeOperation = 'destination-out';
		g.beginPath();
		g.arc(w / 2, h / 2, r / 3, 0, Math.PI * 2);
		g.fill();
	}
	return cv;
}

// The addon carries no version constant; package.json owns the version
test('exports a single class, no version or font constants', () => {
	assert.equal(typeof CanvasExtrudeGeometry, 'function');
	assert.equal(Object.keys(mod).join(','), 'CanvasExtrudeGeometry');
});

test('a string becomes one white geometry, height equals size', () => {
	const geo = new CanvasExtrudeGeometry('threejs', { size: 1, depth: 0.2 });
	assert.ok(geo.isBufferGeometry);
	assert.equal(geo.type, 'CanvasExtrudeGeometry');
	assert.ok(triCount(geo) > 200, 'too few triangles: ' + triCount(geo));
	const b = bbox(geo);
	const h = b.maxY - b.minY;
	assert.ok(Math.abs(h - 1) < 0.03, 'height should be near 1, got ' + h.toFixed(3));
	assert.ok(Math.abs((b.maxZ - b.minZ) - 0.2) < 0.01, 'depth should be near 0.2');
});

test('two lines are taller than one', () => {
	const one = new CanvasExtrudeGeometry('AB', { size: 1 });
	const two = new CanvasExtrudeGeometry('AB\nCD', { size: 1, lineHeight: 1.45 });
	const h1 = bbox(one).maxY - bbox(one).minY;
	const h2 = bbox(two).maxY - bbox(two).minY;
	assert.ok(h2 > h1 * 1.5, `two lines should be clearly taller: ${h2.toFixed(2)} vs ${h1.toFixed(2)}`);
});

test('size scales linearly', () => {
	const a = new CanvasExtrudeGeometry('o', { size: 1 });
	const b = new CanvasExtrudeGeometry('o', { size: 2 });
	const ha = bbox(a).maxY - bbox(a).minY;
	const hb = bbox(b).maxY - bbox(b).minY;
	assert.ok(Math.abs(hb / ha - 2) < 0.05, 'height ratio should be near 2, got ' + (hb / ha).toFixed(3));
});

test('a filled circle on a canvas gives non-empty geometry with UVs inside 0..1', () => {
	const geo = new CanvasExtrudeGeometry(circleCanvas(256, 256, 100, false), { depth: 0.3 });
	assert.ok(triCount(geo) > 100);
	const uv = geo.attributes.uv.array;
	let min = Infinity, max = -Infinity;
	for (const v of uv) { min = Math.min(min, v); max = Math.max(max, v); }
	assert.ok(min >= -1e-6 && max <= 1 + 1e-6, `UV out of range: ${min}..${max}`);
	assert.ok(max - min > 0.9, 'UVs should fill 0..1');
});

test('a punched hole is really open: no face covers its centre', () => {
	const solid = new CanvasExtrudeGeometry(circleCanvas(256, 256, 100, false), { depth: 0.3 });
	const holed = new CanvasExtrudeGeometry(circleCanvas(256, 256, 100, true), { depth: 0.3 });
	assert.ok(triCount(holed) > triCount(solid), 'a hole should add wall triangles');
	const b = bbox(holed);
	const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
	assert.equal(covers(holed, cx, cy), false, 'the hole centre must not be covered');
	assert.equal(covers(solid, cx, cy), true, 'the centre of a solid disc must be covered');
});

test('depth 0 gives a flat sheet with normals along +Z', () => {
	const geo = new CanvasExtrudeGeometry('T', { depth: 0 });
	assert.equal(geo.userData.flat, true);
	const b = bbox(geo);
	assert.ok(Math.abs(b.maxZ - b.minZ) < 1e-6, 'Z should be 0');
	const n = geo.attributes.normal.array;
	for (let i = 2; i < n.length; i += 3) {
		if (n[i] < 0.99) assert.fail('flat sheet normal points the wrong way, z=' + n[i].toFixed(3));
	}
});

test('groups: true returns one geometry per outer contour', () => {
	const cv = createCanvas(256, 128);
	const g = cv.getContext('2d');
	g.fillStyle = '#fff';
	g.fillRect(10, 30, 70, 70);
	g.fillRect(160, 30, 70, 70);
	const parts = new CanvasExtrudeGeometry(cv, { groups: true, depth: 0.2 });
	assert.ok(Array.isArray(parts), 'groups: true should return an array');
	assert.equal(parts.length, 2, 'two squares should split into two geometries');
	parts.forEach((p) => {
		assert.ok(p.isBufferGeometry && triCount(p) > 10);
	});
});

test('bevel bulges the volume outwards', () => {
	const plain = new CanvasExtrudeGeometry('B', { size: 1, bevel: 0 });
	const bev = new CanvasExtrudeGeometry('B', { size: 1, bevel: 0.03 });
	const w1 = bbox(plain).maxX - bbox(plain).minX;
	const w2 = bbox(bev).maxX - bbox(bev).minX;
	assert.ok(w2 > w1, `bevel should widen the shape: ${w2.toFixed(3)} vs ${w1.toFixed(3)}`);
	assert.ok(triCount(bev) > triCount(plain), 'bevel should add triangles');
});

test('higher simplify means fewer vertices', () => {
	const fine = new CanvasExtrudeGeometry('S', { simplify: 0.2 });
	const rough = new CanvasExtrudeGeometry('S', { simplify: 3 });
	assert.ok(rough.attributes.position.count < fine.attributes.position.count,
		`simplified should be cheaper: ${rough.attributes.position.count} vs ${fine.attributes.position.count}`);
});

test('threshold drops semi-transparent content', () => {
	const cv = createCanvas(128, 128);
	const g = cv.getContext('2d');
	g.fillStyle = 'rgba(255,255,255,0.3)';
	g.fillRect(20, 20, 88, 88);
	const strict = new CanvasExtrudeGeometry(cv, { threshold: 0.6 });
	const loose = new CanvasExtrudeGeometry(cv, { threshold: 0.2 });
	assert.equal(strict.attributes.position.count, 0, 'alpha 0.3 must be dropped at threshold 0.6');
	assert.ok(loose.attributes.position.count > 20, 'a lower threshold should trace the shape');
});

test('an empty canvas neither throws nor emits geometry', () => {
	const geo = new CanvasExtrudeGeometry(createCanvas(64, 64), { depth: 0.2 });
	assert.equal(geo.attributes.position.count, 0);
});

test('passing the wrong thing throws', () => {
	assert.throws(() => new CanvasExtrudeGeometry(null), /string|canvas/);
	assert.throws(() => new CanvasExtrudeGeometry({}), /string|canvas/);
});
test('short text stays on the whole-line path and reports its px', () => {
	const geo = new CanvasExtrudeGeometry('Hi');
	assert.ok(!Array.isArray(geo));
	assert.equal(geo.userData.mode, 'line');
	assert.ok(geo.userData.precision >= 64, 'px should be reported, got ' + geo.userData.precision);
	assert.ok(geo.userData.glyphPx > 96, 'glyph px should be plentiful, got ' + geo.userData.glyphPx);
});

test('a long line falls back to per-glyph rasters but still returns one geometry', () => {
	const s = 'The quick brown fox jumps over the lazy dog and keeps running into the night';
	const dense = new CanvasExtrudeGeometry(s);
	assert.ok(!Array.isArray(dense), 'still a single geometry');
	assert.equal(dense.type, 'CanvasExtrudeGeometry');
	assert.equal(dense.userData.mode, 'per-glyph');
	assert.ok(triCount(dense) > 0);
	const flat = new CanvasExtrudeGeometry(s, { perGlyph: false });
	assert.equal(flat.userData.mode, 'line');
	assert.ok(triCount(dense) > triCount(flat), 'per-glyph should trace more detail');
	assert.ok(dense.userData.points > flat.userData.points);
});

test('groups still returns the per-glyph array', () => {
	const parts = new CanvasExtrudeGeometry('Hi', { groups: true });
	assert.ok(Array.isArray(parts));
	assert.equal(parts.length, 2);
	parts.forEach((g) => assert.equal(g.userData.mode, 'per-glyph'));
});
