// Cesty s jedním zpětným lomítkem v argumentech nástrojů (src/guard/loosejson.cjs): seznam souborů u read, víc úprav najednou, jediná úprava.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module';
import { splitRead } from '../src/guard/readlist.mjs';
const req = createRequire(import.meta.url), { looseJson, looseList, pathBack } = req('../src/guard/loosejson.cjs'), { toCalls, Expander } = req('../src/editMany');

assert.deepEqual(looseJson('{"a":"x\\ny \\\\ \\u0159"}'), { a: 'x\ny \\ ř' }, 'platný JSON beze změny');
assert.deepEqual(looseJson(String.raw`{"filePath":"src\library.js","s":"a\n b\\c"}`), { filePath: 'src\\library.js', s: 'a\n b\\c' }); assert.equal(looseJson('nesmysl'), undefined); assert.deepEqual(looseJson(String.raw`["C:\Users\ulice\x"]`), ['C:\\Users\\ulice\\x'], 'neúplné \\u');
assert.equal(pathBack('C:\temp\new.js'), 'C:\\temp\\new.js'); assert.equal(looseList('a.js, b.js'), null);
assert.deepEqual(looseList(String.raw`["C:\Users\x\README.md", "C:\Users\x\test"]`), ['C:\\Users\\x\\README.md', 'C:\\Users\\x\\test']); assert.deepEqual(looseList(String.raw`[C:\Users\x\app]`), ['C:\\Users\\x\\app']); assert.deepEqual(looseList('["src/a.js:1-20", "b.js"'), ['src/a.js:1-20', 'b.js'], 'neukončené pole');

const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cz-loose-'))); fs.mkdirSync(path.join(d, 'src')); for (const f of ['README.md', 'src/library.js', 'src/time.js']) fs.writeFileSync(path.join(d, f), 'x\n');
try { // přesně to, co poslal Nemotron 3.5 Super: seznam jako text s jednoduchými lomítky, celý i v poli
  const abs = (f) => path.join(d, f), text = `["${abs('README.md')}", "${abs('src/library.js')}", "${abs('src/time.js')}"]`;
  for (const files of [text, [text], `[${d}]`, [`["${abs('README.md')}"`, `"${abs('src/time.js')}"]`]]) { const a = { files }, rest = splitRead(a, d); assert.ok(fs.existsSync(a.filePath), `${JSON.stringify(files)} → ${a.filePath}`); for (const r of rest) assert.ok(fs.existsSync(path.resolve(d, r.path)), r.path); }
  const a = { files: text }; assert.equal(splitRead(a, d).length, 2); assert.equal(a.filePath, abs('README.md'));
} finally { fs.rmSync(d, { recursive: true, force: true }); }

// víc úprav: pole jako text, uvnitř cesty s lomítkem (skutečné volání nástroje edit, dřív „Missing key filePath“)
const inner = String.raw`[{"filePath": "src\index.js", "oldString": "a\n b", "newString": "c"}, {"filePath":"src\text\new.js","oldString":"x","newString":"y"}]`;
assert.deepEqual(toCalls(JSON.stringify({ edits: inner })).map((c) => [c.name, c.args.filePath, c.args.oldString]), [['edit', 'src\\index.js', 'a\n b'], ['edit', 'src\\text\\new.js', 'x']]);
const ev = (name, args) => `data: ${JSON.stringify({ id: 'c', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name, arguments: args } }] }, finish_reason: null }] })}\n\n`;
// volání složená z kousků podle indexu, jako to dělá OpenCode
const joined = (out) => { const c = []; for (const l of out.split('\n')) if (l.startsWith('data: {')) for (const t of JSON.parse(l.slice(6)).choices[0].delta.tool_calls || []) { const x = (c[t.index] ||= { name: t.function.name, args: '' }); x.args += t.function.arguments || ''; } return c.map((x) => [x.name, JSON.parse(x.args)]); };
const run = (name, args) => { const x = new Expander(), out = x.feed(ev(name, args)) + x.feed('data: [DONE]\n\n'); return joined(out); };
assert.deepEqual(run('edit', JSON.stringify({ edits: inner })).map(([n, a]) => [n, a.filePath]), [['edit', 'src\\index.js'], ['edit', 'src\\text\\new.js']]);
assert.deepEqual(run('edit', String.raw`{"filePath":"src\library.js","oldString":"a","newString":"b"}`), [['edit', { filePath: 'src\\library.js', oldString: 'a', newString: 'b' }]], 'jediná úprava s neplatným JSON');
const good = '{"filePath":"src/a.js","oldString":"a","newString":"b"}'; assert.deepEqual(run('edit', good), [['edit', JSON.parse(good)]]);
// trailing comma, nezakódovaný konec řádku v řetězci a oprava JSON u read/write/bash/grep/glob/read_many
assert.deepEqual(looseJson('{"filePath":"src/a.js",}'), { filePath: 'src/a.js' }, 'čárka před }');
assert.deepEqual(looseJson('["a.js", "b.js",]'), ['a.js', 'b.js'], 'čárka před ]');
assert.deepEqual(looseJson('{"filePath":"a.js","content":"radek1\nradek2\t!"}'), { filePath: 'a.js', content: 'radek1\nradek2\t!' }, 'řídicí znaky uvnitř řetězce');
assert.deepEqual(run('read', String.raw`{"filePath":"C:\Users\x\app.js",}`), [['read', { filePath: 'C:\\Users\\x\\app.js' }]], 'read s neplatným JSON');
assert.deepEqual(run('bash', String.raw`{"command":"npm test","workdir":"C:\Users\x\app",}`), [['bash', { command: 'npm test', workdir: 'C:\\Users\\x\\app' }]], 'bash s workdir lomítky');
assert.deepEqual(run('grep', String.raw`{"pattern":"foo","path":"C:\Users\x\temp\new"}`), [['grep', { pattern: 'foo', path: 'C:\\Users\\x\\temp\\new' }]], 'grep s path lomítky');
assert.deepEqual(run('read_many', String.raw`{"files":["src\a.js","src\temp\new.js",],}`), [['read_many', { files: ['src\\a.js', 'src\\temp\\new.js'] }]], 'read_many s lomítky a čárkou');
{ const x = new Expander(), okEv = ev('read', '{"filePath":"src/a.js"}'); assert.equal(x.feed(okEv), okEv, 'platný read projde bez zpoždění'); }
{ // velký soubor po kouscích: nástroj je v chatu vidět hned, argumenty přijdou celé na konci, další volání má vlastní index
  const x = new Expander(), part = (a, f = null) => `data: ${JSON.stringify({ id: 'c', choices: [{ index: 0, delta: a, finish_reason: f }] })}\n\n`, tc = (index, o) => part({ tool_calls: [{ index, ...o }] });
  const first = x.feed(tc(0, { id: 'w', type: 'function', function: { name: 'write', arguments: '' } })); assert.match(first, /"name":"write"/); let out = first;
  for (const s of ['{"filePath":"src\\', 'a.js","content":"x', '\n'.repeat(1), 'y",}']) out += x.feed(tc(0, { function: { arguments: s } }));
  out += x.feed(tc(1, { id: 'r', type: 'function', function: { name: 'read', arguments: '{"filePath":"b.js"}' } })) + x.feed(part({}, 'tool_calls')); assert.deepEqual(joined(out), [['write', { filePath: 'src\\a.js', content: 'x\ny' }], ['read', { filePath: 'b.js' }]]);
}
console.log('guard-loosejson OK');
