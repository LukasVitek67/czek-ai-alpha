'use strict';
// Záloha projektu do vlastního soukromého repozitáře (uživatel 10. 12. 2026: „všechny projekty do solo private repos,
// kde nebude nic unsafe pro uživatele, kdyby se rozhodl repo nastavit jako public“). Proto: tajné soubory se
// ignorují, každý nahrávaný soubor i celá starší historie se zkontroluje na klíče, cizí vzdálený repozitář se
// nikdy nepřepíše a složky typu Dokumenty nebo složka s dalšími repozitáři se nezálohují.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { git } = require('./sync');

const MAX_FILES = 5000;
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_FILE = 50 * 1024 * 1024;
const IGNORE = ['.env', '.env.*', '!.env.example', '*.pem', '*.key', '*.pfx', '*.p12', 'id_rsa*', 'id_ed25519*', 'keys.json', 'private/', 'secrets.*', '*.secret', 'credentials*.json', 'service-account*.json', 'auth.json', '.npmrc', '*.sqlite', '*.db', 'node_modules/', 'target/', 'dist/', '.venv/', '__pycache__/', '.czek/', '.claude/'];
const SECRET = /(sk-(?:or-v1-|ant-|proj-)?[A-Za-z0-9_-]{24,}|nvapi-[A-Za-z0-9_-]{24,}|gsk_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AIza[A-Za-z0-9_-]{35}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{20,}|xai-[A-Za-z0-9]{20,}|csk-[A-Za-z0-9]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{20,})/;

const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** Proč tuhle složku nezálohovat, nebo ''. */
function unsuitable(dir, home = os.homedir()) {
  if (!fs.existsSync(dir)) return 'složka na tomto počítači není';
  const abs = path.resolve(dir);
  if (path.parse(abs).root === abs || same(abs, home) || ['Documents', 'Desktop', 'Downloads', 'Pictures', 'OneDrive'].some((n) => same(abs, path.join(home, n)))) return 'je to obecná složka, ne projekt';
  let entries = [];
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return 'složku nejde přečíst'; }
  if (entries.some((e) => e.isDirectory() && e.name !== '.git' && fs.existsSync(path.join(abs, e.name, '.git')))) return 'obsahuje další repozitáře – zálohuj je jednotlivě';
  return '';
}

const repoName = (dir) => (path.basename(path.resolve(dir)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'projekt').slice(0, 80);

async function hasSecret(file) {
  let st;
  try { st = await fs.promises.lstat(file); } catch { return false; }
  if (!st.isFile() || st.size > MAX_FILE) return false;
  return SECRET.test(await fs.promises.readFile(file, 'latin1'));
}

/**
 * o: dir, github {ensurePrivate(name) → {url, name}}, known (adresa, kterou jsme pro složku založili dřív)
 * Vrací { url, name, files, skipped: [soubory s klíči] }; jinak vyhodí chybu s důvodem.
 */
async function backupProject(o) {
  const dir = path.resolve(o.dir);
  const why = unsuitable(dir, o.home);
  if (why) throw new Error(why);
  const fresh = !fs.existsSync(path.join(dir, '.git'));
  if (!fresh) {
    const remote = await git(dir, 'remote', 'get-url', 'origin').catch(() => '');
    if (remote && remote !== o.known) throw new Error('už má vlastní repozitář – nechávám ho být');
  } else await git(dir, 'init', '-q', '-b', 'main');

  const exclude = path.join(dir, '.git', 'info', 'exclude');
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  const base = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  const excludeLines = new Set(base.split(/\r?\n/));
  const add = IGNORE.filter((l) => !excludeLines.has(l));
  if (add.length) {
    fs.appendFileSync(exclude, `\n${add.join('\n')}\n`);
    for (const l of add) excludeLines.add(l);
  }

  // starší historie, kterou jsme nedělali my, může obsahovat klíč i v dávno smazaném souboru
  const commits = await git(dir, 'rev-list', '--all', '--count').catch(() => '0');
  if (!o.known && Number(commits) > 0 && SECRET.test(await git(dir, 'log', '--all', '-p', '--no-color'))) throw new Error('v historii gitu je klíč nebo heslo – nahrávat nebudu');

  const candidates = (await git(dir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')).split('\0').filter(Boolean);
  if (candidates.length > MAX_FILES) throw new Error(`moc souborů (${candidates.length})`);
  let bytes = 0;
  const skipped = [];
  const ok = [];
  for (const f of candidates) {
    const full = path.join(dir, f);
    let st;
    try { st = await fs.promises.lstat(full); } catch { ok.push(f); continue; } // smazaný soubor
    const size = st.size;
    const secretName = /(^|\/)(\.env(\.(?!example)[^/]*)?|keys\.json|auth\.json|[^/]*\.(pem|key|pfx|p12))$/i.test(f) || /(^|\/)private\//.test(f);
    if (size > MAX_FILE || secretName || (st.isFile() && await hasSecret(full))) { skipped.push(f); continue; }
    bytes += size;
    ok.push(f);
  }
  if (bytes > MAX_BYTES) throw new Error('projekt je větší než 200 MB');
  // soubor s klíčem, který už v gitu je, nejde jen přeskočit – z repozitáře by neodešel
  if (skipped.length) {
    const tracked = new Set((await git(dir, 'ls-files', '-z')).split('\0'));
    const inGit = skipped.filter((f) => tracked.has(f));
    if (inGit.length) throw new Error(`v gitu je soubor s klíčem (${inGit[0]}) – nahrávat nebudu`);
    const moreEx = skipped.map((f) => '/' + f.replace(/[*?[\]\\!#]/g, '\\$&')).filter((l) => !excludeLines.has(l));
    if (moreEx.length) fs.appendFileSync(exclude, `${moreEx.join('\n')}\n`);
  }
  for (let i = 0; i < ok.length; i += 100) await git(dir, 'add', '-A', '--', ...ok.slice(i, i + 100));
  let committed = false;
  if (await git(dir, 'diff', '--cached', '--name-only')) {
    await git(dir, '-c', 'user.name=czek-ai', '-c', 'user.email=czek-ai@localhost', 'commit', '-q', '-m', 'chore: záloha z czek-ai');
    committed = true;
  } else if (!(await git(dir, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => ''))) throw new Error('projekt je prázdný');

  // repozitář stejného jména, který jsme nezaložili, se nepoužije
  let name = o.known ? o.known.replace(/\.git$/, '').split(/[\\/]/).pop() : repoName(dir);
  if (!o.known && (await o.github.view(name))) {
    name += '-czek';
    if (await o.github.view(name)) throw new Error(`repozitář ${name} už na GitHubu existuje`);
  }
  const repo = await o.github.ensurePrivate(name, dir);
  if (!(await git(dir, 'remote', 'get-url', 'origin').catch(() => ''))) await git(dir, 'remote', 'add', 'origin', repo.url);
  const sameHead = o.known && !committed && await Promise.all([
    git(dir, 'rev-parse', '-q', '--verify', 'HEAD').catch(() => ''),
    git(dir, 'rev-parse', '-q', '--verify', '@{u}').catch(() => ''),
  ]).then(([h, u]) => !!h && h === u);
  if (!sameHead) await git(dir, 'push', '-q', '-u', 'origin', 'HEAD');
  return { url: repo.url, name: repo.name, files: ok.length, skipped };
}

module.exports = { backupProject, unsuitable, repoName, SECRET };
