'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { cena } = require('../src/ceny');

test('všední den, víkend a osvětlení', () => {
  assert.strictEqual(cena({ zacatek: '2027-01-12T10:00', delka: 60 }), 22500);
  assert.strictEqual(cena({ zacatek: '2027-01-16T10:00', delka: 90 }), 42000);
  assert.strictEqual(cena({ zacatek: '2027-01-12T17:30', delka: 60 }), 24500);
});
