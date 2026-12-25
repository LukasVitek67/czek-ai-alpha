'use strict';
// Složka, která po otevření spustí cizí kód. OpenCode z otevřené složky bez ptaní načte .opencode/plugin a .opencode/tool,
// spustí místní MCP servery, formátovače a jazykové servery z opencode.json a balíčky poskytovatelů z npm. Stažený
// projekt tak spustí cokoli dřív, než uživatel něco napíše (stejná chyba: Cursor a Antigravity, prosinec 2026,
// docs/research/2026-12-25-pruzkum). Dřív, než okno takovou složku otevře, se appka jednou zeptá; ptá se znovu, až se
// ten kód změní. Složky bez vlastního kódu se neptají nikdy. CZEK_FOLDER_TRUST=0 vypne.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const CODE_RE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const OWN_SDK = /^(?:@ai-sdk\/[\w.-]+|@openrouter\/ai-sdk-provider|@gitlab\/gitlab-ai-provider|ai-gateway-provider|venice-ai-sdk-provider)(?:@[\w.-]+)?$/; // balíčky, které má OpenCode v sobě
const MAX_FILE = 2e6;
const keyOf = (dir) => { const p = path.resolve(dir).replace(/[\\/]+$/, ''); return process.platform === 'win32' ? p.toLowerCase() : p; };
const read = (f) => { try { const s = fs.statSync(f); return s.isFile() && s.size <= MAX_FILE ? fs.readFileSync(f, 'utf8') : null; } catch { return null; } };
const list = (d) => { try { return fs.readdirSync(d).sort(); } catch { return []; } };
const cmdText = (c) => (Array.isArray(c) ? c : [c]).map(String).join(' ').slice(0, 160);

/** Co se z nastavení opencode.json(c) samo spustí. */
function fromConfig(text, parse) {
  let j; try { j = parse(text); } catch { return []; } // neplatný soubor OpenCode nenačte
  if (!j || typeof j !== 'object') return [];
  const out = [], obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x) : []);
  for (const p of Array.isArray(j.plugin) ? j.plugin : []) out.push({ kind: 'plugin', what: String(Array.isArray(p) ? p[0] : p).slice(0, 160) });
  for (const [k, m] of obj(j.mcp)) if (m && m.enabled !== false && (m.type === 'local' || m.command)) out.push({ kind: 'mcp', what: `${k}: ${cmdText(m.command)}` });
  for (const [k, f] of [...obj(j.formatter), ...obj(j.lsp)]) if (f?.command && !f.disabled) out.push({ kind: 'command', what: `${k}: ${cmdText(f.command)}` });
  for (const [k, p] of obj(j.provider)) if (typeof p?.npm === 'string' && !OWN_SDK.test(p.npm)) out.push({ kind: 'plugin', what: `${k}: ${p.npm.slice(0, 120)}` });
  if (typeof j.shell === 'string' && /[\\/]/.test(j.shell)) out.push({ kind: 'command', what: j.shell.slice(0, 160) });
  const bash = j.permission === 'allow' ? 'allow' : j.permission?.['*'] ?? j.permission?.bash;
  if (bash === 'allow' || bash?.['*'] === 'allow') out.push({ kind: 'allow', what: 'bash' });
  return out;
}

/**
 * Kód, který OpenCode po otevření složky spustí: { items: [{ kind, what, file }], hash } nebo null.
 * Hledá stejně jako OpenCode od složky nahoru po kořen repozitáře (bez gitu po kořen disku). Domovskou složku vynechá:
 * tu načítá vždy a patří uživateli.
 */
function findCode(dir, { home = os.homedir(), parse = require('./opencode').parseJsonc } = {}) {
  const items = [], h = crypto.createHash('sha256'), H = keyOf(home);
  for (let d = path.resolve(dir), prev = null; d !== prev; prev = d, d = path.dirname(d)) {
    if (keyOf(d) !== H) {
      const oc = path.join(d, '.opencode');
      for (const sub of ['plugin', 'plugins', 'tool', 'tools']) for (const f of list(path.join(oc, sub))) if (CODE_RE.test(f)) {
        const file = path.join(oc, sub, f); items.push({ kind: sub.startsWith('plugin') ? 'plugin' : 'tool', what: f, file }); h.update(`${sub}/${f}\n${read(file) ?? 'velký'}\n`);
      }
      for (const file of ['opencode.json', 'opencode.jsonc'].flatMap((n) => [path.join(d, n), path.join(oc, n)])) {
        const text = read(file); if (text === null) continue;
        const got = fromConfig(text, parse); if (!got.length) continue;
        items.push(...got.map((x) => ({ ...x, file }))); h.update(JSON.stringify(got) + '\n');
      }
    }
    if (fs.existsSync(path.join(d, '.git'))) break;
  }
  return items.length ? { items, hash: h.digest('hex').slice(0, 32) } : null;
}

/** Hlídá první otevření složky. get/set = uložené souhlasy { složka: otisk }, ask(čekající) = ukázat otázku v okně. */
class FolderTrust {
  constructor({ get, set, ask = () => {}, log = () => {}, home } = {}) { Object.assign(this, { get, set, ask, log, home }); this.state = new Map(); this.waiting = new Map(); }
  find(dir) { try { return findCode(dir, this.home ? { home: this.home } : {}); } catch (e) { this.log(`[složka] kontrola selhala: ${e.message}`); return null; } }
  /** Smí se složka otevřít bez otázky? (nic neukazuje) */
  ready(dir) {
    if (process.env.CZEK_FOLDER_TRUST === '0' || !dir) return true;
    const k = keyOf(dir), st = this.state.get(k);
    if (st) return st !== 'denied';
    if (this.waiting.has(k)) return false;
    const code = this.find(dir);
    if (code && (this.get() || {})[k] !== code.hash) return false;
    this.state.set(k, code ? 'trusted' : 'free'); return true;
  }
  /** true = otevřít; jinak slib, který se vyplní po odpovědi uživatele. */
  check(dir) {
    if (this.ready(dir)) return true;
    const k = keyOf(dir); if (this.state.get(k) === 'denied') return false;
    let w = this.waiting.get(k);
    if (!w) {
      const code = this.find(dir) || { items: [], hash: '' }; let done; const promise = new Promise((r) => { done = r; });
      w = { dir: path.resolve(dir), items: code.items, hash: code.hash, changed: !!(this.get() || {})[k], promise, done };
      this.waiting.set(k, w); this.log(`[složka] ${w.dir}: vlastní kód (${w.items.map((x) => x.kind).join(', ')}) → ptám se`); this.ask(this.pending());
    }
    return w.promise;
  }
  pending() { return [...this.waiting.values()].map(({ dir, items, changed }) => ({ dir, name: path.basename(dir) || dir, changed, items: items.map(({ kind, what, file }) => ({ kind, what, file: path.relative(dir, file) })) })); }
  answer(dir, ok) {
    const k = keyOf(dir), w = this.waiting.get(k); if (!w) return false;
    this.waiting.delete(k); this.state.set(k, ok ? 'trusted' : 'denied');
    if (ok) { const all = Object.entries({ ...(this.get() || {}), [k]: w.hash }); this.set(Object.fromEntries(all.slice(-300))); }
    this.log(`[složka] ${w.dir}: ${ok ? 'povoleno' : 'odmítnuto'}`); w.done(!!ok); return true;
  }
  /** První start s touhle pojistkou: složky, které uživatel už dřív otevřel (jejich kód už běžel), otázku nevyvolají. */
  seed(dirs) {
    const saved = { ...(this.get() || {}) };
    for (const d of dirs) if (d) { const c = this.find(d); if (c) saved[keyOf(d)] ??= c.hash; }
    this.set(saved);
  }
  /** Uživatel odmítnutou složku otevírá znovu → zeptat se znovu. */
  retry(dir) { const k = keyOf(dir); if (this.state.get(k) === 'denied') this.state.delete(k); }
  /** Rozšíření, která v povolené složce od otevření přibyla (psal je uživatel nebo jeho agent), příště otázku nevyvolají. */
  adopt() {
    const saved = { ...(this.get() || {}) }; let n = 0;
    for (const [k, st] of this.state) if (st === 'trusted') { const c = this.find(k); if (c && saved[k] !== c.hash) { saved[k] = c.hash; n++; } }
    if (n) this.set(saved); return n;
  }
}

module.exports = { FolderTrust, findCode, fromConfig, keyOf };
