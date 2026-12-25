// B6: hook tool.definition zkracuje verbose popisy nástrojů bash/compress/task (stejná sémantika),
// ZDARMA_TOOL_DESC=0 vypne, cizí popis se nepřepíše. IT 8: přidány edit/read/grep/glob/write/webfetch/skill/clone_site.
// node test/tool-desc.mjs
import assert from 'node:assert';
import { toolDescHook } from '../src/guard/tooldesc.mjs';

const pad = 'X'.repeat(3000); // verbose balast originálu
const run = (toolID, description) => { const o = { description }; toolDescHook({ toolID }, o); return o.description; };

// bash: zkratka drží provozní význam
const bashLong = 'Executes a given bash command in a persistent shell session with optional timeout.\n' + pad + '\nBe aware: OS: linux, Shell: bash\n';
const bashShort = run('bash', bashLong);
assert.ok(bashShort.length < bashLong.length / 2, `bash zkrácen aspoň 2× (${bashLong.length} → ${bashShort.length})`);
assert.ok(!bashShort.includes(pad), 'balast pryč');
for (const k of ['workdir', '/tmp/opencode', 'Glob', 'Grep', 'Read', 'timeout', '120000', '2000 lines', '51200 bytes', '&&', ';', 'git status', 'git diff', 'never commit secrets', 'gh', 'PR URL']) assert.ok(bashShort.includes(k), 'bash význam: ' + k);
assert.ok(bashShort.includes('Be aware: OS: linux, Shell: bash'), 'dynamický řádek OS/shell zachován');

// compress: hranice, placeholdery, formát
const compLong = 'Collapse a range in the conversation into a detailed summary.\n' + pad;
const compShort = run('compress', compLong);
assert.ok(compShort.length < compLong.length / 2, `compress zkrácen (${compLong.length} → ${compShort.length})`);
assert.ok(!compShort.includes(pad));
for (const k of ['startId', 'endId', 'mNNNN', '(bN)', 'dcp-message-id', 'topic', 'summary', 'BATCHING', 'verbatim', 'acceptance criteria']) assert.ok(compShort.includes(k), 'compress význam: ' + k);

// task: subagent_type, task_id, kdy nepoužít
const taskLong = 'Launch a new agent to handle complex, multistep tasks autonomously.\n' + pad;
const taskShort = run('task', taskLong);
assert.ok(taskShort.length < taskLong.length / 2, `task zkrácen (${taskLong.length} → ${taskShort.length})`);
assert.ok(!taskShort.includes(pad));
for (const k of ['subagent_type', 'task_id', 'Read/Glob', 'Grep', 'concurren', 'fresh context', 'proactively']) assert.ok(taskShort.includes(k), 'task význam: ' + k);

// IT 8: edit/read/grep/glob/write/webfetch/skill/clone_site – stejná sémantika, balast pryč
const it8 = {
  edit: { marker: 'Performs exact string replacements in files.', keys: ['read_many', 'indentation', 'line-number prefix', 'oldString', 'replaceAll', 'FAILS', 'never write new files', 'emojis'] },
  read: { marker: 'Read a file or directory from the local filesystem.', keys: ['absolute', '2000 lines', 'offset', '1-indexed', 'truncated', 'Grep', 'Glob', 'read_many', 'PDFs'] },
  grep: { marker: '- Fast content search tool that works with any codebase size', keys: ['regular expressions', 'include', 'line numbers', 'rg', 'Task tool'] },
  glob: { marker: '- Fast file pattern matching tool that works with any codebase size', keys: ['**/*.js', 'file paths', 'name patterns', 'Task tool'] },
  write: { marker: 'Writes a file to the local filesystem.', keys: ['Overwrites', 'read_many', 'editing existing files', 'README', 'emojis'] },
  webfetch: { marker: '- Fetches content from a specified URL', keys: ['markdown', 'text', 'html', 'HTTPS', 'read-only', 'summarized'] },
  skill: { marker: 'Load a specialized skill when the task at hand matches', keys: ['system prompt', 'instructions', 'resources'] },
  clone_site: { marker: 'Make a faithful local copy of a live website to use as a design reference', keys: ['.czek/clone', 'desktop.png', 'mobile.png', 'design.json', 'offline/index.html', 'Chrome/Edge', 'CSS variables'] },
};
for (const [id, c] of Object.entries(it8)) {
  const long = c.marker + '\n' + pad;
  const s = run(id, long);
  assert.ok(s.length < long.length / 2, `${id} zkrácen (${long.length} → ${s.length})`);
  assert.ok(!s.includes(pad), `${id}: balast pryč`);
  for (const k of c.keys) assert.ok(s.includes(k), `${id} význam: ${k}`);
}

// kill switch = přesně staré chování
process.env.ZDARMA_TOOL_DESC = '0';
assert.strictEqual(run('bash', bashLong), bashLong, 'ZDARMA_TOOL_DESC=0 ponechá originál');
assert.strictEqual(run('compress', compLong), compLong);
assert.strictEqual(run('edit', it8.edit.marker + '\n' + pad), it8.edit.marker + '\n' + pad);
delete process.env.ZDARMA_TOOL_DESC;

// cizí nástroj a změněný popis (OpenCode upgrade) se nepřepíšou
assert.strictEqual(run('todowrite', 'Track task progress.\n' + pad), 'Track task progress.\n' + pad, 'cizí nástroj beze změny');
assert.strictEqual(run('bash', 'New bash description from a future OpenCode.\n' + pad), 'New bash description from a future OpenCode.\n' + pad, 'známka neshodná → originál');
toolDescHook(undefined, undefined); // nevyhodí chybu
toolDescHook({ toolID: 'bash' }, { description: 42 });

// IT 11: inertní "$schema" se odebrá z parameters i jsonSchema, zbytek schéma zůstane; ZDARMA_TOOL_SCHEMA=0 ho nechá být
const withSchema = () => {
  const s = { type: 'object', $schema: 'https://json-schema.org/draft/2020-12/schema', properties: { a: { type: 'string' } }, required: ['a'] };
  const o = { description: 'x', parameters: { ...s }, jsonSchema: { ...s } };
  toolDescHook({ toolID: 'bash' }, o);
  return o;
};
const stripped = withSchema();
assert.ok(!('$schema' in stripped.parameters), 'parameters bez $schema');
assert.ok(!('$schema' in stripped.jsonSchema), 'jsonSchema bez $schema');
assert.strictEqual(stripped.parameters.type, 'object');
assert.deepStrictEqual(stripped.parameters.properties, { a: { type: 'string' } }, 'schéma jinak nedotčeno');
process.env.ZDARMA_TOOL_SCHEMA = '0';
const kept = withSchema();
assert.ok('$schema' in kept.parameters && '$schema' in kept.jsonSchema, 'ZDARMA_TOOL_SCHEMA=0 ponechá $schema');
delete process.env.ZDARMA_TOOL_SCHEMA;

console.log('tool-desc: ok');