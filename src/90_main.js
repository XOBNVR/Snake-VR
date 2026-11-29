// ---------------------------------------------------------------------------
// Page wiring: UI, export, VR session, render loop.
// ---------------------------------------------------------------------------
const $ = s => document.querySelector(s);
const toast = (msg, ms = 3200) => { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), ms); };

// Minimal ZIP (stored, no compression): the artifact viewer only hands over files of a few types, .zip among them.
function zipStore(name, bytes) {
  const crcT = zipStore.t || (zipStore.t = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })());
  let crc = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) crc = crcT[(crc ^ bytes[i]) & 255] ^ (crc >>> 8); crc = (crc ^ 0xFFFFFFFF) >>> 0;
  const nm = new TextEncoder().encode(name), out = new Uint8Array(30 + nm.length + bytes.length + 46 + nm.length + 22), dv = new DataView(out.buffer); let o = 0;
  dv.setUint32(o, 0x04034b50, true); dv.setUint16(o + 4, 20, true); dv.setUint32(o + 14, crc, true); dv.setUint32(o + 18, bytes.length, true); dv.setUint32(o + 22, bytes.length, true); dv.setUint16(o + 26, nm.length, true);
  out.set(nm, o + 30); out.set(bytes, o + 30 + nm.length); o += 30 + nm.length + bytes.length; const cd = o;
  dv.setUint32(o, 0x02014b50, true); dv.setUint16(o + 4, 20, true); dv.setUint16(o + 6, 20, true); dv.setUint32(o + 16, crc, true); dv.setUint32(o + 20, bytes.length, true); dv.setUint32(o + 24, bytes.length, true); dv.setUint16(o + 28, nm.length, true);
  out.set(nm, o + 46); o += 46 + nm.length;
  dv.setUint32(o, 0x06054b50, true); dv.setUint16(o + 8, 1, true); dv.setUint16(o + 10, 1, true); dv.setUint32(o + 12, o - cd, true); dv.setUint32(o + 16, cd, true);
  return out;
}

async function main() {
  const stage = makeStage($('#stage')), { renderer, scene, camera } = stage; KIT_RENDERER = renderer;
  const world = new World(scene), mirror = makeMirror(scene, world), avatar = new SnakeAvatar();
  scene.add(avatar.root);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.minDistance = 0.3; controls.maxDistance = 9; controls.maxPolarAngle = Math.PI * 0.497;
  const frame = () => { const portrait = camera.aspect < 0.85; camera.position.set(portrait ? -1.5 : -1.05, portrait ? 1.3 : 1.0, portrait ? 4.3 : 2.35); controls.target.set(portrait ? 0.3 : 0.5, portrait ? 0.42 : 0.46, -0.3); controls.update(); };
  frame();
  renderer.render(scene, camera);

  const msg = $('#loadmsg');
  await avatar.build('diamondback', m => { msg.textContent = m; });
  const player = new PlayerRig(stage, avatar, world), virtual = new VirtualPlayer(stage, avatar, world, controls, player), xrSource = new XRSource(stage), tracked = makeTracked();
  let micLevel = 0;
  $('#stats').textContent = `${Math.round(avatar.stats.tris).toLocaleString('en-US')} triangles · ${avatar.stats.bones} bones · 3 fingers per hand`;
  $('#loading').hidden = true; PAINT_BUDGET = 6;       // from here on, building a skin must not stall the picture

  // tail particle markers for the collider view
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xe2a23b, wireframe: true }), TAIL_SIM_MAX + 1);
  dots.frustumCulled = false; world.debug.add(dots);
  const dm = new M4(), dq = new Q4(), dp = new V3(), ds = new V3();

  // ---- controls ----
  const skins = $('#skins');
  for (const key of SKIN_ORDER) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip skin'; b.dataset.skin = key; b.setAttribute('aria-pressed', key === avatar.skinKey);
    const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = `linear-gradient(135deg, ${SKINS[key].swatch[0]} 0 45%, ${SKINS[key].swatch[1]} 45% 72%, ${SKINS[key].swatch[2]} 72%)`;
    b.append(sw, document.createTextNode(SKINS[key].label)); skins.append(b);
  }
  let busy = false;
  skins.addEventListener('click', async e => {
    const b = e.target.closest('.skin'); if (!b || busy || b.dataset.skin === avatar.skinKey) return;
    busy = true; skins.querySelectorAll('.skin').forEach(x => x.setAttribute('aria-pressed', x === b));
    toast('Repainting scales…', 60000); await nextFrame(); await avatar.setSkin(b.dataset.skin); toast(SKINS[b.dataset.skin].label + ' skin applied'); busy = false;
  });
  const bindRange = (id, fn) => { const el = $(id), out = $(id + '-v'); const run = () => { fn(parseFloat(el.value)); if (out) out.textContent = el.dataset.fmt === 'deg' ? el.value + '°' : parseFloat(el.value).toFixed(2); }; el.addEventListener('input', run); run(); };
  bindRange('#gravity', v => { avatar.prm.gravity = v; });
  bindRange('#jiggle', v => { avatar.prm.jiggle = v; });
  bindRange('#handangle', v => { xrSource.handAngle = v * Math.PI / 180; });
  const toggle = (id, fn) => { const el = $(id); el.addEventListener('click', () => { const on = el.getAttribute('aria-pressed') !== 'true'; el.setAttribute('aria-pressed', on); fn(on); }); };
  toggle('#roam', on => { virtual.roam = on; if (on) toast('Roaming on its hands: watch the tail wrap the pillars'); });
  $('#jump').addEventListener('click', () => { virtual.wantJump = true; });
  toggle('#mirror', on => { mirror.visible = on; });
  toggle('#colliders', on => { world.debug.visible = on; });
  toggle('#wire', on => { for (const k of ['head', 'body', 'arm']) avatar.mat[k].wireframe = on; });
  const hold = (el, fn) => { const on = e => { e.preventDefault(); el.classList.add('held'); fn(1); }, off = () => { el.classList.remove('held'); fn(0); }; el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointerleave', off); el.addEventListener('pointercancel', off); el.addEventListener('keydown', e => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); el.classList.add('held'); fn(1); } }); el.addEventListener('keyup', off); el.addEventListener('blur', off); };
  document.querySelectorAll('[data-finger]').forEach(b => hold(b, v => { virtual.curlKeys[+b.dataset.finger] = v; }));
  let audio = null;
  const hissSound = () => {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume();
      const n = audio.sampleRate * 1.1, buf = audio.createBuffer(1, n, audio.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.min(1, i / 2500) * Math.pow(1 - i / n, 1.4);
      const src = audio.createBufferSource(), bp = audio.createBiquadFilter(), g = audio.createGain(); src.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 0.7; g.gain.value = 0.22; src.connect(bp).connect(g).connect(audio.destination); src.start();
    } catch (e) { /* no audio: the jaw still opens */ }
  };
  hold($('#hiss'), v => { if (v && !virtual.hiss) hissSound(); virtual.hiss = v; });
  addEventListener('keydown', e => { if (e.code === 'KeyH' && !e.repeat && e.target.tagName !== 'INPUT') { hissSound(); virtual.hiss = 1; } });
  addEventListener('keyup', e => { if (e.code === 'KeyH') virtual.hiss = 0; });
  let refollow = true;
  const resetView = () => { virtual.reset(); frame(); refollow = true; };
  $('#reset').addEventListener('click', resetView);
  // voice opens the jaw
  let analyser = null, micBuf = null;
  toggle('#mic', async on => {
    if (!on) { analyser = null; micLevel = 0; return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') await audio.resume();
      analyser = audio.createAnalyser(); analyser.fftSize = 512; micBuf = new Float32Array(512); audio.createMediaStreamSource(stream).connect(analyser);
      toast('Mic on: talk and the jaw follows');
    } catch (e) { $('#mic').setAttribute('aria-pressed', 'false'); toast('The microphone is not available here. Open the HTML file directly to use it.'); }
  });
  // phone: panel toggle + thumb stick
  $('#menu').addEventListener('click', () => { const open = $('#panel').classList.toggle('open'); $('#menu').setAttribute('aria-expanded', open); });
  const stick = $('#stick'), nub = $('#nub'); let sid = null;
  const stickMove = e => { const r = stick.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2), l = Math.max(1, Math.hypot(x, y)); virtual.stick.x = x / l; virtual.stick.y = y / l; nub.style.transform = `translate(${virtual.stick.x * 26}px, ${virtual.stick.y * 26}px)`; };
  stick.addEventListener('pointerdown', e => { sid = e.pointerId; stick.setPointerCapture(sid); stickMove(e); });
  stick.addEventListener('pointermove', e => { if (e.pointerId === sid) stickMove(e); });
  const stickEnd = () => { sid = null; virtual.stick.x = virtual.stick.y = 0; nub.style.transform = ''; };
  stick.addEventListener('pointerup', stickEnd); stick.addEventListener('pointercancel', stickEnd);

  // ---- export ----
  let exporting = false, downloads = null;
  if (window.claude && window.claude.use) window.claude.use('downloads').then(d => { downloads = d; }).catch(() => {});
  $('#export').addEventListener('click', async () => {
    if (exporting || renderer.xr.isPresenting) return;
    exporting = true; toast('Packing the rig…', 60000); await nextFrame();
    try {
      avatar.bindPose();           // export in the bind pose: rearing, arms in T, tail laid straight back
      const buf = await new Promise((res, rej) => new GLTFExporter().parse(avatar.root, res, rej, { binary: true }));
      const bytes = new Uint8Array(buf), mb = (bytes.length / 1048576).toFixed(1);
      if (downloads) { await downloads.save({ filename: 'snake-player-glb.zip', data: new Blob([zipStore('snake-player.glb', bytes)]) }); toast(`Saved snake-player-glb.zip (${mb} MB). Unzip it to get the .glb.`, 6000); }
      else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' })); a.download = 'snake-player.glb'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast(`Exported snake-player.glb (${mb} MB)`, 5000);
      }
      window.__snake.lastExport = bytes;
    } catch (e) {
      const code = e && e.code; toast(code === 'declined' ? 'Export cancelled.' : 'Export failed here. Open the HTML file directly and try again.', 6000); console.warn(e);
    }
    exporting = false;
  });

  // ---- VR ----
  const vrBtn = $('#vr'), firstPerson = on => { for (const o of [avatar.mesh.mouth, avatar.mesh.tongue, ...avatar.eyes]) o.layers.set(on ? 3 : 0); };
  let vrOK = false, session = null;
  if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then(ok => { vrOK = ok; }).catch(() => {});
  vrBtn.addEventListener('click', async () => {
    if (session) { session.end(); return; }
    if (!vrOK) { toast('VR needs a headset browser. Open the snake-player.html file on a Quest (or any WebXR headset) and press Enter VR there.', 7000); return; }
    try {
      session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
      renderer.xr.setReferenceSpaceType('local-floor'); await renderer.xr.setSession(session);
      stage.rig.add(camera); camera.position.set(0, 1.6, 0); camera.quaternion.identity();
      player.place(0, 0, 2.4, Math.PI); firstPerson(true); mirror.visible = true; $('#mirror').setAttribute('aria-pressed', 'true'); vrBtn.textContent = 'Exit VR'; controls.enabled = false;
      session.addEventListener('end', () => { session = null; scene.add(camera); firstPerson(false); vrBtn.textContent = 'Enter VR'; controls.enabled = true; stage.resize(); resetView(); });
    } catch (e) { session = null; toast('Could not start VR: ' + (e && e.message ? e.message : 'unavailable')); }
  });

  // ---- loop ----
  const clock = new THREE.Clock(), last = new V3(), readout = $('#readout'); let n = 0, eyeY = 0;
  const tick = (dt, render) => {
    const xr = renderer.xr.isPresenting;
    if (!exporting) {
      if (analyser) { analyser.getFloatTimeDomainData(micBuf); let s = 0; for (let i = 0; i < micBuf.length; i++) s += micBuf[i] * micBuf[i]; micLevel = lerp(micLevel, sat((Math.sqrt(s / micBuf.length) - 0.015) * 9), 0.5); }
      // tracked input (real or pretend) -> hand locomotion moves the rig -> avatar follows
      if (xr) xrSource.read(tracked); else virtual.update(dt, tracked);
      const pose = player.step(dt, tracked, { sticks: xr, jaw: Math.max(micLevel, xr ? 0 : virtual.hiss) });
      avatar.update(dt, pose, world);
      if (!xr) {      // the orbit camera travels with the snake; height follows gently so hops do not shake the view
        if (refollow) { refollow = false; eyeY = pose.eye.y; last.copy(pose.eye); }
        const y0 = eyeY; eyeY = lerp(eyeY, pose.eye.y, 1 - Math.exp(-dt * 2.5));
        dp.set(pose.eye.x - last.x, eyeY - y0, pose.eye.z - last.z); last.copy(pose.eye);
        camera.position.add(dp); controls.target.add(dp); controls.update();
      }
      if (world.debug.visible) {
        for (let k = 0; k <= avatar.tail.n; k++) { avatar.tailWorld(k, dp); dm.compose(dp, dq, ds.setScalar(avatar.tail.rw[k] * avatar.size)); dots.setMatrixAt(k, dm); } dots.count = avatar.tail.n + 1;
        dots.instanceMatrix.needsUpdate = true;
      }
      if ((n++ & 7) === 0 && readout) {
        const a = avatar.arms, L = player.loco, one = (i, tag) => `${tag} ${L[i].colliding ? 'stuck' : 'free'} ${Math.round(a[i].reach * 100)}%${a[i].reach > 0.998 ? ' max' : ''}${Math.abs(a[i].twist) > WRIST_TWIST_MAX ? ' twist held' : ''}`;
        readout.textContent = `${one(0, 'L')} · ${one(1, 'R')} · ${player.avg.length().toFixed(1)} m/s`;
      }
    }
    if (render) renderer.render(scene, camera);
  };
  renderer.setAnimationLoop(() => tick(Math.min(clock.getDelta(), 1 / 20), true));
  window.__snake = { THREE, stage, world, avatar, player, virtual, xrSource, tracked, controls, mirror, tick, frame, resetView, ready: true };
}
main().catch(e => { console.error(e); const m = document.querySelector('#loadmsg'); if (m) m.textContent = 'Could not start: ' + e.message; });
