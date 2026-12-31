// Zápis přes existující soubor, který model v chatu neviděl (src/guard/blind-write.mjs): jednou stop, podruhé projde se zálohou.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { BlindWrites, known } from '../src/guard/blind-write.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-blind-')), old = '<!doctype html>\n<title>Portfolio</title>\n' + '<p>obsah</p>\n'.repeat(60);
try {
  fs.writeFileSync(path.join(dir, 'index.html'), old); fs.writeFileSync(path.join(dir, 'maly.txt'), 'x');
  const later = Date.now() + 60000, user = { info: { role: 'user', time: { created: later } }, parts: [{ type: 'text', text: 'udělej mi index.html s hrou' }] }, tool = (t, input, status = 'completed') => ({ info: { role: 'assistant' }, parts: [{ type: 'tool', tool: t, state: { status, input } }] });
  const b = new BlindWrites(), w = (sid, f = 'index.html', content = 'nový') => b.check(sid, { filePath: f, content }, dir);
  assert.equal(w('A'), null, 'bez historie nic'); b.see('A', [user]);
  const r = w('A'); assert.match(r.block, /index\.html already exists \(8\d\d characters/); assert.match(r.block, /<title>Portfolio/); assert.match(r.block, /index-2\.html/);
  const second = w('A'); assert.match(second.backup, /^\.czek\/zaloha\/.*index\.html$/); assert.equal(fs.readFileSync(path.join(dir, second.backup), 'utf8'), old);
  b.see('B', [user, tool('read', { filePath: path.join(dir, 'index.html') })]); assert.equal(w('B'), null, 'přečtený');
  b.see('C', [user, tool('bash', { command: 'cat index.html | head' })]); assert.equal(w('C'), null, 'viděný v příkazu');
  b.see('D', [user, { info: { role: 'assistant', summary: true }, parts: [{ type: 'text', text: 'Hotovo: index.html' }] }]); assert.equal(w('D'), null, 've shrnutí historie');
  assert.equal(known([tool('write', { filePath: 'index.html' }, 'error')], 'index.html'), false, 'zastavený zápis není přečtení');
  b.see('E', [user]); assert.equal(w('E', 'maly.txt'), null, 'drobný soubor'); assert.equal(w('E', 'novy.html'), null, 'nový soubor'); assert.equal(w('E', 'index.html', old), null, 'stejný obsah');
  b.see('F', [{ info: { role: 'user', time: { created: Date.now() - 60000 } }, parts: [] }]); assert.equal(w('F'), null, 'vznikl až v tomto chatu');
  // zmínka jména není přečtení (živě: `touch docs/ISSUE-42.md` a pak přepsané zadání)
  for (const c of ['touch index.html', 'mkdir -p x && touch index.html', 'ls -la index.html', 'find . -name index.html', 'git add index.html && git commit -m x', 'ls | grep index.html', 'test -f index.html && echo ano', 'wc -l index.html']) assert.equal(known([tool('bash', { command: c })], 'index.html'), false, c);
  for (const c of ['cat index.html', 'cd web && sed -n "1,80p" index.html', 'head -50 index.html | cat -n', 'echo "<h1>" > index.html', "cat > index.html <<'EOF'", 'python gen.py index.html', 'touch a; grep -n title index.html']) assert.equal(known([tool('bash', { command: c })], 'index.html'), true, c);
  assert.equal(known([tool('glob', { pattern: '**/index.html' })], 'index.html'), false, 'nalezený není přečtený'); assert.equal(known([tool('read', { files: ['index.html:1-50'] })], 'index.html'), true); assert.equal(known([tool('read', { filePath: 'index.html' }, 'error')], 'index.html'), false);
  console.log('guard-blind-write OK');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
