// Plynulost okna: žádné pravidlo „A:has(B) C“ v našich stylech ani v upravených stylech OpenCode (src/ocCss.js); po každé změně stránky by se
// procházely skoro všechny prvky. Styly OpenCode se berou ze skutečného programu, takže test pozná i to, že je nová verze napsala jinak.
//   OPENCODE_BIN=<opencode> node test/oc-css.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process'), { patchCss, isMainStyle, costlyHas, costlySiblings, RULES } = require('../src/ocCss'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
assert.deepStrictEqual(costlyHas('a:has(b) c{x:1} a:has(b){} a:has(> b):hover{} .x:not(:has(y)) z{} a:has(b)+c{} p:is(:hover,:has(>q)):not([r]){} m,n:has(o){}'), ['a:has(b) c', '.x:not(:has(y)) z', 'a:has(b)+c']);
assert.deepStrictEqual(costlySiblings('.a>:not(b)+:not(b){} * ~ *{} [a]+div{} b+.x{} [z] :is([m], b + span){} h1 + h2{} form ~ div:not([data-z]){}'), ['.a>:not(b)+:not(b)', '* ~ *', 'b + span', 'h1 + h2', 'form ~ div:not([data-z])']);
assert.ok(isMainStyle('http://127.0.0.1:4096/assets/index-DLiUNAg_.css') && !isMainStyle('http://127.0.0.1:4096/assets/index-a.js'));
// naše: všechny soubory, které vkládají styly do okna
const src = path.join(__dirname, '..', 'src'), bad = [], css = /^[\w\s.#[\]="'*^$|:()>+~,\\/-]+$/, code = /\+\+|\/\/|\+ ?\d|^\w+ \w+ \w+/;
for (const d of ['', 'workbench', 'studio']) { let l = []; try { l = fs.readdirSync(path.join(src, d)); } catch { continue; } for (const f of l) if (f.endsWith('.js') && f !== 'ocCss.js') for (const m of fs.readFileSync(path.join(src, d, f), 'utf8').matchAll(/`([^`]*\{[^`]*)`/g)) if (/[\w)\]*] ?\{ ?-{0,2}[a-z-]+ ?:[^{}]*\}/.test(m[1])) for (const s of [...costlyHas(m[1]), ...costlySiblings(m[1])]) if (css.test(s) && !code.test(s)) bad.push(`${path.join(d, f)}: ${s.slice(0, 160)}`); }
assert.deepStrictEqual(bad, [], 'naše styly');
(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-css-')), env = { ...process.env }; for (const k of ['CONFIG', 'DATA', 'STATE', 'CACHE']) { env[`XDG_${k}_HOME`] = path.join(base, k); fs.mkdirSync(env[`XDG_${k}_HOME`]); } delete env.OPENCODE_CONFIG_DIR;
  const port = Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' })), u = `http://127.0.0.1:${port}`, child = spawn(process.env.OPENCODE_BIN || require('../src/opencodeServer').findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: base, env, windowsHide: true, stdio: 'ignore' });
  try {
    let html = ''; for (let i = 0; i < 80 && !html; i++) { try { html = await (await fetch(u + '/', { signal: AbortSignal.timeout(2000) })).text(); } catch { await wait(400); } } const css = await (await fetch(u + /\/assets\/index-[\w-]+\.css/.exec(html)[0])).text(), before = costlyHas(css), r = patchCss(css), after = costlyHas(r.css);
    assert.ok(before.length >= 10, 'v původních stylech jsou: ' + before.length); assert.strictEqual(r.done, RULES.length, 'všechna přepsaná pravidla se našla'); assert.deepStrictEqual(after, [], 'drahá pravidla v OpenCode'); assert.ok(costlySiblings(css).length); assert.deepStrictEqual(costlySiblings(r.css), [], 'jakékoli dva sousedy'); assert.ok(Math.abs(r.css.length - css.length) < 3000);
    console.log(`oc-css OK (drahých pravidel OpenCode ${before.length} → 0, naše 0)`);
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(800); try { fs.rmSync(base, { recursive: true, force: true }); } catch { /* uklidí se příště */ } }
})().catch((e) => { console.error(e); process.exit(1); });
