import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isClaude55Plus, stripLegacyForClaude55, CLAUDE_55_PROFILE } from '../src/guard/claude55.mjs';

const require = createRequire(import.meta.url);
const { modelEntries, unitedEntries } = require('../src/opencode');

// 1) Strict Claude 5.5+ matcher: must match 5.5+ and exclude 5.0 / 5.2 / 4.x / non-Claude.
for (const yes of [
  'claude-opus-5-5',
  'claude-opus-5-6',
  'claude-opus-5.6',
  'venus/claude-opus-5-6',
  'venus/claude-sonnet-5-5',
  'venus/claude-sonnet-5-6',
  'anthropic/claude-haiku-5-5',
  'claude-opus-5-6-20261221',
  'claude-opus-6-0',
  { modelID: 'claude-sonnet-5-6' },
]) assert.equal(isClaude55Plus(yes), true, `expected true for ${JSON.stringify(yes)}`);

for (const no of [
  'claude-opus-5',
  'claude-sonnet-5',
  'claude-fable-5',
  'claude-fable-5-1',
  'claude-fable-5-2',
  'claude-opus-4-6',
  'claude-opus-4-7',
  'claude-opus-4-8',
  'claude-haiku-4-5-20251001',
  'claude-3-5-sonnet',
  'deepseek-v4.1-flash',
  'kimi-k3.1-pro',
  'gpt-6-astra',
  'koboldcppmradermacherqwen3.5-9b-claude-4.6-highiq',
  '',
  null,
]) assert.equal(isClaude55Plus(no), false, `expected false for ${JSON.stringify(no)}`);

// 2) Legacy stripping removes caveman block, over-verification, anti-thinking, keeps normal rules.
const sample = [
  '# Environment',
  '- Workspace: /proj',
  '',
  '# Caveman mode: ON by default in czek-ai',
  'Respond terse like smart caveman. All technical substance stay.',
  'Drop a/an/the. Fragments fine.',
  '',
  '# Working rules',
  'Keep code clean and typed.',
  'Always double-check your answer before responding.',
  'Do not think step by step.',
  'Use a subagent to verify every change.',
  'Write your verbatim thinking before the final answer.',
  'Preserve existing comments.',
].join('\n');

const res = stripLegacyForClaude55(sample);
assert.ok(!res.text.includes('Caveman mode'), 'caveman block removed');
assert.ok(!res.text.includes('Fragments fine'), 'caveman body removed');
assert.ok(!res.text.includes('double-check your answer'), 'over-verify removed');
assert.ok(!res.text.includes('Do not think'), 'anti-think removed');
assert.ok(!res.text.includes('Use a subagent to verify'), 'subagent-verify removed');
assert.ok(!res.text.includes('verbatim thinking'), 'verbatim-reasoning removed');
assert.ok(res.text.includes('Keep code clean and typed.'), 'normal rule kept');
assert.ok(res.text.includes('Preserve existing comments.'), 'normal rule kept');
assert.ok(res.removed.includes('caveman-block'));

// 2b) Celý systém je jeden řetězec a caveman poslední z instrukcí: co následuje, musí zůstat.
for (const rest of ['Instructions from: C:/x/AGENTS.md\nbe nice', '<mcp_instructions>\n  <server name="a">\n  </server>\n</mcp_instructions>', 'Skills provide specialized instructions and workflows for specific tasks.\n<available_skills>\n</available_skills>']) {
  const r = stripLegacyForClaude55(`env\nInstructions from: C:/c/czek-caveman.md\n# Caveman mode: ON by default in czek-ai\n\nFragments fine.\n\n## Rules\nx\n\n${rest}`);
  assert.ok(!r.text.includes('Fragments fine'), 'caveman body removed');
  assert.ok(r.text.includes(rest.split('\n')[0]), 'kept: ' + rest.split('\n')[0]);
}

// 3) Profile contains official Anthropic guidance.
assert.match(CLAUDE_55_PROFILE, /Run the tests for what you changed, once/);
assert.match(CLAUDE_55_PROFILE, /Do not blindly defer to other agents/);
assert.match(CLAUDE_55_PROFILE, /normal grammar/);
assert.match(CLAUDE_55_PROFILE, /dedicated read\/edit\/glob\/grep tools/);
assert.match(CLAUDE_55_PROFILE, /Move from investigation to editing promptly/);

// 4) opencode.js sets output: 128000 ONLY on Claude 5.5+ models.
const models = [
  { key: 'venus/claude-opus-5-6', id: 'claude-opus-5-6', provider: 'venus', providerName: 'Venus API', usable: true, tools: true, context: 1000000 },
  { key: 'venus/claude-sonnet-5-6', id: 'claude-sonnet-5-6', provider: 'venus', providerName: 'Venus API', usable: true, tools: true, context: 1000000 },
  { key: 'venus/claude-opus-4-6', id: 'claude-opus-4-6', provider: 'venus', providerName: 'Venus API', usable: true, tools: true, context: 200000 },
  { key: 'orcarouter/deepseek-v4.1-flash-1214-free', id: 'deepseek-v4.1-flash-1214-free', provider: 'orcarouter', providerName: 'OrcaRouter', usable: true, tools: true, context: 131072 },
];
const entries = modelEntries(models);
assert.equal(entries['venus/claude-opus-5-6'].limit.output, 128000);
assert.equal(entries['venus/claude-sonnet-5-6'].limit.output, 128000);
assert.equal(entries['venus/claude-opus-4-6'].limit.output, 8192);
assert.equal(entries['orcarouter/deepseek-v4.1-flash-1214-free'].limit.output, 8192);

const united = unitedEntries(models);
assert.equal(united['claude-opus-5-6'].limit.output, 128000);
assert.equal(united['claude-opus-5-6'].limit.context, 200000);
assert.equal(united['claude-sonnet-5-6'].limit.output, 128000);
assert.equal(united['claude-sonnet-5-6'].limit.context, 200000);
assert.equal(united['claude-opus-4-6'].limit.output, 8192);
assert.equal(united['claude-opus-4-6'].limit.context, 96000);

console.log('claude55 OK');
