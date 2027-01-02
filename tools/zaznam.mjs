#!/usr/bin/env node
// Čtení záznamu všeho (Nastavení → Soukromí a data → Logovat úplně všechno).
//   node tools/zaznam.mjs [--logs <složka logs>] [--min 60] [--do <ISO čas>]              přehled: co selhalo, co stálo, síť, chaty, co bylo vidět
//   node tools/zaznam.mjs --radky [--src net,chat] [--kind error] [--hledej <regex>] [--chat ses_…]   řádky podle času
//   node tools/zaznam.mjs --id <id dotazu>                                                celý jeden dotaz i s tělem; --cele = plná data u --radky
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
const { read, open, summary, bad } = createRequire(import.meta.url)('../src/traceRead.js');
const a = process.argv.slice(2), has = (k) => a.includes('--' + k), val = (k, d) => (has(k) ? a[a.indexOf('--' + k) + 1] : d);
const logDir = val('logs', path.join(process.env.ZDARMA_USER_DATA || path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'czek-ai'), 'logs')), to = Date.parse(val('do', '')) || Date.now(), from = to - Number(val('min', 60)) * 60000;
const src = val('src')?.split(','), kind = val('kind')?.split(','), re = val('hledej') && new RegExp(val('hledej'), 'i'), id = val('id'), chat = val('chat');
if (id || has('radky')) {
  const keep = (r) => (!id || r.d?.id === id) && (!src || src.includes(r.src)) && (!kind || kind.includes(r.kind) || (kind.includes('error') && bad(r))) && (!re || re.test(r.msg) || re.test(JSON.stringify(r.d || ''))) && (!chat || r.d?.sid === chat);
  let l = await read({ logDir, from, to, keep }); if (id || has('cele')) l = await open(logDir, l, from, to);
  for (const r of l) console.log(`${r.t.slice(11, 23)} ${r.p}/${r.src} ${r.kind}: ${r.msg}${id || has('cele') ? '\n' + JSON.stringify(r.d, null, 1) : ''}`); console.error(`${l.length} záznamů`);
} else { const l = await read({ logDir, from, to, keep: (r) => r.kind !== 'stream' }), b = l.bytes, o = await open(logDir, l.filter((r) => r.src === 'chat' || r.kind === 'screen'), from, to), m = [...l.filter((r) => r.src !== 'chat' && r.kind !== 'screen'), ...o].sort((x, y) => (x.t < y.t ? -1 : 1)); m.bytes = b; console.log(summary(m, { from, to })); }
