// czek-guard: jádro detekce smyček (src/guard/guard-core.mjs). Scénáře podle skutečných případů.
import assert from 'node:assert';
import { Guard, announcesNext, plansOnly } from '../src/guard/guard-core.mjs';

// S1: 10× stejný read se stejným výsledkem → poznámka po 3., blok nejpozději u 5. volání
{
  const g = new Guard();
  const a = { filePath: 'C:/p/src/app.rs' };
  let noted = 0, blockedAt = 0;
  for (let i = 1; i <= 10 && !blockedAt; i++) {
    if (g.before('read', a)) { blockedAt = i; break; }
    if (g.after('read', a, 'same content')) noted = noted || i;
  }
  assert.strictEqual(noted, 3, 'note at 3rd identical call');
  assert.strictEqual(blockedAt, 5, 'blocked at 5th identical call');
}
// S1 polling: stejný build, ale výstup se mění → žádný blok
{
  const g = new Guard();
  const a = { command: 'npm run build 2>&1 | tail -40' };
  for (let i = 1; i <= 10; i++) { assert.strictEqual(g.before('bash', a), null); g.after('bash', a, 'out ' + i); }
}
// čekání na log (sleep; tail) se nepočítá vůbec
{
  const g = new Guard();
  const a = { command: 'sleep 30; tail -20 build.log' };
  for (let i = 1; i <= 8; i++) { assert.strictEqual(g.before('bash', a), null); assert.strictEqual(g.after('bash', a, 'Compiling'), ''); }
}
// S6 (živý případ 12. 11.): edit app.rs +1 −1 → cargo check | head -20 → … dokola
{
  const g = new Guard();
  const notes = [];
  for (let i = 1; i <= 6; i++) {
    notes.push(g.after('edit', { filePath: 'C:\\p\\src\\app.rs', oldString: 'let a = ' + i + ';', newString: 'let a: u32 = ' + i + ';' }, 'Edit applied'));
    notes.push(g.after('bash', { command: 'cargo check 2>&1 | head -20' }, 'error[E0' + i + ']: something'));
  }
  const all = notes.join('\n');
  const firstTiny = notes.findIndex((n) => /one-line edit of C:\\p\\src\\app\.rs/.test(n));
  assert.strictEqual(firstTiny, 4, 'tiny-edit note on the 3rd small edit: ' + firstTiny);
  assert.match(all, /output limited to 20 lines/, 'truncated check note');
  assert.ok((all.match(/one-line edit/g) || []).length <= 2, 'not on every edit');
}
// S6b (živě 13. 11.: cargo check 2>&1 | head -30): příkaz se rozšíří ještě před spuštěním
{
  const g = new Guard();
  const a = { command: 'cd /c/p && cargo check 2>&1 | head -30' };
  assert.strictEqual(g.widen('bash', a), true);
  assert.strictEqual(a.command, 'cd /c/p && cargo check --message-format=short 2>&1 | head -200');
  assert.match(g.after('bash', a, 'src/app.rs:1:1: error: x'), /widened this command \(output was cut to 30 lines/);
  const b = { command: 'npx tsc --noEmit | head -n 20' };
  assert.strictEqual(g.widen('bash', b), true);
  assert.strictEqual(b.command, 'npx tsc --noEmit | head -n 200');
  for (const cmd of ['git log | head -5', 'cargo check 2>&1 | head -300', 'cargo check --message-format=json | head -10']) {
    const c = { command: cmd };
    const changed = g.widen('bash', c);
    if (cmd.includes('json')) assert.strictEqual(c.command, 'cargo check --message-format=json | head -200');
    else assert.strictEqual(changed, false, cmd);
  }
  assert.strictEqual(g.widen('read', { filePath: 'x' }), false);
}
// velké edity různých souborů → nic
{
  const g = new Guard();
  for (let i = 1; i <= 6; i++) assert.strictEqual(g.after('edit', { filePath: 'f' + i + '.rs', oldString: 'a\nb\nc\nd\ne', newString: 'x\ny\nz\nw\nv\nq' }, 'ok'), '');
}
// ping-pong A-B-A-B
{
  const g = new Guard();
  const A = { command: 'ls src' }, B = { command: 'ls target' };
  let out = '';
  for (let i = 0; i < 3; i++) { out += g.after('bash', A, 'a' + i); out += g.after('bash', B, 'b' + i); }
  assert.match(out, /alternating between the same two calls/);
}
// #25254: nepovedené edity téhož souboru prokládané jinými voláními → po 3 blok, read ho uvolní
{
  const g = new Guard();
  const f = 'C:/p/src/app.ts';
  for (let i = 1; i <= 3; i++) {
    const a = { filePath: f, oldString: 'const x = ' + i, newString: 'const x: number = ' + i };
    assert.strictEqual(g.before('edit', a), null, 'edit ' + i + ' allowed');
    g.fail('edit', a, 'Could not find oldString in the file.');
    g.after('bash', { command: 'npm test ' + i }, 'fail ' + i); // jiná práce mezi tím
  }
  const blocked = g.before('edit', { filePath: f, oldString: 'y', newString: 'z' });
  assert.match(blocked, /3 edits of C:\/p\/src\/app\.ts have failed.*Read C:\/p\/src\/app\.ts again/s);
  assert.strictEqual(g.before('edit', { filePath: 'C:/p/src/other.ts', oldString: 'y', newString: 'z' }), null, 'other file not blocked');
  g.after('read', { filePath: f }, '1: const x = 5');
  assert.strictEqual(g.before('edit', { filePath: f, oldString: 'y', newString: 'z' }), null, 'read unblocks');
  // vlastní blok guardu se jako další selhání nepočítá
  g.fail('edit', { filePath: f }, 'Error: Blocked by czek-guard: …');
  assert.strictEqual(g.failed.size, 0);
}
// 5 stejných NEPOVEDENÝCH editů (after se u chyby nevolá) → blok jako u stejného výsledku
{
  const g = new Guard();
  const a = { filePath: 'x.rs', oldString: 'a', newString: 'b' };
  let blockedAt = 0;
  for (let i = 1; i <= 8 && !blockedAt; i++) {
    if (g.before('edit', a)) { blockedAt = i; break; }
    g.fail('edit', a, 'Could not find oldString');
    g.failed.clear(); // izolovat pravidlo stejného vstupu od pravidla selhání souboru
  }
  assert.strictEqual(blockedAt, 5, 'identical failing call blocked at 5th: ' + blockedAt);
}
// +1 −1 tam a zpět
{
  const g = new Guard();
  const f = 'src/app.rs';
  assert.strictEqual(g.after('edit', { filePath: f, oldString: 'let a = 1;\nlet b = 2;\nlet c = 3;\nlet d = 4;', newString: 'let a: u8 = 1;\nlet b = 2;\nlet c = 3;\nlet d = 4;' }, 'ok'), '');
  const n = g.after('edit', { filePath: f, oldString: 'let a: u8 = 1;\nlet b = 2;\nlet c = 3;\nlet d = 4;', newString: 'let a = 1;\nlet b = 2;\nlet c = 3;\nlet d = 4;' }, 'ok');
  assert.match(n, /reverses the requested text of one of your earlier edits of src\/app\.rs/);
}
// mnoho editů téhož souboru za úkol (velké, různé) → poznámka u 8.; nová zpráva uživatele nuluje
{
  const g = new Guard();
  const big = (i) => ({ filePath: 'App.svelte', oldString: `a${i}\nb\nc\nd\ne`, newString: `x${i}\ny\nz\nw\nv` });
  const notes = [];
  for (let i = 1; i <= 8; i++) notes.push(g.after('edit', big(i), 'ok'));
  assert.strictEqual(notes.findIndex((n) => /changed App\.svelte 8 times/.test(n)), 7);
  g.userTurn();
  for (let i = 9; i <= 12; i++) assert.doesNotMatch(g.after('edit', big(i), 'ok'), /times for this request/);
}
// todowrite: krátké potvrzení místo celého JSON, 4. za sebou bez práce → blok, jiná práce nuluje
{
  const g = new Guard();
  const todos = [{ content: 'Fix blank window', status: 'in_progress' }, { content: 'Add tests', status: 'pending' }, { content: 'Setup', status: 'completed' }];
  const s = g.shrink('todowrite', { todos }, JSON.stringify(todos, null, 2));
  assert.match(s, /3 items: 1 completed, 1 in progress, 1 pending/);
  assert.match(s, /Work on: "Fix blank window"/);
  assert.strictEqual(g.shrink('read', { filePath: 'a' }, 'x'), null);
  assert.strictEqual(new Guard({ todoShrink: false }).shrink('todowrite', { todos }, 'x'), null);
  for (let i = 1; i <= 3; i++) { assert.strictEqual(g.before('todowrite', { todos }), null); g.after('todowrite', { todos }, s + i); }
  assert.match(g.before('todowrite', { todos }), /todowrite was called 3 times in a row/);
  g.after('read', { filePath: 'a.js' }, 'x');
  assert.strictEqual(g.before('todowrite', { todos }), null, 'work in between resets');
}
// oznámený, ale neudělaný krok (4. 12.)
for (const t of ["Now the deal for sections. Let me run the deal line and photos pick.", 'OK, now I’ll write index.html.', 'Návrh je jasný. Teď vytvořím index.html:', 'Next, let me check the page.', 'Dále přidám mapu.', "I'll build the page now."]) assert.ok(announcesNext(t), t);
for (const t of ['Přidám opakování do `pridej` v `src/rezervace.js:35` a `src/app.js:31`. Ověřím `npm test` a `GET /api/rezervace` s `den=2027-03-05` (za 10 týdnů).', 'Plán:\n1. Upravím ceny.js\n2. Spustím testy', "I'll add the field to the form and run the tests.", 'Chyba je v obsazeno. Opravím to.']) assert.ok(plansOnly(t), t);
for (const t of ['Hotovo. Přidám ještě, že testy prošly.', 'Můžu začít?', 'Přidám to, až mi napíšeš barvu.', 'Kurt se blokuje, protože se porovnává jen začátek. Opravím to na požádání.', 'Funkce vrací cenu v haléřích.', 'Let me know if you want it.', '']) assert.ok(!plansOnly(t), 'ne: ' + t);
for (const t of ['Hotovo, stránka je v index.html.', 'The page is done. Let me know if you want changes.', 'Let me ask: which colour?', 'Web je hotový. Teď ho můžeš otevřít v prohlížeči.', 'Teď funguje i na mobilu.', "Let me explain what I did.\n\nThe bug was in main.js and it is fixed.", "I'll be happy to adjust it.", 'Opravil jsem chybu. Dále stačí spustit npm start.', '']) assert.ok(!announcesNext(t), 'ne: ' + t);
console.log('guard OK');

// Independent file identity: two packages commonly contain index.ts.
{
  const a = 'packages/client/src/index.ts', b = 'packages/server/src/index.ts';
  const edit = (filePath, n) => ({filePath, oldString:'old'+n,newString:'new'+n});
  const g = new Guard();
  for(let i=0;i<3;i++) g.fail('edit',edit(a,i),'stale oldString');
  assert.equal(g.before('edit',edit(b,9)),null,'other package must not inherit failures');
  assert.match(g.before('edit',edit(a,9)),/3 edits/);
  g.after('read',{filePath:b},'other package');
  assert.match(g.before('edit',edit(a,9)),/3 edits/,'other package read cannot clear failed edits');
  g.after('write',{filePath:b},'other package');
  assert.match(g.before('edit',edit(a,9)),/3 edits/,'other package write cannot clear failed edits');
  g.after('read',{filePath:a},'actual fresh file');
  assert.equal(g.before('edit',edit(a,9)),null);
  const h=new Guard({turnEdits:2,tinyEdits:2,repeat:100});
  assert.equal(h.after('edit',{filePath:a,oldString:'x',newString:'y'},'ok'),'');
  assert.equal(h.after('edit',{filePath:b,oldString:'y',newString:'x'},'ok'),'','not an undo or second edit of A');
  const same=h.after('edit',{filePath:a,oldString:'y',newString:'x'},'ok');
  assert.match(same,/one-line edit/);
  assert.match(same,/reverses the requested text of one/);
  assert.match(same,/2 times for this request/);
  h.userTurn();
  assert.doesNotMatch(h.after('edit',edit(a,10),'ok'),/times for this request/);
}

// The generic repeat signature must not merge two legitimate paths containing spaces.
{
  const a={filePath:'packages/a  b/index.ts',oldString:'x',newString:'y'};
  const b={...a,filePath:'packages/a b/index.ts'};
  const g=new Guard();
  for(let i=0;i<4;i++){assert.equal(g.before('edit',a),null);g.after('edit',a,'same');}
  assert.match(g.before('edit',a),/exact edit call/);
  assert.equal(g.before('edit',b),null);
}
// Relative aliases resolve against the instance directory, not process.cwd or worktree.
{
  const windows=process.platform==='win32';
  const base=windows?'C:/monorepo/nested':'/monorepo/nested';
  const a={filePath:'packages/client/index.ts'}, absolute={filePath:base+'/packages/client/index.ts'};
  const g=new Guard({block:100},base);
  for(let i=0;i<3;i++)g.fail('edit',a,'stale');
  assert.match(g.before('edit',absolute),/3 edits/);
  assert.match(g.before('edit',{file_path:base+'/packages/client/index.ts'}),/3 edits/);
  assert.equal(g.before('edit',{filePath:base+'/packages/Client/index.ts'}),null);
  if(windows){
    assert.match(g.before('edit',{filePath:'c:\\monorepo\\nested\\packages\\client\\index.ts'}),/3 edits/);
    assert.equal(g.before('edit',{filePath:'C:packages/client/index.ts'}),null);
    assert.equal(g.before('edit',{filePath:'\\packages\\client\\index.ts'}),null);
    assert.equal(g.before('edit',{filePath:'\\\\?\\C:\\monorepo\\nested\\packages\\client\\index.ts'}),null);
  }else{
    assert.equal(g.before('edit',{filePath:base+'/packages\\client/index.ts'}),null);
    assert.equal(g.before('edit',{filePath:base+'/link/../packages/client/index.ts'}),null);
  }
  g.after('read',{path:absolute.filePath},'fresh');
  assert.equal(g.before('edit',a),null);
  for(let i=0;i<3;i++)g.fail('edit',a,'stale');
  g.directory=base+'/another';
  assert.equal(g.before('edit',a),null);
  assert.match(g.before('edit',absolute),/3 edits/);
  g.directory=base;
  assert.match(g.before('edit',a),/3 edits/);
}

// Whitespace is program text, not formatting noise. A succession of genuine
// edits to a string literal must not hit the exact-repeat guard.
{
  const path='src/example.py';
  const edit=i=>({filePath:path,oldString:'s = "a'+' '.repeat(i)+'b"',newString:'s = "a'+' '.repeat(i+1)+'b"'});
  const g=new Guard({tinyEdits:100,turnEdits:100});
  for(let i=1;i<=5;i++){
    assert.equal(g.before('edit',edit(i)),null,'distinct whitespace-sensitive edit '+i);
    assert.doesNotMatch(g.after('edit',edit(i),'Edit applied'),/reverses the requested text of one|exact edit call/);
  }
  const back={filePath:path,oldString:edit(5).newString,newString:edit(5).oldString};
  assert.match(g.after('edit',back,'Edit applied'),/reverses the requested text of one/,'actual inverse stays detected');
}
// File reads can have identical input but a changing indentation-sensitive result.
{
  const g=new Guard();
  const a={filePath:'src/example.py'};
  for(let i=1;i<=5;i++){
    assert.equal(g.before('read',a),null,'different read results should not block');
    const note=g.after('read',a,'1: '+' '.repeat(i)+'return 0');
    assert.doesNotMatch(note,/same result each time/);
  }
  const same=new Guard();
  for(let i=0;i<4;i++){assert.equal(same.before('read',a),null);same.after('read',a,'1:    return 0');}
  assert.match(same.before('read',a),/exact read call/);
}
// Exact contents even with no top-level path (apply_patch), and nested edits.
for(const [tool,args] of [
  ['write',i=>({filePath:'src/example.py',content:'x = "a'+' '.repeat(i)+'b"'})],
  ['multiedit',i=>({filePath:'src/example.py',edits:[{oldString:'x = "ab"',newString:'x = "a'+' '.repeat(i)+'b"'}]})],
  ['apply_patch',i=>({patchText:'*** Begin Patch\n*** Update File: src/example.py\n@@\n-x = "ab"\n+x = "a'+' '.repeat(i)+'b"\n*** End Patch'})],
]){
  const g=new Guard({turnEdits:100});
  for(let i=1;i<=5;i++){
    assert.equal(g.before(tool,args(i)),null,'distinct '+tool+' '+i);
    assert.doesNotMatch(g.after(tool,args(i),'ok'),/exact .* call/);
  }
  const same=new Guard({turnEdits:100});
  for(let i=0;i<4;i++){assert.equal(same.before(tool,args(1)),null);same.after(tool,args(1),'ok');}
  assert.match(same.before(tool,args(1)),/exact .* call/);
}

// A successful literal result and a failure are not identical observations.
{
  const g=new Guard({failEdits:100,turnEdits:100,tinyEdits:100});
  const a={filePath:'src/example.py',oldString:'a',newString:'b'};
  for(let i=0;i<2;i++){
    assert.equal(g.before('edit',a),null);
    g.after('edit',a,'ERR message');
    assert.equal(g.before('edit',a),null);
    g.fail('edit',a,'message');
  }
  assert.equal(g.before('edit',a),null);
}
// Exact errors (failure threshold tested independently) and stable key order.
{
  const g=new Guard({failEdits:100});
  const a={filePath:'src/example.py',oldString:'a',newString:'b'};
  for(let i=1;i<=5;i++){
    assert.equal(g.before('edit',a),null);
    g.fail('edit',a,'Observed "a'+' '.repeat(i)+'b"');
  }
  const same=new Guard({failEdits:100});
  for(let i=0;i<4;i++){assert.equal(same.before('edit',a),null);same.fail('edit',a,'same failure');}
  assert.match(same.before('edit',{newString:'b',oldString:'a',filePath:a.filePath}),/exact edit call/);
}
// The scoped change must preserve approximate non-file repetition behavior.
{
  const g=new Guard();
  for(let i=0;i<4;i++)g.after('other',{command:'echo text'},'same'+' '.repeat(i+1)+'output');
  assert.match(g.before('other',{command:'echo  text'}),/exact other call/);
}

// Kontrola po úpravě souboru není opakování (i se stejným výsledkem); bez úpravy ano.
{
  const g=new Guard(), t={command:'npm test'};
  for(let i=0;i<9;i++){assert.equal(g.before('bash',t),null);assert.doesNotMatch(g.after('bash',t,'1 failing'),/this exact bash call/);g.after('edit',{filePath:'a.js',oldString:'a'+i,newString:'b'+i},'ok');}
  for(let i=0;i<4;i++)g.after('bash',t,'1 failing');
  assert.match(g.before('bash',t),/exact bash call/);
}
// Shell quoting, line breaks and workdir are execution inputs, not prose.
for(const [a,b] of [
  [{command:"printf '%s' 'a b'"},{command:"printf '%s' 'a  b'"}],
  [{command:'cat "my file.txt"'},{command:'cat "my  file.txt"'}],
  [{command:'echo one\n echo two'},{command:'echo one echo two'}],
  [{command:'npm test',workdir:'C:/a b'},{command:'npm test',workdir:'C:/a  b'}],
]){
  const g=new Guard();
  for(let i=0;i<4;i++){assert.equal(g.before('bash',a),null);g.after('bash',a,'same');}
  assert.match(g.before('bash',a),/exact bash call/);
  assert.equal(g.before('bash',b),null);
}
{
  const a={command:'npm test'};
  const g=new Guard({},'C:/repo/client');
  for(let i=0;i<4;i++)g.after('bash',a,'same');
  g.directory='C:/repo/server';
  assert.equal(g.before('bash',a),null);
  g.directory='C:/repo/client';
  assert.match(g.before('bash',a),/exact bash call/);
}
{
  const g=new Guard();
  const a={command:'git diff'};
  for(let i=1;i<=5;i++){
    assert.equal(g.before('bash',a),null);
    assert.doesNotMatch(g.after('bash',a,'+'+' '.repeat(i)+'return 0'),/same result each time/);
  }
  const h=new Guard();
  for(let i=0;i<2;i++){h.after('bash',a,'ERR message');h.fail('bash',a,'message');}
  assert.equal(h.before('bash',a),null);
  const j=new Guard();
  for(let i=1;i<=5;i++){assert.equal(j.before('bash',a),null);j.fail('bash',a,'failure '+ ' '.repeat(i)+'detail');}
}
// Widening receipts must belong to a real call, not a string-keyed history.
{
  const g=new Guard();
  const a={command:'npm run build | head -5',workdir:'C:/repo/client'};
  assert.equal(g.widen('bash',a),true);
  const other={command:a.command,workdir:'C:/repo/server'};
  assert.doesNotMatch(g.after('bash',other,'ok'),/widened this command/);
  const note=g.after('bash',a,'ok');
  assert.match(note,/widened this command.*5 lines/);
  assert.doesNotMatch(note,/This is the full list/);
  assert.doesNotMatch(g.after('bash',{...a},'ok'),/widened this command/);
  const b={command:'npm run build | head -10',workdir:a.workdir};
  const c={command:'npm run build | head -20',workdir:a.workdir};
  g.widen('bash',b);g.widen('bash',c);
  assert.match(g.after('bash',c,'ok'),/widened this command.*20 lines/);
  assert.match(g.after('bash',b,'ok'),/widened this command.*10 lines/);
}
// The truncated-check streak must stay in the same scope.
{
  const a={command:'npm run test | head -10',workdir:'C:/repo/client'};
  const b={...a,workdir:'C:/repo/server'};
  const g=new Guard();
  assert.doesNotMatch(g.after('bash',a,'one'),/You ran this check/);
  assert.doesNotMatch(g.after('bash',b,'one'),/You ran this check/);
  assert.match(g.after('bash',a,'two'),/You ran this check 2 times/);
}

// Guard may widen a real simple compiler pipeline, but must never edit literal
// script/text, comments, filenames, unsupported head syntax or other pipelines.
for(const command of [
  'echo "cargo check | head -5"',
  "printf '%s' 'npm run build | head -10'",
  'echo cargo check | head -5',
  'node Makefile.js 2>&1 | head -5 # make',
  'echo text # cargo check | head -5',
  'cargo check \\| head -5',
  'cargo check | head -5K',
  'cargo check | head -5 file.txt',
  'cargo check | head -5 | tail -1',
  'cat file | head -5; cargo check',
  'cargo check > saved.log | head -5',
  'cargo check | head -5 > sample.log',
  'cargo check | head -5 && echo done',
  'cargo check | head -5\nprintf done',
  'cargo check | head -5\u2028',
  'cargo check | head -5\u2029',
  'cargo check || head -5',
  'npm run build --help | head -5',
]){
  const g=new Guard();
  const a={command};
  assert.equal(g.widen('bash',a),false,command);
  assert.equal(a.command,command);
  g.after('bash',a,'first');
  assert.doesNotMatch(g.after('bash',a,'second'),/You ran this check|widened this command/,command);
}
for(const [command,expected] of [
  ['cargo check 2>&1 | head -5','cargo check --message-format=short 2>&1 | head -200'],
  ['cd /c/p && cargo build --release | head -n20','cd /c/p && cargo build --message-format=short --release | head -n200'],
  ['cargo clippy -- -D warnings | head -5','cargo clippy -- -D warnings | head -200'],
  ['cargo check --message-format=json | head -n 10','cargo check --message-format=json | head -n 200'],
  ['npx tsc --noEmit | head -n 20','npx tsc --noEmit | head -n 200'],
  ['npm run check --silent 2>&1 | head -5','npm run check --silent 2>&1 | head -200'],
]){
  const g=new Guard();
  const a={command};
  assert.equal(g.widen('bash',a),true,command);
  assert.equal(a.command,expected,command);
  assert.match(g.after('bash',a,'fixture'),/widened this command/);
}


// Only standalone waiting/log observation may skip repeat detection; an
// incidental sleep/tail/cat substring must not exempt a compound action.
for (const command of [
  'printf "%s" "sleep 1;"',
  'git grep "sleep 1;"',
  'sleep 1; npm run check',
  'tail -20 build.log && npm run test',
  'cat build.log; git status',
  'cat build.log | head -5',
  'cat build.log.txt',
  'tail-helper build.log',
  'sleep-test',
  'tail -20 build.log # comment',
  'sleep 1\nnpm run check',
  'tail -20 "$(printf build.log)"',
  'tail -20 build.log > copy.log',
  'cat build.log\u2028',
]) {
  const g=new Guard(), a={command};
  for(let i=1;i<=4;i++){
    assert.equal(g.before('bash',a),null,command);
    const note=g.after('bash',a,'same');
    if(i===3)assert.match(note,/same result each time/,command);
  }
  assert.match(g.before('bash',a),/exact bash call/,command);
}
for (const command of [
  'sleep 30',
  'sleep 0.5',
  'tail -20 build.log',
  'tail -n 80 "C:/Project Files/build.log"',
  "cat 'C:/Project Files/build.log'",
  'cat "C:/Project Files/build.log"',
  'sleep 1; tail -n 20 build.log',
  'sleep 1 && cat build.log',
  'tail --lines=20 -- build.log 2>/dev/null',
]) {
  const g=new Guard(), a={command};
  for(let i=0;i<8;i++){
    assert.equal(g.before('bash',a),null,command);
    assert.equal(g.after('bash',a,'same'),'',command);
  }
}

// Kolečko tří a víc volání (anomalyco/opencode#59339: git status → diff --stat → diff, 200× za 87 minut).
{
  const bash = (command) => ['bash', { command }], turn = [bash('git status --short'), bash('git diff --stat'), bash('git diff a.txt')];
  const spin = (seq, rounds, out = (a) => 'out ' + JSON.stringify(a)) => { const g = new Guard(); for (let n = 0; n < rounds * seq.length; n++) { const [t, a] = seq[n % seq.length]; const m = g.before(t, a); if (m) return { n, m, g }; g.after(t, a, out(a, n)); } return { n: null, g }; };
  const r = spin(turn, 60); assert.equal(r.n, 12, 'zastaví po čtyřech kolech'); assert.match(r.m, /circle of 3 calls/);
  for (let i = 0; i < 2; i++) assert.ok(r.g.before(...turn[(i + 1) % 3]), 'i další volání kolečka'); assert.equal(r.g.loopVerdict(), 'nudge');
  assert.equal(spin([...turn, bash('git log -1'), bash('ls'), bash('cat a.txt'), bash('cat b.txt')], 60).n, 28, 'kolečko sedmi volání');
  // úprava tam a zpátky s testem po každé: žádný nový výsledek → taky kolečko
  const flip = [['edit', { filePath: '/p/a.js', oldString: 'x = 1', newString: 'x = 2' }], bash('npm test'), ['edit', { filePath: '/p/a.js', oldString: 'x = 2', newString: 'x = 1' }], bash('npm test')];
  assert.ok(spin(flip, 60).n <= 18, 'úprava tam a zpátky');
  // co kolečko není: mezi stejnými příkazy přibývá nová práce, výsledek se mění, nebo se ptá uživatel
  const g = new Guard(); for (let i = 0; i < 30; i++) { for (const [t, a] of [['edit', { filePath: '/p/a.js', oldString: 'a' + i, newString: 'b' + i }], bash('npm test'), bash('git status --short'), bash('git diff --stat')]) { assert.equal(g.before(t, a), null, `nová úprava ${i}`); g.after(t, a, 'same'); } }
  assert.equal(spin(turn, 15, (a, n) => 'jiný výstup ' + n).n, null, 'výsledek se mění');
  const u = new Guard(); for (let i = 0; i < 12; i++) { if (i && i % 3 === 0) u.userTurn(); const [t, a] = turn[i % 3]; assert.equal(u.before(t, a), null, 'každé kolo si řekl uživatel'); u.after(t, a, 'same'); }
  assert.equal(new Guard({ cycle: false }).cycle('x'), 0);
}
