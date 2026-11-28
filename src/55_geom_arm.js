// ---------------------------------------------------------------------------
// Arms: a muscled loft from shoulder to wrist, and a hand sculpted as a signed
// distance field (palm + thumb, index, middle) meshed with surface nets.
// Everything is authored for the left arm (+X) and mirrored for the right.
// ---------------------------------------------------------------------------
const ARM = { L1: 0.37, L2: 0.37, wrist: 0.74, sy: 0.88, tile: 0.087, wraps: 3 };
const MAX_ARM = (ARM.L1 + ARM.L2) * 0.997;
const armR = keyCurve([[-0.052, 0.004], [-0.045, 0.02], [-0.03, 0.034], [0, 0.044], [0.06, 0.049], [0.18, 0.047], [0.30, 0.0405], [0.37, 0.040], [0.44, 0.0435], [0.52, 0.0405], [0.64, 0.031], [0.72, 0.0272], [0.80, 0.0265]]);
const bump = (x, a, m, b) => x < m ? smooth(a, m, x) : smooth(b, m, x);
function armRadius(x, th) {    // th about the arm axis: 0 = up (+Y), 90° = front (+Z)
  const f = Math.max(0, Math.sin(th)), bk = Math.max(0, -Math.sin(th)), tp = Math.max(0, Math.cos(th));
  return armR(x) + 0.0065 * f * f * bump(x, 0.06, 0.19, 0.32) + 0.004 * bk * bk * bump(x, 0.07, 0.2, 0.33)
    + 0.0055 * (tp * 0.6 + f * 0.5) * bump(x, 0.36, 0.45, 0.58) + 0.0065 * bk * bk * bk * bump(x, 0.33, 0.372, 0.415);
}
const armFlat = x => lerp(1, ARM.sy, smooth(0.5, 0.71, x));
function armWeights(x, B, sfx) {
  const wF = smooth(ARM.L1 - 0.06, ARM.L1 + 0.06, x), tw = smooth(0.45, 0.70, x), hd = smooth(0.712, 0.768, x);
  return [[B['UpperArm' + sfx], 1 - wF], [B['Forearm' + sfx], wF * (1 - tw) * (1 - hd)], [B['ForearmTwist' + sfx], wF * tw * (1 - hd)], [B['Hand' + sfx], wF * hd]];
}
function limbColor(skin, x, ny, tipDark) {
  const lin = skin.arm.lin || (skin.arm.lin = { top: skin.arm.top.map(srgb2lin), un: skin.arm.under.map(srgb2lin), bd: skin.arm.band.map(srgb2lin) }), top = lin.top, un = lin.un, bd = lin.bd;
  // pale underside, fading out toward the shoulder so the joint matches the flank it grows from
  const under = sat(0.5 - ny * 1.1) * smooth(0.0, 0.16, x), b = smooth(0.72, 0.93, Math.cos(x * 2 * Math.PI / 0.118 + 0.6)) * 0.75 * (1 - under) * smooth(0.02, 0.12, x);
  let c = mix3(mix3(top, bd, b), un, under * 0.88);
  if (tipDark) c = mix3(c, mix3(bd, [0.02, 0.02, 0.02], 0.4), tipDark * 0.6);
  return c;
}

function buildArmGeometry(B, sfx, mirror, shoulder, skin) {
  const mb = new MeshBuilder(), NA = 24, xs = [-0.05, -0.044, -0.034, -0.02, 0], sgn = mirror ? -1 : 1;
  for (let x = 0; x < ARM.wrist + 0.012;) { x += (x > 0.29 && x < 0.44) ? 0.0125 : 0.024; xs.push(Math.min(x, ARM.wrist + 0.012)); }
  const rows = [], meta = [];
  for (const x of xs) {
    const row = [], fl = armFlat(x), wts = armWeights(x, B, sfx);
    for (let j = 0; j <= NA; j++) {
      const th = j / NA * Math.PI * 2, r = armRadius(x, th), y = Math.cos(th) * r * fl, z = Math.sin(th) * r;
      row.push(mb.vert(shoulder.x + sgn * x, shoulder.y + y, shoulder.z + z, ARM.wraps * j / NA, x / ARM.tile, wts, [1, 1, 1]));
      meta.push([x, Math.cos(th)]);
    }
    rows.push(row);
  }
  const quad = (a, b, c, d) => mirror ? mb.quad(a, d, c, b) : mb.quad(a, b, c, d);
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < NA; j++) quad(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
  const cap = mb.vert(shoulder.x + sgn * -0.054, shoulder.y, shoulder.z, 0, -0.6, armWeights(-0.05, B, sfx), [1, 1, 1]); meta.push([-0.054, 0]);
  for (let j = 0; j < NA; j++) mirror ? mb.tri(cap, rows[0][j], rows[0][j + 1]) : mb.tri(cap, rows[0][j + 1], rows[0][j]);
  const geo = mb.build();
  geo.userData.recolor = (sk, target = geo) => { const c = target.attributes.color; meta.forEach((m, i) => { const q = limbColor(sk, m[0], m[1], 0); c.setXYZ(i, q[0], q[1], q[2]); }); c.needsUpdate = true; };
  geo.userData.recolor(skin);
  return geo;
}

// ---- hand ------------------------------------------------------------------
const HAND = (() => {
  const yaw = d => { const a = d * Math.PI / 180; return [Math.cos(a), 0, Math.sin(a)]; };
  const nrm = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
  const fingers = [
    { name: 'Thumb', base: [0.036, -0.003, 0.034], dir: nrm([0.60, -0.06, 0.80]), len: [0.046, 0.036], rad: [0.0150, 0.0130, 0.0100], vOff: 0.31 },
    { name: 'Index', base: [0.100, 0.0, 0.022], dir: yaw(6), len: [0.048, 0.035, 0.028], rad: [0.0135, 0.0122, 0.0108, 0.0088], vOff: 0.07 },
    { name: 'Middle', base: [0.104, 0.0, -0.018], dir: yaw(-4), len: [0.052, 0.038, 0.030], rad: [0.0140, 0.0126, 0.0111, 0.0090], vOff: 0.63 },
  ];
  const segs = [], hier = [[]];      // bone 0 = Hand
  for (const f of fingers) {
    f.joints = [f.base.slice()]; f.bones = [];
    for (let i = 0; i < f.len.length; i++) {
      const a = f.joints[i], b = [a[0] + f.dir[0] * f.len[i], a[1] + f.dir[1] * f.len[i], a[2] + f.dir[2] * f.len[i]];
      f.joints.push(b);
      const id = segs.length + 1; f.bones.push(id);
      segs.push({ a, b, ra: f.rad[i], rb: f.rad[i + 1], finger: f, last: i === f.len.length - 1 });
      hier[id] = [i === 0 ? 0 : id - 1]; hier[i === 0 ? 0 : id - 1].push(id);
    }
    f.total = f.len.reduce((p, q) => p + q, 0);
    // curl axis: rotate the finger toward the palm (thumb folds across it)
    const down = f.name === 'Thumb' ? nrm([0.15, -0.75, -0.65]) : [0, -1, 0];
    f.axis = nrm([f.dir[1] * down[2] - f.dir[2] * down[1], f.dir[2] * down[0] - f.dir[0] * down[2], f.dir[0] * down[1] - f.dir[1] * down[0]]);
  }
  return { fingers, segs, hier, nb: segs.length + 1 };
})();
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const sdSphere = (x, y, z, c, r) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r;
function sdCone(x, y, z, a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = sat((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}
const HAND_D = new Float32Array(HAND.nb);
// Hand-local coordinates: origin at the wrist, +X to the fingertips, +Y back of the hand, +Z thumb side.
function handSDF(x, y, z) {
  const D = HAND_D;
  const qx = Math.abs(x - 0.052) - 0.040, qy = Math.abs(y) - 0.0065, qz = Math.abs(z - 0.003) - 0.030;
  let palm = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 0.0125;
  const fl = armFlat(ARM.wrist + x), stub = Math.max((Math.hypot(y / fl, z) - (armR(ARM.wrist + x) + 0.0006)) * fl, x - 0.03);
  palm = smin(palm, stub, 0.014);
  palm = smin(palm, sdSphere(x, y, z, [0.098, 0.0065, 0.022], 0.0142), 0.008);
  palm = smin(palm, sdSphere(x, y, z, [0.102, 0.0065, -0.018], 0.0148), 0.008);
  palm = smin(palm, sdSphere(x, y, z, [0.030, -0.006, 0.033], 0.0195), 0.012);
  palm = smin(palm, sdSphere(x, y, z, [0.084, -0.0125, 0.002], 0.0155), 0.010);
  palm = smin(palm, sdSphere(x, y, z, [0.030, -0.0125, -0.010], 0.0165), 0.012);
  D[0] = palm;
  let total = palm;
  for (const f of HAND.fingers) {
    let fd = 1e9;
    for (const id of f.bones) {
      const g = HAND.segs[id - 1];
      let d = sdCone(x, y, z, g.a, g.b, g.ra, g.rb);
      D[id] = d;
      d = smin(d, sdSphere(x, y, z, [g.a[0], g.a[1] + 0.0014, g.a[2]], g.ra + 0.0009), 0.004);                       // knuckle
      if (g.last) d = smin(d, sdSphere(x, y, z, [g.b[0] - f.dir[0] * 0.003, g.b[1] - 0.0018, g.b[2] - f.dir[2] * 0.003], g.rb + 0.0012), 0.005);  // fingertip pad
      fd = fd > 1e8 ? d : smin(fd, d, 0.0035);
    }
    total = smin(total, fd, 0.0075);
  }
  return total;
}

function surfaceNets(sdf, xs, ys, zs) {
  const nx = xs.length, ny = ys.length, nz = zs.length, val = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[i + nx * (j + ny * k)] = sdf(xs[i], ys[j], zs[k]);
  const cx = nx - 1, cy = ny - 1, vid = new Int32Array(cx * cy * (nz - 1)).fill(-1), verts = [], quads = [];
  const V = (i, j, k) => val[i + nx * (j + ny * k)];
  const co = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const ed = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let neg = 0;
    for (let c = 0; c < 8; c++) { cv[c] = V(i + co[c][0], j + co[c][1], k + co[c][2]); if (cv[c] < 0) neg++; }
    if (neg === 0 || neg === 8) continue;
    let px = 0, py = 0, pz = 0, n = 0;
    for (const [a, b] of ed) {
      if ((cv[a] < 0) === (cv[b] < 0)) continue;
      const t = cv[a] / (cv[a] - cv[b]);
      px += lerp(xs[i + co[a][0]], xs[i + co[b][0]], t); py += lerp(ys[j + co[a][1]], ys[j + co[b][1]], t); pz += lerp(zs[k + co[a][2]], zs[k + co[b][2]], t); n++;
    }
    vid[i + cx * (j + cy * k)] = verts.length / 3; verts.push(px / n, py / n, pz / n);
  }
  const C = (i, j, k) => vid[i + cx * (j + cy * k)];
  const emit = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? quads.push(a, d, c, b) : quads.push(a, b, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = V(i, j, k), b = V(i + 1, j, k); if ((a < 0) === (b < 0)) continue;
    emit(C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k), !(a < 0));
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = V(i, j, k), b = V(i, j + 1, k); if ((a < 0) === (b < 0)) continue;
    emit(C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1), !(a < 0));
  }
  for (let k = 0; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = V(i, j, k), b = V(i, j, k + 1); if ((a < 0) === (b < 0)) continue;
    emit(C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k), !(a < 0));
  }
  return { verts, quads };
}

let HAND_MESH = null;   // meshed once, reused mirrored
function handMeshData() {
  if (HAND_MESH) return HAND_MESH;
  const axis = (a, b, h) => { const o = []; for (let v = a; v < b + h * 0.5; v += h) o.push(v); return o; };
  const VOX = 0.0049, net = surfaceNets(handSDF, axis(-0.046, 0.246, VOX), axis(-0.04, 0.034, VOX), axis(-0.052, 0.122, VOX));
  const verts = net.verts, hh = 0.0007;
  let tris = []; for (let q = 0; q < net.quads.length; q += 4) tris.push(net.quads[q], net.quads[q + 1], net.quads[q + 2], net.quads[q], net.quads[q + 2], net.quads[q + 3]);
  // UV charts: each finger unwraps as a cylinder, the wrist continues the forearm, the palm is projected
  // from above/below and from the side. Triangles are cut along the chart borders so the seams run clean.
  // negative only inside this finger's own territory: nearer to it than to the palm or to any other finger
  const fingerField = f => (x, y, z) => { handSDF(x, y, z); let own = 1e9, rest = HAND_D[0]; for (let id = 1; id < HAND.nb; id++) { if (f.bones.includes(id)) own = Math.min(own, HAND_D[id]); else rest = Math.min(rest, HAND_D[id]); } return own - rest; };
  const fields = HAND.fingers.map(fingerField);
  const grad = (x, y, z, o) => { o[0] = handSDF(x + hh, y, z) - handSDF(x - hh, y, z); o[1] = handSDF(x, y + hh, z) - handSDF(x, y - hh, z); o[2] = handSDF(x, y, z + hh) - handSDF(x, y, z - hh); const l = Math.hypot(o[0], o[1], o[2]) || 1; o[0] /= l; o[1] /= l; o[2] /= l; return o; };
  const g3 = [0, 0, 0];
  const topField = (x, y, z) => { grad(x, y, z, g3); return 2.1 * Math.abs(g3[1]) - Math.max(Math.abs(g3[0]), Math.abs(g3[2])); };
  const chartOf = (x, y, z) => { for (let i = 0; i < fields.length; i++) if (fields[i](x, y, z) < 0) return i + 1; return 0; };   // 0 = palm/wrist
  const splitBy = (f, palmOnly) => {
    const sc = new Map(), cut = new Map(), out = [];
    const val = i => { let v = sc.get(i); if (v === undefined) { v = f(verts[3 * i], verts[3 * i + 1], verts[3 * i + 2]); if (Math.abs(v) < 1e-7) v = 1e-7; sc.set(i, v); } return v; };
    const mid = (a, b) => {
      const key = a < b ? a + '_' + b : b + '_' + a; let m = cut.get(key);
      if (m === undefined) { const fa = val(a), fb = val(b), t = clamp(fa / (fa - fb), 0.06, 0.94); m = verts.length / 3; verts.push(lerp(verts[3 * a], verts[3 * b], t), lerp(verts[3 * a + 1], verts[3 * b + 1], t), lerp(verts[3 * a + 2], verts[3 * b + 2], t)); cut.set(key, m); }
      return m;
    };
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t], b = tris[t + 1], c = tris[t + 2];
      if (palmOnly && chartOf((verts[3 * a] + verts[3 * b] + verts[3 * c]) / 3, (verts[3 * a + 1] + verts[3 * b + 1] + verts[3 * c + 1]) / 3, (verts[3 * a + 2] + verts[3 * b + 2] + verts[3 * c + 2]) / 3)) { out.push(a, b, c); continue; }
      const sa = val(a) > 0, sb = val(b) > 0, s2 = val(c) > 0;
      if (sa === sb && sb === s2) { out.push(a, b, c); continue; }
      let p = a, q = b, r = c;
      if (sb !== sa && sb !== s2) { p = b; q = c; r = a; } else if (s2 !== sa && s2 !== sb) { p = c; q = a; r = b; }
      const pq = mid(p, q), pr = mid(p, r);
      out.push(p, pq, pr, pq, q, r, pq, r, pr);
    }
    tris = out;
  };
  for (const f of fields) splitBy(f, false);
  splitBy((x) => x - 0.012, true);
  splitBy(topField, true);
  // per-vertex normals (from the field itself) and bone weights
  const nv = verts.length / 3, nrm = new Float32Array(nv * 3), wts = [];
  for (let i = 0; i < nv; i++) {
    const x = verts[3 * i], y = verts[3 * i + 1], z = verts[3 * i + 2];
    grad(x, y, z, g3); nrm[3 * i] = g3[0]; nrm[3 * i + 1] = g3[1]; nrm[3 * i + 2] = g3[2];
    // weights: the nearest bone and its neighbours in the hierarchy, so fingers never drag each other
    handSDF(x, y, z);
    let dom = 0; for (let b = 1; b < HAND.nb; b++) if (HAND_D[b] < HAND_D[dom]) dom = b;
    const w = [[dom, 1]];
    for (const nb of HAND.hier[dom]) w.push([nb, Math.exp(-Math.max(0, HAND_D[nb] - HAND_D[dom]) / 0.003)]);
    wts.push({ w, dom });
  }
  const outV = [], outI = [], key = new Map(), TWO = Math.PI * 2;
  const corner = (vi, u, v) => { const k = vi + '|' + Math.round(u * 2048) + '|' + Math.round(v * 2048); let id = key.get(k); if (id === undefined) { id = outV.length; outV.push({ vi, u, v }); key.set(k, id); } return id; };
  for (let t = 0; t < tris.length; t += 3) {
    const ids = [tris[t], tris[t + 1], tris[t + 2]], P = ids.map(i => [verts[3 * i], verts[3 * i + 1], verts[3 * i + 2]]);
    const cx = (P[0][0] + P[1][0] + P[2][0]) / 3, cy = (P[0][1] + P[1][1] + P[2][1]) / 3, cz = (P[0][2] + P[1][2] + P[2][2]) / 3;
    const ch = chartOf(cx, cy, cz);
    let uvs;
    if (ch > 0) {
      const f = HAND.fingers[ch - 1], d = f.dir, B0 = f.base, dy = d[1];
      const e1 = [-d[0] * dy, 1 - dy * dy, -d[2] * dy], l1 = Math.hypot(...e1); e1[0] /= l1; e1[1] /= l1; e1[2] /= l1;
      const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
      const th = P.map(p => Math.atan2((p[0] - B0[0]) * e2[0] + (p[1] - B0[1]) * e2[1] + (p[2] - B0[2]) * e2[2], (p[0] - B0[0]) * e1[0] + (p[1] - B0[1]) * e1[1] + (p[2] - B0[2]) * e1[2]));
      const mx = Math.max(...th);
      uvs = P.map((p, q) => [(th[q] < mx - Math.PI ? th[q] + TWO : th[q]) / TWO, ((p[0] - B0[0]) * d[0] + (p[1] - B0[1]) * d[1] + (p[2] - B0[2]) * d[2]) / 0.078 + f.vOff]);
    } else if (cx < 0.012) {
      const th = P.map(p => Math.atan2(p[2], p[1] / armFlat(ARM.wrist + p[0]))), mx = Math.max(...th);
      uvs = P.map((p, q) => [ARM.wraps * (th[q] < mx - Math.PI ? th[q] + TWO : th[q]) / TWO, (ARM.wrist + p[0]) / ARM.tile]);
    } else if (topField(cx, cy, cz) >= 0) uvs = P.map(p => [p[2] / 0.08, p[0] / 0.08]);
    else { grad(cx, cy, cz, g3); uvs = Math.abs(g3[2]) >= Math.abs(g3[0]) ? P.map(p => [p[1] / 0.08 + 0.37, p[0] / 0.08]) : P.map(p => [p[2] / 0.08, p[1] / 0.08 + 0.61]); }
    for (let q = 0; q < 3; q++) outI.push(corner(ids[q], uvs[q][0], uvs[q][1]));
  }
  return (HAND_MESH = { verts, nrm, wts, outV, outI });
}

function buildHandGeometry(B, sfx, mirror, shoulder, skin) {
  const { verts, nrm, wts, outV, outI } = handMeshData(), mb = new MeshBuilder(), normals = [], sgn = mirror ? -1 : 1, meta = [];
  const boneOf = id => id === 0 ? B['Hand' + sfx] : B[HAND.segs[id - 1].finger.name + '_0' + (HAND.segs[id - 1].finger.bones.indexOf(id) + 1) + sfx];
  for (const o of outV) {
    const i = o.vi, x = verts[3 * i], y = verts[3 * i + 1], z = verts[3 * i + 2], xa = ARM.wrist + x;
    const blend = smooth(0.755, 0.775, xa), skinW = [];
    if (blend < 1) for (const e of armWeights(xa, B, sfx)) skinW.push([e[0], e[1] * (1 - blend)]);
    if (blend > 0) { let s = 0; for (const e of wts[i].w) s += e[1]; for (const e of wts[i].w) skinW.push([boneOf(e[0]), e[1] / s * blend]); }
    // merge duplicate bone entries (Hand appears in both sets)
    const acc = new Map(); for (const e of skinW) acc.set(e[0], (acc.get(e[0]) || 0) + e[1]);
    mb.vert(shoulder.x + sgn * xa, shoulder.y + y, shoulder.z + z, o.u, o.v, [...acc.entries()], [1, 1, 1]);
    normals.push(sgn * nrm[3 * i], nrm[3 * i + 1], nrm[3 * i + 2]);
    const dom = wts[i].dom, tip = dom > 0 ? smooth(0.55, 1.0, ((x - HAND.segs[dom - 1].finger.base[0]) * HAND.segs[dom - 1].finger.dir[0] + (z - HAND.segs[dom - 1].finger.base[2]) * HAND.segs[dom - 1].finger.dir[2]) / HAND.segs[dom - 1].finger.total) : 0;
    meta.push([xa, nrm[3 * i + 1], tip]);
  }
  for (let t = 0; t < outI.length; t += 3) mirror ? mb.tri(outI[t], outI[t + 2], outI[t + 1]) : mb.tri(outI[t], outI[t + 1], outI[t + 2]);
  mb.endGroup(0);
  const skinCount = mb.count;
  // claws
  const up = new V3(0, 1, 0), d = new V3(), dc = new V3(), eu = new V3(), es = new V3(), c = new V3();
  for (const f of HAND.fingers) {
    const bone = [[B[f.name + '_0' + f.len.length + sfx], 1]], tipJ = f.joints[f.joints.length - 1];
    d.set(f.dir[0], f.dir[1], f.dir[2]); dc.copy(d).multiplyScalar(Math.cos(0.12)).addScaledVector(up, Math.sin(0.12)).normalize();    // leaves the fingertip rising slightly, then hooks down
    eu.copy(up).addScaledVector(dc, -up.dot(dc)).normalize(); es.crossVectors(dc, eu);
    const R = 6, S = 8, len = f.name === 'Thumb' ? 0.034 : 0.04, r0 = f.name === 'Thumb' ? 0.0088 : 0.0084, rows = [];
    for (let q = 0; q <= R; q++) {
      const t = q / R, rr = q === R ? 0 : r0 * Math.pow(1 - t, 0.62), row = [];
      c.set(tipJ[0], tipJ[1], tipJ[2]).addScaledVector(d, -0.006).addScaledVector(up, 0.0052).addScaledVector(dc, len * t).addScaledVector(up, -0.027 * t * t);
      const col = mix3([0.035, 0.028, 0.022], [0.30, 0.26, 0.2], Math.pow(t, 1.6));
      for (let a = 0; a < S; a++) {
        const an = a / S * Math.PI * 2, ex = Math.cos(an) * rr, ey = Math.sin(an) * rr * 0.76;
        row.push(mb.vert(shoulder.x + sgn * (ARM.wrist + c.x + eu.x * ex + es.x * ey), shoulder.y + c.y + eu.y * ex + es.y * ey, shoulder.z + c.z + eu.z * ex + es.z * ey, a / S, t, bone, col));
      }
      rows.push(row);
    }
    for (let q = 0; q < R; q++) for (let a = 0; a < S; a++) { const a1 = (a + 1) % S; mirror ? mb.quad(rows[q][a], rows[q + 1][a], rows[q + 1][a1], rows[q][a1]) : mb.quad(rows[q][a], rows[q][a1], rows[q + 1][a1], rows[q + 1][a]); }
  }
  mb.endGroup(1);
  const geo = mb.build();
  // keep the analytic SDF normals on the skin (smoother than face-averaged ones)
  const n = geo.attributes.normal; for (let i = 0; i < skinCount; i++) n.setXYZ(i, normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]);
  geo.userData.recolor = (sk, target = geo) => { const col = target.attributes.color; meta.forEach((m, i) => { const q = limbColor(sk, m[0], m[1], m[2]); col.setXYZ(i, q[0], q[1], q[2]); }); col.needsUpdate = true; };
  geo.userData.recolor(skin);
  return geo;
}
