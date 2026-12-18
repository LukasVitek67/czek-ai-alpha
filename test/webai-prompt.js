'use strict';

const assert = require('node:assert/strict');
const { fitPrompt } = require('../src/webai/engine');

assert.deepEqual(fitPrompt('A😀B', 2), { text: 'A', truncated: true, from: 4, to: 1 });
assert.equal(fitPrompt('A😀B', 3).text, 'A😀');
assert.equal(fitPrompt('A😀B', 4).truncated, false);

// Různé limity posouvají oba řezy přes hranice znaků.
const prompt = '😀'.repeat(500);
for (let limit = 180; limit <= 200; limit++) {
  const fit = fitPrompt(prompt, limit);
  assert.equal(fit.to, fit.text.length);
  assert.ok(fit.to <= limit);
  assert.match(fit.text, /^😀+\n\n\[.*shortened the prompt.*\]\n\n😀+$/u);
}

for (const end of ['\n', '\r\n \n']) {
  const question = 'Co dál?' + end;
  assert.ok(fitPrompt('x'.repeat(1000) + question, 200).text.endsWith(question));
}
