// Automatická kontrola po editu: guard sám spustí kompilátor a výsledek připíše k výstupu editu.
// Proč (měřeno na živé relaci 13. 11., waxwing, Rust): 599 kroků modelu, 580 z nich s jediným nástrojem,
// 309 editů a mezi nimi 90× `cargo check | head -N` jako samostatný krok. Každý krok posílá celý kontext
// (~65k tokenů). Vzor edit → kontrola → edit → kontrola = 2 kroky na jednu opravu. S výsledkem kontroly
// přímo u editu odpadá krok s kontrolou a model hned vidí VŠECHNY zbývající chyby.
// Bez závislostí (OpenCode plugin), jen vestavěné moduly.
import { spawn, execFileSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import fs from 'node:fs';
import path from 'node:path';

const findUp = (dir, name) => {
  for (let d = dir; ;) {
    if (fs.existsSync(path.join(d, name))) return d;
    const p = path.dirname(d);
    if (p === d) return null;
    d = p;
  }
};

/** Jakou kontrolu spustit po změně souboru (nebo null). */
export function checkerFor(file) {
  const f = String(file || '');
  const dir = path.dirname(f);
  if (/\.rs$|[\\/]Cargo\.toml$/i.test(f)) {
    const root = findUp(dir, 'Cargo.toml');
    // plný formát (ne --message-format=short): u prvních chyb jde modelu i ukázka kódu, note a help (viz report)
    if (root) return { root, kind: 'cargo', label: 'cargo check', cmd: 'cargo', args: ['check', '--color', 'never'] };
  }
  if (/\.(ts|tsx|mts|cts)$/i.test(f)) {
    const root = findUp(dir, 'tsconfig.json');
    const tsc = root && path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
    if (tsc && fs.existsSync(tsc)) return { root, kind: 'tsc', label: 'tsc --noEmit', cmd: 'node', args: [tsc, '--noEmit', '--pretty', 'false', '-p', root] };
  }
  return null;
}

/** Spustí kontrolu; { out, code } nebo { timeout: true } / null (nástroj chybí). */
export function runCheck(c, timeoutMs = 90000) {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    let child;
    try {
      child = spawn(c.cmd, c.args, { cwd: c.root, windowsHide: true, env: { ...process.env, CARGO_TERM_COLOR: 'never' } });
    } catch { resolve(null); return; }
    const fin = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    const t = setTimeout(() => {
      try { if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else child.kill('SIGKILL'); } catch {}
      fin({ timeout: true });
    }, timeoutMs);
    // A Buffer chunk may end halfway through a UTF-8 character. Decode
    // stdout/stderr separately so bytes from different pipes never combine.
    // Append completed text in delivery order; cross-pipe ordering is not
    // guaranteed by the child process API.
    const capture = (stream) => {
      const decoder = new StringDecoder('utf8');
      let ended = false;
      const flush = () => {
        if (done || ended) return;
        ended = true;
        out += decoder.end();
      };
      stream?.on('data', (d) => {
        if (done || ended) return;
        // Real spawned pipes emit Buffers; also tolerate an already-decoded
        // string without joining it to unfinished bytes from an earlier chunk.
        out += typeof d === 'string' ? decoder.end() + d : decoder.write(d);
      });
      stream?.on('end', flush);
      return flush;
    };
    const flushStdout = capture(child.stdout);
    const flushStderr = capture(child.stderr);
    child.on('error', () => fin(null));
    child.on('close', (code, signal) => {
      if (done) return;
      // 'close' follows stdio closure. Flush even if a pipe was destroyed
      // before emitting 'end'; keep incomplete encoding as replacement text.
      flushStdout();
      flushStderr();
      fin({ out, code, signal });
    });
  });
}

// Presentation only: keep both sides of long types and paths, never split a
// valid UTF-16 surrogate pair, and never feed clipped text back into parsing.
function middleExcerpt(text, limit) {
  if (text.length <= limit) return text;
  const marker = ' … [omitted] … ';
  const available = limit - marker.length;
  const first = Math.ceil(available * 2 / 3);
  const last = available - first;
  return text.slice(0, first).replace(/[\uD800-\uDBFF]$/, '') + marker +
    text.slice(-last).replace(/^[\uDC00-\uDFFF]/, '');
}

/**
 * Plný výstup rustc/cargo → hlášky { kind, short, text, lines }. Hláška začíná „error[E…]: …“ / „warning: …“ na
 * začátku řádku, pokračuje řádkem „--> soubor:ř:s“, ukázkou kódu, note a help. short = tvar --message-format=short.
 */
export function blocks(out) {
  const res = []; let cur = null;
  for (const l of String(out || '').split(/\r?\n/)) {
    if (/^(error|warning)(\[[A-Z]\d{4}\])?: /.test(l)) { cur = { head: l, lines: [l] }; res.push(cur); continue; }
    if (/^\s+(Checking|Compiling|Finished|Blocking|Updating|Downloaded|Downloading|Locking|Adding|Building)\b|^(For more information about|Some errors have detailed explanations)/.test(l)) { cur = null; continue; }
    if (cur) cur.lines.push(l);
  }
  return res
    .filter((b) => !/^error: (could not compile|aborting due to)|^warning: .*generated \d+ warnings?|^warning: build failed/.test(b.head))
    .map((b) => {
      while (b.lines.length && !b.lines[b.lines.length - 1].trim()) b.lines.pop();
      const loc = b.lines.map((x) => /^\s*--> (.+?:\d+:\d+)\s*$/.exec(x)).find(Boolean);
      const kind = b.head.startsWith('error') ? 'error' : 'warning';
      return { kind, short: loc ? `${loc[1]}: ${b.head}` : b.head, text: b.lines.map((x) => middleExcerpt(x, 240)).join('\n'), lines: b.lines.length, clipped: b.lines.some(x => x.length > 240) };
    });
}

// tsc --pretty false uses either a global diagnostic or a file-prefixed
// one (TypeScript formatDiagnostic); indented message-chain lines are not
// separate diagnostics. Do not treat arbitrary mentions of TS codes as errors.
const TS_GLOBAL_HEADER = /^(error|warning|message|suggestion) TS\d+: /;
const TS_LOCATED_HEADER = /^(\S.*?)\([1-9]\d*,[1-9]\d*\): ((error|warning|message|suggestion) TS\d+: )/;
function isTsError(line) {
  const global = TS_GLOBAL_HEADER.exec(line);
  if (global) return global[1] === 'error';
  return TS_LOCATED_HEADER.exec(line)?.[3] === 'error';
}

/** Výstup kontroly → { errors: [...], warnings: n }. */
export function parse(kind, out) {
  const lines = String(out || '').split(/\r?\n/);
  if (kind === 'tsc') {
    return { errors: lines.filter((l) => isTsError(l)), warnings: 0 };
  }
  if (/^\s*--> .+:\d+:\d+\s*$/m.test(String(out || ''))) { // plný formát rustc
    const bl = blocks(out);
    return { errors: bl.filter((b) => b.kind === 'error').map((b) => b.short), warnings: bl.filter((b) => b.kind === 'warning').length };
  }
  const errors = lines.filter((l) => (/:\d+:\d+: error/.test(l) || /^error(\[E\d+\])?:/.test(l)) && !/could not compile|aborting due to|^error: Recipe/.test(l));
  const warnings = lines.filter((l) => /:\d+:\d+: warning/.test(l)).length;
  return { errors, warnings };
}

// Plné hlášky jen pro první chyby a jen když jich je málo (u desítek chyb stačí seznam, jinak dlouhý výstup).
const DETAIL_MAX_ERRORS = 8;
const DETAIL_BLOCKS = 3;
const DETAIL_LINES = 90;
const SUMMARY_LINE_UNITS = 768;
const SUMMARY_UNITS = 12288;
const SUMMARY_LINES = 50;
function summaryExcerpt(kind, line) {
  if (line.length <= SUMMARY_LINE_UNITS) return line;
  const prefix = kind === 'tsc'
    ? (TS_GLOBAL_HEADER.exec(line) || TS_LOCATED_HEADER.exec(line))?.[0]
    : /^(?:\S.*?:\d+:\d+: )?error(?:\[E\d+\])?: /.exec(line)?.[0];
  if (!prefix) return middleExcerpt(line, SUMMARY_LINE_UNITS);
  // Preserve the actual error code and end of an unusually long file path.
  const head = middleExcerpt(prefix, SUMMARY_LINE_UNITS / 2);
  return head + middleExcerpt(line.slice(prefix.length), SUMMARY_LINE_UNITS - head.length);
}
function reportTail(out, rel) {
  const lines = String(out || '').trim().split(/\r?\n/);
  const prefix = lines.length > 15 ? '… [earlier output omitted]\n' : '';
  return prefix + lines.slice(-15).map(l => middleExcerpt(rel(l), SUMMARY_LINE_UNITS)).join('\n');
}

// Non-pretty TypeScript flattens child diagnostics using two ASCII spaces
// per nesting level. Keep limited adjacent child lines for displayed errors,
// by occurrence (identical headlines can have different underlying causes).
const TS_DETAIL_LINES = 12;
const TS_DETAIL_UNITS = 2048;
const TS_DETAIL_LINE_UNITS = 512;
function tsNestedDetails(out, shownCount) {
  const selected = [];
  let index = 0, current = null;
  for (const line of String(out || '').split(/\r?\n/)) {
    if (isTsError(line)) {
      index++;
      if (index > shownCount) break;
      current = { index, lines: [], units: 0, omitted: false };
      continue;
    }
    // A warning, another diagnostic category, blank line or unrelated log
    // terminates ownership. Never promote an indented child to a new error.
    if (!current || !/^ {2}.*\S/.test(line)) { current = null; continue; }
    if (!current.lines.length) {
      if (selected.length >= DETAIL_BLOCKS) { current = null; continue; }
      selected.push(current);
    }
    const separator = current.lines.length ? 1 : 0;
    const available = Math.min(TS_DETAIL_LINE_UNITS, TS_DETAIL_UNITS - current.units - separator);
    if (current.lines.length >= TS_DETAIL_LINES || available <= 0) {
      current.omitted = true;
      continue;
    }
    let text = line;
    if (line.length > available) {
      text = line.slice(0, available - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
      current.omitted = true;
    }
    current.lines.push(text);
    current.units += separator + text.length;
  }
  if (!selected.length) return '';
  return '\nSelected TypeScript nested diagnostic details (bounded excerpts):\n' +
    selected.map(b => `Error #${b.index}:\n${b.lines.join('\n')}${b.omitted ? '\n  … additional detail omitted' : ''}`).join('\n');
}

// An OS signal produces code=null. No valid numeric exit means no completed check.
function conclusive(r) {
  return r != null && !r.timeout && Number.isInteger(r.code) && r.signal == null && typeof r.out === 'string';
}
export function report(c, r, maxLines = 50) {
  if (!r) return `czek-guard could not run \`${c.label}\` after this edit. No successful check was confirmed.`;
  if (r.timeout) return `czek-guard tried to run \`${c.label}\` after this edit, but it did not finish in time. Run it yourself once, in the background if it is slow.`;
  const { errors, warnings } = parse(c.kind, r.out);
  const rel = (l) => l.split(c.root + path.sep).join('');
  const incomplete = !conclusive(r);
  const signal = typeof r.signal === 'string' && /^SIG[A-Z0-9]+$/.test(r.signal) ? ' (' + r.signal + ')' : '';
  const stopped = `czek-guard's \`${c.label}\` check after this edit did not complete${signal}.`;
  if (!errors.length) {
    if (incomplete) {
      const tail = reportTail(r.out, rel);
      return stopped + (tail ? '\nPartial output:\n' + tail : '') +
        '\nNo successful check was confirmed. Recheck if permitted before calling this done.';
    }
    if (r.code !== 0) {
      const tail = reportTail(r.out, rel);
      return `czek-guard ran \`${c.label}\` after this edit and it failed (exit ${r.code}):\n${tail}`;
    }
    return `czek-guard ran \`${c.label}\` after this edit: no errors${warnings ? ` (${warnings} warnings)` : ''}. You do not need to run the check yourself.`;
  }
  const shown = [];
  let summaryUnits = 0, summaryClipped = false;
  for (const raw of errors.slice(0, Math.max(0, Math.min(SUMMARY_LINES, maxLines)))) {
    const line = rel(raw);
    const excerpt = summaryExcerpt(c.kind, line);
    const units = excerpt.length + (shown.length ? 1 : 0);
    if (summaryUnits + units > SUMMARY_UNITS) break;
    shown.push(excerpt);
    summaryUnits += units;
    if (excerpt !== line) summaryClipped = true;
  }
  const more = errors.length > shown.length ? `\n… and ${errors.length - shown.length} more` : '';
  const limitedSummary = summaryClipped || errors.length > shown.length;
  // Živě 20. 11. (FurryBee, egui): 3× E0283 „type annotations needed“ a 83 editů main.rs za 15 min, pak to model
  // vzdal. Viděl jen jednořádkový tvar (--message-format=short); oprava byla v řádku „help:“ plné hlášky.
  let detail = '', detailClipped = false;
  const bl = c.kind === 'cargo' ? blocks(r.out).filter((b) => b.kind === 'error') : [];
  if (bl.length && bl.length <= DETAIL_MAX_ERRORS && shown.length) {
    const pick = []; let total = 0, clipped = false;
    for (const b of bl.slice(0, shown.length)) {
      if (pick.length >= DETAIL_BLOCKS || (pick.length && total + b.lines > DETAIL_LINES)) break;
      let text = b.text;
      if (b.lines > DETAIL_LINES) {
        const lines = text.split('\n');
        const head = Math.floor((DETAIL_LINES - 1) * 2 / 3);
        text = [...lines.slice(0, head), '… [middle detail lines omitted]', ...lines.slice(-(DETAIL_LINES - 1 - head))].join('\n');
        clipped = true;
      }
      pick.push(rel(text));
      total += Math.min(b.lines, DETAIL_LINES);
      clipped ||= b.clipped;
    }
    detailClipped = clipped;
    const label = clipped ? 'Selected compiler message excerpts' : `Full compiler message${pick.length > 1 ? 's' : ''}`;
    detail = `\n${label}${pick.length < bl.length ? ` for the first ${pick.length}` : ''} (the note/help lines often say exactly what to change):\n${pick.join('\n\n')}`;
  }
  if (c.kind === 'tsc' && errors.length <= DETAIL_MAX_ERRORS) detail = tsNestedDetails(r.out, shown.length);
  if (incomplete) return `${stopped} ${errors.length} error(s) observed in partial output:\n${shown.join('\n')}${more}${detail}\nThis is incomplete compiler evidence. Recheck if permitted before calling this done.`;
  const limitedReport = limitedSummary || detailClipped;
  const checkNote = limitedReport ? 'bounded excerpts; inspect full diagnostics if needed' : 'you do not need to run it yourself';
  const next = limitedReport
    ? 'Address the shown errors, then recheck if permitted. Omitted diagnostics have not been verified as fixed.'
    : 'Fix ALL of them in your next response: call the edit tool several times in that one response (one call per error), not one edit per response.';
  return `czek-guard ran \`${c.label}\` after this edit (${checkNote}). ${errors.length} error${errors.length > 1 ? 's' : ''} remain${errors.length > 1 ? '' : 's'}:\n${shown.join('\n')}${more}${detail}\n${next}`;
}

// Stejné chyby po sobě (bez čísel řádků/sloupců – edity je posouvají) → model zkouší drobné obměny dokola.
const STUCK_AFTER = 4;
const history = new Map(); // identity kontroly (kořen + kompilátor) → { sig, n }
export function stuckNote(root, errors, kind = 'cargo') {
  const sig = errors.map((l) => kind === 'tsc'
    ? (TS_GLOBAL_HEADER.test(l) ? l : l.replace(TS_LOCATED_HEADER, '$1: $2'))
    : l.replace(/:\d+:\d+:/, ':')).sort().join('\n');
  const h = history.get(root);
  const n = errors.length && h && h.sig === sig ? h.n + 1 : 1;
  history.set(root, { sig, n });
  if (!errors.length || n < STUCK_AFTER) return '';
  if (kind === 'tsc') return `\nThe same ${errors.length > 1 ? `${errors.length} diagnostic headlines have` : 'diagnostic headline has'} appeared in your last ${n} conclusive checks. Review the full TypeScript diagnostics, including nested messages, before trying another small variation. Check the configuration or API types and reconsider the approach.`;
  return `\nThe same ${errors.length > 1 ? `${errors.length} errors have` : 'error has'} survived your last ${n} conclusive checks, so the current approach does not work. Do not try another small variation. Read the full compiler message (note/help), check the real signature of the API you call${kind === 'cargo' ? ' (crate sources are under ~/.cargo/registry/src)' : ''}, then change the approach: write the types out explicitly, or restructure that code.`;
}

// Odložené spuštění na kořen projektu: víc editů v jednom kroku (paralelní volání) = jedna kontrola.
// Celý výsledek dostane poslední edit, ostatní jen krátkou větu.
const queues = new Map(); // checker identity → pending debounce batch
const currentBatches = new Map(); // newest queued/running batch per checker
let nextSequence = 0;

// Cargo and tsc can use the same directory but neither verifies the other.
const checkerIdentity = c => JSON.stringify([c.root, c.kind]);

// Session state records confirmed diagnostics independently for each checker
// and project. A clean result clears only that exact scope.
export class CompilerEvidence {
  #sessions = new Map();
  // The actual turn object is a lease. Clearing it invalidates every older
  // callback, even when the same session ID is reused by the next user message.
  turn(session) {
    if (typeof session !== 'string' || !session) return null;
    let scopes = this.#sessions.get(session);
    if (!scopes) this.#sessions.set(session, scopes = new Map());
    return scopes;
  }
  current(session, turn) {
    return turn != null && this.#sessions.get(session) === turn;
  }
  record(session, checked, turn) {
    const { checker, errors, sequence } = checked || {};
    if (typeof checker !== 'string' || !checker || !Number.isInteger(errors) || errors < 0 ||
        !Number.isSafeInteger(sequence) || sequence <= 0) return false;
    const scopes = turn === undefined ? this.turn(session) : turn;
    if (!this.current(session, scopes)) return false;
    // Keep clean tombstones until turn reset: a late older error must not revive.
    if ((scopes.get(checker)?.sequence || 0) >= sequence) return false;
    scopes.set(checker, { errors, sequence });
    return true;
  }
  count(session) {
    let count = 0;
    for (const value of this.#sessions.get(session)?.values() || []) count += value.errors;
    return count;
  }
  clear(session) { this.#sessions.delete(session); }
}

// Manifesty závislostí: přeložení po jejich změně trvá 80–90 s (znovu se řeší celý strom), tak se nespouští.
const MANIFEST = /^(Cargo\.toml|package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|go\.mod|go\.sum|requirements\.txt|pyproject\.toml|Gemfile|Gemfile\.lock|composer\.json)$/i;

export function autoCheck(file, o = {}) {
  // Legacy callers still receive text. The guard consumes structured evidence
  // so arbitrary compiler diagnostics can no longer mutate session state.
  const result = (text, errors = null, checker = null, sequence = null) => o.structured ? { text, errors, checker, sequence } : text;
  if (MANIFEST.test(path.basename(String(file || '')))) {
    return Promise.resolve(result('czek-guard: manifest changed; skipping inline check (dependency resolve is slow). The build will catch errors.'));
  }
  const c = (o.checkerFor || checkerFor)(file);
  if (!c) return Promise.resolve(result(''));
  const delay = o.delay ?? 400;
  const key = checkerIdentity(c);
  return new Promise((resolve) => {
    let q = queues.get(key);
    if (!q) {
      q = { waiters: [], timer: null, sequence: ++nextSequence };
      queues.set(key, q);
      currentBatches.set(key, q);
    }
    const owner = typeof o.owner === 'string' && o.owner ? o.owner : null;
    q.waiters.push({ owner, ownerCurrent: o.ownerCurrent, deliver: (text, errors) => resolve(result(text, errors, key, q.sequence)) });
    clearTimeout(q.timer);
    q.timer = setTimeout(async () => {
      queues.delete(key);
      const live = w => {
        try { return typeof w.ownerCurrent !== 'function' || w.ownerCurrent() === true; } catch { return false; }
      };
      let r;
      // Do not launch an inline process solely for a turn already abandoned.
      if (q.waiters.some(live)) {
        try { r = await (o.run || runCheck)(c, o.timeoutMs ?? 90000); } catch { r = null; }
      }
      const ownersCurrent = q.waiters.map(live);
      const anyCurrent = ownersCurrent.some(Boolean);
      const obsoleteText = `czek-guard: this inline check belongs to a previous request and does not verify the current task.`;
      // A newer batch invalidates an older running one as soon as it is queued,
      // not merely after the new compiler exits. Never label the old snapshot
      // clean or use it to update diagnostic/stuck history.
      const superseded = currentBatches.get(key) !== q;
      if (!superseded) currentBatches.delete(key);
      let text = superseded ? `czek-guard: an older \`${c.label}\` check was superseded by a newer check for this project. It does not verify the current state.` : anyCurrent ? report(c, r) : obsoleteText;
      const complete = !superseded && anyCurrent && conclusive(r);
      const diagnostics = complete ? parse(c.kind, r.out).errors : [];
      const errors = complete && (diagnostics.length || r.code === 0) ? diagnostics.length : null;
      if (errors !== null) text += stuckNote(key, diagnostics, c.kind);
      // Share one actual compiler run across affected sessions, but never
      // discard the result of an earlier owner just because another joined.
      const lastByOwner = new Map(q.waiters.flatMap((w, i) => ownersCurrent[i] ? [[w.owner, i]] : []));
      q.waiters.forEach((w, i) => {
        if (!ownersCurrent[i]) w.deliver(obsoleteText, null);
        else if (i === lastByOwner.get(w.owner)) w.deliver(text, errors);
        else w.deliver(text ? `(czek-guard grouped this with the other edits in this step; the \`${c.label}\` result is on the last edit.)` : '', null);
      });
    }, delay);
  });
}
