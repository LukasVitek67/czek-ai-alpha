// Model, který neumí skončit (src/guard/finish.mjs): co je jen hlášení konce, kdy na něj upozornit a kdy vzít nástroje.
import assert from 'node:assert/strict';
import { Finish, echoOnly, finishTool, FINISH_PREFIX } from '../src/guard/finish.mjs';

for (const c of ['echo "Task complete"', "echo 'Done - all 15 tests pass'", 'cd "C:/a b" && echo "Done"', 'echo Done', 'echo "a" && echo "b"', 'printf "hotovo\\n"', 'echo "Český text: Všech 15 testů projde (0 selhání)."', 'echo "=== FINAL ===" ; echo "HTML: 284 lines"']) assert.ok(echoOnly(c), c);
for (const c of ['echo $PATH', 'echo "x" > a.txt', 'echo "x" >> a.txt', 'echo "$(git log -1)"', 'echo `date`', 'echo "y" | npm init', 'npm test && echo ok', 'echo "=== X ===" && node build.js', 'cat a.txt', 'printf "%s" "sleep 1;"', '', 'echo "a" | tee b.txt', 'echoes']) assert.ok(!echoOnly(c), c);
for (const t of ['finish', 'done', 'attempt_completion', 'task_complete', 'final_answer', 'submit']) assert.ok(finishTool(t), t);
for (const t of ['ls', 'tail', 'agent-browser', 'read_file', 'finish_line_chart']) assert.ok(!finishTool(t), t);

const OK = 'ℹ tests 15\nℹ pass 15\nℹ fail 0\n', BAD = 'ℹ tests 15\nℹ pass 13\nℹ fail 2\n', sh = (command) => ['bash', { command }];
const run = (f, [tool, args], out = '', exit = 0) => { const stop = f.before('s', tool, args); return stop ? { stop } : { note: f.after('s', tool, args, out, exit) }; };

{ // skutečný konec Nemotronu: testy prošly, pak echo, finish a zase testy
  const f = new Finish(); run(f, ['write', { filePath: 'a.js' }]);
  assert.equal(run(f, sh('npm test 2>&1'), OK).note, '', 'první prošlé testy bez řečí');
  assert.match(run(f, sh('npm test 2>&1 | tail -5'), OK).note, /already passed \(15 tests\) and no file changed/);
  assert.match(run(f, ['invalid', { tool: 'finish', error: 'x' }]).note, /no `finish` tool/);
  const { stop } = run(f, sh('echo "Task complete"')); assert.ok(stop.startsWith(FINISH_PREFIX)); assert.match(stop, /`npm test` passed \(15 tests\)/);
  f.turn('s', true); assert.equal(f.before('s', ...sh('echo "Done"')), null, 'po naší výzvě se nezastavuje podruhé');
}
{ // výpis uříznutý tak, že výsledek není vidět: po prošlých testech bez úpravy je to zase jen ohlašování, jinak ne
  const f = new Finish(); assert.equal(run(f, sh('npm test 2>&1 | tail -2'), 'ℹ duration_ms 90').note, ''); run(f, sh('npm test'), OK);
  assert.match(run(f, sh('npm test 2>&1 | grep -E "(pass|fail)"'), 'nic').note, /already passed/); assert.match(run(f, sh('npm test 2>&1 | tail -2'), 'ℹ duration_ms 90').note, /already passed/); assert.ok(run(f, sh('npm test 2>&1 | tail -1'), '').stop);
}
{ // echo bez testů: konec bez tvrzení o testech
  const f = new Finish(); run(f, sh('echo "Done"')); run(f, sh('echo "Done."')); const { stop } = run(f, sh('echo "All done"')); assert.ok(stop); assert.doesNotMatch(stop, /passed/);
}
{ // co konec není: po úpravě se testy pouštějí znovu právem, neprošlé testy a skutečná práce počítání ruší
  const f = new Finish();
  for (let i = 0; i < 6; i++) { run(f, ['edit', { filePath: 'a.js' }]); assert.equal(run(f, sh('npm test'), OK).note, '', 'po úpravě ' + i); }
  assert.ok(run(f, sh('npm test'), OK).note); assert.equal(run(f, sh('npm test'), BAD, 1).note, ''); assert.equal(run(f, sh('npm test'), OK).note, '', 'po neúspěchu znovu od začátku');
  run(f, sh('npm test'), OK); run(f, sh('echo "x"')); run(f, sh('npm run build'), 'built'); assert.equal(f.before('s', ...sh('echo "y"')), null, 'mezitím sestavil');
  const g = new Finish(); run(g, sh('npm test'), OK); run(g, sh('npm test'), OK); run(g, sh('npm test'), OK); assert.equal(g.before('s', ...sh('npm test -- --coverage > cov.txt')), null, 'výpis do souboru je práce');
  assert.equal(g.before('s', ...sh('git status')), null); assert.equal(g.before('s', 'read', { filePath: 'a.js' }), null);
  const h = new Finish(); for (const c of ['npm test', 'node --test']) assert.equal(run(h, sh(c), OK).note, '', 'jiný příkaz na testy poprvé');
}
console.log('guard-finish OK');
