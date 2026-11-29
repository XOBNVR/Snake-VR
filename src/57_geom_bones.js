// ---------------------------------------------------------------------------
// What is left when the skin and flesh are gone. One connected skeleton on the
// same rig as the living snake, so a corpse flops with the same physics:
// a hollow skull with open sockets and a hinged jaw, a spine of spool-shaped
// vertebrae running unbroken to the tail tip, a rib each side of every vertebra
// growing out of it, a shoulder girdle, and jointed arm and finger bones.
// A tiling bone texture (pores, grain, hairline cracks, stains) with a normal
// map covers it; vertex colours add shading in the hollows and smears of blood.
// ---------------------------------------------------------------------------
let BONE_TEX = null;
function boneTextures() {
  return BONE_TEX || (BONE_TEX = (async () => {
    const T = 512, h = new Float32Array(T * T), alb = new Uint8ClampedArray(T * T * 4), rng = mulberry32(31);
    // value noise that repeats every (px, py) cells, so the texture tiles
    const pn = (x, y, px, py) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const g = (i, j) => hash2(((i % px) + px) % px + px * 17, ((j % py) + py) % py + py * 31);
      return lerp(lerp(g(xi, yi), g(xi + 1, yi), sx), lerp(g(xi, yi + 1), g(xi + 1, yi + 1), sx), sy);
    };
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const u = x / T, v = y / T;
        const lumps = 0.5 * pn(u * 5, v * 5, 5, 5) + 0.3 * pn(u * 11, v * 11, 11, 11) + 0.2 * pn(u * 23, v * 23, 23, 23);
        const grain = pn(u * 96, v * 7, 96, 7) * 0.6 + pn(u * 190, v * 13, 190, 13) * 0.4;       // fine fibres running along the bone
        h[y * T + x] = 0.6 + 0.3 * (lumps - 0.5) + 0.1 * (grain - 0.5) + 0.05 * (pn(u * 64, v * 64, 64, 64) - 0.5);
      }
      if ((y & 31) === 31 && overBudget()) await nextFrame();
    }
    const dent = (cx, cy, r, depth) => {       // a round pit, wrapped round the tile edges
      const R = Math.ceil(r * 2.4);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const i = (((cy + dy) % T + T) % T) * T + (((cx + dx) % T) + T) % T; h[i] -= depth * Math.exp(-(dx * dx + dy * dy) / (r * r)); }
    };
    for (let i = 0; i < 46; i++) {      // pores come in clusters
      const cx = rng() * T, cy = rng() * T, n = 5 + Math.floor(rng() * 16), spread = 10 + rng() * 34;
      for (let k = 0; k < n; k++) dent(Math.round(cx + (rng() - 0.5) * spread), Math.round(cy + (rng() - 0.5) * spread * 2.2), 1.1 + rng() * 2.6, 0.22 + rng() * 0.4);
    }
    for (let i = 0; i < 9; i++) {       // hairline cracks wander mostly along the grain
      let x = rng() * T, y = rng() * T, a = Math.PI / 2 + (rng() - 0.5) * 0.9; const len = 90 + rng() * 240;
      for (let k = 0; k < len; k++) { dent(Math.round(x), Math.round(y), 0.9, 0.16 + 0.1 * Math.sin(k * 0.21)); a += (rng() - 0.5) * 0.55; x += Math.cos(a) * 1.3; y += Math.sin(a) * 1.3; }
    }
    await nextFrame();
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const i = y * T + x, o = i * 4, u = x / T, v = y / T, hv = h[i];
      const stain = smooth(0.42, 0.78, 0.6 * pn(u * 3 + 0.3, v * 3 + 0.7, 3, 3) + 0.4 * pn(u * 9, v * 9, 9, 9)) * 0.5;      // old yellow-brown staining
      const k = (0.5 + 0.5 * smooth(0.12, 0.56, hv)) * (0.95 + 0.1 * hash2(x * 13 + 5, y * 7 + 3));                         // pits and cracks hold the dirt
      alb[o] = lerp(224, 172, stain) * k; alb[o + 1] = lerp(211, 138, stain) * k; alb[o + 2] = lerp(178, 92, stain) * k; alb[o + 3] = 255;
    }
    const map = canvasTex(T, T, true), nrm = canvasTex(T, T, false), nd = new Uint8ClampedArray(T * T * 4);
    await normalsFromHeight(h, T, T, 7.5, 7.5, true, nd); putPixels(map, alb); putPixels(nrm, nd);
    return { map, nrm };
  })());
}

function boneKit() {
  const mb = new MeshBuilder(), t = new V3(), d = new V3(), c = new V3(), ax = new V3(), u = new V3(), v = new V3(), q = new V3(), cv = new V3();
  const TILE = 0.075;                                                 // metres of bone one tile of the texture covers
  const BONE = [1, 0.98, 0.95], GORE = [0.4, 0.05, 0.045], HORN = [0.2, 0.15, 0.11], SEAM = [0.2, 0.14, 0.09], TOOTH = [1.18, 1.16, 1.12];
  // the tint of one bone: clean, or still smeared with blood
  const tone = seed => { const r = smooth(0.6, 0.8, hash2(seed, 91)) * (0.5 + 0.5 * hash2(seed, 17)), m = 0.84 + 0.16 * hash2(seed * 7 + 1, seed * 3 + 5); return [lerp(BONE[0], GORE[0], r) * m, lerp(BONE[1], GORE[1], r) * m, lerp(BONE[2], GORE[2], r) * m]; };
  const shade = (col, k) => [col[0] * k, col[1] * k, col[2] * k];
  const P = (x, y, z) => new V3(x, y, z), bell = (x, m, w) => Math.exp(-((x - m) * (x - m)) / (w * w));
  const frame = dir => { ax.copy(dir).normalize(); u.set(0, 1, 0); if (Math.abs(ax.y) > 0.9) u.set(1, 0, 0); u.addScaledVector(ax, -u.dot(ax)).normalize(); v.crossVectors(ax, u); };
  let vRun = 0;                                                      // every bone starts somewhere else on the texture
  // A bar of bone through a list of stations [point, half-height, half-width, weights, tint?], closed at both ends.
  // Each ring repeats its first vertex so the texture wraps without a seam.
  const bar = (pts, n = 6, seedCol = BONE) => {
    const rings = []; let vv = (vRun += 0.37), rmax = 0; for (const s of pts) rmax = Math.max(rmax, s[1], s[2]);
    const ur = Math.max(1, Math.round(6.28318 * rmax / TILE));
    pts.forEach((st, i) => {
      const [o, hh, hw, w] = st, col = st[4] || seedCol; frame(q.subVectors(pts[Math.min(i + 1, pts.length - 1)][0], pts[Math.max(i - 1, 0)][0]));
      if (i > 0) vv += o.distanceTo(pts[i - 1][0]) / TILE;
      const ids = []; for (let j = 0; j <= n; j++) { const a = j / n * 6.28318, cu = Math.cos(a) * hh, sv = Math.sin(a) * hw; ids.push(mb.vert(o.x + u.x * cu + v.x * sv, o.y + u.y * cu + v.y * sv, o.z + u.z * cu + v.z * sv, j / n * ur, vv, w, col)); }
      rings.push(ids);
    });
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) mb.quad(rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]);
    const A = pts[0], Z = pts[pts.length - 1], ca = mb.vert(A[0].x, A[0].y, A[0].z, 0.5, vv, A[3], A[4] || seedCol), cb = mb.vert(Z[0].x, Z[0].y, Z[0].z, 0.5, vv, Z[3], Z[4] || seedCol);
    for (let j = 0; j < n; j++) { mb.tri(ca, rings[0][j + 1], rings[0][j]); mb.tri(cb, rings[rings.length - 1][j], rings[rings.length - 1][j + 1]); }
  };
  // a simple tapered round rod (pointed if rb is tiny)
  const rod = (a, b, ra, rb, n, wa, wb, col) => bar([[a, ra, ra, wa], [b, rb, rb, wb]], n, col);
  // a long bone: a shaft with a knuckle at each end, between two points that may ride on different bones
  const longBone = (a, b, r, wa, wb, seed, n = 6, knob = 1.5) => {
    const col = tone(seed), at = f => P(lerp(a.x, b.x, f), lerp(a.y, b.y, f), lerp(a.z, b.z, f)), wm = f => (f < 0.5 ? wa : wb);
    bar([[at(0), r * knob * 0.7, r * knob * 0.7, wa], [at(0.07), r * knob, r * knob * 0.92, wa], [at(0.2), r * 0.92, r * 0.85, wm(0.2)], [at(0.5), r * 0.8, r * 0.76, wm(0.49)], [at(0.8), r * 0.9, r * 0.84, wm(0.8)], [at(0.93), r * knob * 0.95, r * knob * 0.9, wb], [at(1), r * knob * 0.66, r * knob * 0.66, wb]], n, col);
  };

  return { mb, t, d, c, ax, u, v, q, cv, TILE, BONE, GORE, HORN, SEAM, TOOTH, tone, shade, P, bell, frame, bar, rod, longBone };
}
function buildBonesGeometry(B, arms) {
  const { mb, t, d, c, ax, u, v, q, cv, TILE, BONE, GORE, HORN, SEAM, TOOTH, tone, shade, P, bell, frame, bar, rod, longBone } = boneKit();

  // ---- skull ----
  // Cranium: a thin shell a little inside the skin, shaped like the real thing: an upturned snout with open nostrils,
  // a narrow roof between two big round eye sockets, then a slim braincase with a crest down it. The openings are
  // actual holes (you see through the skull), each ringed with a raised rim; the sutures are inlaid seams.
  const HW = [[B.Head, 1]], JW = [[B.Jaw, 1]], NS = 40, rows = [], code = [], stations = [];
  for (let s = 0.002; s < 0.2095; s += s < 0.03 ? 0.0032 : 0.0042) stations.push(s);
  // the outer surface: s along the head, a round it (0 = top); grow lifts a point off the surface
  const cran = (s, a, out, grow = 0) => {
    const cs = Math.cos(a), sn = Math.sin(a), as = Math.abs(sn), up = cs > 0 ? 1 : 0, brain = smooth(0.112, 0.142, s), back = smooth(0.19, 0.209, s), orb = bell(s, 0.092, 0.02);
    const W = wKey(s) * 0.76 * (1 - 0.36 * brain * (1 - 0.35 * back)) * (1 - 0.2 * orb * smooth(0.2, 0.7, cs)), H = htKey(s) * 0.82 * (1 + 0.1 * bell(s, 0.108, 0.03) - 0.25 * back + 0.14 * smooth(0.014, 0.0, s));
    let x = sn * W, y = cs >= 0 ? cs * H : cs * 0.0065;
    y += up * 0.0018 * bell(sn, 0, 0.09) * smooth(0.02, 0.05, s) * (1 - brain);                 // ridge down the snout
    y += up * 0.0026 * bell(as, 0.42, 0.16) * bell(s, 0.045, 0.02);                               // the two nasal plates
    const brow = up * bell(as, 0.72, 0.2) * bell(s, 0.084, 0.02), cheek = bell(as, 0.92, 0.18) * bell(s, 0.113, 0.008) * smooth(-0.3, 0.3, cs);
    x += sn * (0.0048 * brow + 0.006 * cheek); y += 0.0035 * brow;                              // brow over each socket, a bar of bone behind it
    y += up * 0.0022 * bell(as, 0.55, 0.22) * bell(s, 0.165, 0.022);                              // muscle scars either side of the crest
    const l = Math.hypot(x, y) || 1; return out.set(x + x / l * grow, HEAD_Y + y + y / l * grow, TIP_Z - s);
  };
  const holes = [];       // [centre, radius, snap band, facing]
  for (const sg of [1, -1]) {
    const e = eyePlacement(sg); holes.push([P(e.center.x * 0.76, HEAD_Y + (e.center.y - HEAD_Y) * 0.8 + 0.001, e.center.z - 0.002), 0.0152, 0.0027, e.normal.clone()]);
    holes.push([cran(0.021, sg * 0.62, new V3()), 0.0042, 0.0019, null]);                           // nostril
    holes.push([cran(0.147, sg * 1.0, new V3()), 0.0082, 0.0024, null]);                            // the gap behind the eye
  }
  const UR = 3;
  stations.forEach(s => {
    const row = [], cd = [], brain = smooth(0.112, 0.142, s);
    for (let j = 0; j <= NS; j++) {
      const a = (j / NS) * 6.28318, up = Math.cos(a) > 0 ? 1 : 0; cran(s, a, cv); let cc = 0, hollow = 0;
      for (const [o, R, band] of holes) {       // inside an opening, or pulled onto its edge so the hole comes out round
        const dd = cv.distanceTo(o); hollow = Math.max(hollow, smooth(R * 2.1, R, dd));
        if (dd < R - band) cc = 2; else if (dd < R + band && cc < 2) { cv.sub(o).multiplyScalar(R / dd).add(o); cc = Math.max(cc, 1); }
      }
      // tint: darker toward each opening, underneath and down the back; smears of blood
      const smear = smooth(0.68, 0.86, vnoise(s * 55 + 9, Math.sin(a) * 2.1 + Math.cos(a) * 1.3 + 4)) * 0.85, k = (1 - 0.4 * hollow) * (1 - 0.12 * brain) * (up ? 1 : 0.72);
      row.push(mb.vert(cv.x, cv.y, cv.z, j / NS * UR, s / TILE, HW, [lerp(BONE[0], GORE[0], smear) * k, lerp(BONE[1], GORE[1], smear) * k, lerp(BONE[2], GORE[2], smear) * k]));
      cd.push(cc);
    }
    rows.push(row); code.push(cd);
  });
  const keep = (a, b, cc) => !(Math.min(a, b, cc) >= 1 && Math.max(a, b, cc) === 2);
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < NS; j++) {
    if (keep(code[i][j], code[i + 1][j], code[i + 1][j + 1])) mb.tri(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1]);
    if (keep(code[i][j], code[i + 1][j + 1], code[i][j + 1])) mb.tri(rows[i][j], rows[i + 1][j + 1], rows[i][j + 1]);
  }
  const nose = mb.vert(0, HEAD_Y + 0.003, TIP_Z + 0.0015, 0.5, 0, HW, BONE), last = rows.length - 1, nape = mb.vert(0, HEAD_Y + 0.012, TIP_Z - 0.2125, 0.5, 2.9, HW, shade(BONE, 0.8));
  for (let j = 0; j < NS; j++) { mb.tri(nose, rows[0][j], rows[0][j + 1]); mb.tri(nape, rows[last][j + 1], rows[last][j]); }
  // a raised rim of bone round each eye socket and round the gap behind it
  for (const [o, R, , nrm] of holes) {
    if (R < 0.005) continue; const N = nrm ? 16 : 10, rr = nrm ? 0.0024 : 0.0015, ring = [];
    if (nrm) frame(nrm); else frame(q.set(o.x, o.y - HEAD_Y, 0));
    const U = u.clone(), Vv = v.clone(), Ax = ax.clone();
    for (let i = 0; i <= N; i++) { const a = i / N * 6.28318, r = R + rr * 0.55; ring.push([P(o.x + (U.x * Math.cos(a) + Vv.x * Math.sin(a)) * r - Ax.x * 0.0012, o.y + (U.y * Math.cos(a) + Vv.y * Math.sin(a)) * r - Ax.y * 0.0012, o.z + (U.z * Math.cos(a) + Vv.z * Math.sin(a)) * r - Ax.z * 0.0012), rr * (1 + 0.22 * Math.sin(i * 2.1)), rr * (1 + 0.22 * Math.cos(i * 1.7)), HW]); }
    bar(ring, 5, shade(BONE, 0.9));
  }
  // sutures: dark zig-zag seams inlaid across the roof (twice) and down the middle of it
  const strip = pts => { for (let i = 0; i < pts.length - 1; i++) mb.quad(pts[i][0], pts[i][1], pts[i + 1][1], pts[i + 1][0]); };
  const sv = (s, a) => { cran(s, a, cv, 0.0004); return mb.vert(cv.x, cv.y, cv.z, a, s / TILE, HW, SEAM); };
  for (const s0 of [0.0685, 0.1165]) { const pts = []; let i = 0; for (let a = -1.22; a <= 1.221; a += 0.094, i++) { const s = s0 + ((i & 1) ? 0.0021 : -0.0021); pts.push([sv(s - 0.0006, a), sv(s + 0.0006, a)]); } strip(pts); }
  { const pts = []; let i = 0; for (let s = 0.034; s < 0.2; s += 0.0052, i++) { const a = (i & 1) ? 0.045 : -0.045; pts.push([sv(s, a - 0.019), sv(s, a + 0.019)]); } strip(pts); }
  // a thin crest standing along the back of the roof, and a pair of short spurs where the neck muscles tied on
  { const lo = [], hi = []; for (let i = 0; i <= 10; i++) { const s = lerp(0.128, 0.206, i / 10), hgt = 0.0058 * Math.pow(Math.sin(Math.PI * Math.pow(i / 10, 0.8)), 0.7) + 0.0006; cran(s, 0, cv); lo.push(mb.vert(cv.x, cv.y - 0.0008, cv.z, i / 10, 0, HW, shade(BONE, 0.85))); hi.push(mb.vert(cv.x, cv.y + hgt, cv.z - 0.002, i / 10, 0.12, HW, BONE)); }
    for (let i = 0; i < 10; i++) mb.quad(lo[i], hi[i], hi[i + 1], lo[i + 1]); }
  for (const sg of [1, -1]) { cran(0.2, sg * 0.75, cv); rod(cv.clone(), P(cv.x + sg * 0.003, cv.y + 0.003, cv.z - 0.016), 0.0036, 0.0005, 4, HW, HW, tone(96)); }
  // a tooth: a cone that hooks back toward the throat
  const tooth = (o, dx, dy, len, r, w, hook = 0.45) => bar([[o, r, r, w], [P(o.x + dx * len * 0.55, o.y + dy * len * 0.55, o.z - len * 0.12), r * 0.64, r * 0.64, w], [P(o.x + dx * len, o.y + dy * len * 0.92, o.z - len * (0.12 + hook)), r * 0.07, r * 0.07, w]], 4, TOOTH);
  const chin = [];
  for (const sg of [1, -1]) {
    const k = sg > 0 ? 400 : 460, mx = s => sg * wKey(s) * 0.7, my = s => HEAD_Y - 0.0035 + 0.003 * bell(s, 0.02, 0.02);
    // the tooth-bearing bar under the eye, from the snout back past the socket
    bar([0.012, 0.03, 0.05, 0.072, 0.095, 0.118, 0.138].map((s, i) => [P(mx(s) * (s < 0.02 ? 0.6 : 1), my(s), TIP_Z - s), 0.0052 - 0.0003 * i, 0.0034, HW]), 6, tone(k));
    for (let s = 0.02; s < 0.136; s += 0.0118) tooth(P(mx(s), my(s) - 0.003, TIP_Z - s), -sg * 0.12, -1, 0.0125 - 0.03 * Math.abs(s - 0.07), 0.0027, HW);
    for (let s = 0.05; s < 0.135; s += 0.014) tooth(P(sg * wKey(s) * 0.3, HEAD_Y - 0.006, TIP_Z - s), 0, -1, 0.0075, 0.002, HW);                      // the second row, on the palate
    // fang: long and swept back, rooted in the front of that bar
    bar([[P(sg * 0.0145, HEAD_Y - 0.003, TIP_Z - 0.028), 0.0055, 0.0055, HW], [P(sg * 0.014, HEAD_Y - 0.017, TIP_Z - 0.033), 0.0042, 0.0042, HW], [P(sg * 0.0132, HEAD_Y - 0.03, TIP_Z - 0.044), 0.0026, 0.0026, HW], [P(sg * 0.0125, HEAD_Y - 0.038, TIP_Z - 0.058), 0.0003, 0.0003, HW]], 5, TOOTH);
    // the two struts the jaw swings on: one along the braincase, one from its end down and out to the corner of the mouth
    const hinge = P(sg * wKey(0.168) * 0.73, HEAD_Y - 0.0065 - hbKey(0.168) * 0.52, TIP_Z - 0.17), top = P(sg * wKey(0.158) * 0.4, HEAD_Y + htKey(0.158) * 0.5, TIP_Z - 0.16);
    bar([[P(sg * wKey(0.125) * 0.47, HEAD_Y + htKey(0.125) * 0.56, TIP_Z - 0.124), 0.003, 0.0045, HW], [P(sg * wKey(0.142) * 0.44, HEAD_Y + htKey(0.142) * 0.55, TIP_Z - 0.142), 0.0034, 0.005, HW], [top, 0.004, 0.0052, HW]], 6, tone(k + 10));
    bar([[top, 0.0052, 0.0042, HW], [P((top.x + hinge.x) / 2 + sg * 0.002, (top.y + hinge.y) / 2, (top.z + hinge.z) / 2 - 0.002), 0.0044, 0.0036, HW], [hinge, 0.0066, 0.0056, HW]], 6, tone(k + 14));
    // lower jaw: deep and blade-like at the hinge with a hump where the muscle held, slim toward the chin
    const jy = s => HEAD_Y - 0.0075 - hbKey(s) * 0.55 + 0.0035 * smooth(0.03, 0.0, s), jx = s => sg * wKey(Math.min(s, 0.168)) * lerp(0.1, 0.73, smooth(0.0, 0.05, s));
    bar([0.184, 0.176, 0.166, 0.152, 0.136, 0.118, 0.098, 0.076, 0.054, 0.034, 0.018, 0.006].map(s => [P(jx(s), jy(s) + (s > 0.17 ? 0.002 : 0), TIP_Z - s), 0.0036 + 0.0052 * smooth(0.0, 0.14, s) * smooth(0.19, 0.172, s) + 0.0042 * bell(s, 0.138, 0.014), 0.0026 + 0.0018 * smooth(0.0, 0.15, s), JW]), 8, tone(k + 20));
    for (let s = 0.016; s < 0.125; s += 0.0128) tooth(P(jx(s), jy(s) + 0.0045 + 0.004 * smooth(0.0, 0.14, s), TIP_Z - s), -sg * 0.1, 1, 0.0105 - 0.025 * Math.abs(s - 0.06), 0.0024, JW, 0.4);
    chin.push(P(jx(0.006), jy(0.006), TIP_Z - 0.006));
  }
  bar([[chin[0], 0.003, 0.003, JW], [P(0, chin[0].y - 0.0005, chin[0].z + 0.0015), 0.0036, 0.0034, JW], [chin[1], 0.003, 0.003, JW]], 5, BONE);       // the two halves of the jaw meet at the chin

  // ---- shoulders and arms: a girdle off the spine, one bone above the elbow, two below, wrist, palm, fingers, claws ----
  clPos(S_SHOULDER, c); clFrame(S_SHOULDER, t, d); const CW = clWeights(S_SHOULDER, B), mid = P(c.x, c.y + d.y * 0.004, c.z + d.z * 0.004);
  for (const a of arms) {
    const S = a.shoulder, sg = a.sg, sfx = a.sfx, A = (x, y = 0, z = 0) => P(S.x + sg * x, S.y + y, S.z + z), aw = x => armWeights(x, B, sfx), HN = [[B['Hand' + sfx], 1]], k = sg > 0 ? 300 : 340;
    // shoulder blade: a flat bone from the spine out to the joint, with a cup for the arm
    bar([[mid, 0.011, 0.0045, CW], [P(lerp(mid.x, S.x, 0.5), lerp(mid.y, S.y, 0.5) + 0.006, lerp(mid.z, S.z, 0.5) - 0.004), 0.016, 0.004, CW], [A(-0.012), 0.013, 0.008, CW], [A(0.004), 0.015, 0.013, CW]], 6, tone(k + 30));
    longBone(A(0), A(ARM.L1), 0.0125, aw(0.02), aw(ARM.L1 - 0.09), k, 7, 1.55);
    longBone(A(ARM.L1 - 0.006, 0, 0.007), A(ARM.wrist + 0.002, 0, 0.009), 0.0082, aw(ARM.L1 + 0.09), aw(ARM.wrist - 0.06), k + 3, 6, 1.4);       // radius
    longBone(A(ARM.L1 - 0.012, 0.004, -0.007), A(ARM.wrist + 0.002, 0, -0.009), 0.0088, aw(ARM.L1 + 0.09), aw(ARM.wrist - 0.06), k + 4, 6, 1.5);  // ulna, with the point of the elbow
    bar([[A(ARM.wrist - 0.008), 0.009, 0.015, HN], [A(ARM.wrist + 0.008), 0.011, 0.019, HN], [A(ARM.wrist + 0.024), 0.0095, 0.02, HN], [A(ARM.wrist + 0.036), 0.007, 0.017, HN]], 7, tone(k + 5));      // wrist bones
    HAND.fingers.forEach((f, fi) => {
      const J = f.joints.map(j => A(ARM.wrist + j[0], j[1], j[2]));
      longBone(A(ARM.wrist + 0.026, 0, f.base[2] * 0.62), J[0], 0.0056, HN, HN, k + 10 + fi, 5, 1.35);      // palm bone
      for (let i = 0; i < f.len.length; i++) {
        const bw = [[B[f.name + '_0' + (i + 1) + sfx], 1]];
        longBone(J[i], J[i + 1], f.rad[i] * 0.4, bw, bw, k + 20 + fi * 4 + i, 5, 1.45);
        if (i === f.len.length - 1) { const dir = q.subVectors(J[i + 1], J[i]).normalize().clone(), e = J[i + 1]; bar([[e, f.rad[i + 1] * 0.52, f.rad[i + 1] * 0.44, bw], [P(e.x + dir.x * 0.014, e.y + dir.y * 0.014 - 0.003, e.z + dir.z * 0.014), f.rad[i + 1] * 0.36, f.rad[i + 1] * 0.26, bw], [P(e.x + dir.x * 0.03, e.y + dir.y * 0.03 - 0.013, e.z + dir.z * 0.03), 0.0005, 0.0004, bw]], 5, HORN); }      // the claw outlasts the finger
      }
    });
  }
  return mb.build();
}

// ---- spine and ribs: one unbroken column from the back of the skull to the tail tip, pinched into vertebrae ----
// A grown snake is longer because its tail bones stretch. Its skeleton should not have longer vertebrae, it should
// have more of them, so this part is built for a given stretch: vertebrae are spaced evenly along the tail as it will
// be once stretched (and squeezed lengthwise in the rest pose by the same amount the tail bones will pull them out).
const SPINE_STEP = 0.25;                                   // stretch levels the spine is built for
const spineLevel = st => Math.max(0, Math.round((st - 1) / SPINE_STEP));
const SPINE_GEO = new Map();
function spineGeometry(B, level) {
  if (!SPINE_GEO.has(level)) SPINE_GEO.set(level, buildSpineGeometry(B, 1 + level * SPINE_STEP).then(g => (SPINE_GEO.get(level).geo = g, g)));
  return SPINE_GEO.get(level);
}
async function buildSpineGeometry(B, st) {
  const { mb, t, d, c, TILE, BONE, tone, shade, P, bar } = boneKit(), HW = [[B.Head, 1]];
  const DS = 0.036, S0 = S_HEAD - 0.012, S1 = L - 0.012, NT = 7, rvAt = s => (0.2 * wKey(s) + 0.0024) * (0.35 + 0.65 * smooth(L, L * 0.72, s));
  // how much each stretch of the tail is pulled out (as in TailSim), and arc length along it once pulled out
  const uOf = s => (s - S_C1) / (L - S_C1), extra = (st - 1) / (1 - (TAIL_U0 + TAIL_U1) / 2), ks = s => 1 + extra * smooth(TAIL_U0, TAIL_U1, uOf(s));
  const NB = 800, sg = new Float64Array(NB + 1), sAt = i => lerp(S0, S1, i / NB);
  for (let i = 1; i <= NB; i++) sg[i] = sg[i - 1] + ks(sAt(i - 0.5)) * (sAt(i) - sAt(i - 1));
  let hint = 0; const sOf = x => { if (x <= 0) return S0; while (hint > 0 && sg[hint] > x) hint--; while (hint < NB - 1 && sg[hint + 1] < x) hint++; return lerp(sAt(hint), sAt(hint + 1), clamp((x - sg[hint]) / (sg[hint + 1] - sg[hint]), 0, 1)); };
  const NV = Math.floor(sg[NB] / DS), spine = [];
  for (let i = 0; i <= NV * 4; i++) {
    const s = sOf(i * DS / 4), ph = (i % 4) / 4, joint = i % 4 === 0, r = rvAt(s) * (0.76 + 0.34 * Math.pow(Math.abs(Math.cos(Math.PI * ph)), 1.6)), w = clWeights(s, B), col = shade(tone(200 + Math.floor(i / 4)), joint ? 0.62 : 1);
    clPos(s, c); clFrame(s, t, d); const ids = [];
    for (let j = 0; j <= NT; j++) { const a = j / NT * 6.28318, cs = Math.cos(a), sn = Math.sin(a); ids.push(mb.vert(c.x + sn * r, c.y + d.y * cs * r, c.z + d.z * cs * r, j / NT, i * DS / 4 / TILE, w, col)); }
    spine.push(ids);
    if ((i & 63) === 63 && overBudget()) await nextFrame();
  }
  const sEnd = sOf(NV * DS);
  for (let i = 0; i < spine.length - 1; i++) for (let j = 0; j < NT; j++) mb.quad(spine[i][j], spine[i + 1][j], spine[i + 1][j + 1], spine[i][j + 1]);
  { clPos(S0 - 0.004, c); const a = mb.vert(c.x, c.y, c.z, 0.5, 0, HW, BONE); clPos(Math.min(L, sEnd + 0.01 / ks(sEnd)), c); const b = mb.vert(c.x, c.y, c.z, 0.5, 0, clWeights(sEnd, B), BONE); const e = spine.length - 1; for (let j = 0; j < NT; j++) { mb.tri(a, spine[0][j + 1], spine[0][j]); mb.tri(b, spine[e][j], spine[e][j + 1]); } }
  // on every vertebra: a blade standing on its back, and a rib each side growing out of it and round the body wall
  for (let n = 0; n < NV; n++) {
    const s = sOf((n + 0.5) * DS), k = ks(s); clPos(s, c); clFrame(s, t, d); const w = clWeights(s, B), W = wKey(s), col = tone(200 + n), rv = rvAt(s), taper = smooth(L - 0.03, L * 0.62, s), v0 = mb.count;
    const at = (lat, upv, alongv) => P(c.x + lat, c.y + d.y * upv + t.y * alongv, c.z + d.z * upv + t.z * alongv);
    bar([[at(0, rv * 0.5, -DS * 0.1), rv * 0.55, DS * 0.26, w], [at(0, rv + 0.22 * htKey(s), DS * 0.12), rv * 0.32, DS * 0.2, w], [at(0, rv + 0.4 * htKey(s), DS * 0.34), rv * 0.1, DS * 0.07, w]], 4, col);
    if (s >= 0.235 && taper >= 0.1) for (const sgn of [1, -1]) {
      // a curved blade: thick where it leaves the vertebra, sweeping out to the body wall, back a little, and round under the belly
      const pts = [], NR = 9, reach = 0.55 + 0.45 * taper;
      for (let i = 0; i <= NR; i++) {
        const f = i / NR, ph = lerp(0.85, 2.72, Math.pow(f, 0.85)), cs = Math.cos(ph), sn = Math.sin(ph), H = (cs >= 0 ? htKey(s) : hbKey(s)) * 0.86, g = smooth(-0.05, 0.42, f);
        const lat = sgn * lerp(rv * 0.7, sn * W * 0.88 * reach, g), upv = lerp(rv * 0.35, cs * H, g), rr = lerp(0.0056, 0.0017, Math.pow(f, 0.75)) * (0.45 + 0.55 * taper) * (0.62 + W * 6);
        pts.push([at(lat, upv, DS * 0.55 * f * f), rr * (i ? 1 : 1.25), rr * 0.7, w]);
      }
      bar(pts, 5, col);
    }
    if (k > 1.001) {        // squeeze this vertebra along the tail by as much as the tail will stretch it
      const p = mb.p, e = 1 - 1 / k;
      for (let i = v0 * 3; i < p.length; i += 3) { const a = (p[i] - c.x) * t.x + (p[i + 1] - c.y) * t.y + (p[i + 2] - c.z) * t.z; p[i] -= t.x * a * e; p[i + 1] -= t.y * a * e; p[i + 2] -= t.z * a * e; }
    }
    if ((n & 7) === 7 && overBudget()) await nextFrame();
  }
  return mb.build();
}
