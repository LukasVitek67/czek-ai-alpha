// Průvodce klíči: nováček bez klíčů krok za krokem založí free účty a vloží klíče.
// Jeden soubor pro hlavní proces (kdy průvodce otevřít sám) i pro okno nastavení (<script src="../wizard.js">).
//
// Proč (docs/SCORECARD.md, „Bez registrace“ 3/10): profil úplně bez klíčů měl v bench-czek.js 0/15 testů.
// Poskytovatelé bez klíče (Kilo, Pollinations, OVH, LLM7) mají limit na IP adresu a ve škole sdílí jednu IP celá
// třída. Kilo má i s účtem 200 dotazů/h na IP (docs kilo.ai/docs/gateway/usage-and-billing), proto v průvodci
// není. Pořadí podle toho, co klíč přinese, protože mnoho lidí udělá jen první krok: s klíčem od Googlu agent opravil šest chyb
// za 22–31 s, bez něj za 59–79 s (25. 12. 2026, docs/research). NVIDIA má víc modelů, ale ve špičce odpovídá i půl minuty.
(function (root) {
  'use strict';
  /**
   * Kroky průvodce. id = id poskytovatele ze src/providers.js; texty v src/i18n.js pod `wiz.<id>.why` a
   * `wiz.<id>.how` (kroky oddělené „|“). adult = podmínky služby omezují uživatele mladší 18 let.
   */
  const STEPS = [
    { id: 'gemini', adult: true },
    { id: 'openrouter' },
    { id: 'nvidia' },
    { id: 'zai' },
    { id: 'opencode' },
  ]; // GitHub Models odebrán 5. 12. 2026 (F1): služba mrtvá od 30. 7. 2026, klíč v průvodci by sliboval fungujícího poskytovatele; Mistral 25. 12. 2026: účet zdarma už nemá API (402); AIHubMix 30. 12. 2026: bez dobití účtu jen 10 dotazů
  // Od kolika klíčů je appka spolehlivá: jeden poskytovatel s limitem (40/min, 50/den) v půlce úlohy dojde,
  // závod modelů potřebuje aspoň dva různé poskytovatele.
  const ENOUGH = 3;

  const hasKey = (settings, id) => !!settings?.providers?.[id]?.key || !!settings?.providers?.[id]?.hasKey;
  /** Kolik poskytovatelů z průvodce má klíč. */
  function keyed(settings) { return STEPS.filter((s) => hasKey(settings, s.id)).length; }
  /** Otevřít průvodce sám při startu? Jen dokud uživatel nemá žádný klíč z průvodce, nedokončil ho a neodložil ho dvakrát. */
  function needsWizard(settings) { return !settings?.wizardDone && (settings?.wizardSkips || 0) < 2 && keyed(settings) === 0; }
  /** První krok bez klíče (odtud průvodce začne), jinak konec. */
  function firstOpen(settings) {
    const i = STEPS.findIndex((s) => !hasKey(settings, s.id));
    return i < 0 ? STEPS.length : i;
  }

  // Poznávací znamení klíčů (veřejně dokumentované prefixy). Student ve třídě často vloží klíč do špatného kroku
  // (OpenRouter do NVIDIA) a pak vidí jen „401“; podle prefixu se klíč uloží k poskytovateli, kterému patří.
  const PREFIXES = [
    ['nvidia', /^nvapi-/],
    ['openrouter', /^sk-or-/],
    ['gemini', /^AIza[0-9A-Za-z_-]{20,}$/],
    ['groq', /^gsk_/],
    ['huggingface', /^hf_/],
    ['cerebras', /^csk-/],
  ];
  /**
   * Vyčistí vložený text na samotný klíč: mezery a zalomení řádků z kopírování, uvozovky, `Bearer …`,
   * `Authorization: …`, `export NAZEV_API_KEY="…"` / `NAZEV=…` z ukázek v dokumentaci.
   */
  function cleanKey(v) {
    const unwrap = (text) => text.replace(/[\u200b-\u200d\u2060\ufeff]/g, '').trim().replace(/^["'`]+|["'`;,]+$/g, '').trim();
    let s = unwrap(String(v ?? ''));
    s = unwrap(s.replace(/^(?:export|setx?|-[Hh]|--header)\s+/i, '').replace(/^\$env:/i, ''));
    s = unwrap(s.replace(/^[A-Z][A-Z0-9_]*\s*(?:=\s*|\s+(?=["']?(?:nvapi-|sk-|AIza|gsk_|hf_|csk_)))/i, ''));
    s = unwrap(s.replace(/^authorization\s*:\s*/i, ''));
    s = s.replace(/^bearer\s+/i, '');
    return unwrap(s).replace(/\s+/g, '');
  }
  /** Komu klíč podle prefixu patří (id poskytovatele), nebo null. */
  function ownerOf(key) {
    const k = cleanKey(key);
    const hit = PREFIXES.find(([, re]) => re.test(k));
    return hit ? hit[0] : null;
  }
  /** Zjevně ne klíč: odkaz, e-mail, příliš krátké. Vrací důvod ('url' | 'email' | 'short') nebo null. */
  function notKey(key) {
    const k = cleanKey(key);
    if (/^https?:\/\/|^www\./i.test(k)) return 'url';
    if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(k)) return 'email';
    if (k.length < 16) return 'short';
    return null;
  }

  const api = { STEPS, ENOUGH, keyed, needsWizard, firstOpen, cleanKey, ownerOf, notKey, PREFIXES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WIZARD = api;
})(typeof window !== 'undefined' ? window : globalThis);
