// Je zpráva uživatele úkol, který má v projektu něco změnit? Podle toho hlídač pozná, že agent nesmí skončit slibem, kusem práce
// nebo nepravdivým „hotovo“. Dřív znal jen udělej/vytvoř/napiš/přidej/oprav/uprav…: „Dokonči projekt podle README“, „doplň“,
// „změň“, „přepiš“, „vyřeš“, „zrychli“ ani „vylepši“ úkol nebyly a pojistky se nezapnuly (25. 12. 2026: 9 z 15 testů a tvrzení,
// že všechny prošly, bez kontroly). S diakritikou i bez ní, rozkaz i zdvořilá prosba; otázky „jak se dělá…?“ úkol nejsou.

const CS = 'ud[eě]lej|vytvo[rř]|(?:na|do|p[rř]e|roze)pi[sš]|naprogramuj|nak[oó]duj|po?stav|sestav|p[rř]idej|dopl[nň]|(?:o|u|p[rř]i)prav|(?:p[rř]e|do)d[eě]lej|dokon[cč]i|vygeneruj|nainstaluj|spus[tť]|rozje[dď]|zprovozni|nastav|(?:za|na|p[rř]i|pro)poj|spoj|slou[cč]|rozd[eě]l|sjedno[tť]'
  + '|(?:z|vy)m[eě][nň]|nahra[dď]|p[rř]ejmenuj|p[rř]esu[nň]|p[rř]eve[dď]|p[rř]elo[zž]|vypni|zapni|(?:vy|z)lep[sš](?:i|uj)|zrychli|zjednodu[sš]|zkra[tť]|optimalizuj|vyla[dď]|vy[rř]e[sš]|roz[sš]i[rř]|za[rř]i[dď]|zajisti|implementuj|refaktoruj|(?:z)?aktualizuj|zarovnej|zv[eě]t[sš]i|zmen[sš]i|p[rř]ebarvi|urob|sprav';
const RISK = 'odstra[nň]|odeber|(?:s|vy)ma[zž]|zru[sš]|vyho[dď]|nasa[dď]|publikuj|ode[sš]li|po[sš]li|vydej';
const EN = 'make|create|build|write|rewrite|add|fix|implement|generate|code|refactor|install|finish|complete|change|update|improve|rename|replace|convert|migrate|optimi[sz]e|speed up|extend|set ?up|configure|redesign|restyle|translate|simplify|clean ?up|integrate|connect|enable|disable|merge|split';
const EN_RISK = 'remove|delete|drop|deploy|publish|release|send|push';
const ORDER = new RegExp(`(?:^|[^\\p{L}])(?:(?:${CS}|${RISK})(?:te|me)?|${EN}|${EN_RISK})(?![\\p{L}])`, 'iu');
const RISKY = new RegExp(`(?:^|[^\\p{L}])(?:(?:${RISK})(?:te|me)?|${EN_RISK})(?![\\p{L}])`, 'iu');
// „můžeš přidat…“, „mohl bys to opravit?“, „šlo by změnit…“
const POLITE = /(?:^|[^\p{L}])(?:m[uů][zž]e(?:[sš]|te)|mohl[aiy]? by(?:s|ste)|[sš]lo by|nechce[sš])(?![\p{L}])[^.!?\n]{0,60}?[^\p{L}](?:ud[eě]lat|vytvo[rř]it|(?:na|do|p[rř]e)psat|p[rř]idat|doplnit|(?:o|u|p[rř]i)pravit|(?:p[rř]e|do)d[eě]lat|dokon[cč]it|(?:z|vy)m[eě]nit|nahradit|vylep[sš]it|zrychlit|zjednodu[sš]it|nastavit|nainstalovat|spustit|vy[rř]e[sš]it|roz[sš]i[rř]it|zprovoznit|p[rř]elo[zž]it|p[rř]ev[eé]st)(?![\p{L}])/iu;
// „chci web o kočkách“, „potřebuju eshop“; ne „chci vědět…“, „potřebuju poradit“
const WISH = /(?:^|[^\p{L}])(?:chci|chceme|cht[eě]l[ai]? bych|pot[rř]ebuj(?:u|i|eme))(?![\p{L}])(?!\s+(?:\S+\s+)?(?:v[eě]d[eě]t|zeptat|porad|rad[uy]|pomoc|pochopit|rozum[eě]t|vysv[eě]tl|nau[cč]it|zn[aá]t|zjistit|porovnat|n[aá]zor|odpov[eě]))/iu;
const HOWTO = /^\s*(?:(?:a|ale|hele|pros[ií]m|ahoj|hi|hey|ok)[\s,]+)*(?:co|jak[ýáéy]?|pro[cč]|kde|kdy|kdo|kolik|kter[ýáéy]|[cč][ií]m|what|how|why|where|when|who|which)(?![\p{L}])[^\n]*\?\s*$/iu;

// „Napiš jen slovo ahoj.“: stačí odpovědět, výzva „udělej to opravdu“ by stála další krok (živý běh 26. 12. 2026)
const JUST_SAY = /^\s*(?:napi[sš]|odpov[eě]z|[rř]ekni|write|reply|say|answer)(?:te)?\s+(?:mi\s+)?(?:jen(?:om)?|pouze|only|just)(?![\p{L}])[^\n]{0,60}$/iu;

/** Úkol, ne otázka. */
export const isAction = (text) => { const t = String(text || ''); return !HOWTO.test(t) && !(JUST_SAY.test(t) && !/\.[a-z]{1,5}(?![\p{L}])|soubor|file/iu.test(t)) && (ORDER.test(t) || POLITE.test(t) || WISH.test(t)); };
/** Úkol, u kterého je otázka „opravdu?“ na místě (mazání, nasazení, odeslání) → odpovědět smí jen uživatel. */
export const isRisky = (text) => RISKY.test(String(text || ''));
