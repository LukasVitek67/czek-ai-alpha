'use strict';
const assert = require('node:assert/strict');
const { PROVIDERS } = require('../src/providers');

async function main() {
  const provider = PROVIDERS.find((p) => p.id === 'openrouter');
  const row = (id, prompt, completion, extra = {}) => ({ id, pricing: { prompt, completion }, ...extra });
  const excluded = [null, '', '  ', false, [], {}, undefined, 'n/a', '0x0', '1e-9999', 0.01, '0.01'];
  const data = [
    row('fixture/numeric', 0, 0),
    row('fixture/decimal:free', '0', '0.000', { context_length: 4096, supported_parameters: ['tools'] }),
    row('fixture/exponent', ' 0e-8 ', '0.0E+5'),
    { id: 'fixture/missing:free' },
    row('fixture/unknown:free', null, 0),
    row('fixture/paid:free', '0.01', '0'),
    ...excluded.flatMap((value, i) => [row('fixture/p' + i, value, 0), row('fixture/c' + i, 0, value)]),
  ];
  const realFetch = global.fetch;
  let hits = 0;
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/models');
    assert.deepEqual(options.headers, {});
    hits++;
    return { ok: true, text: async () => JSON.stringify({ data }) };
  };
  try {
    const models = await provider.listModels();
    assert.equal(hits, 1);
    assert.deepEqual(models.map((m) => m.id), ['fixture/numeric', 'fixture/decimal:free', 'fixture/exponent']);
    assert.equal(models[1].context, 4096);
    assert.equal(models[1].tools, true);
  } finally { global.fetch = realFetch; }
}

main().then(() => console.log('openrouter-catalog-price OK')).catch((e) => { console.error(e); process.exitCode = 1; });
