'use strict';
// Adaptér DeepSeek chatu (https://chat.deepseek.com) – Web AI fáze 3. Data + malé funkce; jádro
// (src/webai/engine.js) nezná konkrétní weby. Selektory podle veřejných userscriptů pro DeepSeek web
// (enter-send-space-stop v3.0): hlavní vstup `textarea[placeholder*="DeepSeek"]` / `textarea[name="search"]`,
// odesílání přes primární tlačítko composeru `.ds-button--primary.ds-button--filled` (composer = `form`);
// během generování se tutéž tlačítko změní na „stop“ (text 停止/stop nebo SVG cesta začínající „M2 4.88“).
// POZOR – neověřeno na živém webu: smyčka běží bez přihlášení a CloudFront z datového centra vrací 403
// (změřeno 13. 12.). Záložní výběry jádra (textarea/contenteditable), nahrávač proudu a příznak
// „výběry zastaraly“ v Monitoru řeší změny vzhledu; ověření živým dotazem až s přihlášením uživatele
// (docs/webai-pro-uzivatele.md). Podmínky služby a jejich výklad: docs/webai-podminky.md.
// Stop tlačítko DeepSeek nelze zvolit čistým CSS (je to tutéž primární tlačítko s jiným SVG) → DOM záloha
// spolehne na „text stabilní stableMs“; primární cesta je proud (streamPattern níže).
module.exports = {
  id: 'deepseek',
  title: 'DeepSeek chat (zdarma)',
  url: 'https://chat.deepseek.com/',
  // Odhlášený stav: stránka přesměruje na přihlášení (e-mail+heslo nebo telefon+kód). Pole hesla je
  // spolehlivý marker; telefon-only přihlášení ho nemá – pak engine nenajde vstup → stale-selectors.
  loginSelectors: ['input[type="password"]'],
  inputSelectors: [
    'textarea[placeholder*="DeepSeek"]',
    'textarea[name="search"]',
    'form textarea',
    '[contenteditable="true"]',
  ],
  // Primární tlačítko composeru; během generování je tutéž tlačítko „stop“ – fronta po jednom dotazu
  // na službu (src/webai/control.js) zajišťuje, že se neposílá doběhující odpovědi.
  sendSelectors: ['.ds-button--primary.ds-button--filled'],
  // Zpráva asistenta: neověřeno na živém webu (nejspíš .ds-markdown); zálohy jádra + DOM fallback.
  messageSelectors: ['.ds-markdown', '[class*="markdown-body"]'],
  stopSelectors: [], // viz komentář výše – CSS stop nedostihne; rely na proudu + stabilní text
  newChatSelectors: [
    'button[aria-label*="new chat" i]',
    'button[title*="new chat" i]',
    '[class*="new-chat"]',
  ],
  // Web chat DeepSeek volá POST /api/v0/chat/* (SSE proud). Nahrávač proudu v engine zachytí i cizí
  // endpoint s mime text/event-stream.
  streamPattern: /\/api\/v0\/chat/,
  // Denní limit DeepSeek web není veřejně dokumentovaný; platí obecné vzory jádra (LIMIT_RE_SRC).
};