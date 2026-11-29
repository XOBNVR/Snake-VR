// ---------------------------------------------------------------------------
// Room: floor, four walls, pillars and blocks. Every solid is an axis-aligned
// box, shared by the tail physics and by hand locomotion in VR.
// ---------------------------------------------------------------------------
class World {
  constructor(scene, opts = {}) {
    this.boxes = []; this.grid = null; this.group = new THREE.Group(); this.group.name = 'Room'; scene.add(this.group);
    this.debug = new THREE.Group(); this.debug.visible = false; scene.add(this.debug);
    const noise = (w, base, amp, tiles) => {
      const t = canvasTex(w, w, true), d = new Uint8ClampedArray(w * w * 4);
      for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
        const u = x / w, v = y / w;
        let n = 0, a = 0.5, f = 6;
        for (let o = 0; o < 4; o++) {   // tileable value noise
          const fx = u * f, fy = v * f, xi = Math.floor(fx), yi = Math.floor(fy), xf = fx - xi, yf = fy - yi, sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
          const h = (i, j) => hash2(pmod(i, f) + o * 31, pmod(j, f) + o * 17);
          n += a * lerp(lerp(h(xi, yi), h(xi + 1, yi), sx), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), sx), sy); a *= 0.5; f *= 2;
        }
        let k = 1 + (n - 0.47) * amp + (hash2(x, y) - 0.5) * 0.05;
        if (tiles) { const gx = Math.abs(((u * tiles) % 1) - 0.5), gy = Math.abs(((v * tiles) % 1) - 0.5), g = Math.max(gx, gy); k *= 0.55 + 0.45 * smooth(0.5, 0.488, g); k *= 0.93 + 0.14 * hash2(Math.floor(u * tiles), Math.floor(v * tiles) + 7); }
        const o = (y * w + x) * 4; d[o] = base[0] * k; d[o + 1] = base[1] * k; d[o + 2] = base[2] * k; d[o + 3] = 255;
      }
      putPixels(t, d); return t;
    };
    const back = opts.style === 'backrooms', R = this.half = opts.half || 5, Hh = back ? 3.4 : (opts.arena ? 2.4 : 3.2);
    const floorTex = back ? this._carpet() : noise(1024, opts.arena ? hex(0x55513f) : hex(0x4a473f), 0.5, 2); floorTex.repeat.set(back ? R * 0.8 : R, back ? R * 0.8 : R);
    const stoneTex = noise(512, hex(0x6a665b), 0.55, 0);
    const wallTex = back ? this._wallpaper() : noise(512, hex(opts.arena ? 0x5b574b : 0x3a3b35), 0.4, 0); wallTex.repeat.set(back ? 2 * R / 1.6 : Math.max(3, R * 0.6), back ? Hh / 1.6 : 1);
    this.mat = {
      floor: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.96, envMapIntensity: 0.25 }),
      stone: new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.92, envMapIntensity: 0.3 }),
      wall: new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.97, envMapIntensity: 0.2 }),
    };
    if (!back) { const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, 2 * R), this.mat.floor); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.group.add(floor); }
    // walls face inward only, so an orbiting camera outside the room still sees in
    if (!back) for (const [x, z, ry] of [[0, -R, 0], [0, R, Math.PI], [-R, 0, Math.PI / 2], [R, 0, -Math.PI / 2]]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, Hh), this.mat.wall); w.position.set(x, Hh / 2, z); w.rotation.y = ry; w.receiveShadow = true; this.group.add(w);
      this.addCollider(x + Math.sign(x) * 0.5, Hh / 2, z + Math.sign(z) * 0.5, x ? 1 : 2 * R + 2, opts.arena ? 80 : Hh + 2, z ? 1 : 2 * R + 2);
    }
    if (back) this._backrooms(opts.seed || 7, Hh); else if (opts.arena) this._arena(opts.seed || 11);
    else {
      this.block(-1.8, 1.2, -1.4, 0.5, 2.4, 0.5); this.block(2.9, 1.2, -0.6, 0.5, 2.4, 0.5);
      this.block(1.5, 0.2, 0.9, 1.0, 0.4, 0.7); this.block(-1.9, 0.3, 1.3, 0.6, 0.6, 0.6);
      this.block(0.3, 0.25, -3.9, 2.4, 0.5, 0.3); this.block(-3.2, 0.12, -2.6, 1.4, 0.24, 1.4);
    }
  }
  // ---- backrooms: an endless-feeling office floor. Mustard wallpaper, damp carpet, a low tiled ceiling with
  // strip lights, and chairs that did not quite load into the right place. One seed builds the same maze for everyone. ----
  _tex(size, fn) { const t = canvasTex(size, size, true), d = new Uint8ClampedArray(size * size * 4); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const c = fn(x, y, x / size, y / size), o = (y * size + x) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; } putPixels(t, d); return t; }
  _pn(u, v, f, seed) { const fx = u * f, fy = v * f, xi = Math.floor(fx), yi = Math.floor(fy), xf = fx - xi, yf = fy - yi, sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf), h = (i, j) => hash2(pmod(i, f) + seed * 31, pmod(j, f) + seed * 17); return lerp(lerp(h(xi, yi), h(xi + 1, yi), sx), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), sx), sy); }
  _wallpaper() {      // one tile = 1.6 m: mustard yellow, faint vertical stripes, a small repeating arrow motif, old stains
    return this._tex(512, (x, y, u, v) => {
      const stripe = 0.96 + 0.04 * Math.cos(u * Math.PI * 2 * 10), mx = x % 64, my = y % 64, arrow = Math.abs(Math.abs(mx - 32) - (my % 32) * 0.9) < 1.6 && my % 32 < 22 ? 0.9 : 1;
      const stain = 1 - 0.22 * smooth(0.55, 0.85, 0.6 * this._pn(u, v, 4, 1) + 0.4 * this._pn(u, v, 11, 2)), k = stripe * arrow * stain * (0.96 + 0.08 * hash2(x * 3 + 1, y * 7 + 5));
      return [196 * k, 170 * k, 78 * k];
    });
  }
  _carpet() {         // one tile = 2.5 m: short beige pile, darker where it is damp
    return this._tex(512, (x, y, u, v) => {
      const pile = 0.86 + 0.28 * hash2(x * 5 + 3, y * 11 + 7) * (0.6 + 0.4 * hash2(x >> 1, y >> 1)), damp = 1 - 0.3 * smooth(0.5, 0.8, 0.55 * this._pn(u, v, 3, 5) + 0.45 * this._pn(u, v, 9, 6)), k = pile * damp;
      return [150 * k, 128 * k, 84 * k];
    });
  }
  _ceilingTex() {     // one tile = 1.2 m: four acoustic panels with seams and pin holes
    return this._tex(256, (x, y) => {
      const sx = x % 128, sy = y % 128, seam = sx < 2 || sy < 2 ? 0.55 : 1, hole = hash2(x * 7 + 1, y * 13 + 3) > 0.94 ? 0.72 : 1, k = seam * hole * (0.94 + 0.08 * hash2(x >> 2, y >> 2));
      return [206 * k, 200 * k, 176 * k];
    });
  }
  // merge a list of boxes [cx, cy, cz, sx, sy, sz, tint] into one mesh; UVs follow each face's real size
  _merge(list, tile, mat, floorDark = 1) {
    const P = [], N = [], U = [], C = [], I = [];
    for (const [cx, cy, cz, sx, sy, sz, tint = 1] of list) {
      const g = new THREE.BoxGeometry(sx, sy, sz), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, base = P.length / 3, dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]], ox = hash2(cx * 7.3, cz * 3.1), oy = 0;
      for (let i = 0; i < p.count; i++) { const f = Math.floor(i / 4), low = p.getY(i) < 0 ? floorDark : 1; P.push(p.getX(i) + cx, p.getY(i) + cy, p.getZ(i) + cz); N.push(n.getX(i), n.getY(i), n.getZ(i)); U.push(uv.getX(i) * dims[f][0] / tile + ox, uv.getY(i) * dims[f][1] / tile + oy); C.push(tint * low, tint * low, tint * low * 0.97); }
      for (let i = 0; i < g.index.count; i++) I.push(g.index.array[i] + base);
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I);
    const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; this.group.add(m); return m;
  }
  // a small prop made of boxes [cx, cy, cz, sx, sy, sz, [r, g, b]], coloured per part
  _parts(list) {
    const P = [], N = [], C = [], I = [];
    for (const [cx, cy, cz, sx, sy, sz, col] of list) { const g = new THREE.BoxGeometry(sx, sy, sz), p = g.attributes.position, nn = g.attributes.normal, base = P.length / 3; for (let i = 0; i < p.count; i++) { P.push(p.getX(i) + cx, p.getY(i) + cy, p.getZ(i) + cz); N.push(nn.getX(i), nn.getY(i), nn.getZ(i)); C.push(col[0], col[1], col[2]); } for (let i = 0; i < g.index.count; i++) I.push(g.index.array[i] + base); g.dispose(); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I); return geo;
  }
  _inst(geo, mat, mats, shadow = true) { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length)); mats.forEach((x, i) => m.setMatrixAt(i, x)); m.count = mats.length; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; this.group.add(m); return m; }
  _backrooms(seed, H) {
    const rng = mulberry32(seed), R = this.half, CELL = 8, n = Math.round(2 * R / CELL), T = 0.3, DEEP = 1.6, walls = [], skirt = [], faces = [], posts = new Set(), spots = this.spawns = [];
    this.ceil = H;
    // ---- nothing here is quite level: the floor has smooth dips and swells, the ceiling sags. Two height grids,
    // shared by the meshes and by every collision, so what you see is what you stand on. ----
    const GS = this.gs = 0.75, gn = this.gn = Math.round(2 * R / GS) + 1, fl = this.hf = new Float32Array(gn * gn), sag = this.sg = new Float32Array(gn * gn);
    const blobs = (arr, count, r0, r1, d0, d1) => {
      for (let k = 0; k < count; k++) {
        const cx = (rng() * 2 - 1) * (R - 7), cz = (rng() * 2 - 1) * (R - 7), r = r0 + rng() * (r1 - r0), dep = d0 + rng() * (d1 - d0);
        const i0 = Math.max(0, Math.floor((cx - r + R) / GS)), i1 = Math.min(gn - 1, Math.ceil((cx + r + R) / GS)), j0 = Math.max(0, Math.floor((cz - r + R) / GS)), j1 = Math.min(gn - 1, Math.ceil((cz + r + R) / GS));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const q = ((i * GS - R - cx) ** 2 + (j * GS - R - cz) ** 2) / (r * r); if (q < 1) arr[j * gn + i] += dep * (1 - q) * (1 - q) * (1 + 2 * q); }
      }
    };
    blobs(fl, 18, 3, 7.5, -0.4, -1.0); blobs(fl, 8, 2.5, 5.5, 0.14, 0.38); blobs(sag, 14, 3, 6.5, 0.25, 0.8);
    for (let i = 0; i < fl.length; i++) { if (fl[i] < -0.9) fl[i] = -0.9 - 0.4 * (1 - Math.exp((fl[i] + 0.9) / 0.4)); sag[i] = Math.min(sag[i], 0.95); }      // where dips overlap they level off instead of adding up into a pit
    const sheet = (arr, sign, y0, mat, uvs) => {       // one mesh over the whole floor (or under the whole ceiling)
      const P = new Float32Array(gn * gn * 3), U = new Float32Array(gn * gn * 2), I = new Uint32Array((gn - 1) * (gn - 1) * 6); let q = 0;
      for (let j = 0; j < gn; j++) for (let i = 0; i < gn; i++) { const o = j * gn + i; P[o * 3] = -R + i * GS; P[o * 3 + 1] = y0 + sign * arr[o]; P[o * 3 + 2] = -R + j * GS; U[o * 2] = i * GS / uvs; U[o * 2 + 1] = j * GS / uvs; }
      for (let j = 0; j < gn - 1; j++) for (let i = 0; i < gn - 1; i++) { const o = j * gn + i; if (y0 === 0) { I[q++] = o; I[q++] = o + gn; I[q++] = o + 1; I[q++] = o + 1; I[q++] = o + gn; I[q++] = o + gn + 1; } else { I[q++] = o; I[q++] = o + 1; I[q++] = o + gn; I[q++] = o + 1; I[q++] = o + gn + 1; I[q++] = o + gn; } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.group.add(m); return m;
    };
    this.mat.floor.map.repeat.set(1, 1); this.mat.floor.normalMap = this._bump(256, (x, y) => hash2(x * 5 + 3, y * 11 + 7) * 0.7 + hash2(x >> 1, y >> 1) * 0.3, 2.2); this.mat.floor.normalScale = new THREE.Vector2(0.9, -0.9);
    sheet(fl, 1, 0, this.mat.floor, 2.5);
    const ct = this._ceilingTex(); sheet(sag, -1, H, new THREE.MeshStandardMaterial({ map: ct, roughness: 0.95, envMapIntensity: 0.3 }), 1.2);      // drawn from below only: a camera above it looks down into the rooms
    const floorY = (x, z) => this._grid(fl, x, z), ceilY = (x, z) => H - this._grid(sag, x, z);
    // ---- walls ----
    const put = (cx, cz, sx, sz, y0, y1, tint, solid = true) => { walls.push([cx, (y0 + y1) / 2, cz, sx, y1 - y0, sz, tint]); if (solid) this.addCollider(cx, (y0 + y1) / 2, cz, sx, y1 - y0, sz, true); };
    // a stretch of wall from u0 to u1 along one axis: whole, or with a ragged hole knocked through it
    const run = (side, fixed, u0, u1) => {
      const tint = rng() < 0.12 ? 0.66 + rng() * 0.1 : (rng() < 0.1 ? 1.12 : 0.88 + rng() * 0.16), len = u1 - u0, HT = H + 0.002 + rng() * 0.008;
      const seg = (a, b, y0, y1) => side === 0 ? put(fixed, (a + b) / 2, T, b - a, y0, y1, tint) : put((a + b) / 2, fixed, b - a, T, y0, y1, tint);
      const whole = (a, b) => {
        if (b - a < 0.05) return; seg(a, b, -DEEP, HT);
        if (side === 0) skirt.push([fixed, (0.12 - DEEP) / 2, (a + b) / 2, T + 0.05, DEEP + 0.12, b - a, 1]); else skirt.push([(a + b) / 2, (0.12 - DEEP) / 2, fixed, b - a, DEEP + 0.12, T + 0.05, 1]);
        if (b - a > 1.5) faces.push([side, fixed, a, b]);
      };
      if (len > 3.2 && rng() < 0.3) {
        const wd = 1.3 + rng() * 1.2, c = u0 + 0.8 + wd / 2 + rng() * (len - 1.6 - wd), cols = 3 + Math.floor(rng() * 2);
        whole(u0, c - wd / 2); whole(c + wd / 2, u1);
        for (let q = 0; q < cols; q++) {       // the opening is taller in the middle and broken off unevenly
          const a = c - wd / 2 + q * wd / cols, b = a + wd / cols, mid = 1 - Math.abs((q + 0.5) / cols - 0.5) * 2, top = 0.75 + mid * (0.45 + rng() * 0.75) + rng() * 0.25, sill = rng() < 0.4 ? 0.1 + rng() * 0.28 : -0.2;
          seg(a, b, top, HT); seg(a, b, -DEEP, sill);
        }
        for (let q = 0; q < 6; q++) {          // what was knocked out of it lies around
          const s = 0.08 + rng() * 0.2, u = c + (rng() - 0.5) * wd * 1.3, off = (rng() < 0.5 ? -1 : 1) * (0.3 + rng() * 0.9), x = side === 0 ? fixed + off : u, z = side === 0 ? u : fixed + off;
          walls.push([x, floorY(x, z) + s * 0.4, z, s * (0.8 + rng()), s * 0.8, s * (0.8 + rng()), tint * 0.9]);
        }
      } else whole(u0, u1);
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      // Every cell may wall off its west and south sides, and every wall leaves a doorway wider than the biggest snake,
      // so the whole floor stays one connected maze. Some blocks of cells are left as open halls with only pillars.
      const x0 = -R + i * CELL, z0 = -R + j * CELL, hall = hash2(Math.floor(i / 3) + seed * 7, Math.floor(j / 3) + 91) > 0.68;
      for (const side of [0, 1]) {
        if ((side === 0 && i === 0) || (side === 1 && j === 0)) continue;
        if (rng() < (hall ? 0.72 : 0.16)) continue;
        const gap = 3.6 + rng() * 1.3, where = Math.floor(rng() * 3), len = CELL - gap, pieces = where === 0 ? [[gap, CELL]] : where === 1 ? [[0, len]] : [[0, len / 2], [CELL - len / 2, CELL]];
        for (const [a, b] of pieces) {
          run(side, side === 0 ? x0 : z0, (side === 0 ? z0 : x0) + a, (side === 0 ? z0 : x0) + b);
          if (a === 0) posts.add(i + ',' + j); if (b === CELL) posts.add(side === 0 ? i + ',' + (j + 1) : (i + 1) + ',' + j);
        }
      }
      if (i && j && rng() < (hall ? 0.5 : 0.14)) { put(x0, z0, 0.8, 0.8, -DEEP, H + 0.02, 0.95); skirt.push([x0, (0.13 - DEEP) / 2, z0, 0.88, DEEP + 0.13, 0.88, 1]); posts.delete(i + ',' + j); }
      if (rng() < 0.4) spots.push([x0 + CELL / 2 + (rng() - 0.5) * 2, z0 + CELL / 2 + (rng() - 0.5) * 2]);
    }
    // Walls used to run a little past each corner so they would close up, which left two wallpapered surfaces lying in
    // the same plane wherever pieces met: they flickered through each other. Now every piece stops at its corner and a
    // square post, a finger's width proud of the walls, covers the joint. Nothing shares a plane any more.
    for (const key of posts) { const [pi, pj] = key.split(',').map(Number), x = -R + pi * CELL, z = -R + pj * CELL; if (Math.abs(x) > R - 0.01 || Math.abs(z) > R - 0.01) continue; put(x, z, T + 0.03, T + 0.03, -DEEP, H + 0.012, 0.9); skirt.push([x, (0.14 - DEEP) / 2, z, T + 0.1, DEEP + 0.14, T + 0.1, 1]); }
    for (const [cx, cz, sx, sz] of [[0, -R - 0.5, 2 * R + 2, 1], [0, R + 0.5, 2 * R + 2, 1], [-R - 0.5, 0, 1, 2 * R + 2], [R + 0.5, 0, 1, 2 * R + 2]]) put(cx, cz, sx, sz, -DEEP, H + 30, 0.92);      // the outer walls
    const paper = this.mat.wall; paper.map.repeat.set(1, 1); paper.vertexColors = true;
    paper.normalMap = this._bump(256, (x, y) => (Math.abs(Math.abs((x % 32) - 16) - (y % 16) * 0.9) < 1.6 && y % 16 < 11 ? 0 : 0.55) + 0.45 * hash2(x * 3 + 1, y * 7 + 5), 1.1); paper.normalScale = new THREE.Vector2(0.6, -0.6);
    this._merge(walls, 1.6, paper, 0.68);
    this._merge(skirt, 1, new THREE.MeshStandardMaterial({ color: 0x4d4026, roughness: 0.8, envMapIntensity: 0.3, vertexColors: true }));
    // ---- strip lights, following the sag of the ceiling ----
    const q4 = new Q4(), eu = new THREE.Euler(), pos = new V3(), sc = new V3();
    const at = (x, y, z, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = 1, sz = 1) => new M4().compose(pos.set(x, y, z), q4.setFromEuler(eu.set(pitch, yaw, roll, 'YXZ')), sc.set(sx, sy, sz));
    const per = Math.round(2 * R / 4), lamps = this.lamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.2, 0.6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ toneMapped: false }), per * per), on = this.lampOn = new THREE.Color(1.0, 0.96, 0.78), off = this.lampOff = new THREE.Color(0.2, 0.19, 0.15);
    this.flicker = [];
    for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) { const k = j * per + i, x = -R + 2 + i * 4, z = -R + 2 + j * 4, dead = rng() < 0.16; lamps.setMatrixAt(k, at(x, ceilY(x, z) - 0.02, z, rng() < 0.5 ? 0 : Math.PI / 2)); lamps.setColorAt(k, dead ? off : on); if (!dead && rng() < 0.05) this.flicker.push(k); }
    lamps.frustumCulled = false; this.group.add(lamps);
    // ---- things on the walls: doors to nowhere, sockets, vents ----
    const std = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.3, ...o });
    const onWall = (margin, off) => {
      for (let t = 0; t < 30; t++) {
        const f = faces[Math.floor(rng() * faces.length)]; if (f[3] - f[2] < 2 * margin + 0.1) continue;
        const u = f[2] + margin + rng() * (f[3] - f[2] - 2 * margin), sg = rng() < 0.5 ? -1 : 1, x = f[0] === 0 ? f[1] + sg * (T / 2 + off) : u, z = f[0] === 0 ? u : f[1] + sg * (T / 2 + off);
        return { x, z, yaw: f[0] === 0 ? (sg > 0 ? Math.PI / 2 : -Math.PI / 2) : (sg > 0 ? 0 : Math.PI) };
      }
      return null;
    };
    const WOOD = [0.2, 0.13, 0.07], WOOD2 = [0.13, 0.085, 0.045], BRASS = [0.5, 0.38, 0.12], WHITE = [0.62, 0.6, 0.52], STEEL = [0.2, 0.2, 0.19], DARK = [0.02, 0.02, 0.02], CLOTH = [0.12, 0.17, 0.2], CARD = [0.36, 0.26, 0.14], TOP = [0.3, 0.24, 0.16], DRAWER = [0.26, 0.26, 0.25];
    const hang = (count, geo, mat, margin, y, off) => { const list = []; for (let k = 0; k < count; k++) { const s = onWall(margin, off); if (s) list.push(at(s.x, typeof y === 'function' ? y(s.x, s.z) : y, s.z, s.yaw)); } return this._inst(geo, mat, list, false); };
    hang(Math.round(n * n * 0.26), this._parts([[0, 1.03, 0, 0.92, 2.06, 0.05, WOOD], [-0.5, 1.06, 0, 0.08, 2.14, 0.07, WOOD2], [0.5, 1.06, 0, 0.08, 2.14, 0.07, WOOD2], [0, 2.13, 0, 1.08, 0.08, 0.07, WOOD2], [0.34, 1.0, 0.05, 0.05, 0.05, 0.06, BRASS]]), std(), 0.75, 0, 0.012);
    hang(Math.round(n * n * 0.6), this._parts([[0, 0, 0, 0.085, 0.125, 0.014, WHITE], [0, 0.022, 0.008, 0.012, 0.03, 0.004, DARK], [0, -0.026, 0.008, 0.012, 0.03, 0.004, DARK]]), std(), 0.3, 0.36, 0.004);
    hang(Math.round(n * n * 0.2), this._parts([[0, 0, 0, 0.62, 0.32, 0.03, STEEL], [0, 0.09, 0.016, 0.54, 0.03, 0.01, DARK], [0, 0.03, 0.016, 0.54, 0.03, 0.01, DARK], [0, -0.03, 0.016, 0.54, 0.03, 0.01, DARK], [0, -0.09, 0.016, 0.54, 0.03, 0.01, DARK]]), std(), 0.5, (x, z) => ceilY(x, z) - 0.45, 0.01);
    {       // the wall has swollen in places
      const list = []; for (let k = 0; k < Math.round(n * n * 0.22); k++) { const s = onWall(1.1, -0.06); if (s) list.push(at(s.x, 0.7 + rng() * 1.6, s.z, s.yaw, 0, rng() * 3, 0.5 + rng() * 0.6, 0.4 + rng() * 0.7, 0.16 + rng() * 0.2)); }
      this._inst(new THREE.SphereGeometry(1, 14, 9), new THREE.MeshStandardMaterial({ color: 0xb09a46, roughness: 0.9, envMapIntensity: 0.25, normalMap: paper.normalMap, normalScale: new THREE.Vector2(0.5, -0.5) }), list, false);
    }
    {       // the ceiling: tiles missing or hanging down, exit signs pointing nowhere
      const gone = [], loose = [], signs = [];
      for (let k = 0; k < Math.round(n * n * 0.55); k++) {
        const x = Math.round((rng() * 2 - 1) * (R - 2) / 0.6) * 0.6 + 0.3, z = Math.round((rng() * 2 - 1) * (R - 2) / 0.6) * 0.6 + 0.3;
        gone.push(at(x, ceilY(x, z) - 0.006, z, 0, 0, 0, rng() < 0.3 ? 2 : 1, 1, 1)); if (rng() < 0.4) loose.push(at(x + 0.3, ceilY(x, z) - 0.27, z, rng() * 6.28, 0, 1.05 + rng() * 0.4));
      }
      this._inst(new THREE.PlaneGeometry(0.58, 0.58).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b0a07 }), gone, false);      // (like the lights, drawn from below only)
      this._inst(new THREE.BoxGeometry(0.58, 0.02, 0.58), new THREE.MeshStandardMaterial({ map: ct, roughness: 0.95 }), loose);
      for (let k = 0; k < Math.round(n * n * 0.09); k++) { const x = (rng() * 2 - 1) * (R - 4), z = (rng() * 2 - 1) * (R - 4); signs.push(at(x, ceilY(x, z) - 0.22, z, Math.floor(rng() * 4) * Math.PI / 2)); }
      this._inst(this._parts([[0, 0, 0, 0.52, 0.2, 0.05, [0.1, 0.9, 0.3]], [0, 0.16, 0, 0.02, 0.14, 0.02, [0.3, 0.3, 0.3]], [0.13, 0, 0.027, 0.2, 0.05, 0.004, [0.9, 1, 0.9]], [-0.14, 0, 0.027, 0.07, 0.1, 0.004, [0.9, 1, 0.9]]]), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), signs, false);
    }
    {       // damp patches soaking up through the carpet
      const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
      for (let i = 0; i < 9; i++) { const x = 32 + (rng() - 0.5) * 26, y = 32 + (rng() - 0.5) * 26, r = 8 + rng() * 14, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
      const list = []; for (let k = 0; k < Math.round(n * n * 0.9); k++) { const x = (rng() * 2 - 1) * (R - 2), z = (rng() * 2 - 1) * (R - 2), s = 0.5 + rng() * 1.8; list.push(at(x, floorY(x, z) + 0.015, z, rng() * 6.28, 0, 0, s, 1, s * (0.6 + rng() * 0.8))); }
      this._inst(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2c2210, map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.6, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2 }), list, false);
    }
    // ---- furniture: most of it where furniture goes, some of it half-way through a wall, the floor or the ceiling ----
    const chair = this._parts([[0, 0.47, 0, 0.46, 0.07, 0.46, CLOTH], [0, 0.8, -0.215, 0.44, 0.46, 0.05, CLOTH], [-0.19, 0.6, -0.215, 0.03, 0.3, 0.03, DARK], [0.19, 0.6, -0.215, 0.03, 0.3, 0.03, DARK], [-0.2, 0.22, -0.2, 0.035, 0.44, 0.035, DARK], [0.2, 0.22, -0.2, 0.035, 0.44, 0.035, DARK], [-0.2, 0.22, 0.2, 0.035, 0.44, 0.035, DARK], [0.2, 0.22, 0.2, 0.035, 0.44, 0.035, DARK]]);
    const desk = this._parts([[0, 0.73, 0, 1.4, 0.05, 0.7, TOP], [-0.66, 0.36, 0, 0.04, 0.7, 0.66, STEEL], [0.66, 0.36, 0, 0.04, 0.7, 0.66, STEEL], [0, 0.5, -0.32, 1.28, 0.36, 0.03, STEEL], [0.42, 0.52, 0.02, 0.4, 0.34, 0.6, STEEL]]);
    const cabinet = this._parts([[0, 0.66, 0, 0.46, 1.32, 0.62, STEEL], [0, 1.12, 0.315, 0.4, 0.3, 0.012, DRAWER], [0, 0.78, 0.315, 0.4, 0.3, 0.012, DRAWER], [0, 0.44, 0.315, 0.4, 0.3, 0.012, DRAWER], [0, 0.12, 0.315, 0.4, 0.2, 0.012, DRAWER], [0, 1.2, 0.325, 0.12, 0.02, 0.02, WHITE], [0, 0.86, 0.325, 0.12, 0.02, 0.02, WHITE], [0, 0.52, 0.325, 0.12, 0.02, 0.02, WHITE]]);
    const boxes = this._parts([[0, 0.2, 0, 0.5, 0.4, 0.4, CARD], [0.05, 0.56, 0.02, 0.42, 0.32, 0.36, [0.4, 0.3, 0.17]], [0, 0.4, 0, 0.51, 0.012, 0.06, [0.5, 0.42, 0.28]]]);
    const scatter = (geo, count, w, d, h, stuck) => {
      const list = [];
      for (let k = 0, tries = 0; k < count && tries < count * 6; tries++) {
        if (rng() < stuck && faces.length) {       // not quite loaded into the room: part-way through a wall, the floor or the ceiling, at any angle
          const f = faces[Math.floor(rng() * faces.length)], u = f[2] + rng() * (f[3] - f[2]), o = (rng() - 0.5) * 0.5, x = f[0] === 0 ? f[1] + o : u, z = f[0] === 0 ? u : f[1] + o, mode = rng();
          list.push(at(x, mode < 0.55 ? floorY(x, z) - 0.15 + rng() * 0.3 : (mode < 0.8 ? 0.5 + rng() * 1.6 : ceilY(x, z) - 0.25 - rng() * 0.4), z, rng() * 6.28, (rng() - 0.5) * 1.7, (rng() - 0.5) * 1.7)); k++;
        } else {
          const x = (rng() * 2 - 1) * (R - 2), z = (rng() * 2 - 1) * (R - 2), turn = Math.floor(rng() * 4), fy = floorY(x, z), sunk = rng() < 0.12;
          if (this.topAt(x, z, Math.max(w, d) * 0.6) - fy > 0.1) continue;
          list.push(at(x, fy - (sunk ? h * (0.3 + rng() * 0.4) : 0), z, turn * Math.PI / 2 + (sunk ? rng() : 0), sunk ? (rng() - 0.5) * 0.5 : 0, 0)); k++;
          if (!sunk) this.addCollider(x, fy + h / 2, z, turn % 2 ? d : w, h, turn % 2 ? w : d, true);
        }
      }
      return this._inst(geo, std(), list);
    };
    scatter(chair, Math.round(n * n * 0.75), 0.5, 0.5, 0.95, 0.6); scatter(desk, Math.round(n * n * 0.3), 1.4, 0.7, 0.76, 0.22); scatter(cabinet, Math.round(n * n * 0.3), 0.46, 0.62, 1.32, 0.25); scatter(boxes, Math.round(n * n * 0.45), 0.52, 0.42, 0.72, 0.2);
    this._index();
  }
  // a normal map from a height function (tiling, for carpet pile and embossed wallpaper)
  _bump(size, hf, strength) {
    const h = new Float32Array(size * size), t = canvasTex(size, size, false), d = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = hf(x, y);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const sx = (h[y * size + (x + 1) % size] - h[y * size + (x + size - 1) % size]) * strength, sy = (h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x]) * strength, il = 1 / Math.sqrt(sx * sx + sy * sy + 1), o = (y * size + x) * 4;
      d[o] = (-sx * il * 0.5 + 0.5) * 255; d[o + 1] = (sy * il * 0.5 + 0.5) * 255; d[o + 2] = (il * 0.5 + 0.5) * 255; d[o + 3] = 255;
    }
    putPixels(t, d); return t;
  }
  // a few tubes are on their way out
  update(t) {
    if (!this.lamps || !this.flicker.length) return;
    for (const k of this.flicker) { const f = hash2(k, Math.floor(t * 14)) > 0.36 && Math.sin(t * 1.3 + k) > -0.6; this.lamps.setColorAt(k, f ? this.lampOn : this.lampOff); }
    this.lamps.instanceColor.needsUpdate = true;
  }
  // The arena: a ruin in the middle, stepped terraces in the corners, low walls, rocks and monoliths.
  // Everything comes from one seed, so every player builds the same map.
  _arena(seed) {
    const rng = mulberry32(seed), R = this.half, list = [], spots = this.spawns = [];
    const put = (cx, cy, cz, sx, sy, sz) => { list.push([cx, cy, cz, sx, sy, sz]); this.addCollider(cx, cy, cz, sx, sy, sz, true); };
    put(0, 0.11, 0, 7, 0.22, 7); put(0, 0.33, 0, 3.2, 0.22, 3.2);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.39; put(Math.cos(a) * 6.5, 1.6, Math.sin(a) * 6.5, 0.8, 3.2, 0.8); }
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const c = R - 7.5; put(sx * c, 0.11, sz * c, 9, 0.22, 9); put(sx * (c + 1), 0.33, sz * (c + 1), 5, 0.22, 5); put(sx * (c + 2), 0.55, sz * (c + 2), 2.2, 0.22, 2.2); }
    const free = (x, z, r) => { if (Math.hypot(x, z) < 9.5 + r || Math.abs(x) > R - 2 - r || Math.abs(z) > R - 2 - r) return false; if (Math.abs(x) > R - 13 - r && Math.abs(z) > R - 13 - r) return false; for (const b of list) if (Math.abs(x - b[0]) < b[3] / 2 + r && Math.abs(z - b[2]) < b[5] / 2 + r) return false; return true; };
    const scatter = (n, make, r) => { for (let i = 0, tries = 0; i < n && tries < n * 40; tries++) { const x = (rng() * 2 - 1) * (R - 3), z = (rng() * 2 - 1) * (R - 3); if (!free(x, z, r)) continue; make(x, z); i++; } };
    scatter(14, (x, z) => { const len = 4 + rng() * 4, along = rng() < 0.5; put(x, 0.3, z, along ? len : 0.45, 0.6, along ? 0.45 : len); }, 4.2);
    scatter(10, (x, z) => { const w = 1 + rng() * 0.6; put(x, 2 + rng(), z, w, 4 + rng() * 2, w); }, 2.2);
    scatter(34, (x, z) => { const w = 0.7 + rng() * 1.5, h = 0.5 + rng() * 1.3, d = 0.7 + rng() * 1.5; put(x, h / 2, z, w, h, d); }, 2.0);
    scatter(12, (x, z) => { const w = 2.2 + rng() * 2.5, d = 2.2 + rng() * 2.5; put(x, 0.1, z, w, 0.2, d); }, 3.2);
    for (let tries = 0; spots.length < 24 && tries < 4000; tries++) { const x = (rng() * 2 - 1) * (R - 4), z = (rng() * 2 - 1) * (R - 4); if (free(x, z, 2.6) && spots.every(p => Math.hypot(p[0] - x, p[1] - z) > 6)) spots.push([x, z]); }
    // one merged mesh; UVs follow each face's real size so the stone does not stretch
    const P = [], N = [], U = [], C = [], I = [];
    for (const [cx, cy, cz, sx, sy, sz] of list) {
      const g = new THREE.BoxGeometry(sx, sy, sz), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, base = P.length / 3, tint = 0.82 + rng() * 0.3;
      const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]], ox = rng(), oy = rng();
      for (let i = 0; i < p.count; i++) { const f = Math.floor(i / 4); P.push(p.getX(i) + cx, p.getY(i) + cy, p.getZ(i) + cz); N.push(n.getX(i), n.getY(i), n.getZ(i)); U.push(uv.getX(i) * dims[f][0] / 2.2 + ox, uv.getY(i) * dims[f][1] / 2.2 + oy); C.push(tint, tint * (0.97 + rng() * 0.04), tint * 0.94); }
      for (let i = 0; i < g.index.count; i++) I.push(g.index.array[i] + base);
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I);
    this.mat.stone.map.wrapS = this.mat.stone.map.wrapT = THREE.RepeatWrapping; this.mat.stone.vertexColors = true;
    const m = new THREE.Mesh(geo, this.mat.stone); m.castShadow = m.receiveShadow = true; this.group.add(m);
    this._index();
  }
  // Buckets of boxes per 4 m cell (each box also listed in the cells within 2 m of it).
  _index() {
    const cs = 4, R = this.half + 6, n = Math.ceil(2 * R / cs), cells = Array.from({ length: n * n }, () => []);
    for (const b of this.boxes) for (let j = Math.max(0, Math.floor((b.z0 - 2 + R) / cs)); j <= Math.min(n - 1, Math.floor((b.z1 + 2 + R) / cs)); j++) for (let i = Math.max(0, Math.floor((b.x0 - 2 + R) / cs)); i <= Math.min(n - 1, Math.floor((b.x1 + 2 + R) / cs)); i++) cells[j * n + i].push(b);
    this.grid = { cs, R, n, cells };
  }
  near(x, z) { const g = this.grid; if (!g) return this.boxes; const i = Math.floor((x + g.R) / g.cs), j = Math.floor((z + g.R) / g.cs); return (i < 0 || j < 0 || i >= g.n || j >= g.n) ? this.boxes : g.cells[j * g.n + i]; }
  addCollider(cx, cy, cz, sx, sy, sz, quiet) {
    this.boxes.push({ x0: cx - sx / 2, x1: cx + sx / 2, y0: cy - sy / 2, y1: cy + sy / 2, z0: cz - sz / 2, z1: cz + sz / 2 });
    if (quiet) return;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sx, sy, sz)), new THREE.LineBasicMaterial({ color: 0xe2a23b }));
    e.position.set(cx, cy, cz); this.debug.add(e);
  }
  block(cx, cy, cz, sx, sy, sz) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), this.mat.stone); m.position.set(cx, cy, cz); m.castShadow = m.receiveShadow = true; this.group.add(m);
    this.addCollider(cx, cy, cz, sx, sy, sz);
  }
  // Push a sphere (radius r, resting height rf on the floor) out of the room's solids. arr[i..i+2] is modified.
  collide(arr, i, r, rf) {
    let x = arr[i], y = arr[i + 1], z = arr[i + 2], hit = false;
    const fy = this.hf ? this._grid(this.hf, x, z) : 0;
    if (y < fy + rf) { y = fy + rf; hit = true; _hitN.set(0, 1, 0); }
    if (this.ceil) { const cy = this.ceil - (this.sg ? this._grid(this.sg, x, z) : 0); if (y > cy - r) { y = cy - r; hit = true; _hitN.set(0, -1, 0); } }
    for (const b of this.near(x, z)) {
      if (x < b.x0 - r || x > b.x1 + r || y < b.y0 - r || y > b.y1 + r || z < b.z0 - r || z > b.z1 + r) continue;
      const cx = clamp(x, b.x0, b.x1), cy = clamp(y, b.y0, b.y1), cz = clamp(z, b.z0, b.z1), dx = x - cx, dy = y - cy, dz = z - cz, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r * r) continue;
      if (d2 > 1e-10) { const d = Math.sqrt(d2), e = (r - d) / d; x += dx * e; y += dy * e; z += dz * e; _hitN.set(dx / d, dy / d, dz / d); }
      else {          // centre is inside the box: leave through the nearest face
        const pen = [x - b.x0, b.x1 - x, y - b.y0, b.y1 - y, z - b.z0, b.z1 - z]; let m = 0; for (let q = 1; q < 6; q++) if (pen[q] < pen[m]) m = q;
        if (m === 0) { x = b.x0 - r; _hitN.set(-1, 0, 0); } else if (m === 1) { x = b.x1 + r; _hitN.set(1, 0, 0); }
        else if (m === 2) { y = b.y0 - r; _hitN.set(0, -1, 0); } else if (m === 3) { y = b.y1 + r; _hitN.set(0, 1, 0); }
        else if (m === 4) { z = b.z0 - r; _hitN.set(0, 0, -1); } else { z = b.z1 + r; _hitN.set(0, 0, 1); }
      }
      hit = true;
    }
    arr[i] = x; arr[i + 1] = y; arr[i + 2] = z;
    return hit;
  }
  // Height of the floor itself at (x, z): 0 unless the map has an uneven floor.
  floorAt(x, z) { return this.hf ? this._grid(this.hf, x, z) : 0; }
  _grid(a, x, z) {
    const g = this.gs, n = this.gn, fx = clamp((x + this.half) / g, 0, n - 1.001), fz = clamp((z + this.half) / g, 0, n - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, o = j * n + i;
    return (a[o] * (1 - u) + a[o + 1] * u) * (1 - v) + (a[o + n] * (1 - u) + a[o + n + 1] * u) * v;
  }
  // Height of the highest solid top under a disc of radius r at (x, z); the floor is 0 (or wherever the uneven floor is).
  topAt(x, z, r) { let t = this.hf ? this._grid(this.hf, x, z) : 0; for (const b of this.near(x, z)) if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r && b.y1 > t) t = b.y1; return t; }
  collideV(v, r) { _cv[0] = v.x; _cv[1] = v.y; _cv[2] = v.z; const h = this.collide(_cv, 0, r, r); v.set(_cv[0], _cv[1], _cv[2]); return h; }
}
const _cv = new Float32Array(3);

function makeStage(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.xr.enabled = true;
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), bg = new THREE.Color(0x12140f);
  scene.background = bg; scene.fog = new THREE.Fog(bg, 9, 24);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);
  // The rig is the player's play space; hand locomotion moves it. On desktop the orbit camera stays
  // outside it (it would be dragged along and turned round); in VR the camera rides inside.
  const rig = new THREE.Group(); rig.name = 'XRRig'; scene.add(rig, camera);
  const hemi = new THREE.HemisphereLight(0xc9d6e6, 0x2c2619, 0.5); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff0da, 2.7); key.position.set(2.8, 6, 3.6); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 20 });
  const fill = new THREE.DirectionalLight(0x8fb3d8, 0.55); fill.position.set(-4, 2.6, 1.5);
  const rim = new THREE.DirectionalLight(0xffe0ad, 1.5); rim.position.set(-1.8, 3.2, -4.6);
  scene.add(key, key.target, fill, rim);
  const resize = () => { const w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight; if (renderer.xr.isPresenting) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  addEventListener('resize', resize); resize();
  return { renderer, scene, camera, rig, key, fill, rim, hemi, resize };
}

function makeMirror(scene, world) {
  const g = new THREE.Group(); g.name = 'Mirror';
  const m = new Reflector(new THREE.PlaneGeometry(2.6, 2.3), { textureWidth: 1024, textureHeight: 1024, color: 0x9aa39a, clipBias: 0.003 });
  m.position.set(0, 1.25, world.half - 0.03); m.rotation.y = Math.PI; m.camera.layers.enable(3);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.78, 2.48, 0.04), new THREE.MeshStandardMaterial({ color: 0x1d1a15, roughness: 0.6 })); frame.position.set(0, 1.25, world.half - 0.012);
  g.add(frame, m); g.visible = false; scene.add(g);
  return g;
}
