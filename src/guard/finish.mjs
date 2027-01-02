// Model, který má hotovo a neumí skončit. Úkol v OpenCode končí zprávou bez nástroje; slabší model to neví a hledá, čím konec
// ohlásit. 31. 12. 2026: Nemotron 3.5 Lightning měl v kroku 28 všech 15 testů a dalších 22 kroků pouštěl `echo "Task complete"`,
// volal neexistující nástroj `finish` a znovu tytéž testy (`npm test | tail -5`, `| grep pass`), na které hlídač smyček nemá nárok,
// protože příkaz je pokaždé trochu jiný. Ve 161 dřívějších bězích takhle zbytečně končilo 11.
// Dvakrát poznámka, potřetí stop a jedna výzva bez nástrojů (index.mjs), takže model musí odpovědět textem. CZEK_FINISH=0 vypne.
import { testRun } from './testrun.mjs';

export const FINISH_PREFIX = 'czek-ai: the work is finished, only your final message is missing.';
/** Názvy, kterými modely z jiných harnessů hlásí konec. */
const FINISH_TOOL = /^(?:finish(?:ed)?|done|complete(?:d|_task)?|task_(?:complete|done)|attempt_completion|submit(?:_answer)?|final(?:_answer|ize)?|answer|respond|reply|end(?:_task|_turn)?|stop|exit|message|say)$/i;
// jen výpis textu: žádná proměnná, dosazení, přesměrování ani roura (to už něco dělá)
const QUOTED = String.raw`(?:"[^"$\x60]*"|'[^']*'|[^\s|&;<>$\x60"']+)`;
const ECHO = new RegExp(String.raw`^\s*(?:cd\s+${QUOTED}\s*(?:&&|;)\s*)?(?:(?:echo|printf)(?:\s+${QUOTED})+\s*(?:&&|;|\n|$)\s*)+$`);
const LOOK = /^\s*(?:cd\s+(?:"[^"]*"|\S+)\s*(?:&&|;)\s*)?(?:cat|head|tail|less|ls|dir|pwd|grep|rg|find|sed\s+-n|wc|awk|stat|file|which|git\s+(?:status|diff|log|show|branch))\b/;
const READS = /^(?:read|read_many|grep|glob|skill|look|webfetch|websearch|web_search|research|css_find|css_inspect|question|todowrite|invalid)$/;

export const echoOnly = (command) => ECHO.test(String(command || '')) && !/\bprintf\b[^;&]*%/.test(command); // printf s formátem není ohlášení konce
export const finishTool = (name) => FINISH_TOOL.test(String(name || ''));

const already = (key, n) => `\`${key}\` already passed${n ? ` (${n} tests)` : ''} and no file changed since. Do not run it again. If everything the user asked for is done, answer them in plain text with no tool call, that ends the task.`;
const END = 'To end the task, answer the user in plain text with no tool call.';

export class Finish {
  constructor() { this.s = new Map(); }
  of(id) {
    let s = this.s.get(id);
    if (!s) { this.s.set(id, s = { passed: new Map(), idle: 0, told: false }); if (this.s.size > 300) this.s.delete(this.s.keys().next().value); }
    return s;
  }
  /** Prošlé testy, které příkaz pouští znovu (výpis do souboru je práce, ne ohlašování). */
  known(s, command) { const c = String(command || '').replace(/\s+/g, ' '); return />\s*\S/.test(c.replace(/2>&1|2>\s*\/dev\/null/g, '')) ? '' : [...s.passed.keys()].find((k) => c.includes(k)) || ''; }
  /** Zpráva uživatele i naše vlastní výzva: počítá se znovu. Prošlé testy platí dál, dokud se nezmění soubor. */
  turn(id, own) { const s = this.of(id); s.idle = 0; if (!own) s.told = false; }

  /** Po volání: poznámka pro model, nebo ''. */
  after(id, tool, args, output, exit) {
    const s = this.of(id), command = tool === 'bash' ? String(args?.command || '') : '';
    if (tool === 'invalid') { if (!finishTool(args?.tool)) return ''; s.idle++; return `There is no \`${args.tool}\` tool and none is needed. ${END}`; }
    if (tool === 'bash') {
      if (echoOnly(command)) { s.idle++; return `This text went only to the shell, the user does not see it. ${END}`; }
      const t = testRun(command, output, exit);
      if (t?.state === 'ok') {
        const key = t.what.replace(/\s+/g, ' '), n = s.passed.get(key);
        if (n == null) { s.passed.set(key, t.n); return ''; }
        s.idle++; return already(key, n);
      }
      if (t?.state === 'fail') { s.passed.clear(); s.idle = 0; return ''; }
      // tytéž testy s výpisem uříznutým tak, že výsledek není vidět (`npm test | grep pass`)
      if (t === null) { const key = this.known(s, command); if (key) { s.idle++; return already(key, s.passed.get(key)); } return ''; }
      if (!LOOK.test(command)) s.idle = 0; // něco opravdu dělá
      return '';
    }
    if (!READS.test(tool)) { s.passed.clear(); s.idle = 0; } // úprava, prohlížeč, podagent
    return '';
  }

  /** Před voláním: má se místo něj skončit? Vrací text výzvy (bez nástrojů), nebo null. */
  before(id, tool, args) {
    const s = this.s.get(id); if (!s || s.idle < 2) return null;
    const again = tool === 'bash' ? echoOnly(args?.command) || !!this.known(s, args?.command) : tool === 'invalid' && finishTool(args?.tool);
    if (!again || s.told) return null;
    s.told = true; const t = [...s.passed].map(([k, n]) => `\`${k}\` passed${n ? ` (${n} tests)` : ''}`).join(', ');
    return `${FINISH_PREFIX} ${t ? `${t} and no file changed since. ` : ''}Write it now for the user, in their language: what is done, how it was checked, and plainly what is not done or not checked. Tools are switched off for this message.`;
  }
}
