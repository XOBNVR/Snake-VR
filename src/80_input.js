// ---------------------------------------------------------------------------
// Locomotion. A port of the open-source Gorilla Tag locomotion (GorillaLocomotion
// Player.cs, MIT, Another-Axiom) onto this room's sphere-vs-box collisions.
// Headset and desktop share it: both fill a "tracked input" (head pose and two
// palms, in rig space) and PlayerRig.step moves the rig from that:
//   - a palm that runs into a surface sticks; the body moves by the opposite of
//     the hand's motion (two hands: the average),
//   - the body keeps 1.1x its 8-frame average velocity when the hands let go,
//   - otherwise gravity, with a head sphere and a body capsule under it.
// The visible hand is the collision-resolved "follower", never the raw controller.
// ---------------------------------------------------------------------------
const GT = { handR: 0.05, headR: 0.15, bodyR: 0.15, bodyTop: 0.14, bodyBottom: 0.34, bodyBack: 0.06, history: 8, jumpMult: 1.1, maxJump: 6.5, velLimit: 0.4, maxArm: 1.5, unstick: 1.0, slipOne: 0.001, slipTwo: 0.03, friction: 0.6 };
const PALM_TO_WRIST = 0.06, PALM_SINK = 0.028;     // the hand mesh rests on the surface the follower sphere touches
const _qFlip = new Q4().setFromAxisAngle(new V3(0, 1, 0), Math.PI), _xp = new V3(1, 0, 0), _xn = new V3(-1, 0, 0);

function makeTracked() {
  return { head: { pos: new V3(), quat: new Q4() }, hands: [0, 1].map(() => ({ tracked: false, free: false, palm: new V3(), fing: new V3(0, 0, -1), back: new V3(0, 1, 0), quat: new Q4(), curl: [0, 0, 0], grab: false, hiss: false, sx: 0, sy: 0 })) };
}
// Finger direction + back-of-hand direction -> hand orientation (index 0 is the left hand).
const handQuat = (h, side) => quatFromFrames(h.quat, side === 0 ? _xp : _xn, _up, h.fing, h.back);

class PlayerRig {
  constructor(stage, avatar, world, rig) {
    Object.assign(this, { stage, avatar, world }); this.rig = rig || stage.rig; this.size = 1;      // size: the play space (and so the player) scaled up
    this.vel = new V3(); this.avg = new V3(); this.hist = Array.from({ length: GT.history }, () => new V3()); this.hi = 0; this.lastPos = new V3();
    this.grounded = false; this.snapLatch = false; this.pins = [null, null];
    this.loco = [0, 1].map(() => ({ init: false, was: false, colliding: false, last: new V3(), first: new V3() }));
    this.pose = { eye: new V3(), headQ: new Q4(), jaw: 0, hands: [0, 1].map(() => ({ pos: new V3(), quat: new Q4(), curl: [0, 0, 0] })) };
    this.t = Array.from({ length: 10 }, () => new V3()); this.q = new Q4();
  }
  place(x, y, z, yaw) {
    const rig = this.rig; rig.position.set(x, y, z); rig.rotation.set(0, yaw, 0); rig.updateMatrixWorld(true);
    this.vel.set(0, 0, 0); this.avg.set(0, 0, 0); for (const h of this.hist) h.set(0, 0, 0); this.lastPos.copy(rig.position);
    for (const l of this.loco) { l.init = false; l.was = false; l.colliding = false; }
    this.avatar.started = false; if (this.avatar.tail) this.avatar.tail.pins.length = 0; this.pins = [null, null];
  }
  setSize(S) { this.size = S; this.rig.scale.setScalar(S); this.avatar.size = S; }
  toWorld(local, out) { return out.copy(local).multiplyScalar(this.size).applyQuaternion(this.rig.quaternion).add(this.rig.position); }
  toLocal(world, out) { return out.copy(world).sub(this.rig.position).applyQuaternion(this.q.copy(this.rig.quaternion).invert()).multiplyScalar(1 / this.size); }
  get touching() { return this.loco[0].colliding || this.loco[1].colliding; }
  // Turn the play space about the head (snap turn).
  turn(T, angle) {
    const rig = this.rig, head = this.toWorld(T.head.pos, this.t[0]);
    rig.position.sub(head).applyAxisAngle(_up, angle).add(head); rig.rotation.y += angle; rig.updateMatrixWorld(true);
    if (this.avatar.snapTurn) this.avatar.snapTurn(angle, head);
    // (the body keeps flying the way it was going: only the memory of hand speed, which is kept in play-space terms, turns)
    this.avg.applyAxisAngle(_up, angle); for (const h of this.hist) h.applyAxisAngle(_up, angle);
    this.lastPos.copy(rig.position); for (const l of this.loco) { l.init = false; l.was = false; }
  }
  // World palm position, kept within arm's length of the head.
  _palm(T, s, out) {
    const head = this.toWorld(T.head.pos, this.t[8]); this.toWorld(T.hands[s].palm, out);
    const d = out.distanceTo(head), mx = GT.maxArm * this.size; if (d > mx) out.sub(head).multiplyScalar(mx / d).add(head);
    return out;
  }
  // Sweep a sphere from `start` along `move`. On contact it stops on the surface (slipping a
  // fraction of what is left of the move along it) and `out` is where its centre ends up.
  _cast(start, r, move, slip, out) {
    const len = move.length(); out.copy(start);
    if (len < 1e-9) return false;
    const n = Math.min(40, Math.max(1, Math.ceil(len / (r * 0.4))));
    for (let i = 1; i <= n; i++) {
      out.copy(start).addScaledVector(move, i / n);
      if (!this.world.collideV(out, r)) continue;
      const nx = _hitN.x, ny = _hitN.y, nz = _hitN.z, rx = start.x + move.x - out.x, ry = start.y + move.y - out.y, rz = start.z + move.z - out.z, d = rx * nx + ry * ny + rz * nz;
      out.x += (rx - nx * d) * slip; out.y += (ry - ny * d) * slip; out.z += (rz - nz * d) * slip;
      this.world.collideV(out, r);
      return true;
    }
    return false;
  }
  // Head sphere + body capsule (two spheres, yaw only) pushed out of the room's solids.
  _body(T, dt, physics) {
    const rig = this.rig, S = this.size, head = this.toWorld(T.head.pos, this.t[5]), c = this.t[6], p = this.t[7];
    const f = this.t[9].set(0, 0, -1).applyQuaternion(T.head.quat).applyQuaternion(rig.quaternion); f.y = 0;
    if (f.lengthSq() < 1e-4) f.set(0, 0, 0); else f.normalize();
    let grounded = false;
    for (let i = 0; i < 3; i++) {
      c.copy(head); if (i) { c.y -= (i === 1 ? GT.bodyTop : GT.bodyBottom) * S; c.addScaledVector(f, -GT.bodyBack * S); }
      p.copy(c);
      if (!this.world.collideV(p, (i ? GT.bodyR : GT.headR) * S)) continue;
      p.sub(c); rig.position.add(p); head.add(p);
      const vn = this.vel.dot(_hitN); if (vn < 0) this.vel.addScaledVector(_hitN, -vn);
      if (_hitN.y > 0.5) grounded = true;
    }
    if (physics) {
      if (grounded) { const sp = Math.hypot(this.vel.x, this.vel.z), dec = GT.friction * 9.81 * dt, k = sp > dec ? (sp - dec) / sp : 0; this.vel.x *= k; this.vel.z *= k; }
      this.grounded = grounded;
    }
  }
  step(dt, T, opt = {}) {
    const rig = this.rig, av = this.avatar, L = this.loco, [a, b, c, d, mv] = this.t, S = this.size, HR = GT.handR * S;
    dt = Math.max(dt, 1e-4);
    if (opt.sticks) {         // headset: right stick snap-turns, left stick slithers
      const sx = T.hands[1].tracked ? T.hands[1].sx : 0;
      if (Math.abs(sx) > 0.7 && !this.snapLatch) { this.snapLatch = true; this.turn(T, -Math.sign(sx) * Math.PI / 4); } else if (Math.abs(sx) < 0.3) this.snapLatch = false;
    }
    // free flight, then keep head and body out of the geometry
    this.vel.y -= 9.81 * av.prm.gravity * dt; rig.position.addScaledVector(this.vel, dt);
    const st = opt.sticks && T.hands[0].tracked ? T.hands[0] : null;
    if (st && !this.touching && (Math.abs(st.sx) > 0.15 || Math.abs(st.sy) > 0.15)) {
      const f = a.set(0, 0, -1).applyQuaternion(T.head.quat).applyQuaternion(rig.quaternion); f.y = 0; f.normalize(); b.set(-f.z, 0, f.x);
      rig.position.addScaledVector(f, -st.sy * 1.6 * S * dt).addScaledVector(b, st.sx * 1.6 * S * dt);
    }
    this._body(T, dt, true);
    // first pass: does each hand run into something on its way from where it was?
    for (let s = 0; s < 2; s++) {
      const l = L[s]; l.first.set(0, 0, 0); l.colliding = false;
      if (!T.hands[s].tracked) { l.init = false; l.was = false; continue; }
      const cur = this._palm(T, s, a);
      if (T.hands[s].free) { l.last.copy(cur); l.init = true; l.was = false; continue; }      // a hand being posed by the mouse never pushes
      if (!l.init) { l.last.copy(cur); l.init = true; l.was = false; }
      const move = b.subVectors(cur, l.last); move.y -= 2 * 9.8 * dt * dt * S;     // the small drop keeps a resting hand in contact (it grows with the player: a big snake's palms
      // move further each frame, and with the drop left at its small-snake size they lost and found the ground every other frame, so the whole body shook)
      if (this._cast(l.last, HR, move, GT.slipOne, c)) { l.first.copy(l.was ? l.last : c).sub(cur); this.vel.set(0, 0, 0); l.colliding = true; }
    }
    // the body goes where the stuck hands push it (both engaged: the average)
    const both = (L[0].colliding || L[0].was) && (L[1].colliding || L[1].was);
    mv.copy(L[0].first).add(L[1].first); if (both) mv.multiplyScalar(0.5);
    if (mv.lengthSq() > 0) {
      rig.position.add(mv); d.copy(rig.position); this._body(T, dt, false);
      // The body is against something and cannot go where the hands push it: the palms give by as much as it was turned
      // back. (Left stuck, they hauled it into the wall again every frame and it was thrown out again: a wedged snake shook.)
      // (sideways only: being lifted over a step must not pull the palms off the ground)
      d.sub(rig.position).negate(); d.y = 0; if (d.lengthSq() > 1e-10) for (const l of L) if (l.colliding || l.was) l.last.add(d);
    }
    // second pass: where each hand really ends up. This is the visible hand and next frame's anchor.
    for (let s = 0; s < 2; s++) {
      const l = L[s]; if (!T.hands[s].tracked) continue;
      const cur = this._palm(T, s, a), move = b.subVectors(cur, l.last);
      if (T.hands[s].free) { l.last.copy(cur); continue; }
      if (this._cast(l.last, HR, move, both ? GT.slipTwo : GT.slipOne, c)) { l.last.copy(c); l.colliding = true; } else l.last.copy(cur);
    }
    // 8-frame running average of the body's real velocity; while a hand holds on, that is the launch velocity
    this.hi = (this.hi + 1) % GT.history;
    const v = d.subVectors(rig.position, this.lastPos).multiplyScalar(1 / dt), old = this.hist[this.hi];
    this.avg.x += (v.x - old.x) / GT.history; this.avg.y += (v.y - old.y) / GT.history; this.avg.z += (v.z - old.z) / GT.history; old.copy(v); this.lastPos.copy(rig.position);
    if (this.touching) { const sp = this.avg.length(); if (sp > GT.velLimit * Math.sqrt(S)) this.vel.copy(this.avg).multiplyScalar(Math.min(sp * GT.jumpMult, GT.maxJump * Math.sqrt(S)) / sp); }
    for (let s = 0; s < 2; s++) {       // a follower left far behind the real hand lets go
      const l = L[s]; if (l.colliding && this._palm(T, s, a).distanceTo(l.last) > GT.unstick * S) { l.last.copy(a); l.colliding = false; }
      l.was = l.colliding;
    }
    rig.updateMatrixWorld(true);
    // ---- avatar inputs ----
    const P = this.pose, rq = rig.quaternion; let hiss = 0;
    this.toWorld(T.head.pos, P.eye); P.headQ.copy(rq).multiply(T.head.quat).multiply(_qFlip);
    const qy = this.q.setFromAxisAngle(_up, av.chestYaw);
    for (let s = 0; s < 2; s++) {
      const h = P.hands[s], o = T.hands[s], sg = s === 0 ? 1 : -1;
      if (o.tracked) {
        h.quat.copy(rq).multiply(o.quat);
        h.pos.copy(L[s].last).addScaledVector(a.copy(o.fing).applyQuaternion(rq), -PALM_TO_WRIST * S).addScaledVector(b.copy(o.back).applyQuaternion(rq), -PALM_SINK * S);
        for (let k = 0; k < 3; k++) h.curl[k] = o.curl[k];
        if (o.hiss) hiss = 1;
        this._grab(s, o.grab);
      } else {     // no controller yet: let the arm hang relaxed
        h.pos.set(sg * 0.25, -0.3, 0.2).multiplyScalar(S).applyQuaternion(qy).add(av.chestW);
        quatFromFrames(h.quat, s === 0 ? _xp : _xn, _up, a.set(-sg * 0.2, -0.6, 0.75).applyQuaternion(qy), b.set(sg * 0.4, 0.7, 0.5).applyQuaternion(qy));
        h.curl[0] = h.curl[1] = h.curl[2] = 0.15;
      }
    }
    P.jaw = Math.max(hiss, opt.jaw || 0);
    return P;
  }
  // Squeeze the grip near the tail to pick it up; let go to drop it.
  _grab(s, on) {
    const av = this.avatar, tail = av.tail, arm = { palm: av.arms[s].palmW }, S = this.size; if (!av.arms[s].palm) return;
    if (on && !this.pins[s]) {
      let best = -1, bd = 0.14 * S;
      for (let k = 3; k <= tail.n; k++) { const dd = av.tailWorld(k, this.t[2]).distanceTo(arm.palm); if (dd < bd) { bd = dd; best = k; } }
      if (best > 0) { this.pins[s] = { k: best, x: 0, y: 0, z: 0 }; tail.pins.push(this.pins[s]); }
    } else if (!on && this.pins[s]) { const i = tail.pins.indexOf(this.pins[s]); if (i >= 0) tail.pins.splice(i, 1); this.pins[s] = null; }
    if (this.pins[s]) { this.pins[s].x = arm.palm.x; this.pins[s].y = arm.palm.y - 0.03 * S; this.pins[s].z = arm.palm.z; }
  }
}

// ---------------------------------------------------------------------------
// Headset input: head from the XR camera, palms from controllers or tracked hands,
// fingers from A / trigger / grip.
// ---------------------------------------------------------------------------
class XRSource {
  constructor(stage) {
    this.stage = stage; this.src = [null, null]; this.grip = []; this.handObj = []; this.handAngle = 30 * Math.PI / 180;
    this.a = new V3(); this.b = new V3();
    const xr = stage.renderer.xr;
    for (let i = 0; i < 2; i++) {
      const c = xr.getController(i); this.grip[i] = xr.getControllerGrip(i); this.handObj[i] = xr.getHand(i);
      c.addEventListener('connected', e => { this.src[i] = e.data; }); c.addEventListener('disconnected', () => { this.src[i] = null; });
      stage.rig.add(c, this.grip[i], this.handObj[i]);
    }
  }
  read(T) {
    const { camera, renderer } = this.stage;
    renderer.xr.updateCamera(camera);
    T.head.pos.copy(camera.position); T.head.quat.copy(camera.quaternion);
    T.hands[0].tracked = T.hands[1].tracked = false;
    for (let i = 0; i < 2; i++) this._hand(i, T);
  }
  _hand(i, T) {
    const src = this.src[i]; if (!src) return;
    const side = src.handedness === 'left' ? 0 : (src.handedness === 'right' ? 1 : i), o = T.hands[side], sg = side === 0 ? 1 : -1, J = this.handObj[i].joints, a = this.a, b = this.b;
    if (src.hand && J && J['wrist'] && J['wrist'].visible !== false && J['index-finger-tip']) {
      const w = J['wrist'];       // joint space: -Z along the hand toward the fingers, +Y out of the back of the hand
      o.fing.set(0, 0, -1).applyQuaternion(w.quaternion); o.back.set(0, 1, 0).applyQuaternion(w.quaternion);
      o.palm.copy(w.position).addScaledVector(o.fing, PALM_TO_WRIST);
      const ang = (p, q, r, s) => (J[p] && J[q] && J[r] && J[s]) ? a.subVectors(J[q].position, J[p].position).angleTo(b.subVectors(J[s].position, J[r].position)) : 0;
      o.curl[0] = sat(ang('thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip') / 1.2);
      o.curl[1] = sat(ang('index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-tip') / 2.6);
      o.curl[2] = sat(ang('middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-tip') / 2.6);
      o.grab = o.curl[2] > 0.75; o.hiss = false; o.sx = o.sy = 0;
    } else {
      const g = this.grip[i]; if (g.visible === false) return;
      // grip space: -Z up the handle toward the thumb, +Y toward the arm, +X out of the back of the right hand (-X: left)
      const ca = Math.cos(this.handAngle), sa = Math.sin(this.handAngle);
      a.set(0, 1, 0).applyQuaternion(g.quaternion); b.set(0, 0, 1).applyQuaternion(g.quaternion);
      o.fing.copy(a).multiplyScalar(-ca).addScaledVector(b, -sa);
      o.back.set(-sg, 0, 0).applyQuaternion(g.quaternion);
      o.palm.copy(g.position);
      const gp = src.gamepad, bv = n => (gp && gp.buttons[n]) ? gp.buttons[n].value || (gp.buttons[n].pressed ? 1 : 0) : 0;
      o.curl[0] = bv(4); o.curl[1] = bv(0); o.curl[2] = bv(1);               // A/X = thumb, trigger = index, grip = middle
      o.grab = bv(1) > 0.6; o.hiss = bv(5) > 0.5;
      o.sx = gp && gp.axes.length > 3 ? gp.axes[2] : 0; o.sy = gp && gp.axes.length > 3 ? gp.axes[3] : 0;
    }
    handQuat(o, side); o.tracked = true;
  }
}

// ---------------------------------------------------------------------------
// Desktop input: a virtual player. It holds a pretend headset and two pretend
// controllers and moves them the way a person would to get around in Gorilla Tag:
// propped on both palms when still, alternating reach-plant-pull strokes to walk,
// a two-handed shove to jump. Nothing here moves the body directly; the body only
// moves because PlayerRig sees the hands push on the floor.
// ---------------------------------------------------------------------------
const VP = { H: 1.3, lat: 0.26, walk: 1.1, run: 2.0, lift: 0.11, turn: 1.9, reach: 0.78, claw: 0.36,
  gait: { walk: { f: 0.26, b: 0.22, swing: 0.3, hold: 0.07 }, run: { f: 0.32, b: 0.02, swing: 0.18, hold: 0.04 } } };     // reach ahead, pull back to, swing time, overlap
const ROAM_PTS = [[0, 0.3], [1.2, -0.9], [2.0, -1.9], [3.3, -1.9], [4.0, -0.6], [3.3, 0.7], [2.2, 2.0], [0.6, 2.4], [-0.8, 1.9], [-1.0, 0.3], [-0.9, -1.2], [-1.7, -2.5], [-2.8, -1.5], [-2.8, 0.0], [-1.4, 0.6]];
class VirtualPlayer {
  constructor(stage, avatar, world, controls, player, opts = {}) {
    Object.assign(this, { stage, avatar, world, controls, player });
    this.ai = null; this.speedScale = 1;      // ai: {fwd, turn, run} drives the gait instead of the keyboard (bots)
    this.psi = 0; this.drop = 0.66; this.t = 0; this.keys = new Set(); this.stick = { x: 0, y: 0 }; this.roam = false; this.roamU = 0;
    this.curlKeys = [0, 0, 0]; this.hiss = 0; this.mic = 0; this.wantJump = false; this.jump = null; this.speed = 0; this.gait = VP.gait.walk;
    this.hands = [-1, 1].map((sg, i) => ({ i, sg, state: 'planted', p: new V3(), from: new V3(), to: new V3(), c1: new V3(), c2: new V3(), c3: new V3(), lift: VP.lift, u: 0, since: 1, urge: 0 }));
    this.clawBits = 0; this.clawN = 0; this.clawWant = null;      // clawBits: which hands are mid-rake right now (bit 0 left, bit 1 right)
    this.F = new V3(); this.R = new V3(); this.a = new V3(); this.b = new V3(); this.c = new V3(); this.eu = new THREE.Euler();
    this.path = new THREE.CatmullRomCurve3(ROAM_PTS.map(p => new V3(p[0], 0, p[1])), true, 'centripetal');
    this.drag = null;
    if (opts.input !== false) {
      const el = stage.renderer.domElement;
      el.addEventListener('pointerdown', e => this._down(e), true);
      addEventListener('pointermove', e => this._move(e));
      addEventListener('pointerup', () => this._up()); addEventListener('pointercancel', () => this._up());
      addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return; this.keys.add(e.code); if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.wantJump = true; } });
      addEventListener('keyup', e => this.keys.delete(e.code));
      addEventListener('blur', () => this.keys.clear());
    }
    this.reset();
  }
  _axes() { this.F.set(-Math.sin(this.psi), 0, -Math.cos(this.psi)); this.R.set(Math.cos(this.psi), 0, -Math.sin(this.psi)); }
  // body frame (sideways, up from the eyes, forward) <-> rig space
  _toLocal(lat, y, fwd, out) { return out.set(this.R.x * lat + this.F.x * fwd, VP.H + y, this.R.z * lat + this.F.z * fwd); }
  reset() {
    this.psi = 0; this.drop = 0.66; this.jump = null; this.wantJump = false; this.roamU = 0; this._axes();
    for (const h of this.hands) { h.state = 'planted'; h.since = 1; this._toLocal(h.sg * VP.lat, -this.drop, 0, h.p); }
    this.spawn(0, 0, 0);
  }
  // Stand at (x, z) facing `heading` (0 looks down +Z), palms resting on whatever is underneath.
  spawn(x, z, heading) {
    const S = this.player.size; this.psi = heading; this.jump = null; this._axes();
    for (const h of this.hands) { h.state = 'planted'; h.since = 1; this._toLocal(h.sg * VP.lat, -this.drop, 0, h.p); }
    this.player.place(x, this.world.topAt(x, z, 0.3 * S) + S * (GT.handR - (VP.H - this.drop)), z, Math.PI);
  }
  get facing() { return this.psi; }       // the rig is turned half round, so world facing = psi (0 looks down +Z)
  // Rake with a claw: the hand winds up beside the head, then swipes through `target` (a world point) or
  // straight ahead. It needs the other palm on the ground to hold the body, so the ask waits a moment for that.
  claw(target) { this.clawWant = { target: target ? target.clone() : null, t: 0.3 }; }
  _claw() {
    const w = this.clawWant, pl = this.player, L = pl.loco; if (this.jump || this.drag) { this.clawWant = null; return; }
    const ok = this.hands.filter(h => (h.state === 'planted' || h.state === 'swing') && this.hands[1 - h.i].state === 'planted' && L[1 - h.i].was);
    if (!ok.length) return;
    let h = ok[this.clawN % ok.length];
    if (w.target && ok.length > 1) { pl.toLocal(w.target, this.a); const lat = this.a.x * this.R.x + this.a.z * this.R.z; if (Math.abs(lat) > 0.07) h = this.hands[lat > 0 ? 1 : 0]; }
    this.clawN++; this.clawWant = null; h.state = 'claw'; h.u = 0; h.from.copy(h.p);
    const sh = this.b.set(0, VP.H - 0.24, 0), fit = (p, r) => { p.sub(sh); const l = p.length(); if (l > r) p.multiplyScalar(r / l); return p.add(sh); };
    this._toLocal(h.sg * 0.36, 0.0, 0.14, h.c1);
    if (w.target) pl.toLocal(w.target, h.c2); else this._toLocal(h.sg * 0.03, -0.3, 0.6, h.c2);
    fit(h.c2, 0.74);
    h.c3.subVectors(h.c2, h.c1).multiplyScalar(0.5).add(h.c2).addScaledVector(this.R, -h.sg * 0.14); h.c3.y -= 0.1; fit(h.c3, 0.8);
  }
  _handles() {
    const out = [], av = this.avatar;
    av.arms.forEach((arm, i) => { if (arm.palm) out.push({ kind: 'hand', i, p: arm.palmW.clone() }); });
    for (let k = 4; k <= av.tail.n; k++) out.push({ kind: 'tail', k, p: av.tailWorld(k, new V3()) });
    return out;
  }
  _ray(e) { const r = this.stage.renderer.domElement.getBoundingClientRect(); _ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); _rc.setFromCamera(_ndc, this.stage.camera); return r; }
  _down(e) {
    if (this.stage.renderer.xr.isPresenting || e.button > 0 || !this.avatar.started) return;
    const r = this._ray(e), cam = this.stage.camera; let best = null, bd = 34;
    for (const h of this._handles()) {
      const s = this.a.copy(h.p).project(cam); if (s.z > 1) continue;
      const d = Math.hypot((s.x * 0.5 + 0.5) * r.width - (e.clientX - r.left), (-s.y * 0.5 + 0.5) * r.height - (e.clientY - r.top));
      if (d < bd) { bd = d; best = h; }
    }
    if (!best) return;
    e.stopPropagation(); e.preventDefault(); this.controls.enabled = false;
    cam.getWorldDirection(this.a); this.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.a, best.p); this.drag = best;
    if (best.kind === 'tail') { best.pin = { k: best.k, x: best.p.x, y: best.p.y, z: best.p.z }; this.avatar.tail.pins.push(best.pin); }
    else { this.hands[best.i].state = 'held'; this.jump = null; }
    this.stage.renderer.domElement.style.cursor = 'grabbing';
  }
  _move(e) {
    if (!this.drag) return;
    this._ray(e); if (!_rc.ray.intersectPlane(this.plane, this.a)) return;
    if (this.drag.kind === 'tail') { const p = this.drag.pin; p.x = this.a.x; p.y = Math.max(0.02, this.a.y); p.z = this.a.z; }
    else { this.world.collideV(this.a, GT.handR * this.player.size); this.player.toLocal(this.a, this.hands[this.drag.i].p); }      // rests on surfaces, never inside them
  }
  _up() {
    if (!this.drag) return;
    if (this.drag.kind === 'tail') { const pins = this.avatar.tail.pins, i = pins.indexOf(this.drag.pin); if (i >= 0) pins.splice(i, 1); }
    else this._swing(this.hands[this.drag.i], 0);
    this.drag = null; this.controls.enabled = true; this.stage.renderer.domElement.style.cursor = '';
  }
  update(dt, T) {
    this.t += dt; const k = this.keys, t = this.t, pl = this.player, L = pl.loco, a = this.a, b = this.b, c = this.c;
    let fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - this.stick.y;
    let turn = (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - this.stick.x;
    if (this.ai) { fwd = this.ai.fwd; turn = this.ai.turn; }
    fwd = clamp(fwd, -1, 1); turn = clamp(turn, -1, 1);
    if (k.has('KeyR')) this.drop = Math.min(0.74, this.drop + dt * 0.45);
    if (k.has('KeyF')) this.drop = Math.max(0.46, this.drop - dt * 0.45);
    if (this.roam && !fwd && !turn) {         // steer along the loop, walking with the hands like everything else
      const eye = pl.pose.eye; let tgt = this.path.getPointAt(this.roamU, a);
      for (let i = 0; i < 40 && Math.hypot(tgt.x - eye.x, tgt.z - eye.z) < 0.9; i++) { this.roamU = (this.roamU + 0.004) % 1; tgt = this.path.getPointAt(this.roamU, a); }
      let err = Math.atan2(tgt.x - eye.x, tgt.z - eye.z) - this.psi; err = Math.atan2(Math.sin(err), Math.cos(err));
      turn = clamp(err * 2.2, -1, 1); fwd = Math.cos(err) > 0.35 ? 1 : 0.35;
    }
    this.psi += turn * VP.turn * dt; this._axes();
    const F = this.F, moving = Math.abs(fwd) > 0.05, sgn = fwd < 0 ? -1 : 1, run = this.ai ? !!this.ai.run : (k.has('ShiftLeft') || k.has('ShiftRight') || !!this.boost), v = Math.abs(fwd) * (run ? VP.run : VP.walk) * this.speedScale, G = this.gait = run ? VP.gait.run : VP.gait.walk;
    this.running = run && moving;
    if (this.wantJump) { this.wantJump = false; if (!this.jump && !this.drag && pl.touching && !this.hands.some(h => h.state === 'claw')) this.jump = { t: 0, sgn, moving }; }
    if (this.clawWant) { this.clawWant.t -= dt; if (this.clawWant.t < 0) this.clawWant = null; else this._claw(); }
    this.clawBits = 0;
    const yPlant = -this.drop, other = h => this.hands[1 - h.i];
    for (const h of this.hands) {
      const l = L[h.i];
      if (h.state === 'held') { h.urge = 0; continue; }
      if (h.state === 'claw') {       // wind up beside the head, rake through the target, follow through
        h.u += dt / VP.claw; h.urge = 0; const u = h.u;
        if (u < 0.4) { const e = smooth(0, 1, u / 0.4); h.p.lerpVectors(h.from, h.c1, e); h.p.y += 0.07 * Math.sin(Math.PI * e); }
        else { const e = Math.min(1, (u - 0.4) / 0.6); if (e < 0.6) h.p.lerpVectors(h.c1, h.c2, Math.pow(e / 0.6, 1.5)); else h.p.lerpVectors(h.c2, h.c3, (e - 0.6) / 0.4); this.clawBits |= 1 << h.i; }
        if (u >= 1) this._swing(h, 0);
        continue;
      }
      if (this.jump) continue;
      if (h.state === 'planted') {
        if (l.was) pl.toLocal(l.last, h.p);                 // stay on the spot the palm is stuck to...
        if (moving) h.p.addScaledVector(F, -sgn * v * dt);  // ...and pull it back past the body: the body goes forward
        const by = h.p.y - VP.H, o = other(h), searching = o.state === 'planted' && !L[o.i].was;
        // palm height under the eyes: push the body up/down, or reach down to find the floor
        // (gently: a fast push would throw the body, and a palm lifted faster than the body sinks lets go)
        if (l.was) h.p.y += clamp((searching ? yPlant + 0.3 : yPlant) - by, -0.35 * dt, 0.2 * dt); else if (by > -VP.reach) h.p.y -= 0.9 * dt;
        h.since += dt;
        const lat = h.p.x * this.R.x + h.p.z * this.R.z - h.sg * VP.lat, fw = h.p.x * F.x + h.p.z * F.z, dev = Math.hypot(lat, fw);
        // time to pick this hand up? pulled far enough back, drifted from its stance, or out of reach
        h.urge = !l.was ? 0 : (moving ? (fw * sgn < -G.b || dev > 0.36 ? 1 + dev : 0) : (dev > 0.13 ? dev : 0));
      } else if (h.state === 'swing') {
        h.u += dt / G.swing;
        const e = smooth(0, 1, h.u);
        h.p.set(lerp(h.from.x, h.to.x, e), lerp(h.from.y, h.to.y, e) + h.lift * Math.sin(Math.PI * Math.min(1, h.u)), lerp(h.from.z, h.to.z, e));
        if (h.u >= 1 || (h.u > 0.55 && l.was)) { h.state = 'planted'; h.since = 0; }
        h.urge = 0;
      }
    }
    if (!this.jump) {       // one hand at a time: a palm only lifts while the other one is holding
      const [h0, h1] = this.hands;
      if (moving && !h0.urge && !h1.urge && h0.state === 'planted' && h1.state === 'planted' && L[0].was && L[1].was) {
        const f0 = (h0.p.x * F.x + h0.p.z * F.z) * sgn, f1 = (h1.p.x * F.x + h1.p.z * F.z) * sgn;
        if (f0 < 0.08 && f1 < 0.08) (f0 <= f1 ? h0 : h1).urge = 0.5;
      }
      const pick = h0.urge >= h1.urge ? h0 : h1, oth = pick === h0 ? h1 : h0;
      if (pick.urge > 0 && oth.state === 'planted' && L[oth.i].was && oth.since > G.hold) this._swing(pick, moving ? sgn : 0);
    } else this._jump(dt, L);
    this.speed = pl.avg.length();
    // ---- pretend headset ----
    const sway = moving ? 0.4 : 1;
    T.head.pos.set(0, VP.H + Math.sin(t * 1.3) * 0.008, 0).addScaledVector(this.R, Math.sin(t * 0.7) * 0.012 * sway).addScaledVector(F, Math.cos(t * 0.53) * 0.012 * sway);
    this.eu.set(-0.1 + 0.04 * Math.sin(t * 0.6) + 0.22 * this.hiss, this.psi + 0.12 * Math.sin(t * 0.37) * sway + turn * 0.22, 0.03 * Math.sin(t * 0.45), 'YXZ');
    T.head.quat.setFromEuler(this.eu);
    // ---- pretend controllers ----
    for (const h of this.hands) {
      const o = T.hands[h.i], air = h.state === 'swing' ? Math.sin(Math.PI * Math.min(1, h.u)) : (h.state === 'planted' && L[h.i].was ? 0 : 0.5);
      const cl = h.state === 'claw';
      o.tracked = true; o.free = h.state === 'held' || cl; o.palm.copy(h.p); o.grab = false; o.hiss = false; o.sx = o.sy = 0;
      if (cl) {       // claws lead the swipe, palm turned toward what it rakes
        a.subVectors(h.c2, h.c1).normalize();
        o.fing.copy(a).multiplyScalar(0.7).addScaledVector(F, 0.5).addScaledVector(_up, -0.25).normalize();
        o.back.copy(_up).multiplyScalar(0.7).addScaledVector(F, -0.5).addScaledVector(this.R, h.sg * 0.3);
      } else {
        o.fing.copy(F).addScaledVector(this.R, h.sg * 0.28).addScaledVector(_up, 0.02 - 0.4 * air).normalize();       // planted: palm flat, claws on the floor
        o.back.copy(_up).addScaledVector(this.R, h.sg * 0.1).addScaledVector(F, 0.3 * air);
      }
      handQuat(o, h.i);
      for (let q = 0; q < 3; q++) o.curl[q] = cl ? 0.2 : Math.max(this.curlKeys[q], k.has('Digit' + (q + 1)) ? 1 : 0, 0.34 * air);
    }
  }
  // Start a reach: pick where the palm lands (the longest stride whose landing spot it can step onto)
  // and how high it has to arc to clear what is in between.
  _swing(h, dirSign) {
    const pl = this.player, a = this.a, b = this.b, w = this.world, S = pl.size, R = GT.handR * S;
    h.state = 'swing'; h.u = 0; h.from.copy(h.p);
    const fromW = pl.toWorld(h.p, this.c), y0 = fromW.y;
    // Try the full stride, then shorter ones, then spots closer in under the body or a little behind it: the palm
    // only goes where it can stand. (A wall is not a step: with nowhere lower to go it stays at the height it has.)
    let top = 0, ok = false;
    for (const [k, ls] of dirSign ? [[1, 1], [0.6, 1], [0.3, 1], [0, 1], [0, 0.5], [-0.5, 0.5], [0, 0.12], [-0.7, 0.12]] : [[0, 1], [0, 0.5], [-0.5, 0.5], [0, 0.12], [-0.7, 0.12]]) {
      this._toLocal(h.sg * VP.lat * ls, -this.drop, (dirSign || 1) * this.gait.f * k, a); pl.toWorld(a, b);
      top = w.topAt(b.x, b.z, R * 0.6);
      if (top + R - y0 < 0.26 * S) { ok = true; break; }
    }
    let clear = Math.max(top, 0);
    for (let q = 1; q < 4; q++) clear = Math.max(clear, Math.min(w.topAt(lerp(fromW.x, b.x, q / 4), lerp(fromW.z, b.z, q / 4), R), y0 + 0.3 * S));
    b.y = ok ? Math.min(top, y0 + 0.26 * S - R) + R - 0.004 * S : y0; pl.toLocal(b, h.to);
    h.lift = Math.max(VP.lift, (clear + R + 0.07 * S - Math.max(y0, b.y)) / S);
  }
  // Two-handed shove: tuck the palms up (the body sinks), drive them down and back, then let go.
  _jump(dt, L) {
    const j = this.jump, F = this.F; j.t += dt;
    const TUCK = 0.16, PUSH = 0.135, tuckY = -0.50, pushY = -0.80;
    for (const h of this.hands) {
      if (h.state === 'held') continue;
      const l = L[h.i];
      if (j.t < TUCK + PUSH) {
        if (l.was) this.player.toLocal(l.last, h.p);
        const by = h.p.y - VP.H, want = j.t < TUCK ? tuckY : pushY, rate = j.t < TUCK ? 1.0 : (tuckY - pushY) / PUSH;
        h.p.y += clamp(want - by, -rate * dt, rate * dt);
        if (j.t >= TUCK) h.p.addScaledVector(F, -j.sgn * (j.moving ? 1.5 : 0.25) * dt);
        h.state = 'planted';
      } else {      // let go: hands come up under the shoulders, ready to catch the landing
        this._toLocal(h.sg * VP.lat, -this.drop + 0.1, 0.08, this.a);
        const d = this.b.subVectors(this.a, h.p), len = d.length(), stepLen = 5 * dt;
        if (len > stepLen) h.p.addScaledVector(d, stepLen / len); else h.p.copy(this.a);
        h.state = 'air';
      }
    }
    if (j.t > TUCK + PUSH + 0.18 && (this.player.touching || this.player.grounded) || j.t > 2.5) {
      for (const h of this.hands) if (h.state === 'air') { h.state = 'planted'; h.since = 0; }
      this.jump = null;
    }
  }
}
const _ndc = new THREE.Vector2(), _rc = new THREE.Raycaster();
