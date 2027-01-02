// Pro test/app-local-ai.js: appka se skutečným oknem, ale model, motor a stahování jsou napodobeniny (test/fixtures/llama-fake.js).
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { Readable } = require('stream'), { spawn } = require('child_process');
const catalog = require(path.join(process.env.CZEK_LOCAL_SRC || path.join(__dirname, '../../src'), 'localAi/catalog')), big = crypto.randomBytes(1 << 20), sha = crypto.createHash('sha256').update(big).digest('hex'), slow = Number(process.env.FAKE_SLOW || 250);
for (const e of Object.values(catalog.FILES.engine.files)) Object.assign(e, { sha256: sha, size: big.length });
// velikosti pro výpočet zůstávají skutečné, stáhne se jeden díl 1 MB
const real = catalog.list; catalog.list = () => real().map((m) => ({ ...m, files: m.files.slice(0, 1).map((f) => ({ ...f, size: big.length, sha256: sha })) }));
const body = () => Readable.from((async function* () { for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, slow)); yield big.subarray(i << 17, (i + 1) << 17); } })());
const node = process.env.CZEK_TEST_NODE || 'node';
module.exports = {
  fetchFn: async (u, o) => (/^https:\/\/(?:github|huggingface)/.test(String(u)) ? { ok: true, status: 200, body: body() } : /:(?:11434|1234|8080)\//.test(String(u)) ? { ok: false, status: 404, json: async () => ({}) } : fetch(u, o)),
  detect: async () => ({ platform: process.platform, arch: 'x64', cpu: 'AMD Ryzen 5 8640HS', threads: 12, ramGb: 16, diskGb: 402, gpus: process.env.FAKE_RTX ? [{ name: 'NVIDIA GeForce RTX 3060', vendor: 'nvidia', gb: 12, shared: false }] : [{ name: 'AMD Radeon 760M', vendor: 'amd', gb: 8, shared: true }] }),
  ...(process.env.FAKE_AJAX ? { web: { search: async (q) => { await new Promise((r) => setTimeout(r, 2500)); return [{ title: 'Node.js Releases', url: 'https://nodejs.org/en/about/previous-releases', date: '2026-12-01', text: 'v22 end of life April 2027, ' + q }]; }, read: async (u) => ({ url: u, title: 'Node.js Releases', date: null, text: 'v22 Jod End-of-life 2027-04-30' }) } } : {}), // test/app-ajax.js
  unpackFn: async (f, d) => fs.writeFileSync(path.join(d, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'), 'x'),
  spawnFn: (exe, a, o) => spawn(node, [path.join(__dirname, 'llama-fake.js'), ...a], o),
};
