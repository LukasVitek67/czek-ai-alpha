'use strict';
// Instalace, aktualizace, přihlášení a odhlášení programů s předplatným (Claude Code, Codex, Antigravity) přímo z czek-ai. Vždy běží
// oficiální instalátor výrobce a vlastní přihlášení programu: czek-ai jen ukáže odkaz, který program vypsal, a u Clauda mu předá
// jednorázový kód ze stránky. Přihlašovací údaje si drží program, czek-ai je nečte, neukládá a neposílá. Stejný postup má T3 Code (MIT).
const { spawn } = require('child_process');
const { command, cleanEnv, killTree, WIN } = require('./proc');

const SCRIPT = {
  claude: ['irm https://claude.ai/install.ps1 | iex', 'curl -fsSL https://claude.ai/install.sh | bash'],
  codex: ["$env:CODEX_NON_INTERACTIVE='1'; irm https://chatgpt.com/codex/install.ps1 | iex", 'curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh'],
  antigravity: ['irm https://antigravity.google/cli/install.ps1 | iex', 'curl -fsSL https://antigravity.google/cli/install.sh | bash'],
};
const HOSTS = /(?:^|\.)(?:claude\.ai|claude\.com|anthropic\.com|openai\.com|chatgpt\.com|google\.com)$/;
const ANSI = /\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)|\[[0-9;?]*[ -/]*[@-~])/g;

/** Přihlašovací stránka, kterou program vypsal. Jiné adresy se neberou. */
function signInUrl(text) {
  for (const m of String(text).replace(ANSI, '').matchAll(/https:\/\/\S+/g)) {
    const s = m[0].replace(/[.,;:!?)>\]"']+$/, ''); let u; try { u = new URL(s); } catch { continue; }
    if (HOSTS.test(u.hostname) && !u.username && !u.password && s.length < 16384) return s;
  }
  return '';
}
const codeOk = (s) => /^\S{4,4096}$/.test(String(s || '').trim());

/** Jeden běžící úkon u jednoho programu: { kind, text, url, code() , stop(), done } */
function job(kind, file, args, { env = {}, raw, onChange = () => {}, ms = 15 * 60000 } = {}) {
  const j = { kind, text: '', url: '', sent: false };
  const child = spawn(file, args, { env: cleanEnv(env), windowsHide: true, detached: !WIN, windowsVerbatimArguments: !!raw, stdio: ['pipe', 'pipe', 'pipe'] });
  let all = '', over = false;
  const read = (d) => {
    all = (all + d).slice(-40000); const plain = all.replace(ANSI, '');
    if (kind === 'login' && !j.url) j.url = signInUrl(all);
    const last = plain.split(/[\r\n]+/).map((l) => l.trim()).filter((l) => l && !/https?:\/\//.test(l)).pop() || ''; j.text = last.slice(0, 160); onChange();
  };
  child.stdout.setEncoding('utf8').on('data', read); child.stderr.setEncoding('utf8').on('data', read); child.stdin.on('error', () => {});
  j.done = new Promise((ok) => { const end = (code) => { if (over) return; over = true; clearTimeout(t); ok({ code, text: j.text, stopped: !!j.stopped }); }; const t = setTimeout(() => { killTree(child); end(-1); }, ms); child.on('close', (c) => end(c ?? -1)); child.on('error', (e) => { j.text = e.message; end(-1); }); });
  j.stop = () => { j.stopped = true; killTree(child); };
  j.code = (s) => { if (kind !== 'login' || j.sent || !codeOk(s)) return false; j.sent = true; child.stdin.write(String(s).trim() + '\n'); return true; };
  return j;
}
const run = (kind, bin, args, o) => { const c = command(bin, args); return job(kind, c.file, c.args, { ...o, env: c.env, raw: c.raw }); };

/** Oficiální instalátor. Testy celé appky ho nikdy nespustí, jen náhradu z CZEK_INSTALL_FAKE. */
function install(id, o) {
  if (process.env.CZEK_INSTALL_FAKE) return run('install', process.env.CZEK_INSTALL_FAKE, [id], o);
  if (process.env.ZDARMA_HIDDEN || !SCRIPT[id]) return null;
  return WIN ? job('install', 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT[id][0]], o) : job('install', 'sh', ['-c', SCRIPT[id][1]], o);
}
module.exports = { install, run, signInUrl, codeOk, script: (id) => SCRIPT[id]?.[WIN ? 0 : 1] || '' };
