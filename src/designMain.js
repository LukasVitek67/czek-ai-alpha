'use strict';
// Plátno czek-ai = FigCraft (src/figcraft.js) v panelu okna OpenCode (src/ocPreload.js initFigcraftDock), ne v dalším
// okně. Hlavní proces: stažení a server webového vydání, ovládání editoru přes jeho oficiální API `window.figcraft`
// (WebFrameMain.executeJavaScript v rámu panelu – rám je jiný původ než stránka OpenCode), ukládání dokumentů do projektu
// (<projekt>/design/*.figcraft, exporty do design-export/) a API nástroje design v czek-guard (CZEK_DESIGN_URL).
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('node:crypto');
const fc = require('./figcraft');
const fix = require('./designFix');
const dh = require('./designHtml');

const AGENT = 'czek-ai';
const MAX_OUT = 24000;
const clip = (s) => (s.length > MAX_OUT ? s.slice(0, MAX_OUT) + `\n… (${s.length - MAX_OUT} more characters cut; ask for less with depth/fields/outline or an id)` : s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const safeName = (n) => String(n || 'design').replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '').slice(0, 120) || 'design';

const DRAFT_TEXT_LIMIT = 500;
function capDraftText(text) {
  const limit = DRAFT_TEXT_LIMIT;
  const previous = text.charCodeAt(limit - 1), following = text.charCodeAt(limit);
  const splitsPair = previous >= 0xd800 && previous <= 0xdbff && following >= 0xdc00 && following <= 0xdfff;
  return text.slice(0, splitsPair ? limit - 1 : limit);
}
function draftLayerText(value) {
  if (typeof value !== 'string') return null;
  const prefix = capDraftText(value);
  if (prefix.trim()) return prefix;
  // Preserve ordinary indentation, but rescue text hidden entirely behind leading padding.
  return capDraftText(value.trimStart()) || null;
}

function draftSteps(layout) {
  const hex = (color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
  const number = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  const steps = [];
  for (const [id, width, x, name] of [['desktop', 1440, 0, 'Desktop 1440'], ['mobile', 390, 1520, 'Phone 390']]) {
    const board = layout?.[id];
    if (!board || !hex(board.background) || !number(board.height, 200, 7000)
      || !Array.isArray(board.layers) || board.layers.length < 2 || board.layers.length > 48) {
      throw new Error(`${id} requires height (200–7000), a hex background and 2–48 layers including readable text`);
    }
    const layerText = board.layers.map(layer => draftLayerText(layer?.text));
    if (!layerText.some(Boolean)) {
      throw new Error(`${id} requires height (200–7000), a hex background and 2–48 layers including readable text`);
    }
    steps.push({ as: id, command: 'node.create', params: { type: 'frame', name, x, y: 0, width, height: board.height, props: { fill: board.background } } });
    for (const [index, layer] of board.layers.entries()) {
      if (!layer || !hex(layer.color) || !number(layer.width, 1, width) || !number(layer.height, 1, board.height)
        || !number(layer.x, 0, width - layer.width) || !number(layer.y, 0, board.height - layer.height)) {
        throw new Error(`${id}: each layer must fit inside the board and use a hex colour`);
      }
      const text = layerText[index];
      const props = text ? { textFills: layer.color, fontSize: number(layer.size, 8, 160) ? layer.size : 20,
        ...(typeof layer.font === 'string' && layer.font.trim() ? { fontFamily: layer.font.trim().slice(0, 60) } : {}) }
        : { fill: layer.color };
      steps.push({ command: 'node.create', params: {
        type: text ? 'text' : 'rectangle', parent: { $ref: id },
        name: String(layer.name || text || 'Shape').slice(0, 80),
        x: layer.x, y: layer.y, width: layer.width, height: layer.height, ...(text ? { text } : {}), props,
      } });
    }
  }
  return steps;
}

function draftFrames(steps, result) {
  return steps.flatMap((step, i) => {
    if (!step.as) return [];
    const id = result?.[i]?.id;
    return id == null
      ? [{ board: step.as, error: 'Preview unavailable. Inspect the saved draft to find the frame ID, then retry with design screenshot.' }]
      : [{ board: step.as, id }];
  });
}

/**
 * @param {{ dataDir: string, settings: () => object, log: Function, ocWin: () => object|null }} o
 */
function initDesign(o) {
  const log = o.log || (() => {});
  const root = path.join(o.dataDir, 'figcraft-web');
  let server = null;
  let downloading = null;
  let proj = null; // projekt, do kterého se ukládá
  const docFile = new Map(); // id dokumentu FigCraftu → soubor v projektu
  const kept = new Map(); // soubor uložený v editoru (Ctrl+S) → velikost už zapsaná do projektu
  let syncTimer = null;
  let readyFor = null; // rám, pro který proběhlo nastavení (captureDownloads, otevření souboru projektu)

  const ocWin = () => { const w = o.ocWin(); return w && !w.isDestroyed() ? w : null; };
  const projDir = () => proj || (o.settings().lastCwd && fs.existsSync(o.settings().lastCwd) ? o.settings().lastCwd : null);
  const appUrl = () => (server && fc.ready(root) ? server.appUrl(o.settings().userName || '') : null);

  function ensureWeb() {
    if (fc.ready(root)) return Promise.resolve(true);
    if (!downloading) {
      downloading = fc.ensureWeb(root, { log, url: process.env.CZEK_FIGCRAFT_URL || undefined, sha256: process.env.CZEK_FIGCRAFT_SHA256 || undefined }).then((r) => {
        downloading = null;
        const w = ocWin();
        if (w) w.webContents.send(r.ok ? 'fc:url' : 'fc:error', r.ok ? appUrl() : r.error);
        return r.ok;
      });
    }
    return downloading;
  }

  // ------------------------------------------------------------ rám panelu a volání API
  const frame = () => {
    const w = ocWin();
    if (!w || !server) return null;
    try { return w.webContents.mainFrame.framesInSubtree.find((f) => f.url.startsWith(server.appBase())) || null; } catch { return null; }
  };
  const js = async (code) => {
    const f = frame();
    if (!f) throw new Error('the canvas panel is not open');
    // Chyba z rámu se při přenosu do hlavního procesu ztratí (message = undefined) a nástroj pak hlásil „ok“
    // u každého odmítnutého příkazu → text chyby přenést jako obyčejnou hodnotu.
    const r = await f.executeJavaScript(`(async () => { try { return { v: await (${code}) }; } catch (e) { return { e: String((e && e.message) || e || 'unknown error') }; } })()`, true);
    if (r && r.e !== undefined) throw new Error(r.e);
    return r?.v;
  };
  const call = (method, params = {}) => js(`window.figcraft.request(${JSON.stringify(method)}, ${JSON.stringify(params)})`);
  const exec = (command, params = {}) => call('engine.execute', { command, params, agent: AGENT });
  const names = new Map();
  const SAME = { 'system-ui': 'Inter', '-apple-system': 'Inter', 'ui-sans-serif': 'Inter', 'sans-serif': 'Arimo', 'Segoe UI': 'Inter', 'Segoe UI Variable': 'Inter', BlinkMacSystemFont: 'Inter', Arial: 'Arimo', Helvetica: 'Arimo', 'Helvetica Neue': 'Arimo', Verdana: 'Arimo', Tahoma: 'Arimo', serif: 'Tinos', 'ui-serif': 'Tinos', 'Times New Roman': 'Tinos', Times: 'Tinos', Georgia: 'Gelasio', Cambria: 'Caladea', Calibri: 'Carlito', monospace: 'Cousine', 'ui-monospace': 'Cousine', 'Courier New': 'Cousine', Consolas: 'Cousine', Menlo: 'Cousine' };
  const STYLE = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
  async function ensureFonts(want) {
    const alias = { ...SAME }, missing = [], need = new Map();
    for (const [k, w] of want) { const r = SAME[k] || k; if (!need.has(r)) need.set(r, new Set()); for (const x of w) need.get(r).add(x); }
    await Promise.all([...need].map(async ([k, w]) => {
      let have = []; try { const t = await exec('text.fonts', { family: k }); have = Array.isArray(t) ? t : t?.styles || []; } catch {}
      const fnames = have.map((x) => (typeof x === 'string' ? x : x?.style || x?.name || '')), lack = [...w].filter((x) => !fnames.includes(STYLE[x]));
      if (!lack.length) return;
      let list = []; try { list = await dh.fontFiles(k, lack, o.dataDir ? path.join(o.dataDir, 'figcraft-fonts') : null); } catch (e) { log('[plátno] písmo', k, e.message); }
      for (const b of list) { try { await exec('text.loadFont', { data: b.toString('base64') }); } catch {} }
      if (!list.length && !fnames.length) { missing.push(k); alias[k] = 'Inter'; for (const q in SAME) if (SAME[q] === k) alias[q] = 'Inter'; }
    }));
    return { alias, missing };
  }
  const loadMissing = async () => { try { const m = await exec('text.missingFonts'), l = (m?.families || []).map((x) => x.family); if (l.length) await ensureFonts(new Map(l.map((k) => [k, new Set([400, 500, 600, 700])]))); } catch {} };
  const withHint = async (fn) => {
    try { return await fn(); } catch (e) {
      const m = /unknown (?:command|method) `([^`]+)`/.exec(e.message); if (!m) throw e;
      let near = []; try { near = fix.closest(m[1], (await js('window.figcraft.commands()')).map((c) => c.id)); } catch {}
      throw new Error(`${e.message}. Nothing was changed.${near.length ? ` Existing commands that look similar: ${near.join(', ')} (use action run).` : ''}`);
    }
  };

  /** Panel otevřený a editor připravený (otevře panel v okně OpenCode, počká na wasm). */
  async function ensurePanel(timeoutMs = 90000) {
    if (!(await ensureWeb())) throw new Error('FigCraft could not be downloaded (no internet?). Try again later.');
    const w = ocWin();
    if (!w) throw new Error('the czek-ai OpenCode window is not open');
    w.webContents.send('fc:show', appUrl());
    const until = Date.now() + timeoutMs;
    for (;;) {
      const f = frame();
      if (f) { try { if (await f.executeJavaScript('typeof window.figcraft === "object"', true)) break; } catch {} }
      if (Date.now() > until) throw new Error('the canvas did not start in time');
      await wait(250);
    }
    await setup();
  }

  /** Jednou na načtení rámu: ukládání do stránky místo stahování, otevřít návrh projektu, hlídat Ctrl+S. */
  async function setup() {
    const f = frame();
    if (!f) return;
    const key = `${f.url}:${f.frameTreeNodeId}:${f.processId}`;
    if (readyFor === key) return;
    try { if (!(await f.executeJavaScript('typeof window.figcraft === "object"', true))) return; } catch { return; }
    readyFor = key;
    try { await js('window.figcraft.captureDownloads(true)'); } catch {}
    kept.clear(); docFile.clear();
    const p = projDir();
    if (p) {
      const dir = path.join(p, 'design');
      let files = [];
      try { files = fs.readdirSync(dir).filter((n) => n.endsWith('.figcraft')).map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t); } catch {}
      if (files[0]) { try { await openFile(path.join(dir, files[0].n)); log('[plátno] otevřen návrh projektu', files[0].n); } catch (e) { log('[plátno] otevření návrhu projektu selhalo', e.message); } }
    }
    clearInterval(syncTimer);
    let lastErr = '';
    syncTimer = setInterval(() => syncKept().then(() => { lastErr = ''; }, (e) => { if (e.message !== lastErr) { lastErr = e.message; log('[plátno] synchronizace uložených souborů selhala', e.message); } }), 3000);
  }

  /** Uložení z editoru (Ctrl+S, export) → soubor v projektu. */
  async function syncKept() {
    if (!frame()) return;
    const p = projDir();
    if (!p) return;
    const list = await js('window.figcraft.files()');
    if (process.env.CZEK_DESIGN_DEBUG) log('[plátno] uložené v editoru', JSON.stringify(list));
    for (const k of Array.isArray(list) ? list : []) {
      if (kept.get(k.path) === k.size) continue;
      const b64 = await js(`Promise.resolve().then(() => window.figcraft.readFile(${JSON.stringify(k.path)})).then((v) => { const u = v instanceof Uint8Array ? v : new Uint8Array(v && v.buffer ? v.buffer : v); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000))); return btoa(s); }, (e) => { throw new Error('readFile: ' + (e && e.message || e)); })`);
      const name = safeName(path.basename(k.path));
      const file = path.join(p, name.endsWith('.figcraft') ? 'design' : 'design-export', name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(b64, 'base64'));
      kept.set(k.path, k.size);
      log('[plátno] uloženo do projektu', file);
    }
  }

  async function activeDoc() {
    const list = await exec('doc.list');
    return (Array.isArray(list) ? list : []).find((d) => d.active) || null;
  }

  /** Aktivní dokument → soubor v projektu (default design/<jméno>.figcraft). */
  async function saveActive(target) {
    const p = projDir();
    if (!p) throw new Error('no project directory');
    const d = await activeDoc();
    const r = await exec('file.saveAs', { data: true });
    const file = target ? path.resolve(p, target) : (d && docFile.get(d.id)) || path.join(p, 'design', safeName(r.name || d?.name || 'design').replace(/(\.figcraft)?$/, '.figcraft'));
    if (!file.startsWith(p + path.sep)) throw new Error('the file must be inside the project');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    if (d) docFile.set(d.id, file);
    try { await exec('file.markSaved'); } catch {}
    return file;
  }

  async function openFile(file) {
    const data = fs.readFileSync(file).toString('base64');
    const r = await exec('file.open', { data, name: path.basename(file) });
    const d = await activeDoc();
    if (d) docFile.set(d.id, file);
    return r;
  }

  const rel = (p, f) => path.relative(p, f).replace(/\\/g, '/');
  const out = (x) => clip(typeof x === 'string' ? x : JSON.stringify(x));
  const READONLY = /^(doc\.list|inspect\.|template\.list|node\.get|help\.|view\.|zoom\.|select|file\.(saveAs|save|markSaved|export\w*))/;

  // ------------------------------------------------------------ API nástroje design (guard → HTTP)
  async function renderFile(p, params, ui = false) {
    const r = ui ? await call('ui.screenshot', {}) : await call('ui.render', params);
    if (!r?.data) throw new Error('nothing to render (select layers or pass ids of frames)');
    const dir = path.join(p, '.czek', 'screenshots');
    const name = `design-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
    const png = Buffer.from(r.data, 'base64');
    fs.mkdirSync(dir, { recursive: true });
    let file;
    for (let n = 1; ; n++) {
      file = path.join(dir, `${name}${n === 1 ? '' : '-' + n}.png`);
      try { fs.writeFileSync(file, png, { flag: 'wx' }); break; }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    return { text: `Screenshot saved: ${rel(p, file)} (absolute: ${file})${r.width ? `, ${r.width}x${r.height}` : ''}.`, png: file };
  }

  let pendingApi = Promise.resolve();
  function api(action, body) {
    const next = pendingApi.then(() => runApi(action, body));
    pendingApi = next.catch(() => {});
    return next;
  }

  async function runApi(action, body) {
    const p = path.resolve(body.dir);
    if (!fs.existsSync(p)) throw new Error('project directory does not exist: ' + p);
    if (!proj || proj.toLowerCase() !== p.toLowerCase()) { proj = p; readyFor = null; }
    const draft = action === 'draft' ? draftSteps(body.layout) : null;
    await ensurePanel();
    const autosave = async () => { try { const f = await saveActive(); return `\n(saved to ${rel(p, f)})`; } catch (e) { return `\n(autosave failed: ${e.message})`; } };
    switch (action) {
      case 'draft': {
        const name = safeName(body.name || 'Website concept').slice(0, 70);
        await exec('file.new');
        const result = await exec('command.batch', { commands: draft, label: name });
        const file = await saveActive(path.join('design', `${name}-${randomUUID().slice(0, 8)}.figcraft`));
        const previews = [];
        for (const frame of draftFrames(draft, result)) {
          if (frame.error) { previews.push(frame); continue; }
          const { board, id } = frame;
          try {
            const shot = await renderFile(p, { ids: [id], scale: board === 'desktop' ? 0.75 : 1 });
            previews.push({ board, id, file: rel(p, shot.png) });
          } catch (error) {
            previews.push({ board, id, error: 'Preview failed. Retry with design screenshot for this frame.' });
            log('[canvas] draft preview:', error.message);
          }
        }
        const doc = await call('document.inspect', { depth: 1, outline: true });
        return { previews, text: `Draft saved to ${rel(p, file)}. Use these previews and the actual layout when building the page.\n`
          + out({ previews, pages: doc.pages }) };
      }
      case 'status': {
        const docs = await exec('doc.list');
        const doc = await call('document.inspect', { depth: Number(body.depth) || 3, outline: true });
        let files = [];
        try { files = fs.readdirSync(path.join(p, 'design')).filter((n) => n.endsWith('.figcraft')); } catch {}
        return { text: out({ openDocuments: docs, projectDesignFiles: files.map((n) => `design/${n}`), active: { name: doc.name, dirty: doc.dirty, currentPage: doc.currentPage, selection: doc.selection, pages: doc.pages } }) };
      }
      case 'commands': {
        const all = await js('window.figcraft.commands()');
        const f = String(body.filter || '').toLowerCase();
        const hit = all.filter((c) => !f || c.id.toLowerCase().includes(f) || String(c.label || '').toLowerCase().includes(f));
        const brief = body.brief === true || hit.length > 60;
        return { text: out(`${hit.length} of ${all.length} commands${brief ? ' (brief: filter more narrowly to see params)' : ''}:\n` + hit.slice(0, 700).map((c) => (brief ? `${c.id} – ${c.label || ''}` : `${c.id} – ${c.label || ''}\n  params: ${typeof c.params === 'string' ? c.params : JSON.stringify(c.params)}`)).join('\n')) };
      }
      case 'run': {
        if (!body.command) throw new Error('command required (e.g. node.create, node.set, file.newFromTemplate); list them with action "commands"');
        const cmd = String(body.command);
        const p0 = fix.params(cmd, body.params, names);
        const r = await withHint(() => exec(cmd, p0));
        // živý test 10. 12.: sekce bez parent skončily vedle rámu Desktop 1440 → render rámu prázdný
        const orphan = cmd === 'node.create' && p0.type !== 'frame' && p0.type !== 'section' && p0.parent == null && p0.parentId == null
          ? '\nnote: created at the top level of the page (no parent) – to put it inside a frame or section pass params.parent = its id.' : '';
        const orphanFrame = cmd === 'node.create' && (p0.type === 'frame' || p0.type === 'section') && p0.parent == null && p0.parentId == null && !/desktop|phone|mobile|tablet|page|screen|artboard/i.test(String(p0.name || '')) && ![320, 360, 375, 390, 393, 412, 430, 768, 1024, 1280, 1366, 1440, 1536, 1920].includes(Number(p0.width))
          ? '\nnote: top-level frame (no parent) – if it is a section of a page frame, pass params.parent = the page frame id.' : '';
        return { text: out(r === undefined || r === null ? 'ok' : r) + orphan + orphanFrame + (READONLY.test(cmd) ? '' : await autosave()) };
      }
      case 'batch': {
        if (!Array.isArray(body.commands) || !body.commands.length) throw new Error('batch needs the parameter commands = a JSON array of steps (template/name/method/path are not batch parameters). Example: commands=[{"command":"node.create","as":"hero","params":{"type":"frame","name":"Hero","width":1440,"height":800}},{"command":"node.create","params":{"type":"text","parent":{"$ref":"hero"},"text":"Title"}}]. A new document from a template is action "new" with template, not batch. Look up a command with action "commands" + filter.');
        const refs = new Set();
        const steps = body.commands.map((s, i) => {
          const st = fix.step(s, i, names, refs);
          if (st.as) refs.add(st.as);
          return st;
        });
        const r = await withHint(() => exec('command.batch', { commands: steps, ...(body.label ? { label: String(body.label) } : {}), ...(body.onError ? { onError: body.onError } : {}) }));
        if (/"fontFamily"/.test(JSON.stringify(steps))) await loadMissing();
        const res = Array.isArray(r) ? r : r?.results;
        if (Array.isArray(res)) steps.forEach((st, i) => { const id = res[i]?.id ?? res[i]?.result?.id; if (st.as && id != null) names.set(st.as, id); });
        return { text: out(r === undefined || r === null ? `ok (${steps.length} steps: ${steps.map((s) => s.command + (s.as ? ' as ' + s.as : '')).join(', ').slice(0, 300)})` : r) + await autosave() };
      }
      case 'html': {
        const file = body.path ? path.resolve(p, String(body.path)) : null;
        if (file && (!file.startsWith(p + path.sep) || !fs.existsSync(file))) throw new Error(`no such file inside the project: ${body.path}`);
        if (!file && !String(body.html || '').trim()) throw new Error('html needs html = a complete HTML document (with its CSS in <style>), or path = an .html file in the project');
        let widths = (Array.isArray(body.widths) ? body.widths : [1440, 390]).map(Number).filter((n) => n >= 280 && n <= 3840).slice(0, 4);
        if (!widths.length) widths = [1440, 390];
        const { pages, images } = await dh.measure({ html: body.html, file, base: p, widths });
        const fam = new Map();
        const walk = (l, f) => { for (const n of l) { f(n); if (n.children) walk(n.children, f); } };
        for (const g of pages) walk(g.children, (n) => { if (n.type === 'text') for (const q of [n.props, ...(n.runs || []).map((v) => ({ fontFamily: n.props.fontFamily, ...v.props }))]) { const k = q.fontFamily; if (!fam.has(k)) fam.set(k, new Set()); fam.get(k).add(q.fontWeight || 400); } });
        const { alias: GENERIC, missing } = await ensureFonts(fam);
        const made = [], warn = [];
        let x = 0, imgs = 0, lost = 0;
        try { const d0 = await call('document.inspect', { depth: 2, fields: ['x', 'width', 'type'] }); for (const g of d0.pages || []) if (g.id === d0.currentPage) for (const n of g.children || []) x = Math.max(x, (Number(n.x) || 0) + (Number(n.width) || 0) + 160); } catch {}
        for (const g of pages) {
          const pics = [];
          const strip = (n) => { const { img, svg, runs, children, ...rest } = n; if (rest.type === 'text' && GENERIC[rest.props.fontFamily]) rest.props = { ...rest.props, fontFamily: GENERIC[rest.props.fontFamily] }; return { ...rest, ...(children?.length ? { children: children.map(strip) } : {}) }; };
          const label = `${body.name || g.title || 'Page'} – ${g.width < 700 ? 'Phone' : g.width < 1100 ? 'Tablet' : 'Desktop'} ${g.width}`;
          const r = await exec('node.create', { type: 'frame', name: label, x, y: 0, width: g.width, height: g.height, props: { fills: [{ type: 'solid', color: g.bg }], clip: true }, children: g.children.map(strip) });
          (function pair(src, res) { src.forEach((n, k) => { const id = res?.[k]?.id; if (id != null && (n.img || n.svg || n.runs)) pics.push({ id, n }); if (n.children) pair(n.children, res?.[k]?.children); }); })(g.children, r.children);
          const jobs = pics.map(({ id, n }, k) => {
            const svgIn = (data) => [{ command: 'file.import', as: `s${k}`, params: { data: data.toString('base64'), name: 'icon.svg', x: 0, y: 0 } }, { command: 'node.reparent', params: { ids: [{ $ref: `s${k}` }], parent: id, index: 0 } }, { command: 'node.set', params: { ids: [{ $ref: `s${k}` }], props: { x: 0, y: 0 } } }];
            if (n.runs) return Object.assign(n.runs.map((v) => ({ command: 'text.style', params: { id, start: v.start, end: v.end, ...v.props, ...(GENERIC[v.props.fontFamily] ? { fontFamily: GENERIC[v.props.fontFamily] } : {}) } })), { text: true });
            if (n.svg) return svgIn(Buffer.from(n.svg));
            const b = images.get(n.img.url); if (!b) return null;
            if (/^\s*(<\?xml|<svg|<!--)/.test(b.subarray(0, 200).toString())) return n.type === 'frame' ? svgIn(b) : null;
            return [{ command: 'image.place', params: { data: dh.shrink(b, n.width, n.height).toString('base64'), target: id, mode: n.img.mode } }];
          });
          lost += jobs.filter((q) => !q).length;
          const put = async (l) => { if (!l.length) return; try { await exec('command.batch', { commands: l.flat() }); imgs += l.filter((q) => !q.text).length; } catch { if (l.length === 1) { if (!l[0].text) lost++; return; } const h = l.length >> 1; await put(l.slice(0, h)); await put(l.slice(h)); } };
          const ok = jobs.filter(Boolean);
          for (let k = 0; k < ok.length; k += 12) await put(ok.slice(k, k + 12));
          made.push({ id: r.id, name: label, width: g.width, height: g.height, layers: g.layers });
          if (g.cut) warn.push(`${label}: only the first ${dh.MAX_LAYERS} layers were drawn`);
          if (g.overflow > 1) warn.push(`${label}: the page is ${Math.round(g.overflow)} px wider than the screen (horizontal scroll) – fix the HTML`);
          if (!g.layers) warn.push(`${label}: the page is empty`);
          x += g.width + 160;
        }
        if (lost) warn.push(`${lost} images could not be loaded (gray boxes)`);
        if (missing.length) warn.push(`fonts not found, drawn in Inter: ${missing.join(', ')}`);
        try { await exec('select.set', { ids: made.map((m) => m.id) }); await exec('view.zoomFit'); await exec('select.none'); } catch {}
        return { text: out({ drawn: made, images: imgs, ...(warn.length ? { warnings: warn } : {}), next: 'The frames are real editable layers. Check them with action screenshot and these ids; adjust single layers with run node.set, or update the HTML and call html again.' }) + await autosave() };
      }
      case 'inspect': {
        const opt = {};
        for (const k of ['depth', 'fields', 'outline', 'allPages']) if (body[k] != null) opt[k] = body[k];
        if (!opt.fields && opt.outline == null) opt.outline = true;
        const r = body.id != null ? await call('node.get', { id: body.id, ...opt }) : await call('document.inspect', opt);
        return { text: out(r) };
      }
      case 'screenshot': {
        const params = {};
        if (body.ids) params.ids = body.ids;
        if (body.scale) params.scale = Math.max(0.1, Math.min(4, Number(body.scale)));
        return renderFile(p, params, body.ui);
      }
      case 'open': {
        if (!body.path) throw new Error('path required (a .figcraft, .fig, .svg, .penpot, .sketch or image inside the project)');
        const file = path.resolve(p, String(body.path));
        if (!file.startsWith(p + path.sep)) throw new Error('the file must be inside the project');
        names.clear();
        return { text: out(await openFile(file)) };
      }
      case 'save': { const f = await saveActive(body.path); return { text: `Saved the active document to ${rel(p, f)}.` }; }
      case 'new': {
        names.clear();
        const r = body.template ? await exec('file.newFromTemplate', { template: String(body.template), ...(body.name ? { name: String(body.name) } : {}) }) : await exec('file.new');
        // file.new jméno nebere → prázdný dokument s name uložit rovnou jako design/<name>.figcraft (dřív vždy Untitled)
        if (!body.template && body.name) {
          try { const f = await saveActive(path.join('design', safeName(String(body.name)) + '.figcraft')); return { text: out(r === undefined || r === null ? 'ok' : r) + `\n(saved to ${rel(p, f)})` }; } catch {}
        }
        return { text: out(r === undefined || r === null ? 'ok' : r) + await autosave() };
      }
      case 'raw': {
        if (!body.method) throw new Error('method required (a FigCraft control method, e.g. ui.inspect, ui.key, document.inspect)');
        return { text: out(await call(String(body.method), body.params && typeof body.params === 'object' ? body.params : {})) };
      }
      default: throw new Error(`unknown action "${action}"`);
    }
  }

  return {
    async start() {
      server = fc.createServer({ webRoot: () => (fc.ready(root) ? fc.webDir(root) : null), api });
      await server.listen(Number(process.env.CZEK_DESIGN_PORT) || 0);
      process.env.CZEK_DESIGN_URL = server.apiUrl(); // nástroj design v czek-guard (proces OpenCode dědí prostředí)
      try { fs.writeFileSync(path.join(o.dataDir, 'design.json'), JSON.stringify({ port: server.port, api: server.apiUrl(), pid: process.pid, at: new Date().toISOString() }, null, 1) + '\n'); } catch {}
      log('[plátno] server na portu', server.port, fc.ready(root) ? `FigCraft ${fc.VERSION} připraven` : 'FigCraft se stáhne při prvním otevření');
      return server.port;
    },
    /** URL editoru pro panel (null = ještě se stahuje; stažení se spustí). */
    url() { if (!fc.ready(root)) ensureWeb(); return appUrl(); },
    toggle() { const w = ocWin(); if (w) { ensureWeb(); w.webContents.send('fc:toggle', appUrl()); } },
    panelReady: () => setup().catch(() => {}),
    ensureWeb,
    api,
    get server() { return server; },
    close() { clearInterval(syncTimer); return server?.close(); },
  };
}

module.exports = { initDesign, draftFrames, draftSteps };
