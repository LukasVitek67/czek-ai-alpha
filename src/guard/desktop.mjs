// Projekty desktopových appek (Tauri, Electron). Z chatů uživatele 20.–24. 12. 2026 (prohlížeč v Tauri):
//  - „taby se nedají přesouvat“ 3× během dvou dnů: přetahování HTML5 v Tauri na Windows skutečnou myší nefunguje, ale
//    umělé události i náhled v Chromu tvrdily, že ano → dragNote() hned při zápisu souboru,
//  - 57 sestavení za 14 dní = 157 min, často kvůli změně barvy → BuildClock: po dlouhém sestavení říct o vývojové verzi,
//  - „hotovo“ bez pohledu na okno → DeskTurn: upravené okno, na které se nikdo nepodíval → jednou výzva,
//  - ladicí port, který agent zapnul kvůli testu, zůstal v appce uživatele natrvalo → portNote().
// CZEK_DESKTOP=0 vypne. Okno samo otevírá nástroj browser (open app=…, src/browserApp.js).
import fs from 'node:fs';
import path from 'node:path';

const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const TAURI = ['tauri.conf.json', 'tauri.conf.json5', 'Tauri.toml'];
const cache = new Map(); // složka → { at, r }

/** Projekt desktopové appky, do kterého soubor nebo složka patří → { root, kind, conf? } nebo null. */
export function desktopRoot(p) {
  if (!p) return null;
  let d = path.resolve(p);
  try { if (!fs.statSync(d).isDirectory()) d = path.dirname(d); } catch { d = path.dirname(d); }
  const from = d; const hit = cache.get(from);
  if (hit && Date.now() - hit.at < 30000) return hit.r;
  let r = null;
  for (let i = 0; i < 9 && !r; i++) {
    const conf = TAURI.map((f) => path.join(d, 'src-tauri', f)).find(isFile);
    if (conf) r = { root: d, kind: 'tauri', conf };
    else if (path.basename(d) === 'src-tauri') { const c = TAURI.map((f) => path.join(d, f)).find(isFile); if (c) r = { root: path.dirname(d), kind: 'tauri', conf: c }; }
    if (!r && isFile(path.join(d, 'package.json'))) { try { const j = JSON.parse(read(path.join(d, 'package.json'))); if ({ ...j.dependencies, ...j.devDependencies }.electron && j.name !== 'czek-ai') r = { root: d, kind: 'electron' }; } catch {} }
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  cache.set(from, { at: Date.now(), r }); if (cache.size > 300) cache.delete(cache.keys().next().value);
  return r;
}

/** Hodnota pro browser open app=…: cesta od složky chatu, jinak celá. */
export const appArg = (dir, root) => { const r = path.relative(dir || root, root).replace(/\\/g, '/'); return !r ? '.' : /^\.\.|^[a-z]:/i.test(r) ? root.replace(/\\/g, '/') : r; };

/** Model poprvé sáhl na soubor desktopové appky: umí si její okno otevřít a ovládat. Bez toho ho skutečný model (24. 12. 2026,
 *  test/bench-real/desk.mjs) spustil přes bash, hledal ho v procesech a nakonec nevyzkoušel nic. */
export const hintNote = (d, dir) => `czek-ai: this is a desktop app (${d.kind === 'tauri' ? 'Tauri' : 'Electron'}) and you can operate its real window: browser open app="${appArg(dir, d.root)}", then browser act ref=@e1 do=click|drag|fill with real mouse and keyboard. If the user reports that something in the window does not work, reproduce it there first, then fix it and repeat the same steps there.`;
const START = /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:start|dev|electron(?::[\w-]+)?|tauri\s+dev)\b|\b(?:cargo\s+)?tauri\s+dev\b|(?:^|[\s;&|/])electron(?:\.cmd|\.exe)?["']?\s+["']?(?:\.|[a-z]:|\/)/im;
/** Appka spuštěná přes bash: v tom okně model nic neudělá. */
export function startNote(command, { cwd, dir } = {}) {
  if (!START.test(String(command || ''))) return '';
  const d = desktopRoot(commandDir(command, cwd || dir));
  return d ? `czek-ai: you cannot click or type in a window started with bash. browser open app="${appArg(dir, d.root)}" starts the app by itself in a window you can operate.` : '';
}

const written = (args) => [args?.content, args?.newString, args?.new_string, ...(Array.isArray(args?.edits) ? args.edits.map((e) => e?.newString ?? e?.new_string) : [])].filter((x) => typeof x === 'string').join('\n');
const HTML_DRAG = /["'`](?:dragstart|dragover|drop)["'`]|\bon(?:DragStart|DragOver|Drop|dragstart|dragover|drop)\s*=|\bdraggable\s*[=:]\s*["'{]*\s*true|\bon:(?:dragstart|dragover|drop)\b|@(?:dragstart|dragover|drop)\b/;
const DRAG_OFF = /["']?(?:dragDropEnabled|drag-drop-enabled)["']?\s*[:=]\s*false|\.disable_drag_drop_handler\s*\(/;
const PORT = /remote-debugging-port/;

/** Zápis, který v okně Tauri na Windows nikdy nebude fungovat: přetahování HTML5 bez dragDropEnabled: false. */
export function dragNote(file, args, d, platform = process.platform) {
  if (platform !== 'win32' || d?.kind !== 'tauri' || !/\.(?:[cm]?[jt]sx?|html?|svelte|vue|astro)$/i.test(file) || !HTML_DRAG.test(written(args))) return '';
  if (DRAG_OFF.test(read(d.conf)) || rustSources(d).some((f) => DRAG_OFF.test(read(f)))) return '';
  return 'czek-ai: this is HTML5 drag and drop, and in a Tauri window on Windows it does not work with a real mouse: Tauri replaces the WebView2 drop handler, so dragover and drop never reach the page. It still passes with synthetic events and in a normal browser. For moving things inside the window use pointer events (pointerdown with setPointerCapture, pointermove, pointerup). Only if you really need HTML5 drag and drop, set "dragDropEnabled": false for the window in tauri.conf.json (Tauri then stops reporting files dropped from Explorer).';
}
const rustSources = (d) => { const s = path.join(path.dirname(d.conf), 'src'); try { return fs.readdirSync(s).filter((f) => f.endsWith('.rs')).map((f) => path.join(s, f)); } catch { return []; } };

/** Ladicí port natrvalo v appce: kdokoli na počítači ji pak může ovládat a číst její data. */
export function portNote(file, args, d) {
  if (!d || !PORT.test(written(args)) || /\.(?:md|txt|sh|ps1|cmd|bat)$/i.test(file)) return '';
  return 'czek-ai: do not leave remote-debugging-port in the app. Every program on the computer could then control the window and read its data. You do not need it for testing: browser open app=… opens the port only for its own test run. Remove it from this file.';
}
/** Zůstal port v nastavení projektu? → soubor (relativně), nebo ''. */
export const portLeft = (d) => (d?.kind === 'tauri' && PORT.test(read(d.conf)) ? path.relative(d.root, d.conf).replace(/\\/g, '/') : '');

const RELEASE = /\btauri\s+build\b|\bcargo\s+(?:\+\S+\s+)?build\b[^\n;&|]*\s(?:--release|-r)\b|\belectron-builder\b|\belectron-forge\s+(?:make|package)\b|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dist|package|make|tauri\s+build)(?::[\w-]+)?\b/;
const mins = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`; };

/** Kde se příkaz spustí: `cd X && …` nebo --manifest-path, jinak složka volání. */
export function commandDir(command, cwd) {
  const c = String(command || '');
  const m = /(?:^|[\n;&|(]\s*)cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/.exec(c) || /--manifest-path[= ](?:"([^"]+)"|'([^']+)'|(\S+))/.exec(c);
  let t = m ? m[1] || m[2] || m[3] : '';
  if (process.platform === 'win32') t = t.replace(/^\/([a-z])(?=\/|$)/i, '$1:');
  return path.resolve(cwd || process.cwd(), t);
}

/** Dlouhá vydávací sestavení v chatu: po prvním a pak po každém třetím říct, že na vyzkoušení změny není potřeba. */
export class BuildClock {
  constructor(minMs = 60000) { this.minMs = minMs; this.m = new Map(); }
  after(sid, command, ms, { cwd, dir } = {}) {
    if (!RELEASE.test(String(command || '')) || !(ms >= this.minMs)) return '';
    const d = desktopRoot(commandDir(command, cwd || dir));
    if (!d) return '';
    const s = this.m.get(sid) || { n: 0, ms: 0 }; s.n++; s.ms += ms;
    this.m.set(sid, s); if (this.m.size > 200) this.m.delete(this.m.keys().next().value);
    if (s.n !== 1 && s.n % 3) return '';
    const live = d.kind === 'tauri' ? 'runs the development version: changes in the HTML/CSS/JS show up in the open window within a second, Rust changes recompile much faster than a release build' : 'starts the app straight from the source in seconds';
    return `czek-ai: this release build took ${mins(ms)}${s.n > 1 ? ` (${s.n} in this chat, ${mins(s.ms)} together)` : ''}. You do not need one to see or test a change: browser open app="${appArg(dir, d.root)}" ${live}. Finish and check all changes there, then build once for the user.`;
  }
}

const FRONT = /\.(?:html?|css|scss|less|[cm]?[jt]sx?|svelte|vue|astro)$/i;
const NOT_WINDOW = /(?:^|[\\/])(?:tests?|__tests__|e2e|scripts?|tools?|node_modules|dist|target|build)[\\/]|\.(?:test|spec|config)\.[cm]?[jt]sx?$/i;

/** Kolo od zprávy uživatele: upravilo se okno appky a podíval se na něj potom někdo? */
export class DeskTurn {
  constructor() { this.m = new Map(); }
  start(sid) { this.m.delete(sid); }
  edited(sid, file, d) {
    if (!d || !FRONT.test(file) || NOT_WINDOW.test(path.relative(d.root, file))) return;
    this.m.set(sid, { ...d, file, seen: false, asked: this.m.get(sid)?.asked || false });
    if (this.m.size > 200) this.m.delete(this.m.keys().next().value);
  }
  /** Skutečné okno: browser napojený na appku, nebo look. live = okno otevřené už před úpravou: nový vzhled v něm má jen
   *  `tauri dev`, Electron ho načte až po dalším otevření. */
  looked(sid, live = false) { const t = this.m.get(sid); if (t && !(live && t.kind === 'electron')) t.seen = true; }
  /** Text výzvy na konci odpovědi, nebo ''. Jednou za zprávu uživatele. */
  due(sid, dir) {
    const t = this.m.get(sid);
    if (!t || t.seen || t.asked) return '';
    t.asked = true;
    return deskText(t, dir);
  }
}
export const DESK_PREFIX = 'czek-ai: you changed the window of a desktop app';
const deskText = (t, dir) => {
  const left = portLeft(t);
  return `${DESK_PREFIX} (${path.relative(t.root, t.file).replace(/\\/g, '/')}), but nobody has looked at it running since the last change. Open it with browser open app="${appArg(dir, t.root)}" and do there exactly what the user asked for, with real input: click it, drag it, type into it. Fix what does not work, check it again and then tell the user what you saw. If the app cannot run here, say that you could not check it.${left ? ` Also remove remote-debugging-port from ${left}: it lets any program on the computer control the app.` : ''}`;
};

const ACTION_Q = /^\s*(?:(?:please|now|then|first|try to)\s+)*(?:click|double-?click|press|tap|type|enter|drag|scroll|hover|open|close|switch|select|navigate|go to|klikn|stiskn|napi[sš]|p[rř]et[aá]hn|otev[rř]i|p[rř]epn)/iu;
/** look jen fotí: otázka „Click on the Images tab“ (3× v chatu uživatele) se nikdy neprovede. */
export function lookActionNote(question, { app = '' } = {}) {
  if (!ACTION_Q.test(String(question || ''))) return '';
  return `NOTE: look only takes a picture. Nothing was clicked, typed or opened, so this shows the window as it was. To operate a Tauri or Electron app use the browser tool: ${app ? `browser open app="${app}"` : 'browser open app="<project folder or .exe>"'}, then browser act ref=… do=click|drag|fill.`;
}
