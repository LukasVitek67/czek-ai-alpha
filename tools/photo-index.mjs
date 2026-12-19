// Rejstřík volných fotek pro nástroje site_start / photos: kategorie „Images from Unsplash“ na Wikimedia Commons (CC0, přes oficiální API).
// node tools/photo-index.mjs [surová data] → src/guard/photo-index.json.gz. Hledá se v něm místně: bez denního limitu a i když je vyhledávač Wikimedie přetížený.
import fs from 'node:fs'; import zlib from 'node:zlib';
const H = { 'user-agent': 'czek-ai-photo-bot/1.0 (https://github.com/LukasVitek67/czek-ai-alpha)' }, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tmp = process.argv[2] || '.tmp/photo-index-raw.json';
let cont = {}, rows = [], n = 0; try { ({ cont, rows } = JSON.parse(fs.readFileSync(tmp, 'utf8'))); } catch { /* od začátku */ }
const plain = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&\w+;/g, ' ').replace(/\s+/g, ' ').trim();
while (cont && !process.env.ONLY) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  for (const [k, v] of Object.entries({ action: 'query', format: 'json', formatversion: 2, generator: 'categorymembers', gcmtitle: 'Category:Images from Unsplash', gcmtype: 'file', gcmlimit: 500, prop: 'imageinfo', iiprop: 'size|mime|extmetadata', iiextmetadatafilter: 'Categories|ImageDescription|LicenseShortName', iiextmetadatalanguage: 'en', maxlag: 5, ...cont })) u.searchParams.set(k, v);
  let r, j; try { r = await fetch(u, { headers: H, signal: AbortSignal.timeout(40000) }); j = await r.json(); } catch (e) { j = { error: { code: e.message } }; }
  if (j.error) { await sleep(1000 * (Number(r?.headers.get('retry-after')) || 6)); if (++n > 60) throw new Error(JSON.stringify(j.error).slice(0, 200)); continue; }
  for (const p of j.query?.pages || []) { const i = p.imageinfo?.[0]; if (!i || i.mime !== 'image/jpeg') continue; const m = i.extmetadata || {}; rows.push([p.title.slice(5), i.width, i.height, m.Categories?.value || '', plain(m.ImageDescription?.value).slice(0, 300), m.LicenseShortName?.value || '']); }
  cont = j.continue || null; fs.writeFileSync(tmp, JSON.stringify({ cont, rows })); await sleep(400);
}
// jen CC0, dost velké, s popisem obsahu; meta kategorie pryč
const META = /^(CC-|Images? |Files |Unsplash|Unknown|Taken with|Photograph(s|y) (by|taken)|Self-published|Uploaded|Media |Pages |All |Extracted|Featured|Quality|Valued|Commons|.*(missing SDC|review needed|needing|Creative Commons|uncategori[sz]ed|reviewed licenses|source|\bEXIF\b|Canon|Nikon|Sony|Fujifilm|iPhone))/i;
const out = [], seen = new Set();
for (const [title, w, h, cats, desc, lic] of rows) {
  if (!/^(CC0|Public domain)/i.test(lic) || Math.min(w, h) < 1200 || Math.max(w, h) / Math.min(w, h) > 2.6 || seen.has(title)) continue; seen.add(title);
  const name = title.replace(/\.\w+$/, '').replace(/\(Unsplash[^)]*\)/, '').replace(/\b\d{4}-\d\d-\d\d\b/g, '').trim(), tags = cats.split('|').map((c) => c.trim()).filter((c) => c && !META.test(c));
  const author = /\d{4}-\d\d-\d\d|\(Unsplash\)?.*\b20\d\d\b/.test(title) || /^[A-Z][\w'’-]+ [A-Z][\w'’-]+ 20\d\d/.test(title), text = author ? '' : name; if (!tags.length && !text) continue;
  out.push([title, w, h, tags.join('|').slice(0, 220), !author && desc && !desc.startsWith(name) ? desc.slice(0, 120) : '']);
}
fs.writeFileSync('src/guard/photo-index.json.gz', zlib.gzipSync(JSON.stringify(out), { level: 9 }));
console.log(rows.length, 'souborů →', out.length, 'v rejstříku,', Math.round(fs.statSync('src/guard/photo-index.json.gz').size / 1024), 'kB');
