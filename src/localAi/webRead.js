'use strict';
// Web pro Ajaxe (research.js): hledání bez klíče přes veřejné MCP servery Exa a Parallel (stejné používá OpenCode) a čtení stránek.
// Adresy vymýšlí model podle textů z webu, proto se nikdy nesáhne na tenhle počítač ani na domácí síť: adresa se ověřuje až při spojení,
// takže nepomůže ani jméno, které ukazuje dovnitř, ani přesměrování.
const http = require('node:http'), https = require('node:https'), dns = require('node:dns'), net = require('node:net'), zlib = require('node:zlib');
const MAX_BYTES = 4e6, EXA = 'https://mcp.exa.ai/mcp', PARALLEL = 'https://search.parallel.ai/mcp';

const inside = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) inside.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2002::', 16]]) inside.addSubnet(a, n, 'ipv6');
/** Patří adresa tomuhle počítači nebo místní síti? */
function isInside(ip) { const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]; if (v4) return inside.check(v4, 'ipv4'); if (/^::ffff:/i.test(ip)) return true; const f = net.isIP(ip); return f ? inside.check(ip, f === 6 ? 'ipv6' : 'ipv4') : true; }
const safeLookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }, (e, list) => { if (e) return cb(e); const bad = list.find((x) => isInside(x.address)); if (bad || !list.length) return cb(Object.assign(new Error('address inside the local network'), { code: 'EINSIDE' })); return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family); });

/** Jedno stažení; přesměrování nejvýš 5×, každá adresa se ověřuje znovu. inner = jen testy. */
async function get(address, { signal, ms = 20000, inner = false } = {}) {
  let url; try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : 'https://' + address); } catch { throw new Error('not a valid address'); }
  for (let hop = 0; hop <= 5; hop++) {
    if (!/^https?:$/.test(url.protocol) || url.username) throw new Error('only http and https addresses'); const host = url.hostname.replace(/^\[|\]$/g, ''); if (!inner && net.isIP(host) && isInside(host)) throw new Error('address inside the local network');
    const r = await new Promise((resolve, reject) => {
      const q = (url.protocol === 'https:' ? https : http).request(url, { ...(inner ? {} : { lookup: safeLookup }), signal: AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]), headers: { 'user-agent': 'Mozilla/5.0 (compatible; czek-ai research)', accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5', 'accept-language': 'en,cs;q=0.8', 'accept-encoding': 'gzip, br, deflate' } }, (s) => {
        const to = s.headers.location; if (s.statusCode >= 300 && s.statusCode < 400 && to) { s.destroy(); return resolve({ to }); }
        const z = { gzip: zlib.createGunzip, br: zlib.createBrotliDecompress, deflate: zlib.createInflate }[s.headers['content-encoding']], body = z ? s.pipe(z()) : s, list = []; let size = 0, cut = false; s.on('error', reject); body.on('error', reject);
        const done = () => resolve({ status: s.statusCode, type: s.headers['content-type'] || '', body: Buffer.concat(list), cut, url: url.href }); body.on('data', (c) => { if (cut) return; size += c.length; list.push(c); if (size > MAX_BYTES) { cut = true; done(); s.destroy(); } }); body.on('end', done);
      }); q.on('error', reject); q.end(); });
    if (!r.to) return r; try { url = new URL(r.to, url); } catch { throw new Error('bad redirect'); }
  }
  throw new Error('too many redirects');
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®', deg: '°', euro: '€', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', times: '×' };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, h, n) => { if (n) return NAMED[n.toLowerCase()] ?? m; const c = d ? Number(d) : parseInt(h, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; });
/** HTML → čitelný text s nadpisy, seznamy a tabulkami; menu, patičky a skripty pryč. */
function toText(html) {
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/\s+/g, ' ').trim(), date = /(?:article:published_time|datePublished|"dateModified"|article:modified_time)["']?[^>]{0,40}?(?:content=|:)\s*["'](\d{4}-\d\d-\d\d)/i.exec(html)?.[1] || null;
  let s = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<(\w+)\s(?:"[^"]*"|'[^']*'|[^'">])*>/g, '<$1>').replace(/<(noscript|svg|template|iframe|nav|footer|form|select|button|dialog)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const main = [...s.matchAll(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map((m) => m[2]).sort((a, b) => b.length - a.length)[0]; if (main && main.replace(/<[^>]+>/g, '').trim().length > 600) s = main;
  s = s.replace(/\r/g, '').replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, c) => '\n' + c.replace(/\n/g, '\u0001') + '\n').replace(/\s*\n\s*/g, ' ').replace(/\u0001/g, '\n')
    .replace(/<h([1-6])\b[^>]*>/gi, (_m, n) => '\n\n' + '#'.repeat(Number(n)) + ' ').replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/t[dh]>/gi, ' | ').replace(/<(?:br|\/p|\/div|\/h[1-6]|\/tr|\/ul|\/ol|\/table|\/section|\/li|p|tr|dt|dd|blockquote)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, '');
  return { title, date, text: decode(s).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/^- ?\n/gm, '').replace(/\n{3,}/g, '\n\n').trim() };
}
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), STOP = new Set('the and for with from that this what when which who how are was were did does has have jaky jaka jake kdy kdo kolik ktery ktera ktere proc nebo jsou byla bylo byl pro jako jeho'.split(' '));
const words = (q) => [...new Set(plain(q).split(/[^\p{L}\p{N}.+#-]+/u).filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, 24);
/** Z dlouhého textu začátek a odstavce, kde se mluví o tom, co se hledá. */
function focus(text, query, max) {
  const first = text.search(/^(?!- )[^\n]{120,}/m); if (first > 400 && first < 20000) text = text.slice(0, 120).split('\n')[0] + '\n' + text.slice(first); // seznam jazyků nebo obsah na začátku stránky
  if (text.length <= max) return text; const q = words(query), head = Math.min(900, Math.floor(max * 0.15)), parts = []; let at = 0; for (const p of text.split(/\n(?=\n|#|- )/)) { for (let i = 0; i < p.length; i += 1200) parts.push({ at: at + i, s: p.slice(i, i + 1200) }); at += p.length + 1; }
  if (!q.length) return text.slice(0, max) + '\n[… cut]'; const seen = new Map(); for (const w of q) seen.set(w, parts.filter((p) => plain(p.s).includes(w)).length);
  for (const p of parts) { const t = plain(p.s); p.w = q.reduce((n, w) => n + (t.includes(w) ? 1 + Math.log((parts.length + 1) / (1 + seen.get(w))) : 0), 0) / Math.sqrt(1 + p.s.length / 600); }
  const pick = new Set(), top = Math.max(...parts.map((p) => p.w)); let n = head; for (const p of [...parts].sort((a, b) => b.w - a.w)) { if (p.w <= top * 0.3 || n + p.s.length > max) continue; pick.add(p); n += p.s.length + 6; }
  const out = [text.slice(0, head)]; let last = head; for (const p of parts) if (pick.has(p) && p.at + p.s.length > head) { out.push((p.at > last + 2 ? '[…]\n' : '') + p.s.trim()); last = p.at + p.s.length; } return out.join('\n') + (last < text.length ? '\n[…]' : '');
}

function createWeb({ fetchFn = fetch, inner = false, exa = EXA, parallel = PARALLEL } = {}) {
  let mine = 0;
  async function mcp(url, name, args, signal) {
    const r = await fetchFn(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'czek-ai' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), signal: AbortSignal.any([AbortSignal.timeout(25000), ...(signal ? [signal] : [])]) });
    const t = await r.text(); if (!r.ok) throw new Error('search service HTTP ' + r.status);
    for (const l of [t, ...t.split('\n').filter((x) => x.startsWith('data:')).map((x) => x.slice(5))]) { let j; try { j = JSON.parse(l.trim()); } catch { continue; } if (j.error) throw new Error(j.error.message); const text = j.result?.content?.find((c) => c.text)?.text; if (j.result?.isError) throw new Error(String(text).slice(0, 200)); if (text) return text; }
    return '';
  }
  const WAYS = [
    async (q, since, signal) => (await mcp(exa, 'web_search_exa', { query: q + (since ? ` (published after ${since})` : ''), type: 'auto', numResults: 8, livecrawl: 'fallback' }, signal)).split(/\n\s*---\s*\n(?=\s*Title:)/).map((b) => ({ title: /^\s*Title:\s*(.*)/m.exec(b)?.[1], url: /^URL:\s*(\S+)/m.exec(b)?.[1], date: /^Published:\s*(\d{4}-\d\d-\d\d)/m.exec(b)?.[1] || null, text: b.split(/^(?:Highlights|Text):\s*$/m)[1] || '' })),
    async (q, since, signal) => { const j = JSON.parse(await mcp(parallel, 'web_search', { objective: q + (since ? `. Prefer pages published after ${since}.` : ''), search_queries: [q] }, signal)); return (j.results || []).map((x) => ({ title: x.title, url: x.url, date: x.publish_date || null, text: (x.excerpts || []).join('\n') })); },
  ];
  return {
    /** → [{ title, url, date, text }]; když jedna služba neodpoví nebo má po limitu, druhá. */
    async search(query, { range, signal } = {}) {
      const days = { day: 1, week: 7, month: 31, year: 366 }[range], since = days ? new Date(Date.now() - days * 864e5).toISOString().slice(0, 10) : null; let err; const first = mine++ % 2;
      for (const i of [first, 1 - first]) try { const l = (await WAYS[i](query, since, signal)).filter((x) => /^https?:/.test(x.url || '')); if (l.length) return l.map((x) => ({ ...x, title: x.title || x.url, text: x.text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n{2,}/g, '\n').trim() })); } catch (e) { if (signal?.aborted) throw e; err = e; }
      if (err) throw err; return [];
    },
    /** → { url, title, date, text }; PDF a stránky, které se skládají až v prohlížeči, přečte služba Exa. */
    async read(address, { signal } = {}) {
      const r = await get(address, { signal, inner }); if (r.status >= 400) throw new Error(`HTTP ${r.status}`); const pdf = /pdf/i.test(r.type) || r.body.subarray(0, 5).toString() === '%PDF-'; let page = null;
      if (!pdf) { if (/^(?:image|audio|video|font)\/|octet-stream|zip/i.test(r.type)) throw new Error(`not a readable page (${r.type.split(';')[0]})`);
        const start = r.body.subarray(0, 3000).toString('latin1'), set = (/charset=["']?([\w-]+)/i.exec(r.type) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(start))?.[1] || 'utf-8'; let s; try { s = new TextDecoder(set).decode(r.body); } catch { s = r.body.toString('utf8'); }
        page = /html|xml/i.test(r.type) || /^\s*<(?:!doctype|html)/i.test(s) ? toText(s) : { title: '', date: null, text: s }; }
      if (pdf || page.text.length < 250) { const t = await mcp(exa, 'web_fetch_exa', { urls: [r.url] }, signal).catch(() => ''); if (t.length > (page?.text.length || 0) + 100) page = { title: /^(?:Title:|#)\s*(.*)/m.exec(t)?.[1] || page?.title || '', date: null, text: t }; else if (pdf) throw new Error('this PDF could not be read'); }
      return { url: r.url, ...page };
    },
  };
}
module.exports = { createWeb, get, toText, focus, words, isInside };
