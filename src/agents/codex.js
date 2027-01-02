'use strict';
// Codex přes `codex app-server`, rozhraní, na kterém stojí i rozšíření Codexu pro VS Code. OpenAI ho pro místní a open-source
// appky s přihlášením přes ChatGPT dovoluje (learn.chatgpt.com/docs/app-server), pro komerční a hostované služby ne. Dotazy čerpají
// limity plánu ChatGPT; s přihlášením přes API klíč czek-ai úkol nepošle.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { findBin, ask, talk, rpc, HOME, OS_ENV, WIN } = require('./proc');
const { statusOf } = require('../planTracker');
const { codexChange } = require('./change');

let desktop, desktopBusy = null; // program přibalený v appce Codex z Microsoft Store
const execOut = (file, args, timeout = 8000) => new Promise((ok) => execFile(file, args, { windowsHide: true, encoding: 'utf8', timeout }, (_e, out) => ok(String(out || ''))));
async function storeAsync() {
  if (desktop !== undefined || !WIN || process.env.CZEK_CODEX_BIN || process.env.ZDARMA_HIDDEN) return desktop || null;
  if (desktopBusy) return desktopBusy;
  desktopBusy = (async () => {
    try {
      const base = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages';
      const raw = await execOut('reg.exe', ['query', base, '/f', 'OpenAI.Codex_*', '/k'], 5000);
      const keys = raw.split(/\r?\n/).map((s) => s.trim()).filter((s) => /^HKEY_CURRENT_USER\\.*\\OpenAI\.Codex_/i.test(s)).sort().reverse();
      for (const k of keys) {
        const val = await execOut('reg.exe', ['query', k, '/v', 'PackageRootFolder'], 5000);
        const m = /PackageRootFolder\s+REG_\w+\s+(.+)/i.exec(val);
        const f = m && path.join(m[1].trim(), 'app', 'resources', 'codex.exe');
        if (f && fs.existsSync(f)) return (desktop = f);
      }
      if (!raw.trim()) {
        const dir = (await execOut('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-AppxPackage OpenAI.Codex).InstallLocation'], 8000)).trim();
        const f = dir && path.join(dir, 'app', 'resources', 'codex.exe');
        if (f && fs.existsSync(f)) return (desktop = f);
      }
    } catch {}
    return (desktop = null);
  })().finally(() => { desktopBusy = null; });
  return desktopBusy;
}
const findDirect = () => findBin({ forced: process.env.CZEK_CODEX_BIN, names: WIN ? ['codex.exe', 'codex.cmd'] : ['codex'], dirs: [WIN && OS_ENV.APPDATA && path.join(OS_ENV.APPDATA, 'npm'), WIN && OS_ENV.LOCALAPPDATA && path.join(OS_ENV.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin'), path.join(HOME, '.local', 'bin')].filter(Boolean) });
const find = () => findDirect() || desktop || null;
const findAsync = async () => findDirect() || await storeAsync();
const login = ['login'], logout = ['logout'], update = ['update'], terminal = (native, model) => [...(native ? ['resume', native] : []), ...(model ? ['-m', model] : [])];
const version = (() => { try { return require('../../package.json').version; } catch { return '0'; } })();
const hello = { clientInfo: { name: 'czek_ai', title: 'czek-ai', version }, capabilities: {} };
const planName = (s) => 'ChatGPT ' + String(s || '').replace(/^./, (c) => c.toUpperCase());
const limitsOf = (r) => [['primary', r?.primary], ['secondary', r?.secondary]].filter(([, v]) => v).map(([, v]) => ({ id: v.windowDurationMins >= 10080 ? 'seven_day' : 'five_hour', used: (v.usedPercent || 0) / 100, resetsAt: v.resetsAt ? v.resetsAt * 1000 : null }));

/** Krátký rozhovor bez úkolu: účet, limity, modely. */
async function inspect(bin) {
  let line; const r = rpc(() => line); line = talk(bin, ['app-server'], { cwd: os.homedir(), onMessage: (m) => { r.got(m); }, onExit: (c, e) => r.fail(new Error(e || 'Codex skončil')) });
  try {
    await r.call('initialize', hello, 15000); r.note('initialized', {});
    const acc = await r.call('account/read', { refreshToken: false }, 15000), type = acc?.account?.type;
    if (!type) return { state: 'out' };
    if (type !== 'chatgpt') return { state: 'api', why: type };
    const [lim, list] = await Promise.all([r.call('account/rateLimits/read', undefined, 15000).catch(() => null), r.call('model/list', { limit: 50 }, 15000).catch(() => null)]);
    return { state: 'in', plan: planName(acc.account.planType), email: String(acc.account.email || ''), limits: limitsOf(lim?.rateLimits),
      models: (list?.data || []).filter((m) => !m.hidden).map((m) => ({ id: m.model || m.id, name: String(m.displayName || m.id).replace(/^GPT-([\d.]+)-/, 'GPT-$1 '), efforts: (m.supportedReasoningEfforts || []).map((e) => e.reasoningEffort).filter((e) => /^(?:low|medium|high|xhigh|max)$/.test(e)), context: 258400, image: (m.inputModalities || ['image']).includes('image') })) };
  } catch (e) { return { state: 'error', why: e.message }; } finally { line.kill(); }
}
const status = (bin) => inspect(bin);

function open({ bin, cwd, resume, model, effort, plan, onEvent, onExit }) {
  let line, thread = resume || null, turnId = null, over = false, used = 0, size = 258400, out = 0, told = '', stopping = false;
  const asks = new Map(), r = rpc(() => line), tmpFiles = [];
  const cleanTmp = () => { for (const f of tmpFiles.splice(0)) try { fs.unlinkSync(f); } catch {} };
  line = talk(bin, ['app-server'], { cwd, onMessage, onExit: (c, e) => { over = true; cleanTmp(); r.fail(new Error(e || 'Codex skončil')); onExit(c, e); } });
  const started = (async () => {
    await r.call('initialize', hello, 30000); r.note('initialized', {});
    const acc = await r.call('account/read', { refreshToken: false }, 30000);
    if (acc?.account?.type !== 'chatgpt') throw Object.assign(new Error(acc?.account ? 'api' : 'login'), { api: !!acc?.account });
    // sandbox se neposílá: platí volba uživatele v jeho nastavení Codexu (na některých Windows sandbox visí, 26. 12. 2026). Na příkazy
    // a úpravy se ptá czek-ai; v režimu plánu je odmítá.
    const p = { cwd, approvalPolicy: 'untrusted', ...(model ? { model } : {}) };
    // Seznam úkolů je v novém Codexu ve výchozím stavu vypnutý (0.180.0). Zapíná se jen pro tuhle konverzaci, config.toml uživatele se nemění;
    // verze, která nastavení nezná, ho odmítne → znovu bez něj.
    const todo = { config: { 'tools.update_plan': { enabled: true } } }, call = (m, q) => r.call(m, { ...q, ...todo }, 60000).catch((e) => (/config|update_plan|unknown|invalid/i.test(e?.message || '') ? r.call(m, q, 60000) : Promise.reject(e)));
    let t; if (resume) t = await call('thread/resume', { threadId: resume, excludeTurns: true, ...p }).catch(() => null);
    const fresh = !t; if (!t) t = await call('thread/start', p);
    // vlastní poskytovatel v config.toml by účtoval jinam než na plán ChatGPT
    const via = t.modelProvider || t.thread?.modelProvider; if (via && via !== 'openai') throw Object.assign(new Error('api'), { api: true });
    thread = t.thread.id; onEvent({ t: 'session', id: thread, lost: !!resume && fresh });
  })(); started.catch(() => {});
  function onMessage(m) {
    if (r.got(m)) return;
    const p = m.params || {}, it = p.item || {};
    if (p.threadId && thread && p.threadId !== thread) return; // vlákno podagenta
    if (m.id !== undefined && m.method) {
      if (plan && /requestApproval$/.test(m.method)) return r.reply(m.id, { decision: 'decline' });
      if (/commandExecution\/requestApproval$/.test(m.method)) { asks.set(String(m.id), m.id); return onEvent({ t: 'ask', id: p.itemId, key: String(m.id), kind: 'bash', title: cmd(p.command) || p.reason || 'příkaz', input: { command: cmd(p.command) } }); }
      if (/fileChange\/requestApproval$/.test(m.method)) { asks.set(String(m.id), m.id); return onEvent({ t: 'ask', id: p.itemId, key: String(m.id), kind: 'edit', title: p.grantRoot || '', input: {} }); }
      return line.send({ id: m.id, error: { code: -32601, message: 'unsupported' } });
    }
    if (m.method === 'item/agentMessage/delta') { told = p.itemId; return onEvent({ t: 'text', delta: p.delta || '' }); }
    if (/^item\/reasoning\/(?:summaryTextDelta|textDelta)$/.test(m.method)) return onEvent({ t: 'think', delta: p.delta || '' });
    if (m.method === 'item/reasoning/summaryPartAdded') return onEvent({ t: 'think', delta: '\n\n' });
    if (m.method === 'turn/plan/updated') return onEvent({ t: 'plan', items: (p.plan || []).map((x) => ({ text: x.step, status: statusOf(x.status) })) });
    if (m.method === 'item/started') { if (it.type === 'agentMessage') return onEvent({ t: 'part' }); const s = step(it, cwd); if (s) onEvent({ t: 'tool', id: it.id, ...s }); return; }
    if (m.method === 'item/completed') {
      if (it.type === 'agentMessage') { if (told !== it.id && it.text) onEvent({ t: 'text', delta: it.text }); return; }
      if (step(it, cwd)) onEvent({ t: 'toolEnd', id: it.id, change: it.type === 'fileChange' ? codexChange(it.changes) : null, ok: it.status === undefined || it.status === 'completed', output: it.aggregatedOutput || (it.type === 'fileChange' ? (it.changes || []).map((c) => c.path + '\n' + (c.diff || '')).join('\n') : it.error?.message || (it.result?.content || []).map((c) => c.text || '').join('\n') || '') });
      return;
    }
    if (m.method === 'thread/tokenUsage/updated') { const u = p.tokenUsage || {}; used = u.last?.inputTokens || used; out = u.last?.outputTokens || out; size = u.modelContextWindow || size; return onEvent({ t: 'usage', used, size }); }
    if (m.method === 'account/rateLimits/updated') { for (const l of limitsOf(p.rateLimits)) onEvent({ t: 'limit', ...l, hit: l.used >= 1 }); return; }
    if (m.method === 'turn/started') { turnId = p.turn?.id; return; }
    if (m.method === 'turn/completed') { const t = p.turn || {}, e = t.error; turnId = null; stopping = false; cleanTmp(); return onEvent({ t: 'end', ok: t.status === 'completed', error: t.status === 'completed' ? '' : e?.message || t.status, used, size, out }); }
  }
  return {
    get id() { return thread; }, get over() { return over; }, started,
    async turn(text, images = []) {
      await started; told = '';
      const files = images.map((x, i) => { const f = path.join(os.tmpdir(), `czek-codex-${Date.now()}-${i}.${(x.mime.split('/')[1] || 'png').replace(/\W.*/, '')}`); fs.writeFileSync(f, Buffer.from(x.data, 'base64')); return f; });
      tmpFiles.push(...files);
      try {
        const t = await r.call('turn/start', { threadId: thread, input: [{ type: 'text', text }, ...files.map((f) => ({ type: 'localImage', path: f }))], ...(model ? { model } : {}), ...(effort ? { effort } : {}), summary: 'auto' }, 120000);
        turnId = t?.turn?.id || turnId; if (stopping) this.interrupt();
      } catch (e) { cleanTmp(); throw e; }
    },
    tune(level) { effort = level; return true; }, // posílá se s každou zprávou
    steer(text) { if (!turnId) return false; r.call('turn/steer', { threadId: thread, input: [{ type: 'text', text }], expectedTurnId: turnId }).catch(() => {}); return true; },
    answer(key, yes) { if (!asks.has(key)) return; r.reply(asks.get(key), { decision: yes ? 'accept' : 'decline' }); asks.delete(key); },
    interrupt() { stopping = true; if (turnId) r.call('turn/interrupt', { threadId: thread, turnId }).catch(() => {}); },
    close() { cleanTmp(); line.kill(); },
  };
}
/** Codex obaluje příkaz do shellu: pwsh -Command '…' → jen to, co se opravdu spustí. */
function cmd(c) { const s = Array.isArray(c) ? c.at(-1) : String(c || ''); const m = /(?:powershell|pwsh|bash|zsh|sh)(?:\.exe)?["']?\s+(?:-\w+\s+)*-(?:Command|l?c)\s+(['"]?)([\s\S]*)\1$/i.exec(s); return (m ? m[2] : s).trim(); }
function step(it, cwd) {
  const rel = (f) => { const x = path.relative(cwd, f || ''); return x && !x.startsWith('..') ? x : f; };
  if (it.type === 'commandExecution') { const reads = (it.commandActions || []).length && it.commandActions.every((a) => /^(?:read|listFiles|search)$/.test(a.type)); return { kind: reads ? 'read' : 'bash', title: reads ? it.commandActions.map((a) => a.path || a.query || a.name || '').filter(Boolean).join(', ') || cmd(it.command) : cmd(it.command), input: { command: cmd(it.command) } }; }
  if (it.type === 'fileChange') return { kind: 'edit', title: (it.changes || []).map((c) => rel(c.path)).join(', '), input: { file_path: it.changes?.[0]?.path, diff: (it.changes || []).map((c) => c.diff || '').join('\n') } };
  if (it.type === 'webSearch') return { kind: 'web', title: it.query || 'web', input: {} };
  if (it.type === 'mcpToolCall') return { kind: 'other', title: it.tool || 'MCP', input: {} };
  return null;
}
module.exports = { id: 'codex', name: 'Codex', tool: 'codex', who: 'ChatGPT', plans: 'ChatGPT Plus, Pro', install: 'https://learn.chatgpt.com/docs/cli', find, findAsync, status, login, logout, update, terminal, models: async () => null, open, cmd };
