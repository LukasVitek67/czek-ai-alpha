// Syntaxe souboru hned po úpravě: JavaScript a TypeScript (parser Bunu, ve kterém OpenCode běží: 0,1 až 5 ms), JSON a Python.
// 1. 1. 2027, Nemotron Lightning v úloze „program“: úprava nechala v souboru `data.replace(/^\uFEFF/ '')` bez čárky, odpověď zněla „Edit applied
// successfully“ a model na to přišel až dalším čtením a přepsáním celého souboru. Překladač se dosud pouštěl jen u Rustu a u TypeScriptu
// s nastaveným projektem (autocheck.mjs). CZEK_SYNTAX=0 vypne.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
const LOADER = { '.js': 'jsx', '.mjs': 'jsx', '.cjs': 'jsx', '.jsx': 'jsx', '.ts': 'ts', '.mts': 'ts', '.cts': 'ts', '.tsx': 'tsx' }, MAX = 600_000;
// co parser Bunu neumí nebo co není chyba: staré komentáře HTML, Flow, šablony ({{ }}, <% %>) a příkaz return na nejvyšší úrovni (Node ho v CommonJS dovolí)
const ODD = /not implemented yet|Unsupported syntax|Top-level return|legacy|strict mode/i, TEMPLATE = /<%[=\-_ ]|\{%-? |\{\{[#/>!]?\s*[\w.]+\s*\}\}|@flow\b/;
const clip = (s) => { const t = String(s || '').trimEnd(); return t.length > 160 ? t.slice(0, 160) + '…' : t; };
function script(text, loader) {
  const B = globalThis.Bun; if (!B?.Transpiler || TEMPLATE.test(text)) return undefined;
  try { new B.Transpiler({ loader }).transformSync(text); return null; } catch (e) { const x = (e?.errors || [e])[0], p = x?.position; return !x?.message || !p || ODD.test(x.message) ? undefined : { line: p.line, message: x.message, text: clip(p.lineText) }; }
}
function json(text, file) {
  const name = path.basename(file); if (/^(?:tsconfig|jsconfig|\.|deno|devcontainer|turbo|angular|nx|settings|launch|tasks|keybindings)|\.code-/i.test(name) || TEMPLATE.test(text) || !text.trim()) return undefined;
  const t = text.replace(/^\uFEFF/, ''); try { JSON.parse(t); return null; } catch (e) {
    const bare = t.replace(/("(?:\\.|[^"\\\n])*")|\/\/[^\n]*|\/\*[^]*?\*\//g, (m, s) => s || ''); if (bare !== t && name !== 'package.json') return undefined; // JSON s komentáři
    const at = /position (\d+)/.exec(e.message); let line = at ? t.slice(0, +at[1]).split('\n').length : 0; if (!line && globalThis.Bun?.Transpiler) { const s = script(`(${t}\n)`, 'js'); line = s?.line || 0; }
    return { line, message: String(e.message).replace(/ in JSON at position.*$/, ''), text: line ? clip(t.split('\n')[line - 1]) : '' };
  }
}
let python; // skutečný Python, ne zástupce z Microsoft Store (ten otevírá obchod)
function findPython(file) {
  const exe = process.platform === 'win32' ? ['python.exe', 'py.exe'] : ['python3', 'python'];
  for (let d = path.dirname(file), i = 0; i < 6; i++, d = path.dirname(d)) for (const v of ['.venv', 'venv']) { const p = path.join(d, v, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'); if (fs.existsSync(p)) return p; }
  return (python ??= (process.env.PATH || process.env.Path || '').split(path.delimiter).filter((d) => d && !/WindowsApps/i.test(d)).flatMap((d) => exe.map((e) => path.join(d, e))).find((p) => { try { return fs.statSync(p).size > 0; } catch { return false; } }) || '');
}
// Python k tomu najde jména, která v souboru nikdo nezavedl ani neimportoval (chybějící import): program na nich spadne, až na ten řádek dojde, a testy
// tam dojít nemusí. Z 1 800 souborů hotových knihoven to ohlásilo 7, z toho 5 skutečných chyb (2. 1. 2027).
const PY = `import sys,warnings;warnings.simplefilter("ignore")
def say(s): sys.stdout.buffer.write(s.encode("utf-8"))
b=open(sys.argv[1],"rb").read()
try: compile(b,"f","exec",0,True)
except SyntaxError as e: say("%d\\t%s\\t%s"%(e.lineno or 0,e.msg,(e.text or "").rstrip())); sys.exit()
except ValueError: sys.exit()
try:
  import ast,symtable,builtins
  names={}
  for n in ast.walk(ast.parse(b)):
    if isinstance(n,ast.ImportFrom) and any(a.name=="*" for a in n.names): sys.exit()
    if isinstance(n,ast.Name):
      if n.id in ("exec","globals","locals","vars"): sys.exit()
      if isinstance(n.ctx,ast.Load): names[n.id]=min(names.get(n.id,10**9),n.lineno)
  top=symtable.symtable(b.decode("utf-8-sig"),"f","exec"); bad=set()
  have=set(dir(builtins))|set("unicode long xrange raw_input basestring unichr reduce file cmp execfile reload buffer intern WindowsError reveal_type get_ipython display _".split())
  def walk(t):
    for s in t.get_symbols():
      if (t is top or s.is_global()) and (s.is_assigned() or s.is_imported() or s.is_namespace()): have.add(s.get_name())
      if s.is_referenced() and (t is top or s.is_global()): bad.add(s.get_name())
    for c in t.get_children(): walk(c)
  walk(top)
  u=sorted((names[n],n) for n in bad-have if n in names and not n.startswith("__"))
  if u: say("U\\t"+"\\t".join("%d %s"%x for x in u[:6]))
except (SyntaxError,ValueError,RecursionError,AttributeError): pass`;
function py(file) {
  const exe = findPython(file); if (!exe) return undefined;
  return new Promise((ok) => { let out = '', c; const t = setTimeout(() => { c?.kill(); ok(undefined); }, 4000); try { c = spawn(exe, ['-I', '-c', PY, file], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { clearTimeout(t); return ok(undefined); }
    const b = []; c.stdout.on('data', (d) => b.push(d)); c.on('error', () => { clearTimeout(t); ok(undefined); }); c.on('close', (code) => { clearTimeout(t); out = Buffer.concat(b).toString('utf8'); if (code !== 0) return ok(undefined); if (!out) return ok(null); const [l, m, ...x] = out.split('\t'); if (l === 'U') return ok({ unknown: [m, ...x].map((s) => ({ line: parseInt(s, 10), name: s.replace(/^\d+ /, '') })) }); ok(/print|exec/.test(m) && /parenthes/i.test(m) ? undefined : { line: +l, message: m, text: clip(x.join('\t')) }); }); });
}
/** → null (v pořádku), { line, message, text } (chyba), { unknown: [{ line, name }] } (Python: nikde nezavedená jména), undefined (neumíme nebo nechceme posoudit). */
export async function syntaxOf(file) {
  const ext = path.extname(String(file || '')).toLowerCase(); if (process.env.CZEK_SYNTAX === '0' || !(LOADER[ext] || ext === '.json' || ext === '.py') || /[\\/](?:node_modules|vendor|dist|build)[\\/]|\.min\.|\.d\.[cm]?ts$/i.test(file)) return undefined;
  let text; try { if (fs.statSync(file).size > MAX) return undefined; text = fs.readFileSync(file, 'utf8'); } catch { return undefined; } if (/^\.{1,2}\/\S+\s*$/.test(text)) return undefined; // symlink z Gitu uložený na Windows jako text
  return ext === '.json' ? json(text, file) : ext === '.py' ? py(file) : script(text, LOADER[ext]);
}
export class Syntax {
  constructor() { this.bad = new Map(); this.named = new Set(); }
  /** Věta k úpravě, nebo ''. Po opravě jednou řekne, že je soubor zase v pořádku: úpravy z jedné odpovědi jdou po sobě a první může být rozbitá jen na chvíli. */
  async note(sid, file) {
    const r = await syntaxOf(file).catch(() => undefined), k = sid + '|' + path.resolve(String(file)).toLowerCase(), name = path.basename(String(file)); if (r === undefined) return '';
    if (r?.unknown) { const was = this.bad.delete(k) ? `czek-ai: ${name} parses again.\n` : '', neu = r.unknown.filter((u) => !this.named.has(k + '|' + u.name)); if (this.named.size > 2000) this.named.clear(); neu.forEach((u) => this.named.add(k + '|' + u.name));
      return was + (neu.length ? `czek-ai: nothing in ${name} defines or imports ${neu.map((u) => `\`${u.name}\` (line ${u.line})`).join(', ')}. Python raises NameError when that line runs, and the tests may never reach it. Add the import or the definition, unless your next edit already does.` : ''); }
    if (!r) return this.bad.delete(k) ? `czek-ai: ${name} parses again.` : ''; if (this.bad.size > 300) this.bad.delete(this.bad.keys().next().value); this.bad.set(k, r);
    return `czek-ai: ${name} now has a syntax error${r.line ? ` on line ${r.line}` : ''}: ${r.message}${r.text.trim() ? `\n${r.line}: ${r.text}` : ''}\nFix this line before you run anything; the rest of the file is as you wrote it.`;
  }
}
