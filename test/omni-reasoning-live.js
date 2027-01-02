// Živě: skutečný OmniRoute (dočasná složka, volný port) + falešný poskytovatel. Dostane model zpátky své předchozí úvahy?
// OmniRoute 3.8.53 je u kroků s nástroji maže každému poskytovateli mimo svůj seznam (open-sse/translator/helpers/openaiHelper.ts,
// „#4849“); na Harness Leaderboardu Hugging Face stála tahle chyba harnessy 6–17 bodů (docs/research/2026-12-24-harnessy).
// node test/omni-reasoning-live.js   (~30 s)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), assert = require('assert');
process.env.OMNIROUTE_ALLOW_PRIVATE_PROVIDER_URLS = 'true';
const { OmniRoute, find } = require('../src/omniroute');
const { carryReasoning: carry } = require('../src/reasoning');

(async () => {
  if (!find()) { console.log('OmniRoute není nainstalovaný – přeskočeno'); return; }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-omni-uvahy-')), got = [];
  const up = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
    if (q.method === 'POST' && b) { try { got.push({ url: q.url, body: JSON.parse(b) }); } catch {} }
    r.writeHead(200, { 'content-type': 'application/json' });
    r.end(JSON.stringify(q.method === 'POST' ? { id: 'x', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } } : { data: [] })); }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${up.address().port}`;
  const eng = new OmniRoute({ dataDir: path.join(root, 'data'), log: () => {} }); process.on('exit', () => { try { eng.stop(); } catch {} });
  await eng.start(); const key = await eng.ensureKey(); const T = 'ÚVAHA: hodnota je v b.js, proto ho čtu.';
  const kroky = (pole) => [{ role: 'user', content: 'oprav a.js' }, { role: 'assistant', content: '', ...pole, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'read', arguments: '{"filePath":"b.js"}' } }] }, { role: 'tool', tool_call_id: 'call_1', content: 'export const b = 1' }];
  const tools = [{ type: 'function', function: { name: 'read', description: 'read', parameters: { type: 'object', properties: { filePath: { type: 'string' } } } } }];
  const cil = [['openrouter', 'nvidia/nemotron-3-ultra-550b-a55b:free'], ['openrouter', 'z-ai/glm-5.3-flash'], ['openrouter', 'deepseek/deepseek-v4.1-flash'], ['nvidia', 'nvidia/nemotron-3-ultra-550b-a55b'], ['kilo-gateway', 'nvidia/nemotron-3.5-super-vl:free'], ['zai', 'glm-4.7-flash'], ['groq', 'openai/gpt-oss-120b'], ['mistral', 'mistral-medium-latest']];
  const conns = new Set(); let chyb = 0; const radky = [];
  for (const [p, m] of cil) {
    if (!conns.has(p)) { conns.add(p); const c = (await eng.api('POST', '/api/providers', { provider: p, apiKey: 'test-' + p, name: 'zdarma', proxyEnabled: false, providerSpecificData: { baseUrl: base + '/v1' } })).connection; await eng.putConn(c, 'test-' + p, { baseUrl: base + '/v1' });  }
    const posli = async (messages) => { got.length = 0; const r = await fetch(eng.url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ model: `${p}/${m}`, stream: false, reasoning_effort: 'medium', tools, messages }), signal: AbortSignal.timeout(9000) }).catch((e) => ({ status: 0, text: async () => e.message })); const txt = await r.text(); const a = got.at(-1)?.body.messages?.find((x) => x.role === 'assistant'); return a ? ['reasoning_content', 'reasoning', 'reasoning_details', 'content'].filter((k) => JSON.stringify(a[k] ?? '').includes('ÚVAHA')).join('+') || 'NIC' : `nedošlo (HTTP ${r.status} ${txt.slice(0, 120)})`; };
    for (let i = 0; i < 3 && /reset after/.test(await posli(kroky({ reasoning_content: T }))); i++) await new Promise((r) => setTimeout(r, 31000)); // zkušební klíč si OmniRoute na pozadí ověří u skutečné služby a na 30 s připojení odstaví
    const rc = await posli(kroky({ reasoning_content: T })), re = await posli(kroky({ reasoning: T })), ny = await posli(carry(kroky({ reasoning_content: T }), `${p}/${m}`));
    radky.push([`${p}/${m}`, rc, re, ny]); console.log(`${p}/${m}`.padEnd(54), '| reasoning_content →', rc.padEnd(18), '| reasoning →', re.padEnd(18), '| czek-ai →', ny);
  }
  for (const [m, , , ny] of radky) { if (/^(mistral|groq)\//.test(m)) assert.strictEqual(ny, 'NIC', m + ' pole navíc odmítá'); else if (/^(NIC|nedošlo)/.test(ny)) { chyb++; console.log('CHYBA: úvaha nedorazila', m); } }
  up.close(); eng.stop(); await new Promise((r) => setTimeout(r, 1500)); try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  if (chyb) process.exit(1); console.log('OK'); process.exit(0);
})().catch((e) => { console.error('CHYBA', e); process.exit(1); });
