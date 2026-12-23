// Zkrácené výpisy a výsledek úprav (src/guard/shape.mjs).   node test/guard-shape.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { shapeShell, editResult, collapseProgress } from '../src/guard/shape.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-shape-')), S = (o, c = 'cargo test') => shapeShell(o, c, { dir });
assert.equal(S('ok\nhotovo'), null, 'krátký výstup beze změny');
assert.equal(collapseProgress('a\r 10%\r 100%\r\nkonec'), ' 100%\nkonec');
const long = Array.from({ length: 4000 }, (_, i) => `řádek ${i} obsah`).join('\n'), out = S(long);
assert.ok(out.length < 12400 && out.startsWith('řádek 0 ') && out.endsWith('řádek 3999 obsah')); assert.ok(out.indexOf('omitted') < out.length / 2, 'víc zbude z konce');
const file = /Full output: (\S+)/.exec(out)[1]; assert.equal(fs.readFileSync(file, 'utf8'), long, 'celý výpis je v souboru');
assert.ok(out.split('\n').filter((l) => !l.startsWith('[')).every((l) => /^řádek \d+ obsah$/.test(l)), 'řez jen na hranici řádků');
const view = long.slice(0, 20000); assert.equal(S(view, 'cat src/main.rs'), null, 'zobrazení souboru má vyšší strop'); assert.ok(S(view, 'cat a | grep x').length < 12400);
const mini = 'styl.css:1:' + 'x'.repeat(30000) + 'konec', m = S(mini, 'grep -n x styl.css'); assert.ok(m.length < 2200 && /grep -o/.test(m) && m.includes('konec'));
const diff = 'Index: a.css\n--- a.css\n+++ a.css\n@@ -10,4 +10,5 @@\n .a {\n-  x: 1;\n+  x: 2;\n+  y: 3;\n }\n@@ -40,3 +41,2 @@\n b\n-c\n d\n\\ No newline at end of file';
assert.equal(editResult(diff, 'C:/p/a.css'), '\na.css: +2 −2. These lines now read (the rest is unchanged, no need to read the file again):\n11:   x: 2;\n12:   y: 3;\n42: (lines removed here)');
const big = '@@ -1,0 +1,400 @@\n' + Array.from({ length: 400 }, (_, i) => '+' + 'z'.repeat(150) + i).join('\n'); assert.ok(editResult(big, 'a').length < 1400);
assert.equal(editResult('', 'a'), ''); process.env.CZEK_SHAPE = '0'; assert.equal(S(long), null); assert.equal(editResult(diff, 'a'), '');
console.log('guard-shape OK');
