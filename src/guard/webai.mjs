// czek-guard: nástroj web_ai – prompt odešle zdarma chatu na webu (Web AI: src/webai/control.js přes race proxy
// POST /czek/webai/ask) a vrátí CELOU odpověď jako text. Webový model je „mozek“ (plán, nápady, kontrola přístupu),
// agent „ruce“ (provedení). Výchozí stav je VYPNUTO: nástroj se registrován jen když CZEK_WEBAIL_URL nastaví
// czek-ai (uživatel službu zapne v Nastavení po přečtení varování). Brzda smyček: stejný prompt 2× → blok
// (odpověď se nezmění, sežere se limit služby), poznámka od 6. volání, stop od 12. za jednu zprávu uživatele.
// Tajemství v promptu kontroluje server před odesláním (src/webai/engine.js checkSecrets) – sem se duplicuje
// schválně ne, jeden zdroj pravdy.
import { createHash } from 'node:crypto';

const LIMITS = { same: 2, note: 6, stop: 12 };
const h = (s) => createHash('sha1').update(String(s)).digest('hex').slice(0, 12);

/** Brzda smyček pro web_ai (testovatelná bez OpenCode). */
export class WebAiBudget {
  constructor(limits = {}) { this.l = { ...LIMITS, ...limits }; this.s = new Map(); }
  st(id) { let x = this.s.get(id); if (!x) { x = { n: 0, hist: [], stopped: false }; this.s.set(id, x); if (this.s.size > 200) this.s.delete(this.s.keys().next().value); } return x; }
  userTurn(id) { const x = this.st(id); x.n = 0; x.hist = []; x.stopped = false; }
  /** před voláním: { block } nebo {} */
  before(id, key) {
    const x = this.st(id);
    if (x.stopped || x.n >= this.l.stop) { x.stopped = true; return { block: `Blocked by czek-guard: ${x.n} web_ai calls since the user's last message. Stop asking the web chat, work with the answers you already have.` }; }
    if (x.hist.filter((k) => k === key).length >= this.l.same - 1) return { block: 'Blocked by czek-guard: this exact web_ai prompt was already sent. The answer does not change on a resend – it only burns the service daily limit. Answer from the result you already have, or rephrase the prompt (different question, more context).' };
    return {};
  }
  /** po volání: poznámku k výsledku (nebo '') */
  after(id, key) {
    const x = this.st(id); x.n++; x.hist.push(key);
    if (x.n === this.l.note) return `czek-guard: ${x.n} web_ai calls since the user's last message. Summarise what you have; at ${this.l.stop} calls web_ai stops until the user replies.`;
    return '';
  }
}

/** @param {{ webaiUrl?: () => string|undefined, budget?: WebAiBudget }} o */
export function webaiTool(plug, ctx, o = {}) {
  const z = plug.tool.schema;
  const budget = o.budget || new WebAiBudget();
  const webai = plug.tool({
    description: [
      'Hand a prompt to a free web AI chat (z.ai, DeepSeek, Kimi…) in czek-ai\'s browser and get its COMPLETE answer back as text. The web model is the brain (plan, ideas); you are the hands (you implement it). Use for hard tasks, design proposals, brainstorming, plan review. It is OFF unless the user enabled a service in czek-ai settings.',
      'It counts against the service\'s daily limit – do not spam; the same prompt twice is blocked. Never put API keys or secrets in the prompt (blocked before sending). Pass the context excerpts the web model needs – it cannot read your files.',
      'Example: {"prompt":"Review this migration plan and list risks: …","context":["…plan…"]}.',
    ].join('\n'),
    args: {
      prompt: z.string().describe('The exact text to send to the web chat: the task, the plan to review, the brainstorming request. Never include API keys/secrets.'),
      service: z.string().optional().describe('Which free web chat to use (e.g. z.ai, deepseek, kimi). Default: the first service the user enabled.'),
      context: z.array(z.string()).optional().describe('Short excerpts/file contents the web model needs to answer (the web chat cannot read your files).'),
    },
    async execute(args, toolCtx) {
      const url = (o.webaiUrl || (() => process.env.CZEK_WEBAIL_URL))();
      if (!url) return 'Web AI is not available (this OpenCode is not running inside czek-ai, or the feature is OFF). Reason on your own instead.';
      const prompt = String(args.prompt || '');
      if (!prompt.trim()) return 'web_ai: missing prompt (empty prompt is not sent).';
      const sid = toolCtx?.sessionID || 'x';
      const key = h((args.service || '') + '\u0000' + prompt + '\u0000' + JSON.stringify(args.context || []));
      const pre = budget.before(sid, key);
      if (pre.block) return pre.block;
      let text;
      try {
        const r = await fetch(`${url}/ask`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt, service: args.service, context: args.context, dir: toolCtx?.directory || ctx?.directory || process.cwd() }),
          signal: AbortSignal.timeout(150000),
        });
        const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
        if (j.error) text = `web_ai failed: ${j.error}`;
        else if (j.ok) {
          text = `Web AI answer (${j.service || args.service || 'web chat'}):\n\n${String(j.text || '').trim()}`;
          // Fáze 6 (kolo 17): engine zkrátil prompt pod limit délky služby – agent musí vědět, že odpověď
          // je na zkrácenou verzi (head+tail s poznámkou uprostřed).
          if (j.truncated) text += `\n(czek-ai shortened the prompt from ${j.truncated.from} to ${j.truncated.to} characters to fit the service length limit – the answer is to the shortened prompt.)`;
        }
        else text = `web_ai (${j.status}): ${j.text}`;
      } catch (e) {
        text = `web_ai failed: ${e.message}`;
        if (/timed out|aborted/i.test(e.message)) text += '\nThe web chat may be slow or hung. Do not resend the same prompt; use the answer you have or rephrase.';
      }
      const note = budget.after(sid, key);
      return note ? `${text}\n${note}` : text;
    },
  });
  return { tool: webai, budget };
}