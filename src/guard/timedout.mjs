// Příkaz, kterému vypršel čas. OpenCode na Windows neumí ukončit find ani grep uprostřed čtení disku: zahodí celý výpis a model dostane jen
// „Unknown: ChildProcess.kill (…)“, po dvou minutách čekání (27× v chatech uživatele do 31. 12. 2026, 55 minut). Co příkaz stihl vypsat, ale
// v uloženém kroku zůstává → do dotazu pro model jde výpis, důvod a rada. Hledání po složkách navíc dostane limit 40 s místo 120: ze 159 skutečných jich přes 40 s běželo 18 a výsledek dalo jediné.
// CZEK_TIMED_OUT=0 vypne.
const LIGHT = /^(?:cd|ls|echo|printf|find|grep|egrep|fgrep|rg|du|tree|head|tail|sort|uniq|wc|cat|xargs|sed|awk|cut|tr|which|type|pwd|true|test|\[|basename|dirname|file|stat|command)$/;
const SCAN = /(?:^|[;&|(\n]\s*)(?:find\s(?![^;&|\n]*-maxdepth\s+[0-4]\b)|(?:grep|egrep)\s+(?:-\S+\s+)*-\w*[rR]|rg\s|du\s|ls\s+-\w*R|tree\b)/;
export const SCAN_MS = 40000, on = () => process.env.CZEK_TIMED_OUT !== '0';

/** Jen prohledává složky (nic nesestavuje, nespouští ani nestahuje). */
export function scans(command) {
  const c = String(command || ''); if (!SCAN.test(c)) return false;
  const bare = c.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, 'x').replace(/\d?>&?\s*[^\s;&|]+/g, ' '); if (/\$\(|`|\b(?:do|while|for|exec|delete)\b|-exec/.test(bare)) return false;
  return bare.split(/\|\||&&|[;|\n()]/).map((s) => s.trim()).filter(Boolean).every((s) => LIGHT.test(s.split(/\s+/)[0]));
}
/** Limit pro hledání; undefined = nechat být. Kdo chce výslovně víc než dvě minuty, dostane je. */
export const scanLimit = (args) => (on() && scans(args?.command) && !(Number(args.timeout) > 120000) && !(Number(args.timeout) < SCAN_MS) ? SCAN_MS : undefined);

const LOST = /^(?:Unknown: )?ChildProcess\.kill\b/, HEAD = 2000, TAIL = 6000;
export function lostText(part) {
  const st = part?.state; if (!on() || part?.tool !== 'bash' || st?.status !== 'error' || !LOST.test(String(st.error || ''))) return '';
  const said = String(st.metadata?.output || '').replace(/\s+$/, ''), s = Math.max(1, Math.round((Number(st.input?.timeout) || ((st.time?.end || 0) - (st.time?.start || 0))) / 1000)), scan = SCAN.test(String(st.input?.command || ''));
  const out = said.length > HEAD + TAIL ? `${said.slice(0, HEAD)}\n… ${said.length - HEAD - TAIL} characters omitted …\n${said.slice(-TAIL)}` : said;
  return `czek-ai: the time limit (${s} s) ran out and the command was stopped before it finished. ${out ? `What it printed until then:\n${out}` : 'It had printed nothing until then.'}\n\n${scan
    ? 'The folder is too big to search this way. Use the grep or glob tool (they skip node_modules, .git, target and dist), or name a narrower folder. An empty result here does not mean that nothing exists.'
    : 'If it was still working, run it again with a larger timeout; if it waits for input or runs a server or an app, start it in the background.'}`;
}
/** Dotaz pro model: ztracený výpis zpátky do kroku. Z téhož uloženého kroku vyjde vždy stejný text, začátek dotazu se nemění. */
export function restoreLost(messages) {
  let n = 0; for (const m of messages || []) for (const [i, p] of (m?.parts || []).entries()) { const t = lostText(p); if (t) { m.parts[i] = { ...p, state: { ...p.state, error: t } }; n++; } }
  return n;
}
