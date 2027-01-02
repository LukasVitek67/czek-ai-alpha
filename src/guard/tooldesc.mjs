// B6 (TASK): popisy nástrojů v prvním dotazu jsou velký balast — naměřeno 11. 12. (test/bench-context.js,
// docs/research/loop-czek-vykon/results/b6-first-before.json): bash 4 628 znaků, compress 3 926,
// task (statická část) 2 306 ze 31 085 tokenů prvního dotazu (celé nástroje 9 392 tokenů).
// Hook tool.definition (OpenCode ho zavolá s {toolID} a měnitelným {description, …}) je zkrátí při každém
// rozlišení nástrojů. Zkrácené verze zachovávají celý provozní význam (parametry, stropy, příkazy, git),
// jen vynechají opakované příklady a verbose odstavce.
// Pojistky: ZDARMA_TOOL_DESC=0 vypne (staré popisy); přepisuje se jen, když popis začíná doslova
// známou větou OpenCode — když upgrade OpenCode popisy změní, marker nesedne a zůstanou originální.
import { optionalField } from './search.mjs';

const SHORT = {
  bash: {
    marker: 'Executes a given bash command in a persistent shell session',
    text: `Executes a bash command in a persistent shell session.

- Runs in the current working directory by default; use the \`workdir\` parameter for another directory — never \`cd dir && cmd\`.
- \`/tmp/opencode\` already exists and is pre-approved for temporary work outside the workspace.
- Terminal operations only (git, npm, docker…). File work uses the dedicated tools: Glob not find/ls, Grep not grep/rg, Read not cat/head/tail, Edit not sed/awk, Write not echo/cat<<EOF; communicate by outputting text, not echo/printf.
- Quote paths containing spaces ("my dir/file.txt").
- Optional \`timeout\` in milliseconds, default 120000 ms — set it for long builds (e.g. 600000 = 10 min). Output over 2000 lines or 51200 bytes is truncated and saved to a file: read it with Read (offset/limit) or Grep; do not pipe through head/tail.
- Independent commands: send several bash calls in one message (they run in parallel). Dependent commands: chain with \`&&\` in one call; use \`;\` only when later commands should run even if an earlier one fails. Never separate commands with newlines (newlines inside quoted strings are fine).
- Git: commit/amend/push/PR only when explicitly requested. Inspect \`git status\`, \`git diff\` and \`git log --oneline -10\` first; stage only intended files, never commit secrets. No force-push, git config changes, hook skipping or empty commits unless asked. If a commit or hook fails, fix the issue and make a new commit — never amend. Use \`gh\` for GitHub tasks (PRs, issues, checks, releases) and return the PR URL.`,
  },
  compress: {
    marker: 'Collapse a range in the conversation into a detailed summary.',
    text: `Collapse a range in the conversation into a detailed summary.

THE SUMMARY: exhaustive — file paths, function signatures, decisions made, constraints discovered, key findings; everything that keeps context intact. Preserve user intent exactly (scope, constraints, priorities, acceptance criteria, requested outcomes); quote short user messages verbatim. Strip noise: failed attempts that led nowhere, verbose tool outputs, exploratory back-and-forth.

BOUNDARIES: \`startId\`/\`endId\` come from IDs visible in context — \`mNNNN\` = raw message IDs (inside \`<dcp-message-id>\` tags, also present in every tool output of that message), \`bN\` = previously compressed blocks. startId must appear before endId; IDs must exist in context; never invent them.

COMPRESSED BLOCKS: when the range contains previously compressed blocks, reference each exactly once with placeholder \`(bN)\` — reserved tokens replaced with the stored block content when the tool processes your output. Never write \`(bN)\` outside these placeholders (in prose write "compressed bN"); your placeholder set must exactly match the required set. Write surrounding text so it reads correctly after expansion.

BATCHING: multiple independent, non-overlapping ranges ready together → separate entries in the \`content\` array of one call.

Format: { topic: string (short 3-5 word label), content: [{ startId: string, endId: string, summary: string }] }`,
  },
  task: {
    marker: 'Launch a new agent to handle complex, multistep tasks autonomously.',
    text: `Launch a new agent to handle complex, multistep tasks autonomously. Always set \`subagent_type\` to choose which agent runs.

Do NOT use it when: you want to read a specific known file (use Read/Glob — faster), search for a class or keyword (use Grep — faster), the code lives in 2-3 known files (use Read), or no available agent type fits the task (use the direct tools).

- Launch multiple agents concurrently in one message when the work is independent; never duplicate work already delegated.
- The agent's result is not shown to the user — write a concise summary yourself. The result includes a \`task_id\` for resuming that session later; without it the agent starts with fresh context, so make the prompt fully detailed and state exactly what must be returned in the final message.
- Generally trust the agent's outputs. Say whether it should write code or only research (search, file reads, web fetches), and how to verify its work.
- If an agent description says to use it proactively, use it without waiting to be asked.`,
  },
  // IT 8: zbývající verbose popisy (naměřeno 11. 12. v dumpu prvního dotazu): edit 1 369, read 1 158,
  // clone_site 924, webfetch 750, grep 657, write 623, glob 517, skill 399 znaků. Stejná provozní sémantika,
  // jen bez opakování a verbose odstavců. clone_site je náš nástroj – marker je naše vlastní první věta.
  // edit a write 25. 12. 2026: OpenCode v popisu tvrdí, že úprava bez předchozího Read selže. Od 1.19 to neplatí (edit.ts,
  // write.ts nic takového nehlídají) a slabší modely kvůli té větě četly znovu soubor, který už viděly přes read_many:
  // Gemini 3.5 Flash-Lite v jedné úloze pětkrát „read, edit, read, edit“ = pět kroků navíc.
  edit: {
    marker: 'Performs exact string replacements in files.',
    text: `Performs exact string replacements in files.

- You must have seen the exact text earlier in this conversation; output of read, grep or cat all count. Never read a file again just because you are about to edit it.
- When matching text from Read output, preserve exact indentation (tabs/spaces) as it appears AFTER the \`N: \` line-number prefix; never include the prefix in oldString/newString.
- Prefer editing existing files; never write new files unless explicitly required. No emojis unless asked.
- The edit FAILS when \`oldString\` is not found ("oldString not found in content"), or when it matches multiple times ("Found multiple matches for oldString") — then add surrounding lines to make the match unique, or use \`replaceAll\` (also for renaming a string across the file).`,
  },
  read: {
    marker: 'Read a file or directory from the local filesystem.',
    text: `Read a file or directory from the local filesystem; if the path does not exist, an error is returned.

- \`filePath\` must be absolute. By default returns up to 2000 lines from the start; \`offset\` = 1-indexed line to start from — call again with a larger offset for later sections.
- Lines come back prefixed \`N: \` (file "foo\\n" → "1: foo\\n"); directories return one entry per line, subdirectories with a trailing \`/\`. Lines longer than 2000 characters are truncated.
- Use Grep to find content in large files, Glob when unsure of the path. Two or more files, ranges or searches: one \`read_many\` call. Avoid tiny repeated slices — read one larger window instead.
- Can read image files as attachments, and PDF, Word (.docx), Excel (.xlsx) and PowerPoint (.pptx) as text.`,
  },
  grep: {
    marker: '- Fast content search tool that works with any codebase size',
    text: `- Fast content search tool that works with any codebase size
- Searches file contents using regular expressions; filter files with \`include\` (e.g. "*.js", "*.{ts,tsx}"). Returns file paths and line numbers with matching lines.
- Use to find files containing specific patterns; to count matches use Bash with \`rg\` directly (NOT \`grep\`). For open-ended searches that may need multiple rounds, use the Task tool.`,
  },
  glob: {
    marker: '- Fast file pattern matching tool that works with any codebase size',
    text: `- Fast file pattern matching tool that works with any codebase size; supports patterns like "**/*.js" or "src/**/*.ts" and returns matching file paths.
- Use to find files by name patterns. For open-ended searches that may need multiple rounds of globbing and grepping, use the Task tool. Batch multiple speculative searches in one response.`,
  },
  write: {
    marker: 'Writes a file to the local filesystem.',
    text: `Writes a file to the local filesystem.

- Overwrites the existing file if there is one at the path. Before you replace an existing file, you must have seen its content once (read or cat). Do not read it again if you already have.
- Prefer editing existing files; never write new files unless explicitly required.
- Never proactively create documentation (*.md) or README files — only when explicitly requested. No emojis unless asked.`,
  },
  webfetch: {
    marker: '- Fetches content from a specified URL',
    text: `- Fetches content from a specified URL and returns it (format: "markdown" default, "text", or "html"); read-only, does not modify files.
- The URL must be fully formed; HTTP is upgraded to HTTPS. Very large content may be summarized.
- If another tool offers better or less restricted web fetching for the task, prefer that tool.`,
  },
  skill: {
    marker: 'Load a specialized skill when the task at hand matches',
    text: `Load a specialized skill when the task at hand matches one of the skills listed in the system prompt — injects the skill's instructions and resources (workflow guidance, scripts, files in the skill directory) into the conversation. The skill name must match one of the listed skills.`,
  },
  clone_site: {
    marker: 'Make a faithful local copy of a live website to use as a design reference',
    text: `Make a faithful local copy of a live website as a design reference (1:1 layout, typography, colors, spacing).
Opens the page in hidden Chrome/Edge, runs its JavaScript, scrolls it to load lazy content and saves into <project>/.czek/clone/<host>/: offline/index.html (opens from disk, styles/fonts/images local), desktop.png and mobile.png full-page screenshots, page.mhtml and design.json (fonts, sizes, colors, radius, shadows, spacing, CSS variables, breakpoints, section outline).
Use when the user wants a page "like site X", a 1:1 recreation or a redesign based on an existing site. After it runs: look at desktop.png, read design.json and the CSS in offline/assets, build the page with the exact values, then compare with the screenshot (agent-browser or look) and fix differences.
Only for study and sites the user owns or may copy; keep the user's own text and images in the result.`,
  },
};

// IT 11: schémata nástrojů nesou "$schema":"https://json-schema.org/draft/2020-12/schema" (~62 znaků) – je to jen
// deklarace draftu, žádná sémantika, model ji číst nemusí. Odebírá se z parameters i jsonSchema v hooku tool.definition.
// OMEZENÍ (naměřeno bench-context): dosáhne jen na nástroje, které mají schéma jako prostý objekt v hooku
// (jsonSchema). Nástroje built-in mají schéma zkompilované ze zod a "$schema" jim doplní kompilátor JSON Schema
// až při odesílání (binárka: target "draft-2020-12" → p.$schema=…), takže hook ho u nich nedostihne. V bench se
// tedy odebralo u 3 z 11 nástrojů (clone_site, compress, task) = −65 tokenů, ne 239. Pojistka: ZDARMA_TOOL_SCHEMA=0.
function stripSchema(output) {
  for (const key of ['parameters', 'jsonSchema']) {
    const s = output[key];
    if (s && typeof s === 'object' && !Array.isArray(s) && Object.prototype.hasOwnProperty.call(s, '$schema')) {
      const c = { ...s };
      delete c.$schema;
      output[key] = c;
    }
  }
}

/** Hook tool.definition: odebere $schema ze schémat (inertní metadata) a zkrátí verbose popisy. */
export function toolDescHook(input, output) {
  if (!output || typeof output !== 'object') return;
  // náhradní schéma bez zod (search.mjs): OpenCode označí jako povinné všechno, i nepovinné parametry
  const js = output.jsonSchema;
  if (Array.isArray(js?.required) && js.properties && js.required.some((k) => js.properties[k]?.[optionalField])) output.jsonSchema = { ...js, required: js.required.filter((k) => !js.properties[k]?.[optionalField]) };
  if (process.env.ZDARMA_TOOL_SCHEMA !== '0') stripSchema(output);
  if (process.env.ZDARMA_TOOL_DESC === '0' || typeof output.description !== 'string') return;
  const s = SHORT[input?.toolID];
  if (!s || !output.description.startsWith(s.marker)) return;
  let text = s.text;
  if (input.toolID === 'bash') {
    // Řádek s OS/shellem je v originálu dynamický („Be aware: OS: linux, Shell: bash") – zachovat ho.
    const osLine = output.description.match(/Be aware: OS: [^\n]+/);
    if (osLine) text += `\n\n${osLine[0]}`;
  }
  // glob/grep z czek-guard (search.mjs) začínají stejnou větou jako vestavěné – jejich vlastní pokyny nezahazovat
  if (input.toolID === 'grep' || input.toolID === 'glob') {
    for (const re of [/^- Filter files by pattern with the include parameter[^\n]*ONLY[^\n]*/m, /^- Dependency and build folders[^\n]*/m]) {
      const line = output.description.match(re);
      if (line) text += `\n${line[0]}`;
    }
  }
  output.description = text;
}