'use strict';
// Seznam poskytovatelů pro okno OpenCode. Na GET /provider server pokaždé složí a pošle celý katalog (1.19.5: 330 služeb, 10 927 modelů,
// 8,9 MB, asi 1,5 s) a mezitím neodpoví na nic jiného. Okno se po načtení ptá pětkrát, takže chat i modely čekaly 7–11 s (změřeno
// 31. 12. 2026). Potřebuje z toho jen připojené služby, a ty dává GET /config/providers za 15 ms. Z ostatních bere jen jméno do dialogu
// „Připojit poskytovatele“: seznam jmen se jednou za týden uloží (remember). Test: test/oc-provider-list.js.
const fs = require('fs'), path = require('path');
const { ocGet } = require('./ocGet');
const WEEK = 7 * 24 * 3600e3;
let file = null, names = [], at = 0, mark = '';

/** Uložená jména ostatních služeb. `version` = verze OpenCode, s novou se seznam obnoví. */
function init(dir, version = '') {
  file = path.join(dir, 'oc-services.json'); names = []; at = 0; mark = String(version);
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(j.names)) { names = j.names.filter((x) => Array.isArray(x) && x[0]); if (j.version === mark) at = Number(j.at) || 0; } } catch { /* první start */ }
}

/** Adresa, na kterou se dotaz okna pošle doopravdy; null = není to seznam poskytovatelů. */
function shortUrl(url) { const u = new URL(url); if (u.pathname !== '/provider') return null; u.pathname = '/config/providers'; return u.href; }

/** Odpověď /config/providers ve tvaru, jaký okno čeká od /provider. */
function widen(j) {
  const own = Array.isArray(j?.providers) ? j.providers : [], have = new Set(own.map((p) => p.id));
  return { all: [...own, ...names.filter(([id]) => !have.has(id)).map(([id, name]) => ({ id, name, source: 'custom', env: [], options: {}, models: {} }))], default: j?.default || {}, connected: [...have] };
}

/** Jednou za týden (a s novou verzí OpenCode) si uloží jména všech služeb. Volat, když nikdo nečeká: server je na 1,5 s zaneprázdněný. */
async function remember(base) {
  if (!file || Date.now() - at < WEEK) return false;
  const r = await ocGet(String(base).replace(/\/$/, '') + '/provider', 60000); if (!r.ok) return false;
  const j = await r.json(), list = (j.all || []).map((p) => [p.id, p.name || p.id]); if (!list.length) return false;
  names = list; at = Date.now(); fs.writeFileSync(file, JSON.stringify({ version: mark, at, names })); return true;
}
module.exports = { init, shortUrl, widen, remember };
