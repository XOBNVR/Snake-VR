// ---------------------------------------------------------------------------
// Tail: a particle chain hanging from the chest. Gravity, length + bend
// constraints, floor/box/self collisions, direction-dependent ground friction
// (slides along its length, grips sideways) and a squash spring per segment.
// ---------------------------------------------------------------------------
const _mid = [0, 0, 0];
class TailSim {
  constructor(n, rest, radWall, radFloor, bindDir) {
    this.n = n; this.rest = rest; this.rw = radWall; this.rf = radFloor; this.bindDir = bindDir;
    this.p = new Float32Array((n + 1) * 3); this.pp = new Float32Array((n + 1) * 3);
    this.sq = new Float32Array(n + 1); this.sqv = new Float32Array(n + 1); this.onGround = new Float32Array(n + 1); this.ema = new Float32Array(n + 1);
    this.pins = []; this.kin = []; this.acc = 0; this.stretch = 1; this.pinScale = 1; this.root = new V3(); this.rootPrev = new V3(); this.first = true;
    this.ks = new Float32Array(n + 1).fill(1);       // how much each link is stretched
  }
  // A grown tail is `st` times its sculpted length. The links next to the body keep their own length: they are the
  // muscle that holds the body's curve down to the ground, and stretched they would aim under the floor and fight it
  // (the whole front of the tail shook). The links behind them share out the extra length.
  setStretch(st) {
    if (st === this.stretch) return; this.stretch = st; const { n, rest, ks } = this; let all = 0, part = 0;
    for (let k = 1; k <= n; k++) { const r = smooth(6, 11, k); all += rest[k]; part += rest[k] * r; }
    const extra = (st - 1) * all / part; for (let k = 1; k <= n; k++) ks[k] = 1 + extra * smooth(6, 11, k);
  }
  set(points) { for (let k = 0; k <= this.n; k++) { points[k].toArray(this.p, k * 3); points[k].toArray(this.pp, k * 3); } this.sq.fill(0); this.sqv.fill(0); }
  get(k, out) { return out.fromArray(this.p, k * 3); }
  step(dt, root, chestQ, world, prm) {
    if (this.first) { this.rootPrev.copy(root); this.first = false; }
    if (!(dt > 1e-5)) return;
    // The whole frame is simulated, in even slices of about 1/120 s. (It used to run fixed 1/120 s steps and carry the
    // remainder over, so at 72 or 90 frames a second the tail advanced one step, then two, then one: a steady judder.)
    const H = 1 / 120, steps = clamp(Math.round(dt / H), 1, 6), h = Math.min(dt, 6 * H) / steps;
    const from = _tA.copy(this.rootPrev);
    for (let s = 1; s <= steps; s++) { this.root.lerpVectors(from, root, s / steps); this._sub(h, chestQ, world, prm); }
    this.rootPrev.copy(root);
  }
  _sub(h, chestQ, world, prm) {
    const { n, p, pp, rest, ks } = this, ps = this.pinScale, g = 9.81 * prm.gravity * h * h, damp = Math.pow(1 - (0.006 + 0.02 * (1 - prm.jiggle)), h * 120) * (h / (this.hLast || h));      // (slices can differ a little in length: carry the speed, not the step)
    this.hLast = h;
    p[0] = this.root.x; p[1] = this.root.y; p[2] = this.root.z;
    for (let k = 1; k <= n; k++) {
      const i = k * 3;
      for (let c = 0; c < 3; c++) { const v = (p[i + c] - pp[i + c]) * damp; pp[i + c] = p[i + c]; p[i + c] += v; }
      p[i + 1] -= g;
    }
    // the first few segments are "muscle": they hold the rearing S-curve relative to the chest
    const M = 7, stiff = prm.limp ? 0.012 : 0.16 + 0.5 * (1 - prm.jiggle);
    for (let k = 1; k <= M; k++) {
      const i = k * 3, a = stiff * Math.pow(1 - (k - 1) / M, 1.6);
      _tB.fromArray(this.bindDir, k * 3).applyQuaternion(chestQ);
      for (let c = 0; c < 3; c++) p[i + c] += (p[i - 3 + c] + _tB.getComponent(c) * rest[k] * ks[k] - p[i + c]) * a;
    }
    const before = this._before || (this._before = new Float32Array(p.length)); before.set(p);
    const pinned = this._pinned || (this._pinned = new Uint8Array(n + 1)); pinned.fill(0); for (const pin of this.pins) pinned[pin.k] = 1;
    this.onGround.fill(0);
    for (let it = 0; it < 5; it++) {
      for (const pin of this.pins) { const i = pin.k * 3; p[i] += (pin.x * ps - p[i]) * 0.7; p[i + 1] += (pin.y * ps - p[i + 1]) * 0.7; p[i + 2] += (pin.z * ps - p[i + 2]) * 0.7; }
      for (let k = 1; k <= n; k++) {          // segment length
        const i = k * 3, j = i - 3, dx = p[i] - p[j], dy = p[i + 1] - p[j + 1], dz = p[i + 2] - p[j + 2], d = Math.hypot(dx, dy, dz) || 1e-6, e = (d - rest[k] * ks[k]) / d;
        const wa = k === 1 ? 0 : 0.5, wb = 1 - wa;
        p[j] += dx * e * wa; p[j + 1] += dy * e * wa; p[j + 2] += dz * e * wa; p[i] -= dx * e * wb; p[i + 1] -= dy * e * wb; p[i + 2] -= dz * e * wb;
      }
      for (let k = 1; k < n; k++) {           // bending: keep curves smooth, stiffer near the body
        const i = k * 3, b = lerp(0.3, 0.12, k / n);
        for (let c = 0; c < 3; c++) { const dlt = ((p[i - 3 + c] + p[i + 3 + c]) * 0.5 - p[i + c]) * b; p[i + c] += dlt * 0.5; if (k > 1) p[i - 3 + c] -= dlt * 0.25; p[i + 3 + c] -= dlt * 0.25; }
      }
      for (let a = 1; a <= n; a++) for (let b = a + 3; b <= n; b++) {     // self collision
        const i = a * 3, j = b * 3, dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2], d2 = dx * dx + dy * dy + dz * dz, m = (this.rw[a] + this.rw[b]) * 0.9;
        if (d2 >= m * m || d2 < 1e-12) continue;
        const d = Math.sqrt(d2), e = (m - d) / d * 0.5;
        p[i] -= dx * e; p[i + 1] -= dy * e; p[i + 2] -= dz * e; p[j] += dx * e; p[j + 1] += dy * e; p[j + 2] += dz * e;
      }
      for (let k = 1; k <= n; k++) {
        const i = k * 3;
        if (!pinned[k]) for (const s of this.kin) {             // hands push the tail around
          const dx = p[i] - s.x, dy = p[i + 1] - s.y, dz = p[i + 2] - s.z, m = s.r + this.rw[k], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < m * m && d2 > 1e-10) { const d = Math.sqrt(d2), e = (m - d) / d; p[i] += dx * e; p[i + 1] += dy * e; p[i + 2] += dz * e; }
        }
        const hit = world.collide(p, i, this.rw[k], this.rf[k]);
        if (hit) {
          if (it === 0) { const vn = -((p[i] - pp[i]) * _hitN.x + (before[i + 1] - pp[i + 1]) * _hitN.y + (p[i + 2] - pp[i + 2]) * _hitN.z) / h; if (vn > 0.5) this.sqv[k] += Math.min(vn, 6) * 0.9; }
          if (_hitN.y > 0.6) this.onGround[k] = 1;
          else { pp[i] += (p[i] - pp[i]) * 0.12; pp[i + 2] += (p[i + 2] - pp[i + 2]) * 0.12; }
        }
      }
      // a long, grown tail has links wider than a thin wall: test the middle of each link as well
      if (this.mid) for (let k = 1; k < n; k++) {
        const i = k * 3, j = i + 3, x = _mid[0] = (p[i] + p[j]) / 2, y = _mid[1] = (p[i + 1] + p[j + 1]) / 2, z = _mid[2] = (p[i + 2] + p[j + 2]) / 2;
        if (!world.collide(_mid, 0, (this.rw[k] + this.rw[k + 1]) / 2, (this.rf[k] + this.rf[k + 1]) / 2)) continue;
        const dx = _mid[0] - x, dy = _mid[1] - y, dz = _mid[2] - z;
        if (!pinned[k]) { p[i] += dx; p[i + 1] += dy; p[i + 2] += dz; } if (!pinned[k + 1]) { p[j] += dx; p[j + 1] += dy; p[j + 2] += dz; }
      }
    }
    for (let k = 1; k <= n; k++) {
      const i = k * 3;
      if (this.onGround[k]) {                 // friction along vs across the body
        const j = (k < n ? k + 1 : k) * 3, q = (k < n ? k : k - 1) * 3;
        let tx = p[j] - p[q - 3 < 0 ? 0 : q - 3], tz = p[j + 2] - p[(q - 3 < 0 ? 0 : q - 3) + 2]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const vx = p[i] - pp[i], vz = p[i + 2] - pp[i + 2], vl = vx * tx + vz * tz, lx = vx - vl * tx, lz = vz - vl * tz;
        const nvx = tx * vl * 0.93 + lx * 0.62, nvz = tz * vl * 0.93 + lz * 0.62;
        pp[i] = p[i] - nvx; pp[i + 2] = p[i + 2] - nvz;
      }
      // squash spring: kicked by impacts and by being yanked
      const corr = Math.hypot(p[i] - before[i], p[i + 1] - before[i + 1], p[i + 2] - before[i + 2]) / h;
      this.sqv[k] += Math.max(0, corr - 1.6 * this.ema[k] - 0.05) * 1.2 * prm.jiggle;
      this.ema[k] += (corr - this.ema[k]) * 0.05;
      const w = 34, z = lerp(0.6, 0.16, prm.jiggle);
      this.sqv[k] += (-w * w * this.sq[k] - 2 * z * w * this.sqv[k]) * h; this.sq[k] = clamp(this.sq[k] + this.sqv[k] * h, -0.16, 0.3);
    }
  }
}
const _tA = new V3(), _tB = new V3(), _hitN = new V3();

// ---------------------------------------------------------------------------
// Avatar: skeleton, skinned meshes, and the per-frame pose solve.
// ---------------------------------------------------------------------------
// Skin kits: textures, materials and the skin-tinted geometry are built once per skin and shared by
// every snake that wears it (the game has many snakes; each only owns its skeleton and tail).
// ---- claw wounds -------------------------------------------------------------
// A wound is { s, a, b }: how far down the centreline, the angle round the body (0 = top) and the
// direction of the slash. The body shader paints up to WOUND_MAX of them as three raked gashes in a
// blood stain; they are placed in bind space, so they stay on the skin as it bends.
const WOUND_MAX = 5, TORSO_S = [0.03, 0.08, 0.13, 0.18, 0.225, 0.26, 0.3, 0.34, 0.38, 0.42, 0.46, 0.5, 0.55, 0.6];
const _wf = { c: new V3(), t: new V3(), d: new V3(), n: new V3(), p: new V3() }, _wm = new M4(), _wv = new V3(), _rag = [0, 0, 0];
function woundFrame(s, a) {       // the point on the skin, its outward normal n and the body's tangent t (bind space)
  const f = _wf, ca = Math.cos(a), sa = Math.sin(a), hh = ca >= 0 ? htKey(s) : hbKey(s), w = wKey(s);
  clPos(s, f.c); clFrame(s, f.t, f.d);
  f.n.copy(f.d).multiplyScalar(ca); f.n.x += sa; f.n.normalize();
  f.p.copy(f.c).addScaledVector(f.n, 1 / Math.sqrt((ca / hh) * (ca / hh) + (sa / w) * (sa / w)));
  return f;
}
function woundShader(sh, U) {
  Object.assign(sh.uniforms, U);
  sh.vertexShader = 'varying vec3 vWp; varying vec3 vWn;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWp = position; vWn = normal;');
  sh.fragmentShader = `uniform vec4 uW[${WOUND_MAX}]; uniform vec3 uWd[${WOUND_MAX}]; uniform vec3 uWn[${WOUND_MAX}]; uniform float uHide; varying vec3 vWp; varying vec3 vWn;\n` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  if (uHide > 0.5 && vWp.z > ${(TIP_Z - S_HEAD - 0.004).toFixed(4)} && vWp.y > ${(HEAD_Y - 0.12).toFixed(3)}) discard;      // in a headset the wearer looks out from inside this head: no part of it may show
  {
    vec3 wn = normalize(vWn);
    for (int i = 0; i < ${WOUND_MAX}; i++) {
      if (uW[i].w <= 0.0) continue;
      vec3 q = vWp - uW[i].xyz, n0 = uWn[i], dir = uWd[i], side = cross(n0, dir);
      float u = dot(q, dir), v = dot(q, side), face = smoothstep(0.0, 0.35, dot(wn, n0)) * step(abs(dot(q, n0)), 0.07);
      float jag = 0.0032 * sin(u * 170.0 + float(i) * 2.1), gap = 0.017;
      float s = min(abs(v + jag), min(abs(v - gap + jag * 0.7), abs(v + gap - jag * 0.6)));
      float taper = 1.0 - smoothstep(0.03, 0.072, abs(u + v * 0.4));
      float cut = (1.0 - smoothstep(0.0018 * taper + 0.0004, 0.0048 * taper + 0.0012, s)) * step(0.02, taper) * face;
      float lip = (1.0 - smoothstep(0.005, 0.013, s)) * taper * face;
      float stain = (1.0 - smoothstep(0.028, 0.1, length(vec2(u * 0.8, v)))) * face;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.012, 0.012), max(stain * 0.55, lip * 0.8) * uW[i].w);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.0, 0.0), cut * uW[i].w);
    }
  }`);
}

const SNAKE_KITS = new Map(); let SNAKE_GEO = null, SNAKE_GEO_P = null, KIT_RENDERER = null, SNAKE_BONES = null;
// The sculpted shapes are the same for every skin: built once, then each skin only tints the limbs.
function snakeGeo(av, progress) {
  return SNAKE_GEO_P || (SNAKE_GEO_P = (async () => {
    const B = av.B, skin = SKINS[SKIN_ORDER[0]];
    progress('Sculpting head and body'); await nextFrame();
    const body = buildBodyGeometry(B), G = { body: body.geo, mouth: buildMouthGeometry(B, body), eye: buildEyeGeometry(), eyes: [1, -1].map(eyePlacement), arms: [] };
    progress('Sculpting arms and hands'); await nextFrame();
    for (const a of av.arms) { G.arms.push({ arm: buildArmGeometry(B, a.sfx, a.sg < 0, a.shoulder, skin), hand: buildHandGeometry(B, a.sfx, a.sg < 0, a.shoulder, skin) }); await nextFrame(); }
    return (SNAKE_GEO = G);
  })());
}
// Same mesh, its own vertex colours.
function tintGeo(base, skin) {
  const g = new THREE.BufferGeometry(); g.setIndex(base.index);
  for (const k in base.attributes) g.setAttribute(k, k === 'color' ? base.attributes.color.clone() : base.attributes[k]);
  for (const gr of base.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.boundingSphere = base.boundingSphere; g.boundingBox = base.boundingBox; g.userData.recolor = base.userData.recolor;
  base.userData.recolor(skin, g); return g;
}
function snakeKit(skinKey, av, lo, progress = () => {}) {
  const id = skinKey + (lo ? ':lo' : '');
  if (!SNAKE_KITS.has(id)) SNAKE_KITS.set(id, (async () => {
    const skin = SKINS[skinKey], B = av.B, q = lo ? 0.5 : 1;
    const base = await snakeGeo(av, progress);
    const G = { tongue: buildTongueGeometry(B, skin), arms: base.arms.map(a => ({ arm: tintGeo(a.arm, skin), hand: tintGeo(a.hand, skin) })) };
    // colour maps are this skin's own; relief maps are shared with every skin of the same keel and roughness
    const T = { bodyAlb: canvasTex(BODY_TW * q, BODY_TH * q, true), headAlb: canvasTex(HEAD_T * q, HEAD_T * q, true), eye: canvasTex(256, 256, true) };
    T.bodyAlb.wrapT = T.headAlb.wrapT = THREE.ClampToEdgeWrapping; T.eye.wrapS = T.eye.wrapT = THREE.ClampToEdgeWrapping;
    T.bodyAlb.userData.mimeType = T.headAlb.userData.mimeType = 'image/jpeg';
    progress('Painting scales: body'); await nextFrame();
    await paintBodyAlbedo(T.bodyAlb, skin); T.bodyNrm = await bodyNormalTex(TILE_W * q, TILE_H * q, skin); T.bodyOrm = await bodyOrmTex(TILE_W * q, TILE_H * q, skin);
    progress('Painting scales: head'); await nextFrame();
    await paintHeadAlbedo(T.headAlb, skin); T.headNrm = await headNormalTex(HEAD_T * q, skin); T.headOrm = await headOrmTex(HEAD_T * q, skin);
    progress('Painting scales: arms'); await nextFrame();
    T.armAlb = await armAlbedoTex(512 * q, skin); T.armNrm = await armNormalTex(512 * q); T.armOrm = await armOrmTex(512 * q, skin); paintEye(T.eye, skin);
    // hand each new texture to the GPU in its own slice, so the first frame with this skin does not upload them all at once
    if (KIT_RENDERER) for (const t of Object.values(T)) { if (t.userData.sent) continue; t.userData.sent = true; KIT_RENDERER.initTexture(t); await nextFrame(); }
    const skinMat = o => new THREE.MeshStandardMaterial({ metalness: 0, roughness: 1, envMapIntensity: 0.5, normalScale: new THREE.Vector2(1, -1), ...o });
    const M = {
      head: skinMat({ name: 'Skin_Head', map: T.headAlb, normalMap: T.headNrm, roughnessMap: T.headOrm, aoMap: T.headOrm }),
      body: skinMat({ name: 'Skin_Body', map: T.bodyAlb, normalMap: T.bodyNrm, roughnessMap: T.bodyOrm, aoMap: T.bodyOrm }),
      arm: skinMat({ name: 'Skin_Arm', map: T.armAlb, normalMap: T.armNrm, roughnessMap: T.armOrm, aoMap: T.armOrm, vertexColors: true }),
      claw: new THREE.MeshStandardMaterial({ name: 'Claw', vertexColors: true, roughness: 0.45, envMapIntensity: 0.6 }),
      mouth: new THREE.MeshStandardMaterial({ name: 'Mouth', vertexColors: true, roughness: 0.36, envMapIntensity: 0.5 }),
      tongue: new THREE.MeshStandardMaterial({ name: 'Tongue', vertexColors: true, roughness: 0.38, envMapIntensity: 0.6 }),
      eye: new THREE.MeshPhysicalMaterial({ name: 'Eye', map: T.eye, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.3 }),
    };
    return { skinKey, tex: T, mat: M, geo: G };
  })());
  return SNAKE_KITS.get(id);
}
const FINGER_CURL = { Thumb: [0.8, 0.95], Index: [1.15, 1.45, 0.95], Middle: [1.15, 1.45, 0.95] };
// No limit on how far the hand turns or bends at the wrist: it follows the controller all the way round. (A full turn
// is the most a twist can measure, so these never clamp; the forearm still takes half the twist, which keeps the skin from wringing.)
const WRIST_TWIST_MAX = Math.PI, WRIST_SWING_MAX = Math.PI;

class SnakeAvatar {
  constructor() {
    this.root = new THREE.Group(); this.root.name = 'SnakePlayer';
    this.prm = { gravity: 1, jiggle: 0.55 }; this.size = 1; this.stretch = 1;      // size scales the whole snake, stretch lengthens the tail
    this._prm = { gravity: 1, jiggle: 0.55 }; this.chestW = new V3();
    this.jawOpen = 0; this.tongue = { t: 0, next: 1.5, ext: 0 }; this.time = 0;
    this.chestPos = new V3(); this.chestVel = new V3(); this.chestQ = new Q4(); this.chestYaw = 0; this.started = false;
  }
  _skeleton() {
    const bones = [], B = {}, X = new V3(1, 0, 0);
    const mk = (name, parent, wp, wq) => {
      const b = new THREE.Bone(); b.name = name; B[name] = bones.length; bones.push(b);
      b.userData.bw = wp.clone(); b.userData.bq = wq ? wq.clone() : new Q4();
      if (parent) { parent.add(b); b.position.copy(wp).sub(parent.userData.bw).applyQuaternion(parent.userData.bq.clone().invert()); b.quaternion.copy(parent.userData.bq).invert().multiply(b.userData.bq); }
      else { b.position.copy(wp); b.quaternion.copy(b.userData.bq); }
      return b;
    };
    const at = s => clPos(s, new V3());
    const chest = mk('Chest', null, at(0.53));
    const n1 = mk('Neck_01', chest, at(S_C0)), n2 = mk('Neck_02', n1, at(S_N2)), n3 = mk('Neck_03', n2, at(S_N3)), head = mk('Head', n3, at(S_HEAD));
    mk('Jaw', head, new V3(0, HEAD_Y, TIP_Z - S_CORNER));
    mk('Fang_L', head, FANG_PIVOT(1)); mk('Fang_R', head, FANG_PIVOT(-1));
    const ty = HEAD_Y - 0.0035, tl = TONGUE.base - TONGUE.tip, tz = TIP_Z - TONGUE.base;
    const t1 = mk('Tongue_01', head, new V3(0, ty, tz)), t2 = mk('Tongue_02', t1, new V3(0, ty, tz + tl * 0.45)); mk('Tongue_03', t2, new V3(0, ty, tz + tl * 0.75));
    // tail chain: local X = side, Y = dorsal, Z = toward the head
    const pts = []; for (let k = 0; k <= TAIL_N; k++) pts.push(at(S_C1 + k * TAIL_SEG));
    const m = new M4(), t = new V3(), d = new V3(), z = new V3(); let prev = chest;
    this.tailBind = { pts, dir: new Float32Array((TAIL_N + 1) * 3), rest: new Float32Array(TAIL_N + 1), dors: [] };
    for (let k = 1; k <= TAIL_N; k++) {
      t.subVectors(pts[k], pts[k - 1]); this.tailBind.rest[k] = t.length(); t.normalize(); t.toArray(this.tailBind.dir, k * 3);
      d.crossVectors(X, t).normalize(); z.copy(t).negate(); this.tailBind.dors[k] = d.clone();
      prev = mk('Tail_' + String(k).padStart(2, '0'), prev, pts[k - 1], new Q4().setFromRotationMatrix(m.makeBasis(X, d, z)));
    }
    // arms
    const sh = at(S_SHOULDER); this.arms = [];
    for (const [sfx, sg] of [['_L', 1], ['_R', -1]]) {
      const S = new V3(sg * 0.047, sh.y, sh.z + 0.010), o = (x, y, z2) => new V3(S.x + sg * x, S.y + y, S.z + z2);
      const up = mk('UpperArm' + sfx, chest, S), fo = mk('Forearm' + sfx, up, o(ARM.L1, 0, 0)), tw = mk('ForearmTwist' + sfx, fo, o(ARM.L1 + ARM.L2 * 0.5, 0, 0)), hand = mk('Hand' + sfx, fo, o(ARM.wrist, 0, 0));
      const fingers = [];
      for (const f of HAND.fingers) {
        let par = hand; const fb = [];
        for (let i = 0; i < f.len.length; i++) { par = mk(f.name + '_0' + (i + 1) + sfx, par, o(ARM.wrist + f.joints[i][0], f.joints[i][1], f.joints[i][2])); fb.push(par); }
        fingers.push({ def: f, bones: fb, axis: new V3(f.axis[0], sg * f.axis[1], sg * f.axis[2]), curl: 0 });
      }
      this.arms.push({ sfx, sg, shoulder: S, shoulderLocal: S.clone().sub(chest.userData.bw), up, fo, tw, hand, fingers, bx: new V3(sg, 0, 0), bm: new V3(0, -sg, 0), reach: 0, wrist: new V3(), handQ: new Q4() });
    }
    this.bones = bones; this.B = B; this.chest = chest; this.head = head;
    this.neck = [n1, n2, n3];
    this.root.add(chest); this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);
    for (const b of bones) { b.userData.lp = b.position.clone(); b.userData.lq = b.quaternion.clone(); }
  }
  // bones = true builds the bare skeleton instead of the skinned snake (what a corpse is drawn as)
  async build(skinKey, progress = () => {}, lo = false, bones = false) {
    progress('Rigging skeleton'); await nextFrame();
    this._skeleton(); const B = this.B; this.lo = lo;
    if (bones) return this._buildBones();
    const kit = await snakeKit(skinKey, this, lo, progress), G = SNAKE_GEO, M = kit.mat;
    this.skinKey = skinKey; this.mat = M; this.tex = kit.tex;
    const add = (name, geo, mat) => { const m = new THREE.SkinnedMesh(geo, mat); m.name = name; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.root.add(m); m.bind(this.skeleton, new M4()); return m; };
    this.mesh = { body: add('Body', G.body, [M.head, M.body]), mouth: add('Mouth', G.mouth, M.mouth), tongue: add('Tongue', kit.geo.tongue, M.tongue) };
    this.mesh.mouth.castShadow = this.mesh.tongue.castShadow = false;
    const up = new V3(0, 1, 0), ex = new V3(), ey = new V3(), mm = new M4(); this.eyes = [];
    G.eyes.forEach((e, i) => {
      const m = new THREE.Mesh(G.eye, M.eye); m.name = i === 0 ? 'Eye_L' : 'Eye_R';
      ey.copy(up).addScaledVector(e.normal, -up.dot(e.normal)).normalize(); ex.crossVectors(ey, e.normal);
      m.quaternion.setFromRotationMatrix(mm.makeBasis(ex, ey, e.normal)); m.position.copy(e.center).sub(this.head.userData.bw);
      m.castShadow = false; this.head.add(m); this.eyes.push(m);
    });
    this.arms.forEach((a, i) => { a.armMesh = add('Arm' + a.sfx, kit.geo.arms[i].arm, M.arm); a.handMesh = add('Hand' + a.sfx, kit.geo.arms[i].hand, [M.arm, M.claw]); a.palmW = new V3(); });
    this._physics();
  }
  async _buildBones() {
    const tex = await boneTextures();
    this.boneMat = new THREE.MeshStandardMaterial({ name: 'Bone', map: tex.map, normalMap: tex.nrm, normalScale: new THREE.Vector2(1.1, -1.1), vertexColors: true, roughness: 0.84, envMapIntensity: 0.3, side: THREE.DoubleSide });
    const m = this.bonesMesh = new THREE.SkinnedMesh(SNAKE_BONES || (SNAKE_BONES = buildBonesGeometry(this.B, this.arms)), this.boneMat);
    m.name = 'Bones'; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.root.add(m); m.bind(this.skeleton, new M4());
    this.mesh = {}; this.eyes = []; for (const a of this.arms) a.palmW = new V3();
    this._physics();
  }
  _physics() {
    const B = this.B;
    // tail physics
    const rw = new Float32Array(TAIL_N + 1), rf = new Float32Array(TAIL_N + 1);
    for (let k = 0; k <= TAIL_N; k++) { const s = S_C1 + k * TAIL_SEG; rw[k] = Math.max(0.006, wKey(s) * 0.92); rf[k] = Math.max(0.004, hbKey(s)); }
    this.tail = new TailSim(TAIL_N, this.tailBind.rest, rw, rf, this.tailBind.dir);
    this.tailBones = []; for (let k = 1; k <= TAIL_N; k++) this.tailBones.push(this.bones[B['Tail_' + String(k).padStart(2, '0')]]);
    this.tailD = new V3();
    let tris = 0; this.root.traverse(o => { if (o.isMesh) tris += o.geometry.index.count / 3; });
    this.stats = { tris, bones: this.bones.length };
    this.rel = { headFromEye: this.head.userData.bw.clone().sub(new V3(0, HEAD_Y + 0.02, TIP_Z - S_EYE)), chestFromHead: this.chest.userData.bw.clone().sub(this.head.userData.bw), neck0: this.neck[0].userData.bw.clone().sub(this.chest.userData.bw), tail0: this.tailBind.pts[0].clone().sub(this.chest.userData.bw) };
    this.rel.neckT0 = clFrame(S_C0, new V3(), new V3()).clone().negate(); this.rel.neckT1 = new V3(0, 0, 1);
    this.rel.neckBind = [this.neck[0], this.neck[1], this.neck[2], this.head].map(b => b.userData.bw.clone());
  }
  async setSkin(key, progress) {
    const kit = await snakeKit(key, this, this.lo, progress), M = kit.mat, wire = this.mat.head.wireframe;
    this.skinKey = key; this.mat = M; this.tex = kit.tex;
    for (const k of ['head', 'body', 'arm']) M[k].wireframe = wire;
    this.mesh.body.material = [M.head, M.body]; this.mesh.mouth.material = M.mouth; this.mesh.tongue.material = M.tongue; this.mesh.tongue.geometry = kit.geo.tongue;
    for (const e of this.eyes) e.material = M.eye;
    this.arms.forEach((a, i) => { a.armMesh.geometry = kit.geo.arms[i].arm; a.armMesh.material = M.arm; a.handMesh.geometry = kit.geo.arms[i].hand; a.handMesh.material = [M.arm, M.claw]; });
    if (this.woundU) this._woundMats();
  }
  // ---- claw wounds (the arena turns these on; the plain viewer never does) ----
  enableWounds() {
    const arr = make => Array.from({ length: WOUND_MAX }, make);
    this.woundU = { uW: { value: arr(() => new THREE.Vector4()) }, uWd: { value: arr(() => new V3(0, 0, 1)) }, uWn: { value: arr(() => new V3(0, 1, 0)) }, uHide: { value: 0 } };
    this._woundMats();
  }
  _woundMats() {       // this snake's own copies of the two skin materials (same textures), wired to its wounds
    const own = m => { const c = m.clone(); c.onBeforeCompile = sh => woundShader(sh, this.woundU); c.customProgramCacheKey = () => 'wounds'; return c; };
    this.mesh.body.material = [own(this.mat.head), own(this.mat.body)];
  }
  setWounds(list) {
    const U = this.woundU; if (!U) return;
    for (let i = 0; i < WOUND_MAX; i++) {
      const w = list[i]; if (!w) { U.uW.value[i].w = 0; continue; }
      const f = woundFrame(w.s, w.a); U.uW.value[i].set(f.p.x, f.p.y, f.p.z, 1); U.uWn.value[i].copy(f.n);
      _wv.crossVectors(f.n, f.t); U.uWd.value[i].copy(f.t).multiplyScalar(Math.cos(w.b)).addScaledVector(_wv, Math.sin(w.b)).normalize();
    }
  }
  _boneAt(s) { const B = this.B, b = this.bones; return s < S_HEAD ? this.head : b[B[s < S_N3 ? 'Neck_03' : s < S_N2 ? 'Neck_02' : s < S_C0 ? 'Neck_01' : 'Chest']]; }
  // bind space <-> world, riding on one bone
  _toWorld(bone, p) { return p.applyMatrix4(this.skeleton.boneInverses[this.bones.indexOf(bone)]).applyMatrix4(bone.matrixWorld); }
  _toBind(bone, p) { return p.applyMatrix4(_wm.copy(bone.matrixWorld).invert()).applyMatrix4(_wm.copy(this.skeleton.boneInverses[this.bones.indexOf(bone)]).invert()); }
  // Points down the middle of the head and torso, in world space, with the body's radius there (unit size): what a claw can hit.
  torso() {
    if (!this._torso) this._torso = TORSO_S.map(s => ({ s, r: Math.max(wKey(s), htKey(s)), bone: this._boneAt(s), c: clPos(s, new V3()), p: new V3() }));
    for (const q of this._torso) this._toWorld(q.bone, q.p.copy(q.c));
    return this._torso;
  }
  // Angle round the body (for a wound) of a world point near torso sample q.
  woundAngle(q, pw) { const p = this._toBind(q.bone, _wv.copy(pw)).sub(q.c); clFrame(q.s, _wf.t, _wf.d); return Math.atan2(p.x, p.dot(_wf.d)); }
  woundWorld(w, out) { const f = woundFrame(w.s, w.a); return this._toWorld(this._boneAt(w.s), out.copy(f.p)); }
  flattenTail(on) {
    this._flat = on; let prev = this.chest;
    for (const b of this.tailBones) { (on ? this.root : prev).add(b); prev = b; }
  }
  // Put every bone back in the bind pose (used for export).
  bindPose() { this.flattenTail(false); this.root.scale.setScalar(1); for (const b of this.bones) { b.position.copy(b.userData.lp); b.quaternion.copy(b.userData.lq); b.scale.set(1, 1, 1); } this.root.updateMatrixWorld(true); }

  _setWorld(bone, pos, quat, scale) {
    _m1.compose(pos, quat, scale || _one); _m2.copy(bone.parent.matrixWorld).invert(); _m1.premultiply(_m2);
    _m1.decompose(bone.position, bone.quaternion, bone.scale);
    bone.updateMatrix(); bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
  }
  // Place the tail along the floor behind the chest (start, reset, teleport).
  layTail(eye, headQ, world) {
    const f = _v1.set(0, 0, 1).applyQuaternion(headQ), yaw = Math.atan2(f.x, f.z), qy = _q1.setFromAxisAngle(_up, yaw), pts = [];
    const headPos = _v2.copy(this.rel.headFromEye).applyQuaternion(headQ).add(eye);
    this.chestYaw = yaw; this.chestPos.copy(this.rel.chestFromHead).applyQuaternion(qy).add(headPos); this.chestVel.set(0, 0, 0); this.chestQ.copy(qy);
    const dy = this.chestPos.y - this.chest.userData.bw.y;
    for (let k = 0; k <= TAIL_N; k++) {
      const b = this.tailBind.pts[k].clone().sub(this.chest.userData.bw);
      if (b.z < -0.42) { const tt = (-0.42 - b.z) / 1.15; b.x = 1.15 * (1 - Math.cos(tt)); b.z = -0.42 - 1.15 * Math.sin(tt); }   // start swept round to one side
      b.x *= this.stretch; b.z = -0.3 + (b.z + 0.3) * (b.z < -0.3 ? this.stretch : 1);
      b.applyQuaternion(qy).add(this.chestPos);
      b.y = Math.max(this.tail ? this.tail.rf[k] : 0.01, k < 8 ? b.y : b.y - dy);
      pts.push(b);
    }
    this.tail.set(pts); this.tail.first = true; this.started = true; this._pt = null;
    if (world) for (let i = 0; i < 90; i++) this.tail.step(1 / 60, pts[0], this.chestQ, world, this._prm);
  }

  // pose and world are in world units. The solve itself runs at unit size inside the scaled root,
  // so it sees the pose shrunk by 1/size and collides through a window that scales the room the same way.
  update(dt, pose, world) {
    const S = this.size, inv = 1 / S, root = this.root;
    if (!this._flat) this.flattenTail(true);
    root.scale.setScalar(1); root.updateMatrix(); root.matrixWorld.copy(root.matrix);
    const P = this._sp || (this._sp = { eye: new V3(), headQ: null, jaw: 0, hands: [{ pos: new V3(), quat: null, curl: null }, { pos: new V3(), quat: null, curl: null }] });
    this._world = world;
    if (!this.limp) {
      const v = this._eyeV || (this._eyeV = new V3()), e0 = this._eye0 || (this._eye0 = new V3().copy(pose.eye).multiplyScalar(inv));
      P.eye.copy(pose.eye).multiplyScalar(inv); P.headQ = pose.headQ; P.jaw = pose.jaw;
      v.subVectors(P.eye, e0).multiplyScalar(1 / Math.max(dt, 1e-3)); if (v.lengthSq() > 400) v.set(0, 0, 0); e0.copy(P.eye);      // how fast the head is going, for the moment it dies
      for (let i = 0; i < 2; i++) { P.hands[i].pos.copy(pose.hands[i].pos).multiplyScalar(inv); P.hands[i].quat = pose.hands[i].quat; P.hands[i].curl = pose.hands[i].curl; }
    }
    const W = this._sw || (this._sw = { collide: (arr, i, r, rf) => { const s = this.size; arr[i] *= s; arr[i + 1] *= s; arr[i + 2] *= s; const hit = this._world.collide(arr, i, r * s, rf * s); arr[i] /= s; arr[i + 1] /= s; arr[i + 2] /= s; return hit; } });
    this._prm.gravity = this.prm.gravity * inv; this._prm.jiggle = this.prm.jiggle; this._prm.limp = !!this.limp; this.tail.setStretch(this.stretch); this.tail.pinScale = inv;
    if (this.limp) this._ragdoll(dt, P, W);
    this._update(dt, P, W);
    root.scale.setScalar(S); root.updateMatrixWorld(true);
    for (const a of this.arms) a.palmW.copy(a.palm).multiplyScalar(S);
    this.chestW.copy(this.chestPos).multiplyScalar(S);
  }
  // ---- death: another avatar's pose and momentum, then nothing holding it up ----
  // Become `from` as it is this instant and go limp: head, chest and hands fall as loose weights on the
  // same neck, arms and tail, so the body crumples where it was and lies there.
  takeOver(from) {
    if (!from.started || !from._sp) return false;
    this.size = from.size; this.stretch = from.stretch; this.prm.gravity = from.prm.gravity; this.prm.jiggle = from.prm.jiggle; this.time = from.time; this.jawOpen = from.jawOpen;
    this.chestPos.copy(from.chestPos); this.chestVel.copy(from.chestVel); this.chestYaw = from.chestYaw; this.chestQ.copy(from.chestQ); this._pt = null;
    const a = this.tail, b = from.tail; a.p.set(b.p); a.pp.set(b.pp); a.sq.set(b.sq); a.sqv.set(b.sqv); a.onGround.set(b.onGround); a.rootPrev.copy(b.rootPrev); a.first = b.first; a.acc = 0; a.mid = b.mid; a.setStretch(b.stretch);
    this.started = true;
    const P = this._sp || (this._sp = { eye: new V3(), headQ: null, jaw: 0, hands: [{ pos: new V3(), quat: null, curl: null }, { pos: new V3(), quat: null, curl: null }] });
    const v = from._eyeV || _v1.set(0, 0, 0), L = this.limp = { t: 0, eye: from._sp.eye.clone(), vel: v.clone(), q: from._sp.headQ.clone(), roll: (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 0.6), down: false, hands: [] };
    L.vel.multiplyScalar(0.7); L.vel.y = Math.min(L.vel.y, 0.5);
    for (let i = 0; i < 2; i++) L.hands.push({ pos: from.arms[i].wrist.clone(), vel: v.clone().multiplyScalar(0.5), quat: from._sp.hands[i].quat.clone() });
    P.headQ = L.q; P.jaw = 0.5; for (let i = 0; i < 2; i++) { P.hands[i].quat = L.hands[i].quat; P.hands[i].curl = [0.3, 0.3, 0.3]; }
    return true;
  }
  _ragdoll(dt, P, W) {
    const L = this.limp, g = 9.81 * this._prm.gravity, sub = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / sub, a = _rag, D0 = this.rel.chestFromHead.length();
    L.t += dt;
    const fall = (pos, vel, r, rf) => {       // a loose weight: gravity, then out of the floor and the blocks, losing its speed into them
      vel.y -= g * h; pos.addScaledVector(vel, h); a[0] = pos.x; a[1] = pos.y; a[2] = pos.z;
      if (!W.collide(a, 0, r, rf)) return false;
      const vn = vel.dot(_hitN); if (vn < 0) vel.addScaledVector(_hitN, -1.12 * vn); vel.multiplyScalar(Math.max(0, 1 - 7 * h)); pos.set(a[0], a[1], a[2]); return _hitN.y > 0.5;
    };
    for (let s = 0; s < sub; s++) {
      if (fall(L.eye, L.vel, 0.05, 0.042)) L.down = true;
      // the neck ties skull and chest together: whichever is falling drags the other. Measured bone to bone and kept
      // inside the range the chest is clamped to afterwards, so the two rules never push against each other.
      const toC = _v2.copy(this.rel.headFromEye).applyQuaternion(L.q).add(L.eye).negate().add(this.chestPos), dc = toC.length() || 1e-6, want = clamp(dc, D0 * 0.84, D0 * 1.0);
      if (want !== dc) { toC.multiplyScalar((dc - want) / dc * 0.5); L.eye.add(toC); this.chestPos.sub(toC); _v5.copy(L.vel).lerp(this.chestVel, 0.5); L.vel.lerp(_v5, 0.06); this.chestVel.lerp(_v5, 0.06); }
      for (let i = 0; i < 2; i++) {
        const H = L.hands[i]; fall(H.pos, H.vel, 0.03, 0.022);
        const S = _v3.copy(this.arms[i].shoulderLocal).applyMatrix4(this.chest.matrixWorld), dd = _v4.subVectors(H.pos, S), l = dd.length();
        if (l > MAX_ARM * 0.97) { dd.multiplyScalar(MAX_ARM * 0.97 / l); H.pos.copy(S).add(dd); const vo = H.vel.dot(dd) / (dd.lengthSq() || 1); if (vo > 0) H.vel.addScaledVector(dd, -vo); H.vel.lerp(this.chestVel, 0.03); }
      }
    }
    // the skull rolls onto its side as it lands, snout pointing away from the body
    const f = _v2.subVectors(L.eye, this.chestPos); if (f.lengthSq() < 1e-6) f.set(0, 0, 1); f.normalize();
    const up = _v3.set(0, 1, 0).applyAxisAngle(f, L.roll * (L.down ? 1 : 0.35)); up.addScaledVector(f, -up.dot(f)); if (up.lengthSq() < 1e-6) up.set(1, 0, 0); up.normalize();
    _q1.setFromRotationMatrix(_m3.makeBasis(_v4.crossVectors(up, f), up, f)); L.q.slerp(_q1, 1 - Math.exp(-dt * (L.down ? 8 : 2.5)));
    P.eye.copy(L.eye); for (let i = 0; i < 2; i++) P.hands[i].pos.copy(L.hands[i].pos);
  }
  tailWorld(k, out) { return this.tail.get(k, out).multiplyScalar(this.size); }
  _update(dt, pose, world) {
    this.time += dt;
    if (!this.started) this.layTail(pose.eye, pose.headQ, world);      // (uses the shared scratch vectors, so it runs first)
    const R = this.rel, headQ = pose.headQ, headPos = _v1.copy(R.headFromEye).applyQuaternion(headQ).add(pose.eye);
    // ---- chest: hangs under the head on a spring, turns with it ----
    const f = _v2.set(0, 0, 1).applyQuaternion(headQ);
    if (Math.hypot(f.x, f.z) > 0.25) { let dy = Math.atan2(f.x, f.z) - this.chestYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.chestYaw += dy * (1 - Math.exp(-dt * 7)); }
    const qYaw = _q1.setFromAxisAngle(_up, this.chestYaw), tgt = _v3.copy(R.chestFromHead).applyQuaternion(qYaw).add(headPos);
    const w = 17, z = lerp(0.85, 0.28, this._prm.jiggle), sub = Math.max(1, Math.ceil(dt / (1 / 120))), hh = dt / sub;
    // damping acts on velocity relative to the head's, so the chest wobbles on starts and stops
    // but does not trail behind at a steady walk (the hands would fall short of where they plant)
    const tv = this._tv || (this._tv = new V3());
    if (!this._pt) { this._pt = tgt.clone(); tv.set(0, 0, 0); } else { tv.subVectors(tgt, this._pt).multiplyScalar(1 / Math.max(dt, 1e-4)); if (tv.lengthSq() > 144) tv.set(0, 0, 0); this._pt.copy(tgt); }
    if (this.limp) {       // dead weight: it falls, and only the neck holds it to the skull
      const a = _rag, g = 9.81 * this._prm.gravity;
      for (let i = 0; i < sub; i++) {
        this.chestVel.y -= g * hh; this.chestPos.addScaledVector(this.chestVel, hh); a[0] = this.chestPos.x; a[1] = this.chestPos.y; a[2] = this.chestPos.z;
        if (world.collide(a, 0, 0.07, 0.058)) { const vn = this.chestVel.dot(_hitN); if (vn < 0) this.chestVel.addScaledVector(_hitN, -1.1 * vn); this.chestVel.multiplyScalar(Math.max(0, 1 - 7 * hh)); this.chestPos.set(a[0], a[1], a[2]); }
      }
    } else for (let i = 0; i < sub; i++) {
      this.chestVel.x += ((tgt.x - this.chestPos.x) * w * w - (this.chestVel.x - tv.x) * 2 * z * w) * hh;
      this.chestVel.y += ((tgt.y - this.chestPos.y) * w * w - (this.chestVel.y - tv.y) * 2 * z * w) * hh;
      this.chestVel.z += ((tgt.z - this.chestPos.z) * w * w - (this.chestVel.z - tv.z) * 2 * z * w) * hh;
      this.chestPos.addScaledVector(this.chestVel, hh);
    }
    const D0 = R.chestFromHead.length(), toC = _v4.subVectors(this.chestPos, headPos), dc = toC.length();
    if (dc > D0 * 1.04 || dc < D0 * 0.8) { const nd = clamp(dc, D0 * 0.8, D0 * 1.04); toC.multiplyScalar(nd / (dc || 1)); this.chestPos.copy(headPos).add(toC); const vn = this.chestVel.dot(toC) / (nd * nd); this.chestVel.addScaledVector(toC, -vn); }
    // lean the chest toward where the head actually is
    const want = _v4.subVectors(headPos, this.chestPos).normalize(), have = _v5.copy(R.chestFromHead).negate().normalize().applyQuaternion(qYaw);
    _q2.setFromUnitVectors(have, want); _q3.identity().slerp(_q2, 0.7);
    this.chestQ.copy(_q3).multiply(qYaw);
    this.chest.position.copy(this.chestPos); this.chest.quaternion.copy(this.chestQ); this.chest.scale.set(1, 1, 1);
    this.chest.updateMatrix(); this.chest.matrixWorld.multiplyMatrices(this.root.matrixWorld, this.chest.matrix);
    // ---- neck: a curve from the chest to the back of the skull ----
    const J = _J; J[0].copy(R.neck0).applyQuaternion(this.chestQ).add(this.chestPos); J[3].copy(headPos);
    const Lm = J[0].distanceTo(J[3]) * 1.05, m0 = _v2.copy(R.neckT0).applyQuaternion(this.chestQ).multiplyScalar(Lm), m1 = _v3.copy(R.neckT1).applyQuaternion(headQ).multiplyScalar(Lm);
    for (const [i, t] of [[1, 0.327], [2, 0.653]]) {
      const t2 = t * t, t3 = t2 * t;
      J[i].copy(J[0]).multiplyScalar(2 * t3 - 3 * t2 + 1).addScaledVector(m0, t3 - 2 * t2 + t).addScaledVector(J[3], -2 * t3 + 3 * t2).addScaledVector(m1, t3 - t2);
    }
    for (let i = 0; i < 3; i++) {
      _q2.copy(this.chestQ).slerp(headQ, 0.15 + 0.3 * i);
      const bd = _v2.subVectors(R.neckBind[i + 1], R.neckBind[i]).normalize().applyQuaternion(_q2), cd = _v3.subVectors(J[i + 1], J[i]).normalize();
      _q3.setFromUnitVectors(bd, cd).multiply(_q2);
      this._setWorld(this.neck[i], J[i], _q3);
    }
    this._setWorld(this.head, headPos, headQ);
    // ---- face ----
    const B = this.B, bn = this.bones, jaw = this.jawOpen = lerp(this.jawOpen, sat(pose.jaw || 0), 1 - Math.exp(-dt * 16));
    bn[B.Jaw].quaternion.setFromAxisAngle(_xAxis, jaw * 0.72 + 0.012 * Math.sin(this.time * 1.7));
    bn[B.Fang_L].quaternion.setFromAxisAngle(_xAxis, -1.22 * smooth(0.25, 0.8, jaw)); bn[B.Fang_R].quaternion.copy(bn[B.Fang_L].quaternion);
    const tg = this.tongue; tg.next -= this.limp ? 0 : dt;
    if (tg.next <= 0 && tg.t <= 0) { tg.t = 0.001; tg.dur = 0.55 + Math.random() * 0.5; tg.next = 1.4 + Math.random() * 3.2; }
    let ext = 0, wave = 0;
    if (tg.t > 0) { tg.t += dt; const q = tg.t / tg.dur; if (q >= 1) tg.t = 0; else { ext = Math.pow(Math.sin(Math.PI * q), 0.55); wave = Math.sin(tg.t * 34) * ext; } }
    const t1 = bn[B.Tongue_01]; t1.position.copy(t1.userData.lp); t1.position.z += ext * 0.078; t1.position.y -= jaw * 0.012;
    bn[B.Tongue_02].quaternion.setFromAxisAngle(_xAxis, wave * 0.22 - jaw * 0.15); bn[B.Tongue_03].quaternion.setFromAxisAngle(_xAxis, wave * 0.55);
    // ---- arms ----
    this.chest.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) this._solveArm(this.arms[i], pose.hands[i]);
    // ---- tail ----
    const tail = this.tail, root = _v2.copy(R.tail0).applyQuaternion(this.chestQ).add(this.chestPos);
    tail.kin.length = 0;
    for (const a of this.arms) tail.kin.push({ x: a.palm.x, y: a.palm.y, z: a.palm.z, r: 0.055 });
    tail.step(dt, root, this.chestQ, world, this._prm);
    tail.p[0] = root.x; tail.p[1] = root.y; tail.p[2] = root.z;
    const tb = this.tailBind, D = this.tailD.copy(tb.dors[1]).applyQuaternion(this.chestQ), tPrev = _v3.fromArray(tb.dir, 3).applyQuaternion(this.chestQ);
    for (let k = 1; k <= TAIL_N; k++) {
      const a = tail.get(k - 1, _v4), b = tail.get(k, _v5), t = _v6.subVectors(b, a); if (t.lengthSq() < 1e-10) t.copy(tPrev); t.normalize();
      _q2.setFromUnitVectors(tPrev, t); D.applyQuaternion(_q2).addScaledVector(t, -D.dot(t)).normalize();
      // on the ground the belly turns down
      const flat = 1 - Math.abs(t.y), low = smooth(0.3, 0.06, a.y - tail.rf[k - 1]);
      if (flat > 0.2) { _v7.copy(_up).addScaledVector(t, -t.y).normalize(); D.lerp(_v7, 0.35 * flat * low).addScaledVector(t, -D.dot(t)).normalize(); }
      tPrev.copy(t);
      _v7.crossVectors(t, D); _v8.copy(t).negate();
      _q3.setFromRotationMatrix(_m3.makeBasis(_v7, D, _v8));
      const sq = (tail.sq[k - 1] + tail.sq[k]) * 0.5 + 0.035 * tail.onGround[k];
      this._setWorld(this.tailBones[k - 1], a, _q3, _v8.set(1 + 0.7 * sq, 1 - 0.8 * sq, tail.ks[k]));
    }
    this.root.updateMatrixWorld(true);
  }

  _solveArm(arm, tgt) {
    const S = _v2.copy(arm.shoulderLocal).applyMatrix4(this.chest.matrixWorld), n = _v3.subVectors(tgt.pos, S);
    let d = n.length(); if (d < 1e-5) { n.set(arm.sg, 0, 0); d = 1e-5; }
    n.divideScalar(d);
    d = clamp(d, 0.12, MAX_ARM);                       // max arm length: the wrist stops on this sphere, nothing stretches
    arm.reach = d / MAX_ARM;
    const W = arm.wrist.copy(S).addScaledVector(n, d);
    const thumb = _v4.set(0, 0, 1).applyQuaternion(tgt.quat);
    const pole = _v5.set(arm.sg * 0.55, -0.75, -0.35).applyQuaternion(this.chestQ).addScaledVector(thumb, -0.6);
    pole.addScaledVector(n, -pole.dot(n)); if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0).addScaledVector(n, n.y); pole.normalize();
    const a = (ARM.L1 * ARM.L1 - ARM.L2 * ARM.L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(ARM.L1 * ARM.L1 - a * a, 0));
    const E = _v6.copy(S).addScaledVector(n, a).addScaledVector(pole, h), m = _v7.crossVectors(pole, n).normalize();
    const dU = _v8.subVectors(E, S).normalize(); quatFromFrames(_qU, arm.bx, arm.bm, dU, m);
    const dF = _v8.subVectors(W, E).normalize(); quatFromFrames(_qF, arm.bx, arm.bm, dF, m);
    arm.up.quaternion.copy(this.chestQ).invert().multiply(_qU);
    arm.fo.quaternion.copy(_qU).invert().multiply(_qF);
    // wrist: keep the hand's roll and bend within limits relative to the forearm, share the roll with the twist bone
    const rel = _q2.copy(_qF).invert().multiply(tgt.quat), ax = arm.bx, dq = rel.x * ax.x + rel.y * ax.y + rel.z * ax.z;
    const tw = _q3.set(ax.x * dq, ax.y * dq, ax.z * dq, rel.w); if (tw.lengthSq() < 1e-9) tw.identity(); else tw.normalize();
    const sw = _q4.copy(rel).multiply(_q5.copy(tw).invert());
    let tau = 2 * Math.atan2(dq, rel.w); tau = Math.atan2(Math.sin(tau), Math.cos(tau)); const tc = clamp(tau, -WRIST_TWIST_MAX, WRIST_TWIST_MAX);
    arm.twist = tau; arm.twistClamped = tc;
    if (sw.w < 0) sw.set(-sw.x, -sw.y, -sw.z, -sw.w);
    const sa = 2 * Math.acos(Math.min(1, sw.w)); if (sa > WRIST_SWING_MAX) sw.copy(_q5.identity().slerp(sw, WRIST_SWING_MAX / sa));
    arm.hand.quaternion.copy(sw).multiply(_q5.setFromAxisAngle(ax, tc));
    arm.tw.quaternion.setFromAxisAngle(ax, tc * 0.5);
    arm.handQ.copy(_qF).multiply(arm.hand.quaternion);
    arm.palm = (arm.palm || new V3()).set(arm.sg * 0.055, 0, 0).applyQuaternion(arm.handQ).add(W);
    for (const fg of arm.fingers) {
      const want = sat(tgt.curl ? tgt.curl[fg.def.name === 'Thumb' ? 0 : (fg.def.name === 'Index' ? 1 : 2)] : 0);
      fg.curl = lerp(fg.curl, want, 0.5); const c = fg.curl, lim = FINGER_CURL[fg.def.name];        // 0 = flat open hand, 1 = fist
      fg.bones.forEach((b, i) => b.quaternion.setFromAxisAngle(fg.axis, lim[i] * c));
    }
  }
}
const _m1 = new M4(), _m2 = new M4(), _m3 = new M4(), _one = new V3(1, 1, 1), _up = new V3(0, 1, 0), _xAxis = new V3(1, 0, 0);
const _v1 = new V3(), _v2 = new V3(), _v3 = new V3(), _v4 = new V3(), _v5 = new V3(), _v6 = new V3(), _v7 = new V3(), _v8 = new V3();
const _q1 = new Q4(), _q2 = new Q4(), _q3 = new Q4(), _q4 = new Q4(), _q5 = new Q4(), _qU = new Q4(), _qF = new Q4();
const _J = [new V3(), new V3(), new V3(), new V3()];
