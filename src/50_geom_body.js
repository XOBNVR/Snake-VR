// ---------------------------------------------------------------------------
// Head + body: one continuous skin lofted along the centreline. The mouth is a
// slit in that skin (upper and lower lips are separate edges up to the hinge),
// then the head is shaped with sculpt dabs before normals are computed.
// ---------------------------------------------------------------------------
const NRH = 64, NRB = 32, LIP_L = NRH / 4, LIP_R = NRH * 3 / 4;

function arcPoint(sec, lower, f, out) {
  const arr = lower ? sec.lo : sec.up, cum = lower ? sec.cl : sec.cu, target = sat(f) * cum[SEC_M];
  let a = 0, b = SEC_M;
  while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= target) a = m; else b = m; }
  const seg = cum[b] - cum[a], t = seg > 1e-9 ? (target - cum[a]) / seg : 0;
  out.x = arr[2 * a] + (arr[2 * b] - arr[2 * a]) * t; out.y = arr[2 * a + 1] + (arr[2 * b + 1] - arr[2 * a + 1]) * t;
  return out;
}
// Where a ring vertex sits: section coordinates plus the lip shaping, then into model space.
const _sp = { x: 0, y: 0 }, _c = new V3(), _t = new V3(), _d = new V3();
function skinPoint(s, u, forceLower, out, sec) {
  sec = sec || sectionAt(s);
  const upper = !forceLower && u >= 0.25 && u <= 0.75;
  arcPoint(sec, !upper, upper ? (u - 0.25) * 2 : (u > 0.5 ? (u - 0.75) * 2 : (u + 0.25) * 2), _sp);
  const dl = Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75)) * NRH;       // columns from the lip
  let y = _sp.y + lipDip(s) * (dl <= 6 ? 0.5 + 0.5 * Math.cos(Math.PI * dl / 6) : 0);
  if (s < S_CORNER) y += (upper ? -0.0012 : -0.0004) * smooth(S_CORNER, S_CORNER - 0.02, s) * smooth(0.004, 0.02, s) * Math.max(0, 1 - dl / 2.5);
  clPos(s, _c); clFrame(s, _t, _d);
  out.set(_c.x + _sp.x, _c.y + _d.y * y, _c.z + _d.z * y);
  // in-plane outward direction, used to aim the sculpt dabs
  const n = upper ? ntKey(s) : nbKey(s), w = Math.max(1e-4, upper ? wKey(s) : wKey(s)), hh = Math.max(1e-4, upper ? htKey(s) : hbKey(s));
  const gx = Math.sign(_sp.x) * Math.pow(Math.abs(_sp.x) / w, n - 1) / w, gy = (upper ? 1 : -1) * Math.pow(Math.abs(_sp.y) / hh, n - 1) / hh;
  const gl = Math.hypot(gx, gy) || 1;
  out.nx = gx / gl; out.ny = _d.y * gy / gl; out.nz = _d.z * gy / gl;
  return out;
}

// Sculpt dabs in head space [x, height above the mouth line, s]; every dab is mirrored.
function eyeU(side) { return side > 0 ? 0.25 + 0.5 * (EYE_UP / arcUp(S_EYE)) : 0.75 - 0.5 * (EYE_UP / arcUp(S_EYE)); }
function headDabs() {
  const e = skinPoint(S_EYE, eyeU(1), false, new V3());
  const ex = e.x, ey = e.y - HEAD_Y, w = wKey, ht = htKey;
  const nz = skinPoint(0.0205, 0.25 + 0.5 * (1 - 0.58) * 0.5, false, new V3());
  const pit = skinPoint(0.052, 0.25 + 0.5 * 0.13, false, new V3());
  return [
    { c: [ex, ey, S_EYE], r: [0.024, 0.021, 0.024], amt: -0.0068 },                       // eye socket
    { c: [ex - 0.003, ey + 0.0185, S_EYE + 0.002], r: [0.024, 0.012, 0.036], amt: 0.0074 }, // brow shelf
    { c: [w(0.062) * 0.86, ht(0.062) * 0.93, 0.062], r: [0.014, 0.011, 0.024], amt: 0.0034 },  // canthus
    { c: [w(0.04) * 0.84, ht(0.04) * 0.92, 0.04], r: [0.012, 0.009, 0.02], amt: 0.0026 },
    { c: [w(0.05) * 0.99, ht(0.05) * 0.42, 0.052], r: [0.012, 0.012, 0.03], amt: -0.0022 },         // cheek hollow under the canthus
    { c: [w(0.15) * 0.95, ht(0.15) * 0.30, 0.150], r: [0.03, 0.03, 0.042], amt: 0.0048 },      // jaw muscle
    { c: [w(0.125) * 0.9, ht(0.125) * 0.78, 0.127], r: [0.016, 0.014, 0.018], amt: -0.0022 },  // hollow behind the eye
    { c: [nz.x, nz.y - HEAD_Y, 0.0215], r: [0.0062, 0.0062, 0.0066], amt: -0.0024 },           // nostril
    { c: [pit.x, pit.y - HEAD_Y, 0.052], r: [0.0062, 0.0058, 0.0066], amt: -0.0026 },          // heat pit
    { c: [0, ht(0.15), 0.150], r: [0.009, 0.012, 0.05], amt: -0.0016 },                        // crown groove
    { c: [w(0.09) * 0.98, 0.006, 0.09], r: [0.012, 0.009, 0.07], amt: 0.0013 },                // upper lip
    { c: [0, -hbKey(0.115), 0.115], r: [0.032, 0.02, 0.06], amt: 0.003 },                      // throat
    { c: [0, ht(0.03), 0.028], r: [0.02, 0.012, 0.02], amt: 0.0012 },                          // snout dome
  ];
}
let _dabs = null;
function sculpt(p) {
  if (!_dabs) _dabs = headDabs();
  const hx = p.x, hy = p.y - HEAD_Y, hs = TIP_Z - p.z;
  if (hs > 0.26) return p;
  let dn = 0;
  for (const b of _dabs) {
    const q = ((Math.abs(hx) - b.c[0]) / b.r[0]) ** 2 + ((hy - b.c[1]) / b.r[1]) ** 2 + ((hs - b.c[2]) / b.r[2]) ** 2;
    if (q < 1) dn += b.amt * (1 - q) * (1 - q);
  }
  p.x += p.nx * dn; p.y += p.ny * dn; p.z += p.nz * dn;
  return p;
}

function buildBodyGeometry(B) {
  const mb = new MeshBuilder(), P = new V3();
  // ring stations
  const hs = [0.0012, 0.003, 0.0055, 0.0085, 0.012];
  for (let s = 0.012 + 0.0043; s < S_SEAM - 0.0062; s += 0.0043) hs.push(s);
  let iC = 0; hs.forEach((s, i) => { if (Math.abs(s - S_CORNER) < Math.abs(hs[iC] - S_CORNER)) iC = i; }); hs[iC] = S_CORNER;
  const bs = [S_SEAM];
  for (let s = S_SEAM; ;) { s += 0.026; if (s > L - 0.012) break; bs.push(s); }      // (rings as close down the tail as along the body: a grown tail is stretched up to 3.4 times, and its curves should stay round)
  bs.push(L - 0.004);

  const jawW = (s, u, lower) => {
    if (!lower) return 0;
    if (s < S_CORNER) return 1;
    const tl = (0.25 - Math.abs(u > 0.5 ? u - 1 : u)) / 0.25;          // 1 at the belly line, 0 at the lip
    return smooth(0, 0.75, tl) * smooth(S_CORNER + 0.04, S_CORNER, s);
  };
  const weights = (s, u, lower) => {
    const base = clWeights(s, B), j = jawW(s, u, lower);
    if (j <= 0) return base;
    return base.map(e => [e[0], e[1] * (1 - j)]).concat([[B.Jaw, j]]);
  };
  // ---- head rings (64 columns, lips doubled) ----
  const H = hs.length, hv = [], lipLo = [];
  for (let i = 0; i < H; i++) {
    const s = hs[i], sec = sectionAt(s), row = [];
    for (let j = 0; j <= NRH; j++) {
      const u = j / NRH, lower = !(j >= LIP_L && j <= LIP_R);
      sculpt(skinPoint(s, u, false, P, sec));
      row.push(mb.vert(P.x, P.y, P.z, u, s / S_SEAM, weights(s, u, lower)));
    }
    hv.push(row);
    if (i < iC) {
      const pair = [];
      for (const u of [0.25, 0.75]) { sculpt(skinPoint(s, u, true, P, sec)); pair.push(mb.vert(P.x, P.y, P.z, u, s / S_SEAM, weights(s, u, true))); }
      lipLo.push(pair);
    } else lipLo.push([row[LIP_L], row[LIP_R]]);
  }
  const hvid = (i, j, lower) => (lower && j === LIP_L) ? lipLo[i][0] : (lower && j === LIP_R) ? lipLo[i][1] : hv[i][j];
  for (let i = 0; i < H - 1; i++) for (let j = 0; j < NRH; j++) {
    const lower = !(j >= LIP_L && j < LIP_R);
    mb.quad(hvid(i, j, lower), hvid(i + 1, j, lower), hvid(i + 1, j + 1, lower), hvid(i, j + 1, lower));
  }
  // snout caps
  const tipU = mb.vert(0, HEAD_Y + 0.0006, TIP_Z, 0.5, 0, [[B.Head, 1]]), tipL = mb.vert(0, HEAD_Y - 0.0006, TIP_Z - 0.0002, 0, 0, [[B.Jaw, 1]]);
  for (let j = 0; j < NRH; j++) { const lower = !(j >= LIP_L && j < LIP_R); mb.tri(lower ? tipL : tipU, hvid(0, j, lower), hvid(0, j + 1, lower)); }
  // seam ring (32 columns) closing the head, with a 2:1 stitch
  const secS = sectionAt(S_SEAM), seamH = [];
  for (let c = 0; c <= NRB; c++) { skinPoint(S_SEAM, c / NRB, false, P, secS); seamH.push(mb.vert(P.x, P.y, P.z, c / NRB, 1, weights(S_SEAM, c / NRB, false))); }
  for (let c = 0; c < NRB; c++) {
    const h0 = hv[H - 1][2 * c], h1 = hv[H - 1][2 * c + 1], h2 = hv[H - 1][2 * c + 2], b0 = seamH[c], b1 = seamH[c + 1];
    mb.tri(h0, b0, h1); mb.tri(h1, b0, b1); mb.tri(h1, b1, h2);
  }
  mb.endGroup(0);
  const headVerts = mb.count;
  // ---- body rings ----
  const bv = [];
  for (let i = 0; i < bs.length; i++) {
    const s = bs[i], sec = sectionAt(s), row = [], v = rOfS(s) / R_TOT, wts = clWeights(s, B);
    for (let c = 0; c <= NRB; c++) { skinPoint(s, c / NRB, false, P, sec); row.push(mb.vert(P.x, P.y, P.z, c / NRB, v, wts)); }
    bv.push(row);
  }
  for (let i = 0; i < bs.length - 1; i++) for (let c = 0; c < NRB; c++) mb.quad(bv[i][c], bv[i + 1][c], bv[i + 1][c + 1], bv[i][c + 1]);
  clPos(L, P);
  const tailTip = mb.vert(P.x, P.y, P.z, 0.5, 1, clWeights(L, B));
  for (let c = 0; c < NRB; c++) mb.tri(bv[bs.length - 1][c], tailTip, bv[bs.length - 1][c + 1]);
  mb.endGroup(1);

  const geo = mb.build();
  // shade across the UV seam (belly line) and the head/body seam as one surface, but keep the lips crisp
  const pos = geo.attributes.position, nrm = geo.attributes.normal;
  const merge = (a, b) => { const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b), l = Math.hypot(x, y, z) || 1; nrm.setXYZ(a, x / l, y / l, z / l); nrm.setXYZ(b, x / l, y / l, z / l); };
  for (let i = 0; i < H; i++) merge(hv[i][0], hv[i][NRH]);
  for (let i = 0; i < bs.length; i++) merge(bv[i][0], bv[i][NRB]);
  merge(seamH[0], seamH[NRB]);
  for (let c = 0; c <= NRB; c++) { merge(seamH[c], bv[0][c]); }
  merge(seamH[0], seamH[NRB]); merge(bv[0][0], bv[0][NRB]);
  return { geo, hs, iC, hv, lipLo, headVerts, pos };
}

// ---- mouth lining, teeth, fangs ---------------------------------------------
function buildMouthGeometry(B, body) {
  const mb = new MeshBuilder(), K = 12, { hs, iC, hv, lipLo, pos } = body;
  const gum = [0.56, 0.27, 0.26], flesh = [0.40, 0.12, 0.14], dark = [0.035, 0.008, 0.012], ivory = [0.93, 0.90, 0.80];
  const rowsS = hs.slice(0, iC + 1).concat([S_CORNER + 0.008, S_CORNER + 0.017, S_CORNER + 0.028]);
  const pal = [], flo = [], _a = new V3(), _b = new V3();
  // the lining must stay inside the skull and the jaw, so both vaults are capped by the local skin depth
  const archP = s => Math.min(0.021 * smooth(0, 0.05, s) * (1 - 0.45 * smooth(S_CORNER - 0.03, S_CORNER + 0.028, s)), 0.6 * htKey(s));
  const archF = s => Math.min(0.019 * smooth(0, 0.05, s) * (1 - 0.3 * smooth(S_CORNER - 0.03, S_CORNER + 0.028, s)), 0.58 * hbKey(s));
  const palY = (s, t) => archP(s) * Math.pow(1 - (2 * t - 1) ** 2, 0.7), floY = (s, t) => -archF(s) * Math.pow(1 - (2 * t - 1) ** 2, 0.7);
  rowsS.forEach((s, i) => {
    let ul, ur, ll, lr;
    if (i <= iC) {
      ul = _a.fromBufferAttribute(pos, hv[i][LIP_L]).clone(); ur = _a.fromBufferAttribute(pos, hv[i][LIP_R]).clone();
      ll = _a.fromBufferAttribute(pos, lipLo[i][0]).clone(); lr = _a.fromBufferAttribute(pos, lipLo[i][1]).clone();
    } else {
      const k = lerp(1, 0.4, (s - S_CORNER) / 0.028), w = wKey(s) * k, c = clPos(s, _b);
      ul = ll = new V3(w, c.y, c.z); ur = lr = new V3(-w, c.y, c.z);
    }
    // darker toward the throat (and right behind the lips, where the notch would show the lining)
    const throat = Math.max(Math.pow(smooth(0.035, S_CORNER + 0.012, s), 1.5), smooth(0.022, 0.004, s) * 0.85), back = s > S_CORNER ? smooth(S_CORNER + 0.03, S_CORNER, s) * 0.8 : 1;
    const pr = [], fr = [];
    for (let k = 0; k <= K; k++) {
      const t = k / K;
      _a.lerpVectors(ul, ur, t); _a.y += palY(s, t);
      const mid = Math.pow(Math.sin(Math.PI * t), 0.7);
      pr.push(mb.vert(_a.x, _a.y, _a.z, t, i / rowsS.length, [[B.Head, 1]], mix3(mix3(gum, flesh, mid * (0.75 + 0.25 * Math.cos(t * 25))), dark, throat)));
      _a.lerpVectors(ll, lr, t); _a.y += floY(s, t);
      fr.push(mb.vert(_a.x, _a.y, _a.z, t, i / rowsS.length, [[B.Jaw, back], [B.Head, 1 - back]], mix3(mix3(gum, flesh, mid), dark, Math.min(1, throat * 1.1))));
    }
    pal.push(pr); flo.push(fr);
  });
  for (let i = 0; i < rowsS.length - 1; i++) for (let k = 0; k < K; k++) {
    mb.quad(pal[i][k], pal[i][k + 1], pal[i + 1][k + 1], pal[i + 1][k]);     // faces down
    mb.quad(flo[i][k], flo[i + 1][k], flo[i + 1][k + 1], flo[i][k + 1]);     // faces up
  }
  const last = rowsS.length - 1, cs = rowsS[last], cc = clPos(cs, _b);
  const cap = mb.vert(cc.x, cc.y, cc.z - 0.004, 0.5, 1, [[B.Head, 1]], dark);
  for (let k = 0; k < K; k++) { mb.tri(pal[last][k], pal[last][k + 1], cap); mb.tri(flo[last][k + 1], flo[last][k], cap); }

  // teeth: 4-sided spikes; fangs: curved, hinged on their own bones
  const spike = (bx, by, bz, dx, dy, dz, r, len, bones, col, curve = 0, rings = 1) => {
    const d = new V3(dx, dy, dz).normalize(), sx = new V3(1, 0, 0), sy = new V3().crossVectors(d, sx).normalize(); sx.crossVectors(sy, d);
    const sides = rings > 1 ? 6 : 4, ringsV = [];
    for (let q = 0; q < rings; q++) {
      const t = q / rings, rr = r * Math.pow(1 - t, 0.75), row = [];
      for (let a = 0; a < sides; a++) {
        const an = a / sides * Math.PI * 2, cx = Math.cos(an) * rr, cy = Math.sin(an) * rr;
        row.push(mb.vert(bx + d.x * len * t + sx.x * cx + sy.x * cy, by + d.y * len * t + sx.y * cx + sy.y * cy - curve * t * t, bz + d.z * len * t + sx.z * cx + sy.z * cy, 0, 0, bones, col));
      }
      ringsV.push(row);
    }
    const tip = mb.vert(bx + d.x * len, by + d.y * len - curve, bz + d.z * len, 0, 0, bones, col);
    for (let q = 0; q < rings - 1; q++) for (let a = 0; a < sides; a++) mb.quad(ringsV[q][a], ringsV[q][(a + 1) % sides], ringsV[q + 1][(a + 1) % sides], ringsV[q + 1][a]);
    for (let a = 0; a < sides; a++) mb.tri(ringsV[rings - 1][a], ringsV[rings - 1][(a + 1) % sides], tip);
  };
  for (const sg of [-1, 1]) {
    for (let s = 0.03; s < 0.145; s += 0.0105) {
      const z = TIP_Z - s, yu = HEAD_Y + lipDip(s);
      spike(sg * (wKey(s) - 0.0045), yu + 0.0015, z, 0, -0.86, -0.5, 0.0012, 0.0056, [[B.Head, 1]], ivory);
      spike(sg * (wKey(s) - 0.0048), yu - 0.0012, z + 0.004, 0, 0.86, -0.5, 0.0011, 0.005, [[B.Jaw, 1]], ivory);
    }
    for (let s = 0.045; s < 0.13; s += 0.012) {
      const t = 0.5 - sg * 0.21;
      spike(sg * wKey(s) * 0.42, HEAD_Y + lipDip(s) + palY(s, t) + 0.0008, TIP_Z - s, 0, -0.86, -0.5, 0.0011, 0.0046, [[B.Head, 1]], ivory);
    }
    // fang, folded back along the palate in the bind pose
    const fb = FANG_PIVOT(sg);
    spike(fb.x, fb.y, fb.z, 0, -0.16, -1, 0.0033, 0.027, [[sg > 0 ? B.Fang_L : B.Fang_R, 1]], ivory, 0.0065, 6);
  }
  const geo = mb.build();
  return geo;
}
const FANG_PIVOT = sg => new V3(sg * 0.0165, HEAD_Y + lipDip(0.036) + 0.009, TIP_Z - 0.036);

// ---- forked tongue, retracted in the bind pose ---------------------------------
const TONGUE = { base: 0.150, tip: 0.016, fork: 0.024 };
function buildTongueGeometry(B, skin) {
  const mb = new MeshBuilder(), y0 = HEAD_Y - 0.0035, len = TONGUE.base - TONGUE.tip;
  const bones = z => { const t = sat((TIP_Z - TONGUE.base - z) / -(len)); return t < 0.45 ? [[B.Tongue_01, 1 - t / 0.45 * 0.5], [B.Tongue_02, t / 0.45 * 0.5]] : (t < 0.75 ? [[B.Tongue_02, 1 - (t - 0.45) / 0.3 * 0.6], [B.Tongue_03, (t - 0.45) / 0.3 * 0.6]] : [[B.Tongue_03, 1]]); };
  const col = t => { const c = skin.tongue.map(srgb2lin); return [c[0] * (1 - 0.5 * t) + 0.02, c[1] * (1 - 0.5 * t) + 0.005, c[2] * (1 - 0.5 * t) + 0.008]; };
  const tube = (pts) => {    // pts: [x, z, halfW, halfT, t]
    const rows = [];
    for (const p of pts) {
      const row = [];
      for (let a = 0; a < 8; a++) { const an = a / 8 * Math.PI * 2; row.push(mb.vert(p[0] + Math.cos(an) * p[2], y0 + Math.sin(an) * p[3], p[1], a / 8, p[4], bones(p[1]), col(p[4]))); }
      rows.push(row);
    }
    for (let i = 0; i < rows.length - 1; i++) for (let a = 0; a < 8; a++) mb.quad(rows[i][a], rows[i][(a + 1) % 8], rows[i + 1][(a + 1) % 8], rows[i + 1][a]);
    return rows;
  };
  const zB = TIP_Z - TONGUE.base, zF = TIP_Z - TONGUE.tip - TONGUE.fork, zT = TIP_Z - TONGUE.tip, stem = [];
  for (let i = 0; i <= 9; i++) { const t = i / 9; stem.push([0, lerp(zB, zF, t), lerp(0.0048, 0.0034, t), lerp(0.0019, 0.0013, t), t * 0.8]); }
  tube(stem);
  for (const sg of [-1, 1]) {
    const tine = [];
    for (let i = 0; i <= 5; i++) { const t = i / 5; tine.push([sg * (0.0016 + t * 0.0052), lerp(zF - 0.001, zT, t), lerp(0.0018, 0.00025, t), lerp(0.0012, 0.0002, t), 0.8 + 0.2 * t]); }
    tube(tine);
  }
  return mb.build();
}

// ---- eye: a domed cap with the iris mapped straight on --------------------------
function buildEyeGeometry() {
  const g = new THREE.BufferGeometry(), p = [], uv = [], n = [], idx = [], RINGS = 9, SEG = 22, TH = 1.85;
  for (let i = 0; i <= RINGS; i++) {
    const th = TH * i / RINGS, st = Math.sin(th), ct = Math.cos(th), k = 0.47 * Math.min(1.12, st / Math.sin(1.08));
    for (let j = 0; j <= SEG; j++) {
      const ph = j / SEG * Math.PI * 2, x = st * Math.cos(ph), y = st * Math.sin(ph);
      p.push(x * EYE_R, y * EYE_R, ct * EYE_R); n.push(x, y, ct); uv.push(0.5 + Math.cos(ph) * k, 0.5 - Math.sin(ph) * k);
    }
  }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < SEG; j++) { const a = i * (SEG + 1) + j, b = a + SEG + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
// Eye centre and outward direction on the sculpted head (side = +1 is the snake's left, +X).
function eyePlacement(side) {
  const P = sculpt(skinPoint(S_EYE, eyeU(side), false, new V3()));
  const n = new V3(P.nx, P.ny + 0.12, P.nz + 0.16).normalize();        // tip the gaze a little up and forward
  const sink = EYE_R - 0.0056;
  return { center: new V3(P.x - P.nx * sink, P.y - P.ny * sink, P.z - P.nz * sink), normal: n };
}
