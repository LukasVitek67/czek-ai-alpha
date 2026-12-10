// Chat synchronizovaný z jiného počítače (src/sync.js zapíše do souboru, odkud přišel) → agent to musí vědět,
// jinak počítá se soubory, cestami a běžícími procesy, které tady nejsou.
import { readFileSync } from 'node:fs';

export function originNote(sessionID, file, here = { id: process.env.CZEK_DEVICE_ID, name: process.env.CZEK_DEVICE_NAME }) {
  if (!file) return '';
  let o;
  try { o = JSON.parse(readFileSync(file, 'utf8'))[sessionID]; } catch { return ''; }
  if (!o?.device?.id || o.device.id === here.id) return '';
  return [
    `NOTE: earlier messages of this conversation were made on ANOTHER computer ("${o.device.name}", id ${o.device.id}, ${o.device.platform}).`,
    `You are now on "${here.name || 'unknown'}" (id ${here.id || 'unknown'}).`,
    o.directory ? `The project folder there was ${o.directory}.` : '',
    'Files, paths, installed programs and running processes mentioned earlier may not exist here. Check before you rely on them.',
  ].filter(Boolean).join(' ');
}
