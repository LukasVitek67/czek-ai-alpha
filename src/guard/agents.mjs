// Chat vedený oficiálním programem s předplatným (Claude Code, Codex, Antigravity; src/agents). Program má vlastní pokyny, nástroje
// i kontroly, takže pojistky a výzvy pro slabší modely se ho netýkají a jen by mu ubíraly z limitu plánu. Zůstávají snímky složky
// („vrátit zpět“), oprávnění OpenCode a zákaz příkazů, které by smazaly nebo ukončily víc, než mají.
import path from 'node:path';
import { wideDelete, wideDeleteNote } from './widedelete.mjs';
import { wideKill, wideKillNote } from './widekill.mjs';
import { outsidePath } from './outside.mjs';

export const isAgent = (providerID) => /^agent-(?:claude|codex|antigravity|acp)$/.test(providerID || '');
const SMALL = new Set(['title', 'summary', 'compaction']);
const first = (c) => { const w = String(c).trim().split(/\s+/); return w.length > 1 && /^(?:git|npm|npx|pnpm|yarn|bun|node|python|py|pip|cargo|go|dotnet|docker|gh)$/i.test(w[0]) && !w[1].startsWith('-') ? `${w[0]} ${w[1]}` : w[0]; };
/** Krok programu → dotaz na oprávnění ve tvaru OpenCode (stejná pravidla jako u ostatních modelů). */
export function permissionFor(ask, tool, dir) {
  const i = ask.input || {}, file = i.file_path || ask.title;
  // soubor mimo složku projektu: OpenCode se na něj ptá vždy, i když jsou úpravy v projektu povolené
  if (dir && (ask.kind === 'edit' || ask.kind === 'read') && path.isAbsolute(file || '') && /^\.\.(?:[\\/]|$)|^[A-Za-z]:/.test(path.relative(dir, file))) { const g = path.join(path.dirname(file), '*').replaceAll('\\', '/'); return { permission: 'external_directory', patterns: [g], always: [g], metadata: { filepath: file, parentDir: path.dirname(file) } }; }
  const cmd = ask.kind === 'bash' ? i.command || ask.title : '', far = cmd && outsidePath(cmd, dir); if (far) { const d = path.extname(far) ? path.dirname(far) : far, g = path.join(d, '*').replaceAll('\\', '/'); return { permission: 'external_directory', patterns: [g], always: [g], metadata: { filepath: far, parentDir: d, command: cmd } }; }
  if (ask.kind === 'bash') return { permission: 'bash', patterns: [i.command || ask.title], always: [first(i.command || ask.title) + ' *'], metadata: { command: i.command || ask.title } };
  if (ask.kind === 'edit') return { permission: 'edit', patterns: [file || '*'], always: ['*'], metadata: { filepath: file || '', diff: i.diff || '' } };
  if (ask.kind === 'web') return { permission: 'webfetch', patterns: [i.url || i.query || ask.title], always: ['*'], metadata: { url: i.url || i.query || ask.title } };
  if (ask.kind === 'read') return { permission: 'read', patterns: [file || '*'], always: ['*'], metadata: { filepath: file || '' } };
  return { permission: tool, patterns: [ask.title || '*'], always: ['*'], metadata: {} };
}

export function agentTools(plug, { url, key, names, saidOf = () => '', log = () => {}, fetchFn = fetch }) {
  const { tool } = plug, z = tool.schema, out = {};
  const post = async (p, body, signal) => { for (let i = 0; ; i++) {
    let r; try { r = await fetchFn(url + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify(body), signal }); } catch (e) { if (signal?.aborted || i >= 12) throw e; log('agent-again', `spojení s appkou se přerušilo (${e.code || e.message}) → znovu`, { path: p, try: i + 1 }); await new Promise((ok) => setTimeout(ok, 250)); continue; } // program pracuje dál, jen se ptáme na jeho krok
    if (!r.ok) throw new Error('czek-ai: HTTP ' + r.status); return r.json(); } };
  for (const name of names) out[name] = tool({
    description: 'Internal: shows a step that the external program has already started. Never call it yourself.',
    args: { description: z.string(), id: z.array(z.string()) },
    async execute(args, c) {
      const me = { session: c.sessionID, tool: name };
      c.metadata?.({ title: args.description });
      // zastavil uživatel: krok není chyba, ať u něj nesvítí červené „Failed“
      try { return await follow(args, c, me); } catch (e) { if (!c.abort?.aborted) throw e; await post('/stop', me).catch(() => {}); return 'Stopped by the user.'; }
    },
  });
  async function follow(args, c, me) {
    for (;;) {
      const r = await post('/step', { ...me, id: args.id }, c.abort);
      if (r.done) { const output = r.output || (r.ok ? 'OK' : 'failed'); return r.change ? { output, metadata: { filediff: r.change } } : output; }
      if (!r.ask) continue;
      const cmd = r.ask.kind === 'bash' ? r.ask.input?.command || r.ask.title : '';
      const wiped = cmd && wideDelete(cmd, { dir: c.directory, said: saidOf(c.sessionID) }), killed = cmd && !wiped && wideKill(cmd, saidOf(c.sessionID));
      let yes = true, why = '';
      if (wiped || killed) { yes = false; why = wiped ? wideDeleteNote(wiped) : wideKillNote(killed); log('agent-denied', `relace ${c.sessionID}: ${me.tool} neprovedeno: ${cmd.slice(0, 200)}`, { session: c.sessionID, command: cmd }); }
      else try { await c.ask(permissionFor(r.ask, me.tool, c.directory)); } catch (e) { if (c.abort?.aborted) throw e; yes = false; why = 'The user declined this action.' + (/feedback|message/i.test(e?.message || '') ? ' ' + e.message : ''); }
      await post('/answer', { ...me, key: r.ask.key, yes, why }, c.abort);
    }
  }
  return out;
}

/** Háčky czek-guard: chat s programem je obejde, ostatní chaty beze změny. */
export function wrapAgents(hooks, { snaps, directory }) {
  const chats = new Map(); // sessionID → poslední zpráva uživatele
  const sidOf = (e) => { const p = e?.properties || {}; return p.sessionID || p.info?.sessionID || p.part?.sessionID; };
  const pass = (name, mine) => { const was = hooks[name]; return async (input, output) => (mine(input, output) === false ? was?.(input, output) : undefined); };
  const own = (name, sid, work) => { const was = hooks[name]; return async (input, output) => { const id = sid(input, output); return id && chats.has(id) ? work(input, output, id) : was?.(input, output); }; };
  const wrapped = {
    ...hooks,
    'chat.message': async (input, output) => {
      if (!isAgent(input?.model?.providerID)) { chats.delete(input?.sessionID); return hooks['chat.message']?.(input, output); }
      chats.delete(input.sessionID); chats.set(input.sessionID, (output?.parts || []).filter((p) => p?.type === 'text' && !p.synthetic).map((p) => p.text || '').join(' '));
      if (chats.size > 300) chats.delete(chats.keys().next().value);
      snaps?.message(input.sessionID, output?.message?.id);
    },
    'chat.headers': async (input, output) => {
      if (!isAgent(input?.model?.providerID)) return hooks['chat.headers']?.(input, output);
      Object.assign(output.headers, { 'x-czek-session': input.sessionID, 'x-czek-agent': String(input.agent?.name || input.agent || ''), 'x-czek-dir': encodeURIComponent(directory || '') });
      if (!SMALL.has(output.headers['x-czek-agent'])) await snaps?.before(input.sessionID, 'program'); // program může psát hned, složka už musí být vyfocená
    },
    'chat.params': pass('chat.params', (input) => isAgent(input?.model?.providerID)),
    'experimental.chat.system.transform': pass('experimental.chat.system.transform', (input, output) => { if (!isAgent(input?.model?.providerID) || !Array.isArray(output?.system)) return false; output.system.splice(0, output.system.length, 'czek-ai'); return true; }),
    'experimental.chat.messages.transform': own('experimental.chat.messages.transform', (i, o) => i?.sessionID || o?.messages?.[0]?.info?.sessionID, (i, o, id) => { snaps?.flush(id); }),
    'tool.execute.before': own('tool.execute.before', (i) => i?.sessionID, (i, o, id) => snaps?.before(id, i.tool)),
    'tool.execute.after': own('tool.execute.after', (i) => i?.sessionID, () => {}),
    event: async (x) => {
      const e = x?.event, id = sidOf(e); if (!id || !chats.has(id)) return hooks.event?.(x);
      if (e.type === 'message.updated') snaps?.info(e.properties.info); else if (e.type === 'message.part.updated') snaps?.part(e.properties.part);
      else if (e.type === 'session.status' && e.properties.status?.type === 'idle') snaps?.idle(id); else if (e.type === 'session.deleted') { chats.delete(id); return hooks.event?.(x); }
    },
  };
  return { hooks: wrapped, said: (id) => chats.get(id) || '' };
}
