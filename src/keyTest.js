'use strict';
// Výsledek zkoušky klíče lidskou řečí. Dřív Nastavení uložilo i špatný klíč, dalo k němu zelenou tečku a nic neřeklo;
// průvodce ukázal text chyby služby a u platného klíče s vyčerpaným limitem radil zkopírovat ho znovu.
const { classify } = require('./llm');

/** Zkouška { ok, error } → ok | bad (klíč neplatí) | refused | limit | paid | down | nomodel | other. */
function keyKind(r) {
  if (r.ok) return 'ok';
  const err = String(r.error || ''), status = Number(/\bHTTP (\d{3})\b/.exec(err)?.[1]) || 0;
  if (r.none) return 'nomodel';
  if (status === 401 || /(invalid|incorrect|expired|not valid|wrong|no such)[^.]{0,30}(api[ _-]?key|token|credential)|(api[ _-]?key|token)[^.]{0,30}(invalid|not valid|expired|incorrect|not found|revoked)|unauthori[sz]ed/i.test(err)) return 'bad';
  if (status === 429) return 'limit';
  if (status === 402) return 'paid';
  if (status >= 500 || /vypršel čas|timed? ?out|fetch failed|enotfound|econn|socket|network|server neodpovídá/i.test(err)) return 'down';
  if (status === 403) return /authori[sz]ation failed|authentication|forbidden: invalid|bad credentials/i.test(err) ? 'bad' : /token quota is not enough|remain(?:ing)?\s+quota|insufficient.{0,24}(?:balance|funds|credit)|out of credits?/i.test(err) ? 'paid' : 'refused'; // NVIDIA: „Authorization failed“, NewAPI: zůstatek
  const k = classify(status, err);
  return k === 'rate' ? 'limit' : k === 'quota' ? 'paid' : k === 'auth' ? 'bad' : 'other';
}

/** { kind, good, text }: good = klíč platí, i když teď třeba neodpoví. */
function keyVerdict(r, t) {
  const kind = keyKind(r);
  return { kind, good: kind === 'ok' || kind === 'limit', text: t('keytest.' + kind, { model: r.model || '', s: ((r.ms || 0) / 1000).toFixed(1), err: String(r.error || '').replace(/\s+/g, ' ').slice(0, 160) }) };
}
module.exports = { keyKind, keyVerdict };
