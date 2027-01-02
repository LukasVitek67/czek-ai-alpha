'use strict';
// Načte se v procesu OmniRoute (`node --require`). Číslo počítače si OmniRoute při každém dotazu na poskytovatele znovu čte z registru přes
// REG.exe a celou dobu stojí: 2. 1. 2027 to bylo 82× za 70 s, dohromady 18 s. Číslo se za běhu nemění, takže stačí přečíst jednou.
const cp = require('child_process'), was = cp.execSync, memo = new Map();
const ID = /^\s*(?:\S*REG(?:\.exe)?["']?\s+QUERY\s+HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\s+\/v\s+MachineGuid|ioreg -rd1 -c IOPlatformExpertDevice|\( cat \/var\/lib\/dbus\/machine-id \/etc\/machine-id)/i;
cp.execSync = function (cmd, o) {
  if (typeof cmd !== 'string' || !ID.test(cmd)) return was.apply(this, arguments);
  const key = cmd + '|' + (o?.encoding || ''); if (!memo.has(key)) memo.set(key, was.apply(this, arguments)); const v = memo.get(key); return Buffer.isBuffer(v) ? Buffer.from(v) : v; // chyba se nepamatuje
};
try { require('module').syncBuiltinESMExports(); } catch { /* starší Node */ }
