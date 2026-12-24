// Snímky složky (OpenCode `snapshot`): před každým krokem agenta a po něm projde git celý projekt. U domovské složky,
// složky plné cizích repozitářů a velkých projektů to trvá déle než práce modelu → vypnout.
// Používá src/opencode.js (celá konfigurace podle složky při startu) i index.mjs (každá otevřená složka zvlášť).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
// Měření 24. 12. 2026 (Windows, stejné příkazy gitu jako OpenCode): první snímek ~6 ms na soubor (2 000 souborů 11 s,
// 8 000 souborů 47 s), další ~1,1 s. Nad tuto mez by první krok agenta stál déle než tři čtvrtě minuty.
// Cena: bez snímků v takové složce nejde vzít změny agenta zpět tlačítkem v OpenCode (git projektu zůstává).
const MAX_FILES = 8000;

// Je domovská složka (nebo něco nad ní) git repozitář? Pak je pro OpenCode „projektem“ celý domov
// a před i po každém kroku agenta dělá snímek (git add + write-tree) přes AppData, Stažené, Videa…
// Živý záznam 8. 11. 13:20: ~4 s na snímek, 12–13 s mrtvého času na krok při 7–25 s práce modelu.
function homeInGit(home = os.homedir()) {
  for (let d = path.resolve(home); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return null;
  }
}
// Složka projektu (např. Documents\claude code), která je sama git repo a obsahuje vnořené .git repozitáře:
// OpenCode pak při KAŽDÉM kroku volá `git add` přes všechny vnořené repozitáře a selhává s exitCode=128
// (22. 12. 2026: 703× selhání = 3,17 hod. mrtvého času, ~30,7 s na snímek × 2–3 za krok).
function hasEmbeddedGitRepos(dir, maxDepth = 2) {
  if (!dir) return false;
  let root;
  try { root = path.resolve(dir); if (!fs.existsSync(path.join(root, '.git'))) return false; } catch { return false; }
  const walk = (cur, depth) => {
    if (depth > maxDepth) return false;
    let entries;
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { return false; }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'target' || ent.name === 'dist') continue;
      const sub = path.join(cur, ent.name);
      try { if (fs.existsSync(path.join(sub, '.git'))) return true; } catch {}
      if (depth < maxDepth && walk(sub, depth + 1)) return true;
    }
    return false;
  };
  return walk(root, 1);
}
// Velký git projekt bez vnořených repozitářů: snímek prochází všechny soubory (měření u MAX_FILES výše).
const SKIP = new Set(['.git', 'node_modules', 'target', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', '.gradle', '.cache']);
function hasManyFiles(dir, max = MAX_FILES, ms = 700) {
  let root;
  try { root = path.resolve(dir); } catch { return false; }
  let inGit = false;
  for (let d = root; ; d = path.dirname(d)) { if (fs.existsSync(path.join(d, '.git'))) { inGit = true; break; } if (path.dirname(d) === d) break; }
  if (!inGit) return false; // bez gitu OpenCode snímky nedělá
  const todo = [root], end = Date.now() + ms; let n = 0;
  while (todo.length) {
    let entries; try { entries = fs.readdirSync(todo.pop(), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) { if (e.isDirectory()) { if (!SKIP.has(e.name)) todo.push(path.join(e.parentPath || e.path, e.name)); } else if (++n > max) return true; }
    if (Date.now() > end) return true; // ani projít se nestihne
  }
  return false;
}
function dirNeedsNoSnapshot(dir, home = os.homedir()) {
  return !!(homeInGit(home) || hasEmbeddedGitRepos(dir) || (dir && hasManyFiles(dir)));
}

module.exports = { homeInGit, hasEmbeddedGitRepos, hasManyFiles, dirNeedsNoSnapshot };
