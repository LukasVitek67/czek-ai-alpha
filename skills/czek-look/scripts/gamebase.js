/* Game base from czek-ai: loop, input, collisions, maze, enemies, light, first-person / top / side view, sound, screens.
   Classic script, works by double-click. You own it now: change anything. Everything starts with Game.start({...}). */
(function () {
  'use strict';
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const rgb = (c) => { const x = document.createElement('canvas').getContext('2d'); x.canvas.width = x.canvas.height = 1; x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  // a colour that is too dark to be seen under fog is raised to a minimum, its tint stays
  const atLeast = (c, min) => { const v = rgb(c), m = Math.max(...v), k = m < 1 ? 0 : Math.max(1, min / m); return `rgb(${v.map((n) => Math.round(m < 1 ? min : n * k))})`; };
  const bright = (c) => { let v = rgb(c); for (let i = 0; i < 20 && 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] < 118; i++) v = v.map((n) => Math.round(n + (255 - n) * 0.12)); return `rgb(${v})`; };
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

  /* ---------- sound (synthesised, no files) ---------- */
  let ac = null, master = null;
  const audio = () => { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination); } catch (e) { ac = null; } } if (ac && ac.state === 'suspended') ac.resume(); return ac; };
  const tone = (f, len = 0.15, o = {}) => {
    if (!ac) return; const t = ac.currentTime + (o.at || 0), s = ac.createOscillator(), g = ac.createGain();
    s.type = o.type || 'sine'; s.frequency.setValueAtTime(f, t); if (o.to) s.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.vol || 0.2, t + Math.min(0.02, len / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(g); g.connect(master); s.start(t); s.stop(t + len + 0.05);
  };
  const noise = (len = 0.1, o = {}) => {
    if (!ac) return; const t = ac.currentTime + (o.at || 0), n = Math.ceil(ac.sampleRate * len), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = o.filter || 'lowpass'; f.frequency.value = o.freq || 400; g.gain.value = o.vol || 0.2; s.connect(f); f.connect(g); g.connect(master); s.start(t);
  };
  const sound = {
    tone, noise,
    pick() { [660, 880, 1320].forEach((f, i) => tone(f, 0.18, { at: i * 0.07, type: 'triangle' })); },
    step(v = 0.12) { noise(0.07, { freq: rnd(180, 320), vol: v }); },
    hurt() { tone(200, 0.35, { to: 50, type: 'sawtooth', vol: 0.3 }); noise(0.25, { freq: 900, vol: 0.3 }); },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.4, { at: i * 0.13, type: 'triangle' })); },
    lose() { tone(160, 1.4, { to: 32, type: 'sawtooth', vol: 0.35 }); noise(0.9, { freq: 500, vol: 0.4 }); },
    door() { noise(0.5, { freq: 220, vol: 0.4 }); tone(90, 0.5, { to: 55, type: 'square', vol: 0.12 }); },
    locked() { tone(140, 0.09, { type: 'square', vol: 0.12 }); tone(110, 0.12, { at: 0.12, type: 'square', vol: 0.12 }); },
    growl(v = 0.25) { tone(rnd(60, 80), 0.9, { to: 38, type: 'sawtooth', vol: v }); noise(0.8, { freq: 260, vol: v }); },
    heart(v = 0.3) { tone(58, 0.12, { to: 40, vol: v }); tone(52, 0.14, { at: 0.2, to: 36, vol: v * 0.8 }); },
    jump() { tone(260, 0.16, { to: 520, type: 'square', vol: 0.08 }); },
    shoot() { tone(900, 0.12, { to: 180, type: 'square', vol: 0.1 }); },
    boom() { noise(0.6, { freq: 700, vol: 0.5 }); tone(90, 0.5, { to: 30, vol: 0.4 }); },
  };
  let drone = null;
  const ambience = (kind) => {
    if (!ac || drone || !kind || kind === 'none') return;
    const base = { dark: 46, cave: 62, space: 88, calm: 110 }[kind] || 46, g = ac.createGain(), f = ac.createBiquadFilter(), l = ac.createOscillator(), lg = ac.createGain();
    g.gain.value = kind === 'calm' ? 0.05 : 0.11; f.type = 'lowpass'; f.frequency.value = 240; l.frequency.value = 0.07; lg.gain.value = 120; l.connect(lg); lg.connect(f.frequency); l.start();
    const os = [1, 1.498, 2.01].map((m) => { const o = ac.createOscillator(); o.type = kind === 'calm' ? 'sine' : 'sawtooth'; o.frequency.value = base * m; o.connect(f); o.start(); return o; }); f.connect(g); g.connect(master); drone = { stop() { [...os, l].forEach((o) => o.stop()); drone = null; } };
  };

  /* ---------- maps ---------- */
  /** Maze as rows of '#' and '.'; loops = share of dead walls opened (0.1 = several ways round), rooms = open rooms. */
  const maze = (w = 21, h = 15, o = {}) => {
    w |= 1; h |= 1; const m = Array.from({ length: h }, () => Array(w).fill('#')), st = [[1, 1]]; m[1][1] = '.';
    while (st.length) { const [x, y] = st[st.length - 1], n = DIRS.map(([a, b]) => [x + a * 2, y + b * 2, x + a, y + b]).filter(([a, b]) => a > 0 && b > 0 && a < w - 1 && b < h - 1 && m[b][a] === '#'); if (!n.length) { st.pop(); continue; } const [a, b, c, d] = pick(n); m[b][a] = m[d][c] = '.'; st.push([a, b]); }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (m[y][x] === '#' && Math.random() < (o.loops ?? 0.1) && ((m[y][x - 1] === '.' && m[y][x + 1] === '.' && m[y - 1][x] === '#' && m[y + 1][x] === '#') || (m[y - 1][x] === '.' && m[y + 1][x] === '.' && m[y][x - 1] === '#' && m[y][x + 1] === '#'))) m[y][x] = '.';
    for (let i = 0; i < (o.rooms ?? 2); i++) { const rw = 3, x0 = 1 + 2 * Math.floor(rnd((w - rw - 1) / 2)), y0 = 1 + 2 * Math.floor(rnd((h - rw - 1) / 2)); for (let y = y0; y < y0 + rw; y++) for (let x = x0; x < x0 + rw; x++) if (x < w - 1 && y < h - 1) m[y][x] = '.'; }
    return m.map((r) => r.join(''));
  };
  /** Open arena with a wall around it and n random blocks. */
  const arena = (w = 24, h = 16, n = 14) => { const m = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (x && y && x < w - 1 && y < h - 1 ? '.' : '#'))); for (let i = 0; i < n; i++) m[2 + Math.floor(rnd(h - 4))][2 + Math.floor(rnd(w - 4))] = '#'; return m.map((r) => r.join('')); };

  /* ---------- procedural wall textures, 128x128 ---------- */
  const texture = (kind, color) => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), [r, g, b] = rgb(color), sh = (k) => `rgb(${clamp(r * k, 0, 255)},${clamp(g * k, 0, 255)},${clamp(b * k, 0, 255)})`;
    x.scale(2, 2); x.fillStyle = sh(1); x.fillRect(0, 0, 64, 64);
    if (kind === 'brick' || kind === 'stone') { const bh = kind === 'brick' ? 8 : 16, bw = kind === 'brick' ? 16 : 32; for (let y = 0; y < 64; y += bh) for (let i = -1; i < 64 / bw + 1; i++) { const o = (y / bh) % 2 ? bw / 2 : 0; x.fillStyle = sh(rnd(0.75, 1.2)); x.fillRect(i * bw + o + 1, y + 1, bw - 1.5, bh - 1.5); x.fillStyle = sh(1.35); x.fillRect(i * bw + o + 1, y + 1, bw - 2, 1); } x.globalCompositeOperation = 'multiply'; }
    if (kind === 'wood') for (let i = 0; i < 4; i++) { x.fillStyle = sh(rnd(0.8, 1.15)); x.fillRect(i * 16, 0, 15, 64); for (let k = 0; k < 5; k++) { x.fillStyle = sh(0.6); x.fillRect(i * 16 + rnd(14), rnd(40), 1, rnd(8, 24)); } }
    if (kind === 'metal') { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { x.fillStyle = sh(rnd(0.9, 1.1)); x.fillRect(i * 32 + 1, j * 32 + 1, 30, 30); x.fillStyle = sh(1.5); for (const [a, e] of [[4, 4], [27, 4], [4, 27], [27, 27]]) x.fillRect(i * 32 + a, j * 32 + e, 2, 2); } }
    if (kind === 'hedge') for (let i = 0; i < 420; i++) { x.fillStyle = sh(rnd(0.45, 1.5)); x.beginPath(); x.ellipse(rnd(64), rnd(64), rnd(1, 4), rnd(1, 3), rnd(3), 0, TAU); x.fill(); }
    if (kind === 'plaster') for (let i = 0; i < 12; i++) { x.strokeStyle = sh(0.6); x.beginPath(); let a = rnd(64), e = rnd(64); x.moveTo(a, e); for (let k = 0; k < 4; k++) x.lineTo(a += rnd(-9, 9), e += rnd(9)); x.stroke(); }
    x.globalCompositeOperation = 'source-over'; const d = x.getImageData(0, 0, 128, 128); for (let i = 0; i < d.data.length; i += 4) { const k = rnd(0.86, 1.1) * (kind === 'hedge' ? 1 : 1 - 0.25 * ((i >> 9) / 128)); d.data[i] *= k; d.data[i + 1] *= k; d.data[i + 2] *= k; } x.putImageData(d, 0, 0); c.px = d.data; return c;
  };

  /* ---------- built-in pictures; each draws into a 1x1 box centred on 0,0 (y down) ---------- */
  const art = {
    key(c, t, col) { c.strokeStyle = c.fillStyle = col || '#f2c14e'; c.lineWidth = 0.09; c.beginPath(); c.arc(0, -0.2, 0.15, 0, TAU); c.stroke(); c.fillRect(-0.045, -0.06, 0.09, 0.42); c.fillRect(0.04, 0.16, 0.14, 0.07); c.fillRect(0.04, 0.28, 0.1, 0.07); },
    // a different creature in each game, picked by the title (or set art: 'skull' | 'spider' | 'stalker' | 'ghost')
    monster(c, t, col, e) { art[art.kind || 'ghost'](c, t, col, e); },
    skull(c, t, col, e) { const j = Math.max(0, Math.sin(t * 7)) * 0.05; c.fillStyle = '#16110f'; c.beginPath(); c.moveTo(-0.36, 0.5); c.quadraticCurveTo(-0.34, -0.1, -0.2, -0.36); c.quadraticCurveTo(0, -0.62, 0.2, -0.36); c.quadraticCurveTo(0.34, -0.1, 0.36, 0.5); c.fill(); c.fillStyle = col || '#d8cdb4'; c.beginPath(); c.arc(0, -0.26, 0.17, 0, TAU); c.fill(); c.beginPath(); c.roundRect(-0.1, -0.15 + j, 0.2, 0.12, 0.03); c.fill(); c.fillStyle = '#120d0b'; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * 0.075, -0.26, 0.05, 0.06, 0, 0, TAU); c.fill(); } c.beginPath(); c.moveTo(0, -0.2); c.lineTo(-0.025, -0.15); c.lineTo(0.025, -0.15); c.fill(); for (let i = -2; i < 3; i++) c.fillRect(i * 0.036 - 0.005, -0.12 + j, 0.01, 0.07); c.strokeStyle = '#d8cdb4'; c.lineWidth = 0.025; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(s * 0.28, 0.1); c.lineTo(s * (0.4 - i * 0.04), 0.26 + i * 0.02 + Math.sin(t * 5 + i) * 0.02); c.stroke(); } art.eyes(c, e, 0.075, -0.26, 0.022); },
    spider(c, t, col, e) { c.strokeStyle = c.fillStyle = col || '#140f12'; c.lineCap = 'round'; c.lineWidth = 0.045; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const k = Math.sin(t * 11 + i * 1.7 + s) * 0.04; c.beginPath(); c.moveTo(s * 0.12, 0.12); c.quadraticCurveTo(s * (0.34 + i * 0.03), -0.28 + i * 0.13 + k, s * (0.47 - i * 0.05), 0.48); c.stroke(); } c.beginPath(); c.ellipse(0, 0.08, 0.24, 0.2, 0, 0, TAU); c.fill(); c.beginPath(); c.arc(0, 0.24, 0.14, 0, TAU); c.fill(); c.strokeStyle = '#5a2420'; c.lineWidth = 0.02; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(0, 0.02 + i * 0.06, 0.1, 3.6, 5.8); c.stroke(); } c.fillStyle = '#e6dccb'; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 0.03, 0.32); c.lineTo(s * 0.08, 0.32); c.lineTo(s * 0.045, 0.43); c.fill(); } art.eyes(c, e, 0.05, 0.2, 0.026); art.eyes(c, e, 0.1, 0.15, 0.015); },
    stalker(c, t, col, e) { const w = Math.sin(t * 6) * 0.02; c.strokeStyle = c.fillStyle = col || '#1a1614'; c.lineCap = 'round'; c.beginPath(); c.ellipse(0, -0.36, 0.09, 0.14, 0, 0, TAU); c.fill(); c.lineWidth = 0.16; c.beginPath(); c.moveTo(0, -0.16); c.lineTo(0, 0.1); c.stroke(); c.lineWidth = 0.055; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 0.06, -0.17); c.lineTo(s * 0.24, 0.02 + w * s); c.lineTo(s * 0.17, 0.32 + w); c.stroke(); for (let i = -1; i < 2; i++) { c.save(); c.lineWidth = 0.018; c.beginPath(); c.moveTo(s * 0.17, 0.32 + w); c.lineTo(s * 0.17 + i * 0.035, 0.43 + w); c.stroke(); c.restore(); } c.beginPath(); c.moveTo(s * 0.05, 0.12); c.lineTo(s * 0.11, 0.3); c.lineTo(s * 0.08, 0.5); c.stroke(); } c.strokeStyle = '#6b5a50'; c.lineWidth = 0.014; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-0.055, -0.1 + i * 0.06); c.lineTo(0.055, -0.1 + i * 0.06); c.stroke(); } c.fillStyle = '#050404'; c.beginPath(); c.ellipse(0, -0.29, 0.035, 0.05 + w, 0, 0, TAU); c.fill(); art.eyes(c, e, 0.04, -0.4, 0.02); },
    eyes(c, e, dx, y, r) { c.fillStyle = (e && e.eyes) || '#ff3b1f'; for (const s of [-1, 1]) { c.beginPath(); c.arc(s * dx, y, r, 0, TAU); c.fill(); } },
    ghost(c, t, col, e) { const w = Math.sin(t * 9) * 0.03; c.fillStyle = col || '#0b0909'; c.beginPath(); c.moveTo(-0.3, 0.5); c.quadraticCurveTo(-0.36 + w, -0.1, -0.17, -0.3); c.quadraticCurveTo(0, -0.56 + w, 0.17, -0.3); c.quadraticCurveTo(0.36 - w, -0.1, 0.3, 0.5); for (let i = 0; i < 6; i++) c.lineTo(0.3 - i * 0.1 - 0.05, 0.5 - (i % 2 ? 0.02 : 0.12 + w)); c.fill(); c.strokeStyle = col || '#0b0909'; c.lineWidth = 0.06; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 0.24, -0.05); c.quadraticCurveTo(s * 0.48, 0.1 + w * 2, s * 0.4, 0.36); c.stroke(); }
      c.fillStyle = e && e.eyes || '#ff3b1f'; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * 0.075, -0.25, 0.035, 0.05, 0, 0, TAU); c.fill(); } c.fillStyle = '#d9cfc0'; c.beginPath(); c.moveTo(-0.11, -0.13); for (let i = 0; i <= 8; i++) c.lineTo(-0.11 + i * 0.0275, -0.13 + (i % 2 ? 0.07 : 0)); c.fill(); },
    door(c, t, col) { c.fillStyle = '#2a1d12'; c.fillRect(-0.36, -0.5, 0.72, 1); c.fillStyle = col || '#8a5a2b'; c.fillRect(-0.3, -0.44, 0.6, 0.94); c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(-0.22, -0.36, 0.44, 0.3); c.fillRect(-0.22, 0.04, 0.44, 0.36); c.fillStyle = '#f2c14e'; c.beginPath(); c.arc(0.2, 0.02, 0.04, 0, TAU); c.fill(); },
    coin(c, t, col) { const k = Math.abs(Math.cos(t * 3)) * 0.2 + 0.04; c.fillStyle = col || '#f2c14e'; c.beginPath(); c.ellipse(0, 0, k, 0.24, 0, 0, TAU); c.fill(); c.strokeStyle = '#a8741a'; c.lineWidth = 0.04; c.stroke(); },
    gem(c, t, col) { c.fillStyle = col || '#39b98a'; c.beginPath(); c.moveTo(0, 0.28); c.lineTo(-0.25, -0.06); c.lineTo(-0.14, -0.22); c.lineTo(0.14, -0.22); c.lineTo(0.25, -0.06); c.fill(); c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.moveTo(0, 0.28); c.lineTo(-0.08, -0.06); c.lineTo(0.08, -0.06); c.fill(); },
    heart(c, t, col) { c.fillStyle = col || '#d8383f'; c.beginPath(); c.moveTo(0, 0.28); c.bezierCurveTo(-0.5, -0.1, -0.2, -0.4, 0, -0.14); c.bezierCurveTo(0.2, -0.4, 0.5, -0.1, 0, 0.28); c.fill(); },
    battery(c, t, col) { c.fillStyle = '#333'; c.fillRect(-0.12, -0.22, 0.24, 0.46); c.fillStyle = col || '#7ec850'; c.fillRect(-0.12, -0.02, 0.24, 0.26); c.fillStyle = '#bbb'; c.fillRect(-0.05, -0.28, 0.1, 0.06); },
    note(c, t, col) { c.fillStyle = col || '#e8dcc0'; c.fillRect(-0.18, -0.24, 0.36, 0.48); c.fillStyle = '#6b5a40'; for (let i = 0; i < 5; i++) c.fillRect(-0.13, -0.17 + i * 0.08, 0.26 - (i % 3) * 0.05, 0.02); },
    lamp(c, t, col) { const f = 1 + Math.sin(t * 13) * 0.1; c.fillStyle = '#5a3a1c'; c.fillRect(-0.04, -0.02, 0.08, 0.5); c.fillStyle = col || '#ff9a3c'; c.beginPath(); c.ellipse(0, -0.14, 0.1, 0.19 * f, 0, 0, TAU); c.fill(); c.fillStyle = '#ffe6a3'; c.beginPath(); c.ellipse(0, -0.09, 0.05, 0.1 * f, 0, 0, TAU); c.fill(); },
    spike(c, t, col) { c.fillStyle = col || '#9aa3ab'; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-0.5 + i / 3, 0.5); c.lineTo(-0.5 + (i + 0.5) / 3, 0); c.lineTo(-0.5 + (i + 1) / 3, 0.5); c.fill(); } },
    crate(c, t, col) { c.fillStyle = col || '#8a6236'; c.fillRect(-0.35, -0.25, 0.7, 0.75); c.strokeStyle = '#4c331a'; c.lineWidth = 0.06; c.strokeRect(-0.32, -0.22, 0.64, 0.69); c.beginPath(); c.moveTo(-0.32, -0.22); c.lineTo(0.32, 0.47); c.stroke(); },
    hero(c, t, col, e) { const w = e && e.moving ? Math.sin(t * 14) * 0.1 : 0; c.fillStyle = '#26303a'; c.fillRect(-0.16, 0.2, 0.12, 0.3 - Math.max(0, w)); c.fillRect(0.04, 0.2, 0.12, 0.3 + Math.min(0, w)); c.fillStyle = col || '#d98a3d'; c.beginPath(); c.roundRect(-0.21, -0.14, 0.42, 0.4, 0.08); c.fill(); c.fillStyle = '#f0c9a0'; c.beginPath(); c.arc(0, -0.29, 0.17, 0, TAU); c.fill(); c.fillStyle = '#3a2a1e'; c.beginPath(); c.arc(0, -0.33, 0.17, Math.PI, TAU); c.fill(); },
    heroTop(c, t, col, e) { const w = e && e.moving ? Math.sin(t * 14) * 0.08 : 0; c.fillStyle = '#26303a'; c.beginPath(); c.ellipse(0.04 + w, -0.12, 0.13, 0.07, 0, 0, TAU); c.ellipse(0.04 - w, 0.12, 0.13, 0.07, 0, 0, TAU); c.fill(); c.fillStyle = col || '#d98a3d'; c.beginPath(); c.ellipse(0, 0, 0.17, 0.27, 0, 0, TAU); c.fill(); c.strokeStyle = c.fillStyle; c.lineWidth = 0.09; c.lineCap = 'round'; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(0.02, s * 0.22); c.lineTo(0.24, s * 0.13); c.stroke(); } c.fillStyle = '#f0c9a0'; for (const s of [-1, 1]) { c.beginPath(); c.arc(0.26, s * 0.12, 0.05, 0, TAU); c.fill(); } c.fillStyle = '#ffe6a3'; c.fillRect(0.25, 0.07, 0.14, 0.1); c.fillStyle = '#3a2a1e'; c.beginPath(); c.arc(0, 0, 0.14, 0, TAU); c.fill(); c.fillStyle = '#f0c9a0'; c.beginPath(); c.arc(0.06, 0, 0.1, -1.1, 1.1); c.fill(); },
    bullet(c, t, col) { c.fillStyle = col || '#ffe9a8'; c.beginPath(); c.arc(0, 0, 0.1, 0, TAU); c.fill(); },
  };

  /* ---------- the game ---------- */
  const TEXT = { cs: { play: 'Hrát', again: 'Hrát znovu', resume: 'Pokračovat', paused: 'Pauza', win: 'Vyhráno', lose: 'Konec hry', move: 'Pohyb WASD nebo šipky', first: 'Pohyb WASD, rozhlížení myší nebo šipkami, běh Shift', side: 'Pohyb A D nebo šipky, skok mezerník', pause: 'Pauza Esc', time: 'Čas' }, en: { play: 'Play', again: 'Play again', resume: 'Resume', paused: 'Paused', win: 'You won', lose: 'Game over', move: 'Move with WASD or arrows', first: 'Move with WASD, look with the mouse or arrows, Shift to run', side: 'Move with A D or arrows, Space to jump', pause: 'Esc to pause', time: 'Time' } };
  const CSS = `html,body{margin:0;height:100%;background:#000;overflow:hidden;touch-action:none}#g-c{position:fixed;inset:0;width:100%;height:100%;display:block}#g-hud{position:fixed;left:0;right:0;top:0;display:flex;flex-wrap:wrap;gap:.4rem 1.6rem;padding:1rem 1.25rem;font:600 1.05rem/1.3 var(--g-font);color:#fff;text-shadow:0 1px 3px #000,0 0 8px #000;pointer-events:none}#g-msg{position:fixed;left:8%;right:8%;bottom:16%;text-align:center;font:600 1.25rem/1.4 var(--g-font);color:#fff;text-shadow:0 1px 4px #000,0 0 12px #000;pointer-events:none;transition:opacity .3s}#g-bar{position:fixed;left:1.25rem;bottom:1.25rem;width:9rem;height:.45rem;background:rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.4)}#g-bar i{display:block;height:100%;background:var(--g-accent)}#g-ov{position:fixed;inset:0;display:grid;place-content:center start;gap:1.1rem;padding:8vh max(8vw,1.25rem);background:rgba(0,0,0,.62);color:#f4efe6;font:400 1.1rem/1.55 var(--g-font)}#g-ov[hidden]{display:none}#g-ov h1{margin:0;font-family:var(--g-title);font-size:clamp(2.6rem,8vw,6rem);line-height:1;font-weight:700;max-width:14ch;text-wrap:balance}#g-ov p{margin:0;max-width:46ch}#g-ov small{font-size:.95rem;color:#cfc7b8}#g-ov button{justify-self:start;margin-top:.4rem;padding:.8rem 2rem;font:700 1.15rem var(--g-font);color:#111;background:var(--g-accent);border:0;border-radius:4px;cursor:pointer}#g-ov button:hover{filter:brightness(1.12)}#g-ov button:focus-visible{outline:3px solid #fff;outline-offset:3px}#g-pad{position:fixed;inset:auto 0 0 0;height:46%;display:none;touch-action:none}@media(pointer:coarse){#g-pad{display:block}}`;

  // An error in one rule of the game is reported once in the console; the game itself goes on.
  const told = new Set(); let early = false, again = false;
  const safe = (f) => typeof f !== 'function' ? f : f.safe ? f : Object.assign(function (...a) { try { return f.apply(this, a); } catch (e) { if (early && /initiali[sz]ation/.test(e && e.message)) { again = true; return undefined; } const k = String(e && e.message); if (!told.has(k)) { told.add(k); setTimeout(() => { throw e; }); } return undefined; } }, { safe: true });
  // sounds: a name that does not exist is silent, a sound asked for in every frame plays at a sensible pace
  const heard = {}, quiet = { heart: 600, growl: 900, step: 220, hurt: 300, locked: 300 };
  const sounds = new Proxy(sound, { get: (s, k) => k === 'tone' ? s.tone : (...a) => { const t = performance.now(); if (typeof s[k] !== 'function' || t - (heard[k] || -1e9) < (quiet[k] || 50)) return; heard[k] = t; s[k](...a); } });
  function start(given) {
    const o = { ...given }; for (const k of Object.keys(o)) o[k] = safe(o[k]); o.legend = Object.fromEntries(Object.entries(o.legend || {}).map(([k, f]) => [k, safe(f)])); if (o.player) o.player = { ...o.player, ...(o.player.draw ? { draw: safe(o.player.draw) } : {}) };
    art.kind = ['ghost', 'skull', 'spider', 'stalker'][[...String(o.title)].reduce((h, q) => (h * 31 + q.codePointAt(0)) >>> 0, 7) % 4];
    const lang = (document.documentElement.lang || 'en').slice(0, 2), T = { ...(TEXT[lang] || TEXT.en), ...(o.text || {}) }, view = o.view || 'top';
    const P = { wall: '#6b5b4b', floor: '#2b2622', sky: '#0d0c0f', accent: '#f2a33c', fog: '#000000', player: '#d98a3d', ...(o.colors || {}) }, night = o.dark !== false && view !== 'side';
    P.accent = bright(P.accent); P.player = atLeast(P.player, 170); if (night) { P.wall = atLeast(P.wall, 135); P.floor = atLeast(P.floor, 88); if (view === 'first') P.sky = atLeast(P.sky, 46); }
    const warm = o.torch || (night ? [1.12, 0.96, 0.76] : [1, 1, 1]);
    const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
    const root = document.documentElement.style; root.setProperty('--g-accent', P.accent); root.setProperty('--g-font', o.font || 'system-ui,"Segoe UI",sans-serif'); root.setProperty('--g-title', o.titleFont || o.font || 'Georgia,serif');
    const el = (tag, id) => { const e = document.createElement(tag); e.id = id; document.body.append(e); return e; };
    const cv = el('canvas', 'g-c'), c = cv.getContext('2d'), hud = el('div', 'g-hud'), msg = el('div', 'g-msg'), bar = el('div', 'g-bar'), pad = el('div', 'g-pad'), ov = el('div', 'g-ov'); bar.innerHTML = '<i></i>'; msg.setAttribute('role', 'status');
    const low = document.createElement('canvas'), lc = low.getContext('2d'), tex = texture(o.wallTexture || 'brick', P.wall), flo = texture(o.floorTexture || 'stone', P.floor), cei = texture('plaster', P.sky), fog = rgb(P.fog);
    let W = 0, H = 0, buf = null, state = 'menu', last = 0, shake = 0, flashA = 0, flashC = '#fff', msgT = 0, parts = [], keys = {}, aim = { x: 0, y: 0 }, down = false;
    const g = { sound: sounds, art, maze, arena, rnd, pick, clamp, lerp, colors: P, view, keys, time: 0, things: [], enemies: [], shots: [], get state() { return state; }, get w() { return this.map ? this.map[0].length : 0; }, get h() { return this.map ? this.map.length : 0; }, get width() { return this.w; }, get height() { return this.h; } };
    const resize = () => { const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; c.setTransform(d, 0, 0, d, 0, 0); const k = Math.min(1, 640 / W); low.width = Math.max(160, Math.round(W * k)); low.height = Math.max(120, Math.round(H * k)); buf = lc.createImageData(low.width, low.height); };
    addEventListener('resize', resize); resize();

    /* map */
    const cell = (x, y) => { const r = g.map[Math.floor(y)]; return r === undefined ? '#' : r[Math.floor(x)] ?? '#'; };
    const solid = (x, y) => cell(x, y) === '#';
    const free = (x, y, r) => !solid(x - r, y - r) && !solid(x + r, y - r) && !solid(x - r, y + r) && !solid(x + r, y + r);
    /** Steps from a point to every reachable cell. */
    const flow = (x, y) => { const w = g.map[0].length, d = new Int32Array(w * g.map.length).fill(-1), q = [[Math.floor(x), Math.floor(y)]]; if (solid(x, y)) return d; d[q[0][1] * w + q[0][0]] = 0; for (let i = 0; i < q.length; i++) { const [a, b] = q[i]; for (const [k, l] of DIRS) { const n = (b + l) * w + a + k; if (!solid(a + k, b + l) && d[n] < 0) { d[n] = d[b * w + a] + 1; q.push([a + k, b + l]); } } } return d; };
    const sees = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(d * 5); for (let i = 1; i < n; i++) if (solid(lerp(a.x, b.x, i / n), lerp(a.y, b.y, i / n))) return false; return true; };
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const opens = () => { const r = [], w = g.map[0].length, d = view === 'side' ? null : flow(g.player.x, g.player.y); for (let y = 0; y < g.map.length; y++) for (let x = 0; x < w; x++) if (!solid(x, y) && (d ? d[y * w + x] >= 0 : solid(x, y + 1))) r.push({ x: x + 0.5, y: y + 0.5, d: d ? d[y * w + x] : Math.abs(x - g.player.x) }); return r; };
    /** Put things on free cells the player can reach. far = at least this many steps away, or 'max' = the farthest. */
    const spot = (far = 4) => { const used = [...g.things, ...g.enemies], a = opens().filter((p) => !used.some((u) => dist(u, p) < 1)).sort((p, q) => q.d - p.d); if (!a.length) return { x: g.player.x, y: g.player.y }; if (far === 'max') return a[0]; const ok = a.filter((p) => p.d >= far); return pick(ok.length ? ok : a.slice(0, 5)); };
    g.place = (type, a = {}) => { const made = []; for (let i = 0; i < (a.count || 1); i++) { const at = a.x === undefined ? spot(a.far) : a, t = { type, art: type, size: 0.7, glow: true, r: 0.45, ...a, x: at.x, y: at.y, t: rnd(9) }; if (t.draw) t.draw = safe(t.draw); delete t.count; g.things.push(t); made.push(t); } return a.count > 1 ? made : made[0]; };
    g.enemy = (a = {}) => { const made = []; for (let i = 0; i < (a.count || 1); i++) { const at = a.x === undefined ? spot(a.far ?? 10) : a, e = { type: 'enemy', art: 'monster', size: 1, speed: 1.7, sense: 7, r: 0.28, hp: 1, damage: 1, ai: view === 'side' ? 'patrol' : 'hunt', ...a, x: at.x, y: at.y, t: rnd(9), dir: 1, mode: 'roam' }; if (e.draw) e.draw = safe(e.draw); e.ai = safe(e.ai); delete e.count; g.enemies.push(e); made.push(e); } return a.count > 1 ? made : made[0]; };
    g.remove = (t) => { g.things = g.things.filter((x) => x !== t); g.enemies = g.enemies.filter((x) => x !== t); g.shots = g.shots.filter((x) => x !== t); };
    g.count = (type) => g.things.filter((t) => t.type === type).length;
    g.nearest = () => g.enemies.reduce((m, e) => Math.min(m, dist(e, g.player)), Infinity);
    g.sees = sees; g.solid = solid; g.dist = dist;
    g.say = (s, sec = 2.5) => { msg.textContent = s; msg.style.opacity = 1; msgT = sec; };
    g.shake = (n = 0.5) => { shake = Math.max(shake, n); };
    g.flash = (col = '#fff', a = 0.5) => { flashC = col; flashA = a; };
    g.burst = (x, y, col = P.accent, n = 14) => { for (let i = 0; i < n; i++) { const a = rnd(TAU), s = rnd(0.6, 3); parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: rnd(0.3, 0.8), col }); } };
    g.shoot = (a = {}) => { const p = g.player; if (p.cool > 0) return; p.cool = a.every || 0.25; const an = view === 'side' ? (p.face < 0 ? Math.PI : 0) : p.a; g.shots.push({ type: 'shot', art: 'bullet', size: 0.5, x: p.x, y: p.y, vx: Math.cos(an) * (a.speed || 9), vy: Math.sin(an) * (a.speed || 9), life: 1.6, t: 0, glow: true, ...a }); sound.shoot(); };
    g.hurt = (n = 1) => { const p = g.player; if (p.safe > 0 || state !== 'play') return; p.hp -= n; p.safe = 1.2; sound.hurt(); g.shake(0.8); g.flash('#b00d0d', 0.55); if (p.hp <= 0) g.lose(); };
    const finish = (kind, text) => { if (state !== 'play') return; state = kind; if (document.pointerLockElement) document.exitPointerLock(); sound[kind](); if (drone) drone.stop(); setTimeout(() => screen(T[kind], text || o[kind + 'Text'] || '', T.again, begin), kind === 'lose' ? 700 : 300); };
    g.win = (text) => finish('win', text); g.lose = (text) => finish('lose', text);

    /* screens */
    const screen = (h, p, b, fn, small) => { ov.innerHTML = '<h1></h1><p></p><small></small><button type="button"></button>'; const [a, d, s, n] = ov.children; a.textContent = h; d.textContent = p; d.hidden = !p; s.textContent = small || ''; s.hidden = !small; n.textContent = b; n.onclick = fn; ov.hidden = false; n.focus({ preventScroll: true }); };
    const lock = () => { if (view === 'first' && cv.requestPointerLock && matchMedia('(pointer:fine)').matches) { try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* keyboard still works */ } } };
    const help = o.controls || `${view === 'first' ? T.first : view === 'side' ? T.side : T.move}. ${T.pause}.`;
    const run = () => { ov.hidden = true; state = 'play'; audio(); ambience(o.ambience || (o.dark === false ? 'calm' : 'dark')); lock(); keys = g.keys = {}; if (document.activeElement) document.activeElement.blur(); };
    const pause = () => { if (state !== 'play') return; state = 'pause'; if (drone) drone.stop(); if (document.pointerLockElement) document.exitPointerLock(); screen(T.paused, '', T.resume, run, help); };
    const build = () => {
      g.map = (typeof o.map === 'function' ? o.map(g) : o.map) || maze(); const w = Math.max(...g.map.map((r) => r.length)); g.map = g.map.map((r) => String(r).padEnd(w, '#')); g.things = []; g.enemies = []; g.shots = []; parts = []; g.time = 0;
      const p = g.player = { x: 1.5, y: 1.5, a: 0, vx: 0, vy: 0, r: view === 'top' ? 0.24 : 0.3, speed: view === 'side' ? 6 : 2.7, run: 1.7, stamina: 1, light: 5.5, hp: 1, safe: 0, cool: 0, face: 1, jump: 11, gravity: 26, bob: 0, ...(o.player || {}) };
      g.map.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === 'P') { p.x = x + 0.5; p.y = y + 0.5; } })); g.map = g.map.map((r) => r.replace('P', '.'));
      if (solid(p.x, p.y)) { const y = g.map.findIndex((r) => r.includes('.')); p.x = g.map[y].indexOf('.') + 0.5; p.y = y + 0.5; }
      const dir = DIRS.map(([a, b]) => { let n = 0; while (n < 20 && !solid(p.x + a * (n + 1), p.y + b * (n + 1))) n++; return [n, Math.atan2(b, a)]; }).sort((a, b) => b[0] - a[0])[0]; p.a = dir[1];
      for (const [ch, fn] of Object.entries(o.legend || {})) g.map = g.map.map((r, y) => [...r].map((q, x) => { if (q !== ch) return q; fn(g, x + 0.5, y + 0.5); return '.'; }).join(''));
      if (o.setup) o.setup(g);
    };
    const begin = () => { build(); run(); };

    /* input */
    const K = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump', KeyE: 'use', KeyF: 'fire', Enter: 'use' };
    addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') { pause(); return; } if (state !== 'play') return; if (K[e.code]) e.preventDefault(); keys[e.code] = true; if (K[e.code]) keys[K[e.code]] = true; if (!e.repeat && o.onKey) o.onKey(g, K[e.code] || e.code); });
    addEventListener('keyup', (e) => { keys[e.code] = false; const n = K[e.code]; if (n) keys[n] = Object.keys(K).some((k) => K[k] === n && keys[k]); });
    addEventListener('blur', () => { keys = g.keys = {}; if (!/jsdom/.test(navigator.userAgent)) pause(); });
    let locked = false; document.addEventListener('pointerlockchange', () => { const l = !!document.pointerLockElement; if (locked && !l) pause(); locked = l; });
    addEventListener('mousemove', (e) => { if (view === 'first' && document.pointerLockElement && state === 'play') g.player.a += clamp(e.movementX, -120, 120) * 0.0024; aim = { x: e.clientX, y: e.clientY }; });
    cv.addEventListener('mousedown', () => { if (state !== 'play') return; if (view === 'first' && !document.pointerLockElement) lock(); down = true; }); addEventListener('mouseup', () => { down = false; });
    const touch = {}; pad.addEventListener('pointerdown', (e) => { const left = e.clientX < W / 2; if (!left) { if (view === 'side') keys.jump = true; else if (o.onFire) down = true; } touch[e.pointerId] = { x: e.clientX, y: e.clientY, left, a: g.player && g.player.a }; pad.setPointerCapture(e.pointerId); });
    pad.addEventListener('pointermove', (e) => { const t = touch[e.pointerId]; if (!t) return; const dx = e.clientX - t.x, dy = e.clientY - t.y; if (t.left) { keys.left = dx < -18; keys.right = dx > 18; keys.up = dy < -18; keys.down = dy > 18; } else if (view === 'first') g.player.a = t.a + dx * 0.008; });
    const lift = (e) => { const t = touch[e.pointerId]; delete touch[e.pointerId]; if (t && t.left) keys.left = keys.right = keys.up = keys.down = false; else { keys.jump = false; down = false; } }; pad.addEventListener('pointerup', lift); pad.addEventListener('pointercancel', lift);

    /* update */
    const move = (b, dx, dy) => { const s = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.2)); let hit = 0; for (let i = 0; i < s; i++) { if (free(b.x + dx / s, b.y, b.r)) b.x += dx / s; else hit |= 1; if (free(b.x, b.y + dy / s, b.r)) b.y += dy / s; else hit |= 2; } return hit; };
    let field = null, fieldT = 0, beat = 0, stepT = 0;
    const tick = (dt) => {
      const p = g.player; g.time += dt; p.safe -= dt; p.cool -= dt;
      const ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), iy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      if (view === 'side') {
        p.vx = lerp(p.vx, ix * p.speed, 1 - Math.exp(-dt * 14)); if (ix) p.face = ix; const ground = !free(p.x, p.y + 0.06, p.r); p.coyote = ground ? 0.1 : (p.coyote || 0) - dt; const want = keys.jump || keys.up;
        if (want && !p.held && p.coyote > 0) { p.vy = -p.jump; p.coyote = 0; sound.jump(); } p.held = want; if (!want && p.vy < -4) p.vy = -4; p.vy = Math.min(16, p.vy + p.gravity * dt);
        if (move(p, p.vx * dt, p.vy * dt) & 2) p.vy = p.vy > 0 ? 0 : 1; p.moving = !!ix && ground; if (p.y > g.map.length - 0.6) { p.hp = 0; g.lose(); }
      } else {
        let mx = ix, my = iy; if (view === 'first') { const arrows = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0); p.a += arrows * dt * 2.4; const side = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) || (arrows ? 0 : ix), f = -iy; mx = Math.cos(p.a) * f - Math.sin(p.a) * side; my = Math.sin(p.a) * f + Math.cos(p.a) * side; }
        const l = Math.hypot(mx, my), fast = keys.run && p.stamina > 0.02 && l; p.stamina = clamp(p.stamina + (fast ? -dt / 3.5 : dt / 6), 0, 1); p.moving = l > 0; p.running = !!fast;
        if (l) { const s = p.speed * (fast ? p.run : 1) * dt / l; move(p, mx * s, my * s); p.bob += dt * (fast ? 13 : 8); if (view === 'top') { let d = Math.atan2(my, mx) - p.a; d = Math.atan2(Math.sin(d), Math.cos(d)); p.a += d * Math.min(1, dt * 12); } stepT -= dt * (fast ? 1.6 : 1); if (stepT <= 0) { stepT = 0.42; sound.step(fast ? 0.2 : 0.1); } }
        if (o.mouseAim && view === 'top') { const s = scale(); p.a = Math.atan2(aim.y - H / 2, aim.x - W / 2 + s * 0); }
      }
      if (o.onFire && (down || keys.fire)) o.onFire(g);
      fieldT -= dt; if (fieldT <= 0 && g.enemies.length && view !== 'side') { field = flow(p.x, p.y); fieldT = 0.25; }
      const w = g.map[0].length;
      for (const e of g.enemies.slice()) {
        e.t += dt; if (e.stun > 0) { e.stun -= dt; continue; } const d = dist(e, p); let vx = 0, vy = 0;
        if (e.ai === 'patrol') { vx = e.dir; const ahead = e.x + e.dir * (e.r + 0.1); if (solid(ahead, e.y) || (view === 'side' && !solid(ahead, e.y + 1))) { e.dir *= -1; vx = 0; } }
        else if (e.ai === 'hunt' || e.ai === 'roam') {
          const steps = field ? field[Math.floor(e.y) * w + Math.floor(e.x)] : -1, aware = e.ai === 'hunt' && ((d < e.sense && (sees(e, p) || d < e.sense * 0.45)) || (p.running && steps >= 0 && steps < e.sense * 1.3));
          if (aware) { if (e.mode !== 'hunt') { e.mode = 'hunt'; sound.growl(0.35); if (o.onSpotted) o.onSpotted(g, e); } e.lost = 5; } else if (e.mode === 'hunt' && (e.lost -= dt) <= 0) e.mode = 'roam';
          if (d < 1 && sees(e, p)) { vx = p.x - e.x; vy = p.y - e.y; }
          else { const cx = Math.floor(e.x), cy = Math.floor(e.y); if (!e.to || (Math.abs(e.x - e.to[0]) < 0.08 && Math.abs(e.y - e.to[1]) < 0.08) || solid(...e.to)) { const n = DIRS.map(([a, b]) => [cx + a, cy + b]).filter(([a, b]) => !solid(a, b)); let best = null; if (e.mode === 'hunt' && field) best = n.filter(([a, b]) => field[b * w + a] >= 0).sort((a, b) => field[a[1] * w + a[0]] - field[b[1] * w + b[0]])[0]; if (!best && n.length) { const fwd = n.filter(([a, b]) => !e.from || a !== e.from[0] || b !== e.from[1]); best = pick(fwd.length ? fwd : n); } e.from = [cx, cy]; e.to = best ? [best[0] + 0.5, best[1] + 0.5] : [cx + 0.5, cy + 0.5]; } vx = e.to[0] - e.x; vy = e.to[1] - e.y; }
        } else if (typeof e.ai === 'function') { const r = e.ai(g, e, dt) || [0, 0]; vx = r[0]; vy = r[1]; }
        const l = Math.hypot(vx, vy), s = Math.min(l, e.speed * (e.mode === 'hunt' || e.ai !== 'hunt' ? 1 : 0.6) * dt); if (l > 0.001) { const nx = e.x + vx / l * s, ny = e.y + vy / l * s, own = typeof e.ai === 'function' && !e.ghost, q = (v) => Math.sign(v) * e.r; if (!own || !solid(nx + q(vx), e.y)) e.x = nx; if (!own || !solid(e.x, ny + q(vy))) e.y = ny; e.a = Math.atan2(vy, vx); }
        if (d < e.r + p.r + 0.12) { if (view === 'side' && p.vy > 1 && p.y < e.y - 0.2) { e.hp--; p.vy = -p.jump * 0.7; g.burst(e.x, e.y, '#fff'); sound.boom(); if (e.hp <= 0) g.remove(e); } else if (o.onCaught) o.onCaught(g, e); else g.hurt(e.damage); }
      }
      for (const s of g.shots.slice()) { s.t += dt; s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt; if (solid(s.x, s.y) || s.life < 0) { g.burst(s.x, s.y, '#ffe9a8', 5); g.remove(s); continue; } const e = g.enemies.find((q) => dist(q, s) < q.r + 0.2); if (e) { g.remove(s); e.hp--; g.burst(e.x, e.y, '#d8383f'); if (e.hp <= 0) { g.remove(e); sound.boom(); if (o.onKill) o.onKill(g, e); } } }
      for (const t of g.things.slice()) { t.t += dt; const near = dist(t, p) < t.r + p.r; if (near && !t.touched && o.onTouch && state === 'play') o.onTouch(g, t); t.touched = near; }
      const n = view === 'side' || !o.enemySound && o.enemySound !== undefined ? Infinity : g.nearest(); beat -= dt; if (n < 7 && beat <= 0) { sound.heart(0.45 * (1 - n / 8)); beat = 0.35 + n * 0.13; }
      if (o.update && state === 'play') o.update(g, dt);
    };

    /* drawing */
    const scale = () => Math.max(26, Math.min(W, H) / (o.zoom || (view === 'side' ? 10 : o.dark === false ? 11 : 8)));
    const sprite = (ctx, t, s, rot) => { const f = typeof t.draw === 'function' ? t.draw : art[t.art] || art[t.type] || art.gem; ctx.save(); ctx.scale(s * t.size, s * t.size); if (rot) ctx.rotate(rot); f(ctx, t.t || g.time, t.color, t); ctx.restore(); };
    const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
    let shade = null;
    const flat = () => {
      const p = g.player, s = scale(), side = view === 'side', mw = g.map[0].length, mh = g.map.length; let cx = p.x, cy = p.y; if (side) { cx = clamp(cx, Math.min(W / s / 2, mw / 2), Math.max(mw - W / s / 2, mw / 2)); cy = clamp(cy, Math.min(H / s / 2, mh / 2), Math.max(mh - H / s / 2, mh / 2)); }
      c.fillStyle = P.sky; c.fillRect(0, 0, W, H);
      if (side) for (let l = 1; l <= 3; l++) { c.fillStyle = P.wall; c.globalAlpha = 0.1 * l; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W + 40; x += 40) c.lineTo(x, H * (0.45 + l * 0.1) - Math.sin((x + cx * s * 0.12 * l) * 0.006 * (4 - l) + l * 2) * 40 - Math.sin((x + cx * s * 0.12 * l) * 0.017) * 18); c.lineTo(W, H); c.fill(); c.globalAlpha = 1; }
      c.save(); c.translate(W / 2 + rnd(-1, 1) * shake * 10, H / 2 + rnd(-1, 1) * shake * 10); c.scale(s, s); c.translate(-cx, -cy);
      const x0 = Math.max(0, Math.floor(cx - W / s / 2 - 1)), x1 = Math.min(mw, cx + W / s / 2 + 1), y0 = Math.max(0, Math.floor(cy - H / s / 2 - 1)), y1 = Math.min(mh, cy + H / s / 2 + 1), e = 0.01; c.imageSmoothingEnabled = false;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const wall = solid(x, y); if (wall) { c.drawImage(tex, 0, 0, 128, 128, x, y, 1 + e, 1 + e); if (!solid(x, y + 1) && !side) { c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(x, y + 0.72, 1 + e, 0.28); } if (side && !solid(x, y - 1)) { c.fillStyle = P.accent; c.globalAlpha = 0.75; c.fillRect(x, y, 1 + e, 0.1); c.globalAlpha = 1; } } else if (!side) { c.drawImage(flo, 0, 0, 128, 128, x, y, 1 + e, 1 + e); if (hash(x, y) > 0.86) { c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(x + 0.5, y + 0.5, 0.3 * hash(y, x) + 0.1, 0.16, hash(x, 3) * 3, 0, TAU); c.fill(); } if (solid(x, y - 1)) { c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(x, y, 1 + e, 0.22); } } }
      for (const t of [...g.things, ...g.shots, ...g.enemies]) { c.save(); c.translate(t.x, t.y + (t.type === 'door' || t.type === 'enemy' || t.vx !== undefined ? 0 : Math.sin(t.t * 2.4) * 0.05)); if (!side && t.type === 'enemy') { c.fillStyle = 'rgba(0,0,0,.4)'; c.beginPath(); c.ellipse(0, 0.42, 0.3, 0.1, 0, 0, TAU); c.fill(); } sprite(c, t, 1); c.restore(); }
      c.save(); c.translate(p.x, p.y); if (p.safe > 0 && Math.floor(g.time * 14) % 2) c.globalAlpha = 0.4; if (side) { c.translate(0, p.r - 0.45); c.scale(p.face * 0.9, 0.9); (p.draw || art.hero)(c, g.time, P.player, p); } else { c.rotate(p.a); (p.draw || art.heroTop)(c, g.time, P.player, p); } c.restore();
      for (const q of parts) { c.globalAlpha = clamp(q.t * 2, 0, 1); c.fillStyle = q.col; c.fillRect(q.x - 0.04, q.y - 0.04, 0.08, 0.08); } c.globalAlpha = 1;
      if (o.drawWorld) o.drawWorld(g, c);
      c.restore();
      if (o.dark !== false && !side) dark(s, cx, cy);
    };
    // darkness with light that stops at walls
    const dark = (s, cx, cy) => {
      const p = g.player, k = 0.5; if (!shade) shade = document.createElement('canvas'); if (shade.width !== Math.ceil(W * k) || shade.height !== Math.ceil(H * k)) { shade.width = Math.ceil(W * k); shade.height = Math.ceil(H * k); } const d = shade.getContext('2d'); d.setTransform(1, 0, 0, 1, 0, 0); d.globalCompositeOperation = 'source-over'; d.clearRect(0, 0, shade.width, shade.height); d.fillStyle = `rgba(${fog},.94)`; d.fillRect(0, 0, shade.width, shade.height); d.setTransform(k * s, 0, 0, k * s, (W / 2 - cx * s) * k, (H / 2 - cy * s) * k); d.globalCompositeOperation = 'destination-out';
      const lit = (x, y, r, a, n, al) => { d.beginPath(); const from = a === null ? 0 : a - 0.62, span = a === null ? TAU : 1.24; if (a !== null) d.moveTo(x, y); for (let i = 0; i <= n; i++) { const an = from + span * i / n, dx = Math.cos(an), dy = Math.sin(an); let l = 0; while (l < r && !solid(x + dx * l, y + dy * l)) l += 0.07; l = Math.min(r, l + 0.5); d.lineTo(x + dx * l, y + dy * l); } d.closePath(); const gr = d.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(0,0,0,${al})`); gr.addColorStop(0.55, `rgba(0,0,0,${al * 0.75})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); d.fillStyle = gr; d.fill(); };
      const fl = 1 + Math.sin(g.time * 17) * 0.015 + (g.nearest() < 5 ? rnd(-0.07, 0.03) : 0); lit(p.x, p.y, p.light * 0.62 * fl, null, 110, 0.95); lit(p.x, p.y, p.light * 1.7 * fl, p.a, 90, 0.9);
      for (const t of g.things) if (t.glow && Math.abs(t.x - cx) < W / s && Math.abs(t.y - cy) < H / s) lit(t.x, t.y, typeof t.glow === 'number' ? t.glow : 1.15, null, 22, 0.7);
      c.imageSmoothingEnabled = true; c.drawImage(shade, 0, 0, W, H); for (const e of g.enemies) if (e.mode === 'hunt' && Math.abs(e.x - cx) < W / s) { c.fillStyle = e.eyes || '#ff3b1f'; const x = W / 2 + (e.x - cx) * s, y = H / 2 + (e.y - cy) * s; for (const q of [-1, 1]) { c.beginPath(); c.arc(x + q * s * 0.075, y - s * 0.25 * e.size, s * 0.035, 0, TAU); c.fill(); } }
      c.fillStyle = P.accent; c.globalAlpha = 0.05; c.fillRect(0, 0, W, H); c.globalAlpha = 1;
    };
    // first person: ray casting with textured walls, floor and ceiling, fog and a torch beam
    const first = () => {
      const p = g.player, w = low.width, h = low.height, D = buf.data, zb = new Float32Array(w), fov = 0.72, dx = Math.cos(p.a), dy = Math.sin(p.a), px = -dy * fov, py = dx * fov, unit = h * 0.95 / (fov * 2) * Math.max(1, w / h), hor = h / 2 + (p.moving ? Math.sin(p.bob) * h * 0.012 : 0) + rnd(-1, 1) * shake * h * 0.03, isDark = o.dark !== false, R = isDark ? p.light * 1.5 : 18, amb = isDark ? 0.1 : 0.75, fl = isDark ? 1 + Math.sin(g.time * 13) * 0.02 + (g.nearest() < 5 ? rnd(-0.16, 0.04) : 0) : 1;
      const L = (d, sx, sy) => { const b = isDark ? Math.max(0, 1 - Math.hypot((sx - w / 2) / (w * 0.5), (sy - h / 2) / (h * 0.62)) * 0.8) : 1; return clamp((1 - d / (R * 1.9)) * (amb + (1 - amb) * b) * 1.75 / (1 + d * d * (isDark ? 0.045 : 0.004)) * fl, 0, 1.6); };
      for (let x = 0; x < w; x++) {
        const k = 2 * x / w - 1, rx = dx + px * k, ry = dy + py * k; let mx = Math.floor(p.x), my = Math.floor(p.y); const ax = Math.abs(1 / (rx || 1e-9)), ay = Math.abs(1 / (ry || 1e-9)), sx = rx < 0 ? -1 : 1, sy = ry < 0 ? -1 : 1; let tx = (rx < 0 ? p.x - mx : mx + 1 - p.x) * ax, ty = (ry < 0 ? p.y - my : my + 1 - p.y) * ay, sd = 0;
        for (let i = 0; i < 70; i++) { if (tx < ty) { tx += ax; mx += sx; sd = 0; } else { ty += ay; my += sy; sd = 1; } if (solid(mx, my)) break; }
        const d = Math.max(0.05, sd ? ty - ay : tx - ax); zb[x] = d; const lh = unit / d, top = hor - lh / 2, bot = hor + lh / 2; let u = sd ? p.x + d * rx : p.y + d * ry; u = Math.floor((u - Math.floor(u)) * 128) & 127;
        for (let y = 0; y < h; y++) { let t, i, dd = d, q = 1; if (y >= top && y < bot) { i = ((Math.floor((y - top) / lh * 128) & 127) * 128 + u) * 4; t = tex.px; q = sd ? 0.78 : 1; } else { const s = y > hor ? y - hor : hor - y; dd = unit / 2 / Math.max(0.5, s); const fx = p.x + dd * rx, fy = p.y + dd * ry; i = ((Math.floor((fy - Math.floor(fy)) * 128) & 127) * 128 + (Math.floor((fx - Math.floor(fx)) * 128) & 127)) * 4; t = y > hor ? flo.px : cei.px; if (y <= hor && o.openSky) { const o4 = (y * w + x) * 4; D[o4] = cei.px[0]; D[o4 + 1] = cei.px[1]; D[o4 + 2] = cei.px[2]; D[o4 + 3] = 255; continue; } }
          const l = L(dd, x, y) * q, f = clamp(1 - l, 0, 1), o4 = (y * w + x) * 4; D[o4] = t[i] * l * warm[0] + fog[0] * f; D[o4 + 1] = t[i + 1] * l * warm[1] + fog[1] * f; D[o4 + 2] = t[i + 2] * l * warm[2] + fog[2] * f; D[o4 + 3] = 255; }
      }
      lc.putImageData(buf, 0, 0);
      const list = [...g.things, ...g.enemies, ...g.shots, ...parts.map((q) => ({ ...q, size: 0.12, part: true, t: 0 }))].map((t) => { const ex = t.x - p.x, ey = t.y - p.y, inv = 1 / (px * dy - dx * py); return { t, X: inv * (dy * ex - dx * ey), Z: inv * (-py * ex + px * ey) }; }).filter((q) => q.Z > 0.15 && q.Z < R * 2.2).sort((a, b) => b.Z - a.Z);
      for (const { t, X, Z } of list) {
        const sz = unit / Z, cx = w / 2 * (1 + X / Z), vis = []; for (let x = Math.max(0, Math.floor(cx - sz * t.size / 2)); x < Math.min(w, cx + sz * t.size / 2); x++) if (zb[x] > Z) { if (vis.length && vis[vis.length - 1][1] === x) vis[vis.length - 1][1]++; else vis.push([x, x + 1]); } if (!vis.length) continue;
        const lift = t.type === 'enemy' || t.type === 'door' || t.stand ? 0.5 - t.size / 2 : 0.12 + Math.sin((t.t || 0) * 2.4) * 0.04, cy = hor + sz * lift, li = t.glow ? Math.max(0.75, L(Z, cx, cy)) : clamp(L(Z, cx, cy), 0.12, 1);
        lc.save(); lc.beginPath(); for (const [a, b] of vis) lc.rect(a, 0, b - a, h); lc.clip();
        if (t.glow && !t.part) { const gr = lc.createRadialGradient(cx, cy, 0, cx, cy, sz * 0.55); gr.addColorStop(0, P.accent); gr.addColorStop(1, 'transparent'); lc.globalAlpha = 0.3 * clamp(1.4 - Z / R, 0, 1); lc.fillStyle = gr; lc.fillRect(cx - sz, cy - sz, sz * 2, sz * 2); }
        lc.globalAlpha = clamp((R * 2 - Z) / R, 0, 1); lc.translate(cx, cy); if (t.part) { lc.fillStyle = t.col; lc.fillRect(-sz * 0.03, -sz * 0.03, sz * 0.06, sz * 0.06); } else { lc.filter = li < 0.98 ? `brightness(${li.toFixed(2)})` : 'none'; if (t.type === 'enemy') { lc.shadowColor = 'rgba(255,70,40,.55)'; lc.shadowBlur = Math.min(24, sz * 0.06); } sprite(lc, t, sz); } lc.restore();
      }
      c.imageSmoothingEnabled = true; c.drawImage(low, 0, 0, W, H);
      const v = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72); v.addColorStop(0, 'transparent'); v.addColorStop(1, isDark ? 'rgba(0,0,0,.75)' : 'rgba(0,0,0,.25)'); c.fillStyle = v; c.fillRect(0, 0, W, H);
    };
    const frame = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; if (state === 'play') tick(dt); shake = Math.max(0, shake - dt * 1.6); flashA = Math.max(0, flashA - dt * 1.4); msgT -= dt; if (msgT <= 0) msg.style.opacity = 0;
      for (const q of parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.t -= dt; } parts = parts.filter((q) => q.t > 0);
      if (state === 'menu') { g.time += dt; if (view === 'first') g.player.a += dt * 0.12; }
      if (view === 'first') first(); else flat(); if (o.draw) o.draw(g, c, W, H);
      if (flashA > 0) { c.globalAlpha = flashA; c.fillStyle = flashC; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
      const lines = o.hud ? [].concat(o.hud(g)) : [], txt = lines.join('\n'); if (hud.dataset.t !== txt) { hud.dataset.t = txt; hud.replaceChildren(...lines.map((l) => { const s = document.createElement('span'); s.textContent = l; return s; })); } hud.hidden = state === 'menu'; bar.hidden = view === 'side' || state !== 'play' || g.player.stamina > 0.99; bar.firstChild.style.width = g.player.stamina * 100 + '%';
      requestAnimationFrame(frame);
    };
    document.title = document.title || o.title; early = true; build(); early = false; if (again) { again = false; queueMicrotask(build); } screen(o.title || document.title, o.intro || '', T.play, begin, help); requestAnimationFrame(frame); window.game = g; return g;
  }
  window.Game = { start, maze, arena, sound, art, texture, rnd, pick, clamp, lerp };
})();
