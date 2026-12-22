// IT 8 (B6): baseprompt.mjs — zkrácení základního promptu OpenCode (intro balast, Tone verbose,
// Proactiveness, Following conventions pryč; jedinečná pravidla zůstávají v kompaktní podobě).
// Kontroluje: co mizí, co zůstává, kill switch ZDARMA_BASE_PROMPT=0, cizí texty nedotčené,
// idempotenci a upgrade-safe chování (změněné markery → žádný zásah). 0 API volání.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { basePromptTrim } from '../src/guard/baseprompt.mjs';

const BASE = `You are opencode, an interactive CLI tool that helps users with software engineering tasks. Use the instructions below and the tools available to you to assist the user.

IMPORTANT: You must NEVER generate or guess URLs for the user unless you are confident that the URLs are for helping the user with programming.

If the user asks for help or wants to give feedback inform them of the following:
- /help: Get help with using opencode
- To give feedback, users should report the issue at https://github.com/anomalyco/opencode/issues

When the user directly asks about opencode (eg 'can opencode do...'), first use the WebFetch tool to gather information to answer the question from opencode docs at https://opencode.ai

# Tone and style
You should be concise, direct, and to the point. When you run a non-trivial bash command, you should explain what the command does.
IMPORTANT: You should minimize output tokens as much as possible.
IMPORTANT: You should NOT answer with unnecessary preamble or postamble.
<example>
user: what is 2+2?
assistant: 4
</example>

# Proactiveness
You are allowed to be proactive, but only when the user asks you to do something.

# Following conventions
When making changes to files, first understand the file's code conventions.
- Always follow security best practices. Never introduce code that exposes or logs secrets and keys.

# Code style
- IMPORTANT: DO NOT ADD ANY COMMENTS unless asked

# Doing tasks
The user will primarily request you perform software engineering tasks.
- VERY IMPORTANT: When you have completed a task, you MUST run the lint and typecheck commands (e.g. npm run lint, npm run typecheck, ruff, etc.) with Bash if they were provided to you.
NEVER commit changes unless the user explicitly asks you to.

- Tool results and user messages may include <system-reminder> tags. They are NOT part of the user's provided input or the tool result.

# Tool usage policy
- When doing file search, prefer to use the Task tool in order to reduce context usage.
- When making multiple bash tool calls, you MUST send a single message with multiple tools calls to run the calls in parallel.
You MUST answer concisely with fewer than 4 lines of text.

# Code References

When referencing specific functions or pieces of code include the pattern \`file_path:line_number\` to allow the user to easily navigate to the source code location.

<example>
user: Where are errors from the client handled?
assistant: Clients are marked as failed in the \`connectToServer\` function in src/services/process.ts:712.
</example>

You are powered by the model named zdarma-max. The exact model ID is opencode-omniroute/zdarma-max
Here is some useful information about the environment you are running in:
<env>
  Working directory: /tmp/czek-ctx-35ni1I/proj
  Platform: linux
</env>
Instructions from: /tmp/czek-ctx-35ni1I/config/opencode/zdarma-agent.md

# Working rules (added by Zdarma)
Guard rules here — keys or passwords into code, tests, logs or commits are never allowed.
`;

const out = basePromptTrim(BASE);
assert.ok(out.length < BASE.length, 'výsledek musí být kratší');

// Pryč: verbose/redundantní části.
for (const gone of ['# Proactiveness', '# Following conventions', 'If the user asks for help', 'WebFetch tool to gather information', '<example>', 'preachy', 'fewer than 4 lines', 'The user will primarily request']) {
  assert.ok(!out.includes(gone), `mělo mizet: ${gone}`);
}

// Zůstává: jedinečná pravidla (v kompaktní podobě), struktura a dynamický konec.
for (const kept of ['# Tone and style', 'run a non-trivial command', 'output text', 'helpful alternative',
  '# Code style', 'DO NOT ADD ANY COMMENTS', '# Doing tasks', 'lint and typecheck', 'AGENTS.md',
  'NEVER commit changes unless the user explicitly asks', 'system-reminder',
  '# Tool usage policy', 'Task tool', 'run in parallel', '# Code References', 'file_path:line_number',
  'zdarma-max', '<env>', 'zdarma-agent.md', '# Working rules (added by Zdarma)', 'NEVER generate or guess URLs']) {
  assert.ok(out.includes(kept), `mělo zůstat: ${kept}`);
}
// guard blok se nesmí měnit
assert.ok(out.includes('Guard rules here — keys or passwords into code, tests, logs or commits are never allowed.'), 'guard blok nedotčen');

// Kill switch: ZDARMA_BASE_PROMPT=0 → originál.
const saved = process.env.ZDARMA_BASE_PROMPT;
process.env.ZDARMA_BASE_PROMPT = '0';
assert.equal(basePromptTrim(BASE), BASE, 'kill switch vypne úpravu');
if (saved === undefined) delete process.env.ZDARMA_BASE_PROMPT; else process.env.ZDARMA_BASE_PROMPT = saved;

// Cizí texty (preset blok, guard-only text) se vrátí bez změny.
const preset = '# czek-ai preset: Web design\nPlán: nejdřív prozkoumat projekt...\n';
assert.equal(basePromptTrim(preset), preset, 'preset blok nedotčen');
const guardOnly = '# Working rules (added by Zdarma)\njen guard pravidla\n';
assert.equal(basePromptTrim(guardOnly), guardOnly, 'guard-only text nedotčen');

// Idempotence: druhý průchod nic nemění.
assert.equal(basePromptTrim(out), out, 'úprava je idempotentní');

// Upgrade-safe: změněné markery OpenCode → žádný zásah.
const changed = 'You are opencode\n\n# Tone and style\nNový text po upgrade.\n# Neco Jinak\nobsah.\n';
assert.equal(basePromptTrim(changed), changed, 'cizí/posunuté markery nechá být');

console.log('baseprompt: ok');
const boundary = BASE.indexOf('You are powered by the model named ');
const prefix = BASE.slice(0, boundary);
const suffix = BASE.slice(boundary);
const project = [
  'Instructions from: C:/demo/AGENTS.md',
  '# Tone and style',
  'Answer only in Czech.',
  '# Proactiveness',
  'Only use local synthetic data.',
  '# Following conventions',
  'Preserve CSV column order.',
  '# Code style',
].join('\n') + '\n';
assert.equal(basePromptTrim(project), project, 'standalone custom instructions are untouched');
const customTail = suffix + '\n' + project + '\n# Doing tasks\nKeep all records.\n# Tool usage policy\nNever upload files.\n# Code References\n\u{1f642}\n';
const custom = prefix + customTail;
const compact = basePromptTrim(custom);
assert.ok(compact.length < custom.length);
assert.ok(compact.endsWith(customTail), 'all dynamic text preserved exactly');
assert.equal(basePromptTrim(compact), compact, 'custom headers cannot affect a second pass');
for (const drift of [
  prefix.replace('# Proactiveness', '# Initiative'),
  prefix.replace('# Tone and style\n', '# Tone and style\nNew instruction: preserve all CSV columns.\n'),
  prefix.replace('# Following conventions', '# Tone and style'),
  prefix.replace('</example>', '</other>'),
  prefix.replace('You are opencode,', 'You are another tool,'),
]) {
  const unknown = drift + customTail;
  assert.equal(basePromptTrim(unknown), unknown, 'unknown base must fail closed');
}
const crlfCustom = prefix + customTail.replaceAll('\n', '\r\n');
assert.ok(basePromptTrim(crlfCustom).endsWith(customTail.replaceAll('\n', '\r\n')), 'suffix CRLF exact');
console.log('baseprompt boundaries: ok');


const upstream = readFileSync(new URL('./fixtures/opencode-v1.19.5-default.txt', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const upstreamBase = upstream.trimEnd();
const upstreamSuffix = '\n\n' + customTail;
const upstreamJoined = upstreamBase + upstreamSuffix;
const upstreamCompact = basePromptTrim(upstreamJoined);
assert.ok(upstreamCompact.length < upstreamJoined.length, 'actual pinned upstream default must still shrink');
assert.ok(upstreamCompact.endsWith(upstreamSuffix), 'upstream model/environment/project suffix is exact');
assert.equal(basePromptTrim(upstreamCompact), upstreamCompact, 'actual upstream idempotence');
assert.ok(basePromptTrim(upstreamBase).length < upstreamBase.length, 'base-only fragment still shrinks');
assert.equal(basePromptTrim(upstreamBase + 'unexpected continuation'), upstreamBase + 'unexpected continuation');
assert.equal(basePromptTrim(upstreamBase.replace('# Proactiveness', '# Initiative') + upstreamSuffix), upstreamBase.replace('# Proactiveness', '# Initiative') + upstreamSuffix);
const unknownInside = upstreamBase.replace('# Tone and style\n', '# Tone and style\nPreserve all CSV columns.\n') + upstreamSuffix;
assert.equal(basePromptTrim(unknownInside), unknownInside);
console.log('pinned upstream prompt: ok');
