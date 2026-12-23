'use strict';
// Logo czek-ai: „Č“, jehož háček je fajfka (ček = check, česky a hotovo). Žlutá české tužky a grafit.
// Kresba stojí jen na oblouku a úhlu 45°: konce písmene jsou rovnoběžné s ramenem fajfky.
// Jediný zdroj pro ikony (tools/make-icon.js) a vzhled okna (src/ocLook.js); kopii cest má src/ocPreload.js
// (preload v sandboxu nesmí načítat soubory), shodu hlídá test/logo.js.
const YELLOW = '#f2b632', GRAPHITE = '#1b1c1e';
// souřadnice na plátně 64 × 64; malé velikosti mají silnější tahy, větší mezeru a méně okraje
const BIG = { cx: 32.4, cy: 40.8, r: 11.8, w: 7.4, gap: 3, tick: 6, left: 6.6, right: 12.6, vx: 30.6, tile: 14 };
const SMALL = { cx: 32.4, cy: 41, r: 13, w: 8.6, gap: 4, tick: 7, left: 7, right: 14, vx: 30, tile: 12 };
const D = Math.SQRT1_2;

/** Obrysy značky: oblouk písmene a mnohoúhelník fajfky. */
function shape(g) {
  const tip = g.cy - g.r - g.w / 2 - g.gap;            // spodní hrot fajfky
  const vy = tip - (g.tick / 2) * Math.SQRT2, h = g.tick / 2;
  const L = [g.vx - g.left * D, vy - g.left * D], R = [g.vx + g.right * D, vy - g.right * D];
  const o = h * D, m = h * Math.SQRT2;
  return {
    arc: { x: g.cx, y: g.cy, r: g.r, w: g.w },
    tick: [[g.vx, vy + m], [L[0] - o, L[1] + o], [L[0] + o, L[1] - o], [g.vx, vy - m], [R[0] - o, R[1] - o], [R[0] + o, R[1] + o]],
  };
}
const f = (n) => String(Math.round(n * 100) / 100);
/** Cesty pro SVG: { letter, tick }, obojí jako výplň. */
function paths(g = BIG) {
  const s = shape(g), a = s.arc, O = a.r + a.w / 2, I = a.r - a.w / 2;
  const p = (r, sy) => `${f(a.x + r * D)} ${f(a.y + sy * r * D)}`;
  return {
    letter: `M${p(O, -1)}A${f(O)} ${f(O)} 0 1 0 ${p(O, 1)}L${p(I, 1)}A${f(I)} ${f(I)} 0 1 1 ${p(I, -1)}Z`,
    tick: 'M' + s.tick.map((q) => q.map(f).join(' ')).join('L') + 'Z',
  };
}
/** Adresa obrázku pro CSS: značka bez dlaždice. */
function dataUrl(letter, tick, g = BIG) {
  const p = paths(g);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='16 6 28 52'><path fill='${letter}' d='${p.letter}'/><path fill='${tick}' d='${p.tick}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

module.exports = { shape, paths, dataUrl, BIG, SMALL, YELLOW, GRAPHITE };
