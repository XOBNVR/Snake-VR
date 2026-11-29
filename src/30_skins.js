// ---------------------------------------------------------------------------
// Skins. Colour is decided per scale (cx = columns from the spine, r = row),
// so every marking follows scale edges the way it does on a real snake.
// ---------------------------------------------------------------------------
const pmod = (a, n) => ((a % n) + n) % n;

const SKINS = {
  diamondback: {
    label: 'Diamondback', swatch: ['#9a8763', '#3a2a1c', '#d8cba6'], rowWin: 52, keel: 1, rough: 0.66, crevice: hex(0x2a2119),
    iris: [hex(0xd9b46a), hex(0x6e5426)], tongue: hex(0x1a1012),
    arm: { top: hex(0x94815f), under: hex(0xe0d5b6), band: hex(0x3d2c1e) },
    dorsal(cx, r, rnd, tf) {
      const G = hex(0x9a8763), D = hex(0x3a2a1c), Cn = hex(0x6c5537), B = hex(0xd8cba6);
      if (tf > 0.91) return (Math.floor(r / 3) & 1) ? hex(0x1c1915) : hex(0xe6e1d2);
      const P = 13, q = pmod(r + 4, P) - P / 2, ax = Math.abs(cx);
      const size = 4.7 + 1.2 * fbm(Math.floor((r + 4) / P) * 1.7, 9.1, 2);
      const m = ax / size + Math.abs(q) / 5.4 + (rnd - 0.5) * 0.11;
      let c;
      if (m < 0.48) c = mix3(Cn, G, 0.2 + rnd * 0.2);
      else if (m < 0.86) c = mix3(D, hex(0x4a3625), rnd);
      else if (m < 1.07) c = mix3(B, hex(0xc9bb93), rnd * 0.6);
      else {
        c = mix3(G, hex(0x8a7755), rnd * 0.7);
        const q2 = Math.abs(q) - P / 2, sx = ax - 7.4;
        if (sx * sx / 2.4 + q2 * q2 / 4.5 < 1 + (rnd - 0.5) * 0.5) c = mix3(G, D, 0.55);
        else if (rnd < 0.15) c = mix3(G, D, 0.4);
        else if (rnd > 0.9) c = mix3(G, B, 0.45);
      }
      return mix3(c, B, sat((ax - 7.6) / 2.5) * 0.4);
    },
    ventral(r, rnd) { return mix3(hex(0xd3c8a8), hex(0xbfb391), rnd * 0.7); },
    head(o) {
      if (o.lower) return mix3(hex(0xe0d6b9), hex(0xcdc2a2), o.rnd * 0.7);
      let c = mix3(hex(0x978461), hex(0x7f6d4e), o.rnd);
      if (o.rnd < 0.13) c = hex(0x4d3a29);
      const st = o.lat - (0.66 + (o.s - S_EYE) * 2.3);
      if (o.s > S_EYE - 0.012 && o.s < 0.21) { if (Math.abs(st) < 0.085) c = mix3(hex(0x3a2a1c), hex(0x4a3625), o.rnd); else if (Math.abs(st) < 0.15) c = hex(0xddd0aa); }
      const pre = o.lat - (0.62 + (S_EYE - o.s) * 2.6);
      if (o.s < S_EYE - 0.012 && o.s > 0.03 && Math.abs(pre) < 0.07) c = hex(0xddd0aa);
      if (o.lat > 0.9 && Math.abs(st) > 0.085) c = mix3(hex(0xe2d6b4), c, 0.25);
      return c;
    },
  },
  emerald: {
    label: 'Emerald', swatch: ['#2f8a36', '#f1f3e6', '#e3d564'], rowWin: 54, keel: 0, rough: 0.56, crevice: hex(0x12301a),
    iris: [hex(0xd8d6a0), hex(0x6f7a3c)], tongue: hex(0x1b1418),
    arm: { top: hex(0x2f8a36), under: hex(0xe3d564), band: hex(0x1f6a2b) },
    dorsal(cx, r, rnd, tf) {
      const ax = Math.abs(cx);
      let c = mix3(hex(0x2a7d30), hex(0x3da043), rnd * 0.8 + 0.2 * fbm(cx * 0.3, r * 0.2));
      c = mix3(c, hex(0xb5cb4c), smooth(6.2, 9.5, ax) * 0.85);
      const P = 9, row = Math.floor((r + 2) / P), q = pmod(r + 2, P) - P / 2;
      const span = 1.6 + 2.6 * hash2(row, 71), skew = (hash2(row, 13) - 0.5) * 3, side = hash2(row, 5) > 0.82 ? 1 : 0;
      const dq = q - cx * skew * 0.18;
      if (Math.abs(dq) < 0.75 && ax < span && !(side && cx < 0)) c = mix3(hex(0xf3f4e8), hex(0xe2e6d0), rnd);
      else if (Math.abs(dq) < 1.8 && ax < span + 1) c = mix3(c, hex(0x1d5f27), 0.6);
      return tf > 0.94 ? mix3(c, hex(0x1f4f24), 0.5) : c;
    },
    ventral(r, rnd) { return mix3(hex(0xe6d867), hex(0xd3c452), rnd * 0.7); },
    head(o) {
      if (o.lower) return mix3(hex(0xe6da70), hex(0xd6c95c), o.rnd * 0.6);
      let c = mix3(hex(0x2b8032), hex(0x3a9a40), o.rnd);
      c = mix3(c, hex(0xc3d256), smooth(0.8, 0.98, o.lat));
      if (o.lat < 0.12 && o.s > 0.11 && o.s < 0.16 && o.rnd > 0.4) c = hex(0xf0f2e4);
      return c;
    },
  },
  cobra: {
    label: 'Cobra', swatch: ['#5f5a36', '#c9b877', '#191713'], rowWin: 44, keel: 0, rough: 0.5, crevice: hex(0x141210),
    iris: [hex(0x8c6b33), hex(0x2b1f12)], tongue: hex(0x0f0d0e), round: true,
    arm: { top: hex(0x5a5533), under: hex(0xd6c98f), band: hex(0x23211a) },
    dorsal(cx, r, rnd, tf) {
      const ax = Math.abs(cx);
      let c = mix3(hex(0x676038), hex(0x4f4a2c), rnd);
      c = mix3(c, hex(0x2a2820), sat(tf - 0.45) * 1.1);
      const P = 11, q = pmod(r, P) - P / 2 - ax * 0.42;
      if (Math.abs(q + 1.2) < 0.95) c = mix3(hex(0xcdbd7c), hex(0xb8a868), rnd);
      else if (Math.abs(q + 1.2) < 1.9) c = mix3(c, hex(0x1a1814), 0.55);
      return c;
    },
    ventral(r, rnd, tf) {
      const c = mix3(hex(0xdccf96), hex(0xc8ba80), rnd * 0.6);
      return (pmod(r, 11) < 2 && tf > 0.08) ? mix3(c, hex(0x4a4634), 0.6) : mix3(c, hex(0x6a6548), sat(tf - 0.5));
    },
    head(o) {
      if (o.lower) return mix3(hex(0xe2d596), hex(0xd2c483), o.rnd * 0.6);
      let c = mix3(hex(0x6b6439), hex(0x565030), o.rnd);
      if (o.lat > 0.84) c = mix3(hex(0xd8ca88), hex(0xc4b572), o.rnd);
      return c;
    },
  },
  coral: {
    label: 'Coral', swatch: ['#c2281c', '#17130f', '#f0d24a'], rowWin: 60, keel: 0, rough: 0.46, crevice: hex(0x100c0a),
    iris: [hex(0x2a1c14), hex(0x0c0908)], tongue: hex(0x160d0e), round: true,
    arm: { top: hex(0xb9281d), under: hex(0xeed46a), band: hex(0x17130f) },
    band(r) { const q = pmod(r + 3, 20); return q < 10 ? 0 : (q < 13 ? 1 : (q < 17 ? 2 : 1)); },
    dorsal(cx, r, rnd) {
      const b = this.band(r);
      if (b === 0) return rnd < 0.2 ? mix3(hex(0xc2281c), hex(0x2a1410), 0.55) : mix3(hex(0xc62a1d), hex(0xa82217), rnd);
      if (b === 1) return mix3(hex(0x17130f), hex(0x231d18), rnd);
      return mix3(hex(0xf0d24a), hex(0xe0bf3a), rnd);
    },
    ventral(r, rnd) {
      const b = this.band(r);
      return b === 0 ? mix3(hex(0xd4553f), hex(0xc44631), rnd) : (b === 1 ? hex(0x241e19) : mix3(hex(0xf3dc74), hex(0xe6cc5c), rnd));
    },
    head(o) {
      const s = o.s;
      if (s < 0.075) return mix3(hex(0x17130f), hex(0x241d18), o.rnd);
      if (s < 0.135) return o.lower ? hex(0xf3dc74) : mix3(hex(0xf0d24a), hex(0xe0bf3a), o.rnd);
      return mix3(hex(0x17130f), hex(0x231d18), o.rnd);
    },
  },
  banana: {
    label: 'Banana', swatch: ['#e9dccb', '#f0c23d', '#b9a48f'], rowWin: 48, keel: 0, rough: 0.5, crevice: hex(0x9c8672),
    iris: [hex(0xb88a6a), hex(0x5a3528)], tongue: hex(0xb65868),
    arm: { top: hex(0xe6d6c2), under: hex(0xf6f1e8), band: hex(0xf0c23d) },
    dorsal(cx, r, rnd, tf) {
      const n = fbm(cx * 0.17 + 3.1, r * 0.085, 3) + 0.25 * (fbm(cx * 0.5, r * 0.3, 2) - 0.5);
      let c = mix3(hex(0xeadbc9), hex(0xd9c5b4), rnd * 0.6);
      if (n > 0.47 - 0.07 * sat(1 - Math.abs(cx) / 9)) c = mix3(hex(0xf2c63f), hex(0xe5ae2d), rnd);
      else if (n > 0.43) c = mix3(c, hex(0xf2d27a), 0.55);
      if (rnd < 0.012) c = hex(0x6b5645);
      return mix3(c, hex(0xf6f1e8), smooth(7, 9.5, Math.abs(cx)) * 0.7);
    },
    ventral(r, rnd) { return mix3(hex(0xf7f3ea), hex(0xece4d6), rnd); },
    head(o) {
      if (o.lower) return mix3(hex(0xf7f3ea), hex(0xece4d6), o.rnd);
      let c = mix3(hex(0xe6d3c0), hex(0xd6c0ae), o.rnd);
      if (o.lat < 0.5 && o.s > 0.05 && o.s < 0.17 && fbm(o.lat * 4, o.s * 30, 2) > 0.45) c = mix3(hex(0xf2c63f), hex(0xe5ae2d), o.rnd);
      if (o.lat > 0.86) c = hex(0xf3ede2);
      return c;
    },
  },
};
const SKIN_ORDER = ['diamondback', 'emerald', 'cobra', 'coral', 'banana'];
