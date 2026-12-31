'use strict';
// Styly OpenCode upravené při načítání okna kvůli plynulosti.
// Pravidlo tvaru „A:has(B) C“ nutí Chromium po každé změně stránky projít skoro všechny prvky. 31. 12. 2026 změřeno na chatu se 60 odpověďmi:
// přidání jednoho prvku 47 ms, bez těchto pravidel 6 ms; při posouvání jen 5 snímků za sekundu. OpenCode 1.19.5 jich má 15. Tady se přepíšou
// na rovnocenná bez :has. „A:has(B)“ na konci pravidla (mění jen A) je levné a zůstává. Totéž platí pro naše styly, hlídá to test/oc-css.js.
const W = '[data-slot=tabs-trigger-wrapper]', C = '[data-slot=tabs-trigger-close-button]', T = '[data-slot=tabs-trigger]', HASC = `${W}:has(${C})`, IND = '[data-slot=radio-group-indicator]', RW = '[data-slot=radio-group-wrapper]';
const RULES = [
  // přepínač voleb: rámeček při ovládání klávesnicí, skrytý posuvník bez vybrané volby
  [`${RW}:has([data-slot=radio-group-item-input]:focus-visible) ${IND}`, `${RW}:focus-within ${IND}`],
  [`${RW}:not(:has([data-slot=radio-group-item-input][data-checked])) ${IND}`, `${RW} ${IND}:not([style])`],
  // záložky: křížek je hned za tlačítkem záložky, takže stačí sousedství
  [`${W}:has([data-selected]) ${C}{`, `${W} [data-selected]~${C}{`],
  [`${HASC} ${T}`, `${W} ${T}:not(:last-child)`],
  [`${W}:has([data-selected]) [data-component=icon]`, `${W} [data-selected] [data-component=icon]`],
  [`${HASC} ${C}`, `${W} ${C}`],
  // seznam zpráv: vybraný název je uvnitř tlačítka
  ['[data-slot=message-nav-item]:has([data-slot=message-nav-title-preview][data-active]) [data-slot=message-nav-message-button]', '[data-slot=message-nav-message-button]:has([data-slot=message-nav-title-preview][data-active])'],
  // oznámení s ikonou
  ['&:has(>[data-icon])>[data-content]', '&>[data-icon]~[data-content]'], ['&:has(>[data-icon])>[data-close-button]', '&>[data-close-button]:has(~[data-icon])'], ['&:has(>[data-icon]) [data-slot=toast-v2-actions]', '&>[data-icon]~* [data-slot=toast-v2-actions],&>[data-icon]~[data-slot=toast-v2-actions]'],
  // mezera mezi položkami rozbalovacího seznamu: „jakékoli dva sousedy“ přepočítalo při posouvání celý chat, protože v něm řádky pořád přibývají
  ['>*:not([role=presentation])+*:not([role=presentation])', '>[role=option]+[role=option]'], ['>:not([role=presentation])+:not([role=presentation])', '>[role=option]+[role=option]'],
  ['[data-component=markdown] li>p+p{', '[data-component=markdown] li>p:not(:first-child){'],
  // záložky v horní liště
  [':has([data-titlebar-tab]:hover)', ':hover'], ['[data-slot=titlebar-tab-item]:has([data-component=icon-button-v2]:focus-visible) ', '[data-slot=titlebar-tab-item]:focus-within '],
];
const isMainStyle = (url) => /\/assets\/index-[\w-]+\.css(\?|$)/.test(url);
function patchCss(css) { let out = css, done = 0; for (const [from, to] of RULES) if (out.includes(from)) { out = out.replaceAll(from, to); done++; } return { css: out, done, all: RULES.length }; }

/** Sousední pravidla, která Chromium neumí omezit: vlevo od + nebo ~ jen značka či cokoli („b + span“, „> :not(x) + :not(x)“) a mění běžnou
 *  značku bez třídy, id a atributu. Každý přidaný prvek pak přepočítá všechny takové značky v okolí, u chatu tisíce. */
const named = (c) => /[.#[]/.test(c.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ''));
function costlySiblings(css) {
  const bad = new Set();
  for (const m of css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{};]*[+~][^{};]*)\{/g)) {
    // rozložit na jednotlivé selektory (i uvnitř :is a :where) a ty na díly mezi kombinátory
    const split = (t, re) => { const out = []; let part = '', d = 0; for (const c of t) { if (c === '(' || c === '[') d++; if (c === ')' || c === ']') d--; if (!d && re.test(c)) { out.push(part, c); part = ''; } else part += c; } out.push(part); return out; };
    const all = split(m[1], /,/).filter((x) => x !== ','); for (const x of [...all]) for (const g of x.matchAll(/:(?:is|where)\(((?:[^()]|\([^()]*\))*)\)/g)) all.push(...split(g[1], /,/).filter((y) => y !== ','));
    for (const sel of all) { const t = split(sel.trim().replace(/\s*([>+~])\s*/g, '$1'), /[>+~\s]/).filter((x) => x !== ''), last = t[t.length - 1] || ''; if (named(last) || /::/.test(last)) continue; for (let k = 1; k < t.length - 1; k++) if (/^[+~]$/.test(t[k]) && !named(t[k - 1])) { bad.add(sel.trim().replace(/\s+/g, ' ')); break; } }
  }
  return [...bad];
}
/** Selektory, ve kterých :has nerozhoduje o svém vlastním prvku, ale o jiném (potomek, soused). Prázdné = v pořádku. */
function costlyHas(css) {
  const bad = new Set(), text = css.replace(/\/\*[^]*?\*\//g, '');
  for (const m of text.matchAll(/([^{};]*:has\([^{};]*)\{/g)) {
    let part = '', depth = 0; const parts = []; for (const c of m[1]) { if (c === '(' || c === '[') depth++; if (c === ')' || c === ']') depth--; if (c === ',' && !depth) { parts.push(part); part = ''; } else part += c; } parts.push(part);
    for (const p of parts) for (const h of p.matchAll(/:has\(/g)) { let i = h.index + h[0].length, d = 1; for (; d && i < p.length; i++) d += p[i] === '(' ? 1 : p[i] === ')' ? -1 : 0; let nest = 0; for (let k = i; k < p.length; k++) { if (p[k] === '(' || p[k] === '[') nest++; else if (p[k] === ')' || p[k] === ']') { if (nest) nest--; } else if (!nest && /[\s>+~]/.test(p[k]) && p.slice(k).trim()) { bad.add(p.trim().replace(/\s+/g, ' ')); break; } } }
  }
  return [...bad];
}
module.exports = { patchCss, isMainStyle, costlyHas, costlySiblings, RULES };
