// Recompute on the model-facing copy. Never store prompts or run shell commands here.
const check = /^(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|build|lint|check|typecheck|e2e|validate)(?:[:\-][\w-]+)?|(?:(?:npx(?:\.cmd)?|pnpm exec)\s+)?(?:vitest|jest|tsc|playwright test)|node\s+(?:--test|--check|\.?[\\/]?tests?[\\/])|(?:(?:python3?|py)\s+-m\s+|uv run )?(?:pytest|unittest)|(?:gradle|gradlew(?:\.bat)?) test|cargo\s+(?:test|check|build)|go\s+test|dotnet\s+test|mvn\s+test)(?=\s|$|[\w.\\/-]*\.[cm]?js\b)/i;
// An exit code of zero can mean that the runner did not discover a single test.
// Strip ANSI only from a bounded copy, never from the user's transcript.
function runSummary(command, output) {
  const text=String(output || '').slice(-12000).replace(/\x1b\[[0-9;]*m/g,'');
  const failed=/^[ \t]*(?:FAIL(?:ED)?(?:\s|!|:)|[#✖]\s*fail\s+[1-9]|(?:=+[ \t]*)?[1-9]\d* (?:failed|failing)\b|Tests:?\s+[1-9]\d* failed|test result:\s*FAILED\b|Failed:\s*[1-9])/mi.test(text);
  const isTest=/(?:^|[\s:-])(?:tests?|pytest|unittest|vitest|jest|e2e)(?:$|[\s:-])/i.test(command);
  const empty=isTest && /(?:\bno (?:test files?|tests?) (?:found|ran|collected|is available|to run)|^[ \t]*0 passing\b|^[ \t]*0 tests completed\b|\bcollected 0 items|\[no test files\]|^Ran 0 tests\b|^# tests 0\b|^test result: ok\. 0 passed; 0 failed|^[ \t]*Tests:?\s+\d+ skipped\s+\(\d+\))/mi.test(text);
  const passed=/(?:\b[1-9]\d* (?:passed|passing)\b|^Ran [1-9]\d* tests?\b|^# pass [1-9]|^ok\s+\S+|^Passed:\s*[1-9])/mi.test(text);
  return { failed, passed, empty: empty && !passed && !failed };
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
  return /^(?:(?:please\s+)?(?:continue|keep going|go on|carry on)(?:\s+(?:with (?:it|the (?:task|request))|from where you left off|working))?|(?:pros[ií]m\s+)?(?:pokra[cč]uj(?:te)?(?:\s+d[aá]l)?|pracuj d[aá]l|jedeme d[aá]l|d[aá]l))[\s.!…]*$/iu.test(text.trim());
}
function requestIn(messages, end, isInternal) {
  for (let i = end - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.info?.role !== 'user') continue;
    const text = (m.parts || []).filter(p => p.type === 'text' && !p.synthetic).map(p => p.text || '').join('\n').trim();
    if (!text || isInternal(text) || isContinuation(text)) continue;
    return { start: i, text };
  }
  return null;
}
export function acceptance(messages, { isInternal = () => false } = {}) {
  if (!Array.isArray(messages) || process.env.CZEK_REVIEW === '0') return;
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
      const invocation = testInvocation(cmd,prefix);
      const discovery = invocation?.discovery === true;
      const scope = invocation && JSON.stringify([input?.workdir, invocation.scope]);
      const summary=runSummary(cmd,output);
      const failed = !done || (Number.isInteger(exit) && exit!==0) || summary.failed;
      const key = JSON.stringify([input?.workdir,cmd]);
      const prev = checks.get(key);
      const commandSucceeded = exit===0 && !failed && !/[|;&\r\n]/.test(cmd);
      const clean = commandSucceeded && !discovery && !summary.empty && !invocation?.redirected;
      if (discovery) discoveries.add(scope);
      else if (clean && scope && summary.passed) discoveries.delete(scope);
      const resolved = clean || (discovery && commandSucceeded);
      const label=prefix.replace(/[\\/]$/, '');
      checks.set(key,{label,empty:(!discovery && summary.empty) || (!clean && !!prev?.empty),failed:failed || (!resolved && !!prev?.failed),rev:edits,clean});
    }
  }
  if (!target || target.parts !== messages.at(-1)?.parts || (!edits && !checks.size && !todos.length)) return;
  const {parts,j,p,field}=target;
  if (!['write','edit','multiedit','apply_patch','todowrite','bash','powershell','shell'].includes(p.tool) && !todos.length && !checks.size) return;
  if (p.state[field].includes(mark)) return;
  const results=[...checks.values()];
  const failures=results.filter(c=>c.failed).length;
  const stale=results.filter(c=>c.clean && c.rev<edits).length;
  const notes=[mark,'Compare the actual deliverable with each user requirement, including constraints. Respect explicit limits on running tests.'];
  if (discoveries.size) notes.push('A discovery or compile-only command did not execute tests. Its output is not evidence that those tests passed.');
  if (results.some(c=>c.empty)) notes.push('No tests ran in at least one check. Verify the test path, runner configuration and filters. Run the relevant tests if allowed. A zero exit code alone is not evidence of coverage.');
  if (failures || stale) {
    const labels = [...new Set(results.filter(c=>c.failed || (c.clean && c.rev<edits)).map(c=>c.label))];
    notes[0]=mark+' Verification required before handoff. A prior completion summary is superseded by this tool evidence.';
    notes.push('Pending verification: '+labels.slice(0,4).join(', ')+'. Re-run affected checks if permitted before you call this done. An unrelated successful command does not resolve them.');
  }
  if (failures) notes.push(failures+' check(s) failed without a confirmed clean rerun of the same command. Inspect the failure, fix relevant issues and recheck. Distinguish baseline failures.');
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
  if (notes.length===2) return;
  if (!failures && !stale && !results.some(c=>c.empty) && !discoveries.size && !todos.length && !['write','edit','multiedit','apply_patch','todowrite','bash','powershell','shell'].includes(p.tool)) return;
  parts[j]={...p,state:{...p.state,[field]:p.state[field]+'\n\n'+notes.join('\n')}};
}
