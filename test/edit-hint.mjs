import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { editHints } from '../src/guard/edit-hint.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-edit-hint-'));
try {
  const sample = path.join(dir, 'app.js');
  fs.writeFileSync(sample, [
    'function init() {',
    '  const a = 1;',
    '  const b = 2;',
    '  return a + b;',
    '}',
    '',
    'function greet(name) {',
    '  const msg = "Ahoj " + name;',
    '  console.log(msg);',
    '  return msg;',
    '}',
    '',
    'const x = 0;',
    'const x2 = 0;',
  ].join('\r\n'));

  // 1. Not found due to indentation mismatch -> attaches closest snippet with exact line numbers + CRLF note
  const msgs1 = [{
    info: { role: 'assistant' },
    parts: [{
      type: 'tool',
      tool: 'edit',
      state: {
        status: 'error',
        input: { filePath: 'app.js', oldString: 'function greet(name) {\nconst msg = "Ahoj " + name;\nconsole.log(msg);' },
        error: 'Could not find oldString in the file. It must match exactly.',
      },
    }],
  }];
  assert.equal(editHints(msgs1, { root: dir }), 1);
  assert.match(msgs1[0].parts[0].state.error, /\[Czek AI \/ edit hint\]/);
  assert.match(msgs1[0].parts[0].state.error, /app\.js:\d+-\d+/);
  assert.match(msgs1[0].parts[0].state.error, /CRLF/);
  assert.match(msgs1[0].parts[0].state.error, /7: function greet\(name\) \{/);
  // Idempotent on second call
  assert.equal(editHints(msgs1, { root: dir }), 0);

  // 2. Multiple matches -> lists exact line numbers
  const dup = path.join(dir, 'dup.js');
  fs.writeFileSync(dup, 'let a = 1;\n// sep\nlet a = 1;\n// sep\nlet a = 1;\n');
  const msgs2 = [{
    info: { role: 'assistant' },
    parts: [{
      type: 'tool',
      tool: 'edit',
      state: {
        status: 'error',
        input: { filePath: 'dup.js', oldString: 'let a = 1;' },
        error: 'oldString found multiple times and requires more code context to uniquely identify the intended match',
      },
    }],
  }];
  assert.equal(editHints(msgs2, { root: dir }), 1);
  assert.match(msgs2[0].parts[0].state.error, /Found at line\(s\): 1, 3, 5\./);

  // 3. Sensitive files and traversal outside root are strictly ignored
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, 'API_KEY=secretvalue1234567890\n');
  const msgs3 = [{
    info: { role: 'assistant' },
    parts: [
      { type: 'tool', tool: 'edit', state: { status: 'error', input: { filePath: '.env', oldString: 'API_KEY=secret' }, error: 'Could not find oldString' } },
      { type: 'tool', tool: 'edit', state: { status: 'error', input: { filePath: '../outside.js', oldString: 'foo' }, error: 'Could not find oldString' } },
    ],
  }];
  assert.equal(editHints(msgs3, { root: dir }), 0);

  // 4. Změna už v souboru je → říct to, ne nabízet podobné místo
  fs.writeFileSync(path.join(dir, 'done.js'), 'a();\nconst port = process.env.PORT || 3000;\nb();\n');
  const failed = (id) => ({ info: { role: 'assistant' }, parts: [{ type: 'tool', tool: 'edit', callID: id, state: { status: 'error', input: { filePath: 'done.js', oldString: 'const port = 3000;', newString: 'const port = process.env.PORT || 3000;' }, error: 'Could not find oldString in the file.' } }] });
  const msgs4 = [failed('c4')];
  assert.equal(editHints(msgs4, { root: dir }), 1);
  assert.match(msgs4[0].parts[0].state.error, /already in the file \(from line 2\)/); assert.doesNotMatch(msgs4[0].parts[0].state.error, /Closest match/);
  // 5. v dalším kroku (OpenCode pošle původní text) je tip na stejném místě znak po znaku, i když se soubor mezitím změnil
  fs.writeFileSync(path.join(dir, 'done.js'), 'jinak\n');
  const msgs5 = [failed('c4'), { info: { role: 'assistant' }, parts: [{ type: 'text', text: 'dál' }] }];
  assert.equal(editHints(msgs5, { root: dir }), 0); assert.equal(msgs5[0].parts[0].state.error, msgs4[0].parts[0].state.error);

  { const same = [{ info: { role: 'assistant' }, parts: [{ type: 'tool', tool: 'edit', callID: 'c9', state: { status: 'error', error: 'No changes to apply: oldString and newString are identical.', input: { filePath: 'done.js', oldString: 'a', newString: 'a' } } }] }]; assert.equal(editHints(same, { root: dir }), 1); assert.match(same[0].parts[0].state.error, /cause of your problem is therefore not here/); assert.equal(editHints(same, { root: dir }), 0); }
  console.log('edit-hint OK (fuzzy CRLF match, idempotent, multiple-match lines, sensitive/traversal blocked)');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
