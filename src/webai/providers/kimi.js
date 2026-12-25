'use strict';
// Kimi (kimi.com) web chat – adaptér (fáze 5). Jen data; jádro (src/webai/engine.js) nezná konkrétní weby.
// Selektory z veřejných userscriptů (@match https://www.kimi.com/*):
//   – "Minimal Kimi K2 Prompt Injector": vstup `.chat-input-editor` (contenteditable div),
//     odeslání `.send-button-container:not(.disabled) .send-button` (klik, Enter posílá také).
//   – "kimi css": třídy `.segment-assistant*`, `.segment-avatar`, `.chat-editor-action` → zprávy asistenta
//     mají segmentové třídy; přesná třída celé zprávy neověřena → zálohy jádra + DOM fallback.
// NEOVĚŘENO na živém webu (loop bez přihlášení uživatele nekliká na skutečný web; Cloudflare na vstupu
// Web AI neobchází – hlásí stav a pauzuje službu). Podmínky + handoff: docs/webai-podminky.md,
// docs/webai-pro-uzivatele.md. Adaptér sám o sobě nic neposílá (opt-in, výchozí VYPNUTO – src/webai/control.js).
module.exports = {
  id: 'kimi',
  title: 'Kimi',
  url: 'https://www.kimi.com/',
  // Přihlašovací zeď: Kimi přihlašuje e-mail/heslo nebo telefon+kód; zeď zachytí výchozí input[type="password"]
  // jádra. Kód-only přihlášení bez password pole může zeď uniknout → engine skončí u „výběry zastaraly“.
  // bez účtu Kimi po odeslání jen otevře přihlášení (ověřeno 25. 12. 2026) → hlásit hned, nic neposílat
  loginSelectors: ['.next-sidebar-history-list__login', '.not-login-icon', 'input[type="password"]'],
  inputSelectors: [
    '.chat-input-editor',
    '[contenteditable="true"]',
    'textarea',
  ],
  // Primární tlačítko composeru; container nese třídu .disabled během generování/prázdného vstupu.
  // 25. 12. 2026: vnitřní .send-button už není, tlačítko je celý obal (dřív se text napsal, neodeslal a čekalo se 2 minuty)
  sendSelectors: ['.send-button-container:not(.disabled) .send-button', '.send-button-container:not(.disabled)'],
  // Zpráva asistenta: segmentové třídy viděné v userscriptu „kimi css“; přesné znění neověřeno na živém
  // webu → primární cesta je proud (stream), DOM je záloha.
  messageSelectors: ['.segment-assistant', '[class*="segment-assistant"]', '[class*="markdown-body"]'],
  stopSelectors: [], // během generování se tlačítko send přepne na stop – selektor neověřen; spolehni na proud + stabilní text
  newChatSelectors: [
    'button[aria-label*="new chat" i]',
    'button[title*="new chat" i]',
    '[class*="new-chat"]',
  ],
  // Endpoint Kimi webu není veřejně doložen (platformové api.moonshot.ai je jiná služba). streamPattern záměrně
  // null → nahrávač/matchStream zachytí cokoli s mime text/event-stream; bez proudu pomůže DOM záloha.
  streamPattern: null,
  // Denní limit Kimi web není veřejně dokumentovaný; platí obecné vzory jádra (LIMIT_RE_SRC).
};