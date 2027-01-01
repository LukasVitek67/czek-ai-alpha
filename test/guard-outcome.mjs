// Model se dozví, jak příkaz skončil (src/guard/outcome.mjs).   node test/guard-outcome.mjs   (na skutečném OpenCode: node test/oc-order.js)
import assert from 'node:assert';
import { outcome } from '../src/guard/outcome.mjs';
assert.equal(outcome(0, 100), ''); assert.equal(outcome(undefined, 0), ''); assert.equal(outcome(null, 5), ''); assert.equal(outcome(141, 5), '', '| head není chyba');
assert.equal(outcome(1, 100), '\n[exit code 1]'); assert.equal(outcome(0, 30_000), '\n[took 30 s]'); assert.equal(outcome(2, 290_000), '\n[exit code 2, took 4 min 50 s]');
assert.equal(outcome(139, 10), '\n[exit code 139 (crashed: segmentation fault)]'); assert.equal(outcome(127, 10, 'bash: foo: command not found'), '\n[exit code 127]', 'co už ve výpisu je, se neopakuje');
assert.equal(outcome(-1073741819, 10), '\n[exit code -1073741819 (crashed: access violation)]'); process.env.CZEK_EXIT_CODE = '0'; assert.equal(outcome(1, 99_000), '');
console.log('guard-outcome OK');
