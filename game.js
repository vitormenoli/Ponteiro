/* PONTEIRO — jogo de timing com um toque. HTML + CSS + JS puro, sem dependências. */
(() => {
  'use strict';

  // ---------- Configuração (ajuste de balanceamento aqui) ----------
  const CFG = {
    SHARE_URL: '',            // link público do jogo; se vazio, usa o endereço atual (quando for http/https)
    SPEED0: 150,              // °/s no início
    SPEED_MULT: 1.035,        // +3,5% por acerto
    SPEED_MAX: 420,           // °/s
    WIDTH0: 80,               // largura inicial da zona (°)
    WIDTH_STEP: 1.5,          // −1,5° por acerto
    WIDTH_MIN: 20,
    TOL_MS: 40,               // tolerância de latência do toque
    TOL_MAX_DEG: 8,           // teto da tolerância em graus (evita zona efetiva enorme em alta velocidade)
    PERFECT_FRAC: 0.125,      // metade dos 25% centrais
    REACTION_S: 0.28,         // tempo mínimo até a borda da próxima zona
    FAKE_FROM: 12, FAKE_EVERY: 5,
    GOLD_FROM: 8, GOLD_EVERY: 7, GOLD_SCALE: 0.6, GOLD_POINTS: 5,
    BONUS_STREAK: 5, BONUS_WIDTH: 10,
    PREP_MS: 500,
    OVER_DELAY_MS: 220,
    RETRY_LOCK_MS: 350,
  };

  const K = {
    best: 'ponteiro_v1_best',
    daily: d => `ponteiro_v1_daily_${d}`,
    tries: d => `ponteiro_v1_daily_tries_${d}`,
    mute: 'ponteiro_v1_mute',
    motion: 'ponteiro_v1_reduced_motion',
  };

  // ---------- Armazenamento seguro (modo privado / bloqueado) ----------
  const store = (() => {
    const mem = {};
    let ok = true;
    try { localStorage.setItem('__ponteiro_t', '1'); localStorage.removeItem('__ponteiro_t'); }
    catch (e) { ok = false; }
    return {
      ok,
      get(k, d) {
        let v = mem[k];
        if (ok) { try { const s = localStorage.getItem(k); if (s !== null) v = s; } catch (e) { /* ignora */ } }
        return v === undefined || v === null ? d : v;
      },
      set(k, v) {
        mem[k] = String(v);
        if (ok) { try { localStorage.setItem(k, String(v)); } catch (e) { /* ignora */ } }
      },
    };
  })();
  const getNum = (k) => { const n = parseInt(store.get(k, '0'), 10); return Number.isFinite(n) && n > 0 ? n : 0; };

  // ---------- Data do desafio (fuso de São Paulo) ----------
  function todayKey() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }
  const shortDate = (key) => { const [, m, d] = key.split('-'); return `${d}/${m}`; };

  // ---------- PRNG determinístico ----------
  function hashSeed(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Áudio sintetizado (Web Audio) ----------
  const audio = {
    ctx: null,
    muted: store.get(K.mute, '0') === '1',
    ensure() {
      if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { try { this.ctx = new AC(); } catch (e) { /* sem áudio */ } } }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone(freq, dur, type = 'sine', vol = 0.14, slideTo = 0, delay = 0) {
      if (this.muted || !this.ctx) return;
      const t = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t); o.stop(t + dur + 0.03);
    },
    hit(streak) { this.tone(620 + Math.min(streak, 10) * 30, 0.08, 'triangle', 0.16); },
    perfect(streak) {
      const f = 880 * Math.pow(1.06, Math.min(streak, 12));
      this.tone(f, 0.1, 'sine', 0.16); this.tone(f * 1.5, 0.12, 'sine', 0.1, 0, 0.05);
    },
    gold() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.09, 'triangle', 0.13, 0, i * 0.05)); },
    lose() { this.tone(220, 0.35, 'sawtooth', 0.12, 70); this.tone(110, 0.3, 'square', 0.05, 60); },
    start() { this.tone(520, 0.06, 'triangle', 0.1); this.tone(780, 0.08, 'triangle', 0.1, 0, 0.07); },
  };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const el = {
    hud: $('hud'), hudBest: $('hudBest'), hudBestLabel: $('hudBestLabel'), hudMode: $('hudMode'),
    menu: $('menu'), menuBest: $('menuBest'), menuDaily: $('menuDaily'), dailyDate: $('dailyDate'),
    btnPlay: $('btnPlay'), btnDaily: $('btnDaily'), btnSound: $('btnSound'), btnMotion: $('btnMotion'),
    storageWarn: $('storageWarn'),
    pause: $('pause'),
    over: $('over'), overReason: $('overReason'), overNewBest: $('overNewBest'), overScore: $('overScore'),
    overStats: $('overStats'), overBest: $('overBest'), btnCopy: $('btnCopy'), btnMenu: $('btnMenu'),
    btnRetry: $('btnRetry'), copyMsg: $('copyMsg'), shareFallback: $('shareFallback'),
  };

  // ---------- Preferências ----------
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let reducedMotion = store.get(K.motion, mq && mq.matches ? '1' : '0') === '1';

  function syncToggles() {
    el.btnSound.textContent = audio.muted ? '🔇' : '🔊';
    el.btnSound.setAttribute('aria-pressed', String(!audio.muted));
    el.btnSound.setAttribute('aria-label', audio.muted ? 'Som desligado' : 'Som ligado');
    el.btnMotion.setAttribute('aria-pressed', String(reducedMotion));
    el.btnMotion.setAttribute('aria-label', reducedMotion ? 'Movimento reduzido ligado' : 'Movimento reduzido desligado');
    el.btnMotion.title = reducedMotion ? 'Movimento reduzido: ligado' : 'Movimento reduzido: desligado';
  }
  function toggleMute() { audio.muted = !audio.muted; store.set(K.mute, audio.muted ? '1' : '0'); syncToggles(); }
  function toggleMotion() { reducedMotion = !reducedMotion; store.set(K.motion, reducedMotion ? '1' : '0'); syncToggles(); }

  // ---------- Estado ----------
  const G = {
    state: 'menu',        // menu | ready | playing | paused | over
    mode: 'free',         // free | daily
    rng: Math.random,
    day: todayKey(),
    hits: 0, score: 0, perfects: 0, streak: 0, golds: 0,
    speed: CFG.SPEED0, width: CFG.WIDTH0,
    dir: 1, startAngle: 210, s: 0, dist: 150,
    decoy: null, bonusNext: false,
    log: [], reason: '',
    prepUntil: 0, deadAt: 0, overShownAt: 0, lastFrame: 0,
    newBest: false, tries: 0,
    // efeitos
    pulse: 0, shake: 0, flash: 0, lastFlashAt: 0, particles: [], popups: [],
  };

  const zoneWidthFor = (h) => Math.max(CFG.WIDTH_MIN, CFG.WIDTH0 - CFG.WIDTH_STEP * h);
  const speedFor = (h) => Math.min(CFG.SPEED_MAX, CFG.SPEED0 * Math.pow(CFG.SPEED_MULT, h));
  const tolDeg = () => Math.min(G.speed * CFG.TOL_MS / 1000, CFG.TOL_MAX_DEG);
  const pointerAngle = (s = G.s) => G.startAngle + G.dir * s;
  const zoneAngle = (d = G.dist) => G.startAngle + G.dir * d;

  // Cria a próxima zona. Sempre consome 3 números do PRNG para a sequência diária ser idêntica para todos.
  function spawn(first) {
    const h = G.hits;
    const r1 = G.rng(), r2 = G.rng(); G.rng();
    let w = zoneWidthFor(h);
    if (G.bonusNext) { w = Math.min(CFG.WIDTH0, w + CFG.BONUS_WIDTH); G.bonusNext = false; }
    G.width = w;
    G.speed = speedFor(h);
    G.s = 0;
    G.decoy = null;
    if (first) { G.startAngle = 210; G.dir = 1; G.dist = 150; return; } // 1ª zona sempre no topo

    const reachMin = w / 2 + G.speed * CFG.REACTION_S;
    const fake = h >= CFG.FAKE_FROM && (h - CFG.FAKE_FROM) % CFG.FAKE_EVERY === 0;
    const gold = !fake && h >= CFG.GOLD_FROM && (h - CFG.GOLD_FROM) % CFG.GOLD_EVERY === 0;
    if (fake || gold) {
      const dw = fake ? w : w * CFG.GOLD_SCALE;
      const decoyLo = G.speed * CFG.REACTION_S + dw / 2;
      const minD = Math.max(170, decoyLo + dw / 2 + 18 + w / 2, reachMin);
      const maxD = Math.max(minD, 300);
      G.dist = minD + r1 * (maxD - minD);
      const hi = G.dist - w / 2 - 18 - dw / 2;
      G.decoy = { type: fake ? 'fake' : 'gold', c: decoyLo + r2 * Math.max(0, hi - decoyLo), w: dw };
    } else {
      const minD = Math.max(h >= 20 ? 90 : 70, reachMin);
      const maxD = Math.max(minD, 180);
      G.dist = minD + r1 * (maxD - minD);
    }
  }

  function bestKey() { return G.mode === 'daily' ? K.daily(G.day) : K.best; }

  function updateHud() {
    el.hudBest.textContent = getNum(bestKey());
    el.hudBestLabel.textContent = G.mode === 'daily' ? 'RECORDE DO DIA' : 'RECORDE';
    el.hudMode.textContent = G.mode === 'daily' ? `DESAFIO ${shortDate(G.day)}` : 'LIVRE';
  }
  function updateMenu() {
    G.day = todayKey();
    el.menuBest.textContent = getNum(K.best);
    el.menuDaily.textContent = getNum(K.daily(G.day));
    el.dailyDate.textContent = `${shortDate(G.day)} · mesma sequência para todos`;
    el.storageWarn.classList.toggle('hidden', store.ok);
  }

  function show(screen) {
    el.menu.classList.toggle('hidden', screen !== 'menu');
    el.pause.classList.toggle('hidden', screen !== 'pause');
    el.over.classList.toggle('hidden', screen !== 'over');
    el.hud.classList.toggle('hidden', screen === 'menu');
  }

  // ---------- Fluxo ----------
  function startGame(mode) {
    audio.ensure();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    G.mode = mode;
    G.day = todayKey();
    G.rng = mode === 'daily' ? mulberry32(hashSeed(`ponteiro-${G.day}`)) : Math.random;
    if (mode === 'daily') { G.tries = getNum(K.tries(G.day)) + 1; store.set(K.tries(G.day), G.tries); }
    Object.assign(G, { hits: 0, score: 0, perfects: 0, streak: 0, golds: 0, log: [], reason: '', bonusNext: false, newBest: false,
      particles: [], popups: [], pulse: 0, shake: 0, flash: 0 });
    spawn(true);
    G.state = 'ready';
    G.prepUntil = performance.now() + CFG.PREP_MS;
    updateHud();
    show('game');
    audio.start();
  }

  function retry() {
    if (G.state !== 'over') return;
    if (performance.now() - G.deadAt < CFG.RETRY_LOCK_MS || el.over.classList.contains('hidden')) return;
    startGame(G.mode);
  }

  function toMenu() {
    G.state = 'menu';
    demoReset();
    updateMenu();
    show('menu');
    el.btnPlay.focus({ preventScroll: true });
  }

  function pause() {
    if (G.state !== 'playing' && G.state !== 'ready') return;
    G.state = 'paused';
    show('pause');
  }
  function resume() {
    if (G.state !== 'paused') return;
    audio.ensure();
    G.state = 'ready';
    G.prepUntil = performance.now() + CFG.PREP_MS;
    show('game');
  }

  // ---------- Regras ----------
  function tap(evtTime) {
    if (G.state !== 'playing') return;
    let s = G.s;
    if (evtTime) {
      const extra = (evtTime - G.lastFrame) / 1000;  // posição exata no instante do toque
      if (extra > 0 && extra < 0.05) s += G.speed * extra;
    }
    judge(s);
  }

  function judge(s) {
    const tol = tolDeg();
    if (G.decoy) {
      const d = Math.abs(s - G.decoy.c);
      if (G.decoy.type === 'gold' && d <= G.decoy.w / 2 + tol) return hit('gold', s);
      if (G.decoy.type === 'fake' && d <= G.decoy.w / 2) return die('fake', s);
    }
    const off = Math.abs(s - G.dist);
    if (off <= G.width / 2 + tol) return hit(off <= G.width * CFG.PERFECT_FRAC ? 'perfect' : 'hit', s);
    die('early', s);
  }

  function hit(kind, s) {
    const ang = pointerAngle(s);
    const tip = polar(ang, R);
    let pts, color, label;
    if (kind === 'gold') {
      pts = CFG.GOLD_POINTS; G.golds++; G.log.push('g'); color = '#ffc93c'; label = `+${pts} ★`;
      audio.gold();
    } else if (kind === 'perfect') {
      G.streak++; G.perfects++; G.log.push('p');
      pts = G.streak >= 3 ? 3 : 2;
      color = '#ffffff'; label = G.streak >= 3 ? `+${pts} PERFEITO x${G.streak}` : `+${pts} PERFEITO`;
      audio.perfect(G.streak);
      if (navigator.vibrate) { try { navigator.vibrate(15); } catch (e) { /* ignora */ } }
      const now = performance.now();
      if (!reducedMotion && now - G.lastFlashAt > 350) { G.flash = 1; G.lastFlashAt = now; } // ≤ 3 flashes/s
      if (G.streak % CFG.BONUS_STREAK === 0) { G.bonusNext = true; addPopup('ZONA MAIOR!', '#3ef0c8', 0.9); }
    } else {
      G.streak = 0; G.log.push('h'); pts = 1; color = '#3ef0c8'; label = '+1';
      audio.hit(G.streak);
    }
    G.hits++;
    G.score += pts;
    G.pulse = 1;
    burst(tip.x, tip.y, color, kind === 'hit' ? 10 : 18);
    addPopup(label, color);
    G.startAngle = ang;
    G.dir = -G.dir;
    spawn(false);
  }

  const REASONS = {
    early: 'Tocou fora da zona',
    miss: 'Deixou a zona passar',
    fake: 'Tocou na zona falsa ✕',
  };

  function die(reason, s = G.s) {
    G.s = s;
    G.state = 'over';
    G.reason = reason;
    G.log.push('x');
    G.deadAt = performance.now();
    G.streak = 0;
    if (!reducedMotion) G.shake = 1;
    audio.lose();
    if (navigator.vibrate) { try { navigator.vibrate(40); } catch (e) { /* ignora */ } }

    const key = bestKey();
    const prev = getNum(key);
    G.newBest = G.score > prev && G.score > 0;
    if (G.newBest) store.set(key, G.score);

    el.overReason.textContent = REASONS[reason] || 'Errou!';
    el.overNewBest.classList.toggle('hidden', !G.newBest);
    el.overScore.textContent = G.score;
    el.overStats.textContent = `${G.hits} acertos · ${G.perfects} perfeitos${G.golds ? ` · ${G.golds} ★` : ''}`;
    el.overBest.textContent = G.mode === 'daily'
      ? `Recorde do dia (${shortDate(G.day)}): ${getNum(key)} · tentativa ${G.tries}`
      : `Recorde: ${getNum(key)}`;
    el.copyMsg.textContent = '';
    el.shareFallback.classList.add('hidden');
    updateHud();
    setTimeout(() => {
      if (G.state !== 'over') return;
      show('over');
      el.btnRetry.focus({ preventScroll: true });
    }, CFG.OVER_DELAY_MS);
  }

  // ---------- Compartilhar ----------
  function shareUrl() {
    if (CFG.SHARE_URL) return CFG.SHARE_URL;
    if (/^https?:/.test(location.protocol)) return location.origin + location.pathname.replace(/index\.html$/, '');
    return '';
  }
  function shareText() {
    const map = { h: '🟩', p: '🟨', g: '⭐', x: '🟥' };
    let icons = G.log.map((c) => map[c]);
    if (icons.length > 24) icons = ['…'].concat(icons.slice(-23));
    const head = G.mode === 'daily' ? `PONTEIRO · Desafio ${shortDate(G.day)}` : 'PONTEIRO · Modo livre';
    const tries = G.mode === 'daily' ? ` (tentativa ${G.tries})` : '';
    const lines = [
      head,
      `${G.score} pts · ${G.hits} acertos · ${G.perfects} perfeitos${tries}`,
      icons.slice(0, 12).join(''),
    ];
    if (icons.length > 12) lines.push(icons.slice(12).join(''));
    const url = shareUrl();
    lines.push(url ? `Bate meu recorde: ${url}` : 'Bate meu recorde!');
    return lines.join('\n');
  }
  async function copyResult() {
    const text = shareText();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        el.copyMsg.textContent = 'Copiado! Cole nos comentários.';
        return;
      }
    } catch (e) { /* tenta o próximo */ }
    try {
      if (navigator.share) { await navigator.share({ text }); el.copyMsg.textContent = 'Compartilhado!'; return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    el.shareFallback.value = text;
    el.shareFallback.classList.remove('hidden');
    el.shareFallback.focus();
    el.shareFallback.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    el.copyMsg.textContent = ok ? 'Copiado! Cole nos comentários.' : 'Selecione o texto abaixo e copie.';
  }

  // ---------- Efeitos ----------
  function burst(x, y, color, n) {
    if (reducedMotion) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (60 + Math.random() * 220) * (R / 160);
      G.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.45 + Math.random() * 0.25, t: 0, color });
    }
  }
  function addPopup(text, color, dy = 0) {
    if (dy === 0) G.popups = G.popups.filter((p) => p.dy !== 0); // evita textos sobrepostos em sequências rápidas
    G.popups.push({ text, color, t: 0, life: 0.8, dy }); }

  // ---------- Demo na tela inicial ----------
  const demo = { s: 0, dist: 140, start: 220, dir: 1, width: 60, speed: 120 };
  function demoReset() { Object.assign(demo, { s: 0, dist: 140, start: 220, dir: 1, width: 60 }); }
  function demoUpdate(dt) {
    demo.s += demo.speed * dt;
    if (demo.s >= demo.dist) {
      demo.start = demo.start + demo.dir * demo.s;
      demo.dir = -demo.dir;
      demo.s = 0;
      demo.dist = 80 + Math.random() * 100;
      demo.width = 40 + Math.random() * 30;
      const tip = polar(demo.start, R);
      burst(tip.x, tip.y, '#3ef0c8', 8);
      G.pulse = 0.6;
    }
  }

  // ---------- Render ----------
  let W = 0, H = 0, DPR = 1, CX = 0, CY = 0, R = 120;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    CX = W / 2; CY = H / 2 + Math.min(20, H * 0.02);
    R = Math.max(90, Math.min(W, H - 90) * 0.36);
  }
  const rad = (deg) => (deg - 90) * Math.PI / 180;
  function polar(deg, r) { const a = rad(deg); return { x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r }; }

  function arc(centerDeg, widthDeg, r, lw, style, dash) {
    ctx.beginPath();
    ctx.lineWidth = lw;
    ctx.strokeStyle = style;
    ctx.lineCap = dash ? 'butt' : 'round';
    if (dash) ctx.setLineDash(dash); else ctx.setLineDash([]);
    ctx.arc(CX, CY, r, rad(centerDeg - widthDeg / 2), rad(centerDeg + widthDeg / 2));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawZone(c, w, type, t) {
    const lw = R * 0.15;
    ctx.save();
    if (type === 'real') {
      ctx.shadowColor = '#3ef0c8'; ctx.shadowBlur = 18 + 8 * Math.sin(t * 6);
      arc(c, w, R, lw, '#3ef0c8');
      ctx.shadowBlur = 0;
      arc(c, w * CFG.PERFECT_FRAC * 2, R, lw * 0.42, 'rgba(255,255,255,.85)'); // faixa do perfeito
    } else if (type === 'gold') {
      ctx.shadowColor = '#ffc93c'; ctx.shadowBlur = 22;
      arc(c, w, R, lw, '#ffc93c');
      ctx.shadowBlur = 0;
      glyph('★', c, R + lw * 1.25, '#ffc93c', R * 0.16);
    } else if (type === 'fake') {
      arc(c, w, R, lw * 0.8, '#ff4d6d', [R * 0.05, R * 0.045]);
      glyph('✕', c, R + lw * 1.25, '#ff4d6d', R * 0.15);
    }
    ctx.restore();
  }
  function glyph(ch, deg, r, color, size) {
    const p = polar(deg, r);
    ctx.fillStyle = color;
    ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(ch, p.x, p.y);
  }

  function drawDial() {
    // marcações de relógio
    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      const a = rad(i * 6);
      const r1 = R * (major ? 1.2 : 1.22), r2 = R * 1.27;
      ctx.beginPath();
      ctx.moveTo(CX + Math.cos(a) * r1, CY + Math.sin(a) * r1);
      ctx.lineTo(CX + Math.cos(a) * r2, CY + Math.sin(a) * r2);
      ctx.strokeStyle = major ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.1)';
      ctx.lineWidth = major ? 3 : 1.5;
      ctx.stroke();
    }
    // trilho
    ctx.beginPath();
    ctx.arc(CX, CY, R, 0, Math.PI * 2);
    ctx.lineWidth = R * 0.15;
    ctx.strokeStyle = `rgba(124,140,255,${0.1 + G.pulse * 0.25})`;
    ctx.stroke();
    // círculo interno
    ctx.beginPath();
    ctx.arc(CX, CY, R * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,.035)';
    ctx.fill();
  }

  function drawPointer(deg, dir, color) {
    const a = rad(deg);
    const r0 = R * 0.44, r1 = R * 1.09;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.shadowColor = color; ctx.shadowBlur = 12;
    ctx.lineWidth = Math.max(4, R * 0.04);
    ctx.beginPath();
    ctx.moveTo(CX + Math.cos(a) * r0, CY + Math.sin(a) * r0);
    ctx.lineTo(CX + Math.cos(a) * r1, CY + Math.sin(a) * r1);
    ctx.stroke();
    // ponta
    const tip = polar(deg, R);
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, Math.max(5, R * 0.045), 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    // seta de direção
    ctx.shadowBlur = 0;
    const ahead = deg + dir * 14;
    const p = polar(ahead, R * 0.8);
    const back1 = polar(deg + dir * 5, R * 0.74), back2 = polar(deg + dir * 5, R * 0.86);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y); ctx.lineTo(back1.x, back1.y); ctx.lineTo(back2.x, back2.y); ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.fill();
    ctx.restore();
  }

  function drawCenterText(now) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (G.state === 'menu') return;
    ctx.fillStyle = G.state === 'over' ? '#ff8da1' : '#ffffff';
    ctx.font = `900 ${Math.round(R * 0.42)}px system-ui, sans-serif`;
    ctx.fillText(String(G.score), CX, CY - R * 0.02);
    if (G.state === 'ready') {
      const k = Math.max(0, (G.prepUntil - now) / CFG.PREP_MS);
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.fillStyle = '#9aa5c8';
      ctx.font = `700 ${Math.round(R * 0.11)}px system-ui, sans-serif`;
      ctx.fillText('PRONTO?', CX, CY + R * 0.26);
      ctx.globalAlpha = 1;
    } else if (G.streak >= 2 && G.state === 'playing') {
      ctx.fillStyle = '#ffc93c';
      ctx.font = `800 ${Math.round(R * 0.1)}px system-ui, sans-serif`;
      ctx.fillText(`PERFEITO x${G.streak}`, CX, CY + R * 0.26);
    }
  }

  function drawEffects(dt) {
    for (const p of G.particles) {
      p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92;
      const k = 1 - p.t / p.life;
      if (k <= 0) continue;
      ctx.globalAlpha = k;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.5, R * 0.018) * k + 1, 0, Math.PI * 2); ctx.fill();
    }
    G.particles = G.particles.filter((p) => p.t < p.life);
    ctx.globalAlpha = 1;
    for (const p of G.popups) {
      p.t += dt;
      const k = p.t / p.life;
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.fillStyle = p.color;
      ctx.font = `800 ${Math.round(R * 0.12)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(p.text, CX, CY - R * 0.55 - R * 0.25 * k - p.dy * R * 0.15);
    }
    G.popups = G.popups.filter((p) => p.t < p.life);
    ctx.globalAlpha = 1;
  }

  function render(now, dt) {
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    if (G.shake > 0) {
      const m = G.shake * R * 0.06;
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }
    drawDial();
    const t = now / 1000;
    if (G.state === 'menu') {
      drawZone(demo.start + demo.dir * demo.dist, demo.width, 'real', t);
      drawPointer(demo.start + demo.dir * demo.s, demo.dir, '#ffffff');
    } else {
      if (G.decoy) drawZone(zoneAngle(G.decoy.c), G.decoy.w, G.decoy.type, t);
      drawZone(zoneAngle(), G.width, 'real', t);
      drawPointer(pointerAngle(), G.dir, G.state === 'over' ? '#ff4d6d' : '#ffffff');
    }
    drawCenterText(now);
    drawEffects(dt);
    ctx.restore();
    if (G.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${G.flash * 0.12})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // ---------- Loop ----------
  function frame(now) {
    const dt = G.lastFrame ? Math.min(0.05, Math.max(0, (now - G.lastFrame) / 1000)) : 0;
    G.lastFrame = now;
    if (G.state === 'menu') demoUpdate(dt);
    else if (G.state === 'ready') { if (now >= G.prepUntil) G.state = 'playing'; }
    else if (G.state === 'playing') {
      G.s += G.speed * dt;
      if (G.s > G.dist + G.width / 2 + tolDeg()) die('miss');
    }
    G.pulse = Math.max(0, G.pulse - dt * 3);
    G.shake = Math.max(0, G.shake - dt * 3.5);
    G.flash = Math.max(0, G.flash - dt * 5);
    render(now, dt);
    requestAnimationFrame(frame);
  }

  // ---------- Entrada ----------
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    audio.ensure();
    if (G.state === 'playing') { e.preventDefault(); tap(e.timeStamp); }
  });
  el.pause.addEventListener('pointerdown', (e) => { e.preventDefault(); resume(); });
  el.btnPlay.addEventListener('click', () => startGame('free'));
  el.btnDaily.addEventListener('click', () => startGame('daily'));
  el.btnRetry.addEventListener('click', retry);
  el.btnMenu.addEventListener('click', toMenu);
  el.btnCopy.addEventListener('click', copyResult);
  el.btnSound.addEventListener('click', () => { audio.ensure(); toggleMute(); });
  el.btnMotion.addEventListener('click', toggleMotion);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'm' || e.key === 'M') { toggleMute(); return; }
    if (e.key === 'Escape') { if (G.state === 'playing' || G.state === 'ready') pause(); else if (G.state === 'over') toMenu(); return; }
    const action = e.code === 'Space' || e.key === ' ' || e.key === 'Enter';
    if (!action) return;
    const ae = document.activeElement;
    const onOtherButton = ae && (ae.tagName === 'BUTTON' || ae.tagName === 'TEXTAREA') && ae !== el.btnRetry;
    switch (G.state) {
      case 'playing': e.preventDefault(); if (!e.repeat) { audio.ensure(); tap(e.timeStamp); } break;
      case 'ready': e.preventDefault(); break;
      case 'paused': e.preventDefault(); resume(); break;
      case 'over': if (onOtherButton) return; e.preventDefault(); if (!e.repeat) retry(); break;
      case 'menu': if (onOtherButton) return; e.preventDefault(); if (!e.repeat) startGame('free'); break;
    }
  });

  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('blur', pause);
  window.addEventListener('resize', resize);
  document.addEventListener('contextmenu', (e) => { if (e.target === canvas) e.preventDefault(); });

  // Ganchos para testes automatizados (somente leitura e utilidades)
  window.__ponteiro = { G, CFG, todayKey, shareText, spawn, judge, startGame, mulberry32, hashSeed };

  // ---------- Início ----------
  resize();
  syncToggles();
  updateMenu();
  show('menu');
  requestAnimationFrame(frame);
})();
