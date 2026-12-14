import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';

// 插件只依赖 DOM canvas，这里用 Node 版 canvas 顶上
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

// 每个三角形拆开，用来判断某点是否被覆盖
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

// three 的 addon 不带版本常量，版本只由 package.json 负责
test('只导出一个类，没有版本常量也没有字体常量', () => {
	assert.equal(typeof CanvasExtrudeGeometry, 'function');
	assert.equal(Object.keys(mod).join(','), 'CanvasExtrudeGeometry');
});

test('字符串 → 一台白膜几何，高度等于 size', () => {
	const geo = new CanvasExtrudeGeometry('threejs', { size: 1, depth: 0.2 });
	assert.ok(geo.isBufferGeometry);
	assert.equal(geo.type, 'CanvasExtrudeGeometry');
	assert.ok(triCount(geo) > 200, '三角形数量太少：' + triCount(geo));
	const b = bbox(geo);
	const h = b.maxY - b.minY;
	assert.ok(Math.abs(h - 1) < 0.03, '高度应接近 1，实际 ' + h.toFixed(3));
	assert.ok(Math.abs((b.maxZ - b.minZ) - 0.2) < 0.01, '厚度应接近 0.2');
});

test('多行文字比单行更高', () => {
	const one = new CanvasExtrudeGeometry('AB', { size: 1 });
	const two = new CanvasExtrudeGeometry('AB\nCD', { size: 1, lineHeight: 1.45 });
	const h1 = bbox(one).maxY - bbox(one).minY;
	const h2 = bbox(two).maxY - bbox(two).minY;
	assert.ok(h2 > h1 * 1.5, `两行应明显更高：${h2.toFixed(2)} vs ${h1.toFixed(2)}`);
});

test('size 缩放线性生效', () => {
	const a = new CanvasExtrudeGeometry('o', { size: 1 });
	const b = new CanvasExtrudeGeometry('o', { size: 2 });
	const ha = bbox(a).maxY - bbox(a).minY;
	const hb = bbox(b).maxY - bbox(b).minY;
	assert.ok(Math.abs(hb / ha - 2) < 0.05, '高度比应接近 2，实际 ' + (hb / ha).toFixed(3));
});

test('canvas 实心圆 → 非空几何，UV 全部在 0..1', () => {
	const geo = new CanvasExtrudeGeometry(circleCanvas(256, 256, 100, false), { depth: 0.3 });
	assert.ok(triCount(geo) > 100);
	const uv = geo.attributes.uv.array;
	let min = Infinity, max = -Infinity;
	for (const v of uv) { min = Math.min(min, v); max = Math.max(max, v); }
	assert.ok(min >= -1e-6 && max <= 1 + 1e-6, `UV 越界：${min}..${max}`);
	assert.ok(max - min > 0.9, 'UV 应铺满 0..1');
});

test('挖出的洞真的透气：洞心没有面', () => {
	const solid = new CanvasExtrudeGeometry(circleCanvas(256, 256, 100, false), { depth: 0.3 });
	const holed = new CanvasExtrudeGeometry(circleCanvas(256, 256, 100, true), { depth: 0.3 });
	assert.ok(triCount(holed) > triCount(solid), '挖洞后应多出内壁三角形');
	const b = bbox(holed);
	const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
	assert.equal(covers(holed, cx, cy), false, '洞心不应被任何三角形覆盖');
	assert.equal(covers(solid, cx, cy), true, '实心圆中心必须被覆盖');
});

test('depth 0 → 平面片，法线朝 +Z', () => {
	const geo = new CanvasExtrudeGeometry('T', { depth: 0 });
	assert.equal(geo.userData.flat, true);
	const b = bbox(geo);
	assert.ok(Math.abs(b.maxZ - b.minZ) < 1e-6, 'Z 应为 0');
	const n = geo.attributes.normal.array;
	for (let i = 2; i < n.length; i += 3) {
		if (n[i] < 0.99) assert.fail('平面片法线朝反了，z=' + n[i].toFixed(3));
	}
});

test('groups: true → 每个外轮廓一台几何', () => {
	const cv = createCanvas(256, 128);
	const g = cv.getContext('2d');
	g.fillStyle = '#fff';
	g.fillRect(10, 30, 70, 70);
	g.fillRect(160, 30, 70, 70);
	const parts = new CanvasExtrudeGeometry(cv, { groups: true, depth: 0.2 });
	assert.ok(Array.isArray(parts), 'groups: true 应返回数组');
	assert.equal(parts.length, 2, '两个方块应拆成两台几何');
	parts.forEach((p) => {
		assert.ok(p.isBufferGeometry && triCount(p) > 10);
	});
});

test('bevel 让体积向外鼓出来', () => {
	const plain = new CanvasExtrudeGeometry('B', { size: 1, bevel: 0 });
	const bev = new CanvasExtrudeGeometry('B', { size: 1, bevel: 0.03 });
	const w1 = bbox(plain).maxX - bbox(plain).minX;
	const w2 = bbox(bev).maxX - bbox(bev).minX;
	assert.ok(w2 > w1, `倒角后应更宽：${w2.toFixed(3)} vs ${w1.toFixed(3)}`);
	assert.ok(triCount(bev) > triCount(plain), '倒角应增加三角形');
});

test('simplify 越大顶点越少', () => {
	const fine = new CanvasExtrudeGeometry('S', { simplify: 0.2 });
	const rough = new CanvasExtrudeGeometry('S', { simplify: 3 });
	assert.ok(rough.attributes.position.count < fine.attributes.position.count,
		`简化后应更省：${rough.attributes.position.count} vs ${fine.attributes.position.count}`);
});

test('threshold 卡掉半透明内容', () => {
	const cv = createCanvas(128, 128);
	const g = cv.getContext('2d');
	g.fillStyle = 'rgba(255,255,255,0.3)';
	g.fillRect(20, 20, 88, 88);
	const strict = new CanvasExtrudeGeometry(cv, { threshold: 0.6 });
	const loose = new CanvasExtrudeGeometry(cv, { threshold: 0.2 });
	assert.equal(strict.attributes.position.count, 0, 'alpha 0.3 在阈值 0.6 下应被丢弃');
	assert.ok(loose.attributes.position.count > 20, '阈值放低应能描出形状');
});

test('空画布不炸也不出几何', () => {
	const geo = new CanvasExtrudeGeometry(createCanvas(64, 64), { depth: 0.2 });
	assert.equal(geo.attributes.position.count, 0);
});

test('传错东西直接报错', () => {
	assert.throws(() => new CanvasExtrudeGeometry(null), /字符串|canvas/);
	assert.throws(() => new CanvasExtrudeGeometry({}), /字符串|canvas/);
});