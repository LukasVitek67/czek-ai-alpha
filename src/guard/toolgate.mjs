// Které nástroje model v chatu dostane. Definice všech nástrojů jdou s KAŽDÝM krokem: log 23. 12. 2026 = 52 nástrojů,
// 65 367 znaků (~16 000 tokenů, víc než celá historie příkazů) a z toho 25 nástrojů Frameru, i když uživatel psal
// prohlížeč v Rustu. OpenCode nástroj vynechá, když ho má zpráva uživatele v `tools` na false (hook chat.message).
// Skupiny se jen přidávají: co chat jednou potřeboval, má až do konce (i po restartu, soubor stavu).
// CZEK_TOOLGATE=0 vypne.
import fs from 'node:fs';
import path from 'node:path';

const FRAMER = ['create_project', 'create_upload_url', 'exec', 'export_analytics', 'find_open_editors', 'follow_agent', 'get_editor_url', 'get_export_status', 'get_guest_claim_token', 'list_projects', 'list_workspaces', 'login', 'mention_projects', 'open_analytics', 'open_canvas', 'open_cms', 'open_localization', 'open_preview', 'open_project', 'open_settings', 'read_docs', 'read_only_exec', 'show_projects', 'submit_feedback', 'view_image'].map((n) => 'framer_' + n);
export const GROUPS = {
  framer: { tools: [...FRAMER, 'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource'], re: /\bframer|\bmcp\b/ },
  webai: { tools: ['web_ai'], re: /web.?ai|chat ?gpt|\bkimi\b|zeptej se (?:ai|jine|jineho)|ask (?:another|chatgpt)/ },
  game: { tools: ['game_start'], re: /\bhr[uayoe]\b|\bhr(?:ou|ach)\b|\bhrick|\bgames?\b|bludist|tetris|plosinovk|pexes|strileck|platformer/ },
  web: { tools: ['design', 'site_start', 'photos', 'clone_site', 'css_inspect', 'css_find', 'css_conditions'], re: /\bweb|strank|\bhtml|\bcss\b|\bsite\b|landing|page\b|portfoli|e-?shop|\bui\b|\bux\b|vzhled|design|hezc|hezk|krasn|\bbarv|\bfont|layout|rozlozen|tailwind|\breact|svelte|\bvue\b|\bnext\.?js|frontend|figcraft|figma|platn|canvas|mockup|wireframe|obrazov|okn[aoue]|tlacit|animac|\bfot(?:k|o)|obrazk|\blogo|plakat|banner|klon|naklonuj|https?:\/\// },
};
// obory, kde se bez zmínky o vzhledu web nedělá; u ostatních (i nejasných) zůstává skupina web zapnutá
const NO_WEB = new Set(['bugfix', 'reverse', 'cad', 'organic', 'writing', 'refactor', 'backend']);
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Skupiny pro zprávu. have = co už chat má (null = nový nebo neznámý chat), kind = druh úkolu z taskKind. */
export function groupsFor(text, { have = null, kind = null, presetId = null, fresh = true } = {}) {
  const on = new Set(have || []), t = plain(text);
  for (const [g, d] of Object.entries(GROUPS)) if (d.re.test(t)) on.add(g);
  if (kind === 'game' || presetId === 'game-3d') on.add('game');
  if (['web-design', 'ui-design', 'web-app'].includes(presetId)) on.add('web');
  if (!have && !(fresh && NO_WEB.has(kind))) on.add('web');
  return on;
}
/** { nástroj: false } pro všechno, co chat nepotřebuje; s dřívějším nastavením zprávy se nebije. */
export function toolsOff(on, prev) {
  const out = { ...(prev || {}) };
  for (const [g, d] of Object.entries(GROUPS)) if (!on.has(g)) for (const n of d.tools) if (out[n] !== true) out[n] = false;
  return out;
}

/** Stav v souboru: id relace → skupiny (posledních 300 chatů). */
export function toolGate(file) {
  let map = null;
  const load = () => { if (map) return map; try { map = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))); } catch { map = new Map(); } return map; };
  return {
    apply(sessionID, message, text, info = {}) {
      if (process.env.CZEK_TOOLGATE === '0' || !message || !sessionID) return null;
      const m = load(), had = m.get(sessionID) || null, on = groupsFor(text, { ...info, have: had });
      message.tools = toolsOff(on, message.tools);
      const list = [...on].sort();
      if (!had || had.length !== list.length) {
        m.delete(sessionID); m.set(sessionID, list);
        while (m.size > 300) m.delete(m.keys().next().value);
        try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(Object.fromEntries(m))); } catch {}
        return list;
      }
      return null;
    },
  };
}
