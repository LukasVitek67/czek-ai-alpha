// Obrázky, video (snímky) a zvuk pro úlohy see-* a hear-*. Kreslí se tady, takže správnou odpověď známe přesně.
function media() {
  const canvas = (w, h) => { const e = document.createElement('canvas'); e.width = w; e.height = h; const c = e.getContext('2d'); c.fillStyle = '#fbfaf6'; c.fillRect(0, 0, w, h); return [e, c]; };
  const disc = (c, x, y, r, col, line) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = col; c.fill(); if (line) { c.strokeStyle = line; c.lineWidth = 2; c.stroke(); } };
  const out = {};

  { // ---- scéna
    const [e, c] = canvas(1000, 800);
    const red = [[70, 80], [105, 95], [88, 130], [150, 70], [178, 100], [165, 140], [230, 85], [205, 150], [250, 135], [120, 165], [62, 160]];
    for (const [x, y] of red) disc(c, x, y, 26, '#d23b32', '#8c1f19');
    c.fillStyle = '#e7c873'; c.fillRect(210, 60, 60, 46); // částečně zakrývá dva kruhy
    const tri = [[330, 60, 22, 0.2], [380, 90, 16, 1.1], [350, 130, 26, 2.4], [420, 60, 12, 0.7], [440, 120, 20, 1.9], [400, 165, 15, 0.1], [322, 178, 18, 2.9]];
    for (const [x, y, r, a] of tri) { c.fillStyle = '#2f66c0'; c.beginPath(); for (let i = 0; i < 3; i++) c.lineTo(x + r * Math.cos(a + i * 2.094), y + r * Math.sin(a + i * 2.094)); c.fill(); }
    for (const [x, y] of [[475, 70], [465, 168]]) { c.fillStyle = '#2f66c0'; c.fillRect(x - 11, y - 11, 22, 22); } // čtverce, ne trojúhelníky
    // hodiny 7:52, ručičky skoro stejně dlouhé, bez číslic
    disc(c, 640, 120, 82, '#fff', '#444'); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; disc(c, 640 + 70 * Math.sin(a), 120 - 70 * Math.cos(a), i % 3 ? 2.5 : 5, '#444'); }
    const hand = (t, l, w) => { c.strokeStyle = '#222'; c.lineWidth = w; c.beginPath(); c.moveTo(640, 120); c.lineTo(640 + l * Math.sin(t * 2 * Math.PI), 120 - l * Math.cos(t * 2 * Math.PI)); c.stroke(); }; hand((7 + 52 / 60) / 12, 46, 6); hand(52 / 60, 58, 4);
    const star = (x, y, r, col) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.42 : r; c.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)); } c.fill(); };
    star(790, 70, 33, '#d9902f'); star(880, 110, 37, '#7d4aa0'); star(800, 165, 35, '#2f9a84'); star(950, 60, 31, '#c9403a');
    // graf
    const bars = [37, 62, 18, 85, 54]; c.strokeStyle = '#333'; c.fillStyle = '#333'; c.lineWidth = 2; c.font = '15px sans-serif'; c.beginPath(); c.moveTo(70, 250); c.lineTo(70, 520); c.lineTo(440, 520); c.stroke();
    for (const v of [0, 25, 50, 75, 100]) { c.fillStyle = '#333'; c.fillText(String(v), 32, 525 - v * 2.5); c.fillRect(64, 519 - v * 2.5, 6, 2); } bars.forEach((v, i) => { c.fillStyle = ['#3f7cac', '#a3b18a', '#bc6c25', '#588157', '#6d597a'][i]; c.fillRect(95 + i * 68, 520 - v * 2.5, 40, v * 2.5); });
    // uzavřená křivka a čtverečky
    const K = (t) => [720 + (150 + 45 * Math.sin(5 * t)) * Math.cos(t), 400 + (95 + 38 * Math.cos(4 * t)) * Math.sin(t)]; c.strokeStyle = '#111'; c.lineWidth = 3; c.beginPath(); const poly = []; for (let i = 0; i <= 240; i++) { const p = K(i / 240 * 2 * Math.PI); poly.push(p); c.lineTo(...p); } c.stroke();
    const inPoly = (x, y) => { let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > y) !== (poly[j][1] > y) && x < (poly[j][0] - poly[i][0]) * (y - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) r = !r; return r; };
    let inside = 0; for (const [x, y] of [[720, 400], [660, 380], [790, 420], [600, 400], [850, 360], [700, 330], [760, 470], [560, 300], [900, 470], [640, 450], [820, 320], [720, 520], [580, 480], [845, 420], [690, 440]]) {
      const pts = [[-7, -7], [7, -7], [-7, 7], [7, 7]].map(([a, b]) => inPoly(x + a, y + b)), near = poly.some((p) => Math.hypot(p[0] - x, p[1] - y) < 14); if (near) continue; if (pts.every(Boolean)) inside++; c.fillStyle = '#2c8f4e'; c.fillRect(x - 7, y - 7, 14, 14);
    }
    // nakloněný šedý kód s málo kontrastem
    const code = 'R7QK2W9ZB4'; [...code].forEach((ch, i) => { c.save(); c.translate(150 + i * 72, 690 + 22 * Math.sin(i * 1.3)); c.rotate(0.45 * Math.sin(i * 2.1 + 1)); c.transform(1, 0, -0.3, 1, 0, 0); c.font = '46px serif'; c.fillStyle = '#c3c0b8'; c.fillText(ch, 0, 0); c.restore(); }); c.strokeStyle = '#d4d1c8'; c.lineWidth = 2; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(120, 620 + i * 16); c.bezierCurveTo(400, 700 - i * 12, 600, 600 + i * 20, 900, 640 + i * 12); c.stroke(); }
    out.scene = { images: [e.toDataURL('image/png')], truth: { circles: red.length, triangles: tri.length, clock: '7:52', code, bars, biggest: 'purple', inside } };
  }
  { // ---- propletené čáry a mřížka
    const [e, c] = canvas(900, 1000), map = { A: 4, B: 1, C: 6, D: 3, E: 2, F: 5 }, X = (i) => 110 + i * 136, knots = [[2, 4, 0, 5, 1, 3], [5, 1, 3, 0, 4, 2], [0, 3, 5, 2, 1, 4]];
    c.font = '28px sans-serif'; c.textAlign = 'center'; c.fillStyle = '#222'; [...'ABCDEF'].forEach((l, i) => { c.fillText(l, X(i), 40); c.fillText(String(i + 1), X(i), 690); }); c.strokeStyle = '#333'; c.lineWidth = 2.5;
    [...'ABCDEF'].forEach((l, i) => { const p = [[X(i), 55], ...knots.map((k, r) => [X(k[i]), 55 + (r + 1) * 150]), [X(map[l] - 1), 660]]; c.beginPath(); c.moveTo(...p[0]); for (let k = 1; k < p.length; k++) { const d = (p[k][1] - p[k - 1][1]) / 2; c.bezierCurveTo(p[k - 1][0], p[k - 1][1] + d, p[k][0], p[k][1] - d, ...p[k]); } c.stroke(); });
    const rows = ['1011011101101', '0110111011010', '1111011110111', '1010101011011', '0111110101110', '1101101111101']; rows.forEach((r, y) => [...r].forEach((v, x) => { c.strokeStyle = '#bbb'; c.lineWidth = 1; c.strokeRect(190 + x * 40, 730 + y * 40, 40, 40); if (v === '1') { c.fillStyle = '#555'; c.fillRect(191 + x * 40, 731 + y * 40, 38, 38); } }));
    out.lines = { images: [e.toDataURL('image/png')], truth: { map, grid: rows.map((r) => [...r].filter((v) => v === '1').length) } };
  }
  { // ---- video: kelímky, auto, semafor, ptáci
    const swaps = [null, [1, 3], [2, 4], null, [0, 3], [3, 4], [1, 2], null, [0, 2], [2, 3]], car = [60, 170, 260, 390, 480, 600, 660, 560, 430, 250], lights = ['red', 'red', 'orange', 'green', 'green', 'green', 'orange', 'red', 'red', 'green'], COL = { red: '#d23b32', orange: '#e79a2b', green: '#2f9a55' }, birds = { 1: ['#3a62b5'], 2: ['#3a62b5', '#7a4a21'], 5: ['#111111'], 8: ['#7a4a21', '#c03a78'] }; let ball = 1; const images = [];
    for (let f = 0; f < 10; f++) {
      const [e, c] = canvas(760, 420); c.fillStyle = '#444'; c.font = '16px sans-serif'; c.fillText('frame ' + (f + 1), 12, 22); disc(c, 720, 40, 16, COL[lights[f]], '#333');
      for (let i = 0; i < 5; i++) { const x = 110 + i * 135; c.fillStyle = '#9b7653'; c.beginPath(); c.moveTo(x - 26, 160); c.lineTo(x + 26, 160); c.lineTo(x + 38, 240); c.lineTo(x - 38, 240); c.fill(); } if (f === 0) disc(c, 110 + ball * 135, 256, 11, '#e3b21b', '#7c5f07');
      if (swaps[f]) { const [a, b] = swaps[f].map((i) => 110 + i * 135); c.strokeStyle = '#222'; c.lineWidth = 3; c.beginPath(); c.moveTo(a, 150); c.quadraticCurveTo((a + b) / 2, 70, b, 150); c.stroke(); for (const [x, s] of [[a, 1], [b, -1]]) { c.beginPath(); c.moveTo(x, 152); c.lineTo(x + s * 2, 136); c.lineTo(x + s * 14, 144); c.fillStyle = '#222'; c.fill(); } ball = ball === swaps[f][0] ? swaps[f][1] : ball === swaps[f][1] ? swaps[f][0] : ball; }
      c.fillStyle = '#c0392b'; c.fillRect(car[f], 350, 64, 22); c.fillRect(car[f] + 14, 336, 34, 16); disc(c, car[f] + 14, 374, 8, '#222'); disc(c, car[f] + 50, 374, 8, '#222'); (birds[f] || []).forEach((col, i) => { c.strokeStyle = col; c.lineWidth = 4; const x = 200 + f * 45 + i * 110, y = 48 + i * 18; c.beginPath(); c.moveTo(x - 16, y - 8); c.quadraticCurveTo(x - 6, y - 12, x, y); c.quadraticCurveTo(x + 6, y - 12, x + 16, y - 8); c.stroke(); });
      images.push(e.toDataURL('image/png'));
    }
    out.video = { images, truth: { ball: ball + 1, swaps: swaps.filter(Boolean).length, turn: 7, lights, birds: 4 } };
  }
  { // ---- zvuk: melodie v g moll, kliky, sklouznutí dolů
    const rate = 16000, notes = [['G4', 1], ['A#4', 1], ['D5', 2], ['C5', 1], ['A#4', 1], ['A4', 2], ['F#4', 1], ['A4', 1], ['D4', 2], ['D#4', 1], ['G4', 1], ['C5', 1], ['A#4', 1], ['A4', 1], ['F#4', 1], ['G4', 3]], bpm = 132, eighth = 30 / bpm, N = 'C C# D D# E F F# G G# A A# B'.split(' '), s = [];
    const add = (sec, fn) => { const n = Math.round(sec * rate); for (let i = 0; i < n; i++) s.push(fn(i / rate, i / n)); };
    for (const [name, len] of notes) { const f = 440 * 2 ** ((N.indexOf(name.slice(0, -1)) + 12 * (Number(name.at(-1)) + 1) - 69) / 12); add(len * eighth, (t) => Math.exp(-t * 3) * Math.min(1, t * 200) * (0.5 * Math.sin(2 * Math.PI * f * t) + 0.22 * Math.sin(4 * Math.PI * f * t) + 0.1 * Math.sin(6 * Math.PI * f * t))); }
    add(0.5, () => 0); const gaps = [0.3, 0.12, 0.12, 0.4, 0.15, 0.3, 0.1, 0.1, 0.35]; for (const g of gaps) add(g, (t) => (t < 0.012 ? 0.8 * Math.sin(2 * Math.PI * 2500 * t) : 0)); add(0.4, () => 0); let ph = 0; add(0.9, (t, u) => { ph += 2 * Math.PI * (900 - 500 * u) / rate; return 0.4 * Math.sin(ph); });
    const b = new DataView(new ArrayBuffer(44 + s.length * 2)), w = (o, t) => [...t].forEach((x, i) => b.setUint8(o + i, x.charCodeAt(0))); w(0, 'RIFF'); b.setUint32(4, 36 + s.length * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, s.length * 2, true);
    s.forEach((x, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32000, true)); let bin = ''; const u8 = new Uint8Array(b.buffer); for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
    out.audio = { audio: btoa(bin), truth: { notes: notes.map((x) => x[0]), bpm, key: 'G minor', clicks: gaps.length, second: 'down' } };
  }
  return out;
}
