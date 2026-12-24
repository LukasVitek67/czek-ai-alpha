// Dvě věci, které se dají poznat z textu a kvůli kterým uživatel psal totéž dokola (jeho chaty 24. 11.–23. 12. 2026):
//
// 1) Model dostal úkol, nic neudělal a skončil otázkou, jestli může začít („Máš k tomu poznámku, nebo jedu?“,
//    „Souhlasíš s tímto pořadím?“, „Want me to try…?“). Uživatel pak musel psát „tak ale pracuj!!!“. → asksToStart()
// 2) Uživatel hlásí, že oprava nezabrala („záložky stále nejdou přesouvat“ 3×, „still doesnt look like…“), a model
//    zase něco změní a ohlásí hotovo, aniž appku spustil. → repeatedComplaint()
//
// Jen čisté funkce nad textem; co se s výsledkem udělá, rozhoduje index.mjs.

const tail = (text, n) => String(text || '').trim().slice(-n);
const L = '(?<![\\p{L}\\p{N}])'; // začátek slova i s diakritikou (\b ji nezná)
const E = '(?![\\p{L}\\p{N}])';
const FILL_CS = '(?:(?:to|s t[ií]m|te[dď]|teda|tedy|rovnou|hned|na tom|v tom)\\s+)*';
const DO_CS = '(?:za[cč][ií]t|pokra[cč]ovat|implementovat|prov[eé]st|pustit se|d[aá]t se do)';
const DID_CS = '(?:za[cč]al|pokra[cč]oval|implementoval|provedl|pustil se|zkusil|ud[eě]lal|p[rř]idal|opravil|upravil)[ao]?';
const DO_EN = '(?:go ahead|proceed|start|begin|continue|implement|apply|attempt|try|make|build|do (?:it|this|that))';
const START = new RegExp([
  `nebo (?:m[uů][zž]u )?jedu${E}`,
  `${L}m[aá]m ${FILL_CS}${DO_CS}${E}`,
  `${L}(?:m[uů][zž]u|mohu) ${FILL_CS}${DO_CS}${E}`,
  `${L}souhlas[ií][sš]${E}`,
  `${L}(?:chce[sš]|m[aá]m|p[rř]eje[sš] si),? (?:abych|a[tť]) ${FILL_CS}${DID_CS}${E}`,
  `${L}potvr[dď](?:te|[ií][sš])?${E}`,
  `${L}(?:shall|should|can|may) i (?:now |then )?${DO_EN}${E}`,
  `(?:want|like) me to (?:now |then )?${DO_EN}${E}`,
  `ready to (?:proceed|start|begin)`,
  `(?:ok|okay|good) to (?:proceed|start|go)`,
  `does (?:this|that|the)(?: \\w+)? (?:sound|look) (?:good|right|ok|okay)`,
  `sounds? good\\s*\\?`,
  `${L}(?:shall i )?proceed\\s*\\?`,
].join('|'), 'iu');
// O tomhle má rozhodnout uživatel: mazání, zveřejnění, peníze, účty, zásah do počítače.
const USERS_CALL = /sma[zž]|vyma[zž]|odstran[ií]t? (?:soubor|slo[zž]k|data|datab)|delet|\bdrop\b|wipe|overwrit|p[rř]ep(?:sat|í[sš]u) (?:tv|existuj)|force.?push|publish|zve[rř]ejn|deploy|nasad[ií]|nahr[aá]t na|upload|zaplat|plac|koup|\bpay|purchas|subscri|p[rř]edplat|billing|hesl|password|api.?kl[ií][cč]|api key|admin|reinstal|p[rř]einstal|restartovat (?:po[cč][ií]ta[cč]|pc)|reboot|revert|vr[aá]tit zp[eě]t|odesl|poslat e-?mail|send (?:the |an )?e-?mail/iu;

/** Končí odpověď otázkou, jestli smí začít s prací, kterou už uživatel zadal? */
export function asksToStart(text) {
  const end = tail(text, 420);
  if (!/\?[\s)\]*_`"'“”]*$/.test(end)) return false;
  // poslední dvě věty: „… Potvrď pořadí. Můžu začít?“
  const last = end.split(/(?<=[.!?])\s+|\n+/).filter((s) => /\p{L}/u.test(s)).slice(-2).join(' ');
  return START.test(last) && !USERS_CALL.test(last);
}

export const START_TEXT = 'You ended with a question about starting, but the user has already asked for this work, so you have their go-ahead. Do it now with your tools: pick the sensible option yourself (never one the user has already rejected), say in one line which one you picked, and keep going until the result exists and is checked. Stop to ask only when the answer changes something the user alone can decide, such as money, an account, publishing, or deleting their data.';

// „stále / pořád / zase / still / again“ + co nefunguje, nebo vztek nad tím, že se nic nezměnilo
const STILL = new RegExp(`${L}(?:st[aá]le|po[rř][aá]d|furt|zase|op[eě]t|znovu|ani te[dď]|still|yet again|again)${E}`, 'iu');
const BAD = new RegExp([
  `${L}(?:nejde|nejdou|nefunguj[eí]|nefunguj[ií]|nen[ií]|nejsou|nic|nevid[ií]m|chyb[ií]|chyba|spatn|[sš]patn|sek[aá]|pad[aá]|bl?ik|rozbit|nesed[ií]|nereaguje|neotev[rř]|neukazuj|nespust|nezm[eě]n|nevypad[aá])`,
  `${L}(?:not|isn'?t|doesn'?t|don'?t|can'?t|cannot|won'?t|wont|broken|wrong|same|missing|nothing|error|fails?|bad|shit|unusable|crash)`,
].join('|'), 'iu');
const FED_UP = new RegExp(`${L}(?:wtf|what the (?:hell|fuck)|(?:do|don'?t) you (?:even )?understand|nech[aá]pe[sš]|doprdele|do prdele|do h[aá]je|not fixed|nic se nezm[eě]nilo|nothing (?:has )?changed|neopravil(?:o|a|i)?|v[uů]bec ne(?:vypad|fung|opravil|jde))`, 'iu');

/** Píše uživatel, že to, co hlásil nebo chtěl, pořád není v pořádku? */
export function repeatedComplaint(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 1500) return false;
  return FED_UP.test(t) || (STILL.test(t) && BAD.test(t));
}

const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
/**
 * Poznámka pro model k takové zprávě. claim = konec jeho předchozí odpovědi, earlier = dřívější zprávy uživatele o tomtéž.
 */
export function complaintNote({ claim = '', earlier = [], look = false, browser = false, app = '' } = {}) {
  const see = app ? `\`browser\` open app="${app}", then do there what they did, with real clicks, dragging and typing; a preview in a normal browser or synthetic events can pass although the app is broken` : [look && '`look` for a desktop window', browser && '`browser` for a page'].filter(Boolean).join(', ') || 'run it and read its output';
  const said = earlier.slice(-3).map((x) => `- "${clip(x, 220)}"`).join('\n');
  return [
    'czek-ai: the user says that the previous attempt did not fix this, so your picture of the cause is wrong somewhere.',
    claim ? `Your previous reply ended with: "${clip(claim, 300)}"` : '',
    said ? `They already wrote before:\n${said}` : '',
    `Before you edit anything, start the current build and look at exactly what they describe (${see}). Then find why the last change had no visible effect. Usual reasons: they run an older build or another copy of the file, the change went into code that is not used, it is overridden elsewhere, or the runtime (webview, window drag regions, cache) blocks it.`,
    'If the same kind of change has already failed, take a different approach. When it is fixed, repeat that same check and tell the user what you saw and which file to open (full path). If you could not check it, say so instead of calling it done.',
  ].filter(Boolean).join('\n');
}
