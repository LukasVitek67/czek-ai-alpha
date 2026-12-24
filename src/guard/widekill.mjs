// Ukončení programu podle jména, které sdílí víc programů: `taskkill /F /IM chrome.exe` zavře uživateli celý prohlížeč,
// `/IM node.exe` i OmniRoute a dev servery jiných projektů, `/IM electron.exe` czek-ai z vývojové verze i cizí appky.
// Chat uživatele 27. 11. 2026 (Chrome) a 24. 12. 2026 zkušební běh (Electron). Příkaz se neprovede a model dostane, jak
// ukončit jen to svoje. Když si uživatel o ukončení toho programu řekl, projde. CZEK_WIDEKILL=0 vypne.
const SHARED = /^(?:\*|node|electron|bun|deno|python[\d.]*w?|javaw?|dotnet|chrome|chromium|msedge|msedgewebview2|firefox|brave|opera|vivaldi|code|cursor|opencode|czek-ai[\w.-]*|claude|explorer|powershell|pwsh|cmd|bash|sh|git-bash|conhost|windowsterminal|wt)$/i;
const NAME = String.raw`["']?([\w.*-]+(?:\s*,\s*[\w.*-]+)*)["']?`;
const FORMS = [
  new RegExp(String.raw`\btaskkill(?:\.exe)?\b(?=[^\n;&|]*\/im\s+${NAME})([^\n;&|]*)`, 'gi'),
  new RegExp(String.raw`\b(?:stop-process|spps|kill)\b[^\n;&|]*?-(?:process)?name\s+${NAME}()`, 'gi'),
  new RegExp(String.raw`\b(?:get-process|gps)\s+(?:-(?:process)?name\s+)?${NAME}[^\n;|]*\|\s*(?:stop-process|spps|kill)\b()`, 'gi'),
  new RegExp(String.raw`\b(?:pkill|killall)\s+(?:-(?!f\b|-full\b)\S+\s+)*${NAME}()(?=\s*(?:$|[\n;&|>)]|\d>))`, 'gi'),
  /\bwmic\b[^\n;&|]*\bname\s*=\s*\\?["']+([\w.*-]+)\\?["']+([^\n;&|]*)\b(?:delete|terminate)\b/gi,
];
const ANY = /taskkill|stop-process|spps|pkill|killall|wmic|\bkill\b/i;
// text, který se nespustí: tělo heredocu a příkazy, které ho jen vypíšou nebo uloží
const parts = (c) => c.replace(/<<-?\s*(["']?)(\w+)\1[^\n]*\n[\s\S]*?(?:\n\s*\2(?=\s|$)|$)/g, '\n').split(/\n|;|&+/).filter((p) => p.length < 2000 && ANY.test(p) && !/^\s*(?:echo|printf|git|grep|rg)\b/.test(p));
const base = (n) => n.trim().replace(/\.exe$/i, '');

/** Jméno programu, který by příkaz ukončil všude na počítači, nebo ''. said = poslední zpráva uživatele. */
export function wideKill(command, said = '') {
  if (process.env.CZEK_WIDEKILL === '0') return '';
  const text = String(command || ''); if (!ANY.test(text)) return '';
  const c = text.replace(/(^|\s)\/\/(?=[a-z]{1,3}\b)/gi, '$1/').replace(/\bMSYS_NO_PATHCONV=1\s+/g, '');
  for (const part of parts(c)) for (const re of FORMS) for (const m of part.matchAll(re)) {
    if (/\/fi\s+["']?(?:pid|windowtitle|imagename\s+eq\s+(?!\*))/i.test(m[0])) continue; // zúžené na konkrétní okno nebo proces
    const hit = m[1].split(',').map(base).find((n) => SHARED.test(n));
    if (hit && !asked(hit, said)) return hit;
  }
  return '';
}
const asked = (name, said) => {
  const t = String(said || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const n = name.toLowerCase(), alias = { msedge: 'edge', code: 'vs ?code|vscode' }[n] || n.replace(/[^a-z0-9]+/g, '.?');
  return new RegExp(`\\b(?:${alias})`).test(t) && /\b(?:zabi|ukonc|zavr|zavir|vypn|sestrel|kill|terminat|stop|clos|quit|end\b)/.test(t);
};
export const wideKillNote = (name) => `czek-guard: not run. It would end every ${name} on the computer, including the programs the user has open${/^(?:node|electron|opencode|czek-ai|bun)/i.test(name) ? ' and czek-ai itself' : ''}. End only what you started: a window opened with the browser tool by browser action="close", a program by its PID (taskkill //PID <pid> //T //F), a server by its port (netstat -ano | grep ":3000 " shows the PID). Apps you started with bash in this chat are ended by themselves before a build.`;
