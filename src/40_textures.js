// ---------------------------------------------------------------------------
// Procedural textures. All canvases use flipY = false (glTF layout), and normal
// maps are stored green-up, so materials use normalScale.y = -1 in three.js.
// ---------------------------------------------------------------------------
function canvasTex(w, h, srgb) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function putPixels(tex, data) {
  const c = tex.image; c.getContext('2d').putImageData(new ImageData(data, c.width, c.height), 0, 0);
  tex.needsUpdate = true;
}
// Everything that does not depend on the skin is worked out once per texture size and kept:
// which scale a pixel belongs to and how it is shaded, and the height field the relief comes from.
// A new skin then only recolours (a plain loop) and reuses the relief textures that match it.
const PAINT = new Map(), once = (key, make) => { if (!PAINT.has(key)) PAINT.set(key, make()); return PAINT.get(key); };

// Shading of one pixel of a scale, kept apart from its colour: pixel = (base * (1 - g) + crevice * g) * k.
// e = distance to the scale's edge (in scale widths), dy grows toward the tail.
// Grooves stay thin and only a little darker: the relief map does the modelling, not painted outlines.
const SH = { k: 0, g: 0 }, K8 = 255 / 1.25, G8 = 255 / 0.2;
function shadeKG(ventral, e, dy, fy, rnd, px, py) {
  const groove = 1 - smooth(0, ventral ? 0.05 : 0.085, e), rim = smooth(0, 0.4, e);
  const n1 = hash2(px * 13 + 5, py * 7 + 3), n2 = vnoise(px * 0.11, py * 0.11);
  let k = (0.86 + 0.14 * rim) * (1 - 0.2 * groove);
  k *= 0.90 + 0.16 * (ventral ? fy : sat(0.5 + dy * 0.6));       // free margin a touch lighter than the tucked base
  k *= (0.95 + 0.10 * rnd) * (0.965 + 0.07 * n1) * (0.95 + 0.10 * n2);
  SH.k = k; SH.g = groove * 0.2;
}
// Colour every pixel from its table entry (idx 0xFFFF = no scale there).
async function recolour(data, idx, k8, g8, tab, cr) {
  const n = idx.length;
  for (let i0 = 0; i0 < n; i0 += 32768) {
    const i1 = Math.min(n, i0 + 32768);
    for (let i = i0, o = i0 * 4; i < i1; i++, o += 4) {
      const t = idx[i]; data[o + 3] = 255;
      if (t === 0xFFFF) { data[o] = data[o + 1] = data[o + 2] = 40; continue; }
      const k = k8[i] / K8, g = g8[i] / G8, a = (1 - g) * k, b = g * k, q = t * 3;
      data[o] = tab[q] * a + cr[0] * b; data[o + 1] = tab[q + 1] * a + cr[1] * b; data[o + 2] = tab[q + 2] * a + cr[2] * b;
    }
    if (overBudget()) await nextFrame();
  }
}
// Height field -> tangent-space normals. gx/gy turn a per-pixel height step into a slope
// (they carry the texel density and the relief depth).
async function normalsFromHeight(h, W, H, gxRow, gy, wrapY, nrm) {
  for (let y = 0; y < H; y++) {
    const yu = y > 0 ? y - 1 : (wrapY ? H - 1 : 0), yd = y < H - 1 ? y + 1 : (wrapY ? 0 : H - 1);
    const gx = typeof gxRow === 'number' ? gxRow : gxRow[y];
    for (let x = 0; x < W; x++) {
      const xl = x > 0 ? x - 1 : W - 1, xr = x < W - 1 ? x + 1 : 0;
      const sx = (h[y * W + xr] - h[y * W + xl]) * 0.5 * gx, sy = (h[yd * W + x] - h[yu * W + x]) * 0.5 * gy;
      const il = 1 / Math.sqrt(sx * sx + sy * sy + 1), o = (y * W + x) * 4;
      nrm[o] = (-sx * il * 0.5 + 0.5) * 255; nrm[o + 1] = (sy * il * 0.5 + 0.5) * 255; nrm[o + 2] = (il * 0.5 + 0.5) * 255; nrm[o + 3] = 255;
    }
    if ((y & 31) === 31 && overBudget()) await nextFrame();
  }
}
// Height field -> occlusion (red) and roughness (green).
async function ormFromHeight(h, W, H, roughTop, orm) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, o = i * 4, hv = h[i], n = hash2(x * 3 + 11, y * 5 + 7);
      orm[o] = (0.58 + 0.42 * smooth(0, 0.55, hv)) * 255;
      orm[o + 1] = (lerp(0.93, roughTop, smooth(0.12, 0.8, hv)) + (n - 0.5) * 0.07) * 255;
      orm[o + 2] = 0; orm[o + 3] = 255;
    }
    if ((y & 31) === 31 && overBudget()) await nextFrame();
  }
}
// A relief texture made from a cached height field; skins with the same keel (and roughness) share it.
function reliefTex(key, W, H, heights, kind, arg, setup) {
  return once('tex:' + key, async () => {
    const h = await heights(), tex = canvasTex(W, H, false), d = new Uint8ClampedArray(W * H * 4);
    if (kind === 'nrm') await normalsFromHeight(h, W, H, arg.gx, arg.gy, arg.wrapY, d); else { await ormFromHeight(h, W, H, arg, d); tex.userData.mimeType = 'image/jpeg'; }
    putPixels(tex, d); if (setup) setup(tex); return tex;
  });
}

// ---- body: one unique colour map along the whole snake, tiling relief -----
const BODY_TW = 1024, BODY_TH = 4096, TILE_W = 1024, TILE_H = 512, TILE_ROWS = 8, BODY_RELIEF = 0.085;
const BODY_K0 = -6, BODY_NK = Math.ceil(R_TOT) + 6 - BODY_K0 + 1;       // lattice rows the colour map can touch
function bodyBase(W, H) {
  return once(`body:${W}:${H}`, async () => {
    const n = W * H, idx = new Uint16Array(n), k8 = new Uint8Array(n), g8 = new Uint8Array(n), o = LAT;
    for (let py = 0; py < H; py++) {
      const r = (py + 0.5) / H * R_TOT;
      for (let px = 0; px < W; px++) {
        latticeEval((px + 0.5) / W, r, o);
        const ki = o.k - BODY_K0, i = py * W + px;
        shadeKG(o.ventral, o.e, o.dy, o.fy, o.ventral ? hash2(991, o.k) : hash2(o.j * 7 + 3, o.k), px, py);
        idx[i] = o.ventral ? BODY_NK * NC + ki : ki * NC + o.j; k8[i] = SH.k * K8 + 0.5; g8[i] = SH.g * G8 + 0.5;
      }
      if ((py & 15) === 15 && overBudget()) await nextFrame();
    }
    return { idx, k8, g8 };
  });
}
async function paintBodyAlbedo(tex, skin) {
  const W = tex.image.width, H = tex.image.height, base = await bodyBase(W, H), tab = new Float32Array((BODY_NK * NC + BODY_NK) * 3);
  for (let ki = 0; ki < BODY_NK; ki++) {
    const k = ki + BODY_K0, tf = sat(k / R_TOT);
    for (let j = 0; j < NC; j++) tab.set(skin.dorsal((latticeU(j, k) - 0.5) / DU, k, hash2(j * 7 + 3, k), tf), (ki * NC + j) * 3);
    tab.set(skin.ventral(k, hash2(991, k), tf), (BODY_NK * NC + ki) * 3);
  }
  const data = new Uint8ClampedArray(W * H * 4); await recolour(data, base.idx, base.k8, base.g8, tab, skin.crevice);
  putPixels(tex, data);
}
function bodyHeights(W, H, keel) {
  return once(`bodyh:${W}:${H}:${keel}`, async () => {
    const h = new Float32Array(W * H), o = LAT;
    for (let py = 0; py < H; py++) {
      const r = (py + 0.5) / H * TILE_ROWS;
      for (let px = 0; px < W; px++) {
        latticeEval((px + 0.5) / W, r, o);
        const rnd = hash2(o.j * 7 + 3, pmod(o.k, TILE_ROWS) + 40);
        h[py * W + px] = scaleHeight(o.ventral, o.dx, o.dy, o.e, o.fy, keel) * (0.86 + 0.14 * rnd);
      }
      if ((py & 15) === 15 && overBudget()) await nextFrame();
    }
    return h;
  });
}
// pixels per scale width: W*DU across, H/(TILE_ROWS*PR) along
const bodyTile = t => { t.repeat.set(1, R_TOT / TILE_ROWS); };
const bodyNormalTex = (W, H, skin) => reliefTex(`bn:${W}:${H}:${skin.keel}`, W, H, () => bodyHeights(W, H, skin.keel), 'nrm', { gx: W * DU * BODY_RELIEF, gy: H / (TILE_ROWS * PR) * BODY_RELIEF, wrapY: true }, bodyTile);
const bodyOrmTex = (W, H, skin) => reliefTex(`bo:${W}:${H}:${skin.keel}:${skin.rough}`, W, H, () => bodyHeights(W, H, skin.keel), 'orm', skin.rough, bodyTile);

// ---- head: hand-placed shields + small scales, running into the body lattice ----
const HEAD_T = 1024;
const sLat = u => { const t = Math.abs(u - 0.5) * 2; return t < 0.5 ? 0.170 : lerp(0.170, 0.132, smooth(0.5, 1, t)); };
const eyeX = s => arcUp(s) * 0.5 - EYE_UP;        // pelt distance of the eye from the dorsal midline
function buildHeadSeeds() {
  const seeds = [], plates = new Map(), rng = mulberry32(77);
  const plateId = name => { if (!plates.has(name)) plates.set(name, plates.size); return plates.get(name); };
  const add = (chart, x, s, plate, kind, extra = {}) => seeds.push({ chart, x, s, plate: plateId(plate), kind, w: 0.01, rnd: hash2(seeds.length * 3 + 1, plateId(plate)), special: false, ...extra });
  const specials = [];
  const sym = (chart, s, x, rad, name) => {
    if (x === 0) { add(chart, 0, s, name, 0, { special: true }); specials.push([chart, 0, s, rad]); return; }
    for (const sg of [-1, 1]) { add(chart, sg * x, s, name + (sg > 0 ? 'R' : 'L'), 0, { special: true }); specials.push([chart, sg * x, s, rad]); }
  };
  const fu = (s, f) => arcUp(s) * 0.5 * f;
  sym(0, 0.0045, 0, 0.0105, 'rostral');
  sym(0, 0.019, fu(0.019, 0.24), 0.0078, 'internasal');
  sym(0, 0.0205, fu(0.0205, 0.6), 0.0082, 'nasal');
  sym(0, 0.036, fu(0.036, 0.42), 0.0072, 'canthal');
  sym(0, 0.081, eyeX(0.081) - 0.0235, 0.0105, 'supraoc'); sym(0, 0.101, eyeX(0.101) - 0.0235, 0.0105, 'supraoc');
  for (let i = 0; i < 11; i++) { const s = 0.0125 + i * 0.0141; sym(0, s, arcUp(s) * 0.5 - 0.0052, 0.0063, 'supralab' + i); }
  // ring of small scales round the eye, plus the socket itself
  const ex = eyeX(S_EYE);
  for (const sg of [-1, 1]) {
    add(0, sg * ex, S_EYE, 'eye' + sg, 0, { special: true, eye: true }); specials.push([0, sg * ex, S_EYE, EYE_R + 0.0068]);
    for (let i = 0; i < 10; i++) {
      const a = (i + 0.5) / 10 * Math.PI * 2, rr = EYE_R + 0.0034;
      if (Math.sin(a) < -0.6) continue;    // the supraocular shield closes the top
      add(0, sg * (ex + Math.sin(a) * rr), S_EYE + Math.cos(a) * rr, 'oc' + i + sg, 0, { special: true });
    }
  }
  const fl = s => arcLo(s) * 0.5;
  sym(1, 0.0075, 0, 0.0075, 'mental');
  for (let i = 0; i < 12; i++) { const s = 0.0145 + i * 0.0128; sym(1, s, fl(s) - 0.005, 0.0058, 'infralab' + i); }
  sym(1, 0.034, 0.0075, 0.0085, 'chinA'); sym(1, 0.049, 0.008, 0.0085, 'chinA');
  sym(1, 0.068, 0.0095, 0.0085, 'chinB'); sym(1, 0.086, 0.0105, 0.0085, 'chinB');
  // small scales: jittered hexagonal fill, mirrored left/right
  for (const chart of [0, 1]) {
    const a = chart ? 0.0064 : 0.0061;
    let row = 0;
    for (let s = 0.007; s < 0.205; s += a * 0.866, row++) {
      for (let c = 0; c < 60; c++) {
        const x0 = (c + 0.5 * (row & 1)) * a;
        const jx = (rng() - 0.5) * a * 0.3, js = (rng() - 0.5) * a * 0.3;
        const x = x0 === 0 ? 0 : x0 + jx, ss = s + js, half = (chart ? arcLo(ss) : arcUp(ss)) * 0.5;
        if (x > half - 0.0028) break;
        const u = chart ? x / (2 * arcLo(ss)) : 0.5 + x / (2 * arcUp(ss));
        if (ss > sLat(chart ? pmod(u, 1) : u) - 0.3 * scaleW(ss)) continue;
        let ok = true;
        for (const sp of specials) if (sp[0] === chart && Math.hypot(Math.abs(sp[1]) - x, sp[2] - ss) < sp[3]) { ok = false; break; }
        if (!ok) continue;
        if (x === 0) add(chart, 0, ss, 'h' + chart + '_' + row + '_' + c, 0);
        else for (const sg of [-1, 1]) add(chart, sg * x, ss, 'h' + chart + '_' + row + '_' + c + sg, 0);
      }
    }
  }
  // the body lattice, from where it takes over to just past the seam
  const kA = Math.floor(rOfS(0.12)), kB = Math.ceil(rOfS(S_SEAM + 0.03));
  for (let k = kA; k <= kB; k++) {
    const sc = sOfR(k), w = scaleW(sc), nmax = (k & 1) ? NC - 2 : NC - 1;
    for (let j = 0; j <= nmax; j++) {
      const u = latticeU(j, k);
      if (sc < sLat(u)) continue;
      const upper = u >= 0.25 && u <= 0.75, x = upper ? (u - 0.5) * 2 * arcUp(sc) : (u > 0.5 ? u - 1 : u) * 2 * arcLo(sc);
      add(upper ? 0 : 1, x, sc, 'L' + j + '_' + k, 1, { w, lj: j, lk: k, u, rnd: hash2(j * 7 + 3, k), hr: hash2(j * 7 + 3, pmod(k, TILE_ROWS) + 40) });
    }
    if (sc >= sLat(0)) for (let i = 0; i < 7; i++) add(1, (i / 6 - 0.5) * 2 * UV0 * 0.88 * 2 * arcLo(sc), sc, 'V' + k, 2, { w, lk: k, u: 0, rnd: hash2(991, k), hr: hash2(-4, pmod(k, TILE_ROWS) + 40) });
  }
  // behind the mouth corner the two charts are one skin: copy seeds across the lip line
  const n0 = seeds.length;
  for (let i = 0; i < n0; i++) {
    const sd = seeds[i]; if (sd.s < S_CORNER - 0.006) continue;
    const hu = arcUp(sd.s) * 0.5, hl = arcLo(sd.s) * 0.5;
    if (sd.chart === 0) { const t = hu - Math.abs(sd.x); if (t < 0.03) seeds.push({ ...sd, chart: 1, x: -Math.sign(sd.x) * (hl + t), ghost: true }); }
    else { const t = hl - Math.abs(sd.x); if (t < 0.03) seeds.push({ ...sd, chart: 0, x: -Math.sign(sd.x) * (hu + t), ghost: true }); }
  }
  return { seeds, plateCount: plates.size };
}

const HB = { cell: 0.011, x0: -0.16, s0: -0.012, nx: 30, ns: 30 };
function bucketSeeds(seeds) {
  const grids = [[], []];
  for (const g of grids) for (let i = 0; i < HB.nx * HB.ns; i++) g.push([]);
  seeds.forEach((sd, i) => {
    const bx = Math.floor((sd.x - HB.x0) / HB.cell), bs = Math.floor((sd.s - HB.s0) / HB.cell);
    if (bx < 0 || bs < 0 || bx >= HB.nx || bs >= HB.ns) return;
    grids[sd.chart][bs * HB.nx + bx].push(i);
  });
  return grids;
}

let HEAD_SEEDS = null, HEAD_GRIDS = null;
// Per pixel of the head map: its plate, its shading, and its height without (h0) and from (hk) the keel.
function headBase(T) {
  return once('head:' + T, async () => {
    if (!HEAD_SEEDS) { HEAD_SEEDS = buildHeadSeeds(); HEAD_GRIDS = bucketSeeds(HEAD_SEEDS.seeds); }
    const { seeds, plateCount } = HEAD_SEEDS, N = seeds.length;
    const sx = new Float32Array(N), ss = new Float32Array(N), sp = new Int32Array(N);
    seeds.forEach((d, i) => { sx[i] = d.x; ss[i] = d.s; sp[i] = d.plate; });
    const first = new Int32Array(plateCount).fill(-1), eyePlate = new Uint8Array(plateCount);       // the seed that names each plate's colour
    seeds.forEach((d, i) => { if (first[d.plate] >= 0 || d.ghost) return; first[d.plate] = i; if (d.kind !== 2 && d.eye) eyePlate[d.plate] = 1; });
    const nasal = seeds.filter(d => d.special && !d.ghost && Math.abs(d.s - 0.0205) < 1e-6 && d.chart === 0);
    const n = T * T, plate = new Uint16Array(n).fill(0xFFFF), k8 = new Uint8Array(n), g8 = new Uint8Array(n), h0 = new Float32Array(n), hk = new Float32Array(n), gx = new Float32Array(T);
    const RELIEF = 0.00095;
    for (let py = 0; py < T; py++) {
      const s = (py + 0.5) / T * S_SEAM, Aup = arcUp(s), Alo = arcLo(s);
      gx[py] = Math.min(T / (2 * Aup) * RELIEF, 12);
      const bs = Math.floor((s - HB.s0) / HB.cell);
      for (let px = 0; px < T; px++) {
        const u = (px + 0.5) / T, upper = u >= 0.25 && u <= 0.75;
        const X = upper ? (u - 0.5) * 2 * Aup : (u > 0.5 ? u - 1 : u) * 2 * Alo;
        const grid = HEAD_GRIDS[upper ? 0 : 1], bx = Math.floor((X - HB.x0) / HB.cell);
        let d1 = 1e9, i1 = -1;
        for (let gy = bs - 2; gy <= bs + 2; gy++) {
          if (gy < 0 || gy >= HB.ns) continue;
          for (let gxi = bx - 2; gxi <= bx + 2; gxi++) {
            if (gxi < 0 || gxi >= HB.nx) continue;
            const cell = grid[gy * HB.nx + gxi];
            for (let q = 0; q < cell.length; q++) { const i = cell[q], dx = X - sx[i], dy = s - ss[i], d = dx * dx + dy * dy; if (d < d1) { d1 = d; i1 = i; } }
          }
        }
        if (i1 < 0) continue;
        // nearest seed of a different plate gives the distance to this plate's edge
        let e = 1e9; const p1 = sp[i1];
        for (let gy = bs - 2; gy <= bs + 2; gy++) {
          if (gy < 0 || gy >= HB.ns) continue;
          for (let gxi = bx - 2; gxi <= bx + 2; gxi++) {
            if (gxi < 0 || gxi >= HB.nx) continue;
            const cell = grid[gy * HB.nx + gxi];
            for (let q = 0; q < cell.length; q++) {
              const i = cell[q]; if (sp[i] === p1) continue;
              const dx = X - sx[i], dy = s - ss[i], d = dx * dx + dy * dy, sep = Math.hypot(sx[i] - sx[i1], ss[i] - ss[i1]);
              const ee = (d - d1) / (2 * sep); if (ee < e) e = ee;
            }
          }
        }
        const lip = (upper ? Aup : Alo) * 0.5 - Math.abs(X);
        if (s < S_CORNER + 0.004) e = Math.min(e, lip + Math.max(0, s - (S_CORNER - 0.008)) * 3);
        const d = seeds[i1], rnd = d.rnd, idx = py * T + px;
        let hv, keel = 0, mult = 1;
        if (d.kind === 0) {
          hv = Math.pow(smooth(0, 0.0011, e), 0.8) * (0.9 + 0.1 * rnd) * (1 - 0.22 * Math.min(1, d1 / 2.5e-5));   // domed pebble
          shadeKG(false, e / 0.0055, 0, 0.8, rnd, px, py);
        } else {
          const dx = (X - d.x) / d.w, dy = (s - d.s) / d.w, ew = e / d.w, fy = sat(dy / PR + 0.5), m = 0.86 + 0.14 * d.hr;
          hv = scaleHeight(d.kind === 2, dx, dy, ew, fy, 0) * m;
          if (d.kind !== 2) keel = (scaleHeight(false, dx, dy, ew, fy, 1) - scaleHeight(false, dx, dy, ew, fy, 0)) * m;
          shadeKG(d.kind === 2, ew, dy, fy, rnd, px, py);
        }
        if (upper) {
          for (const nz of nasal) {       // nostrils
            const q = Math.hypot((X - nz.x) / 0.0019, (s - nz.s - 0.001) / 0.0028);
            if (q < 1.6) { const k = smooth(1.6, 0.75, q); hv -= k * 1.5; mult *= 1 - 0.85 * k; }
          }
        }
        if (s < S_CORNER && lip < 0.0012) mult *= 0.55 + 0.45 * Math.max(0, lip / 0.0012);
        if (eyePlate[p1]) { hv = 0.1; keel = 0; }
        plate[idx] = p1; k8[idx] = SH.k * mult * K8 + 0.5; g8[idx] = SH.g * G8 + 0.5; h0[idx] = hv; hk[idx] = keel;
      }
      if ((py & 7) === 7 && overBudget()) await nextFrame();
    }
    return { plate, k8, g8, h0, hk, gx, gy: T / S_SEAM * RELIEF, first, eyePlate };
  });
}
const headHeights = (T, keel) => once(`headh:${T}:${keel}`, async () => { const b = await headBase(T); if (!keel) return b.h0; const h = new Float32Array(T * T); for (let i = 0; i < h.length; i++) h[i] = b.h0[i] + keel * b.hk[i]; return h; });
const headClamp = t => { t.wrapT = THREE.ClampToEdgeWrapping; };
const headNormalTex = (T, skin) => once(`tex:hn:${T}:${skin.keel}`, async () => {
  const b = await headBase(T), h = await headHeights(T, skin.keel), tex = canvasTex(T, T, false), d = new Uint8ClampedArray(T * T * 4);
  await normalsFromHeight(h, T, T, b.gx, b.gy, false, d); putPixels(tex, d); headClamp(tex); return tex;
});
const headOrmTex = (T, skin) => reliefTex(`ho:${T}:${skin.keel}:${skin.rough}`, T, T, () => headHeights(T, skin.keel), 'orm', skin.rough, headClamp);
async function paintHeadAlbedo(tex, skin) {
  const T = tex.image.width, base = await headBase(T), { seeds, plateCount } = HEAD_SEEDS;
  const pcol = new Float32Array(plateCount * 3);       // one colour per plate
  for (let p = 0; p < plateCount; p++) {
    if (base.first[p] < 0) continue; const d = seeds[base.first[p]]; let c;
    if (d.kind === 2) c = skin.ventral(d.lk, hash2(991, d.lk), 0);
    else {
      const lower = d.chart === 1, half = (lower ? arcLo(d.s) : arcUp(d.s)) * 0.5;
      const lat = lower ? 2 - Math.abs(d.x) / half : Math.abs(d.x) / half;
      const u = d.kind === 1 ? d.u : (lower ? pmod(d.x / (4 * half), 1) : 0.5 + d.x / (4 * half));
      const hc = skin.head({ lat, s: d.s, lower, rnd: d.rnd });
      const edge = sLat(u);
      if (d.kind === 1) c = mix3(hc, skin.dorsal((d.u - 0.5) / DU, d.lk, hash2(d.lj * 7 + 3, d.lk), 0), smooth(edge - 0.012, edge + 0.045, d.s));
      else c = lower ? mix3(hc, skin.ventral(0, d.rnd, 0), smooth(edge - 0.03, edge, d.s) * 0.7) : mix3(hc, skin.dorsal((u - 0.5) / DU, Math.round(rOfS(d.s)), d.rnd, 0), smooth(edge - 0.035, edge + 0.01, d.s) * 0.6);
      if (d.eye) c = [14, 11, 9];
    }
    pcol.set(c, p * 3);
  }
  const data = new Uint8ClampedArray(T * T * 4); await recolour(data, base.plate, base.k8, base.g8, pcol, skin.crevice);
  putPixels(tex, data);
}

// ---- arms and hands: small pebbled scales, tinted by vertex colour --------
function armBase(T) {
  return once('arm:' + T, async () => {
    const G = 12, px = new Float32Array(G * G), py = new Float32Array(G * G), rr = new Float32Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      px[j * G + i] = (i + 0.5 + (j & 1) * 0.5 + (hash2(i, j + 50) - 0.5) * 0.45) / G;
      py[j * G + i] = (j + 0.5 + (hash2(i + 90, j) - 0.5) * 0.45) / G; rr[j * G + i] = hash2(i * 5 + 1, j * 3 + 2);
    }
    const n = T * T, idx = new Uint16Array(n), k8 = new Uint8Array(n), g8 = new Uint8Array(n), h = new Float32Array(n);
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const u = (x + 0.5) / T, v = (y + 0.5) / T, ci = Math.floor(u * G), cj = Math.floor(v * G);
        let d1 = 9, d2 = 9, i1 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0;
        for (let b = cj - 2; b <= cj + 2; b++) for (let a = ci - 2; a <= ci + 2; a++) {
          const q = pmod(b, G) * G + pmod(a, G);
          let sxx = px[q] + Math.floor(a / G), syy = py[q] + Math.floor(b / G);
          if (sxx - u > 0.5) sxx -= 1; else if (u - sxx > 0.5) sxx += 1;
          const dx = u - sxx, dy = v - syy, d = dx * dx + dy * dy;
          if (d < d1) { d2 = d1; x2 = x1; y2 = y1; d1 = d; i1 = q; x1 = sxx; y1 = syy; } else if (d < d2) { d2 = d; x2 = sxx; y2 = syy; }
        }
        const e = (d2 - d1) / (2 * Math.hypot(x2 - x1, y2 - y1)) * G, edge = smooth(0, 0.16, e), i = y * T + x;
        h[i] = Math.pow(edge, 0.75) * (0.82 + 0.18 * rr[i1]) * (1 - 0.6 * d1 * G * G);
        const gr = 1 - smooth(0, 0.07, e), k = (0.86 + 0.14 * smooth(0, 0.35, e)) * (1 - 0.2 * gr) * (0.9 + 0.2 * rr[i1]) * (0.96 + 0.08 * hash2(x * 13 + 5, y * 7 + 3));
        k8[i] = k * K8 + 0.5; g8[i] = gr * 0.2 * G8 + 0.5;
      }
      if ((y & 15) === 15 && overBudget()) await nextFrame();
    }
    return { idx, k8, g8, h, G };
  });
}
// near-white scales (the limb's colour comes from its vertices); only the grooves take the skin's crevice colour
const armAlbedoTex = (T, skin) => once(`tex:aa:${T}:${skin.crevice.join()}`, async () => {
  const b = await armBase(T), tex = canvasTex(T, T, true), d = new Uint8ClampedArray(T * T * 4);
  await recolour(d, b.idx, b.k8, b.g8, [242, 242, 242], skin.crevice); putPixels(tex, d); tex.userData.mimeType = 'image/jpeg'; return tex;
});
const armNormalTex = (T) => reliefTex(`an:${T}`, T, T, async () => (await armBase(T)).h, 'nrm', { gx: T / 12 * 0.11, gy: T / 12 * 0.11, wrapY: true });
const armOrmTex = (T, skin) => reliefTex(`ao:${T}:${skin.rough}`, T, T, async () => (await armBase(T)).h, 'orm', skin.rough + 0.06);

// ---- eye: iris with a slit (or round) pupil, seen straight on --------------
function paintEye(tex, skin) {
  const c = tex.image, g = c.getContext('2d'), S = c.width, m = S / 2, [inner, outer] = skin.iris;
  const css = a => `rgb(${a[0] | 0},${a[1] | 0},${a[2] | 0})`;
  g.fillStyle = css(mix3(outer, [0, 0, 0], 0.55)); g.fillRect(0, 0, S, S);
  const gr = g.createRadialGradient(m, m, S * 0.06, m, m, S * 0.47);
  gr.addColorStop(0, css(mix3(inner, [255, 255, 255], 0.25))); gr.addColorStop(0.45, css(inner)); gr.addColorStop(0.85, css(outer)); gr.addColorStop(1, css(mix3(outer, [0, 0, 0], 0.7)));
  g.fillStyle = gr; g.beginPath(); g.arc(m, m, S * 0.47, 0, 7); g.fill();
  const rng = mulberry32(5);
  for (let i = 0; i < 520; i++) {       // radial fibres and flecks
    const a = rng() * 6.283, r0 = S * (0.07 + rng() * 0.2), r1 = r0 + S * (0.04 + rng() * 0.16);
    g.strokeStyle = rng() < 0.5 ? `rgba(0,0,0,${0.05 + rng() * 0.16})` : `rgba(255,240,200,${0.04 + rng() * 0.12})`;
    g.lineWidth = 0.6 + rng() * 1.4; g.beginPath(); g.moveTo(m + Math.cos(a) * r0, m + Math.sin(a) * r0); g.lineTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1); g.stroke();
  }
  g.fillStyle = '#050403'; g.beginPath();
  if (skin.round) g.arc(m, m, S * 0.2, 0, 7); else g.ellipse(m, m, S * 0.058, S * 0.36, 0, 0, 7);
  g.fill();
  g.strokeStyle = css(mix3(inner, [255, 255, 255], 0.45)); g.globalAlpha = 0.55; g.lineWidth = S * 0.008; g.beginPath();
  if (skin.round) g.arc(m, m, S * 0.212, 0, 7); else g.ellipse(m, m, S * 0.068, S * 0.37, 0, 0, 7);
  g.stroke(); g.globalAlpha = 1;
  tex.needsUpdate = true;
}
