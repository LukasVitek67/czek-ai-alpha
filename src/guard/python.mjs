// `python3` ve Windows. Modely ho píšou po linuxovém zvyku, instalátor Pythonu ale přidá jen `python` a pod `python3` zůstane zástupce obchodu
// („Python was not found; run without arguments to install from the Microsoft Store“). V chatech uživatele tak selhalo 17 z 22 takových příkazů
// (2. 1. 2027), model pak zkouší, co v počítači je. Příkazy agenta proto mají v PATH první složku, kde `python3` a `pip3` spustí ten Python, který tu je.
// Když žádný není, řekne se to jednou větou místo odkazu do obchodu. Mění se jen prostředí příkazů agenta. CZEK_PYTHON3=0 vypne.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
const ok = (exe, args) => new Promise((r) => { try { execFile(exe, args, { timeout: 6000, windowsHide: true, encoding: 'utf8' }, (e, out, err) => r(!e && /^Python \d/.test((out || err || '').trim()))); } catch { r(false); } });
const find = (name, PATH) => String(PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d.replace(/^"|"$/g, ''), name + '.exe')).filter((f) => { try { fs.lstatSync(f); return true; } catch { return false; } });
/** Cesta ke složce se zástupci, nebo null, když je `python3` v pořádku. */
export async function python3Dir({ PATH = process.env.PATH || process.env.Path, dir = path.join(os.tmpdir(), 'czek-run', 'bin'), works = ok, platform = process.platform } = {}) {
  if (platform !== 'win32' || process.env.CZEK_PYTHON3 === '0') return null;
  for (const f of find('python3', PATH)) if (await works(f, ['--version'])) return null;
  let real = null; for (const f of find('python', PATH)) if (await works(f, ['--version'])) { real = f; break; }
  if (!real) for (const f of find('py', PATH)) if (await works(f, ['-3', '--version'])) { real = f + '" "-3'; break; }
  const sh = (body) => '#!/bin/sh\n' + body + '\n', none = sh('echo "Python is not installed on this computer. Write the script in Node.js instead (node is here); do not install Python without asking the user." >&2; exit 127');
  const files = real ? { python3: sh(`exec "${real.replace(/\\/g, '/')}" "$@"`), pip3: sh(`exec "${real.replace(/\\/g, '/')}" -m pip "$@"`), ...(/"-3$/.test(real) ? { python: sh(`exec "${real.replace(/\\/g, '/')}" "$@"`) } : {}) } : { python3: none, python: none, pip3: none, pip: none };
  fs.mkdirSync(dir, { recursive: true }); for (const n of ['python3', 'python', 'pip3', 'pip']) { const f = path.join(dir, n); if (!files[n]) { fs.rmSync(f, { force: true }); continue; } let old = ''; try { old = fs.readFileSync(f, 'utf8'); } catch { /* ještě není */ } if (old !== files[n]) fs.writeFileSync(f, files[n], { mode: 0o755 }); }
  return dir;
}
let ready = null;
/** Prostředí příkazu: složka se zástupci na začátek PATH. První volání počká nejvýš 4 s. */
export async function withPython3(env) {
  ready ??= python3Dir().catch(() => null); const dir = await Promise.race([ready, new Promise((r) => setTimeout(r, 4000, null).unref?.())]); if (!dir) return;
  const key = ['PATH', 'Path'].find((k) => env[k] != null) || Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'PATH', now = env[key] ?? process.env[key] ?? ''; if (!now.startsWith(dir)) env[key] = dir + path.delimiter + now;
}
