'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { spust } = require('./pomocnik');

test('export obsahuje hlavičku a rezervaci', async (t) => {
  const a = await spust(); t.after(a.konec);
  await a.nova();
  const { data } = await a.volej('GET', '/api/export.csv');
  assert.match(data, /Kurt.Začátek.Konec.Jméno/);
  assert.match(data, /Jana Nová/);
});
