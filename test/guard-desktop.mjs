// Projekty desktopových appek v czek-guard (src/guard/desktop.mjs): přetahování, které v Tauri na Windows nefunguje,
// ladicí port v appce, dlouhá sestavení, neprohlédnuté okno, look, který neumí klikat. Vzorky z chatů 20.–24. 12. 2026.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { desktopRoot, appArg, dragNote, portNote, portLeft, hintNote, startNote, commandDir, BuildClock, DeskTurn, DESK_PREFIX, lookActionNote } from '../src/guard/desktop.mjs';
import { complaintNote } from '../src/guard/user-signals.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-desk-'));
const w = (f, s) => { const p = path.join(tmp, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p; };
let ok = 0; const t = (n, f) => { f(); ok++; console.log('OK  ', n); };
const conf = w('gui/src-tauri/tauri.conf.json', JSON.stringify({ app: { windows: [{ title: 'X', additionalBrowserArgs: '--disable-gpu --remote-debugging-port=9333' }] } }));
const js = w('gui/src/main.js', ''); w('gui/src-tauri/src/lib.rs', 'fn main() {}');
const js2 = w('gui2/src/main.js', ''); w('gui2/src-tauri/tauri.conf.json', JSON.stringify({ app: { windows: [{ dragDropEnabled: false }] } }));
const el = w('el/renderer/app.tsx', ''); w('el/package.json', JSON.stringify({ devDependencies: { electron: '^43' } }));
const web = w('web/index.html', ''); w('web/package.json', '{"dependencies":{"vite":"1"}}');
const d = desktopRoot(js), d2 = desktopRoot(js2), de = desktopRoot(el);

t('projekt podle souboru, i nového a uvnitř src-tauri; web ne', () => {
  assert.equal(d.kind, 'tauri'); assert.equal(d.root, path.join(tmp, 'gui')); assert.equal(de.kind, 'electron');
  assert.equal(desktopRoot(path.join(tmp, 'gui', 'src', 'nova', 'x.js'))?.root ?? desktopRoot(path.join(tmp, 'gui', 'src'))?.root, d.root);
  assert.equal(desktopRoot(path.join(tmp, 'gui', 'src-tauri', 'src', 'lib.rs')).root, d.root);
  assert.equal(desktopRoot(web), null); assert.equal(desktopRoot(''), null);
  assert.equal(appArg(tmp, d.root), 'gui'); assert.equal(appArg(d.root, d.root), '.'); assert.match(appArg(path.join(tmp, 'web'), d.root), /^[A-Za-z]:?\/|^\//);
});
t('přetahování HTML5 v Tauri na Windows → upozornění; pointer události, obrázek bez tažení, jiný systém, Electron, povolené → nic', () => {
  for (const c of ['el.addEventListener("dragstart", f)', "tab.draggable = true", '<div draggable="true">', '<li draggable={true} onDragOver={x}>', '<div on:drop={x}>', '<div @dragover="x">']) assert.match(dragNote(js, { newString: c }, d, 'win32'), /pointer events/, c);
  for (const c of ['el.addEventListener("pointerdown", startTabDrag)', '<img draggable="false">', 'img.draggable = false', 'const dragged = drop(1)', 'dropdown.open()']) assert.equal(dragNote(js, { newString: c }, d, 'win32'), '', c);
  assert.equal(dragNote(js, { content: 'x.ondrop = 1; "dragstart"' }, d, 'linux'), ''); assert.equal(dragNote(el, { content: '"dragstart"' }, de, 'win32'), '');
  assert.equal(dragNote(js2, { content: '"dragstart"' }, d2, 'win32'), ''); assert.equal(dragNote(path.join(tmp, 'gui', 'README.md'), { content: '"dragstart"' }, d, 'win32'), '');
  assert.match(dragNote(js, { edits: [{ newString: 'a' }, { newString: '"drop"' }] }, d, 'win32'), /setPointerCapture/);
});
t('ladicí port v nastavení appky → odstranit; ve skriptu ne', () => {
  assert.match(portNote(conf, { newString: '"additionalBrowserArgs": "--remote-debugging-port=9333"' }, d), /Remove it from this file/);
  assert.equal(portNote(path.join(tmp, 'gui', 'spust.ps1'), { content: '--remote-debugging-port=9333' }, d), ''); assert.equal(portNote(js, { content: 'x' }, d), '');
  assert.equal(portLeft(d), 'src-tauri/tauri.conf.json'); assert.equal(portLeft(d2), '');
});
t('kde příkaz běží', () => {
  assert.equal(commandDir('cd "gui" && npx tauri build', tmp), path.join(tmp, 'gui')); assert.equal(commandDir('cargo build --release --manifest-path gui/src-tauri/Cargo.toml', tmp), path.join(tmp, 'gui', 'src-tauri', 'Cargo.toml'));
  if (process.platform === 'win32') assert.equal(commandDir('cd /c/x && npm run build', 'D:/y').toLowerCase(), 'c:\\x');
});
t('dlouhé sestavení: po 1. a po každém 3.; krátké, ladicí a cizí projekt ne', () => {
  const b = new BuildClock(); const o = { dir: tmp };
  assert.match(b.after('s', 'cd gui && npx tauri build --no-bundle 2>&1 | tail -5', 290000, o), /took 4 min 50 s\. You do not need one .*app="gui"/);
  assert.equal(b.after('s', 'cd gui && npx tauri build', 290000, o), ''); assert.match(b.after('s', 'cd gui/src-tauri && cargo build --release', 120000, o), /3 in this chat, 11 min 40 s together/);
  assert.equal(b.after('n', 'cd gui && npx tauri build', 20000, o), ''); assert.equal(b.after('n', 'cd gui/src-tauri && cargo build', 200000, o), ''); assert.equal(b.after('n', 'cd web && npm run dist', 200000, o), '');
  assert.match(b.after('e', 'npm run dist', 200000, { dir: tmp, cwd: path.join(tmp, 'el') }), /straight from the source/);
});
t('okno změněné a neprohlédnuté → výzva jednou; po pohledu, po testech a u jiných souborů ne', () => {
  const x = new DeskTurn(); x.edited('s', js, d);
  const s = x.due('s', tmp); assert.ok(s.startsWith(DESK_PREFIX)); assert.match(s, /src\/main\.js.*open app="gui".*remove remote-debugging-port from src-tauri\/tauri\.conf\.json/); assert.equal(x.due('s', tmp), '');
  x.edited('s', js, d); assert.equal(x.due('s', tmp), ''); x.start('s'); x.edited('s', js, d); assert.ok(x.due('s', tmp));
  x.start('s'); x.edited('s', js, d); x.looked('s'); assert.equal(x.due('s', tmp), ''); x.start('s'); x.edited('s', js, d); x.looked('s'); x.edited('s', js, d); assert.ok(x.due('s', tmp));
  x.start('l'); x.edited('l', js, d); x.looked('l', true); assert.equal(x.due('l', tmp), '', 'tauri dev se obnovuje samo'); x.start('l'); x.edited('l', el, de); x.looked('l', true); assert.ok(x.due('l', tmp), 'Electron je potřeba otevřít znovu');
  assert.match(hintNote(d, tmp), /desktop app \(Tauri\).*browser open app="/); assert.match(hintNote(de, tmp), /Electron/);
  for (const c of ['npm start', 'npm run dev', 'npx electron .', 'cargo tauri dev', 'npm run tauri dev', './node_modules/.bin/electron .']) assert.match(startNote(`cd "${c.includes('tauri') ? d.root : de.root}" && ${c}`, { dir: tmp }), /browser open app="/, c);
  for (const c of ['npm test', 'npm run build', 'git log --grep electron', 'ls node_modules/electron']) assert.equal(startNote(`cd "${de.root}" && ${c}`, { dir: tmp }), '', c); assert.equal(startNote('npm start', { dir: os.tmpdir() }), '');
  for (const f of ['src-tauri/src/lib.rs', 'tests/a.js', 'tools/cdp-run.mjs', 'vite.config.js', 'README.md']) { x.start('q'); x.edited('q', path.join(d.root, f), d); assert.equal(x.due('q', tmp), '', f); }
});
t('look: pokyn místo otázky → řekne, že nic neprovedl', () => {
  for (const q of ['Click on the Obrázky tab and tell me', 'Now type "vlak" into the box', 'Klikni na nastavení', 'Please open the settings']) assert.match(lookActionNote(q), /only takes a picture/, q);
  for (const q of ['Is the Images tab clickable-looking?', 'What is on the screen?', 'Does the list fill the window after a click?', 'Je text čitelný?', '']) assert.equal(lookActionNote(q), '', q);
});
t('stížnost v chatu o desktopové appce → vyzkoušet v jejím okně', () => {
  assert.match(complaintNote({ app: 'gui', look: true, browser: true }), /open app="gui".*real clicks, dragging/s); assert.doesNotMatch(complaintNote({ look: true }), /open app=/);
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${ok} OK`);
