'use strict';
// Okna bez horní lišty Windows (uživatel 19. 12.: „profi udělané to nemají“). Obsah sahá až nahoru, systémová
// tlačítka (minimalizovat, maximalizovat, zavřít) leží v pravém horním rohu stránky a kreslí je Windows
// (titleBarOverlay), takže funguje přichytávání oken i dotyk. Za prázdná místa nahoře se okno táhne.
// Linux a macOS mají lištu systému jako dřív. CZEK_FRAME=1 = vrátit klasickou lištu.

const HEIGHT = 40;        // = výška hlavičky OpenCode (h-10)
const STRIP = 34;         // pruh nad obsahem u vlastních oken appky (nastavení, skills, monitor)
const on = () => process.platform === 'win32' && process.env.CZEK_FRAME !== '1';

const RGB = /^rgba?\(\s*(\d{1,3})(?:\.\d+)?[\s,]+(\d{1,3})(?:\.\d+)?[\s,]+(\d{1,3})/;
/** „rgb(31, 30, 29)“ → { color: '#1f1e1d', symbolColor } ; nic jiného než barva neprojde (hodnota jde ze stránky). */
function overlayOf(css, height = HEIGHT) {
  const m = RGB.exec(String(css || '').slice(0, 80));
  if (!m) return null;
  const c = m.slice(1, 4).map((n) => Math.min(255, Number(n)));
  const light = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) > 140;
  return { color: '#' + c.map((n) => n.toString(16).padStart(2, '0')).join(''), symbolColor: light ? '#33322f' : '#d6d4cc', height };
}

/** Volby pro new BrowserWindow. */
const frameOptions = (css, height = HEIGHT) => (on() ? { titleBarStyle: 'hidden', titleBarOverlay: overlayOf(css, height) } : {});

/** Barva tlačítek podle stránky; okno s klasickou lištou se nemění. */
function setOverlay(win, css, height = HEIGHT) {
  const o = on() && win && !win.isDestroyed() ? overlayOf(css, height) : null;
  if (!o || win.__czekOverlay === o.color) return false;
  try { win.setTitleBarOverlay(o); win.__czekOverlay = o.color; return true; } catch { return false; }
}

// --czek-wc = šířka systémových tlačítek (0 na celé obrazovce a tam, kde je kreslí systém).
const WC = ':root { --czek-wc: max(144px, calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw))); } :root:fullscreen { --czek-wc: 0px; }';
const DRAG = (h) => `html::before { content: ''; position: fixed; inset: 0 0 auto 0; height: ${h}px; z-index: -1; pointer-events: none; -webkit-app-region: drag; }`;

/** Okno s OpenCode: jeho hlavička je zároveň titulek okna. Co je klikací a sahá nahoru, se z tažení vyjme. */
const OC_FRAME_CSS = `
${WC}
${DRAG(HEIGHT)}
header :is(button, a, input, select, [role="button"]), [data-czek-hdr], [data-popper-positioner], [role="dialog"], [role="menu"], [role="listbox"], dialog,
[data-czek-settings] :is(button, a, input, select, textarea), [data-czek-br] :is(button, input, iframe), [data-czek-br] .br-grip, [data-czek-fc] :is(button, iframe), [data-czek-fc] .fc-grip { -webkit-app-region: no-drag; }
[data-czek-settings] { -webkit-app-region: none !important; }
/* rolovací plocha nastavení začíná až pod tlačítky okna */
[data-czek-settings] [data-main] { margin-top: ${HEIGHT}px; }
[data-czek-settings] [data-column] { padding-top: 12px !important; }
html:not(.czek-br-open):not(.czek-fc-open) body header:not(main header) { padding-right: var(--czek-wc); box-sizing: border-box; }
/* Docked panels span full height to the top edge (no black strip). Reserve --czek-wc on the right so close × sits left of Windows − □ ×. */
[data-czek-br], [data-czek-fc] { top: 0 !important; }
[data-czek-br] .br-bar, [data-czek-fc] .fc-bar { height: ${HEIGHT}px !important; flex: 0 0 ${HEIGHT}px !important; box-sizing: border-box; padding-right: calc(var(--czek-wc, 144px) + 10px) !important; -webkit-app-region: drag; }
[data-czek-br] .br-bar :is(button, input), [data-czek-fc] .fc-bar button { -webkit-app-region: no-drag !important; app-region: no-drag !important; }
`;

/** Vlastní okna appky: tenký pruh nad obsahem, za který se okno táhne. */
const APP_FRAME_CSS = `
${DRAG(STRIP)}
body { box-sizing: border-box; padding-top: ${STRIP}px !important; }
`;

module.exports = { HEIGHT, STRIP, on, overlayOf, frameOptions, setOverlay, OC_FRAME_CSS, APP_FRAME_CSS };
