// Místní hledání volných fotek (CC0) v rejstříku photo-index.json.gz, který dělá tools/photo-index.mjs z Wikimedia Commons (kategorie Images from Unsplash).
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';

const FILE = new URL('./photo-index.json.gz', import.meta.url);
const STOP = new Set('a an the of in on at and or with for by to from is are its it this that photo photos image picture pictures view detail close closeup up small big old new nice beautiful modern cozy warm professional real custom people person homemade handmade fresh delicious tasty local traditional happy quality best luxury elegant rustic natural bright dark light web website real estate online'.split(' '));
// slova, která modely píšou, a jak totéž pojmenovali autoři fotek
const SAME = { carpentry: 'carpenter woodworking', carpenter: 'carpentry woodworking', woodworking: 'carpentry carpenter', workshop: 'workbench tools', joinery: 'carpentry woodworking', furniture: 'table chair sofa', wooden: 'wood', wood: 'wooden timber', timber: 'wood lumber', cafe: 'coffee coffeehouse', coffeehouse: 'cafe coffee', barista: 'coffee cafe', espresso: 'coffee', cappuccino: 'coffee', latte: 'coffee', bakery: 'bread pastry baking', pastry: 'croissant cake dessert', pastries: 'croissant cake bakery', bread: 'bakery loaf', cake: 'dessert', restaurant: 'dining food table', food: 'dish meal', meal: 'food dish', gym: 'fitness exercise', fitness: 'gym exercise', workout: 'fitness gym', hair: 'barber hairdresser', hairdresser: 'barber hair', barber: 'hairdresser barbershop beard razor', barbershop: 'barber', tattoo: 'tattooed', grooming: 'dog', garden: 'plant flower', gardening: 'garden plant', florist: 'flower bouquet', flower: 'bouquet', office: 'desk computer', desk: 'office workspace', workspace: 'desk office', computer: 'laptop', laptop: 'computer desk', hotel: 'bedroom room', bedroom: 'bed', kitchen: 'cooking', car: 'automobile', automobile: 'car', garage: 'car', bike: 'bicycle', bicycle: 'bike cycling', cycling: 'bicycle', mountain: 'hiking', hiking: 'mountain trail', forest: 'tree', dog: 'puppy', cat: 'kitten', wedding: 'bride', concert: 'music stage', music: 'guitar concert', yoga: 'meditation', spa: 'massage candle', beer: 'brewery bar', brewery: 'beer', wine: 'vineyard', construction: 'building scaffolding', builder: 'construction', house: 'home architecture', home: 'house interior', tailor: 'sewing fabric', sewing: 'fabric thread', book: 'library reading', bookstore: 'book library', library: 'book', school: 'classroom book', child: 'kid', kid: 'child', doctor: 'medical hospital', dentist: 'medical', ceramic: 'pottery', pottery: 'ceramic clay', jewelry: 'jewellery ring', tool: 'hammer', lake: 'water', river: 'water', farm: 'field agriculture', vegetable: 'food market', fruit: 'food market', ice: 'icecream', tea: 'teapot cup' };
// samo o sobě neříká, o čem web je: „barber shop“ bez holiče nechceme, holiče bez obchodu ano
const LOOSE = new Set('shop store studio room office table interior exterior background texture outdoor indoor service equipment product business work making cup repair'.split(' '));
const stem = (w) => w === 'woods' ? 'forest' : w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 4 && /(sh|ch|x|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w;
export const words = (s) => [...new Set(String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z]{2,}/g) || [])].filter((w) => !STOP.has(w)).map(stem);

/** Tvary fotek (poměr šířka/výška) – stejné pro místní rejstřík i hledání na síti (photos.mjs). */
export const fits = { wide: (k) => k > 1.2, tall: (k) => k < 0.85, square: (k) => k > 0.8 && k < 1.25 };

let db = null;
function load() {
  if (db) return db;
  let list = []; try { list = JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE)).toString('utf8')); } catch { /* bez rejstříku: hledá se na síti */ }
  const post = new Map(); // slovo → Map(číslo fotky → váha místa)
  const put = (i, text, k) => { for (const w of words(text)) { const m = post.get(w) || post.set(w, new Map()).get(w); m.set(i, Math.max(m.get(i) || 0, k)); } };
  list.forEach(([title, , , tags, desc], i) => { put(i, title.replace(/\(Unsplash.*|\.\w+$/g, ''), 1); put(i, tags, 0.9); put(i, desc, 0.6); });
  return (db = { list, post });
}

/** Náhled souboru na Commons v jedné ze standardních šířek (jiné šířky Wikimedia omezuje). */
export function commonsUrl(title, w, width = 1920) {
  const f = title.replace(/ /g, '_'), m = crypto.createHash('md5').update(f).digest('hex'), e = encodeURIComponent(f), dir = `${m[0]}/${m.slice(0, 2)}/${e}`;
  return w > width ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${dir}/${width}px-${e}` : `https://upload.wikimedia.org/wikipedia/commons/${dir}`;
}

/** Nejlepší fotky na dotaz; first = slova hledaná u předchozích fotek, ať se k sobě hodí. Bez shody aspoň s hlavním slovem nevrací nic. */
export function searchIndex(query, shape, max = 24) {
  const { list, post } = load(); if (!list.length) return [];
  const asked = words(query); if (!asked.length) return [];
  const idf = (w) => { const n = post.get(w)?.size || 0; return n ? Math.log(1 + list.length / n) : 0; }, score = new Map(), hit = new Map();
  for (const w of asked) {
    const here = new Map(), own = post.get(w); for (const [i, k] of own || []) here.set(i, k * idf(w));
    for (const s of words(SAME[w] || '')) for (const [i, k] of post.get(s) || []) here.set(i, Math.max(here.get(i) || 0, k * 0.55 * Math.min(idf(s), idf(w) || 9)));
    for (const [i, v] of here) { score.set(i, (score.get(i) || 0) + v); hit.set(i, (hit.get(i) || 0) + (own?.has(i) ? 1 : 0.7)); } // příbuzné slovo není celá shoda
  }
  const about = new Set(), core = asked.filter((w) => !LOOSE.has(w)); for (const w of core.length ? core : asked) for (const s of [w, ...words(SAME[w] || '')]) for (const i of post.get(s)?.keys() || []) about.add(i);
  const fit = fits[shape] || (() => true);
  return [...score].filter(([i]) => about.has(i)).map(([i, s]) => { const [t, w, h, tags] = list[i]; return [i, s * (0.35 + 0.65 * hit.get(i) / asked.length) * (fit(w / h) ? 1 : 0.45) * (/\b(men|women|man|woman|portrait|girl|boy|people)\b/i.test(t + ' ' + tags) && !/\b(man|woman|men|women|people|team|portrait|couple|bride|girl|boy|child|kid)/i.test(query) ? 0.7 : 1) * (0.92 + Math.random() * 0.16)]; }) // skoro stejně dobré fotky se střídají, ať nemají všechny kavárny tutéž
    .sort((a, b) => b[1] - a[1]).slice(0, max).map(([i]) => { const [title, width, height, tags] = list[i]; return { url: commonsUrl(title, width), title: [title.replace(/\s*\(Unsplash.*|\.\w+$/g, ''), ...tags.split('|').slice(0, 4)].filter(Boolean).join(', '), width, height, local: true, foreign_landing_url: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(title.replace(/ /g, '_')), license: 'cc0' }; });
}
