// Napodobenina llama-serveru pro test/local-ai.js: stejné adresy, klíč z LLAMA_API_KEY, průběh čtení, časy, volání nástroje.
'use strict';
const http = require('http'), a = process.argv.slice(2), v = (n) => a[a.indexOf(n) + 1], ctx = Number(v('-c')), key = process.env.LLAMA_API_KEY;
if (process.env.FAKE_ARGS) require('fs').appendFileSync(process.env.FAKE_ARGS, JSON.stringify(a) + '\n');
if (Number(process.env.FAKE_MAXCTX) && ctx > Number(process.env.FAKE_MAXCTX)) { console.error('0.01 E ggml_vulkan: Device memory allocation of size 123 failed: ErrorOutOfDeviceMemory'); process.exit(1); }
if (process.env.FAKE_DLL) process.exit(3221225781);
const born = Date.now(), T = { prompt_n: 400, prompt_per_second: 210.4, predicted_n: 40, predicted_per_second: 14.2 };
http.createServer((q, s) => {
  const js = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
  if (q.url === '/health') return Date.now() - born < 300 ? js(503, { error: { message: 'Loading model' } }) : js(200, { status: 'ok' });
  if (q.headers.authorization !== 'Bearer ' + key) return js(401, { error: { message: 'Invalid API Key' } });
  if (q.url === '/props') return js(200, { default_generation_settings: { n_ctx: ctx } });
  let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
    const j = JSON.parse(b || '{}');
    if (JSON.stringify(j.messages).includes('SPADNI')) process.exit(7);
    if (JSON.stringify(j.messages).includes('CHYBA')) return js(400, { error: { message: 'the request exceeds the available context size' } });
    if (!j.stream) return js(200, { choices: [{ message: { role: 'assistant', tool_calls: [{ function: { name: 'read', arguments: '{"filePath":"package.json"}' } }] }, finish_reason: 'tool_calls' }], timings: T });
    s.writeHead(200, { 'content-type': 'text/event-stream' }); const w = (o) => s.write(`data: ${JSON.stringify(o)}\n\n`), ch = (delta, f = null) => ({ choices: [{ index: 0, delta, finish_reason: f }], model: j.model });
    if (j.return_progress) for (const p of [100, 250, 400]) w({ choices: [], prompt_progress: { total: 500, cache: 100, processed: p, time_ms: p } });
    if (j.tools?.some((t) => t.function.name === 'web_search')) { // Ajax: nejdřív hledá, pak odpoví (test/app-ajax.js)
      if (!j.messages.some((m) => m.role === 'tool')) { w(ch({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'web_search', arguments: '{"query":"node 22 konec podpory"}' } }] })); w({ ...ch({}, 'tool_calls'), timings: T }); return s.end('data: [DONE]\n\n'); }
      w(ch({ content: 'Podpora Node 22 končí 30. 4. 2027 (https://nodejs.org/en/about/previous-releases).' })); w({ ...ch({}, 'stop'), timings: T }); return s.end('data: [DONE]\n\n');
    }
    w(ch({ role: 'assistant', content: null })); w(ch({ content: 'Ahoj ' })); setTimeout(() => { w(ch({ content: 'světe' })); w({ ...ch({}, 'stop'), timings: T }); s.end('data: [DONE]\n\n'); }, 60);
  });
}).listen(Number(v('--port')), '127.0.0.1');
