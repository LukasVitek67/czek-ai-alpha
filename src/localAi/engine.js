'use strict';
// Jeden běžící llama-server: spuštění, čekání na model, ústup při nedostatku paměti, konec. Klíč jde prostředím, ne příkazovou řádkou.
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

const OOM = /out of (?:device |host )?memory|OutOf(?:Device|Host)Memory|failed to (?:allocate|fit)|unable to allocate|insufficient memory|bad_alloc|cannot allocate/i;
const NO_DLL = new Set([3221225781, 3221225785, -1073741515, -1073741511]); // 0xC0000135 chybí knihovna, 0xC0000139 nesedí verze
const VC = 'https://aka.ms/vs/17/release/vc_redist.x64.exe';

const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const wait = (ms, signal) => new Promise((resolve, reject) => { const t = setTimeout(resolve, ms); signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true }); });

function killTree(pid, platform = process.platform) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    if (platform === 'win32') execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve());
    else { try { process.kill(pid, 'SIGTERM'); } catch {} resolve(); }
  });
}

/** Proč se motor nerozběhl, lidsky. */
function whyFailed(code, tail) {
  if (NO_DLL.has(code)) return { code: 'dll', message: `V počítači chybí Microsoft Visual C++. Nainstaluj ho z ${VC} a zkus to znovu.`, en: `Microsoft Visual C++ is missing. Install it from ${VC} and try again.` };
  if (OOM.test(tail)) return { code: 'memory', message: 'Model se nevešel do paměti.', en: 'The model did not fit into memory.' };
  const line = tail.split('\n').filter((l) => /error|failed|invalid|unknown/i.test(l)).at(-1)?.replace(/^\S+ [EWI] /, '').trim().slice(0, 200);
  return { code: 'start', message: `Motor se nespustil${line ? ': ' + line : ` (kód ${code}).`}`, en: `The engine did not start${line ? ': ' + line : ` (code ${code}).`}` };
}
const fail = (w) => Object.assign(new Error(w.message), w);

/**
 * @param {{ exe, args: (port) => string[], key, logFile, spawnFn?, fetchFn?, limitMs?, signal?, onExit?: (code) => void }} o
 * @returns {Promise<{ port, pid, stop, alive, props }>}
 */
async function startServer(o) {
  const { exe, key, logFile, spawnFn = spawn, fetchFn = fetch, limitMs = 10 * 60000, signal } = o, port = await freePort();
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:LLAMA_|GGML_|CZEK_|ZDARMA_)|(?:API_KEY|TOKEN|SECRET)$/i.test(k)));
  env.LLAMA_API_KEY = key;
  let log = null; if (logFile) { fs.mkdirSync(path.dirname(logFile), { recursive: true }); log = fs.createWriteStream(logFile, { flags: 'w' }); log.on('error', () => {}); }
  const args = o.args(port), child = spawnFn(exe, args, { cwd: path.dirname(exe), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let tail = '', gone = null; log?.write(`${path.basename(exe)} ${args.join(' ')}\n`);
  const take = (c) => { log?.write(c); tail = (tail + c).slice(-12000); };
  child.stdout?.on('data', take); child.stderr?.on('data', take);
  child.on('error', (e) => { gone ??= { code: e.code }; tail += '\n' + e.message; }); child.on('exit', (code) => { gone ??= { code }; log?.end(); if (up) o.onExit?.(code); });
  let up = false; const stop = async () => { up = false; if (!gone) { await killTree(child.pid); for (let i = 0; i < 40 && !gone; i++) await wait(50); } };
  const ask = async (p, ms = 3000) => { try { const r = await fetchFn(`http://127.0.0.1:${port}${p}`, { headers: { authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(ms) }); return r.ok ? await r.json() : null; } catch { return null; } };
  try {
    for (const end = Date.now() + limitMs; ;) {
      signal?.throwIfAborted();
      if (gone) throw fail(whyFailed(gone.code, tail));
      if ((await ask('/health', 2000))?.status === 'ok') break;
      if (Date.now() > end) throw fail({ code: 'slow', message: 'Model se nenačetl včas.', en: 'The model did not load in time.' });
      await wait(250, signal);
    }
  } catch (e) { await stop(); throw e; }
  up = true;
  return { port, pid: child.pid, stop, alive: () => !gone, props: () => ask('/props') };
}

module.exports = { startServer, killTree, whyFailed, freePort, OOM };
