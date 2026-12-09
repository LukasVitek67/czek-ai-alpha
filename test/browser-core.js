'use strict';
// Prohlížeč czek-ai (src/browserMain.js + src/browserCdp.js) ve skrytém Electronu proti místní SPA: open, snapshot s refy,
// act (fill/click) s rozdílem a novými požadavky, síť + tvar JSON, screenshot, konzole, eval (i nekonečná smyčka),
// skripty + sourcemapa + hledání + pretty, listenery, breakpoint XHR/text + scope + eval v rámci, cache, detekce
// Cloudflare výzvy, blok file:. Dočasná data (userData + projekt), žádné okno.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const electron = require('electron'); // cesta k binárce

// Linux: Electron vyžaduje SUID sandbox helper (root:root, mode 4755), jinak FATAL "The SUID sandbox helper
// binary was found, but is not configured correctly" a padá before startu (tady: uid 1000, mode 755). Test
// otevírá jen místní testovací SPA (127.0.0.1) s dočasnými daty, žádný nespolehlivý obsah → --no-sandbox je v pořádku.
// Bez DISPLAY/WAYLAND_DISPLAY Electron naWaylandu visí při startu (IT 65, keysync) → headless ozone platforma.
// Na Windows ani na Linuxu s nakonfigurovaným helperem se nic nepřidává (zdrojáky se chovají jako dřív).
const extraFlags = [];
if (process.platform === 'linux') {
  const helper = path.join(path.dirname(electron), 'chrome-sandbox');
  let suidOk = false;
  try { const st = fs.statSync(helper); suidOk = st.uid === 0 && (st.mode & 0o7777) === 0o4755; } catch { /* helper chybí */ }
  if (!suidOk) extraFlags.push('--no-sandbox');
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) extraFlags.push('--ozone-platform=headless');
}

const r = spawnSync(electron, [...extraFlags, path.join(__dirname, 'browser-core-main.js')], { stdio: 'inherit', timeout: 300000, env: { ...process.env, ZDARMA_HIDDEN: '1', ELECTRON_ENABLE_LOGGING: '' } });
process.exit(r.status == null ? 1 : r.status);
