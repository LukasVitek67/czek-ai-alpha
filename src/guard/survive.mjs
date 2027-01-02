// Chyba v pojistce nesmí vypnout nástroje. 2. 1. 2027 stačila jedna proměnná použitá dřív, než vznikla („Cannot access 'x' before initialization“),
// a agentovi nefungovalo čtení, zápis ani příkazy: OpenCode bere výjimku z háčku jako zákaz nástroje. Pojistky zakazují přes obyčejný Error; chyba
// programu (TypeError, ReferenceError, RangeError, SyntaxError) se proto jen zapíše do záznamu a práce jde dál bez téhle pojistky.
// Testy pouštěné přes tools/funkce/spust.mjs mají CZEK_GUARD_STRICT=1, tam chyba nástroj shodí, aby se neschovala.
const bug = (e) => ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError'].includes(e?.name);
/** Háčky obalené tak, že chyba v nich nezastaví OpenCode. Stejná chyba se zapíše jednou. */
export function survive(hooks, log = () => {}) {
  const told = new Set();
  for (const [name, f] of Object.entries(hooks)) if (typeof f === 'function') hooks[name] = async (...a) => {
    try { return await f(...a); } catch (e) {
      if (!bug(e) || process.env.CZEK_GUARD_STRICT === '1') throw e; const k = name + '|' + e.message, at = String(e.stack || '').split('\n').find((l) => /guard[\\/]/.test(l))?.trim() || '';
      if (!told.has(k)) { told.add(k); if (told.size > 200) told.clear(); log('guard-bug', `chyba v pojistce (${name}): ${e.message} ${at}; práce jde dál bez ní`, { hook: name, error: e.message, at, tool: a[0]?.tool, session: a[0]?.sessionID }); }
    }
  };
  return hooks;
}
