// Hledání na webu pro všechny modely a zaměřené čtení stránek (src/guard/web.mjs, src/guard/focus.cjs).   node test/guard-web.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { webSearchTool, page, results, fetchSchema } from '../src/guard/web.mjs';
import { toolsOff } from '../src/guard/toolgate.mjs';
import { localTools } from '../src/guard/local.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-web-')), got = []; let fail = false;
const srv = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }).on('end', () => { const j = JSON.parse(b); got.push(j); r.writeHead(fail ? 502 : 200, { 'content-type': 'application/json' }); r.end(JSON.stringify(fail ? { error: 'search service HTTP 429' } : { results: Array.from({ length: 10 }, (_, i) => ({ title: 'T' + i, url: 'https://a.test/' + i, date: '2026-12-01T10:00:00Z', text: ('výplň '.repeat(200) + '\n\n').repeat(4) + 'Express 4 končí 1. 10. 2026.\n\n' + 'konec '.repeat(300) })) })); }); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const chain = new Proxy(() => chain, { get: () => chain }), plug = { tool: Object.assign((d) => d, { schema: chain }) }, asks = [], c = { sessionID: 's', ask: async (a) => asks.push(a) }, w = webSearchTool(plug, { url: () => `http://127.0.0.1:${srv.address().port}/czek/web` });
// ---- hledání: 8 výsledků, adresy, data, podstatná věta, rozumná délka
let o = await w.tool.execute({ query: 'express 4 konec podpory' }, c); assert.equal((o.output.match(/^\d\. T/gm) || []).length, 8); assert.match(o.output, /https:\/\/a\.test\/0 \(2026-12-01\)/); assert.match(o.output, /Express 4 končí 1\. 10\. 2026/); assert.ok(o.output.length < 9000, 'délka ' + o.output.length); assert.deepEqual([asks[0].permission, got[0].op], ['websearch', 'search']);
assert.match(await w.tool.execute({ query: 'Express 4 konec podpory ' }, c), /already searched/); assert.equal(got.length, 1, 'totéž podruhé se neposílá'); w.userTurn('s'); await w.tool.execute({ query: 'express 4 konec podpory' }, c); assert.equal(got.length, 2, 'nová zpráva uživatele → smí znovu');
fail = true; assert.match(await w.tool.execute({ query: 'jine' }, c), /did not work: search service HTTP 429.*not verified/); fail = false; for (let i = 0; i < 25; i++) o = await w.tool.execute({ query: 'q' + i }, c); assert.match(o, /That was 20 searches/);
assert.equal(results([{ title: 'A', url: 'https://x.test', text: 'krátké' }], 'q'), '1. A\nhttps://x.test\nkrátké');
// ---- stránka: dlouhá se zkrátí na to, co se hledá, celá je v souboru
const long = '# Dokumentace fs\n\n' + Array.from({ length: 400 }, (_, i) => `## funkce${i}\n\n${'Popis bez významu. '.repeat(20)}`).join('\n\n') + '\n\n## fs.cp(src, dest)\n\nVolba `recursive` kopíruje složky, výchozí false.\n\n' + 'Další text. '.repeat(3000);
const full = path.join(dir, 'cela.md'); fs.writeFileSync(full, long); let p = await page({ url: 'https://n.test', query: 'fs.cp recursive' }, { title: 'https://n.test (text/html)', output: long.slice(0, 50000), metadata: { outputPath: full } }, { dir });
assert.ok(p.output.length < 15000 && /recursive` kopíruje/.test(p.output) && p.output.includes(full.replace(/\\/g, '/')), 'část za hranicí 50 000 znaků se našla v uloženém celku'); assert.equal(p.from, long.length);
p = await page({ url: 'https://n.test' }, { title: 'x (text/html)', output: long.slice(-45000) }, { dir, request: 'co dělá volba recursive u fs.cp' }); assert.match(p.output, /recursive` kopíruje/); assert.ok(fs.readFileSync(/Full text: (\S+\.md)/.exec(p.output)[1], 'utf8').length === 45000, 'bez query rozhodne zpráva uživatele, celek se uloží');
for (const [a, out] of [[{ url: 'u' }, { title: 'u (text/html)', output: 'x'.repeat(3000) }], [{ url: 'u', format: 'html' }, { title: 'u (text/html)', output: 'x'.repeat(40000) }], [{ url: 'u' }, { title: 'u (image/png)', output: 'Image fetched successfully', attachments: [{}] }]]) assert.equal(await page(a, out, { dir }), null, 'krátká stránka, HTML a obrázek beze změny');
// ---- PDF a stránka složená až v prohlížeči
const read = async () => ({ text: 'Text z dokumentu. '.repeat(40) }); assert.match((await page({ url: 'u' }, { title: 'u (application/pdf)', output: '%PDF-1.7 \u0000' }, { dir, read })).output, /^Text z dokumentu/); assert.match((await page({ url: 'u' }, { title: 'u (application/pdf)', output: '%PDF-1.7' }, { dir })).output, /^This is a PDF.*not available/);
assert.match((await page({ url: 'u' }, { title: 'u (text/html)', output: 'Loading…' }, { dir, read })).output, /^Text z dokumentu/); assert.equal(await page({ url: 'u' }, { title: 'u (text/html)', output: 'Loading…' }, { dir, read: async () => { throw new Error('x'); } }), null);
// ---- kdo ho má
assert.equal(localTools({}, false).web_search, false, 'místní chat nehledá'); process.env.CZEK_WEB_URL = 'x'; assert.equal(toolsOff(new Set(), {}).websearch, false); delete process.env.CZEK_WEB_URL; assert.equal(toolsOff(new Set(), {}).websearch, undefined); assert.ok(fetchSchema(undefined).properties.query && fetchSchema({ properties: { url: {} } }).properties.url);
srv.close(); fs.rmSync(dir, { recursive: true, force: true }); console.log('guard-web OK');
