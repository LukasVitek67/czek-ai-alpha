// Sestaví web a nahraje ho na větev gh-pages (GitHub Pages).   node web/publish.mjs [vzdálený repozitář, výchozí alpha nebo origin]
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const names = git(here, 'remote').split(/\s+/), remote = process.argv[2] || (names.includes('alpha') ? 'alpha' : 'origin'), url = git(here, 'remote', 'get-url', remote), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-web-')), rev = git(here, 'rev-parse', '--short', 'HEAD');
try {
  execFileSync(process.execPath, [path.join(here, 'build.mjs'), path.join(dir, 'site')], { stdio: 'inherit' });
  const site = path.join(dir, 'site'), text = fs.readdirSync(site, { recursive: true }).filter((f) => /\.(html|js|css|svg)$/.test(f)).map((f) => fs.readFileSync(path.join(site, f), 'utf8')).join('');
  if (/(sk-or-v1-|nvapi-|gsk_|hf_|ghp_|github_pat_|AIza)[A-Za-z0-9]{8}|[A-Za-z]:\\Users/.test(text)) throw new Error('ve stránce je klíč nebo cesta z počítače');
  git(site, 'init', '-q', '-b', 'gh-pages'); git(site, 'add', '-A'); git(site, 'commit', '-qm', `web: ${rev}`); git(site, 'push', '-qf', url, 'gh-pages'); console.log('nahráno na gh-pages', rev);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
