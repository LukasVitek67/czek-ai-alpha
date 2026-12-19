// Stránka vypsaná do chatu → guard ji uloží do nového souboru (src/guard/rescue.mjs).
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { callsInReply, htmlInReply, saveReply } from '../src/guard/rescue.mjs';
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-res-')), page = `<!DOCTYPE html>\n<html><body>${'<p>text</p>'.repeat(50)}</body></html>`, reply = 'Tady je hra:\n```html\n' + page + '\n```\nUlož ji jako `hra.html`.';
try {
  assert.equal(htmlInReply(reply), page); assert.equal(htmlInReply('```html\n<div>kousek</div>\n```'), null, 'úryvek'); assert.equal(htmlInReply('```html\n<!DOCTYPE html>\n<html>' + 'x'.repeat(500) + '\n```'), null, 'useknutý');
  assert.equal(htmlInReply("write(['" + page + "'])\n'horror.html' vytvořeno."), page, 'volání nástroje napsané textem'); assert.equal(htmlInReply('{"content":' + JSON.stringify(page.replace('<p>', '<p class="a">')) + '}'), page.replace('<p>', '<p class="a">'), 'JSON');
  assert.equal(saveReply(d, reply, 'udělej hru'), 'hra.html'); assert.equal(fs.readFileSync(path.join(d, 'hra.html'), 'utf8'), page + '\n');
  fs.writeFileSync(path.join(d, 'hra.html'), 'moje'); assert.equal(saveReply(d, reply, 'udělej hru'), 'hra-2.html'); assert.equal(fs.readFileSync(path.join(d, 'hra.html'), 'utf8'), 'moje', 'nepřepsat');
  assert.equal(saveReply(d, reply, 'udělej hru do maze.html'), 'maze.html', 'jméno od uživatele'); assert.equal(saveReply(d, reply.replace('hra.html', '../../x/ven.html'), 'udělej hru'), 'ven.html', 'cesta ven se ignoruje'); assert.ok(fs.existsSync(path.join(d, 'ven.html')));
  // volání nástrojů napsaná textem: všechny soubory na svá místa, bez escapovaných uvozovek
  const btn = `<button onclick="add(\\'7\\')">7</button>`, call = (p, c) => `[tool_call: write for path '${p}' content='${c}']\n\n`, calls = 'Vytvořím.\n\n[tool_call: bash for \'mkdir -p calc\']\n\n' + call('calc/index.html', page.replace('<body>', '<body>' + btn)) + call('calc/style.css', 'a { b: c[d] }') + call('calc/script.js', 'const a = ["x"];') + 'Hotovo v `calc/index.html`.';
  assert.equal(saveReply(d, calls, 'udělej kalkulačku'), 'calc/index.html, calc/style.css, calc/script.js');
  assert.match(fs.readFileSync(path.join(d, 'calc/index.html'), 'utf8'), /onclick="add\('7'\)"/); assert.equal(fs.readFileSync(path.join(d, 'calc/script.js'), 'utf8'), 'const a = ["x"];\n');
  fs.writeFileSync(path.join(d, 'calc/style.css'), 'moje'); fs.rmSync(path.join(d, 'calc/script.js')); saveReply(d, calls, 'udělej kalkulačku'); assert.equal(fs.readFileSync(path.join(d, 'calc/style.css'), 'utf8'), 'moje', 'nepřepsat'); assert.ok(!fs.existsSync(path.join(d, 'calc/script.js')), 'všechno, nebo nic');
  assert.deepEqual(callsInReply(d, call('../ven/index.html', page)), [], 'cesta ven'); assert.deepEqual(callsInReply(d, call('.git/hooks/x.js', 'x')), [], 'skrytá složka'); assert.deepEqual(callsInReply(d, call('run.cmd', 'x')), [], 'jen soubory webu');
  assert.equal(callsInReply(d, `[tool_call: write for '${path.join(d, 'b', 'i.html')}' content '${page}']`)[0].rel, path.join('b', 'i.html'), 'celá cesta uvnitř projektu');
  assert.match(htmlInReply(page.replace('<body>', "<body><script>let t='it\\'s'</script>")), /it\\'s/, 'platné escapování v JS zůstane');
  assert.equal(saveReply(d, reply, 'jen mi ukaž kód'), null); console.log('guard-rescue OK');
} finally { fs.rmSync(d, { recursive: true, force: true }); }
