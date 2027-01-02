'use strict';
// Vzhled okna OpenCode. Vkládá se přes webContents.insertCSS (main.js), vypnout jde v menu czek-ai → Vzhled czek-ai
// (settings.ocLook = 'opencode').
//
// Směr „tužka“ (uživatel 23. 12. 2026: „překopej vzhled kompletně, ale ne ai slop“): grafit a žlutá české tužky.
// Do té doby appka kopírovala Claude (krémová a cihlová). Pravidla:
// - Žlutá (#f2b632) jen tam, kde se něco spustí nebo je zapnuté: Odeslat, přepínač, vybraný preset, běžící chat, fokus.
//   Na žluté ploše je vždy tmavý text (--czek-on-accent). Na bílé je žlutá jako čára nečitelná → --czek-accent tmavší.
// - Všechno ostatní jsou neutrální šedé, plochy se liší tónem, ne rámečkem ani stínem. Žádné přechody, sklo ani záře.
// - Rohy: ovládací prvky 6 px, větší plochy (pole promptu, karty, nabídky) 10 px. Nic mezi tím.
// - Písmo Atkinson Hyperlegible Next (OFL, src/renderer/fonts): rozliší Il1 a O0, má celou češtinu. Kdo si v nastavení
//   OpenCode zvolí vlastní písmo, tomu zůstane.
// - Fajfka = hotovo: je v logu (Č) a u splněných kroků startu, jinde jen když je něco opravdu hotové.
//
// Jak: OpenCode 1.19 má téma jako ~450 proměnných na :root v <style id="oc-theme"> (html[data-theme=oc-2]
// [data-color-scheme=dark|light]). Přepisujeme jen proměnné se selektorem s vyšší specifičností
// (:root[data-color-scheme=…]), takže se změní všechno, co z nich OpenCode kreslí, bez zásahu do jeho kódu.

const fs = require('node:fs');
const path = require('node:path');
const { CHATS_CSS } = require('./ocChats');
const { SETTINGS_CSS } = require('./ocSettings');
const logo = require('./logo');

const DARK = `
  --czek-accent: #f2b632;
  --czek-accent-strong: #f2b632;
  --czek-accent-hover: #f7c85c;
  --czek-on-accent: #1b1c1e;
  --czek-accent-weak: rgba(242, 182, 50, 0.16);
  --czek-switch-off: #6a6e74;
  --czek-ask: #292a2d;
  --czek-logo: ${logo.dataUrl('#f4f4f2', logo.YELLOW)};
  --text-mix-blend-mode: normal;
  --background-base: #1e1f21;
  --background-weak: #232427;
  --background-strong: #1e1f21;
  --background-stronger: #1e1f21;
  --surface-base: #292a2d;
  --base: #292a2d;
  --base2: #292a2d;
  --base3: #292a2d;
  --surface-base-hover: rgba(244, 244, 242, 0.06);
  --surface-base-active: #34363a;
  --surface-base-interactive-active: rgba(242, 182, 50, 0.16);
  --surface-inset-base: #17181a;
  --surface-inset-base-hover: #232427;
  --surface-inset-strong: rgba(23, 24, 26, 0.6);
  --surface-inset-strong-hover: rgba(23, 24, 26, 0.6);
  --surface-raised-base: #292a2d;
  --surface-raised-base-hover: #34363a;
  --surface-raised-base-active: #3c3e43;
  --surface-raised-strong: #34363a;
  --surface-raised-strong-hover: #45484d;
  --surface-raised-stronger: #45484d;
  --surface-raised-stronger-hover: #54575d;
  --surface-raised-stronger-non-alpha: #232427;
  --surface-float-base: #292a2d;
  --surface-float-base-hover: #34363a;
  --surface-weak: #292a2d;
  --surface-weaker: #34363a;
  --surface-strong: #54575d;
  --surface-brand-base: #f2b632;
  --surface-brand-hover: #f7c85c;
  --surface-interactive-base: #f2b632;
  --surface-interactive-hover: #f7c85c;
  --surface-interactive-weak: rgba(242, 182, 50, 0.14);
  --surface-interactive-weak-hover: rgba(242, 182, 50, 0.22);
  --input-base: #292a2d;
  --input-hover: #34363a;
  --input-active: #f2b632;
  --input-selected: #f2b632;
  --input-focus: #f2b632;
  --input-disabled: #232427;
  --text-base: #c6c8ca;
  --text-weak: #9b9fa4;
  --text-weaker: #7f8389;
  --text-strong: #f4f4f2;
  --text-stronger: #f4f4f2;
  --text-interactive-base: #f5c65a;
  --text-on-brand-base: #1b1c1e;
  --text-on-brand-weak: #1b1c1e;
  --text-on-brand-weaker: #1b1c1e;
  --text-on-brand-strong: #1b1c1e;
  --text-on-interactive-base: #1b1c1e;
  --text-on-interactive-weak: #1b1c1e;
  --button-primary-base: #f4f4f2;
  --button-secondary-base: #292a2d;
  --button-secondary-hover: #34363a;
  --button-ghost-hover: rgba(244, 244, 242, 0.06);
  --button-ghost-hover2: rgba(244, 244, 242, 0.1);
  --border-base: #45484d;
  --border-hover: #54575d;
  --border-active: #63676d;
  --border-selected: #f2b632;
  --border-disabled: #34363a;
  --border-focus: #f2b632;
  --border-weak-base: #34363a;
  --border-weak-hover: #45484d;
  --border-weak-active: #54575d;
  --border-weak-selected: rgba(242, 182, 50, 0.6);
  --border-weak-disabled: #292a2d;
  --border-weak-focus: #f2b632;
  --border-weaker-base: #292a2d;
  --border-strong-base: #54575d;
  --border-strong-hover: #63676d;
  --border-strong-active: #7f8389;
  --border-strong-selected: rgba(242, 182, 50, 0.7);
  --border-strong-disabled: #34363a;
  --border-strong-focus: #f2b632;
  --border-interactive-base: #f2b632;
  --border-interactive-hover: #f2b632;
  --border-interactive-active: #f2b632;
  --border-interactive-selected: #f2b632;
  --border-interactive-focus: #f2b632;
  --icon-base: #9b9fa4;
  --icon-hover: #c6c8ca;
  --icon-active: #f4f4f2;
  --icon-selected: #f4f4f2;
  --icon-focus: #f4f4f2;
  --icon-disabled: #45484d;
  --icon-weak-base: #54575d;
  --icon-strong-base: #f4f4f2;
  --icon-interactive-base: #f2b632;
  --icon-agent-build-base: #f2b632;
  --icon-success-base: #5fae6e;
  --markdown-heading: #f4f4f2;
  --markdown-text: #dfe1e3;
  --markdown-link: #f5c65a;
  --markdown-link-text: #f5c65a;
  --markdown-code: #e6e7e7;
  --markdown-block-quote: #9b9fa4;
  --markdown-emph: #e6e7e7;
  --markdown-strong: #f4f4f2;
  --markdown-horizontal-rule: #34363a;
  --markdown-list-item: #9b9fa4;
  --markdown-list-enumeration: #9b9fa4;
  --markdown-image: #f5c65a;
  --markdown-image-text: #f5c65a;
  --markdown-code-block: #e6e7e7;
  --v2-background-bg-base: #1e1f21;
  --v2-background-bg-deep: #17181a;
  --v2-background-bg-layer-01: #292a2d;
  --v2-background-bg-layer-02: #34363a;
  --v2-background-bg-layer-03: #45484d;
  --v2-background-bg-layer-04: #54575d;
  --v2-background-bg-contrast: #54575d;
  --v2-background-bg-inverse: #f4f4f2;
  --v2-background-bg-button-neutral: rgba(244, 244, 242, 0.07);
  --v2-background-bg-accent: #f2b632;
  --v2-text-text-base: #f4f4f2;
  --v2-text-text-muted: #9b9fa4;
  --v2-text-text-faint: #7f8389;
  --v2-text-text-inverse: #17181a;
  --v2-text-text-contrast: #f4f4f2;
  --v2-text-text-accent: #f5c65a;
  --v2-text-text-accent-hover: #f8d583;
  --v2-text-text-code-accent: #f5c65a;
  --v2-border-border-muted: rgba(214, 218, 224, 0.1);
  --v2-border-border-base: rgba(214, 218, 224, 0.15);
  --v2-border-border-strong: rgba(214, 218, 224, 0.26);
  --v2-border-border-focus: #f2b632;
  --v2-icon-icon-base: #c6c8ca;
  --v2-icon-icon-muted: #7f8389;
  --v2-icon-icon-inverse: #17181a;
  --v2-icon-icon-contrast: #f4f4f2;
  --v2-icon-icon-accent: #f2b632;
  --v2-icon-icon-accent-hover: #f5c65a;
  --v2-overlay-simple-overlay-hover: rgba(244, 244, 242, 0.06);
  --v2-overlay-simple-overlay-pressed: rgba(244, 244, 242, 0.1);
`;

const LIGHT = `
  --czek-accent: #9a6a00;
  --czek-accent-strong: #f2b632;
  --czek-accent-hover: #e5a51c;
  --czek-on-accent: #1b1c1e;
  --czek-accent-weak: rgba(242, 182, 50, 0.24);
  --czek-switch-off: #868c93;
  --czek-ask: #f3f4f5;
  --czek-mark: #dd9f17;
  --czek-logo: ${logo.dataUrl('#17181a', '#dd9f17')};
  --background-base: #ffffff;
  --background-weak: #f3f4f5;
  --background-strong: #ffffff;
  --background-stronger: #ffffff;
  --surface-base: #ffffff;
  --base: #ffffff;
  --base2: #ffffff;
  --base3: #ffffff;
  --surface-base-hover: rgba(23, 24, 26, 0.05);
  --surface-base-active: #e2e5e8;
  --surface-base-interactive-active: rgba(242, 182, 50, 0.24);
  --surface-inset-base: #eceef0;
  --surface-inset-base-hover: #e2e5e8;
  --surface-raised-base: #ffffff;
  --surface-raised-base-hover: #f3f4f5;
  --surface-raised-base-active: #eceef0;
  --surface-raised-strong: #eceef0;
  --surface-raised-strong-hover: #e2e5e8;
  --surface-raised-stronger: #e2e5e8;
  --surface-raised-stronger-hover: #d6dade;
  --surface-raised-stronger-non-alpha: #f3f4f5;
  --surface-float-base: #ffffff;
  --surface-float-base-hover: #f3f4f5;
  --surface-weak: #eceef0;
  --surface-weaker: #e2e5e8;
  --surface-strong: #c9ced3;
  --surface-brand-base: #f2b632;
  --surface-brand-hover: #e5a51c;
  --surface-interactive-base: #f2b632;
  --surface-interactive-hover: #e5a51c;
  --surface-interactive-weak: rgba(242, 182, 50, 0.2);
  --surface-interactive-weak-hover: rgba(242, 182, 50, 0.32);
  --input-base: #ffffff;
  --input-hover: #f3f4f5;
  --input-active: #f2b632;
  --input-selected: #9a6a00;
  --input-focus: #9a6a00;
  --text-base: #36393e;
  --text-weak: #5a6067;
  --text-weaker: #787e85;
  --text-strong: #17181a;
  --text-stronger: #17181a;
  --text-interactive-base: #7a5300;
  --text-on-brand-base: #1b1c1e;
  --text-on-interactive-base: #1b1c1e;
  --button-secondary-base: #ffffff;
  --button-secondary-hover: #f3f4f5;
  --button-ghost-hover: rgba(23, 24, 26, 0.05);
  --button-ghost-hover2: rgba(23, 24, 26, 0.08);
  --border-base: #c9ced3;
  --border-hover: #b5bbc1;
  --border-selected: #9a6a00;
  --border-focus: #9a6a00;
  --border-weak-base: #e2e5e8;
  --border-weak-hover: #d6dade;
  --border-weak-selected: rgba(242, 182, 50, 1);
  --border-weak-focus: #9a6a00;
  --border-weaker-base: #eceef0;
  --border-strong-base: #b5bbc1;
  --border-interactive-base: #9a6a00;
  --border-interactive-focus: #9a6a00;
  --border-interactive-selected: #9a6a00;
  --icon-base: #5a6067;
  --icon-hover: #36393e;
  --icon-active: #17181a;
  --icon-selected: #17181a;
  --icon-strong-base: #17181a;
  --icon-interactive-base: #9a6a00;
  --icon-agent-build-base: #9a6a00;
  --icon-success-base: #4a8a55;
  --markdown-heading: #17181a;
  --markdown-text: #17181a;
  --markdown-link: #7a5300;
  --markdown-link-text: #7a5300;
  --markdown-code: #17181a;
  --markdown-block-quote: #5a6067;
  --markdown-emph: #17181a;
  --markdown-strong: #17181a;
  --markdown-horizontal-rule: #e2e5e8;
  --markdown-list-item: #5a6067;
  --markdown-list-enumeration: #5a6067;
  --markdown-code-block: #17181a;
  --v2-background-bg-base: #ffffff;
  --v2-background-bg-deep: #f3f4f5;
  --v2-background-bg-layer-01: #ffffff;
  --v2-background-bg-layer-02: #eceef0;
  --v2-background-bg-layer-03: #e2e5e8;
  --v2-background-bg-layer-04: #c9ced3;
  --v2-background-bg-accent: #f2b632;
  --v2-text-text-base: #17181a;
  --v2-text-text-muted: #5a6067;
  --v2-text-text-faint: #787e85;
  --v2-text-text-accent: #7a5300;
  --v2-text-text-accent-hover: #5c3f00;
  --v2-text-text-code-accent: #7a5300;
  --v2-border-border-muted: rgba(23, 24, 26, 0.08);
  --v2-border-border-base: rgba(23, 24, 26, 0.13);
  --v2-border-border-strong: rgba(23, 24, 26, 0.22);
  --v2-border-border-focus: #9a6a00;
  --v2-icon-icon-base: #36393e;
  --v2-icon-icon-muted: #787e85;
  --v2-icon-icon-accent: #9a6a00;
  --v2-icon-icon-accent-hover: #7a5300;
`;

// Kód: klíčová slova žlutě, řetězce zeleně, vlastnosti modře; bez tyrkysové a fialové. V klasickém rozvržení OpenCode tyhle proměnné znovu nastaví na <body>
// (html[data-theme=oc-2] body:not([data-new-layout])), proto je musíme přepsat i tam.
const SYNTAX_DARK = `
  --syntax-comment: #9b9fa4;
  --syntax-string: #a9c48c;
  --syntax-keyword: #f2c55c;
  --syntax-primitive: #e79f86;
  --syntax-constant: #e79f86;
  --syntax-property: #9dbbd9;
  --syntax-type: #d9cba6;
  --syntax-critical: #f29b96;
  --text-diff-add-base: #b5d6a2;
  --text-diff-delete-base: #f0a29a;
`;
const SYNTAX_LIGHT = `
  --syntax-comment: #5a6067;
  --syntax-string: #4d6b2f;
  --syntax-keyword: #7a5300;
  --syntax-primitive: #a03f22;
  --syntax-constant: #a03f22;
  --syntax-property: #2f5d87;
  --syntax-type: #5b5230;
  --syntax-critical: #a8321f;
  --text-diff-add-base: #2f6b2a;
  --text-diff-delete-base: #a8321f;
`;

// Písmo jde do CSS jako data (53 kB): stránka běží na adrese serveru OpenCode a soubory appky nevidí, data: má povolená.
const font = (file, range) => {
  let data;
  try { data = fs.readFileSync(path.join(__dirname, 'renderer', 'fonts', file)).toString('base64'); } catch { return ''; }
  return `@font-face { font-family: 'Atkinson Next'; font-weight: 200 800; font-display: block; src: url(data:font/woff2;base64,${data}) format('woff2'); unicode-range: ${range}; }\n`;
};
const FONTS = font('atkinson-next-latin-ext.woff2', 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+20A0-20AB, U+20AD-20C0, U+2113')
  + font('atkinson-next-latin.woff2', 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212');
const SANS = "'Atkinson Next', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif";
const MONO = "'Cascadia Mono', 'Cascadia Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

// Rozložení. Selektory jen přes stabilní data-component / data-slot / aria z bundlu 1.19.5 (třídy Tailwindu
// se mění s verzí, proto jen ty, které nesou šířku sloupce).
const LAYOUT = `
/* písmo: OpenCode ho píše do style="" na <html>; vlastní volba uživatele tam začíná jinak, tak se nepřepíše */
html[style*="--font-family-sans: ui-sans-serif"], html:not([style*="--font-family-sans"]) { --font-family-sans: ${SANS} !important; --font-sans: ${SANS} !important; }
html[style*="--font-family-mono: ui-monospace"], html:not([style*="--font-family-mono"]) { --font-family-mono: ${MONO} !important; --font-mono: ${MONO} !important; }
body { font-family: var(--font-family-sans) !important; }
/* rohy: 6 px ovládání, 10 px plochy */
:root { --radius-sm: 4px; --radius-md: 6px; --radius-lg: 6px; --radius-xl: 10px; --radius-2xl: 10px; --radius-3xl: 10px; }

/* okno: hlavička patří k tomu, co je pod ní – nad panelem chatů má jeho tón, nad konverzací tón konverzace */
body, body > div.bg-v2-background-bg-deep { background: var(--v2-background-bg-deep) !important; }
body > div > div.bg-background-base { background: var(--background-base) !important; }
/* úzké okno (nebo zvětšení Windows 150 %): hledání se jinak dotýká tlačítka Prohlížeč */
body > div > div.bg-background-base > header > div.grid { column-gap: 12px; }
body > div > div.bg-background-base > header > div.grid button:has([data-component="keybind"]) { width: min(240px, 22vw); }
body > div > div.bg-background-base > header { background: linear-gradient(90deg, var(--v2-background-bg-deep) var(--czek-nav-w, 0px), var(--background-base) var(--czek-nav-w, 0px)) !important; }
nav[data-component="sidebar-nav-desktop"], nav[data-component="sidebar-nav-desktop"] .bg-background-base,
[data-component="sidebar-rail"] { background: var(--v2-background-bg-deep) !important; }
nav[data-component="sidebar-nav-desktop"] .border-border-weaker-base { border-color: transparent !important; }
main.bg-background-base { overflow: hidden; border-color: var(--v2-border-border-muted) !important; border-inline-width: 0 !important; border-radius: 0 !important; }
main[data-czek-welcome-main] { border-color: transparent !important; }

/* konverzace a prompt ve sloupci 768 px */
.md\\:max-w-200 { max-width: min(768px, 100%) !important; }
@media (min-width: 1536px) { .\\32xl\\:max-w-\\[1000px\\] { max-width: min(768px, 100%) !important; } }

/* nový chat: nabídka a pole promptu tvoří jeden celek uprostřed okna, ne u spodní hrany */
[data-czek-welcome-host] > :first-child { flex: 5 1 0 !important; }
[data-czek-welcome-host]::after { content: ''; flex: 4 1 0; }

/* kód v textu: neutrální, ať barva zůstane tomu, na co se kliká */
body [data-component="markdown"] :not(pre) > code {
  color: var(--markdown-code) !important;
  background: var(--surface-raised-base);
  border-radius: 4px;
  padding: 1px 5px;
  font-weight: 400 !important;
}
:root[data-color-scheme="light"] body [data-component="markdown"] :not(pre) > code { background: var(--surface-inset-base); }

/* nadpisy v odpovědi se od textu liší velikostí, ne jen tučností (OpenCode je má všechny 14 px) */
[data-component="markdown"] :is(h1, h2, h3, h4) { font-weight: 650 !important; color: var(--markdown-heading) !important; text-wrap: balance; }
[data-component="markdown"] h1 { font-size: 20px !important; line-height: 1.3 !important; }
[data-component="markdown"] h2 { font-size: 17px !important; line-height: 1.35 !important; }
[data-component="markdown"] h3 { font-size: 15px !important; line-height: 1.4 !important; }
[data-component="markdown"] strong { font-weight: 650 !important; }

/* zadání uživatele: plocha přes celý sloupec se silnějším textem. V dlouhém chatu je tak hned vidět, kde začal další úkol */
[data-component="user-message"] { align-items: stretch !important; max-width: none !important; width: 100% !important; }
[data-component="user-message"] [data-slot="user-message-body"] { width: 100% !important; max-width: none !important; background: transparent !important; border: 0 !important; }
[data-component="user-message"] [data-slot="user-message-text"] {
  box-sizing: border-box;
  width: 100% !important;
  max-width: none !important;
  background: var(--czek-ask) !important;
  border: 0 !important;
  border-radius: 10px !important;
  padding: 12px 16px !important;
  color: var(--text-strong) !important;
  font-weight: 500;
}
[data-component="user-message"] [data-slot="user-message-attachments"] { align-self: flex-start !important; justify-content: flex-start !important; }
[data-component="user-message"] [data-slot="user-message-copy-wrapper"] { justify-content: flex-start !important; padding-inline-start: 16px; }

/* kroky agenta („Shell“, „Prozkoumáno 2 čtení“) jsou poznámka pod čarou: hustý seznam, ne nadpisy */
[data-component="tool-part-wrapper"] :is([data-slot="basic-tool-tool-title"], [data-slot="message-part-title-text"]), [data-slot="context-tool-group-label"],
[data-component="tool-part-wrapper"] [data-component="text-shimmer"], [data-slot="context-tool-group-label"] * {
  font-weight: 400 !important;
}
[data-component="tool-part-wrapper"] :is([data-slot="basic-tool-tool-title"], [data-slot="message-part-title-text"]) { color: var(--text-base) !important; }
[data-slot="context-tool-group-title"], [data-slot="context-tool-group-title"] :not([data-slot="text-shimmer-char-shimmer"]) { color: var(--text-weak) !important; font-weight: 400 !important; }

[data-timeline-row="AssistantPart"]:has([data-czek-activity], [data-component="tool-part-wrapper"], [data-component="context-tool-group-trigger"]) { padding-top: 2px !important; }
[data-timeline-row="AssistantPart"]:has([data-czek-step]):not(:has([data-czek-activity])) { padding-top: 0 !important; }
[data-component="context-tool-group-trigger"] * { font-size: 13px !important; }

/* skok na konec: OpenCode ho má průsvitný, text pod ním prosvítal */
button.group[class*="w-10"] > div.backdrop-blur-\\[0\\.75px\\] { background: var(--surface-raised-base) !important; backdrop-filter: none !important; box-shadow: none !important; border-color: var(--border-base) !important; }

/* „Zdarma“ u modelu je poznámka, ne tlačítko */
[data-component="tag"] { padding: 0 !important; border: 0 !important; background: none !important; box-shadow: none !important; color: var(--text-weak) !important; font-size: 12px !important; }

/* příkaz je kód */
[data-slot="shell-submessage-value"] { display: inline !important; font-family: var(--font-family-mono) !important; font-size: 12.5px !important; }

/* prompt = jedna karta: pole + spodní lišta s agentem a modelem (OpenCode má lištu jako „šuplík“ pod formulářem;
   kartou je jejich společný obal, formulář i lišta jsou uvnitř průhledné) */
[data-component="session-prompt-dock"] div.relative.size-full:has(> form) {
  background: var(--surface-raised-base);
  border: 1px solid var(--border-base);
  border-radius: 10px;
}
[data-component="session-prompt-dock"] { padding-bottom: 6px !important; }
[data-component="session-prompt-dock"] div.relative.size-full:has(> form):focus-within { border-color: var(--text-weaker); }
[data-component="session-prompt-dock"] form {
  background: transparent !important;
  border: 0 !important;
  box-shadow: none !important;
}
/* přechod nad tlačítky formuláře do barvy karty (jinak pruh v barvě původního tématu) */
[data-component="session-prompt-dock"] form .pointer-events-none.absolute.inset-x-0.bottom-0 {
  background: linear-gradient(to bottom, transparent, var(--surface-raised-base)) !important;
}
/* spodní lišta (agent, model); mezi formulář a lištu vkládá czek-ai řádek s modelem [data-zdarma-active] */
[data-component="session-prompt-dock"] form:where([data-dock-surface]) ~ div:not([data-zdarma-active]) {
  background: transparent !important;
  border: 0 !important;
  margin-top: -6px !important;
}
[data-component="session-prompt-dock"] form:where([data-dock-surface]) ~ div:not([data-zdarma-active]) > div { padding-top: 2px !important; padding-bottom: 6px !important; }
[data-component="session-prompt-dock"] form + [data-zdarma-active] { margin: 0 14px 4px !important; position: relative; z-index: 11; }
/* Odeslat: jediná žlutá plocha okna, a jen když je co odeslat */
[data-component="session-prompt-dock"] form button[type="submit"]:not(:disabled) {
  background: var(--czek-accent-strong) !important;
  color: var(--czek-on-accent) !important;
  border-radius: 6px !important;
}
[data-component="session-prompt-dock"] form button[type="submit"]:not(:disabled) * { color: inherit !important; }
[data-component="session-prompt-dock"] form button[type="submit"]:disabled { background: var(--surface-base-active) !important; color: var(--text-weaker) !important; border-radius: 6px !important; }
[data-component="session-prompt-dock"] form button[type="submit"]:disabled * { color: var(--text-weak) !important; --icon-base: var(--text-weak); }
[data-component="session-prompt-dock"] form button[type="submit"]:not(:disabled):hover { background: var(--czek-accent-hover) !important; }

/* součty tokenů czek-ai pod hlavičkou relace: ve sloupci konverzace a tlumeně, ne přes celou šířku */
[data-zdarma-limits] {
  box-sizing: border-box;
  width: 100%;
  max-width: 768px;
  margin: 12px auto 20px !important;
  padding: 10px 14px;
  font-size: 12px;
  border-radius: 10px;
  background: var(--background-weak);
}

/* tlačítka czek-ai v hlavičce: bez rámečku, stejně tichá jako ikony vedle; zapnuté = šedá plocha */
[data-czek-hdr] { gap: 2px !important; }
[data-czek-fc-btn], [data-czek-br-btn], [data-czek-program] {
  height: 28px !important;
  background: transparent !important;
  box-shadow: none !important;
  border: 0 !important;
  border-radius: 6px !important;
  color: var(--text-weak) !important;
  font-family: inherit !important;
  font-weight: 400 !important;
}
[data-czek-fc-btn]:hover, [data-czek-br-btn]:hover, [data-czek-program]:hover { background: var(--surface-base-hover) !important; color: var(--text-strong) !important; }
[data-czek-program] { flex: none; order: 1; padding: 0 10px; font-size: 12px; white-space: nowrap; cursor: pointer; }
[data-czek-program][hidden], [data-czek-program-note][hidden] { display: none !important; }
[data-czek-program]:focus-visible { outline: 2px solid var(--czek-accent); outline-offset: -2px; }
[data-czek-program-note] { position: fixed; top: 52px; z-index: 60; width: 340px; max-width: calc(100vw - 32px); padding: 10px 12px; border: 1px solid var(--v2-border-border-base); border-radius: 8px; background: var(--background-base); color: var(--text-strong); font-size: 13px; line-height: 19px; }
[data-czek-fc-btn][aria-pressed="true"], [data-czek-br-btn][aria-pressed="true"] { background: var(--surface-base-active) !important; color: var(--text-strong) !important; }

/* název chatu drží levý okraj textu konverzace */
@media (min-width: 768px) { [data-session-title]:not([data-czek-title-lift]) { padding-inline: 20px !important; } }

/* přepínače v nastavení: OpenCode má tmavý čtvereček na tmavé liště (stav nejde poznat). Tady pilulka s puntíkem;
   zapnuto = žlutá s tmavým puntíkem, takže stav poznáš i bez barev (puntík je vpravo) */
body [data-component="switch"] [data-slot="switch-control"] {
  width: 32px;
  height: 18px;
  border-radius: 9px;
  border-color: transparent !important;
  background: var(--czek-switch-off) !important;
}
body [data-component="switch"] [data-slot="switch-thumb"] {
  width: 14px;
  height: 14px;
  border: 0;
  border-radius: 50%;
  background: #ffffff;
  transform: translateX(1px);
}
body [data-component="switch"][data-checked] [data-slot="switch-control"] { background: var(--czek-accent-strong) !important; }
body [data-component="switch"][data-checked] [data-slot="switch-thumb"] { background: var(--czek-on-accent); transform: translateX(15px); }
body [data-component="switch"][data-disabled] { opacity: 0.5; }

/* načítací obrazovky OpenCode mají jeho logo → naše značka */
svg[viewBox="0 0 234 42"], svg[data-component="logo-splash"], svg[data-component="logo-mark"] { background: var(--czek-logo) center / contain no-repeat; opacity: 1 !important; animation: none !important; }
svg[viewBox="0 0 234 42"] { height: 56px; background-position: 12px center; }
svg[viewBox="0 0 234 42"] + button { display: none; }
:is(svg[viewBox="0 0 234 42"], svg[data-component="logo-splash"], svg[data-component="logo-mark"]) > * { display: none; }

/* rozbalovací nabídky (select) kreslí systém: bez vlastního pozadí byly v tmavém motivu bílé se skoro bílým textem (uživatel 2. 1. 2027, filtr chatů) */
:root[data-color-scheme="dark"] select, :root:not([data-color-scheme]) select { color-scheme: dark; }
:root[data-color-scheme="light"] select { color-scheme: light; }
:root select :is(option, optgroup) { background-color: var(--surface-raised-base); color: var(--text-strong); text-align: start; }
:root select option:disabled, :root select optgroup { color: var(--text-weak); }

/* výběr textu a fokus v akcentu */
::selection { background: var(--czek-accent-weak); }
:focus-visible { outline-color: var(--czek-accent) !important; }
`;

const LOOK_CSS = `${FONTS}
:root[data-color-scheme="dark"], :root:not([data-color-scheme]) {${DARK}${SYNTAX_DARK}}
:root[data-color-scheme="light"] {${LIGHT}${SYNTAX_LIGHT}}
:root[data-color-scheme="dark"] body:not([data-new-layout]), :root:not([data-color-scheme]) body:not([data-new-layout]) {${SYNTAX_DARK}}
:root[data-color-scheme="light"] body:not([data-new-layout]) {${SYNTAX_LIGHT}}
${LAYOUT}${CHATS_CSS}${SETTINGS_CSS}`;

module.exports = { LOOK_CSS };
