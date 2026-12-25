'use strict';
// ChatGPT web (chatgpt.com) – adaptér (fáze 5, kolo 10). Jen data + malé funkce; jádro (src/webai/engine.js)
// nezná konkrétní weby. Zdroje selektorů a tvaru proudu (veřejné, NEOVĚŘENO na živém webu):
//   – WebMCP userscript example (WebMCP-org/webmcp-userscripts, CHATGPT_EXAMPLE.md): vstup
//     `textarea[name="prompt-textarea"]`, přihlašovací tlačítko `[data-testid="login-button"]`,
//     odeslání `button[aria-label*="Send"]` / `button[data-testid*="send"]`.
//   – chatgpt-web-to-api (Amitk003, docs/protocol.md + driver.py): POST /backend-api/conversation,
//     SSE události – `message.content.parts` progresivně (poslední část = nejnovější PLNÝ text) a
//     `{"type":"delta","text":...}`; `usage`/ping události text ne nesou.
//   – data-message-author-role="assistant" na zprávách: běžné v exportérách chatu (neověřeno na živém webu).
// Přihlášená zeď je email-first (bez password pole v 1. kroku) → loginSelectors vlastní; Cloudflare/Turnstile
// na vstupu se neobchází (stal „vyžaduje člověka“). Podmínky + handoff: docs/webai-podminky.md,
// docs/webai-pro-uzivatele.md. Adaptér sám o sobě nic neposílá (opt-in, výchozí VYPNUTO – src/webai/control.js).
module.exports = {
  id: 'chatgpt',
  title: 'ChatGPT (web)',
  url: 'https://chatgpt.com/',
  // Zeď přihlášení: primární public evidence je [data-testid="login-button"]; password pole jako záloha
  // (risk: kdyby atribut existoval i na přihlášené stránce, služba se hlásí jako login-required – viditelné v Monitoru).
  // form[data-logged-out] = stránka pro nepřihlášené; v prohlížeči appky je služba odmítá (401, ověřeno 25. 12. 2026)
  loginSelectors: ['[data-testid="login-button"]', 'form[data-logged-out]', 'input[type="password"]'],
  inputSelectors: [
    'textarea[name="prompt-textarea"]',
    '#prompt-textarea',
    '[contenteditable="true"]',
    'textarea',
  ],
  // Primární tlačítko composeru; během generování se mění na stop (engine kliká jen na not-disabled).
  sendSelectors: [
    'button[data-testid="send-button"]',
    'button[aria-label*="Send" i]',
    'form button[type="submit"][aria-label*="Odeslat" i]',
    'button[data-testid*="send"]',
  ],
  messageSelectors: [
    '[data-message-author-role="assistant"]',
    '.markdown-prose',
    '[class*="assistant"]',
  ],
  stopSelectors: ['button[data-testid="stop-button"]', 'button[aria-label*="stop" i]'],
  newChatSelectors: [
    'a[data-testid*="new-chat"]',
    'button[aria-label*="new chat" i]',
    'a[aria-label*="new chat" i]',
    '[class*="new-chat"]',
  ],
  // Veřejný endpoint chatu (docs/protocol.md výše); proud se zachytí i podle mime text/event-stream.
  streamPattern: /backend-api\/conversation/,
  // Malá funkce: události s message.content.parts jsou progresivní/kumulativní → vrací poslední neprázdnou
  // část (nejnovější PLNÝ text); ostatní události (usage, ping, delta) → null → jádro použije výchozí logiku.
  parseEvent(j) {
    const parts = j && j.message && j.message.content && j.message.content.parts;
    if (Array.isArray(parts) && parts.length) {
      for (let i = parts.length - 1; i >= 0; i--) if (typeof parts[i] === 'string' && parts[i]) return parts[i];
    }
    return null;
  },
  // Denní limit ChatGPT web není veřejně dokumentovaný; platí obecné vzory jádra (LIMIT_RE_SRC).
};