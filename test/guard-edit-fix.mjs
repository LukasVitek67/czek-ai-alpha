// Oprava editu, který by OpenCode odmítl („Could not find oldString“): co se opraví, co se nesmí uhádnout a co zůstane podle souboru.
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { repairEdit, fixEdit, distance } from '../src/guard/edit-fix.mjs';
const apply = (t, o, n, all) => { const r = repairEdit(t, o, n, all); if (!r) return null; assert.strictEqual(t.split(r.oldString).length, 2, 'nový oldString je v souboru právě jednou'); return t.replace(r.oldString, () => r.newString); };
const src = `const a = 1;\nfunction draw(ctx) {\n  ctx.fillStyle = '#111';\n  ctx.fillRect(0, 0, 640, 480);\n  startBtn.onclick = () => location.reload();\n  return ctx;\n}\nconst z = 9;\n`;
// 1) doslova v souboru nebo jen odsazení = nechat na OpenCode
assert.strictEqual(repairEdit(src, 'const a = 1;', 'const a = 2;'), null);
assert.strictEqual(repairEdit(src, "function draw(ctx) {\n    ctx.fillStyle = '#111';", 'x'), null);
// 2) opsaná čísla řádků z read
assert.strictEqual(apply(src, "3:   ctx.fillStyle = '#111';\n4:   ctx.fillRect(0, 0, 640, 480);", "3:   ctx.fillStyle = '#222';\n4:   ctx.fillRect(0, 0, 640, 480);"), src.replace('#111', '#222'));
assert.strictEqual(apply(src, "3:   ctx.fillStyle = '#111';", "  ctx.fillStyle = '#222';"), src.replace('#111', '#222'));
assert.strictEqual(apply(src, "  3→  ctx.fillStyle = '#111';\n  4→  ctx.fillRect(0, 0, 640, 480);", "  3→  ctx.fillStyle = '#222';\n  4→  ctx.fillRect(0, 0, 640, 480);"), src.replace('#111', '#222'));
// 3) typografické znaky v souboru zůstanou tam, kde je model nemění
const cz = 'Titulek: „Domů“ – vítejte\nPopis je tady\nKonec\n';
assert.strictEqual(apply(cz, 'Titulek: "Domů" - vítejte\nPopis je tady', 'Titulek: "Domů" - vítejte\nPopis je jinde'), cz.replace('tady', 'jinde'));
// 4) skutečný případ z logu: přebytečná závorka na konci řádku
assert.strictEqual(apply(src, "  ctx.fillRect(0, 0, 640, 480);\n  startBtn.onclick = () => location.reload();}\n  return ctx;", "  ctx.fillRect(0, 0, 800, 600);\n  startBtn.onclick = () => location.reload();}\n  return ctx;"), src.replace('640, 480', '800, 600'));
// 5) model si špatně pamatuje hodnotu, kterou nemění → v souboru zůstane skutečná
const css = `.top {\n  padding: var(--space-sm) var(--space-md);\n  color: var(--ink);\n  border: 0;\n  display: inline-flex;\n  align-items: center;\n}\n`;
assert.strictEqual(apply(css, css.replace('--space-sm', '--space-xs').trimEnd(), css.replace('--space-sm', '--space-xs').replace('border: 0', 'border: 1px solid').trimEnd()), css.replace('border: 0', 'border: 1px solid'));
// … a i když je špatně zapamatovaný řádek uvnitř měněné části
assert.strictEqual(apply(css, css.replace('--ink', '--int').trimEnd(), css.replace('--ink', '--int').replace('--space-sm', '--space-lg').replace('border: 0', 'border: 1px').trimEnd()), css.replace('--space-sm', '--space-lg').replace('border: 0', 'border: 1px'));
// 6) neuhádnout: jiný text, dvě podobná místa, krátký text, replaceAll
assert.strictEqual(repairEdit(src, 'function render(canvas) {\n  canvas.clear();', 'x'), null);
const two = 'if (a) {\n  run(firstValue, 10);\n}\nif (b) {\n  run(firstValue, 20);\n}\n';
assert.strictEqual(repairEdit(two, '  run(firstValue, 30);', '  run(x, 30);'), null);
assert.strictEqual(repairEdit(src, 'const b=1', 'const b=2'), null);
assert.strictEqual(repairEdit(src, "  startBtn.onclick = () => location.reload();}", 'x', true), null);
// 7) CRLF soubor zůstane CRLF
const crlf = src.replace(/\n/g, '\r\n'), r7 = apply(crlf, "  startBtn.onclick = () => location.reload();}\n  return ctx;", "  startBtn.onclick = () => stop();\n  return ctx;"); assert.ok(r7.includes('() => stop();\r\n  return ctx;\r\n}') && !/[^\r]\n/.test(r7), r7);
// 8) konec řádku na konci oldString
assert.strictEqual(apply(src, "  startBtn.onclick = () => location.reload();}\n", ''), src.replace("  startBtn.onclick = () => location.reload();\n", ''));
// 9) na disku: argumenty se přepíší, poznámka řekne, co tam bylo; velký soubor ani chybějící soubor nic nezdrží
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edit-fix-')); fs.writeFileSync(path.join(dir, 'a.js'), src); const args = { filePath: path.join(dir, 'a.js'), oldString: "3:   ctx.fillStyle = '#111';", newString: "3:   ctx.fillStyle = '#333';" }, n = fixEdit(args, dir);
assert.ok(src.includes(args.oldString) && args.newString.includes('#333') && !/^3:/.test(args.newString)); assert.match(n.note, /lines 3-3/); assert.strictEqual(fixEdit({ filePath: path.join(dir, 'neni.js'), oldString: 'x', newString: 'y' }, dir), null);
const big = Array.from({ length: 9000 }, (_, i) => `  const value${i} = compute(${i}, 'item-${i}');`).join('\n'), old = big.split('\n').slice(4000, 4040).join('\n').replace('compute(4010', 'computed(4010'); const t0 = Date.now(); const rb = repairEdit(big, old, old.replace("'item-4020'", "'new'")); const ms = Date.now() - t0; assert.ok(ms < 1500, ms + ' ms'); assert.ok(rb && rb.newString.includes("'new'") && rb.newString.includes('compute(4010'), 'velký soubor');
fs.rmSync(dir, { recursive: true, force: true }); assert.strictEqual(distance('kitten', 'sitting'), 3); assert.strictEqual(distance('abc', 'abc'), 0);
// čísla řádků a zároveň oblé uvozovky
{ const c = "a\nfunction p(j) {\n  return 'Dobrý den, ' + j;\n}\n", q = repairEdit(c, '2: function p(j) {\n3:   return ‘Dobrý den, ’ + j;', "2: function p(j) {\n3:   return 'Ahoj, ' + j;"); assert.equal(c.replace(q.oldString, () => q.newString), "a\nfunction p(j) {\n  return 'Ahoj, ' + j;\n}\n"); assert.match(q.how, /line numbers.*quotes/); }
console.log(`guard-edit-fix OK (velký soubor ${ms} ms)`);
