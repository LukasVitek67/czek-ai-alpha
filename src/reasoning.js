'use strict';
// Model dostane zpátky své dřívější úvahy. OpenCode je v každém dotazu posílá (reasoning_content), jenže OmniRoute 3.8.53
// je u kroků s nástroji smaže každému poskytovateli mimo svůj krátký seznam, a u některých i pod jménem `reasoning`.
// Model pak v každém kroku začíná od nuly: neví, proč soubor četl, a promýšlí všechno znovu. Změřeno 24. 12. 2026
// (číslo schované jen v úvaze předchozího kroku): Nemotron přes OpenRouter/Kilo bez ní odpověděl NONE za 10–12 s,
// s ní správně za 1,5 s; Particle 16 s → 5 s. Na Harness Leaderboardu stála tatáž chyba jiné agenty 6–16 bodů.
//
// Proto se úvaha přesune do pole, které OmniRoute propustí a poskytovatel čte. Nápad: „don't drop the model's reasoning“
// z rozboru Hugging Face Oppi (huggingface.co/blog/harness-hub). Ostatním se nic nemění: Mistral pole navíc odmítá (422), Groq a Cerebras taky (400).
// CZEK_REASONING_BACK=0 vypne.

const off = () => process.env.CZEK_REASONING_BACK === '0';
// tyhle OmniRoute pozná sám a reasoning_content jim nechá (open-sse/services/reasoningCache.ts)
const OMNI_KEEPS = /deepseek|kimi|qwq|qwen.*think|glm.*think|mimo[-.]?v\d/i;
// uzavřené modely čtou jen vlastní podepsané nebo šifrované úvahy
const CLOSED = /\/(?:~?anthropic|x-ai)\/|\/~?openai\/(?!gpt-oss)|gemini/i;
const refused = new Set(); // model → jednou pole odmítl, do konce běhu appky mu ho neposílat

/** Kudy se úvaha k modelu dostane: 'details' | 'think' | 'block' | null (nic neměnit). */
function wayFor(model) {
  const id = String(model || '');
  if (off() || refused.has(id) || OMNI_KEEPS.test(id)) return null;
  if (/^(?:z-)?(?:openrouter|kilo(?:-gateway)?)\//i.test(id)) return CLOSED.test(id) ? null : 'details';
  if (/^nvidia\/.*nemotron-3/i.test(id)) return 'think'; // šablona Nemotronu čte <think> z textu odpovědi
  if (/^zai\//i.test(id)) return 'block'; // OmniRoute volá Z.ai přes rozhraní Anthropic
  return null;
}

/** Zprávy pro daný model; když není co měnit, vrátí totéž pole. Původní zprávy nemění. */
function carryReasoning(messages, model) {
  const way = Array.isArray(messages) ? wayFor(model) : null;
  if (!way) return messages;
  let changed = false;
  const out = messages.map((m) => {
    if (m?.role !== 'assistant' || m.reasoning_details) return m;
    const text = [m.reasoning_content, m.reasoning].find((t) => typeof t === 'string' && t.trim());
    if (!text) return m;
    const { reasoning_content, reasoning, ...rest } = m;
    if (way === 'details') { changed = true; return { ...rest, reasoning_details: [{ type: 'reasoning.text', text, index: 0 }] }; }
    if (way === 'think') {
      if (rest.content != null && typeof rest.content !== 'string') return m;
      changed = true; return { ...rest, content: `<think>\n${text}\n</think>\n${rest.content || ''}` };
    }
    const said = typeof rest.content === 'string' ? (rest.content.trim() ? [{ type: 'text', text: rest.content }] : []) : Array.isArray(rest.content) ? rest.content : [];
    // podpis Z.ai neověřuje, ale blok bez něj OmniRoute zahodí
    changed = true; return { ...rest, content: [{ type: 'thinking', thinking: text, signature: 'czek-ai' }, ...said] };
  });
  return changed ? out : messages;
}

/** Odmítl model dotaz kvůli tomuhle poli? Pak si to zapamatovat (vrací true, jen když se příště pošle něco jiného). */
function noteRefusal(model, status, text) {
  if (![400, 422].includes(Number(status)) || !wayFor(model) || !/reasoning|thinking|signature|<think>/i.test(String(text || ''))) return false;
  refused.add(String(model)); return true;
}

module.exports = { carryReasoning, wayFor, noteRefusal, _reset: () => refused.clear() };
