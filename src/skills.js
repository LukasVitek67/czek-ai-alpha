'use strict';
// Skills přibalené ke Zdarmě (složka skills/, v exe resources/skills). Při startu je Zdarma nainstaluje
// do složky skills v konfiguraci OpenCode, takže jsou trvale k dispozici. Spravované kopie mají značku
// .zdarma-skill.json; cizích složek se Zdarma nedotkne. Skill, který už je v ~/.claude/skills (OpenCode
// tu složku čte taky), se neinstaluje podruhé, aby nebyl dvakrát.
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARK = '.zdarma-skill.json';
const CLAUDE_SKILLS = () => process.env.ZDARMA_CLAUDE_SKILLS || path.join(os.homedir(), '.claude', 'skills');
const hasSkill = (dir, name) => fs.existsSync(path.join(dir, name, 'SKILL.md'));
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function bundled(bundleDir) {
  try {
    return fs.readdirSync(bundleDir, { withFileTypes: true }).filter((e) => e.isDirectory() && hasSkill(bundleDir, e.name)).map((e) => e.name).sort();
  } catch { return []; }
}

function catalog(bundleDir) {
  return readJson(path.join(bundleDir, 'catalog.json')) || { groups: [], skills: [], sources: {} };
}

// Skills psané pro Claude Code odkazují na své skripty přes ${CLAUDE_PLUGIN_ROOT}/.claude/skills/<jméno>;
// v OpenCode taková proměnná není, proto se nahradí skutečnou cestou instalace.
function fixPaths(dst, name) {
  const real = dst.replace(/\\/g, '/');
  // + ${CLAUDE_SKILL_DIR} (složka skillu v Claude Code, např. antislop-human/contrast-check.py)
  const re = new RegExp(`\\$\\{CLAUDE_PLUGIN_ROOT\\}/\\.claude/skills/${name.replace(/[-.]/g, '\\$&')}|\\$\\{CLAUDE_SKILL_DIR\\}`, 'g');
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.md$/i.test(e.name)) {
        const t = fs.readFileSync(p, 'utf8');
        if (re.test(t)) fs.writeFileSync(p, t.replace(re, real));
        re.lastIndex = 0;
      }
    }
  };
  walk(dst);
}

// Popis skillu jde do systémového promptu OpenCode u KAŽDÉHO požadavku. 8. 11.: 48 skills = 27,7k znaků
// (75 % promptu, ~7k tokenů), přibalené skills z toho 17,9k. Free modely se v dlouhém promptu ztrácí, proto
// se v instalované kopii popis zkrátí na první věty (do DESC_MAX znaků). Návod v těle SKILL.md zůstává celý.
const DESC_MAX = 220;
function shortDesc(text, max = DESC_MAX) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  let out = '';
  // konec věty = .!? a za mezerou velké písmeno (ne tečka v cestě jako ~/.claude nebo .cjs)
  for (const s of t.split(/(?<=[.!?])\s+(?=[A-Z"'(])/)) {
    if ((out + ' ' + s).trim().length > max) break;
    out += ' ' + s;
  }
  out = out.trim();
  // krátká první věta by ztratila, KDY skill použít → doplnit začátek další věty po celé slovo
  if (out.length < max * 0.6) out = t.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[,;:\s]+$/, '') + '…';
  return out;
}

function shortenDescription(skillMd) {
  const t = fs.readFileSync(skillMd, 'utf8');
  const m = t.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
  if (!m) return false;
  const lines = m[2].split(/\r?\n/);
  const i = lines.findIndex((l) => /^description\s*:/.test(l));
  if (i < 0) return false;
  let val = lines[i].replace(/^description\s*:\s*/, '');
  let end = i + 1;
  if (/^[>|][+-]?\s*$/.test(val) || val === '') { // blok na dalších odsazených řádcích
    const parts = [];
    while (end < lines.length && (/^\s+\S/.test(lines[end]) || lines[end].trim() === '')) parts.push(lines[end++].trim());
    val = parts.join(' ');
  } else if (/^["']/.test(val)) {
    const q = val[0];
    while (!(val.length > 1 && val.trimEnd().endsWith(q)) && end < lines.length) val += ' ' + lines[end++].trim();
    val = q === '"' ? (() => { try { return JSON.parse(val.trim()); } catch { return val.slice(1, -1); } })() : val.trim().slice(1, -1).replace(/''/g, "'");
  }
  const short = shortDesc(val);
  if (short === String(val).replace(/\s+/g, ' ').trim()) return false;
  lines.splice(i, end - i, 'description: ' + JSON.stringify(short));
  fs.writeFileSync(skillMd, t.replace(m[0], m[1] + lines.join('\n') + m[3]));
  return true;
}

// Skills, které si samy zakazují spouštění modelem („disable-model-invocation: true“): Claude Code je nabízí jen na
// ruční /jméno, OpenCode to pole nezná a nabídl by je modelu. Vrací jejich jména ze složek uživatele (i z podsložek).
function manualOnly(dirs = [CLAUDE_SKILLS(), path.join(os.homedir(), '.agents', 'skills')]) {
  const out = new Set();
  const walk = (dir, depth) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 3 && e.name !== 'node_modules') walk(p, depth + 1); continue; }
      if (e.name !== 'SKILL.md') continue;
      let fm = '';
      try { fm = (fs.readFileSync(p, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || ''; } catch {}
      if (/^disable-model-invocation:[ \t]*true[ \t]*\r?$/m.test(fm)) out.add((fm.match(/^name:[ \t]*["']?([^"'\r\n]+)/m)?.[1] || path.basename(dir)).trim());
    }
  };
  for (const d of dirs) walk(d, 0);
  return [...out].sort();
}

// Otisk zdrojové složky (jména, velikosti, časy): dev verze se mění z gitu bez změny čísla verze a dřív by v ní zůstaly staré skills.
function sourceStamp(src) {
  const h = require('crypto').createHash('sha1');
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(dir, e.name), r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p, r); else { const st = fs.statSync(p); h.update(`${r}|${st.size}|${Math.round(st.mtimeMs)}\n`); }
    }
  };
  walk(src, ''); return h.digest('hex').slice(0, 16);
}

// Obsah dovednosti. Nová verze appky má nové časy souborů, ale dovednosti bývají stejné: 2. 1. 2027 je start po aktualizaci kopíroval všechny znovu
// a OpenCode kvůli tomu čekal 4,6 s. FORM zvyš, když se změní, co se s kopií dělá (fixPaths, shortenDescription).
const FORM = 1;
function contentOf(src) {
  const h = require('crypto').createHash('sha1'), files = [];
  const walk = (dir, rel) => { for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = path.join(dir, e.name), r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(p, r); else { files.push(r); h.update(r + '\0').update(fs.readFileSync(p)); } } };
  walk(src, ''); return { hash: `${FORM}:${h.digest('hex').slice(0, 20)}`, files };
}

/**
 * @param {{bundleDir: string, targetDir: string, version: string, extra?: Array<{name: string, dir: string, version: string}>}} o
 *   extra = skills mimo balík (stažené na pozadí, src/remoteSkills.js) se svou verzí
 * @returns {Array<{name: string, status: 'installed'|'updated'|'ok'|'claude'|'user'|'error', path: string, error?: string}>}
 */
function sync({ bundleDir, targetDir, version: appVersion, extra = [] }) {
  const list = [...bundled(bundleDir).map((name) => ({ name, src: path.join(bundleDir, name), version: appVersion })),
    ...extra.filter((x) => x && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x.name) && hasSkill(path.dirname(x.dir), path.basename(x.dir))).map((x) => ({ name: x.name, src: x.dir, version: x.version }))];
  const names = list.map((x) => x.name);
  const out = [];
  fs.mkdirSync(targetDir, { recursive: true });
  for (const { name, src, version } of list) {
    const dst = path.join(targetDir, name);
    const mark = readJson(path.join(dst, MARK));
    try {
      if (hasSkill(CLAUDE_SKILLS(), name)) {
        if (mark) fs.rmSync(dst, { recursive: true, force: true }); // náš duplikát pryč
        out.push({ name, status: 'claude', path: path.join(CLAUDE_SKILLS(), name) });
        continue;
      }
      if (fs.existsSync(dst) && !mark) { out.push({ name, status: 'user', path: dst }); continue; }
      const stamp = sourceStamp(src);
      if (mark && mark.version === version && mark.stamp === stamp && hasSkill(targetDir, name)) { out.push({ name, status: 'ok', path: dst }); continue; }
      const existed = !!mark, content = contentOf(src);
      if (mark && mark.content === content.hash && content.files.every((f) => fs.existsSync(path.join(dst, f)))) { fs.writeFileSync(path.join(dst, MARK), JSON.stringify({ ...mark, version, stamp })); out.push({ name, status: 'ok', path: dst }); continue; }
      fs.rmSync(dst, { recursive: true, force: true });
      fs.cpSync(src, dst, { recursive: true });
      fixPaths(dst, name);
      try { shortenDescription(path.join(dst, 'SKILL.md')); } catch {}
      fs.writeFileSync(path.join(dst, MARK), JSON.stringify({ source: 'zdarma', version, stamp, content: content.hash, at: new Date().toISOString() }));
      out.push({ name, status: existed ? 'updated' : 'installed', path: dst });
    } catch (e) {
      out.push({ name, status: 'error', path: dst, error: e.message });
    }
  }
  // spravované kopie, které už Zdarma nepřibaluje, odstranit
  try {
    for (const e of fs.readdirSync(targetDir, { withFileTypes: true })) {
      if (e.isDirectory() && !names.includes(e.name) && fs.existsSync(path.join(targetDir, e.name, MARK))) {
        fs.rmSync(path.join(targetDir, e.name), { recursive: true, force: true });
      }
    }
  } catch {}
  return out;
}

module.exports = { sync, catalog, bundled, manualOnly, MARK, CLAUDE_SKILLS, shortDesc, shortenDescription, DESC_MAX };
