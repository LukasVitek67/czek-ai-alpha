// Příkaz počká na úpravy, které model poslal před ním (src/guard/order.mjs).   node test/guard-order.mjs
import assert from 'node:assert/strict'; import { StepOrder } from '../src/guard/order.mjs';
const alive = setInterval(() => {}, 1000); // strop čekání proces nedrží naživu, v OpenCode běží server
const o = new StepOrder(200), t0 = Date.now(), ms = () => Date.now() - t0; assert.equal(await o.before('s', 'bash'), 0);
o.begin('s', 'e1', 'edit'); o.begin('s', 'e2', 'write'); o.begin('s', 'b', 'bash'); setTimeout(() => o.end('s', 'e1'), 30); setTimeout(() => o.end('s', 'e2'), 70);
assert.equal(await o.before('jiná', 'bash'), 0, 'jiný chat nečeká'); assert.equal(await o.before('s', 'edit'), 0, 'úprava na úpravu nečeká'); assert.ok(await o.before('s', 'bash') >= 50 && ms() < 190); assert.equal(await o.before('s', 'read'), 0);
o.begin('s', 'e3', 'edit'); assert.ok(await o.before('s', 'bash') >= 180, 'strop'); o.end('s', 'e3'); o.end('s', 'e3'); assert.equal(o.open.size, 0); clearInterval(alive); console.log('guard-order OK');
