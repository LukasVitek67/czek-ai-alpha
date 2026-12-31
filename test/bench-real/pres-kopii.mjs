// Pustí měření přes vlastní skrytou kopii czek-ai (stav uživatele jen čte, viz test/app-replica.js), ne přes appku, kterou uživatel právě má otevřenou:
// 31. 12. 2026 se jeho czek-ai uprostřed měření restartovala kvůli aktualizaci a zbytek běhu byl k ničemu.
//   OPENCODE_BIN=<opencode> ZDARMA_OMNIROUTE_ROOT=<omniroute> node test/bench-real/pres-kopii.mjs node test/bench-real/kurty.mjs . zdarma-max .tmp/bench
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { spawn } from 'node:child_process';
const { makeReplica, launch, killTree, freePort } = createRequire(import.meta.url)('../app-replica.js'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), cmd = process.argv.slice(2); if (!cmd.length) throw new Error('chybí příkaz');
const port = freePort(47251), rep = makeReplica({ sessions: false, uiState: false, ocPort: freePort(43200), cdpPort: freePort(44200) }), f = path.join(rep.ud, 'settings.json'), s = JSON.parse(fs.readFileSync(f, 'utf8'));
fs.writeFileSync(f, JSON.stringify({ ...s, wizardDone: true, shareStats: false, videoDock: false, proxyPort: port })); Object.assign(rep.env, { CZEK_NO_AUTO_UPDATE: '1', ZDARMA_BRIDGE_PORT: String(freePort(47461)), CZEK_KEYS_FILE: path.join(rep.base, 'keys.json') });
const app = launch(rep, process.env.APP_EXE || 'none'), log = () => { try { return fs.readFileSync(path.join(rep.ud, 'zdarma.log'), 'utf8'); } catch { return ''; } }; let code = 1;
try {
  let url = ''; for (let i = 0; i < 240 && !url; i++) { await wait(500); url = (/závod[^\n]*?(http:\/\/127\.0\.0\.1:\d+)/i.exec(log()) || [])[1] || ''; }
  if (!url) throw new Error('kopie nenaběhla: ' + log().slice(-600));
  for (let i = 0; i < 120 && !/\[omniroute\] sync:/.test(log()); i++) await wait(500); await wait(4000); console.log('kopie běží:', url);
  code = await new Promise((ok) => spawn(cmd[0], cmd.slice(1), { stdio: 'inherit', env: { ...process.env, BENCH_URL: url.replace(/\/$/, '') + '/v1', BENCH_USER_DATA: rep.ud } }).on('exit', (c) => ok(c ?? 1)));
} catch (e) { console.error(e.message); } finally { killTree(app); await wait(1500); try { fs.rmSync(rep.base, { recursive: true, force: true, maxRetries: 4, retryDelay: 400 }); } catch {} process.exit(code); }
