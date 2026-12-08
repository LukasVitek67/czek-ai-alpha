'use strict';
// Sdílené startovací argumenty pro Electron testy spouštěté ze zdrojáků (dřív byl --no-sandbox jen v keysync).
// Na Linuxu nemá čerstvý checkout node_modules/electron/dist/chrome-sandbox oprávnění root:root 4755 a Electron
// bez --no-sandbox spadne už při startu (FATAL setuid_sandbox_host, prázdný stdout). Týká se to jen běhu z
// node_modules; sestavená appka (APP_EXE) má sandbox správně zabalený, takže se jí flag nepřidává. Ve testu
// (cizí profil, skryté UI) --no-sandbox nevadí. Na Windows se flag nepřidává (process.platform != 'linux').
// Bez DISPLAY (headless Linux, např. smyčka bez Xvfb) přidá --ozone-platform=headless – Electron 43 na tomto
// PC běží headless i bez něj (probe 2026-12-06), flag to jen dělá explicitním a zajistí to i na jiném
// headless Linuxu. S DISPLAY se flag nepřidává (měřeno IT 8: probe + app-start-time procházejí headless).
// Headless přidá i --enable-unsafe-swiftshader: nový Chromium bez GPU process vypne software-WebGL
// (SwiftShader), dokud si ho test výslovně nepovolí (měřeno IT 16, 2026-12-07: headless Electron bez flagu
// vrátí NO WEBGL CONTEXT, s flagem WebGL OK). Plátno (FigCraft, eframe/wasm) WebGL potřebuje → bez flagu se
// nespustí (test/app-design.js: „the canvas did not start in time“). Na Windows se nepřidává (return výše).
function srcArgs(args) {
  if (process.platform !== 'linux') return args;
  const headless = process.env.DISPLAY ? [] : ['--ozone-platform=headless', '--enable-unsafe-swiftshader'];
  return ['--no-sandbox', ...headless, ...args];
}

module.exports = { srcArgs };