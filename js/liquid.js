// Superfície líquida em WebGL2: uma simulação de onda (equação da onda discreta) que
// distorce uma "cena" desenhada num canvas 2D e ganha brilho iridescente nas cristas,
// como uma película de óleo. O ponteiro deixa gotas; o movimento nunca é pré-roteirizado,
// então qualquer gesto novo simplesmente se soma às ondas que já estão correndo.

const VERT = `#version 300 es
in vec2 p;
out vec2 v_uv;
void main() { v_uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

const SIM = `#version 300 es
precision highp float;
uniform sampler2D u_state;
uniform vec2 u_texel;
uniform float u_aspect;
uniform float u_damping;
uniform vec4 u_drops[16];
uniform int u_n;
in vec2 v_uv;
out vec4 o;
void main() {
  vec2 s = texture(u_state, v_uv).rg;
  float l = texture(u_state, v_uv - vec2(u_texel.x, 0.0)).r;
  float r = texture(u_state, v_uv + vec2(u_texel.x, 0.0)).r;
  float d = texture(u_state, v_uv - vec2(0.0, u_texel.y)).r;
  float u = texture(u_state, v_uv + vec2(0.0, u_texel.y)).r;
  float nx = ((l + r + d + u) * 0.5 - s.g) * u_damping;
  for (int i = 0; i < 16; i++) {
    if (i >= u_n) break;
    vec2 dv = v_uv - u_drops[i].xy;
    dv.x *= u_aspect;
    float k = 1.0 - smoothstep(0.0, u_drops[i].z, length(dv));
    nx += u_drops[i].w * k * k;
  }
  o = vec4(nx, s.r, 0.0, 1.0);
}`;

const RENDER = `#version 300 es
precision highp float;
uniform sampler2D u_state;
uniform sampler2D u_scene;
uniform vec2 u_texel;
uniform float u_time;
uniform float u_refract;
uniform float u_sheen;
in vec2 v_uv;
out vec4 o;
void main() {
  float h = texture(u_state, v_uv).r;
  float l = texture(u_state, v_uv - vec2(u_texel.x, 0.0)).r;
  float r = texture(u_state, v_uv + vec2(u_texel.x, 0.0)).r;
  float d = texture(u_state, v_uv - vec2(0.0, u_texel.y)).r;
  float u = texture(u_state, v_uv + vec2(0.0, u_texel.y)).r;
  vec2 g = vec2(r - l, u - d);
  vec3 n = normalize(vec3(-g, 0.08));
  vec2 off = n.xy * u_refract;
  vec3 col;
  col.r = texture(u_scene, v_uv + off * 1.12).r;
  col.g = texture(u_scene, v_uv + off).g;
  col.b = texture(u_scene, v_uv + off * 0.88).b;
  float slope = clamp(length(g) * 5.0, 0.0, 1.0);
  // Película fina: a cor muda com a "espessura" (altura) e com a inclinação.
  vec3 film = 0.55 + 0.45 * cos(6.28318 * (vec3(0.02, 0.30, 0.58) + h * 1.6 + slope * 0.9 + u_time * 0.02));
  film = mix(film, vec3(0.55, 0.95, 0.86), 0.18);
  col += film * slope * u_sheen;
  vec3 L = normalize(vec3(-0.45, 0.65, 1.0));
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 70.0);
  col += vec3(spec) * 0.45 * smoothstep(0.0, 0.25, slope);
  o = vec4(col, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
  return s;
}
function program(gl, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    const name = info.name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ drawScene: (ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number) => void,
 *           refract?: number, sheen?: number, damping?: number, simScale?: number, idle?: boolean }} opts
 */
export function createLiquid(canvas, opts) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;

  let sim, render;
  try { sim = program(gl, SIM); render = program(gl, RENDER); } catch (e) { return null; }

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const sceneCanvas = document.createElement('canvas');
  const sceneCtx = sceneCanvas.getContext('2d');
  const sceneTex = gl.createTexture();

  let targets = [];
  let simW = 2, simH = 2, cssW = 1, cssH = 1, dpr = 1;
  let read = 0;
  const drops = [];
  const refract = opts.refract ?? 0.03;
  const sheen = opts.sheen ?? 0.55;
  const damping = opts.damping ?? 0.976;
  const simScale = opts.simScale ?? 2.6;

  function makeTarget(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return ok ? { tex, fb } : null;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    cssW = Math.max(1, rect.width); cssH = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const nw = Math.max(120, Math.min(720, Math.round(cssW / simScale)));
    const nh = Math.max(80, Math.round(nw * cssH / cssW));
    if (nw !== simW || nh !== simH) {
      targets.forEach(t => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); });
      simW = nw; simH = nh;
      targets = [makeTarget(simW, simH), makeTarget(simW, simH)];
      if (!targets[0] || !targets[1]) throw new Error('fbo');
    }
    redrawScene();
  }

  function redrawScene() {
    sceneCanvas.width = canvas.width;
    sceneCanvas.height = canvas.height;
    sceneCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    opts.drawScene(sceneCtx, cssW, cssH, dpr);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sceneCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (!running) draw(performance.now());
  }

  /** Gota em coordenadas CSS do canvas. radius em px, strength ~0.02–0.4 */
  function drop(x, y, radius = 26, strength = 0.12) {
    if (drops.length >= 16) drops.shift();
    drops.push([x / cssW, 1 - y / cssH, radius / cssH, strength]);
    wake();
  }

  const dropData = new Float32Array(64);
  function step() {
    const src = targets[read], dst = targets[1 - read];
    gl.useProgram(sim.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, simW, simH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(sim.u.u_state, 0);
    gl.uniform2f(sim.u.u_texel, 1 / simW, 1 / simH);
    gl.uniform1f(sim.u.u_aspect, cssW / cssH);
    gl.uniform1f(sim.u.u_damping, damping);
    const n = drops.length;
    dropData.fill(0);
    drops.forEach((d, i) => dropData.set(d, i * 4));
    gl.uniform4fv(sim.u.u_drops, dropData);
    gl.uniform1i(sim.u.u_n, n);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    drops.length = 0;
    read = 1 - read;
  }

  function draw(now) {
    gl.useProgram(render.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets[read].tex);
    gl.uniform1i(render.u.u_state, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.uniform1i(render.u.u_scene, 1);
    gl.uniform2f(render.u.u_texel, 1 / simW, 1 / simH);
    gl.uniform1f(render.u.u_time, now / 1000);
    gl.uniform1f(render.u.u_refract, refract);
    gl.uniform1f(render.u.u_sheen, sheen);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // Laço: só roda enquanto há energia nas ondas (ou gotas novas). Parado, não gasta bateria.
  let running = false, visible = true, last = 0, quietFrames = 0, energyHint = 0;
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const steps = Math.max(1, Math.min(4, Math.round(dt * 150)));
    const hadDrops = drops.length > 0;
    for (let i = 0; i < steps; i++) step();
    draw(now);
    energyHint = hadDrops ? 1 : energyHint * Math.pow(damping, steps * 1.5);
    quietFrames = energyHint < 0.002 ? quietFrames + 1 : 0;
    if (quietFrames > 30) { running = false; return; }
    requestAnimationFrame(frame);
  }
  function wake() {
    if (running || !visible) return;
    running = true; quietFrames = 0; energyHint = 1; last = performance.now();
    requestAnimationFrame(frame);
  }

  // Ponteiro: gotas ao longo do caminho, mais fortes quanto mais rápido o gesto.
  let lastPt = null;
  function onMove(e) {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) { lastPt = null; return; }
    const t = performance.now();
    if (lastPt) {
      const dx = x - lastPt.x, dy = y - lastPt.y;
      const dist = Math.hypot(dx, dy);
      const speed = dist / Math.max(8, t - lastPt.t); // px/ms
      const strength = Math.min(0.16, 0.025 + speed * 0.05);
      const n = Math.min(4, Math.ceil(dist / 22));
      for (let i = 1; i <= n; i++) drop(lastPt.x + dx * i / n, lastPt.y + dy * i / n, 22, strength / n * 1.4);
    }
    lastPt = { x, y, t };
  }
  function onDown(e) {
    const r = canvas.getBoundingClientRect();
    drop(e.clientX - r.left, e.clientY - r.top, 36, 0.28);
  }
  const target = opts.eventTarget || canvas;
  target.addEventListener('pointermove', onMove, { passive: true });
  target.addEventListener('pointerdown', onDown, { passive: true });
  target.addEventListener('pointerleave', () => { lastPt = null; }, { passive: true });

  // Gotas ocasionais em repouso, em intervalos irregulares (nunca um pulso regular e lento).
  let idleTimer = 0;
  function scheduleIdle() {
    if (!opts.idle) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (visible && !document.hidden) drop(cssW * (0.15 + Math.random() * 0.7), cssH * (0.15 + Math.random() * 0.6), 26, 0.07);
      scheduleIdle();
    }, 3200 + Math.random() * 3600);
  }
  scheduleIdle();

  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) wake(); }, { threshold: 0 });
  io.observe(canvas);
  let rt = 0;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(rt); rt = requestAnimationFrame(() => { try { resize(); } catch (e) { /* mantém o último quadro */ } }); });
  ro.observe(canvas);

  resize();
  draw(performance.now());
  return { drop, redrawScene, resize, get size() { return { w: cssW, h: cssH }; } };
}
