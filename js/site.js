import { createLiquid } from './liquid.js';

const root = document.documentElement;
root.classList.add('js', 'is-loading');
const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = mqReduce.matches;
mqReduce.addEventListener?.('change', e => { reduced = e.matches; root.classList.toggle('reduced', reduced); });
root.classList.toggle('reduced', reduced);
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;

/* =====================================================================
   Molas (Apple: resposta + amortecimento, em vez de duração).
   Sempre partem do valor atual e herdam a velocidade: dá para
   interromper e redirecionar a qualquer momento sem "parede de tijolo".
   ===================================================================== */
class Spring {
  constructor(value, { response = 0.4, damping = 1, epsilon = 0.01 } = {}) {
    this.value = value; this.target = value; this.velocity = 0; this.epsilon = epsilon;
    this.configure(response, damping);
  }
  configure(response, damping) {
    this.k = Math.pow((2 * Math.PI) / response, 2);
    this.c = (4 * Math.PI * damping) / response;
  }
  step(dt) {
    const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
    for (let i = 0; i < n; i++) {
      const f = -this.k * (this.value - this.target) - this.c * this.velocity;
      this.velocity += f * h;
      this.value += this.velocity * h;
    }
    if (this.settled) { this.value = this.target; this.velocity = 0; }
  }
  get settled() { return Math.abs(this.velocity) < this.epsilon && Math.abs(this.value - this.target) < this.epsilon; }
}
const active = new Set();
let loopOn = false, lastT = 0;
function animate(fn) { active.add(fn); if (!loopOn) { loopOn = true; lastT = performance.now(); requestAnimationFrame(tick); } }
function tick(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  for (const fn of [...active]) if (fn(dt) === false) active.delete(fn);
  if (active.size) requestAnimationFrame(tick); else loopOn = false;
}

/* =====================================================================
   Hero: o nome é desenhado dentro do líquido, na posição exata do <h1>.
   ===================================================================== */
const hero = document.querySelector('.hero');
const heroCanvas = hero.querySelector('.liquid');
const heroLines = [...hero.querySelectorAll('.hero-line')];

function drawHeroScene(ctx, w, h) {
  const g1 = ctx.createRadialGradient(w * 0.82, h * 0.18, 0, w * 0.82, h * 0.18, Math.max(w, h) * 0.6);
  g1.addColorStop(0, 'rgba(52, 97, 255, 0.55)'); g1.addColorStop(1, 'rgba(52, 97, 255, 0)');
  const g2 = ctx.createRadialGradient(w * 0.08, h * 0.92, 0, w * 0.08, h * 0.92, Math.max(w, h) * 0.5);
  g2.addColorStop(0, 'rgba(80, 220, 190, 0.2)'); g2.addColorStop(1, 'rgba(80, 220, 190, 0)');
  ctx.fillStyle = '#0B1A3A'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = g1; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);
  // Linhas finas de "maré", bem discretas: dão textura para a refração aparecer.
  ctx.strokeStyle = 'rgba(167, 180, 209, 0.07)'; ctx.lineWidth = 1;
  for (let y = 24; y < h; y += 28) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  const base = canvasRectOf(heroCanvas);
  for (const line of heroLines) {
    const r = line.getBoundingClientRect();
    const cs = getComputedStyle(line);
    const size = parseFloat(cs.fontSize);
    ctx.save();
    ctx.font = `${cs.fontWeight} ${size}px "Bricolage Grotesque"`;
    if ('fontStretch' in ctx) ctx.fontStretch = 'condensed';
    if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing;
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(line.textContent);
    const asc = m.fontBoundingBoxAscent ?? size * 0.92, desc = m.fontBoundingBoxDescent ?? size * 0.25;
    const x = r.left - base.left, y = r.top - base.top + (r.height - (asc + desc)) / 2 + asc;
    const sx = m.width > 0 ? r.width / m.width : 1;
    ctx.translate(x, y); ctx.scale(sx, 1);
    const grad = ctx.createLinearGradient(0, -asc, 0, desc);
    grad.addColorStop(0, '#FBFCFE'); grad.addColorStop(1, '#C9D6FF');
    ctx.fillStyle = grad;
    ctx.fillText(line.textContent, 0, 0);
    ctx.restore();
  }
}
function canvasRectOf(c) { return c.getBoundingClientRect(); }

let heroLiquid = null;
async function startHero() {
  try { await document.fonts.load('800 100px "Bricolage Grotesque"'); } catch (e) { /* usa a fonte do sistema */ }
  if (!reduced) {
    try { heroLiquid = createLiquid(heroCanvas, { drawScene: drawHeroScene, refract: 0.032, sheen: 0.6, idle: true, eventTarget: hero }); }
    catch (e) { heroLiquid = null; }
  }
  if (heroLiquid) {
    root.classList.add('has-liquid');
    // Momento de entrada: o nome "emerge" com uma fileira de gotas, da esquerda para a direita.
    const { w, h } = heroLiquid.size;
    const base = heroCanvas.getBoundingClientRect();
    heroLines.forEach((line, li) => {
      const r = line.getBoundingClientRect();
      for (let i = 0; i < 6; i++) {
        setTimeout(() => heroLiquid.drop(r.left - base.left + r.width * (i + 0.5) / 6, r.top - base.top + r.height * 0.55, Math.min(w, h) * 0.04, 0.13), 120 + li * 160 + i * 90);
      }
    });
    document.fonts.ready.then(() => heroLiquid.redrawScene());
  } else {
    root.classList.add('no-liquid');
  }
  requestAnimationFrame(() => setTimeout(() => root.classList.remove('is-loading'), heroLiquid ? 450 : 50));
}
startHero();

/* =====================================================================
   Contato: o mesmo líquido, sem texto na cena, reage ao ponteiro.
   ===================================================================== */
const contact = document.querySelector('.contact');
const contactCanvas = contact.querySelector('.liquid');
if (!reduced) {
  try {
    createLiquid(contactCanvas, {
      eventTarget: contact, refract: 0.05, sheen: 0.7, simScale: 3.4,
      drawScene(ctx, w, h) {
        ctx.fillStyle = '#0B1A3A'; ctx.fillRect(0, 0, w, h);
        const g = ctx.createRadialGradient(w * 0.15, h * 0.2, 0, w * 0.15, h * 0.2, Math.max(w, h) * 0.65);
        g.addColorStop(0, 'rgba(52,97,255,.5)'); g.addColorStop(1, 'rgba(52,97,255,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        const g2 = ctx.createRadialGradient(w * 0.9, h * 0.85, 0, w * 0.9, h * 0.85, Math.max(w, h) * 0.5);
        g2.addColorStop(0, 'rgba(197,155,255,.22)'); g2.addColorStop(1, 'rgba(197,155,255,0)');
        ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(167,180,209,.08)';
        for (let x = 0; x < w; x += 34) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      },
    });
  } catch (e) { /* fundo estático em CSS */ }
}

/* =====================================================================
   Navegação: tom claro/escuro conforme a seção embaixo dela e uma
   pílula que desliza com mola até o link da seção atual.
   ===================================================================== */
const nav = document.querySelector('.nav');
const navLinks = [...nav.querySelectorAll('.nav-links a')];
const pill = nav.querySelector('.nav-pill');
const toned = [...document.querySelectorAll('[data-tone]')].filter(el => el.matches('header, section, article'));
function updateTone() {
  const y = nav.getBoundingClientRect().bottom - 8;
  let tone = 'dark';
  for (const el of toned) { const r = el.getBoundingClientRect(); if (r.top <= y && r.bottom > y) tone = el.dataset.tone; }
  nav.classList.toggle('is-light', tone === 'light');
}
const pillX = new Spring(0, { response: 0.35 }), pillW = new Spring(0, { response: 0.35 }), pillO = new Spring(0, { response: 0.3, epsilon: 0.002 });
let pillAnimating = false;
function movePill(link) {
  navLinks.forEach(a => a === link ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  const box = nav.querySelector('.nav-links').getBoundingClientRect();
  if (link) {
    const r = link.getBoundingClientRect();
    if (pillO.value < 0.05) { pillX.value = r.left - box.left; pillW.value = r.width; }
    pillX.target = r.left - box.left; pillW.target = r.width; pillO.target = 1;
  } else pillO.target = 0;
  if (reduced) { pillX.value = pillX.target; pillW.value = pillW.target; pillO.value = pillO.target; paintPill(); return; }
  if (!pillAnimating) {
    pillAnimating = true;
    animate(dt => { pillX.step(dt); pillW.step(dt); pillO.step(dt); paintPill(); const done = pillX.settled && pillW.settled && pillO.settled; if (done) pillAnimating = false; return !done; });
  }
}
function paintPill() { pill.style.transform = `translateX(${pillX.value}px)`; pill.style.width = `${pillW.value}px`; pill.style.opacity = pillO.value; }
const sectionsForNav = navLinks.map(a => document.querySelector(a.getAttribute('href')));
function updateActive() {
  const mid = innerHeight * 0.35;
  let current = null;
  sectionsForNav.forEach((s, i) => { if (!s) return; const r = s.getBoundingClientRect(); if (r.top <= mid && r.bottom > mid) current = navLinks[i]; });
  if (current !== updateActive.last) { updateActive.last = current; movePill(current); }
}
let scrollQueued = false;
addEventListener('scroll', () => { if (scrollQueued) return; scrollQueued = true; requestAnimationFrame(() => { scrollQueued = false; updateTone(); updateActive(); parallax(); flowFromScroll(); }); }, { passive: true });
addEventListener('resize', () => { updateTone(); updateActive.last = undefined; updateActive(); });

/* =====================================================================
   Títulos que "escorrem" para a largura cheia ao entrar na tela,
   e números que contam até o valor (uma vez só).
   ===================================================================== */
const seen = new IntersectionObserver(entries => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    en.target.classList.add('is-in');
    if (en.target.matches('.num')) countUp(en.target);
    seen.unobserve(en.target);
  }
}, { rootMargin: '0px 0px -12% 0px', threshold: 0.2 });
document.querySelectorAll('.h-sec, .num').forEach(el => seen.observe(el));

const fmt = new Intl.NumberFormat('pt-BR');
function countUp(el) {
  const to = Number(el.dataset.count), suffix = el.dataset.suffix || '';
  if (reduced) { el.textContent = fmt.format(to) + suffix; return; }
  const s = new Spring(0, { response: 1.1, damping: 1, epsilon: 0.5 });
  s.target = to;
  animate(dt => { s.step(dt); el.textContent = fmt.format(Math.round(s.value)) + suffix; return !s.settled; });
}

/* =====================================================================
   Estudos de caso: cada etapa do texto troca a tela do quadro.
   ===================================================================== */
const cases = [...document.querySelectorAll('.case')];
for (const cs of cases) {
  const steps = [...cs.querySelectorAll('.step')];
  const frame = cs.querySelector('.frame');
  const shots = [...frame.querySelectorAll('.shot')];
  const title = frame.querySelector('.frame-title');
  let current = 0;
  const setShot = (i) => {
    if (i === current || !shots[i]) return;
    shots[current].classList.remove('is-active');
    shots[i].classList.add('is-active');
    current = i;
    title.style.opacity = 0;
    setTimeout(() => { title.textContent = shots[i].dataset.title || ''; title.style.opacity = 1; }, reduced ? 0 : 180);
  };
  const io = new IntersectionObserver(entries => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      steps.forEach(s => s.classList.toggle('is-active', s === en.target));
      setShot(Number(en.target.dataset.shot || 0));
    }
  }, { rootMargin: '-48% 0px -48% 0px', threshold: 0 });
  steps.forEach(s => io.observe(s));
  steps[0]?.classList.add('is-active');

  // Inclinação leve seguindo o ponteiro (mola, interrompível).
  if (finePointer && !reduced) {
    const rx = new Spring(0, { response: 0.5, epsilon: 0.001 }), ry = new Spring(0, { response: 0.5, epsilon: 0.001 });
    let on = false;
    const run = () => { if (on) return; on = true; animate(dt => { rx.step(dt); ry.step(dt); frame.style.transform = `perspective(1400px) rotateX(${rx.value}deg) rotateY(${ry.value}deg)`; const done = rx.settled && ry.settled; if (done) on = false; return !done; }); };
    frame.addEventListener('pointermove', e => { const r = frame.getBoundingClientRect(); ry.target = ((e.clientX - r.left) / r.width - 0.5) * 5; rx.target = -((e.clientY - r.top) / r.height - 0.5) * 4; run(); });
    frame.addEventListener('pointerleave', () => { rx.target = 0; ry.target = 0; run(); });
  }

  // Abrir a tela ampliada: a partir da imagem visível (ou do celular).
  const open = (img) => openLightbox(img, [...shots.filter((s, i, a) => a.findIndex(o => o.src === s.src) === i), ...frame.querySelectorAll('.phone')]);
  frame.querySelector('.frame-view').addEventListener('click', () => open(shots[current]));
  frame.querySelector('.frame-zoom').addEventListener('click', () => open(shots[current]));
  frame.querySelector('.phone')?.addEventListener('click', e => open(e.currentTarget));
}

// Parallax do celular: sobe um pouco mais rápido que o quadro.
const phones = [...document.querySelectorAll('.phone')];
function parallax() {
  if (reduced) return;
  for (const p of phones) {
    const r = p.parentElement.getBoundingClientRect();
    const t = (r.top + r.height / 2 - innerHeight / 2) / innerHeight;
    p.style.transform = `translateY(${(t * -40).toFixed(1)}px)`;
  }
}

/* =====================================================================
   Tela ampliada: cresce a partir da imagem clicada e volta para ela.
   Arraste para baixo para fechar: segue o dedo 1:1, resiste para cima
   (elástico), projeta o momento ao soltar e herda a velocidade.
   ===================================================================== */
const lb = document.querySelector('.lightbox');
const lbImg = lb.querySelector('.lb-img');
const lbScrim = lb.querySelector('.lb-scrim');
const lbCaption = lb.querySelector('.lb-caption');
let lbList = [], lbIndex = 0, lbOrigin = null, lbReturnFocus = null;
const X = new Spring(0, { response: 0.42, epsilon: 0.2 });
const Y = new Spring(0, { response: 0.42, epsilon: 0.2 });
const S = new Spring(1, { response: 0.42, epsilon: 0.0005 });
const O = new Spring(0, { response: 0.35, epsilon: 0.002 });
let lbRunning = false, lbClosing = false;
const project = (v, d = 0.998) => (v / 1000) * d / (1 - d);
const rubber = (o, dim, c = 0.55) => (o * dim * c) / (dim + c * Math.abs(o));

function fitRect(nw, nh) {
  const pad = innerWidth < 700 ? 12 : 48, barH = 80;
  const scale = Math.min((innerWidth - pad * 2) / nw, (innerHeight - pad - barH) / nh);
  const w = nw * scale, h = nh * scale;
  return { left: (innerWidth - w) / 2, top: Math.max(pad, (innerHeight - barH - h) / 2), width: w, height: h };
}
function paintLb() {
  lbImg.style.transform = `translate(${X.value}px, ${Y.value}px) scale(${S.value})`;
  lbScrim.style.opacity = Math.max(0, Math.min(1, O.value));
}
function runLb(onDone) {
  if (lbRunning) { runLb.onDone = onDone; return; }
  lbRunning = true; runLb.onDone = onDone;
  animate(dt => {
    X.step(dt); Y.step(dt); S.step(dt); O.step(dt);
    // Fechando: basta chegar perto do destino (a imagem já está "em casa"); não espera o último décimo de pixel.
    const near = lbClosing && Math.abs(X.value - X.target) < 1 && Math.abs(Y.value - Y.target) < 1 && Math.abs(S.value - S.target) < 0.004 && O.value < 0.03;
    if (near) [X, Y, S, O].forEach(s => { s.value = s.target; s.velocity = 0; });
    paintLb();
    const done = near || (X.settled && Y.settled && S.settled && O.settled);
    if (done) { lbRunning = false; const f = runLb.onDone; runLb.onDone = null; f && f(); }
    return !done;
  });
}
function placeAt(rect, final) {
  // A imagem é posicionada no tamanho final; a mola anima translação + escala até lá.
  return { x: rect.left - final.left, y: rect.top - final.top, s: rect.width / final.width };
}
let finalRect = null;
function showImage(img) {
  lbImg.src = img.currentSrc || img.src;
  lbImg.alt = img.alt;
  lbCaption.textContent = `${img.closest('.frame')?.dataset.label || ''}: ${img.dataset.title || 'Celular'}`;
  const nw = img.naturalWidth || Number(img.getAttribute('width')), nh = img.naturalHeight || Number(img.getAttribute('height'));
  finalRect = fitRect(nw, nh);
  Object.assign(lbImg.style, { left: finalRect.left + 'px', top: finalRect.top + 'px', width: finalRect.width + 'px', height: finalRect.height + 'px' });
  lbImg.style.objectFit = img.classList.contains('is-detail') ? 'contain' : 'fill';
}
function openLightbox(img, list) {
  lbList = list; lbIndex = Math.max(0, list.indexOf(img)); lbOrigin = img; lbReturnFocus = document.activeElement;
  lb.hidden = false; lb.style.pointerEvents = ''; document.body.style.overflow = 'hidden';
  showImage(img);
  const from = placeAt(img.getBoundingClientRect(), finalRect);
  X.value = from.x; Y.value = from.y; S.value = from.s; O.value = 0;
  X.velocity = Y.velocity = S.velocity = O.velocity = 0;
  X.target = 0; Y.target = 0; S.target = 1; O.target = 1;
  lbClosing = false; lb.classList.add('is-open');
  if (reduced) { X.value = 0; Y.value = 0; S.value = 1; O.value = 1; paintLb(); }
  else { paintLb(); runLb(); }
  lb.querySelector('.lb-close').focus({ preventScroll: true });
}
function closeLightbox() {
  if (lb.hidden || lbClosing) return;
  lbClosing = true; lb.classList.remove('is-open');
  lb.style.pointerEvents = 'none'; // a página volta a responder na hora, enquanto a imagem ainda voa de volta
  document.body.style.overflow = '';
  // Volta para onde veio: o celular, ou o quadro do sistema (mesmo que a tela tenha mudado no caminho).
  const back = lbOrigin?.classList.contains('phone') ? lbOrigin : lbOrigin?.closest('.frame')?.querySelector('.frame-view') || null;
  const done = () => { lb.hidden = true; lbClosing = false; lbReturnFocus?.focus?.({ preventScroll: true }); };
  if (reduced) { done(); return; }
  if (back) {
    const to = placeAt(back.getBoundingClientRect(), finalRect);
    X.target = to.x; Y.target = to.y; S.target = to.s;
  } else { Y.target = Y.value + innerHeight * 0.6; S.target = 0.9; }
  O.target = 0;
  runLb(done);
}
function go(delta) {
  if (!lbList.length) return;
  lbIndex = (lbIndex + delta + lbList.length) % lbList.length;
  const img = lbList[lbIndex];
  lbOrigin = img;
  showImage(img);
  X.value = delta * 40; X.velocity = 0; X.target = 0; Y.value = 0; Y.target = 0; S.value = 0.97; S.target = 1;
  reduced ? (X.value = 0, S.value = 1, paintLb()) : runLb();
}
lb.querySelector('.lb-close').addEventListener('click', closeLightbox);
lb.querySelector('.lb-prev').addEventListener('click', () => go(-1));
lb.querySelector('.lb-next').addEventListener('click', () => go(1));
lbScrim.addEventListener('click', closeLightbox);
addEventListener('keydown', e => {
  if (lb.hidden) return;
  if (e.key === 'Escape') closeLightbox();
  else if (e.key === 'ArrowRight') go(1);
  else if (e.key === 'ArrowLeft') go(-1);
  else if (e.key === 'Tab') {
    const f = [...lb.querySelectorAll('button')];
    const i = f.indexOf(document.activeElement);
    e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
  }
});

// Arrastar para fechar
let drag = null;
lbImg.addEventListener('pointerdown', e => {
  if (lbClosing) return;
  lbImg.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x0: e.clientX - X.value, y0: e.clientY - Y.value, hist: [{ y: e.clientY, x: e.clientX, t: e.timeStamp }] };
  // Pega a imagem no meio do voo: congela no valor atual, sem salto.
  X.target = X.value; Y.target = Y.value; X.velocity = Y.velocity = 0;
});
lbImg.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const rawY = e.clientY - drag.y0, rawX = e.clientX - drag.x0;
  const y = rawY < 0 ? rubber(rawY, innerHeight) : rawY;
  X.value = X.target = rawX * 0.35; Y.value = Y.target = y;
  const p = Math.min(1, Math.max(0, y) / (innerHeight * 0.6));
  S.value = S.target = 1 - p * 0.18;
  O.value = O.target = 1 - p * 0.85;
  paintLb();
  drag.hist.push({ y: e.clientY, x: e.clientX, t: e.timeStamp });
  if (drag.hist.length > 6) drag.hist.shift();
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const h = drag.hist, a = h[0], b = h[h.length - 1];
  const dt = Math.max(1, b.t - a.t);
  const vy = ((b.y - a.y) / dt) * 1000, vx = ((b.x - a.x) / dt) * 1000;
  drag = null;
  const projected = Y.value + project(vy);
  if (projected > innerHeight * 0.28 && vy > -200) {
    Y.velocity = vy; X.velocity = vx * 0.35;
    closeLightbox();
  } else {
    // Volta ao centro levando a velocidade do dedo; um pouco de quique porque houve um gesto.
    [X, Y, S, O].forEach(s => s.configure(0.4, 0.82));
    X.velocity = vx * 0.35; Y.velocity = vy;
    X.target = 0; Y.target = 0; S.target = 1; O.target = 1;
    runLb(() => [X, Y, S, O].forEach(s => s.configure(0.42, 1)));
  }
}
lbImg.addEventListener('pointerup', endDrag);
lbImg.addEventListener('pointercancel', endDrag);
addEventListener('resize', () => { if (!lb.hidden && lbList[lbIndex]) { showImage(lbList[lbIndex]); X.value = X.target = 0; Y.value = Y.target = 0; S.value = S.target = 1; paintLb(); } });

/* =====================================================================
   Fluxo da IA: uma gota percorre o caminho conforme a rolagem.
   A posição segue a rolagem por mola, então rolar rápido não teleporta.
   ===================================================================== */
const flowSection = document.querySelector('.ai');
const flowPath = document.getElementById('flow-path');
const flowDrop = document.querySelector('.flow-drop');
const flowNodes = [...document.querySelectorAll('.flow .node')];
const flowLen = flowPath.getTotalLength();
flowPath.style.strokeDasharray = `${flowLen}`;
flowPath.style.strokeDashoffset = `${flowLen}`;
const flowS = new Spring(0, { response: 0.6, epsilon: 0.0005 });
let flowOn = false;
function paintFlow(p) {
  const pt = flowPath.getPointAtLength(p * flowLen);
  flowDrop.setAttribute('cx', pt.x.toFixed(1)); flowDrop.setAttribute('cy', pt.y.toFixed(1));
  flowPath.style.strokeDashoffset = `${(1 - p) * flowLen}`;
  flowNodes.forEach(n => n.classList.toggle('is-lit', p >= Number(n.dataset.at) - 0.005));
}
const flowFigure = document.querySelector('.ai-flow');
function flowFromScroll() {
  // No desktop o fluxo fica fixo ao lado do texto: o avanço segue a seção inteira.
  // No celular ele vem depois do texto: o avanço segue o próprio desenho passando pela tela.
  const sticky = getComputedStyle(flowFigure).position === 'sticky';
  const r = (sticky ? flowSection : flowFigure).getBoundingClientRect();
  const p = sticky
    ? Math.min(1, Math.max(0, (innerHeight * 0.75 - r.top) / (r.height * 0.85)))
    : Math.min(1, Math.max(0, (innerHeight * 0.7 - r.top) / (r.height * 0.75)));
  flowS.target = p;
  if (reduced) { flowS.value = p; paintFlow(p); return; }
  if (!flowOn) { flowOn = true; animate(dt => { flowS.step(dt); paintFlow(flowS.value); if (flowS.settled) flowOn = false; return !flowS.settled; }); }
}

/* =====================================================================
   Copiar e-mail, com retorno na própria etiqueta do botão.
   ===================================================================== */
document.querySelectorAll('.copy').forEach(btn => btn.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(btn.dataset.copy); btn.textContent = 'E-mail copiado'; }
  catch (e) { btn.textContent = 'Não deu para copiar: selecione o e-mail'; }
  setTimeout(() => { btn.textContent = 'Copiar e-mail'; }, 2200);
}));
document.querySelectorAll('.year').forEach(el => { el.textContent = String(new Date().getFullYear()); });

updateTone(); updateActive(); parallax(); flowFromScroll();
