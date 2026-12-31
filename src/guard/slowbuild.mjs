// Opakovaný ostrý build. Chat uživatele 20.–31. 12. 2026 (Tauri): 185 z 300 minut všech příkazů padlo na zhruba 40 ostrých buildů po pěti
// minutách, většinou jen aby agent viděl úpravu vzhledu. Od druhého pomalého buildu mu hlídač řekne, kolik ho to stálo a čím zkoušet rychle.
const KINDS = [
  ['tauri', /\btauri(?:\.cmd)?\s+build\b(?![^|;&\n]*--debug)/, 'add `--debug --no-bundle` (dev profile, incremental, the frontend is still embedded; the exe lands in target/debug)'],
  ['cargo', /\bcargo\s+(?:build|run|install)\b[^|;&\n]*(?:--release|-r\b)/, 'drop `--release` (incremental dev profile; the exe lands in target/debug)'],
  ['electron', /\b(?:electron-builder|electron-forge\s+make)\b/, 'start the app from source (`npx electron .`) or pack without an installer (`electron-builder --dir`)'],
  ['android', /\bgradlew?(?:\.bat)?\b[^|;&\n]*\b(?:assembleRelease|bundleRelease)\b/, 'build `assembleDebug`'],
  ['flutter', /\bflutter\s+build\b(?![^|;&\n]*--debug)/, 'use `flutter run` with hot reload or `flutter build … --debug`'],
  ['dotnet', /\bdotnet\s+publish\b/, 'use `dotnet build` / `dotnet run`'],
];
const SLOW = 90000;
export const buildKind = (command) => { const c = String(command || ''); return KINDS.find(([, re]) => re.test(c)) || null; };

export class SlowBuilds {
  constructor(slow = SLOW) { this.slow = slow; this.s = new Map(); }
  /** Poznámka k výsledku příkazu, nebo ''. `fresh` = nové zadání uživatele počítadlo nenuluje, jen poznámku povolí znovu. */
  after(sid, command, ms) {
    const k = buildKind(command); if (!k || !(ms >= this.slow)) return '';
    const m = this.s.get(sid) || new Map(); this.s.set(sid, m); if (this.s.size > 100) this.s.delete(this.s.keys().next().value);
    const x = m.get(k[0]) || { n: 0, ms: 0 }; x.n++; x.ms += ms; m.set(k[0], x);
    if (x.n < 2 || (x.n > 3 && x.n % 4)) return ''; // podruhé, potřetí a pak občas
    const total = Math.round(x.ms / 60000);
    return `czek-guard: this release build took ${Math.round(ms / 1000)} s, it is number ${x.n} in this chat (${total} min in total) and the user waits for each one. While you are still changing things, ${k[2]}; it is several times faster and good enough to check behaviour and looks. Changed only HTML, CSS or JS? Check it in the browser tool without any build. Put several changes into one build, and make the release build once, when the user should get the finished app.`;
  }
}
