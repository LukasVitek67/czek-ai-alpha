'use strict';
// Spouštění oficiálních programů (Claude Code, Codex, Antigravity): neupravený program z počítače uživatele, řádky JSON tam a zpět.
// Přihlášení si drží program sám; czek-ai jeho soubory ani tokeny nečte a nikam neposílá.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WIN = process.platform === 'win32';

// Prostředí tak, jak ho appka dostala od systému: klíče, které si czek-ai přidává pro své poskytovatele, k programům nepatří.
const OS_ENV = { ...process.env };
// Zbytky po jiné relaci Claude Code nebo Codexu, ze které byla appka spuštěná (nejsou to přihlašovací údaje).
const NESTED = /^(?:CLAUDECODE|CLAUDE_CODE_(?:ENTRYPOINT|SESSION_ID|CHILD_SESSION|HOST_[A-Z_]+|SSE_PORT|MESSAGING_[A-Z]+|EXECPATH|SDK_[A-Z_]+|SIMPLE)|CLAUDE_AGENT_SDK_[A-Z_]+|CLAUDE_PID|CODEX_THREAD_ID)$/;
const cleanEnv = (extra) => { const e = { ...OS_ENV }; for (const k of Object.keys(e)) if (NESTED.test(k)) delete e[k]; return { ...e, ...extra }; };

/** Terminál v okně dědí prostředí appky i s klíči poskytovatelů; tohle ho vrátí na prostředí uživatele (prázdná hodnota = nenastaveno). */
const undoEnv = (now = process.env) => Object.fromEntries(Object.keys(now).filter((k) => NESTED.test(k) || now[k] !== OS_ENV[k]).map((k) => [k, NESTED.test(k) ? '' : OS_ENV[k] ?? '']));

/** První existující soubor: vynucený z proměnné (testy), známé složky, PATH. */
function findBin({ forced, names, dirs }) {
  if (forced) return fs.existsSync(forced) ? forced : null;
  if (process.env.ZDARMA_HIDDEN) return null; // testy celé appky nikdy nesahají na skutečné programy a předplatné uživatele
  for (const d of [...dirs, ...String(OS_ENV.PATH || OS_ENV.Path || '').split(path.delimiter)]) for (const n of names) {
    if (!d || !path.isAbsolute(d)) continue;
    const f = path.join(d, n); try { if (fs.statSync(f).isFile()) return f; } catch {}
  }
  return null;
}
/** .js (testy, npm) spustí Node z Electronu, .cmd jen přes cmd.exe. */
function command(bin, args) {
  if (/\.[cm]?js$/i.test(bin)) return { file: process.execPath, args: [bin, ...args], env: { ELECTRON_RUN_AS_NODE: '1' } };
  if (WIN && /\.(?:cmd|bat)$/i.test(bin)) return { file: OS_ENV.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${[bin, ...args].map((a) => `"${String(a).replace(/"/g, '""')}"`).join(' ')}"`], env: {}, raw: true };
  return { file: bin, args, env: {} };
}
function killTree(child) {
  if (!child?.pid || child.exitCode !== null) return;
  if (WIN) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } }
}
/** Program na jeden dotaz (stav přihlášení, seznam modelů). Nikdy nevyhodí chybu. */
function ask(bin, args, ms = 15000) {
  return new Promise((ok) => {
    const c = command(bin, args);
    execFile(c.file, c.args, { env: cleanEnv(c.env), cwd: os.homedir(), windowsHide: true, timeout: ms, maxBuffer: 8e6, windowsVerbatimArguments: !!c.raw }, (e, out, err) => ok({ code: e ? (typeof e.code === 'number' ? e.code : -1) : 0, out: String(out || ''), err: String(err || '') }));
  });
}
/** Trvale běžící program: send(objekt), kill(); každý řádek JSON jde do onMessage, konec jednou do onExit. */
const trace = { write: null, sid: '', full: () => false }; // záznam celé řeči s programem do úplného logu (src/fullLog.js); sid = chat, pro který se program zrovna spouští
const cut = (v) => (typeof v === 'string' ? (v.length > 20000 ? (/^[A-Za-z0-9+/=]+$/.test(v.slice(0, 2000)) ? `<${v.length} znaků base64>` : `${v.slice(0, 8000)}\n… <zkráceno, celkem ${v.length} znaků>\n${v.slice(-2000)}`) : v) : Array.isArray(v) ? v.map(cut) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cut(x)])) : v);
/** Do obyčejného logu stručně. „Logovat úplně všechno“ (trace.full) nezkracuje nic, opakovaný obsah ukládá jednou samo. */
const compact = (m) => { if (trace.full()) return m; const u = m?.params?.update; if (u?.sessionUpdate === 'available_commands_update' && Array.isArray(u.availableCommands)) return { ...m, params: { ...m.params, update: { ...u, availableCommands: `<${u.availableCommands.length} příkazů>` } } }; return cut(m); };
function talk(bin, args, { cwd, env, onMessage, onExit }) {
  const c = command(bin, args);
  const child = spawn(c.file, c.args, { cwd, env: cleanEnv({ ...c.env, ...env, PWD: cwd }), windowsHide: true, detached: !WIN, windowsVerbatimArguments: !!c.raw, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '', err = '', over = false; const who = path.basename(bin).replace(/\.\w+$/, ''), sid = trace.sid;
  const tr = (kind, msg, data) => { try { trace.write?.(kind, `${who} ${child.pid}: ${msg}`, { program: who, pid: child.pid, sessionID: sid, ...data }); } catch { /* záznam nesmí rozbít práci */ } }, name = (m) => String(m.method || m.type || (m.error ? 'chyba' : 'odpověď')) + (m.params?.update?.sessionUpdate ? ' ' + m.params.update.sessionUpdate : '') + (m.id !== undefined ? ' #' + m.id : '');
  tr('start', 'spuštěn ' + args.join(' ').slice(0, 300), { args, cwd });
  const line = (l) => { l = l.trim(); if (!l) return; let m; try { m = JSON.parse(l); } catch { tr('text', l.slice(0, 200), { text: l }); return; } tr('in', '← ' + name(m), { message: compact(m) }); onMessage(m); };
  child.stdout.setEncoding('utf8').on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); line(l); } });
  child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-3000); tr('stderr', String(d).trim().slice(0, 200), { text: d }); });
  child.stdin.on('error', () => {});
  const end = (code, why) => { if (over) return; over = true; tr('exit', `skončil (${code})`, { code, error: why || '' }); if (buf) line(buf); onExit(code, (why || err).replace(/\x1b\[[0-9;]*m/g, '').trim()); };
  child.on('error', (e) => end(-1, e.message)); child.on('close', (code) => end(code));
  return { child, send: (m) => { if (over || child.stdin.writableEnded) return; tr('out', '→ ' + name(m), { message: compact(m) }); child.stdin.write(JSON.stringify(m) + '\n'); }, kill: () => killTree(child), get over() { return over; } };
}
/** Volání s číslem a odpovědí (Codex, ACP). */
function rpc(line, wrap = (m) => m) {
  let n = 0; const wait = new Map();
  return {
    call: (method, params, ms = 60000) => new Promise((ok, no) => { const id = ++n, t = ms && setTimeout(() => { wait.delete(id); no(new Error(method + ': program neodpověděl')); }, ms); wait.set(id, { ok, no, t }); line().send(wrap({ id, method, params })); }),
    note: (method, params) => line().send(wrap({ method, params })),
    reply: (id, result) => line().send(wrap({ id, result })),
    /** true = byla to odpověď na naše volání */
    got(m) { if (m.method || !wait.has(m.id)) return false; const w = wait.get(m.id); wait.delete(m.id); clearTimeout(w.t); if (m.error) w.no(Object.assign(new Error(m.error.message || 'chyba'), { data: m.error })); else w.ok(m.result); return true; },
    fail(e) { for (const w of wait.values()) { clearTimeout(w.t); w.no(e); } wait.clear(); },
  };
}
const HOME = os.homedir();
module.exports = { trace, OS_ENV, WIN, HOME, cleanEnv, undoEnv, findBin, command, killTree, ask, talk, rpc, cut, compact };
