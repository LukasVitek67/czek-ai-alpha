// Presety chatu (uživatel 26. 11.): v nové relaci si uživatel vybere preset (např. „Web design“) = primárního agenta
// OpenCode. Guard si podle agenta zprávy uživatele (hook chat.message) pamatuje preset relace a do systémového
// promptu (experimental.chat.system.transform) přidá povinné skills a plán postupu presetu. Základní prompt OpenCode
// zůstává (vlastní „prompt“ u agenta by ho nahradil a model by hůř zacházel s nástroji).
// Data zapisuje czek-ai vedle pluginu: presets.json = { agents: { <agent>: { id, name, skills, plan } } }.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function outputRules(agent, extras, file = PRESETS_FILE) {
  try {
    const rules = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'output-rules.json'), 'utf8'));
    const blocks = new Set();
    for (const key of ['*', ...extras, agent]) {
      const text = rules?.[key];
      if (key && typeof text === 'string' && text.trim()) blocks.add(text.trim());
    }
    return blocks.size ? 'User preferences for the final response only. Later rules take priority on conflicts. Keep tool calls unchanged.\n\n' + [...blocks].join('\n\n') : '';
  } catch { return ''; }
}

export const PRESETS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'presets.json');

/**
 * Skills presetu: ukazatele (jméno, k čemu je, cesta), návod si model otevře, až když ho potřebuje. Od 0.15.83 šly do
 * KAŽDÉHO kroku celé návody všech skills (Web design 105 kB, celý prompt 144 kB) – měření v docs/research/2026-12-19-kvalita.
 * full = dřívější chování (A/B).
 */
export function presetSkillsBlock(names, file = PRESETS_FILE, userSkills = process.env.ZDARMA_CLAUDE_SKILLS || path.join(os.homedir(), '.claude', 'skills'), full = false) {
  const roots = [path.resolve(path.dirname(file), '..', '..', 'skills'), userSkills, path.join(os.homedir(), '.agents', 'skills')];
  const loaded = [];
  const missing = [];
  for (const name of names) {
    let found = false;
    for (const root of roots) {
      const directory = path.resolve(root, name);
      try {
        const doc = fs.readFileSync(path.join(directory, 'SKILL.md'), 'utf8');
        const body = doc.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').trim();
        if (!body) continue;
        const about = (/^description:\s*(?:[>|][-+]?\s*\r?\n\s+)?(.+)$/m.exec(doc.slice(0, 4000))?.[1] || '').replace(/^["']|["']$/g, '').split(/(?<=[.!?])\s|\s[-–]\s(?=Use\b)/)[0].slice(0, 140);
        loaded.push(full ? `## Preset skill: ${name}\nBase directory: ${directory}\n\n${body}` : `- \`${name}\`: ${about} (${directory})`);
        found = true;
        break;
      } catch {}
    }
    if (!found) missing.push(name);
  }
  return [
    loaded.length && !full ? `Guides available for this preset. Open one with the skill tool only when it would change what you do next; one or two are usually enough. Nothing blocks you from working without them.\n${loaded.join('\n')}` : '',
    loaded.length && full ? 'The complete instructions for the installed preset skills follow. Read and apply every one. Use the skill tool only if you need to open a skill separately.' : '',
    ...(full ? loaded : []),
    missing.length ? `Preset skills unavailable in the installed library: ${missing.join(', ')}. Continue with the instructions available and mention any missing skill that affects the result.` : '',
  ].filter(Boolean).join('\n\n');
}

/** Presety podle jména agenta; poškozený nebo chybějící soubor = žádné presety. */
export function loadPresets(file = PRESETS_FILE) {
  let j;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
  const out = {};
  for (const [agent, p] of Object.entries(j?.agents || {})) {
    if (!p || typeof p.plan !== 'string' || !p.plan.trim()) continue;
    out[agent] = {
      id: String(p.id || agent),
      name: String(p.name || agent),
      skills: Array.isArray(p.skills) ? p.skills.filter((s) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s)) : [],
      core: Array.isArray(p.core) ? p.core.filter((s) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s)) : null,
      plan: p.plan.trim(),
    };
  }
  return out;
}

/** Text, který guard přidá do systémového promptu relace s presetem. */
export function presetBlock(p) {
  const list = (a) => a.map((s) => '`' + s + '`').join(', ');
  const skills = !p.skills.length ? ''
    : `Its guides are listed at the end. `;
  // Plány píše model (tools/presets-generate.js) a občas napíše, že skill něco „spustí / vygeneruje / nahlásí“ – skill je
  // ale jen návod. Jedna věta to srovná pro všechny plány bez ohledu na formulaci.
  return `# czek-ai preset: ${p.name}\nThe user started this chat with the "${p.name}" preset. ${skills}Then work by the playbook below; it takes priority over generic habits, but explicit instructions from the user always win. Skills are instructions you read and then follow yourself: wherever the playbook says a skill runs, scaffolds, reviews or reports something, do that work yourself as the skill describes.\n\n${p.plan}`;
}

/** Je to dotaz na titulek relace (malý model, bez práce na úkolu)? Tam playbook nepatří. */
export const isTitleRequest = (system) => Array.isArray(system) && system.some((s) => typeof s === 'string' && /title generator|generate a (short |brief )?title|thread title/i.test(s));

// Kombinace presetů (uživatel 27. 11.: „chci možnost presety spolu kombinovat“): k primárnímu presetu (agent relace)
// si uživatel ve výběru přidá další. czek-ai zapisuje preset-extras.json = { sessions: { <id>: [agent…] },
// pending: { extras: [agent…], at } } – pending = výběr v rozepsaném chatu, převezme ho první zpráva relace.
export const EXTRAS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'preset-extras.json');
const AGENT_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const cleanList = (a) => (Array.isArray(a) ? [...new Set(a.filter((x) => typeof x === 'string' && AGENT_RE.test(x)))].slice(0, 4) : []);
let extrasCache = { file: '', mtime: -1, data: null };
/** Stav kombinací (přečte znovu jen po změně souboru). Chybí/vadný → null. */
export function loadExtras(file = EXTRAS_FILE) {
  let st;
  try { st = fs.statSync(file); } catch { extrasCache = { file, mtime: -1, data: null }; return null; }
  if (extrasCache.file === file && extrasCache.mtime === st.mtimeMs) return extrasCache.data;
  let data = null;
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j && typeof j === 'object') {
      data = { sessions: {}, pending: null };
      for (const [k, v] of Object.entries(j.sessions || {})) data.sessions[k] = cleanList(v);
      if (j.pending && Number(j.pending.at)) data.pending = { extras: cleanList(j.pending.extras), at: Number(j.pending.at) };
    }
  } catch {}
  extrasCache = { file, mtime: st.mtimeMs, data };
  return data;
}

/** Přidané presety relace: výslovný stav relace > převzatý pending > nic. */
export function extrasOf(state, sessionID, adopted) {
  if (state?.sessions && Object.prototype.hasOwnProperty.call(state.sessions, sessionID)) return state.sessions[sessionID];
  return adopted?.get(sessionID) || [];
}

/** Blok pro jeden přidaný preset (za blokem primárního presetu). */
export function extraBlock(p, primary) {
  const names = (a) => a.map((s) => '`' + s + '`').join(', ');
  const skills = !p.skills.length ? ''
    : `Its guides are listed at the end. `;
  const lead = primary
    ? `The user combined the "${primary.name}" preset with "${p.name}". Follow both playbooks together; where they conflict, the "${primary.name}" playbook wins.`
    : `The user added the "${p.name}" preset to this chat. Follow its playbook below.`;
  return `# czek-ai combined preset: ${p.name}\n${lead} ${skills}Explicit instructions from the user always win.\n\n${p.plan}`;
}
