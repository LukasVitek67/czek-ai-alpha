'use strict';
// Test Web AI engine (src/webai/engine.js) proti falešným chat webům ve skrytém Electronu.
// Stejné ovládání jako test/browser-core.js: dočasná data, žádné okno, Linux headless + --no-sandbox bez SUID helpera.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const electron = require('electron');

const extraFlags = [];
if (process.platform === 'linux') {
  const helper = path.join(path.dirname(electron), 'chrome-sandbox');
  let suidOk = false;
  try { const st = fs.statSync(helper); suidOk = st.uid === 0 && (st.mode & 0o7777) === 0o4755; } catch { /* helper chybí */ }
  if (!suidOk) extraFlags.push('--no-sandbox');
  // Vždy headless ozone: test je skrytý a display server nepotřebuje. Když je DISPLAY/WAYLAND nastavený,
  // ale rozbitý nebo nedosažitelný (soudcově prostředí smyček), Electron by se na X11 zasekl a test by
  // spal timeout (IT 2: tests.json FAIL). Headless tu prochází i s nastaveným DISPLAY (IT 3, měřeno).
  extraFlags.push('--ozone-platform=headless');
}

const r = spawnSync(electron, [...extraFlags, path.join(__dirname, 'webai-engine-main.js')], { stdio: 'inherit', timeout: 60000, env: { ...process.env, ZDARMA_HIDDEN: '1', ELECTRON_ENABLE_LOGGING: '' } });
process.exit(r.status == null ? 1 : r.status);