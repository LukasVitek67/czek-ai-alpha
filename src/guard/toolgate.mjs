// Které nástroje model v chatu dostane. Definice všech nástrojů jdou s KAŽDÝM krokem: log 23. 12. 2026 = 52 nástrojů,
// 65 367 znaků (~16 000 tokenů, víc než celá historie příkazů) a z toho 25 nástrojů Frameru, i když uživatel psal
// prohlížeč v Rustu. OpenCode nástroj vynechá, když ho má zpráva uživatele v `tools` na false (hook chat.message).
// Skupiny se přidávají a chat si je pamatuje i po restartu (soubor stavu). Frameru, web AI a hrám se zase vezmou, když přijde
// nové zadání, které je nezmiňuje, a od minula je model ani jednou nepoužil.
// Po zkrácení historie založí OpenCode pokračovací zprávu sám, bez hooku chat.message a bez seznamu nástrojů: 26. 12. 2026 šlo
// proto 115 ze 175 kroků zase se všemi 53 nástroji (+28 000 znaků na krok). keep() seznam vrátí těsně před každým krokem.
// CZEK_TOOLGATE=0 vypne.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FRAMER = ['create_project', 'create_upload_url', 'exec', 'export_analytics', 'find_open_editors', 'follow_agent', 'get_editor_url', 'get_export_status', 'get_guest_claim_token', 'list_projects', 'list_workspaces', 'login', 'mention_projects', 'open_analytics', 'open_canvas', 'open_cms', 'open_localization', 'open_preview', 'open_project', 'open_settings', 'read_docs', 'read_only_exec', 'show_projects', 'submit_feedback', 'view_image'].map((n) => 'framer_' + n);
export const GROUPS = {
  framer: { tools: [...FRAMER, 'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource'], re: /\bframer|\bmcp\b/ },
  agents: { tools: ['claude_code', 'codex', 'antigravity', 'acp'], re: /(?!)/ }, // kroky připojených programů (agents.mjs); jinému modelu nikdy
  webai: { tools: ['web_ai'], re: /web.?ai|chat ?gpt|\bkimi\b|zeptej se (?:ai|jine|jineho)|ask (?:another|chatgpt)/ },
  game: { tools: ['game_start'], re: /\bhr[uayoe]\b|\bhr(?:ou|ach)\b|\bhrick|\bgames?\b|bludist|tetris|plosinovk|pexes|strileck|platformer/ },
  js: { tools: ['browser_js'], re: /prohlizec|browser|konzol|console|devtools|breakpoint/, with: 'web' }, // ladění stránky v prohlížeči agenta (samotný browser má každý chat)
  web: { tools: ['design', 'site_start', 'photos', 'clone_site', 'css_inspect', 'css_find', 'css_conditions'], re: /\bweb|strank|\bhtml|\bcss\b|\bsite\b|landing|page\b|portfoli|e-?shop|\bui\b|\bux\b|vzhled|design|hezc|hezk|krasn|\bbarv|\bfont|layout|rozlozen|tailwind|\breact|svelte|\bvue\b|\bnext\.?js|frontend|figcraft|figma|platn|canvas|mockup|wireframe|obrazov|okn[aoue]|tlacit|animac|\bfot(?:k|o)|obrazk|\blogo|plakat|banner|klon|naklonuj|https?:\/\// },
};
// obory, kde se bez zmínky o vzhledu web nedělá; u ostatních (i nejasných) zůstává skupina web zapnutá
const NO_WEB = new Set(['bugfix', 'reverse', 'cad', 'organic', 'writing', 'refactor', 'backend']);
// Nejasné zadání („udělej issue 42“): rozhodne složka. Projekt bez jediné stránky, stylu nebo komponenty nástroje na weby
// nepotřebuje (24. 12. 2026: 8 nástrojů, 13 000 znaků v každém kroku navíc u příkazového programu v Node). Nová nebo skoro
// prázdná složka je nechá – web v ní teprve může vzniknout. Nestihne-li se projít, bere se, že web obsahovat může.
const WEB_FILE = /\.(?:html?|css|s[ac]ss|less|jsx|tsx|vue|svelte|astro|figcraft)$/i, SKIP_DIR = /^(?:\.git|node_modules|target|dist|build|out|vendor|\.venv|venv|__pycache__)$/;
export function webFolder(dir, ms = 120) {
  const todo = [dir], end = Date.now() + ms; let files = 0;
  while (todo.length) {
    let list; try { list = fs.readdirSync(todo.shift(), { withFileTypes: true }); } catch { continue; }
    for (const e of list) { if (e.isDirectory()) { if (!SKIP_DIR.test(e.name)) todo.push(path.join(e.parentPath || e.path, e.name)); } else { files++; if (WEB_FILE.test(e.name)) return true; } }
    if (Date.now() > end) return true;
  }
  return files < 4;
}
const EXPIRES = new Set(['framer', 'webai', 'game']);
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Skupiny pro zprávu. have = co už chat má (null = nový nebo neznámý chat), kind = druh úkolu z taskKind, dir = složka projektu. */
export function groupsFor(text, { have = null, kind = null, presetId = null, fresh = true, dir = null } = {}) {
  const on = new Set(have || []), t = plain(text);
  for (const [g, d] of Object.entries(GROUPS)) if (d.re.test(t)) on.add(g);
  if (kind === 'game' || presetId === 'game-3d') on.add('game');
  if (['web-design', 'ui-design', 'web-app'].includes(presetId)) on.add('web');
  if (!have && !on.has('web') && !(fresh && NO_WEB.has(kind)) && (kind || !dir || webFolder(dir))) on.add('web');
  return on;
}
/** { nástroj: false } pro všechno, co chat nepotřebuje; s dřívějším nastavením zprávy se nebije. */
export function toolsOff(on, prev) {
  const out = { ...(prev || {}) }; if (process.env.CZEK_WEB_URL && process.env.CZEK_WEB !== '0' && out.websearch !== true) out.websearch = false; // u modelů OpenCode by byly dva nástroje na totéž (web.mjs)
  for (const [g, d] of Object.entries(GROUPS)) if (!on.has(g) && !on.has(d.with)) for (const n of d.tools) if (out[n] !== true) out[n] = false;
  return out;
}

/** Pokyny k tomu, co chat nemá: návod MCP serveru Framer a odstavec o nástrojích na CSS (zbytek promptu beze změny). */
export function dropUnused(text, groups) {
  if (!groups || typeof text !== 'string') return text;
  if (!groups.includes('framer')) text = text.replace(/\n? *<server name="framer">[\s\S]*?<\/server>/, '').replace(/<mcp_instructions>\s*<\/mcp_instructions>\n?/, '');
  if (!groups.includes('web')) text = text.replace(/\n\nFor CSS or responsive work, use css_inspect[^\n]*/, '');
  return text;
}

/**
 * Osobní pravidla pro Claude Code (~/.claude/CLAUDE.md) přibaluje OpenCode do každého kroku. Uživatel je může pro czek-ai vypnout
 * (Nastavení → Agent); pravidla projektu (CLAUDE.md, AGENTS.md ve složce) platí vždy.
 */
export function dropClaudeRules(text, home = os.homedir()) {
  const head = 'Instructions from: ' + path.join(home, '.claude', 'CLAUDE.md') + '\n', i = typeof text === 'string' ? text.indexOf(head) : -1;
  if (i < 0) return text;
  const next = text.indexOf('\nInstructions from: ', i + head.length);
  return next < 0 ? text : text.slice(0, i) + text.slice(next + 1); // za nimi jdou vždy naše pokyny; bez nich raději nic nemazat
}

/** Stav v souboru: id relace → skupiny (posledních 300 chatů). */
export function toolGate(file) {
  let map = null;
  const load = () => { if (map) return map; try { map = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))); } catch { map = new Map(); } return map; };
  const used = new Map(); // relace → nástroje použité od posledního nového zadání
  return {
    /** Model nástroj použil (hook tool.execute.before). */
    used(sessionID, tool) { if (!used.has(sessionID)) { if (used.size > 300) used.delete(used.keys().next().value); used.set(sessionID, new Set()); } used.get(sessionID).add(tool); },
    /** Skupiny chatu, nebo null, když ho neznáme. */
    groups(sessionID) { return process.env.CZEK_TOOLGATE === '0' ? null : load().get(sessionID) || null; },
    /** Před krokem (hook chat.params): zprávě bez seznamu nástrojů ho vrátí. true = doplněno. */
    keep(sessionID, message) {
      const have = sessionID && message ? this.groups(sessionID) : null;
      if (!have || message.tools?.framer_exec !== undefined || message.tools?.web_ai !== undefined || message.tools?.game_start !== undefined) return false;
      message.tools = toolsOff(new Set(have), message.tools);
      return true;
    },
    apply(sessionID, message, text, info = {}) {
      if (process.env.CZEK_TOOLGATE === '0' || !message || !sessionID) return null;
      const m = load(), was = m.get(sessionID) || null, did = used.get(sessionID);
      const had = was && info.fresh ? was.filter((g) => !EXPIRES.has(g) || GROUPS[g].tools.some((t) => did?.has(t))) : was;
      if (info.fresh) used.delete(sessionID);
      const on = groupsFor(text, { ...info, have: had });
      message.tools = toolsOff(on, message.tools);
      const list = [...on].sort();
      if (!was || was.join() !== list.join()) {
        m.delete(sessionID); m.set(sessionID, list);
        while (m.size > 300) m.delete(m.keys().next().value);
        try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(Object.fromEntries(m))); } catch {}
        return list;
      }
      return null;
    },
  };
}
