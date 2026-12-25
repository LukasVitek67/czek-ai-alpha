// Skutečné fotky do webu + paleta z nich. Bez závislostí; nástroj `photos` v czek-guard i příkazová řádka (skill czek-look).
// Proč: weby z Lovable vypadají dobře hlavně proto, že mají opravdové obrázky a jednu sadu barev, ze které je všechno.
// Naše kavárny (19. 12.) neměly jedinou fotku. Zdroj: Wikimedia Commons a Openverse, jen CC0 a volná díla (bez povinnosti uvádět autora).
// Generování přes Pollinations zkoušeno: rozmazané a s vodoznakem → nepoužito.
import fs from 'node:fs';
import path from 'node:path';
import { searchIndex, coverage, toEnglish, fits } from './photoindex.mjs';
import { openBrowser, findBrowser } from './cdp.mjs';

const COMMONS = 'https://commons.wikimedia.org/w/api.php', OPENVERSE = 'https://api.openverse.org/v1/images/';
// Pravidla Wikimedie pro programy: jméno, verze a kontakt (uživatel 19. 12. 2026 souhlasil s odkazem na veřejné repo).
const UA = { 'user-agent': 'czek-ai-photo-bot/1.0 (https://github.com/LukasVitek67/czek-ai-alpha)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const both = (signal, ms) => AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]);

// Wikimedia Commons: bez klíče, jen díla bez omezení. Když řekne počkat (retry-after, obvykle 5–10 s), počkáme.
async function commons(query, signal) {
  const u = new URL(COMMONS);
  for (const [k, v] of Object.entries({ action: 'query', format: 'json', generator: 'search', gsrnamespace: 6, gsrsearch: `${query} filetype:bitmap haslicense:unrestricted`, gsrlimit: 20, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: 1920, iiextmetadatafilter: 'LicenseShortName' })) u.searchParams.set(k, v);
  for (let go = 0; ; go++) {
    const r = await fetch(u, { headers: UA, signal: both(signal, 20000) });
    if (r.status === 429 && go < 2) { await sleep(Math.min(15, Number(r.headers.get('retry-after')) || 7) * 1000 + 300); continue; }
    if (!r.ok) throw new Error(r.status === 429 ? 'the photo library is rate limited right now, try again in a minute' : 'photo library answered HTTP ' + r.status);
    const j = await r.json(); if (j.error && go < 3) { await sleep(2500 * (go + 1)); continue; } // „Search is currently too busy“ přijde s HTTP 200
    return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index).map((p) => ({ i: p.imageinfo?.[0], title: p.title.replace(/^File:|\.\w+$/g, '') }))
      .filter(({ i }) => i?.thumburl && i.mime === 'image/jpeg' && /^(cc0|public domain|pdm?\b)/i.test(i.extmetadata?.LicenseShortName?.value || ''))
      .map(({ i, title }) => ({ url: i.thumburl, title, width: i.width, height: i.height }));
  }
}
// Openverse (fotobanky StockSnap, rawpixel): přesnější fotky, ale bez registrace jen 10 hledání denně → jen když místní rejstřík
// nemá aspoň FULL plných shod (kuchyní má 31 z 30 460 fotek). Hledá všechna slova najednou, proto nejvýš 3 a jen ta, která rejstřík zná.
let dryUntil = 0; // vyčerpaný denní limit: hodinu se neptat
async function openverse(query, shape, signal, budget) {
  if (Date.now() < dryUntil || budget.left-- <= 0) return [];
  const u = new URL(OPENVERSE);
  for (const [k, v] of Object.entries({ q: query, license: 'cc0,pdm', page_size: '20', mature: 'false', source: 'stocksnap,rawpixel', ...(shape ? { aspect_ratio: shape } : {}) })) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: UA, signal: both(signal, 20000) });
  if (r.status === 429) dryUntil = Date.now() + 3600000;
  return r.ok ? (await r.json()).results || [] : [];
}
// muzejní sbírky, archiv, mapy, lidé na schůzích: na web firmy nepatří
const ODD = /\b(museum|MET|LCCN\w*|NARA|DP\d+|class|meeting|conference|president|minister|signs?|map|plan|diagram|chart|logo|poster|portrait|painting|drawing|engraving|design for|century|statue|stamp|coin|ruins?|damage|war|army|navy|1[5-9]\d\d|16-17c|IMG|DSC\w*)\b/i;
export const tidy = (hits) => [...hits.filter((r) => !ODD.test(r.title)), ...hits.filter((r) => ODD.test(r.title))];
const FULL = 8;
export async function search(query, shape, signal, first, budget = { left: 1 }) {
  query = toEnglish(query);
  const own = searchIndex(query, shape), { known, full } = coverage(query); if (own.length >= 3 && full >= FULL) return own; // místní rejstřík: bez limitu a hezčí než běžné hledání
  const stock = first || known.length ? await openverse((known.length ? known.slice(0, 3) : query.trim().split(/\s+/).slice(0, 3)).join(' '), shape, signal, budget).catch(() => []) : [];
  if (stock.length + own.length >= 3) return [...stock, ...own];
  let more = await commons(query, signal); const words = query.trim().split(/\s+/);
  if (more.length < 3 && words.length > 2) more = [...more, ...await commons(words.slice(0, 2).join(' '), signal)]; // hledá všechna slova najednou → zkusit kratší
  const ok = fits[shape] || (() => true); more = tidy(more);
  return [...own, ...stock, ...more.filter((r) => ok(r.width / r.height)), ...more.filter((r) => !ok(r.width / r.height))];
}

// běží ve stránce: zmenší na JPEG a spočítá barvy (převládající světlost, odstín neutrálů, nejvýraznější odstín)
const WORK = `async (b64, max) => {
  const img = await createImageBitmap(await (await fetch('data:application/octet-stream;base64,' + b64)).blob());
  const k = Math.min(1, max / Math.max(img.width, img.height)), w = Math.round(img.width * k), h = Math.round(img.height * k);
  const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(img, 0, 0, w, h);
  const s = new OffscreenCanvas(48, 48), x = s.getContext('2d'); x.drawImage(img, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data, f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), bins = Array.from({ length: 24 }, () => [0, 0]); let L = 0, A = 0, B = 0, C = 0, white = 0;
  for (let i = 0; i < d.length; i += 4) { if (Math.min(d[i], d[i + 1], d[i + 2]) > 235) white++; const r = f(d[i]), g = f(d[i + 1]), b = f(d[i + 2]); const l = Math.cbrt(.4122 * r + .5363 * g + .0515 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), n = Math.cbrt(.0883 * r + .2817 * g + .6300 * b);
    const a = 1.978 * l - 2.4286 * m + .4506 * n, q = .0259 * l + .7828 * m - .8087 * n; L += .2105 * l + .7936 * m - .0041 * n; A += a; B += q;
    const ch = Math.hypot(a, q), hue = (Math.atan2(q, a) * 180 / Math.PI + 360) % 360, e = bins[Math.floor(hue / 15) % 24]; C += ch; if (ch > .04) { e[0] += ch; e[1] = Math.max(e[1], ch); } }
  const N = d.length / 4, buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: .82 })).arrayBuffer()); let o = ''; for (let i = 0; i < buf.length; i += 8192) o += String.fromCharCode(...buf.subarray(i, i + 8192));
  return { w, h, white: white / N, grey: C / N < 0.012, light: L / N, hue: Math.round((Math.atan2(B, A) * 180 / Math.PI + 360) % 360), bins: bins.map((e, i) => [i * 15 + 7, e[0], e[1]]).sort((p, q) => q[1] - p[1]).slice(0, 5), data: btoa(o) };
}`;

/** Sada barev z fotek: neutrály v odstínu fotky, jeden akcent; kontrast textu i tlačítka je u obou variant aspoň 4,5:1. */
export function palette(shots) {
  const sum = new Map();
  for (const s of shots) for (const [h, n] of s.bins) sum.set(h, (sum.get(h) || 0) + n);
  const order = [...sum].sort((a, b) => b[1] - a[1]).map(([h]) => h);
  const accent = order.find((h) => h < 275 || h > 345) ?? 35; // fialová = nejčastější znak stránky od AI
  const n = shots[0]?.hue ?? accent;
  const t = (o) => Object.entries(o).map(([k, v]) => `--${k}: oklch(${v});`).join(' ');
  return {
    light: t({ bg: `0.985 0.005 ${n}`, surface: `0.95 0.012 ${n}`, line: `0.87 0.016 ${n}`, ink: `0.22 0.025 ${n}`, muted: `0.45 0.03 ${n}`, accent: `0.46 0.125 ${accent}`, 'on-accent': `0.99 0.005 ${n}` }),
    dark: t({ bg: `0.17 0.012 ${n}`, surface: `0.22 0.016 ${n}`, line: `0.33 0.02 ${n}`, ink: `0.95 0.01 ${n}`, muted: `0.75 0.02 ${n}`, accent: `0.78 0.12 ${accent}`, 'on-accent': `0.18 0.02 ${n}` }),
  };
}

const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'photo';
const free = (dir, name, ext = '.jpg') => { for (let i = 1; ; i++) { const f = path.join(dir, `${name}${i > 1 ? '-' + i : ''}${ext}`); if (!fs.existsSync(f)) return f; } };

/** Najde, stáhne a zmenší fotky; existující soubory nikdy nepřepíše. queries = [{ query, count, shape }] */
export async function getPhotos(dir, queries, { folder = 'images', max = 1600, signal } = {}) {
  if (!findBrowser()) throw new Error('Chrome or Edge is needed to prepare the photos and none was found');
  const out = path.resolve(dir, folder), rel = path.relative(path.resolve(dir), out);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('folder must be inside the project');
  const budget = { left: 3 }; // z 10 hledání v Openverse denně nejvýš 3 na jeden web
  const b = await openBrowser(), seen = new Set(), all = [], notes = [], t0 = Date.now(); let pool = []; // zbylé fotky z prvního (nejlepšího) hledání = záloha
  try {
    const p = await b.newPage({ w: 200, h: 200 });
    for (const q of queries.slice(0, 6)) {
      const want = Math.min(4, Math.max(1, q.count || 1)); let got = 0, spare = 5, why = '';
      const hits = (await search(q.query, q.shape, signal, q === queries[0], budget).catch((e) => { if (signal?.aborted) throw e; why = e.message; return []; })).filter((r) => r.width >= 1000 && !seen.has(r.url));
      if (q === queries[0]) pool = hits.filter((r) => r.tags);
      const good = tidy(hits).filter((r) => r.tags || r.local || !ODD.test(r.title));
      if (Date.now() - t0 > 100000 && all.length >= 3) { notes.push(`skipped "${q.query}": the photo library is slow now`); continue; }
      for (const r of [...good, ...pool.filter((p) => !good.includes(p) && !seen.has(p.url)).slice(0, 6), ...hits.filter((h) => !good.includes(h))]) {
        if (got >= want) break; if (seen.has(r.url)) continue;
        seen.add(r.url);
        try {
          let a; for (let go = 0; ; go++) { // Wikimedia dovolí po sekundě jeden obrázek: počkat, jak si řekne
            a = await fetch(r.url, { headers: UA, signal: both(signal, 20000) }); if (a.status !== 429 || go > 4) break;
            await sleep(Math.min(12, Math.max(1.2, Number(a.headers.get('retry-after')) || 3)) * 1000);
          }
          if (a.status === 429) { why = 'the photo library is rate limited right now'; break; }
          if (!a.ok || !/^image\/(jpeg|png|webp)/.test(a.headers.get('content-type') || '')) continue;
          const buf = Buffer.from(await a.arrayBuffer()); if (buf.length > 25e6) continue;
          const s = await p.eval(`(${WORK})(${JSON.stringify(buf.toString('base64'))}, ${max})`, 30000);
          if (s.w < 700 && s.h < 700) continue;
          if ((s.white > 0.2 || s.grey) && spare-- > 0) continue; // výrobek na bílém pozadí: na stránce vypadá jako z katalogu
          fs.mkdirSync(out, { recursive: true });
          const file = free(out, slug(q.query)); fs.writeFileSync(file, Buffer.from(s.data, 'base64'), { flag: 'wx' });
          const { data, grey, ...rest } = s; got++;
          all.push({ ...rest, file: path.relative(dir, file).replace(/\\/g, '/'), about: [r.title, ...(r.tags || []).slice(0, 8).map((t) => t.name)].filter(Boolean).join(', ').slice(0, 160), source: r.foreign_landing_url, license: r.license });
        } catch (e) { if (signal?.aborted) throw e; }
      }
      if (!got) notes.push(`nothing usable for "${q.query}" (${why || 'try simpler English words'})`);
    }
  } finally { await b.close(); }
  // seznam volných fotek: uživatel ví, co má vyměnit za vlastní, a kontrola webu pozná, co není jeho práce
  if (all.length) { try { const f = path.join(out, 'FOTKY.txt'); if (!fs.existsSync(f)) fs.writeFileSync(f, 'Volné fotky z databáze (public domain), vyměň je za vlastní:\n'); fs.appendFileSync(f, all.map((p) => `${path.basename(p.file)}: ${p.about}${p.source ? ' (' + p.source + ')' : ''}\n`).join('')); } catch { /* jen informace */ } }
  return { photos: all, notes, colors: all.length ? palette(all) : null };
}

export function report({ photos, notes, colors }) {
  return [
    ...photos.map((s) => `${s.file}  ${s.w}x${s.h}, ${s.light > 0.62 ? 'light' : s.light < 0.42 ? 'dark' : 'mid-tone'}; shows: ${s.about}`), ...notes,
    ...(colors ? ['', 'Colours taken from these photos (pick ONE set, text and button contrast is already at least 4.5:1):', `light  :root { ${colors.light} }`, `dark   :root { ${colors.dark} }`, '', 'The photos are public domain (CC0), no credit needed. Set width, height and a real alt text. Text goes beside a photo or on a solid panel, not straight on a busy one.'] : []),
  ].join('\n');
}

const parseQuery = (s) => { const [query, count, shape] = String(s).split(':').map((x) => x.trim()); return { query, count: +count || 1, shape: /^(wide|tall|square)$/.test(shape || '') ? shape : undefined }; };

export function photosTool(plug, ctx) {
  const z = plug.tool.schema;
  return plug.tool({
    description: 'Get real, free photographs (public domain) into the project, plus a matching colour palette computed from them. Use it for any website about a place, product, food, people, travel or craft when the user gave no photos: a page with real photos looks designed, one without looks like a template. One call with all the photos you need (a hero and 2-4 details). Returns file paths, what each photo shows and ready CSS colour variables.',
    args: {
      photos: z.string().describe('At most 6 entries separated by ";", each "words:count:shape". Words = 2-4 simple English words for what is in the picture, count 1-4, shape wide | tall | square (both optional). Example: "coffee shop interior:1:wide; espresso machine:2"'),
      folder: z.string().optional().describe('Folder in the project, default "images"'),
    },
    async execute(args, t) {
      try { return report(await getPhotos(t?.directory || ctx?.directory || process.cwd(), [].concat(args.photos || []).join(';').split(/[;\n]/).filter((x) => x.trim()).map(parseQuery), { folder: args.folder || 'images', signal: t?.abort })); } catch (e) { return `Photos are not available: ${e?.message || e}. Design the page without photos (typography, colour blocks); do not draw SVG pictures of objects instead.`; }
    },
  });
}

/** Nový web: fotky + barvy z nich + písma + základ stylů (sitebase.mjs) jedním voláním. */
// nástroj k používání, ne web k prohlížení: fotka kalkulačky vedle kalkulačky nikomu nepomůže
const APP = /\b(calculator|kalkula[cč]k\w*|to-?do|task list|converter|p[rř]evodn[ií]k|timer|stopwatch|pomodoro|dashboard|admin|editor|notes app|tracker|generator|chat app|quiz|kv[ií]z|(web )?app(lication)?|aplikace|tool)\b/i, PLACE = /\b(landing|company|shop|studio|agency|caf[eé]|restaurant|firm\w*|portfolio|website for|web pro|page for|promot\w*|present\w*)\b/i;
export const APP_GUIDE = `Nothing was written: this is an app people use, so it needs no photos and no landing page sections. Write it directly, in one file unless the user wants otherwise:
- The tool itself is the first and only thing on screen, with no intro text about it. Centre it, give it one clear width, and make the main control the largest.
- Colours: neutral background, one accent for the main action only, text contrast at least 4.5:1. One font with Czech letters (system-ui is fine here). Same radius everywhere, no gradients.
- Every action also works from the keyboard, shows a visible pressed/focus state, and the current state is readable at a glance. Keep the user's data in localStorage when losing it would hurt.
- Handle the ugly cases: empty input, wrong input (say what is wrong), very long values, repeated clicks, dividing by zero, 0.1 + 0.2 (round to 12 significant digits). Never use eval.
- Controls at least 44 px high, and the layout works at 375 px width.`;

export function siteTool(plug, ctx, { baseCss, guide, pickPair, fontCss, pickCharacter }) {
  const z = plug.tool.schema;
  return plug.tool({
    description: 'Start a NEW website (landing page, café, shop, company, portfolio, event…): puts real free photos into the project and writes a finished stylesheet with colours taken from the photos, a fitting font pair and ready components (openings, sections, price rows, forms, buttons). Then you write index.html using its classes. Call it once, before writing any HTML, when the user has no design of their own. Not for existing projects, games or web apps and tools (calculator, to-do, converter, dashboard).',
    args: {
      about: z.string().describe('What the site is and its mood, one sentence'),
      photos: z.string().describe('Photos to find, at most 6 entries separated by ";", each "words:count:shape" in simple English, the opening photo first, then 2-4 details. Example: "coffee shop interior:1:wide; espresso machine:1; latte art:1:tall; bakery croissant:1"'),
      theme: z.enum(['light', 'dark']).optional().describe('light (default) or dark when the place or mood is dark'),
      folder: z.string().optional().describe('Subfolder for the new site; needed when the project folder already has other files in it'),
    },
    async execute(args, t) {
      const root = t?.directory || ctx?.directory || process.cwd(), dir = path.resolve(root, args.folder || '.'), rel = path.relative(root, dir);
      if (rel.startsWith('..') || path.isAbsolute(rel)) return 'folder must be inside the project.';
      if (APP.test(args.about || '') && !PLACE.test(args.about || '')) return APP_GUIDE;
      let r = { photos: [], notes: [], colors: null };
      try { r = await getPhotos(dir, String(args.photos || '').split(/[;\n]/).filter((x) => x.trim()).map(parseQuery), { signal: t?.abort }); } catch (e) { r.notes.push(`Photos are not available (${e?.message || e}): use "open-type" and no images.`); }
      const pair = pickPair(String(args.about || '')), character = pickCharacter(String(args.about || '')), c = r.colors || palette([{ hue: 60, bins: [[(String(args.about || '').length * 47) % 260, 1, 0.1]] }]);
      fs.mkdirSync(dir, { recursive: true });
      const css = free(dir, 'site', '.css'); fs.writeFileSync(css, baseCss({ colors: c[args.theme === 'dark' ? 'dark' : 'light'], font: fontCss(pair), character }), { flag: 'wx' });
      const at = rel ? rel.replace(/\\/g, '/') + '/' : '';
      return [`Written: ${at}${path.basename(css)} (${args.theme === 'dark' ? 'dark' : 'light'}, fonts ${pair.display} + ${pair.body})`, ...r.photos.map((s) => `${at}${s.file}  ${s.w}x${s.h}; shows: ${s.about}`), ...r.notes, ...(r.photos.length && r.photos.length < 3 ? ['A site needs about 3 photos: call `photos` once for 2 more details (other, simpler words) before writing the page.'] : []), '', 'Public domain photos, no credit needed. Paths in HTML are relative to index.html. Real alt text, width and height on each.', '', guide(path.basename(css), character)].join('\n');
    },
  });
}

// node photos.mjs [--dir <projekt>] "coffee shop interior:1:wide" "espresso machine:2"
// (v OpenCode je argv[1] cesta uvnitř binárky, která na disku není → nic s ní nedělat, jen porovnat jméno)
if (path.basename(process.argv[1] || '') === 'photos.mjs') {
  const a = process.argv.slice(2), i = a.indexOf('--dir'), dir = i >= 0 ? a.splice(i, 2)[1] : process.cwd();
  if (!a.length) { console.log('node photos.mjs [--dir <project>] "coffee shop interior:1:wide" "espresso machine:2"'); process.exit(1); }
  getPhotos(dir, a.map(parseQuery)).then((r) => { console.log(report(r)); process.exit(0); }, (e) => { console.error(String(e.message || e)); process.exit(1); });
}
