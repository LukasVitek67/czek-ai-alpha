'use strict';
// Sdílené startovací argumenty pro Electron testy spouštěté ze zdrojáků (dřív byl --no-sandbox jen v keysync).
// Na Linuxu nemá čerstvý checkout node_modules/electron/dist/chrome-sandbox oprávnění root:root 4755 a Electron
// bez --no-sandbox spadne už při startu (FATAL setuid_sandbox_host, prázdný stdout). Týká se to jen běhu z
// node_modules; sestavená appka (APP_EXE) má sandbox správně zabalený, takže se jí flag nepřidává. Ve testu
// (cizí profil, skryté UI) --no-sandbox nevadí. Na Windows se flag nepřidává (process.platform != 'linux').
function srcArgs(args) {
  return process.platform === 'linux' ? ['--no-sandbox', ...args] : args;
}

module.exports = { srcArgs };