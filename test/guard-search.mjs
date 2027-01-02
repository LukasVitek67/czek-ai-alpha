// glob/grep z czek-guard (src/guard/search.mjs): chybný vzor není „nic nenalezeno“, obsah vzoru neodemyká vynechané
// složky, .env se nehledá; zkrácené popisy (tooldesc.mjs) nechají pokyny našich nástrojů.   node test/guard-search.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { searchTools, findRg } from '../src/guard/search.mjs';
import { toolDescHook } from '../src/guard/tooldesc.mjs';
if (!findRg()) { console.log('guard-search SKIP (není ripgrep)'); process.exit(0); }
// vedle testu, ne v %TEMP%: AppData je „velký kořen“ s jinými pravidly; prázdné .git odstíní .gitignore repozitáře
const root = fs.mkdtempSync(fileURLToPath(new URL('./.search-', import.meta.url))), files = [];
fs.mkdirSync(path.join(root, '.git'));
const w = (f, s) => { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); files.push(p); };
try {
  w('src/a.js', 'el.onclick = (event) => event.target; // KLIC\n'); w('target/x.js', 'event.target\n'); w('.env', 'KLIC=tajne\n'); w('.env.local', 'KLIC=tajne2\n'); w('.env.example', 'KLIC=\n'); w('cfg/.env', 'JENOM=tajne3\n');
  const { glob, grep } = await searchTools({ directory: root }), ctx = { directory: root };
  for (const bad of [{ pattern: '(' }, { pattern: 'x', include: '{a' }]) await assert.rejects(grep.execute(bad, ctx), /Invalid search pattern or include – ripgrep:[\s\S]*(unclosed|parse)[\s\S]*literally/);
  await assert.rejects(grep.execute({ pattern: 'x', path: 'neexistuje/slozka' }, ctx), /grep path does not exist/);
  await assert.rejects(glob.execute({ pattern: '   ' }, ctx), /pattern is required/);
  await assert.rejects(glob.execute({ pattern: 'a[' }, ctx), /Invalid glob pattern – ripgrep:[\s\S]*unclosed/);
  {
    const rgBin = findRg(), oldPath = process.env.PATH;
    try { process.env.PATH = `"${path.dirname(rgBin)}"`; assert.equal(findRg(), rgBin, 'findRg zvládne PATH v uvozovkách'); }
    finally { process.env.PATH = oldPath; }
  }
  assert.match(await grep.execute({ pattern: 'nikde_nic' }, ctx), /^No files found$/);
  const t = await grep.execute({ pattern: 'event.target' }, ctx);
  assert.ok(t.includes('a.js') && !t.includes('x.js'), 'obsah vzoru neodemkne target/: ' + t);
  assert.ok((await grep.execute({ pattern: 'event', include: 'target/**' }, ctx)).includes('x.js'), 'include target/ ano');
  assert.ok((await glob.execute({ pattern: 'target/**' }, ctx)).includes('x.js'), 'glob target/ ano');
  const s = await grep.execute({ pattern: 'KLIC' }, ctx);
  assert.ok(!s.includes('tajne') && s.includes('.env.example') && s.includes('secrets file – use the read tool, the user decides'), s);
  assert.match(await grep.execute({ pattern: 'JENOM' }, ctx), /^No files found\n\n\(\.env: secrets file/);
  assert.equal(await grep.execute({ pattern: 'KLIC', path: '.env' }, ctx), '.env: secrets file – use the read tool, the user decides');
  assert.match(await grep.execute({ pattern: 'KLIC', path: '.env.example' }, ctx), /Found 1 matches/);
  // Windows lomítka a ./ v globu, čárkový include bez {}, explicitní soubor + include a dlouhý řádek vystředěný na nález
  w('src/b.ts', 'export const TWO = 2;\n');
  w('src/min.js', 'x'.repeat(2600) + 'TARGET_MARKER_99' + 'y'.repeat(2600) + '\n');
  assert.ok((await glob.execute({ pattern: 'src\\*.js' }, ctx)).includes('a.js'), 'glob s Windows lomítkem');
  assert.ok((await glob.execute({ pattern: './src/*.ts' }, ctx)).includes('b.ts'), 'glob s úvodním ./');
  const multi = await grep.execute({ pattern: 'KLIC|TWO', include: '*.js, *.ts' }, ctx);
  assert.ok(multi.includes('a.js') && multi.includes('b.ts'), 'include s čárkou bez závorek: ' + multi);
  assert.match(await grep.execute({ pattern: 'KLIC', path: 'src/a.js', include: 'src/**/*.js' }, ctx), /Found 1 matches/, 'explicitní soubor neshodí include');
  const longHit = await grep.execute({ pattern: 'TARGET_MARKER_99' }, ctx);
  assert.ok(longHit.includes('TARGET_MARKER_99'), 'nález na dlouhém řádku zůstane ve výřezu: ' + longHit.slice(0, 120));
  for (const [toolID, tool, keep] of [['grep', grep, [/Dependency and build folders/, /ONLY when the user asks/]], ['glob', glob, [/Dependency and build folders/]]]) {
    const o = { description: tool.description }; toolDescHook({ toolID }, o);
    assert.ok(o.description.length < tool.description.length, toolID + ' zkrácen'); for (const re of keep) assert.match(o.description, re);
  }
  console.log('guard-search OK');
} finally { for (const p of files) fs.unlinkSync(p); for (const d of ['src', 'target', 'cfg', '.git', '']) fs.rmdirSync(path.join(root, d)); }
