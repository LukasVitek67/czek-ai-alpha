'use strict';
// Dotaz na server OpenCode, který se nikdy nezruší: po vypršení času se na něj jen přestane čekat a doběhne na pozadí.
// OpenCode si stav složky (modely, agenti, příkazy, MCP, dovednosti…) i globální nastavení připraví při prvním dotazu a výsledek
// si pamatuje. Když ten dotaz někdo zruší, zapamatuje si „přerušeno“ a na všechno z té části pak napořád vrací 499:
// zrušený /config/providers po 30 ms = složka bez modelů, /agent = bez agentů i příkazů, /mcp = bez nástrojů (změřeno
// 25. 12. 2026, test/oc-cancel.js). AbortSignal.timeout() proto na server OpenCode nepatří.
const EMPTY = new Set([204, 205, 304]);

/** @returns {Promise<Response>} odpověď s už načteným tělem; po `ms` chyba TimeoutError */
function ocGet(url, ms = 15000, init = {}) {
  const run = fetch(url, init).then(async (r) => { const body = await r.arrayBuffer(); return new Response(EMPTY.has(r.status) ? null : body, { status: r.status, headers: r.headers }); });
  run.catch(() => {}); // i po vypršení, ať chyba není neošetřená
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('OpenCode neodpověděl včas'), { name: 'TimeoutError' })), ms); });
  return Promise.race([run, late]).finally(() => clearTimeout(timer));
}
module.exports = { ocGet };
