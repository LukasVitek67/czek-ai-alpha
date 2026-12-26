// Tier začne změřeným volným modelem přímo v OpenCode; když má pauzu nebo chybí, zůstane závod (ne neměřený volný model).
//   node test/zen-first.mjs
import assert from 'node:assert/strict'; import http from 'node:http'; import { createRequire } from 'node:module'; import { zenTierRouter, FREE_LIMIT } from '../src/guard/zen-tiers.mjs'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const { createRaceProxy } = createRequire(import.meta.url)('../src/race.js');
let ready = true; const px = createRaceProxy({ target: () => null, candidates: () => [], n: () => 0, gatewayReady: () => ready, log() {} }), url = await px.listen(0); process.env.CZEK_ROUTE_URL = url + '/czek/free-route/';
const free = (ctx = 200000) => ({ providerID: 'opencode', cost: { input: 0, output: 0 }, capabilities: { toolcall: true }, limit: { context: ctx } }), models = { 'deepseek-v4.1-flash-free': free(), 'hy4-flash-free': free(), 'mimo-v2.6-flash-free': free() };
const mk = () => zenTierRouter({ config: { providers: async () => ({ data: { providers: [{ id: 'opencode', models }] } }) } }, ['max', 'high']), max = { providerID: 'opencode-omniroute', modelID: 'zdarma-max' }, pick = async (z, parts = []) => (await z.select(max, parts))?.modelID ?? null;
let z = mk(); assert.equal(await pick(z), null, 'závod je v pořádku a nikdo nemá přednost');
ready = ['hy4-flash-free', 'neni-free']; assert.equal(await pick(z), 'hy4-flash-free', 'přednost má změřený'); assert.equal(await pick(z, [{ type: 'file' }]), null, 'obrázek patří závodu (popis od modelu s viděním)');
z.failed('hy4-flash-free', '429 FreeUsageLimitError'); assert.equal(await pick(z), null, 'po limitu zpátky závod, ne jiný neměřený volný model');
const real = Date.now; Date.now = () => real() + 3 * 60000; assert.equal(await pick(z), null, 'limit se za 3 minuty neobnoví'); Date.now = () => real() + 31 * 60000; assert.equal(await pick(z), 'hy4-flash-free'); Date.now = real;
z = mk(); z.failed('hy4-flash-free', 'server error'); Date.now = () => real() + 3 * 60000; assert.equal(await pick(z), 'hy4-flash-free', 'běžná chyba jen na dvě minuty'); Date.now = real;
// limit je společný: po něm se nezkouší žádný volný model, do času, který řekl OpenCode; vědí to i ostatní složky a appka po restartu
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zenlimit-')), 'zen-limit.json'), mkF = () => zenTierRouter({ config: { providers: async () => ({ data: { providers: [{ id: 'opencode', models }] } }) } }, ['max', 'high'], {}, file);
ready = ['hy4-flash-free', 'mimo-v2.6-flash-free']; z = mkF(); z.failed('hy4-flash-free', 'boom'); assert.equal(await pick(z), 'mimo-v2.6-flash-free', 'po běžné chybě další volný model'); const till = real() + 61 * 60000;
assert.equal(z.limit(till), till); assert.equal(await pick(z), null, 'společný limit vyřadí všechny'); assert.equal(await pick(mkF()), null, 'jiná složka to ví také'); assert.equal(z.limit(0), till, 'odhad nepřepíše přesný čas');
Date.now = () => real() + 62 * 60000; assert.equal(await pick(mkF()), 'hy4-flash-free', 'po obnovení zase'); Date.now = real; assert.ok(mkF().limit(real() + 9e9) <= real() + 24 * 3600000 + 1000, 'nejdéle den');
z = mkF(); z.ok('hy4-flash-free'); assert.equal(await pick(mkF()), 'hy4-flash-free', 'odpověděl → limit se uvolnil'); assert.ok(FREE_LIMIT.test('Free usage exceeded, subscribe to Go') && FREE_LIMIT.test('Free usage limit reached. Free models work') && !FREE_LIMIT.test('Rate limit exceeded'));
ready = false; assert.equal(await pick(mk()), 'deepseek-v4.1-flash-free', 'závod nemá nikoho → kterýkoli volný model'); ready = []; assert.equal(await pick(mk()), null);
await px.close(); console.log('zen-first OK');
