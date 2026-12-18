'use strict';

const assert = require('node:assert/strict');
const { PROVIDERS } = require('../src/providers');

async function main() {
  const kilo = PROVIDERS.find((p) => p.id === 'kilo');
  const row = (id, prompt, completion) => ({ id, pricing: { prompt, completion } });
  const excluded = [null, '', '  ', false, [], {}, undefined, 'n/a', '0x0', '1e-9999', 0.01, '0.01'];
  const data = [
    row('fixture/numeric', 0, 0),
    row('fixture/decimal', '0', '0.000'),
    row('fixture/exponent', ' 0e-8 ', '0.0E+5'),
    { id: 'fixture/explicit:free' },
    { id: 'fixture/explicit-free' },
    { id: 'fixture/free' },
    { id: 'fixture/missing' },
    ...excluded.flatMap((value, i) => [row('fixture/p' + i, value, 0), row('fixture/c' + i, 0, value)]),
  ];
  const realFetch = global.fetch;
  let hits = 0;
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.kilo.ai/api/gateway/models');
    assert.deepEqual(options.headers, {});
    hits++;
    return { ok: true, text: async () => JSON.stringify({ data }) };
  };
  try {
    const models = await kilo.listModels();
    assert.equal(hits, 1);
    assert.deepEqual(models.map((m) => m.id), [
      'fixture/numeric', 'fixture/decimal', 'fixture/exponent',
      'fixture/explicit:free', 'fixture/explicit-free', 'fixture/free',
    ]);
  } finally { global.fetch = realFetch; }
}

main().then(() => console.log('kilo-catalog-price OK')).catch((e) => { console.error(e); process.exitCode = 1; });
