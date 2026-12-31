// Skutečný OpenCode a model v tomhle počítači (napodobenina): z chatu neodejde nic na jiný model – ani titulek, ani brainstorm, look, task
// a web_ai – a malý model dostane krátké zadání. Měří tools/agent-trace/local-size.cjs.
//   OPENCODE_BIN=<opencode> node test/oc-local.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const run = (env) => new Promise((resolve) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocl-')), c = spawn(process.execPath, [path.join(__dirname, '../tools/agent-trace/local-size.cjs'), path.join(__dirname, '..'), dir], { env: { ...process.env, ...env } }); let t = ''; c.stdout.on('data', (d) => { t += d; }); c.stderr.on('data', (d) => { t += d; }); c.on('exit', () => { const asks = fs.readdirSync(dir).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); fs.rmSync(dir, { recursive: true, force: true }); resolve({ t, asks }); }); });
(async () => {
  const [small, big] = await Promise.all([run({ CTX: '32768', TRY: 'brainstorm' }), run({ CTX: '131072', TRY: 'task' })]);
  for (const [n, r] of [['malý', small], ['velký', big]]) {
    assert.match(r.t, /dotazů na jiné modely: 0/, r.t); assert.match(r.t, /titulek: Oprav chyby v projektu/, r.t); const names = r.asks[0].tools.map((x) => x.function.name), chars = JSON.stringify(r.asks[0]).length;
    for (const x of ['task', 'web_ai', 'brainstorm', 'look']) assert.ok(!names.includes(x), `${n}: ${x} v nabídce není`); for (const x of ['read', 'edit', 'write', 'bash', 'grep', 'glob']) assert.ok(names.includes(x), `${n}: ${x} chybí`);
    console.log(`${n} model: ${names.length} nástrojů, první dotaz ${chars} znaků, kroků ${r.asks.length}`); assert.ok(r.asks.length >= 4, 'po odmítnutém nástroji pokračuje');
  }
  assert.ok(JSON.stringify(small.asks[0]).length < 17000, 'malý model dostane krátké zadání'); assert.ok(!small.asks[0].tools.some((x) => ['skill', 'question', 'browser'].includes(x.function.name))); assert.ok(big.asks[0].tools.some((x) => x.function.name === 'skill'));
  console.log('oc-local OK');
})().catch((e) => { console.error(e); process.exit(1); });
