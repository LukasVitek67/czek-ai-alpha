'use strict';
// Dotaz na server OpenCode, který se nikdy nezruší: po vypršení času se na něj jen přestane čekat a doběhne na pozadí.
// OpenCode si stav složky (modely, agenti, příkazy, MCP, dovednosti…) i globální nastavení připraví při prvním dotazu a výsledek
// si pamatuje. Když ten dotaz někdo zruší, zapamatuje si „přerušeno“ a na všechno z té části pak napořád vrací 499:
// zrušený /config/providers po 30 ms = složka bez modelů, /agent = bez agentů i příkazů, /mcp = bez nástrojů (změřeno
// 25. 12. 2026, test/oc-cancel.js). AbortSignal.timeout() proto na server OpenCode nepatří.
const EMPTY = new Set([204, 205, 304]);

// Složky, které se od startu serveru opravdu otevřely (dotaz na složku ji v OpenCode otevře: pluginy, MCP servery, modely).
// Jen v nich může pracovat agent. OpencodeServer.busy() se dřív ptal všech projektů z historie a tím je všechny otevřel.
const opened = new Set();
/** @param {string|URL} url @param {(name: string) => string|null|undefined} [header] */
function note(url, header) {
  try {
    const dir = new URL(url).searchParams.get('directory') || (header && header('x-opencode-directory')) || '';
    if (dir) opened.add(dir.includes('%') ? decodeURIComponent(dir) : dir);
  } catch { /* cizí adresa */ }
}

/** @returns {Promise<Response>} odpověď s už načteným tělem; po `ms` chyba TimeoutError */
function ocGet(url, ms = 15000, init = {}) {
  note(url);
  const run = fetch(url, init).then(async (r) => { const body = await r.arrayBuffer(); return new Response(EMPTY.has(r.status) ? null : body, { status: r.status, headers: r.headers }); });
  run.catch(() => {}); // i po vypršení, ať chyba není neošetřená
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('OpenCode neodpověděl včas'), { name: 'TimeoutError' })), ms); });
  return Promise.race([run, late]).finally(() => clearTimeout(timer));
}
module.exports = { ocGet, note, opened };
