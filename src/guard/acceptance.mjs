// Recompute on the model-facing copy. Never store prompts or run shell commands here.
const check = /^(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|build|lint|check|typecheck|e2e|validate)(?:[:\-][\w-]+)?|(?:(?:npx(?:\.cmd)?|pnpm exec)\s+)?(?:vitest|jest|tsc|playwright test)|node\s+(?:--test|--check|\.?[\\/]?tests?[\\/])|(?:(?:python3?|py)\s+-m\s+|uv run )?(?:pytest|unittest)|(?:gradle|gradlew(?:\.bat)?) test|cargo\s+(?:test|check|build)|go\s+test|dotnet\s+test|mvn\s+test)(?=\s|$|[\w.\\/-]*\.[cm]?js\b)/i;
// An exit code of zero can mean that the runner did not discover a single test.
// Strip ANSI only from a bounded copy, never from the user's transcript.
// The normal OpenCode tool-output cap is 50 KiB. Inspect complete available
// logs up to 64 Ki UTF-16 units. Above it, only inspect real line boundaries
// at the two ends and treat the unchecked middle as incomplete evidence.
const MAX_REVIEW_CHARS = 65536;
function reviewSegments(output) {
  const raw = typeof output === 'string' ? output : '';
  if (raw.length <= MAX_REVIEW_CHARS) return { text: [raw], incomplete: false };
  const half = MAX_REVIEW_CHARS / 2;
  const first = raw.slice(0, half);
  const last = raw.slice(-half);
  const tailStart = raw.length - half;
  const head = raw[half] === '\n' ? first : first.slice(0, first.lastIndexOf('\n') + 1);
  const newline = last.indexOf('\n');
  const tail = raw[tailStart - 1] === '\n' ? last : newline < 0 ? '' : last.slice(newline + 1);
  return { text: [head, tail], incomplete: true };
}

/** Shrnutí běhu + `passed` = výstup opravdu dokládá aspoň jeden provedený test. */
export function runSummary(command, output) {
  const r = summarize(command, output);
  const seen = !r.failed && !r.empty && reviewSegments(output).text.some(t => /(?:\b[1-9]\d* (?:passed|passing)\b|^Ran [1-9]\d* tests?\b|^[ \t]*[#ℹ] pass [1-9]|^ok\s+\S+|\bPassed:\s*[1-9])/mi.test(t.replace(/\x1b\[[0-9;]*m/g, '')));
  return { ...r, passed: seen };
}
function summarize(command, output) {
  const { text, incomplete } = reviewSegments(output);
  const segments = text.map(s => s.replace(/\x1b\[[0-9;]*m/g, ''));
  const any = pattern => segments.some(s => pattern.test(s));
  const failed = any(/^[ \t]*(?:FAIL(?:ED)?(?:\s|!|:)|[#ℹ✖]\s*(?:fail|cancelled)\s+[1-9]|(?:=+[ \t]*)?[1-9]\d* (?:failed|failing)\b|Tests:?\s+[1-9]\d* failed|test result:\s*FAILED\b|Failed:\s*[1-9])/mi);
  const isTest = /(?:^|[\s:-])(?:tests?|pytest|unittest|vitest|jest|e2e)(?:$|[\s:-])/i.test(command);
  if (!isTest || failed) return { failed, empty: false, incomplete };
  if (incomplete) {
    // On truncated/over-limit logs, keep observed failures above but do not infer zero-test pass/empty from partial samples.
    return { failed, empty: false, incomplete };
  }
  const joined = segments.join('\n');
  // Node's spec reporter (ℹ) and TAP (#) both count skipped/todo cases in "tests".
  const nodePass = [...joined.matchAll(/^[ \t]*[#ℹ][ \t]+pass[ \t]+(\d+)\b/gmi)];
  if (nodePass.length) return { failed, empty: nodePass.every(m => Number(m[1]) === 0), incomplete };
  const unittest = [...joined.matchAll(/^Ran (\d+) tests? in [^\r\n]*\r?\n\s*OK(?: \(skipped=(\d+)\))?/gmi)];
  if (unittest.length) return { failed, empty: unittest.every(([, total, skipped]) => Number(total) === Number(skipped || 0)), incomplete };
  if (/\bgo\s+test\b/i.test(command) && any(/\[no tests? (?:files?|to run)\]/i)) {
    const real = segments.some(seg => seg.split(/\r?\n/).some(line => /^ok\s+\S+/.test(line) && !/\[no tests? (?:files?|to run)\]/i.test(line)));
    return { failed, empty: !real, incomplete };
  }
  const empty = any(/(?:\bno (?:test files?|tests?) (?:found|ran|collected|is available|to run)|^[ \t]*0 passing\b|^[ \t]*0 tests completed\b|\bcollected 0 items|\[no test files\]|^Ran 0 tests\b|^[#ℹ] tests 0\b|^test result: ok\. 0 passed; 0 failed|Passed:\s*0,\s*Skipped:\s*[1-9])/mi)
    || any(/^[ \t]*Tests:?\s+\d+ (?:skipped|todo)(?:,\s*\d+ (?:skipped|todo))*(?:\s+\(\d+\)|,\s*\d+ total)/mi)
    || any(/^[ \t]*(?:=+[ \t]*)?\d+ (?:skipped|xfailed|deselected)(?:,\s*\d+ (?:skipped|xfailed|deselected))* in \d/mi)
    || any(/^[ \t]*[1-9]\d* (?:skipped|did not run)[ \t]*\r?$/mi);
  const passed = empty && any(/(?:\b[1-9]\d* (?:passed|passing)\b|\bPassed:\s*[1-9])/mi);
  return { failed, empty: empty && !passed, incomplete };
}
// Recognize explicit modes of known runners, not flags of package scripts
// (which can point to any executable). This is not a general shell parser.
function testInvocation(command, prefix) {
  if (/[|;&\r\n]/.test(command)) return;
  const runner = prefix.toLowerCase().split(/\s+/).at(-1);
  const cargo = /^cargo\s+test$/i.test(prefix);
  const playwright = /\bplaywright\s+test$/i.test(prefix);
  if (!cargo && !playwright && !['pytest','jest'].includes(runner)) return;
  const args = [];
  let arg = '', quote = '', started = false, redirected = false;
  for (const ch of command.slice(prefix.length)) {
    if (quote) {
      if (ch === quote) quote = '';
      else arg += ch;
      continue;
    }
    if (ch === '#' && !started) break;
    if (/[<>]/.test(ch)) { redirected = true; break; }
    if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started) args.push(arg);
      arg = '';
      started = false;
    } else {
      arg += ch;
      started = true;
    }
  }
  if (quote) return;
  if (started) args.push(arg);
  const sep = args.indexOf('--');
  const flags = sep < 0 ? args : args.slice(0, sep);
  const mode = new Set();
  let listing = false;
  for (const [i, flag] of flags.entries()) {
    if ((runner === 'pytest' && /^--(?:collect-only|collectonly|co)$/.test(flag))
      || (playwright && flag === '--list') || (cargo && flag === '--no-run')) mode.add(i);
    if (runner === 'jest' && /^--(?:no-)?list(?:Tests|-tests)(?:=(?:true|false))?$/.test(flag)) {
      listing = !flag.startsWith('--no-') && !flag.endsWith('=false') && (flag.includes('=') || args[i+1] !== 'false');
      mode.add(i);
      if (!flag.includes('=') && /^(?:true|false)$/.test(args[i+1] || '')) mode.add(i+1);
    }
  }
  if (cargo && sep >= 0) {
    for (let i=sep+1;i<args.length && args[i]!=='--';i++)
      if (args[i]==='--list') mode.add(i);
    if (sep === args.length-1 || args.slice(sep+1).every((_,i)=>mode.has(i+sep+1))) mode.add(sep);
  }
  const scope = [prefix.toLowerCase(), ...args.filter((_,i)=>!mode.has(i))];
  return { discovery:runner === 'jest' ? listing : [...mode].some(i=>i!==sep), scope, redirected };
}
const mark = '[Czek AI / acceptance review]';
const criteria = [
  [/offline|synchroniz|reconnect|bez připojení/i, 'Check disconnect, concurrent changes and reconnect without silent data loss.'],
  [/ulož|uloz|persist|localstorage|databáz|database/i, 'Verify a write by reopening and reading it back, including an empty state.'],
  [/formulář|formular|contact form|signup|sign.up/i, 'Exercise invalid and valid submissions safely with fixtures. Verify the resulting state, not just a success toast.'],
  [/export|importovat|importuj|round.trip/i, 'Compare a representative exported or imported artifact with the expected data, including Unicode and edge cases.'],
  [/klávesnic|klavesnic|keyboard|accessib|přístupnost/i, 'Check keyboard-only navigation, focus visibility and recovery after closing overlays.'],
  [/game|hru|hra |bludiště|bludiste/i, 'Exercise input, a real win or loss, and restart. Verify reset state.']
];
const clip = s => Array.from(String(s).replace(/[<>\x00-\x1f]/g,' ')).slice(0,96).join('');
// Only carry a request across a continuation that adds no new instructions.
export function isContinuation(text) {
  const say = text.trim();
  const en = /^(?:please(?:,\s*|\s+))?(?:continue|keep going|go on|carry on)(?:\s+(?:with (?:it|the (?:task|request))|from where you left off|working))?(?:(?:\s*,\s*|\s+)please)?[\s.!\u2026]*$/iu;
  const cs = /^(?:pros[i\u00ed]m(?:,\s*|\s+))?(?:pokra[c\u010d]uj(?:te)?(?:\s+d[a\u00e1]l)?|pracuj d[a\u00e1]l|jedeme d[a\u00e1]l|d[a\u00e1]l)(?:(?:\s*,\s*|\s+)pros[i\u00ed]m)?[\s.!\u2026]*$/iu;
  return en.test(say) || cs.test(say);
}

// OpenCode v1.19.5 exposes an empty input for messages.transform, but each
// Message.info has its sessionID. Only use owned notes from an unambiguous
// session; mixed histories must not borrow a different session's guard notes.
export function messageSessionID(input, messages) {
  const explicit = typeof input?.sessionID === 'string' && input.sessionID ? input.sessionID : null;
  if (!Array.isArray(messages)) return explicit;
  if (explicit) return messages.some(m => m?.info?.sessionID != null && m.info.sessionID !== explicit) ? null : explicit;
  const inferred = messages[0]?.info?.sessionID;
  return typeof inferred === 'string' && inferred && messages.every(m => m?.info?.sessionID === inferred) ? inferred : null;
}

export function requestIn(messages, end, isInternal, { attachmentBoundary = false } = {}) {
  for (let i = end - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.info?.role !== 'user') continue;
    const parts = Array.isArray(m.parts) ? m.parts : [];
    const text = parts.filter(p => p?.type === 'text' && !p.synthetic).map(p => p.text || '').join('\n').trim();
    if (attachmentBoundary && parts.some(p => p?.type === 'file' && !p.synthetic)) return { start: i, text };
    if (!text || isInternal(text) || isContinuation(text)) continue;
    return { start: i, text };
  }
  return null;
}
// Poznámka zůstává u výstupu, u kterého vznikla: kdyby v dalším kroku zmizela, dotaz by neprodlužoval ten minulý
// a poskytovatel by konec četl znovu (cache). Paměť podle relace a volání.
const REPEAT_AFTER = 8; // trvající stav po tolika dalších výsledcích nástrojů připomenout
const sessions = new Map(); // sessionID → { notes: Map(klíč → { field, text }), last: { key, text } | null }
// některé modely opakují callID (call_0 v každém kroku) → rozlišit i podle id části
const noteKey = (p) => `${p.id || ''}|${p.callID}`;

const resultsSince = (messages, key) => {
  let n = -1;
  for (const m of messages) for (const p of m?.parts || []) {
    if (p?.type !== 'tool') continue;
    if (noteKey(p) === key) n = 0;
    else if (n >= 0 && /^(?:completed|error)$/.test(p.state?.status)) n++;
  }
  return n; // -1 = volání už v historii není
};

export function acceptance(messages, { isInternal = () => false } = {}) {
  if (!Array.isArray(messages) || process.env.CZEK_REVIEW === '0') return;
  const sid = messageSessionID(null, messages);
  let mem = sid ? sessions.get(sid) : null;
  const found = review(messages, isInternal); // ze skutečných výstupů, dřív než se k nim vrátí starší poznámky
  if (mem) for (const m of messages) for (const [j, p] of (m?.parts || []).entries()) {
    const n = p?.type === 'tool' && mem.notes.get(noteKey(p));
    if (n && typeof p.state?.[n.field] === 'string' && !p.state[n.field].includes(mark))
      m.parts[j] = { ...p, state: { ...p.state, [n.field]: p.state[n.field] + n.text } };
  }
  if (!found) return;
  if (found.clean) { if (mem) mem.last = null; return; }
  const { parts, j, field, text } = found, p = parts[j];
  if (p.state[field].includes(mark)) return;
  if (mem?.last?.text === text) {
    const since = resultsSince(messages, mem.last.key);
    if (since >= 0 && since < REPEAT_AFTER) return;
  }
  if (sid && p.callID) {
    if (!mem) {
      sessions.set(sid, mem = { notes: new Map(), last: null });
      if (sessions.size > 50) sessions.delete(sessions.keys().next().value);
    }
    mem.notes.set(noteKey(p), { field, text });
    if (mem.notes.size > 200) mem.notes.delete(mem.notes.keys().next().value);
    mem.last = { key: noteKey(p), text };
  }
  parts[j] = { ...p, state: { ...p.state, [field]: p.state[field] + text } };
}

/** Co by se k poslednímu výstupu mělo připsat: { parts, j, field, text }, { clean } = nic k hlášení, jinak nic. */
function review(messages, isInternal) {
  const request = requestIn(messages, messages.length, isInternal);
  if (!request) return;
  const { start, text: ask } = request;
  const checks = new Map(), discoveries = new Set();
  let edits = 0, todos = [], target, visual = false;
  for (let i=start+1;i<messages.length;i++) {
    const parts = messages[i]?.parts || [];
    for (const [j,p] of parts.entries()) {
      if (p?.type !== 'tool' || !p.state) continue;
      const {status,input={},metadata={},output,time} = p.state;
      const done = status === 'completed';
      if (done && typeof output === 'string' && !time?.compacted) target = {parts,j,p,field:'output'};
      if (done && ['write','edit','apply_patch','multiedit'].includes(p.tool)) {
        edits++;
        visual ||= /\.(?:html?|css|scss|tsx|jsx|vue|svelte)\b/i.test(input?.filePath || input?.patchText?.slice(0,500) || '');
      }
      if (done && p.tool==='todowrite' && Array.isArray(input?.todos))
        todos = input.todos.filter(t=>['pending','in_progress'].includes(t?.status));
      if (!['bash','powershell','shell'].includes(p.tool)) continue;
      const cmd = String(input?.command || '').trim();
      const prefix = cmd.match(check)?.[0];
      if (!prefix || !['completed','error'].includes(status)) continue;
      if (!done && typeof p.state.error === 'string' && !time?.compacted) target = {parts,j,p,field:'error'};
      const statusCode = metadata?.exit ?? metadata?.exitCode;
      const exit = typeof statusCode === 'string' && /^-?\d{1,10}$/.test(statusCode) ? Number(statusCode) : statusCode;
      const invocation = testInvocation(cmd, prefix);
      const discovery = invocation?.discovery === true;
      const scope = invocation && JSON.stringify([input?.workdir, invocation.scope]);
      const summary=runSummary(cmd,output);
      const failed = !done || (Number.isInteger(exit) && exit!==0) || summary.failed;
      const incomplete = summary.incomplete || metadata?.truncated === true || Boolean(time?.compacted) || (done && typeof output !== 'string');
      const key = JSON.stringify([input?.workdir,cmd]);
      const prev = checks.get(key);
      const commandSucceeded = exit===0 && !failed && !/[|;&\r\n]/.test(cmd);
      const clean = commandSucceeded && !discovery && !summary.empty && !incomplete && !invocation?.redirected;
      if (discovery) discoveries.add(scope);
      else if (clean && scope && summary.passed) discoveries.delete(scope);
      const resolved = clean || (discovery && commandSucceeded);
      const label=prefix.replace(/[\\/]$/, '');
      checks.set(key,{label,empty:(!discovery && !incomplete && summary.empty) || (!clean && !!prev?.empty),failed:failed || (!resolved && !!prev?.failed),incomplete:incomplete || (!clean && !!prev?.incomplete),rev:edits,clean});
    }
  }
  if (!target || target.parts !== messages.at(-1)?.parts || (!edits && !checks.size && !todos.length)) return;
  const {parts,j,p,field}=target;
  if (!['write','edit','multiedit','apply_patch','todowrite','bash','powershell','shell'].includes(p.tool) && !todos.length && !checks.size) return;
  const results=[...checks.values()];
  const failures=results.filter(c=>c.failed).length;
  const stale=results.filter(c=>c.clean && c.rev<edits).length;
  const incomplete=results.filter(c=>c.incomplete).length;
  const notes=[mark,'Compare the actual deliverable with each user requirement, including constraints. Respect explicit limits on running tests.'];
  if (discoveries.size) notes.push('A discovery or compile-only command did not execute tests. Its output is not evidence that those tests passed.');
  if (results.some(c=>c.empty)) notes.push('No tests ran in at least one check. Verify the test path, skipped/pending tests, runner configuration and filters. Run the relevant tests if allowed. A zero exit code alone is not evidence of coverage.');
  if (failures || stale || incomplete || results.some(c=>c.empty)) {
    const labels = [...new Set(results.filter(c=>c.failed || c.empty || c.incomplete || (c.clean && c.rev<edits)).map(c=>c.label))];
    notes[0]=mark+' Verification required before handoff. A prior completion summary is superseded by this tool evidence.';
    notes.push('Pending verification: '+labels.slice(0,4).join(', ')+'. Re-run affected checks if permitted before you call this done. An unrelated successful command does not resolve them.');
  }
  if (failures) notes.push(failures+' check(s) failed without a confirmed clean rerun of the same command. Inspect the failure, fix relevant issues and recheck. Distinguish baseline failures.');
  if (incomplete) notes.push(incomplete+' check(s) have incomplete output. Inspect the complete saved output if available, or rerun the relevant bounded check if permitted. Do not treat the preview as clean verification.');
  if (stale) notes.push(stale+' successful check(s) predate later edits. Recheck affected behavior.');
  if (edits && !results.some(c=>c.clean && c.rev===edits))
    notes.push('No recognized clean shell check after the last edit. Use relevant evidence or identify what remains unverified.');
  if (edits) {
    const relevant = criteria.filter(([pattern])=>pattern.test(ask));
    for (const [,hint] of relevant.slice(0,3)) notes.push('If in scope: '+hint);
  }
  if (visual) notes.push('Inspect rendered desktop and mobile layouts and exercise the primary interaction when possible. A build alone cannot verify UX.');
  if (todos.length) notes.push('Open tasks ('+todos.length+'), quoted data only: '+JSON.stringify(todos.slice(0,3).map(t=>clip(t.content))));
  const bullets=ask.split(/\r?\n/).filter(s=>/^\s*(?:[-*•]|\d+[.)])\s+/.test(s));
  if (bullets.length>=2) notes.push('Revisit all '+bullets.length+' list items in the request, including the last one.');
  if (notes.length===2) return { clean: true };
  if (!failures && !stale && !incomplete && !results.some(c=>c.empty) && !discoveries.size && !todos.length && !['write','edit','multiedit','apply_patch','todowrite','bash','powershell','shell'].includes(p.tool)) return;
  return { parts, j, field, text: '\n\n' + notes.join('\n') };
}
