// czek-guard: nástroj brainstorm – slabý agent zadá těžkou úvahu (architektura, plán, volba řešení) silnému modelu a dostane
// zpátky jen stručný výsledek, takže ho brainstorming nestojí tokeny kontextu a odpověď je od mnohem schopnějšího modelu.
//  via "api": nejsilnější dostupný model přes czek-ai (OmniRoute) – automaticky, bez člověka;
//  via "web": webový chat (DeepSeek, GLM…) s člověkem ve smyčce – czek-ai dá zadání do schránky a otevře chat, uživatel ho
//             vloží, odpověď zkopíruje a potvrdí kartou v okně; nástroj mezitím čeká (po 25 s dotazech na proxy czek-ai).
// Odpověď se uloží do projektu (.czek/brainstorm/*.md) a dlouhá se zkrátí – proxy (src/race.js) to dělá, tohle je tenký klient.
import { setTimeout as sleep } from 'node:timers/promises';

const SITES = ['deepseek', 'glm', 'kimi', 'qwen', 'gemini', 'chatgpt', 'mistral'];
const WEB_LIMIT_MS = 16 * 60000;

async function call(url, init, timeoutMs) {
  const r = await fetch(url, { ...init, headers: { 'content-type': 'application/json' }, signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(init.signal ? [init.signal] : [])]) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}

const FOOT = '\n\nThis is advice from a stronger model: follow it unless the code in front of you contradicts it, and check each step as you implement it.';

/**
 * Nástroj brainstorm pro OpenCode (plug = @opencode-ai/plugin).
 * @param {{brainstormUrl: () => string|undefined}} o  základ adres proxy (…/czek/brainstorm)
 */
export function brainstormTool(plug, ctx, o) {
  const z = plug.tool.schema;
  return plug.tool({
    description: [
      'Hand a hard THINKING task to a much stronger model and get back a short, usable answer, so you do not spend your own context and tokens on it.',
      'Use it ONCE per real decision: choosing an architecture or data model, planning a multi-file change, picking between approaches, finding why a design will not work.',
      'Do NOT use it for routine edits, for reading code, or for questions you can answer in a minute.',
      'Write `question` as a self-contained brief of at most ~300 words: the goal, the constraints, what already exists (names, not whole files), what exactly must be decided. Do not paste large files.',
      'via "api" (default) asks the strongest available model automatically. via "web" opens a web chat (DeepSeek, GLM…) and waits for the USER to paste the question and copy the answer back: use it only when the user asked for it or said they have a better model in a web chat.',
      'The answer is saved in the project (.czek/brainstorm/) and returned; treat it as a plan from a senior colleague.',
    ].join('\n'),
    args: {
      question: z.string().describe('Self-contained brief: goal, constraints, what exists, what to decide. At most ~300 words.'),
      via: z.enum(['api', 'web']).optional().describe('"api" (default): strongest available model, automatic. "web": web chat with the user pasting and copying (only when the user wants it).'),
      site: z.enum(SITES).optional().describe('For via "web": which web chat to open (default deepseek).'),
    },
    async execute(args, toolCtx) {
      const base = (o.brainstormUrl || (() => process.env.CZEK_BRAINSTORM_URL))();
      if (!base) return 'brainstorm is not available in this app (no czek-ai proxy). Decide on your own, keeping the plan small.';
      const question = String(args.question || '').trim();
      if (question.length < 10) return 'Give a real question: the goal, the constraints and what must be decided.';
      const dir = toolCtx?.directory || ctx?.directory || process.cwd();
      const signal = toolCtx?.abort;
      const via = args.via === 'web' ? 'web' : 'api';
      try {
        if (via === 'api') {
          const r = await call(base + '/api', { method: 'POST', body: JSON.stringify({ question, dir }), signal }, 5 * 60000);
          return `Answer from ${r.who} (saved as ${r.file || 'not saved'}):\n\n${r.text}${FOOT}`;
        }
        const s = await call(base + '/web', { method: 'POST', body: JSON.stringify({ question, dir, site: args.site || 'deepseek' }), signal }, 15000);
        const t0 = Date.now();
        let status = 'waiting';
        for (;;) {
          if (signal?.aborted) { await call(`${base}/web/${s.id}/cancel`, { method: 'POST', body: '{}' }, 5000).catch(() => {}); return 'Brainstorm cancelled.'; }
          if (Date.now() - t0 > WEB_LIMIT_MS) { await call(`${base}/web/${s.id}/cancel`, { method: 'POST', body: '{}' }, 5000).catch(() => {}); status = 'expired'; break; }
          let r;
          try { r = await call(`${base}/web/${s.id}?wait=25`, { method: 'GET', signal }, 40000); } catch (e) { if (signal?.aborted) continue; await sleep(2000); continue; }
          if (r.status === 'done') return `Answer from ${r.who} web chat (saved as ${r.file || 'not saved'}):\n\n${r.text}${FOOT}`;
          if (r.status !== 'waiting') { status = r.status; break; }
        }
        return status === 'cancelled'
          ? `The user cancelled the web brainstorm with ${s.siteName}. Do not ask again; decide yourself or ask the user how to proceed.`
          : `The web brainstorm with ${s.siteName} got no answer (${status}). Do not retry by yourself; decide yourself or ask the user.`;
      } catch (e) {
        return via === 'web'
          ? `Brainstorm via web failed: ${e.message}. Decide yourself or ask the user.`
          : `Brainstorm via api failed: ${e.message}. Decide yourself; if the decision is important, ask the user whether to use via "web" (a web chat where they paste the question).`;
      }
    },
  });
}
