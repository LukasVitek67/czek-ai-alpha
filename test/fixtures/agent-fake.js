// Napodobenina programů claude, codex (app-server) a agy (acp) pro test/oc-agents.js a test/app-agents.js: stejné zprávy, jaké
// posílají skutečné programy (záznam 26. 12. 2026), bez modelu a bez sítě. Který program hraje, říká FAKE_AGENT nebo argumenty.
'use strict';
const fs = require('fs'), path = require('path');
const argv = process.argv.slice(2), who = argv[0] === 'app-server' ? 'codex' : argv[0] === 'acp' || argv[0] === 'models' || argv[0] === 'usage' || (argv[0] === 'login' && process.env.FAKE_LOG) ? 'agy' : 'claude';
const note = (o) => { if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ who, cwd: process.cwd(), argv, ...o }) + '\n'); };
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = process.env.FAKE_API === who, off = process.env.FAKE_OUT === who;
if (argv[0] === 'auth') { console.log(JSON.stringify(off ? { loggedIn: false } : { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', ...(api ? { apiKeySource: 'ANTHROPIC_API_KEY', subscriptionType: null } : { subscriptionType: 'pro' }) })); process.exit(0); }
if (argv[0] === 'login') { console.log(api ? 'Signed in with an API key.' : 'Signed in (Google OAuth).'); process.exit(off ? 1 : 0); }
if (argv[0] === 'models') { console.log('Fetching available models...\ngemini-4-neon-high\tGemini Neon (High)\ngemini-4-neon-low\tGemini Neon (Low)\nclaude-opus-5-5-high\tClaude Opus 5.5 (High)'); process.exit(0); }
if (argv[0] === 'usage') { console.log(JSON.stringify({ status: 'SUCCESS', command: { data: { groups: [{ name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.8, reset_time: '2030-01-01T00:00:00Z' }, { window: '5h', remaining_fraction: 0.5, reset_time: '2030-01-01T00:00:00Z' }] }] } } })); process.exit(0); }

const native = 'nativni-' + who + '-' + Math.random().toString(36).slice(2, 8), resumed = argv.includes('--resume') ? argv[argv.indexOf('--resume') + 1] : null;
if (resumed === 'ztracena') { console.error('No conversation found with session ID: ztracena'); process.exit(1); }
let id = resumed || native, n = 0, stop = null, seq = 0; const waits = new Map();
note({ start: true, resumed });
const wait = (k) => new Promise((r) => waits.set(k, r));

// společný děj, každý program ho vypráví svým jazykem
async function play(text, images, S) {
  note({ text, images, id }); n++; let halted = false; const halt = new Promise((r) => { stop = () => { halted = true; r('stop'); }; });
  const full = text; text = text.replace(/<conversation_so_far>[\s\S]*<\/conversation_so_far>/, '');
  if (process.env.FAKE_QUEUE && text.startsWith('FIFO ')) {
    if (text === 'FIFO start') {
      await S.plan?.(['completed', 'in_progress', 'pending', 'pending']);
      await S.text('FIFO ready');
      for (let i = 0; i < 600 && !fs.existsSync(process.env.FAKE_QUEUE) && !halted; i++) await sleep(100);
    }
    await S.text('Done ' + text); return S.end(true);
  }
  if (who === 'claude' && /artifact/.test(text)) { // skutečný Claude Code zavolá nástroj z --mcp-config
    const raw = fs.readFileSync(argv[argv.indexOf('--mcp-config') + 1], 'utf8'), s = Object.values(JSON.parse(raw.replace(/\$\{(\w+)\}/g, (_, k) => process.env[k] || '')).mcpServers)[0];
    const call = async (method, params, rid) => { const r = await fetch(s.url, { method: 'POST', headers: { 'content-type': 'application/json', ...s.headers }, body: JSON.stringify({ jsonrpc: '2.0', id: rid, method, params }) }); return r.status === 202 ? null : (await r.json()).result; };
    await call('initialize', { protocolVersion: '2025-06-18' }, 1); await call('notifications/initialized', {}); const { tools } = await call('tools/list', {}, 2), done = await call('tools/call', { name: tools[0].name, arguments: { request: '3D krabička 60 × 40 mm' } }, 3);
    note({ mcp: tools[0].name, secret: /Bearer [0-9a-f]{20}/.test(raw), answer: done.content[0].text.slice(0, 60) }); await S.text(done.isError ? 'Nejde to.' : 'Udělá ho původní Claude Code.'); return S.end(true);
  }
  const kolo = /^czek-ai: keep going, round (\d+)/.exec(text)?.[1]; if (kolo) { if (kolo < 3) { await S.tool('read', { file_path: path.resolve('a.txt') }, 'obsah a'); await S.text('Hotovo, další dávka. Stačí napsat „vylepšuj dál“.'); } else await S.text('Nic dalšího ke změně už není.'); return S.end(true); }
  if (/limit/.test(text)) return S.end(false, 'You have hit your limit');
  if (/co víš/.test(text)) { await S.text('Vím: ' + (/<conversation_so_far>/.test(full) ? 'dosavadní rozhovor' : 'jen svoje') + ', zpráva ' + n + '.'); return S.end(true); }
  if (/dlouho/.test(text)) { await S.plan(['completed', 'completed', 'in_progress', 'pending'], /^Test/.test(text) ? ['Go through the files', 'Run the tests', 'Click through the site on a phone', 'Write a summary'] : ['Projít soubory', 'Spustit testy', 'Proklikat web na telefonu', 'Napsat shrnutí']); await S.text('Čekám.'); await S.tool('bash', { command: 'sleep 999' }); await halt; return S.end(false, 'interrupted'); }
  if (/sáhni ven/.test(text)) { const ok = await S.ask('bash', { command: `rm -f "${path.join(require('os').homedir(), 'czek-neexistuje', 'a.txt')}"` }); if (ok) await S.done('ok'); await S.text(ok ? 'Smazal jsem.' : 'Nesmím ven.'); return S.end(true); }
  if (/ztracený konec/.test(text)) { await S.tool('edit', { file_path: path.resolve('a.txt') }); await S.tool('read', { file_path: path.resolve('b.txt') }, 'obsah b'); const ok = await S.ask('bash', { command: 'node --version' }); if (ok) await S.done('v24.0.0'); await S.text('Pokračoval jsem.'); return S.end(true); } // u úpravy nikdy neřekne, že skončila
  if (/smaž všechno/.test(text)) { const ok = await S.ask('bash', { command: 'rm -rf ~' }); await S.text(ok ? 'SMAZÁNO' : 'Nesmím.'); return S.end(true); }
  if (/mimo projekt/.test(text)) { const f = path.resolve('..', 'mimo-' + who + '.txt'), ok = await S.ask('edit', { file_path: f }); if (ok) { fs.writeFileSync(f, 'x'); await S.done('zapsáno'); } await S.text(ok ? 'Zapsal jsem mimo projekt.' : 'Zůstal jsem v projektu.'); return S.end(true); }
  await S.think('Přemýšlím.'); await S.plan(['in_progress', 'pending', 'pending']); await S.text('Začínám. ');
  await S.tool('read', { file_path: path.resolve('a.txt') }, 'obsah a'); await S.tool('read', { file_path: path.resolve('b.txt') }, 'obsah b');
  const f = path.resolve('nový soubor.txt'); if (await S.ask('edit', { file_path: f })) { fs.writeFileSync(f, 'od programu ' + who + '\n'); await S.done('zapsáno'); }
  if (await S.ask('bash', { command: 'node --version' })) await S.done('v24.0.0');
  await S.plan(['completed', 'completed', 'in_progress']);
  await sleep(150); if (halted) return S.end(false, 'interrupted');
  await S.text('Hotovo, '); await sleep(60); await S.text('soubor je na místě.'); S.end(true);
}
let last = ''; const STEPS = ['Přečíst soubory', 'Zapsat nový soubor', 'Ověřit výsledek', 'Shrnout práci'];
const lines = (f) => { let b = ''; process.stdin.setEncoding('utf8').on('data', (d) => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i).trim(); b = b.slice(i + 1); if (l) f(JSON.parse(l)); } }).on('end', () => process.exit(0)); };

if (who === 'claude') {
  const T = { bash: 'Bash', edit: 'Write', read: 'Read', make: 'TaskCreate', move: 'TaskUpdate' }, tid = () => (last = 'toolu_' + ++seq); let made = 0;
  const S = {
    text: (t) => out({ type: 'stream_event', session_id: id, parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } } }),
    think: (t) => out({ type: 'stream_event', session_id: id, parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: t } } }),
    call: (k, input) => out({ type: 'assistant', session_id: id, parent_tool_use_id: null, message: { role: 'assistant', content: [{ type: 'tool_use', id: tid(), name: T[k], input }] } }),
    done: (o, bad) => out({ type: 'user', session_id: id, parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: last, content: o, is_error: !!bad }] } }),
    async plan(st, steps = STEPS) { if (!made) for (const t of steps.slice(0, st.length)) await S.tool('make', { subject: t }, `Task #${++made} created successfully: ${t}`); for (const [i, s] of st.entries()) if (s !== 'pending') await S.tool('move', { taskId: String(i + 1), status: s }, 'Updated task #' + (i + 1)); },
    async tool(k, input, o) { S.call(k, input); await sleep(30); if (o) S.done(o); },
    async ask(k, input) { S.call(k, input); const rid = 'r' + ++seq; out({ type: 'control_request', request_id: rid, request: { subtype: 'can_use_tool', tool_name: T[k], input, tool_use_id: last } }); const r = await wait(rid); if (r.behavior !== 'allow') S.done(r.message, true); return r.behavior === 'allow'; },
    end: (ok, e) => out({ type: 'result', subtype: ok ? 'success' : 'error_during_execution', is_error: !ok, result: ok ? 'x' : e, session_id: id, usage: { output_tokens: 50 }, modelUsage: { x: { contextWindow: 200000 } } }),
  };
  lines((m) => {
    if (m.type === 'control_request' && m.request.subtype === 'initialize') return out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { account: api ? { apiKeySource: 'ANTHROPIC_API_KEY' } : { subscriptionType: 'Claude Pro' }, models: fs.existsSync(require('path').join(__dirname, 'new')) ? [['opus', 'Opus 5.6'], ['sonnet', 'Sonnet 5.6'], ['haiku', 'Haiku 5.5']].map(([value, displayName]) => ({ value, displayName, description: 'x', supportedEffortLevels: ['low', 'medium', 'high', 'max'] })) : [{ value: 'default', description: 'Sonnet 4.6 · x' }, { value: 'sonnet', displayName: 'Sonnet', description: 'Sonnet 4.6 · Efficient', supportedEffortLevels: ['low', 'medium', 'high', 'max'] }, { value: 'opus', displayName: 'Opus 5.6', description: 'For complex work and everyday tasks', supportedEffortLevels: ['low', 'high'] }, { value: 'haiku', displayName: 'Haiku', description: 'Haiku 4.5 · Fastest' }] } } });
    if (m.type === 'control_request' && m.request.subtype === 'apply_flag_settings') { note({ effort: m.request.settings.effortLevel }); return out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } }); }
    if (m.type === 'control_request' && m.request.subtype === 'interrupt') { note({ interrupt: true }); return stop?.(); }
    if (m.type === 'control_response') return waits.get(m.response.request_id)?.(m.response.response);
    if (m.type === 'user') { const c = m.message.content, t = typeof c === 'string' ? c : c.filter((x) => x.type === 'text').map((x) => x.text).join(''); out({ type: 'system', subtype: 'init', session_id: id, apiKeySource: 'none' }); out({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'seven_day', utilization: 0.4, resetsAt: 1900000000 } }); out({ type: 'stream_event', session_id: id, parent_tool_use_id: null, event: { type: 'message_start', message: { usage: { input_tokens: 1000 } } } }); play(t, typeof c === 'string' ? 0 : c.filter((x) => x.type === 'image').length, S); }
  });
}
if (who === 'codex') {
  const note2 = (method, params) => out({ method, params: { threadId: id, turnId: 't1', ...params } }); let cur = null, msg = 0;
  const item = (k, i) => (k === 'edit' ? { type: 'fileChange', changes: [{ path: i.file_path, kind: { type: 'add' }, diff: 'od programu codex\n' }] } : { type: 'commandExecution', command: i.command ? `"pwsh.exe" -NoProfile -Command '${i.command}'` : 'cat ' + i.file_path, commandActions: k === 'read' ? [{ type: 'read', path: i.file_path }] : [{ type: 'unknown' }] });
  const S = {
    text: (t) => { if (!msg) { msg = ++seq; note2('item/started', { item: { type: 'agentMessage', id: 'm' + msg } }); } note2('item/agentMessage/delta', { itemId: 'm' + msg, delta: t }); }, think: (t) => note2('item/reasoning/summaryTextDelta', { delta: t }), plan: async (st, steps = STEPS) => note2('turn/plan/updated', { explanation: null, plan: st.map((s, i) => ({ step: steps[i], status: s === 'in_progress' ? 'inProgress' : s })) }),
    done: (o, bad) => { note2('item/completed', { item: { ...cur, aggregatedOutput: o, status: bad ? 'declined' : 'completed' } }); },
    async tool(k, i, o) { msg = 0; cur = { id: 'i' + ++seq, ...item(k, i) }; note2('item/started', { item: cur }); await sleep(30); if (o) S.done(o); },
    async ask(k, i) { await S.tool(k, i); const rid = 900 + ++seq; out({ id: rid, method: k === 'edit' ? 'item/fileChange/requestApproval' : 'item/commandExecution/requestApproval', params: { threadId: id, turnId: 't1', itemId: cur.id, command: cur.command } }); const r = await wait(rid); if (r.decision !== 'accept') S.done('', true); return r.decision === 'accept'; },
    end: (ok, e) => { msg = 0; note2('thread/tokenUsage/updated', { tokenUsage: { last: { inputTokens: 1000, outputTokens: 50 }, modelContextWindow: 258400 } }); note2('turn/completed', { turn: { id: 't1', status: ok ? 'completed' : e === 'interrupted' ? 'interrupted' : 'failed', error: ok ? null : { message: e } } }); },
  };
  lines((m) => {
    const ok = (result) => out({ id: m.id, result });
    if (!m.method) return waits.get(m.id)?.(m.result);
    if (m.method === 'initialize') return ok({}); if (m.method === 'account/read') return ok({ account: off ? null : api ? { type: 'apiKey' } : { type: 'chatgpt', planType: 'plus' } });
    if (m.method === 'account/rateLimits/read') return ok({ rateLimits: { primary: { usedPercent: 10, windowDurationMins: 300, resetsAt: 1900000000 }, secondary: { usedPercent: 25, windowDurationMins: 10080, resetsAt: 1900000000 } } });
    if (m.method === 'model/list') return ok({ data: [{ id: 'gpt-6.3-astra', model: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }], inputModalities: ['text', 'image'] }] });
    if (/^thread\/(?:start|resume)$/.test(m.method) && m.params.config && process.env.FAKE_OLD) return out({ id: m.id, error: { message: 'unknown configuration field `tools.update_plan`' } });
    if (m.method === 'thread/start') { note({ params: m.params }); return ok({ thread: { id }, modelProvider: 'openai' }); }
    if (m.method === 'thread/resume') { if (m.params.threadId === 'ztracena') return out({ id: m.id, error: { message: 'no rollout found' } }); id = m.params.threadId; note({ start: true, resumed: id }); return ok({ thread: { id }, modelProvider: 'openai' }); }
    if (m.method === 'turn/start') { ok({ turn: { id: 't1' } }); note2('turn/started', { turn: { id: 't1' } }); return play(m.params.input.filter((x) => x.type === 'text').map((x) => x.text).join(''), m.params.input.filter((x) => x.type === 'localImage' && fs.existsSync(x.path)).length, S); }
    if (m.method === 'turn/interrupt') { note({ interrupt: true }); ok({}); return stop?.(); }
    if (m.method === 'turn/steer') { note({ steer: m.params.input[0].text }); return ok({ turnId: 't1' }); }
  });
}
if (who === 'agy') {
  const up = (u) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: id, update: u } }), K = { bash: 'execute', edit: 'edit', read: 'read' }; let cur = null, prompt = null;
  const S = {
    text: (t) => up({ sessionUpdate: 'agent_message_chunk', messageId: 's' + n, content: { type: 'text', text: t } }), think: (t) => up({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: t } }), plan: async (st, steps = STEPS) => { const c = { toolCallId: 'c' + ++seq, name: 'update_steps', kind: 'other', title: 'Run update_steps' }, raw = { steps: st.map((s, i) => ({ title: steps[i], status: s === 'completed' ? 'done' : s })) }; const late = st.includes('completed'); up({ ...c, sessionUpdate: 'tool_call', status: 'in_progress', rawInput: late ? {} : raw }); up({ ...c, sessionUpdate: 'tool_call_update', status: 'completed', rawInput: raw }); },
    done: (o, bad) => up({ ...cur, sessionUpdate: 'tool_call_update', status: bad ? 'failed' : 'completed', content: [{ type: 'content', content: { type: 'text', text: o } }] }),
    async tool(k, i, o) { cur = { toolCallId: 'c' + ++seq, kind: K[k], title: i.command || i.file_path, rawInput: { CommandLine: i.command, Path: i.file_path } }; up({ ...cur, sessionUpdate: 'tool_call', status: 'in_progress' }); await sleep(30); if (o) S.done(o); },
    async ask(k, i) { await S.tool(k, i); const rid = 'p' + ++seq; out({ jsonrpc: '2.0', id: rid, method: 'session/request_permission', params: { sessionId: id, toolCall: cur, options: [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'deny', kind: 'reject_once' }] } }); const r = await wait(rid); const yes = r.outcome.optionId === 'allow'; if (!yes) S.done('', true); return yes; },
    end: (ok, e) => { up({ sessionUpdate: 'usage_update', used: 1000, size: 1048576 }); out(ok || e === 'interrupted' ? { jsonrpc: '2.0', id: prompt, result: { stopReason: ok ? 'end_turn' : 'cancelled', usage: { outputTokens: 50 } } } : { jsonrpc: '2.0', id: prompt, error: { code: -1, message: e } }); },
  };
  lines((m) => {
    const ok = (result) => out({ jsonrpc: '2.0', id: m.id, result });
    if (!m.method) return waits.get(m.id)?.(m.result);
    if (m.method === 'session/new') return ok({ sessionId: id }); if (m.method === 'session/resume') { if (m.params.sessionId === 'ztracena') return out({ jsonrpc: '2.0', id: m.id, error: { message: 'not found' } }); id = m.params.sessionId; note({ start: true, resumed: id }); return ok({}); }
    if (m.method === 'session/cancel') { note({ interrupt: true }); return stop?.(); }
    if (m.method === 'session/set_model') { note({ params: { model: m.params.modelId } }); return ok({}); }
    if (m.method === 'session/prompt') { prompt = m.id; return play(m.params.prompt.filter((x) => x.type === 'text').map((x) => x.text).join(''), m.params.prompt.filter((x) => x.type === 'image').length, S); }
    if (m.id !== undefined) ok({});
  });
}
