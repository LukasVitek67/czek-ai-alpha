'use strict';
// Parametry pro FigCraft tak, jak je modely opravdu píšou (historie 10.–19. 12.) → tak, jak je FigCraft bere.
// Opravuje jen jednoznačné věci; zbytek vrátí přesnou chybou FigCraftu.
const CREATE = new Set(['type', 'x', 'y', 'width', 'height', 'parent', 'index', 'name', 'text', 'characters', 'path', 'points', 'closed', 'props', 'select', 'children']);
const MODE = { row: 'horizontal', column: 'vertical', col: 'vertical', flex: 'horizontal', 'flex-row': 'horizontal', 'flex-col': 'vertical', none: null };
const ALIGN = { start: 'min', 'flex-start': 'min', left: 'min', top: 'min', end: 'max', 'flex-end': 'max', right: 'max', bottom: 'max', 'space-between': 'spaceBetween', 'space-around': 'spaceAround', 'space-evenly': 'spaceEvenly', space_between: 'spaceBetween' };
const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** {r,g,b,a} v 0–1 i 0–255 → #RRGGBB(AA). */
function color(v) {
  if (!obj(v) || !['r', 'g', 'b'].every((k) => typeof v[k] === 'number')) return v;
  const big = Math.max(v.r, v.g, v.b) > 1 ? 1 : 255, h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return '#' + [v.r, v.g, v.b].map((n) => h(n * big)).join('') + (typeof v.a === 'number' && v.a < 1 ? h(v.a * 255) : '');
}
function paint(v) {
  if (Array.isArray(v)) return v.map(paint);
  if (!obj(v)) return v;
  const c = color(v); if (typeof c === 'string') return c;
  const o = { ...v }; if (typeof o.type === 'string' && /^(solid|none)$/i.test(o.type)) { if (/none/i.test(o.type)) return 'none'; const x = color(o.color ?? o.value); return typeof x === 'string' && o.opacity == null ? x : { ...o, type: 'solid', color: x, ...('value' in o ? { value: undefined } : {}) }; }
  if (o.color) o.color = color(o.color); if (Array.isArray(o.stops)) o.stops = o.stops.map((s) => (obj(s) ? { ...s, color: color(s.color) } : s)); return o;
}
function props(p) {
  if (!obj(p)) return p;
  let o = { ...p };
  if (obj(o.layout)) { const { mode, direction, type, ...rest } = o.layout, m = mode ?? direction ?? type; o = { ...rest, ...o, layout: m ?? 'vertical' }; } // layout: {mode, gap, padding} → vedle sebe
  if (typeof o.layout === 'string') { const l = o.layout.toLowerCase(); o.layout = l in MODE ? MODE[l] : l; }
  for (const [a, b] of [['alignItems', 'crossAlign'], ['justifyContent', 'mainAlign'], ['borderRadius', 'cornerRadius'], ['radius', 'cornerRadius'], ['backgroundColor', 'fill'], ['background', 'fill']]) if (o[a] !== undefined) { if (o[b] === undefined) o[b] = o[a]; delete o[a]; }
  for (const k of ['mainAlign', 'crossAlign']) if (ALIGN[o[k]]) o[k] = ALIGN[o[k]];
  for (const k of ['layoutAlign', 'layoutGrow', 'icon']) delete o[k]; // z Figma API, FigCraft je nemá a na výsledku nic nemění
  if (o.clipContent !== undefined || o.clipsContent !== undefined) { o.clip = o.clip ?? o.clipContent ?? o.clipsContent; delete o.clipContent; delete o.clipsContent; }
  if (obj(o.padding)) { const q = o.padding; o.padding = [q.top ?? q.y ?? q.vertical ?? 0, q.right ?? q.x ?? q.horizontal ?? 0, q.bottom ?? q.y ?? q.vertical ?? 0, q.left ?? q.x ?? q.horizontal ?? 0]; }
  if (Array.isArray(o.padding) && o.padding.length === 2) o.padding = [o.padding[0], o.padding[1], o.padding[0], o.padding[1]];
  for (const k of ['fill', 'fills', 'stroke', 'strokes', 'textFills', 'color']) if (o[k] !== undefined) o[k] = paint(o[k]);
  if (typeof o.fills === 'string' && o.fills === 'none') { delete o.fills; o.fill = 'none'; }
  if (Array.isArray(o.fills) && o.fills.length && o.fills.every((x) => x === 'none')) { delete o.fills; o.fill = 'none'; }
  return o;
}
/** Parametry jednoho příkazu. names = jména vrstev z dřívějších dávek („as“) → id. */
function params(command, p, names = new Map(), refs = new Set()) {
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { throw new Error(`${command}: params is not valid JSON: ${e.message}`); } }
  if (!obj(p)) return {};
  const ref = (v) => (typeof v === 'string' && refs.has(v) ? { $ref: v } : typeof v === 'string' && names.has(v) ? names.get(v) : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v);
  const o = { ...p };
  if (o.parent == null) { const alt = o.parentId ?? o.parent_id; if (alt != null) o.parent = alt; } delete o.parentId; delete o.parent_id;
  for (const k of ['parent', 'id']) if (o[k] != null) o[k] = ref(o[k]);
  if (o.ids != null) o.ids = (Array.isArray(o.ids) ? o.ids : [o.ids]).map(ref);
  if (command === 'node.create') {
    for (const k of Object.keys(o)) if (!CREATE.has(k)) { o.props = { ...o.props, [k]: o.props?.[k] ?? o[k] }; delete o[k]; } // fill, gap… o úroveň výš
    if (o.type === undefined) o.type = o.text != null || o.characters != null ? 'text' : 'frame';
    if (typeof o.type === 'string') { const t = o.type.toLowerCase(); o.type = { group: 'frame', rect: 'rectangle', div: 'frame', container: 'frame', box: 'frame', image: 'rectangle', circle: 'ellipse' }[t] || t; }
    if (o.props?.color !== undefined && o.type === 'text') { o.props = { ...o.props, textFills: o.props.textFills ?? o.props.color }; delete o.props.color; }
    if (o.props?.content !== undefined && o.text == null) { o.text = o.props.content; const { content, ...r } = o.props; o.props = r; }
    if (Array.isArray(o.children)) o.children = o.children.map((c) => { const { parent, ...r } = params('node.create', c, names, refs); return r; });
  }
  if (command === 'node.set' && !obj(o.props)) { const { id, ids, ...r } = o; if (Object.keys(r).length) return { ...(id != null ? { id } : {}), ...(ids ? { ids } : {}), props: props(r) }; }
  if (obj(o.props)) o.props = props(o.props);
  return o;
}
/** Krok dávky: parametry i mimo „params“ ({command, ids, props}). */
function step(s, i, names, refs) {
  if (!obj(s) || !(s.command || s.cmd || s.id && /\./.test(s.id))) throw new Error(`step ${i + 1}: needs {"command": "…", "params": {…}}`);
  const { command, cmd, as, params: p, label, ...flat } = s, c = command || cmd;
  const own = typeof p === 'string' ? params(c, p) : p;
  return { command: c, params: params(c, { ...flat, ...(obj(own) ? own : {}) }, names, refs), ...(as ? { as: String(as) } : {}) };
}
/** Nejbližší skutečné příkazy k vymyšlenému jménu. */
function closest(name, ids) {
  const w = (s) => String(s).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((x) => x && !/^(by|ids?|document|the|layers?)$/.test(x)), a = w(name);
  return ids.map((id) => [id, w(id).reduce((n, x) => n + (a.includes(x) ? 2 : a.some((y) => y.startsWith(x) || x.startsWith(y)) ? 1 : 0), 0)]).filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1] || x[0].length - y[0].length).slice(0, 6).map((x) => x[0]);
}
module.exports = { params, props, step, color, closest };
