// Kontrola webu u stránky, kterou posílá vlastní server projektu, a u stránky, která měla nedostatky už před zadáním (src/guard/webcheck.mjs).
//   node test/guard-webcheck-server.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { webCheck, serverRoot, webText, WEB_PREFIX } from '../src/guard/webcheck.mjs'; import { CzekGuard } from '../src/guard/index.mjs'; import { findBrowser } from '../src/guard/cdp.mjs';
if (!findBrowser()) { console.log('guard-webcheck-server přeskočeno: není prohlížeč'); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url)), root = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-webserver-')), old = new Date(Date.now() - 60000);
const project = (name, files = {}) => { const d = path.join(root, name); fs.cpSync(path.join(here, 'fixtures/kurty'), d, { recursive: true }); for (const f of fs.readdirSync(path.join(d, 'public'))) fs.utimesSync(path.join(d, 'public', f), old, old); return d; };
const change = (d, f, from, to) => { const p = path.join(d, f), was = fs.readFileSync(p, 'utf8'); assert.ok(was.includes(from), from); fs.writeFileSync(p, was.replace(from, to)); return [p, was]; };
const check = async (d, before, since = Date.now() - 20000) => (await webCheck(d, since, { before })).pages.find((p) => p.file.endsWith('index.html'));
try {
  const a = project('a'), page = path.join(a, 'public/index.html'); assert.strictEqual(serverRoot(a, page), path.join(a, 'public'));
  // statický web bez serveru zůstává po staru
  const s = path.join(root, 'staticky'); fs.mkdirSync(s); fs.writeFileSync(path.join(s, 'index.html'), '<script src="/app.js"></script>'); fs.writeFileSync(path.join(s, 'app.js'), 'fetch("/data.json")'); assert.strictEqual(serverRoot(s, path.join(s, 'index.html')), null);

  // přidané pole: dřív „File not loaded: styl.css“, „blocks fetch() on file://“ a tabulka přes okraj mobilu; teď nic, co by nezpůsobila tahle práce
  const pole = change(a, 'public/index.html', '      <label>Poznámka', '      <label>Opakovat týdnů <input name="opakovat" type="number"></label>\n      <label>Poznámka');
  const bez = await check(a, null); assert.ok(!bez.problems.some((p) => /not loaded|file:\/\/|JavaScript error|does nothing/.test(p)), bez.problems.join('\n'));
  assert.ok(bez.problems.some((p) => /scrolls sideways/.test(p)), 'tabulka na mobilu přetéká i předtím: ' + bez.problems.join('\n'));
  const s1 = await check(a, new Map([pole])); assert.deepStrictEqual(s1.problems, []); assert.ok(s1.earlier >= 1);

  // co způsobila tahle práce, se hlásí dál: rozbitý odkaz na styl, chyba v syntaxi, nově přetékající prvek
  const b = project('b'), b1 = change(b, 'public/index.html', '/styl.css', '/styly.css'), b2 = change(b, 'public/app.js', 'nacti();\n', 'nacti(;\n'); const rb = await check(b, new Map([b1, b2]));
  assert.ok(rb.problems.some((p) => /not loaded: styly\.css/.test(p)), rb.problems.join('\n')); assert.ok(rb.problems.some((p) => /SyntaxError/.test(p)), rb.problems.join('\n'));
  const c = project('c'), c1 = change(c, 'public/index.html', '<h1>', '<div style="width:1400px;height:20px;background:#333"></div><h1>'); const zacatek = change(c, 'public/styl.css', 'table { width: 100%;', 'table { width: 100%; table-layout: fixed;'); fs.writeFileSync(path.join(c, 'public/styl.css'), zacatek[1] + 'table{display:block;overflow-x:auto}'); const puvodni = new Map([c1, [zacatek[0], zacatek[1] + 'table{display:block;overflow-x:auto}']]);
  const rc = await check(c, puvodni); assert.ok(rc.problems.some((p) => /scrolls sideways/.test(p)), 'nové přetečení: ' + rc.problems.join('\n'));
  // soubor změněný mimo editační nástroje: původní verzi neznáme, takže se nic neodečítá
  const d = project('d'), d1 = change(d, 'public/index.html', '<h1>Rezervace kurtů</h1>', '<h1>Kurty</h1>'); fs.appendFileSync(path.join(d, 'public/styl.css'), '\n/* x */'); const rd = await check(d, new Map([d1])); assert.ok(rd.problems.some((p) => /scrolls sideways/.test(p))); assert.strictEqual(rd.earlier, undefined);

  const t = webText([{ file: 'index.html', problems: ['x'] }], 1, 'přidej opakování'); assert.match(t, /answers their request/); assert.ok(t.includes('přidej opakování')); assert.ok(!/answers their request/.test(webText([{ file: 'i', problems: ['x'] }], 1)));
  // celý hlídač: co na stránce bylo, si schová před první úpravou → kvůli staré tabulce se neozve, kvůli rozbitému odkazu ano, a výzva nese zadání
  const run = async (dir, text, edits) => {
    const sent = [], h = await CzekGuard({ directory: dir, client: { session: { get: async () => ({ data: { directory: dir } }), messages: async () => ({ data: [] }), promptAsync: async (q) => { sent.push(q.body.parts[0].text); } } } }, { review: false }), id = 'm1';
    await h['chat.message']({ sessionID: 's', agent: 'build' }, { parts: [{ type: 'text', text }], message: {} });
    for (const [i, [f, from, to]] of edits.entries()) { const filePath = path.join(dir, f), args = { filePath, oldString: from, newString: to }; await h['tool.execute.before']({ sessionID: 's', tool: 'edit', callID: 'e' + i }, { args }); change(dir, f, from, to); await h.event({ event: { type: 'message.part.updated', properties: { part: { id: 't' + i, type: 'tool', tool: 'edit', callID: 'e' + i, state: { status: 'completed', input: args, output: 'ok' }, sessionID: 's', messageID: 'm0' } } } }); }
    await h.event({ event: { type: 'message.part.updated', properties: { part: { id: 'p', type: 'text', text: 'Hotovo.', sessionID: 's', messageID: id } } } });
    await h.event({ event: { type: 'message.updated', properties: { info: { role: 'assistant', id, sessionID: 's', providerID: 'p', modelID: 'm', agent: 'build', finish: 'stop', time: { created: 1, completed: 2 } } } } }); await h.event({ event: { type: 'session.status', properties: { sessionID: 's', status: { type: 'idle' } } } });
    for (let i = 0; i < 60 && !sent.length; i++) await new Promise((r) => setTimeout(r, 250)); return sent;
  };
  const e1 = project('e'), e2 = project('f'), label = ['public/index.html', '      <label>Poznámka', '      <label>Opakovat <input name="opakovat"></label>\n      <label>Poznámka'];
  const [klid, chyba] = await Promise.all([run(e1, 'trenér chce opakované rezervace, přidej to', [label]), run(e2, 'trenér chce opakované rezervace, přidej to', [label, ['public/index.html', '/app.js', '/aplikace.js']])]);
  assert.deepStrictEqual(klid, [], 'staré nedostatky nejsou důvod k výzvě'); assert.strictEqual(chyba.length, 1); assert.ok(chyba[0].startsWith(WEB_PREFIX) && /aplikace\.js/.test(chyba[0]) && !/sideways/.test(chyba[0]) && chyba[0].includes('trenér chce opakované rezervace'), chyba[0]);
  console.log('guard-webcheck-server OK');
} finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
