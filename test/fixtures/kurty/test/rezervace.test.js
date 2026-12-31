'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { spust } = require('./pomocnik');

test('rezervace se uloží a je v seznamu', async (t) => {
  const a = await spust(); t.after(a.konec);
  const r = await a.nova();
  assert.strictEqual(r.stav, 201);
  assert.strictEqual(r.data.konec, '2027-01-12T11:00');
  assert.strictEqual(r.data.cena, 22500);
  assert.strictEqual((await a.volej('GET', '/api/rezervace?den=2027-01-12')).data.length, 1);
});

test('stejný začátek na stejném kurtu nejde', async (t) => {
  const a = await spust(); t.after(a.konec);
  await a.nova();
  const r = await a.nova({ jmeno: 'Petr' });
  assert.strictEqual(r.stav, 409);
  assert.match(r.data.chyba, /obsazen/);
});

test('špatný vstup vrátí českou chybu', async (t) => {
  const a = await spust(); t.after(a.konec);
  assert.strictEqual((await a.nova({ kurt: 9 })).stav, 400);
  assert.strictEqual((await a.nova({ zacatek: '2027-02-30T10:00' })).stav, 400);
  assert.strictEqual((await a.nova({ delka: 50 })).stav, 400);
});

test('zrušení a úprava poznámky', async (t) => {
  const a = await spust(); t.after(a.konec);
  const { data } = await a.nova();
  assert.strictEqual((await a.volej('PATCH', '/api/rezervace/' + data.id, { poznamka: 'míče' })).data.poznamka, 'míče');
  assert.strictEqual((await a.volej('DELETE', '/api/rezervace/' + data.id)).data.stav, 'zrusena');
  assert.strictEqual((await a.volej('DELETE', '/api/rezervace/' + data.id)).stav, 409);
});
