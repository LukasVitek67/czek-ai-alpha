// Úspora kontextu (czek-guard): zkrácený seznam skills, zkracování starých výstupů nástrojů, preset s „core“ skills.
// node test/context-trim.mjs
import assert from 'node:assert';
import { compactSkillList } from '../src/guard/skilllist.mjs';
import { trimToolOutputs } from '../src/guard/trim.mjs';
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

// Presety vyžadují celý seznam i se starým polem core.
const p = { name: 'Web design', skills: ['a', 'b', 'c', 'd'], core: ['a', 'b'], plan: 'PLAN' };
const b = presetBlock(p);
assert.match(b, /Follow the instructions for all preset skills: `a`, `b`, `c`, `d`\./);
assert.doesNotMatch(b, /through the skill tool|one at a time/i, 'preloaded skills must not require sequential tool calls');
assert.ok(b.endsWith('\n\n' + p.plan), 'keep the playbook after the complete skill list');
assert.doesNotMatch(presetBlock({ ...p, skills: [] }), /all preset skills:/, 'no phantom skills from legacy core');
assert.equal(presetBlock({ ...p, core: null }), b);
console.log('context-trim: ok');
