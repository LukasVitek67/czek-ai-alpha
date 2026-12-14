// B6 (IT 8): základní systémový prompt OpenCode nese v prvním dotazu ~8 100 znaků generického návodu
// (naměřeno 11. 12., docs/research/loop-czek-vykon/results/it8-first-after.json: intro 883 + Tone and style
// 3 244 + Proactiveness 627 + Following conventions 1 083 + Code style 70 + Doing tasks 1 434 +
// Tool usage policy 828 + Code References 772 znaků). Většina se krátkodobě/trvale kryje v always-on
// guard blocích (Caveman, How you work, Working rules), ale některá pravidla se jinde neobjeví
// (lint/typecheck, file:line, Task pro hledání, parallel batches) — ta se v kompaktních náhradách zachovají.
// Module proto vynechá jen redundantní části (verbose příklady Tone, Proactiveness, Following conventions,
// help/feedback + WebFetch odstavec v introdu) a nahradí verbose sekce kompaktní verzí se stejnou sémantikou.
// Pojistky: ZDARMA_BASE_PROMPT=0 vypne (originál); zasahuje jen když doslovný marker sekce sedne
// (upgrade OpenCode text změní → marker nesedne → originál zůstane); idempotní (druhý dotaz už nic nemění).
const COMPACT_TONE = `# Tone and style
Be concise and direct — answers stay short (CLI), no preamble or postamble.
When you run a non-trivial command, say in one line what it does and why.
Communicate with the user only through your output text — never through tool calls or code comments.
If you cannot or will not do something, do not lecture; offer a helpful alternative or keep it to 1-2 sentences.
`;

const COMPACT_DOING = `# Doing tasks
- Verify the solution with tests; never assume the test framework — check the README or the codebase.
- After completing a task, run the lint and typecheck commands (e.g. npm run lint, npm run typecheck, ruff) with Bash if they exist; if you cannot find them, ask and offer to write them to AGENTS.md.
- NEVER commit changes unless the user explicitly asks.
- <system-reminder> tags in tool results and messages carry reminders — they are NOT user input or tool output.
`;

const COMPACT_TOOLUSE = `# Tool usage policy
- For file search, prefer the Task tool to reduce context usage.
- Batch independent tool calls into a single message; multiple bash calls MUST go in one message so they run in parallel.
`;

// Odstraní sekci "# header\n…\n" až po "\n# nextHeader\n" (anchor = další sekce; když anchor nesedne,
// text se nechá být — upgrade-safe). replacement="" sekci vynechá, jinak ji nahradí.
function replaceSection(text, header, nextHeader, replacement) {
  const start = text.indexOf(`# ${header}\n`);
  if (start < 0) return text;
  const anchor = `\n# ${nextHeader}\n`;
  const end = text.indexOf(anchor, start + 1);
  if (end < 0) return text;
  return text.slice(0, start) + replacement + text.slice(end + 1);
}

// Odstraní help/feedback + WebFetch-opencode-docs odstavec v introdu (od "If the user asks for help"
// po "# Tone and style"); identita + URL warning zůstávají.
function dropIntro(text) {
  const start = text.indexOf('If the user asks for help');
  if (start < 0) return text;
  const end = text.indexOf('# Tone and style\n');
  if (end <= start) return text;
  return text.slice(0, start) + text.slice(end);
}

// Vynechá jeden konkrétní <example> blok (Code References) podle doslovného začátku.
function dropExample(text, head) {
  const start = text.indexOf(head);
  if (start < 0) return text;
  const tail = '</example>\n\n';
  const end = text.indexOf(tail, start);
  if (end < 0) return text;
  return text.slice(0, start) + text.slice(end + tail.length);
}

/** Zkrátí základní prompt OpenCode; cizí texty (preset, guard bloky) se vrátí bez změny. */
export function basePromptTrim(text) {
  if (typeof text !== 'string' || !text) return text;
  if (process.env.ZDARMA_BASE_PROMPT === '0') return text;
  if (!text.includes('# Tone and style\n')) return text; // není základní prompt OpenCode
  let t = dropIntro(text);
  t = replaceSection(t, 'Tone and style', 'Proactiveness', COMPACT_TONE);
  t = replaceSection(t, 'Proactiveness', 'Following conventions', '');
  t = replaceSection(t, 'Following conventions', 'Code style', '');
  t = replaceSection(t, 'Doing tasks', 'Tool usage policy', COMPACT_DOING);
  t = replaceSection(t, 'Tool usage policy', 'Code References', COMPACT_TOOLUSE);
  t = dropExample(t, '<example>\nuser: Where are errors from the client handled?');
  return t;
}