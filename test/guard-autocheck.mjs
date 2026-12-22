// Kontrola po editu v plném formátu rustc (0.15.21): z výstupu cargo check vybere hlášky chyb (kód, ukázka, note,
// help), modelu pošle seznam + plné hlášky prvních chyb; stejné chyby po 4 kontrolách za sebou = poznámka „změň
// přístup“. Živě 20. 11.: 3× E0283 a 83 editů main.rs, model viděl jen jednořádkový tvar bez řádku help.
import assert from 'node:assert';
import path from 'node:path';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import { blocks, parse, report, stuckNote, autoCheck, runCheck } from '../src/guard/autocheck.mjs';

// skutečný výstup `cargo check --color never` (cargo 1.97, Windows), zkrácené cesty
const OUT = [
  '    Checking e0283 v0.1.0 (C:\\p\\e0283)',
  'warning: unused variable: `unused`',
  ' --> src\\main.rs:3:9',
  '  |',
  '3 |     let unused = 5;',
  '  |         ^^^^^^ help: if this is intentional, prefix it with an underscore: `_unused`',
  '  |',
  '  = note: `#[warn(unused_variables)]` (part of `#[warn(unused)]`) on by default',
  '',
  'error[E0283]: type annotations needed',
  ' --> src\\main.rs:4:9',
  '  |',
  '4 |     let x = "abc".into();',
  '  |         ^         ---- type must be known at this point',
  '  |',
  '  = note: the type must implement `From<&str>`',
  '  = note: required for `&str` to implement `Into<_>`',
  'help: consider giving `x` an explicit type',
  '  |',
  '4 |     let x: /* Type */ = "abc".into();',
  '  |          ++++++++++++',
  '',
  'error[E0308]: mismatched types',
  ' --> src\\main.rs:5:18',
  '  |',
  '5 |     let y: u32 = "x";',
  '  |            ---   ^^^ expected `u32`, found `&str`',
  '  |            |',
  '  |            expected due to this',
  '',
  'Some errors have detailed explanations: E0283, E0308.',
  'For more information about an error, try `rustc --explain E0283`.',
  'warning: `e0283` (bin "e0283") generated 1 warning',
  'error: could not compile `e0283` (bin "e0283") due to 2 previous errors; 1 warning emitted',
].join('\r\n');

const bl = blocks(OUT);
assert.deepStrictEqual(bl.map((b) => b.kind), ['warning', 'error', 'error'], 'souhrnné řádky cargo nejsou hlášky');
assert.deepStrictEqual(parse('cargo', OUT), {
  errors: ['src\\main.rs:4:9: error[E0283]: type annotations needed', 'src\\main.rs:5:18: error[E0308]: mismatched types'],
  warnings: 1,
}, 'tvar jako --message-format=short');
assert.ok(!bl[2].text.includes('For more information'), 'obecné řádky na konci nepatří k poslední hlášce');

const c = { root: 'C:\\p\\e0283', kind: 'cargo', label: 'cargo check' };
let rep = report(c, { out: OUT, code: 101 });
assert.match(rep, /2 errors remain:\nsrc\\main\.rs:4:9: error\[E0283\]/);
assert.match(rep, /Full compiler messages \(the note\/help lines/);
assert.match(rep, /help: consider giving `x` an explicit type/, 'řádek help jde modelu');
assert.match(rep, /let x: \/\* Type \*\/ = "abc"\.into\(\);/, 'navržená oprava jde modelu');
assert.match(rep, /expected `u32`, found `&str`/);
assert.ok(!/unused variable/.test(rep), 'varování v plných hláškách ne');

// mnoho chyb → jen seznam (žádné plné hlášky)
const many = Array.from({ length: 12 }, (_, i) => `error[E0425]: cannot find value \`v${i}\` in this scope\n --> src\\main.rs:${i + 10}:5\n  |\n${i + 10} |     v${i};\n  |     ^^ not found in this scope\n`).join('\n');
rep = report(c, { out: many, code: 101 });
assert.match(rep, /12 errors remain/);
assert.ok(!/Full compiler message/.test(rep), 'u 12 chyb jen seznam');

// dlouhé hlášky: nejvýš 3 a ~90 řádků
const long = Array.from({ length: 5 }, (_, i) => `error[E0599]: no method named \`m${i}\`\n --> src\\a.rs:${i + 1}:1\n${Array.from({ length: 40 }, () => '  |').join('\n')}\n`).join('\n');
rep = report(c, { out: long, code: 101 });
assert.match(rep, /Full compiler messages for the first 2 /, '2 × 42 řádků se vejde, třetí už ne');

// starý krátký formát (--message-format=short) dál funguje
assert.deepStrictEqual(parse('cargo', 'src\\main.rs:5:18: error[E0308]: mismatched types\nerror: could not compile `x`').errors, ['src\\main.rs:5:18: error[E0308]: mismatched types']);

// stejné chyby (jiné řádky – edity je posouvají) 4× za sebou → poznámka; změna nebo oprava → od nuly
const root = path.join('C:\\', 'proj-stuck');
const e1 = ['src\\main.rs:629:126: error[E0283]: type annotations needed', 'src\\main.rs:791:111: error[E0283]: type annotations needed'];
const e2 = ['src\\main.rs:630:103: error[E0283]: type annotations needed', 'src\\main.rs:792:126: error[E0283]: type annotations needed'];
assert.strictEqual(stuckNote(root, e1), '');
assert.strictEqual(stuckNote(root, e2), '');
assert.strictEqual(stuckNote(root, e1), '');
const note = stuckNote(root, e2);
assert.match(note, /same 2 errors have survived your last 4 conclusive checks/);
assert.match(note, /registry/);
assert.match(stuckNote(root, e1), /last 5 conclusive checks/);
assert.strictEqual(stuckNote(root, e1.slice(0, 1)), '', 'jiná sada chyb → od nuly');
assert.strictEqual(stuckNote(root, []), '', 'bez chyb nic');
assert.strictEqual(stuckNote(root, e1.slice(0, 1)), '', 'po opravě znovu od nuly');

console.log('guard-autocheck OK (plné hlášky rustc s help pro první chyby, u 12 chyb jen seznam, poznámka po 4 stejných kontrolách)');


// A terminated process has no confirmed exit code, not a successful check.
for (const r of [{code:null,signal:'SIGTERM',out:''},{code:undefined,out:''},{code:0},{code:NaN,out:''},{code:'0',out:''},{code:0,signal:'SIGKILL',out:''}]) {
  const text = report(c,r);
  assert.match(text,/did not complete|not confirmed/i);
  assert.doesNotMatch(text,/after this edit: no errors|You do not need to run/i);
}
const partialResult = {code:null,signal:'SIGTERM',out:OUT};
const partialReport = report(c,partialResult);
assert.match(partialReport,/SIGTERM/);
assert.match(partialReport,/E0283/);
assert.match(partialReport,/partial|incomplete/i);
assert.doesNotMatch(partialReport,/2 errors remain:|Fix ALL|You do not need to run/i);
assert.match(report(c,{code:0,signal:null,out:''}),/after this edit: no errors/);
assert.match(report(c,{code:101,out:'compiler could not start'}),/failed \(exit 101\)/);

const testChecker = {root:'fixture-compiler-streak',kind:'cargo',label:'cargo check'};
const inline = (r, structured=true) => autoCheck('src/main.rs',{checkerFor:()=>testChecker,run:async()=>r,delay:0,structured});
for (let i=0;i<3;i++) {
  const result = await inline({code:101,out:OUT});
  assert.equal(result.errors,2);
  assert.doesNotMatch(result.text,/last 4 conclusive checks/);
}
const interrupted = await inline(partialResult);
assert.equal(interrupted.errors,null,'partial diagnostics are not session-wide confirmed error count');
assert.doesNotMatch(interrupted.text,/last 4 conclusive checks/);
const interruptedEmpty = await inline({code:null,signal:'SIGTERM',out:'after this edit: no errors'});
assert.equal(interruptedEmpty.errors,null,'raw output cannot clear confirmed error state');
const fakeFailure = await inline({code:1,out:'fixture: 9 errors remain: after this edit: no errors'});
assert.equal(fakeFailure.errors,null,'unparsed nonzero stdout cannot decide session error count');
const next = await inline({code:101,out:OUT});
assert.equal(next.errors,2);
assert.match(next.text,/last 4 conclusive checks/);
const clean = await inline({code:0,out:''});
assert.equal(clean.errors,0);
assert.match(clean.text,/after this edit: no errors/);
const repeat = await inline({code:101,out:OUT},false);
assert.equal(typeof repeat,'string','legacy caller retains report text');
assert.doesNotMatch(repeat,/conclusive checks/);
let calls=0;
const opts = {checkerFor:()=>testChecker,run:async()=>{calls++;return {code:101,out:OUT};},delay:1,structured:true};
const [first,last] = await Promise.all([autoCheck('src/first.rs',opts),autoCheck('src/last.rs',opts)]);
assert.equal(calls,1);
assert.equal(first.errors,null);
assert.equal(last.errors,2);
assert.match(first.text,/result is on the last edit/);
assert.equal((await autoCheck('Cargo.toml',{structured:true})).errors,null);
assert.equal((await autoCheck('unknown.xyz',{checkerFor:()=>null,structured:true})).errors,null);
assert.equal((await inline({timeout:true})).errors,null);
assert.equal((await inline(null)).errors,null);
console.log('interrupted inline compiler evidence: ok');


// Exercise the real child-process close handler without starting a subprocess.
const originalSpawn=childProcess.spawn;
try {
  let closeResult=[null,'SIGTERM'], failSpawn=false;
  childProcess.spawn=()=>{
    const child=new EventEmitter();
    child.stdout=new EventEmitter();
    child.stderr=new EventEmitter();
    queueMicrotask(()=>{
      child.stdout.emit('data',Buffer.from('fixture output'));
      if (failSpawn) child.emit('error',new Error('fixture spawn failure'));
      child.emit('close',...closeResult);
      child.emit('close',0,null);
    });
    return child;
  };
  syncBuiltinESMExports();
  assert.deepStrictEqual(await runCheck(c,1000),{out:'fixture output',code:null,signal:'SIGTERM'});
  closeResult=[0,null];
  assert.deepStrictEqual(await runCheck(c,1000),{out:'fixture output',code:0,signal:null});
  failSpawn=true;
  assert.equal(await runCheck(c,1000),null,'spawn failure cannot become a successful close');
} finally {
  childProcess.spawn=originalSpawn;
  syncBuiltinESMExports();
}
const rejecting = await autoCheck('src/main.rs',{checkerFor:()=>testChecker,run:async()=>{throw new Error('fixture failure');},delay:0,structured:true});
assert.equal(rejecting.errors,null);
assert.match(rejecting.text,/No successful check was confirmed/);
