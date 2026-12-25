// Co z chatu vzešlo a dá se otevřít: aplikace (.exe), stránka (.html), dokument, běžící http://localhost.
// Uživatel se na cestu k výsledku ptal ve skutečných chatech 3.–23. 12. 2026 dvanáctkrát („path?“, „path to the .exe“),
// agent ji v závěru většinou nenapsal. Bere se z historie relace, žádný dotaz na model.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { isInternalPrompt } = require('./guard/task-kind.cjs');

const APP = /\.(?:exe|msi|appimage)$/i;
const PAGE = /\.html?$/i;
const DOC = /\.(?:pdf|docx|pptx|xlsx|csv|png|jpe?g|gif|svg|mp4|webm|stl|step|3mf|zip|vsix|apk)$/i;
const kindOf = (f) => (APP.test(f) ? 'app' : PAGE.test(f) ? 'page' : DOC.test(f) ? 'doc' : '');
const WRITE = new Set(['write', 'edit', 'multiedit', 'apply_patch', 'patch', 'site_start', 'game_start', 'clone_site', 'design']);
const WEB_SRC = /\.(?:css|js|mjs|jsx|tsx?|json|svg|webp|png|jpe?g)$/i;
// programy, které agent jen používá, a pomocné soubory
const FOREIGN = /[\\/](?:node_modules|\.git|\.cargo|\.rustup|Program Files(?: \(x86\))?|Windows|AppData|\.config|\.claude|\.czek|\.vscode|deps|incremental)[\\/]/i;
const SCRATCH = /[\\/](?:\.?tmp|temp|tests?|fixtures|coverage|win-unpacked)[\\/]|(?:^|[\\/])(?:test|tmp|debug|setup-)[^\\/]*$/i;
const BUILD_DIR = /[\\/]target[\\/](?:[^\\/]+[\\/])?(?:release|debug)[\\/]/i;
const MAX_BACK = 12; // tolik zadání zpět se hledá, když poslední tah nic k otevření nezměnil („path?“)

const real = (m) => m?.info?.role === 'user' && (m.parts || []).some((p) => (p.type === 'text' && !p.synthetic && (p.text || '').trim() && !isInternalPrompt(p.text)) || p.type === 'file');

/** Cesta tak, jak ji napsal agent (i /c/Users/… a file:///) → absolutní cesta tohoto systému. */
function toPath(raw, dir) {
  let f = String(raw || '').trim().replace(/^file:\/{2,3}/i, '').replace(/^['"`(<]+|['"`)>,;:.]+$/g, '');
  if (!f) return '';
  try { if (/%[0-9a-f]{2}/i.test(f)) f = decodeURIComponent(f); } catch {}
  if (process.platform === 'win32') f = f.replace(/^\/([a-z])\//i, (m, d) => `${d.toUpperCase()}:/`).replace(/^\/([a-z]:)/i, '$1');
  if (f.startsWith('~/')) f = path.join(os.homedir(), f.slice(2));
  return path.resolve(dir || '.', f);
}

const EXT = '(?:exe|msi|appimage|html?|pdf|docx|pptx|xlsx|csv|png|jpe?g|gif|svg|mp4|webm|stl|step|3mf|zip|vsix|apk)';
/** Cesty v textu: v uvozovkách/zpětných apostrofech (i s mezerami), absolutní bez uvozovek a holá jména. */
function pathsIn(text) {
  const out = [];
  let t = String(text || '');
  t = t.replace(new RegExp('(["\'`])([^"\'`\\n]{1,300}?\\.' + EXT + ')\\1', 'gi'), (m, q, f) => { out.push(f); return ' '; });
  t = t.replace(new RegExp('(?:[a-z]:[\\\\/]|/[a-z]/|~/)[^"\'`\\n<>|*?:]{1,280}?\\.' + EXT + '(?!\\w|\\.\\w)', 'gi'), (m) => { out.push(m); return ' '; });
  for (const m of t.matchAll(new RegExp('[\\w.@\\-\\\\/áčďéěíňóřšťúůýž]+\\.' + EXT + '(?!\\w|\\.\\w)', 'gi'))) out.push(m[0]);
  return out;
}

/** Stránka, která jde otevřít dvojklikem (ne vstup Vite/Reactu, ten bez serveru zůstane prázdný). */
function opensAlone(file) {
  try {
    const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(65536); const n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd);
    return !/<script[^>]+type=["']module["'][^>]+src=["']\/|<script[^>]+src=["']\/(?:src|@vite)\/|%PUBLIC_URL%/i.test(b.toString('utf8', 0, n));
  } catch { return false; }
}
const ASSET = /[\\/](?:assets?|icons?|images?|img|public|static|fonts?)[\\/]/i; // obrázky, ze kterých se stránka skládá, nejsou výsledek
function pageFor(file, dir) {
  const root = path.resolve(dir);
  for (let d = path.dirname(file), i = 0; i < 4; i++, d = path.dirname(d)) {
    const rel = path.relative(root, d);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return '';
    const f = path.join(d, 'index.html');
    if (fs.existsSync(f)) return f;
    if (!rel) return '';
  }
  return '';
}

/** Kandidáti jednoho tahu: cesta → váha. Pořadí zpráv = čas, pozdější stejné váhy vyhrává. */
function turnResults(msgs, dir) {
  const got = new Map(); let order = 0;
  const add = (raw, w) => {
    const f = toPath(raw, dir), kind = kindOf(f);
    if (!kind) return;
    const key = f.toLowerCase(), old = got.get(key);
    got.set(key, { path: f, kind, w: Math.max(old?.w || 0, w) + (old && old.w !== w ? 0.5 : 0), n: ++order });
  };
  const urls = new Map();
  let last = '';
  for (const m of msgs) {
    if (m?.info?.role !== 'assistant' || m.info.summary) continue;
    for (const p of m.parts || []) {
      if (p.type === 'text' && !p.synthetic && (p.text || '').trim()) last = p.text;
      if (p.type !== 'tool' || p.state?.status !== 'completed') continue;
      const inp = p.state.input || {}, out = String(p.state.output || '').slice(0, 20000);
      if (WRITE.has(p.tool)) {
        const files = [inp.filePath, inp.path, inp.file].filter((x) => typeof x === 'string');
        for (const f of String(inp.patchText || '').matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) files.push(f[1]);
        for (const f of files) {
          if (kindOf(f)) add(f, 2);
          if (WEB_SRC.test(f)) { const page = pageFor(toPath(f, dir), dir); if (page) add(page, 1.5); }
        }
        if (/^(?:site_start|game_start|clone_site)$/.test(p.tool)) for (const f of pathsIn(out)) if (PAGE.test(f)) add(f, 1.5);
      } else if (p.tool === 'bash') {
        const cmd = String(inp.command || '');
        const cwd = toPath(cmd.match(/(?:^|&&\s*|;\s*)cd\s+(?:"([^"]+)"|'([^']+)'|(\S+))/)?.slice(1).find(Boolean) || inp.workdir || dir, dir);
        for (const f of pathsIn(cmd)) if (APP.test(f)) add(toPath(f, cwd), 1); // sestavení, kopie na místo, spuštění
        for (const f of pathsIn(out.slice(-6000))) if (APP.test(f) && /[\\/]/.test(f)) add(toPath(f, cwd), 1);
        for (const m2 of cmd.matchAll(/file:\/{2,3}[^"'`\s]+\.html?/gi)) add(m2[0], 1);
        for (const m2 of (cmd + ' ' + out.slice(-4000)).matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1):\d{2,5}(?:\/[\w./%-]*)?/gi)) urls.set(m2[0], 1);
      }
    }
  }
  for (const f of pathsIn(last)) {
    if (/[\\/]/.test(f)) add(f, 3);
    else { // holé jméno („dvojklik na Hledej.exe“) patří k cestě z téhož tahu, jinak do složky projektu
      const same = [...got.values()].filter((g) => path.basename(g.path).toLowerCase() === f.toLowerCase());
      if (same.length) for (const g of same) g.w += 1.5; else add(f, 2.5);
    }
  }
  for (const m2 of last.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1):\d{2,5}(?:\/[\w./%-]*)?/gi)) urls.set(m2[0].replace(/[.,]+$/, ''), 3);
  return { files: [...got.values()], urls: [...urls].map(([url, w]) => ({ url, w })) };
}

// uvnitř projektu rozhoduje jen cesta v něm (projekt sám může ležet ve složce tmp nebo AppData)
const within = (f, dir) => { const rel = path.relative(path.resolve(dir), f); return rel.startsWith('..') || path.isAbsolute(rel) ? f : path.sep + rel; };
const alive = async (url) => { try { const r = await fetch(url, { signal: AbortSignal.timeout(900), redirect: 'manual' }); await r.body?.cancel(); return r.status < 500; } catch { return false; } };

/** Nejvýš dva výsledky posledního tahu, který nějaký má: [{ kind: 'app'|'page'|'doc'|'url', path, name, dir }]. */
async function results(messages, dir, { live = alive } = {}) {
  if (!dir) return [];
  const turns = []; let cur = [];
  for (const m of messages || []) { if (real(m)) { turns.push(cur); cur = []; } else cur.push(m); }
  turns.push(cur);
  for (let i = turns.length - 1, back = 0; i >= 0 && back < MAX_BACK; i--, back++) {
    const { files, urls } = turnResults(turns[i], dir);
    const ok = files.map((f) => ({ ...f, at: within(f.path, dir) })).filter((f) => !FOREIGN.test(f.at) && fs.existsSync(f.path) && fs.statSync(f.path).isFile() && (f.kind !== 'page' || opensAlone(f.path)))
      .map((f) => ({ ...f, w: f.w + (f.kind === 'app' ? 1 : f.kind === 'doc' ? -1 : 0) - (SCRATCH.test(f.at) ? 2 : 0) - (BUILD_DIR.test(f.at) ? 1 : 0) - (f.kind === 'doc' && ASSET.test(f.at) ? 2 : 0) }))
      .filter((f) => f.w >= 1);
    const out = ok.map((f) => ({ kind: f.kind, path: f.path, name: path.basename(f.path), dir: path.dirname(f.path), w: f.w, n: f.n }));
    for (const u of urls.sort((a, b) => b.w - a.w).slice(0, 3)) if (await live(u.url)) { out.push({ kind: 'url', path: u.url, name: u.url.replace(/^https?:\/\//, '').replace(/\/$/, ''), dir: '', w: u.w + 0.5, n: 0 }); break; }
    out.sort((a, b) => b.w - a.w || b.n - a.n);
    if (!out.length) continue;
    // druhý jen jiného druhu a stejně jistý (aplikace + stránka); sestavený a zkopírovaný .exe je jeden výsledek
    const second = out.find((r) => r.kind !== out[0].kind && r.w >= 2.5);
    return [out[0], second].filter(Boolean).map(({ w, n, ...r }) => r);
  }
  return [];
}

// Testy, sestavení a typová kontrola; příkaz může být uvnitř delšího („cd app && npm test 2>&1 | tail“).
const TEST_CMD = /(?:^|[;&|(]\s*)((?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|e2e)(?:[:-][\w-]+)?|(?:npx\s+)?(?:vitest|jest|playwright test)|node\s+--test|(?:(?:python3?|py)\s+-m\s+|uv run )?(?:pytest|unittest)|cargo\s+test|go\s+test|dotnet\s+test|mvn\s+test|gradlew?(?:\.bat)?\s+test)(?=\s|$)/i;
const NOT_CODE = /\.(?:md|txt|log|csv)$/i;
const passedCount = (out) => { const n = [...String(out).replace(/\x1b\[[0-9;]*m/g, '').matchAll(/(?:^|\s)(?:[#ℹ]\s*pass\s+(\d+)|(\d+) (?:passed|passing)|Ran (\d+) tests?)/gm)].map((m) => Number(m[1] || m[2] || m[3])); return n.length ? Math.max(...n) : 0; };

/**
 * Jak dopadly testy po poslední změně kódu v posledním zadání: { state: 'ok' | 'fail', what, n } nebo null (nic
 * neměnil, nebo testy po změně nepustil). Jen ze skutečných výstupů příkazů, ne z toho, co agent tvrdí.
 */
async function testState(messages) {
  const { runSummary } = await import('./guard/acceptance.mjs');
  const list = messages || [], from = list.findLastIndex(real); let wrote = false, last = null;
  for (const m of list.slice(from + 1)) for (const p of (m?.info?.role === 'assistant' && m.parts) || []) {
    if (p.type !== 'tool' || p.state?.status !== 'completed') continue;
    const inp = p.state.input || {};
    if (WRITE.has(p.tool)) { if (!NOT_CODE.test(String(inp.filePath || inp.path || ''))) { wrote = true; last = null; } continue; }
    const what = p.tool === 'bash' && TEST_CMD.exec(String(inp.command || ''))?.[1]; if (!what) continue;
    const out = String(p.state.output || ''), sum = runSummary(what, out), exit = p.state.metadata?.exit;
    if (sum.failed || (typeof exit === 'number' && exit !== 0)) last = { state: 'fail', what, n: 0 };
    else last = sum.passed ? { state: 'ok', what, n: passedCount(out) } : null;
  }
  return wrote ? last : null;
}

module.exports = { testState, results, turnResults, pathsIn, toPath, opensAlone };
