// ---------------------------------------------------------------------------
// Body shape: one centreline from snout tip (s = 0) to tail tip (s = BODY_L),
// with a cross-section per s. Bind pose = rearing snake, arms in T, tail on the floor.
// ---------------------------------------------------------------------------
const S_HEAD = 0.215;    // occiput: where the Head bone pivots
const S_CORNER = 0.168;  // corner of the mouth: jaw hinge
const S_SEAM = 0.245;    // head material / dense mesh ends here
const HEAD_Y = 1.0, TIP_Z = 0.30;
const S_EYE = 0.092, EYE_R = 0.0128, EYE_UP = 0.0215;   // eye centre sits EYE_UP above the lip, along the skin

const CL_PTS = [
  [0, 1, 0.30], [0, 1, 0.22], [0, 1, 0.15], [0, 1, 0.085],
  [0, 0.997, 0.04], [0, 0.972, -0.012], [0, 0.92, -0.045], [0, 0.85, -0.056], [0, 0.77, -0.052], [0, 0.68, -0.042],
  [0, 0.56, -0.032], [0, 0.43, -0.036], [0, 0.30, -0.07], [0, 0.185, -0.155], [0, 0.09, -0.30], [0, 0.02, -0.50], [0, 0, -0.75],
  [0, 0, -1.2], [0, 0, -1.8], [0, 0, -2.4], [0, 0, -2.9], [0, 0, -3.15],
];
const clCurve = new THREE.CatmullRomCurve3(CL_PTS.map(p => new V3(p[0], p[1], p[2])), false, 'centripetal');
clCurve.arcLengthDivisions = 4000;
const BODY_L = clCurve.getLength();
const L = BODY_L;

const wKey = keyCurve([[0, 0], [0.004, 0.0125], [0.012, 0.0215], [0.03, 0.0315], [0.06, 0.0415], [0.10, 0.052], [0.14, 0.0635], [0.168, 0.069], [0.19, 0.0665], [0.215, 0.0565], [0.245, 0.0465], [0.30, 0.0425], [0.38, 0.0455], [0.47, 0.057], [0.56, 0.066], [0.75, 0.070], [1.1, 0.075], [0.45 * L, 0.078], [0.60 * L, 0.074], [0.75 * L, 0.058], [0.87 * L, 0.036], [0.95 * L, 0.018], [L, 0.0035]]);
const htKey = keyCurve([[0, 0], [0.004, 0.0074], [0.012, 0.0138], [0.03, 0.0218], [0.06, 0.0308], [0.10, 0.0408], [0.14, 0.0462], [0.168, 0.0478], [0.215, 0.0445], [0.245, 0.041], [0.30, 0.040], [0.38, 0.043], [0.47, 0.052], [0.56, 0.059], [0.75, 0.063], [1.1, 0.067], [0.45 * L, 0.070], [0.60 * L, 0.066], [0.75 * L, 0.052], [0.87 * L, 0.033], [0.95 * L, 0.017], [L, 0.0035]]);
const hbKey = keyCurve([[0, 0], [0.004, 0.0045], [0.012, 0.008], [0.03, 0.0125], [0.06, 0.017], [0.10, 0.022], [0.14, 0.027], [0.168, 0.031], [0.215, 0.036], [0.245, 0.038], [0.30, 0.039], [0.38, 0.041], [0.47, 0.048], [0.56, 0.053], [0.75, 0.056], [1.1, 0.059], [0.45 * L, 0.061], [0.60 * L, 0.058], [0.75 * L, 0.046], [0.87 * L, 0.030], [0.95 * L, 0.016], [L, 0.0035]]);
const ntKey = keyCurve([[0, 2.3], [0.03, 2.55], [0.17, 2.5], [0.245, 2.15], [0.5, 2.0], [L, 2.0]]);
const nbKey = keyCurve([[0, 2.2], [0.17, 2.25], [0.3, 2.2], [0.6, 2.5], [0.8 * L, 2.5], [L, 2.1]]);

const softmax = (a, b, k) => 0.5 * (a + b + Math.sqrt((a - b) * (a - b) + k * k));
const _cp = new V3();
function clPos(s, out) {
  s = clamp(s, 0, L);
  if (s <= S_HEAD) return out.set(0, HEAD_Y, TIP_Z - s);
  clCurve.getPointAt(s / L, out);
  out.y = softmax(out.y, hbKey(s), 0.008);   // belly rests on the floor
  return out;
}
// Tangent pointing toward the tail, and the dorsal direction (bind bends stay in the YZ plane).
const _ca = new V3(), _cb = new V3();
function clFrame(s, t, d) {
  clPos(Math.min(s + 0.002, L), _ca); clPos(Math.max(s - 0.002, 0), _cb);
  t.subVectors(_ca, _cb).normalize();
  d.set(0, -t.z, t.y);   // X × t
  return t;
}

// Cross-section: upper arc runs lip(+X, u=.25) → dorsal (u=.5) → lip(-X, u=.75); lower arc the other way round.
// u is proportional to arc length inside each arc, so scales keep their width around the body.
const SEC_M = 40;
function makeSection(wU, ht, wL, hb, nt, nb) {
  const M = SEC_M, up = new Float32Array((M + 1) * 2), lo = new Float32Array((M + 1) * 2), cu = new Float32Array(M + 1), cl = new Float32Array(M + 1);
  const et = 2 / nt, eb = 2 / nb;
  for (let i = 0; i <= M; i++) {
    const ph = Math.PI * i / M, c = Math.cos(ph), sn = Math.max(0, Math.sin(ph));
    up[2 * i] = wU * Math.sign(c) * Math.pow(Math.abs(c), et); up[2 * i + 1] = ht * Math.pow(sn, et);
    lo[2 * i] = -wL * Math.sign(c) * Math.pow(Math.abs(c), eb); lo[2 * i + 1] = -hb * Math.pow(sn, eb);
    if (i) {
      cu[i] = cu[i - 1] + Math.hypot(up[2 * i] - up[2 * i - 2], up[2 * i + 1] - up[2 * i - 1]);
      cl[i] = cl[i - 1] + Math.hypot(lo[2 * i] - lo[2 * i - 2], lo[2 * i + 1] - lo[2 * i - 1]);
    }
  }
  return { up, lo, cu, cl, Aup: cu[M], Alo: cl[M] };
}
function sectionPoint(sec, u, out) {
  let arr, cum, f;
  if (u >= 0.25 && u <= 0.75) { arr = sec.up; cum = sec.cu; f = (u - 0.25) * 2; }
  else { arr = sec.lo; cum = sec.cl; f = u > 0.75 ? (u - 0.75) * 2 : (u + 0.25) * 2; }
  const target = sat(f) * cum[SEC_M];
  let a = 0, b = SEC_M;
  while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= target) a = m; else b = m; }
  const seg = cum[b] - cum[a], t = seg > 1e-9 ? (target - cum[a]) / seg : 0;
  out.x = arr[2 * a] + (arr[2 * b] - arr[2 * a]) * t;
  out.y = arr[2 * a + 1] + (arr[2 * b + 1] - arr[2 * a + 1]) * t;
  return out;
}
// The lower jaw is a touch narrower than the upper lip, so the lip overhangs it.
function sectionAt(s) {
  const mouth = smooth(S_CORNER, S_CORNER - 0.03, s), w = wKey(s);
  return makeSection(w, htKey(s), s < S_CORNER ? w * (1 - 0.035 * mouth) : w, hbKey(s), ntKey(s), nbKey(s));
}
// The mouth line dips mid-jaw and climbs back to the hinge.
const lipDip = s => s < S_CORNER ? -0.0042 * Math.pow(Math.sin(Math.PI * Math.pow(s / S_CORNER, 0.8)), 1.3) : 0;

// ---- lookup tables -------------------------------------------------------
const TAB_DS = 0.002, TAB_N = Math.ceil(L / TAB_DS) + 2;
const tabAup = new Float32Array(TAB_N), tabAlo = new Float32Array(TAB_N);
for (let i = 0; i < TAB_N; i++) { const sec = sectionAt(Math.min(i * TAB_DS, L)); tabAup[i] = sec.Aup; tabAlo[i] = sec.Alo; }
const tabLerp = (tab, s) => { const f = clamp(s, 0, L) / TAB_DS, i = Math.min(TAB_N - 2, Math.floor(f)); return tab[i] + (tab[i + 1] - tab[i]) * (f - i); };
const arcUp = s => tabLerp(tabAup, s), arcLo = s => tabLerp(tabAlo, s);
const circ = s => arcUp(s) + arcLo(s);
let CIRC_MAX = 0; for (let i = 0; i < TAB_N; i++) CIRC_MAX = Math.max(CIRC_MAX, tabAup[i] + tabAlo[i]);

// ---- scale lattice -------------------------------------------------------
// NC dorsal columns in staggered rows (hexagonal shingles), wide ventral plates across the belly.
// Row coordinate r is 0 at the head/body seam and grows toward the tail; one row = one ventral plate.
const NC = 19, UV0 = 0.105, DU = (1 - 2 * UV0) / NC, PR = 1.3;
const scaleW = s => DU * Math.max(circ(s), 0.42 * CIRC_MAX);
const tabR = new Float32Array(TAB_N);
{
  let acc = 0; tabR[0] = 0;
  for (let i = 1; i < TAB_N; i++) { acc += TAB_DS / (PR * scaleW((i - 0.5) * TAB_DS)); tabR[i] = acc; }
  const r0 = tabLerp(tabR, S_SEAM);
  for (let i = 0; i < TAB_N; i++) tabR[i] -= r0;
}
const rOfS = s => tabLerp(tabR, s);
const R_TOT = rOfS(L);
function sOfR(r) {
  let a = 0, b = TAB_N - 1;
  if (r <= tabR[0]) return 0;
  if (r >= tabR[b]) return L;
  while (b - a > 1) { const m = (a + b) >> 1; if (tabR[m] <= r) a = m; else b = m; }
  return (a + (r - tabR[a]) / (tabR[b] - tabR[a])) * TAB_DS;
}

// Nearest dorsal scale in lattice units: a = columns from the ventral edge, r = rows.
const LAT = { j: 0, k: 0, dx: 0, dy: 0, e: 0, ventral: false, fy: 0 };
function latticeEval(u, r, o) {
  const uw = u > 0.5 ? u - 1 : u;
  if (Math.abs(uw) < UV0) {
    const k = Math.round(r), fy = r - k + 0.5;
    o.ventral = true; o.j = -1; o.k = k; o.dx = uw / DU; o.dy = (fy - 0.5) * PR; o.fy = fy;
    o.e = Math.min(fy * PR, (1 - fy) * PR, (UV0 - Math.abs(uw)) / DU);
    return o;
  }
  const a = (u - UV0) / DU, k0 = Math.round(r);
  let d1 = 1e9, d2 = 1e9, j1 = 0, k1 = 0, ax1 = 0, ax2 = 0, k2 = 0;
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    const dy = (r - k) * PR, dy2 = dy * dy, odd = k & 1, off = odd ? 1 : 0.5, nmax = odd ? NC - 2 : NC - 1, jc = Math.round(a - off);
    for (let j = jc - 1; j <= jc + 1; j++) {
      if (j < 0 || j > nmax) continue;
      const ax = j + off, dx = a - ax, d = dx * dx + dy2;
      if (d < d1) { d2 = d1; ax2 = ax1; k2 = k1; d1 = d; j1 = j; k1 = k; ax1 = ax; }
      else if (d < d2) { d2 = d; ax2 = ax; k2 = k; }
    }
  }
  const sep = Math.hypot(ax2 - ax1, (k2 - k1) * PR) || 1;
  o.ventral = false; o.j = j1; o.k = k1; o.dx = a - ax1; o.dy = (r - k1) * PR; o.fy = 0;
  o.e = Math.min((d2 - d1) / (2 * sep), a, NC - a);
  return o;
}
const latticeU = (j, k) => UV0 + (j + ((k & 1) ? 1 : 0.5)) * DU;

// Relief of one scale, 0..1. dx/dy/e are in scale widths; dy grows toward the tail.
function scaleHeight(ventral, dx, dy, e, fy, keel) {
  if (ventral) return smooth(0, 0.10, e) * (0.5 + 0.5 * fy);
  const bev = Math.pow(smooth(0, 0.15, e), 0.7);
  let h = bev * clamp(0.56 + dy * 0.48, 0.22, 1) * (1 - 0.6 * dx * dx);     // rises toward the free (tail-ward) tip
  if (keel > 0) h += keel * 0.42 * Math.exp(-dx * dx / 0.005) * smooth(-0.7, -0.25, dy) * smooth(0.75, 0.35, dy) * bev;
  return h;
}

// ---- bone layout along the centreline -------------------------------------
const S_N3 = 0.30, S_N2 = 0.38, S_C0 = 0.46, S_C1 = 0.60, S_SHOULDER = 0.52;
const TAIL_N = 60, TAIL_SEG = (L - S_C1) / TAIL_N;
// Segments in s order; a ring is weighted to its segment and blends half-way into each neighbour.
const CL_SEGS = [{ name: 'Head', a: S_HEAD - 0.045, b: S_HEAD }, { name: 'Neck_03', a: S_HEAD, b: S_N3 }, { name: 'Neck_02', a: S_N3, b: S_N2 }, { name: 'Neck_01', a: S_N2, b: S_C0 }, { name: 'Chest', a: S_C0, b: S_C1 }];
for (let k = 1; k <= TAIL_N; k++) CL_SEGS.push({ name: 'Tail_' + String(k).padStart(2, '0'), a: S_C1 + (k - 1) * TAIL_SEG, b: S_C1 + k * TAIL_SEG });
function clWeights(s, boneIndex) {
  if (s <= CL_SEGS[0].a) return [[boneIndex.Head, 1]];
  let i = CL_SEGS.length - 1;
  for (let q = 0; q < CL_SEGS.length; q++) if (s < CL_SEGS[q].b) { i = q; break; }
  const g = CL_SEGS[i], t = sat((s - g.a) / (g.b - g.a));
  if (t < 0.5 && i > 0) return [[boneIndex[CL_SEGS[i - 1].name], 0.5 - t], [boneIndex[g.name], 0.5 + t]];
  if (t >= 0.5 && i < CL_SEGS.length - 1) return [[boneIndex[g.name], 1.5 - t], [boneIndex[CL_SEGS[i + 1].name], t - 0.5]];
  return [[boneIndex[g.name], 1]];
}
