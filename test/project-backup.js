// Záloha projektu (src/projectBackup.js) proti místnímu bare repozitáři: klíče a .env se nenahrají, cizí repozitář
// a obecná složka se odmítnou. Na GitHub nesahá.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run, git } = require('../src/sync');
const { backupProject, unsuitable } = require('../src/projectBackup');

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-zaloha-'));
  const made = new Map();
  const github = {
    view: async (n) => made.get(n) || null,
    ensurePrivate: async (n) => {
      if (!made.has(n)) { const url = path.join(base, `${n}.git`); await run('git', ['init', '-q', '--bare', '-b', 'main', url]); made.set(n, { url, name: n }); }
      return made.get(n);
    },
  };
  const proj = path.join(base, 'Můj web');
  fs.mkdirSync(path.join(proj, 'node_modules', 'x'), { recursive: true });
  const fake = 'gsk_' + 'A1b2'.repeat(10); // složené, ať v testu není nic, co vypadá jako klíč
  const fakeXai = 'xai-' + 'X9y8'.repeat(8);
  const fakeCsk = 'csk-' + 'C7d6'.repeat(8);
  fs.writeFileSync(path.join(proj, 'index.html'), '<h1>web</h1>');
  fs.writeFileSync(path.join(proj, '.env'), 'TAJNE=1');
  fs.writeFileSync(path.join(proj, 'config.js'), `const k = "${fake}";`);
  fs.writeFileSync(path.join(proj, 'xai.js'), `const k = "${fakeXai}";`);
  fs.writeFileSync(path.join(proj, 'csk.js'), `const k = "${fakeCsk}";`);
  fs.writeFileSync(path.join(proj, 'node_modules', 'x', 'a.js'), '1');

  const r = await backupProject({ dir: proj, github });
  assert.strictEqual(r.name, 'Muj-web');
  assert.deepStrictEqual([...r.skipped].sort(), ['config.js', 'csk.js', 'xai.js']);
  const files = async () => (await git(r.url, 'ls-tree', '-r', '--name-only', 'main')).split('\n').sort();
  assert.deepStrictEqual(await files(), ['index.html']);

  fs.writeFileSync(path.join(proj, 'styl.css'), 'a{}');
  await backupProject({ dir: proj, github, known: r.url });
  assert.deepStrictEqual(await files(), ['index.html', 'styl.css']);

  // opakovaná záloha beze změn neduplikuje .git/info/exclude a zbytečně nevolá git push
  const excludePath = path.join(proj, '.git', 'info', 'exclude');
  const exBefore = fs.readFileSync(excludePath, 'utf8');
  fs.rmSync(r.url, { recursive: true, force: true }); // kdyby proběhl push, selže
  const noop = await backupProject({ dir: proj, github, known: r.url });
  assert.strictEqual(noop.files, 2);
  assert.deepStrictEqual(noop.skipped, []);
  const exAfter = fs.readFileSync(excludePath, 'utf8');
  assert.strictEqual(exAfter, exBefore, 'opakovaná záloha nesmí duplikovat řádky v exclude');
  assert.strictEqual(exAfter.split(/\r?\n/).filter((l) => l === '/config.js').length, 1);

  fs.writeFileSync(path.join(proj, 'styl.css'), `/* ${fake} */`);
  await assert.rejects(backupProject({ dir: proj, github, known: r.url }), /soubor s klíčem/);

  await assert.rejects(backupProject({ dir: proj, github, known: 'https://example.invalid/jine.git' }), /vlastní repozitář/);
  assert.match(unsuitable(os.homedir()), /obecná složka/);
  assert.match(unsuitable(base), /další repozitáře/);

  const old = path.join(base, 'stary');
  fs.mkdirSync(old);
  await git(old, 'init', '-q');
  fs.writeFileSync(path.join(old, 'a.txt'), fake);
  await git(old, 'add', '-A');
  await git(old, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x');
  fs.writeFileSync(path.join(old, 'a.txt'), 'smazano');
  await git(old, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-am', 'y');
  await assert.rejects(backupProject({ dir: old, github }), /v historii/);
  console.log('project-backup OK');
  fs.rmSync(base, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
