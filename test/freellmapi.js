'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { ModelRegistry } = require('../src/agent');
const { OmniRoute } = require('../src/omniroute');
const { PROVIDERS } = require('../src/providers');
const { createProxy, listen } = require('../src/proxy');
const tiers = require('../src/tiers');

async function run() {
  delete process.env.FREELLMAPI_API_KEY;
  const provider = PROVIDERS.find((p) => p.id === 'freellmapi');
  assert.equal(provider.baseUrl, 'http://127.0.0.1:31415/v1');
  const id = 'example/qwen3-coder';
  const key = 'fixture-bearer';
  const data = [
    { id, name: 'Example Coder', execution_status: 'ready', available: true, context_length: 128000, supported_parameters: ['tools'] },
    { id: 'plain-chat', execution_status: 'ready', supported_parameters: [] },
    { id: 'no-key', execution_status: 'needsKey' },
    { id: 'out-of-quota', execution_status: 'exhausted' },
    { id: 'text-embedding', execution_status: 'ready' },
    { id: 'auto' },
  ];
  const calls = [];
  let catalogRequests = 0;
  const gateway = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${key}`) {
      res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":{"message":"Invalid API key"}}');
      return;
    }
    if (req.method === 'GET' && ['/v1/models', '/v1/models?execution_status=ready'].includes(req.url)) {
      if (req.url.includes('?')) catalogRequests++;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      calls.push(body.model);
      const base = { id: 'chat-test', model: body.model, created: 1 };
      if (body.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const event = { ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: 'FreeLLMAPI odpovídá.' }, finish_reason: 'stop' }] };
        res.end(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`);
      } else {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...base, object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: 'FreeLLMAPI odpovídá.' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 4, completion_tokens: 5, total_tokens: 9 } }));
      }
      return;
    }
    res.writeHead(404).end();
  });
  let omni, proxy, root;
  const baseUrl = provider.baseUrl;
  try {
    const port = await listen(gateway, 0);
    provider.baseUrl = `http://127.0.0.1:${port}/v1`;
    const settings = { providers: Object.fromEntries(PROVIDERS.map((p) => [p.id, { enabled: p === provider }])), fallback: false };
    const cfg = settings.providers.freellmapi;
    const registry = new ModelRegistry(() => settings);

    assert.deepEqual((await registry.list(true)).status.freellmapi, { state: 'nokey', count: 0 });
    assert.equal(catalogRequests, 0);
    cfg.key = 'invalid-fixture-key';
    const denied = await registry.list(true);
    assert.equal(denied.status.freellmapi.state, 'error');
    assert.match(denied.status.freellmapi.error, /401/);
    cfg.key = key;
    const { models } = await registry.list(true);
    assert.deepEqual(models.map((m) => [m.id, m.tools]), [[id, true], ['plain-chat', false]]);
    assert.equal(models[0].context, 128000);
    assert.ok(tiers.order('max', models, settings, registry).some((m) => m.key === `freellmapi/${id}`));

    if (process.argv.includes('--omniroute')) {
      root = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-freellmapi-'));
      omni = new OmniRoute({ dataDir: root, dashboard: true, log: console.log });
      await omni.start();
      const sync = await omni.sync({ registry, models, settings });
      assert.equal(sync.providers, 1);
      assert.ok(omni.comboFor('max'));
      const max = (await omni.api('GET', '/api/combos')).combos.find((c) => c.name === omni.comboFor('max'));
      assert.ok(max.models.some((m) => (m.model || m) === `z-freellmapi/${id}`));
    }
    proxy = createProxy({ registry, getSettings: () => settings, omni: () => omni });
    const proxyPort = await listen(proxy, 0);
    const response = await fetch(`http://127.0.0.1:${proxyPort}/v1/chat/completions`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ model: omni ? 'zdarma/max' : `freellmapi/${id}`, stream: true, messages: [{ role: 'user', content: 'Odpověz.' }] }),
    });
    const body = await response.text();
    if (!response.ok && omni) {
      const log = await fs.readFile(path.join(root, 'zdarma-omniroute.log'), 'utf8');
      console.error(log.split(/\r?\n/).filter((line) => /skip|freellmapi|blocked/i.test(line)).slice(-10).join('\n'));
    }
    assert.equal(response.status, 200, body);
    assert.match(body, /FreeLLMAPI odpovídá\./);
    assert.ok(calls.includes(id), 'gateway obdržel nezměněné ID modelu s lomítkem');
    console.log(`freellmapi OK${omni ? ' (OmniRoute, tier Max)' : ''}`);
  } finally {
    proxy?.close();
    gateway.close();
    provider.baseUrl = baseUrl;
    if (omni) {
      const proc = omni.proc;
      const exited = proc && new Promise((resolve) => proc.once('exit', resolve));
      omni.stop();
      if (exited) await exited;
    }
    if (root) await fs.rm(root, { recursive: true, force: true });
  }
}

run().catch((e) => { console.error(e); process.exitCode = 1; });
