'use strict';
// Plátno czek-ai = FigCraft (src/figcraft.js) v panelu okna OpenCode (src/ocPreload.js initFigcraftDock), ne v dalším
// okně. Hlavní proces: stažení a server webového vydání, ovládání editoru přes jeho oficiální API `window.figcraft`
// (WebFrameMain.executeJavaScript v rámu panelu – rám je jiný původ než stránka OpenCode), ukládání dokumentů do projektu
// (<projekt>/design/*.figcraft, exporty do design-export/) a API nástroje design v czek-guard (CZEK_DESIGN_URL).
const fs = require('fs');
const path = require('path');
const { randomUUID, createHash } = require('node:crypto');
const fc = require('./figcraft');

const AGENT = 'czek-ai';
const MAX_OUT = 24000;
const clip = (s) => (s.length > MAX_OUT ? s.slice(0, MAX_OUT) + `\n… (${s.length - MAX_OUT} more characters cut; ask for less with depth/fields/outline or an id)` : s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const safeName = (n) => String(n || 'design').replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '').slice(0, 120) || 'design';

function draftSteps(layout) {
  const hex = (color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
  const number = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  const steps = [];
  for (const [id, width, x, name] of [['desktop', 1440, 0, 'Desktop 1440'], ['mobile', 390, 1520, 'Phone 390']]) {
    const board = layout?.[id];
    if (!board || !hex(board.background) || !number(board.height, 200, 7000)
      || !Array.isArray(board.layers) || board.layers.length < 2 || board.layers.length > 48
      || !board.layers.some(layer => typeof layer?.text === 'string' && layer.text.trim())) {
      throw new Error(`${id} requires height (200–7000), a hex background and 2–48 layers including readable text`);
    }
    steps.push({ as: id, command: 'node.create', params: { type: 'frame', name, x, y: 0, width, height: board.height, props: { fill: board.background } } });
    for (const layer of board.layers) {
      if (!layer || !hex(layer.color) || !number(layer.width, 1, width) || !number(layer.height, 1, board.height)
        || !number(layer.x, 0, width - layer.width) || !number(layer.y, 0, board.height - layer.height)) {
        throw new Error(`${id}: each layer must fit inside the board and use a hex colour`);
      }
      const text = typeof layer.text === 'string' && layer.text.trim() ? layer.text.slice(0, 500) : null;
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
  let syncEpoch = null; // aktivní časovač a stav zrcadlení projektu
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
    return f.executeJavaScript(code, true);
  };
  const call = (method, params = {}) => js(`window.figcraft.request(${JSON.stringify(method)}, ${JSON.stringify(params)})`);
  const exec = (command, params = {}) => call('engine.execute', { command, params, agent: AGENT });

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
  let setupFlight = null;
  const frameKey = (f) => f && JSON.stringify([f.url, f.frameTreeNodeId, f.processId, f.routingId]);
  const setupKey = (f, project) => JSON.stringify([frameKey(f), project]);
  async function setup() {
    const f = frame();
    if (!f) return;
    const project = projDir();
    const key = setupKey(f, project);
    if (setupFlight?.key === key) return setupFlight.promise;
    if (readyFor === key) return;
    const task = { key, promise: null };
    setupFlight = task;
    task.promise = setupFrame(f, project, task);
    try { return await task.promise; }
    finally { if (setupFlight === task) setupFlight = null; }
  }
  async function setupFrame(f, project, task) {
    const { key } = task;
    const isCurrent = () => setupFlight === task && setupKey(frame(), projDir()) === key;
    try { if (!(await f.executeJavaScript('typeof window.figcraft === "object"', true))) return; } catch { return; }
    if (!isCurrent()) return;
    readyFor = null;
    const epoch = { key, busy:false, turn:0, kept:new Map() };
    syncEpoch = epoch;
    try { await js('window.figcraft.captureDownloads(true)'); } catch {}
    if (!isCurrent()) return;
    if (syncEpoch !== epoch) return;
    docFile.clear();
    if (project) {
      const dir = path.join(project, 'design');
      let files = [];
      try { files = fs.readdirSync(dir).filter((n) => n.endsWith('.figcraft')).map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t); } catch {}
      if (files[0]) {
        try {
          await openFile(path.join(dir, files[0].n));
          if (isCurrent() && syncEpoch === epoch) log('[plátno] otevřen návrh projektu', files[0].n);
        } catch (e) {
          if (isCurrent() && syncEpoch === epoch) log('[plátno] otevření návrhu projektu selhalo', e.message);
        }
      }
    }
    if (!isCurrent() || syncEpoch !== epoch) return;
    clearInterval(syncTimer);
    let lastErr = '';
    syncTimer = setInterval(() => syncKept(epoch).then(() => { lastErr = ''; }, (e) => { if (e.message !== lastErr) { lastErr = e.message; log('[plátno] synchronizace uložených souborů selhala', e.message); } }), 3000);
    readyFor = key;
  }

  // Probe at most one unchanged-size file per poll. FigCraft 0.19 lists
  // only paths and lengths; it provides no content revision or save event.
  async function syncKept(epoch) {
    const f = frame();
    const p = projDir();
    const isCurrent = () => syncEpoch === epoch && setupKey(frame(), projDir()) === epoch.key;
    if (!f || !p || epoch.busy || !isCurrent()) return;
    epoch.busy = true;
    try {
      const result = await js('window.figcraft.files()');
      if (!isCurrent() || !Array.isArray(result)) return;
      const files = result.filter(k => typeof k?.path === 'string' && Number.isSafeInteger(k.size) && k.size >= 0);
      if (process.env.CZEK_DESIGN_DEBUG) log('[plátno] uložené v editoru', JSON.stringify(files));
      const names = new Set(files.map(k => k.path));
      for (const name of epoch.kept.keys()) if (!names.has(name)) epoch.kept.delete(name);
      const ref = k => epoch.kept.get(k.path);
      const destination = k => {
        const name = safeName(path.basename(k.path));
        return path.join(p, name.endsWith('.figcraft') ? 'design' : 'design-export', name);
      };
      const count = new Map();
      for (const k of files) {
        const key = destination(k).toLowerCase();
        count.set(key, (count.get(key) || 0) + 1);
      }
      const maxProbeBytes = 8 * 1024 * 1024;
      const probe = files.reduce((old, k) => ref(k)?.size === k.size && k.size <= maxProbeBytes
        && count.get(destination(k).toLowerCase()) === 1
        && (!old || ref(k).order < ref(old).order) ? k : old, null);
      const queue = files.filter(k => ref(k)?.size !== k.size && count.get(destination(k).toLowerCase()) === 1);
      if (probe) queue.unshift(probe);
      let firstError;
      for (const k of queue) {
        try {
          const prior = ref(k);
          // Keep the last mirrored version, but do not transfer the same large
          // conflicting candidate every three seconds. A new length tries immediately.
          if (prior?.retrySize === k.size && performance.now() < prior.retryAt) continue;
          if (k === probe && prior) prior.order = ++epoch.turn;
          const b64 = await js(`Promise.resolve().then(() => {
            if (${k === probe} && !window.figcraft.files().some(f => f.path === ${JSON.stringify(k.path)} && f.size === ${k.size})) return null;
            return window.figcraft.readFile(${JSON.stringify(k.path)});
          }).then(async (v) => {
            if (!(v instanceof Uint8Array) || v.byteLength !== ${k.size}) return null;
            if (${k === probe} && globalThis.crypto?.subtle) {
              const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', v));
              const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
              if (hex === ${JSON.stringify(prior?.digest ?? null)}) return null;
            }
            let s = ''; for (let i = 0; i < v.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(v.subarray(i, i + 0x8000)));
            return btoa(s);
          })`);
          if (!isCurrent()) return;
          if (typeof b64 !== 'string') continue;
          const data = Buffer.from(b64, 'base64');
          if (data.length !== k.size) continue;
          const digest = createHash('sha256').update(data).digest('hex');
          const file = destination(k);
          if (prior) {
            if (prior.digest === digest) continue;
            // Do not replace changes made on disk since our last successful mirror.
            const stat = fs.lstatSync(file, { throwIfNoEntry: false });
            const onDisk = stat?.isFile() && (stat.size === prior.size || stat.size === k.size)
              ? createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null;
            if (onDisk !== prior.digest && onDisk !== digest) {
              if (prior.conflict !== digest) log('[plátno] projektový soubor se změnil nebo zmizel; nezapsáno', file);
              prior.conflict = digest;
              if (k.size > maxProbeBytes) {
                prior.retrySize = k.size;
                prior.retryAt = performance.now() + 30_000;
              }
              continue;
            }
            if (onDisk === digest) {
              epoch.kept.set(k.path, { size:k.size, digest, order:++epoch.turn });
              continue;
            }
          }
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, data);
          epoch.kept.set(k.path, { size:k.size, digest, order:++epoch.turn });
          log('[plátno] uloženo do projektu', file);
        } catch (e) {
          if (!isCurrent()) return;
          firstError ??= e;
        }
      }
      if (firstError) throw firstError;
    } finally { epoch.busy = false; }
  }

  async function activeDoc() {
    const list = await exec('doc.list');
    return (Array.isArray(list) ? list : []).find((d) => d.active) || null;
  }

  // Bind a multi-step editor operation to the frame and project it began in.
  function canvasOwner(action, requireReady = false) {
    const epoch = syncEpoch;
    const key = setupKey(frame(), projDir());
    const ensureCurrent = () => {
      if (epoch?.key !== key || syncEpoch !== epoch || setupKey(frame(), projDir()) !== key
        || (requireReady && readyFor !== key)) {
        throw new Error('the canvas or project changed while ' + action + ' the design');
      }
    };
    ensureCurrent();
    return ensureCurrent;
  }

  /** Aktivní dokument → soubor v projektu (default design/<jméno>.figcraft). */
  async function saveActive(target) {
    const p = projDir();
    if (!p) throw new Error('no project directory');
    const ensureCurrent = canvasOwner('saving', true);
    const d = await activeDoc();
    ensureCurrent();
    const r = await exec('file.saveAs', { data: true });
    ensureCurrent();
    const file = target ? path.resolve(p, target) : (d && docFile.get(d.id)) || path.join(p, 'design', safeName(r.name || d?.name || 'design').replace(/(\.figcraft)?$/, '.figcraft'));
    if (!file.startsWith(p + path.sep)) throw new Error('the file must be inside the project');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    if (d) docFile.set(d.id, file);
    try { await exec('file.markSaved'); } catch {}
    return file;
  }

  async function openFile(file) {
    const ensureCurrent = canvasOwner('opening');
    const data = fs.readFileSync(file).toString('base64');
    const r = await exec('file.open', { data, name: path.basename(file) });
    ensureCurrent();
    const d = await activeDoc();
    ensureCurrent();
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
    if (!proj || proj.toLowerCase() !== p.toLowerCase()) { proj = p; readyFor = null; syncEpoch = null; }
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
        // modely píšou parentId/parent_id (živý test 10. 12.) – FigCraft zná jen parent
        if (body.params && typeof body.params === 'object' && body.params.parent == null) {
          const alt = body.params.parentId ?? body.params.parent_id;
          if (alt != null) { body.params.parent = alt; delete body.params.parentId; delete body.params.parent_id; }
        }
        const r = await exec(cmd, body.params && typeof body.params === 'object' ? body.params : {});
        // živý test 10. 12.: sekce bez parent skončily vedle rámu Desktop 1440 → render rámu prázdný
        const p0 = body.params && typeof body.params === 'object' ? body.params : {};
        const orphan = cmd === 'node.create' && p0.type !== 'frame' && p0.type !== 'section' && p0.parent == null && p0.parentId == null
          ? '\nnote: created at the top level of the page (no parent) – to put it inside a frame or section pass params.parent = its id.' : '';
        const orphanFrame = cmd === 'node.create' && (p0.type === 'frame' || p0.type === 'section') && p0.parent == null && p0.parentId == null && !/desktop|phone|mobile|tablet|page|screen|artboard/i.test(String(p0.name || '')) && ![320, 360, 375, 390, 393, 412, 430, 768, 1024, 1280, 1366, 1440, 1536, 1920].includes(Number(p0.width))
          ? '\nnote: top-level frame (no parent) – if it is a section of a page frame, pass params.parent = the page frame id.' : '';
        return { text: out(r === undefined || r === null ? 'ok' : r) + orphan + orphanFrame + (READONLY.test(cmd) ? '' : await autosave()) };
      }
      case 'batch': {
        if (!Array.isArray(body.commands) || !body.commands.length) throw new Error('batch needs the parameter commands = a JSON array of steps (template/name/method/path are not batch parameters). Example: commands=[{"command":"node.create","as":"hero","params":{"type":"frame","name":"Hero","width":1440,"height":800}},{"command":"node.create","params":{"type":"text","parent":{"$ref":"hero"},"text":"Title"}}]. A new document from a template is action "new" with template, not batch. Look up a command with action "commands" + filter.');
        // free modely posílají params kroku jako JSON řetězec (dvojí kódování, živý test 10. 12.) → rozbalit
        const steps = body.commands.map((s, i) => {
          if (!s || typeof s !== 'object' || !s.command) throw new Error(`step ${i + 1}: needs {"command": "…", "params": {…}}`);
          if (typeof s.params === 'string') { try { s = { ...s, params: JSON.parse(s.params) }; } catch (e) { throw new Error(`step ${i + 1} (${s.command}): params is not valid JSON: ${e.message}`); } }
          if (s.params && typeof s.params === 'object' && s.params.parent == null && (s.params.parentId ?? s.params.parent_id) != null) {
            const { parentId, parent_id, ...rest } = s.params; s = { ...s, params: { ...rest, parent: parentId ?? parent_id } };
          }
          return s;
        });
        const r = await exec('command.batch', { commands: steps, ...(body.label ? { label: String(body.label) } : {}), ...(body.onError ? { onError: body.onError } : {}) });
        return { text: out(r === undefined || r === null ? `ok (${steps.length} steps: ${steps.map((s) => s.command + (s.as ? ' as ' + s.as : '')).join(', ').slice(0, 300)})` : r) + await autosave() };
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
        return { text: out(await openFile(file)) };
      }
      case 'save': { const f = await saveActive(body.path); return { text: `Saved the active document to ${rel(p, f)}.` }; }
      case 'new': {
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
    close() { syncEpoch = null; clearInterval(syncTimer); return server?.close(); },
  };
}

module.exports = { initDesign, draftFrames };
