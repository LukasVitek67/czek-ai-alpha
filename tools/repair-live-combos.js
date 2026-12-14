'use strict';
// Plan first. --apply reconciles only czek-ai-owned combos, with a pre-write rollback file.
const fs = require('node:fs');
const path = require('node:path');
const { canonicalModel } = require('../src/tiers');
const root = 'http://127.0.0.1:20129';
const refOf = (entry) => typeof entry === 'string' ? entry : entry?.model;
const refsOf = (combo) => combo.models.map(refOf).filter(Boolean);
const managed = (combo) => combo.description === 'zdarma-tier' || combo.description === 'zdarma-united';
const familyOf = (ref) => canonicalModel({ id: ref.slice(ref.indexOf('/') + 1) }).slug;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function api(url, body) {
  const res = await fetch(root + url, {
    ...(body ? { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

function plan(combos, data, results) {
  const listed = new Set(data.map((m) => m.id));
  const prefixes = new Set(data.filter((m) => m.owned_by !== 'combo' && m.id.includes('/')).map((m) => m.id.split('/')[0]));
  const ready = (ref) => results.get(ref)?.result === 'ready';
  const gone = (ref) => {
    if (ready(ref)) return false;
    return results.get(ref)?.result === 'gone' ||
      (!listed.has(ref) && prefixes.has(ref.split('/')[0]) && results.get(ref)?.result === 'upstream-error');
  };
  const working = [...results.keys()].filter(ready);
  const ordered = (refs) => [...refs.filter(ready), ...refs.filter((ref) => !ready(ref))];
  const changes = [];
  for (const item of combos.filter(managed)) {
    const old = refsOf(item);
    if (!old.length) continue;
    const united = item.description === 'zdarma-united';
    const valid = old.filter((ref) => !gone(ref));
    const alternates = united
      ? working.filter((ref) => familyOf(ref) === item.name && !valid.includes(ref))
      : [];
    let models = ordered([...valid, ...alternates]);
    // Managed tiers can fall back across families. Do not send an explicit model to a different family.
    if (!united && !models.some(ready)) {
      const capable = working.filter((ref) => data.find((x) => x.id === ref)?.capabilities?.tool_calling === true);
      models = [...new Set([...capable.slice(0, 3), ...models])];
    }
    const isHidden = models.length === 0 && united ? true : Boolean(item.isHidden);
    if (!models.length) models = old;
    const strategy = united && !ready(old[0]) && ready(models[0]) ? 'priority' : item.strategy;
    if (!same(old, models) || strategy !== item.strategy || isHidden !== Boolean(item.isHidden)) {
      changes.push({ item, models, strategy, isHidden, removed: old.filter(gone), added: models.filter((ref) => !old.includes(ref)) });
    }
  }
  return changes;
}

function bodyOf(item, modelIds, strategy, isHidden) {
  const { name, description, displayName, context_length, config } = item;
  return { name, description, displayName, context_length, config, models: modelIds, strategy, isHidden };
}

module.exports = { plan };
if (require.main === module) (async () => {
  const audit = process.argv[2];
  if (!audit) throw new Error('Usage: node tools/repair-live-combos.js <audit.jsonl> [--apply]');
  const rows = fs.readFileSync(audit, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  if (rows.at(-1)?.completed !== true) throw new Error('Audit still incomplete');
  const age = Date.now() - Date.parse(rows[0]?.at);
  if (!Number.isFinite(age) || age < 0 || age > 15 * 60 * 1000) throw new Error('Run a fresh route audit');
  const results = new Map(rows.filter((r) => r.ref).map((r) => [r.ref, r]));
  const [{ combos }, { data }] = await Promise.all([api('/api/combos'), api('/v1/models')]);
  const changes = plan(combos, data, results);
  console.log(JSON.stringify({ plan: changes.length, tiers: changes.filter((c) => c.item.description === 'zdarma-tier').length,
    removedRoutes: new Set(changes.flatMap((c) => c.removed)).size, replacements: new Set(changes.flatMap((c) => c.added)).size,
    hidden: changes.filter((c) => c.isHidden && !c.item.isHidden).length }));
  if (!process.argv.includes('--apply')) return;
  const backup = path.join(path.dirname(audit), path.basename(audit, '.jsonl') + '-backup.json');
  fs.writeFileSync(backup, JSON.stringify(changes.map(({ item }) => ({
    id: item.id, body: bodyOf(item, refsOf(item), item.strategy, Boolean(item.isHidden)),
  }))), { flag: 'wx' });
  const errors = [];
  for (const { item, models, strategy, isHidden } of changes) {
    try { await api('/api/combos/' + encodeURIComponent(item.id), bodyOf(item, models, strategy, isHidden)); }
    catch (e) { errors.push({ name: item.name, error: e.message }); }
  }
  const latest = (await api('/api/combos')).combos;
  const verified = changes.filter((c) => {
    const v = latest.find((row) => row.id === c.item.id);
    return v && same(refsOf(v), c.models) && v.strategy === c.strategy && Boolean(v.isHidden) === c.isHidden;
  }).length;
  console.log(JSON.stringify({ applied: changes.length - errors.length, verified, errors, backup }));
  if (errors.length || verified !== changes.length) process.exitCode = 1;
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
