// Snímky složky na pozadí (src/guard/snapshots.mjs): skutečný git v dočasné složce + rozhodování, kdy fotí kdo.
// Celek se skutečným OpenCode včetně „vrátit zpět“: test/oc-snapshots.js.   node test/guard-snapshots.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { Shots, LazySnapshots, gitBin, mayWrite, partId, snapshotDir } from '../src/guard/snapshots.mjs';
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-snap-'))), W = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (cwd, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', windowsHide: true }); assert.strictEqual(r.status, 0, a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
// --- skutečný git
const rel = (p, l) => l.map((f) => path.relative(p, f).replace(/\\/g, '/')).sort();
{
  const p = path.join(base, 'projekt'); W(path.join(p, 'a.txt'), 'a\n'); W(path.join(p, 'složka/b č.txt'), 'b\n'); W(path.join(p, '.gitignore'), '*.log\n'); git(p, 'init', '-q'); git(p, 'add', '.'); git(p, 'commit', '-qm', 'x');
  W(path.join(p, 'neuložený.txt'), 'n\n'); W(path.join(p, 'velký.bin'), Buffer.alloc(3 * 1024 * 1024, 1)); W(path.join(p, 'x.log'), 'log');
  const s = new Shots({ directory: p, worktree: p, gitdir: path.join(base, 'sklad') }), h = await s.take();
  assert.match(h, /^[0-9a-f]{40}$/); assert.strictEqual(await s.take(), h, 'beze změny stejný otisk');
  assert.deepStrictEqual(git(p, '-c', 'core.quotepath=false', '--git-dir', path.join(base, 'sklad'), 'ls-tree', '-r', '--name-only', h).split('\n').sort(), ['.gitignore', 'a.txt', 'neuložený.txt', 'složka/b č.txt'].sort(), 've snímku není ignorovaný ani velký soubor');
  assert.deepStrictEqual(await s.changed(h), []);
  W(path.join(p, 'a.txt'), 'změna\n'); fs.unlinkSync(path.join(p, 'složka/b č.txt')); W(path.join(p, 'nový ž.txt'), '1'); W(path.join(p, 'y.log'), 'log'); W(path.join(p, 'obří.bin'), Buffer.alloc(3 * 1024 * 1024, 2));
  assert.deepStrictEqual(rel(p, await s.changed(h)), ['a.txt', 'nový ž.txt', 'složka/b č.txt'].sort());
  // mezitím vyfotí složku někdo jiný (poslední krok, subagent) → rozdíl proti prvnímu snímku zůstává celý
  const h2 = await s.take(); assert.notStrictEqual(h2, h); assert.deepStrictEqual(rel(p, await s.changed(h)), ['a.txt', 'nový ž.txt', 'složka/b č.txt'].sort()); assert.deepStrictEqual(await s.changed(h2), []);
  // pracovní kopie (git worktree): .git je soubor
  const wt = path.join(base, 'kopie'); git(p, 'worktree', 'add', '-q', wt); W(path.join(wt, 'c.txt'), 'c'); const s2 = new Shots({ directory: wt, worktree: wt, gitdir: path.join(base, 'sklad2') }), k = await s2.take(); assert.match(k, /^[0-9a-f]{40}$/); W(path.join(wt, 'c.txt'), 'cc'); assert.deepStrictEqual(rel(wt, await s2.changed(k)), ['c.txt']);
  // bez gitu na disku se nic nerozbije
  assert.strictEqual(await new Shots({ directory: p, worktree: p, gitdir: path.join(base, 'sklad3'), bin: path.join(base, 'není.exe') }).take(), null);
}
// --- drobnosti
assert.ok(mayWrite('bash') && mayWrite('edit') && mayWrite('mcp_execute') && mayWrite('task') && !mayWrite('read') && !mayWrite('grep') && !mayWrite('')); const ids = Array.from({ length: 50 }, () => partId()); assert.deepStrictEqual([...ids].sort(), ids, 'id jdou po sobě'); assert.match(ids[0], /^prt_[0-9a-f]{12}[0-9A-Za-z]{14}$/);
assert.ok(snapshotDir('p1', '/x', '/data').replace(/\\/g, '/').startsWith('/data/snapshot/p1/'));
if (process.platform === 'win32') { const has = new Set(['C:\\Git\\cmd\\git.exe', 'C:\\Git\\mingw64\\bin\\git.exe']), ex = (f) => has.has(path.normalize(f)); assert.strictEqual(gitBin({ PATH: 'C:\\x;C:\\Git\\cmd' }, ex), 'C:\\Git\\mingw64\\bin\\git.exe'); assert.strictEqual(gitBin({ PATH: 'C:\\x' }, ex), 'git'); has.delete('C:\\Git\\mingw64\\bin\\git.exe'); assert.strictEqual(gitBin({ PATH: 'C:\\Git\\cmd' }, ex), 'C:\\Git\\cmd\\git.exe'); }
// --- kdo a kdy fotí
const make = (o = {}) => { const saved = [], logs = []; let t = 0; const shots = { take: o.take || (async () => { await wait(o.slow || 0); return 'h' + ++t; }), changed: o.changed || (async () => ['/p/a']) }; const cfg = 'cfg' in o ? o.cfg : {}; const z = new LazySnapshots({ shots, save: async (p) => { saved.push(p); }, log: (k) => logs.push(k), waitMs: o.waitMs || 1000 }); z.config(cfg); return { z, cfg, saved, logs, off: () => cfg.snapshot === false }; };
const asst = (id, parentID, sessionID = 's', more = {}) => ({ role: 'assistant', id, parentID, sessionID, time: {}, ...more }), tool = (messageID, name, status = 'running', sessionID = 's') => ({ type: 'tool', tool: name, messageID, sessionID, state: { status } }), first = (messageID, sessionID = 's') => ({ type: 'step-start', id: 'prt_1' + messageID, messageID, sessionID });
{ // zpráva s úpravou: OpenCode nefotí nic až do posledního kroku
  const t = make({ slow: 80 }); assert.ok(!t.off()); t.z.message('s', 'u1'); assert.ok(t.off(), 'první krok bez focení');
  t.z.info(asst('m1', 'u1')); t.z.part(first('m1')); const at = Date.now(); await t.z.before('s', 'read'); assert.ok(Date.now() - at < 40, 'čtení nečeká'); t.z.part(tool('m1', 'read')); await t.z.flush('s'); assert.strictEqual(t.saved.filter((p) => p.type === 'patch').length, 0);
  t.z.info(asst('m2', 'u1')); await t.z.before('s', 'edit'); assert.ok(Date.now() - at >= 60, 'první zápis počká na snímek'); t.z.part(tool('m2', 'edit')); await t.z.flush('s');
  assert.deepStrictEqual(t.saved.map((p) => [p.type, p.messageID, p.snapshot || p.hash, p.files]), [['step-start', 'm1', 'h1', undefined], ['patch', 'm2', 'h1', ['/p/a']]]);
  t.z.info(asst('m3', 'u1')); await t.z.before('s', 'bash'); t.z.part(tool('m3', 'bash')); await t.z.flush('s'); assert.strictEqual(t.saved.length, 2, 'stejný soubor podruhé ne');
  await t.z.text('s', 'm3'); assert.ok(t.off(), 'text v kroku s nástrojem není konec'); t.z.info(asst('m4', 'u1')); await t.z.text('s', 'm4'); assert.ok(!t.off(), 'poslední krok vyfotí OpenCode'); t.z.idle('s'); assert.ok(!t.off() && !('snapshot' in t.cfg));
}
{ // zpráva jen se čtením, zastavení uprostřed zápisu, nepovedený snímek, volba uživatele
  const t = make(); t.z.message('s', 'u1'); t.z.info(asst('m1', 'u1')); await t.z.before('s', 'read'); t.z.part(tool('m1', 'read')); t.z.info(asst('m2', 'u1')); await t.z.text('s', 'm2'); assert.ok(t.off(), 'nic se nezměnilo → nefotí se ani na konci'); await t.z.idle('s'); assert.ok(!t.off());
  t.z.message('s', 'u2'); t.z.info(asst('m3', 'u2')); await t.z.before('s', 'bash'); t.z.part(tool('m3', 'bash')); await t.z.idle('s'); assert.strictEqual(t.saved.at(-1).type, 'patch', 'zastavená odpověď jde vrátit');
  const f = make({ take: async () => null }); await f.z.message('s', 'u1'); assert.ok(!f.off() && f.logs.includes('snapshot-fallback')); await f.z.before('s', 'edit'); assert.ok(!f.off(), 'fotí OpenCode'); await f.z.flush('s'); assert.deepStrictEqual(f.saved, []);
  const u = make({ cfg: { snapshot: false } }); u.z.message('s', 'u1'); await u.z.before('s', 'edit'); u.z.part(tool('m', 'edit')); u.z.idle('s'); assert.strictEqual(u.cfg.snapshot, false); assert.deepStrictEqual(u.saved, []);
  const w = make({ slow: 400, waitMs: 60 }); w.z.message('s', 'u1'); const at = Date.now(); await w.z.before('s', 'write'); assert.ok(Date.now() - at < 250, 'čekání má strop'); assert.ok(w.logs.includes('snapshot-wait')); w.z.part(tool('m', 'write')); await wait(450); await w.z.flush('s'); assert.deepStrictEqual(w.saved, [], 'snímek dokončený až po zápisu se nepoužije');
}
{ // subagent vedle hlavního chatu, vlastní zpráva OpenCode po zkrácení historie
  const t = make(); t.z.message('s', 'u1'); t.z.info(asst('m1', 'u1')); await t.z.before('s', 'task'); t.z.part(tool('m1', 'task')); t.z.message('d', 'v1'); t.z.info(asst('n1', 'v1', 'd')); await t.z.before('d', 'write'); t.z.part(tool('n1', 'write', 'running', 'd')); t.z.info(asst('n2', 'v1', 'd')); await t.z.text('d', 'n2'); assert.ok(!t.off()); await t.z.idle('d'); assert.ok(t.off(), 'hlavní chat dál nefotí');
  await t.z.flush('s'); assert.deepStrictEqual(t.saved.filter((p) => p.type === 'patch').map((p) => [p.sessionID, p.messageID, p.hash]), [['d', 'n1', 'h2'], ['s', 'm1', 'h1']]);
  t.z.info(asst('c1', 'zkraceni', 's', { summary: true })); assert.ok(!t.z.turns.has('zkraceni')); t.z.info(asst('m2', 'u-auto')); assert.ok(t.z.turns.has('u-auto'), 'pokračování má vlastní snímek'); t.z.part(first('m2')); await t.z.turns.get('u-auto').ready; await wait(5); assert.deepStrictEqual([t.saved.at(-1).type, t.saved.at(-1).messageID, t.saved.at(-1).snapshot], ['step-start', 'm2', 'h3']);
  await t.z.idle('s'); assert.ok(!t.off());
}
fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); console.log('guard-snapshots OK');
