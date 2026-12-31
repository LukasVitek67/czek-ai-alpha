'use strict';
// Výběr modelu u zprávy. Zadání uživatele 31. 12. 2026: „přehledné a nepřehlcené, jako to má T3 Code“: vlevo ikony služeb (czek-ai, Claude,
// ChatGPT, Gemini…), po kliknutí jen hlavní modely a vedle nich effort; u czek-ai jen tiery, jednotlivé modely až po zapnutí. Rozvržení je podle
// výběru modelu v T3 Code (MIT, T3 Tools Inc.; THIRD-PARTY-NOTICES.md), kód je vlastní. Seznam, výběr i effort bere rovnou z OpenCode:
// patchModels() zpřístupní jeho objekt `model.selection`. Když se místo v jeho kódu nenajde, zůstane původní nabídka OpenCode.

/** Dvě pole zprávy v OpenCode 1.19.5 (chat a nový chat) a příkaz „Vybrat model“ (Ctrl+', /model). */
function patchModels(code) {
  const memo = /\(\(\)=>\["default",\.\.\.([\w$]+)\.controls\.model\.selection\.variant\.list\(\)\]\)/g;
  const found = [...code.matchAll(memo)]; if (!found.length || found.length > 3) return code;
  let out = code.replace(memo, (_all, e) => `(()=>{const s=${e}.controls.model.selection;s.current();s.variant.current();window.__czekModelNow?.(()=>${e}.controls.model.selection);window.__czekModel=()=>${e}.controls.model.selection;return["default",...s.variant.list()]})`);
  const cmd = /(id:"model\.choose"[^{}]{1,240}?slash:"model",onSelect:)([\w$]+)(\}\))/g;
  if ([...out.matchAll(cmd)].length === 1) out = out.replace(cmd, (_all, pre, fn, end) => `${pre}()=>{window.__czekPickModel?.()||${fn}()}${end}`);
  return out;
}

function page(en) {
  if (window.__czekPickModel) return;
  const L = (a, b) => (en ? a : b), NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (v === true) e.setAttribute(k, ''); else if (v != null && v !== false) e.setAttribute(k, v); e.append(...kids.flat().filter((x) => x != null && x !== false)); return e; };
  const svg = (box, paths, attrs = {}) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true'); for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v); for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); } return s; };
  const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  // Znaky služeb jen označují, čí model to je. Claude: Anthropic; OpenAI a Google: ikony z OpenCode (MIT).
  const ICON = {
    claude: () => svg('0 0 256 257', ['m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0 82.05 1.426l4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999-.064.065Z'], { fill: '#d97757' }),
    openai: () => svg('0 0 40 40', ['M32.8377 17.282C33.2127 16.25 33.3072 15.218 33.2127 14.1875C33.1197 13.1571 32.7447 12.1251 32.2752 11.1876C31.4322 9.78209 30.2127 8.6571 28.8072 8.0001C27.3072 7.34461 25.7127 7.15711 24.1197 7.53211C23.3698 6.78212 22.5253 6.12512 21.5878 5.65713C20.6503 5.18913 19.5253 5.00013 18.4948 5.00013C16.8851 4.99074 15.3125 5.48246 13.9948 6.40712C12.6824 7.34311 11.7449 8.6571 11.2754 10.1571C10.1504 10.4376 9.21289 10.9071 8.27539 11.4696C7.4324 12.1251 6.77541 12.9696 6.21291 13.8126C5.36992 15.2195 5.08792 16.8125 5.27542 18.407C5.46399 19.9968 6.11605 21.496 7.1504 22.718C6.79608 23.7086 6.66795 24.7659 6.77541 25.8124C6.86991 26.8444 7.2449 27.8749 7.7129 28.8124C8.55739 30.2194 9.77538 31.3444 11.1824 31.9999C12.6824 32.6569 14.2753 32.8444 15.8698 32.4694C16.6198 33.2194 17.4628 33.8749 18.4003 34.3444C19.3378 34.8139 20.4628 34.9999 21.4948 34.9999C23.1043 35.0097 24.6769 34.5185 25.9947 33.5944C27.3072 32.6569 28.2447 31.3444 28.7127 29.8444C29.7719 29.6432 30.7682 29.1934 31.6197 28.5319C32.4627 27.8749 33.2127 27.1249 33.6822 26.1874C34.5251 24.7819 34.8071 23.1875 34.6196 21.5945C34.4322 20 33.8697 18.5015 32.8377 17.282ZM21.5878 33.0304C20.0878 33.0304 18.9628 32.5609 17.9323 31.7179C17.9323 31.7179 18.0253 31.6234 18.1198 31.6234L24.1197 28.1554C24.2862 28.0803 24.4196 27.9469 24.4947 27.7804C24.5698 27.636 24.6021 27.4731 24.5877 27.3109V18.875L27.1197 20.375V27.3124C27.1455 28.0547 27.0215 28.7945 26.755 29.4878C26.4885 30.181 26.085 30.8134 25.5687 31.3473C25.0523 31.8811 24.4337 32.3054 23.7497 32.5949C23.0658 32.8843 22.3305 33.0314 21.5878 33.0304ZM9.49488 27.8749C8.83789 26.7499 8.55739 25.4374 8.83789 24.125C8.83789 24.125 8.93239 24.2195 9.02539 24.2195L15.0253 27.6874C15.1693 27.7638 15.3325 27.7966 15.4948 27.7819C15.6823 27.7819 15.8698 27.7819 15.9628 27.6874L23.2753 23.4695V26.3749L17.1823 29.9374C16.5506 30.3042 15.8527 30.5427 15.1287 30.6393C14.4046 30.7358 13.6686 30.6884 12.9629 30.4999C11.4629 30.1249 10.2449 29.1874 9.49488 27.8749ZM7.9004 14.8445C8.56239 13.7234 9.58826 12.8627 10.8074 12.4056V19.532C10.8074 19.718 10.8074 19.907 10.9004 20C10.9755 20.1665 11.1089 20.2998 11.2754 20.375L18.5878 24.5944L16.0573 26.0944L10.0574 22.625C9.41842 22.2639 8.85742 21.7797 8.40684 21.2004C7.95627 20.6211 7.62506 19.9582 7.4324 19.25C7.05741 17.8445 7.1504 16.157 7.9004 14.8445ZM28.6197 19.625L21.3073 15.407L23.8377 13.9071L29.8377 17.375C30.7752 17.9375 31.5252 18.6875 31.9947 19.625C32.4642 20.5625 32.7447 21.5945 32.6502 22.7195C32.5603 23.7755 32.1699 24.7837 31.5252 25.6249C30.8697 26.4694 30.0252 27.1249 28.9947 27.4999V20.375C28.9947 20.1875 28.9947 20 28.9002 19.907C28.9002 19.907 28.8072 19.718 28.6197 19.625ZM31.1502 15.875C31.1502 15.875 31.0572 15.782 30.9627 15.782L24.9627 12.3126C24.7752 12.2196 24.6822 12.2196 24.4947 12.2196C24.3072 12.2196 24.1197 12.2196 24.0252 12.3126L16.7128 16.532V13.6251L22.8073 10.0626C23.7448 9.50009 24.7752 9.31259 25.9002 9.31259C26.9322 9.31259 27.9627 9.68759 28.9002 10.3446C29.7447 11.0001 30.4947 11.8446 30.8697 12.7821C31.2447 13.7196 31.3377 14.8445 31.1502 15.875ZM15.4003 21.125L12.8699 19.625V12.5946C12.8699 11.5626 13.1503 10.4376 13.7128 9.59459C14.2753 8.6571 15.1198 8.0001 16.0573 7.53211C17.0127 7.05249 18.0956 6.88812 19.1503 7.06261C20.1823 7.15711 21.2128 7.62511 22.0573 8.2821C22.0573 8.2821 21.9628 8.3751 21.8698 8.3751L15.8698 11.8446C15.7033 11.9197 15.57 12.0531 15.4948 12.2196C15.4003 12.4071 15.4003 12.5001 15.4003 12.6876V21.125ZM16.7128 18.125L19.9948 16.25L23.2753 18.125V21.875L19.9948 23.75L16.7128 21.875V18.125Z'], { fill: 'currentColor' }),
    google: () => svg('0 0 40 40', ['M37 20.034C27.8809 20.5837 20.5808 27.8809 20.0326 37H19.966C19.4163 27.8809 12.1177 20.5837 3 20.034V19.9674C12.1191 19.4163 19.4163 12.1191 19.966 3H20.0326C20.5822 12.1191 27.8809 19.4163 37 19.9674V20.034Z'], { fill: 'currentColor' }),
    more: () => svg('0 0 24 24', ['M12 5v14M5 12h14'], stroke), search: () => svg('0 0 24 24', ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z', 'm20 20-4-4'], stroke), check: () => svg('0 0 24 24', ['m5 12.5 4.5 4.5L19 7.5'], { ...stroke, 'stroke-width': '2' }),
    local: () => svg('0 0 24 24', ['M4 5h16v11H4z', 'M9 20h6M12 16v4'], stroke), down: () => svg('0 0 24 24', ['m7 10 5 5 5-5'], stroke),
  };
  const sprite = () => { const u = document.querySelector('svg[data-component="provider-icon"] use')?.getAttribute('href'); if (u) sprite.url = u.split('#')[0]; return sprite.url || ''; };
  const logo = (id) => { const s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', `${sprite()}#${id}`); s.append(u); return s; };
  const iconOf = (g) => (g.id === 'czek' ? el('i', { 'data-czek-mark': true, 'aria-hidden': 'true' }) : ICON[g.icon]?.() || (sprite() ? logo(g.icon) : el('b', { 'data-letter': true, 'aria-hidden': 'true' }, g.name[0].toUpperCase())));

  // ---------------------------------------------------------------- co kam patří
  const OURS = /^(?:opencode-omniroute|omniroute|zdarma|opencode)$/, BRANDS = [
    { id: 'czek', name: 'czek-ai', has: (p) => OURS.test(p) },
    { id: 'claude', name: 'Claude', icon: 'claude', plan: 'claude', has: (p) => p === 'agent-claude' || p === 'anthropic' },
    { id: 'chatgpt', name: 'ChatGPT', icon: 'openai', plan: 'codex', has: (p) => p === 'agent-codex' || p === 'openai' },
    { id: 'gemini', name: 'Gemini', icon: 'google', plan: 'antigravity', has: (p) => p === 'agent-antigravity' || p === 'google' },
  ];
  const TIERS = [
    ['max', 'Max', L('The strongest free models. A good default.', 'Nejsilnější modely zdarma. Dobrá výchozí volba.')], ['high', 'Code', L('Specialists in code.', 'Specialisté na kód.')],
    ['mid', 'Context', L('For big projects and long chats.', 'Pro velké projekty a dlouhé chaty.')], ['low', 'Fast', L('Quick answers to small things.', 'Rychlé odpovědi na drobnosti.')],
    ['auto', 'Auto', L('Picks a tier by the task.', 'Vybere tier podle úkolu.')], ['unlimited', 'Reserve', L('When the daily limits run out.', 'Když dojdou denní limity.')], ['unfiltered', 'Unfiltered', L('Models without built-in refusals.', 'Modely bez vestavěného odmítání.')],
  ];
  // id bývá „zdarma-max“, po novém načtení katalogu OmniRoute i samotné UUID se jménem „Tier · Max (60 modelů)“
  const tierOf = (m) => { const id = m.id.replace(/^zdarma-/, ''), t = TIERS.find((x) => x[0] === id); if (t) return t; const n = /^(?:Tier · )?(Max|Code|Context|Fast|Reserve|Unfiltered|Auto)(?= ·| \(|$)/.exec(m.name || '')?.[1]; return n && OURS.test(m.provider.id) && m.provider.id !== 'opencode' ? TIERS.find((x) => x[1] === n) : null; };
  // „GLM 5.3 · 2× (OpenRouter, AIHubMix)“ → jméno a odkud; „Opus 5.6 · Claude Code“ → Opus 5.6
  const nameOf = (m) => { const n = String(m.name || m.id), x = / · \d+× ?\(([^)]*)\)\s*$/.exec(n); if (x) { const from = x[1].split(/,\s*/); return { name: n.slice(0, x.index), from: from.length > 1 ? L(`${from.length} services`, `${from.length} ${from.length < 5 ? 'služby' : 'služeb'}`) : from[0], title: x[1] }; } const i = n.lastIndexOf(' · '); return i > 0 && /^agent-/.test(m.provider.id) ? { name: n.slice(0, i), from: '' } : { name: n, from: '' }; };
  const family = (n) => n.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\d+(?:\.\d+)*/g, ' ').replace(/[^\p{L}]+/gu, ' ').trim(), version = (n) => (/(\d+)(?:\.(\d+))?/.exec(n) || []).slice(1).reduce((a, x, i) => a + Number(x || 0) / 100 ** i, 0);
  // jednotlivé modely od nejsilnějšího, stejně jako je řadí tiery
  let order = null; const rank = (m) => { const id = m.id.replace(/^united:/, ''), i = m.provider.id === 'opencode' ? order?.native?.get(id) : order?.united?.get(id); return i == null ? 1e6 : i * 2 + (m.provider.id === 'opencode' ? 1 : 0); };
  let get = null; const sel = () => { try { return get?.() || null; } catch { return null; } };
  const keyOf = (m) => m.provider.id + ':' + m.id, same = (a, b) => !!a && !!b && keyOf(a) === keyOf(b);
  const groupOf = (m) => BRANDS.find((b) => b.has(m.provider.id)) || { id: 'p:' + m.provider.id, name: m.provider.id === 'czek-local' ? L('On this computer', 'V tomhle počítači') : m.provider.name || m.provider.id, icon: m.provider.id === 'czek-local' ? 'local' : m.provider.id.replace(/^custom:/, '') };
  function groups() {
    const s = sel(), all = (s?.list() || []).filter((m) => m?.provider), now = s?.current(), out = new Map(BRANDS.map((b) => [b.id, { ...b, main: [], more: [] }]));
    for (const m of all) { if (!same(m, now) && s.visible && !s.visible({ providerID: m.provider.id, modelID: m.id }) && !tierOf(m)) continue; const g = groupOf(m); if (!out.has(g.id)) out.set(g.id, { ...g, main: [], more: [] }); out.get(g.id).main.push(m); }
    const cz = out.get('czek'), tiers = new Map(), single = [];
    for (const m of cz.main) { const t = tierOf(m); if (!t) single.push(m); else { const had = tiers.get(t[0]); if (!had || same(m, now) || (had.provider.id !== 'opencode-omniroute' && m.provider.id === 'opencode-omniroute' && !same(had, now))) tiers.set(t[0], m); } }
    cz.main = TIERS.map((t) => tiers.get(t[0])).filter(Boolean); cz.more = single.map((m, i) => [rank(m), i, m]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
    for (const g of out.values()) {
      if (g.id === 'czek') continue; const best = new Map(); // z každé řady nejnovější, starší až po rozbalení
      for (const m of g.main) { const n = nameOf(m).name, f = family(n), h = best.get(f); if (!h || version(n) > version(nameOf(h).name)) best.set(f, m); }
      const main = g.main.filter((m) => best.get(family(nameOf(m).name)) === m || same(m, now)); if (main.length < g.main.length) { const rows = [...best.keys()], fam = (m) => rows.indexOf(family(nameOf(m).name)); g.more = g.main.filter((m) => !main.includes(m)).sort((a, b) => fam(a) - fam(b) || version(nameOf(b).name) - version(nameOf(a).name)); g.main = main; }
    }
    return [...out.values()];
  }

  // ---------------------------------------------------------------- okénko
  let root = null, anchor = null, at = '', query = '', active = 0, rows = [], plans = null, seq = 0;
  const KEY = 'czek.models.more', openMore = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }, setMore = (id, on) => { try { localStorage.setItem(KEY, JSON.stringify({ ...openMore(), [id]: on })); } catch { /* soukromý režim */ } };
  const waiting = new Map(); addEventListener('message', (e) => { const r = e.data?.czekRes; if (r && waiting.has(r.n)) { waiting.get(r.n)(r.res); waiting.delete(r.n); } });
  const ask = (op, arg) => new Promise((ok) => { const n = 'models-' + ++seq; waiting.set(n, ok); postMessage({ czekReq: { n, op, arg } }, location.origin); });
  const settings = (p) => { close(false); window.__czekOpenSettings?.(p); };
  function close(focus = true) { if (!root) return false; root.remove(); root = null; anchor?.setAttribute('aria-expanded', 'false'); if (focus) (document.querySelector('form [contenteditable=true], [data-component="prompt-input"]') || anchor)?.focus(); return true; }
  const LEVEL = { default: 'Auto', none: L('Off', 'Vypnuto'), minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }, levelName = (v) => LEVEL[v] || v[0].toUpperCase() + v.slice(1);
  const bars = (i, n) => el('i', { 'data-bars': true, 'aria-hidden': 'true' }, Array.from({ length: n }, (_x, k) => el('b', { 'data-on': k <= i, style: `height:${Math.round(5 + (8 * k) / Math.max(1, n - 1))}px` })));
  function pick(m, done) { const s = sel(); if (!s) return; s.set({ providerID: m.provider.id, modelID: m.id }, { recent: true }); if (done || !Object.keys(m.variants || {}).length) close(); else draw(); }
  const hit = (m) => { const q = plainText(query), n = nameOf(m), t = tierOf(m); return q.split(/\s+/).every((w) => plainText([n.name, n.title, m.id, t?.[1], t?.[2], groupOf(m).name].join(' ')).includes(w)); }, plainText = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  function row(m, g, now, showIcon) {
    const t = tierOf(m), n = nameOf(m), on = same(m, now), i = rows.length; rows.push({ m });
    const b = el('div', { role: 'option', id: 'czek-m-' + i, 'aria-selected': String(on), 'data-model': keyOf(m), 'data-i': i, title: n.title || null }, showIcon && el('span', { 'data-ico': true }, iconOf(g)),
      el('span', { 'data-txt': true }, el('strong', {}, t ? t[1] : n.name), t ? el('small', {}, t[2]) : n.from ? el('small', {}, n.from) : null), on && ICON.check());
    b.addEventListener('click', () => pick(m, on)); b.addEventListener('mousemove', () => mark(i)); return b;
  }
  function mark(i, scroll) { active = Math.max(0, Math.min(rows.length - 1, i)); root?.querySelectorAll('[data-i]').forEach((e) => e.toggleAttribute('data-active', Number(e.dataset.i) === active)); const e = root?.querySelector(`[data-i="${active}"]`); root?.querySelector('input')?.setAttribute('aria-activedescendant', e?.id || ''); if (scroll) e?.scrollIntoView({ block: 'nearest' }); }
  const planOf = (g) => plans?.find((p) => p.id === g.plan);
  // starší program nové modely nezná (src/agents/claude.js FRESH) → aktualizace rovnou odsud
  function outdated(g) {
    const p = planOf(g), busy = p?.job?.kind === 'update'; if (!p?.oldModels && !busy) return null;
    return el('div', { 'data-old': true, role: 'status' }, el('p', {}, busy ? L(`Updating ${p.name}…`, `Aktualizuji ${p.name}…`) : p.failed ? L('The update failed: ', 'Aktualizace selhala: ') + p.failed : L(`${p.oldModels} need a newer ${p.name}. You have ${p.version}.`, `${p.oldModels} umí až novější ${p.name}. Máš ${p.version}.`)),
      !busy && action(L('Update', 'Aktualizovat'), async () => { p.job = { kind: 'update' }; draw(); let r = await ask('agentUpdate', g.plan); while (r?.list && root) { plans = r.list; draw(); if (!planOf(g)?.job) break; await new Promise((ok) => setTimeout(ok, 1500)); r = await ask('agents'); } }));
  }
  function connect(g) {
    const p = planOf(g), off = p?.state === 'in' && !p.on, wait = p?.on && p.state === 'in';
    const say = !plans ? L('Checking your account…', 'Zjišťuji stav účtu…') : wait ? L('Turned on. Models are loading…', 'Zapnuto. Modely se načítají…') : off ? L(`Signed in${p.plan ? ' with ' + p.plan : ''}, but turned off here.`, `Přihlášeno${p.plan ? ' (' + p.plan + ')' : ''}, jen je tady vypnuté.`) : L(`Use the ${g.name} plan you already pay for.`, `Použij předplatné ${g.name}, které už platíš.`);
    return el('div', { 'data-connect': true }, iconOf(g), el('strong', {}, g.name), el('p', {}, say), plans && !wait && action(off ? L('Turn on', 'Zapnout') : L('Sign in', 'Přihlásit'), async () => { if (!off) return settings('plans'); p.on = true; draw(); const r = await ask('agentOn', g.plan); if (r?.list) plans = r.list; draw(); }, { 'data-main': true }));
  }
  const action = (label, run, attrs = {}) => { const b = el('button', { type: 'button', ...attrs }, label); b.addEventListener('click', run); return b; };
  function draw() {
    if (!root) return; const s = sel(), now = s?.current(), gs = groups(), g = gs.find((x) => x.id === at) || gs[0]; at = g.id; rows = [];
    const rail = root.querySelector('[data-rail]'), list = root.querySelector('[role=listbox]'), foot = root.querySelector('footer'), side = root.querySelector('[data-effort]'), focused = rail.contains(document.activeElement);
    rail.replaceChildren(...gs.map((x) => { const b = action(iconOf(x), () => { at = x.id; query = ''; root.querySelector('input').value = ''; draw(); mark(Math.max(0, rows.findIndex((r) => same(r.m, sel()?.current()))), true); if (!focused) root.querySelector('input').focus(); }, { role: 'tab', 'aria-selected': String(!query && x.id === at), 'aria-label': x.name, title: x.name, 'data-group': x.id, 'data-off': !x.main.length, tabindex: x.id === at ? '0' : '-1' }); return b; }), el('span', { 'data-gap': true }), action(ICON.more(), () => settings('providers'), { 'aria-label': L('Add a service', 'Přidat službu'), title: L('Add a service', 'Přidat službu'), 'data-add': true, tabindex: '-1' }));
    if (focused) rail.querySelector('[aria-selected="true"]')?.focus();
    foot.replaceChildren(); let kids = [];
    if (query) { for (const x of gs) for (const m of [...x.main, ...x.more]) if (hit(m)) kids.push(row(m, x, now, true)); kids = kids.slice(0, 80); if (!kids.length) kids = [el('p', { 'data-none': true }, L('Nothing found.', 'Nic jsem nenašel.'))]; } else if (!g.main.length && !g.more.length) kids = [g.plan ? connect(g) : el('p', { 'data-none': true }, L('Models are loading…', 'Modely se načítají…'))];
    else {
      kids = g.main.map((m) => row(m, g, now)); const more = !g.main.length || !!openMore()[g.id] || g.more.some((m) => same(m, now));
      if (!g.main.length) kids.push(el('p', { 'data-none': true }, L('Tiers are loading. You can use these models right away.', 'Tiery se načítají. Tyhle modely můžeš použít hned.')));
      if (g.more.length) {
        if (more) kids.push(el('div', { 'data-sep': true, role: 'presentation' }, g.id === 'czek' ? L('Individual models', 'Jednotlivé modely') : L('Older models', 'Starší modely')), ...g.more.map((m) => row(m, g, now)));
        const sw = action([el('span', {}, g.id === 'czek' ? L('Advanced view', 'Podrobný výběr') : L('Older models', 'Starší modely')), el('i', { 'data-knob': true })], () => { setMore(g.id, !more); draw(); const sep = root.querySelector('[data-sep]'); if (!more && sep) { mark(g.main.length); sep.scrollIntoView({ block: 'start' }); } else mark(0); }, { role: 'switch', 'aria-checked': String(more), 'data-more': true }); foot.append(sw);
      }
      const old = g.plan && outdated(g); if (old) kids.push(old);
      if (g.id === 'czek' && more) foot.append(action(L('Manage', 'Spravovat'), () => settings('models')));
    }
    foot.hidden = !foot.childNodes.length; list.replaceChildren(...kids);
    // effort vybraného modelu; tiery ho nemají, tak sloupec není
    const lv = !query && now && groupOf(now).id === at ? s.variant.list() : [], cur = s?.variant.current() ?? 'default'; side.hidden = !lv.length;
    side.replaceChildren(...(lv.length ? [el('h3', { id: 'czek-eff' }, 'Effort'), el('div', { role: 'radiogroup', 'aria-labelledby': 'czek-eff' }, ['default', ...lv].map((v) => action([v !== 'default' && bars(lv.indexOf(v), lv.length), el('span', {}, levelName(v)), v === cur && ICON.check()], () => { sel()?.variant.set(v === 'default' ? undefined : v); close(); }, { role: 'radio', 'aria-checked': String(v === cur), 'data-level': v, title: v === 'default' ? L('Picks the effort by the task. Opus 5 and newer always gets Medium.', 'Zvolí effort podle úkolu. Opus 5 a novější má vždy Medium.') : null, tabindex: v === cur ? '0' : '-1' })))] : []));
    mark(active);
  }
  function place() {
    if (!root || !anchor?.isConnected) return close(false); const r = anchor.getBoundingClientRect(), w = root.offsetWidth, h = root.offsetHeight, up = r.top - 8 >= h || r.top > innerHeight - r.bottom;
    root.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px'; root.style.top = Math.max(8, Math.min(up ? r.top - h - 6 : r.bottom + 6, innerHeight - h - 8)) + 'px';
  }
  function open(from) {
    const s = sel(); if (!s?.list?.().length) return false; if (root) { close(); return true; }
    anchor = from || document.querySelector('[data-action="prompt-model"]'); if (!anchor) return false; const now = s.current(); at = now ? groupOf(now).id : 'czek'; query = ''; active = 0;
    const input = el('input', { type: 'text', placeholder: L('Search all models', 'Hledat ve všech modelech'), 'aria-label': L('Search all models', 'Hledat ve všech modelech'), role: 'combobox', 'aria-controls': 'czek-mlist', 'aria-expanded': 'true', autocomplete: 'off', spellcheck: 'false' });
    root = el('div', { 'data-czek-models': true, role: 'dialog', 'aria-label': L('Choose a model', 'Vybrat model') }, el('div', { 'data-rail': true, role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': L('Services', 'Služby') }), el('div', { 'data-body': true }, el('label', { 'data-find': true }, ICON.search(), input), el('div', { role: 'listbox', id: 'czek-mlist', 'aria-label': L('Models', 'Modely') }), el('footer')), el('div', { 'data-effort': true, hidden: true }));
    input.addEventListener('input', () => { query = input.value.trim(); active = 0; draw(); }); root.addEventListener('keydown', onKey); document.body.append(root); anchor.setAttribute('aria-expanded', 'true'); draw(); mark(Math.max(0, rows.findIndex((r) => same(r.m, now))), true); place(); input.focus();
    if (!order) ask('tiers').then((r) => { if (!Array.isArray(r?.united)) return; const map = (l) => new Map((l || []).map((x, i) => [x, i])); order = { united: map(r.united), native: map(r.native) }; if (root) draw(); });
    ask('agents').then((r) => { if (r?.list) { plans = r.list; if (root && !query && (!groups().find((x) => x.id === at)?.main.length || plans.some((p) => p.oldModels || p.job))) draw(); } }); return true;
  }
  function onKey(e) {
    if (e.isComposing) return; const input = root.querySelector('input'), stop = () => { e.preventDefault(); e.stopPropagation(); }, in_ = (q) => e.target.closest?.(q), move = (q, d) => { const l = [...root.querySelectorAll(q)], i = l.indexOf(document.activeElement); l[(i + d + l.length) % l.length]?.focus(); };
    if (e.key === 'Escape') { stop(); close(); } else if (in_('[data-rail]')) { if (e.key === 'ArrowDown') { stop(); move('[data-rail] button', 1); } else if (e.key === 'ArrowUp') { stop(); move('[data-rail] button', -1); } else if (e.key === 'ArrowRight') { stop(); input.focus(); } } else if (in_('[data-effort]')) { if (e.key === 'ArrowDown') { stop(); move('[data-level]', 1); } else if (e.key === 'ArrowUp') { stop(); move('[data-level]', -1); } else if (e.key === 'ArrowLeft') { stop(); input.focus(); } } else if (e.target === input) {
      if (e.key === 'ArrowDown') { stop(); mark(active + 1 >= rows.length ? 0 : active + 1, true); } else if (e.key === 'ArrowUp') { stop(); mark(active ? active - 1 : rows.length - 1, true); } else if (e.key === 'Enter') { stop(); const r = rows[active]; if (r) pick(r.m, true); } else if (e.key === 'ArrowLeft' && !input.value) { stop(); root.querySelector('[data-rail] [aria-selected="true"]')?.focus(); } else if (e.key === 'ArrowRight' && input.selectionStart === input.value.length) { const l = root.querySelector('[data-level][aria-checked="true"]'); if (l) { stop(); l.focus(); } }
    }
  }
  document.addEventListener('pointerdown', (e) => { if (root && !root.contains(e.target) && !anchor?.contains(e.target)) close(false); }, true); addEventListener('resize', () => place()); addEventListener('blur', () => { /* přepnutí okna nabídku nezavírá */ });

  // ---------------------------------------------------------------- tlačítko v poli zprávy: ikona, krátké jméno, effort
  function face() {
    const s = sel(), m = s?.current(); if (!m) return;
    for (const b of document.querySelectorAll('[data-action="prompt-model"]')) {
      const t = tierOf(m), n = nameOf(m), v = s.variant.list().length ? s.variant.current() || 'default' : null, g = groupOf(m), k = [keyOf(m), t?.[1] || n.name, v].join('|'); let f = b.querySelector(':scope > [data-czek-face]'); if (f?.dataset.k === k) continue;
      const fresh = el('span', { 'data-czek-face': true, 'data-k': k }, iconOf(g), el('span', { 'data-name': true }, t ? t[1] : n.name), v && el('small', {}, levelName(v)), ICON.down()); if (f) f.replaceWith(fresh); else b.append(fresh); b.setAttribute('data-czek-faced', ''); b.closest('[data-component="prompt-model-control"]')?.setAttribute('data-czek-faced-in', ''); b.title = [g.name, t ? t[1] + ' · ' + t[2] : n.name, v && 'Effort: ' + levelName(v)].filter(Boolean).join(' · ');
    }
  }
  let due = 0; const soon = () => { if (!due) due = setTimeout(() => { due = 0; face(); if (root) { draw(); } }, 0); };
  window.__czekModelNow = (fn) => { get = fn; soon(); }; if (window.__czekModel) window.__czekModelNow(window.__czekModel); window.__czekPickModel = () => open();
  // nové tlačítko se ohlásí samo animací v CSS, nemusí se na něj hlídat celá stránka
  document.addEventListener('animationstart', (e) => { if (e.animationName === 'czekFace') soon(); }, true);
  const mine = (e) => { const b = e.target?.closest?.('[data-action="prompt-model"]'); return b && sel()?.list?.().length ? b : null; };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) window.addEventListener(type, (e) => { if (e.button === 0 && mine(e)) { e.stopImmediatePropagation(); if (type === 'mousedown') e.preventDefault(); } }, true);
  window.addEventListener('click', (e) => { const b = mine(e); if (b) { e.preventDefault(); e.stopImmediatePropagation(); open(b); } }, true);
  window.addEventListener('keydown', (e) => { if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && document.activeElement?.matches?.('[data-action="prompt-model"]')) { const b = mine(e); if (b) { e.preventDefault(); e.stopImmediatePropagation(); open(b); } } }, true);
}
const modelsScript = (lang) => `(${page.toString()})(${lang === 'en'});`;

const MODELS_CSS = `
@keyframes czekFace { from { opacity: .99; } }
[data-action="prompt-model"]:not([data-czek-faced]) { animation: czekFace 1ms; }
[data-action="prompt-model"][data-czek-faced] > :not([data-czek-face]) { display: none !important; }
[data-component="prompt-model-control"][data-czek-faced-in] ~ [data-component="prompt-variant-control"] { display: none; }
[data-czek-face] { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
[data-czek-face] svg { flex: none; width: 15px; height: 15px; } [data-czek-face] > svg:last-child { width: 14px; height: 14px; margin-left: -2px; opacity: .6; }
[data-czek-face] [data-name] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } [data-czek-face] small { flex: none; color: var(--text-weak); font-size: inherit; }
[data-czek-mark] { display: inline-block; flex: none; width: 15px; height: 15px; background: var(--czek-logo) center / contain no-repeat; }
[data-czek-models] { position: fixed; z-index: 205; display: flex; width: 380px; height: min(380px, calc(100vh - 16px)); overflow: hidden; border: 1px solid var(--v2-border-border-base, var(--border-base)); border-radius: 10px; background: var(--v2-background-bg-base, var(--background-base)); color: var(--text-base); font-size: 13px; line-height: 18px; box-shadow: 0 8px 28px rgb(0 0 0 / .28); -webkit-app-region: no-drag; app-region: no-drag; }
[data-czek-models]:has([data-effort]:not([hidden])) { width: 540px; }
[data-czek-models] [hidden] { display: none !important; }
[data-czek-models] button { border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
[data-czek-models] :is(button, input):focus-visible { outline: 2px solid var(--czek-accent-strong); outline-offset: -2px; }
[data-czek-models] [data-rail] { display: flex; flex: 0 0 48px; flex-direction: column; gap: 4px; padding: 6px; overflow-y: auto; scrollbar-width: none; border-right: 1px solid var(--v2-border-border-muted, var(--border-weak-base)); background: var(--v2-background-bg-deep, var(--background-weak)); }
[data-czek-models] [data-rail] button { position: relative; display: grid; flex: none; place-items: center; width: 36px; height: 36px; padding: 0; border-radius: 7px; color: var(--text-base); }
[data-czek-models] [data-rail] button:hover { background: var(--surface-base-hover); color: var(--text-strong); }
[data-czek-models] [data-rail] button[aria-selected="true"] { background: var(--surface-base-active); color: var(--text-strong); }
[data-czek-models] [data-rail] button[aria-selected="true"]::after { content: ''; position: absolute; top: 9px; right: -6px; bottom: 9px; width: 3px; border-radius: 2px; background: var(--czek-accent-strong); }
[data-czek-models] [data-rail] :is(svg, [data-czek-mark]) { width: 20px; height: 20px; } [data-czek-models] [data-rail] [data-off]:not(:hover, [aria-selected="true"]) > * { opacity: .45; }
[data-czek-models] [data-letter] { display: grid; place-items: center; width: 20px; height: 20px; font-size: 13px; } [data-czek-models] [data-gap] { flex: 1; } [data-czek-models] [data-rail] [data-add] { color: var(--text-weak); }
[data-czek-models] [data-body] { display: flex; flex: 1; flex-direction: column; min-width: 0; }
[data-czek-models] [data-find] { display: flex; flex: none; align-items: center; gap: 8px; height: 44px; padding: 0 14px; border-bottom: 1px solid var(--v2-border-border-muted, var(--border-weak-base)); color: var(--text-weak); } [data-czek-models] [data-find] svg { flex: none; width: 16px; height: 16px; }
[data-czek-models] input { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0 !important; background: transparent; color: var(--text-strong); font: inherit; } [data-czek-models] input::placeholder { color: var(--text-weak); }
[data-czek-models] [role=listbox] { flex: 1; min-height: 0; padding: 6px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--border-strong-base) transparent; }
[data-czek-models] [role=option] { display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 6px 10px; border-radius: 7px; cursor: pointer; content-visibility: auto; contain-intrinsic-size: auto 36px; }
[data-czek-models] [role=option][data-active] { background: var(--surface-base-hover); } [data-czek-models] [role=option][aria-selected="true"] { background: var(--surface-base-active); }
[data-czek-models] [data-txt] { display: grid; flex: 1; min-width: 0; } [data-czek-models] strong { overflow: hidden; color: var(--text-strong); font-weight: 550; text-overflow: ellipsis; white-space: nowrap; } [data-czek-models] small { overflow: hidden; color: var(--text-weak); font-size: 12px; line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }
[data-czek-models] [role=option] > svg { flex: none; width: 16px; height: 16px; color: var(--czek-accent-strong); } [data-czek-models] [data-ico] :is(svg, [data-czek-mark]) { display: block; width: 16px; height: 16px; }
[data-czek-models] [data-sep] { padding: 12px 10px 4px; color: var(--text-weak); font-size: 12px; } [data-czek-models] [data-none] { margin: 0; padding: 14px 10px; color: var(--text-weak); }
[data-czek-models] footer { display: flex; flex: none; align-items: center; justify-content: space-between; gap: 8px; min-height: 40px; padding: 4px 8px; border-top: 1px solid var(--v2-border-border-muted, var(--border-weak-base)); } [data-czek-models] footer button { display: flex; align-items: center; gap: 10px; height: 30px; padding: 0 8px; border-radius: 6px; } [data-czek-models] footer button:hover { background: var(--surface-base-hover); color: var(--text-strong); }
[data-czek-models] [data-knob] { position: relative; width: 28px; height: 16px; border-radius: 8px; background: var(--border-strong-base); } [data-czek-models] [data-knob]::after { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--background-base); transition: transform .12s; } [data-czek-models] [aria-checked="true"] > [data-knob] { background: var(--czek-accent-strong); } [data-czek-models] [aria-checked="true"] > [data-knob]::after { transform: translateX(12px); }
[data-czek-models] [data-effort] { flex: 0 0 160px; padding: 6px; overflow-y: auto; border-left: 1px solid var(--v2-border-border-muted, var(--border-weak-base)); } [data-czek-models] h3 { margin: 0; padding: 7px 10px 9px; color: var(--text-weak); font-size: 12px; font-weight: 500; line-height: 18px; }
[data-czek-models] [data-level] { display: flex; align-items: center; gap: 10px; width: 100%; height: 34px; padding: 0 10px; border-radius: 7px; text-align: left; } [data-czek-models] [data-level] > span { flex: 1; } [data-czek-models] [data-level]:hover { background: var(--surface-base-hover); color: var(--text-strong); } [data-czek-models] [data-level][aria-checked="true"] { background: var(--surface-base-active); color: var(--text-strong); font-weight: 550; } [data-czek-models] [data-level] svg { width: 15px; height: 15px; color: var(--czek-accent-strong); }
[data-czek-models] [data-bars] { display: flex; align-items: flex-end; gap: 2px; height: 13px; } [data-czek-models] [data-bars] b { width: 3px; border-radius: 1px; background: var(--border-strong-base); } [data-czek-models] [data-bars] b[data-on] { background: var(--text-strong); }
[data-czek-models] [data-old] { display: flex; align-items: center; gap: 12px; margin: 8px 4px 4px; padding: 10px 6px 4px; border-top: 1px solid var(--v2-border-border-muted, var(--border-weak-base)); } [data-czek-models] [data-old] p { flex: 1; margin: 0; color: var(--text-weak); font-size: 12px; line-height: 17px; } [data-czek-models] [data-old] button { flex: none; height: 30px; padding: 0 12px; border: 1px solid var(--border-base, var(--border-weak-base)); border-radius: 7px; color: var(--text-strong); font-weight: 500; } [data-czek-models] [data-old] button:hover { background: var(--surface-base-hover); }
[data-czek-models] [data-connect] { display: grid; justify-items: center; gap: 8px; padding: 44px 24px 0; text-align: center; } [data-czek-models] [data-connect] > svg { width: 32px; height: 32px; } [data-czek-models] [data-connect] p { max-width: 230px; margin: 0; } [data-czek-models] [data-main] { height: 34px; margin-top: 6px; padding: 0 16px; border-radius: 7px; background: var(--czek-accent-strong); color: var(--czek-on-accent, #1b1c1e); font-weight: 600; }
@media (max-width: 580px) { [data-czek-models]:has([data-effort]:not([hidden])) { width: calc(100vw - 16px); } [data-czek-models] [data-effort] { flex-basis: 128px; } }
`;
module.exports = { patchModels, modelsScript, MODELS_CSS };
