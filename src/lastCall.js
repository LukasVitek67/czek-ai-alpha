'use strict';
// Poslední volání modelu pro stavový řádek pod polem promptu (activeInfo v main.js → initActive v ocPreload.js).
// OmniRoute u části selhání neuloží žádný text chyby (10. 12. 2026: 548 z 1019 posledních odpovědí 429) a řádek
// pak ukázal holé „chyba:“. Selhání proto vždy dostane důvod aspoň ze stavového kódu.
function withReason(last, t) {
  if (!last || last.ok || String(last.error || '').trim()) return last;
  const key = last.status === 429 ? 'oc.errLimit' : 'oc.errSilent';
  return { ...last, error: t(key, { m: last.model || 'model', s: last.status ? ` (HTTP ${last.status})` : '' }) };
}

module.exports = { withReason };
