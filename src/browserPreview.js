'use strict';

// Coordinates arrive in renderer CSS pixels, WebContentsView bounds use DIPs.
// Keep the browser zoom and the OS scale untouched, including on fractional DPI.
const devices = new Map([
  ['phone', [390, 844]], ['tablet', [768, 1024]], ['desktop', [1440, 900]],
]);
function layout(rect, zoom = 1) {
  const size = devices.get(rect.device);
  const x = Math.round(rect.x * zoom), y = Math.round(rect.y * zoom);
  const w = Math.max(50, Math.round(rect.w * zoom)), h = Math.max(50, Math.round(rect.h * zoom));
  if (!size) return { bounds: { x, y, width: w, height: h }, metrics: null };
  const [width, height] = rect.rotated ? [size[1], size[0]] : size;
  const scale = Math.min(1, (w - 16) / width, (h - 16) / height);
  const bw = Math.ceil(width * scale), bh = Math.ceil(height * scale);
  return {
    bounds: { x: x + Math.floor((w - bw) / 2), y: y + Math.floor((h - bh) / 2), width: bw, height: bh },
    metrics: { width, height, screenWidth: width, screenHeight: height, mobile: rect.device !== 'desktop', deviceScaleFactor: 1, scale },
  };
}

// No arbitrary page text, input values, URLs, links or event handlers in the draft.
// A short CSS locator and rounded dimensions are sufficient to point at the element.
function describe(node, quad) {
  const safe = s => typeof s === 'string' && /^[a-zA-Z_][\w-]{0,47}$/.test(s) && !/[a-zA-Z0-9]{24}/.test(s);
  const tag = node?.localName;
  if (!safe(tag) || !Array.isArray(quad) || quad.length !== 8 || !quad.every(Number.isFinite)) return null;
  const attrs = node.attributes || [];
  let id, classes = [];
  for (let i = 0; i < attrs.length; i += 2) {
    if (attrs[i] === 'id' && safe(attrs[i + 1])) id = attrs[i + 1];
    if (attrs[i] === 'class') classes = String(attrs[i + 1]).split(/\s+/).filter(safe).slice(0, 2);
  }
  const selector = tag + (id ? '#' + id : classes.map(c => '.' + c).join(''));
  const axis = n => quad.filter((_, i) => i % 2 === n);
  const [xs, ys] = [axis(0), axis(1)];
  const span = a => Math.round(Math.max(...a) - Math.min(...a));
  return { selector, width: span(xs), height: span(ys), x: Math.round(Math.min(...xs)), y: Math.round(Math.min(...ys)) };
}

function createPreview(session, send) {
  let agentBusy = false, original, manual = false, desired = null, last = '';
  let picking = '', generation = 0;
  const emit = data => send('br:selection', data);
  function apply() {
    if (agentBusy || session.wc.isDestroyed()) return;
    if (desired) {
      const key = JSON.stringify(desired);
      if (key === last) return;
      if (!manual) original = session.emu;
      session.emu = desired; last = key; manual = true;
    } else {
      if (!manual) return;
      session.emu = original; manual = false; last = '';
    }
    // The existing screenshot/design paths also restore session.emu after temporarily resizing.
    session.restoreEmu();
  }
  function change(metrics) { desired = metrics; apply(); }

  function cancel(error = false, result) {
    if (!picking) return;
    const token = picking;
    picking = ''; generation++;
    session.send('Overlay.setInspectMode', { mode: 'none' }).catch(() => {});
    session.send('Overlay.disable').catch(() => {});
    emit({ token, error, ...result });
  }
  async function pick(token) {
    cancel();
    if (!token || agentBusy || !/^https?:/.test(session.wc.getURL())) { if (token) emit({ token, error: true }); return; }
    picking = token;
    const n = ++generation;
    try {
      await session.send('Overlay.enable', {}, 3000);
      if (n !== generation) return;
      await session.send('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: {
        showInfo: true, contentColor: { r: 242, g: 182, b: 50, a: .22 }, borderColor: { r: 242, g: 182, b: 50, a: .9 },
      } }, 3000);
    } catch { if (n === generation) cancel(true); }
  }
  async function select(backendNodeId) {
    const n = ++generation;
    try {
      const [{ node }, { model }, { cssLayoutViewport }] = await Promise.all([
        session.send('DOM.describeNode', { backendNodeId, depth: 0 }, 3000),
        session.send('DOM.getBoxModel', { backendNodeId }, 3000),
        session.send('Page.getLayoutMetrics', {}, 3000),
      ]);
      if (n !== generation) return;
      const element = describe(node, model?.border);
      if (!element) { cancel(true); return; }
      const viewport = { width: cssLayoutViewport.clientWidth, height: cssLayoutViewport.clientHeight };
      cancel(false, { element, viewport });
    } catch { if (n === generation) cancel(true); }
  }
  session.wc.debugger.on('message', (_e, method, params) => {
    if (!picking) return;
    if (method === 'Overlay.inspectNodeRequested') select(params.backendNodeId);
    if (method === 'Overlay.inspectModeCanceled') cancel();
  });
  session.wc.on('did-start-navigation', (_e, _url, _inPlace, main) => { if (main) cancel(); });
  return {
    change, pick, cancel,
    // Inspect mode must never intercept an agent's own click. Defer user resizes during
    // measurements so the current screenshot and its reported viewport stay consistent.
    async during(fn) {
      cancel(); agentBusy = true;
      try { return await fn(); }
      finally { agentBusy = false; apply(); }
    },
  };
}

module.exports = { layout, describe, createPreview };
