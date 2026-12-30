'use strict';
// Oznámení služby místo odpovědi modelu. Některé brány zdarma pošlou hlášku o limitu nebo o dobití kreditu jako obyčejný text se stavem
// 200: „Sorry, to prevent abuse of free resources, accounts that have not been recharged can only try 10 times…“ (LLM7, 30. 12. 2026).
// Appka to brala jako hotovou práci. Text, který tak začíná, se proto chvíli podrží; je-li to opravdu oznámení, bere se jako
// vyčerpaný limit a odpoví další model. CZEK_NOTICE=0 vypne.
const ON = () => process.env.CZEK_NOTICE !== '0';
const MAX = 700; // delší text už je odpověď
const START = ['sorry', 'error', 'warning', 'notice', 'important', 'attention', 'dear ', 'your ', 'you have ', "you've ", 'you are ', 'you need ', 'you can ', 'free ', 'daily ', 'rate limit', 'usage ', 'api ', 'quota',
  'request', 'credit', 'insufficient', 'too many', 'the free', 'this free', 'this model', 'the model', 'model ', 'please ', 'to prevent', 'to continue', 'to keep', 'account', 'upgrade', 'limit', 'unauthorized', 'access denied',
  'payment', 'subscri', 'service', 'we ', 'anonymous', 'guest', 'invalid api', 'no credits', 'out of '];
const bare = (s) => String(s || '').replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase();
const SURE = [
  /\brecharg(?:e|ed|ing)\b|\btop[- ]?up\b/,
  /\binsufficient (?:account )?(?:balance|credits?|quota|funds)\b/,
  /\b(?:quota|credits?|free tier|allowance)\b.{0,40}\b(?:exceeded|exhausted|used up|depleted|ran out|run out)\b/,
  /\b(?:exceeded|reached|hit|used up|run out of|out of)\b.{0,50}\b(?:quota|credits?|(?:rate|daily|usage|request|message|free|monthly|hourly) limits?|free (?:tier|requests?|messages?|usage))\b/,
  /\b(?:rate|daily|usage|request|free) limit (?:exceeded|reached|hit)\b|\btoo many requests\b/,
  /\b(?:free (?:resources|quota|tier|trial|plan|users?|accounts?)|anonymous|unregistered|guest)\b.{0,160}(?:https?:\/\/|\bupgrade\b|\bsubscribe\b|\bsign (?:up|in)\b|\bapi key\b)/,
  /\bupgrade (?:to|your)\b.{0,60}(?:\bplan\b|\bpro\b|https?:\/\/)/,
  /\b(?:deprecated|legacy|discontinued|sunset)\b.{0,60}\b(?:api|endpoint|model|service)\b.{0,240}https?:\/\//,
  /\b(?:invalid|missing) api key\b/,
];
/** Služba chce peníze: než účet někdo dobije, nedá žádný svůj model (AIHubMix bez dobití: 10 dotazů a dost). */
const needsTopUp = (text) => /\brecharg(?:e|ed|ing)\b|\btop(?:ped)?[- ]?up\b|\binsufficient (?:account )?(?:balance|funds)\b/i.test(String(text || ''));
/** Uživatel se na limity nebo kredit sám ptá → tahle slova v odpovědi nic neznamenají. */
const asked = (user) => /recharg|top[- ]?up|quota|kv[oó]t|credit|kredit|limit|api key|kl[ií][cč]|subscri|p[řr]edplat|upgrade|dob[ií]t/i.test(String(user || ''));

/** Může z tohohle začátku ještě být oznámení? Dokud ano, text se drží. */
function maybe(text) {
  if (!ON()) return false; const s = bare(text);
  if (s.length > MAX) return false;
  return !s || START.some((w) => (s.length < w.length ? w.startsWith(s) : s.startsWith(w)));
}
/** Celá odpověď (bez volání nástrojů) je oznámení služby. */
function isNotice(text, user = '') {
  if (!ON() || !maybe(text) || asked(user)) return false;
  const s = bare(text).replace(/\s+/g, ' ');
  return s.length >= 20 && !/```/.test(s) && SURE.some((re) => re.test(s));
}
module.exports = { maybe, isNotice, needsTopUp, MAX };
