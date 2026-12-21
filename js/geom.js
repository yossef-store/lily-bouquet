/* Bouquet point-cloud generator.
   Everything is built as tiny points that get assembled + bloomed in the shader. */
(function () {
  'use strict';

  // ---------- small math ----------
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
  const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const smooth = (e0, e1, x) => { const t = clamp01((x-e0)/(e1-e0)); return t*t*(3-2*t); };

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // ---------- palette (sampled from the reference video) ----------
  const P = {
    petalDeep: [0.55, 0.07, 0.27],
    petalMid:  [0.80, 0.18, 0.46],
    petalPink: [0.93, 0.42, 0.65],
    petalPale: [0.97, 0.87, 0.91],
    petalDark: [0.30, 0.03, 0.14],
    anther:    [0.95, 0.52, 0.19],
    filament:  [0.87, 0.87, 0.63],
    roseDeep:  [0.24, 0.06, 0.13],
    roseMid:   [0.46, 0.17, 0.26],
    roseLite:  [0.74, 0.45, 0.54],
    leafDark:  [0.07, 0.17, 0.10],
    leafMid:   [0.14, 0.30, 0.18],
    paperDark: [0.29, 0.12, 0.16],
    paperMid:  [0.56, 0.31, 0.35],
    paperLite: [0.86, 0.62, 0.64],
    ribbonLt:  [0.94, 0.76, 0.80],
    ribbonMd:  [0.62, 0.38, 0.44],
    bflyDeep:  [0.03, 0.15, 0.42],
    bflyMid:   [0.10, 0.42, 0.86],
    bflyLite:  [0.45, 0.76, 1.00]
  };

  // ---------- builder ----------
  function Builder(seed) {
    this.R = mulberry32(seed);
    this.tx = []; this.cx = []; this.nx = []; this.co = []; this.dl = []; this.sz = [];
    this.sx = [];
    this.count = 0;
  }
  Builder.prototype.add = function (t, closed, n, col, delay, size) {
    const R = this.R;
    // scatter start: shell around the bouquet, biased to the camera side
    const th = R() * Math.PI * 2;
    const ph = Math.acos(2 * R() - 1);
    const rad = 0.75 + Math.pow(R(), 0.65) * 1.35;
    const sx = Math.sin(ph) * Math.cos(th) * rad;
    const sy = Math.cos(ph) * rad * 1.35 + 0.55;
    const sz = Math.sin(ph) * Math.sin(th) * rad * 0.55 + 0.95;

    this.tx.push(t[0], t[1], t[2]);
    this.cx.push(closed[0], closed[1], closed[2]);
    this.nx.push(n[0], n[1], n[2]);
    this.co.push(col[0], col[1], col[2]);
    this.sx.push(sx, sy, sz);
    this.dl.push(delay);
    this.sz.push(size);
    this.count++;
  };

  function basis(n) {
    const up = Math.abs(n[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    const e1 = norm(cross(up, n));
    const e2 = cross(n, e1);
    return [e1, e2];
  }

  function insideDeep(p, k) {
    const dx = p[0] / (1.12 * k), dy = (p[1] - 1.52) / (1.08 * k);
    return dx * dx + dy * dy <= 1.0;
  }

  function outsideHead(p) {
    const dx = p[0] / 1.12, dy = (p[1] - 1.52) / 1.08;
    return dx * dx + dy * dy > 1.0;
  }

  // ================= LILY (the big open pink flowers) =================
  function lily(B, c, n, s, dBase, dSpread) {
    const R = B.R;
    const [e1, e2] = basis(n);
    const rot = R() * Math.PI * 2;
    const len = 0.42 * s;
    const tone = 0.58 + R() * 0.86;
    const hueShift = (R() - 0.5) * 0.10;

    function pp(a, u, v, lift) {
      const ca = Math.cos(a), sa = Math.sin(a);
      const rx = e1[0]*ca + e2[0]*sa, ry = e1[1]*ca + e2[1]*sa, rz = e1[2]*ca + e2[2]*sa;
      const lx = -e1[0]*sa + e2[0]*ca, ly = -e1[1]*sa + e2[1]*ca, lz = -e1[2]*sa + e2[2]*ca;
      let wProf = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.66)), 0.40);
      if (u > 0.90) wProf *= Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.90) / 0.10, 2)));
      const hw = 0.305 * len * wProf * (0.46 + 0.54 * u) * (1 + 0.03 * Math.sin(3.0 * Math.PI * u));
      const r = len * u;
      const z = (0.07 * Math.sin(Math.PI * Math.min(1, u * 1.05)) - 0.09 * u * u * u) * len * lift
              - 0.07 * len * v * v * u * u
              + 0.02 * len * (1 - v * v) * Math.sin(Math.PI * u);
      return [
        c[0] + rx * r + lx * (v * hw) + n[0] * z,
        c[1] + ry * r + ly * (v * hw) + n[1] * z,
        c[2] + rz * r + lz * (v * hw) + n[2] * z
      ];
    }

    const petals = 6;
    const nP = 1750;
    for (let k = 0; k < petals; k++) {
      const a = rot + (k / petals) * Math.PI * 2 + (R() - 0.5) * 0.08;
      const dPetal = dBase + (k / petals) * dSpread * 0.45 + R() * dSpread * 0.35;
      const tint = 0.86 + R() * 0.26;
      const deepBias = R() * 0.30;
      const lift = 0.45 + R() * 0.9;
      for (let i = 0; i < nP; i++) {
        const u = Math.pow(R(), 0.85);
        let v = R() * 2 - 1;
        const rimPt = R() < 0.18;
        if (rimPt) v = (R() < 0.5 ? -1 : 1) * (0.82 + 0.18 * R());
        const p = pp(a, u, v, lift);
        if (outsideHead(p)) continue;
        const pu = pp(a, Math.min(1, u + 0.012), v, lift);
        const pv = pp(a, u, Math.min(1, v + 0.012), lift);
        let nn = norm(cross([pu[0]-p[0], pu[1]-p[1], pu[2]-p[2]],
                            [pv[0]-p[0], pv[1]-p[1], pv[2]-p[2]]));
        if (dot(nn, [p[0]-c[0], p[1]-c[1], p[2]-c[2]]) < 0) nn = [-nn[0], -nn[1], -nn[2]];

        const av = Math.abs(v);
        let col = mix([0.64, 0.06, 0.32], P.petalMid, 0.22 + 0.55 * u);
        col = mix(col, P.petalPink, 0.25 + 0.45 * smooth(0.0, 0.55, av));
        col = mix(col, [0.99, 0.94, 0.93], smooth(0.62, 0.97, av) * 0.62);
        col = mix(col, [0.99, 0.94, 0.93], smooth(0.86, 1.0, u) * 0.75);
        col = mix(col, [0.26, 0.01, 0.11], smooth(0.48, 0.0, u) * 0.85);
        const stri = Math.pow(0.5 + 0.5 * Math.cos(v * 26.0), 6.0);
        col = mix(col, [col[0] * 1.22 + 0.06, col[1] * 1.08 + 0.03, col[2] * 1.14 + 0.05], stri * 0.40);
        col = mix(col, P.petalDark, (1 - smooth(0.0, 0.16, u)) * (0.30 + deepBias * 0.5));
        if (tone > 1.0) col = mix(col, [0.98, 0.90, 0.94], (tone - 1.0) * 0.45);
        else col = [col[0] * tone, col[1] * tone, col[2] * tone];
        col = [col[0] * tint, col[1] * tint, col[2] * tint];
        const rnd = R();
        if (rnd < 0.020) col = mix(col, P.petalDark, 0.45);
        else if (rnd < 0.030) col = mix(col, [1.0, 0.95, 0.97], 0.40);

        const size = 0.0112 * (0.8 + R() * 0.45) * (0.85 + 0.25 * s) * (rimPt ? 1.10 : 1.0);
        const closed = [
          c[0] + (p[0] - c[0]) * 0.30 + n[0] * 0.10 * s,
          c[1] + (p[1] - c[1]) * 0.30 + n[1] * 0.10 * s,
          c[2] + (p[2] - c[2]) * 0.30 + n[2] * 0.10 * s
        ];
        B.add(p, closed, nn, col, dPetal + R() * 0.05, size);
      }
    }

    const stamenOK = insideDeep(c, 0.88);
    for (let k = 0; k < 6 && stamenOK; k++) {
      const a = rot + (k / 6) * Math.PI * 2 + 0.3;
      const ca = Math.cos(a), sa = Math.sin(a);
      const out = [e1[0]*ca + e2[0]*sa, e1[1]*ca + e2[1]*sa, e1[2]*ca + e2[2]*sa];
      const side = norm(cross(n, out));
      const L = 0.27 * s * (0.92 + R() * 0.24);
      const FX = 0.52, FZ = 0.50;
      for (let i = 0; i < 40; i++) {
        const t = (i + R() * 0.8) / 40;
        const arc2 = Math.sin(Math.PI * Math.min(1, t * 0.92)) * 0.34 * L;
        const bow = Math.sin(Math.PI * t) * 0.030 * L;
        const p = [
          c[0] + out[0] * L * FX * t + n[0] * (L * FZ * t + arc2) + side[0] * bow,
          c[1] + out[1] * L * FX * t + n[1] * (L * FZ * t + arc2) + side[1] * bow,
          c[2] + out[2] * L * FX * t + n[2] * (L * FZ * t + arc2) + side[2] * bow
        ];
        if (outsideHead(p) || !insideDeep(p, 0.95)) continue;
        B.add(p, [c[0] + n[0]*0.06, c[1] + n[1]*0.06, c[2] + n[2]*0.06], n,
              mix([0.86, 0.82, 0.66], [0.97, 0.93, 0.86], R() * 0.6), dBase + R() * 0.08, 0.0078);
      }
      const tip = [c[0] + out[0]*L*FX + n[0]*(L*FZ + Math.sin(Math.PI*0.92)*0.34*L),
                   c[1] + out[1]*L*FX + n[1]*(L*FZ + Math.sin(Math.PI*0.92)*0.34*L),
                   c[2] + out[2]*L*FX + n[2]*(L*FZ + Math.sin(Math.PI*0.92)*0.34*L)];
      for (let i = 0; i < 46; i++) {
        const t = R() * 2 - 1, w = (R() - 0.5) * 0.011 * s;
        const p = [
          tip[0] + out[0]*(t*0.013*s) + side[0]*w,
          tip[1] + out[1]*(t*0.013*s) + side[1]*w,
          tip[2] + out[2]*(t*0.013*s) + side[2]*w
        ];
        if (outsideHead(p) || !insideDeep(p, 0.95)) continue;
        B.add(p, tip, out, mix(P.anther, [0.90, 0.46, 0.11], R() * 0.7), dBase + R() * 0.08, 0.0172);
      }
    }
    for (let i = 0; i < 40; i++) {
      const p = [c[0] + (R()-0.5)*0.045*s + n[0]*0.01, c[1] + (R()-0.5)*0.06*s + n[1]*0.01, c[2] + (R()-0.5)*0.06*s + n[2]*0.01];
      B.add(p, c, n, mix(P.petalDark, P.petalDeep, R()), dBase + R() * 0.06, 0.0080);
    }
  }

  function rose(B, c, n, s, dBase, dSpread) {
    const R = B.R;
    const [e1, e2] = basis(n);
    const rot = R() * Math.PI * 2;
    const layers = 6;
    for (let L = 0; L < layers; L++) {
      const nPet = 6 + L;
      const layerT = L / (layers - 1);
      const reach = (0.33 - 0.062 * L) * s;
      const rise = (0.25 - 0.128 * L) * s;
      for (let p = 0; p < nPet; p++) {
        const a = rot + (p / nPet) * Math.PI * 2 + L * 0.82;
        const ca = Math.cos(a), sa = Math.sin(a);
        const rx = e1[0]*ca + e2[0]*sa, ry = e1[1]*ca + e2[1]*sa, rz = e1[2]*ca + e2[2]*sa;
        const lx = -e1[0]*sa + e2[0]*ca, ly = -e1[1]*sa + e2[1]*ca, lz = -e1[2]*sa + e2[2]*ca;
        const nP = 260;
        for (let i = 0; i < nP; i++) {
            const u = Math.pow(R(), 0.8);
            const v = R() * 2 - 1;
            const rr = reach * (0.18 + 0.82 * u);
            const hw = 0.195 * s * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.6)), 0.55) * (1 - 0.13 * L);
            const zz = rise * Math.pow(u, 1.25) + 0.03 * s * (1 - v * v) * u;
            const p3 = [
              c[0] + rx * rr + lx * (v * hw) + n[0] * zz,
              c[1] + ry * rr + ly * (v * hw) + n[1] * zz,
              c[2] + rz * rr + lz * (v * hw) + n[2] * zz
            ];
            if (outsideHead(p3)) continue;
            const nn = norm([rx * 0.55 + n[0] * 0.85, ry * 0.55 + n[1] * 0.85, rz * 0.55 + n[2] * 0.85]);
            let col = mix(P.roseDeep, P.roseMid, 0.25 + 0.6 * u);
            col = mix(col, P.roseLite, smooth(0.55, 1.0, Math.abs(v)) * (0.35 + 0.35 * layerT));
            col = mix(col, P.roseDeep, smooth(0.35, 0.0, u) * 0.5);
            if (R() < 0.03) col = mix(col, P.petalPale, 0.25);
            col = [col[0] * 1.30 + 0.05, col[1] * 1.18 + 0.03, col[2] * 1.24 + 0.04];
            const size = 0.0092 * (0.8 + R() * 0.45);
            const closed = [
              c[0] + (p3[0] - c[0]) * 0.55 + n[0] * 0.05 * s,
              c[1] + (p3[1] - c[1]) * 0.55 + n[1] * 0.05 * s,
              c[2] + (p3[2] - c[2]) * 0.55 + n[2] * 0.05 * s
            ];
            B.add(p3, closed, nn, col, dBase + R() * dSpread, size);
        }
      }
    }
  }

  function roseCentre(B, c, n, s, dBase) {
    const R = B.R;
    const [e1, e2] = basis(n);
    for (let i = 0; i < 420; i++) {
      const a = R() * Math.PI * 2, rr = 0.26 * s * Math.pow(R(), 0.6);
      const p = [
        c[0] + (e1[0]*Math.cos(a) + e2[0]*Math.sin(a)) * rr + n[0] * 0.34 * s * (1 - rr / (0.26 * s)),
        c[1] + (e1[1]*Math.cos(a) + e2[1]*Math.sin(a)) * rr + n[1] * 0.34 * s * (1 - rr / (0.26 * s)),
        c[2] + (e1[2]*Math.cos(a) + e2[2]*Math.sin(a)) * rr + n[2] * 0.34 * s * (1 - rr / (0.26 * s))
      ];
      B.add(p, c, n, mix(P.roseDeep, P.roseMid, R() * 0.7), dBase + R() * 0.2, 0.0082);
    }
  }

  // ================= LEAF =================
  function leaf(B, c, dir, upv, s, dBase) {
    const R = B.R;
    const d = norm(dir);
    const w = norm(cross(d, upv));
    const nS = 12, nW = 7;
    for (let i = 0; i < nS; i++) {
      const u = (i + R() * 0.9) / nS;
      for (let j = 0; j < nW; j++) {
        const v = ((j + R() * 0.9) / nW) * 2 - 1;
        const hw = 0.10 * s * Math.sin(Math.PI * Math.pow(u, 0.65));
        const bend = 0.18 * s * u * u;
        const p = [
          c[0] + d[0] * u * 0.55 * s + w[0] * v * hw + upv[0] * bend,
          c[1] + d[1] * u * 0.55 * s + w[1] * v * hw + upv[1] * bend,
          c[2] + d[2] * u * 0.55 * s + w[2] * v * hw + upv[2] * bend
        ];
        const nn = norm([upv[0] * 0.9 + d[0] * 0.3, upv[1] * 0.9 + d[1] * 0.3, upv[2] * 0.9 + d[2] * 0.3]);
        const col = mix(P.leafDark, P.leafMid, 0.3 + 0.6 * u + R() * 0.2);
        B.add(p, p, nn, col, dBase + R() * 0.10, 0.0078 * (0.8 + R() * 0.4));
      }
    }
  }

  // ================= WRAPPING PAPER =================
  function paper(B, dBase, dSpread) {
    const R = B.R;
    const yRimBase = 0.80, yTie = -0.62, yBot = -0.94;
    const rRim = 0.94, rTie = 0.11, rBot = 0.26;
    const folds = 9, ph = 0.7;

    function rimY(th) {
      return yRimBase + 0.13 * Math.pow(Math.abs(Math.cos(th)), 1.3) + 0.028 * Math.cos(11 * th + 0.4);
    }
    function point(t, th) {
      const y0 = rimY(th);
      let y, r;
      if (t < 0.76) {
        const k = t / 0.76;
        y = y0 + (yTie - y0) * k;
        r = rRim + (rTie - rRim) * Math.pow(k, 0.92);
      } else {
        const k = (t - 0.76) / 0.24;
        y = yTie + (yBot - yTie) * k;
        r = rTie + (rBot - rTie) * Math.sin(Math.PI * k * 0.5) - 0.10 * Math.pow(k, 2.4);
      }
      const crease = 1 + 0.075 * Math.cos(folds * th + ph) + 0.028 * Math.cos(2 * folds * th + 1.1);
      r *= crease;
      return [Math.cos(th) * r, y, Math.sin(th) * r * 0.92];
    }

    const NP = 240000;
    for (let i = 0; i < NP; i++) {
      const t = Math.pow(R(), 0.85);
      const th = R() * Math.PI * 2;
      const p = point(t, th);
      const p1 = point(Math.min(1, t + 0.008), th);
      const p2 = point(t, th + 0.03);
      let nn = norm(cross([p1[0]-p[0], p1[1]-p[1], p1[2]-p[2]], [p2[0]-p[0], p2[1]-p[1], p2[2]-p[2]]));
      const outw = [Math.cos(th), 0, Math.sin(th)];
      if (dot(nn, outw) < 0) nn = [-nn[0], -nn[1], -nn[2]];

      const creaseF = 0.5 + 0.5 * Math.cos(folds * th + ph);
      let col = mix(P.paperDark, P.paperMid, 0.16 + 0.66 * creaseF);
      col = mix(col, P.paperLite, Math.pow(creaseF, 3.0) * 0.72 + smooth(0.0, 0.16, t) * 0.18);
      col = mix(col, P.paperDark, smooth(0.55, 1.0, t) * 0.30);
      if (R() < 0.008) col = mix(col, P.paperLite, 0.55);

      const size = 0.0158 * (0.8 + R() * 0.5);
      const delay = dBase + (1 - t) * dSpread * 0.5 + R() * dSpread * 0.5;
      B.add(p, p, nn, col, delay, size);
    }
  }

  // ================= RIBBON BOW =================
  function ribbon(B, dBase, dSpread) {
    const R = B.R;
    const knot = [0, -0.64, 0.17];

    function strip(fn, uN, wN, colFn, dSpreadLocal, sizeBase) {
      for (let i = 0; i < uN; i++) {
        const u = (i + R() * 0.9) / uN;
        for (let j = 0; j < wN; j++) {
          const w = ((j + R() * 0.9) / wN) * 2 - 1;
          const r = fn(u, w);
          if (!r) continue;
          B.add(r.p, r.p, r.n, colFn(u, w), dBase + R() * dSpreadLocal, sizeBase * (0.8 + R() * 0.4));
        }
      }
    }

    // two loops, flat ribbons standing towards the camera
    for (const side of [-1, 1]) {
      const dir = norm([side * 0.97, 0.22, 0.08]);
      const up = norm([side * -0.10, 0.97, 0.10]);
      const nrm = norm(cross(dir, up));
      const cL = [knot[0] + side * 0.150, knot[1] + 0.056, knot[2] + 0.03];
      strip((u, w) => {
        const a = u * Math.PI * 2;
        const rx = 0.150, ry = 0.098;
        const cx = Math.cos(a) * rx, cy = Math.sin(a) * ry;
        let ox = Math.cos(a) / rx, oy = Math.sin(a) / ry;
        const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy /= ol;
        const wOff = w * 0.098;
        const px = cL[0] + dir[0] * (cx + ox * wOff) + up[0] * (cy + oy * wOff);
        const py = cL[1] + dir[1] * (cx + ox * wOff) + up[1] * (cy + oy * wOff);
        const pz = cL[2] + dir[2] * (cx + ox * wOff) + up[2] * (cy + oy * wOff) + 0.05 * Math.abs(w) * Math.cos(a);
        return { p: [px, py, pz], n: nrm };
      }, 640, 24, (u, w) => {
        let col = mix(P.ribbonMd, P.ribbonLt, 0.28 + 0.72 * Math.abs(Math.sin(u * Math.PI * 2 + 0.6)));
        col = mix(col, P.ribbonMd, Math.pow(Math.abs(w), 1.2) * 0.95);
        return col;
      }, dSpread, 0.0112);
    }

    // two tails hanging down
    for (const side of [-1, 1]) {
      strip((u, w) => {
        if (u > 0.88 && Math.abs(w) < 0.42) return null;
        const px = knot[0] + side * (0.024 + 0.130 * Math.pow(u, 0.8));
        const py = knot[1] - 0.03 - 0.34 * u;
        const pz = knot[2] + 0.03 * Math.sin(u * 3.0);
        const wid = 0.082 * (1 - 0.18 * u);
        const twist = 0.45 * Math.sin(u * 2.2);
        return {
          p: [
            px + side * w * wid * Math.cos(twist),
            py + Math.abs(w) * 0.012,
            pz + w * wid * Math.sin(twist + 1.15)
          ],
          n: norm([side * 0.30, 0.06, 0.95])
        };
      }, 130, 12, (u, w) => {
        let col = mix(P.ribbonLt, P.ribbonMd, 0.20 + 0.60 * u);
        col = mix(col, P.ribbonMd, Math.pow(Math.abs(w), 2) * 0.45);
        return col;
      }, dSpread, 0.0112);
    }

    // knot
    for (let i = 0; i < 900; i++) {
      const a = R() * Math.PI * 2, b = Math.acos(2 * R() - 1), rr = 0.095 * Math.pow(R(), 0.45);
      const p = [knot[0] + Math.sin(b)*Math.cos(a)*rr, knot[1] + Math.cos(b)*rr*0.85, knot[2] + Math.sin(b)*Math.sin(a)*rr*0.75];
      B.add(p, p, norm([p[0]-knot[0], p[1]-knot[1], p[2]-knot[2]]),
            mix(P.ribbonLt, P.ribbonMd, R() * 0.55), dBase + R() * dSpread, 0.0088);
    }
  }

  // ================= BOUQUET =================
  function buildBouquet(seed) {
    const B = new Builder(seed);
    const R = B.R;

    if (!window.NO_PAPER) paper(B, 0.00, 0.45);

    // filler foliage inside the dome
    const C = [0, 1.46, 0];
    const RX = 0.96, RY = 0.74, RZ = 0.58;
    for (let i = 0; i < (window.NO_FOLIAGE ? 0 : 20000); i++) {
      const ph = Math.acos(1 - R() * 1.0) * 0.92;
      const th = R() * Math.PI * 2;
      const k = 0.55 + 0.45 * R();
      const p = [
        C[0] + Math.sin(ph) * Math.cos(th) * RX * k,
        C[1] + Math.cos(ph) * RY * k * 0.95,
        C[2] + Math.sin(ph) * Math.sin(th) * RZ * k
      ];
      const nn = norm([p[0] - C[0], p[1] - C[1], p[2] - C[2]]);
      B.add(p, p, nn, mix([0.04, 0.08, 0.05], [0.11, 0.21, 0.12], R() * 0.8), 0.15 + R() * 0.42, 0.0085 * (0.7 + R() * 0.5));
    }

    // ---- hand-placed arrangement: a tight dome of big lilies with roses between ----
    const LILIES = [
      [ 0.00, 2.00, -0.40, 0.92],
      [-0.70, 1.84, -0.16, 0.96],
      [ 0.72, 1.82, -0.16, 0.94],
      [-0.98, 1.36,  0.10, 0.90],
      [ 1.00, 1.34,  0.10, 0.89],
      [-0.40, 1.56,  0.34, 1.00],
      [ 0.42, 1.54,  0.34, 0.98],
      [-0.56, 1.06,  0.52, 0.88],
      [ 0.58, 1.04,  0.52, 0.87],
      [ 0.02, 1.24,  0.66, 1.02],
      [ 0.00, 1.86,  0.06, 0.90],
      [-0.22, 1.58,  0.24, 0.84],
      [ 0.24, 1.60,  0.26, 0.83],
      [-0.10, 1.30,  0.44, 0.80],
      [-0.42, 1.92,  0.06, 0.82]
    ];



    const ROSES = [
      [ 0.00, 1.80, -0.30, 0.66],
      [-0.36, 1.94, -0.02, 0.72],
      [ 0.40, 1.92, -0.02, 0.71],
      [-0.86, 1.60,  0.26, 0.70],
      [ 0.88, 1.58,  0.26, 0.69],
      [-0.30, 1.30,  0.58, 0.74],
      [ 0.34, 1.28,  0.58, 0.73],
      [-0.06, 1.72,  0.34, 0.62],
      [ 0.12, 1.44,  0.50, 0.60],
      [ 0.06, 2.02,  0.14, 0.62]
    ];




    const DF = (a) => [a[0] * 0.95, 1.50 + (a[1] - 1.50) * 1.14, a[2], a[3]];
    for (const f of (window.NO_LILIES ? [] : LILIES.map(DF))) {
      const p = [f[0], f[1], f[2]];
      const n = norm([f[0] * 0.46, (f[1] - 1.46) * 0.40 + 0.06, 0.95]);
      lily(B, p, n, f[3] * 1.12 * (0.97 + R() * 0.10), 0.38 + R() * 0.22, 0.30);
    }
    for (const f of (window.NO_ROSES ? [] : ROSES.map(DF))) {
      const p = [f[0], f[1], f[2]];
      const n = norm([f[0] * 0.52, (f[1] - 1.46) * 0.44 + 0.08, 0.92]);
      rose(B, p, n, f[3], 0.30 + R() * 0.22, 0.28);
      roseCentre(B, p, n, f[3], 0.30 + R() * 0.10);
    }

    // a few leaves poking out around the rim of the bouquet
    for (let i = 0; i < 9; i++) {
      const th = (i / 9) * Math.PI * 2 + R() * 0.4;
      const base = [Math.cos(th) * 0.94, 0.98 + R() * 0.16, Math.sin(th) * 0.60];
      const dir = [Math.cos(th) * 0.80, -0.34 + R() * 0.30, Math.sin(th) * 0.50];
      leaf(B, base, dir, norm([-dir[2], 0.15, dir[0]]), 0.92 + R() * 0.30, 0.18 + R() * 0.3);
    }

    ribbon(B, 0.78, 0.20);

    return {
      count: B.count,
      target: new Float32Array(B.tx),
      closed: new Float32Array(B.cx),
      normal: new Float32Array(B.nx),
      color: new Float32Array(B.co),
      start: new Float32Array(B.sx),
      delay: new Float32Array(B.dl),
      size: new Float32Array(B.sz)
    };
  }

  // ================= BUTTERFLY =================
  function buildButterfly(seed) {
    const R = mulberry32(seed + 77);
    const loc = [], side = [], col = [], sz = [], dl = [];

    function push(p, s, c, size, d) {
      loc.push(p[0] * 0.60, p[1] * 0.60, p[2] * 0.60); side.push(s); col.push(c[0], c[1], c[2]); sz.push(size); dl.push(d);
    }

    // body
    for (let i = 0; i < 320; i++) {
      const t = R() * 2 - 1;
      const a = R() * Math.PI * 2;
      const r = Math.sqrt(R());
      const p = [Math.cos(a) * 0.012 * r, t * 0.075, Math.sin(a) * 0.012 * r];
      push(p, 0, mix([0.05, 0.06, 0.12], [0.25, 0.28, 0.40], R()), 0.0055, R() * 0.1);
    }
    // head + antennae
    for (let i = 0; i < 40; i++) {
      const p = [(R()-0.5)*0.02, 0.078 + R()*0.02, (R()-0.5)*0.02];
      push(p, 0, [0.10, 0.12, 0.22], 0.005, R() * 0.1);
    }

    function wing(s, up, count) {
      const nU = up ? 40 : 28, nW = up ? 14 : 10;
      for (let i = 0; i < nU; i++) {
        const u = (i + R() * 0.9) / nU;
        for (let j = 0; j < nW; j++) {
          const v = ((j + R() * 0.9) / nW) * 2 - 1;
          let x, y;
          if (up) {
            x = u * 0.30;
            const hw = 0.185 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.65) * (1 + 0.18 * u);
            y = v * hw + 0.11 * u * u + 0.02;
          } else {
            x = u * 0.22;
            const hw = 0.115 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.55)), 0.7);
            y = -0.045 - v * hw - 0.05 * u;
          }
          const z = 0.02 * Math.sin(u * 3.0) * (1 - Math.abs(v));
          const p = [s * x, y, z];
          // colour: deep at the body, bright blue in the middle, light rim
          const edge = Math.abs(v);
          let c = mix(P.bflyMid, P.bflyLite, smooth(0.45, 1.0, edge) * 0.9);
          c = mix(c, P.bflyDeep, smooth(0.25, 0.0, u) * 0.9);
          c = mix(c, P.bflyLite, smooth(0.55, 0.95, u) * 0.5);
          // veins + spots
          const vein = Math.abs(Math.sin(u * 9.0 + v * 1.5));
          if (vein < 0.10) c = mix(c, P.bflyDeep, 0.55);
          if (up && R() < 0.012) c = mix(c, [0.98, 0.98, 1.0], 0.85);
          if (!up && R() < 0.02) c = mix(c, P.bflyDeep, 0.6);
          push(p, s, c, 0.0058 * (0.8 + R() * 0.4), R() * 0.08);
        }
      }
    }
    wing(1, true, 0); wing(-1, true, 0);
    wing(1, false, 0); wing(-1, false, 0);

    return {
      count: loc.length / 3,
      local: new Float32Array(loc),
      side: new Float32Array(side),
      color: new Float32Array(col),
      size: new Float32Array(sz),
      delay: new Float32Array(dl)
    };
  }

  window.BOUQUET = {
    buildBouquet: buildBouquet,
    buildButterfly: buildButterfly,
    one: function (kind, seed) {
      const B = new Builder(seed || 5);
      if (kind === 'rose') rose(B, [0, 0, 0], [0, 0, 1], 1.2, 0.0, 0.2);
      else lily(B, [0, 0, 0], [0, 0, 1], 1.0, 0.0, 0.2);
      return {
        count: B.count,
        target: new Float32Array(B.tx), closed: new Float32Array(B.cx),
        normal: new Float32Array(B.nx), color: new Float32Array(B.co),
        start: new Float32Array(B.sx), delay: new Float32Array(B.dl),
        size: new Float32Array(B.sz)
      };
    }
  };
})();
