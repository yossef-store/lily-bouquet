/* WebGL renderer: assembles the point cloud into a bouquet, blooms it, sways it. */
(function () {
  'use strict';

  const canvas = document.getElementById('c');
  const hint = document.getElementById('hint');
  const fail = document.getElementById('fail');

  const gl = canvas.getContext('webgl', {
    antialias: false, alpha: false, depth: true,
    premultipliedAlpha: false, powerPreference: 'high-performance',
    preserveDrawingBuffer: true
  }) || canvas.getContext('experimental-webgl');

  if (!gl) { fail.style.display = 'grid'; canvas.style.display = 'none'; return; }

  const FOV = 40 * Math.PI / 180;
  const TAN = Math.tan(FOV / 2);

  // ---------- shaders ----------
  const VS_MAIN = `
  precision highp float;
  attribute vec3 aTarget;
  attribute vec3 aClosed;
  attribute vec3 aNormal;
  attribute vec3 aColor;
  attribute vec3 aStart;
  attribute float aDelay;
  attribute float aSize;

  uniform mat4 uProjView;
  uniform mat4 uView;
  uniform mat3 uRot;
  uniform float uTime;
  uniform float uPixel;
  uniform vec3 uCam;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float asmT = clamp((uTime - 0.04 - min(aDelay, 1.15) * 0.34) / 0.60, 0.0, 1.0);
    float e = 1.0 - pow(1.0 - asmT, 3.0);

    float bloomT = clamp((uTime - 0.70 - aDelay * 0.26) / 0.50, 0.0, 1.0);
    float eb = bloomT * bloomT * (3.0 - 2.0 * bloomT);
    vec3 bud = mix(aClosed, aTarget, eb);

    vec3 drift = aStart + vec3(
      sin(uTime * 0.70 + aDelay * 23.0),
      cos(uTime * 0.55 + aDelay * 17.0),
      sin(uTime * 0.63 + aDelay * 11.0)) * 0.22;

    vec3 p = mix(drift, bud, e);
    float arc = e * (1.0 - e) * 4.0;
    p += vec3(sin(aDelay * 41.0 + p.y * 2.0),
              cos(aDelay * 33.0 + p.x * 2.0),
              sin(aDelay * 29.0)) * arc * 0.085;

    p = uRot * p;

    vec4 vp = uView * vec4(p, 1.0);
    gl_Position = uProjView * vec4(p, 1.0);
    gl_PointSize = aSize * uPixel / max(0.05, -vp.z);

    vec3 n = normalize(uRot * aNormal);
    vec3 L1 = normalize(vec3(0.52, 0.82, 0.74));
    vec3 L2 = normalize(vec3(-0.70, -0.18, 0.60));
    float d1 = max(0.0, dot(n, L1));
    float d2 = max(0.0, dot(n, L2));
    vec3 V = normalize(uCam - p);
    float rim = pow(1.0 - max(0.0, dot(n, V)), 2.6);

    vec3 col = aColor * (0.40 + 0.95 * d1 + 0.26 * d2);
    col += aColor * rim * 0.38;
    vColor = col;
    vAlpha = smoothstep(0.0, 0.30, asmT);
  }`;

  const VS_BFLY = `
  precision highp float;
  attribute vec3 aLocal;
  attribute float aSide;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aDelay;

  uniform mat4 uProjView;
  uniform mat4 uView;
  uniform float uTime;
  uniform float uPixel;
  uniform vec3 uCam;
  uniform vec3 uBase;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float appear = clamp((uTime - 3.05 - aDelay * 0.5) / 0.85, 0.0, 1.0);

    float flap = sin(uTime * 6.0 + 0.7) * 0.92 + 0.10;
    float ang = aSide * flap * 0.80;
    float ca = cos(ang), sa = sin(ang);
    vec3 p = aLocal;
    p = vec3(p.x * ca + p.z * sa, p.y, -p.x * sa + p.z * ca);

    // hover path
    vec3 off = vec3(
      sin(uTime * 0.55) * 0.10 + sin(uTime * 1.7) * 0.012,
      sin(uTime * 0.83) * 0.055 + cos(uTime * 1.9) * 0.010,
      cos(uTime * 0.47) * 0.09);
    vec3 pos = uBase + p + off;

    vec4 vp = uView * vec4(pos, 1.0);
    gl_Position = uProjView * vec4(pos, 1.0);
    gl_PointSize = aSize * uPixel / max(0.05, -vp.z);

    vec3 n = normalize(vec3(p.x * 0.25, p.y * 0.25, 0.94));
    vec3 V = normalize(uCam - pos);
    float lam = 0.55 + 0.45 * max(0.0, dot(n, normalize(vec3(0.3, 0.6, 0.8))));
    float rim = pow(1.0 - max(0.0, dot(n, V)), 2.0);
    vColor = aColor * (0.95 + 0.75 * lam) + vec3(0.22, 0.38, 0.62) * rim * 0.55;
    vAlpha = appear;
  }`;

  const FS = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float r2 = dot(d, d);
    if (r2 > 0.25) discard;
    float a = smoothstep(0.25, 0.06, r2);
    gl_FragColor = vec4(vColor, vAlpha * a);
  }`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'shader error');
    }
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || 'link error');
    }
    return p;
  }

  let progMain, progBfly, main = null, bfly = null;
  try {
    progMain = program(VS_MAIN, FS);
    progBfly = program(VS_BFLY, FS);
  } catch (err) {
    fail.style.display = 'grid';
    canvas.style.display = 'none';
    return;
  }

  // ---------- matrices ----------
  function perspective(out, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
    out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
    out[8] = 0; out[9] = 0; out[10] = (far + near) * nf; out[11] = -1;
    out[12] = 0; out[13] = 0; out[14] = 2 * far * near * nf; out[15] = 0;
    return out;
  }
  function lookAt(out, eye, center, up) {
    let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }
  function mul4(out, a, b) {
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        out[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3];
      }
    }
    return out;
  }

  // ---------- buffers ----------
  function attrib(prog, data, name, size) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, name);
    return { buf: buf, loc: loc, size: size };
  }

  function upload(prog, g) {
    return {
      count: g.count,
      aTarget: attrib(prog, g.target, 'aTarget', 3),
      aClosed: attrib(prog, g.closed, 'aClosed', 3),
      aNormal: attrib(prog, g.normal, 'aNormal', 3),
      aColor: attrib(prog, g.color, 'aColor', 3),
      aStart: attrib(prog, g.start, 'aStart', 3),
      aDelay: attrib(prog, g.delay, 'aDelay', 1),
      aSize: attrib(prog, g.size, 'aSize', 1)
    };
  }

  const U = {
    uProjView: null, uView: null, uRot: null, uTime: null, uPixel: null, uCam: null, uBase: null
  };

  function build() {
    main = upload(progMain, window.BOUQUET.buildBouquet(20261221));
    const b = window.BOUQUET.buildButterfly(20261221);
    bfly = {
      count: b.count,
      aLocal: attrib(progBfly, b.local, 'aLocal', 3),
      aSide: attrib(progBfly, b.side, 'aSide', 1),
      aColor: attrib(progBfly, b.color, 'aColor', 3),
      aSize: attrib(progBfly, b.size, 'aSize', 1),
      aDelay: attrib(progBfly, b.delay, 'aDelay', 1)
    };
  }

  function bindAttribs(list) {
    for (const k in list) {
      if (k === 'count') continue;
      const a = list[k];
      if (a.loc < 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, a.buf);
      gl.enableVertexAttribArray(a.loc);
      gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, 0, 0);
    }
  }
  function unbindAttribs(prog, list) {
    for (const k in list) {
      if (k === 'count') continue;
      const a = list[k];
      if (a.loc < 0) continue;
      gl.disableVertexAttribArray(a.loc);
    }
  }

  // ---------- sizing ----------
  let W = 1, H = 1, dpr = 1, baseDist = 7.5;
  const BQ_W = 2.24, BQ_H = 3.74;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, canvas.clientWidth || window.innerWidth);
    H = Math.max(1, canvas.clientHeight || window.innerHeight);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const aspect = W / H;
    baseDist = Math.max(BQ_H / (2 * TAN), BQ_W / (2 * TAN * aspect) * 0.90) * 1.01;
  }

  // ---------- animation state ----------
  let t0 = performance.now() / 1000;
  let yawUser = 0, pitchUser = 0, dragging = false, moved = 0;
  let lastX = 0, lastY = 0, downAt = 0;

  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const projView = new Float32Array(16);
  const rot = new Float32Array(9);

  function frame() {
    const now = performance.now() / 1000;
    const t = now - t0;

    // ---- camera ----
    const cyc = 16.5;
    const zIn = 0.5 - 0.5 * Math.cos(Math.PI * 2 * Math.max(0, (t - 4.6)) / cyc);
    const zoom = t < 4.6 ? 0 : zIn;
    const dist = baseDist * (1 - 0.05 * zoom) * (1 + 0.008 * Math.sin(t * 0.9));
    const target = [
      Math.sin(t * 0.13) * 0.02,
      0.76 + zoom * 0.06,
      0
    ];
    const eye = [target[0], target[1] + 0.06, target[2] + dist];

    perspective(proj, FOV, W / H, 0.1, 60);
    lookAt(view, eye, target, [0, 1, 0]);
    mul4(projView, proj, view);

    // ---- bouquet rotation (gentle sway + user drag) ----
    const yaw = Math.sin(t * 0.33) * 0.17 + yawUser;
    const pitch = Math.sin(t * 0.24 + 0.7) * 0.045 + pitchUser;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    // Ry * Rx
    rot[0] = cy; rot[1] = sy * sp; rot[2] = sy * cp;
    rot[3] = 0; rot[4] = cp; rot[5] = -sp;
    rot[6] = -sy; rot[7] = cy * sp; rot[8] = cy * cp;

    gl.clearColor(0.016, 0.016, 0.024, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const pixel = 0.5 * canvas.height / TAN;

    // ---- bouquet ----
    gl.useProgram(progMain);
    const uP = gl.getUniformLocation.bind(gl);
    gl.uniformMatrix4fv(gl.getUniformLocation(progMain, 'uProjView'), false, projView);
    gl.uniformMatrix4fv(gl.getUniformLocation(progMain, 'uView'), false, view);
    gl.uniformMatrix3fv(gl.getUniformLocation(progMain, 'uRot'), false, rot);
    gl.uniform1f(gl.getUniformLocation(progMain, 'uTime'), t);
    gl.uniform1f(gl.getUniformLocation(progMain, 'uPixel'), pixel);
    gl.uniform3fv(gl.getUniformLocation(progMain, 'uCam'), new Float32Array(eye));
    bindAttribs(main);
    gl.drawArrays(gl.POINTS, 0, main.count);
    unbindAttribs(progMain, main);

    // ---- butterfly ----
    gl.useProgram(progBfly);
    gl.uniformMatrix4fv(gl.getUniformLocation(progBfly, 'uProjView'), false, projView);
    gl.uniformMatrix4fv(gl.getUniformLocation(progBfly, 'uView'), false, view);
    gl.uniform1f(gl.getUniformLocation(progBfly, 'uTime'), t);
    gl.uniform1f(gl.getUniformLocation(progBfly, 'uPixel'), pixel);
    gl.uniform3fv(gl.getUniformLocation(progBfly, 'uCam'), new Float32Array(eye));
    gl.uniform3fv(gl.getUniformLocation(progBfly, 'uBase'), new Float32Array([0.62, 2.14, 1.04]));
    bindAttribs(bfly);
    gl.drawArrays(gl.POINTS, 0, bfly.count);
    unbindAttribs(progBfly, bfly);

    // hint after the first assembly
    if (t > 9 && t < 13) hint.classList.add('show');
    else hint.classList.remove('show');

    requestAnimationFrame(frame);
  }

  // ---------- input ----------
  function onDown(e) {
    dragging = true; moved = 0;
    lastX = e.clientX; lastY = e.clientY;
    downAt = performance.now();
  }
  function onMove(e) {
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 6) {
      yawUser += dx * 0.007;
      pitchUser = Math.max(-0.35, Math.min(0.35, pitchUser + dy * 0.004));
    }
  }
  function onUp() {
    if (!dragging) return;
    dragging = false;
    if (moved < 8 && performance.now() - downAt < 600) {
      t0 = performance.now() / 1000;   // replay the assembly
      hint.classList.remove('show');
    }
  }

  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 250); });

  // ---------- go ----------
  resize();
  build();
  const qp = new URLSearchParams(location.search);
  if (qp.has('t')) t0 = performance.now() / 1000 - parseFloat(qp.get('t'));
  requestAnimationFrame(frame);

  // tiny hook for automated screenshots
  window.__bouquet = {
    replay: function () { t0 = performance.now() / 1000; },
    at: function (sec) { t0 = performance.now() / 1000 - sec; }
  };
})();
