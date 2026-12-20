#!/usr/bin/env node
'use strict';
// Ověřené modely z měření (src/evidence.js): sloučí výsledky benchmarků do src/model-evidence.json.
//   node tools/model-evidence.js ingest [složka…]   – výchozí: všechny docs/research/**/results + seeds
//   node tools/model-evidence.js show               – které modely jsou teď ověřené a v jakém pořadí
const fs = require('fs');
const path = require('path');
const E = require('../src/evidence');

const repo = path.join(__dirname, '..');
const FILE = path.join(repo, 'src', 'model-evidence.json');
const SEEDS = path.join(repo, 'docs', 'research', 'model-evidence-seeds.json');

function resultDirs() {
  const base = path.join(repo, 'docs', 'research');
  const out = [];
  const walk = (d, depth) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      if (!f.isDirectory()) continue;
      const p = path.join(d, f.name);
      if (f.name === 'results' || path.basename(d) === 'model-evidence-runs') out.push(p); else if (depth < 3) walk(p, depth + 1);
    }
  };
  walk(base, 0);
  return out;
}

function artifactSource(repo, absolute, pathImpl = path) {
  const rel = pathImpl.relative(repo, absolute);
  const parts = rel.split(pathImpl.sep);
  if (pathImpl.isAbsolute(rel) || parts.length < 3 || parts[0] !== 'docs' || parts[1] !== 'research'
      || !parts.at(-1).endsWith('.json')) return rel;
  return parts.join('/');
}

function ingest(dirs) {
  const old = E.load(FILE);
  const records = [];
  // klíče z hotového souboru procházejí stejnou normalizací jako nové (ALIASES), jinak by se duplicity v souboru
  // při dalším ingestu zachovaly (IT 38: ernie-5-5-flash-preview zůstal vedle ernie-5.5-flash-preview)
  // IT 56: migrace starých záznamů — úspěch nad strop SLOW_S se ukládá jako neúspěch (ok:false, slow:true),
  // ať počet ok:true v souboru sedí s tím, co počítá proven() (dřív v souboru byly 2 takové záznamy)
  for (const [key, runs] of Object.entries(old)) for (const r of runs) {
    const slow = r.ok && r.wallS != null && r.wallS > E.SLOW_S;
    records.push({ key: E.modelKey(key), ...r, ...(slow ? { ok: false, slow: true } : {}) });
  }
  try { records.push(...JSON.parse(fs.readFileSync(SEEDS, 'utf8')).records); } catch {}
  let files = 0;
  for (const d of dirs) {
    for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.json'))) {
      let r; try { r = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch { continue; }
      const rel = artifactSource(repo, path.join(d, f));
      const got = E.recordsFrom(r, rel);
      if (got.length) files++;
      records.push(...got);
    }
  }
  const models = E.summarize(records);
  fs.writeFileSync(FILE, JSON.stringify({ updated: new Date().toISOString(), maxAgeDays: E.MAX_AGE_DAYS, minRate: E.MIN_RATE, models }, null, 1) + '\n');
  publish(models);
  console.log(`model-evidence: ${files} souborů s výsledky, ${Object.keys(models).length} modelů → ${path.relative(repo, FILE)}`);
}

function publish(models = E.load(FILE)) {
  const target = path.join(repo, 'site', 'quality.json');
  fs.writeFileSync(target, JSON.stringify(E.qualityReport(models), null, 2) + '\n');
}

function show() {
  const p = E.proven(E.load(FILE), Date.now(), E.QUALITY);
  const rows = Object.values(p);
  if (!rows.length) return console.log('Žádný ověřený model (měření starší než ' + E.MAX_AGE_DAYS + ' dní vypršela).');
  for (const r of rows) console.log(`${String(r.rank + 1).padStart(2)}. ${r.key.padEnd(34)} úlohy ${r.fixtures}, úspěch ${r.ok}/${r.runs}, medián ${r.medianS ?? '?'} s, naposledy ${r.lastOk.slice(0, 10)}`);
}

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'ingest') ingest(args.length ? args.map((a) => path.resolve(a)) : resultDirs());
  else if (cmd === 'show') show();
  else if (cmd === 'publish') publish();
  else { console.error('použití: node tools/model-evidence.js ingest [složka…] | show'); process.exit(2); }
}

module.exports = { artifactSource };
