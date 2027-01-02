'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const files = require('../src/workbench/files');
const source = require('../src/workbench/source');
const { next, vault, createTasks } = require('../src/workbench/tasks');
const { createSessions, excerpt } = require('../src/workbench/sessions');
const projects = require('../src/workbench/projects');
const history = require('../src/workbench/history');
const { parts } = require('../src/workbench/markdown');

const tmp = fs.realpathSync.native(os.tmpdir()), root = fs.mkdtempSync(path.join(tmp, 'czek-project-'));
const cwd = path.join(root, 'Folder with spaces č');
fs.mkdirSync(cwd);
const git = (args, input) => execFileSync('git', args, { cwd, windowsHide: true, input, encoding: 'utf8',
  env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(root, 'empty'), GIT_CONFIG_NOSYSTEM: '1' } }).trim();
const write = (target, bytes) => fs.writeFileSync(path.join(cwd, target), bytes);

async function localFiles() {
  for (const name of ['', '.', '..', 'a/../b', 'a/.git/x', 'file:alt', 'C:\\Users\\file', '//foo', 'a/./b',
    'path\\file', '.env', '.env.local', 'id_rsa', 'NUL', '.npmrc', 'a\0b', '.ssh/id_rsa', 'cred.pem', 'foo./bar', 'foo /bar']) {
    assert.equal(files.safe(name), false, name);
  }
  write('read me.txt', 'before\r\n');
  write('.env', 'excluded');
  write('binary', Buffer.from([255, 0, 100]));
  await assert.rejects(files.read(cwd, 'binary'), /binary/);
  const a = await files.read(cwd, 'read me.txt');
  write('read me.txt', 'external');
  await assert.rejects(files.save(cwd, { path: 'read me.txt', text: 'lost', version: a.version }), /conflict/);
  assert.equal(fs.readFileSync(path.join(cwd, 'read me.txt'), 'utf8'), 'external');
  const b = await files.read(cwd, 'read me.txt');
  const saved = await files.save(cwd, { path: 'read me.txt', text: 'first\nsecond line\nthird', version: b.version });
  assert.equal(saved.version, (await files.read(cwd, 'read me.txt')).version);
  assert.ok(!(await files.list(cwd)).items.some(f => f.path === '.env'));
  assert.equal((await files.search(cwd, { query: 'rdme' })).items[0].path, 'read me.txt');
  assert.equal((await files.search(cwd, { query: 'SECOND', content: true })).items[0].line, 2);
  assert.equal((await files.search(cwd, { query: 'excluded', content: true })).items.length, 0);
  fs.mkdirSync(path.join(root, 'outside'));
  fs.writeFileSync(path.join(root, 'outside', 'test'), 'outside');
  const link = path.join(cwd, 'link');
  fs.symlinkSync(path.join(root, 'outside'), link, 'junction');
  await assert.rejects(files.read(cwd, 'link/test'), /path/);
  await assert.rejects(files.create(cwd, 'link/other'), /path/);
  assert.equal((await files.search(cwd, { query: 'outside', content: true })).items.length, 0);
  fs.unlinkSync(link);
  fs.mkdirSync(path.join(cwd, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
  write('docs/a.md', 'needle here');
  write('src/z.js', 'needle here');
  assert.deepEqual((await files.search(cwd, { query: 'needle', content: true })).items.map(x => x.path), ['src/z.js', 'docs/a.md']);
  await assert.rejects(files.search(cwd, { query: 'needle', content: true }, () => false), /cancelled/);
  fs.rmSync(path.join(cwd, 'docs'), { recursive: true, force: true });
  fs.rmSync(path.join(cwd, 'src'), { recursive: true, force: true });
  await assert.rejects(files.create(cwd, 'read me.txt'), /exists/);
  await assert.rejects(files.create(cwd, '../escape'), /path/);
  await assert.rejects(files.create(cwd, 'myproject/.env'), /path/);
  await assert.rejects(files.create(cwd, 'test.zip'), /binary/);
  const project = fs.mkdtempSync(path.join(root, 'new-'));
  await assert.rejects(source.setup(project, { action: 'init' }, async () => false), /cancelled/);
  assert.ok(!fs.existsSync(path.join(project, '.git')));
  await source.setup(project, { action: 'init' }, async () => true);
  assert.equal((await source.status(project)).branch, 'main');
  await assert.rejects(source.setup(project, { action: 'init' }, async () => true), /exists/);
  const clone = { action: 'clone', url: 'https://example.test/team/project.git', name: 'project' };
  for (const url of ['file:///tmp/test', 'https://user:pass@example.test/r', 'https://example.test/r?token=invalid', '-c', 'https://example.test/../r']) {
    await assert.rejects(source.setup(project, { ...clone, url }, () => false), /clone/);
  }
  await assert.rejects(source.setup(project, { ...clone, name: '../elsewhere' }, () => false), /clone/);
  await assert.rejects(source.setup(project, clone, () => false), /cancelled/);
  let command;
  const target = await source.setup(project, clone, () => true, async (dir, args, write, opts) => {
    assert.equal(dir, project);
    assert.ok(write && opts.remote);
    command = args;
  });
  assert.deepEqual(command, ['clone', '--no-recurse-submodules', '--', clone.url, clone.name]);
  assert.equal(target.dir, path.join(project, 'project'));
  await assert.rejects(source.setup(project, clone, () => { fs.mkdirSync(target.dir); return true; }), /exists/);
  await files.create(project, 'src/shared', true);
  await files.create(project, 'src/shared/deep/číslo.js');
  assert.equal((await files.read(project, 'src/shared/deep/číslo.js')).text, '');
  await assert.rejects(files.create(project, 'src/shared', true), /exists/);
  console.log('files OK · protected paths, binary, links, exact save, conflicts, search');
}
async function repository() {
  const oid = 'a'.repeat(40);
  const example = source.parse('# branch.oid ' + oid + '\0# branch.head feature/x\0# branch.ab +4 -3\0' +
    '2 R. N... 100644 100644 100644 old new R100 new name.txt\0old name.txt\0? two words\0');
  assert.equal(example.head, oid); assert.equal(example.branch, 'feature/x'); assert.equal(example.ahead, 4);
  assert.equal(example.behind, 3); assert.equal(example.files[0].from, 'old name.txt');
  assert.equal(example.files[0].path, 'new name.txt'); assert.equal(example.files[1].y, '?');
  git(['init', '-q', '-b', 'main']);
  const gitChange = async (action, params = {}, confirm = () => false) => {
    const { token } = await source.status(cwd);
    return source.change(cwd, { action, token, ...params }, confirm);
  };
  const names = { paths: ['read me.txt'] };
  const first = await source.status(cwd);
  assert.equal(first.branch, 'main'); assert.equal(first.head, '');
  const untrackedDiff = await source.diff(cwd, { path: 'read me.txt', staged: false });
  assert.ok(untrackedDiff.text.includes('+second line') && !untrackedDiff.text.includes('\r'), 'untracked CRLF diff normalized');
  assert.ok(first.files.find(f => f.path === '.env')?.blocked);
  await assert.rejects(gitChange('stage', { paths: ['.env'] }), /path/);
  await assert.rejects(gitChange('stage', { paths: ['../outside/test'] }), /path/);
  await gitChange('stage', names);
  await assert.rejects(source.change(cwd, { token: first.token, action: 'stage', ...names }), /moved/);
  assert.ok((await source.diff(cwd, { path: 'read me.txt', staged: true })).text.includes('+second line'));
  assert.equal((await source.status(cwd)).staged, 1);
  await assert.rejects(gitChange('commit', { message: 'Declined' }), /cancelled/);
  await gitChange('unstage', names);
  assert.equal(git(['diff', '--cached', '--name-only']), '');
  const tree = git(['mktree'], '');
  const head = git(['hash-object', '-t', 'commit', '-w', '--stdin'],
    'tree ' + tree + '\nauthor Test <test@example.invalid> 1000000000 +0000\ncommitter Test <test@example.invalid> 1000000000 +0000\n\nfixture\n');
  git(['update-ref', 'refs/heads/main', head]);
  assert.equal((await source.log(cwd)).commits[0].id, head);
  await assert.rejects(gitChange('switch', { branch: 'main' }), /clean/);
  await assert.rejects(gitChange('push'), /remote/);
  git(['remote', 'add', 'origin', 'https://github.com/example/project.git']);
  const state = await source.status(cwd);
  assert.equal(state.repo, 'example/project');
  await assert.rejects(gitChange('push'), /cancelled/);
  const calls = [];
  const fake = async (_, args) => { calls.push(args); return '[]'; };
  const args = { repo: state.repo, kind: 'pr', action: 'list' };
  const no = () => false;
  await source.github(cwd, args, no, fake);
  assert.deepEqual(calls[0].slice(-2), ['--repo', state.repo]);
  await assert.rejects(source.github(cwd, { ...args, repo: 'another/project' }, no, fake), /remote/);
  await assert.rejects(source.github(cwd, { ...args, action: 'view', number: '--foo' }, no, fake), /selection/);
  await assert.rejects(source.github(cwd, { ...args, action: 'merge', number: 7, head }, no, fake), /cancelled/);
  await assert.rejects(source.github(cwd, { ...args, action: 'approve', number: 7, body: 'OK' }, no, fake), /cancelled/);
  assert.equal(calls.length, 1);
  assert.equal(git(['rev-parse', 'HEAD']), head);
  const original = Array.from({ length: 28 }, (_, i) => 'row-' + i + '\n').join('');
  const blob = git(['hash-object', '-w', '--stdin'], original);
  const fixture = git(['mktree'], '100644 blob ' + blob + '\tpartial file.txt\n');
  const nextHead = git(['hash-object', '-t', 'commit', '-w', '--stdin'],
    'tree ' + fixture + '\nparent ' + head + '\nauthor Test <test@example.invalid> 1000000100 +0000\ncommitter Test <test@example.invalid> 1000000100 +0000\n\npartial fixture\n');
  git(['update-ref', 'refs/heads/main', nextHead]);
  git(['read-tree', 'HEAD']);
  const file = 'partial file.txt';
  const changed = original.replace('row-1\n', 'change first\n').replace('row-24\n', 'change last\n');
  write(file, changed);
  const patch = await source.diff(cwd, { path: file });
  assert.equal(patch.hunks.length, 2);
  await assert.rejects(gitChange('hunk', { path: file, hunk: 'invalid' }), /moved/);
  await gitChange('hunk', { path: file, hunk: patch.hunks[1] });
  assert.equal(git(['show', ':' + file]), original.replace('row-24\n', 'change last\n').trim());
  const prepared = await source.diff(cwd, { path: file, staged: true });
  await gitChange('hunk', { path: file, hunk: prepared.hunks[0], staged: true });
  assert.equal(git(['diff', '--cached', '--name-only']), '');
  assert.equal(fs.readFileSync(path.join(cwd, file), 'utf8'), changed);
  write(file, changed.replace('change first', 'third change'));
  await assert.rejects(gitChange('hunk', { path: file, hunk: patch.hunks[0] }), /moved/);
  console.log('partial stage OK · selected hunk only, stale patch rejection, working file unchanged');
  console.log('source control OK · empty repo, stage/unstage, stale status, history, GitHub arguments and confirmation gates');
}
async function agents() {
  const parsed = parts('## Test\n\n- **one**\n- [two](https://example.test/)\n\n~~~ts\nconst three = 3;\n~~~');
  assert.equal(parsed[0].type, 'heading');
  assert.equal(parsed[1].nodes[1].nodes[0].url, 'https://example.test/');
  assert.deepEqual(parsed[2], { type: 'code', lang: 'ts', text: 'const three = 3;' });
  const bad = parts('<script>anything()</script>\n\n![x](https://example.test/img) [login](https://user:pass@example.test/) [bad](javascript:test)');
  assert.ok(bad && !JSON.stringify(bad).includes('"url":'));
  assert.equal(parts('**bold** '.repeat(1300)), null);
  assert.equal(parts('> '.repeat(11000)), null);
  let calls = 0, creates = 0;
  const sessions = createSessions({ origin: () => 'http://127.0.0.1:1234', allowed: dir => dir === cwd, en: () => true,
    request: async (target, ms, init) => {
      const url = new URL(target);
      calls++;
      assert.equal(url.searchParams.get('directory'), cwd);
      if (url.pathname === '/agent') return Response.json([{ name: 'review', mode: 'subagent' }, { name: 'plan' }]);
      if (url.pathname === '/config/providers') return Response.json({ providers: [{ id: 'test', name: 'Local', options: { apiKey: 'private' },
        models: { 'a/b': { name: 'Fake' } } }] });
      if (url.pathname === '/session') { creates++; return Response.json({ id: 'ses_test' + creates }); }
      if (url.pathname === '/session/ses_test1') return Response.json({ id: 'ses_test1', directory: cwd });
      if (url.pathname === '/session/ses_archived') return Response.json({ id: 'ses_archived', directory: cwd, time: { archived: 100 } });
      if (url.pathname === '/session/status') return Response.json({});
      if (url.pathname.endsWith('/children')) return Response.json([{ id: 'ses_child', title: 'Child' }]);
      if (url.pathname.endsWith('/message')) return Response.json([
        { info: { id: 'q', role: 'user', summary: { diffs: [{ file: 'a.js', additions: 3, patch: 'private' }, { file: '.env' }] } }, parts: [{ type: 'text', text: 'Hello' }] },
        { info: { id: 'a', parentID: 'q', role: 'assistant', tokens: { input: 20, output: 5 } },
          parts: [{ type: 'text', text: '**Result**' }, { type: 'reasoning', text: 'private' },
            { type: 'tool', tool: 'edit', state: { status: 'completed', input: 'private', title: 'token=private', time: { start: 5, end: 15 } } }] },
      ]);
      if (/prompt_async$/.test(url.pathname)) {
        const payload = JSON.parse(init.body);
        assert.equal(payload.model.modelID, 'a/b');
        return new Response(null, { status: 204 });
      }
      throw new Error('Unexpected request');
    } });
  const result = await sessions.models(cwd);
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.deepEqual(result.agents, ['plan', 'build']);
  const base = { text: 'example', lanes: [{ agent: 'plan', model: 'test/a/b' }] };
  await assert.rejects(sessions.start(cwd, { ...base, lanes: Array(5).fill(base.lanes[0]) }, () => {}), /input/);
  await assert.rejects(sessions.start(cwd, { ...base, lanes: [...base.lanes, { agent: 'build', model: 'test/a/b' }] }, () => {}), /isolate/);
  await assert.rejects(sessions.models(root), /trust/);
  assert.equal(creates, 0);
  const jobs = [];
  await sessions.start(cwd, base, job => jobs.push(job));
  assert.equal(creates, 1); assert.equal(jobs.length, 1); assert.ok(calls > 0);
  await assert.rejects(sessions.inspect(cwd, 'ses_archived'), /missing/);
  const { view } = await sessions.inspect(cwd, 'ses_test1');
  assert.equal(view.children[0].id, 'ses_child');
  assert.deepEqual(view.usage, [20, 5]);
  assert.deepEqual(view.changes, [{ file: 'a.js', status: '', additions: 3, deletions: 0 }]);
  assert.equal(view.tools[0].ms, 10);
  assert.ok(!JSON.stringify(view).includes('private'));
  assert.ok(!excerpt([{ role: 'user', text: 'password=pass123' }], true).includes('pass123'));
  console.log('sessions OK · model privacy, project trust, lane limits, isolated writes and redaction');
}
async function tasks() {
  const at = new Date(2026, 11, 25, 16, 20).getTime();
  const due = next({ kind: 'weekdays', time: '10:15' }, at);
  assert.equal(new Date(due).getDay(), 1);
  assert.equal(new Date(due).getHours(), 10);
  assert.equal(next({ kind: 'once', at: at - 5 }, at), 0);
  assert.throws(() => next({ kind: 'interval', minutes: 0 }, at), /schedule/);
  const file = path.join(root, 'workflow.bin');
  const storage = { isEncryptionAvailable: () => true, encryptString: x => Buffer.from(Buffer.from(x).toString('base64')), decryptString: b => Buffer.from(b.toString(), 'base64').toString() };
  const locked = vault(file, { isEncryptionAvailable: () => false });
  assert.throws(() => locked.save(), /storage/); assert.ok(!fs.existsSync(file));
  const { recovery } = require('../src/workbench/recovery');
  const draft = { path: 'example.js', version: files.version('initial'), text: 'edited', crlf: false };
  const restore = recovery(root, storage);
  assert.throws(() => recovery(root, { isEncryptionAvailable: () => false }).change(cwd, draft), /storage/);
  assert.throws(() => restore.change(cwd, { ...draft, path: '.env' }), /path/);
  restore.change(cwd, draft);
  assert.deepEqual(restore.list(root).items, []);
  assert.deepEqual(recovery(root, storage).list(cwd).items, [draft]);
  restore.change(cwd, { path: draft.path, clear: true });
  assert.deepEqual(recovery(root, storage).list(cwd).items, []);
  let time = at, ok = false, allowed = true, state = 'running', created = 0, user;
  const turns = [];
  const sessions = { models: async () => ({}), validate: () => ({ model: 'test/m', agent: 'plan' }),
    open: async () => 'ses_run' + ++created,
    send: async (dir, id, item, prompt) => { turns.push(prompt); state = 'running'; user = 'msg_' + turns.length; },
    inspect: async () => ({ view: { state }, user, text: turns.at(-1) }), stop: async () => {} };
  const options = { sessions, store: vault(file, storage), confirm: async () => ok, allowed: () => allowed, online: () => true, now: () => time };
  let service = createTasks(options);
  const req = { title: 'Workflow', steps: ['first', 'second'], action: 'save', schedule: { kind: 'interval', minutes: 15 } };
  await assert.rejects(service.perform(cwd, req), /cancelled/);
  assert.equal(service.list(cwd).tasks.length, 0);
  ok = true;
  await service.perform(cwd, req);
  assert.ok(!fs.readFileSync(file).includes('Workflow'));
  const id = service.list(cwd).tasks[0].id;
  time += 60 * 60000;
  await Promise.all([service.tick(), service.tick()]);
  assert.deepEqual(turns, ['first']);
  assert.equal(service.list(root).tasks.length, 0);
  await assert.rejects(service.perform(cwd, { id, action: 'run' }), /busy/);
  service = createTasks({ ...options, store: vault(file, storage) });
  await service.tick();
  assert.deepEqual(turns, ['first']);
  state = 'done'; await service.tick(); await service.tick();
  assert.deepEqual(turns, ['first', 'second']);
  state = 'done'; await service.tick();
  assert.equal(service.list(cwd).tasks[0].history[0].status, 'done');
  await service.perform(cwd, { id, action: 'run' });
  await service.perform(cwd, { id, action: 'stop' });
  assert.equal(service.list(cwd).tasks[0].history[0].status, 'stopped');
  time += 15 * 60000; allowed = false; await service.tick();
  assert.equal(service.list(cwd).tasks[0].enabled, false);
  assert.equal(created, 2);
  fs.writeFileSync(file, 'invalid');
  assert.equal(vault(file, storage).locked, true);
  console.log('workflows OK · secure storage, schedule, catch-up, resume, stop, no overlapping dispatch, revoked trust');
}

(async () => {
  try { await localFiles(); await repository(); await agents(); await tasks(); await actions(); recovery(); }
  finally {
    if (path.dirname(root) === tmp && path.basename(root).startsWith('czek-project-')) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

async function actions() {
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  const manifest = { scripts: [{ name: 'Test', command: 'sample', previewUrl: 'http://localhost:3000' }],
    defaultThreadEnvMode: 'worktree', ignoreRepositories: ['other'] };
  write('t3.json', JSON.stringify(manifest));
  write('package.json', JSON.stringify({ scripts: { check: 'ok', 'invalid &': 'no' } }));
  for (const repo of ['other', 'inner']) fs.mkdirSync(path.join(cwd, repo, '.git'), { recursive: true });
  const initial = await projects.config(cwd);
  assert.equal(initial.isolate, true);
  assert.equal(initial.actions.length, 2);
  assert.equal(initial.actions[0].preview, 'http://localhost:3000/');
  assert.equal(projects.localPreview('https://localhost.example.com:3000/'), '');
  const { repos } = await projects.discover(cwd, initial.ignored);
  assert.deepEqual(repos, ['', 'inner']);
  const launched = [];
  function fake(file, args, options) {
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stderr = new PassThrough();
    launched.push({ file, args, options, child }); return child;
  }
  const ctl = projects.createProjects({ launch: fake, terminate: c => c.emit('close', 1), shell: () => process.execPath,
    current: () => cwd, allowed: () => true });
  const token = initial.actions[0].token;
  await assert.rejects(ctl.start(cwd, token, async () => false), /cancelled/);
  await assert.rejects(ctl.start(cwd, token, async () => {
    write('t3.json', JSON.stringify({ scripts: [{ name: 'Test', command: 'different' }] })); return true;
  }), /moved/);
  assert.equal(launched.length, 0);
  write('t3.json', JSON.stringify(manifest));
  const { rows } = await ctl.start(cwd, token, async () => true);
  assert.equal(launched.length, 1);
  assert.equal(launched[0].options.shell, false);
  assert.equal(launched[0].args.at(-1), 'sample');
  launched[0].child.stdout.write('password=not-for-log');
  assert.ok(!ctl.rows(cwd)[0].output.includes('not-for-log'));
  await assert.rejects(ctl.start(cwd, token, async () => true), /busy/);
  assert.equal(ctl.rows(root).length, 0);
  assert.equal(ctl.stop(cwd, rows[0].id).rows[0].exit, 1);
  console.log('projects OK · manifest compatibility, nested repos, changed scripts, isolation, output and stop');
}
function recovery() {
  const data = path.join(root, 'workbench');
  assert.equal(history.available(data), false);
  const folder = path.join(root, 'studio', 'profile', 'userdata');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'statev2.sqlite');
  const db = new (require('node:sqlite').DatabaseSync)(file);
  db.exec("CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, updated_at TEXT, deleted_at TEXT, archived_at TEXT);" +
    "INSERT INTO orchestration_v2_projection_threads VALUES ('a','One','today',null,null),('b','Two','today','deleted',null);" +
    "CREATE TABLE orchestration_v2_projection_runs (run_id TEXT, status TEXT);" +
    "INSERT INTO orchestration_v2_projection_runs VALUES ('r1','completed'), ('r2','rolled_back');" +
    "CREATE TABLE orchestration_v2_projection_turn_items (thread_id TEXT, run_id TEXT, ordinal INT, type TEXT, parent_item_id TEXT, payload_json TEXT);" +
    "CREATE TABLE orchestration_v2_projection_messages (thread_id TEXT, message_id TEXT, payload_json TEXT);");
  const insert = db.prepare('INSERT INTO orchestration_v2_projection_turn_items VALUES (?,?,?,?,null,?)');
  insert.run('a', 'r1', 1, 'user_message', JSON.stringify({ text: 'Hello' }));
  insert.run('a', 'r1', 2, 'assistant_message', JSON.stringify({ text: 'Welcome' }));
  insert.run('a', 'r1', 3, 'tool', JSON.stringify({ text: 'secret tool data' }));
  insert.run('a', 'r1', 4, 'user_message', JSON.stringify({ text: 'hidden input', senderThreadId: 'other' }));
  insert.run('a', 'r2', 5, 'assistant_message', JSON.stringify({ text: 'hidden output' }));
  db.close();
  const before = fs.readFileSync(file);
  assert.ok(history.available(data));
  assert.equal(history.recover(data).threads.length, 1);
  assert.deepEqual(history.recover(data, 'a', true).messages.map(m => m.text), ['Hello', 'Welcome']);
  assert.throws(() => history.recover(data, 'b', true));
  assert.ok(before.equals(fs.readFileSync(file)));
  console.log('recovery OK · read-only, visible text, no deleted threads, tool data or rolled-back messages');
}
