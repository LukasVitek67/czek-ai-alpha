'use strict';
// Vzhled okna OpenCode „jako Claude Code“ (uživatel 10. 12. 2026: „prakticky identické rozložení jako Claude Code …
// standard, stejné barvy jako Claude Code“). Vkládá se přes webContents.insertCSS (main.js), vypnout jde v menu
// czek-ai → Vzhled jako Claude Code (settings.ocLook = 'opencode').
//
// Jak: OpenCode 1.19 má téma jako ~450 proměnných na :root v <style id="oc-theme"> (html[data-theme=oc-2]
// [data-color-scheme=dark|light]). Přepisujeme jen proměnné se selektorem s vyšší specifičností
// (:root[data-color-scheme=…]), takže se změní všechno, co z nich OpenCode kreslí, bez zásahu do jeho kódu.
// Barvy: teplé neutrály a „clay“ akcent Claude (tmavé #262624 / #1f1e1d / #30302e, text #faf9f5 / #c2c0b6 / #9c9a92,
// akcent #d97757, tlačítko #c96442; světlé #faf9f5 / #f5f4ed / #ffffff, text #141413 / #3d3d3a / #73726c).
// Rozložení: konverzace a pole promptu ve sloupci ~768 px uprostřed, prompt jako jedna zaoblená karta s výběrem agenta
// a modelu uvnitř, levý panel s relacemi v tónu postranního panelu, jednotné rohy (karty 16 px, prvky 8 px).
// Žádné přechody, sklo ani barevné záře (pravidla designu uživatele).

const { CHATS_CSS } = require('./ocChats');
const { SETTINGS_CSS } = require('./ocSettings');

const DARK = `
  --czek-accent: #d97757;
  --czek-accent-strong: #c96442;
  --czek-accent-weak: rgba(217, 119, 87, 0.16);
  --czek-switch-off: #6b6962;
  --text-mix-blend-mode: normal;
  --background-base: #262624;
  --background-weak: #2b2a27;
  --background-strong: #262624;
  --background-stronger: #262624;
  --surface-base: #30302e;
  --base: #30302e;
  --base2: #30302e;
  --base3: #30302e;
  --surface-base-hover: rgba(250, 249, 245, 0.06);
  --surface-base-active: #3a3a37;
  --surface-base-interactive-active: rgba(217, 119, 87, 0.16);
  --surface-inset-base: #1f1e1d;
  --surface-inset-base-hover: #2b2a27;
  --surface-inset-strong: rgba(31, 30, 29, 0.6);
  --surface-inset-strong-hover: rgba(31, 30, 29, 0.6);
  --surface-raised-base: #30302e;
  --surface-raised-base-hover: #3a3a37;
  --surface-raised-base-active: #42413c;
  --surface-raised-strong: #3a3a37;
  --surface-raised-strong-hover: #4a4944;
  --surface-raised-stronger: #4a4944;
  --surface-raised-stronger-hover: #57554f;
  --surface-raised-stronger-non-alpha: #2b2a27;
  --surface-float-base: #30302e;
  --surface-float-base-hover: #3a3a37;
  --surface-weak: #30302e;
  --surface-weaker: #3a3a37;
  --surface-strong: #57554f;
  --surface-brand-base: #c96442;
  --surface-brand-hover: #d97757;
  --surface-interactive-base: #c96442;
  --surface-interactive-hover: #d97757;
  --surface-interactive-weak: rgba(217, 119, 87, 0.14);
  --surface-interactive-weak-hover: rgba(217, 119, 87, 0.22);
  --input-base: #30302e;
  --input-hover: #3a3a37;
  --input-active: #c96442;
  --input-selected: #d97757;
  --input-focus: #d97757;
  --input-disabled: #2b2a27;
  --text-base: #c2c0b6;
  --text-weak: #9c9a92;
  --text-weaker: #75736b;
  --text-strong: #faf9f5;
  --text-stronger: #faf9f5;
  --text-interactive-base: #e3967c;
  --text-on-brand-base: #ffffff;
  --text-on-brand-weak: #ffffff;
  --text-on-brand-weaker: #ffffff;
  --text-on-brand-strong: #ffffff;
  --text-on-interactive-base: #ffffff;
  --text-on-interactive-weak: #ffffff;
  --button-primary-base: #faf9f5;
  --button-secondary-base: #30302e;
  --button-secondary-hover: #3a3a37;
  --button-ghost-hover: rgba(250, 249, 245, 0.06);
  --button-ghost-hover2: rgba(250, 249, 245, 0.1);
  --border-base: #4a4944;
  --border-hover: #57554f;
  --border-active: #65635c;
  --border-selected: #d97757;
  --border-disabled: #3a3a37;
  --border-focus: #d97757;
  --border-weak-base: #3a3a37;
  --border-weak-hover: #4a4944;
  --border-weak-active: #57554f;
  --border-weak-selected: rgba(217, 119, 87, 0.6);
  --border-weak-disabled: #30302e;
  --border-weak-focus: #d97757;
  --border-weaker-base: #30302e;
  --border-strong-base: #57554f;
  --border-strong-hover: #65635c;
  --border-strong-active: #75736b;
  --border-strong-selected: rgba(217, 119, 87, 0.7);
  --border-strong-disabled: #3a3a37;
  --border-strong-focus: #d97757;
  --border-interactive-base: #c96442;
  --border-interactive-hover: #d97757;
  --border-interactive-active: #d97757;
  --border-interactive-selected: #d97757;
  --border-interactive-focus: #d97757;
  --icon-base: #9c9a92;
  --icon-hover: #c2c0b6;
  --icon-active: #faf9f5;
  --icon-selected: #faf9f5;
  --icon-focus: #faf9f5;
  --icon-disabled: #4a4944;
  --icon-weak-base: #57554f;
  --icon-strong-base: #faf9f5;
  --icon-interactive-base: #d97757;
  --icon-agent-build-base: #d97757;
  --icon-success-base: #5fae6e;
  --markdown-heading: #faf9f5;
  --markdown-text: #e8e6dc;
  --markdown-link: #e3967c;
  --markdown-link-text: #e3967c;
  --markdown-code: #e8a48b;
  --markdown-block-quote: #9c9a92;
  --markdown-emph: #e8e6dc;
  --markdown-strong: #faf9f5;
  --markdown-horizontal-rule: #3a3a37;
  --markdown-list-item: #9c9a92;
  --markdown-list-enumeration: #9c9a92;
  --markdown-image: #e3967c;
  --markdown-image-text: #e3967c;
  --markdown-code-block: #e8e6dc;
  --v2-background-bg-base: #262624;
  --v2-background-bg-deep: #1f1e1d;
  --v2-background-bg-layer-01: #30302e;
  --v2-background-bg-layer-02: #3a3a37;
  --v2-background-bg-layer-03: #4a4944;
  --v2-background-bg-layer-04: #57554f;
  --v2-background-bg-contrast: #57554f;
  --v2-background-bg-inverse: #faf9f5;
  --v2-background-bg-button-neutral: rgba(250, 249, 245, 0.07);
  --v2-background-bg-accent: #c96442;
  --v2-text-text-base: #faf9f5;
  --v2-text-text-muted: #9c9a92;
  --v2-text-text-faint: #75736b;
  --v2-text-text-inverse: #1f1e1d;
  --v2-text-text-contrast: #faf9f5;
  --v2-text-text-accent: #e3967c;
  --v2-text-text-accent-hover: #ecad97;
  --v2-text-text-code-accent: #e3967c;
  --v2-border-border-muted: rgba(222, 220, 209, 0.1);
  --v2-border-border-base: rgba(222, 220, 209, 0.15);
  --v2-border-border-strong: rgba(222, 220, 209, 0.26);
  --v2-border-border-focus: #d97757;
  --v2-icon-icon-base: #c2c0b6;
  --v2-icon-icon-muted: #75736b;
  --v2-icon-icon-inverse: #1f1e1d;
  --v2-icon-icon-contrast: #faf9f5;
  --v2-icon-icon-accent: #d97757;
  --v2-icon-icon-accent-hover: #e3967c;
  --v2-overlay-simple-overlay-hover: rgba(250, 249, 245, 0.06);
  --v2-overlay-simple-overlay-pressed: rgba(250, 249, 245, 0.1);
`;

const LIGHT = `
  --czek-accent: #c96442;
  --czek-accent-strong: #b4532f;
  --czek-accent-weak: rgba(201, 100, 66, 0.12);
  --czek-switch-off: #918f86;
  --background-base: #faf9f5;
  --background-weak: #f5f4ed;
  --background-strong: #faf9f5;
  --background-stronger: #faf9f5;
  --surface-base: #ffffff;
  --base: #ffffff;
  --base2: #ffffff;
  --base3: #ffffff;
  --surface-base-hover: rgba(31, 30, 29, 0.05);
  --surface-base-active: #f0eee6;
  --surface-base-interactive-active: rgba(201, 100, 66, 0.12);
  --surface-inset-base: #f0eee6;
  --surface-inset-base-hover: #e8e6dc;
  --surface-raised-base: #ffffff;
  --surface-raised-base-hover: #f5f4ed;
  --surface-raised-base-active: #f0eee6;
  --surface-raised-strong: #f0eee6;
  --surface-raised-strong-hover: #e8e6dc;
  --surface-raised-stronger: #e8e6dc;
  --surface-raised-stronger-hover: #dedcd2;
  --surface-raised-stronger-non-alpha: #f5f4ed;
  --surface-float-base: #ffffff;
  --surface-float-base-hover: #f5f4ed;
  --surface-weak: #f0eee6;
  --surface-weaker: #e8e6dc;
  --surface-strong: #d1cfc5;
  --surface-brand-base: #c96442;
  --surface-brand-hover: #b4532f;
  --surface-interactive-base: #c96442;
  --surface-interactive-hover: #b4532f;
  --surface-interactive-weak: rgba(201, 100, 66, 0.1);
  --surface-interactive-weak-hover: rgba(201, 100, 66, 0.16);
  --input-base: #ffffff;
  --input-hover: #f5f4ed;
  --input-active: #c96442;
  --input-selected: #c96442;
  --input-focus: #c96442;
  --text-base: #3d3d3a;
  --text-weak: #73726c;
  --text-weaker: #9c9a92;
  --text-strong: #141413;
  --text-stronger: #141413;
  --text-interactive-base: #b4532f;
  --text-on-brand-base: #ffffff;
  --text-on-interactive-base: #ffffff;
  --button-secondary-base: #ffffff;
  --button-secondary-hover: #f5f4ed;
  --button-ghost-hover: rgba(31, 30, 29, 0.05);
  --button-ghost-hover2: rgba(31, 30, 29, 0.08);
  --border-base: #d1cfc5;
  --border-hover: #c2c0b6;
  --border-selected: #c96442;
  --border-focus: #c96442;
  --border-weak-base: #e8e6dc;
  --border-weak-hover: #dedcd2;
  --border-weak-selected: rgba(201, 100, 66, 0.5);
  --border-weak-focus: #c96442;
  --border-weaker-base: #f0eee6;
  --border-strong-base: #c2c0b6;
  --border-interactive-base: #c96442;
  --border-interactive-focus: #c96442;
  --border-interactive-selected: #c96442;
  --icon-base: #73726c;
  --icon-hover: #3d3d3a;
  --icon-active: #141413;
  --icon-selected: #141413;
  --icon-strong-base: #141413;
  --icon-interactive-base: #c96442;
  --icon-agent-build-base: #c96442;
  --icon-success-base: #4a8a55;
  --markdown-heading: #141413;
  --markdown-text: #141413;
  --markdown-link: #b4532f;
  --markdown-link-text: #b4532f;
  --markdown-code: #b4532f;
  --markdown-block-quote: #73726c;
  --markdown-emph: #141413;
  --markdown-strong: #141413;
  --markdown-horizontal-rule: #e8e6dc;
  --markdown-list-item: #73726c;
  --markdown-list-enumeration: #73726c;
  --markdown-code-block: #141413;
  --v2-background-bg-base: #faf9f5;
  --v2-background-bg-deep: #f5f4ed;
  --v2-background-bg-layer-01: #ffffff;
  --v2-background-bg-layer-02: #f0eee6;
  --v2-background-bg-layer-03: #e8e6dc;
  --v2-background-bg-layer-04: #d1cfc5;
  --v2-background-bg-accent: #c96442;
  --v2-text-text-base: #141413;
  --v2-text-text-muted: #73726c;
  --v2-text-text-faint: #9c9a92;
  --v2-text-text-accent: #b4532f;
  --v2-text-text-accent-hover: #9c4527;
  --v2-text-text-code-accent: #b4532f;
  --v2-border-border-muted: rgba(31, 30, 29, 0.08);
  --v2-border-border-base: rgba(31, 30, 29, 0.13);
  --v2-border-border-strong: rgba(31, 30, 29, 0.22);
  --v2-border-border-focus: #c96442;
  --v2-icon-icon-base: #3d3d3a;
  --v2-icon-icon-muted: #9c9a92;
  --v2-icon-icon-accent: #c96442;
  --v2-icon-icon-accent-hover: #b4532f;
`;

// Kód: teplá paleta místo tyrkysové. V klasickém rozvržení OpenCode tyhle proměnné znovu nastaví na <body>
// (html[data-theme=oc-2] body:not([data-new-layout])), proto je musíme přepsat i tam.
const SYNTAX_DARK = `
  --syntax-comment: #9c9a92;
  --syntax-string: #a9c48c;
  --syntax-keyword: #e3967c;
  --syntax-primitive: #d9a86c;
  --syntax-constant: #d9a86c;
  --syntax-property: #9dbbd9;
  --syntax-type: #dcc486;
  --syntax-critical: #f29b96;
  --text-diff-add-base: #b5d6a2;
  --text-diff-delete-base: #f0a29a;
`;
const SYNTAX_LIGHT = `
  --syntax-comment: #73726c;
  --syntax-string: #4d6b2f;
  --syntax-keyword: #a8461f;
  --syntax-primitive: #855600;
  --syntax-constant: #855600;
  --syntax-property: #2f5d87;
  --syntax-type: #735800;
  --syntax-critical: #a8321f;
  --text-diff-add-base: #2f6b2a;
  --text-diff-delete-base: #a8321f;
`;

// Rozložení. Selektory jen přes stabilní data-component / data-slot / aria z bundlu 1.19.5 (třídy Tailwindu
// se mění s verzí, proto jen ty, které nesou šířku sloupce).
const LAYOUT = `
/* okno: rám a postranní panel v tónu postranního panelu Claude, hlavní plocha o stupeň světlejší */
body, body > div.bg-v2-background-bg-deep { background: var(--v2-background-bg-deep) !important; }
/* jako Claude: horní lišta, lišta projektů i panel relací v tmavším tónu, konverzace je světlejší plocha se zaobleným rohem */
body > div > div.bg-background-base, body > div > div.bg-background-base > header,
nav[data-component="sidebar-nav-desktop"], nav[data-component="sidebar-nav-desktop"] .bg-background-base,
[data-component="sidebar-rail"] { background: var(--v2-background-bg-deep) !important; }
nav[data-component="sidebar-nav-desktop"] .border-border-weaker-base { border-color: transparent !important; }
main.bg-background-base { overflow: hidden; border-color: var(--v2-border-border-muted) !important; }
/* zaoblení jen vedle panelu relací (OpenCode ho ukazuje od xl = 1280 px); v úzkém okně panel sahá k okraji */
@media (min-width: 1280px) { main.bg-background-base { border-top-left-radius: 12px; } }

/* konverzace a prompt ve sloupci ~768 px (Claude) místo 800–1000 px */
.md\\:max-w-200 { max-width: min(768px, 100%) !important; }
@media (min-width: 1536px) { .\\32xl\\:max-w-\\[1000px\\] { max-width: min(768px, 100%) !important; } }

/* kód v textu: tichá „pilulka“ v akcentu jako v Claude */
body [data-component="markdown"] :not(pre) > code {
  color: var(--markdown-code) !important;
  background: var(--surface-inset-base);
  border-radius: 5px;
  padding: 1px 5px;
}

/* zpráva uživatele: měkká bublina vpravo jako v Claude */
[data-component="user-message"] [data-slot="user-message-text"] {
  background: var(--surface-raised-base) !important;
  border: 0 !important;
  border-radius: 14px !important;
  padding: 9px 14px !important;
}
[data-component="user-message"] [data-slot="user-message-body"] { background: transparent !important; border: 0 !important; }

/* kroky agenta („Shell“, „Prozkoumáno 2 čtení“) jsou poznámka pod čarou, ne nadpis */
[data-component="tool-part-wrapper"] [data-slot="basic-tool-tool-title"], [data-slot="context-tool-group-label"],
[data-component="tool-part-wrapper"] [data-component="text-shimmer"], [data-slot="context-tool-group-label"] * {
  font-weight: 400 !important;
}
[data-component="tool-part-wrapper"] [data-slot="basic-tool-tool-title"] { color: var(--text-base) !important; }
:has(> [data-slot="context-tool-group-label"]), :has(> [data-slot="context-tool-group-label"]) :not([data-slot="text-shimmer-char-shimmer"]) { color: var(--text-weak) !important; font-weight: 400 !important; }

/* prompt = jedna karta: pole + spodní lišta s agentem a modelem (OpenCode má lištu jako „šuplík“ pod formulářem;
   kartou je jejich společný obal, formulář i lišta jsou uvnitř průhledné) */
[data-component="session-prompt-dock"] div:has(> form) {
  background: var(--surface-raised-base);
  border: 1px solid var(--v2-border-border-base);
  border-radius: 16px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
}
[data-component="session-prompt-dock"] { padding-bottom: 6px !important; }
[data-component="session-prompt-dock"] div:has(> form):focus-within { border-color: var(--v2-border-border-strong); }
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
[data-component="session-prompt-dock"] form ~ div:not([data-zdarma-active]) {
  background: transparent !important;
  border: 0 !important;
  margin-top: -6px !important;
}
[data-component="session-prompt-dock"] form ~ div:not([data-zdarma-active]) > div { padding-top: 2px !important; padding-bottom: 6px !important; }
[data-component="session-prompt-dock"] form + [data-zdarma-active] { margin: 0 14px 4px !important; position: relative; z-index: 11; }
/* tlačítko Odeslat v akcentu Claude */
[data-component="session-prompt-dock"] form button[type="submit"]:not(:disabled) {
  background: var(--czek-accent-strong) !important;
  color: #ffffff !important;
  border-radius: 8px !important;
}
[data-component="session-prompt-dock"] form button[type="submit"]:disabled { background: var(--surface-base-active) !important; color: var(--text-weaker) !important; border-radius: 8px !important; }
[data-component="session-prompt-dock"] form button[type="submit"]:not(:disabled):hover { background: var(--czek-accent) !important; }

/* součty tokenů czek-ai pod hlavičkou relace: ve sloupci konverzace a tlumeně, ne přes celou šířku */
[data-zdarma-limits] {
  box-sizing: border-box;
  width: 100%;
  max-width: 768px;
  margin: 12px auto 20px !important;
  padding: 10px 14px;
  font-size: 12px;
  border: 1px solid var(--v2-border-border-muted);
  border-radius: 12px;
  background: var(--background-weak);
}

/* tlačítka czek-ai v hlavičce: bez rámečku, stejně tichá jako ikony vedle; zapnuté = šedá plocha */
[data-czek-hdr] { gap: 2px !important; }
[data-czek-fc-btn], [data-czek-br-btn] {
  height: 28px !important;
  background: transparent !important;
  box-shadow: none !important;
  border: 0 !important;
  border-radius: 6px !important;
  color: var(--text-weak) !important;
  font-weight: 400 !important;
}
[data-czek-fc-btn]:hover, [data-czek-br-btn]:hover { background: var(--surface-base-hover) !important; color: var(--text-strong) !important; }
[data-czek-fc-btn][aria-pressed="true"], [data-czek-br-btn][aria-pressed="true"] { background: var(--surface-base-active) !important; color: var(--text-strong) !important; }

/* název chatu drží levý okraj textu konverzace */
@media (min-width: 768px) { [data-session-title]:not([data-czek-title-lift]) { padding-inline: 20px !important; } }

/* přepínače v nastavení: OpenCode má tmavý čtvereček na tmavé liště (stav nejde poznat). Jako v Claude: pilulka,
   bílý puntík, zapnuto = akcent */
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
body [data-component="switch"][data-checked] [data-slot="switch-thumb"] { background: #ffffff; transform: translateX(15px); }
body [data-component="switch"][data-disabled] { opacity: 0.5; }

/* výběr textu a fokus v akcentu */
::selection { background: var(--czek-accent-weak); }
:focus-visible { outline-color: var(--czek-accent) !important; }
`;

const LOOK_CSS = `
:root[data-color-scheme="dark"], :root:not([data-color-scheme]) {${DARK}${SYNTAX_DARK}}
:root[data-color-scheme="light"] {${LIGHT}${SYNTAX_LIGHT}}
:root[data-color-scheme="dark"] body:not([data-new-layout]), :root:not([data-color-scheme]) body:not([data-new-layout]) {${SYNTAX_DARK}}
:root[data-color-scheme="light"] body:not([data-new-layout]) {${SYNTAX_LIGHT}}
${LAYOUT}${CHATS_CSS}${SETTINGS_CSS}`;

module.exports = { LOOK_CSS };
