import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sat = x => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// Long builds (sculpting, painting) run in slices so the page keeps drawing: a loop asks overBudget()
// and, when its slice is spent, awaits nextFrame(). The pages lower PAINT_BUDGET once they are interactive.
let PAINT_BUDGET = 30, SLICE_T0 = 0;
const nextFrame = () => new Promise(r => setTimeout(() => { SLICE_T0 = performance.now(); r(); }, 0));
const overBudget = () => performance.now() - SLICE_T0 > PAINT_BUDGET;

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash2(i, j) {
  let h = Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 3) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}

// Monotone cubic through [x, y] keys (no overshoot, so radii never go negative).
function keyCurve(pts) {
  const n = pts.length, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return x => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

const hex = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const srgb2lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };

// Rotation taking the orthonormal bind pair (A, B) onto the current pair (a, b).
const _fx = new V3(), _fy = new V3(), _fz = new V3(), _fX = new V3(), _fY = new V3(), _fZ = new V3();
const _fmA = new M4(), _fmB = new M4();
function quatFromFrames(out, A, B, a, b) {
  _fx.copy(a).normalize();
  _fy.copy(b).addScaledVector(_fx, -b.dot(_fx));
  if (_fy.lengthSq() < 1e-10) _fy.set(_fx.y, _fx.z, _fx.x).addScaledVector(_fx, -_fy.dot(_fx));
  _fy.normalize(); _fz.crossVectors(_fx, _fy);
  _fmA.makeBasis(_fx, _fy, _fz);
  _fX.copy(A); _fY.copy(B); _fZ.crossVectors(_fX, _fY);
  _fmB.makeBasis(_fX, _fY, _fZ).transpose();
  _fmA.multiply(_fmB);
  return out.setFromRotationMatrix(_fmA);
}

// Growable skinned-mesh buffers.
class MeshBuilder {
  constructor() { this.p = []; this.uv = []; this.si = []; this.sw = []; this.col = []; this.idx = []; this.groups = []; this._gStart = 0; }
  get count() { return this.p.length / 3; }
  vert(x, y, z, u, v, bones, col) {
    const i = this.p.length / 3;
    this.p.push(x, y, z); this.uv.push(u, v);
    // bones: [[index, weight], ...] — keep the four largest, renormalised
    const b = bones.filter(e => e[1] > 1e-4).sort((p, q) => q[1] - p[1]).slice(0, 4);
    let s = 0; for (const e of b) s += e[1];
    for (let k = 0; k < 4; k++) { this.si.push(k < b.length ? b[k][0] : 0); this.sw.push(k < b.length ? b[k][1] / s : 0); }
    if (col) this.col.push(col[0], col[1], col[2]);
    return i;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  endGroup(materialIndex) { this.groups.push({ start: this._gStart, count: this.idx.length - this._gStart, materialIndex }); this._gStart = this.idx.length; }
  build(opts = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    for (const gr of this.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.computeVertexNormals();
    const n = g.attributes.normal;     // collapsed triangles leave zero normals behind
    for (let i = 0; i < n.count; i++) if (Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) < 0.5) n.setXYZ(i, 0, 0, 1);
    return g;
  }
}

// Vertices that sit on the same point but carry different UVs should still shade as one surface.
function weldNormals(geo, eps = 1e-5) {
  const p = geo.attributes.position, n = geo.attributes.normal, map = new Map();
  const key = i => Math.round(p.getX(i) / eps) + ',' + Math.round(p.getY(i) / eps) + ',' + Math.round(p.getZ(i) / eps);
  for (let i = 0; i < p.count; i++) { const k = key(i); let a = map.get(k); if (!a) map.set(k, a = []); a.push(i); }
  for (const a of map.values()) {
    if (a.length < 2) continue;
    let x = 0, y = 0, z = 0;
    for (const i of a) { x += n.getX(i); y += n.getY(i); z += n.getZ(i); }
    const l = Math.hypot(x, y, z) || 1;
    for (const i of a) n.setXYZ(i, x / l, y / l, z / l);
  }
  n.needsUpdate = true;
}
