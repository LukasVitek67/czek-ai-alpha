// Claude 5.5+ prompting & harness profile (Opus 5.5 / 5.6, Sonnet 5.5 / 5.6, Haiku 5.5, and newer).
// Strictly scoped to Claude >= 5.5: older Claude (4.x, 5.0, Fable 5.2) and all other model families are untouched.
//
// Sources (official Anthropic docs, Dec 2026):
// - https://claude.dev/blog/getting-the-most-out-of-opus-5-6/
// - https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5
// - https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6
//
// Key rules applied for Claude 5.5+ only:
// 1. Do NOT mutate earlier messages (breaks preserved thinking validation -> HTTP 400 on Opus 5.6).
// 2. Remove legacy "sacrifice grammar" / caveman compression rules (degrades readability).
// 3. Remove legacy over-verification / double-check / subagent-verify nudges (wastes tokens, compounds self-checks).
// 4. Add concise testing cap, scope discipline, independent thinking, subagent cap, and narration cadence.
// 5. Never instruct the model not to think or to print verbatim internal reasoning.

export const CLAUDE_55_PLUS_RE = /claude[-_](?:(?:opus|sonnet|haiku|fable|mythos)[-_])?(?:5[._-](?:[5-9]|\d{2,})|(?:[6-9]|\d{2,})(?:[._-]\d+)?)(?=$|[^0-9])/i;

export function isClaude55Plus(model) {
  if (!model) return false;
  const s = typeof model === 'string' ? model : `${model.modelID || ''} ${model.id || ''} ${model.model || ''} ${model.name || ''}`;
  return CLAUDE_55_PLUS_RE.test(s);
}

// Legacy rules that Anthropic explicitly advises removing for Claude 5.5+ models.
const LEGACY_LINE_PATTERNS = [
  ['sacrifice-grammar', /sacrifice\s+grammar/i],
  ['caveman-terse', /respond\s+terse\s+like\s+smart\s+caveman|caveman\s+mode\s+on/i],
  ['over-verify', /(?:double[- ]check|re[- ]verify)\s+(?:your\s+)?(?:answer|work|output)\b|use\s+a\s+subagent\s+to\s+verify|include\s+a\s+final\s+verification\s+step\s+for\s+any\s+non-trivial\s+task/i],
  ['no-think', /\bdo\s+not\s+(?:think|reason)\b|\bdon't\s+(?:think|reason)\b/i],
  ['verbatim-reasoning', /\b(?:write|output|include)\s+your\s+(?:exact|verbatim|raw)\s+(?:thinking|reasoning)\b/i],
];

/** Remove legacy caveman / over-verification / anti-thinking blocks & lines from a system prompt chunk. */
export function stripLegacyForClaude55(text) {
  if (typeof text !== 'string' || !text) return { text, removed: [] };
  const removed = [];
  let out = text;

  // Strip the full always-on Caveman mode instruction block (czek-caveman.md).
  if (/#\s*Caveman mode:\s*ON by default in czek-ai/i.test(out)) {
    // OpenCode posílá celý systém jako jeden řetězec → blok končí i před dalšími pokyny, MCP a seznamem skills
    const next = out.replace(/#\s*Caveman mode:\s*ON by default in czek-ai[\s\S]*?(?=\n#\s+(?!#)|\nInstructions from: |\n<mcp_instructions>|\nSkills provide specialized instructions|$)/i, '').trim();
    if (next !== out.trim()) { out = next; removed.push('caveman-block'); }
  }

  // Strip individual legacy lines inside remaining prompt text.
  const lines = out.split(/\r?\n/);
  const kept = [];
  for (const line of lines) {
    const hit = LEGACY_LINE_PATTERNS.find(([, re]) => re.test(line));
    if (hit) { if (!removed.includes(hit[0])) removed.push(hit[0]); continue; }
    kept.push(line);
  }
  return { text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), removed };
}

export const CLAUDE_55_PROFILE = `# Claude 5.5+ profile (czek-ai)
- Use clear, normal grammar and keep responses focused and concise.
- Before your first tool call, state in one sentence what you plan to do. Give brief updates only when you find something important or change direction. Lead your final message with the outcome.
- Run the tests for what you changed, once. Run the full suite once at the end. Do not benchmark, compare old and new, or re-run passing tests unless asked.
- Deliver what was asked, at the scope intended. Make routine judgment calls yourself, and check in only when different readings would lead to materially different work. If you notice unrelated improvements worth doing, list them at the end and leave them alone.
- Think independently. Do not blindly defer to other agents.
- Delegate to a subagent only for large tasks that are genuinely independent and parallelizable. Do not use subagents to verify or double-check your own work.
- Prefer the dedicated read/edit/glob/grep tools over running cat, sed, head, tail, or grep in bash, and batch independent lookups in parallel.
- Move from investigation to editing promptly: once you have located the relevant code and cause, apply the edit and run one targeted check rather than continuing open-ended probing or live curl loops.
- When screenshots, drawings, or sketches are attached, read them directly before editing. When requirements change mid-task, preserve everything that is not marked for change.`;
