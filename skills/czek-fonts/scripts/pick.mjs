// Výběr písma: node pick.mjs "kavárna s pražírnou v Liberci" → doporučený pár + 2 náhrady, hotový <link> a CSS.
//              node pick.mjs check "Fredoka" "Inter"       → umí česky? není to výchozí AI font?
//              node pick.mjs list                          → všechny páry
import fs from 'node:fs';

const D = JSON.parse(fs.readFileSync(new URL('../fonts.json', import.meta.url), 'utf8'));
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const words = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
const fam = (f) => encodeURIComponent(f).replace(/%20/g, '+');
const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && a.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)) === b.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)));

export function link(p) {
  const w = (s) => [...new Set(s)].sort((a, b) => a - b).join(';');
  const q = p.display === p.body ? `family=${fam(p.body)}:wght@${w([...p.bw.split(';'), p.dw])}`
    : `family=${fam(p.display)}${p.dw === '400' ? '' : ':wght@' + p.dw}&family=${fam(p.body)}:wght@${w(p.bw.split(';'))}`;
  return `https://fonts.googleapis.com/css2?${q}&display=swap`;
}

/** Páry seřazené podle shody s popisem; při shodě rozhodne otisk popisu, ať dva weby nevypadají stejně. */
export function rank(brief) {
  const b = words(brief);
  const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return D.pairs.map((p) => {
    const m = words(p.mood);
    return { p, score: b.filter((w) => m.some((x) => same(w, x))).length, tie: hash(norm(brief) + p.id) };
  }).sort((x, y) => y.score - x.score || x.tie - y.tie);
}

export function check(name) {
  const is = (l) => l.some((f) => norm(f) === norm(name));
  if (is(D.noCzech)) return `${name}: NE – chybí česká písmena (ě č ř ů…), nadpis by skákal do jiného fontu`;
  if (is(D.overused)) return `${name}: NE – výchozí font AI webů, vyber jiný (nech ho jen když ho má značka uživatele)`;
  if (is(D.czech)) return `${name}: ano – umí česky a není okoukaný`;
  return `${name}: neověřeno – v Google Fonts musí mít Latin Extended; ověř ě š č ř ž ů ť ď ň na snímku`;
}

const css = (p) => `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${link(p)}">

:root { --font-display: "${p.display}", sans-serif; --font-body: "${p.body}", sans-serif; }
body { font-family: var(--font-body); line-height: 1.55; }
h1, h2, h3 { font-family: var(--font-display); font-weight: ${p.dw}; letter-spacing: ${p.tracking}; text-wrap: balance; }
h1 { font-size: clamp(${(2.4 * p.size).toFixed(2)}rem, ${(6.5 * p.size).toFixed(1)}vw, ${(5 * p.size).toFixed(2)}rem); line-height: ${p.leading}; }
h2 { font-size: clamp(${(1.6 * p.size).toFixed(2)}rem, ${(3.4 * p.size).toFixed(1)}vw, ${(2.75 * p.size).toFixed(2)}rem); line-height: ${Math.max(1, p.leading + 0.05).toFixed(2)}; }`;

if (process.argv[1] && import.meta.url.endsWith(encodeURI(process.argv[1].replace(/\\/g, '/').split('/').pop()))) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd) { console.log('použití: node pick.mjs "<co je to za web>" | check "<font>"… | list'); process.exit(2); }
  if (cmd === 'check') console.log(rest.map(check).join('\n'));
  else if (cmd === 'list') for (const p of D.pairs) console.log(`${p.id}: ${p.display} + ${p.body} – ${p.mood.split(' / ')[0]}`);
  else {
    // Stavba podle šablony: browser design změřil písma předlohy (.czek/web/<host>/design-*.json) → ta mají přednost
    // (živý test 10. 12.: agent 3× vyměnil Saira Semi Condensed šablony NOVAK za pár z tohoto seznamu)
    try {
      const web = '.czek/web';
      const found = fs.existsSync(web) ? fs.readdirSync(web).flatMap((h) => { try { return fs.readdirSync(`${web}/${h}`).filter((f) => /^design-.*\.json$/.test(f)).map((f) => `${web}/${h}/${f}`); } catch { return []; } }) : [];
      const fonts = [...new Set(found.flatMap((f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).fonts || []; } catch { return []; } }))].filter((f) => !/^(system-ui|sans-serif|serif|-apple-system|inter var)$/i.test(f));
      if (fonts.length && process.env.CZEK_FONTS_IGNORE_TEMPLATE !== '1') {
        const p = { display: fonts[0], body: fonts[1] || fonts[0], dw: '700', bw: '400;500', tracking: '-0.01em', size: 1, leading: 1.05 };
        console.log(`Písmo předlohy (změřeno v ${found[0]}): ${fonts.join(', ')} – při stavbě podle šablony použij TOHLE, nevybírej jiné.\n${fonts.map(check).join('\n')}\n\n${css(p)}\n\n(Jiné písmo jen když předloha nemá volné písmo: CZEK_FONTS_IGNORE_TEMPLATE=1 node pick.mjs "…")`);
        process.exit(0);
      }
    } catch {}
    const exact = D.pairs.find((p) => p.id === cmd);
    const r = exact ? [{ p: exact }] : rank([cmd, ...rest].join(' ')).slice(0, 3);
    console.log(`Písmo: ${r[0].p.display} + ${r[0].p.body} (${r[0].p.note})\n\n${css(r[0].p)}`);
    if (r.length > 1) console.log(`\nJiná nálada? Spusť znovu s id: ${r.slice(1).map((x) => `${x.p.id} (${x.p.display} + ${x.p.body})`).join(', ')}`);
  }
}
