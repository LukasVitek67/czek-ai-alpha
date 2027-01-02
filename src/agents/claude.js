'use strict';
// Claude Code přes dokumentovaný režim bez okna (-p, stream-json). Podmínky Anthropic (code.claude.com/docs/en/legal-and-compliance):
// program nesmí být upravený, přihlašuje se uživatel sám v jeho vlastním přihlášení, appka na tokeny nesahá. Dotazy čerpají limity
// plánu (support.claude.com/en/articles/15036540). Kdyby program používal placený klíč, czek-ai mu úkol nepošle.
const path = require('path');
const { findBin, ask, talk, HOME, OS_ENV, WIN } = require('./proc');
const { statusOf } = require('../planTracker');
const { claudeChange } = require('./change');

const find = () => findBin({ forced: process.env.CZEK_CLAUDE_BIN, names: WIN ? ['claude.exe', 'claude.cmd'] : ['claude'], dirs: [path.join(HOME, '.local', 'bin'), WIN && OS_ENV.APPDATA && path.join(OS_ENV.APPDATA, 'npm')].filter(Boolean) });
const planName = (s) => (s ? 'Claude ' + String(s).replace(/^claude\s+/i, '').replace(/^./, (c) => c.toUpperCase()) : '');

async function status(bin) {
  const r = await ask(bin, ['auth', 'status']); let j = {}; try { j = JSON.parse(r.out); } catch {}
  if (!j.loggedIn) return { state: 'out' };
  if (j.apiKeySource || !j.subscriptionType || j.apiProvider !== 'firstParty') return { state: 'api', why: j.apiKeySource || j.apiProvider || '' };
  return { state: 'in', plan: planName(j.subscriptionType), email: String(j.email || '') };
}
const login = ['auth', 'login'], logout = ['auth', 'logout'], update = ['update'], ARTIFACTS = '2.1.281'; // od téhle verze umí stránky na claude.ai
// Nové modely zná jen nový program: 2.1.183 nabízí Opus 4.8, od 2.1.354 Opus 5.6 (code.claude.com/docs/en/model-config, ověřeno 31. 12. 2026). Starší → ve výběru
// modelu je tlačítko na aktualizaci. Při vydání zkontrolovat obojí.
const FRESH = '2.1.354', NEWEST = 'Opus 5.6, Fable 5.2, Sonnet 5.6';
// Artifacts na claude.ai umí jen původní okno Claude Code, v režimu bez okna je Anthropic vypíná (code.claude.com/docs/en/artifacts). Když si o něj
// uživatel řekne v chatu, Claude zavolá nástroj claude_artifact (MCP server czek-ai v src/agents/index.js) a czek-ai otevře původní okno
// se stejnou konverzací a tímhle zadáním. Žádná vlastní napodobenina artifactů.
const TOOL = 'mcp__czek-ai__claude_artifact';
const NOTE = 'This chat runs inside the czek-ai desktop app. Real Claude artifacts on claude.ai (interactive pages, visualizations, 3D models and builds) are made in the original Claude Code window. When the user wants an artifact, call ' + TOOL + ' (load it with ToolSearch if you do not see it) with a complete request; czek-ai then opens that window on this conversation. Do not make a local file as a substitute. After the call say in one short sentence that the original Claude Code is making it, and stop. If you have the Artifact or claude-artifacts tools yourself, you are already in that window: use them directly.';
const HERE = 'The user has now opened this conversation in the original Claude Code window. Artifacts on claude.ai, including 3D models, work here: when the user wants an artifact, make it with the Artifact tool or the claude-artifacts tools, not as a local file and not with ' + TOOL + '. czek-ai shows the finished page next to the chat.';
const mcpFile = (url) => ({ mcpServers: { 'czek-ai': { type: 'http', url: url + '/mcp', headers: { Authorization: 'Bearer ${CZEK_RUN_KEY}', 'x-czek-run': '${CZEK_RUN}' } } } });
/** Stejná konverzace v původním okně programu. Háček po vytvoření artifactu pošle czek-ai jeho adresu, aby se ukázal vedle chatu. */
const terminal = (native, model, hook, request) => [...(native ? ['--resume', native] : []), ...(model ? ['--model', model] : []), ...(hook ? ['--settings', hook] : []), '--append-system-prompt', HERE, ...(request ? [request] : [])];
const hookFile = (url, key) => ({ hooks: { PostToolUse: [{ matcher: 'Artifact|mcp__claude-artifacts__(publish_files|publish_version|edit_version|create_from_type)', hooks: [{ type: 'http', url: url + '/artifact', headers: { Authorization: 'Bearer ' + key }, timeout: 5 }] }] } });

const NAMES = { bash: /^(?:Bash|PowerShell)$/, edit: /^(?:Edit|Write|MultiEdit|NotebookEdit)$/, read: /^(?:Read|Glob|Grep|LS)$/, web: /^(?:WebFetch|WebSearch)$/, task: /^(?:Task|Agent)$/ };
const kindOf = (n) => Object.keys(NAMES).find((k) => NAMES[k].test(n)) || 'other';
const what = (n, i = {}) => i.command || i.file_path || i.notebook_path || i.path || i.pattern || i.url || i.query || i.description || i.skill || n;
const textOf = (c) => (typeof c === 'string' ? c : [].concat(c || []).map((x) => x?.text || '').join('\n'));
const HIDE = /^(?:TodoWrite|TodoRead|ToolSearch|Skill|Task(?:Create|Update|List|Get))$/; // vnitřní pomůcky, v chatu by jen překážely

/** @returns ovladač relace: turn(text, obrázky), answer(klíč, povolit, důvod), interrupt(), close() */
function open({ bin, cwd, resume, model, effort, plan, extra, onEvent, onExit }) {
  let session = resume || null, req = 0, tuned = null, ready, readyNo, used = 0, size = 200000, over = false;
  // TodoWrite (starší) posílá celý seznam, TaskCreate a TaskUpdate (novější) po jednom; číslo úkolu přijde až ve výsledku
  const tasks = new Map(), showTasks = () => onEvent({ t: 'plan', items: [...tasks.values()].filter((x) => x.status) });
  const todo = (b) => {
    const i = b.input || {};
    if (b.name === 'TodoWrite' && Array.isArray(i.todos)) return onEvent({ t: 'plan', items: i.todos.map((x) => ({ text: x.content, status: statusOf(x.status) })).filter((x) => x.status) });
    if (b.name === 'TaskCreate' && i.subject) { tasks.set(b.id, { text: i.subject, status: 'todo' }); return showTasks(); }
    if (b.name === 'TaskUpdate') { const x = tasks.get(String(i.taskId ?? i.task_id ?? i.id ?? '')); if (!x) return; if (i.subject) x.text = i.subject; if (i.status) x.status = statusOf(i.status); showTasks(); }
  };
  const taskId = (b, m) => { const x = tasks.get(b.tool_use_id); if (!x) return; const id = m.tool_use_result?.task?.id ?? /#(\d+)/.exec(textOf(b.content))?.[1]; if (id != null) { tasks.delete(b.tool_use_id); tasks.set(String(id), x); } };
  const asks = new Map(), hidden = new Set(), started = new Promise((ok, no) => { ready = ok; readyNo = no; });
  started.catch(() => {});
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio',
    '--permission-mode', plan ? 'plan' : 'default', ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []), ...(resume ? ['--resume', resume] : []),
    ...(extra?.mcp ? ['--mcp-config', extra.mcp, '--allowedTools', TOOL, '--append-system-prompt', NOTE] : []), '--disallowedTools', 'AskUserQuestion']; // otázky napíše do chatu, tam na ně uživatel odpoví
  // seznam úkolů nabízí Claude Code od 2.1.268 novým modelům jen na požádání (code.claude.com/docs/en/agent-sdk/todo-tracking)
  const line = talk(bin, args, { cwd, env: { CLAUDE_CODE_ENABLE_TODO_TOOLS: '1', ...extra?.env }, onMessage, onExit: (code, err) => { over = true; readyNo(new Error(err || 'Claude Code skončil')); onExit(code, err); } });
  line.send({ type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } });
  function onMessage(m) {
    if (m.type === 'control_response') { if (m.response?.request_id === 'init') { if (m.response.subtype === 'success') ready(m.response.response || {}); else readyNo(new Error(m.response.error || 'inicializace selhala')); } else if (/^effort/.test(m.response?.request_id || '')) tuned?.(m.response.subtype === 'success'); return; }
    if (m.type === 'control_request') {
      const r = m.request || {};
      if (r.subtype !== 'can_use_tool') return line.send({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'unsupported' } });
      if (r.tool_name === 'ExitPlanMode') { // plán patří do chatu, rozhodne o něm uživatel další zprávou
        if (r.input?.plan) onEvent({ t: 'text', delta: '\n\n' + r.input.plan + '\n' });
        return line.send({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { behavior: 'deny', message: 'The user now reads the plan in the chat and will answer there. Stop here.', interrupt: false } } });
      }
      asks.set(m.request_id, r.input || {});
      return onEvent({ t: 'ask', id: r.tool_use_id, key: m.request_id, kind: kindOf(r.tool_name), title: String(what(r.tool_name, r.input)), input: r.input || {} });
    }
    if (m.session_id) session = m.session_id;
    if (m.type === 'system' && m.subtype === 'init') { onEvent({ t: 'session', id: m.session_id }); if (m.apiKeySource && m.apiKeySource !== 'none') { onEvent({ t: 'end', ok: false, error: 'api' }); line.kill(); } return; }
    if (m.type === 'rate_limit_event') { const i = m.rate_limit_info || {}; return onEvent({ t: 'limit', id: i.rateLimitType, used: typeof i.utilization === 'number' ? i.utilization : null, resetsAt: i.resetsAt ? i.resetsAt * 1000 : null, hit: i.status === 'rejected' }); }
    const sub = !!m.parent_tool_use_id; // kroky podagenta: v chatu stačí jeho volání
    if (m.type === 'stream_event') {
      const e = m.event || {}; if (sub) return;
      if (e.type === 'message_start') { const u = e.message?.usage; if (u) { used = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0); onEvent({ t: 'usage', used, size }); } onEvent({ t: 'part' }); }
      else if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') onEvent({ t: 'text', delta: e.delta.text });
      else if (e.type === 'content_block_delta' && e.delta?.type === 'thinking_delta' && e.delta.thinking) onEvent({ t: 'think', delta: e.delta.thinking });
      return;
    }
    if (m.type === 'assistant' && !sub) {
      for (const b of m.message?.content || []) if (b.type === 'tool_use') { if (HIDE.test(b.name)) { hidden.add(b.id); todo(b); } else onEvent({ t: 'tool', id: b.id, kind: kindOf(b.name), title: String(what(b.name, b.input)), label: kindOf(b.name) === 'bash' && typeof b.input?.description === 'string' ? b.input.description : '', name: b.name, input: b.input || {}, change: kindOf(b.name) === 'edit' ? claudeChange(b.name, b.input, cwd) : null }); }
      return;
    }
    if (m.type === 'user' && !sub) { for (const b of [].concat(m.message?.content || [])) if (b?.type === 'tool_result' && hidden.has(b.tool_use_id)) taskId(b, m); else if (b?.type === 'tool_result') onEvent({ t: 'toolEnd', id: b.tool_use_id, ok: !b.is_error, output: textOf(b.content) }); return; }
    if (m.type === 'result') { for (const v of Object.values(m.modelUsage || {})) if (v?.contextWindow) size = v.contextWindow; onEvent({ t: 'end', ok: !m.is_error && m.subtype === 'success', text: typeof m.result === 'string' ? m.result : '', error: m.is_error || m.subtype !== 'success' ? String(m.result || m.subtype || '') : '', used, size, out: m.usage?.output_tokens || 0 }); }
  }
  return {
    get id() { return session; }, get over() { return over; }, started,
    async turn(text, images = []) {
      const i = await started; if (i.account && (i.account.apiKeySource || !i.account.subscriptionType)) throw Object.assign(new Error('api'), { api: true });
      line.send({ type: 'user', message: { role: 'user', content: images.length ? [...images.map((x) => ({ type: 'image', source: { type: 'base64', media_type: x.mime, data: x.data } })), { type: 'text', text }] : text }, parent_tool_use_id: null });
    },
    /** Jiný effort bez nového spuštění (2.1.183 i 2.1.358 to umí, ověřeno 31. 12. 2026). false = spustit znovu. */
    tune(level) { if (!level) return false; return new Promise((ok) => { const t = setTimeout(ok, 3000, false); tuned = (v) => { clearTimeout(t); tuned = null; ok(v); }; line.send({ type: 'control_request', request_id: 'effort' + ++req, request: { subtype: 'apply_flag_settings', settings: { effortLevel: level } } }); }); },
    steer() { return false; }, // zpráva poslaná během práce počká na konec tahu
    answer(key, yes, why) { const input = asks.get(key); if (!input) return; asks.delete(key); line.send({ type: 'control_response', response: { subtype: 'success', request_id: key, response: yes ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: why || 'The user declined this action.' } } }); },
    interrupt() { line.send({ type: 'control_request', request_id: 'stop' + ++req, request: { subtype: 'interrupt' } }); },
    close() { line.kill(); },
  };
}

// starší verze: jméno „Sonnet“, popis „Sonnet 4.6 · …“; novější: jméno „Sonnet 5.6“, popis je jen věta
const nameOf = (m) => [m.displayName, String(m.description || '').split(' · ')[0].trim()].find((s) => /\d/.test(s || '')) || m.displayName || m.value;
// Starší modely program v seznamu neukazuje, celým jménem je ale spustí (`--model claude-opus-4-8`). Každý vyzkoušený 31. 12. 2026 na plánu
// Pro; Sonnet 4.5 už neprošel. Starší Fable tu schválně není: podle plánu může čerpat placené kredity (docs/en/model-config).
// [id, jméno, úrovně effortu, od které verze programu]
const E5 = ['low', 'medium', 'high', 'xhigh', 'max'], E4 = ['low', 'medium', 'high', 'max'], OLDER = [
  ['claude-opus-5-5', 'Opus 5.5', E5, '2.1.280'], ['claude-opus-5', 'Opus 5', E5, '2.1.219'], ['claude-opus-4-8', 'Opus 4.8', E5, '2.1.154'], ['claude-opus-4-7', 'Opus 4.7', E5, ''], ['claude-opus-4-6', 'Opus 4.6', E4, ''], ['claude-opus-4-5', 'Opus 4.5', [], ''],
  ['claude-sonnet-5-5', 'Sonnet 5.5', E5, '2.1.284'], ['claude-sonnet-5', 'Sonnet 5', E5, '2.1.197'], ['claude-sonnet-4-6', 'Sonnet 4.6', E4, ''], ['claude-haiku-4-5', 'Haiku 4.5', [], ''],
];
const before = (v, min) => !!min && (!v || v.split('.').map(Number).reduce((r, n, i) => r || n - +min.split('.')[i], 0) < 0);
/** K seznamu programu přidá starší modely, které v něm nejsou a program je umí. */
function withOlder(list, version) { const have = new Set(list.map((m) => m.name)); return [...list, ...OLDER.filter(([, name, , min]) => !have.has(name) && !before(version, min)).map(([id, name, efforts]) => ({ id, name, efforts, context: 200000, image: true }))]; }

/** Modely, které plán nabízí. Ptá se jen samotného programu, modelu nic neposílá. */
async function models(bin, cwd, version) {
  let s; const got = await new Promise((ok) => { const t = setTimeout(() => ok(null), 20000); s = open({ bin, cwd, onEvent: () => {}, onExit: () => {} }); s.started.then((i) => { clearTimeout(t); ok(i); }, () => { clearTimeout(t); ok(null); }); }); s.close();
  if (!got) return null;
  const list = (got.models || []).filter((m) => m.value !== 'default').map((m) => ({ id: m.value, name: nameOf(m), efforts: m.supportedEffortLevels || [], context: /\[1m\]/.test(m.value) ? 1000000 : 200000, image: true }));
  return list.length ? withOlder(list, version) : list;
}
module.exports = { id: 'claude', name: 'Claude Code', tool: 'claude_code', who: 'Claude', plans: 'Claude Pro, Max', install: 'https://code.claude.com/docs/en/setup', find, status, login, logout, update, terminal, hookFile, mcpFile, ARTIFACTS, FRESH, NEWEST, OLDER, withOlder, models, open };
