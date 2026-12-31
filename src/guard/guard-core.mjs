// czek-guard: plugin OpenCode proti smyčkám a drobení editů. Bez závislostí, jeden soubor.
// Háčky (ověřeno v @opencode-ai/plugin d.ts): tool.execute.before (výjimka = volání se neprovede),
// tool.execute.after (smí upravit výstup, který uvidí model), shell.env.
// Prahy podle OpenClaw / OpenHands / Gemini CLI: stejný vstup = poznámka, stejný vstup I výsledek =
// důraznější poznámka a pak blok. Čítače se po varování nenulují.
// Živý případ 12. 11.: Edit app.rs +1 −1 → cargo check | head -20 → Edit +1 −1 … pořád dokola
// (model vidí jen první chybu, opraví jeden řádek a každý krok posílá celý kontext znovu).
import { createHash } from 'node:crypto';
import path from 'node:path';

const norm = (v, exact = false) => (Array.isArray(v) ? v.map(x => norm(x, exact))
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k], exact)]))
    : typeof v === 'string' && !exact ? v.trim().replace(/\s+/g, ' ') : v);
const hash = (x, exact = false) => createHash('sha1').update(JSON.stringify(norm(x, exact)) || '').digest('hex').slice(0, 12);
const lines = (s) => (typeof s === 'string' && s.length ? s.split('\n').length : 0);

export const DEFAULTS = {
  window: 10, repeat: 3, block: 5, tinyLines: 3, tinyEdits: 3, tinyWindow: 8, checkRepeat: 2,
  failEdits: 3, // tolik nepovedených editů téhož souboru → další edit blok, dokud ho model znovu nepřečte
  turnEdits: 8, // tolik editů téhož souboru od poslední zprávy uživatele → poznámka „přepiš to naráz“
  todoStreak: 3, // tolik todowrite za sebou bez jiné práce → blok
  todoShrink: true, // výstup todowrite zkrátit na potvrzení (celý seznam zpět = smyčka, viz níže)
  loopRun: 3, // tolik zablokovaných volání za sebou = model blok ignoruje → zastavit relaci
  loopTurn: 8, // nebo tolik zablokovaných celkem od poslední zprávy uživatele (proložených něčím jiným)
};
const EDIT_TOOLS = /^(edit|multiedit|apply_patch|write)$/;
const FILE_TOOLS = /^(read|edit|multiedit|apply_patch|write)$/;
const filePathOf = (args) => {
  const f = args?.filePath || args?.file_path || args?.path;
  return typeof f === 'string' ? f : '';
};
// Path identity, not inode identity. OpenCode joins relative edit/write paths
// to the instance directory, and resolves relative read paths there as well.
// Preserve case (including case-sensitive Windows directories) and absolute
// '..' segments: resolving the latter lexically can merge distinct symlink paths.
const win = process.platform === 'win32';
const winDevice = (p) => /^[\\/]{2}[?.][\\/]/.test(p);
const fullRoot = (p) => typeof p === 'string' && (win
  ? !winDevice(p) && /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+(?:[\\/]|$))/i.test(p)
  : path.isAbsolute(p));
const fileOf = (args, directory) => {
  let f = filePathOf(args);
  if (!f) return '';
  // Drive-relative and drive-less rooted Windows paths are ambiguous. Don't
  // invent a drive or rewrite device paths, or look up the filesystem.
  if (win && (winDevice(f) || /^[a-z]:(?![\\/])/i.test(f) || /^[\\/](?![\\/])/.test(f))) return f;
  if (!path.isAbsolute(f) && fullRoot(directory)) f = path.join(directory, f);
  return win && !winDevice(f) ? f.replace(/\\/g, '/').replace(/^[a-z]:/i, d => d.toUpperCase()) : f;
};
// File inputs contain literal code, patch hunks and paths. Only sort object
// keys; never fold whitespace inside those values, even in nested edit arrays.
// A pathless patch is scoped to the instance directory as well.
const callHash = (tool, args, directory) => FILE_TOOLS.test(tool)
  ? hash([tool, args, fileOf(args, directory) || directory], true)
  : tool === 'bash' ? hash([tool, args, directory], true) : hash([tool, args]);
// Shell-specific path resolution belongs to OpenCode, not this heuristic.
const shellCommandKey = (args, directory) =>
  JSON.stringify([directory ?? null, args?.workdir ?? null, args?.command ?? '']);
// Successful outputs and failure messages are separate observations. For file
// tools preserve the literal output, including indentation and line endings.
const resultHash = (tool, kind, text, shellMeta) => FILE_TOOLS.test(tool)
  ? hash([kind, text], true)
  : tool === 'bash' ? hash([kind, text, shellMeta], true)
    : hash(kind === 'error' ? 'ERR ' + text : text);
// Keep only full text digests for the reverse-edit heuristic, not up to 30
// potentially huge old/new source snapshots. JSON encoding preserves lone UTF-16 surrogates.
const textID = (text) => createHash('sha256').update(JSON.stringify(text)).digest('hex');
// Text výjimky z before() – její chybové události se nepočítají jako další selhání.
const OURS = 'Blocked by czek-guard';

// příkazy, u kterých je opakování se stejným vstupem normální (čekání na build, čtení logu)
// Recognize only complete, simple polling commands, not shell fragments.
// A compound command that happens to contain "sleep" can make real changes.
// This is a conservative heuristic, not shell parsing or permission checking.
function isPolling(command) {
  if (typeof command !== 'string' || command.length > 8192 || /[\r\n\u2028\u2029]/.test(command)) return false;
  let c = command.replace(/^[ \t]+|[ \t]+$/g, '');
  const wait = /^sleep[ \t]+([0-9]+(?:\.[0-9]+)?)[smhd]?(?:[ \t]*(?:;|&&)[ \t]*(.+))?$/.exec(c);
  if (wait) {
    if (!Number.isFinite(Number(wait[1])) || Number(wait[1]) <= 0) return false;
    if (!wait[2]) return true;
    c = wait[2];
  }
  // One named literal file; no expansions, shell escapes, globs or arbitrary
  // flags. Quoted paths with spaces include the path emitted by launch.mjs.
  const read = /^(tail|cat)[ \t]+(?:(-(?:n[ \t]*)?[0-9]+|--lines(?:=|[ \t]+)[0-9]+)[ \t]+)?(?:--[ \t]+)?(?:"([\p{L}\p{M}\p{N}._:/,+ -]+)"|'([\p{L}\p{M}\p{N}._:/,+ -]+)'|([\p{L}\p{M}\p{N}._:/,+-]+))(?:[ \t]+2>\/dev\/null)?$/u.exec(c);
  if (!read) return false;
  const file = read[3] ?? read[4] ?? read[5];
  if (!file.trim() || file.startsWith('-')) return false;
  return read[1] === 'tail' || (!read[2] && /\.log$/i.test(file));
}
// kontrola/sestavení, jejíž výstup je uříznutý na pár řádků → model vidí jen první chybu
// Deliberately recognize a small literal command grammar, not arbitrary shell
// source. OpenCode's bash tool can use several shell implementations. Quoted
// arguments, escapes, expansions, comments and compound pipelines stay untouched.
const CHECK_START = /^(?:cargo[ \t]+(?:check|build|clippy|test)|(?:npx[ \t]+)?tsc|npm[ \t]+run[ \t]+(?:build|check|lint|test)|pnpm[ \t]+(?:build|check)|go[ \t]+(?:build|vet)|dotnet[ \t]+build|(?:\.\/)?gradlew?|make)(?=[ \t]|$)/;
const SIMPLE_WORDS = /^[\p{L}\p{M}\p{N}._:/,+=-]+(?:[ \t]+[\p{L}\p{M}\p{N}._:/,+=-]+)*$/u;
const HEAD = /\|[ \t]*head[ \t]+-(?:n[ \t]*)?([0-9]+)[ \t]*$/;
function checkHead(command) {
  if (typeof command !== 'string' || command.length > 8192 || /[\r\n\u2028\u2029]/.test(command)) return null;
  const tail = HEAD.exec(command);
  if (!tail) return null;
  const limit = Number(tail[1]);
  if (!Number.isSafeInteger(limit)) return null;
  let left = command.slice(0, tail.index);
  // Only an ordinary initial cd with one simple path and && is supported.
  // Never interpret quotes or escapes ourselves.
  const cd = /^[ \t]*cd[ \t]+[\p{L}\p{M}\p{N}._:/+-]+[ \t]*&&[ \t]*/u.exec(left);
  const start = cd ? cd[0].length : /^[ \t]*/.exec(left)[0].length;
  left = left.slice(start).replace(/[ \t]+2>&1[ \t]*$/, '').replace(/[ \t]+$/, '');
  if (!SIMPLE_WORDS.test(left)) return null;
  const check = CHECK_START.exec(left);
  if (!check) return null;
  const words = left.split(/[ \t]+/);
  if (words.some(w => /^(?:--help|-h|--version|-V)$/.test(w))) return null;
  const cargoShort = /^cargo[ \t]+(?:check|build|clippy)$/.test(check[0])
    && !words.includes('--')
    && !words.some(w => /^(?:--message-format|--config)(?:=|$)/.test(w));
  return { limit, digits: tail.index + tail[0].lastIndexOf(tail[1]), length: tail[1].length,
    cargoEnd: cargoShort ? start + check[0].length : null };
}

export class Guard {
  constructor(o = {}, directory) {
    this.directory = directory;
    this.o = { ...DEFAULTS, ...o };
    this.calls = []; // { tool, input, pair, file, tiny, check }
    this.warned = new Map(); // klíč → pořadí volání, kdy se naposledy varovalo
    this.n = 0;
    this.failed = new Map(); // soubor → počet nepovedených editů od posledního čtení / úspěšného zápisu
    this.turn = new Map(); // soubor → počet editů od poslední zprávy uživatele
    this.edits = []; // poslední edity { file, old, new } kvůli poznání vracení změn tam a zpět
    this.todoRun = 0; // todowrite za sebou bez jiného nástroje
    this.widened = new WeakMap(); // konkrétní objekt args → doklad rozšíření před dokončením volání
    this.blockRun = 0; // zablokovaná volání za sebou
    this.blockTurn = 0; // zablokovaná volání od poslední zprávy uživatele
    this.loopStops = 0; // kolikrát už se kvůli nim relace zastavila
  }

  /**
   * Před voláním, bez blokování: kontrola s uříznutým výstupem (`cargo check 2>&1 | head -30`) ukáže
   * modelu jen první chybu, ten opraví jeden řádek (+1 −1), spustí kontrolu znovu … (živě 12. a 13. 11.).
   * Příkaz se rovnou rozšíří: cargo krátký formát (jedna chyba = jeden řádek) a head 200.
   * Vrací true, když příkaz změnil (args se upravují na místě, OpenCode spustí upravený).
   */
  widen(tool, args) {
    if (tool !== 'bash' || typeof args?.command !== 'string') return false;
    const cmd = args.command;
    const t = checkHead(cmd);
    if (!t || t.limit >= 150) return false;
    // Keep the original head option form (-N or -n N) and all other text.
    let c = cmd.slice(0, t.digits) + '200' + cmd.slice(t.digits + t.length);
    if (t.cargoEnd !== null) c = c.slice(0, t.cargoEnd) + ' --message-format=short' + c.slice(t.cargoEnd);
    args.command = c;
    this.widened.set(args, { key: shellCommandKey(args, this.directory), lines: t.limit });
    return true;
  }

  takeWidened(args) {
    const receipt = this.widened.get(args);
    this.widened.delete(args);
    return receipt;
  }

  /** Nová zpráva uživatele: počty „za úkol“ se nulují (smyčky přes víc zpráv asistenta zůstávají).
   * own = výzva samotného hlídače po zastavené smyčce: ta nesmí vynulovat, že už se jednou zastavovalo. */
  userTurn(own = false) {
    this.turn.clear();
    this.todoRun = 0;
    this.blockRun = 0;
    this.blockTurn = 0;
    if (!own) { this.loopStops = 0; this.turnAt = this.n; }
  }

  /** Po zablokovaném volání: ignoruje model blok a zkouší to dál? null = ještě ne, 'nudge' = zastavit a jednou
   * poradit jinou cestu, 'stop' = zastavit úplně. Skutečné chaty 8.–10. 12.: 38 takových smyček, 675
   * zablokovaných kroků (jednou 130 za sebou), 57 minut zbytečné práce. */
  loopVerdict() {
    if (this.blockRun < this.o.loopRun && this.blockTurn < this.o.loopTurn) return null;
    this.blockRun = 0;
    this.blockTurn = 0;
    return ++this.loopStops === 1 ? 'nudge' : 'stop';
  }

  /** Volání, se kterými se opakování srovnává. Kontrola nebo čtení po úpravě souboru není opakování, ale ověření: ze 36 výtek
   * „opakuješ tentýž příkaz“ v měření 31. 12. 2026 jich 32 přišlo hned po úpravě a radilo modelu testy nespouštět. */
  since(tool) {
    const recent = this.calls.slice(-this.o.window); if (EDIT_TOOLS.test(tool)) return recent;
    let i = recent.length - 1; while (i >= 0 && !recent[i].file) i--;
    return recent.slice(i + 1);
  }

  /** Kolečko libovolné délky (A B C A B C …): totéž volání se stejným výsledkem už `block − 1`× od zprávy uživatele a od druhého
   * opakování nepřibylo nic nového. Pravidlo výše vidí jen posledních 10 volání, tři příkazy gitu dokola proto pustilo
   * i 200× (test/oc-loop-compare.js, skutečný případ anomalyco/opencode#59339). Vrací délku kolečka, nebo 0. */
  cycle(input) {
    if (this.o.cycle === false) return 0;
    const hist = this.calls.filter((c) => c.at > (this.turnAt || 0)), hits = hist.flatMap((c, i) => (c.input === input ? [i] : []));
    if (hits.length < this.o.block - 1) return 0;
    const last = hits.slice(1 - this.o.block);
    if (new Set(last.map((i) => hist[i].pair)).size !== 1) return 0;
    const seen = new Set(hist.slice(0, last[1]).map((c) => c.pair));
    return hist.slice(last[1]).every((c) => seen.has(c.pair)) ? last.at(-1) - last.at(-2) : 0;
  }

  /** Před voláním: vrátí text chyby, když se má volání zablokovat. */
  before(tool, args) {
    const msg = this.check(tool, args);
    if (msg) { this.blockRun++; this.blockTurn++; }
    return msg;
  }

  check(tool, args) {
    if (tool === 'bash' && isPolling(args?.command)) return null;
    const input = callHash(tool, args, this.directory);
    const recent = this.since(tool);
    const same = recent.filter((c) => c.input === input);
    if (same.length >= this.o.block - 1 && new Set(same.map((c) => c.pair)).size === 1) {
      return `${OURS}: this exact ${tool} call already ran ${same.length} times with the same result. Repeating it cannot help. Do something different: read the full error, change the approach, or tell the user what is blocking you.`;
    }
    const turn = this.cycle(input);
    if (turn > 1) return `${OURS}: you are going in a circle of ${turn} calls. This exact ${tool} call and the ones around it already ran ${this.o.block - 1} times and every result was the same as before. You already have this information. Take a different next step, finish the task, or tell the user what is blocking you.`;
    // Issue anomalyco/opencode#25254 (komentář 20. 9.): nepovedené edity téhož souboru prokládané jinými
    // voláními vestavěný doom_loop nikdy nechytí. Po N selháních edit souboru zablokovat, dokud ho model
    // znovu nepřečte (nebo nepřepíše celý přes write).
    if (/^(edit|multiedit|apply_patch)$/.test(tool)) {
      const file = fileOf(args, this.directory);
      const f = file && this.failed.get(file);
      const label = filePathOf(args);
      if (f >= this.o.failEdits) {
        return `${OURS}: ${f} edits of ${label} have failed in a row, so your idea of the file's content is out of date (a formatter may have changed it, or an earlier edit already applied). Read ${label} again with the read tool first. Then either make one edit with oldString copied exactly from the fresh content, or rewrite the whole file with the write tool.`;
      }
    }
    if (tool === 'todowrite' && this.todoRun >= this.o.todoStreak) {
      return `${OURS}: todowrite was called ${this.todoRun} times in a row without any other work in between. The todo list is saved. Do the next task now (read, edit, run), and update the list only after an item is actually finished.`;
    }
    return null;
  }

  /** Volání skončilo chybou (událost message.part.updated se stavem error; after() se pak nevolá). */
  fail(tool, args, error) {
    const err = String(error ?? '');
    if (err.includes(OURS)) return;
    this.n++;
    const input = callHash(tool, args, this.directory);
    this.calls.push({ tool, input, pair: input + resultHash(tool, 'error', err), file: '', tiny: false, check: '', poll: false, at: this.n });
    if (this.calls.length > 60) this.calls.shift();
    if (tool !== 'todowrite') this.todoRun = 0;
    if (/^(edit|multiedit|apply_patch)$/.test(tool)) {
      const file = fileOf(args, this.directory);
      if (file) this.failed.set(file, (this.failed.get(file) || 0) + 1);
    }
  }

  /**
   * Úprava výstupu nástroje před tím, než ho uvidí model (vrátí nový text, nebo null = beze změny).
   * todowrite vrací modelu celý seznam úkolů jako JSON; model ho „zkontroluje“, něco změní, zavolá todowrite
   * znovu… (Vashchuk, „Agent doom loop“, 2026: $250 za noc v nekonečném TodoWrite). GUI OpenCode bere seznam
   * z metadat, ne z tohoto textu, takže stačí krátké potvrzení.
   */
  shrink(tool, args, output) {
    if (tool !== 'todowrite' || !this.o.todoShrink || !Array.isArray(args?.todos)) return null;
    const t = args.todos;
    const by = (s) => t.filter((x) => x?.status === s).length;
    const cur = t.find((x) => x?.status === 'in_progress') || t.find((x) => x?.status === 'pending');
    const next = cur ? ` Work on: "${String(cur.content || '').slice(0, 160)}".` : '';
    return `Todo list saved (${t.length} items: ${by('completed')} completed, ${by('in_progress')} in progress, ${by('pending')} pending).${next} Do the work now; call todowrite again only when an item's status changes.`;
  }

  /** Po volání: vrátí poznámku k připojení na konec výstupu (nebo ''). */
  after(tool, args, output, { widened = this.takeWidened(args), shellMeta, backgroundLaunch = false } = {}) {
    this.n++;
    this.blockRun = 0; // něco proběhlo → řada zablokovaných skončila
    const cmd = tool === 'bash' ? String(args?.command || '') : '';
    const poll = tool === 'bash' && (backgroundLaunch || isPolling(cmd));
    const input = callHash(tool, args, this.directory);
    const pair = input + resultHash(tool, 'output', String(output ?? ''), shellMeta);
    const file = EDIT_TOOLS.test(tool) ? fileOf(args, this.directory) : '';
    const label = filePathOf(args);
    const tiny = tool === 'edit' && Math.max(lines(args?.oldString), lines(args?.newString)) <= this.o.tinyLines && !args?.replaceAll;
    const trunc = tool === 'bash' ? checkHead(cmd) : null;
    const check = trunc ? shellCommandKey(args, this.directory) : '';
    this.calls.push({ tool, input, pair, file, tiny, check, poll, at: this.n });
    if (this.calls.length > 60) this.calls.shift();
    this.todoRun = tool === 'todowrite' ? this.todoRun + 1 : 0;
    // čerstvé čtení nebo úspěšný zápis souboru = model zná aktuální obsah → selhání se nulují
    if (tool === 'read' || EDIT_TOOLS.test(tool)) { const f = fileOf(args, this.directory); if (f) this.failed.delete(f); }
    if (poll) return '';
    const cut = tool === 'bash' && widened?.key === shellCommandKey(args, this.directory) ? widened.lines : null;

    const recent = this.since(tool);
    const notes = [];
    const once = (key, every, text) => {
      const last = this.warned.get(key);
      if (last != null && this.n - last < every) return;
      this.warned.set(key, this.n);
      notes.push(text);
    };

    // 1) stejný vstup i výsledek
    const samePair = recent.filter((c) => c.pair === pair).length;
    const sameInput = recent.filter((c) => c.input === input).length;
    if (samePair >= this.o.repeat) {
      once('pair:' + pair, 2, `You have run this exact ${tool} call ${samePair} times and got the same result each time. It will be blocked if repeated. Change the approach or ask the user.`);
    } else if (sameInput >= this.o.repeat) {
      once('input:' + input, 3, `You have repeated this exact ${tool} call ${sameInput} times. If the result is not what you need, try a different command or read the relevant file instead.`);
    }

    // 2) ping-pong A-B-A-B
    const k = this.calls.length;
    if (k >= 4 && this.calls[k - 1].input === this.calls[k - 3].input && this.calls[k - 2].input === this.calls[k - 4].input && this.calls[k - 1].input !== this.calls[k - 2].input) {
      once('pingpong', 4, 'You are alternating between the same two calls. Stop and decide on one change that would make progress.');
    }

    // 3) drobení editů: mnoho malých editů téhož souboru
    if (tiny && file) {
      const win = this.calls.slice(-this.o.tinyWindow);
      const count = win.filter((c) => c.tiny && c.file === file).length;
      if (count >= this.o.tinyEdits) {
        once('tiny:' + file, this.o.tinyEdits, `This is your ${count}th one-line edit of ${label} in a row. Each step re-sends the whole conversation, so this is slow. Collect ALL remaining problems first (full compiler/test output, not just the first lines), then fix them together: several edits in one step (call the edit tool multiple times in one response) or rewrite the affected function in one edit.`);
      }
    }

    // 3b) +1 −1 tam a zpět: edit, který přesně vrací dřívější edit téhož souboru
    if (tool === 'edit' && file && typeof args?.oldString === 'string' && typeof args?.newString === 'string') {
      const o = textID(args.oldString), nw = textID(args.newString);
      const undo = o !== nw && this.edits.some((e) => e.file === file && e.old === nw && e.new === o);
      this.edits.push({ file, old: o, new: nw });
      if (this.edits.length > 30) this.edits.shift();
      if (undo) {
        once('undo:' + file + ':' + hash([o, nw], true), 1, `This edit reverses the requested text of one of your earlier edits of ${label}. This may be intentional; verify the desired result against the actual file or test output before editing ${label} again.`);
      }
    }

    // 3c) mnoho editů téhož souboru v jednom úkolu (i přes víc zpráv asistenta, kde vestavěný doom_loop nevidí)
    if (file && EDIT_TOOLS.test(tool)) {
      const c = (this.turn.get(file) || 0) + 1;
      this.turn.set(file, c);
      if (c >= this.o.turnEdits) {
        once('turn:' + file, this.o.turnEdits, `You have changed ${label} ${c} times for this request. If you are fixing it piece by piece, stop: read the whole file once, list every problem, then fix them together in one edit call.`);
      }
    }

    // 4) opakovaná kontrola s uříznutým výstupem (… | head -20)
    if (cut !== null) {
      notes.push(`czek-guard widened this command (output was cut to ${cut} lines in the requested command; the limit is now 200). More diagnostics may still be missing. Review the full check output if needed, fix confirmed related errors together, and run the check again.`);
    } else if (check) {
      const checks = this.calls.slice(-12).filter((c) => c.check === check).length;
      if (trunc && trunc.limit <= 40 && checks >= this.o.checkRepeat) {
        once('check:' + check, 4, `You ran this check ${checks} times with output limited to ${trunc.limit} lines. More diagnostics may be missing. Inspect the complete check output without a head limit, or its saved log, then fix related confirmed problems together.`);
      }
    }

    return notes.length ? '\n\n<system-reminder>\n' + notes.join('\n') + '\n</system-reminder>' : '';
  }
}

// Neinteraktivní shell: příkazy, které by čekaly na vstup (editor, pager, potvrzení), se nezaseknou.
// UTF-8: na české Windows je výchozí kódová stránka 1250, Python a další nástroje pak padají na
// UnicodeEncodeError u diakritiky a emoji (známá chyba OpenCode na Windows bez UTF-8 locale).
export const SHELL_ENV = {
  CI: '1', GIT_EDITOR: 'true', GIT_PAGER: 'cat', PAGER: 'cat', npm_config_yes: 'true', DEBIAN_FRONTEND: 'noninteractive', GIT_TERMINAL_PROMPT: '0',
  LANG: 'C.UTF-8', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8',
};

// Odpověď končí oznámením dalšího kroku („Let me run the photos pick.“, „Teď vytvořím index.html.“), ale nástroj nepřišel.
// 4. 12.: web pro kavárnu skončil po 17 nástrojích touhle větou a index.html nevznikl. Rozhoduje jen poslední věta.
const NEXT_EN = /^(?:(?:ok(?:ay)?|now|next|then|first|so|great|good|perfect|alright)\b[,:.! ]*)*(?:let me|let'?s|i'?ll|i will|i'?m going to|i am going to|i need to)\s+(?!(?:know|be|wait|leave|stop|help|assist|explain|ask)\b)/i;
const NEXT_CS = /^(?:(?:a|tak|dobře|ok|super)[, ]+)*(?:teď|nyní|dále|následně|jdu|pojďme|začnu|pokračuji|pokračuju)(?![\p{L}])(?!.*(?:můžeš|máš|je hotov|funguje|stačí))/iu;
// Jen plán místo práce: „Přidám opakování do pridej v src/rezervace.js. Ověřím npm test.“ a konec, soubory beze změny (31. 12. 2026, tier Max).
// Volat jen u zadání, kde agent ještě nic nezapsal; jinak je budoucí čas běžná součást vysvětlení.
const WILL_CS = /(?:^|[.!?:]\s+|\n\s*(?:[-*]|\d+[.)])?\s*)(?:(?:tak|teď|nyní|nejprve|nejdřív|pak|potom|dále|a)\s+)*(?:(?:to|ho|ji|je|tam|si|se)\s+)?(?:přidám|přidáme|upravím|opravím|doplním|vytvořím|udělám|napíšu|změním|přepíšu|nahradím|odstraním|smažu|zavedu|implementuji|implementuju|nastavím|ověřím|spustím|zkontroluji|zkontroluju|projdu|prohlédnu|podívám|zjistím|začnu)(?!\p{L})/iu;
const WILL_EN = /(?:^|[.!?:]\s+|\n\s*(?:[-*]|\d+[.)])?\s*)(?:(?:now|next|then|first|so)[, ]+)?(?:i'?ll|i will|i'?m going to|i am going to|let me)\s+(?!(?:know|be|wait|leave|stop|help|assist|explain|ask|need)\b)/i;
const DONE_ALREADY = /(?<!\p{L})(?:hotovo|hotov[áéý]?|přidal|upravil|opravil|doplnil|vytvořil|změnil|zjistil|příčin|důvod|protože|done|finished|fixed|because|the (?:cause|reason))/iu;
export const plansOnly = (text) => { const t = String(text || '').trim().replace(/’/g, "'"); return !!t && t.length < 1500 && !/\?\s*$/.test(t) && !DONE_ALREADY.test(t) && !/(?:až|když|pokud|jestli)\s+(?:mi|to|budeš|chceš|napíšeš|potvrdíš)|if you|once you|let me know/i.test(t) && (WILL_CS.test(t) || WILL_EN.test(t)); };
export const announcesNext = (text) => {
  const t = String(text || '').trim();
  if (!t || /\?$/.test(t)) return false;
  const last = t.split(/(?<=[.!:…])\s+|\n+/).filter((s) => /\p{L}/u.test(s)).pop() || '';
  if (last.length < 300 && (NEXT_EN.test(last.trim().replace(/’/g, "'")) || NEXT_CS.test(last.trim()))) return true;
  // „… Ready to build the website. Next step: create index.html …“ (živý test 10. 12.: konec po FigCraftu, web nevznikl)
  return /(?:^|[.!\n]\s*)(?:next steps?|další (?:krok|fáze)|následuje)\s*[:\-–]\s*\S[^\n]{0,240}$/iu.test(t.slice(-300));
};
