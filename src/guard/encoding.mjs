// Soubory, které nejsou v UTF-8: české exporty z Excelu a starých programů (windows-1250, ISO 8859-2), západní (windows-1252) a UTF-16 z Windows.
// OpenCode je čte jako UTF-8, takže model vidí „Vrta�ka p��klepov�“ a kódování hádá několik kroků (2. 1. 2027, dva běhy ze dvou). Horší je úprava: nástroj
// edit celý soubor uloží i s těmi náhradními znaky a všechny háčky jsou pryč. Tady se text modelu ukáže správně a po úpravě se soubor vrátí do svého kódování.
// CZEK_ENCODING=0 vypne.
import fs from 'node:fs'; import path from 'node:path';
const MAX = 3_000_000, off = () => process.env.CZEK_ENCODING === '0', utf8 = new TextDecoder('utf-8', { fatal: true });
const BINARY = /\.(?:png|jpe?g|gif|webp|ico|bmp|pdf|zip|gz|7z|rar|exe|dll|so|dylib|bin|dat|db|sqlite3?|woff2?|ttf|otf|eot|mp[34]|wav|ogg|webm|mov|avi|class|jar|pyc|wasm|docx|xlsx|pptx|psd|blend)$/i;
const count = (buf, set) => { let n = 0; for (const b of buf) if (set.has(b)) n++; return n; }, S = (...x) => new Set(x);
// bajty, které znamenají české písmeno jen ve středoevropském kódování, a ty, které jsou běžné jen v západním
const CZ = S(0xf8, 0xec, 0xf9, 0xf2, 0xef, 0x9d, 0xd8, 0xcc, 0xd9, 0xcf, 0xd2), WEST = S(0xe0, 0xea, 0xe7, 0xfb, 0xe3, 0xe5, 0xe6, 0xf1, 0xc0, 0xca, 0xc7, 0xd1, 0xc5, 0xc6), MAYBE = S(0xe8, 0xc8), C1 = new Set(Array.from({ length: 32 }, (_, i) => 0x80 + i)), ISO = S(0xb9, 0xbe, 0xbb, 0xa9, 0xae, 0xab);
const central = () => /^(?:cs|sk|pl|hu|sl|hr)\b/i.test(process.env.CZEK_LANG || Intl.DateTimeFormat().resolvedOptions().locale);
function nameOf(buf) {
  const cz = count(buf, CZ), west = count(buf, WEST); let mid = cz > west || (cz === west && (central() || !count(buf, MAYBE)));
  if (!mid) return 'windows-1252'; if (count(buf, C1)) return 'windows-1250';
  let iso = 0; for (let i = 1; i < buf.length - 1; i++) if (ISO.has(buf[i]) && ((buf[i - 1] | 32) >= 97 && (buf[i - 1] | 32) <= 122 || buf[i - 1] >= 0xc0 || (buf[i + 1] | 32) >= 97 && (buf[i + 1] | 32) <= 122)) iso++; // š, ž, ť uprostřed slova
  return iso ? 'iso-8859-2' : 'windows-1250';
}
/** { name, text } u souboru v jiném kódování; null = UTF-8, binární, velký nebo nečitelný. */
export function legacy(file) {
  if (off() || !file || BINARY.test(file)) return null; let buf; try { const st = fs.statSync(file); if (!st.isFile() || !st.size || st.size > MAX) return null; buf = fs.readFileSync(file); } catch { return null; }
  if (buf[0] === 0xff && buf[1] === 0xfe) return { name: 'utf-16le', text: new TextDecoder('utf-16le').decode(buf) };
  if (buf.subarray(0, 8000).includes(0)) return null; try { utf8.decode(buf); return null; } catch { /* není UTF-8 */ }
  let odd = 0; for (const b of buf) if (b < 9 || (b > 13 && b < 32)) odd++; if (odd > buf.length / 200) return null; // řídicí znaky = binární data
  const name = nameOf(buf); return { name, text: new TextDecoder(name).decode(buf) };
}
/** Text souboru pro naše vlastní porovnávání, ať je v jakémkoli kódování. */
export const readText = (file) => legacy(file)?.text ?? fs.readFileSync(file, 'utf8');
const maps = new Map();
/** { buf } nebo { bad: 'znaky, které kódování neumí' }. */
export function encode(text, name) {
  if (name === 'utf-16le') return { buf: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text.replace(/^\uFEFF/, ''), 'utf16le')]) };
  let m = maps.get(name); if (!m) { const all = Uint8Array.from({ length: 128 }, (_, i) => 128 + i), s = [...new TextDecoder(name).decode(all)]; maps.set(name, (m = new Map(s.map((c, i) => [c, 128 + i])))); }
  const out = [], bad = new Set(); for (const c of text.replace(/^\uFEFF/, '')) { const p = c.codePointAt(0); if (p < 128) out.push(p); else if (m.has(c)) out.push(m.get(c)); else bad.add(c); } return bad.size ? { bad: [...bad].slice(0, 8).join(' ') } : { buf: Buffer.from(out) };
}
const PY = { 'windows-1250': 'cp1250', 'windows-1252': 'cp1252', 'iso-8859-2': 'iso8859_2', 'utf-16le': 'utf-16' };
export class Encodings {
  constructor() { this.open = new Map(); this.told = new Set(); }
  /** Před úpravou: soubor dočasně v UTF-8, aby v něm nástroj našel i slova s háčky. Nic se neztratí, ani kdyby se appka zavřela. */
  before(sid, files) {
    this.undo(sid); const list = []; for (const f of files) { const l = legacy(f); if (!l) continue; try { const orig = fs.readFileSync(f); fs.writeFileSync(f, l.text.replace(/^\uFEFF/, '')); list.push({ file: f, name: l.name, orig }); } catch { /* zamčený soubor si ohlásí nástroj */ } }
    if (list.length) this.open.set(sid, list);
  }
  /** Po úpravě: zpátky do původního kódování. → věta, když nový text v tom kódování napsat nejde (pak platí původní soubor). */
  after(sid) {
    const list = this.open.get(sid) || []; this.open.delete(sid); const out = [];
    for (const x of list) { let t; try { t = fs.readFileSync(x.file, 'utf8'); } catch { continue; } const r = encode(t, x.name); try { fs.writeFileSync(x.file, r.buf || x.orig); } catch { continue; }
      if (r.bad) out.push(`NOT SAVED: ${path.basename(x.file)} is a ${x.name} file and that encoding has no ${r.bad}. The file is as it was before. Write the same change without ${[...r.bad].length > 1 ? 'these characters' : 'this character'}.`); }
    return out.join('\n');
  }
  /** Úprava skončila chybou (po ní se `after` nevolá) → původní soubor. */
  undo(sid) { for (const x of this.open.get(sid) || []) try { fs.writeFileSync(x.file, x.orig); } catch { /* zkusí se příště */ } this.open.delete(sid); }
  /** Výstup nástroje read: řádky s náhradními znaky nahradí skutečným textem. → { output, note } nebo null. */
  read(sid, file, output) {
    const o = String(output ?? ''); if (!o.includes('\uFFFD')) return null; const l = legacy(file); if (!l) return null; const lines = l.text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
    const text = o.replace(/^(\s*)(\d+)(: |\| |\t)(.*\uFFFD.*)$/gm, (all, a, n, sep, old) => { const t = lines[n - 1]; return t === undefined ? all : a + n + sep + (t.length > 2000 ? t.slice(0, 2000) + '...' : t); }); return { output: text, note: this.note(sid, file, l) };
  }
  note(sid, file, l = legacy(file)) {
    const k = sid + '|' + file; if (!l || this.told.has(k)) return ''; if (this.told.size > 500) this.told.clear(); this.told.add(k);
    return `czek-ai: ${path.basename(file)} is saved in ${l.name}${/\r\n/.test(l.text) ? ' with CRLF line ends' : ''}, not in UTF-8. You see it decoded. A program has to open it with that encoding (Python: encoding="${PY[l.name]}"${l.name === 'utf-16le' ? '' : `; JavaScript: new TextDecoder("${l.name}")`}). The edit tool keeps the encoding.`;
  }
}
