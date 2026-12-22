// Úspora kontextu (czek-guard): zkrácený seznam skills, zkracování starých výstupů nástrojů, preset s „core“ skills.
// node test/context-trim.mjs
import assert from 'node:assert';
import { compactSkillList, dropSkillIntro } from '../src/guard/skilllist.mjs';
import { trimToolOutputs } from '../src/guard/trim.mjs';
import { messageSessionID } from '../src/guard/acceptance.mjs';
import { presetBlock } from '../src/guard/presets.mjs';

// seznam skills
const skill = (n) => `  <skill>\n    <name>skill-${n}</name>\n    <description>${'Dlouhý popis, kdy skill použít, se spoustou příkladů. '.repeat(8)}</description>\n    <location>file:///C:/Users/x/.claude/skills/skill-${n}/SKILL.md</location>\n  </skill>`;
const sys = `úvod\n<available_skills>\n${Array.from({ length: 100 }, (_, i) => skill(i)).join('\n')}\n</available_skills>\nkonec`;
const out = compactSkillList(sys);
assert.ok(out.length < sys.length / 4, `seznam zkrácen aspoň 4× (${sys.length} → ${out.length})`);
// IT 6: výchozím je jen jméno (směrovač v czek-method říká, kdy co načíst) – žádný popis ani cesty
for (let i = 0; i < 100; i++) assert.ok(out.includes(`- skill-${i}\n`), 'jméno zůstává: ' + i);
assert.ok(!out.includes('Dlouhý popis') && !out.includes('<location>'), 'popis ani cesty v seznamu nejsou');
assert.ok(out.startsWith('úvod\n') && out.endsWith('\nkonec'));
assert.strictEqual(compactSkillList(out), out, 'podruhé beze změny');
const small = `<available_skills>\n${skill(1)}\n</available_skills>`;
assert.strictEqual(compactSkillList(small), small, 'krátký seznam beze změny');
// kill spínače: desc = jméno + začátek popisu (IT 5), full = původní seznam OpenCode
process.env.ZDARMA_SKILL_LIST = 'desc';
const desc = compactSkillList(sys);
assert.ok(desc.includes('- skill-0: Dlouhý popis') && desc.includes('- skill-99: Dlouhý popis'), 'desc mód: popis zůstává');
process.env.ZDARMA_SKILL_LIST = 'full';
assert.strictEqual(compactSkillList(sys), sys, 'full: původní seznam');
delete process.env.ZDARMA_SKILL_LIST;

// staré výstupy nástrojů — od IT 9 se krácí i výstupy skill (killswitch ZDARMA_TRIM_SKILL=0 vrací celé)
const tool = (name, n, i) => ({ id: 'p' + i, type: 'tool', tool: name, state: { status: 'completed', output: `${name} ${i} ` + 'x'.repeat(n), time: {} } });
// Old terminal output can lose the actual compiler error if we retain only its header.
const bash = tool('bash', 0, 'old');
const end = 'error TS2322: Type number is not assignable to string';
const separator = '\n…\n';
const bashOutput = '$ npm run typecheck\n' + 'x'.repeat(99) + '😀' + 'p'.repeat(1800)
  + '😀' + 'y'.repeat(176 - end.length) + end;
bash.state.output = bashOutput;
const shortBash = tool('bash', 100, 'short');
const recent = Array.from({ length: 4 }, (_, i) => tool('bash', 2000, i));
const terminal = [bash, shortBash, ...recent].map(p => ({ parts: [p] }));
trimToolOutputs(terminal, 1);
const result = terminal[0].parts[0].state.output;
const excerpt = result.split('\n… [older bash output trimmed')[0];
assert.ok(excerpt.startsWith('$ npm run typecheck') && excerpt.endsWith(end), 'terminal header and trailing diagnostic survive');
assert.ok(excerpt.includes(separator) && excerpt.length <= 300, 'separator stays within original excerpt budget');
assert.ok(!/[\uD800-\uDFFF]/u.test(excerpt), 'excerpt has no unpaired surrogate at either cut');
assert.strictEqual(bash.state.output, bashOutput, 'history is unchanged');
assert.strictEqual(terminal[1].parts[0], shortBash, 'short terminal output unchanged');
for (const [i, p] of recent.entries()) assert.strictEqual(terminal[i + 2].parts[0], p, 'last four outputs unchanged');

const originals = [tool('skill', 20000, 0), ...Array.from({ length: 12 }, (_, i) => tool('read', 8000, i + 1))];
const messages = originals.map((p) => ({ info: { role: 'assistant' }, parts: [p] }));
const r = trimToolOutputs(messages, 40000);
const parts = messages.map((m) => m.parts[0]);
assert.ok(r.trimmed >= 7 && r.saved > 40000, JSON.stringify(r));
assert.ok(parts[0].state.output.includes('older skill output trimmed') && parts[0].state.output.length < 600, 'skill zkrácen (IT 9)');
for (const p of parts.slice(-4)) assert.ok(p.state.output.length > 8000, 'poslední 4 celé');
assert.ok(parts[1].state.output.includes('older read output trimmed') && parts[1].state.output.length < 600, 'nejstarší zkrácený');
assert.ok(originals[1].state.output.length > 8000, 'původní objekt (historie relace) beze změny');
const again = messages.map((m) => m.parts[0].state.output);
trimToolOutputs(messages, 40000);
assert.deepStrictEqual(messages.map((m) => m.parts[0].state.output), again, 'podruhé stejný výsledek');
// killswitch: ZDARMA_TRIM_SKILL=0 → skill celé (staré chování), read se krácí dál
process.env.ZDARMA_TRIM_SKILL = '0';
const msgs2 = originals.map((m) => ({ info: { role: 'assistant' }, parts: [m] }));
trimToolOutputs(msgs2, 40000);
assert.strictEqual(msgs2[0].parts[0].state.output, originals[0].state.output, 'killswitch: skill celé');
assert.ok(msgs2[1].parts[0].state.output.includes('older read output trimmed'), 'killswitch: read se přesto krácí');
delete process.env.ZDARMA_TRIM_SKILL;

// Skills presetu jsou nabídka (seznam přidá presetSkillsBlock), ne povinné čtení; staré pole core nic nemění.
const p = { name: 'Web design', skills: ['a', 'b', 'c', 'd'], core: ['a', 'b'], plan: 'PLAN' };
const b = presetBlock(p);
assert.match(b, /guides are listed at the end/);
assert.doesNotMatch(b, /Read every|Follow the instructions for all/);
assert.equal(presetBlock({ ...p, core: null }), b);
console.log('context-trim: ok');

const largeDescription = 'x'.repeat(6100);
const formatSkill = (name, description, location = '&lt;built-in&gt;') =>
  '<skill>\n  <name>' + name + '</name>\n  <description>' + description + '</description>\n  <location>' + location + '</location>\n</skill>';
const catalog = (...items) => 'prefix\n<available_skills>\n' + items.join('\n') + '\n</available_skills>\nsuffix';
const healthy = formatSkill('healthy-skill', largeDescription);
const second = formatSkill('other-skill', 'Multiline\ndescription with <em>markup</em>.');
assert.ok(compactSkillList(catalog(healthy, second)).includes('- other-skill\n'));
const malformed = [
  '<skill><description>no name</description><location>unknown</location></skill>',
  '<skill><name>missing-description</name><location>unknown</location></skill>',
  '<skill><name>missing-location</name><description>critical rule</description></skill>',
  formatSkill('unknown-field', 'description').replace('</skill>', '<required>Keep all backups</required></skill>'),
  formatSkill('duplicate-name', 'description').replace('<description>', '<name>second-name</name><description>'),
  formatSkill(' leading-space', 'description'),
  formatSkill('multiline\nname', 'description'),
  formatSkill('malformed-desc', 'unexpected </skill> tag'),
  'unrecognized project text: preserve the CSV columns',
];
for (const item of malformed) {
  for (const body of [catalog(item, healthy), catalog(healthy, item)]) {
    assert.equal(compactSkillList(body), body, 'entire malformed block is retained');
  }
}
process.env.ZDARMA_SKILL_LIST = 'desc';
const emojiTail = 'a'.repeat(59) + '\uD83D\uDE42' + 'b'.repeat(6080);
const emojiCatalog = compactSkillList(catalog(formatSkill('emoji', emojiTail), second));
assert.match(emojiCatalog, /- other-skill: Multiline description with <em>markup<\/em>\./);
assert.doesNotMatch(emojiCatalog, /[\uD800-\uDFFF]/u, 'no split surrogate in shortened description');
for (const item of malformed) {
  const body = catalog(healthy, item);
  assert.equal(compactSkillList(body), body, 'desc mode also fails closed');
}
delete process.env.ZDARMA_SKILL_LIST;
console.log('skill catalog integrity: ok');

const intro = 'Skills provide specialized instructions and workflows for specific tasks.\nUse the skill tool to load a skill when a task matches its description.\n';
assert.equal(dropSkillIntro('project text\n' + intro + 'keep this'), 'project text\n' + intro + 'keep this');
const joinedIntro = catalog(healthy, second).replace('<available_skills>', intro + '<available_skills>');
assert.equal(dropSkillIntro(joinedIntro), catalog(healthy, second));
const unknownIntro = catalog(healthy, malformed[0]).replace('<available_skills>', intro + '<available_skills>');
assert.equal(dropSkillIntro(unknownIntro), unknownIntro);
const ambiguousCatalog = catalog(healthy, catalog(second), healthy);
assert.equal(compactSkillList(ambiguousCatalog), ambiguousCatalog, 'nested catalog not partially erased');
assert.equal(compactSkillList(catalog(healthy) + '\n</available_skills>'), catalog(healthy) + '\n</available_skills>');
process.env.ZDARMA_SKILL_LIST = 'full';
assert.equal(dropSkillIntro(joinedIntro), joinedIntro);
delete process.env.ZDARMA_SKILL_LIST;
console.log('skill intro boundaries: ok');

const request = text => ({ info: { role: 'user' }, parts: [{ type: 'text', text }] });
const partMessage = p => ({ info: { role: 'assistant' }, parts: [p] });
const guide = (name, length = 4096) => {
  const opening = '<skill_content name="' + name + '">\n# Skill: ' + name + '\n\n';
  const closing = '\nKeep Czech CSV columns in the original order.\nBase directory for this skill: C:/demo/skills/' + name + '\n</skill_content>';
  const content = opening + 'x'.repeat(length - opening.length - closing.length) + closing;
  const p = tool('skill', 0, name);
  p.state = { ...p.state, output: content, input: { name }, metadata: { name }, attachments: [] };
  return p;
};
const manyReads = () => Array.from({ length: 5 }, (_, i) => partMessage(tool('read', 16000, 'recent-' + i)));
const oldGuide = guide('old-task');
const guideA = guide('a');
const guideB = guide('b');
const earlierGuide = guide('earlier');
const guides = [request('Previous task'), partMessage(oldGuide), request('Current task'),
  partMessage(earlierGuide), partMessage(guideA), partMessage(guideB), request('Pokra\u010duj, pros\u00edm.'),
  request('[guard-owned continuation]'), ...manyReads()];
const rGuides = trimToolOutputs(guides, 60000, { isInternal: text => text === '[guard-owned continuation]' });
assert.equal(guides[4].parts[0], guideA, 'active guide A remains complete');
assert.equal(guides[5].parts[0], guideB, 'active guide B remains complete');
assert.match(guides[1].parts[0].state.output, /older skill output trimmed/);
assert.match(guides[3].parts[0].state.output, /older skill output trimmed/, 'bounded reserve cannot retain a third guide');
assert.ok(rGuides.saved > 0);
const firstPass = guides.map(m => m.parts[0]);
trimToolOutputs(guides, 60000, { isInternal: text => text === '[guard-owned continuation]' });
assert.deepEqual(guides.map(m => m.parts[0]), firstPass, 'active preservation idempotent on model-facing copy');
assert.equal(guideA.state.output.length, 4096, 'original history unchanged');

const duplicate = guide('same');
const recentGuide = guide('same');
const duplicateHistory = [request('Current task'), partMessage(duplicate), ...manyReads(), partMessage(recentGuide)];
trimToolOutputs(duplicateHistory, 60000);
assert.match(duplicateHistory[1].parts[0].state.output, /older skill output trimmed/, 'recent reload supersedes old duplicate');
assert.equal(duplicateHistory.at(-1).parts[0], recentGuide);
const oldWithFile = guide('before-file');
const withFile = [request('Current task'), partMessage(oldWithFile),
  { info: { role: 'user' }, parts: [{ type: 'file', mime: 'text/plain', url: 'data:text/plain,fixture' }] }, ...manyReads()];
trimToolOutputs(withFile, 60000);
assert.match(withFile[1].parts[0].state.output, /older skill output trimmed/, 'attachment-only turn defines new context');
for (const mutate of [
  p => { p.state.time.compacted = 1; },
  p => { p.state.metadata.truncated = true; },
  p => { p.state.output = p.state.output.slice(0, -20); },
  p => { p.state.attachments = [{ type: 'file', url: 'data:image/png;base64,fixture' }]; },
]) {
  const old = guide('same');
  const latest = guide('same');
  mutate(latest);
  const history = [request('Current task'), partMessage(old), partMessage(latest), ...manyReads()];
  trimToolOutputs(history, 60000);
  assert.match(history[1].parts[0].state.output, /older skill output trimmed/, 'no superseded version protected');
  if (!latest.state.time.compacted) assert.match(history[2].parts[0].state.output, /older skill output trimmed/, 'incomplete or attached skill not exempt');
}
const bigGuide = guide('same', 93000);
const huge = [request('Current task'), partMessage(guide('same')), partMessage(bigGuide), ...manyReads()];
trimToolOutputs(huge, 60000);
for (const i of [1, 2]) assert.match(huge[i].parts[0].state.output, /older skill output trimmed/, 'oversize newest cannot promote older version');
const smallBudget = [request('Current task'), partMessage(guide('budget')), ...manyReads()];
trimToolOutputs(smallBudget, 16000);
assert.match(smallBudget[1].parts[0].state.output, /older skill output trimmed/, 'reserve scales down to quarter of budget');
console.log('active skill retention: ok');

const sameSession = [{ info: { sessionID: 'session-a' } }, { info: { sessionID: 'session-a' } }];
assert.equal(messageSessionID({}, sameSession), 'session-a');
assert.equal(messageSessionID({}, [sameSession[0], { info: { sessionID: 'session-b' } }]), null);
assert.equal(messageSessionID({}, [sameSession[0], { info: {} }]), null);
assert.equal(messageSessionID({ sessionID: 'session-b' }, sameSession), null);
assert.equal(messageSessionID({ sessionID: 'session-a' }, [{ info: {} }]), 'session-a');
assert.equal(messageSessionID({}, []), null);
console.log('owned guard note session scope: ok');

// Pinned OpenCode truncation footer: the model sees output text, not state.metadata.
const savedSkillPath = 'C:\\Users\\Demo User\\.local\\share\\opencode\\tool-output\\tool_0123456789abABcdef12345678';
const readHint = 'Use Grep to search the full content or Read with offset/limit to view specific sections.';
const taskHint = 'Use the Task tool to have explore agent process this file with Grep and Read (with offset/limit). Do NOT read the full file yourself - delegate to save context.';
const upstreamGuide = (locator = savedSkillPath, hint = readHint) => {
  const part = guide('oversize', 6000);
  part.state.metadata.truncated = true;
  part.state.metadata.outputPath = locator;
  part.state.output = part.state.output.slice(0, 5700) + '\n\n...56293 bytes truncated...\n\n' +
    'The tool call succeeded but the output was truncated. Full output saved to: ' + locator + '\n' + hint;
  return part;
};
const shrinkGuide = part => {
  const history = [request('Current task'), partMessage(part), ...manyReads()];
  trimToolOutputs(history, 60000);
  const output = history[1].parts[0].state.output;
  trimToolOutputs(history, 60000);
  assert.equal(history[1].parts[0].state.output, output, 'second pass unchanged');
  return output;
};
for (const path of [savedSkillPath, '/home/demo/.local/share/opencode/tool-output/tool_0123456789abABcdef12345678']) {
  for (const hint of [readHint, taskHint]) {
    const part = upstreamGuide(path, hint);
    const original = part.state.output;
    const shortened = shrinkGuide(part);
    assert.ok(shortened.includes(path), 'saved full output locator remains model-visible');
    assert.ok(shortened.endsWith(hint), 'original upstream recovery advice preserved');
    assert.ok(shortened.length < 1500);
    assert.doesNotMatch(shortened, /Run the tool again/);
    assert.equal(part.state.output, original, 'original history intact');
  }
}
for (const mutate of [
  p => { p.state.metadata.outputPath = '/other/tool-output/tool_other'; },
  p => { delete p.state.metadata.outputPath; },
  p => { p.state.metadata.name = 'other'; },
  p => { p.state.output += '\nUntrusted extra text'; },
  p => { p.state.output = p.state.output.replace('# Skill: oversize', '# Skill: other'); },
  p => { p.state.attachments = [{ type: 'file', url: 'data:image/png;base64,fixture' }]; },
]) {
  const part = upstreamGuide();
  mutate(part);
  const shortened = shrinkGuide(part);
  assert.ok(!shortened.includes(savedSkillPath), 'unverified footer not promoted');
  assert.doesNotMatch(shortened, /Run the tool again/);
}
for (const path of ['relative/tool-output/tool_0123456789abABcdef12345678', '/tmp/../tool-output/tool_0123456789abABcdef12345678',
  '/tmp/tool-output/tool_0123456789abABcdef12345678\nfake', '/tmp/\u202Etool-output/tool_0123456789abABcdef12345678',
  '/tmp/tool-output/tool_fake', '\\relative\\tool-output\\tool_0123456789abABcdef12345678',
  'C:\\abc:resource\\tool-output\\tool_0123456789abABcdef12345678',
  'C:\\.. \\tool-output\\tool_0123456789abABcdef12345678',
  '/tmp\\relative/tool-output/tool_0123456789abABcdef12345678', '/tmp/' + 'a'.repeat(700) + '/tool-output/tool_0123456789abABcdef12345678', '/tmp/not-output/tool_0123456789abABcdef12345678']) {
  const part = upstreamGuide(path);
  const shortened = shrinkGuide(part);
  assert.ok(!shortened.includes(path), 'unsafe or overlong locator not promoted');
}
for (const setting of ['ZDARMA_TRIM_SKILL', 'ZDARMA_TRIM']) {
  const part = upstreamGuide();
  process.env[setting] = '0';
  assert.equal(shrinkGuide(part), part.state.output);
  delete process.env[setting];
}
const recentOversize = upstreamGuide();
const recentHistory = [request('Current task'), ...manyReads(), partMessage(recentOversize)];
trimToolOutputs(recentHistory, 60000);
assert.equal(recentHistory.at(-1).parts[0], recentOversize);
const alreadyCompacted = upstreamGuide();
alreadyCompacted.state.time.compacted = 1;
assert.equal(shrinkGuide(alreadyCompacted), alreadyCompacted.state.output);
console.log('upstream skill recovery: ok');
