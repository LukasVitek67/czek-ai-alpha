// czek-guard: dlouho běžící příkazy (appka, dev server) spustí na pozadí, aby nástroj bash nečekal do limitu.
//
// OpenCode 1.19.5 na Windows čeká, dokud proces na pozadí drží výstup nástroje (známá chyba, opravy jsou jen otevřená
// PR v anomalyco/opencode). Změřeno 15.–17. 11. v relaci uživatele (203 min): 55× spuštění appky (31 min) a 12× dev
// server / tauri dev (7 min), z toho 13× do limitu 120 s, kdy OpenCode celý strom procesů zabil – i s appkou, kterou
// chtěl agent ukázat. Agent psal `cd X && npm run dev > log &` (na pozadí běží celý řetěz a jeho shell drží výstup),
// `cargo run 2>&1 &` nebo appku v popředí. Pokus 19. 11. na skutečném OpenCode: `app &` 40,7 s (než appka skončila),
// `(app) > log 2>&1 < /dev/null &` 0,2 s a appka běží dál.
//
// Guard proto takový příkaz přepíše: celý na pozadí s výstupem do logu, chvíli počká (u `cargo run` na spuštění
// binárky), vrátí konec logu a appka běží dál. Stejný příkaz ve stejné složce nahradí předchozí; appka se navíc
// ukončí před dalším spuštěním/buildem svého projektu a před kopírováním .exe (běžící .exe by jinak zamklo soubor:
// „Access is denied (os error 5)“). Dev servery nic nezamykají – backend a frontend smí běžet zároveň.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';

const LONG = [
  /\bcargo\s+(?:\+\S+\s+)?run\b/,
  /\b(?:cargo\s+)?tauri\s+dev\b/,
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|preview|watch|tauri(?::dev|\s+dev))\b/,
  /\bnpx\s+(?:--yes\s+|-y\s+)?(?:vite|serve|http-server|live-server|electron|nodemon|tauri\s+dev)\b/,
  /(?:^|[;&|(]\s*)vite(?:\s+(?:dev|serve|preview))?\s*(?:$|[;&|)])/,
  /\belectron\s+\./,
  /\bpython3?\s+-m\s+http\.server\b/,
  /\b(?:flask\s+run|uvicorn|gunicorn|nodemon)\b/,
];
// .exe, které nejsou appka (nástroje) a krátké dotazy na verzi/nápovědu
const NOT_APP_EXE = /^(?:bash|sh|cmd|powershell|pwsh|node|git|cargo|rustc|rustup|npm|npx|python3?|py|pip|where|taskkill|tasklist|choco|winget|code|rg|curl|tar|7z|ffmpeg|ffprobe|explorer)\.exe$/i;
const QUERY = /\s--?(?:version|help|V|h)\b|\s(?:build|test|check|clippy|fmt|install|lint)\b(?!\S)/;
const LAUNCHER = /^(?:start|start-process|saps|explorer(?:\.exe)?)$/i;

// Spuštění appky = .exe NA MÍSTĚ PŘÍKAZU (ne cesta k .exe kdekoli v řetězci). Živě 20. 11. (FurryBee, 0.15.21–23):
// starý vzor bral i `cp …/FurryBee.exe "C:\…\Desktop\FurryBee.exe"` a `ls -la …FurryBee.exe` → 5× kopírování „na
// pozadí“ místo výsledku a agent kopíroval dokola; a naopak `"…/FurryBee.exe" 2>&1 & sleep 3; ps aux | grep -i
// furrybee` vyřadilo pravidlo „obsahuje grep = jen čtení“ → 4× visení do limitu 120 s (přes 8 min).
/** Rozdělí příkaz na jednoduché příkazy podle ; && || | & ( ) a nového řádku (mimo uvozovky; 2>&1 a &> ne). */
function splitCommands(c) {
  const segs = [];
  let q = null; let s = 0;
  const push = (e) => { const raw = c.slice(s, e); const t = raw.trim(); if (t) { const st = s + raw.indexOf(t); segs.push({ text: t, start: st, end: st + t.length }); } };
  for (let i = 0; i < c.length; i++) {
    const ch = c[i];
    if (q) { if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === '&' && (c[i - 1] === '>' || c[i + 1] === '>')) continue;
    if ('\n;|&()'.includes(ch)) { push(i); s = i + 1; }
  }
  push(c.length);
  return segs;
}
const words = (t) => [...String(t).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

/** Spouští příkaz appku (.exe)? → { seg: { text, start, end }, exe } nebo null. */
export function findLaunch(command) {
  const c = String(command || '');
  for (const seg of splitCommands(c)) {
    let w = words(seg.text);
    while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w.shift(); // VAR=hodnota příkaz
    if (/^(?:nohup|exec|env|time)$/.test(w[0] || '')) w.shift();
    // powershell -c "& .\X.exe" / "Start-Process X.exe" → skript uvnitř
    if (/^(?:powershell|pwsh)(?:\.exe)?$/i.test(w[0] || '')) {
      const script = w.slice(1).filter((x) => !/^-/.test(x)).pop();
      if (script && findLaunch(script)) return { seg, exe: findLaunch(script).exe };
      continue;
    }
    if (/^cmd(?:\.exe)?$/i.test(w[0] || '') && /^\/{1,2}c$/i.test(w[1] || '')) w = w.slice(2);
    if (LAUNCHER.test(w[0] || '')) { w.shift(); while (w.length && (w[0] === '' || (/^[-/]/.test(w[0]) && !/\.exe$/i.test(w[0])))) w.shift(); }
    const exe = w[0] || '';
    if (!/\.exe$/i.test(exe) || NOT_APP_EXE.test(exe.split(/[\\/]/).pop())) continue;
    if (QUERY.test(' ' + w.slice(1).join(' '))) continue;
    return { seg, exe };
  }
  return null;
}

/** Příkaz na pozadí jen do konce spuštění appky: modelovy `& sleep 3; ps aux | grep …` / `jobs` / `cat log` za ním
 * pryč (guard sám počká a vrátí konec výstupu; podshell by navíc po `ps` skončil a appku by pak nešlo ukončit). */
function launchBody(c, launch) {
  let b = c.slice(0, launch.seg.end);
  // neuzavřené „(“ z oříznutého `( app & …)` pryč (mimo uvozovky)
  const open = []; let q = null;
  for (let i = 0; i < b.length; i++) {
    const ch = b[i];
    if (q) { if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") q = ch;
    else if (ch === '(') open.push(i);
    else if (ch === ')') open.pop();
  }
  for (const i of open.reverse()) b = b.slice(0, i) + b.slice(i + 1);
  return b.replace(/\s*&\s*$/, '').trim();
}
// Co zamyká soubory: appka (.exe, cargo run, tauri, electron) – vedle jejího PID se zapíše .app se složkami projektu
const APP_RUN = /\bcargo\s+(?:\+\S+\s+)?run\b|\btauri(?:\s+|:)dev\b|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?tauri\b|\bnpx\s+(?:--yes\s+|-y\s+)?electron\b|\belectron\s+\./;
const APP_BUILD = /\bcargo\s+(?:\+\S+\s+)?(?:build|run|tauri)\b|\btauri(?:\s+|:)(?:build|dev)\b|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?tauri\b/;
const NPM_SCRIPT = /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(dev|start|serve|preview|watch|build)\b/;
// kopírování/přesun/mazání se týká zámku jen u .exe/.dll a výstupních složek sestavení
const FILE_OP = /(?:^|[\s"'&])(?:cp|mv|rm|rmdir|copy|move|del|erase|robocopy|xcopy|Copy-Item|Move-Item|Remove-Item)\s/i;
const LOCKABLE = /\.(?:exe|dll)\b|(?:^|[\s"'=\\/])(?:target|dist|build|out|release|win-unpacked)(?=$|[\s"'\\/*])/i;

const norm = (p) => {
  let s = String(p).replace(/^["']|["']$/g, '').replace(/\\ /g, ' ').replace(/\\/g, '/');
  if (process.platform === 'win32') s = s.replace(/^\/([a-z])(?=\/|$)/i, '$1:'); // /c/x z Git Bash
  return s.replace(/(?<=.)\/+$/, '');
};
const absolute = (p) => /^(?:[a-z]:)?\//i.test(p);
/** Složka, ve které příkaz běží (cwd + cd uvnitř); null = nevíme. */
function workDir(command, cwd) {
  if (/--(?:manifest-path|prefix)\b/.test(command)) return null;
  let d = cwd ? norm(cwd) : null;
  for (const { text } of splitCommands(command)) {
    const m = /^(?:cd|pushd|Set-Location)\s+(?:\/d\s+)?("[^"]*"|'[^']*'|(?:\\ |\S)+)/i.exec(text);
    if (!m) continue;
    const t = norm(m[1]);
    d = /[$%`]|^~|^-$/.test(t) ? null : absolute(t) ? path.posix.normalize(t) : d && path.posix.join(d, t);
  }
  return d;
}
/** Spouští npm skript desktopovou appku (tauri/electron)? null = package.json nejde přečíst. */
function desktopScript(command, dir) {
  const m = NPM_SCRIPT.exec(command);
  if (!m) return false;
  if (!dir) return null;
  try { return /\b(?:tauri|electron)/.test(JSON.parse(fs.readFileSync(dir + '/package.json', 'utf8')).scripts?.[m[1]] || ''); } catch { return null; }
}
const isApp = (command, dir) => !!findLaunch(command) || APP_RUN.test(command) || desktopScript(command, dir) === true;
function appDirs(command, dir) {
  const exe = norm(findLaunch(command)?.exe || '');
  const exeDir = !exe.includes('/') ? null : absolute(exe) ? path.posix.dirname(exe) : dir && path.posix.join(dir, path.posix.dirname(exe));
  return [dir, exeDir].filter(Boolean);
}
const inside = (a, b) => a === b || a.startsWith(b + '/');
const sameProject = (at, dirs) => !at || !dirs.length || dirs.some((d) => inside(d.toLowerCase(), at.toLowerCase()) || inside(at.toLowerCase(), d.toLowerCase()));

/** PID soubory appek této relace, jejichž soubory příkaz potřebuje. Neznámá složka = raději ukončit. */
function lockHolders(command, cwd, sess) {
  const anyApp = splitCommands(command).some(({ text }) => FILE_OP.test(text) && LOCKABLE.test(text));
  const at = workDir(command, cwd);
  const npmBuild = NPM_SCRIPT.exec(command)?.[1] === 'build' && desktopScript(command, at) !== false;
  if (!anyApp && !npmBuild && !APP_BUILD.test(command) && !isApp(command, at)) return [];
  const dir = DIR();
  let metas = [];
  try { metas = fs.readdirSync(dir).filter((f) => f.startsWith(sess + '-') && f.endsWith('.app')); } catch {}
  return metas.filter((f) => {
    if (anyApp) return true;
    let dirs = [];
    try { dirs = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch {}
    return sameProject(at, dirs);
  }).map((f) => sh(path.join(dir, f.replace(/\.app$/, '.pid'))));
}

const DIR = () => path.join(os.tmpdir(), 'czek-run');

/** Výstupy příkazů ukládáme do dvou dočasných složek mimo projekt. OpenCode se na ně ptalo uživatele („přístup mimo projekt“),
 *  i když o ně agent nežádal, a práce stála (nováček 25. 12. 2026). Povolí se jen tyhle dvě, vlastní pravidlo uživatele zůstane. */
export function allowOwnDirs(cfg, tmp = os.tmpdir()) {
  const p = cfg?.permission, ext = p?.external_directory;
  if (!cfg || typeof p === 'string' || typeof ext === 'string') return false;
  let real = tmp; try { real = fs.realpathSync.native(tmp); } catch { /* složka není */ }
  const own = Object.fromEntries([...new Set([tmp, real])].flatMap((d) => ['czek-run', 'czek-out'].map((n) => [path.join(d, n, '*'), 'allow'])));
  cfg.permission = { ...p, external_directory: { ...ext, ...own } };
  return true;
}
// Ukončení spuštěného příkazu: Git Bash spouští programy tak, že ve stromu procesů Windows NEJSOU potomky podshellu
// (ověřeno 19. 11.: `taskkill /T` na podshell `npm run dev` nechal appku běžet). Strom se proto projde přes tabulku
// procesů MSYS (`ps`: PID, PPID, WINPID) a od každého nalezeného procesu se zabije strom Windows (`taskkill /T` –
// procesy spuštěné nativně, např. node z npm). V souboru je „msys_pid:win_pid“ a zabije se jen, když PID pořád
// patří stejnému procesu (jinak by se po letech mohl trefit cizí proces se stejným číslem).
const KILL_FN = [
  'czek_kill() {',
  '  local p="${1%%:*}" w0="${1##*:}" all chg c w',
  '  [ -n "$p" ] && [ "$(cat /proc/$p/winpid 2>/dev/null)" = "$w0" ] || return 0',
  '  all=" $p "; chg=1',
  '  while [ $chg = 1 ]; do chg=0',
  // MSYS (Git Bash): `ps` = PID PPID … s hlavičkou; Linux/macOS: `ps -eo pid=,ppid=` (výchozí `ps` tam má ve 2. sloupci
  // TTY, potomci se nenašli a zabil se jen obal na pozadí – appka běžela dál, oc-launch na Linuxu padal 6. 12.)
  '    for c in $({ if [ -e /proc/$p/winpid ]; then ps | sed \'s/^[^0-9]*//\' | awk \'NR>1\'; else ps -eo pid=,ppid=; fi; } | awk -v l="$all" \'index(l, " "$2" ") && !index(l, " "$1" ") {print $1}\'); do all="$all$c "; chg=1; done',
  '  done',
  '  for c in $all; do w=$(cat /proc/$c/winpid 2>/dev/null); [ -n "$w" ] && taskkill //F //T //PID "$w" >/dev/null 2>&1; done',
  '  for c in $all; do kill -9 "$c" 2>/dev/null; done',
  '}',
].join('\n');
const killPids = (files) => `${KILL_FN}\nfor f in ${[...new Set(files)].map(q).join(' ')}; do [ -f "$f" ] && czek_kill "$(cat "$f")"; rm -f "$f"; done`;
const sh = (p) => p.replace(/\\/g, '/');
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const short = (s) => createHash('sha1').update(String(s)).digest('hex').slice(0, 10);

// Jednorázový CLI `cargo run` (př. `cargo run --quiet -- "query" -n 5 | tail -25`) nesmí jít na pozadí:
// model čeká na stdout hned v odpovědi nástroje (22. 12. 2026: 4× unesen `ddg-rs` na pozadí).
const ONE_SHOT_CARGO = /\bcargo\s+(?:\+\S+\s+)?run\b[^\n;&]*(?:\|\s*(?:head|tail|grep|rg|wc|jq|sed|awk|cut|sort|uniq|cat|tr|tee|python3?|node)\b|--(?:help|version)\b|-q(?:uiet)?\b[^\n;&]*--(?:\s|$)|--quiet\b[^\n;&]*--(?:\s|$))/i;

/** Je příkaz dlouho běžící (appka, dev server)? Krátké dotazy (--version, build, test…) ne. */
export function isLongRunning(command) {
  const c = String(command || '');
  if (!c.trim() || /czek-run\//.test(c)) return false; // už přepsaný
  if (findLaunch(c)) return true; // appka (.exe na místě příkazu), i když za ní model kontroluje `ps | grep`
  if (!LONG.some((re) => re.test(c))) return false;
  if (ONE_SHOT_CARGO.test(c) && !/&\s*$/.test(c.trim()) && !/\b(?:tauri|server|serve|dev|watch)\b/i.test(c)) return false;
  if (QUERY.test(c) && !/\bcargo\s+(?:\+\S+\s+)?run\b/.test(c)) return false;
  return true;
}

// Vlastní server: `node server.js`, `python app.py`, `sh spust.sh`. Z příkazu se to nepozná, jen ze souboru. Terminal-Bench 1. 1. 2027: model spustil
// server svým skriptem a čekal 120 s, než ho limit i s výsledkem ukončil. Jen když je spuštění posledním příkazem a běží v popředí (nebo s `&` na
// konci): `node server.js & sleep 1; curl …; kill` si model hlídá sám. Skript, který server sám zavře (testy), není dlouhý. CZEK_SCRIPT_SERVER=0 vypne.
const RUNS_FILE = /^(?:(?:\w+=\S*|nohup|exec|sudo)\s+)*(?:(node|python3?|py|sh|bash)(?:\.exe)?\s+((?:-[A-Za-z][\w-]*\s+)*))?("[^"]+"|'[^']+'|(?:\\ |[^\s;&|<>"'])+)((?:\s+(?!&)[^\s;&|<>]+)*)((?:\s*\d?>>?\s*(?:&\d|[^\s;&|]+))*)\s*&?\s*$/;
const SERVES = { js: /\.listen\s*\(/, py: /\bserve_forever\s*\(|\bapp\.run\s*\(|\buvicorn\.run\s*\(|\brun_forever\s*\(|\bweb\.run_app\s*\(/ }, ENDS = { js: /\.close\s*\(|\bprocess\.exit\s*\(|\.unref\s*\(|node:test|\bassert\b/, py: /\.shutdown\s*\(|\bsys\.exit\s*\(|\bunittest\b|\bpytest\b|Thread\s*\(/ };
export function runsServer(command, cwd) {
  if (process.env.CZEK_SCRIPT_SERVER === '0') return false;
  const c = String(command || '').trim(), last = splitCommands(c).at(-1); if (!last || /czek-run\/|\btimeout\b/.test(c)) return false;
  const m = RUNS_FILE.exec(c.slice(last.start)); if (!m || /(?:^|\s)--?(?:version|help|check|test|e|c|m)\b/.test(' ' + (m[2] || '') + ' ' + (m[4] || ''))) return false;
  const name = norm(m[3]), ext = /\.([cm]?js|py|sh)$/i.exec(name)?.[1].toLowerCase().replace(/^[cm]js$/, 'js'); if (!ext || (m[1] ? { js: /^node/, py: /^py/, sh: /^(?:sh|bash)/ }[ext].test(m[1]) === false : ext !== 'sh') || /(?:^|[/._-])(?:test|spec)s?(?:[._-]|$)/i.test(path.posix.basename(name))) return false;
  const dir = workDir(c, cwd), file = absolute(name) ? name : dir && path.posix.join(dir, name); if (!file) return false;
  let text; try { const real = file.replace(/^\/([a-z])\//i, process.platform === 'win32' ? '$1:/' : '/$1/'); if (fs.statSync(real).size > 200_000) return false; text = fs.readFileSync(real, 'utf8'); } catch { return false; }
  if (ext !== 'sh') return SERVES[ext].test(text) && !ENDS[ext].test(text);
  return text.split(/\r?\n/).some((l) => !/^\s*#/.test(l) && !/&\s*$/.test(l) && !/\btimeout\b/.test(l) && isLongRunning(l));
}

// `python -m http.server` se na Windows tiše posadí i na port, na kterém už běží jiný program (oba pak dostávají cizí dotazy), a poslouchá
// do celé sítě. 30. 12. 2026 tak agent obsadil port jiného serveru uživatele. Proto jen na tomhle počítači a jen na volném portu.
const PY_HTTP = /(\bpy(?:thon)?[\d.]*(?:\.exe)?\s+(?:-\w\s+)*-m\s+http\.server\b)((?:[ \t]+(?:--?[\w-]+(?:[= ][^\s;&|<>]+)?|\d+))*)/;
export function safeServer(body) {
  const m = PY_HTTP.exec(body); if (!m) return { body, guard: '' };
  const args = m[2], port = (args.replace(/--?[a-z][\w-]*[= ][^\s;&|<>]+/g, ' ').match(/\b\d{2,5}\b/) || ['8000'])[0];
  const bound = /(?:^|\s)(?:--bind|-b)\b/.test(args) ? body : body.slice(0, m.index) + m[1] + args + ' --bind 127.0.0.1' + body.slice(m.index + m[0].length);
  return { body: bound, guard: `if (exec 3<>/dev/tcp/127.0.0.1/${port}) 2>/dev/null; then echo "[czek-guard] Port ${port} is already used by another running program, so this server was NOT started. Pick a different free port and use it in the URLs too."; exit 98; fi` };
}

/**
 * Přepíše dlouho běžící příkaz na spuštění na pozadí. Vrací { command, log, note } nebo null.
 * @param {string} command původní příkaz
 * @param {{session?: string, cwd?: string, waitS?: number}} o
 */
export function backgroundize(command, o = {}) {
  if (!isLongRunning(command) && !runsServer(command, o.cwd)) return null;
  const dir = DIR();
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  const sess = short(o.session || 'x');
  const launch = findLaunch(command);
  // koncový & už nechceme, na pozadí jde celý příkaz; u appky jen do jejího spuštění
  const body = launch && !LONG.some((re) => re.test(command)) ? launchBody(String(command), launch) : String(command).replace(/\s*&\s*$/, '').trim();
  // klíč bez přesměrování: „npm run dev“ a „npm run dev > dev.log“ je tentýž server
  const key = short((o.cwd || '') + '|' + body.replace(/\s*\d?>>?&?\s*("[^"]*"|'[^']*'|[^\s;&|]+)/g, '').replace(/\s+/g, ' ').trim());
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const log = sh(path.join(dir, `${sess}-${key}-${stamp}.log`));
  const pidf = sh(path.join(dir, `${sess}-${key}.pid`));
  const stop = [pidf, ...lockHolders(String(command), o.cwd, sess)];
  const at = workDir(String(command), o.cwd);
  if (isApp(body, at)) { try { fs.writeFileSync(path.join(dir, `${sess}-${key}.app`), JSON.stringify(appDirs(body, at))); } catch {} }
  const cargoRun = /\bcargo\s+(?:\+\S+\s+)?run\b/.test(body);
  const exe = !cargoRun && !!launch && !LONG.some((re) => re.test(body));
  // limit nástroje bash je 120 s – čekání musí skončit hodně dřív. cargo run: smyčka se ukončí hned, jak log ukáže
  // „Running `" (binárka běží); 25 s je jen strop pro studený překlad – pak vrátí „běží na pozadí (překládá se)",
  // neblokuje a nehrozí 120s kill (měřeno 20. 11.: studený `cargo run` visel ~105 s a OpenCode ho zabil).
  // dev server: do adresy (ready/localhost); appka (.exe): 6 s stačí na pád při startu.
  const waitS = o.waitS ?? (cargoRun ? 25 : exe ? 6 : 15);
  const ready = cargoRun ? "'Running `'" : "'ready|listening|localhost:|127\\.0\\.0\\.1:|Local:|started server|compiled'";
  const server = safeServer(body);
  // Server k náhledu skončí s appkou (stopServers), spuštěný program uživatele běží dál.
  if (!launch && !cargoRun && !isApp(body, at) && process.env.CZEK_APP_PID) { try { fs.writeFileSync(path.join(dir, `${sess}-${key}.srv`), process.env.CZEK_APP_PID); } catch {} }
  const lines = [
    killPids(stop),
    ...(server.guard ? [server.guard] : []),
    `( ${server.body}`,
    `) > ${q(log)} 2>&1 < /dev/null &`,
    `czek_pid=$!`,
    `echo "$czek_pid:$(cat /proc/$czek_pid/winpid 2>/dev/null)" > ${q(pidf)}`,
    `czek_i=0; while [ $czek_i -lt ${waitS} ]; do sleep 1; czek_i=$((czek_i+1)); kill -0 $czek_pid 2>/dev/null || break;` +
      (exe ? '' : ` if grep -qiE ${ready} ${q(log)} 2>/dev/null; then sleep ${cargoRun ? 4 : 1}; break; fi;`) + ' done',
    `if kill -0 $czek_pid 2>/dev/null; then echo "[czek-guard] běží na pozadí (zůstane spuštěné) – výstup: ${log}"; else wait $czek_pid; czek_rc=$?; rm -f ${q(pidf)}; echo "[czek-guard] skončilo s kódem $czek_rc"; fi`,
    `echo "--- posledních 60 řádků výstupu:"; tail -n 60 ${q(log)} 2>/dev/null`,
  ];
  const note = `czek-guard ran this long-running command in the background so the bash tool does not hang until its timeout (OpenCode on Windows waits for background processes, and a timeout kills the app). It keeps running; its full output is in ${log} (check with: tail -n 80 "${log}"). Running the same command in the same folder again replaces it; a desktop app is also stopped before its project is rebuilt or relaunched and before .exe/.dll or build output files are copied, moved or deleted, so they are never locked. Other dev servers keep running. Do not run it again just to see output.`;
  return { command: lines.join('\n'), log, note };
}

/** Potřebuje-li příkaz soubor zamčený appkou spuštěnou guardem v téže relaci, ukončí ji před ním. Vrací příkaz nebo null. */
export function releaseLocks(command, o = {}) {
  const c = String(command || '');
  if (!c.trim() || /czek-run\//.test(c)) return null;
  const pids = lockHolders(c, o.cwd, short(o.session || 'x')).filter((f) => fs.existsSync(f));
  return pids.length ? `${killPids(pids)}\n${c}` : null;
}

/** Skript, který ukončí servery spuštěné touhle appkou (dev server, náhled webu); null = žádný neběží. Bez něj běžely dál a držely port i složku. */
export function stopServers(owner) {
  const dir = DIR(), files = [];
  try {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.srv'))) {
      const p = path.join(dir, f); try { if (fs.readFileSync(p, 'utf8') !== String(owner)) continue; fs.rmSync(p, { force: true }); } catch { continue; }
      const pid = p.slice(0, -4) + '.pid'; if (fs.existsSync(pid)) files.push(sh(pid));
    }
  } catch {}
  return files.length ? killPids(files) : null;
}

/** Staré logy (> 2 dny) pryč. */
export function pruneLogs() {
  const dir = DIR();
  try {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      try { if (Date.now() - fs.statSync(p).mtimeMs > 2 * 86400e3) fs.rmSync(p, { force: true }); } catch {}
    }
  } catch {}
}
