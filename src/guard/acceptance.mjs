// Recompute on the model-facing copy. Never store prompts or run shell commands here.
const check = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|build|lint|check|typecheck|e2e|validate)(?:[:\-][\w-]+)?|(?:npx\s+)?(?:vitest|jest|tsc|playwright test)|node\s+(?:--test|--check|\.?[\\/]?tests?[\\/])|(?:python3?\s+-m\s+)?pytest|cargo\s+(?:test|check|build)|go\s+test|dotnet\s+test|mvn\s+test)(?=\s|$|[\w.\\/-]*\.[cm]?js\b)/i;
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
export function acceptance(messages) {
  if (!Array.isArray(messages) || process.env.CZEK_REVIEW === '0') return;
  let start = messages.length - 1;
  while (start >= 0 && messages[start]?.info?.role !== 'user') start--;
  if (start < 0) return;
  const ask = (messages[start].parts || []).filter(p=>p.type==='text' && !p.synthetic).map(p=>p.text).join('\n');
  if (!ask.trim()) return;
  const checks = new Map();
  let edits = 0, todos = [], target, visual = false;
  for (let i=start+1;i<messages.length;i++) {
    const parts = messages[i]?.parts || [];
    for (const [j,p] of parts.entries()) {
      if (p?.type !== 'tool' || !p.state) continue;
      const {status,input={},metadata={},output,time} = p.state;
      const done = status === 'completed';
      if (done && typeof output === 'string' && !time?.compacted) target = {parts,j,p};
      if (done && ['write','edit','apply_patch','multiedit'].includes(p.tool)) {
        edits++;
        visual ||= /\.(?:html?|css|scss|tsx|jsx|vue|svelte)\b/i.test(input?.filePath || input?.patchText?.slice(0,500) || '');
      }
      if (done && p.tool==='todowrite' && Array.isArray(input?.todos))
        todos = input.todos.filter(t=>['pending','in_progress'].includes(t?.status));
      if (!['bash','powershell','shell'].includes(p.tool)) continue;
      const cmd = String(input?.command || '').trim();
      if (!check.test(cmd) || !['completed','error'].includes(status)) continue;
      const exit = metadata?.exit ?? metadata?.exitCode;
      const failed = !done || (Number.isInteger(exit) && exit!==0) ||
        /^(?:FAIL\s|# fail [1-9]|\s*[1-9]\d* failed\b|Tests:\s+[1-9]\d* failed)/m.test(String(output || '').slice(-6000));
      const key = JSON.stringify([input?.workdir,cmd]);
      const prev = checks.get(key);
      const clean = exit===0 && !failed && !/[|;&\r\n]/.test(cmd);
      const label=cmd.match(check)[0].replace(/[\\/]$/, '');
      checks.set(key,{label,failed:failed || (!clean && !!prev?.failed),rev:edits,clean});
    }
  }
  if (!target || target.parts !== messages.at(-1)?.parts || (!edits && !checks.size && !todos.length)) return;
  const {parts,j,p}=target;
  if (!['write','edit','multiedit','apply_patch','todowrite','bash','powershell','shell'].includes(p.tool) && !todos.length && !checks.size) return;
  if (p.state.output.includes(mark)) return;
  const results=[...checks.values()];
  const failures=results.filter(c=>c.failed).length;
  const stale=results.filter(c=>c.clean && c.rev<edits).length;
  const notes=[mark,'Compare the actual deliverable with each user requirement, including constraints. Respect explicit limits on running tests.'];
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
  if (!failures && !stale && !todos.length && !['write','edit','multiedit','apply_patch','todowrite','bash','powershell','shell'].includes(p.tool)) return;
  parts[j]={...p,state:{...p.state,output:p.state.output+'\n\n'+notes.join('\n')}};
}
