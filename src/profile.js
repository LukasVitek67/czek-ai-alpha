'use strict';
// Jméno a fotka pro tlačítko Profil: napoprvé z účtu počítače (uživatel 10. 12.), jméno jde v nastavení přepsat.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { windowsHide: true, timeout: 10000 }, (e, out) => resolve(e ? '' : String(out))));
const dataUrl = (file) => {
  try {
    const b = fs.readFileSync(file);
    if (!b.length || b.length > 1024 * 1024) return '';
    return `data:${b[0] === 0x89 ? 'image/png' : 'image/jpeg'};base64,${b.toString('base64')}`;
  } catch { return ''; }
};

async function accountPicture() {
  if (process.platform !== 'win32') return dataUrl(path.join(os.homedir(), '.face'));
  // Windows drží fotku účtu v registru pod SID uživatele
  // plná cesta: v PATH z Git Bash je jiný whoami, který /user nezná
  const sys = (n) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', n);
  const sid = (await run(sys('whoami.exe'), ['/user', '/fo', 'csv', '/nh'])).match(/S-1-[0-9-]+/)?.[0];
  if (!sid) return '';
  const out = await run(sys('reg.exe'), ['query', `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AccountPicture\\Users\\${sid}`, '/v', 'Image96']);
  const file = out.match(/Image96\s+REG_SZ\s+(.+?)\s*$/m)?.[1];
  return file ? dataUrl(file) : '';
}

function accountName() {
  try { return os.userInfo().username; } catch { return ''; }
}

let picture = null;
async function profile(settings) {
  if (!picture) picture = accountPicture();
  const auto = accountName();
  return { name: settings.profileName || auto, custom: settings.profileName || '', auto, picture: await picture };
}

module.exports = { profile, accountName };
