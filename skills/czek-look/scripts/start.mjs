// Nový web jedním příkazem (totéž co nástroj site_start v czek-ai): fotky + barvy z nich + písma + styly s komponentami.
// node start.mjs [--dir složka] [--dark] "co je to za web a nálada" "coffee shop interior:1:wide; espresso machine:1; latte art:1:tall"
import { siteTool } from './photos.mjs';
import { baseCss, guide, pickCharacter } from './sitebase.mjs';
import { pickPair, fontCss } from './fontpairs.mjs';

const a = process.argv.slice(2), take = (k) => { const i = a.indexOf(k); return i < 0 ? null : a.splice(i, 2)[1]; };
const dir = take('--dir') || '.', dark = a.includes('--dark'), [about, photos = ''] = a.filter((x) => x !== '--dark');
if (!about) { console.log('usage: node start.mjs [--dir folder] [--dark] "<what the site is and its mood>" "<words:count:shape; …>"'); process.exit(2); }
const q = () => ({ describe: q, optional: q }), plug = { tool: Object.assign((x) => x, { schema: { string: q, enum: q } }) };
console.log(await siteTool(plug, { directory: process.cwd() }, { baseCss, guide, pickPair, fontCss, pickCharacter }).execute({ about, photos, theme: dark ? 'dark' : 'light' }, { directory: (await import('node:path')).resolve(dir) }));
process.exit(0);
