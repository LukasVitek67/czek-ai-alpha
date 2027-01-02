// Test: instalace přibalených skills, preferované rodiny modelů, součty tokenů za projekt.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const skills = require('../src/skills');
const { ModelRegistry } = require('../src/agent');
const { Usage } = require('../src/usage');
const { projectOf } = require('../src/proxy');

// --- skills
const bundle = path.join(__dirname, '..', 'skills');
const cat = skills.catalog(bundle);
const names = skills.bundled(bundle);
assert.ok(names.length >= 60, names.join(',')); // 2. 12.: 61 (+ frontend-design, 3 ze superpowers, czek-design)
// 6. 12.: UI Skills, TypeUI, design-skills; knihovny stylů/značek = 1 skill, každý soubor začíná změřenou kontrolou
for (const n of ['baseline-ui', 'improve-ui', 'fixing-accessibility', 'fixing-motion-performance', 'fixing-metadata', 'typeui-fundamentals', 'design-styles', 'brand-looks']) assert.ok(names.includes(n), n);
for (const [lib, min] of [['design-styles', 60], ['brand-looks', 80]]) {
  const refs = fs.readdirSync(path.join(bundle, lib, 'references'));
  assert.ok(refs.length >= min, `${lib}: ${refs.length}`);
  for (const f of refs) assert.match(fs.readFileSync(path.join(bundle, lib, 'references', f), 'utf8'), /^<!-- czek-ai: measured [\d-]+ -->\r?\n> \*\*czek-ai check/, `${lib}/${f}`);
  assert.ok(!refs.some((f) => f === 'SKILL.md'), `${lib}: references nesmí obsahovat SKILL.md`);
}
// 6. 12.: emilkowalski/skills – 14 nových + 4 dřívější, odkazy ../<skill>/ mezi nimi vedou na přibalené soubory
for (const n of ['animate', 'animate-expo', 'animation-performance', 'animation-vocabulary', 'choreograph', 'find-animation-opportunities', 'fix-layout-shift',
  'gestures', 'learn-taste', 'mobile-native', 'pick-ui-library', 'prototype', 'remove-animations', 'review-animations', 'emil-design-eng', 'apple-design', 'break-ui', 'improve-animations']) {
  assert.ok(names.includes(n), n);
  for (const f of fs.readdirSync(path.join(bundle, n)).filter((x) => x.endsWith('.md')))
    for (const m of fs.readFileSync(path.join(bundle, n, f), 'utf8').matchAll(/\.\.\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)/g))
      assert.ok(fs.existsSync(path.join(bundle, m[1], m[2])), `${n}/${f} → ${m[0]}`);
}
// 6. 12.: ux-laws (uživatel: 10 zákonů UX jako skill) – všech 10 oddílů, v katalogu cs/en, ve směrovači
{
  assert.ok(names.includes('ux-laws'), 'ux-laws');
  const t = fs.readFileSync(path.join(bundle, 'ux-laws', 'SKILL.md'), 'utf8');
  for (const law of ["Hick's law", "Fitts's law", "Jakob's law", "Miller's law", 'Peak-end rule', 'Doherty threshold', "Tesler's law", 'Aesthetic-usability effect', 'Von Restorff effect', 'Goal-gradient effect',
    "Postel's law", 'Frequency of use', 'Bigger hit areas'])   // + 3 z uživatelova seznamu 20 pravidel
    assert.match(t, new RegExp('^## \\d+\\. ' + law.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm'), law);
  assert.ok(cat.skills.some((s) => s.name === 'ux-laws'), 'ux-laws v katalogu');
  assert.ok(['SKILL.md', 'ROUTER.md'].map((x) => fs.readFileSync(path.join(bundle, 'czek-method', x), 'utf8')).join('\n').includes('`ux-laws`'), 'ux-laws ve směrovači');
}
// 6. 12.: motion-rules (uživatel: pulse to confirm, expand the same element, crossfade icons w blur, rubber band, reveal masks, stage the focus)
{
  assert.ok(names.includes('motion-rules'), 'motion-rules');
  const t = fs.readFileSync(path.join(bundle, 'motion-rules', 'SKILL.md'), 'utf8');
  for (const p of ['Pulse to confirm', 'Expand the same element', 'Crossfade icons with blur', 'Rubber band past the edge', 'Reveal masks', 'Stage the focus'])
    assert.match(t, new RegExp('^## \\d\\. ' + p + '$', 'm'), p);
  assert.ok((t.match(/prefers-reduced-motion/g) || []).length >= 6, 'každý vzor má verzi pro omezený pohyb');
  assert.ok(cat.skills.some((s) => s.name === 'motion-rules'), 'motion-rules v katalogu');
  assert.ok(['SKILL.md', 'ROUTER.md'].map((x) => fs.readFileSync(path.join(bundle, 'czek-method', x), 'utf8')).join('\n').includes('`motion-rules`'), 'motion-rules ve směrovači');
}
// 6. 12.: ui-animation-principles, web-effects, site-essentials, visual-textures (uživatel: seznamy principů, efektů, základů webu, textur)
{
  const md = (n, f = 'SKILL.md') => fs.readFileSync(path.join(bundle, n, f), 'utf8');
  const sections = (n, f, list) => { const t = md(n, f); for (const s of list) assert.match(t, new RegExp('^## (\\d+\\. )?' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'm'), `${n}/${f}: ${s}`); };
  sections('ui-animation-principles', 'SKILL.md', ['Squash and stretch', 'Anticipation', 'Staging', 'Pose to pose', 'Follow through', 'Slow in and slow out', 'Moving in arcs',
    'Secondary action', 'Timing', 'Exaggeration', 'Solid drawing', 'Appeal']);
  const fx = { 'pointer.md': ['Holographic card', 'Magnetic button', 'Dock magnification', 'Text roll on hover', 'Hover image reveal', 'Image trail'],
    'scroll.md': ['Pinning', 'Stacking cards', 'Scrollytelling', 'Horizontal scroll', 'Scroll text reveal', 'Image sequence on scroll', 'Reveal footer'],
    'display.md': ['Split-flap display', 'Cover Flow', 'Liquid metal', 'CRT effect'], 'transitions.md': ['FLIP animation', 'Curved wipe transition'] };
  for (const [f, list] of Object.entries(fx)) sections('web-effects', 'references/' + f, list);
  sections('site-essentials', 'references/features.md', ['Dark mode toggle', 'Announcement banner', 'Site search', 'Back to top button', 'Mobile menu', 'Loading states',
    'Hover and focus states', 'Scroll progress bar', 'Print stylesheet', 'Sticky header', 'Skip to content link', 'Password visibility toggle', 'UTM tracking',
    'Form validation', 'Form success state', 'Confirmation modal', 'Last updated date', 'Expandable FAQ', 'Floating contact button']);
  const tex = { 'surfaces.md': ['Felt texture', 'Paper texture', 'Speckled graphite', 'Grass texture', 'Water ripples', 'Cloud sky', 'Fluted glass'],
    'gradients.md': ['Grainy gradients', 'Stippled gradients', 'Thermal gradients', 'Iridescent shapes', 'Single-hue landscapes', 'Blurred photos'],
    'print-pixel.md': ['Halftone', 'Dithered images', 'Pixel mosaics', 'ASCII and pixels', 'Square-dot grids', 'Blueprint grids', 'Contour lines'],
    'painterly-lens.md': ['Impressionist paintings', 'Lens distortion'] };
  for (const [f, list] of Object.entries(tex)) sections('visual-textures', 'references/' + f, list);
  const method = md('czek-method') + fs.readFileSync(path.join(bundle, 'czek-method', 'ROUTER.md'), 'utf8');
  for (const n of ['ui-animation-principles', 'web-effects', 'site-essentials', 'visual-textures']) {
    assert.ok(names.includes(n), n);
    assert.ok(cat.skills.some((s) => s.name === n), `${n} v katalogu`);
    assert.ok(method.includes('`' + n + '`'), `${n} ve směrovači`);
    // odkazy references/… v SKILL.md vedou na existující soubory
    for (const m of md(n).matchAll(/\]\((references\/[^)]+)\)/g)) assert.ok(fs.existsSync(path.join(bundle, n, m[1])), `${n} → ${m[1]}`);
  }
}
// 6. 12. večer: slop-fixes (20 oprav), design-terms (20 pojmů), style-recipes (22 stylů) – uživatel: 3 seznamy
{
  const md = (n, f = 'SKILL.md') => fs.readFileSync(path.join(bundle, n, f), 'utf8');
  const has = (n, f, list, re) => { const t = md(n, f); for (const s of list) assert.match(t, re(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `${n}/${f}: ${s}`); };
  has('slop-fixes', 'SKILL.md', ['Replace the default font', 'Kill the purple gradient', 'Merge nav links', 'Remove extra containers', 'Blend images into the page',
    'Drop fake badges', 'Cut decorative icons', 'Use one accent colour', 'Pick one primary action', 'Name the offer', 'Use solid text colours', 'Simplify type styles',
    'Align related elements', 'Hide internal labels', 'Make copy specific', 'Replace vanity metrics', 'Group related content', 'Show evidence', 'Show details on demand',
    'Pick a distinctive name'], (s) => new RegExp('^\\*\\*\\d+\\. ' + s + '\\.\\*\\*', 'm'));
  const h2 = (s) => new RegExp('^## ' + s + '\\s*$', 'm');
  has('design-terms', 'references/type-color.md', ['Kerning', 'Tracking', 'Leading', 'x-height', 'Line length', 'Widow', 'Tabular numbers', 'Optical centre', 'OKLCH', 'Layout shift'], h2);
  has('design-terms', 'references/interaction.md', ['Touch target', 'Safe area', 'Affordance', 'Combobox', 'Optimistic update', 'Progressive disclosure'], h2);
  has('design-terms', 'references/motion.md', ['Origin-aware animation', 'Stagger', 'Interruptible animation', 'Shared element transition'], h2);
  has('style-recipes', 'references/digital-retro.md', ['Claymorphism', 'Cybercore', 'Y2K Aesthetic', 'Pixel Art', 'Synthwave', 'Cyberpunk'], h2);
  has('style-recipes', 'references/surface-layout.md', ['Glassmorphism', 'Neumorphism', 'Neo-Brutalism', 'Bento Grid'], h2);
  has('style-recipes', 'references/print-type.md', ['Editorial Design', 'Swiss Design', 'Minimalism', 'Maximalism', 'Luxury Typography'], h2);
  has('style-recipes', 'references/artsy-handmade.md', ['Scrapbook', 'Surrealism', 'Conceptual Sketch', 'Ethereal', 'Bohemian', 'Victorian', 'Wabi-sabi'], h2);
  // CSS stylů je ohraničené třídou .st-… (22 ukázek na jedné stránce bez kolizí)
  for (const f of ['digital-retro.md', 'surface-layout.md', 'print-type.md', 'artsy-handmade.md']) {
    for (const m of md('style-recipes', 'references/' + f).matchAll(/```css\n([\s\S]*?)```/g)) {
      for (const line of m[1].split('\n')) if (/^[^\s@}/%][^{]*\{/.test(line) && !/^(from|to)\b/.test(line)) assert.match(line, /^\.st-/, `${f}: selektor mimo .st-: ${line.slice(0, 60)}`);
    }
  }
  const method = md('czek-method') + fs.readFileSync(path.join(bundle, 'czek-method', 'ROUTER.md'), 'utf8');
  for (const n of ['slop-fixes', 'design-terms', 'style-recipes']) {
    assert.ok(names.includes(n), n);
    assert.ok(cat.skills.some((s) => s.name === n), `${n} v katalogu`);
    assert.ok(JSON.parse(fs.readFileSync(path.join(bundle, 'catalog.en.json'), 'utf8')).skills[n], `${n} v anglickém katalogu`);
    assert.ok(method.includes('`' + n + '`'), `${n} ve směrovači`);
    for (const m of md(n).matchAll(/\]\((references\/[^)]+)\)/g)) assert.ok(fs.existsSync(path.join(bundle, n, m[1])), `${n} → ${m[1]}`);
  }
}
// 6. 12.: 6 repozitářů (Krehel, garden, elaya, tastemaker, Owl-Listener, Meng To); knihovny bez vnořených SKILL.md, relativní odkazy existují
for (const n of ['better-accessibility', 'better-interface', 'better-layout', 'better-motion', 'better-writing', 'explain-interface', 'interface-review',
  'state-machine', 'variant', 'build-design', 'web-design-engineer', 'beautiful-article', 'web-video-presentation', 'motion-showreel', 'landing-page-design',
  'tastemaker', 'designer-skills', 'meng-web', 'meng-3d-games']) assert.ok(names.includes(n), n);
{
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const [lib, min] of [['designer-skills', 100], ['meng-web', 110], ['meng-3d-games', 70], ['tastemaker', 1]]) {
    const files = walk(path.join(bundle, lib));
    assert.deepEqual(files.filter((p) => path.basename(p) === 'SKILL.md' && path.dirname(p) !== path.join(bundle, lib)), [], `${lib}: vnořený SKILL.md = skill navíc v promptu`);
    const guides = files.filter((p) => /^(GUIDE|RECIPE)\.md$/.test(path.basename(p))).length;
    if (lib !== 'tastemaker') assert.ok(guides >= min, `${lib}: ${guides}`);
    for (const f of files.filter((p) => p.endsWith('.md')))
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g)) {
        const t = m[1].split('#')[0];
        if (t && lib !== 'tastemaker') assert.ok(fs.existsSync(path.resolve(path.dirname(f), decodeURI(t))), `${path.relative(bundle, f)} → ${m[1]}`);
      }
  }
}
const remote = require('../src/remoteSkills').manifest(bundle);
assert.deepEqual(remote.map((s) => s.name), ['design-taste-frontend', 'logo-design'], 'stahované skills (připnutý commit)'); // 5. 12.: + logo-design (knihovna 1 400 log = ochranné známky, ne do instalátoru)
assert.deepEqual(cat.skills.map((s) => s.name).sort(), [...names, ...remote.map((s) => s.name)].sort(), 'katalog pokrývá přibalené i stahované skills');
for (const s of cat.skills) assert.ok(s.what && s.summary && s.group && cat.sources[s.source], `návod pro ${s.name}`);

const target = fs.mkdtempSync(path.join(os.tmpdir(), 'zdarma-skills-'));
// Izolace: test nesmí záviset na skutečných ~/.claude/skills (na uživatelově PC tam je impeccable, ui-ux-pro-max…).
const claudeSkills = fs.mkdtempSync(path.join(os.tmpdir(), 'zdarma-claude-'));
process.env.ZDARMA_CLAUDE_SKILLS = claudeSkills;
fs.mkdirSync(path.join(claudeSkills, 'app-debugging')); // jeden přibalený skill „už v ~/.claude“ → status 'claude'
fs.writeFileSync(path.join(claudeSkills, 'app-debugging', 'SKILL.md'), '---\nname: app-debugging\n---\n');
fs.mkdirSync(path.join(target, 'impeccable')); // „uživatelova“ složka bez značky – nesahat
fs.writeFileSync(path.join(target, 'impeccable', 'SKILL.md'), '---\nname: impeccable\ndescription: moje\n---\n');
let r = skills.sync({ bundleDir: bundle, targetDir: target, version: 't1' });
const by = Object.fromEntries(r.map((x) => [x.name, x.status]));
assert.equal(by.impeccable, 'user', 'cizí složka zůstane');
assert.equal(fs.readFileSync(path.join(target, 'impeccable', 'SKILL.md'), 'utf8').includes('moje'), true);
const inClaude = names.filter((n) => fs.existsSync(path.join(skills.CLAUDE_SKILLS(), n, 'SKILL.md')));
for (const n of inClaude) assert.equal(by[n], 'claude', `${n} je v ~/.claude/skills → neinstalovat podruhé`);
assert.equal(by['ui-ux-pro-max'], 'installed');
const uipro = fs.readFileSync(path.join(target, 'ui-ux-pro-max', 'SKILL.md'), 'utf8');
assert.ok(!uipro.includes('${CLAUDE_PLUGIN_ROOT}') && uipro.includes(target.replace(/\\/g, '/') + '/ui-ux-pro-max/scripts/search.py'), 'cesty ke skriptům přepsané');
assert.ok(fs.existsSync(path.join(target, 'memory-bank', 'reference', 'commands', 'context', 'update-memory-bank.md')));
// ${CLAUDE_SKILL_DIR} (Claude Code) → skutečná složka skillu (OpenCode tu proměnnou nemá)
if (fs.existsSync(path.join(target, 'antislop-human', 'SKILL.md'))) {
  const ah = fs.readFileSync(path.join(target, 'antislop-human', 'SKILL.md'), 'utf8');
  assert.ok(!ah.includes('${CLAUDE_SKILL_DIR}/') && ah.includes(target.replace(/\\/g, '/') + '/antislop-human/contrast-check.py'), 'CLAUDE_SKILL_DIR přepsaný');
}
assert.ok(fs.existsSync(path.join(target, 'threejs-webgl', 'LICENSE')));
r = skills.sync({ bundleDir: bundle, targetDir: target, version: 't1' });
assert.ok(r.filter((x) => !['user', 'claude'].includes(x.status)).every((x) => x.status === 'ok'), 'druhé spuštění nic nekopíruje');
r = skills.sync({ bundleDir: bundle, targetDir: target, version: 't2' });
assert.equal(Object.fromEntries(r.map((x) => [x.name, x.status]))['ui-ux-pro-max'], 'ok', 'nová verze appky se stejnými dovednostmi je nekopíruje (start po aktualizaci o 4,6 s kratší)');
fs.rmSync(path.join(target, 'ui-ux-pro-max', 'SKILL.md')); r = skills.sync({ bundleDir: bundle, targetDir: target, version: 't3' }); assert.equal(Object.fromEntries(r.map((x) => [x.name, x.status]))['ui-ux-pro-max'], 'updated', 'neúplná kopie se obnoví'); skills.sync({ bundleDir: bundle, targetDir: target, version: 't2' });
fs.mkdirSync(path.join(target, 'stary-skill'));
fs.writeFileSync(path.join(target, 'stary-skill', skills.MARK), '{}');
skills.sync({ bundleDir: bundle, targetDir: target, version: 't2' });
assert.ok(!fs.existsSync(path.join(target, 'stary-skill')), 'spravovaná kopie, kterou už Zdarma nemá, zmizí');
// stažený skill (extra) se instaluje se svou verzí a nesmaže se jako „už nepřibalený“
const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'zdarma-ext-'));
fs.mkdirSync(path.join(ext, 'design-taste-frontend@abc'));
fs.writeFileSync(path.join(ext, 'design-taste-frontend@abc', 'SKILL.md'), '---\nname: design-taste-frontend\ndescription: x\n---\n');
r = skills.sync({ bundleDir: bundle, targetDir: target, version: 't2', extra: [{ name: 'design-taste-frontend', dir: path.join(ext, 'design-taste-frontend@abc'), version: 'remote:abc' }] });
assert.equal(Object.fromEntries(r.map((x) => [x.name, x.status]))['design-taste-frontend'], 'installed');
assert.ok(fs.existsSync(path.join(target, 'design-taste-frontend', 'SKILL.md')));
r = skills.sync({ bundleDir: bundle, targetDir: target, version: 't2', extra: [{ name: 'design-taste-frontend', dir: path.join(ext, 'design-taste-frontend@abc'), version: 'remote:abc' }] });
assert.equal(Object.fromEntries(r.map((x) => [x.name, x.status]))['design-taste-frontend'], 'ok', 'stejná verze = nic');
skills.sync({ bundleDir: bundle, targetDir: target, version: 't2' });
assert.ok(!fs.existsSync(path.join(target, 'design-taste-frontend')), 'bez extra (skill zmizel) = spravovaná kopie pryč');
fs.rmSync(ext, { recursive: true, force: true });
fs.rmSync(target, { recursive: true, force: true });
fs.rmSync(claudeSkills, { recursive: true, force: true });
delete process.env.ZDARMA_CLAUDE_SKILLS;
console.log('skills ok');

// --- preferované rodiny modelů
const settings = { favorites: [], preferFamilies: ['kimi', 'deepseek-v4', 'glm'] };
const reg = new ModelRegistry(() => settings);
const ms = [
  { key: 'g/gpt-oss-120b', id: 'gpt-oss-120b', provider: 'g', usable: true, tools: true },
  { key: 'h/glm-5.3', id: 'zai-org/GLM-5.3', provider: 'h', usable: true, tools: true },
  { key: 'n/deepseek-v4.1-flash', id: 'deepseek-ai/deepseek-v4.1-flash', provider: 'n', usable: true, tools: true },
  { key: 'h/kimi-k3', id: 'moonshotai/Kimi-K3', provider: 'h', usable: true, tools: true },
  { key: 'g/llama', id: 'llama-3.3-70b', provider: 'g', usable: true, tools: true },
];
assert.deepEqual(reg.autoOrder(ms).slice(0, 3).map((m) => m.key), ['h/kimi-k3', 'n/deepseek-v4.1-flash', 'h/glm-5.3']);
settings.preferFamilies = [];
assert.notEqual(reg.autoOrder(ms)[0].key, 'h/kimi-k3');
assert.equal(require('../src/tiers').classify({ id: 'moonshotai/Kimi-K3.1' }), 'max');
console.log('preferované rodiny ok');

// --- tokeny za projekt
assert.equal(projectOf([{ role: 'system', content: 'You are OpenCode.\n<env>\n  Working directory: C:/Users/x/proj\n  Workspace root folder: C:/Users/x\n</env>' }]), 'C:/Users/x/proj');
assert.equal(projectOf([{ role: 'user', content: 'Working directory: nic' }]), null, 'jen ze systémové zprávy');
const u = new Usage(null, null);
u.record({ provider: 'g', providerName: 'Groq', model: 'g/a', ok: true, usage: { prompt_tokens: 100, completion_tokens: 10 }, project: 'C:/Users/x/proj' });
u.record({ provider: 'g', providerName: 'Groq', model: 'g/b', ok: true, usage: { prompt_tokens: 300, completion_tokens: 30 }, project: 'C:\\Users\\X\\proj\\' });
u.record({ provider: 'g', providerName: 'Groq', model: 'g/a', ok: true, usage: { prompt_tokens: 5, completion_tokens: 5 }, project: 'D:/jiny' });
const p = u.project('c:/users/x/proj');
assert.equal(p.tokensIn + p.tokensOut, 440, 'lomítka a velikost písmen nevadí');
assert.equal(p.models[0].key, 'g/b', 'modely podle spotřeby');
assert.equal(u.allProjects().projects, 2);
assert.equal(u.project('E:/nic'), null);
console.log('projekty ok');
// 8. 12.: czek-site-clone (kopie webu 1:1, nástroj clone_site) a reverse-engineer-anything (REA, MIT, pevný commit) v katalogu cs/en a ve směrovači
{
  for (const n of ['czek-site-clone', 'reverse-engineer-anything']) {
    assert.ok(names.includes(n), n);
    assert.ok(cat.skills.some((x) => x.name === n && x.summary && x.what), n + ' v katalogu');
    assert.ok(JSON.parse(fs.readFileSync(path.join(bundle, 'catalog.en.json'), 'utf8')).skills[n]?.summary, n + ' v anglickém katalogu');
    assert.match(['SKILL.md', 'ROUTER.md'].map((x) => fs.readFileSync(path.join(bundle, 'czek-method', x), 'utf8')).join('\n'), new RegExp('`' + n + '`'), n + ' ve směrovači');
  }
  const t = fs.readFileSync(path.join(bundle, 'czek-site-clone', 'SKILL.md'), 'utf8');
  for (const s of ['clone_site', 'desktop.png', 'design.json', 'offline/index.html', 'Compare', 'own content']) assert.ok(t.includes(s), 'czek-site-clone: ' + s);
  const rea = fs.readFileSync(path.join(bundle, 'reverse-engineer-anything', 'SKILL.md'), 'utf8');
  assert.match(rea, /^name: reverse-engineer-anything$/m);
  assert.match(fs.readFileSync(path.join(bundle, 'reverse-engineer-anything', 'LICENSE'), 'utf8'), /^MIT License/);
  for (const m of rea.matchAll(/\]\((references\/[A-Za-z0-9_.-]+\.md)/g)) assert.ok(fs.existsSync(path.join(bundle, 'reverse-engineer-anything', m[1])), 'REA odkaz ' + m[1]);
  assert.strictEqual(cat.sources?.rea?.license, 'MIT');
}
// stejné číslo verze, ale změněný zdroj (dev verze z gitu) → skill se obnoví, i binární soubor beze ztráty; beze změny se nekopíruje
{
  const t = fs.mkdtempSync(path.join(require('os').tmpdir(), 'czek-stamp-')), was = process.env.ZDARMA_CLAUDE_SKILLS; process.env.ZDARMA_CLAUDE_SKILLS = path.join(t, 'nic');
  const src = path.join(t, 'b', 'x-skill'), o = { bundleDir: path.join(t, 'b'), targetDir: path.join(t, 'c'), version: '1.0.0' }, S = require('../src/skills'), st = () => S.sync(o)[0].status;
  fs.mkdirSync(src, { recursive: true }); fs.writeFileSync(path.join(src, 'SKILL.md'), '---\nname: x-skill\ndescription: x\n---\nx\n');
  assert.strictEqual(st(), 'installed'); assert.strictEqual(st(), 'ok');
  const bin = Buffer.from([0x1f, 0x8b, 0xff, 0x00, 0xfe]); fs.writeFileSync(path.join(src, 'i.json.gz'), bin);
  assert.strictEqual(st(), 'updated'); assert.ok(bin.equals(fs.readFileSync(path.join(t, 'c', 'x-skill', 'i.json.gz')))); assert.strictEqual(st(), 'ok');
  if (was === undefined) delete process.env.ZDARMA_CLAUDE_SKILLS; else process.env.ZDARMA_CLAUDE_SKILLS = was; fs.rmSync(t, { recursive: true, force: true });
}
console.log('skills test OK');
