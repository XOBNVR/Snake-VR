// ---------------------------------------------------------------------------
// Serpent Arena. Eat orbs to grow (bigger body, longer tail); run your head into
// another snake and you burst into orbs. Bots fill the arena, and everyone who
// has the page open at the same time shares it.
// ---------------------------------------------------------------------------
const AR = { half: 60, cell: 4, perCell: 2, respawn: 30, bots: 10, maxDrops: 260, sendHz: 12, claws: 5, heal: 25, corpses: 5, corpseSits: 10, corpseFade: 1.5 };      // claws: rakes to the head or torso that kill; heal: seconds for one mark to close
const growS = sc => 1 + 1.5 * (1 - Math.exp(-sc / 90)), growK = sc => 1 + 2.4 * (1 - Math.exp(-sc / 140));
const snakeLen = sc => (0.6 + 3.58 * growK(sc)) * growS(sc);
const BOT_NAMES = ['Fang', 'Coil', 'Hiss', 'Mamba', 'Rattle', 'Slink', 'Adder', 'Krait', 'Viper', 'Taipan', 'Asp', 'Boa'];
const $ = s => document.querySelector(s);

class Orbs {
  constructor(scene, world) {
    const n = this.n = Math.round(2 * AR.half / AR.cell), count = this.count = n * n * AR.perCell, cap = this.cap = count + AR.maxDrops;
    this.world = world; this.x = new Float32Array(cap); this.y = new Float32Array(cap); this.z = new Float32Array(cap);
    this.val = new Uint8Array(cap); this.alive = new Uint8Array(cap); this.back = new Float32Array(cap);
    this.dropId = new Array(AR.maxDrops).fill(null); this.dropIdx = new Map(); this.nextDrop = 0; this.scan = 0; this.dirty = true;
    // one camera-facing quad per orb, shaded in the fragment shader as a round bead inside a soft halo
    this.mat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } }, transparent: true, depthWrite: false, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `uniform float time; varying vec2 vP; varying vec3 vC;
        void main() {
          vec4 c = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float r = instanceMatrix[0][0], ph = c.x * 1.7 + c.z * 2.3;
          c.y += sin(time * 1.8 + ph) * 0.035; vec4 mv = modelViewMatrix * c;
          mv.xy += position.xy * r * 3.0 * (1.0 + 0.06 * sin(time * 3.1 + ph)); vP = position.xy * 3.0; vC = instanceColor; gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying vec2 vP; varying vec3 vC;
        void main() {
          float d = length(vP), core = 1.0 - smoothstep(0.93, 1.0, d), z = sqrt(max(0.0, 1.0 - d * d));
          vec3 n = vec3(vP, z);
          vec3 bead = vC * (0.42 + 0.58 * z) + vec3(1.0) * (0.34 * pow(z, 5.0) + 0.16 * pow(max(0.0, dot(n, normalize(vec3(-0.45, 0.6, 0.66)))), 12.0)) + vC * 0.1 * n.y;
          float halo = exp(-d * d * 0.85) * 0.32 * (1.0 - smoothstep(2.2, 3.0, d));
          gl_FragColor = vec4(bead * core + vC * halo * (1.0 - core), core);
        }`,
    });
    this.core = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), this.mat, cap);
    this.core.frustumCulled = false; this.core.renderOrder = 2; scene.add(this.core);
    const pal = [0xffd34d, 0x6fe3ff, 0xff7a9c, 0x9dff7a, 0xc79bff, 0xffa24d].map(c => new THREE.Color(c)), gold = new THREE.Color(0xfff2b0);
    for (let c = 0; c < n * n; c++) for (let s = 0; s < AR.perCell; s++) {
      const i = c * AR.perCell + s, cx = c % n, cz = Math.floor(c / n); let ok = false;
      for (let t = 0; t < 6 && !ok; t++) {      // same hash on every client, so everyone sees the same orbs
        const x = -AR.half + (cx + 0.08 + 0.84 * hash2(i * 7 + t * 131, 11)) * AR.cell, z = -AR.half + (cz + 0.08 + 0.84 * hash2(i * 13 + t * 17, 29)) * AR.cell, top = world.topAt(x, z, 0.3);
        if (top - world.floorAt(x, z) < 0.6 && Math.abs(x) < AR.half - 0.6 && Math.abs(z) < AR.half - 0.6) { this.x[i] = x; this.z[i] = z; this.y[i] = top + 0.3; ok = true; }
      }
      this.val[i] = ok ? (hash2(i, 77) < 0.1 ? 3 : 1) : 0; this.alive[i] = ok ? 1 : 0;
      this.core.setColorAt(i, pal[Math.floor(hash2(i, 5) * pal.length)]); this._set(i);
    }
    for (let i = count; i < cap; i++) { this.core.setColorAt(i, gold); this._set(i); }
  }
  _set(i) {
    const r = this.alive[i] ? (this.val[i] >= 3 ? 0.17 : (i >= this.count ? 0.14 : 0.11)) : 0;
    _om.makeScale(r, r, r).setPosition(this.x[i], this.y[i], this.z[i]); this.core.setMatrixAt(i, _om); this.dirty = true;
  }
  idOf(i) { return i < this.count ? i : this.dropId[i - this.count]; }
  eat(i, now) {
    if (!this.alive[i]) return 0;
    this.alive[i] = 0; if (i < this.count) this.back[i] = now + AR.respawn; else { this.dropIdx.delete(this.dropId[i - this.count]); this.dropId[i - this.count] = null; }
    this._set(i); return this.val[i];
  }
  eatById(id, now) { const i = typeof id === 'number' ? (id >= 0 && id < this.count ? id | 0 : -1) : (this.dropIdx.has(id) ? this.count + this.dropIdx.get(id) : -1); return i < 0 ? 0 : this.eat(i, now); }
  addDrop(id, x, z, val, now) {
    if (this.dropIdx.has(id) || !(Math.abs(x) < AR.half && Math.abs(z) < AR.half)) return;
    const s = this.nextDrop; this.nextDrop = (s + 1) % AR.maxDrops; if (this.dropId[s] !== null) this.dropIdx.delete(this.dropId[s]);
    const i = this.count + s; this.dropId[s] = id; this.dropIdx.set(id, s);
    this.x[i] = x; this.z[i] = z; this.y[i] = this.world.topAt(x, z, 0.2) + 0.3; this.val[i] = clamp(Math.round(val), 1, 9); this.alive[i] = 1; this.back[i] = now + 45; this._set(i);
  }
  // Every live orb within r of a point.
  near(x, z, r, fn, y = 0, yTol = 1e9) {
    const n = this.n, c0 = Math.max(0, Math.floor((x - r + AR.half) / AR.cell)), c1 = Math.min(n - 1, Math.floor((x + r + AR.half) / AR.cell)), r0 = Math.max(0, Math.floor((z - r + AR.half) / AR.cell)), r1 = Math.min(n - 1, Math.floor((z + r + AR.half) / AR.cell)), r2 = r * r;
    const test = i => { if (!this.alive[i] || Math.abs(this.y[i] - y) > yTol) return; const dx = this.x[i] - x, dz = this.z[i] - z; if (dx * dx + dz * dz < r2) fn(i); };
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) { const b = (cz * n + cx) * AR.perCell; for (let s = 0; s < AR.perCell; s++) test(b + s); }
    for (const s of this.dropIdx.values()) test(this.count + s);
  }
  update(now) {
    for (let q = 0; q < 80; q++) { const i = this.scan = (this.scan + 1) % this.cap; if (i < this.count) { if (!this.alive[i] && this.val[i] && this.back[i] < now) { this.alive[i] = 1; this._set(i); } } else if (this.alive[i] && this.back[i] < now) this.eat(i, now); }
    this.mat.uniforms.time.value = now;
    if (this.dirty) { this.core.instanceMatrix.needsUpdate = true; this.dirty = false; }
  }
}
const _om = new M4();

// One snake in the arena: 'local' (this player), 'bot' (simulated here) or 'remote' (posed from the network).
// ---- sound: everything is synthesised (noise through filters, a few oscillators), placed by distance and side ----
const SFX_GAP = { slap: 0.07, splat: 0.07, orb: 0.03, hit: 0.05, hiss: 3, ui: 0.03, bones: 0.3 };
class Sfx {
  constructor() { this.ctx = null; this.on = true; this.last = new Map(); this.ear = new V3(); this.right = new V3(1, 0, 0); this.combo = 0; this.comboAt = 0; }
  // browsers only let sound start from a tap or a key press
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(), out = this.out = c.createGain(), comp = c.createDynamicsCompressor(); out.gain.value = this.on ? 0.7 : 0; out.connect(comp); comp.connect(c.destination);
    const n = c.sampleRate * 2, buf = this.noise = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // the room itself: mains hum and the whine of the tubes, breathing slowly
    const hum = c.createGain(), lp = c.createBiquadFilter(), o1 = c.createOscillator(), o2 = c.createOscillator(), o3 = c.createOscillator(), g3 = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    hum.gain.value = 0.045; lp.type = 'lowpass'; lp.frequency.value = 420; o1.type = 'sawtooth'; o1.frequency.value = 120; o2.type = 'sine'; o2.frequency.value = 60; o3.type = 'sine'; o3.frequency.value = 7350; g3.gain.value = 0.012;
    lfo.frequency.value = 0.13; lg.gain.value = 0.012; lfo.connect(lg); lg.connect(hum.gain);
    o1.connect(lp); o2.connect(lp); lp.connect(hum); o3.connect(g3); g3.connect(hum); hum.connect(out); for (const o of [o1, o2, o3, lfo]) o.start();
    // Recorded sounds (CC0: mud squelches and real slime for flesh, cloth, beads, bites) are baked into the page and decoded here.
    // Until they are ready, and for everything they do not cover, the synthesiser alone plays.
    this.smp = {};
    if (typeof SOUNDS !== 'undefined') for (const [name, b64] of Object.entries(SOUNDS)) {
      const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const key = name.replace(/\d+$/, ''), p = c.decodeAudioData(u8.buffer, buf => { (this.smp[key] || (this.smp[key] = [])).push(buf); }, () => {}); if (p && p.catch) p.catch(() => {});
    }
  }
  _sample(dest, key, t, rate = 1, gain = 1) {
    const list = this.smp && this.smp[key]; if (!list || !list.length) return false;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = list[Math.floor(Math.random() * list.length)]; s.playbackRate.value = clamp(rate, 0.5, 1.6) * (0.93 + Math.random() * 0.14); g.gain.value = gain;
    s.connect(g); g.connect(dest); s.start(t); return true;
  }
  setOn(on) { this.on = on; if (this.out) this.out.gain.setTargetAtTime(on ? 0.7 : 0, this.ctx.currentTime, 0.05); }
  _env(g, t, a, d, peak) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  _noise(dest, t, dur, type, f0, f1, q, peak, a = 0.004) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(Math.max(30, f0), t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + a + dur); this._env(g, t, a, dur, peak);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + a + dur + 0.05);
  }
  _tone(dest, t, dur, type, f0, f1, peak, a = 0.004) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(Math.max(20, f0), t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + dur); this._env(g, t, a, dur, peak);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + a + dur + 0.05);
  }
  // name: which sound. pos: where in the world (null = in your own head). o: { vol, size (bigger = lower), key (for rate limiting) }
  play(name, pos, o = {}) {
    const c = this.ctx; if (!c || !this.on || c.state !== 'running') return;
    const t = c.currentTime, key = name + (o.key || ''); if (t - (this.last.get(key) || -9) < (SFX_GAP[name] || 0)) return; this.last.set(key, t);
    let vol = o.vol === undefined ? 1 : o.vol, pan = 0;
    if (pos) { const dx = pos.x - this.ear.x, dy = pos.y - this.ear.y, dz = pos.z - this.ear.z, d = Math.hypot(dx, dy, dz); vol /= 1 + (d / 4.5) * (d / 4.5); pan = clamp((dx * this.right.x + dz * this.right.z) / Math.max(d, 0.8), -1, 1) * 0.85; }
    if (vol < 0.01) return;
    const d = c.createGain(); d.gain.value = vol; if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; d.connect(p); p.connect(this.out); } else d.connect(this.out);
    const k = 1 / Math.sqrt(o.size || 1), R = Math.random;
    switch (name) {
      case 'orb': { if (t - this.comboAt > 0.7) this.combo = 0; this.comboAt = t; const up = Math.pow(1.06, Math.min(12, this.combo++)) * (o.big ? 0.75 : 1); this._tone(d, t, 0.1, 'sine', 620 * up, 940 * up, 0.42); this._tone(d, t + 0.025, 0.12, 'triangle', 1240 * up, 1880 * up, 0.14); this._sample(d, 'bite', t, 1.1 * k, 0.3); break; }
      case 'slap': if (this._sample(d, 'step', t, 0.95 * k, 0.9)) this._tone(d, t, 0.08, 'sine', 120 * k, 52 * k, 0.3); else { this._noise(d, t, 0.06, 'lowpass', 950 * k, 180 * k, 0.7, 0.5); this._tone(d, t, 0.08, 'sine', 120 * k, 52 * k, 0.5); } break;
      case 'hit': { const wet = this._sample(d, 'hit', t, 0.9 * k, 1); this._sample(d, 'slush', t + 0.07, 0.9 * k, 0.55);      // a wet squelch, then the slop that follows it
        this._noise(d, t, 0.16, 'lowpass', 2800, 260, 0.8, wet ? 0.3 : 0.8); this._tone(d, t, 0.12, 'sawtooth', 190 * k, 58 * k, wet ? 0.18 : 0.3); this._noise(d, t, 0.05, 'bandpass', 3400, 1300, 3, 0.3); break; }
      case 'hurt': this._tone(d, t, 0.26, 'sine', 230, 64, 0.6); this._noise(d, t, 0.12, 'lowpass', 900, 200, 0.7, 0.4); this._sample(d, 'slush', t + 0.05, 0.8, 0.5); break;
      case 'death':      // the body bursts, then flesh slides off the bones in a few long slushy pulls
        this._sample(d, 'gore', t, 0.85 * k, 1); this._sample(d, 'gore', t + 0.12, 0.7 * k, 0.9); this._sample(d, 'hit', t + 0.24, 0.8 * k, 0.7);
        this._sample(d, 'slush', t + 0.2, 0.8 * k, 0.8); this._sample(d, 'slush', t + 0.42, 0.7 * k, 0.65); this._sample(d, 'slush', t + 0.68, 0.62 * k, 0.5); this._sample(d, 'gore', t + 0.9, 0.6 * k, 0.35);
        this._noise(d, t, 0.7, 'lowpass', 3200, 110, 0.9, 0.45); this._tone(d, t, 0.6, 'sine', 95 * k, 34 * k, 0.8); for (let i = 0; i < 6; i++) this._noise(d, t + 0.04 + i * 0.055 + R() * 0.03, 0.07, 'bandpass', 500 + R() * 1100, 260, 2.5, 0.5); break;
      case 'bones': this._sample(d, 'bones', t + 0.3, k, 0.8); this._sample(d, 'bones', t + 0.48, 0.85 * k, 0.6); this._sample(d, 'bones', t + 0.7, 1.15 * k, 0.4);
        for (let i = 0, at = t + 0.28; i < 9; i++, at += 0.035 + R() * 0.08) { const f = (1300 + R() * 2600) * k; this._noise(d, at, 0.03, 'bandpass', f, f * 0.8, 10, 0.5, 0.002); this._tone(d, at, 0.03, 'triangle', f * 0.5, f * 0.42, 0.16, 0.002); } break;
      case 'splat': if (!this._sample(d, 'splat', t, 0.92, 0.85)) this._noise(d, t, 0.07, 'lowpass', 1500, 240, 0.9, 0.34); break;
      case 'jump': this._noise(d, t, 0.2, 'bandpass', 280 * k, 1200 * k, 0.8, 0.3, 0.05); break;
      case 'boost': this._noise(d, t, 0.32, 'highpass', 2400, 5200, 0.7, 0.14, 0.05); break;
      case 'spawn': this._tone(d, t, 0.24, 'sine', 330, 660, 0.28, 0.02); this._tone(d, t + 0.09, 0.3, 'sine', 495, 990, 0.2, 0.02); break;
      case 'kill': this._tone(d, t, 0.12, 'triangle', 660, 660, 0.3); this._tone(d, t + 0.11, 0.24, 'triangle', 990, 990, 0.3); break;
      case 'hiss': this._noise(d, t, 0.5, 'highpass', 3400 * k, 6200 * k, 0.7, 0.26, 0.1); break;
      case 'ui': if (!this._sample(d, 'ui', t, 1, 0.45)) this._tone(d, t, 0.04, 'square', 880, 880, 0.1); break;
    }
  }
}

// ---- gore: blood drops, torn pieces and floor stains (three instanced meshes) ----
class Gore {
  constructor(scene, world) {
    this.world = world; this.now = 0; const ND = this.nd = 380, NC = this.nc = 120, NS = this.ns = 260;
    const round = geo => { const p = geo.attributes.position, n = geo.attributes.normal; for (let i = 0; i < p.count; i++) { _ga.set(p.getX(i), p.getY(i), p.getZ(i)).normalize(); n.setXYZ(i, _ga.x, _ga.y, _ga.z); } return geo; };      // smooth shading: these are soft, wet things
    this.drops = new THREE.InstancedMesh(round(new THREE.IcosahedronGeometry(1, 1)), new THREE.MeshStandardMaterial({ color: 0x5e0808, roughness: 0.5, envMapIntensity: 0.35 }), ND);
    const lump = new THREE.IcosahedronGeometry(1, 2), lp = lump.attributes.position;       // a ragged lump: every torn piece is this, stretched
    for (let i = 0; i < lp.count; i++) { const k = 0.72 + 0.3 * vnoise(lp.getX(i) * 1.7 + 3, lp.getY(i) * 1.7 + lp.getZ(i) * 2.3) + 0.22 * vnoise(lp.getX(i) * 4.1, lp.getZ(i) * 4.1 + lp.getY(i) * 3.3); lp.setXYZ(i, lp.getX(i) * k, lp.getY(i) * k, lp.getZ(i) * k); }
    round(lump);
    this.chunks = new THREE.InstancedMesh(lump, new THREE.MeshStandardMaterial({ roughness: 0.62, envMapIntensity: 0.3 }), NC);
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), rng = mulberry32(9);
    const blob = (x, y, r, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    for (let i = 0; i < 26; i++) { const a = rng() * 6.283, d = Math.pow(rng(), 0.7) * 30; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 10 + rng() * 20 * (1 - d / 50), 0.85); }
    for (let i = 0; i < 16; i++) { const a = rng() * 6.283, d = 38 + rng() * 20; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 3 + rng() * 4, 1); }
    const im = g.getImageData(0, 0, 128, 128), d = im.data;      // threshold the soft blobs into one puddle with a wet edge
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255, k = 255 * (1 - 0.35 * smooth(0.6, 1, a)); d[i] = d[i + 1] = d[i + 2] = k; d[i + 3] = smooth(0.4, 0.55, a) * 238; }
    g.putImageData(im, 0, 0);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.stains = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5a0707, map: tex, transparent: true, depthWrite: false, roughness: 0.55, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -3 }), NS);      // (no slope-scaled offset: seen edge-on it would pull a pool in front of whatever lies in it)
    _om.makeScale(0, 0, 0);
    for (const [m, n] of [[this.drops, ND], [this.chunks, NC], [this.stains, NS]]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < n; i++) m.setMatrixAt(i, _om); scene.add(m); }
    this.chunks.castShadow = true; this.stains.receiveShadow = true; this.stains.renderOrder = 1;
    for (let i = 0; i < NC; i++) this.chunks.setColorAt(i, _gcol.set(0x6e1414));
    this.dp = new Float32Array(ND * 3); this.dv = new Float32Array(ND * 3); this.dr = new Float32Array(ND); this.dl = new Float32Array(ND); this.di = 0;
    this.cp = new Float32Array(NC * 3); this.cv = new Float32Array(NC * 3); this.cs = new Float32Array(NC * 3); this.cw = new Float32Array(NC * 4); this.cl = new Float32Array(NC); this.cq = Array.from({ length: NC }, () => new Q4()); this.cm = new Uint8Array(NC); this.ci = 0;
    this.sp = new Float32Array(NS * 3); this.ss = new Float32Array(NS); this.sr = new Float32Array(NS); this.sb = new Float32Array(NS); this.sg = new Float32Array(NS); this.sa = new Uint8Array(NS); this.si = 0;
  }
  drop(x, y, z, vx, vy, vz, r) { const i = this.di = (this.di + 1) % this.nd, o = i * 3; this.dp[o] = x; this.dp[o + 1] = y; this.dp[o + 2] = z; this.dv[o] = vx; this.dv[o + 1] = vy; this.dv[o + 2] = vz; this.dr[i] = r; this.dl[i] = 3.5; }
  stain(x, z, size, grow = 0.2, y) { const i = this.si = (this.si + 1) % this.ns, o = i * 3; this.sp[o] = x; this.sp[o + 1] = (y === undefined ? this.world.topAt(x, z, 0) : y) + 0.012 + i * 0.00005; this.sp[o + 2] = z; this.ss[i] = size; this.sr[i] = Math.random() * 6.283; this.sb[i] = this.now; this.sg[i] = grow; this.sa[i] = 1; }
  chunk(x, y, z, vx, vy, vz, sx, sy, sz, color, q) {
    const i = this.ci = (this.ci + 1) % this.nc, o = i * 3; this.cp[o] = x; this.cp[o + 1] = y; this.cp[o + 2] = z; this.cv[o] = vx; this.cv[o + 1] = vy; this.cv[o + 2] = vz; this.cs[o] = sx; this.cs[o + 1] = sy; this.cs[o + 2] = sz;
    if (q) this.cq[i].copy(q); else this.cq[i].set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    _ga.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(); this.cw[i * 4] = _ga.x; this.cw[i * 4 + 1] = _ga.y; this.cw[i * 4 + 2] = _ga.z; this.cw[i * 4 + 3] = 3 + Math.random() * 9;
    this.cl[i] = 11 + Math.random() * 3; this.cm[i] = 0; this.chunks.setColorAt(i, color); this.chunks.instanceColor.needsUpdate = true;
  }
  // A claw landed: blood flies off the skin, mostly the way the claw was going.
  spurt(p, dir, S, n = 16) {
    const q = Math.sqrt(S);
    for (let i = 0; i < n; i++) { const sp = (0.8 + 2.4 * Math.random()) * q; this.drop(p.x + (Math.random() - 0.5) * 0.05 * S, p.y + (Math.random() - 0.5) * 0.05 * S, p.z + (Math.random() - 0.5) * 0.05 * S, dir.x * sp + (Math.random() - 0.5) * 1.6 * q, dir.y * sp + (0.4 + 1.5 * Math.random()) * q, dir.z * sp + (Math.random() - 0.5) * 1.6 * q, (0.006 + 0.011 * Math.random()) * S); }
  }
  // A snake dies: skin and flesh come off it in lumps and blood, head to tail, and land in a pool. (Its bones are the Corpses' job.)
  burst(av, head, S, skinKey) {
    const q = Math.sqrt(S), sw = SKINS[skinKey].swatch, R = Math.random, pts = av.torso(), meat = [0x6e1414, 0x4f0d0d, 0x8a1c1a];
    const ok = p => Number.isFinite(p.x + p.y + p.z) && Math.hypot(p.x - head.x, p.z - head.z) < 14 * S;      // (a snake we never saw posed has no real shape)
    const out = (p, up, sp) => { _ga.set(p.x - head.x + (R() - 0.5) * 0.2, 0, p.z - head.z + (R() - 0.5) * 0.2); const l = Math.hypot(_ga.x, _ga.z) || 1; _ga.multiplyScalar(sp * (0.5 + R()) * q / l); _ga.y = up * (0.6 + 0.8 * R()) * q; return _ga; };
    this.stain(head.x, head.z, 0.95 * S, 2.2);
    for (let i = 0; i < 9; i++) { const a = R() * 6.283, d = (0.4 + 1.3 * R()) * S; this.stain(head.x + Math.cos(a) * d, head.z + Math.sin(a) * d, (0.12 + 0.3 * R()) * S, 0.5); }
    for (const t of pts) {
      if (!ok(t.p)) continue; const r = t.r * S;
      for (let k = 0; k < 2; k++) { const v = out(t.p, 3.2, 2.2); this.chunk(t.p.x, t.p.y, t.p.z, v.x, v.y, v.z, r * (0.5 + 0.5 * R()), r * (0.4 + 0.4 * R()), r * (0.5 + 0.7 * R()), _gcol.set(k ? sw[Math.floor(R() * 2)] : meat[Math.floor(R() * 3)]).multiplyScalar(k ? 0.75 : 1)); }
      for (let k = 0; k < 6; k++) { const v = out(t.p, 4.2, 3.2); this.drop(t.p.x, t.p.y, t.p.z, v.x, v.y, v.z, (0.008 + 0.017 * R()) * S); }
    }
    if (av.started) for (let k = 2, st = Math.max(2, Math.round(av.tail.n / 15)); k < av.tail.n; k += st) {       // and down the tail: skin and meat come away in lumps, the bones stay where they are
      const a = av.tailWorld(k, _gc); if (!ok(a)) continue; const r = av.tail.rw[k] * S;
      for (let j = 0; j < 2; j++) { const v = out(a, 2.6, 1.7); this.chunk(a.x, a.y + r, a.z, v.x, v.y, v.z, r * (0.5 + 0.5 * R()), r * (0.35 + 0.35 * R()), r * (0.7 + 0.9 * R()), _gcol.set(j ? sw[(k >> 1) & 1] : meat[Math.floor(R() * 3)]).multiplyScalar(j ? 0.75 : 1)); }
      for (let j = 0; j < 3; j++) { const w = out(a, 2.6, 1.8); this.drop(a.x, a.y + r, a.z, w.x, w.y, w.z, (0.007 + 0.013 * R()) * S); }
      if ((k / st & 1) === 0) this.stain(a.x, a.z, r * (3 + 3 * R()), 1.2);
    }
  }
  update(dt, now) {
    this.now = now; const w = this.world; let any = false;
    for (let i = 0; i < this.nd; i++) {
      if (this.dl[i] <= 0) continue; any = true; const o = i * 3, r = this.dr[i];
      this.dv[o + 1] -= 9.8 * dt; this.dp[o] += this.dv[o] * dt; this.dp[o + 1] += this.dv[o + 1] * dt; this.dp[o + 2] += this.dv[o + 2] * dt; this.dl[i] -= dt;
      const top = w.topAt(this.dp[o], this.dp[o + 2], 0);
      if (this.dp[o + 1] < top + r || this.dl[i] <= 0) { if (this.dl[i] > 0 && Math.abs(this.dp[o]) < AR.half && Math.abs(this.dp[o + 2]) < AR.half) this.stain(this.dp[o], this.dp[o + 2], r * (4 + 6 * Math.random()), 0.12, top); this.dl[i] = 0; _om.makeScale(0, 0, 0); }
      else { const sp = Math.min(2.2, 1 + Math.hypot(this.dv[o], this.dv[o + 1], this.dv[o + 2]) * 0.09); _om.makeScale(r, r * sp, r).setPosition(this.dp[o], this.dp[o + 1], this.dp[o + 2]); }
      this.drops.setMatrixAt(i, _om);
    }
    if (any) this.drops.instanceMatrix.needsUpdate = true;
    any = false;
    for (let i = 0; i < this.nc; i++) {
      if (this.cl[i] <= 0) continue; any = true; const o = i * 3, rr = Math.min(this.cs[o], this.cs[o + 1], this.cs[o + 2]) * 0.9; this.cl[i] -= dt;
      if (this.cm[i] < 2) {       // flying or bouncing
        this.cv[o + 1] -= 9.8 * dt; this.cp[o] += this.cv[o] * dt; this.cp[o + 1] += this.cv[o + 1] * dt; this.cp[o + 2] += this.cv[o + 2] * dt;
        _ga.set(this.cp[o], this.cp[o + 1], this.cp[o + 2]); if (w.collideV(_ga, rr)) {
          const vn = this.cv[o] * _hitN.x + this.cv[o + 1] * _hitN.y + this.cv[o + 2] * _hitN.z;
          if (vn < 0) { this.cv[o] -= 1.35 * vn * _hitN.x; this.cv[o + 1] -= 1.35 * vn * _hitN.y; this.cv[o + 2] -= 1.35 * vn * _hitN.z; this.cv[o] *= 0.62; this.cv[o + 2] *= 0.62; this.cw[i * 4 + 3] *= 0.55; }
          if (_hitN.y > 0.6) { if (!this.cm[i]) { this.cm[i] = 1; this.stain(_ga.x, _ga.z, rr * (2.5 + 2.5 * Math.random()), 0.3, _ga.y - rr); if (this.onSplat) this.onSplat(_ga); } if (Math.abs(this.cv[o + 1]) < 0.5 && Math.hypot(this.cv[o], this.cv[o + 2]) < 0.4) this.cm[i] = 2; }
          this.cp[o] = _ga.x; this.cp[o + 1] = _ga.y; this.cp[o + 2] = _ga.z;
        }
        _gq.setFromAxisAngle(_gb.set(this.cw[i * 4], this.cw[i * 4 + 1], this.cw[i * 4 + 2]), this.cw[i * 4 + 3] * dt); this.cq[i].premultiply(_gq);
      }
      const f = this.cl[i] <= 0 ? 0 : Math.min(1, this.cl[i] / 1.5);      // shrink away at the end
      _om.compose(_ga.set(this.cp[o], this.cp[o + 1], this.cp[o + 2]), this.cq[i], _gb.set(this.cs[o] * f, this.cs[o + 1] * f, this.cs[o + 2] * f)); this.chunks.setMatrixAt(i, _om);
    }
    if (any) this.chunks.instanceMatrix.needsUpdate = true;
    any = false;
    for (let i = 0; i < this.ns; i++) {
      if (!this.sa[i]) continue; any = true; const o = i * 3, age = now - this.sb[i];
      let k = (0.3 + 0.7 * smooth(0, this.sg[i], age)) * this.ss[i]; if (age > 38) { k *= Math.max(0, 1 - (age - 38) / 6); if (age > 44) this.sa[i] = 0; }
      _gq.setFromAxisAngle(_up, this.sr[i]); _om.compose(_ga.set(this.sp[o], this.sp[o + 1], this.sp[o + 2]), _gq, _gb.set(k, 1, k)); this.stains.setMatrixAt(i, _om);
    }
    if (any) this.stains.instanceMatrix.needsUpdate = true;
  }
}
const _gcol = new THREE.Color(), _gq = new Q4();

// ---- corpses: what a dead snake leaves. A few spare rigs drawn as bare skeletons; one takes over the dying
// snake's pose and momentum, goes limp, lies there for AR.corpseSits seconds and fades out. ----
class Corpses {
  constructor(game) { this.game = game; this.pool = []; this.next = 0; }
  async build() {
    for (let i = 0; i < AR.corpses; i++) {
      const av = new SnakeAvatar(); await av.build(null, () => {}, true, true); av.tail.mid = true; av.root.visible = false;
      av.boneMat.transparent = true;
      this.game.stage.scene.add(av.root); this.pool.push({ av, t: 1e9, still: false }); await nextFrame();
    }
  }
  drop(from) {
    if (!this.pool.length) return; const c = this.pool[this.next++ % this.pool.length];
    if (!c.av.takeOver(from)) return; c.t = 0; c.still = false; c.av.boneMat.opacity = 1; c.av.bonesMesh.castShadow = c.av.spineMesh.castShadow = true; c.av.root.visible = true;
  }
  update(dt) {
    // have the skeleton for each living snake's length ready (built a little at a time) before it is needed
    if (this.pool.length) for (const s of this.game.snakes.values()) if (s.alive && s.avatar.started) spineGeometry(this.pool[0].av.B, spineLevel(s.avatar.stretch));
    for (const c of this.pool) {
      if (!c.av.root.visible) continue; c.t += dt;
      const left = AR.corpseSits + AR.corpseFade - c.t; if (left <= 0) { c.av.root.visible = false; c.av.limp = null; continue; }
      if (left < AR.corpseFade) { c.av.boneMat.opacity = left / AR.corpseFade; c.av.bonesMesh.castShadow = c.av.spineMesh.castShadow = false; }
      if (c.still) continue;      // once it has settled it only needs drawing
      c.av.update(dt, null, this.game.world); c.still = c.t > 6;
    }
  }
}

class Snake {
  constructor(game, id, name, skinKey, mode) {
    Object.assign(this, { game, id, name, skinKey, mode }); this.score = 0; this.alive = false; this.ready = false; this.safe = 0; this.seq = 0; this.chomp = 0; this.dead = 0;
    this.pose = null; this.net = { eye: new V3(), headQ: new Q4(), hands: [{ pos: new V3(), quat: new Q4(), curl: [0, 0, 0] }, { pos: new V3(), quat: new Q4(), curl: [0, 0, 0] }], jaw: 0, fresh: false };
    this.cur = { eye: new V3(), headQ: new Q4(), hands: [{ pos: new V3(), quat: new Q4(), curl: [0, 0, 0] }, { pos: new V3(), quat: new Q4(), curl: [0, 0, 0] }], jaw: 0 };
    this.ai = { fwd: 0, turn: 0, run: false, think: 0, tx: 0, tz: 0, until: 0, clawAt: 0 };
    this.wounds = []; this.dmg = 0; this.woundSig = ''; this.hurtAt = 0; this.stuck = [true, true]; this.fell = [0, 0]; this.clawT = [0, 0]; this.clawCd = [0, 0]; this.palm0 = [new V3(), new V3()]; this.palmV = [new V3(), new V3()];      // clawT: seconds each hand's rake stays live
  }
  async init() {
    const g = this.game, st = g.stage; this.avatar = new SnakeAvatar();
    await this.avatar.build(this.skinKey, this.mode === 'local' ? g.progress : () => {}, this.mode !== 'local');
    st.scene.add(this.avatar.root); this.avatar.root.visible = false;
    this.rig = this.mode === 'local' ? st.rig : new THREE.Group();
    this.player = new PlayerRig(st, this.avatar, g.world, this.rig); this.tracked = makeTracked();
    this.gait = new VirtualPlayer(st, this.avatar, g.world, g.controls, this.player, { input: this.mode === 'local' });
    this.avatar.tail.mid = true; this.avatar.enableWounds(); this.ready = true;
  }
  get S() { return growS(this.score); }
  get head() { return this.pose ? this.pose.eye : _zero; }
  setScore(sc) {
    const old = this.player.size; this.score = Math.max(0, sc); const S = growS(this.score), dS = S - old;
    if (Math.abs(dS) > 1e-5) {
      if (this.mode !== 'remote') {      // grow about the palms (or the feet in VR) so nothing sinks into or lifts off the ground
        const rig = this.rig;
        if (this.game.xr && this.mode === 'local') { _ga.copy(this.tracked.head.pos).applyQuaternion(rig.quaternion); rig.position.x -= _ga.x * dS; rig.position.z -= _ga.z * dS; }
        else { rig.position.y -= (VP.H - this.gait.drop) * dS; this.player.lastPos.y -= (VP.H - this.gait.drop) * dS; }
      }
      this.player.setSize(S);
    }
    this.avatar.stretch = growK(this.score); this.gait.speedScale = Math.pow(S, -0.55);
  }
  spawn(x, z, heading, score = 0) {
    this.score = score; this.player.setSize(growS(score)); this.avatar.stretch = growK(score); this.gait.speedScale = Math.pow(this.player.size, -0.55);
    if (this.game.xr && this.mode === 'local') this.player.place(x, this.game.world.topAt(x, z, 0.4), z, heading + Math.PI); else this.gait.spawn(x, z, heading);
    this.alive = true; this.safe = 3; this.avatar.root.visible = true; this.avatar.started = false; this.pose = null; this.setWounds([]);
  }
  setWounds(list) { this.wounds = list; if (!list.length) this.dmg = 0; this.avatar.setWounds(list); }
  get clawBits() { return (this.clawT[0] > 0 ? 1 : 0) | (this.clawT[1] > 0 ? 2 : 0); }
  // where the palms are and how fast they move (everyone); in a headset a fast enough swing is a rake
  _hands(dt, xr) {
    for (let i = 0; i < 2; i++) {
      const p = this.avatar.arms[i].palmW, v = this.palmV[i]; v.subVectors(p, this.palm0[i]).multiplyScalar(1 / Math.max(dt, 1e-3)); if (v.lengthSq() > 900) v.set(0, 0, 0); this.palm0[i].copy(p);
      const was = this.clawT[i] > 0, sfx = this.game.sfx;
      this.clawT[i] = Math.max(0, this.clawT[i] - dt);
      if (xr) { if (_ga.copy(v).sub(this.player.vel).length() > 1.7 * Math.sqrt(this.S)) this.clawT[i] = 0.12; }
      else if (this.mode !== 'remote' && (this.gait.clawBits >> i) & 1) this.clawT[i] = 0.05;
      // a palm coming down on something: the footstep of a snake that walks on its hands
      const down = this.mode === 'remote' ? p.y < 0.16 * this.S && v.y > -0.3 && this.fell[i] : this.player.loco[i].colliding;
      if (down && !this.stuck[i] && this.alive) sfx.play('slap', p, { size: this.S, vol: this === this.game.me ? 0.5 : 0.8, key: this.id + i });
      this.stuck[i] = down; this.fell[i] = v.y < -0.6 * this.S ? 1 : (down ? 0 : this.fell[i]);
    }
  }
  // Simulated here: input -> hand locomotion -> pose.
  simulate(dt) {
    const g = this.game, xr = g.xr && this.mode === 'local';
    if (xr) g.xrSource.read(this.tracked); else { this.gait.ai = this.mode === 'bot' || (this.mode === 'local' && !g.playing) ? this.ai : null; this.gait.update(dt, this.tracked); }
    this.chomp = Math.max(0, this.chomp - dt);
    this.pose = this.player.step(dt, this.tracked, { sticks: xr, jaw: Math.max(this.chomp > 0 ? 0.55 : 0, this.mode === 'local' ? g.mic : 0) });
    this.avatar.update(dt, this.pose, g.world); this._hands(dt, xr);
  }
  // Posed from the network: ease toward the last state received.
  follow(dt) {
    const n = this.net, c = this.cur, k = this.pose ? 1 - Math.exp(-dt * 14) : 1; if (!n.fresh && !this.pose) return;
    c.eye.lerp(n.eye, k); c.headQ.slerp(n.headQ, k); for (let i = 0; i < 2; i++) { c.hands[i].pos.lerp(n.hands[i].pos, k); c.hands[i].quat.slerp(n.hands[i].quat, k); }
    c.jaw = this.chomp > 0 ? 0.55 : 0; this.chomp = Math.max(0, this.chomp - dt); this.pose = c;
    this.player.setSize(growS(this.score)); this.avatar.stretch = growK(this.score);
    this.avatar.update(dt, c, this.game.world); this._hands(dt, false);
  }
  hide() { this.alive = false; this.avatar.root.visible = false; this.pose = null; this.net.fresh = false; }
}
const _zero = new V3(), _ga = new V3(), _gb = new V3(), _gc = new V3(), _gd = new V3(), _ge = new V3();
const packPose = P => { const a = [], p3 = v => a.push(Math.round(v.x * 100), Math.round(v.y * 100), Math.round(v.z * 100)), q4 = q => a.push(Math.round(q.x * 1000), Math.round(q.y * 1000), Math.round(q.z * 1000), Math.round(q.w * 1000)); p3(P.eye); q4(P.headQ); for (const h of P.hands) { p3(h.pos); q4(h.quat); } return a; };
function unpackPose(a, o, n) {      // 21 integers starting at o; untrusted input from another page
  for (let i = 0; i < 21; i++) if (!Number.isFinite(a[o + i]) || Math.abs(a[o + i]) > 1e5) return false;
  const p3 = (v, i) => v.set(a[i] / 100, a[i + 1] / 100, a[i + 2] / 100), q4 = (q, i) => { q.set(a[i] / 1000, a[i + 1] / 1000, a[i + 2] / 1000, a[i + 3] / 1000); if (q.lengthSq() < 0.5) q.identity(); else q.normalize(); };
  p3(n.eye, o); q4(n.headQ, o + 3); p3(n.hands[0].pos, o + 7); q4(n.hands[0].quat, o + 10); p3(n.hands[1].pos, o + 14); q4(n.hands[1].quat, o + 17); n.fresh = true; return true;
}
const packWounds = list => { const a = []; for (const w of list) a.push(Math.round(w.s * 1000), Math.round(w.a * 100), Math.round(w.b * 100)); return a; };
const cleanName = s => String(s == null ? '' : s).replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 14) || 'Snake';

class Game {
  constructor() { this.snakes = new Map(); this.now = 0; this.playing = false; this.xr = false; this.mic = 0; this.eats = []; this.drops = []; this.seenEat = new Map(); this.seenDrop = new Set(); this.feed = []; this.room = null; this.peer = null; this.host = true; this.sendAcc = 0; this.frame = 0; this.others = 0; }
  async start() {
    const stage = this.stage = makeStage($('#stage')), { renderer, scene, camera } = stage; KIT_RENDERER = renderer;
    // the backrooms: no sky, only the yellow haze the strip lights make of the distance
    const HAZE = [0.2, 0.162, 0.055]; scene.background = new THREE.Color().setRGB(...HAZE); scene.fog.color.setRGB(...HAZE); scene.fog.near = 10; scene.fog.far = 64; camera.far = 200; camera.updateProjectionMatrix();
    stage.hemi.color.set(0xfff0c2); stage.hemi.groundColor.set(0x6a5a2c); stage.hemi.intensity = 1.25; stage.key.color.set(0xfff1c8); stage.key.intensity = 1.35; stage.fill.intensity = 0.3; stage.rim.intensity = 0.35;
    Object.assign(stage.key.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 }); stage.key.shadow.camera.updateProjectionMatrix();
    this.world = new World(scene, { arena: true, half: AR.half, style: 'backrooms' }); this.orbs = new Orbs(scene, this.world); this.gore = new Gore(scene, this.world); this.corpses = new Corpses(this); this.sfx = new Sfx(); this.gore.onSplat = p => this.sfx.play('splat', p, { vol: 0.7 });
    const controls = this.controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false; controls.minDistance = 1.2; controls.maxDistance = 30; controls.maxPolarAngle = Math.PI * 0.49;
    controls.addEventListener('start', () => { this.orbiting = true; }); controls.addEventListener('end', () => { this.orbiting = false; this.orbitIdle = 0; });
    this.xrSource = new XRSource(stage);
    this.progress = m => { $('#loadmsg').textContent = m; };
    this.name = cleanName(this._load('name') || 'Snake' + (100 + Math.floor(Math.random() * 900))); this.skin = SKIN_ORDER.includes(this._load('skin')) ? this._load('skin') : 'diamondback';
    const me = this.me = new Snake(this, 'p:me', this.name, this.skin, 'local'); this.snakes.set(me.id, me);
    await me.init(); this._spawn(me);
    this._ui(); $('#loading').hidden = true; PAINT_BUDGET = 6;      // from here on, painting a skin must not stall the picture
    camera.position.set(me.head.x - 2.2, 2.0, me.head.z - 3.6); controls.target.set(me.head.x, 0.6, me.head.z); this.camS = 1; this.last = new V3(me.head.x, 0, me.head.z);
    const clock = new THREE.Clock(); renderer.setAnimationLoop(() => this.tick(Math.min(clock.getDelta(), 1 / 20), true));
    window.__arena = this; this.paintBudget = ms => { PAINT_BUDGET = ms; };      // (test hook)
    this._connect(); this.corpses.build();
    for (let i = 0; i < AR.bots; i++) {      // bots arrive one by one as their skins finish painting
      const b = new Snake(this, 'b' + i, BOT_NAMES[i % BOT_NAMES.length], SKIN_ORDER[(i + 1) % SKIN_ORDER.length], 'bot'); this.snakes.set(b.id, b);
      await b.init(); if (this.host) this._spawn(b, 25 + Math.floor(hash2(i, 3) * 110)); else b.mode = 'remote';
      await nextFrame();
    }
  }
  _load(k) { try { return localStorage.getItem('serpent-arena.' + k); } catch (e) { return null; } }
  _save(k, v) { try { localStorage.setItem('serpent-arena.' + k, v); } catch (e) { /* private mode: nothing to remember */ } }
  _spawn(s, score = 0) {
    const sp = this.world.spawns; let best = sp[0], bd = -1;
    for (let t = 0; t < 8; t++) { const p = sp[Math.floor(Math.random() * sp.length)]; let d = 1e9; for (const o of this.snakes.values()) if (o !== s && o.alive && o.pose) d = Math.min(d, Math.hypot(o.head.x - p[0], o.head.z - p[1])); if (d > bd) { bd = d; best = p; } }
    s.spawn(best[0], best[1], Math.atan2(-best[0], -best[1]) + (Math.random() - 0.5), score); s.seq++;
    if (s === this.me) { this.refollow = true; if (this.playing) this.sfx.play('spawn', null, { vol: 0.7 }); }
  }
  // ---- online: everyone's state rides on room presence (anyone here may set it) ----
  async _connect() {
    let room = null; try { room = window.claude && window.claude.use ? await window.claude.use('room') : null; } catch (e) { room = null; }
    this.room = room; this._status();
    if (!room) return;
    room.onPeers(ch => this._peers(ch), () => { this.room = null; this.host = true; this._status(); });
  }
  _peers(ch) {
    const mine = ch.peers.find(p => p.isMe && p.sameTab), me = this.me;
    if (mine) { this.peer = mine.peer; if (me.id !== 'p:' + mine.peer) { this.snakes.delete(me.id); me.id = 'p:' + mine.peer; this.snakes.set(me.id, me); } }
    const playing = ch.peers.filter(p => p.kind === 'viewer' && (p.isMe && p.sameTab || (p.presence && typeof p.presence.n === 'string')));
    const hostPeer = playing.map(p => p.peer).sort()[0], wasHost = this.host; this.host = !this.peer || hostPeer === this.peer; this.hostPeer = hostPeer;
    if (this.host !== wasHost) for (const s of this.snakes.values()) if (s.id[0] === 'b' && s.ready) {
      if (this.host) { s.mode = 'bot'; if (s.pose) { const f = _ga.set(0, 0, 1).applyQuaternion(s.pose.headQ); s.spawn(s.head.x, s.head.z, Math.atan2(f.x, f.z), s.score); } else this._spawn(s, 5); }
      else { s.mode = 'remote'; s.net.fresh = false; }
    }
    for (const p of ch.left) { const s = this.snakes.get('p:' + p.peer); if (s) { if (s.avatar) this.stage.scene.remove(s.avatar.root); this.snakes.delete(s.id); } }
    for (const p of ch.joined.concat(ch.updated)) if (!(p.isMe && p.sameTab) && p.kind === 'viewer') this._hear(p);
    this.others = playing.length - 1; this._status();
  }
  _hear(p) {
    const d = p.presence || {}; if (typeof d.n !== 'string' || !Array.isArray(d.p)) return;
    const id = 'p:' + p.peer; let s = this.snakes.get(id);
    if (!s) { s = new Snake(this, id, cleanName(d.n), SKIN_ORDER[clamp(d.k | 0, 0, SKIN_ORDER.length - 1)], 'remote'); this.snakes.set(id, s); s.init(); }
    s.name = cleanName(d.n); this._apply(s, d.s, d.a, d.q, d.p, 0); this._claws2(s, d.c, d.w);
    if (Array.isArray(d.e)) for (const id2 of d.e.slice(0, 60)) if ((typeof id2 === 'number' || typeof id2 === 'string') && !(this.seenEat.get(id2) > this.now - 8)) { this.seenEat.set(id2, this.now); this.orbs.eatById(id2, this.now); }
    if (Array.isArray(d.x)) for (const r of d.x.slice(0, 4)) this._heardDrop(p.peer, r);
    if (p.peer === this.hostPeer && !this.host && Array.isArray(d.b)) for (const b of d.b.slice(0, 12)) {
      if (!Array.isArray(b)) continue; const bs = this.snakes.get('b' + (b[0] | 0)); if (bs && bs.ready && bs.mode === 'remote') { this._apply(bs, b[1], b[2], b[3], b, 4); this._claws2(bs, b[25], b.slice(26, 26 + 3 * AR.claws)); }
    }
  }
  _apply(s, score, alive, seq, arr, o) {
    if (!s.ready) return;
    if (Number.isFinite(score)) s.score = clamp(score, 0, 5000);
    if (alive && unpackPose(arr, o, s.net)) { if (!s.alive || s.seq !== seq) { s.alive = true; s.seq = seq; s.pose = null; s.avatar.started = false; s.avatar.root.visible = true; s.safe = 3; } }
    else if (!alive && s.alive) { this._fall(s); s.hide(); }
  }
  // Rakes in progress and claw marks of a snake someone else simulates (untrusted numbers).
  _claws2(s, bits, flat) {
    if (!s.ready) return;
    if (bits & 1) s.clawT[0] = 0.22; if (bits & 2) s.clawT[1] = 0.22;
    if (!Array.isArray(flat)) return; const sig = flat.join(); if (sig === s.woundSig) return; s.woundSig = sig;
    const list = [];
    for (let i = 0; i + 2 < flat.length && list.length < AR.claws; i += 3) if (Number.isFinite(flat[i] + flat[i + 1] + flat[i + 2])) list.push({ s: clamp(flat[i] / 1000, 0.02, S_C1), a: clamp(flat[i + 1] / 100, -7, 7), b: clamp(flat[i + 2] / 100, -7, 7) });
    const more = list.length > s.wounds.length; s.setWounds(list);
    if (more && s.alive && s.pose) { const p = s.avatar.woundWorld(list[list.length - 1], _gc); if (Number.isFinite(p.x + p.y + p.z)) { this.gore.spurt(p, _gd.subVectors(p, s.avatar.chestW).setY(0.2).normalize(), s.S); this.sfx.play('hit', p, { size: s.S, key: s.id }); } }
  }
  _heardDrop(peer, r) {
    if (!r || typeof r.i !== 'string' || !Array.isArray(r.t) || !(r.i === 'p:' + peer || (/^b\d$/.test(r.i) && peer === this.hostPeer))) return; const key = peer + '|' + r.i + '|' + (r.q | 0); if (this.seenDrop.has(key)) return; this.seenDrop.add(key);
    for (let i = 0; i + 1 < r.t.length && i < 48; i += 2) if (Number.isFinite(r.t[i]) && Number.isFinite(r.t[i + 1])) this.orbs.addDrop(r.i + ':' + (r.q | 0) + ':' + (i >> 1), r.t[i] / 10, r.t[i + 1] / 10, r.v, this.now);
    const who = this.snakes.get(r.i); if (who && typeof r.w === 'string') this._say(`${who.name} was ${r.g ? 'clawed apart' : 'eaten'} by ${cleanName(r.w)}`);
  }
  _send() {
    const me = this.me, now = this.now, room = this.room; if (!room || (!me.pose && me.alive)) return;      // (a dead snake has no pose, but the others still have to hear that it died)
    this.eats = this.eats.filter(e => now - e.t < 4).slice(-40); this.drops = this.drops.filter(d => now - d.c < 6).slice(-3);
    const out = { n: me.name, k: SKIN_ORDER.indexOf(me.skinKey), s: Math.round(me.score), a: me.alive && me.pose && this.playing ? 1 : 0, q: me.seq, p: me.pose ? packPose(me.pose) : [], e: this.eats.map(e => e.id), x: this.drops.map(d => ({ i: d.i, q: d.q, v: d.v, t: d.t, w: d.w, g: d.g })), c: me.clawBits, w: packWounds(me.wounds), b: null };
    if (this.host) out.b = [...this.snakes.values()].filter(s => s.id[0] === 'b' && s.ready).map(s => s.alive && s.pose ? [+s.id.slice(1), Math.round(s.score), 1, s.seq].concat(packPose(s.pose), s.clawBits, packWounds(s.wounds)) : [+s.id.slice(1), 0, 0, s.seq]);
    room.presence(out).catch(() => {});
  }
  _status() { const el = $('#net'); if (!el) return; el.textContent = this.room ? (this.others > 0 ? `Online · ${this.others + 1} players` : 'Online · waiting for players') : 'Solo with bots'; el.dataset.on = this.room ? '1' : '0'; }
  _say(text) { this.feed.push({ text, t: this.now }); this.feed = this.feed.slice(-4); const f = $('#feed'); f.replaceChildren(...this.feed.map(m => { const d = document.createElement('div'); d.textContent = m.text; return d; })); }

  // ---- rules ----
  _eat(s) {
    const S = s.S, h = s.head, now = this.now; let got = 0;
    const take = i => { const id = this.orbs.idOf(i), v = this.orbs.eat(i, now); if (v) { got += v; this.eats.push({ id, t: now }); this.seenEat.set(id, now); } };
    this.orbs.near(h.x, h.z, 0.38 * S, take, h.y - 0.4 * S, 0.9 * S + 0.3);
    for (const a of s.avatar.arms) if (a.palm) this.orbs.near(a.palmW.x, a.palmW.z, 0.22 * S, take, a.palmW.y, 0.6 * S + 0.25);
    if (got) { s.setScore(s.score + got); s.chomp = 0.22; if (s === this.me) { this._pulse(); this.sfx.play('orb', null, { vol: 0.8, big: got >= 3 }); } else this.sfx.play('orb', h, { vol: 0.5, key: s.id, big: got >= 3 }); }
  }
  // Has this snake's head run into someone else's body?
  _hit(s) {
    const h = s.head, rH = 0.09 * s.S;
    for (const o of this.snakes.values()) {
      if (o === s || !o.alive || !o.pose || o.safe > 0 || !o.ready) continue;
      const So = o.S, reach = snakeLen(o.score) + 2; if (Math.abs(o.head.x - h.x) > reach || Math.abs(o.head.z - h.z) > reach) continue;
      if (h.distanceTo(o.head) < rH + 0.1 * So && s.score < o.score) return o;
      if (h.distanceTo(o.avatar.chestW) < rH + 0.075 * So) return o;
      const rw = o.avatar.tail.rw, nt = o.avatar.tail.n; for (let k = 1; k <= nt; k++) if (h.distanceTo(o.avatar.tailWorld(k, _gb)) < rH + rw[k] * So * 0.95) return o;
    }
    return null;
  }
  // Claws: a hand that is mid-rake and touches another snake's head or torso leaves a mark; AR.claws marks kill.
  // Like every death, each side judges its own snakes (me here; the bots on the host).
  _claws(dt) {
    const me = this.me;
    for (const a of this.snakes.values()) {
      if (!a.ready || !a.alive || !a.pose) continue;
      for (let i = 0; i < 2; i++) {
        a.clawCd[i] -= dt; if (a.clawT[i] <= 0 || a.clawCd[i] > 0) continue;
        const p = a.avatar.arms[i].palmW, Sa = a.S;
        for (const v of this.snakes.values()) {
          if (v === a || !v.ready || !v.alive || !v.pose || v.safe > 0 || !(v === me ? this.playing : (this.host && v.mode === 'bot'))) continue;
          const Sv = v.S; if (p.distanceTo(v.head) > 1.1 * Sv + 0.4 * Sa) continue;
          let best = null, bd = 1e9; for (const q of v.avatar.torso()) { const d = p.distanceTo(q.p) - q.r * Sv; if (d < bd) { bd = d; best = q; } }
          if (bd > 0.17 * Sa) continue;       // within reach of the claw tips, which lead the palm
          a.clawCd[i] = 0.42; this._wound(v, a, best, p, a.palmV[i], i); break;
        }
      }
    }
    for (const v of this.snakes.values()) if (v.dmg > 0 && v.ready && v.alive && (v === me || (this.host && v.mode === 'bot')) && this.now - v.hurtAt > AR.heal) {      // marks close slowly, oldest first
      v.hurtAt = this.now; const d = Math.max(0, v.dmg - 1); if (v.wounds.length > Math.floor(d + 1e-6)) v.setWounds(v.wounds.slice(1)); v.dmg = d;
    }
  }
  _wound(v, a, q, p, vel, hand) {
    // A rake from a snake your own size is one of the AR.claws that kill. A smaller snake's claws bite less deep
    // (half the size: a third of a mark, so about fifteen rakes), a bigger one's deeper (twice the size: two rakes).
    const w = { s: q.s, a: v.avatar.woundAngle(q, p), b: (hand ? 0.5 : -0.5) + (Math.random() - 0.5) * 0.9 }, bite = clamp(Math.pow(a.S / v.S, 1.6), 0.2, 2.5);
    v.hurtAt = this.now; v.dmg += bite;
    const marks = Math.min(AR.claws, Math.floor(v.dmg + 1e-6)); if (marks > v.wounds.length) { const d = v.dmg, list = v.wounds.slice(); while (list.length < marks) list.push({ s: clamp(w.s + (list.length - v.wounds.length) * 0.03, 0.03, S_C1), a: w.a + (list.length - v.wounds.length) * 0.5, b: w.b }); v.setWounds(list); v.dmg = d; }
    const at = v.avatar.woundWorld(w, _gc), dir = _gd.copy(vel); if (dir.lengthSq() < 0.04) dir.subVectors(at, a.avatar.chestW); dir.normalize();
    this.gore.spurt(at, dir, v.S, Math.round(6 + 12 * Math.min(1, bite)));
    this.sfx.play('hit', at, { size: v.S, key: v.id }); if (v === this.me) { this._hurt(); this.sfx.play('hurt', null, { vol: 0.9 }); }
    if (v.dmg >= AR.claws - 1e-6) this._die(v, a, true);
  }
  _hurt() { const el = $('#hurt'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
  // A bot rakes whatever head or torso comes within arm's reach in front of it.
  _botClaw(s) {
    const ai = s.ai, S = s.S, c = s.avatar.chestW; if (this.now < ai.clawAt) return;
    const f = _ga.set(0, 0, 1).applyQuaternion(s.pose.headQ); let best = null, bd = 0.9 * S;
    for (const o of this.snakes.values()) {
      if (o === s || !o.ready || !o.alive || !o.pose || o.safe > 0 || (o === this.me && !this.playing)) continue; if (c.distanceTo(o.head) > 0.9 * S + 0.75 * o.S) continue;
      for (const q of o.avatar.torso()) { const d = c.distanceTo(q.p) - q.r * o.S; if (d < bd && (q.p.x - c.x) * f.x + (q.p.z - c.z) * f.z > 0.1 * d) { bd = d; best = q.p; } }
    }
    if (best) { s.gait.claw(best); ai.clawAt = this.now + 0.75 + Math.random() * 0.7; } else ai.clawAt = this.now + 0.1;
  }
  // The local player's rake: aimed at the nearest head or torso in reach, or straight ahead.
  claw() {
    const me = this.me; if (!this.playing || !me.alive || !me.pose || this.xr) return;
    const c = me.avatar.chestW, S = me.S; let best = null, bd = 1.05 * S;
    for (const o of this.snakes.values()) { if (o === me || !o.ready || !o.alive || !o.pose) continue; if (c.distanceTo(o.head) > S + 0.75 * o.S) continue; for (const q of o.avatar.torso()) { const d = c.distanceTo(q.p) - q.r * o.S; if (d < bd) { bd = d; best = q.p; } } }
    me.gait.claw(best);
  }
  // What everyone sees when a snake dies: the flesh comes off and the skeleton drops where it stood.
  _fall(s) { if (!s.pose || !s.avatar.started) return; this.gore.burst(s.avatar, _gc.copy(s.head), s.S, s.skinKey); this.corpses.drop(s.avatar); const near = s === this.me ? null : _gd.copy(s.head); this.sfx.play('death', near, { size: s.S, key: s.id }); this.sfx.play('bones', near, { size: s.S, key: s.id }); }
  _die(s, by, clawed) {
    const n = 16, val = Math.max(1, Math.round(0.6 * s.score / n)), t = [];
    for (let i = 0; i < n; i++) { const p = i === 0 ? s.head : s.avatar.tailWorld(Math.min(s.avatar.tail.n, 1 + Math.floor(i * s.avatar.tail.n / n)), _gb); t.push(Math.round((p.x + (Math.random() - 0.5) * 0.3) * 10), Math.round((p.z + (Math.random() - 0.5) * 0.3) * 10)); }
    const rec = { i: s.id, q: s.seq, v: val, t, w: by ? by.name : '', g: clawed ? 1 : 0, c: this.now }; this.drops.push(rec);
    this._fall(s);
    for (let i = 0; i < n; i++) this.orbs.addDrop(s.id + ':' + s.seq + ':' + i, t[2 * i] / 10, t[2 * i + 1] / 10, val, this.now);
    this._say(by ? `${s.name} was ${clawed ? 'clawed apart' : 'eaten'} by ${by.name}` : `${s.name} burst`); if (by === this.me) this.sfx.play('kill', null, { vol: 0.8 });
    s.hide(); s.dead = 2.6; s.score = 0;
    if (s === this.me) { $('#dead').hidden = false; $('#deadby').textContent = by ? `${clawed ? 'Clawed apart' : 'Eaten'} by ${by.name}` : 'You burst'; }
  }
  // Bot brain: head for the richest nearby orbs, sometimes cut across a nearby snake's path,
  // swerve off bodies and anything too tall to step over, and back out when wedged.
  _think(s) {
    const ai = s.ai, h = s.head, S = s.S, now = this.now; ai.think = now + 0.14 + Math.random() * 0.08;
    const f = _ga.set(0, 0, 1).applyQuaternion(s.pose.headQ); f.y = 0; f.normalize(); const yaw = Math.atan2(f.x, f.z);
    // wedged? (hardly moved for a while) back out on a new heading; if that fails too, start over somewhere else
    if (now > (ai.checkAt || 0)) {
      const moved = ai.cx === undefined ? 9 : Math.hypot(h.x - ai.cx, h.z - ai.cz); ai.cx = h.x; ai.cz = h.z; ai.checkAt = now + 2.5;
      ai.stuck = moved < 0.5 * S ? (ai.stuck || 0) + 1 : 0;
      if (ai.stuck >= 4) { ai.stuck = 0; const sc = s.score; this._spawn(s, sc); return; }
      if (ai.stuck >= 1) { ai.backUntil = now + 1.1; ai.backTurn = Math.random() < 0.5 ? -1 : 1; ai.until = 0; }
    }
    if (now < (ai.backUntil || 0)) { ai.fwd = -1; ai.turn = ai.backTurn; ai.run = false; return; }
    // Anything smaller that comes near is prey: go for its head (head-on the smaller snake dies, and the claws are out on the way in).
    let hunt = null, hd = 7 + 3 * S;
    for (const o of this.snakes.values()) { if (o === s || !o.ready || !o.alive || !o.pose || o.safe > 0 || (o === this.me && !this.playing) || o.S > S * 0.94) continue; const d = Math.hypot(o.head.x - h.x, o.head.z - h.z); if (d < hd) { hd = d; hunt = o; } }
    if (hunt === this.me && ai.prey !== hunt) this.sfx.play('hiss', h, { size: S, key: s.id }); ai.prey = hunt;
    if (hunt) { const pf = _gb.set(0, 0, 1).applyQuaternion(hunt.pose.headQ), lead = Math.min(1.2, hd * 0.25); ai.tx = hunt.head.x + pf.x * lead; ai.tz = hunt.head.z + pf.z * lead; ai.until = now + 0.4; }
    else if (now > ai.until || Math.hypot(ai.tx - h.x, ai.tz - h.z) < 0.6 * S) {
      let prey = null; if (Math.random() < 0.3) for (const o of this.snakes.values()) if (o !== s && o.alive && o.pose && o.safe <= 0 && Math.hypot(o.head.x - h.x, o.head.z - h.z) < 9 + 2 * S) prey = o;
      let best = -1, bs = 0; this.orbs.near(h.x, h.z, 9, i => { const d = Math.hypot(this.orbs.x[i] - h.x, this.orbs.z[i] - h.z), sc = (this.orbs.val[i] + (i >= this.orbs.count ? 2 : 0)) / (d + 1.2); if (sc > bs) { bs = sc; best = i; } });
      if (prey && Math.random() < 0.5) { const pf = _gb.set(0, 0, 1).applyQuaternion(prey.pose.headQ), sd = ((h.x - prey.head.x) * pf.z - (h.z - prey.head.z) * pf.x) > 0 ? 1 : -1, d = 0.6 * (S + prey.S); ai.tx = prey.head.x + pf.z * sd * d; ai.tz = prey.head.z - pf.x * sd * d; ai.until = now + 1.2; }      // come alongside its head, into clawing range
      else if (prey) { const pf = _gb.set(0, 0, 1).applyQuaternion(prey.pose.headQ); ai.tx = prey.head.x + pf.x * 2.6 * prey.S; ai.tz = prey.head.z + pf.z * 2.6 * prey.S; ai.until = now + 1.6; }
      else if (best >= 0) { ai.tx = this.orbs.x[best]; ai.tz = this.orbs.z[best]; ai.until = now + 2.5; }
      else { const p = this.world.spawns[Math.floor(Math.random() * this.world.spawns.length)]; ai.tx = p[0]; ai.tz = p[1]; ai.until = now + 6; }
    }
    let err = Math.atan2(ai.tx - h.x, ai.tz - h.z) - yaw; err = Math.atan2(Math.sin(err), Math.cos(err));
    let avoid = 0; const look = 1.7 * S;
    for (const o of this.snakes.values()) {      // someone's body ahead: steer to the side it is not on (but not off the head and chest of its prey)
      if (o === s || !o.alive || !o.pose) continue; if (Math.hypot(o.head.x - h.x, o.head.z - h.z) > snakeLen(o.score) + look) continue;
      for (let k = o === ai.prey ? 6 : 0, nt = o.avatar.tail.n; k <= nt; k += 2) { const p = k === 0 ? o.avatar.chestW : o.avatar.tailWorld(k, _gb), dx = p.x - h.x, dz = p.z - h.z, ahead = dx * f.x + dz * f.z, side = dx * f.z - dz * f.x; if (ahead > 0 && ahead < look && Math.abs(side) < 0.4 * S + 0.2) avoid += (side > 0 ? 1 : -1) * (1 - ahead / look) * 1.4; }
    }
    // the body clears about a quarter of its size; anything taller in the way is a wall
    const blocked = (ang, d) => { for (const w of [-0.3, 0, 0.3]) { const x = h.x + Math.sin(yaw + ang) * d + Math.cos(yaw + ang) * w * S, z = h.z + Math.cos(yaw + ang) * d - Math.sin(yaw + ang) * w * S; if (Math.abs(x) > AR.half - 1 || Math.abs(z) > AR.half - 1 || this.world.topAt(x, z, 0.12 * S) - this.world.floorAt(x, z) > 0.24 * S) return true; } return false; };
    if (blocked(0, 0.9 * S) || blocked(0, 1.8 * S)) { const l = blocked(0.9, 1.5 * S), r = blocked(-0.9, 1.5 * S); ai.side = l && !r ? -1 : (r && !l ? 1 : (ai.side || (Math.random() < 0.5 ? -1 : 1))); avoid += 2.2 * ai.side; ai.until = Math.min(ai.until, now + 0.7); } else ai.side = 0;
    ai.turn = clamp(err * 2.2 + avoid, -1, 1); ai.fwd = Math.abs(err) > 1.5 && !avoid ? 0.45 : 1; ai.run = !!ai.prey && hd > 1.5 * S && Math.abs(err) < 0.6;      // it sprints to close on prey
  }
  tick(dt, render) {
    const now = this.now += dt, me = this.me, stage = this.stage; this.frame++;
    this.xr = stage.renderer.xr.isPresenting;
    for (const s of this.snakes.values()) {
      if (!s.ready) continue;
      s.safe = Math.max(0, s.safe - dt);
      if (s.mode === 'remote') { if (s.alive) s.follow(dt); continue; }
      if (!s.alive) { s.dead -= dt; if (s.dead <= 0 && (s !== me || this.playing)) { this._spawn(s, s === me ? 0 : 20 + Math.floor(Math.random() * 70)); if (s === me) $('#dead').hidden = true; } continue; }      // bots come back already grown
      if (s.mode === 'bot' || !this.playing) { if (s.pose && now > s.ai.think) this._think(s); if (s.pose && s.mode === 'bot') this._botClaw(s); }
      if (s === me && this.playing && s.gait.running && s.score > 2) s.setScore(s.score - 1.3 * dt);      // boosting burns length
      s.simulate(dt);
      this._eat(s);
      if (s.safe <= 0 && (s !== me || this.playing)) { const by = this._hit(s); if (by) this._die(s, by); }
    }
    this._claws(dt); this.orbs.update(now); this.gore.update(dt, now); this.corpses.update(dt);
    { const sf = this.sfx, cam = stage.camera, jp = !!me.gait.jump, bo = !!(me.gait.running && this.playing);      // ears: at the head, turned the way the view is
      if (me.pose) sf.ear.copy(me.head); else sf.ear.setFromMatrixPosition(cam.matrixWorld); sf.right.setFromMatrixColumn(cam.matrixWorld, 0);
      if (jp && !this.wasJump && this.playing) sf.play('jump', null, { size: me.S, vol: 0.7 }); if (bo && !this.wasBoost) sf.play('boost', null, { vol: 0.8 }); this.wasJump = jp; this.wasBoost = bo; }
    this.sendAcc += dt; if (this.sendAcc > 1 / AR.sendHz) { this.sendAcc = 0; this._send(); }
    if (me.pose && !this.xr) this._camera(dt);
    if (me.pose) { const k = stage.key; k.target.position.set(me.head.x, 0, me.head.z); k.position.set(me.head.x + 2.5, 20, me.head.z + 3.5); }      // light from overhead, like the tubes
    this.world.update(now);
    if (this.frame % 6 === 0) this._hud();
    for (const s of this.snakes.values()) if (s.ready && s !== me && s.alive && s.pose) s.avatar.root.visible = Math.hypot(s.head.x - me.head.x, s.head.z - me.head.z) < 60 + snakeLen(s.score);
    if (render) { const back = me.pose && !this.xr ? this._clip(dt) : null; stage.renderer.render(stage.scene, stage.camera); if (back) stage.camera.position.copy(back); }
  }
  // Keep the view clear: if a block stands between the head and the camera, draw this frame from in front of it.
  _clip(dt) {
    const cam = this.stage.camera, t = this.controls.target, o = _gd.subVectors(cam.position, t), L = o.length(), S = this.me.S, N = 30, r = 0.3;
    let free = 1; const f0 = Math.min(0.5, 0.7 * S / L);
    scan: for (let i = 0; i <= N; i++) {
      const f = f0 + (1 - f0) * i / N, x = t.x + o.x * f, y = t.y + o.y * f, z = t.z + o.z * f;
      for (const b of this.world.near(x, z)) if (x > b.x0 - r && x < b.x1 + r && y > b.y0 - r && y < b.y1 + r && z > b.z0 - r && z < b.z1 + r) { free = f0 + (1 - f0) * (i - 1) / N; break scan; }
    }
    free = Math.max(free, Math.min(1, 1.3 * S / L));
    this.clip = free < (this.clip ?? 1) ? free : lerp(this.clip ?? 1, free, 1 - Math.exp(-dt * 2.5));
    if (this.clip > 0.995) return null;
    _ge.copy(cam.position); cam.position.copy(t).addScaledVector(o, this.clip); cam.position.y += (1 - this.clip) * 1.1 * S; cam.lookAt(t); cam.updateMatrixWorld();
    return _ge;
  }
  // Chase camera: follows the head, swings round behind after you stop dragging, backs off as you grow.
  _camera(dt) {
    const me = this.me, cam = this.stage.camera, c = this.controls, h = me.head, S = me.S;
    if (this.refollow) { this.refollow = false; const f = _ga.set(0, 0, 1).applyQuaternion(me.pose.headQ); cam.position.set(h.x - f.x * 3.4 * S, h.y + 1.5 * S, h.z - f.z * 3.4 * S); c.target.set(h.x, h.y * 0.7, h.z); this.camS = S; this.last.set(h.x, h.y, h.z); this.eyeY = h.y; }
    const y0 = this.eyeY; this.eyeY = lerp(this.eyeY, h.y, 1 - Math.exp(-dt * 3));
    _gc.set(h.x - this.last.x, this.eyeY - y0, h.z - this.last.z); this.last.copy(h); cam.position.add(_gc); c.target.add(_gc);
    if (Math.abs(S - this.camS) > 1e-4) { cam.position.sub(c.target).multiplyScalar(S / this.camS).add(c.target); this.camS = S; }
    this.orbitIdle = this.orbiting ? 0 : (this.orbitIdle || 0) + dt;
    if (this.orbitIdle > 0.8 && this.playing) {
      const f = _ga.set(0, 0, 1).applyQuaternion(me.pose.headQ), want = Math.atan2(-f.x, -f.z), off = _gb.subVectors(cam.position, c.target), have = Math.atan2(off.x, off.z);
      let d = want - have; d = Math.atan2(Math.sin(d), Math.cos(d)); off.applyAxisAngle(_up, d * (1 - Math.exp(-dt * 1.6))); cam.position.copy(c.target).add(off);
    }
    c.update();
  }
  _pulse() { const el = $('#len'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  _hud() {
    const me = this.me, list = [...this.snakes.values()].filter(s => s.ready && s.alive && (s !== me || this.playing)).sort((a, b) => b.score - a.score);
    $('#len').textContent = snakeLen(me.score).toFixed(1) + ' m'; $('#orbs').textContent = Math.round(me.score) + ' orbs';
    const hp = $('#hp'), n = this.playing ? me.wounds.length : 0; if (hp.dataset.n !== String(n)) { hp.dataset.n = n; [...hp.children].forEach((el, i) => el.classList.toggle('hit', i < n)); hp.setAttribute('aria-label', `${n} of ${AR.claws} claw marks taken`); }
    const ol = $('#board'), rows = list.slice(0, 8).map((s, i) => { const li = document.createElement('li'); if (s === me) li.className = 'me'; const a = document.createElement('span'); a.textContent = (i + 1) + '. ' + s.name; const b = document.createElement('span'); b.textContent = snakeLen(s.score).toFixed(1) + ' m'; li.append(a, b); return li; });
    ol.replaceChildren(...rows);
    if (this.feed.length && this.now - this.feed[0].t > 6) { this.feed.shift(); $('#feed').firstChild && $('#feed').firstChild.remove(); }
    // minimap
    const cv = $('#map'), g = cv.getContext('2d'), W = cv.width, k = W / (2 * AR.half), X = x => (x + AR.half) * k, Z = z => (AR.half - z) * k;
    if (!this.mapBg) { const bg = this.mapBg = document.createElement('canvas'); bg.width = bg.height = W; const b = bg.getContext('2d'); b.fillStyle = '#1b1e16'; b.fillRect(0, 0, W, W); b.fillStyle = '#8a7f45'; for (const q of this.world.boxes) if (q.x1 - q.x0 < 40 && q.z1 - q.z0 < 40 && q.y1 > 1.5) b.fillRect(X(q.x0), Z(q.z1), Math.max(1.6, (q.x1 - q.x0) * k), Math.max(1.6, (q.z1 - q.z0) * k)); }
    g.drawImage(this.mapBg, 0, 0);
    for (const s of list) { g.fillStyle = s === me ? '#e2a23b' : (s.mode === 'bot' || s.id[0] === 'b' ? '#9aa089' : '#6fe3ff'); g.beginPath(); g.arc(X(s.head.x), Z(s.head.z), s === me ? 4 : 2 + s.S, 0, 7); g.fill(); }
  }
  _ui() {
    const me = this.me, nameIn = $('#name'); nameIn.value = this.name;
    const skins = $('#skins');
    for (const key of SKIN_ORDER) { const b = document.createElement('button'); b.type = 'button'; b.className = 'sw'; b.title = SKINS[key].label; b.setAttribute('aria-label', SKINS[key].label); b.setAttribute('aria-pressed', key === this.skin); b.dataset.skin = key; b.style.background = `linear-gradient(135deg, ${SKINS[key].swatch[0]} 0 45%, ${SKINS[key].swatch[1]} 45% 72%, ${SKINS[key].swatch[2]} 72%)`; skins.append(b); }
    let busy = false;
    skins.addEventListener('click', async e => { const b = e.target.closest('.sw'); if (!b || busy || b.dataset.skin === me.skinKey) return; busy = true; skins.querySelectorAll('.sw').forEach(x => x.setAttribute('aria-pressed', x === b)); me.skinKey = this.skin = b.dataset.skin; this._save('skin', this.skin); await me.avatar.setSkin(this.skin); busy = false; });
    const wake = () => this.sfx.unlock(); for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, wake, { passive: true });
    document.addEventListener('click', e => { if (e.target.closest('button')) this.sfx.play('ui', null, { vol: 0.6 }); });
    const snd = $('#snd'); snd.addEventListener('click', () => { const on = snd.getAttribute('aria-pressed') !== 'true'; snd.setAttribute('aria-pressed', on); snd.textContent = on ? 'Sound on' : 'Sound off'; this.sfx.unlock(); this.sfx.setOn(on); });
    const play = () => { this.sfx.unlock(); me.name = this.name = cleanName(nameIn.value); this._save('name', this.name); this.playing = true; $('#start').hidden = true; me.gait.ai = null; me.safe = 3; this.refollow = true; this.orbitIdle = 9; };
    $('#play').addEventListener('click', play); nameIn.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') play(); });
    const hold = (el, fn) => { const off = () => fn(false); el.addEventListener('pointerdown', e => { e.preventDefault(); fn(true); }); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, off); };
    hold($('#boost'), on => { me.gait.boost = on; }); $('#jumpb').addEventListener('click', () => { me.gait.wantJump = true; });
    // claw: E, a quick click or tap on the arena, or the touch button
    $('#clawb').addEventListener('pointerdown', e => { e.preventDefault(); this.claw(); });
    addEventListener('keydown', e => { if (e.code === 'KeyE' && !e.repeat && e.target.tagName !== 'INPUT') this.claw(); });
    const cvs = this.stage.renderer.domElement; let tap = null;
    cvs.addEventListener('pointerdown', e => { tap = { x: e.clientX, y: e.clientY, t: performance.now() }; }, true);
    addEventListener('pointerup', e => { if (tap && performance.now() - tap.t < 260 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 7) this.claw(); tap = null; });
    const stick = $('#stick'), nub = $('#nub'); let sid = null;
    const mv = e => { const r = stick.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2), l = Math.max(1, Math.hypot(x, y)); me.gait.stick.x = x / l; me.gait.stick.y = y / l; nub.style.transform = `translate(${x / l * 26}px, ${y / l * 26}px)`; };
    stick.addEventListener('pointerdown', e => { sid = e.pointerId; stick.setPointerCapture(sid); mv(e); }); stick.addEventListener('pointermove', e => { if (e.pointerId === sid) mv(e); });
    const end = () => { sid = null; me.gait.stick.x = me.gait.stick.y = 0; nub.style.transform = ''; }; stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
    // VR
    const vr = $('#vr'), toast = t => { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(this._tt); this._tt = setTimeout(() => el.classList.remove('on'), 6000); };
    let ok = false, session = null; if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then(v => { ok = v; }).catch(() => {});
    const firstPerson = on => { for (const o of [me.avatar.mesh.mouth, me.avatar.mesh.tongue, ...me.avatar.eyes]) o.layers.set(on ? 3 : 0); me.avatar.woundU.uHide.value = on ? 1 : 0; };      // (others still see the head: they draw their own copy of this snake)
    vr.addEventListener('click', async () => {
      if (session) { session.end(); return; }
      if (!ok) { toast('VR needs a headset browser. Open the serpent-arena.html file on a Quest and press Enter VR there.'); return; }
      try {
        session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
        const st = this.stage; st.renderer.xr.setReferenceSpaceType('local-floor'); await st.renderer.xr.setSession(session);
        st.rig.add(st.camera); this.xr = true; play(); firstPerson(true); this.controls.enabled = false; vr.textContent = 'Exit VR'; me.spawn(me.head.x, me.head.z, 0, me.score);
        session.addEventListener('end', () => { session = null; this.xr = false; st.scene.add(st.camera); firstPerson(false); this.controls.enabled = true; vr.textContent = 'Enter VR'; st.resize(); me.spawn(me.head.x, me.head.z, 0, me.score); this.refollow = true; });
      } catch (e) { session = null; toast('Could not start VR: ' + (e && e.message ? e.message : 'unavailable')); }
    });
  }
}
new Game().start().catch(e => { console.error(e); const m = document.querySelector('#loadmsg'); if (m) m.textContent = 'Could not start: ' + e.message; });
