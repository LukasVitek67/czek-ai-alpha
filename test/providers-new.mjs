import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PROVIDERS, chatUrlOf } = require('../src/providers.js');

const byId = new Map(PROVIDERS.map((p) => [p.id, p]));

for (const id of [
  'modelscope', 'dashscope', 'siliconflow',
  'cheapllm', 'longcat', 'anyapi', 'powertokens', 'navy', 'sealion', 'radeon', 'tokenreply',
]) {
  const p = byId.get(id);
  assert.ok(p, `missing provider ${id}`);
  assert.equal(p.needsKey, true, `${id} should require a key`);
  assert.match(p.baseUrl, /^https:\/\//, `${id} baseUrl must be https`);
  assert.match(p.keyUrl, /^https:\/\//, `${id} keyUrl must be https`);
  assert.ok(p.note && p.note.length > 20, `${id} missing Czech note`);
  assert.ok(p.noteEn && p.noteEn.length > 20, `${id} missing English note`);
  assert.match(chatUrlOf(p, 'test-key'), /^https:\/\/.+\/chat\/completions$/, `${id} chatUrlOf invalid`);
  const fallback = await p.listModels('');
  assert.ok(Array.isArray(fallback), `${id} fallback listModels should return an array`);
  assert.ok(fallback.every((m) => typeof m.id === 'string' && m.id.length > 0), `${id} fallback model IDs must be strings`);
}

assert.equal(byId.get('modelscope').baseUrl, 'https://api-inference.modelscope.cn/v1');
assert.equal(byId.get('dashscope').baseUrl, 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1');
assert.equal(byId.get('siliconflow').baseUrl, 'https://api.siliconflow.com/v1');
assert.equal(byId.get('cheapllm').baseUrl, 'https://cheapllm.shop/v1');
assert.equal(byId.get('longcat').baseUrl, 'https://api.longcat.chat/openai/v1');
assert.equal(byId.get('anyapi').baseUrl, 'https://api.anyapi.ai/v1');
assert.equal(byId.get('powertokens').baseUrl, 'https://api.powertokens.ai/v1');
assert.equal(byId.get('navy').baseUrl, 'https://api.navy/v1');
assert.equal(byId.get('sealion').baseUrl, 'https://api.sea-lion.ai/v1');
assert.equal(byId.get('radeon').baseUrl, 'https://developer.amd.com.cn/radeon/api/v1');
assert.equal(byId.get('tokenreply').baseUrl, 'https://api.tokenreply.com/v1');

// Verify Cloudflare UA fix on routeway
assert.match(byId.get('routeway').headers('k')['User-Agent'], /Mozilla/);

const flm = byId.get('freellmapi');
assert.ok(flm, 'freellmapi must exist');
assert.ok(flm.note.includes('sjednocený API klíč'), 'freellmapi Czech note must keep test phrase');

for (const id of ['opencode', 'cloudflare', 'sambanova']) {
  assert.ok(byId.get(id), `${id} must remain present`);
}

console.log(`providers-new OK (${PROVIDERS.length} providers verified)`);
