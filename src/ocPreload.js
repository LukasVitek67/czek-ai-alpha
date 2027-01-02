'use strict';
// Preload okna OpenCode. Stránce nabízí jen výběr složky přes Zdarmu; navíc
//  - před načtením rozhraní nastaví rozvržení (klasické = chaty svisle vlevo) podle volby v menu Zdarmy,
//  - do panelu Kontext přidá sekci „Limity“ s využitím API a modelů (data z proxy Zdarmy).
const { contextBridge, ipcRenderer } = require('electron');
// Preload běží v sandboxu (sandbox: true): require funguje jen pro 'electron', ne pro vlastní soubory. Dřív tu bylo
// načítání ./pollCadence → „module not found“ a celý preload od 0.15.28 nefungoval (výběr složky, rozvržení,
// panel Limity). Kopie src/pollCadence.js; shodu hlídá test/poll-cadence.js.
const ACTIVE_MS = 1000, IDLE_MS = 2500, HIDDEN_MS = 5000, LIMITS_MS = 8000;
const activeCadence = (hidden, running) => (hidden ? { poll: false, delay: HIDDEN_MS } : { poll: true, delay: running ? ACTIVE_MS : IDLE_MS });
const limitsCadence = (hidden) => ({ poll: !hidden, delay: LIMITS_MS });

let PREFS = {};
try {
  const prefs = ipcRenderer.sendSync('oc:prefs') || {};
  PREFS = prefs;
  {
    const KEY = 'settings.v3'; // úložiště nastavení rozhraní OpenCode (vždy rozložení czek-ai s chaty vlevo)
    let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
    s.general = { ...(s.general || {}), newLayoutDesigns: false, shouldDisplayTabsToast: false };
    localStorage.setItem(KEY, JSON.stringify(s));
  }
  // Okno bez projektu (první spuštění): OpenCode ukáže jen seznam „Nedávné projekty“ a není kam napsat, co chci. Rovnou nový chat.
  if (prefs.startDir && location.pathname === '/') {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('opencode.global.dat:server') || 'null'); } catch {}
    const some = (o) => Object.values(o || {}).some((v) => (Array.isArray(v) ? v.length : v));
    if (!some(saved?.projects) && !some(saved?.lastProject)) {
      const slug = btoa(String.fromCharCode(...new TextEncoder().encode(prefs.startDir))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      location.replace('/' + slug + '/session');
    }
  }
  // Jazyk rozhraní OpenCode podle Zdarmy (Nastavení → Obecné). Jen když si uživatel v OpenCode nevybral
  // jiný jazyk sám: přepíše se hodnota, kterou tam minule dala Zdarma, nebo prázdná.
  if (prefs.lang === 'cs' || prefs.lang === 'en') {
    const LK = 'opencode.global.dat:language';
    const MARK = 'zdarma.ocLanguage';
    let cur = null;
    try { cur = JSON.parse(localStorage.getItem(LK) || 'null')?.locale || null; } catch {}
    const ours = localStorage.getItem(MARK);
    if (cur !== prefs.lang || ours !== prefs.lang) {
      localStorage.setItem(LK, JSON.stringify({ locale: prefs.lang }));
      localStorage.setItem(MARK, prefs.lang);
    }
  }
} catch {}

let bypassPermissionNotices = PREFS.bypassPermissionNotices === true;
ipcRenderer.on('oc:bypass-permission-notices', (_event, on) => { bypassPermissionNotices = on === true; });
contextBridge.exposeInMainWorld('__ZDARMA__', {
  bypassPermissionNotices: () => bypassPermissionNotices,
  /** @returns {Promise<string|string[]|null>} */
  pickFolder: (opts) => ipcRenderer.invoke('oc:pickFolder', { title: String(opts?.title || ''), multiple: !!opts?.multiple }),
  openSettings: (page) => ipcRenderer.invoke('oc:openSettings', page || 'providers'),
  openMonitor: () => ipcRenderer.invoke('oc:openMonitor'),
  project: (op, req) => {
    const dir = currentDir();
    if (!dir || req?.dir !== dir) return Promise.resolve({ error: 'moved' });
    const read = ['files', 'read', 'search', 'status', 'log', 'patch', 'models', 'jobs', 'inspect', 'tasks', 'connections',
      'project', 'scripts', 'branches', 'prompts', 'device', 'result', 'drafts'].includes(op);
    if (!read && !navigator.userActivation.isActive) return Promise.resolve({ error: 'gesture' });
    return ipcRenderer.invoke('oc:project', op, req);
  },
  worktrees: request => request && !navigator.userActivation.isActive
    ? Promise.resolve({ error: 'create' }) : ipcRenderer.invoke('oc:worktrees', request && { ...request, dir: currentDir() }),
});
ipcRenderer.on('oc:project-update', () => window.dispatchEvent(new Event('czek:project-update')));
ipcRenderer.on('oc:show-agents', () => window.dispatchEvent(new Event('czek:show-agents')));

// texty přeložené hlavním procesem (Nastavení → Obecné → Jazyk)
const T = (k, v) => String((PREFS.strings || {})[k] ?? k).replace(/\{(\w+)\}/g, (m, x) => (v && v[x] != null ? String(v[x]) : m));
const LOC = PREFS.locale || 'cs-CZ';
const EN = PREFS.lang === 'en';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function currentSession() {
  const parts = location.pathname.split('/');
  const i = parts.indexOf('session');
  return i > 0 && parts[i + 1] ? parts[i + 1] : null;
}

// velká čísla tokenů čitelně: 54 161 366 → „54,2 M“
function currentDir() {
  const seg = location.pathname.split('/')[1];
  if (!seg) return null;
  try {
    const b64 = seg.replace(/-/g, '+').replace(/_/g, '/');
    return decodeURIComponent(escape(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))));
  } catch { return null; }
}

// ------------------------------------------------------------ Který model právě pracuje

// Štítek hned za výběrem modelu (tlačítko s názvem tierlistu, např. „High · 12 modelů“):
// za tierlistem je vidět skutečný model, který odpovídá (tečka pulzuje, když zrovna pracuje).
function initActive() {
  let threads = PREFS.threads;
  const publishThreads = () => {
    if (threads) window.dispatchEvent(new CustomEvent('czek:threads', { detail: JSON.stringify(threads) }));
  };
  window.addEventListener('czek:threads-ready', publishThreads);
  ipcRenderer.on('oc:threads', (_e, state) => { threads = state; publishThreads(); });
  publishThreads();
  // nastavení (src/ocSettings.js) běží ve stránce a k ipcRenderer nemá přístup – dotazy přenáší preload
  window.addEventListener('message', async (e) => {
    const q = e.source === window && e.data?.czekReq;
    if (!q) return;
    let res;
    try { res = await ipcRenderer.invoke('oc:panel', String(q.op), q.arg); } catch (err) { res = { error: err.message }; }
    window.postMessage({ czekRes: { n: q.n, res } }, location.origin);
  });
  const style = document.createElement('style');
  // Subscription models carry the actual provider in their name. OpenCode labels them
  // "Free" based solely on API cost, which is misleading for a limited plan.
  style.textContent = '[data-slot="list-item"][data-key^="agent-"] [data-component="tag"]{display:none!important}@keyframes zdarmaPulse{0%,100%{opacity:1}50%{opacity:.35}}[data-czek-keys-btn]{flex:none;order:9;height:28px;margin-left:4px;padding:0 10px;border:0;border-radius:6px;background:transparent;color:var(--text-interactive-base);font:inherit;font-size:13px;cursor:pointer}[data-czek-keys-btn]:hover{background:var(--surface-base-hover)}[data-czek-keys-btn]:focus-visible{outline:2px solid var(--czek-accent);outline-offset:-2px}';
  document.head.append(style);
  let tick = 0;
  // uživatel 9. 12.: „ať je vidět přesně jaký model aktuálně pracuje, stačí drobně pod chatem“ → řádek pod polem promptu
  const formOf = () => (document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]'))?.closest('form') || null;
  // „Připojení“ v hlavičce nabídky modelů + smysluplné řazení položek (tiery nahoře, pak modely podle skutečné síly místo abecedy OpenCode)
  let unitedRank = new Map(), nativeRank = new Map(), unitedFetchedAt = 0, pickerObs = null, pickerEvents = null, observedScroll = null, pickerMoved = false;
  // Ve skrytém okně (ZDARMA_HIDDEN=1, document.hidden=true) Chromium pozastaví requestAnimationFrame → použít setTimeout.
  const nextFrame = (fn) => (document.hidden ? setTimeout(fn, 16) : requestAnimationFrame(fn));
  const TIER_PIN = { 'zdarma-max': 1, max: 1, 'zdarma-high': 2, high: 2, 'zdarma-mid': 3, mid: 3, 'zdarma-low': 4, low: 4, 'zdarma-unlimited': 5, unlimited: 5, 'zdarma-auto': 6, auto: 6, 'zdarma-unfiltered': 7, unfiltered: 7, 'auto/coding': 8, 'free-router': 9 };
  const fallbackPickerScore = (id) => {
    const s = String(id || '').toLowerCase();
    let v = 240;
    if (/\bgpt-6(?:\.\d+)?[-_.]?astra/.test(s)) v = 550;
    else if (/claude[-_]opus[-_]?5[._-]6/.test(s)) v = 535;
    else if (/gemini-(?:4-)?carbon(?!.*lite)/.test(s)) v = 528;
    else if (/gemini-(?:4-)?argon(?!.*lite)/.test(s)) v = 523;
    else if (/gemini-(?:4-)?neon(?!.*lite)/.test(s)) v = 515;
    else if (/claude[-_]fable[-_]?5|claude[-_]opus[-_]?(?:5|4[._-][6-9])/.test(s)) v = 505;
    else if (/gemini-3(?:\.\d+)?-pro|gemini-3\.8-flash(?!-lite)/.test(s)) v = 499;
    else if (/glm[-_.]?5[._-][4-9](?!.*(?:flash|air))/.test(s)) v = 494;
    else if (/mimo[-_.]v2[-_.][6-9][-_.]pro/.test(s)) v = 491;
    else if (/glm[-_.]?5[._-]3(?!.*(?:flash|air))|kimi[-_]?k3|\bgpt-5[._-][5-9](?!.*(?:terra|mini|nano))/.test(s)) v = 486;
    else if (/qwen-?3\.8[-_.]?(?:2\.4t|max|plus|pro|coder)|deepseek[-_.]?v4(?:\.\d+)?(?:[-_.]pro)?(?!.*flash)/.test(s)) v = 482;
    else if (/claude[-_]sonnet[-_]?5|gemini-(?:4-)?(?:hydrogen|helium)(?!.*lite)|gemini-3[-_.][67]-flash(?!-lite)/.test(s)) v = 477;
    else if (/deepseek[-_.]?v4\.[1-9][-_.]?flash|glm[-_.]?5(?:\.\d+)?[-_.]?flash/.test(s)) v = 473;
    else if (/\bgpt-5(?![.0-9]*[-_]?(?:mini|nano))|grok-4(?![-_]?mini)|glm[-_.]?5(?!.*flash)|minimax[-_]?m3(?!.*flash)/.test(s)) v = 462;
    else if (/gemma-?4[-_:]?31b|qwen3[-_.]5-397b|mistral-large-4|qwen-?3-?coder-?480|kimi[-_]?k2/.test(s)) v = 448;
    else if (/nemotron[-_.]?3[-_.]?ultra/.test(s)) v = 426;
    else if (/deepseek[-_.]?(?:v3|r1)|gemini-2[-_.]5-pro|glm[-_.]?4[-_.][67](?!.*flash)|minimax[-_]?m2/.test(s)) v = 410;
    else if (/gpt-oss-120b|nemotron-3[-_.]5-super|nemotron-3-super-120b|hy4[-_.]?\d*[-_.]?flash|particle-1|glyph-cluster|beam/.test(s)) v = 352;
    else if (/qwen4-35b|nemotron-3[-_.]5-lightning|gemini-3[-_.][5-9]-flash-lite|llama-3[-_.]3-70b|glm[-_.]?4[-_.][5-7]/.test(s)) v = 305;
    else if (/mimo[-_.]v2[-_.][6-9][-_.]flash|flash-lite|gpt-oss-20b|codestral|nemotron.*(?:nano|omni)/.test(s)) v = 245;
    else if (/ministral|inkling-2-mini|solar-mini|clef-flash|flint|iceman|muse-ember|laguna-xs|olala|1[-_.]7b|9b\b|8b\b/.test(s)) v = 140;
    const ver = s.match(/(?:glm|gemini|qwen|deepseek[-_.]?v|kimi[-_.]?k|claude[-_](?:opus|sonnet|haiku|fable)|gpt)[-_.]?(\d+)(?:[._-](\d))?(?![\d]*b\b)/);
    if (ver) v += Math.min(4, Number(ver[1]) * 0.5 + Number(ver[2] || 0) * 0.05);
    if (/-turbo\b/.test(s)) v -= 0.15;
    return v;
  };
  // Solid drží aktivní položku podle původního pořadí dat. Přesuň zvýraznění jeho
  // vlastním handlerem, aby Enter vybral přesně to, co je na obrazovce.
  const highlight = (item) => {
    item.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementY: 1 }));
    item.scrollIntoView({ block: 'nearest' });
  };
  const visibleItems = (scroll) => [...scroll.querySelectorAll('[data-slot="list-item"][data-key]:not(:disabled):not([aria-disabled="true"])')]
    .filter((item) => item.getClientRects().length)
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  const sortPickerDom = (listRoot) => {
    const scroll = listRoot?.querySelector('[data-slot="list-scroll"]');
    if (!scroll) return;
    const input = listRoot.querySelector('[data-slot="list-search"] input');
    const searching = !!input?.value.trim();
    if (observedScroll !== scroll) {
      pickerEvents?.abort();
      pickerEvents = new AbortController();
      pickerMoved = false;
      const { signal } = pickerEvents;
      input?.addEventListener('input', () => { pickerMoved = true; sortPickerDom(listRoot); }, { signal });
      scroll.addEventListener('pointerdown', () => { pickerMoved = true; }, { capture: true, signal });
      listRoot.addEventListener('keydown', (event) => {
        if (input?.value.trim() || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        const items = visibleItems(scroll);
        if (!items.length) return;
        pickerMoved = true;
        const index = items.findIndex((item) => item.dataset.active === 'true');
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = index < 0 ? (step > 0 ? 0 : items.length - 1) : (index + step + items.length) % items.length;
        event.preventDefault();
        event.stopImmediatePropagation();
        highlight(items[next]);
      }, { capture: true, signal });
      pickerObs?.disconnect();
      observedScroll = scroll;
      let sorting = false;
      pickerObs = new MutationObserver(() => {
        if (sorting) return;
        sorting = true;
        nextFrame(() => { sorting = false; sortPickerDom(listRoot); });
      });
      pickerObs.observe(scroll, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-key'] });
    }
    for (const grp of scroll.querySelectorAll(':scope > [data-slot="list-group"]')) {
      const firstKey = grp.querySelector('[data-slot="list-item"][data-key]')?.getAttribute('data-key') || '';
      const prov = firstKey.split(':')[0];
      const routed = ['opencode-omniroute', 'omniroute', 'zdarma'].includes(prov);
      const gOrder = searching ? '' : routed ? '0' : prov === 'opencode' ? '2' : '1';
      if (grp.style.order !== gOrder) grp.style.order = gOrder;
      const itemsBox = grp.querySelector('[data-slot="list-items"]');
      if (!itemsBox) continue;
      for (const child of itemsBox.children) {
        const btn = child.matches?.('[data-slot="list-item"]') ? child : child.querySelector?.('[data-slot="list-item"]');
        const key = btn?.getAttribute('data-key') || '';
        if (!key) continue;
        const mid = (key.includes(':') ? key.slice(key.indexOf(':') + 1) : key).replace(/^united:/, '');
        const ranks = routed ? unitedRank : prov === 'opencode' ? nativeRank : null;
        const pin = routed && Object.hasOwn(TIER_PIN, mid) ? TIER_PIN[mid] : null;
        const rank = pin ?? (ranks?.has(mid) ? 10 + ranks.get(mid) : 10000 + Math.round((600 - fallbackPickerScore(mid)) * 10));
        const want = searching || !ranks ? '' : String(rank);
        if (child.style.order !== want) child.style.order = want;
      }
    }
    if (!searching && !pickerMoved) {
      const sig = pickerEvents?.signal;
      nextFrame(() => {
        if (sig?.aborted || !scroll.isConnected || pickerMoved || input?.value.trim()) return;
        const first = visibleItems(scroll)[0];
        if (first) {
          if (first.dataset.active !== 'true') highlight(first);
          scroll.scrollTop = 0;
        }
      });
    }
  };
  const refreshPickerOrder = (listRoot) => {
    if (Date.now() - unitedFetchedAt > 15000) {
      unitedFetchedAt = Date.now();
      ipcRenderer.invoke('oc:panel', 'tiers').then((r) => {
        if (Array.isArray(r?.united)) {
          nativeRank = new Map((r.native || []).map((id, idx) => [id, idx]));
          unitedRank = new Map(r.united.map((slug, idx) => [slug, idx]));
          if (listRoot?.isConnected) sortPickerDom(listRoot);
        }
      }).catch(() => {});
    }
    sortPickerDom(listRoot);
  };
  const pickerButton = () => {
    const row = document.querySelector('[data-slot="list-search"]:has(input[placeholder*="model" i])');
    const list = (row || document.querySelector('[role="dialog"] [data-slot="list-item"][data-key^="agent-"]'))?.closest('[data-component="list"]');
    if (list) refreshPickerOrder(list);
    if (!row) return;
    if (row.querySelector('[data-czek-keys-btn]')) return; // obě tlačítka vznikají najednou
    const kb = el('button', '', T('oc.keysBtn'));
    kb.type = 'button'; kb.setAttribute('data-czek-keys-btn', ''); kb.title = T('oc.keysBtnTitle');
    // pointerdown: nabídka by se kliknutím mimo svůj seznam zavřela dřív, než by přišel click
    kb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
    kb.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); ipcRenderer.invoke('oc:openSettings', 'providers'); });
    // předplatné (Claude, ChatGPT, Gemini) se přihlašuje jinde než klíče zdarma
    const pb = kb.cloneNode(true); pb.textContent = T('oc.plansBtn'); pb.title = T('oc.plansBtnTitle'); pb.setAttribute('data-czek-keys-btn', 'plans');
    pb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
    pb.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); ipcRenderer.invoke('oc:openSettings', 'plans'); });
    row.append(pb, kb);
  };
  // The dialog can arrive after a catalog refresh or a keyboard shortcut. Watch
  // top-level portals, instead of polling twice for every key typed in the editor.
  const attachPicker = () => {
    const popups = new MutationObserver(records => {
      if (records.some(r => [...r.addedNodes].some(n => n.nodeType === 1))) {
        pickerButton();
        nextFrame(pickerButton);
        setTimeout(pickerButton, 120);
      }
    });
    popups.observe(document.body, { childList: true });
    document.addEventListener('click', () => { setTimeout(pickerButton, 60); setTimeout(pickerButton, 350); }, true);
    pickerButton();
  };
  if (document.body) attachPicker(); else window.addEventListener('DOMContentLoaded', attachPicker, { once: true });
  let latestRequest = 0;
  let paintedSession;
  const update = async () => {
    const request = ++latestRequest;
    let a = null;
    const sid = currentSession();
    if (paintedSession !== undefined && paintedSession !== sid) {
      // The form can survive navigation; never label a new chat with the old model while IPC is pending.
      const previous = document.querySelector('[data-zdarma-active]');
      if (previous) {
        previous.title = '';
        const contents = previous.querySelector('[data-czek-bypass]')?.nextElementSibling;
        const globalWarning = contents?.querySelector('[data-czek-full-auto]');
        if (globalWarning) contents.replaceChildren(globalWarning);
        else contents?.replaceChildren();
      }
    }
    try { a = await ipcRenderer.invoke('oc:active', sid); } catch {}
    if (a && a.rev != null) window.postMessage({ czekSessions: a.rev }, location.origin);
    if (request !== latestRequest || sid !== currentSession()) return false;
    let pill = document.querySelector('[data-zdarma-active]');
    const form = formOf();
    paintPlan(a?.plan, sid, form);
    if (!form || !a) { pill?.remove(); return false; }
    const box = form.parentElement; // rámeček chatu = formulář + řada s presetem a modelem
    if (!pill || pill.previousElementSibling !== box) {
      pill?.remove();
      pill = el('div', 'text-text-weak');
      pill.setAttribute('data-zdarma-active', '');
      box.after(pill);
    }
    const c = a.current?.[0];
    const eff = (m) => (a.effort && m.providerName === a.effort.provider ? ` · effort ${a.effort.level}${a.effort.auto ? ' (auto)' : ''}` : '');
    const spent = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min`; };
    const dot = el('span', 'dot');
    let text;
    if (a.ajax) { // Ajax hledá pro model v tomhle chatu (src/localAi/research.js)
      dot.dataset.s = 'live'; const j = a.ajax, what = String(j.what || '').replace(/\s+/g, ' ').slice(0, 70), busy = a.local?.phase === 'loading' ? T('oc.localLoad') : a.local?.phase === 'reading' && a.local.pct ? `${a.local.pct} %` : '';
      text = `Ajax · ${j.kind === 'search' ? T('oc.ajaxSearch') : j.kind === 'read' || j.kind === 'file' ? T('oc.ajaxRead') : T('oc.ajaxThink')}${what && j.kind !== 'start' ? ' ' + what : ''}${busy ? ' · ' + busy : ''} · ${Math.round((a.now - j.since) / 1000)} s`; pill.title = T('oc.ajaxTip');
    } else if (a.local) { // model v tomhle počítači: co zrovna dělá a jak dlouho
      dot.dataset.s = 'live'; const l = a.local, s = Math.round((a.now - l.since) / 1000);
      text = `${l.name} · ${l.phase === 'loading' ? T('oc.localLoad') : l.phase === 'reading' ? T('oc.localRead') + (l.pct ? ` ${l.pct} %` : '') : T('oc.localWrite') + (l.tps ? ` · ${T('oc.localSpeed', { n: Math.round(l.tps) })}` : '')} · ${s} s`;
      pill.title = T('oc.localTip');
    } else if (c?.pending) {
      text = T('oc.selecting');
      pill.title = a.current.map(r => r.model).join(', ');
    } else if (c) {
      dot.dataset.s = 'live';
      const more = (a.current?.length || 0) > 1 ? ` · ${T('oc.mlRace', { n: a.current.length - 1 })}` : '';
      text = `${T('oc.mlNow')}: ${c.model} · ${c.providerName}${eff(c)} · ${spent(a.now - (a.turnSince || c.since))}${more}`;
      pill.title = T('oc.now', { model: c.model }) + (a.turnSince ? ` · ${T('oc.stepFor', { t: spent(a.now - c.since) })}` : '') + (c.tier ? T('oc.nowTier', { t: a.tierNames[c.tier] || c.tier }) : '');
    } else if (a.last) {
      if (!a.last.ok) dot.dataset.s = 'bad';
      text = a.last.ok ? `${T('oc.mlLast')}: ${a.last.model} · ${a.last.providerName}${eff(a.last)}` : T('oc.error', { e: a.last.error || '' });
      pill.title = a.last.ok ? T('oc.last', { model: a.last.model, s: (a.last.ms / 1000).toFixed(1) }) : (a.last.error || '');
      if (a.last.ok && a.last.quotaFallbackToMax) {
        text += ` · ${T('oc.quotaFallbackMax')}`;
        pill.title += ` · ${T('oc.quotaFallbackMax')}`;
      }
      if (a.last.ok && a.last.outputTruncated === true) {
        const warning = T('oc.outputTruncated');
        text = warning + ' · ' + text;
        pill.title = warning + ' · ' + pill.title;
      }
    } else pill.title = '';
    const parts = text ? [dot, document.createTextNode(text)] : [];
    if (a.setup && !text) parts.push(document.createTextNode(a.setup)); // po „Začít hned“: OmniRoute se ještě instaluje
    if (a.fullAuto) {
      // plný automatický režim: agent se na nic neptá – musí být pořád vidět
      const warn = el('span');
      warn.dataset.czekFullAuto = '';
      warn.textContent = T('oc.fullAuto');
      warn.title = T('oc.fullAutoTitle');
      parts.unshift(warn);
    }
    let toggle = pill.querySelector('[data-czek-bypass]');
    if (!toggle) {
      toggle = el('button');
      toggle.type = 'button'; toggle.dataset.czekBypass = '';
      toggle.title = PREFS.lang==='cs'?'Ptát se: v projektu pracuje volně, zeptá se na soubory mimo něj a na tajné soubory. Povolovat vše: nezeptá se na nic. Kliknutím přepneš.':'Ask: it works freely in the project and asks about files outside it and secret files. Allow everything: it asks about nothing. Click to switch.';
      toggle.onclick = async () => {
        await ipcRenderer.invoke('oc:bypass', toggle.getAttribute('aria-pressed') !== 'true');
        await update();
      };
      const now = el('span'); now.dataset.czekNow = '';
      pill.append(toggle, now);
    }
    toggle.textContent = PREFS.lang==='cs' ? (a.bypass ? 'Povolovat vše' : 'Ptát se na oprávnění') : (a.bypass ? 'Allow everything' : 'Ask for permission');
    toggle.setAttribute('aria-pressed', String(!!a.bypass));
    toggle.nextElementSibling.replaceChildren(...parts);
    paintedSession = sid;
    tick++;
    return !!c; // běží volání → živý odpočet potřebuje rychlé obnovení
  };
  // Adaptivní polling oc:active (src/pollCadence.js): 1 s když model právě volá (živý čas), jinak 2,5 s; skryté
  // okno se neptá vůbec a po návratu se stav obnoví hned (visibilitychange). Šetří IPC – sebe-audit 23. 11.:
  // oc:active 22 417 opakovaných volání za 6 dní. Pill se při startu volání ukáže nejpozdeji do 2,5 s.
  const loop = async () => {
    if (!activeCadence(document.hidden, false).poll) { setTimeout(loop, activeCadence(true, false).delay); return; }
    let on = false;
    try { on = await update(); } catch {}
    setTimeout(loop, activeCadence(false, on).delay);
  };
  ipcRenderer.on('czek:catalog-stale',()=>{
    if(document.querySelector('[data-catalog-warning]'))return;
    const b=el('button','',PREFS.lang==='cs'?'Modely nejsou dostupné · Nastavení':'Models unavailable · Settings');
    b.dataset.catalogWarning='';b.type='button';b.onclick=()=>{b.remove();ipcRenderer.invoke('oc:openSettings','models');};
    document.querySelector('[data-zdarma-active]')?.append(b);
  });
  loop();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update().catch(() => {}); });
}

// ------------------------------------------------------------ Vylepšená vyskakovací nabídka modelů (velikost S/M/L/XL + tlačítko Klíče a poskytovatelé)

// ------------------------------------------------------------ Hlídání prázdného výběru modelu
// „No model results“ při prázdném hledání = web nemá žádné modely (instance vznikla, když OmniRoute ještě
// neodpovídal, 13. 11.). Nahlásí to appce, ta instanci / stránku znovu načte (main.js watchInstances).
// Word, Excel, PowerPoint a LibreOffice jako příloha. OpenCode bere jen obrázky, PDF a text, takže dokument se cestou (přetažení, vložení, výběr)
// vymění za soubor stejného jména s jeho textem; zbytek si okno udělá samo.
function initOfficeFiles() {
  const OFFICE = /\.(?:docx|docm|xlsx|xlsm|pptx|pptm|odt|ods|odp)$/i, ours = new WeakSet(), any = (l) => [...(l || [])].some((f) => OFFICE.test(f.name));
  const swap = async (files) => { const dt = new DataTransfer(); for (const f of files) { const text = OFFICE.test(f.name) ? await ipcRenderer.invoke('oc:docText', f.name, new Uint8Array(await f.arrayBuffer())).catch(() => null) : null; dt.items.add(text ? new File([text], f.name, { type: 'text/plain' }) : f); } return dt; };
  const send = (target, ev) => { ours.add(ev); target.dispatchEvent(ev); }, hold = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  window.addEventListener('drop', async (e) => { const l = [...(e.dataTransfer?.files || [])], t = e.target, { clientX, clientY } = e; if (ours.has(e) || !any(l)) return; hold(e); send(t, new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, clientX, clientY, dataTransfer: await swap(l) })); }, true);
  window.addEventListener('paste', async (e) => { const l = [...(e.clipboardData?.files || [])], t = e.target; if (ours.has(e) || !any(l)) return; hold(e); send(t, new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: await swap(l) })); }, true);
  window.addEventListener('change', async (e) => { const t = e.target; if (ours.has(e) || t?.type !== 'file' || !any(t.files)) return; hold(e); t.files = (await swap([...t.files])).files; send(t, new Event('change', { bubbles: true })); }, true);
  window.addEventListener('click', (e) => { const t = e.target; if (t?.type === 'file' && t.accept && !/\.docx/.test(t.accept) && /pdf/.test(t.accept)) t.accept += ',.docx,.docm,.xlsx,.xlsm,.pptx,.pptm,.odt,.ods,.odp'; }, true);
}

// Zpráva odeslaná dřív, než se načetly modely (první desítky sekund po startu). OpenCode ji neodeslalo a radilo „Vyberte agenta
// a model“, i když nebylo z čeho vybírat. Teď počká pod polem s vysvětlením a odešle se sama; úprava textu nebo odchod čekání zruší.
function initSendWhenReady() {
  const box = () => document.querySelector('[data-component="prompt-input"]') || document.querySelector('form [contenteditable="true"]');
  // <div data-action="prompt-model"> = zatím jen výchozí modely OpenCode, tiery teprve přijdou → nejvýš 45 s počkat, ať zpráva nejde na slabší model
  const born = Date.now(), ready = () => !!document.querySelector('button[data-action="prompt-model"]') || (!!document.querySelector('[data-action="prompt-model"]') && Date.now() - Math.max(born, wait?.since || 0) > 45000), text = () => (box()?.innerText || '').trim();
  let wait = null;
  const stop = () => { if (!wait) return; clearInterval(wait.timer); wait.note.remove(); wait = null; };
  const hold = (e) => {
    const form = box()?.closest('form');
    if (!form || ready() || !text()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (wait) return;
    const note = el('div', 'czek-wait', T('oc.waitModels')); note.setAttribute('role', 'status'); note.setAttribute('data-czek-wait', '');
    form.parentElement.after(note);
    const at = location.pathname, sent = text(), until = Date.now() + 3 * 60000;
    wait = { note, since: 0, timer: setInterval(() => {
      if (location.pathname !== at || text() !== sent) return stop();
      if (Date.now() > until) { note.textContent = T('oc.waitModelsLong'); clearInterval(wait.timer); setTimeout(stop, 20000); return; }
      if (!ready()) return;
      stop(); setTimeout(() => { if (text() === sent) document.querySelector('[data-action="prompt-submit"]')?.click(); }, 300);
    }, 250) };
  };
  window.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.isComposing && box()?.contains(e.target)) hold(e); }, true);
  window.addEventListener('click', (e) => { if (e.target?.closest?.('[data-action="prompt-submit"]')) hold(e); }, true);
  window.addEventListener('submit', hold, true);
}

// Jediný hlídač změn stránky. Do 31. 12. 2026 jich běželo pět a každý při každém slově odpovědi i při posunu chatu znovu
// prohledal celé okno. První změna se vyřídí hned v dalším snímku, další nejdřív za `every` ms.
const domJobs = []; let domWatch = null;
const domSoon = (job) => {
  if (job.due) return; job.due = true;
  const run = () => { job.due = false; job.at = Date.now(); try { job.fn(); } catch (e) { console.error('[czek-ai]', e); } }, left = job.at + job.every - Date.now(), frame = () => (document.hidden ? setTimeout(run, 16) : requestAnimationFrame(run));
  if (left > 0) setTimeout(frame, left); else frame();
};
function onDom(fn, every) {
  const job = { fn, every, at: 0, due: false }; domJobs.push(job);
  if (!domWatch) { domWatch = new MutationObserver(() => { for (const j of domJobs) domSoon(j); }); domWatch.observe(document.body || document.documentElement, { childList: true, subtree: true }); }
  return () => domSoon(job);
}

function initNoModelsWatch() {
  let sent = 0;
  const check = () => {
    // OpenCode 1.19.5 bez katalogu OmniRoute (`providers.paid().length === 0`) přepne tlačítko modelu na `div[data-action="prompt-model"]`
    // a po kliknutí otevře `DialogSelectModelUnpaid` (`[data-section="free-models"]`), kde jsou jen výchozí free modely OpenCode bez tierů.
    const unpaidOnly = !!document.querySelector('div[data-action="prompt-model"], [data-section="free-models"]');
    const empty = unpaidOnly || [...document.querySelectorAll('[data-slot="model-selector-scroll"], [role="dialog"]')].some((el) => /No model results/i.test(el.textContent || ''));
    if (!empty) return;
    if (!unpaidOnly) {
      const search = document.querySelector('[role="dialog"] input, [data-slot="model-selector-scroll"] input, input[placeholder*="Search models" i]');
      if (search && search.value) return; // prázdné kvůli hledání, ne kvůli chybě
    }
    if (Date.now() - sent < 20000) return;
    sent = Date.now();
    ipcRenderer.send('oc:noModels');
  };
  onDom(check, 1000);
}

// ------------------------------------------------------------ Rychlý přehled Využití v panelu Kontext
// Kompaktní karta nahoře na záložce Kontext (#review-panel): kdo zrovna pracuje v aktivním tieru a kdo je další,
// stav předplatného, dnešní součet odpovědí/tokenů, zbývající denní kvóty a 1klik přechod do Nastavení → Využití.
const CTX_USAGE_CSS = `
[data-czek-ctx-usage]{display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:8px;background:var(--surface-base,#181818);border:1px solid var(--border-weak-base,rgba(127,127,127,.24));color:var(--text-base,#a0a0a0);font-size:12px;line-height:17px;font-variant-numeric:tabular-nums}
[data-czek-ctx-usage] .ccu-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
[data-czek-ctx-usage] .ccu-title{font-size:12px;font-weight:600;color:var(--text-strong,#ededed)}
[data-czek-ctx-usage] .ccu-open{all:unset;box-sizing:border-box;padding:2px 7px;margin:-2px -7px -2px 0;border-radius:6px;color:var(--text-weak,#a0a0a0);font-size:12px;cursor:pointer;white-space:nowrap}
[data-czek-ctx-usage] .ccu-open:hover{background:var(--surface-base-hover,rgba(127,127,127,.14));color:var(--text-strong,#ededed)}
[data-czek-ctx-usage] .ccu-open:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:1px}
[data-czek-ctx-usage] .ccu-tier{display:flex;flex-direction:column;gap:3px;padding:8px 10px;border-radius:6px;background:var(--background-base,#121212);border:1px solid var(--border-weak-base,rgba(127,127,127,.18))}
[data-czek-ctx-usage] .ccu-tier-top{display:flex;align-items:center;gap:6px;min-width:0}
[data-czek-ctx-usage] .ccu-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--text-weak,#8a8a8a)}
[data-czek-ctx-usage] .ccu-dot[data-s="live"]{background:var(--czek-accent-strong,#f2b632);animation:zdarmaPulse 1.6s ease-in-out infinite}
[data-czek-ctx-usage] .ccu-dot[data-s="ready"]{background:var(--icon-success-base,#5fae6e)}
[data-czek-ctx-usage] .ccu-tier-name{min-width:0;overflow-wrap:anywhere;font-weight:600;color:var(--text-strong,#ededed)}
[data-czek-ctx-usage] .ccu-tier-top .ccu-sub{margin-left:auto}
[data-czek-ctx-usage] .ccu-model{min-width:0;overflow-wrap:anywhere;color:var(--text-strong,#ededed);font-weight:500}
[data-czek-ctx-usage] .ccu-sub{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-weak,#8f8f8f);font-size:11.5px}
[data-czek-ctx-usage] .ccu-today{display:flex;align-items:baseline;justify-content:space-between;gap:8px;color:var(--text-weak,#8f8f8f)}
[data-czek-ctx-usage] .ccu-today b{color:var(--text-strong,#ededed);font-weight:500}
[data-czek-ctx-usage] .ccu-rows{display:flex;flex-direction:column;gap:7px}
[data-czek-ctx-usage] .ccu-row{display:flex;flex-direction:column;gap:3px}
[data-czek-ctx-usage] .ccu-row-line{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}
[data-czek-ctx-usage] .ccu-row-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-strong,#ededed);font-weight:500}
[data-czek-ctx-usage] .ccu-row-val{flex:none;color:var(--text-weak,#8f8f8f);font-size:11.5px;white-space:nowrap}
[data-czek-ctx-usage] .ccu-row-val[data-limit]{color:var(--czek-accent,#f2b632)}
[data-czek-ctx-usage] .ccu-fuel{display:block;width:100%;height:4px;border-radius:2px;background:var(--surface-base-active,rgba(127,127,127,.22));overflow:hidden}
[data-czek-ctx-usage] .ccu-fuel>i{display:block;height:100%;background:var(--text-weak,#8f8f8f)}
[data-czek-ctx-usage] .ccu-fuel[data-low]>i{background:var(--czek-accent,#f2b632)}
@media (prefers-reduced-motion:reduce){[data-czek-ctx-usage] .ccu-dot{animation:none!important}}
`;
function initContextUsage() {
  const tx = (en, cs) => (EN ? en : cs);
  const nf = new Intl.NumberFormat(LOC), plural = new Intl.PluralRules(EN ? 'en' : 'cs');
  const shortNum = (n) => (n >= 1e6 ? nf.format(Math.round(n / 1e5) / 10) + tx('M', ' mil.') : n >= 1e3 ? nf.format(Math.round(n / 1e3)) + tx('k', ' tis.') : nf.format(n));
  const clock = (t) => { const d = new Date(t), h = d.toLocaleTimeString(LOC, { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? h : d.toLocaleDateString(LOC, { day: 'numeric', month: 'numeric' }) + ' ' + h; };
  const ansWord = (n) => nf.format(n) + ' ' + tx(n === 1 ? 'answer' : 'answers', { one: 'odpověď', few: 'odpovědi' }[plural.select(n)] || 'odpovědí');
  let card = null, body = null, lastPaintKey = '', liveRace = false;
  const feeds = ['tiers', 'usage', 'agents'].map((op) => ({ op, at: 0, pending: false, value: undefined }));

  const findHost = () => {
    for (const grid of document.querySelectorAll('#review-panel .scroll-view__viewport > div > div.grid')) {
      if (!grid.closest('[hidden],[aria-hidden="true"]') && grid.getClientRects().length) return grid.parentElement;
    }
    return null;
  };
  const openFullUsage = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (typeof window.__czekOpenSettings === 'function') window.__czekOpenSettings('usage');
    else ipcRenderer.invoke('oc:openSettings', 'usage').catch(() => {});
  };
  const ensureCard = (host) => {
    if (!document.getElementById('czek-ctx-usage-css')) {
      const st = el('style'); st.id = 'czek-ctx-usage-css'; st.textContent = CTX_USAGE_CSS; document.head.append(st);
    }
    if (!card) {
      card = el('section');
      card.setAttribute('data-czek-ctx-usage', '');
      card.setAttribute('aria-label', tx('Usage overview', 'Přehled využití'));
      const head = el('div', 'ccu-head');
      const openBtn = el('button', 'ccu-open', tx('Details →', 'Podrobnosti →'));
      openBtn.type = 'button'; openBtn.setAttribute('data-ctx-open-usage', '');
      openBtn.title = tx('Open full Usage in Settings', 'Otevřít celé Využití v Nastavení');
      openBtn.addEventListener('click', openFullUsage);
      head.append(el('span', 'ccu-title', tx('Usage', 'Využití')), openBtn);
      body = el('div', 'ccu-rows');
      body.append(el('div', 'ccu-sub', tx('Loading…', 'Načítám…')));
      card.append(head, body);
    }
    if (host.firstElementChild !== card) host.prepend(card);
  };
  const fuelBar = (part, low = part < 0.15) => {
    const bar = el('span', 'ccu-fuel');
    if (low) bar.setAttribute('data-low', '');
    const fill = el('i');
    fill.style.width = Math.max(0, Math.min(100, Math.round(part * 100))) + '%';
    bar.append(fill);
    return bar;
  };
  const paint = (tiersRes, usageRes, agentsRes) => {
    if (!body) return;
    const key = JSON.stringify([tiersRes?.tiers?.map((t) => [t.id, t.name, t.now, t.queue?.slice(0, 3), t.ready, t.total]), !!usageRes, !!usageRes?.error, usageRes?.ok, usageRes?.tokens, usageRes?.rows?.map((r) => [r.id, r.name, r.ok, r.state, r.until]), usageRes?.left, usageRes?.money, agentsRes?.list?.map((a) => [a.id, a.on, a.name, a.plan, a.state, a.limits])]);
    if (key === lastPaintKey) return;
    lastPaintKey = key;
    const kids = [];
    const tList = (tiersRes?.tiers || []).filter((t) => t.total > 0);
    const activeTier = tList.find((t) => t.now?.live) || tList.filter((t) => t.now?.at).sort((a, b) => b.now.at - a.now.at)[0] || tList[0] || null;
    liveRace = !!activeTier?.now?.live;
    if (activeTier) {
      const lead = activeTier.now || activeTier.queue?.[0] || null;
      const box = el('div', 'ccu-tier');
      const top = el('div', 'ccu-tier-top');
      const dot = el('span', 'ccu-dot');
      if (activeTier.now?.live) dot.dataset.s = 'live';
      else if (lead && !lead.at) dot.dataset.s = 'ready';
      const status = liveRace ? tx('Active', 'Pracuje') : lead?.at ? tx('Last used', 'Naposledy') : tx('Starts', 'Začne');
      const count = tx(`${activeTier.ready}/${activeTier.total} ready`, `připraveno ${activeTier.ready}/${activeTier.total}`);
      top.append(dot, el('span', 'ccu-tier-name', `Tier · ${activeTier.name}`), el('span', 'ccu-sub', count));
      const model = el('div', 'ccu-model', lead ? `${lead.model} · ${lead.provider}` : tx('No model ready', 'Žádný připravený model'));
      if (lead) model.prepend(el('span', 'ccu-sub', status + ' · '));
      box.append(top, model);
      const q = (activeTier.now ? activeTier.queue || [] : (activeTier.queue || []).slice(1)).slice(0, 2).map((m) => m.model);
      if (q.length) {
        const detail = el('div', 'ccu-sub', tx('Next: ', 'Další: ') + q.join(', '));
        detail.title = detail.textContent;
        box.append(detail);
      }
      kids.push(box);
    }
    // Zapnuté předplatné (Claude Code, Codex, Antigravity)
    const plans = (agentsRes?.list || []).filter((a) => a.on && a.state === 'in');
    for (const a of plans) {
      const lims = (a.limits || []).filter((l) => typeof l.used === 'number');
      const tight = lims.slice().sort((x, y) => y.used - x.used)[0];
      const r = el('div', 'ccu-row');
      const line = el('div', 'ccu-row-line');
      if (tight) {
        const left = Math.min(1, Math.max(0, 1 - tight.used));
        const wName = tight.id === 'seven_day' ? tx('week', 'týden') : tight.id === 'five_hour' ? tx('5h', '5 h') : tx('limit', 'limit');
        const val = el('span', 'ccu-row-val', `${wName}: ${tx(`${Math.round(left * 100)}% left`, `zbývá ${Math.round(left * 100)} %`)}`);
        if (left < 0.15) val.setAttribute('data-limit', '');
        line.append(el('span', 'ccu-row-name', a.name), val);
        r.append(line, fuelBar(left));
      } else {
        line.append(el('span', 'ccu-row-name', a.name), el('span', 'ccu-row-val', a.plan || tx('Active', 'Zapnuto')));
        r.append(line);
      }
      kids.push(r);
    }
    // Dnešní souhrn + kvóty poskytovatelů a placený kredit
    if (usageRes && !usageRes.error) {
      const today = el('div', 'ccu-today');
      if (usageRes.rows?.length) {
        today.append(el('span', null, tx('Today', 'Dnes')), el('b', null, `${ansWord(usageRes.ok || 0)} · ${shortNum(usageRes.tokens || 0)} ${tx('tokens', 'tokenů')}`));
      } else {
        today.append(el('span', null, tx('Today', 'Dnes')), el('span', null, tx('Nothing sent yet', 'Zatím žádné volání')));
      }
      kids.push(today);
      for (const m of (usageRes.money || []).filter((item) => Number.isFinite(item.left)).slice(0, 2)) {
        const r = el('div', 'ccu-row'), line = el('div', 'ccu-row-line');
        const val = el('span', 'ccu-row-val', tx(`$${m.left.toFixed(2)} left`, `zbývá ${nf.format(Math.round(m.left * 100) / 100)} $`));
        if (m.left < 1) val.setAttribute('data-limit', '');
        line.append(el('span', 'ccu-row-name', m.name), val);
        r.append(line);
        if (m.of > 0) r.append(fuelBar(Math.max(0, Math.min(1, m.left / m.of)), m.left < 1));
        kids.push(r);
      }
      const leftMap = usageRes.left || {};
      const usedRows = usageRes.rows || [];
      const seen = new Set();
      const quotaItems = [];
      for (const row of usedRows) {
        seen.add(row.id);
        quotaItems.push({ id: row.id, name: row.name, row, left: leftMap[row.id] || null });
      }
      for (const [id, l] of Object.entries(leftMap)) {
        if (!seen.has(id)) quotaItems.push({ id, name: l.name || id, row: null, left: l });
      }
      const priority = (it) => it.row?.state === 'limit' ? 0 : it.left ? 1 : 2;
      quotaItems.sort((a, b) => priority(a) - priority(b));
      for (const it of quotaItems.slice(0, 4)) {
        const r = el('div', 'ccu-row'), line = el('div', 'ccu-row-line');
        const spent = it.row?.state === 'limit';
        const l = it.left;
        let label = '';
        let bar = null;
        if (spent) {
          label = it.row.until ? tx('Limit, back ', 'Po limitu, zpět ') + clock(it.row.until) : tx('Limit used up', 'Po limitu');
          bar = fuelBar(0, true);
        } else if (l?.pay) {
          label = tx('Needs credit', 'Chce dobít účet');
        } else if (l && (l.reqOf || l.tokOf)) {
          const part = Math.min(l.reqOf ? l.req / l.reqOf : 1, l.tokOf ? l.tok / l.tokOf : 1);
          const pickTok = l.tokOf && (!l.reqOf || l.tok / l.tokOf < l.req / l.reqOf);
          label = pickTok ? tx(`${shortNum(l.tok)}/${shortNum(l.tokOf)} tok left`, `zbývá ${shortNum(l.tok)}/${shortNum(l.tokOf)} tok.`)
            : tx(`${shortNum(l.req)}/${shortNum(l.reqOf)} left`, `zbývá ${shortNum(l.req)}/${shortNum(l.reqOf)}`);
          bar = fuelBar(part);
        } else if (it.row) {
          label = ansWord(it.row.ok || 0);
        }
        const val = el('span', 'ccu-row-val', label);
        if (spent) val.setAttribute('data-limit', '');
        line.append(el('span', 'ccu-row-name', it.name), val);
        r.append(line);
        if (bar) r.append(bar);
        kids.push(r);
      }
    }
    if (!kids.length) kids.push(el('div', 'ccu-sub', tx('Usage unavailable', 'Využití není dostupné')));
    body.replaceChildren(...kids);
  };
  // Pomalé načtení předplatného nesmí blokovat model ani dnešní kvóty.
  const refresh = (force = false) => {
    const host = findHost();
    if (!host) { for (const f of feeds) f.at = 0; liveRace = false; return; }
    const initial = feeds.some((f) => f.at === 0);
    if (document.hidden && !initial) return;
    ensureCard(host);
    for (const feed of feeds) {
      const interval = feed.op === 'agents' ? 60000
        : feed.op === 'tiers' ? (liveRace ? IDLE_MS : 15000)
          : (liveRace ? 15000 : 30000);
      if (feed.pending || (!force && Date.now() - feed.at < interval)) continue;
      feed.pending = true;
      feed.at = Date.now();
      ipcRenderer.invoke('oc:panel', feed.op).catch(() => null).then((value) => {
        feed.value = value;
        feed.pending = false;
        if (!findHost()) return;
        if (feeds.some((f) => f.value && !f.value.error) || feeds.every((f) => f.value !== undefined)) {
          paint(...feeds.map((f) => f.value));
        }
      });
    }
  };
  const again = onDom(() => { if (!document.hidden || feeds.some((f) => f.at === 0)) refresh(); }, 300);
  new MutationObserver(again).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden'] });
  setInterval(() => refresh(false), IDLE_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });
  refresh(true);
}

// ------------------------------------------------------------ Nová verze → karta v okně
// Karta vpravo dole (uživatel 6. 12.: „notifikace mela byt in app, ne windows notifikace“): nová verze, co je v ní nového
// (hlavní body z poznámek k vydání) a tlačítko podle druhu: nainstalovaná / plocha / dev = Restartovat do nové verze,
// přenosná exe a Linux = Stáhnout (stránka vydání). „Teď ne“ kartu schová do dalšího spuštění (sessionStorage per verze).
// Barvy = tokeny OpenCode (světlý i tmavý motiv), jeden akcent, žádné gradienty.
const UPD_CSS = `
[data-czek-upgrade]{position:fixed;right:16px;top:52px;z-index:60;width:320px;max-width:calc(100vw - 32px);box-sizing:border-box;padding:14px 16px 12px;border-radius:10px;
  background:var(--surface-raised-base,#1c1c1c);color:var(--text-base,#a0a0a0);border:1px solid var(--border-weak-base,rgba(127,127,127,.3));
  box-shadow:0 8px 28px rgba(0,0,0,.28);font-family:inherit;font-size:13px;line-height:18px;animation:czekUpdIn .22s cubic-bezier(.2,.8,.2,1)}
@keyframes czekUpdIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){[data-czek-upgrade]{animation:none}}
[data-czek-upgrade] .cu-top{display:flex;align-items:center;gap:8px}
[data-czek-upgrade] .cu-title{font-size:14px;font-weight:600;color:var(--text-strong,#ededed);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-czek-upgrade] .cu-x{background:transparent;border:0;color:var(--text-base,#a0a0a0);cursor:pointer;font-size:14px;line-height:1;padding:4px;border-radius:6px}
[data-czek-upgrade] .cu-x:hover{background:var(--surface-base-hover,rgba(127,127,127,.12))}
[data-czek-upgrade] .cu-sub{margin:2px 0 0;font-size:12px}
[data-czek-upgrade] ul{margin:10px 0 0;padding:0 0 0 16px;list-style:disc}
[data-czek-upgrade] li{display:list-item;margin:3px 0;color:var(--text-strong,#ededed)}
[data-czek-upgrade] li::marker{color:var(--text-base,#a0a0a0)}
[data-czek-upgrade] .cu-act{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}
[data-czek-upgrade] .cu-act button{border-radius:6px;padding:5px 12px;font:inherit;font-weight:600;cursor:pointer}
[data-czek-upgrade] .cu-go{background:var(--czek-accent-strong,#f2b632);color:var(--czek-on-accent,#1b1c1e);border:1px solid transparent}
[data-czek-upgrade] .cu-go:hover{background:var(--czek-accent-hover,#f7c85c)}
[data-czek-upgrade] .cu-go:disabled{opacity:.7;cursor:default}
[data-czek-upgrade] .cu-later{background:transparent;color:var(--text-strong,#ededed);border:1px solid var(--border-weak-base,rgba(127,127,127,.3))}
[data-czek-upgrade] button:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:2px}
`;
function initUpgradeBar() {
  let shown = '';
  const key = (v) => 'czek-upd-later-' + v;
  const check = async () => {
    let u = null;
    try { u = await ipcRenderer.invoke('app:update'); } catch {}
    const old = document.querySelector('[data-czek-upgrade]');
    if (!u) { old?.remove(); shown = ''; return; }
    if (shown === u.version) return; // zobrazená, nebo schovaná přes „Teď ne“
    try { if (sessionStorage.getItem(key(u.version))) { shown = u.version; return; } } catch {}
    old?.remove();
    shown = u.version;
    if (!document.getElementById('czek-upd-css')) { const st = el('style'); st.id = 'czek-upd-css'; st.textContent = UPD_CSS; document.head.append(st); }
    const card = el('div');
    card.setAttribute('data-czek-upgrade', '');
    card.setAttribute('role', 'status');
    const top = el('div', 'cu-top');
    const x = el('button', 'cu-x', '✕');
    x.title = T('oc.upgradeLater'); x.setAttribute('aria-label', T('oc.upgradeLater'));
    top.append(el('span', 'cu-title', u.dev ? T('oc.devUpgradeTitle', { v: u.version }) : T('oc.updCardTitle', { v: u.version })), x);
    const sub = el('div', 'cu-sub', u.dev ? u.subject : T(u.manual ? 'oc.updCardManual' : u.release ? 'oc.updCardReady' : 'oc.updCardDesktop', { cur: u.current }));
    card.append(top, sub);
    const hl = Array.isArray(u.highlights) ? u.highlights.filter((h) => typeof h === 'string' && h).slice(0, 4) : [];
    if (hl.length) { const ul = el('ul'); for (const h of hl) ul.append(el('li', null, h)); card.append(ul); }
    const act = el('div', 'cu-act');
    const later = el('button', 'cu-later', T('oc.upgradeLater'));
    const go = el('button', 'cu-go', T(u.manual ? 'oc.upgradeDownload' : 'oc.upgradeGo'));
    go.title = T(u.dev ? 'oc.devUpgradeGoTitle' : u.manual ? 'oc.upgradeDownloadTitle' : u.release ? 'oc.releaseUpgradeGoTitle' : 'oc.upgradeGoTitle');
    // ruční stažení (přenosná exe, Linux): klik jen otevře stránku vydání, appka běží dál
    go.onclick = async () => { if (u.manual) { ipcRenderer.invoke('app:upgrade').catch(() => {}); return; } go.disabled = true; go.textContent = T('oc.upgradeBusy'); const ok = await ipcRenderer.invoke('app:upgrade').catch(() => false); if (!ok) { go.disabled = false; go.textContent = T('oc.upgradeGo'); } };
    const hide = () => { try { sessionStorage.setItem(key(u.version), '1'); } catch {} card.remove(); };
    later.onclick = hide; x.onclick = hide;
    act.append(later, go);
    card.append(act);
    document.body.append(card);
  };
  check();
  setInterval(check, 60000);
}

// ------------------------------------------------------------ Brainstorm přes webový chat → karta v okně
// Nástroj brainstorm (via web): zadání je ve schránce a chat otevřený v prohlížeči. Karta vlevo dole čeká, až člověk
// odpověď zkopíruje (appka sleduje schránku), ukáže náhled a „Použít odpověď“ ji předá agentovi. Zrušit = agent pokračuje sám.
const BS_CSS = `
[data-czek-brainstorm]{position:fixed;left:16px;bottom:16px;z-index:60;width:340px;max-width:calc(100vw - 32px);box-sizing:border-box;padding:14px 16px 12px;border-radius:10px;
  background:var(--surface-raised-base,#1c1c1c);color:var(--text-base,#a0a0a0);border:1px solid var(--border-weak-base,rgba(127,127,127,.3));
  box-shadow:0 8px 28px rgba(0,0,0,.28);font-family:inherit;font-size:13px;line-height:18px}
[data-czek-brainstorm] .cb-title{font-size:14px;font-weight:600;color:var(--text-strong,#ededed)}
[data-czek-brainstorm] .cb-sub{margin:4px 0 0}
[data-czek-brainstorm] .cb-prev{margin:10px 0 0;padding:8px 10px;border-radius:6px;max-height:72px;overflow:hidden;color:var(--text-strong,#ededed);white-space:pre-wrap;word-break:break-word;
  box-shadow:inset 0 0 0 1px var(--border-weak-base,rgba(127,127,127,.3))}
[data-czek-brainstorm] .cb-act{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:12px}
[data-czek-brainstorm] .cb-act button{border-radius:6px;padding:5px 12px;font:inherit;font-weight:600;cursor:pointer;background:transparent;color:var(--text-strong,#ededed);border:1px solid var(--border-weak-base,rgba(127,127,127,.3))}
[data-czek-brainstorm] .cb-use{background:var(--czek-accent-strong,#f2b632)!important;color:var(--czek-on-accent,#1b1c1e)!important;border-color:transparent!important}
[data-czek-brainstorm] .cb-use:disabled{opacity:.45;cursor:default}
[data-czek-brainstorm] button:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:2px}
`;
function initBrainstormCard() {
  let id = '';
  const tick = async () => {
    let s = null;
    try { s = await ipcRenderer.invoke('app:brainstorm'); } catch {}
    let card = document.querySelector('[data-czek-brainstorm]');
    if (!s) { card?.remove(); id = ''; return; }
    if (!card || id !== s.id) {
      card?.remove(); id = s.id;
      if (!document.getElementById('czek-bs-css')) { const st = el('style'); st.id = 'czek-bs-css'; st.textContent = BS_CSS; document.head.append(st); }
      card = el('div');
      card.setAttribute('data-czek-brainstorm', ''); card.setAttribute('role', 'status'); card.setAttribute('aria-live', 'polite');
      const act = el('div', 'cb-act');
      const cancel = el('button', 'cb-cancel', T('oc.bsCancel')); cancel.onclick = () => ipcRenderer.invoke('app:brainstormAct', 'cancel').then(tick);
      const reopen = el('button', 'cb-reopen', T('oc.bsReopen')); reopen.onclick = () => ipcRenderer.invoke('app:brainstormAct', 'reopen').then(tick);
      const use = el('button', 'cb-use', T('oc.bsUse')); use.disabled = true; use.onclick = () => ipcRenderer.invoke('app:brainstormAct', 'use').then(tick);
      act.append(cancel, reopen, use);
      card.append(el('div', 'cb-title', T('oc.bsTitle', { site: s.siteName })), el('div', 'cb-sub'), el('div', 'cb-prev'), act);
      document.body.append(card);
    }
    card.querySelector('.cb-sub').textContent = s.candidate ? T('oc.bsGot', { n: s.candidate.chars }) : T('oc.bsWait', { site: s.siteName });
    const prev = card.querySelector('.cb-prev');
    prev.hidden = !s.candidate; prev.textContent = s.candidate ? s.candidate.preview : '';
    card.querySelector('.cb-use').disabled = !s.candidate;
  };
  tick();
  setInterval(tick, 1500);
}

// ------------------------------------------------------------ Složka, která po otevření spustí cizí kód (src/folderTrust.js)
// Dotazy okna na tu složku čekají v hlavním procesu, dokud uživatel neodpoví.
const TRUST_CSS = `
[data-czek-trust]{position:fixed;inset:0;z-index:70;display:grid;place-items:center;padding:24px;background:rgba(0,0,0,.45);font-family:inherit}
[data-czek-trust] .ct-box{width:440px;max-width:100%;max-height:calc(100vh - 48px);overflow:auto;overscroll-behavior:contain;box-sizing:border-box;padding:20px;border-radius:10px;
  background:var(--surface-raised-base,#1c1c1c);color:var(--text-base,#b4b4b4);border:1px solid var(--border-weak-base,rgba(127,127,127,.3));box-shadow:0 12px 40px rgba(0,0,0,.35);font-size:14px;line-height:21px}
[data-czek-trust] h2{margin:0;font-size:17px;line-height:24px;font-weight:600;color:var(--text-strong,#ededed);overflow-wrap:anywhere}
[data-czek-trust] p{margin:8px 0 0}
[data-czek-trust] ul{margin:14px 0 0;padding:0;list-style:none;border-top:1px solid var(--border-weak-base,rgba(127,127,127,.3))}
[data-czek-trust] li{display:flex;gap:12px;padding:7px 0;border-bottom:1px solid var(--border-weak-base,rgba(127,127,127,.3));font-size:13px;line-height:18px}
[data-czek-trust] li b{flex:0 0 108px;font-weight:600;color:var(--text-strong,#ededed)}
[data-czek-trust] li span{min-width:0;overflow-wrap:anywhere}
[data-czek-trust] .ct-act{display:flex;gap:8px;justify-content:flex-end;margin-top:18px}
[data-czek-trust] button{min-height:34px;border-radius:6px;padding:6px 14px;font:inherit;font-weight:600;cursor:pointer;background:transparent;color:var(--text-strong,#ededed);border:1px solid var(--border-weak-base,rgba(127,127,127,.3))}
[data-czek-trust] .ct-yes{background:var(--czek-accent-strong,#f2b632);color:var(--czek-on-accent,#1b1c1e);border-color:transparent}
[data-czek-trust] button:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:2px}
`;
function initTrustCard() {
  const show = (list) => {
    document.querySelector('[data-czek-trust]')?.remove();
    const q = Array.isArray(list) ? list[0] : null; if (!q) return;
    if (!document.getElementById('czek-trust-css')) { const st = el('style'); st.id = 'czek-trust-css'; st.textContent = TRUST_CSS; document.head.append(st); }
    const back = el('div'), box = el('div', 'ct-box'), title = el('h2', null, T('oc.trustTitle', { name: q.name })), ul = el('ul'), act = el('div', 'ct-act');
    back.setAttribute('data-czek-trust', ''); box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title.textContent); title.title = q.dir;
    const kinds = { plugin: T('oc.trustPlugin'), tool: T('oc.trustTool'), mcp: T('oc.trustMcp'), command: T('oc.trustCommand'), allow: T('oc.trustAllow') };
    for (const it of q.items.slice(0, 6)) { const li = el('li'); li.append(el('b', null, kinds[it.kind] || it.kind), el('span', null, it.kind === 'allow' ? it.file : it.what)); li.title = it.file; ul.append(li); }
    if (q.items.length > 6) ul.append(el('li', null, T('oc.trustMore', { n: q.items.length - 6 })));
    const answer = (ok) => { act.querySelectorAll('button').forEach((b) => { b.disabled = true; }); ipcRenderer.invoke('oc:trust', q.dir, ok).then(show, () => back.remove()); };
    const no = el('button', 'ct-no', T('oc.trustNo')), yes = el('button', 'ct-yes', T('oc.trustYes')); no.onclick = () => answer(false); yes.onclick = () => answer(true);
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); answer(false); } else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === no ? yes : no).focus(); } });
    act.append(no, yes); box.append(title, el('p', null, T(q.changed ? 'oc.trustChanged' : 'oc.trustText')), ul, act); back.append(box); document.body.append(back); no.focus();
  };
  ipcRenderer.on('oc:trust', (_e, list) => show(list));
  ipcRenderer.invoke('oc:trust').then(show).catch(() => {});
}

// ------------------------------------------------------------ Zprávy, které agentovi posílá sama czek-ai
// (kontrola proti zadání, chyby na stránce, pokračování po výpadku…). V datech jsou to anglické zprávy uživatele; v chatu
// je místo nich jeden řádek česky, který jde rozbalit. Bez toho vypadaly, jako by je napsal uživatel.
const AUTO_CSS = `
[data-czek-auto-btn]{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;align-self:flex-start;min-height:28px;margin-inline-start:-6px;padding:0 6px;border-radius:6px;cursor:pointer;font-size:13px;line-height:18px;color:var(--text-weak,#a0a0a0)}
[data-czek-auto-btn]:hover{color:var(--text-strong,#ededed);background:var(--surface-base-hover,rgba(127,127,127,.12))}
[data-czek-auto-btn]:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:1px}
[data-czek-auto-btn]::after{content:"";width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg) translate(-1px,-1px)}
[data-czek-auto-btn][aria-expanded="true"]::after{transform:rotate(225deg) translate(-1px,-1px)}
[data-czek-auto="0"] > :is([data-slot="user-message-body"],[data-slot="user-message-copy-wrapper"]){display:none!important}
`;
function initAutoMessages() {
  if (!PREFS.autoRe) return;
  const re = new RegExp(PREFS.autoRe), MSG = '[data-component="user-message"]';
  const labels = [[/^czek-ai: before you finish/, T('oc.autoReview')], [/^czek-ai: the work is finished/, T('oc.autoFinal')], [/^czek-ai: keep going, round/, T('oc.autoRound')], [/^czek-ai: you changed the window/, T('oc.autoWindow')], [/^czek-ai opened your page/, T('oc.autoPage')], [/^(?:czek-ai stopped a loop)/, T('oc.autoLoop')], [/./, T('oc.autoGoOn')]];
  const st = el('style'); st.textContent = AUTO_CSS; document.head.append(st);
  const sync = () => {
    for (const m of document.querySelectorAll(MSG)) {
      const text = (m.querySelector('[data-slot="user-message-text"]')?.textContent || '').trimStart().slice(0, 200), auto = !!text && re.test(text), btn = m.querySelector(':scope > [data-czek-auto-btn]');
      if (!auto) { if (btn) { btn.remove(); m.removeAttribute('data-czek-auto'); } continue; }
      if (btn) continue;
      const b = el('button', null, labels.find(([r]) => r.test(text))[1]); b.type = 'button'; b.setAttribute('data-czek-auto-btn', ''); b.setAttribute('aria-expanded', 'false'); b.title = T('oc.autoHint');
      b.onclick = () => { const open = m.getAttribute('data-czek-auto') === '0'; m.setAttribute('data-czek-auto', open ? '1' : '0'); b.setAttribute('aria-expanded', String(open)); };
      m.setAttribute('data-czek-auto', '0'); m.prepend(b);
    }
  };
  let queued = false; const has = (n) => n.nodeType === 1 && (n.matches(MSG) || n.closest(MSG) || n.querySelector(MSG));
  new MutationObserver((rs) => { if (!queued && rs.some((r) => [...r.addedNodes].some(has))) { queued = true; requestAnimationFrame(() => { queued = false; sync(); }); } }).observe(document.body, { childList: true, subtree: true });
  sync();
}

// ------------------------------------------------------------ Výsledek práce → řádek nad polem promptu (src/result.js)
// „path?“, „path to the .exe“ – 12× za prosinec. Jméno souboru, složka a tlačítka; nic, když není co otevřít.
const RES_CSS = `
[data-czek-result]{display:flex;flex-direction:column;margin:0 2px 6px;font-size:13px;line-height:18px;color:var(--text-weak,#8a8a8a)}
[data-czek-result] .cr-row{display:flex;align-items:center;gap:4px;min-height:30px}
[data-czek-result] .cr-tests{display:flex;gap:8px;align-items:baseline;min-height:24px;padding:0 6px}
[data-czek-result] .cr-tests b{font-weight:600;color:var(--text-strong,#ededed)}
[data-czek-result] .cr-tests.cr-fail b{color:var(--syntax-critical,#f29b96)}
[data-czek-result] .cr-tests span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--font-mono,monospace);font-size:12px}
[data-czek-result] .cr-file{flex:1 1 auto;min-width:0;display:flex;gap:8px;align-items:baseline;padding:0 6px}
[data-czek-result] .cr-name{flex:0 1 auto;font-weight:600;color:var(--text-strong,#ededed);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-czek-result] .cr-dir{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-czek-result] button{flex:none;height:28px;padding:0 10px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--text-base,#a0a0a0);font:inherit;cursor:pointer;white-space:nowrap}
[data-czek-result] button:hover{background:var(--surface-base-hover,rgba(127,127,127,.12));color:var(--text-strong,#ededed)}
[data-czek-result] .cr-go{color:var(--text-strong,#ededed);font-weight:600;border-color:var(--border-weak-base,rgba(127,127,127,.3))}
[data-czek-result] .cr-x{padding:0;width:28px}
[data-czek-result] button:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:1px}
[data-czek-result]{container-type:inline-size}
@container (max-width:460px){[data-czek-result] .cr-dir{display:none}}
`;
// Seznam úkolů běžící práce (src/planTracker.js): co je hotové, co se dělá teď a co čeká. Data nese oc:active, tady se jen kreslí.
const PLAN_CSS = `
[data-czek-plan]{margin:0 2px 6px;font-size:13px;line-height:20px;color:var(--text-weak,#8a8a8a)}
[data-czek-plan] .pl-head{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-height:28px;padding:0 6px;border-radius:6px;cursor:pointer}
[data-czek-plan] .pl-head:hover{background:var(--surface-base-hover,rgba(127,127,127,.12))}
[data-czek-plan] .pl-head:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:-2px}
[data-czek-plan] .pl-title{flex:none;font-weight:600;color:var(--text-strong,#ededed)}
[data-czek-plan] .pl-count{flex:none;font-variant-numeric:tabular-nums}
[data-czek-plan] .pl-now{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-czek-plan] .pl-head::after{content:"";flex:none;width:5px;height:5px;margin:0 4px 0 auto;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-135deg) translate(-1px,-1px)}
[data-czek-plan] .pl-head[aria-expanded="true"]::after{transform:rotate(45deg) translate(-1px,-1px)}
[data-czek-plan] ol{list-style:none;margin:0;padding:2px 6px 4px;max-height:min(208px,30vh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
[data-czek-plan] ol[hidden]{display:none}
[data-czek-plan] li{display:flex;gap:8px;min-height:24px;align-items:flex-start;padding:2px 0}
[data-czek-plan] li span{min-width:0;overflow-wrap:anywhere}
[data-czek-plan] li svg{flex:none;width:14px;height:14px;margin-top:3px;fill:none;stroke:currentColor;stroke-width:1.5}
[data-czek-plan] li[data-s="now"]{color:var(--text-strong,#ededed);font-weight:550}
[data-czek-plan] li[data-s="now"] svg{color:var(--czek-accent,#f2b632)}
[data-czek-plan] li[data-s="now"] svg circle:last-child{fill:currentColor;stroke:none}
`;
const PLAN_MARK = { done: '<path d="M3 7.5 6 10.5 11.5 4"/>', now: '<circle cx="7" cy="7" r="5.25"/><circle cx="7" cy="7" r="2.25"/>', todo: '<circle cx="7" cy="7" r="5.25"/>' };
let planBox = null, planKey = '', planStyle = null;
function paintPlan(plan, sid, form) {
  const box = form?.parentElement;
  if (!plan?.items?.length || !box) { planBox?.remove(); planBox = null; planKey = ''; return; }
  const { items, over, failed } = plan, done = items.filter((i) => i.status === 'done').length, all = done === items.length;
  const key = JSON.stringify([sid, plan]);
  if (!planBox) {
    if (!planStyle) { planStyle = el('style'); planStyle.textContent = PLAN_CSS; document.head.append(planStyle); }
    planBox = el('section'); planBox.setAttribute('data-czek-plan', ''); planBox.setAttribute('aria-label', T('oc.plan'));
    const head = el('button', 'pl-head'); head.type = 'button'; head.title = T('oc.planToggle');
    head.append(el('span', 'pl-title'), el('span', 'pl-count'), el('span', 'pl-now'));
    head.onclick = () => { const open = head.getAttribute('aria-expanded') !== 'true'; if (!planBox.dataset.over) try { localStorage.setItem('czek.plan.open', open ? '1' : '0'); } catch {} show(open); };
    planBox.append(head, el('ol'));
  }
  const head = planBox.firstChild, list = planBox.lastChild;
  function show(open) { head.setAttribute('aria-expanded', String(open)); list.hidden = !open; head.querySelector('.pl-now').hidden = open; }
  if (key !== planKey) {
    const fresh = !planKey.startsWith(JSON.stringify([sid]).slice(0, -1)), wasOver = planBox.dataset.over || ''; planKey = key;
    planBox.dataset.over = over ? '1' : '';
    head.children[0].textContent = T(over && all ? 'oc.planDone' : over && failed ? 'oc.planStopped' : 'oc.plan');
    head.children[1].textContent = T('oc.planOf', { n: done, m: items.length });
    head.children[2].textContent = (items.find((i) => i.status === 'now') || items.find((i) => i.status === 'todo'))?.text || '';
    list.replaceChildren(...items.map((i) => {
      const li = el('li'); li.dataset.s = i.status;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 14 14'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', T(i.status === 'done' ? 'oc.planDoneItem' : i.status === 'now' ? 'oc.planNowItem' : 'oc.planTodoItem')); svg.innerHTML = PLAN_MARK[i.status];
      li.append(svg, el('span', null, i.text)); return li;
    }));
    // při práci rozbalený (na nízkém okně jen řádek), po dokončení se sbalí; ruční volba platí dál
    if (fresh || wasOver !== planBox.dataset.over) { let want = null; try { want = localStorage.getItem('czek.plan.open'); } catch {} show(over ? !all : want ? want === '1' : innerHeight >= 720); }
    const now = list.querySelector('[data-s="now"]'); if (now && !list.hidden) list.scrollTop = Math.max(0, now.offsetTop - list.offsetTop - 48);
  }
  // pořadí shora: připomínka nastavení, postup, fronta, zařazené zprávy, výsledek, pole (src/ocQueue.js)
  const above = (s) => { const e = document.querySelector(s); return e?.parentElement === box.parentElement ? e : null; };
  const target = above('[data-czek-workspace="queue"]') || above('[data-component="session-followup-dock"]') || above('[data-czek-result]') || box;
  if (planBox.nextElementSibling !== target) target.before(planBox);
}

function initResultBar() {
  const style = el('style'); style.textContent = RES_CSS; document.head.append(style);
  let sid = null, items = [], tests = null, bar = null, asked = 0;
  const hidden = new Set();
  const boxOf = () => (document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]'))?.closest('form')?.parentElement || null;
  const short = (d) => { const base = (currentDir() || '').replace(/[\\/]+$/, ''); const n = (x) => x.replace(/\\/g, '/').toLowerCase(); return base && n(d).startsWith(n(base)) ? d.slice(base.length).replace(/^[\\/]/, '') : d; };
  const row = (r) => {
    const line = el('div', 'cr-row'), file = el('div', 'cr-file');
    file.title = r.path;
    file.append(el('span', 'cr-name', r.name)); if (r.dir && short(r.dir)) file.append(el('span', 'cr-dir', short(r.dir)));
    const btn = (cls, text, op) => {
      const b = el('button', cls, text); b.type = 'button';
      b.onclick = async () => {
        let res = null; try { res = await ipcRenderer.invoke('oc:resultAct', op, r.path); } catch {}
        const say = res?.ok ? (op === 'copy' ? T('oc.resCopied') : '') : res?.gone ? T('oc.resGone') : res?.error || '';
        if (say) { b.textContent = say; setTimeout(() => { b.textContent = text; }, 1800); }
      };
      return b;
    };
    line.append(file, btn('cr-go', T(r.kind === 'app' ? 'oc.resRun' : 'oc.resOpen'), 'open'));
    if (r.kind !== 'url') line.append(btn('cr-folder', T('oc.resFolder'), 'folder'));
    line.append(btn('cr-copy', T('oc.resCopy'), 'copy'));
    const x = el('button', 'cr-x', '×'); x.type = 'button'; x.title = T('oc.resHide'); x.setAttribute('aria-label', T('oc.resHide'));
    x.onclick = () => { hidden.add(r.path); draw(); };
    line.append(x);
    return line;
  };
  const place = () => { const box = boxOf(); if (bar && box && bar.nextElementSibling !== box) box.before(bar); };
  const draw = () => {
    bar?.remove(); bar = null;
    const show = items.filter((r) => !hidden.has(r.path));
    if (!show.length && !tests) return;
    bar = el('div'); bar.setAttribute('data-czek-result', ''); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', T('oc.resLabel'));
    if (tests) {
      const fail = tests.state === 'fail', n = tests.n;
      const t = el('div', `cr-tests${fail ? ' cr-fail' : ''}`);
      t.append(el('b', null, fail ? T('oc.testsFail') : n ? T('oc.testsOkN', { n }) : T('oc.testsOk')), el('span', null, tests.what));
      t.title = T('oc.testsHint');
      if (fail) {
        const fix = el('button', 'cr-go', T('oc.fixTests'));
        fix.type = 'button'; fix.title = T('oc.fixTestsHint');
        fix.onclick = () => {
          if (currentSession() !== sid) return;
          const prompt = boxOf()?.querySelector('[contenteditable="true"]');
          if (!prompt) return;
          const text = T('oc.fixTestsDraft', { what: tests.what });
          prompt.focus();
          if (prompt.innerText.includes(text)) return;
          const selection = window.getSelection();
          selection.selectAllChildren(prompt); selection.collapseToEnd();
          document.execCommand('insertText', false, (prompt.innerText.trim() ? '\n\n' : '') + text);
        };
        t.append(fix);
      }
      bar.append(t);
    }
    bar.append(...show.map(row));
    place();
  };
  const load = async (tries = 0) => {
    const id = currentSession(), n = ++asked;
    let list = null;
    if (id) { try { list = await ipcRenderer.invoke('oc:result', id, currentDir()); } catch {} }
    if (n !== asked || id !== currentSession()) return;
    if (!Array.isArray(list?.list)) { if (id && tries < 8) setTimeout(() => { if (n === asked) load(tries + 1); }, 2500); else if (!id && (items.length || tests)) { items = []; tests = null; draw(); } return; }
    if (JSON.stringify([list.list, list.tests]) !== JSON.stringify([items, tests])) { items = list.list; tests = list.tests; draw(); }
  };
  const tick = () => {
    if (document.hidden) return;
    const id = currentSession();
    if (id !== sid) { sid = id; items = []; tests = null; hidden.clear(); draw(); load(); } else place();
  };
  ipcRenderer.on('oc:idle', (_e, id) => {
    if (id === currentSession()) { load(); window.dispatchEvent(new Event('czek:review-idle')); }
  });
  window.navigation?.addEventListener('currententrychange', tick);
  setInterval(tick, 700);
  tick();
}

// ------------------------------------------------------------ Presety chatu (uživatel 26. 11.)

// Nová (rozepsaná) relace: nové rozvržení /new-session, klasické rozvržení (chaty vlevo) /<složka base64>/session bez id.
const isNewPath = (p) => p.includes('new-session') || /^\/[\w-]+\/session\/?$/.test(p);

// Nová relace (draft /new-session): místo loga OpenCode výběr presetu (src/presets). Preset = primární agent OpenCode
// (src/opencode.js applyPresets), plán a povinné skills mu do promptu přidá czek-guard. Klik přepne NATIVNÍ výběr agenta
// v liště promptu (stejné menu jako pod tlačítkem „Build“), takže stav drží OpenCode a ruční přepnutí se tu srovná.
// Vzhled = tokeny z ocLook.js (tenký okraj jako u pole promptu); kompaktní režim pro nízká okna (školní 1366×768 / 125 %).
// Logo: „Č“, jehož háček je fajfka. Kresba je z src/logo.js (test/logo.js hlídá, že se neliší).
const LOGO_MARK = {
  letter: 'M43.36 29.84A15.5 15.5 0 1 0 43.36 51.76L38.13 46.53A8.1 8.1 0 1 1 38.13 35.07Z',
  tick: 'M30.6 22.3L23.81 15.51L28.05 11.27L30.6 13.81L37.39 7.03L41.63 11.27Z',
};
function logoMark() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'mark'); svg.setAttribute('viewBox', '16 6 28 52'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'czek-ai');
  for (const d of [LOGO_MARK.letter, LOGO_MARK.tick]) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
const PRESET_CSS = `
[data-czek-welcome]{display:none!important}
/* stejná šířka a stejný levý okraj textu jako konverzace a pole promptu */
[data-czek-welcome-panel]{box-sizing:border-box;flex:0 1 auto;min-height:0;width:min(100%,768px);margin:auto auto 14px;padding:12px 20px 4px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
[data-czek-presets]{--ink:var(--text-strong,#eee);--accent:var(--czek-accent,#f2b632);--line:var(--v2-border-border-base,rgba(127,127,127,.2));color:var(--text-weak,#a0a0a0);font-family:inherit;container-type:inline-size}
[data-czek-presets] [hidden]{display:none!important}
[data-czek-presets] button{cursor:pointer}
/* značka jen jako kresba (bez dlaždice): písmeno v barvě textu, fajfka žlutá */
[data-czek-presets] .mark{display:block;width:26px;height:48px;margin:0 0 18px}
[data-czek-presets] .mark path:first-child{fill:var(--ink)}
[data-czek-presets] .mark path:last-child{fill:var(--czek-mark,#f2b632)}
@media(max-height:660px){[data-czek-presets] .mark{display:none}}
[data-czek-presets] .brand{margin:0 0 6px;font-size:30px;line-height:36px;font-weight:650;letter-spacing:-.015em;color:var(--ink);text-wrap:balance}
[data-czek-presets] .cp-head{display:flex;align-items:baseline;justify-content:space-between;gap:16px;margin:0 0 18px}
[data-czek-presets] .cp-title{font-size:14px;line-height:20px;color:var(--text-weak,#a0a0a0)}
[data-czek-presets] .cp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 8px;margin:0 -10px}
[data-czek-presets] .cp-cell{position:relative;min-width:0}
[data-czek-presets] .cp-opt{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;width:100%;height:36px;padding:0 40px 0 10px;border-radius:6px;cursor:pointer}
[data-czek-presets] .cp-opt:hover{background:var(--surface-base-hover,rgba(127,127,127,.08))}
[data-czek-presets] .cp-opt[aria-checked="true"]{background:var(--surface-base-active,rgba(127,127,127,.16))}
[data-czek-presets] .cp-opt[data-extra="true"]{background:var(--czek-accent-weak,rgba(242,182,50,.16))}
[data-czek-presets] .cp-opt:focus-visible,[data-czek-presets] .cp-plus:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
[data-czek-presets][aria-busy="true"] .cp-opt{cursor:progress}
[data-czek-presets] .cp-mark{display:grid;flex:none;place-items:center;width:18px;height:18px;color:var(--text-weak,#a0a0a0)}
[data-czek-presets] .cp-opt:is(:hover,[aria-checked="true"],[data-extra="true"]) .cp-mark{color:var(--accent)}
[data-czek-presets] .cp-name{flex:none;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:20px;font-weight:550;color:var(--ink)}
[data-czek-presets] .cp-opt:not(.cp-add) .cp-name{width:120px} /* popisy pod sebou: seznam se čte jako tabulka */
[data-czek-presets] .cp-desc{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;line-height:20px;color:var(--text-weak,#a0a0a0)}
[data-czek-presets] .cp-plus{all:unset;box-sizing:border-box;position:absolute;top:6px;right:6px;display:grid;place-items:center;width:24px;height:24px;border-radius:6px;cursor:pointer;font-size:15px;line-height:1;color:var(--text-weak,#a0a0a0);opacity:0}
[data-czek-presets] .cp-cell:is(:hover,:focus-within) .cp-plus,[data-czek-presets] .cp-plus[aria-pressed="true"]{opacity:1}
[data-czek-presets] .cp-plus:hover{color:var(--ink);background:var(--surface-base-hover,rgba(127,127,127,.12))}
[data-czek-presets] .cp-plus[aria-pressed="true"]{color:var(--accent)}
[data-czek-presets] .cp-add{padding-right:10px}
[data-czek-presets] .cp-add .cp-name{font-weight:400;color:var(--text-weak,#a0a0a0)}
[data-czek-presets] .cp-add:hover .cp-name{color:var(--ink)}
[data-czek-presets] .cp-add .cp-desc{display:none}
[data-czek-presets] .cp-status{min-height:18px;margin:10px 0 0;font-size:12.5px;line-height:18px;color:var(--text-weak,#a0a0a0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-czek-presets] .cp-status b{font-weight:500;color:var(--ink)}
[data-czek-presets] .cp-status.cp-fail{color:var(--ink)}
/* Web Studio */
[data-czek-presets] .ws,[data-czek-presets] .ws-ready,[data-czek-presets][data-studio]>.cp-grid,[data-czek-presets][data-studio]>.cp-head,[data-czek-presets][data-studio]>.cp-status,[data-czek-presets] .fr{display:none!important}
[data-czek-presets][data-studio=open]>.ws{display:grid!important;gap:12px}
[data-czek-presets][data-studio=ready]>.ws-ready{display:flex!important;justify-content:space-between}
[data-czek-presets] .ws-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
[data-czek-presets] .ws h2{margin:2px 0;font-size:18px;line-height:26px;font-weight:600;letter-spacing:-.01em;color:var(--ink)}
[data-czek-presets] .ws-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
[data-czek-presets] .ws-choice,[data-czek-presets] .ws :is(input,textarea,select){min-width:0;padding:10px 12px;border:1px solid var(--line);border-radius:6px;background:var(--background-base);color:var(--ink);font:inherit;text-align:left}
[data-czek-presets] .ws :is(input,textarea){width:100%;resize:vertical;user-select:text}
[data-czek-presets] .ws-choice:hover{background:var(--surface-base-hover)}
[data-czek-presets] .ws-choice[aria-pressed=true]{border-color:var(--accent);background:var(--czek-accent-weak)}
[data-czek-presets] .ws-choice strong{font-weight:500}
[data-czek-presets] .ws-choice small{display:block;margin-top:2px;font-size:12.5px;line-height:18px;color:var(--text-weak)}
[data-slot="select-select-content-list"]{max-height:min(400px,60vh)!important} /* nabídka režimů se vejde bez posuvníku */
[data-czek-presets] .ws-link{padding:2px 0;border:0;background:none;color:var(--text-weak);font-size:13px}
[data-czek-presets] .ws-link:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
[data-czek-presets] .ws-apply{padding:8px 16px;border-radius:6px;background:var(--czek-accent-strong,#f2b632);color:var(--czek-on-accent,#1b1c1e);font-size:13.5px;font-weight:500}
[data-czek-presets] .ws-apply:hover{background:var(--czek-accent-hover,#f7c85c)}
[data-czek-presets] .ws-note{color:var(--text-interactive-base,#f5c65a)}
[data-czek-presets] :is(button,input,textarea,select):focus-visible{outline:2px solid var(--accent);outline-offset:1px}
[data-czek-presets] :is(.ws-note:empty,.ws-links:not(:has(button:not([hidden])))){display:none}
@container(max-width:600px){[data-czek-presets] :is(.cp-grid,.ws-choices){grid-template-columns:minmax(0,1fr)}[data-czek-presets] .ws-row{flex-wrap:wrap}}
/* stavový řádek pod kartou promptu: oprávnění, model, pravidla učitele */
[data-czek-wait]{margin:6px 14px 0;font-size:12px;line-height:20px;color:var(--text-base,#a0a0a0)}
[data-zdarma-active]{display:flex;align-items:center;gap:4px;min-width:0;min-height:26px;margin:4px 2px 0;font-size:12px;line-height:20px;color:var(--text-weak,#a0a0a0)}
[data-zdarma-active]>[data-czek-now]{flex:1;min-width:0;padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
[data-zdarma-active]>button{flex:none;height:24px;padding:0 8px;border:0;border-radius:6px;background:transparent;box-shadow:none;color:var(--text-weak,#a0a0a0);font:inherit;font-weight:400;cursor:pointer}
[data-zdarma-active]>button:hover{background:var(--surface-base-hover,rgba(127,127,127,.1));color:var(--text-strong,#eee)}
[data-zdarma-active]>button:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:-2px}
[data-zdarma-active] [data-czek-bypass][aria-pressed="true"]{color:var(--text-interactive-base,#f5c65a);font-weight:500}
[data-zdarma-active] .dot{display:inline-block;width:6px;height:6px;margin-right:7px;border-radius:50%;vertical-align:middle;background:var(--text-weaker,#7f8389)}
[data-zdarma-active] .dot[data-s="live"]{background:#5fae6e;animation:zdarmaPulse 1.6s ease-in-out infinite}
[data-zdarma-active] .dot[data-s="bad"]{background:#e5534b}
[data-zdarma-active] [data-czek-full-auto]{margin-right:8px;color:var(--text-interactive-base,#f5c65a);font-weight:500}
@media (prefers-reduced-motion:reduce){[data-zdarma-active] .dot{animation:none!important}}
`;

// Nabídka režimů ukazovala vnitřní jména agentů („Game-3d“, „Bugfix“). Text v prvku zůstává (podle něj se agent pozná), jen se místo něj
// vykreslí název, který uživatel zná z úvodní stránky.
function initAgentNames() {
  const names = new Map([...(Array.isArray(PREFS.presets) ? PREFS.presets : []).filter((p) => p?.agent && p.name).map((p) => [String(p.agent).toLowerCase(), String(p.name)]), ['build', EN ? 'Build' : 'Tvorba'], ['plan', EN ? 'Plan' : 'Plán']]);
  const style = document.createElement('style');
  style.textContent = '[data-czek-agent-name]{font-size:0!important}[data-czek-agent-name]::after{content:attr(data-czek-agent-name);font-size:var(--font-size-small,13px);text-transform:none;white-space:nowrap}';
  document.head.append(style);
  const mark = (root) => {
    for (const el of root.querySelectorAll('span,div,button')) {
      if (el.firstElementChild || !el.textContent) continue; const name = names.get(el.textContent.trim().toLowerCase());
      if (name && el.dataset.czekAgentName !== name) el.dataset.czekAgentName = name; else if (!name && el.dataset.czekAgentName) delete el.dataset.czekAgentName;
    }
  };
  // Řádek pod zprávou uživatele: „Build · zdarma-max“ → „Tvorba · Max“
  const meta = () => {
    for (const el of document.querySelectorAll('[data-slot="user-message-meta"]')) {
      const was = el.textContent; if (!was || el.dataset.czekMetaOf === was) continue; el.dataset.czekMetaOf = was;
      const nice = was.split(/\s*·\s*/).map((x, i) => (i === 0 && names.get(x.trim().toLowerCase())) || (/^zdarma-[a-z]+$/.test(x) ? x[7].toUpperCase() + x.slice(8) : x)).join(' · ');
      if (nice !== was && el.childNodes.length === 1 && el.firstChild.nodeType === 3) { el.firstChild.data = nice; el.dataset.czekMetaOf = nice; } // uzel zůstává OpenCode, mění se jen text
    }
  };
  const sync = () => {
    meta();
    const t = document.querySelector('[data-action="prompt-agent"]'); if (t) mark(t.parentElement || t);
    for (const l of document.querySelectorAll('[role="listbox"]')) if ([...l.querySelectorAll('[role="option"]')].some((o) => o.textContent.trim().toLowerCase() === 'build')) mark(l);
  };
  new MutationObserver(() => sync()).observe(document.body, { childList: true }); setInterval(sync, 400); sync();
}

function initPresetPicker() {
  const list = Array.isArray(PREFS.presets) ? PREFS.presets.filter((p) => p && typeof p.agent === 'string') : [];
  if (list.length < 2) return; // presety vypnuté nebo bez plánů → OpenCode beze změny
  const style = document.createElement('style');
  style.textContent = PRESET_CSS;
  document.head.append(style);
  const known = new Set([...list.map((p) => p.agent), 'build', 'plan']);
  let host = null; let welcome = null; let busy = false; let failUntil = 0;
  const isNew = () => isNewPath(location.pathname);
  const promptBox = () => document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]');
  // tlačítko agenta v liště promptu: aria-label je podle jazyka, poznáme ho podle textu = jméno aktuálního agenta
  // výběr agenta: v rozvržení s taby uvnitř formuláře promptu, v klasickém ve spodní liště pod ním (mimo <form>)
  const trigger = () => [...document.querySelectorAll('form button[aria-haspopup], [data-component="session-prompt-dock"] button[aria-haspopup]')].find((b) => known.has(b.textContent.trim().toLowerCase()));
  const current = () => trigger()?.textContent.trim().toLowerCase() || null;
  const ptr = { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true };
  const press = (e) => { e.dispatchEvent(new PointerEvent('pointerdown', ptr)); e.dispatchEvent(new MouseEvent('mousedown', ptr)); e.dispatchEvent(new PointerEvent('pointerup', ptr)); e.dispatchEvent(new MouseEvent('mouseup', ptr)); e.click(); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const focusPrompt = () => { try { promptBox()?.focus(); } catch {} };
  // Kombinace presetů (uživatel 27. 11.): „+“ u dlaždice (nebo Shift+klik) přidá preset k primárnímu (agent relace).
  // Výběr v rozepsaném chatu = pending v main (preset-extras.json čte guard); po odeslání 1. zprávy ho převezme relace.
  const combinable = new Set(list.filter((p) => p.agent !== 'build' && p.agent !== 'plan' && p.skills > 0).map((p) => p.agent));
  let extras = [];
  let maxUntil = 0;
  ipcRenderer.invoke('presets:extras:get', null).then((r) => { if (r && Array.isArray(r.extras)) { extras = r.extras.filter((a) => combinable.has(a)); shown = ''; update(); } }).catch(() => {});
  const saveExtras = () => ipcRenderer.invoke('presets:extras:set', { extras }).catch(() => null);
  function toggleExtra(agent) {
    if (!combinable.has(agent) || agent === (current() || 'build')) return;
    if (extras.includes(agent)) extras = extras.filter((a) => a !== agent);
    else if (extras.length >= 4) { maxUntil = Date.now() + 4000; shown = ''; update(); setTimeout(() => { shown = ''; update(); }, 4100); return; }
    else extras = [...extras, agent];
    saveExtras();
    shown = ''; update();
  }

  // zapisuje jen při změně (stavový řádek je mutace DOM → observer → update by jinak běžel každý snímek)
  let shown = '';
  function update() {
    if (!host) return;
    const cur = current() || 'build';
    // primární preset nemůže být zároveň přidaný
    if (extras.includes(cur)) { extras = extras.filter((a) => a !== cur); saveExtras(); }
    for (const b of host.querySelectorAll('.cp-opt[data-agent]')) {
      const a = b.dataset.agent;
      const v = String(a === cur); if (b.getAttribute('aria-checked') !== v) b.setAttribute('aria-checked', v);
      const x = String(extras.includes(a)); if (b.dataset.extra !== x) b.dataset.extra = x;
      const plus = b.parentElement?.querySelector('.cp-plus');
      if (plus) {
        const hide = a === cur || !combinable.has(a);
        if (plus.hidden !== hide) plus.hidden = hide;
        if (plus.getAttribute('aria-pressed') !== x) { plus.setAttribute('aria-pressed', x); plus.textContent = x === 'true' ? '−' : '+'; plus.title = T(x === 'true' ? 'oc.presetUncombine' : 'oc.presetCombine'); plus.setAttribute('aria-label', `${plus.title}: ${b.querySelector('.cp-name')?.textContent || a}`); }
      }
    }
    const fr = host.querySelector('.fr');
    if (fr) { const hide = cur !== 'web-design'; if (fr.hidden !== hide) fr.hidden = hide; }
    const failing = Date.now() < failUntil;
    const maxed = Date.now() < maxUntil;
    const want = failing ? 'fail' : maxed ? 'max' : `active:${cur}:${extras.join('+')}`;
    if (want === shown) return;
    shown = want;
    const status = host.querySelector('.cp-status');
    status.classList.toggle('cp-fail', failing || maxed);
    if (failing) { status.textContent = T('oc.presetFail'); return; }
    if (maxed) { status.textContent = T('oc.presetMax'); return; }
    const p = list.find((x) => x.agent === cur) || { agent: cur, skills: 0 };
    const ex = extras.map((a) => list.find((x) => x.agent === a)).filter(Boolean);
    const skills = p.skills + ex.reduce((n, x) => n + x.skills, 0);
    status.dataset.agent = cur;
    // výchozí volba to říká sama v seznamu; jméno interního agenta („build“) nikomu nic neřekne
    if (!skills) { status.textContent = ''; return; }
    status.replaceChildren(el('b', '', [p.name || p.agent, ...ex.map((x) => x.name)].join(' + ')), ` · ${T('oc.presetSkills', { n: skills })}`);
  }
  const fail = () => { failUntil = Date.now() + 8000; update(); setTimeout(update, 8100); };

  // Položka menu agenta (Kobalte) se vybere až po najetí ukazatelem: pointermove/enter, pak stisk (ověřeno 26. 11.).
  async function choose(agent) {
    if (busy) return;
    if (current() === agent) { failUntil = 0; update(); focusPrompt(); return; }
    // po (znovu)načtení okna OpenCode tlačítko agenta v liště promptu chvíli chybí → počkat (nejvýš 4 s)
    let t = trigger();
    for (let i = 0; i < 40 && !t; i++) { await wait(100); t = trigger(); }
    if (!t) { fail(); return; }
    busy = true; host?.setAttribute('aria-busy', 'true');
    try {
      // rozvržení s taby: menu (menuitemradio, otevře klik); klasické: listbox Select (option, otevře pointerdown, klik by ho zavřel)
      const listbox = t.getAttribute('aria-haspopup') === 'listbox';
      // hned po startu OpenCode menu agentů ještě nemá agenty presetů (načítá konfiguraci) → zavřít a zkusit znovu
      // (živý test 10. 12.: první klik na Web design po startu 2× nezabral, relace běžela s build)
      // Výběr se může i ztratit: okno po restartu OpenCode ještě načítá a volbu přepíše nebo stisk nezachytí
      // (app-presets 25. 12.: vlastní preset hned po uložení zůstal na build) → ověřit a vybrat znovu.
      let it = null;
      for (let attempt = 0; attempt < 15 && current() !== agent; attempt++) { // až ~30 s: OpenCode po startu znovu načte konfiguraci
        if (attempt) { await wait(it ? 500 : 2000); t = trigger() || t; if (current() === agent) break; }
        t.dispatchEvent(new PointerEvent('pointerdown', ptr)); if (!listbox) t.click();
        let items = [];
        for (let i = 0; i < 25 && !items.length; i++) { await wait(40); items = [...document.querySelectorAll(listbox ? '[role="option"]' : '[role="menuitemradio"]')]; }
        it = items.find((x) => x.textContent.trim().toLowerCase() === agent) || null;
        if (!it) { items[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(80); continue; }
        it.dispatchEvent(new PointerEvent('pointermove', ptr));
        it.dispatchEvent(new PointerEvent('pointerenter', { ...ptr, bubbles: false }));
        await wait(30);
        press(it);
        for (let i = 0; i < 40 && current() !== agent; i++) await wait(25);
        if (current() !== agent && it.isConnected) { it.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(80); }
      }
      if (current() === agent) failUntil = 0; else fail();
    } finally {
      busy = false; host?.removeAttribute('aria-busy'); update(); focusPrompt();
    }
  }

  // ---- Šablony z Framer Marketplace (nepovinné): tlačítko otevře framer.com/marketplace v panelu Prohlížeč; tam
  // „Použít v czek-ai“ (initBrowserDock) vloží odkaz na šablonu do promptu a přes událost czek:preset zapne web-design.
  const FRAMER = 'https://www.framer.com/marketplace/templates/';
  function renderFramer() {
    const fr = el('div', 'fr');
    fr.hidden = true;
    const txt = el('span', 'fr-txt');
    txt.append(el('b', '', T('oc.frTitle')), document.createTextNode(' · ' + T('oc.frHint')));
    const go = el('button', 'fr-go', T('oc.frOpen')); go.type = 'button';
    go.addEventListener('click', () => window.dispatchEvent(new CustomEvent('czek:br-open', { detail: { url: FRAMER } })));
    fr.append(txt, go);
    return fr;
  }
  window.addEventListener('czek:preset', (e) => { const a = e.detail?.agent; if (a && isNew() && list.some((p) => p.agent === a)) choose(a); });

  function skillIcon(agent){
    const paths={
      'web-design':'M3 4h18v16H3z M3 9h18 M9 9v11 M6 6.5h.3',
      'ui-design':'M7 3h10v18H7z M3 7h18 M3 17h18',
      'web-app':'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
      backend:'M3 4h18v6H3z M3 14h18v6H3z M6 7h1 M6 17h1',
      bugfix:'M7 8h10v8a5 5 0 0 1-10 0z M9 8V5a3 3 0 0 1 6 0v3 M3 6l4 4 M17 10l4-4 M3 14h4 M17 14h4 M3 21l4-4 M17 17l4 4 M12 11v9',
      'game-3d':'M5 6h14l3 13-6-4H8l-6 4z M7 9v4 M5 11h4 M16 11h.3 M18 9h.3',
      school:'M2 9l10-5 10 5-10 5z M6 12v5l6 3 6-3v-5 M22 9v7',
      refactor:'M8 5L2 12l6 7 M16 5l6 7-6 7 M14 3l-4 18',
      build:'M4 4h16v13H9l-5 4z M8 9h8 M8 12h5'
    };
    const mark=el('span','cp-mark');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const p=document.createElementNS(svg.namespaceURI,'path');
    for(const [k,v] of Object.entries({width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linejoin':'round','stroke-linecap':'round','aria-hidden':'true'}))svg.setAttribute(k,String(v));
    p.setAttribute('d',paths[agent]||'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6');
    svg.append(p);mark.append(svg);return mark;
  }
  const tx = (en, cs) => PREFS.lang === 'cs' ? cs : en;
  const btn = (label, cls, click) => {
    const b = el('button', cls, label); b.type='button';
    b.addEventListener('click',click); return b;
  };
  function studio(h) {
    const panel=el('section','ws');
    const back=btn(tx('← All skills','← Všechny dovednosti'),'ws-link',()=>{delete h.dataset.studio;h.querySelector('[data-agent="web-design"]')?.focus();});
    const top=el('div','ws-row');
    top.append(back, el('strong','', 'Web Studio'));
    const title=el('h2','',tx('How should we build your site?','Jak chceš vytvořit web?'));
    const choices=el('div','ws-choices');
    const options=[
      ['ai',tx('From scratch','Od nuly'),tx('Original design in FigCraft and custom code','Vlastní návrh ve FigCraftu a vlastní kód')],
      ['static',tx('Static website','Statický web'),tx('HTML, CSS or a starter repository','HTML, CSS nebo repozitář')],
      ['framer','Framer',tx('Start from a template','Začni ze šablony')],
      ['reference',tx('Use a reference','Podle předlohy'),tx('Work from a link or screenshot','Podle odkazu nebo snímku')]
    ];
    const brief=el('textarea'); brief.rows=2;brief.maxLength=2500;
    brief.placeholder=tx('What is the site for? Who will use it?','K čemu web slouží a pro koho je?');
    brief.setAttribute('aria-label',tx('Website brief','Zadání webu'));
    const link=el('input');link.type='url';link.hidden=true;
    const style=el('select');style.setAttribute('aria-label',tx('Visual direction','Vizuální styl'));
    for (const [en,cs] of [['Let AI decide','Výběr nechám na AI'],['Editorial','Redakční'],['Minimal','Minimalistický'],['Bold','Výrazný'],['Playful','Hravý']]) style.append(el('option','',tx(en,cs)));
    let mode='ai';
    const browse=btn(tx('Browse Framer templates ↗','Procházet šablony Framer ↗'),'ws-link',()=>window.dispatchEvent(new CustomEvent('czek:br-open',{detail:{url:FRAMER}})));
    const local=btn(tx('Local HTML builder ↗','Lokální generátor HTML ↗'),'ws-link',()=>ipcRenderer.invoke('oc:openSettings','sites'));
    const craft=btn(tx('Reference editor ↗','Editor předlohy ↗'),'ws-link',()=>ipcRenderer.invoke('oc:openSettings','craft'));
    const note=el('div','ws-note');note.setAttribute('role','status');
    const urls={};
    function select(id){
      urls[mode]=link.value;mode=id;link.value=urls[mode]||'';
      for(const b of choices.children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
      link.hidden=mode==='ai';browse.hidden=mode!=='framer';local.hidden=mode!=='static';craft.hidden=mode!=='reference';
      link.placeholder=mode==='framer'?tx('Framer template URL','Odkaz na šablonu Framer'):mode==='static'?tx('Starter repository URL (optional)','Odkaz na repozitář (volitelné)'):tx('Reference URL or attach a screenshot in chat','URL předlohy nebo přidej snímek do chatu');
      link.setAttribute('aria-label',link.placeholder);
      note.textContent='';
    }
    for(const [id,name,desc] of options){
      const b=btn('','ws-choice',()=>select(id)); b.dataset.mode=id;
      b.append(el('strong','',name),el('small','',desc));choices.append(b);
    }
    const row=el('div','ws-row');
    const apply=btn(tx('Add to chat →','Přidat do chatu →'),'ws-apply',async()=>{
      if(link.value&&!link.hidden&&(!link.validity.valid||!/^https?:\/\//i.test(link.value))){link.focus();note.textContent=tx('Use an HTTP or HTTPS link.','Použij odkaz HTTP nebo HTTPS.');return;}
      if(mode==='framer'&&!link.value){link.focus();note.textContent=tx('Choose a template or paste its link.','Vyber šablonu nebo vlož její odkaz.');return;}
      if(!brief.value.trim()&&(link.hidden||!link.value)){brief.focus();note.textContent=tx('Describe what you want to make.','Popiš, co chceš vytvořit.');return;}
      if(current()!=='web-design')await choose('web-design');
      if(current()!=='web-design'){note.textContent=T('oc.presetFail');return;}
      const method={
        ai:tx('Design and build a responsive website from scratch, without a template. Start with a blank FigCraft canvas and create an original desktop and mobile layout. Write custom HTML and CSS from that design.','Navrhni a vytvoř responzivní web od nuly, bez šablony. Začni prázdným plátnem ve FigCraftu. Navrhni vlastní rozvržení pro desktop a mobil a převeď ho do vlastního HTML a CSS.'),
        static:tx('Build a static HTML and CSS website.','Vytvoř statický web v HTML a CSS.'),
        framer:tx('Use the Framer workflow for this template. Check access before editing.','Použij postup pro Framer. Před úpravou šablony ověř přístup.'),
        reference:tx('Design a website inspired by my reference.','Navrhni web podle mé předlohy.')
      }[mode];
      const text=[method,brief.value.trim(),link.hidden?'':link.value.trim(),style.selectedIndex?tx('Visual style — ','Vizuální styl — ')+style.value:''].filter(Boolean).join(' · ');
      const pb=promptBox();
      if(!pb)return;
      pb.focus();
      const sel=window.getSelection();
      if(pb.isContentEditable && sel){sel.selectAllChildren(pb);sel.collapseToEnd();}
      const prefix=(pb.innerText||pb.value||'').trim()?' · ':'';
      if(!document.execCommand('insertText',false,prefix+text)){
        if(pb.isContentEditable)pb.append(document.createTextNode(prefix+text));else pb.value+=prefix+text;
        pb.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:prefix+text}));
      }
      brief.value=''; link.value=''; style.selectedIndex=0; for(const key of Object.keys(urls))delete urls[key];
      h.dataset.studio='ready';focusPrompt();
    });
    row.append(style,apply);
    const links=el('div','ws-links');links.append(browse,local,craft);
    panel.append(top,title,choices,links,link,brief,row,note);
    const ready=el('div','ws-ready');ready.append(btn('Web Studio','ws-link',()=>{h.dataset.studio='open';brief.focus();}),btn(tx('All skills','Všechny dovednosti'),'ws-link',()=>{delete h.dataset.studio;}));
    h.append(panel,ready);select('ai');
    panel.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')back.click();});
    panel.addEventListener('pointerdown',e=>e.stopPropagation());
  }
  function render() {
    const h = el('div');
    h.setAttribute('data-czek-presets', '');
    const head = el('div', 'cp-head');
    const title=el('div','brand',tx('What should get done?','Co má být hotové?'));title.setAttribute('role','heading');title.setAttribute('aria-level','1');
    h.append(logoMark(),title);
    head.append(el('div','cp-title',tx('Describe what you need, or start from one of these.','Napiš, co potřebuješ, nebo začni odsud.')),btn(tx('Settings','Nastavení'),'ws-link',()=>ipcRenderer.invoke('oc:openSettings','general')));
    const grid = el('div', 'cp-grid');
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', T('oc.presetGroup'));
    const status = el('div', 'cp-status');
    status.setAttribute('aria-live', 'polite');
    for (const p of list) {
      const b = el('button', 'cp-opt');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.agent = p.agent;
      b.style.setProperty('--c', /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#8A8F98');
      b.title = p.desc || '';
      b.append(skillIcon(p.agent), el('span', 'cp-name', p.agent==='web-design'?'Web Studio':p.name||p.agent), el('span','cp-desc',p.agent==='web-design'?tx('Web design, static sites','Webdesign, statické weby'):p.tag||''));
      b.addEventListener('click', (e) => { if (e.shiftKey && combinable.has(p.agent)) { toggleExtra(p.agent); focusPrompt(); } else {
        if(p.agent==='web-design'){h.dataset.studio='open';h.scrollTop=0;}
        choose(p.agent).then(()=>{if(h.dataset.studio==='open')h.querySelector('.ws textarea')?.focus();});
      } });
      // náhled: plný popis ve stavovém řádku při najetí / fokusu
      const peek = () => { if (!busy && Date.now() >= failUntil) { status.classList.remove('cp-fail'); status.textContent = p.desc || p.name; shown = 'peek'; } };
      b.addEventListener('mouseenter', peek);
      b.addEventListener('focus', peek);
      b.addEventListener('mouseleave', update);
      b.addEventListener('blur', update);
      b.addEventListener('keydown', (e) => {
        const all = [...grid.querySelectorAll('.cp-opt')];
        const i = all.indexOf(b);
        const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
        if (to == null) return;
        e.preventDefault();
        all[(to + all.length) % all.length].focus();
      });
      // „+“ = přidat do kombinace (samostatné tlačítko vedle dlaždice, tlačítko v tlačítku HTML nedovolí)
      const cell = el('div', 'cp-cell');
      cell.style.setProperty('--c', b.style.getPropertyValue('--c'));
      cell.append(b);
      if (combinable.has(p.agent)) {
        const plus = el('button', 'cp-plus');
        plus.type = 'button';
        plus.hidden = true; // zobrazí update() podle primárního presetu
        plus.addEventListener('click', () => toggleExtra(p.agent));
        cell.append(plus);
      }
      grid.append(cell);
    }
    // vlastní presety: editor (dialog) – nový preset, úprava, smazání
    const add = el('button', 'cp-opt cp-add');
    add.type = 'button';
    add.style.setProperty('--c', 'var(--text-strong,#ededed)');
    add.title = T('oc.cpAddTitle');
    add.append(el('span', 'cp-mark'), el('span', 'cp-name', T('oc.cpAdd')), el('span', 'cp-desc', ''));
    add.addEventListener('click', () => openPresetEditor());
    add.addEventListener('mouseenter', () => { status.classList.remove('cp-fail'); status.textContent = T('oc.cpAddTitle'); shown = 'peek'; });
    add.addEventListener('mouseleave', update);
    grid.append(add);
    const rules = el('button', 'cp-opt cp-add cp-rules');
    rules.type = 'button';
    rules.style.setProperty('--c', 'var(--text-strong,#ededed)');
    rules.append(el('span', 'cp-mark'), el('span', 'cp-name', T('oc.rules')));
    rules.onclick = () => openRules(status);
    grid.append(rules);
    h.append(head, grid, status);
    studio(h);
    return h;
  }

  let wasNew = isNew();
  // odeslání z rozepsaného chatu (Enter v poli promptu / tlačítko odeslat) – jen pak patří kombinace vzniklé relaci
  let sentAt = 0;
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && isNew() && e.target?.closest?.('form')?.contains(promptBox())) sentAt = Date.now(); }, true);
  document.addEventListener('click', (e) => { if (isNew() && e.target?.closest?.('form button[type="submit"], form [data-action="prompt-submit"]')) sentAt = Date.now(); }, true);
  document.addEventListener('submit', () => { if (isNew()) sentAt = Date.now(); }, true);
  const placeholder = () => {
    const over = promptBox()?.parentElement?.querySelector(':scope > .pointer-events-none');
    if (!over) return;
    // jen běžná nápověda; příkazový režim („Napiš příkaz…“) zůstává
    const want = !/^(Napiš, co potřebuješ|Zeptejte se|Ask anything)/.test(over.textContent.trim()) ? null
      : isNew() ? tx('What do you want to do?', 'Co chceš udělat?') : tx('Reply or ask for a change', 'Odpověz nebo popiš další úpravu');
    if (want === over.getAttribute('data-czek-ph')) return;
    if (want) over.setAttribute('data-czek-ph', want); else over.removeAttribute('data-czek-ph');
  };
  const check = () => {
    placeholder();
    const nowNew = isNew();
    if (nowNew !== wasNew) {
      wasNew = nowNew;
      const sid = location.pathname.match(/\/session\/([\w-]{4,80})/)?.[1];
      if (nowNew) { if (extras.length) saveExtras(); }
      else if (extras.length) {
        // rozepsaný chat se právě stal relací → kombinace patří jí (guard ji mezitím převzal z pending)
        if (sid && Date.now() - sentAt < 60000) { ipcRenderer.invoke('presets:extras:set', { sid, extras, adopt: true }).catch(() => null); extras = []; }
        // odchod do jiného chatu bez odeslání → pending pryč (jinak by ho převzal starý chat), výběr zůstane rozepsanému
        else ipcRenderer.invoke('presets:extras:set', { extras: [] }).catch(() => null);
      }
    }
    if (!nowNew) {
      if (welcome) for (const k of ['data-czek-welcome', 'data-czek-welcome-host', 'data-czek-welcome-main']) document.querySelectorAll(`[${k}]`).forEach((x) => x.removeAttribute(k));
      welcome?.remove();
      welcome = null;
      host = null;
      return;
    }
    const dock = promptBox()?.closest('[data-component="session-prompt-dock"]');
    if (!dock) return;
    const cover = dock.parentElement.querySelector('div.pb-30.items-center.justify-center.text-center');
    if (cover && !cover.contains(dock) && !dock.contains(cover)) cover.setAttribute('data-czek-welcome', '');
    if (!welcome) {
      welcome = el('div');
      welcome.setAttribute('data-czek-welcome-panel', '');
      host = render();
      shown = '';
      welcome.append(host);
    }
    if (welcome.nextElementSibling !== dock) dock.before(welcome);
    dock.parentElement.setAttribute('data-czek-welcome-host', ''); welcome.closest('main')?.setAttribute('data-czek-welcome-main', '');
    update();
  };
  onDom(() => { if (!busy) check(); }, 150);
  check();
}

// ------------------------------------------------------------ Editor vlastních presetů (uživatel 26. 11.)
// Nativní <dialog> (Esc zavře, fokus uvnitř). Uložení → main zapíše agenta my-… do konfigurace OpenCode a po restartu
// serveru načte okno znovu, takže výběr ukáže nový preset. Plán může napsat model tieru Max (presets:generate).
const CPE_CSS = `
dialog[data-czek-cpe]{box-sizing:border-box;position:fixed;inset:0;margin:auto;height:fit-content;width:min(680px,94vw);max-height:88vh;padding:0;border:0;border-radius:10px;background:var(--surface-raised-base,#161616);color:var(--text-base,#a0a0a0);font:13px/1.45 var(--font-family-sans,system-ui);box-shadow:0 0 0 .5px color-mix(in srgb,var(--text-strong,#ededed) 18%,transparent),0 24px 60px rgba(0,0,0,.45)}
dialog[data-czek-cpe]::backdrop{background:rgba(0,0,0,.45)}
dialog[data-czek-cpe] form{display:flex;flex-direction:column;max-height:88vh}
dialog[data-czek-cpe] .ce-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px 10px}
dialog[data-czek-cpe] .ce-title{font-size:14px;font-weight:500;color:var(--text-strong,#ededed)}
dialog[data-czek-cpe] .ce-body{overflow:auto;padding:4px 18px 8px;display:grid;grid-template-columns:1fr 1fr;gap:12px 14px}
dialog[data-czek-cpe] .ce-full{grid-column:1/-1}
dialog[data-czek-cpe] label.ce-f{display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--text-base,#a0a0a0)}
dialog[data-czek-cpe] input[type=text],dialog[data-czek-cpe] select,dialog[data-czek-cpe] textarea{all:unset;box-sizing:border-box;width:100%;padding:7px 10px;border-radius:6px;background:color-mix(in srgb,var(--text-strong,#ededed) 4%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--text-strong,#ededed) 14%,transparent);color:var(--text-strong,#ededed);font:13px/1.45 inherit}
dialog[data-czek-cpe] select{cursor:pointer}
dialog[data-czek-cpe] textarea{min-height:190px;white-space:pre-wrap;font:12px/1.5 ui-monospace,"Cascadia Mono",Consolas,monospace;resize:vertical}
dialog[data-czek-cpe] input:focus-visible,dialog[data-czek-cpe] select:focus-visible,dialog[data-czek-cpe] textarea:focus-visible{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--text-strong,#ededed) 55%,transparent)}
dialog[data-czek-cpe] .ce-colors{display:flex;gap:8px;flex-wrap:wrap;padding:3px 1px}
dialog[data-czek-cpe] .ce-sw{all:unset;width:22px;height:22px;border-radius:6px;background:var(--c);cursor:pointer;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25)}
dialog[data-czek-cpe] .ce-sw[aria-checked=true]{box-shadow:0 0 0 2px var(--surface-raised-base,#161616),0 0 0 4px var(--c)}
dialog[data-czek-cpe] .ce-sw:focus-visible{outline:2px solid var(--text-strong,#ededed);outline-offset:3px}
dialog[data-czek-cpe] .ce-skills{display:grid;grid-template-columns:1fr 1fr;gap:2px 12px;max-height:170px;overflow:auto;padding:6px 8px;border-radius:6px;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--text-strong,#ededed) 10%,transparent)}
dialog[data-czek-cpe] .ce-skill{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:8px;padding:3px 2px;cursor:pointer;min-width:0}
dialog[data-czek-cpe] .ce-skill code{font:12px ui-monospace,"Cascadia Mono",Consolas,monospace;color:var(--text-strong,#ededed);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
dialog[data-czek-cpe] input[type=checkbox]{accent-color:var(--czek-accent-strong,#f2b632);margin:0}
dialog[data-czek-cpe] .ce-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
dialog[data-czek-cpe] .ce-hint{font-size:12px;color:var(--text-base,#a0a0a0)}
dialog[data-czek-cpe] .ce-foot{display:flex;align-items:center;gap:8px;padding:12px 18px 14px;box-shadow:0 -1px 0 color-mix(in srgb,var(--text-strong,#ededed) 8%,transparent)}
dialog[data-czek-cpe] .ce-status{flex:1;min-width:0;font-size:12px;color:var(--text-base,#a0a0a0)}
dialog[data-czek-cpe] .ce-status.ce-err{color:var(--text-strong,#ededed)}
dialog[data-czek-cpe] button.ce-b{all:unset;box-sizing:border-box;height:30px;padding:0 12px;border-radius:6px;font-size:12.5px;font-weight:500;cursor:pointer;color:var(--text-strong,#ededed);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--text-strong,#ededed) 16%,transparent);transition:background-color .16s cubic-bezier(.25,1,.5,1)}
dialog[data-czek-cpe] button.ce-b:hover{background:color-mix(in srgb,var(--text-strong,#ededed) 7%,transparent)}
dialog[data-czek-cpe] button.ce-b:focus-visible{outline:2px solid var(--text-strong,#ededed);outline-offset:2px}
dialog[data-czek-cpe] button.ce-primary{background:var(--text-strong,#ededed);color:var(--surface-raised-base,#161616);box-shadow:none}
dialog[data-czek-cpe] button.ce-primary:hover{background:color-mix(in srgb,var(--text-strong,#ededed) 86%,transparent)}
dialog[data-czek-cpe] button.ce-b[disabled]{opacity:.55;cursor:progress}
dialog[data-czek-cpe] button.ce-x{all:unset;width:26px;height:26px;border-radius:6px;display:grid;place-items:center;cursor:pointer;color:var(--text-base,#a0a0a0)}
dialog[data-czek-cpe] button.ce-x:hover{color:var(--text-strong,#ededed);background:color-mix(in srgb,var(--text-strong,#ededed) 7%,transparent)}
@media (max-width:620px){dialog[data-czek-cpe] .ce-body,dialog[data-czek-cpe] .ce-skills{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){dialog[data-czek-cpe] *{transition:none}}`;

async function openRules(status) {
  const data = await ipcRenderer.invoke('presets:rules').catch(() => null);
  if (!data) { status.textContent = T('oc.rulesError'); return; }
  if (!document.querySelector('style[data-czek-cpe]')) {
    const style = el('style'); style.dataset.czekCpe = ''; style.textContent = CPE_CSS; document.head.append(style);
  }
  const dlg = el('dialog');
  dlg.dataset.czekCpe = ''; dlg.dataset.outputRules = '';
  dlg.setAttribute('aria-label', T('oc.rules'));
  const form = el('form');
  const head = el('div', 'ce-head');
  const close = el('button', 'ce-x', '✕');
  close.type = 'button'; close.setAttribute('aria-label', T('oc.cpClose'));
  close.onclick = () => dlg.close();
  head.append(el('div', 'ce-title', T('oc.rules')), close);
  const body = el('div', 'ce-body');
  const pick = el('select');
  pick.setAttribute('aria-label', T('oc.cpPick'));
  pick.add(new Option(T('oc.rulesAll'), '*'));
  for (const p of data.agents) pick.add(new Option(p.name, p.agent));
  const input = el('textarea');
  input.maxLength = 4000; input.rows = 7; input.placeholder = T('oc.rulesExample');
  input.setAttribute('aria-label', T('oc.rules'));
  const changes = {};
  const count = el('span');
  const update = () => { count.textContent = input.value.length + ' / 4000'; };
  input.oninput = () => { changes[pick.value] = input.value; update(); };
  pick.onchange = () => { input.value = changes[pick.value] ?? data.rules[pick.value] ?? ''; update(); };
  pick.onchange();
  const fields = el('div', 'ce-f ce-full');
  fields.style.cssText = 'display:grid;gap:12px;font-size:13px';
  fields.append(pick, input, el('span', null, T('oc.rulesHint')));
  body.append(fields);
  const foot = el('div', 'ce-foot');
  const save = el('button', 'ce-b ce-primary', T('oc.cpSave'));
  save.type = 'submit'; save.style.marginLeft = 'auto';
  foot.append(count, save);
  form.onsubmit = async e => {
    e.preventDefault(); save.disabled = true;
    const ok = await ipcRenderer.invoke('presets:rules', changes).catch(() => null);
    if (ok) dlg.close();
    else { count.textContent = T('oc.rulesError'); save.disabled = false; }
  };
  form.append(head, body, foot); dlg.append(form); document.body.append(dlg);
  dlg.onclose = () => dlg.remove();
  dlg.showModal(); input.focus();
}

async function openPresetEditor() {
  const data = await ipcRenderer.invoke('presets:custom').catch(() => null);
  if (!data) return;
  if (!document.querySelector('style[data-czek-cpe]')) { const st = document.createElement('style'); st.setAttribute('data-czek-cpe', ''); st.textContent = CPE_CSS; document.head.append(st); }
  document.querySelector('dialog[data-czek-cpe]')?.remove();
  const dlg = el('dialog');
  dlg.setAttribute('data-czek-cpe', '');
  dlg.setAttribute('aria-labelledby', 'czek-cpe-title');
  const form = el('form');
  form.method = 'dialog';
  const head = el('div', 'ce-head');
  const title = el('div', 'ce-title', T('oc.cpTitle'));
  title.id = 'czek-cpe-title';
  const x = el('button', 'ce-x', '✕');
  x.type = 'button'; x.title = T('oc.cpClose'); x.setAttribute('aria-label', T('oc.cpClose'));
  x.addEventListener('click', () => dlg.close());
  head.append(title, x);
  const body = el('div', 'ce-body');
  const field = (labelText, input, full) => { const l = el('label', 'ce-f' + (full ? ' ce-full' : '')); l.append(el('span', null, labelText), input); body.append(l); return input; };
  const input = (max) => { const i = el('input'); i.type = 'text'; i.maxLength = max; i.spellcheck = false; return i; };
  const pick = el('select');
  field(T('oc.cpPick'), pick, true);
  const name = field(T('oc.cpName'), input(40));
  const tag = field(T('oc.cpTag'), input(40));
  const desc = field(T('oc.cpDesc'), input(160), true);
  // barva
  const colorWrap = el('div', 'ce-f ce-full');
  colorWrap.append(el('span', null, T('oc.cpColor')));
  const colors = el('div', 'ce-colors');
  colors.setAttribute('role', 'radiogroup');
  colors.setAttribute('aria-label', T('oc.cpColor'));
  let color = data.colors[0];
  const sws = data.colors.map((c) => {
    const b = el('button', 'ce-sw');
    b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', c); b.style.setProperty('--c', c);
    b.addEventListener('click', () => { color = c; paintColors(); });
    colors.append(b); return b;
  });
  const paintColors = () => sws.forEach((b, i) => b.setAttribute('aria-checked', String(data.colors[i] === color)));
  colorWrap.append(colors);
  body.append(colorWrap);
  // skills
  const skWrap = el('div', 'ce-f ce-full');
  skWrap.append(el('span', null, T('oc.cpSkills')));
  const skBox = el('div', 'ce-skills');
  const checks = new Map();
  for (const s of data.skills) {
    const l = el('label', 'ce-skill');
    l.title = s.desc || s.name;
    const c = el('input'); c.type = 'checkbox'; c.value = s.name;
    l.append(c, el('code', null, s.name));
    skBox.append(l); checks.set(s.name, c);
  }
  skWrap.append(skBox);
  body.append(skWrap);
  // plán
  const plan = el('textarea');
  plan.placeholder = T('oc.cpPlanPh'); plan.spellcheck = false; plan.rows = 12;
  field(T('oc.cpPlan'), plan, true);
  const genRow = el('div', 'ce-row ce-full');
  const gen = el('button', 'ce-b', T('oc.cpGen'));
  gen.type = 'button';
  genRow.append(gen, el('span', 'ce-hint', T('oc.cpGenHint')));
  body.append(genRow);
  // patička
  const foot = el('div', 'ce-foot');
  const status = el('div', 'ce-status');
  status.setAttribute('aria-live', 'polite');
  const del = el('button', 'ce-b', T('oc.cpDelete')); del.type = 'button';
  const close = el('button', 'ce-b', T('oc.cpClose')); close.type = 'button';
  const save = el('button', 'ce-b ce-primary', T('oc.cpSave')); save.type = 'submit';
  foot.append(status, del, close, save);
  form.append(head, body, foot);
  dlg.append(form);
  document.body.append(dlg);

  let list = data.presets || [];
  const say = (t, err) => { status.textContent = t || ''; status.classList.toggle('ce-err', !!err); };
  const fillPick = (sel) => {
    pick.replaceChildren();
    const o = el('option', null, T('oc.cpNew')); o.value = ''; pick.append(o);
    for (const p of list) { const op = el('option', null, p.name); op.value = p.id; pick.append(op); }
    pick.value = sel || '';
  };
  const load = (id) => {
    const p = list.find((q) => q.id === id) || null;
    name.value = p?.name || ''; tag.value = p?.tag || ''; desc.value = p?.desc || ''; plan.value = p?.plan || '';
    color = p?.color && data.colors.includes(p.color) ? p.color : data.colors[list.length % data.colors.length];
    for (const [n, c] of checks) c.checked = !!p?.skills?.includes(n);
    del.hidden = !p; paintColors(); say('');
  };
  const value = () => ({ id: pick.value || null, name: name.value, tag: tag.value, desc: desc.value, color, skills: [...checks].filter(([, c]) => c.checked).map(([n]) => n), plan: plan.value });
  pick.addEventListener('change', () => load(pick.value));
  close.addEventListener('click', () => dlg.close());
  gen.addEventListener('click', async () => {
    gen.disabled = true; say(T('oc.cpGenBusy'));
    const r = await ipcRenderer.invoke('presets:generate', value()).catch((e) => ({ ok: false, error: e.message }));
    gen.disabled = false;
    if (r?.ok) { plan.value = r.plan; say(T('oc.cpGenDone', { model: r.model || 'Max' })); } else say(r?.error || '?', true);
  });
  del.addEventListener('click', async () => {
    if (!pick.value) return;
    const r = await ipcRenderer.invoke('presets:delete', pick.value).catch(() => null);
    if (!r?.ok) return;
    list = list.filter((p) => p.id !== pick.value);
    fillPick(''); load(''); say(T('oc.cpDeleted'));
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    save.disabled = true;
    const v = value();
    const r = await ipcRenderer.invoke('presets:save', v).catch((err) => ({ ok: false, error: err.message }));
    save.disabled = false;
    if (!r?.ok) { say(r?.error || '?', true); return; }
    const rec = { ...v, id: r.id };
    list = list.some((p) => p.id === r.id) ? list.map((p) => (p.id === r.id ? rec : p)) : [...list, rec];
    fillPick(r.id); del.hidden = false; say(T('oc.cpSaved'));
  });
  dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 0));
  fillPick('');
  load('');
  dlg.showModal();
  name.focus();
}

// ------------------------------------------------------------ Pravidla učitele (uživatel 26. 11.)
// Přepínač nad levým okrajem promptu: Agentic Starter Kit učitele pro TENTO chat zapnout / vypnout (vypnuto = guard
// pravidla kitu vyřízne z promptu a model je ignoruje i zpětně). Rozepsaný chat (bez id) → stav převezme 1. zpráva.
const TEACHER_CSS = `[data-czek-teacher]{position:fixed;z-index:40;display:none;align-items:center;gap:8px;height:26px;padding:0 10px 0 8px;border:0;border-radius:6px;background:var(--surface-raised-base,#1c1c1c);box-shadow:0 0 0 .5px color-mix(in srgb,var(--text-strong,#ededed) 16%,transparent);color:var(--text-base,#a0a0a0);font:500 12px/1 var(--font-family-sans,system-ui);cursor:pointer;transition:color .16s cubic-bezier(.22,1,.36,1)}
[data-czek-teacher]:hover{color:var(--text-strong,#ededed)}
[data-czek-teacher]:focus-visible{outline:2px solid var(--text-strong,#ededed);outline-offset:2px}
[data-czek-teacher] .ct-track{position:relative;flex:none;width:22px;height:12px;border-radius:6px;background:var(--czek-switch-off,#6a6e74);transition:background-color .16s}
[data-czek-teacher] .ct-knob{position:absolute;top:2px;left:2px;width:8px;height:8px;border-radius:50%;background:#fff;transition:transform .16s cubic-bezier(.22,1,.36,1)}
[data-czek-teacher][aria-checked="true"]{color:var(--text-strong,#ededed)}
[data-czek-teacher][aria-checked="true"] .ct-track{background:var(--czek-accent-strong,#f2b632)}
[data-czek-teacher][aria-checked="true"] .ct-knob{transform:translateX(10px);background:#fff}
[data-czek-teacher].ct-inline{position:static;display:inline-flex;gap:7px;margin-left:auto}
@media (prefers-reduced-motion:reduce){[data-czek-teacher],[data-czek-teacher] *{transition:none}}`;

function initTeacherSwitch() {
  if (PREFS.teacher !== true) return;
  const style = document.createElement('style');
  style.textContent = TEACHER_CSS;
  document.head.append(style);
  const btn = el('button');
  btn.type = 'button';
  btn.setAttribute('role', 'switch');
  btn.setAttribute('data-czek-teacher', '');
  btn.title = PREFS.lang==='cs'?'Vysvětlit rozhodnutí a ověřit řešení podle zadání':'Explain key decisions and verify the solution against the assignment';
  const track = el('span', 'ct-track');
  track.append(el('span', 'ct-knob'));
  const label = el('span', 'ct-label');
  btn.append(track, label);
  document.body.append(btn);
  let sid = null; let draft = null; let on = false; let lastPath = null; let busy = false;
  const sidOf = () => { const m = location.pathname.match(/\/session\/([\w-]{4,80})/); return m ? m[1] : null; };
  const render = () => {
    btn.setAttribute('aria-checked', String(on));
    const t = PREFS.lang==='cs'?'Pravidla učitele':'Teacher rules';
    if (label.textContent !== t) label.textContent = t;
  };
  const refresh = async () => {
    const p = location.pathname;
    if (p === lastPath || busy) return;
    const wasDraft = isNewPath(lastPath || '');
    lastPath = p;
    const id = sidOf();
    busy = true;
    try {
      // rozepsaný chat se právě stal relací → přepnutí z rozepsaného chatu patří jí
      if (id && wasDraft && draft !== null) {
        const r = await ipcRenderer.invoke('teacher:set', { sid: id, on: draft, adopt: true }).catch(() => null);
        draft = null; sid = id;
        if (r) { on = r.on; render(); }
        return;
      }
      sid = id;
      if (!id) draft = null;
      const r = await ipcRenderer.invoke('teacher:get', id).catch(() => null);
      if (r) { on = r.on; render(); }
    } finally { busy = false; }
  };
  btn.addEventListener('click', async () => {
    const r = await ipcRenderer.invoke('teacher:set', { sid, on: !on }).catch(() => null);
    if (!r) return;
    if (!sid) draft = r.on;
    on = r.on;
    render();
  });
  const place = () => {
    refresh();
    // nová relace s výběrem presetu (sedí přímo nad promptem): přepínač do hlavičky výběru, jinak plovoucí nad promptem
    const head = document.querySelector('[data-zdarma-active]');
    if (head && head.getBoundingClientRect().width > 0) {
      if (btn.parentElement !== head) { head.append(btn); btn.classList.add('ct-inline'); btn.style.left = ''; btn.style.top = ''; }
      if (btn.style.display !== 'inline-flex') btn.style.display = 'inline-flex';
      return;
    }
    if (btn.parentElement !== document.body) { document.body.append(btn); btn.classList.remove('ct-inline'); }
    // pole promptu: v otevřené relaci „shell“ docku, v nové relaci (draft) formulář s polem Prompt
    const pb = document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]') || document.querySelector('textarea');
    const r = [document.querySelector('[data-dock-surface="shell"]'), pb?.closest('form'), pb].map((e) => e?.getBoundingClientRect()).find((b) => b && b.width > 0);
    if (!r) { if (btn.style.display !== 'none') btn.style.display = 'none'; return; }
    btn.style.display = 'inline-flex';
    btn.style.left = `${Math.round(r.left)}px`;
    btn.style.top = `${Math.round(Math.max(8, r.top - btn.offsetHeight - 8))}px`;
  };
  render();
  setInterval(place, 400);
  window.addEventListener('resize', place);
}

// ------------------------------------------------------------ Plátno: FigCraft v panelu vedle chatu (uživatel 2. 12.:
// „integrované v appce samotné, ne další okno“). Editor = webové vydání FigCraftu (src/figcraft.js) v iframe; agent ho
// ovládá přes main (src/designMain.js → window.figcraft v rámu). Tlačítko „Plátno“ vpravo nahoře, Ctrl+Shift+G (menu).
const FC_CSS = `[data-czek-fc]{position:fixed;top:0;right:0;bottom:0;z-index:44;display:none;flex-direction:column;width:var(--czek-fc-w,50vw);min-width:360px;max-width:calc(100vw - 360px);background:var(--background-base,#0c0c0c);box-shadow:-1px 0 0 color-mix(in srgb,var(--text-strong,#ededed) 14%,transparent)}
html.czek-fc-open [data-czek-fc]{display:flex}
html.czek-fc-open body{margin-right:var(--czek-fc-w,50vw)!important;width:auto!important}
[data-czek-fc] .fc-bar{display:flex;align-items:center;gap:8px;height:36px;padding:0 8px 0 12px;font:500 12px/1 var(--font-family-sans,system-ui);color:var(--text-base,#a0a0a0)}
[data-czek-fc] .fc-bar b{color:var(--text-strong,#ededed);font-weight:600}
[data-czek-fc] .fc-sp{flex:1}
[data-czek-fc] .fc-x{all:unset;flex-shrink:0;width:28px;height:28px;border-radius:6px;display:grid;place-items:center;cursor:pointer;font-size:18px;line-height:1;color:var(--text-strong,#ededed);background:color-mix(in srgb,var(--text-strong,#ededed) 7%,transparent)}
[data-czek-fc] .fc-x:hover{color:var(--text-strong,#ededed);background:var(--surface-raised-strong,#34363a)}
[data-czek-fc] .fc-x:focus-visible,[data-czek-fc-btn]:focus-visible{outline:2px solid var(--text-strong,#ededed);outline-offset:2px}
[data-czek-fc] iframe{flex:1;width:100%;border:0;background:#2c2c2c}
[data-czek-fc] .fc-msg{flex:1;display:grid;place-items:center;padding:24px;text-align:center;font:13px/1.5 var(--font-family-sans,system-ui);color:var(--text-base,#a0a0a0)}
[data-czek-fc] .fc-grip{position:absolute;left:-3px;top:0;bottom:0;width:6px;cursor:col-resize}
[data-czek-hdr]{display:flex;flex-shrink:0;align-items:center;gap:6px;-webkit-app-region:no-drag;app-region:no-drag}
body>[data-czek-fc-btn]{position:fixed;top:12px;right:56px;z-index:45}
[data-czek-fc-btn]{order:2;flex-shrink:0;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border:0;border-radius:6px;background:var(--surface-raised-base,#1c1c1c);box-shadow:0 0 0 .5px color-mix(in srgb,var(--text-strong,#ededed) 16%,transparent);color:var(--text-base,#a0a0a0);font:500 12px/1 var(--font-family-sans,system-ui);cursor:pointer}
[data-czek-fc-btn]:hover,[data-czek-fc-btn][aria-pressed="true"]{color:var(--text-strong,#ededed)}
[data-czek-fc-btn][aria-pressed="true"]{background:color-mix(in srgb,var(--czek-accent,#f2b632) 22%,var(--surface-raised-base,#1c1c1c));box-shadow:0 0 0 1px color-mix(in srgb,var(--czek-accent,#f2b632) 55%,transparent)}
[data-czek-fc],[data-czek-br]{top:0!important;-webkit-app-region:no-drag}
html[data-czek-tight] header button:has([data-component="keybind"]){visibility:hidden}
@media (width < 720px){
  html:root :is([data-czek-fc],[data-czek-br]){top:var(--czek-tools-top,48px)!important}
  html:root :is([data-czek-fc],[data-czek-br]){width:100%;min-width:0;max-width:none}
  html:root:is(.czek-fc-open,.czek-br-open) body{margin-right:0!important}
  html :is([data-czek-fc] .fc-grip,[data-czek-br] .br-grip){display:none}
}
[data-czek-title-lift]{position:fixed!important;top:var(--czek-title-y)!important;left:var(--czek-title-x)!important;width:var(--czek-title-width)!important;max-width:var(--czek-title-width)!important;transform:none!important;z-index:42;padding:0!important;background:none!important;pointer-events:none;-webkit-app-region:no-drag;app-region:no-drag}
[data-czek-title-lift]>div{height:28px!important;justify-content:flex-start!important}
[data-czek-title-lift]>div>*{pointer-events:auto}
[data-czek-title-lift]>div>:first-child{flex:0 1 auto!important;min-width:0}
/* názvu v liště už konverzace nahoře nedrží místo → první zpráva by se lepila na okraj */
[data-czek-title-host]{padding-top:20px}
/* hlavní plocha má contain:strict → „fixed“ by zůstalo uvnitř ní a ořízlo se; layout a paint proto vynechat */
main[data-czek-title-main]{contain:size style!important}
/* nápověda v poli: OpenCode střídá vykané programátorské příklady („Opravte TODO v kódové základně“) */
[data-czek-ph]{font-size:0!important}
[data-czek-ph]::after{content:attr(data-czek-ph);font-size:14px;line-height:25.2px}`;
// Tlačítka czek-ai patří do hlavičky OpenCode do toku (dřív position:fixed → překryla „Nová relace“ a další prvky).
// Hlavička se překresluje, proto slot hlídá MutationObserver; bez hlavičky zůstane tlačítko plovoucí (záloha).
const hdrBtns = [];
// Kam do hlavičky: nové rozvržení (taby) = řádek titlebar-v2 před poslední skupinu; klasické rozvržení (chaty vlevo)
// = pravá skupina ikon v mřížce hlavičky, na začátek (vlevo od přepínače panelu).
function headerSlotPlace() {
  const v2 = document.querySelector('header[data-slot="titlebar-v2"] > div');
  if (v2) return { row: v2, ref: (kids) => kids[kids.length - 1] || null };
  const classic = document.querySelector('header > div.grid > div:last-child > div');
  if (classic) return { row: classic, ref: (kids) => kids[0] || null };
  return null;
}
// Keep the native session title (including rename/menu handlers) in the unused
// classic titlebar lane. Narrow or populated lanes keep the original layout.
// Proměnná na <html> přepočítá styl celé stránky, proto se zapisuje jen změněná hodnota.
const rootVars = new Map();
const rootVar = (k, v) => { if (rootVars.get(k) !== v) { rootVars.set(k, v); document.documentElement.style.setProperty(k, v); } };
const markOne = (attr, target) => { for (const e of document.querySelectorAll(`[${attr}]`)) if (e !== target) e.removeAttribute(attr); if (target && !target.hasAttribute(attr)) target.setAttribute(attr, ''); };
function syncTitleLane() {
  const root = document.documentElement; markOne('data-czek-review-side', document.getElementById('review-panel')?.previousElementSibling);
  const slot = headerSlotPlace();
  const header = slot?.row.closest('header');
  const h = header?.getBoundingClientRect();
  const title = document.querySelector('[data-session-title]');
  const lane = header?.querySelector(':scope > div.grid > div:nth-child(2)');
  if (h?.height) rootVar('--czek-tools-top', Math.ceil(h.bottom) + 'px');
  // vedle otevřeného panelu je hlavička úzká: hledání by leželo přes „Prohlížeč“ (Ctrl+P platí dál)
  const find = header?.querySelector('button:has([data-component="keybind"])')?.getBoundingClientRect(), tools = header?.querySelector('[data-czek-hdr]')?.getBoundingClientRect();
  root.toggleAttribute('data-czek-tight', !!(find?.width && tools?.width && find.right > tools.left - 8));
  if (!title) return;
  // The classic grid is 1fr / auto / 1fr: the empty center track can be
  // zero pixels wide. Bound the free space by the *controls*, not that track.
  // zavřený panel relací a hledání při otevřeném panelu jsou jen visibility:hidden → místo v liště nezabírají
  const seen = e => getComputedStyle(e).visibility !== 'hidden';
  const rects = n => n ? [...n.querySelectorAll('button,a,input,[role="tab"],[data-czek-hdr]')].filter(seen).map(e=>e.getBoundingClientRect()).filter(r=>r.width && r.height) : [];
  const navEl = document.querySelector('[data-component="sidebar-nav-desktop"]');
  const nav = navEl && seen(navEl) ? navEl.getBoundingClientRect() : null;
  const x = Math.ceil(Math.max(h?.left || 0, nav?.right || 0, ...rects(lane?.previousElementSibling).map(r=>r.right))) + 8;
  const end = Math.min(h?.right || 0, ...[...rects(lane), ...rects(lane?.nextElementSibling)].map(r=>r.left));
  const width = Math.min(540, Math.floor(end - x - 8));
  if (!h || !lane || width < 140 || !title.getBoundingClientRect().height) {
    title.removeAttribute('data-czek-title-lift'); markOne('data-czek-title-host'); markOne('data-czek-title-main'); return;
  }
  if (!title.hasAttribute('data-czek-title-lift')) title.setAttribute('data-czek-title-lift',''); markOne('data-czek-title-host', title.parentElement); markOne('data-czek-title-main', title.closest('main')); // nejdřív styl, pak měřit: bez něj má název vlastní odsazení a vyšel by moc vysoko
  rootVar('--czek-title-y', Math.max(h.top, h.top + (h.height - title.offsetHeight)/2) + 'px');
  rootVar('--czek-title-x', x + 'px');
  rootVar('--czek-title-width', width + 'px');
}
function placeHeaderBtns() {
  const at = headerSlotPlace();
  if (!at) { for (const b of hdrBtns) if (!b.isConnected) document.body.append(b); return; }
  const { row } = at;
  let slot = row.querySelector(':scope > [data-czek-hdr]');
  if (!slot) { slot = document.createElement('div'); slot.setAttribute('data-czek-hdr', ''); }
  const ref = at.ref([...row.children].filter((c) => c !== slot));
  if (slot.parentNode !== row || slot.nextElementSibling !== ref) row.insertBefore(slot, ref);
  for (const b of hdrBtns) if (b.parentNode !== slot) slot.append(b);
}
function headerBtn(btn) {
  hdrBtns.push(btn); placeHeaderBtns();
  if (hdrBtns.length > 1) return;
  requestAnimationFrame(syncTitleLane); addEventListener('resize', syncTitleLane);
  // Opening a dock changes the header width without inserting DOM or resizing the window.
  new MutationObserver(() => requestAnimationFrame(syncTitleLane))
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  // měření rozměrů je drahé: při posouvání chatu a psaní odpovědi se hlavička nemění, takže se přeskočí
  let laneKey = [];
  onDom(() => {
    const head = headerSlotPlace()?.row.closest('header'), title = document.querySelector('[data-session-title]'), nav = document.querySelector('[data-component="sidebar-nav-desktop"]'), side = document.getElementById('review-panel');
    const key = [head, title, title?.textContent, title?.childElementCount, head?.textContent, head?.querySelectorAll('button,a').length, innerWidth, document.documentElement.className, nav?.getAttribute('data-czek-open'), nav?.getAttribute('style'), side, side?.getAttribute('style'), title?.hasAttribute('data-czek-title-lift')];
    if (key.some((x, i) => x !== laneKey[i])) { laneKey = key; syncTitleLane(); laneKey[laneKey.length - 1] = document.querySelector('[data-session-title]')?.hasAttribute('data-czek-title-lift'); }
    const at = headerSlotPlace(); const s = at?.row.querySelector(':scope > [data-czek-hdr]'); if (!s || hdrBtns.some((b) => b.parentNode !== s)) placeHeaderBtns(); }, 200);
}

// Delegate to OpenCode's PTY toggle: no second terminal, synthetic shortcut, or shell IPC.
function initTerminalControl() {
  const selector = 'button[aria-controls="terminal-panel"][aria-expanded]:not([data-czek-terminal])';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = document.documentElement.lang?.startsWith('en') ? 'Terminal' : 'Termin\u00e1l';
  btn.setAttribute('data-czek-terminal','');
  btn.setAttribute('aria-controls','terminal-panel');
  btn.style.cssText = 'order:3;flex:none;height:26px;padding:0 10px;border:1px solid var(--border-weak-base,#555);border-radius:6px;background:var(--surface-raised-base,#222);color:var(--text-strong,#eee);font:500 12px system-ui;cursor:pointer';
  const native = () => document.querySelector(selector);
  const sync = () => {
    const target = native();
    const disabled = !target || target.disabled;
    if (btn.disabled !== disabled) btn.disabled = disabled;
    if (btn.hidden !== !target) btn.hidden = !target;
    const value = target?.getAttribute('aria-expanded') === 'true' ? 'true' : 'false';
    if (btn.getAttribute('aria-expanded') !== value) btn.setAttribute('aria-expanded', value);
  };
  btn.addEventListener('click', () => { const target = native(); if (target && !target.disabled) target.click(); sync(); });
  headerBtn(btn);
  new MutationObserver(onDom(sync, 300)).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-controls', 'aria-expanded', 'disabled'] });
  sync();
}

// Původní program (Claude Code, Codex, Antigravity) dole v okně. Tlačítko je v hlavičce, když chat vede model z předplatného; naváže na
// stejnou konverzaci. Terminál zakládá OpenCode svým tlačítkem, hlavní proces do něj jen dosadí program (programTerminal v main.js).
function initProgram() {
  if (window.__CZEK_WEB__) return;
  const L = (e, c) => (EN ? e : c), IDS = { 'Claude Code': 'claude', Codex: 'codex', Antigravity: 'antigravity' };
  const dirOf = () => { try { const s = (location.pathname.split('/')[1] || '').replace(/-/g, '+').replace(/_/g, '/'); return s ? decodeURIComponent(escape(atob(s + '='.repeat((4 - s.length % 4) % 4)))) : ''; } catch { return ''; } };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), panel = (op, arg) => ipcRenderer.invoke('oc:panel', op, arg).catch((e) => ({ error: e.message }));
  const btn = document.createElement('button'), note = document.createElement('div'); let hide = 0;
  btn.type = 'button'; btn.hidden = true; btn.setAttribute('data-czek-program', ''); note.setAttribute('data-czek-program-note', ''); note.setAttribute('role', 'status'); note.hidden = true;
  // poznámka je u tlačítka: panel Prohlížeč vpravo by ji zakryl
  const say = (text) => { note.textContent = text; note.hidden = !text; if (text && !note.isConnected) document.body.append(note); if (text) note.style.left = Math.max(16, (btn.hidden ? 356 : btn.getBoundingClientRect().right) - 340) + 'px'; clearTimeout(hide); if (text) hide = setTimeout(() => say(''), 9000); };
  const native = () => document.querySelector('button[aria-controls="terminal-panel"][aria-expanded]:not([data-czek-terminal])');
  // na stránce nového chatu tlačítko terminálu není, panel ano → stejná zkratka, jakou má OpenCode
  const term = () => document.getElementById('terminal-panel'), shut = () => term()?.getAttribute('aria-hidden') === 'true';
  const flip = () => { const b = native(); if (b && !b.disabled) b.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: '`', code: 'Backquote', ctrlKey: true, bubbles: true, cancelable: true })); };
  const add = () => { const list = document.querySelector('#terminal-panel [role="tablist"]'), all = [...document.querySelectorAll('#terminal-panel button[aria-label]')]; return all.find((b) => /^(?:Nový terminál|New terminal)$/i.test(b.getAttribute('aria-label'))) || [...(list?.querySelectorAll('button[aria-label]') || [])].filter((b) => !b.closest('[role="tab"]')).pop(); };
  let busy = false;
  async function open(id) {
    if (busy) return; busy = true;
    try {
      if (!term()) return say(L('Open a project first, the program needs its folder.', 'Nejdřív otevři projekt, program potřebuje jeho složku.'));
      const r = await panel('agentTerminal', { id, sid: sidNow(), dir: dirOf() }); if (r?.error) return say(r.error);
      const waits = async () => (await panel('agentTerminalWaits'))?.waits;
      if (shut()) flip();
      for (let i = 0; i < 6 && await waits(); i++) await wait(250); // prázdný panel si terminál založí sám
      if (await waits()) add()?.click();
      for (let i = 0; i < 20 && await waits(); i++) await wait(250);
      if (await waits()) return say(L('The terminal did not open. Try again.', 'Terminál se neotevřel. Zkus to znovu.'));
      // Claude Code má v nové složce předvybrané „No, exit“ → Enter by ho zavřel
      const seenKey = 'czek-program-trust:' + dirOf(), first = id === 'claude' && !localStorage.getItem(seenKey); if (first) try { localStorage.setItem(seenKey, '1'); } catch {}
      const trust = first ? L(' If it asks whether you trust this folder, choose “Yes, I trust this folder”.', ' Když se zeptá na důvěru ke složce, vyber „Yes, I trust this folder“.') : '';
      say(!r.resumed ? trust.trim() : L('It continues this conversation. When you are done, close it and go on here.', 'Pokračuje v téhle konverzaci. Až skončíš, zavři ho a pokračuj tady.') + trust);
    } finally { busy = false; }
  }
  btn.addEventListener('click', () => open(btn.dataset.czekProgram));
  window.addEventListener('czek:program', (e) => open(String(e.detail || '')));
  // Claude v chatu chce udělat artifact: okno se otevře samo, v jiném chatu až po návratu do něj
  const sidNow = () => /\/session\/(ses_\w+)/.exec(location.pathname)?.[1] || '', due = new Map();
  ipcRenderer.on('oc:program', (_e, h) => { due.set(String(h.sid), String(h.id)); sync(); });
  headerBtn(btn);
  const sync = () => {
    const b = document.querySelector('[data-action="prompt-model"]'), agent = /^agent-(claude|codex|antigravity):/.exec(b?.querySelector('[data-czek-face]')?.dataset.k || '')?.[1];
    const name = agent ? Object.keys(IDS).find((k) => IDS[k] === agent) : b?.querySelector('[data-czek-face]') ? '' : / · (Claude Code|Codex|Antigravity)\s*$/.exec(b?.innerText || '')?.[1], id = IDS[name] || '';
    if (btn.dataset.czekProgram !== id) { btn.dataset.czekProgram = id; btn.textContent = name || ''; btn.title = name ? L(`Continue this chat in the original ${name}, at the bottom of the window`, `Pokračovat v tomhle chatu v původním programu ${name} dole v okně`) + (id === 'claude' ? L('. Artifacts on claude.ai work there.', '. Fungují tam i artifacts na claude.ai.') : '') : ''; }
    const sid = sidNow(); if (sid && due.has(sid) && term() && !busy) { const what = due.get(sid); due.delete(sid); open(what); }
    const off = !id || !term(); if (btn.hidden !== off) btn.hidden = off;
  };
  setInterval(sync, 700); sync();
}

// Okno bez horní lišty (src/winFrame.js): systémová tlačítka mají barvu toho, co je pod nimi (hlavička, nastavení, panel).
ipcRenderer.on('oc:frame-on', (_e, o) => {
  const under = () => {
    for (let n = document.elementFromPoint(innerWidth - 12, 12); n; n = n.parentElement) {
      const c = getComputedStyle(n).backgroundColor;
      if (c && c !== 'transparent' && !/(,|\/)\s*0\)$/.test(c)) return c;
    }
    return getComputedStyle(document.body).backgroundColor;
  };
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  let last = '', queued = false;
  const send = () => {
    queued = false;
    const raw = under(); if (!raw || raw === last) return;
    last = raw; cv.clearRect(0, 0, 1, 1); cv.fillStyle = raw; cv.fillRect(0, 0, 1, 1); // oklch() i rgb() → rgb
    const [r, g, b, a] = cv.getImageData(0, 0, 1, 1).data;
    if (a > 200) ipcRenderer.send('oc:frame-color', `rgb(${r}, ${g}, ${b})`);
  };
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(send); } };
  new MutationObserver(soon).observe(document.documentElement, { attributes: true });
  new MutationObserver(soon).observe(document.body, { childList: true, attributes: true });
  setInterval(soon, 1500); soon();
  if (o?.menu && !document.querySelector('[data-czek-menu-btn]')) {
    const b = document.createElement('button');
    b.setAttribute('data-czek-menu-btn', ''); b.textContent = 'Menu';
    b.style.cssText = 'all:unset;box-sizing:border-box;height:26px;padding:0 10px;border-radius:6px;font:500 12px/26px var(--font-family-sans,system-ui);color:var(--text-strong);cursor:pointer';
    b.addEventListener('click', () => ipcRenderer.send('oc:menu')); headerBtn(b);
  }
});

let frameStatus = null;
ipcRenderer.on('oc:frame-status', (_e, text) => {
  if (!frameStatus) {
    if (!text) return;
    frameStatus = document.createElement('span');
    frameStatus.setAttribute('data-czek-status', ''); frameStatus.setAttribute('role', 'status');
    frameStatus.style.cssText = 'font:500 12px/26px var(--font-family-sans,system-ui);color:var(--text-base);white-space:nowrap;padding:0 6px';
    headerBtn(frameStatus);
  }
  frameStatus.textContent = String(text || ''); frameStatus.hidden = !text;
});

function initFigcraftDock() {
  if (window.__CZEK_WEB__) return; // ve VS Code (webový most) agent rám panelu nevidí → jen v okně czek-ai
  const style = document.createElement('style');
  style.textContent = FC_CSS;
  document.head.append(style);
  const W_KEY = 'czek-fc-w';
  let w = 0; try { w = Number(localStorage.getItem(W_KEY)) || 0; } catch {}
  const fitW = (px) => Math.max(360, Math.min(innerWidth - 360, Math.round(px)));
  const layoutW = () => document.documentElement.style.setProperty('--czek-fc-w', fitW(w || innerWidth * 0.55) + 'px');
  const setW = (px) => { w = fitW(px); layoutW(); };
  layoutW();
  const dock = el('div'); dock.setAttribute('data-czek-fc', '');
  const bar = el('div', 'fc-bar');
  const title = el('b', '', T('oc.fcTitle'));
  const close = el('button', 'fc-x', '\u00d7'); close.type = 'button'; close.title = T('oc.fcClose'); close.setAttribute('aria-label', T('oc.fcClose'));
  bar.append(title, el('span', '', 'FigCraft'), el('span', 'fc-sp'), close);
  const body = el('div', 'fc-msg', T('oc.fcLoading'));
  const grip = el('div', 'fc-grip');
  dock.append(grip, bar, body);
  const btn = el('button'); btn.type = 'button'; btn.setAttribute('data-czek-fc-btn', ''); btn.setAttribute('aria-pressed', 'false'); btn.textContent = T('oc.fcTitle'); btn.title = T('oc.fcBtnTitle');
  document.body.append(dock); headerBtn(btn); initTerminalControl(); initProgram();
  const root = document.documentElement;
  const isOpen = () => root.classList.contains('czek-fc-open');
  let frame = null; let url = null; let version = 0; let loadedTimer = null;
  const mount = (u) => {
    if (!u) return;
    url = u;
    if (frame?.getAttribute('src') === u) return;
    if (loadedTimer !== null) { clearInterval(loadedTimer); loadedTimer = null; }
    if (!frame) {
      frame = document.createElement('iframe');
      frame.title = T('oc.fcTitle');
      frame.allow = 'clipboard-read; clipboard-write; fullscreen';
      frame.addEventListener('load', () => {
        if (loadedTimer !== null) clearInterval(loadedTimer);
        let n = 0;
        loadedTimer = setInterval(() => {
          ipcRenderer.invoke('fc:loaded').catch(() => {});
          if (++n > 40) { clearInterval(loadedTimer); loadedTimer = null; }
        }, 1500);
      });
      frame.src = u;
      body.replaceWith(frame);
    } else frame.src = u;
  };
  const open = async (u) => {
    const request = ++version;
    root.classList.add('czek-fc-open');
    btn.setAttribute('aria-pressed', 'true');
    if (u || url) { mount(u || url); return; }
    const resolved = await ipcRenderer.invoke('fc:url').catch(() => null);
    if (version !== request || !isOpen()) return;
    if (resolved) mount(resolved);
    else body.textContent = T('oc.fcDownloading');
  };
  const hide = () => { ++version; root.classList.remove('czek-fc-open'); btn.setAttribute('aria-pressed', 'false'); };
  btn.setAttribute('aria-pressed', 'false');
  btn.addEventListener('click', () => (isOpen() ? hide() : open()));
  close.addEventListener('click', () => { hide(); btn.focus(); });
  ipcRenderer.on('fc:show', (_e, u) => open(u));
  ipcRenderer.on('fc:toggle', (_e, u) => (isOpen() ? hide() : open(u)));
  ipcRenderer.on('fc:url', (_e, u) => {
    if (!u) return;
    ++version;
    if (isOpen()) mount(u); else url = u;
  });
  ipcRenderer.on('fc:error', (_e, msg) => { if (!frame) body.textContent = T('oc.fcError', { err: String(msg || '') }); });
  let dragging = false;
  grip.addEventListener('pointerdown', (e) => {
    if (dragging || e.button !== 0) return;
    const id = e.pointerId;
    try { grip.setPointerCapture(id); } catch { return; }
    e.preventDefault(); dragging = true;
    if (frame) frame.style.pointerEvents = 'none';
    const endEvents = ['pointerup', 'pointercancel', 'lostpointercapture'];
    const mv = (m) => { if (m.pointerId === id) setW(innerWidth - m.clientX); };
    const finish = (m) => {
      if (m.pointerId !== id) return;
      grip.removeEventListener('pointermove', mv);
      for (const type of endEvents) grip.removeEventListener(type, finish);
      dragging = false;
      if (frame) frame.style.pointerEvents = '';
      try { localStorage.setItem(W_KEY, String(w)); } catch {}
    };
    grip.addEventListener('pointermove', mv);
    for (const type of endEvents) grip.addEventListener(type, finish);
  });
  addEventListener('resize', layoutW);
}

// ------------------------------------------------------------ Prohlížeč pro agenta (src/browserMain.js)
// Panel vpravo jako plátno; samotná stránka je nativní WebContentsView, který main.js položí přesně na .br-view
// (obdélník posílá br:rect). Uživatel tu vidí, co agent dělá, může klikat sám a při „předání“ (captcha, přihlášení,
// cookie lišta) agentovi dá vědět tlačítkem Hotovo, pokračuj.
const BR_CSS = `[data-czek-br]{position:fixed;top:0;right:0;bottom:0;z-index:44;display:none;flex-direction:column;width:var(--czek-br-w,48vw);min-width:360px;max-width:calc(100vw - 360px);background:var(--background-base,#0c0c0c);box-shadow:-1px 0 0 color-mix(in srgb,var(--text-strong,#ededed) 12%,transparent)}
html.czek-br-open [data-czek-br]{display:flex}
html.czek-br-open body{margin-right:var(--czek-br-w,48vw)!important;width:auto!important}
[data-czek-br] .br-bar{display:flex;align-items:center;gap:6px;height:36px;padding:0 8px 0 12px;font:500 12px/1 var(--font-family-sans,system-ui);color:var(--text-base,#a0a0a0)}
[data-czek-br] .br-bar b{color:var(--text-strong,#ededed);font-weight:600;margin-right:4px}
[data-czek-br] .br-url{flex:1;min-width:0;height:24px;padding:0 8px;border:0;border-radius:6px;background:var(--surface-raised-base,#1c1c1c);color:var(--text-strong,#ededed);font:12px/24px ui-monospace,SFMono-Regular,Menlo,monospace;outline:none}
[data-czek-br] .br-url:focus-visible{box-shadow:0 0 0 1.5px var(--text-strong,#ededed)}
[data-czek-br] .br-b{all:unset;flex-shrink:0;width:28px;height:28px;border-radius:6px;display:grid;place-items:center;cursor:pointer;color:var(--text-base,#a0a0a0);font-size:15px;line-height:1}
[data-czek-br] .br-b:hover{color:var(--text-strong,#ededed);background:color-mix(in srgb,var(--text-strong,#ededed) 8%,transparent)}
[data-czek-br] .br-x{font-size:18px;color:var(--text-strong,#ededed);background:color-mix(in srgb,var(--text-strong,#ededed) 7%,transparent)}
[data-czek-br] .br-x:hover{color:var(--text-strong,#ededed);background:var(--surface-raised-strong,#34363a)}
[data-czek-br] .br-b:focus-visible,[data-czek-br-btn]:focus-visible,[data-czek-br] .br-done:focus-visible{outline:2px solid var(--text-strong,#ededed);outline-offset:2px}
[data-czek-br] .br-hand{display:none;align-items:center;gap:10px;padding:10px 12px;font:13px/1.45 var(--font-family-sans,system-ui);color:var(--text-strong,#ededed);background:color-mix(in srgb,#f2b632 16%,var(--background-base,#0c0c0c));border-top:1px solid color-mix(in srgb,#f2b632 45%,transparent);border-bottom:1px solid color-mix(in srgb,#f2b632 45%,transparent)}
[data-czek-br].br-handoff .br-hand{display:flex}
[data-czek-br] .br-fr{display:none;align-items:center;gap:10px;padding:8px 12px;font:12.5px/1.45 var(--font-family-sans,system-ui);color:var(--text-base,#a0a0a0);border-bottom:1px solid color-mix(in srgb,var(--text-strong,#ededed) 12%,transparent)}
[data-czek-br].br-framer .br-fr{display:flex}
[data-czek-br] .br-fr span{flex:1;min-width:0}
[data-czek-br] .br-fr b{font-weight:600;color:var(--text-strong,#ededed)}
[data-czek-br] .br-fr button{all:unset;box-sizing:border-box;flex-shrink:0;height:28px;padding:0 12px;border-radius:6px;font-weight:500;cursor:pointer;background:var(--text-strong,#ededed);color:var(--background-base,#0c0c0c)}
[data-czek-br] .br-fr button[disabled]{opacity:.45;cursor:default}
[data-czek-br] .br-fr button[hidden]{display:none}
[data-czek-br] .br-fr button.br-fr-2{background:transparent;color:var(--text-strong,#ededed);box-shadow:inset 0 0 0 1px var(--border-weak-base,#3a3a3a)}
[data-czek-br] .br-fr{flex-wrap:wrap}
[data-czek-br] .br-fr button:focus-visible{outline:2px solid var(--text-strong,#ededed);outline-offset:2px}
[data-czek-br] .br-hand span{flex:1}
[data-czek-br] .br-done{all:unset;flex:none;height:28px;padding:0 12px;border-radius:6px;background:var(--text-strong,#ededed);color:var(--background-base,#0c0c0c);font:600 12px/28px var(--font-family-sans,system-ui);cursor:pointer}
[data-czek-br] :is(.br-tools,.br-ref){display:flex;align-items:center;gap:6px;min-height:36px;padding:4px 10px;border-bottom:1px solid var(--border-weak-base,#3b3b3b);font:12px/1.35 var(--font-family-sans,system-ui);color:var(--text-base,#eee)}
[data-czek-br] .br-tools{justify-content:space-between;flex-wrap:wrap}
[data-czek-br] :is(.br-ref,.br-tools)[hidden]{display:none}
[data-czek-br] .br-ref span{flex:1;overflow-wrap:anywhere;user-select:text}
[data-czek-br] :is(.br-size,.br-ref .br-b,.br-pick){box-sizing:border-box;cursor:pointer;font:inherit;width:auto;color:var(--text-strong,#eee);border:1px solid var(--border-weak-base,#3b3b3b);border-radius:6px;padding:0 8px;height:26px;background:var(--surface-base,#292a2d)}
[data-czek-br] .br-size{min-width:0;max-width:48%}
[data-czek-br] .br-tools .br-pick{margin-left:auto}
[data-czek-br] .br-tools .br-pick[aria-pressed=true]{background:var(--czek-accent-weak);color:var(--text-interactive-base)}
[data-czek-br] .br-tools .br-b:disabled{opacity:.42;cursor:default}
[data-czek-br] .br-view{flex:1;display:grid;place-items:center;padding:24px;text-align:center;font:13px/1.5 var(--font-family-sans,system-ui);color:var(--text-base,#a0a0a0)}
[data-czek-br] .br-grip{position:absolute;left:-3px;top:0;bottom:0;width:6px;cursor:col-resize}
body>[data-czek-br-btn]{position:fixed;top:12px;right:var(--czek-br-btn-r,140px);z-index:45}
[data-czek-br-btn]{order:1;flex-shrink:0;white-space:nowrap;display:inline-flex;align-items:center;height:26px;padding:0 10px;border:0;border-radius:6px;background:var(--surface-raised-base,#1c1c1c);box-shadow:0 0 0 .5px color-mix(in srgb,var(--text-strong,#ededed) 16%,transparent);color:var(--text-base,#a0a0a0);font:500 12px/1 var(--font-family-sans,system-ui);cursor:pointer}
[data-czek-br-btn]:hover,[data-czek-br-btn][aria-pressed="true"]{color:var(--text-strong,#ededed)}
[data-czek-br-btn][aria-pressed="true"]{background:color-mix(in srgb,var(--czek-accent,#f2b632) 22%,var(--surface-raised-base,#1c1c1c));box-shadow:0 0 0 1px color-mix(in srgb,var(--czek-accent,#f2b632) 55%,transparent)}
[data-czek-br] .br-done[hidden]{display:none}
`;
function initBrowserDock() {
  if (window.__CZEK_WEB__) return; // webový most (VS Code): nativní view tam není
  const style = document.createElement('style');
  style.textContent = BR_CSS;
  document.head.append(style);
  const root = document.documentElement;
  const W_KEY = 'czek-br-w';
  let w = 0; try { w = Number(localStorage.getItem(W_KEY)) || 0; } catch {}
  const fitW = (px) => Math.max(360, Math.min(innerWidth - 360, Math.round(px)));
  const layoutW = () => root.style.setProperty('--czek-br-w', fitW(w || innerWidth * 0.48) + 'px');
  const setW = (px) => { w = fitW(px); layoutW(); };
  layoutW();
  const dock = el('div'); dock.setAttribute('data-czek-br', '');
  const bar = el('div', 'br-bar');
  const mk = (txt, title) => { const b = el('button', 'br-b', txt); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); return b; };
  const back = mk('\u2190', T('oc.brBack')); const reload = mk('\u21bb', T('oc.brReload')); const close = mk('\u00d7', T('oc.brClose')); close.classList.add('br-x');
  const url = document.createElement('input'); url.className = 'br-url'; url.spellcheck = false; url.placeholder = 'https://…'; url.setAttribute('aria-label', T('oc.brUrl'));
  bar.append(el('b', '', T('oc.brTitle')), back, reload, url, close);
  const hand = el('div', 'br-hand'); const handText = el('span', '', ''); const done = el('button', 'br-done', T('oc.brDone')); done.type = 'button';
  const paste = el('button', 'br-done', T('oc.frPaste')); paste.type = 'button'; paste.hidden = true;
  hand.append(handText, done, paste);
  const devices = el('div', 'br-tools'), size = el('select', 'br-size');
  size.setAttribute('aria-label', T('oc.brSize'));
  const rotate = mk('↻', T('oc.brRotate'));
  rotate.disabled = true;
  const pick = mk(T('oc.brPick'), T('oc.brPick')); pick.classList.add('br-pick');
  pick.disabled = true;
  const sizes = [['', 'oc.brFit'], ['phone', 'oc.brPhone', 390, 844], ['tablet', 'oc.brTablet', 768, 1024], ['desktop', 'oc.brDesktop', 1440, 900]];
  let rotated = false, token = '', pickRoute = '', selected = null, counter = 0;
  const labels = sizes.map(([id, name]) => { const opt = el('option', '', T(name)); opt.value = id; size.append(opt); return opt; });
  const dimensions = () => {
    rotate.disabled = !size.value;
    for (let i = 1; i < sizes.length; i++) {
      const [, name, w, h] = sizes[i];
      labels[i].textContent = T(name) + ' · ' + (rotated ? h + '×' + w : w + '×' + h);
    }
  };
  dimensions();
  devices.append(size, rotate, pick);
  const reference = el('div', 'br-ref'), refLabel = el('span'), addRef = mk(T('oc.brAdd'), T('oc.brAdd')), clearRef = mk('×', T('oc.brDismiss'));
  reference.append(refLabel, addRef, clearRef); reference.hidden = true;
  const view = el('div', 'br-view', T('oc.brEmpty'));
  const grip = el('div', 'br-grip');
  // Framer (uživatel 9.–10. 12.): na framer.com/marketplace, stránce šablony, náhledu nebo Framer projektu proužek „Framer · …“.
  // Šablona zdarma + přihlášený Framer účet → Remixovat zdarma → projekt → Upravit v czek-ai (oficiální Framer MCP, šablona 1:1).
  // Placená šablona / bez účtu → Postavit podle šablony (agent ji změří akcí browser design, rovnou postaví kód, bez FigCraftu).
  const fr = el('div', 'br-fr'); const frText = el('span');
  const frLogin = el('button', 'br-fr-2'); frLogin.type = 'button';
  const frAlt = el('button', 'br-fr-2'); frAlt.type = 'button';
  const frUse = el('button'); frUse.type = 'button';
  fr.append(frText, frLogin, frAlt, frUse);
  dock.append(grip, bar, devices, fr, hand, reference, view);
  let frCur = null; let frAuth = { on: false, status: 'off' }; let frLast = null;
  const curDir = () => { try { const seg = location.pathname.split('/')[1] || ''; const b = seg.replace(/-/g, '+').replace(/_/g, '/'); return seg ? decodeURIComponent(escape(atob(b + '='.repeat((4 - b.length % 4) % 4)))) : ''; } catch { return ''; } };
  const frRefresh = () => ipcRenderer.invoke('fr:status', curDir()).then((r) => { if (r) { frAuth = r; if (frLast) apply(frLast); } }).catch(() => {});
  ipcRenderer.on('fr:state', (_e, st) => { frAuth = { ...frAuth, on: st?.status !== 'off' && frAuth.on !== false, status: st?.status || 'off' }; if (frLast) apply(frLast);
    // výsledek přihlášení z prohlížeče ukázat v panelu (nahradí „dokonči ho tam“)
    if (st?.status === 'connected') notice(T('oc.frAlready')); else if (st?.error) notice(T('oc.frLoginFail', { err: st.error })); else if (st?.timeout) notice('');
  });
  const framerOf = (s) => {
    let u; try { u = new URL(s.url || ''); } catch { return null; }
    const host = u.hostname.toLowerCase();
    const isFr = /(^|\.)framer\.com$/.test(host);
    const isPage = isFr && /^\/marketplace\/templates\/[^/]+\/?$/.test(u.pathname);
    const isList = isFr && /^\/marketplace(\/|$)/.test(u.pathname) && !isPage;
    const isProject = isFr && /^\/projects\/[^/]+/.test(u.pathname);
    const isPreview = /\.framer\.(website|app|ai|media|photos|wiki)$/.test(host);
    if (!isPage && !isList && !isPreview && !isProject) return null;
    const title = String(s.title || '').replace(/\s*[|–—-]\s*(Free\s+)?(Website\s+)?Template\s+(for|in)\s+Framer.*$/i, '').replace(/\s*[|–—-]\s*Framer.*$/i, '').trim() || u.hostname;
    const info = s.framer || {};
    return { url: u.href, title, kind: isPage ? 'page' : isPreview ? 'preview' : isProject ? 'project' : 'list', remix: info.remix || '', preview: info.preview || (isPreview ? u.href : ''), price: info.price || '' };
  };
  const insertPrompt = (text) => {
    const pb = document.querySelector('[data-component="prompt-input"]') || document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]');
    if (!pb) return false;
    pb.focus();
    const sel = window.getSelection();
    if (pb.isContentEditable && sel) { sel.selectAllChildren(pb); sel.collapseToEnd(); }
    const pre = (pb.isContentEditable ? pb.innerText : pb.value || '').trim() ? '\n\n' : '';
    if (!document.execCommand('insertText', false, pre + text)) { pb.append(document.createTextNode(pre + text)); pb.dispatchEvent(new InputEvent('input', { bubbles: true })); }
    return true;
  };
  const toAgent = (text, isCurrent = () => true) => { window.dispatchEvent(new CustomEvent('czek:preset', { detail: { agent: 'web-design' } })); setTimeout(() => { if (isCurrent()) insertPrompt(text); }, 400); };
  const frBuild = () => { if (frCur) toAgent(T('oc.frBuildBrief', { title: frCur.title, url: frCur.url, preview: frCur.preview ? ` – ${T('oc.frPreviewAt')} ${frCur.preview}` : '' })); };
  const frLoggedIn = () => frAuth.status === 'connected';
  // proužek „otevřel jsem to v tvém prohlížeči“ (stejné místo jako předání, bez tlačítka), sám za minutu zmizí
  let note = ''; let noteTimer = null;
  const strip = () => {
    const reason = frLast?.handoff;
    // přihlášení e-mailem: odkaz z pošty by se otevřel v běžném prohlížeči a panel by zůstal odhlášený
    const mail = !reason && /^https:\/\/(www\.)?framer\.com\/login/i.test(frLast?.url || '');
    const text = reason ? T('oc.brHandoff', { reason }) : note || (mail ? T('oc.frMailLink') : '');
    done.hidden = !reason; paste.hidden = !mail;
    handText.textContent = text; dock.classList.toggle('br-handoff', !!text);
  };
  const notice = (text) => {
    note = text; clearTimeout(noteTimer);
    if (text) noteTimer = setTimeout(() => notice(''), 60000);
    strip();
  };
  const frSignIn = async () => {
    frAuth = { on: true, status: 'auth' }; if (frLast) apply(frLast);
    const r = await ipcRenderer.invoke('fr:login', curDir()).catch((e) => ({ status: 'error', error: e.message }));
    if (r?.status === 'error') { frAuth = { on: false, status: 'error' }; frText.textContent = T('oc.frLoginFail', { err: r.error || '' }); }
    else if (r?.status === 'auth') notice(T('oc.frLoginOut')); // ať je po kliknutí vidět, že se otevřel prohlížeč
    else if (r?.status === 'connected') { frAuth = r; notice(T('oc.frAlready')); }
  };
  frLogin.addEventListener('click', async () => {
    if (frLoggedIn()) { if (confirm(T('oc.frLogoutAsk'))) { await ipcRenderer.invoke('fr:logout', curDir()); frRefresh(); } return; }
    frSignIn();
  });
  paste.addEventListener('click', async () => { if (!await ipcRenderer.invoke('br:paste').catch(() => false)) notice(T('oc.frPasteEmpty')); else notice(''); });
  frAlt.addEventListener('click', frBuild);
  frUse.addEventListener('click', () => {
    if (!frCur) return;
    if (frCur.kind === 'project') return toAgent(T('oc.frEditBrief', { url: frCur.url }));
    // Remix potřebuje přihlášený web Frameru → systémový prohlížeč; adresu projektu pak uživatel vloží nahoru
    if (frCur.kind === 'page' && frCur.remix && frLoggedIn()) { ipcRenderer.invoke('open:external', frCur.remix); notice(T('oc.frRemixOut')); return; }
    if (frCur.kind !== 'list') frBuild();
  });
  window.addEventListener('czek:br-open', (e) => {
    const u = e.detail?.url;
    if (!/^https:\/\//.test(u || '') && !(navigator.userActivation.isActive && /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+\//.test(u || ''))) return;
    ++addressIntent; open(); ipcRenderer.send('br:nav', { type: 'url', url: u });
  });
  ipcRenderer.on('oc:br-open', (_e, u) => { if (!/^https:\/\//.test(u || '')) return; ++addressIntent; open(); ipcRenderer.send('br:nav', { type: 'url', url: u }); }); // z hlavního procesu: artifact na claude.ai
  const btn = el('button'); btn.type = 'button'; btn.setAttribute('data-czek-br-btn', ''); btn.setAttribute('aria-pressed', 'false'); btn.textContent = T('oc.brTitle'); btn.title = T('oc.brBtnTitle');
  document.body.append(dock); headerBtn(btn);
  const fcBtn = () => document.querySelector('[data-czek-fc-btn]');
  const placeBtn = () => { const f = fcBtn(); root.style.setProperty('--czek-br-btn-r', (f && f.offsetWidth ? 56 + f.offsetWidth + 8 : 56) + 'px'); };
  const isOpen = () => root.classList.contains('czek-br-open');
  let dragging = false;
  const report = () => {
    if (!isOpen() || dragging) { ipcRenderer.send('br:rect', { open: false }); return; }
    const r = view.getBoundingClientRect();
    ipcRenderer.send('br:rect', { open: true, x: r.left, y: r.top, w: r.width, h: r.height, device: size.value, rotated });
  };
  const picking = active => {
    pick.setAttribute('aria-pressed', String(active));
    pick.textContent = T(active ? 'oc.brPicking' : 'oc.brPick');
    pick.setAttribute('aria-label', pick.textContent);
  };
  const cancelPick = () => {
    if (token) ipcRenderer.send('br:pick', '');
    token = ''; selected = null; reference.hidden = true; picking(false);
  };
  const fitPreview = () => { cancelPick(); rotated = false; size.value = ''; dimensions(); };
  ipcRenderer.on('br:previewreset', () => { fitPreview(); report(); });
  size.addEventListener('change', () => { cancelPick(); rotated = false; dimensions(); report(); });
  rotate.addEventListener('click', () => { cancelPick(); rotated = !rotated; dimensions(); report(); });
  pick.addEventListener('click', () => {
    if (token) { cancelPick(); return; }
    cancelPick(); token = String(++counter); pickRoute = location.pathname; picking(true);
    ipcRenderer.send('br:pick', token);
  });
  clearRef.addEventListener('click', cancelPick);
  addRef.addEventListener('click', () => {
    if (!selected || pickRoute !== location.pathname) { cancelPick(); return; }
    const { element, viewport } = selected;
    if (insertPrompt(T('oc.brReference', { viewport: viewport.width + '×' + viewport.height, tag: element.selector,
      size: element.width + '×' + element.height, point: element.x + ', ' + element.y }))) cancelPick();
  });
  window.addEventListener('keydown', e => {
    if (token && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelPick(); }
  }, true);
  window.navigation?.addEventListener('currententrychange', () => { if (location.pathname !== pickRoute) cancelPick(); });
  ipcRenderer.on('br:selection', (_e, data) => {
    if (!token || data?.token !== token || !isOpen() || pickRoute !== location.pathname) return;
    token = ''; picking(false);
    if (data.error) { notice(T('oc.brPickError')); return; }
    if (!data.element) return;
    selected = data;
    const { selector, width, height } = data.element;
    refLabel.textContent = selector + ' · ' + width + '×' + height + ' px';
    reference.hidden = false;
  });
  let browserStateVersion = 0;
  let addressIntent = 0;
  let submittingAddress = false;
  const syncAddress = (s = frLast) => {
    url.value = s?.url && s.url !== 'about:blank' ? s.url : '';
  };
  url.addEventListener('blur', () => { if (!submittingAddress) syncAddress(); });
  const open = () => { ++browserStateVersion; root.classList.remove('czek-fc-open'); fcBtn()?.setAttribute('aria-pressed', 'false'); root.classList.add('czek-br-open'); btn.setAttribute('aria-pressed', 'true'); requestAnimationFrame(() => requestAnimationFrame(report)); };
  const hide = () => { fitPreview(); ++browserStateVersion; ++addressIntent; root.classList.remove('czek-br-open'); btn.setAttribute('aria-pressed', 'false'); report(); };
  const apply = (s) => {
    if (!s) return;
    pick.disabled = !!s.loading || !!s.handoff || !/^https?:/.test(s.url || '');
    if (pick.disabled || (frLast?.url && frLast.url !== s.url)) cancelPick();
    if (document.activeElement !== url) syncAddress(s);
    view.textContent = s.url && s.url !== 'about:blank' ? '' : T('oc.brEmpty');
    const wasFr = !!frCur;
    frLast = s;
    frCur = framerOf(s);
    dock.classList.toggle('br-framer', !!frCur);
    if (frCur) {
      if (!wasFr) frRefresh();
      const logged = frLoggedIn();
      const k = frCur.kind;
      const free = k === 'page' && !!frCur.remix;
      const paid = k === 'page' && !frCur.remix && !!frCur.price;
      const note = k === 'list' ? T('oc.frPick') : k === 'project' ? (logged ? T('oc.frProjectNote') : T('oc.frProjectLogin'))
        : free ? (logged ? T('oc.frFreeNote') : T('oc.frFreeLogin')) : paid ? T('oc.frPaidNote', { price: frCur.price }) : T('oc.frOwner');
      frText.replaceChildren(el('b', '', k === 'project' ? T('oc.frProject') : 'Framer Marketplace'), document.createTextNode(' · ' + (k === 'list' || k === 'project' ? '' : frCur.title + ' · ') + note));
      frLogin.textContent = logged ? T('oc.frLogged') : frAuth.status === 'auth' ? T('oc.frLogging') : T('oc.frLogin');
      frLogin.title = logged ? T('oc.frLogoutTitle') : T('oc.frLoginTitle');
      frLogin.hidden = !(k === 'list' || k === 'project' || free || logged);
      frLogin.disabled = false; // zavřel kartu v prohlížeči → další klik ji otevře znovu
      // hlavní tlačítko: projekt → Upravit v czek-ai; šablona zdarma s účtem → Remixovat zdarma; jinak Postavit podle šablony
      if (k === 'project') { frUse.textContent = T('oc.frEdit'); frUse.title = T('oc.frEditTitle'); frUse.disabled = !logged; frUse.hidden = false; }
      else if (free && logged) { frUse.textContent = T('oc.frRemix'); frUse.title = T('oc.frRemixTitle'); frUse.disabled = false; frUse.hidden = false; }
      else { frUse.textContent = T('oc.frBuild'); frUse.title = T('oc.frBuildTitle'); frUse.disabled = k === 'list'; frUse.hidden = k === 'list'; }
      frAlt.textContent = T('oc.frBuild'); frAlt.title = T('oc.frBuildTitle'); frAlt.hidden = !(free && logged);
    }
    strip();
    reload.textContent = s.loading ? '\u00b7\u00b7\u00b7' : '\u21bb';
  };
  btn.setAttribute('aria-pressed', 'false');
  btn.addEventListener('click', () => {
    if (isOpen()) { hide(); return; }
    open();
    const version = browserStateVersion;
    ipcRenderer.invoke('br:state').then((state) => {
      if (isOpen() && version === browserStateVersion) apply(state);
    }).catch(() => {});
  });
  close.addEventListener('click', () => { hide(); btn.focus(); });
  back.addEventListener('click', () => { ++addressIntent; ipcRenderer.send('br:nav', { type: 'back' }); });
  reload.addEventListener('click', () => { ++addressIntent; ipcRenderer.send('br:nav', { type: 'reload' }); });
  url.addEventListener('keydown', async (e) => {
    // Let the input method handle its key, including a final VK_PROCESSKEY.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      syncAddress();
      return;
    }
    if (e.key !== 'Enter') return;
    const draft = url.value;
    let u = draft.trim();
    if (!u || !isOpen()) return;
    const intent = ++addressIntent;
    const route = location.pathname;
    const isCurrent = () => intent === addressIntent && isOpen() && route === location.pathname;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    // Leave the submitted address visible until the browser reports navigation.
    submittingAddress = true;
    try { url.blur(); } finally { submittingAddress = false; }
    // adresa Framer projektu z prohlížeče uživatele: panel přihlášený není → rovnou zadání pro agenta (Framer MCP)
    if (/^https:\/\/(www\.)?framer\.com\/projects\/[^/]+/i.test(u)) {
      const r = await ipcRenderer.invoke('fr:status', curDir()).catch(() => null);
      if (!isCurrent()) return;
      if (r?.status === 'connected') {
        if (document.activeElement !== url && url.value === draft) syncAddress();
        notice(''); toAgent(T('oc.frEditBrief', { url: u }), isCurrent); return;
      }
    }
    ipcRenderer.send('br:nav', { type: 'url', url: u });
  });
  done.addEventListener('click', () => ipcRenderer.send('br:done'));
  ipcRenderer.on('br:show', (_e, s) => { open(); apply(s); });
  ipcRenderer.on('br:state', (_e, s) => { if (s) { ++browserStateVersion; apply(s); } });
  ipcRenderer.on('br:external', () => notice(T('oc.brExternal')));
  // „Pokračovat přes Google“ na Frameru v panelu → rovnou přihlášení účtu v prohlížeči
  ipcRenderer.on('br:framer-login', () => frSignIn());
  // plátno a prohlížeč sdílí pravý okraj: otevření plátna prohlížeč zavře
  new MutationObserver(() => { if (root.classList.contains('czek-fc-open') && isOpen()) hide(); placeBtn(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  grip.addEventListener('pointerdown', (e) => {
    if (dragging || e.button !== 0) return;
    const id = e.pointerId;
    try { grip.setPointerCapture(id); } catch { return; }
    e.preventDefault(); dragging = true; report();
    const endEvents = ['pointerup', 'pointercancel', 'lostpointercapture'];
    const mv = (m) => { if (m.pointerId === id) setW(innerWidth - m.clientX); };
    const finish = (m) => {
      if (m.pointerId !== id) return;
      grip.removeEventListener('pointermove', mv);
      for (const type of endEvents) grip.removeEventListener(type, finish);
      dragging = false;
      try { localStorage.setItem(W_KEY, String(w)); } catch {}
      report();
    };
    grip.addEventListener('pointermove', mv);
    for (const type of endEvents) grip.addEventListener(type, finish);
  });
  addEventListener('resize', () => { layoutW(); report(); });
  // panel se záložkami (src/ocWorkspace.js) mění místo i šířku; při tažení musí nativní stránka pryč, jinak polyká myš
  addEventListener('czek:panel-width', () => requestAnimationFrame(report)); addEventListener('czek:panel-drag', () => { dragging = root.hasAttribute('data-cw-dragging'); report(); });
  new ResizeObserver(() => report()).observe(view);
  setTimeout(placeBtn, 500); setTimeout(placeBtn, 3000);
}

// ------------------------------------------------------------ Vložení textu z VS Code (rozšíření czek-ai, src/webBridge.js)
// „Zeptat se na výběr“, „Opravit chybu“ … ve VS Code → text do pole promptu (jen stránka se stejnou složkou projektu).
function initVscodeInsert() {
  const dirOfPage = () => {
    const seg = location.pathname.split('/').filter(Boolean);
    for (const s of seg) {
      if (s.length < 8 || !/^[A-Za-z0-9_-]+$/.test(s)) continue;
      try { const d = decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))); if (/^([a-zA-Z]:[\\/]|\/)/.test(d)) return d; } catch {}
    }
    return '';
  };
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  let waiting = null; // text čekající na pole promptu (okno se zrovna načítá / přechází do projektu – plátno, 2. 12.)
  const insert = (d) => {
    const here = dirOfPage();
    if (d.dir && here && norm(d.dir) !== norm(here) && norm(d.real) !== norm(here)) return false;
    const box = document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]') || document.querySelector('textarea');
    if (!box) return false;
    box.focus();
    const sel = window.getSelection();
    if (box.isContentEditable && sel) { sel.selectAllChildren(box); sel.collapseToEnd(); }
    const pre = (box.isContentEditable ? box.innerText : box.value).trim() ? '\n\n' : '';
    if (!document.execCommand('insertText', false, pre + d.text)) {
      if (box.isContentEditable) box.append(document.createTextNode(pre + d.text)); else box.value += pre + d.text;
      box.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    return true;
  };
  ipcRenderer.on('vscode:insert', (_e, d) => {
    if (!d || typeof d.text !== 'string') return;
    // Stránka, která se teprve dokresluje, pole zprávy vymění a vložený text zmizí → vložit znovu, dokud uživatel na nic nesáhl
    let touched = false; const touch = (e) => { if (e.isTrusted) touched = true; }, kinds = ['keydown', 'pointerdown'];
    const put = () => {
      if (!insert(d)) return false;
      for (const k of kinds) window.addEventListener(k, touch, true);
      for (const ms of [500, 1200, 2500, 4500]) setTimeout(() => {
        const box = document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]');
        if (!touched && box && !(box.isContentEditable ? box.innerText : box.value || '').trim()) insert(d);
        if (ms === 4500) for (const k of kinds) window.removeEventListener(k, touch, true);
      }, ms);
      return true;
    };
    if (put()) return;
    if (waiting) clearInterval(waiting.timer);
    const until = Date.now() + 60000;
    waiting = { put, timer: setInterval(() => { if (waiting.put() || Date.now() > until) { clearInterval(waiting.timer); waiting = null; } }, 300) };
  });
}

// ------------------------------------------------------------ Prázdné okno (uživatel 27. 11.: „neloaduje ui“)
// Stránka OpenCode bez obsahu: po 12 s stav „OpenCode se načítá…“ s tlačítky, po 45 s jednou sama obnova (main: oc:blank
// → znovu načíst, nebo restart serveru, když neodpovídá). Zmizí, jakmile se obsah objeví.
const BLANK_CSS = `[data-czek-blank]{position:fixed;inset:0;z-index:60;display:grid;place-items:center;pointer-events:none}
[data-czek-blank] .cb-card{pointer-events:auto;box-sizing:border-box;width:min(420px,calc(100vw - 32px));padding:18px 20px;border-radius:10px;background:var(--surface-raised-base,#161616);color:var(--text-base,#a0a0a0);font:13px/1.5 var(--font-family-sans,system-ui);box-shadow:0 0 0 .5px color-mix(in srgb,var(--text-strong,#ededed) 18%,transparent),0 16px 40px rgba(0,0,0,.35)}
[data-czek-blank] .cb-title{margin:0 0 4px;font-size:14px;font-weight:500;color:var(--text-strong,#ededed)}
[data-czek-blank] .cb-hint{margin:0 0 14px}
[data-czek-blank] .cb-row{display:flex;gap:8px;flex-wrap:wrap}
[data-czek-blank] button{all:unset;box-sizing:border-box;height:30px;padding:0 12px;border-radius:6px;font-size:12.5px;font-weight:500;cursor:pointer;color:var(--text-strong,#ededed);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--text-strong,#ededed) 16%,transparent)}
[data-czek-blank] button.cb-primary{background:var(--text-strong,#ededed);color:var(--surface-raised-base,#161616);box-shadow:none}
[data-czek-blank] button:focus-visible{outline:2px solid var(--text-strong,#ededed);outline-offset:2px}
[data-czek-blank] button[disabled]{opacity:.55;cursor:progress}`;
function initBlankWatch() {
  const start = Date.now();
  let card = null; let auto = false; let busy = false;
  // obsah OpenCode bez vlastních prvků czek-ai (tento stav, lišty) – jinak by se stav sám „vyplnil“ a blikal
  // noscript: jeho text („You need to enable JavaScript…“) innerText vrací, i když se nekreslí → prázdná stránka by nebyla prázdná
  const OWN = 'script,style,noscript,[data-czek-blank],[data-czek-upgrade],[data-czek-plan],[data-czek-teacher],[data-czek-br],[data-czek-br-btn],[data-czek-hdr],[data-czek-wait],[data-czek-menu-btn],[data-czek-status],[data-zdarma-active],[data-czek-fc],[data-czek-fc-btn],[data-czek-brainstorm],[data-czek-workspace],[data-czek-ctx-usage],dialog[data-czek-cpe]';
  const empty = () => {
    const b = document.body;
    if (!b) return true;
    const vis = (e) => (typeof e.checkVisibility === 'function' ? e.checkVisibility({ checkVisibilityCSS: true }) : !!e.getClientRects().length);
    const pb = document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"], form [contenteditable="true"]');
    if (pb && vis(pb)) return false;
    // viditelný text mimo vlastní prvky: textové uzly + checkVisibility (innerText u nerozkresleného okna vrací i skrytý text)
    const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.parentElement && !t.parentElement.closest(OWN) && t.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    let n = 0;
    for (let t = tw.nextNode(); t; t = tw.nextNode()) { if (vis(t.parentElement)) { n += t.nodeValue.replace(/\s+/g, '').length; if (n >= 5) return false; } }
    return true;
  };
  const act = async (action, btn) => {
    if (busy) return;
    busy = true; if (btn) btn.disabled = true;
    try { await ipcRenderer.invoke('oc:blank', { action, seconds: since ? (Date.now() - since) / 1000 : 0 }); } catch {}
    setTimeout(() => { busy = false; if (btn) btn.disabled = false; }, 4000);
  };
  const show = (secs) => {
    if (!card) {
      const st = document.createElement('style'); st.textContent = BLANK_CSS; document.head.append(st);
      card = el('div'); card.setAttribute('data-czek-blank', ''); card.setAttribute('role', 'status');
      const box = el('div', 'cb-card');
      const title = el('p', 'cb-title'); const hint = el('p', 'cb-hint', T('oc.blankHint'));
      const row = el('div', 'cb-row');
      const reload = el('button', 'cb-primary', T('oc.blankReload')); reload.type = 'button'; reload.addEventListener('click', () => act('reload', reload));
      const restart = el('button', null, T('oc.blankRestart')); restart.type = 'button'; restart.addEventListener('click', () => act('restart', restart));
      row.append(reload, restart); box.append(title, hint, row); card.append(box);
      document.body.append(card);
    }
    card.querySelector('.cb-title').textContent = T('oc.blankTitle', { s: secs });
  };
  // čas se počítá od chvíle, kdy je stránka v kuse prázdná (zbělat může i později, ne jen při načtení)
  let since = 0;
  const tick = () => {
    if (!empty()) { since = 0; auto = false; card?.remove(); card = null; return; }
    if (!since) since = Date.now();
    const secs = Math.round((Date.now() - since) / 1000);
    if (secs >= 12) show(secs);
    if (secs >= 45 && !auto) { auto = true; act('auto'); }
  };
  setInterval(tick, 1000);
}

// Keep native tool views in their original positions. Only their visibility and an
// adjacent disclosure are owned by Czek AI, so OpenCode can keep streaming into them.
const ACTIVITY_CSS = `
[data-czek-activity-hidden]{display:none!important}
/* rozbalené kroky visí na lince pod svým řádkem, ať je vidět, kde skupina končí */
[data-czek-step]{box-sizing:border-box;margin-inline-start:4px;padding-inline-start:14px;border-inline-start:1px solid var(--border-base,#45484d)}
/* nulová výška i proti odsazení ze src/ocLook.js: 2 px na krok dělaly u 54 kroků díru přes půl okna (2. 1. 2027) */
[data-czek-activity-quiet][data-czek-activity-quiet][data-czek-activity-quiet]{min-height:0!important;height:0!important;padding:0!important}
/* tišší než odpověď: hlavní je text agenta, akce jsou jen poznámka; text drží levý okraj konverzace */
[data-czek-activity]{display:inline-flex;align-items:center;gap:8px;max-width:calc(100% + 14px);margin:2px -7px;padding:3px 7px;border:0;border-radius:6px;background:transparent;color:var(--text-weak,#a0a0a0);font:inherit;text-align:start;cursor:pointer}
[data-czek-activity]:hover{background:var(--surface-base-hover,#2f2f2f);color:var(--text-strong,#eee)}
[data-czek-activity]:focus-visible{outline:2px solid var(--czek-accent,#f2b632);outline-offset:0}
[data-czek-activity] .czek-activity-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-czek-activity][data-live]::before{content:'';flex:none;width:7px;height:7px;border-radius:50%;background:var(--czek-accent,#f2b632)}
[data-czek-activity][data-live] .czek-activity-name{color:var(--text-base,#c6c8ca)}
[data-czek-activity] .czek-activity-detail{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-czek-activity] .czek-activity-detail:empty{display:none}
[data-czek-activity][data-live] .czek-activity-name{flex:none}
[data-czek-activity] .czek-activity-count{flex:none;font-variant-numeric:tabular-nums}
[data-czek-activity] .czek-activity-count:empty{display:none}
[data-czek-activity] .czek-activity-arrow{flex:none;width:6px;height:6px;margin:0 3px 0 1px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);opacity:.7}
[data-czek-activity][aria-expanded=true] .czek-activity-arrow{transform:translateY(-1px) rotate(45deg)}
`;
const TOOL_ROW = '[data-component="tool-part-wrapper"]';
const ASSISTANT_TIMELINE = '[data-slot="session-turn-assistant-content"]';
const TOOL_LABEL = '[data-slot="basic-tool-tool-title"]';
// běžící karta má název dvakrát přes sebe (kvůli třpytu): „ReadRead“ se pak počítalo jako neznámý nástroj
const toolLabel = (head) => { const t = head?.querySelector(TOOL_LABEL); return t?.querySelector('[data-slot="text-shimmer-char-base"]')?.textContent || t?.textContent || ''; };
function activityKind(row) {
  // „czek-ai: …“ není selhání, ale naše upřesnění agentovi (nejdřív návrh, soubor nejdřív přečíst): agent hned pokračuje jinak.
  // Dřív to nový uživatel viděl jako první červené „write – Nepodařilo se“; teď je to krok mezi ostatními, text zůstává po rozbalení.
  const note = row.querySelector('[data-component="tool-error-card-icon"]') && row.querySelector('[data-slot="basic-tool-tool-subtitle"]')?.textContent || '';
  if (/^Czek-ai\b/.test(note.trim())) return 'tools';
  // Questions, requests for permission and failures keep their original, visible controls.
  if (row.querySelector('[data-component="tool-error-card-icon"], [data-component*="permission"], [data-component*="question"], [data-slot^="permission-"], [data-slot^="question-"], [role=alert]')) return null;
  const head = row.querySelector('[data-component="tool-trigger"]');
  const title = toolLabel(head) || head?.querySelector('[data-component="tool-status-title"]')?.textContent || '';
  const label = title.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
  const text = (head?.textContent || '').slice(0, 400);
  const design = /\b(?:design|figcraft|css_(?:inspect|find|conditions))\b/.test(label);
  if (/\b(?:question|permission|otazka|povoleni)\b/.test(label)) return null;
  if (design) return 'ui';
  if (/^(?:write|edit|apply patch|uprava|zapis|upravit|upravuje|napiste|zapisuje|zapise)\b/.test(label) ||
      row.querySelector('[data-component="edit-tool"],[data-component="write-tool"],[data-component="apply-patch-tool"]')) {
    return /\.(?:html?|css|scss|tsx|jsx|vue|svelte|astro)\b/i.test(text) ? 'ui' : 'files';
  }
  const shell = head?.querySelector('[data-component="shell-submessage"]');
  if (shell || /^(?:bash|shell|terminal|powershell|prikaz)\b/.test(label)) {
    return /\b(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|lint|check|build|typecheck)|node\s+--(?:test|check)|cargo\s+(?:check|test|build)|pytest|vitest|playwright test)\b/i.test(shell?.textContent || text) ? 'checks' : 'shell';
  }
  if (/\bresearch\b/i.test(label)) return 'research';
  if (/\bweb_?search\b|web search|search web|hledani na webu/i.test(label)) return 'search';
  if (/\b(?:browser(?:_js)?|open page|webfetch|fetch|stranka)\b/i.test(label)) return 'web';
  if (/^(?:read|cteni)\b/.test(label)) return 'reads';
  return title.trim() ? 'tools' : null;
}

function initActivities() {
  const tx = (en, cs) => PREFS.lang === 'cs' ? cs : en;
  const style = document.createElement('style'); style.textContent = ACTIVITY_CSS; document.head.append(style);
  const labels = {
    ui: tx('Updating UI', 'Upravuji vzhled UI'),
    files: tx('Editing files', 'Upravuji soubory'),
    reads: tx('Reading files', 'Čtu soubory'),
    checks: tx('Running checks', 'Ověřuji výsledek'),
    shell: tx('Running commands', 'Spouštím příkazy'),
    research: tx('Ajax is researching', 'Ajax zjišťuje'),
    search: tx('Searching the web', 'Hledám na webu'),
    web: tx('Working in the browser', 'Pracuji v prohlížeči'),
    tools: tx('Using tools', 'Pracuji s nástroji'),
    mixed: tx('Working', 'Pracuji'),
  };
  const rendered = new Map();
  const expanded = new Set();
  const locales = new Intl.PluralRules(PREFS.lang === 'cs' ? 'cs' : 'en');
  const labelCount = (n) => n + ' ' + tx(n === 1 ? 'action' : 'actions', ({one:'akce',few:'akce',other:'akcí'})[locales.select(n)]);
  // Hotová skupina říká, co se stalo („upraveny 3 soubory, spuštěno 5 příkazů“), ne že se to pořád děje.
  const DONE = {
    ui: [['1 UI edit','# UI edits'],{one:'upraven vzhled',few:'# úpravy vzhledu',other:'# úprav vzhledu'}],
    files: [['1 file edit','# file edits'],{one:'upraven 1 soubor',few:'# úpravy souborů',other:'# úprav souborů'}],
    reads: [['read 1 file','read # files'],{one:'přečten 1 soubor',few:'přečteny # soubory',other:'přečteno # souborů'}],
    checks: [['1 check','# checks'],{one:'1 kontrola',few:'# kontroly',other:'# kontrol'}],
    shell: [['ran 1 command','ran # commands'],{one:'spuštěn 1 příkaz',few:'spuštěny # příkazy',other:'spuštěno # příkazů'}],
    research: [['asked Ajax','asked Ajax # times'],{one:'1 dotaz na Ajaxe',few:'# dotazy na Ajaxe',other:'# dotazů na Ajaxe'}],
    search: [['1 web search','# web searches'],{one:'1 hledání na webu',few:'# hledání na webu',other:'# hledání na webu'}],
    web: [['1 browser step','# browser steps'],{one:'1 krok v prohlížeči',few:'# kroky v prohlížeči',other:'# kroků v prohlížeči'}],
    tools: [['used 1 tool','used # tools'],{one:'použit 1 nástroj',few:'použity # nástroje',other:'použito # nástrojů'}],
  };
  const doneText = (kinds) => {
    const text = Object.keys(DONE).filter(k => kinds.get(k)).map(k => {
      const n = kinds.get(k), [en, cs] = DONE[k];
      return tx(en[n === 1 ? 0 : 1], cs[locales.select(n)] || cs.other).replace('#', n);
    }).join(', ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const setGroup = (group) => {
    const open = expanded.has(group.id);
    group.button.setAttribute('aria-expanded', String(open));
    for (const { row, nativeSlot } of group.items) {
      row.toggleAttribute('data-czek-activity-hidden', !open);
      row.toggleAttribute('data-czek-step', open);
      if (nativeSlot && row !== group.items[0].row) nativeSlot.toggleAttribute('data-czek-activity-quiet', !open);
    }
  };
  const titleFor = (group, kinds) => {
    const live = group.items.filter(({row}) => row.querySelector('[data-run="true"], [data-component="tool-status-title"][data-active=true]')), active = live.length > 0;
    const count = active && group.items.length > 1 ? labelCount(group.items.length) : '';
    const text = active ? labels[kinds.size === 1 ? [...kinds.keys()][0] : 'mixed'] : doneText(kinds);
    group.button.toggleAttribute('data-live', active);
    if (group.label.textContent !== text) group.label.textContent = text;
    if (group.count.textContent !== count) group.count.textContent = count;
    // co přesně právě běží: u dlouhé práce bylo několik minut vidět jen „Working 54 actions“ (2. 1. 2027)
    const head = active && live.at(-1).row.querySelector('[data-component="tool-trigger"]'), shell = head && head.querySelector('[data-component="shell-submessage"],[data-slot="shell-submessage-value"]')?.textContent;
    const detail = !head ? '' : shell ? shell.replace(/\s+/g, ' ').trim().slice(0, 160) : head.querySelector('[data-slot="message-part-title-filename"],[data-slot="basic-tool-tool-subtitle"]')?.textContent?.trim().slice(0, 160) || '';
    if (group.detail.textContent !== detail) group.detail.textContent = detail;
    const kind = active && activityKind(live.at(-1).row); if (kind && group.label.textContent !== labels[kind]) group.label.textContent = labels[kind];
  };
  // OpenCode při změně kroku nahradí první prvek v jeho obalu. Když tam stálo naše tlačítko, zmizelo ono a starý krok zůstal vidět podruhé
  // (2. 1. 2027: skupina se rozpadla na tři). Je-li krok v obalu sám, tlačítko stojí až za ním a nahoru ho posune pořadí ve flexu.
  const place = (button, first) => {
    const p = first.parentElement, alone = [...p.children].every((c) => c === button || c === first) && getComputedStyle(p).display.includes('flex');
    button.style.order = alone ? '-1' : ''; if (alone ? first.nextElementSibling !== button : first.previousElementSibling !== button) alone ? first.after(button) : first.before(button);
  };
  const addGroup = (first) => {
    const button = el('button');
    button.type = 'button'; button.setAttribute('data-czek-activity','');
    const arrow = el('span','czek-activity-arrow'); arrow.setAttribute('aria-hidden','true');
    const label = el('span','czek-activity-name'), detail = el('span','czek-activity-detail'), count = el('span','czek-activity-count');
    button.append(label,detail,count,arrow);
    const group = { button,label,detail,count,items:[],id:null };
    button.addEventListener('click', () => {
      if (expanded.has(group.id)) expanded.delete(group.id);
      else {
        expanded.add(group.id);
        if (expanded.size > 200) expanded.delete(expanded.keys().next().value);
      }
      setGroup(group);
    });
    place(button, first);
    rendered.set(first, group);
    return group;
  };
  const isVisibleBreak = (slot) => !!(
    slot.textContent.trim().length > 0 ||
    slot.querySelector('button,input,textarea,select,img,svg,[role=alert]')
  );
  // OpenCode má v češtině „Prozkoumáno 1 číst“; přepisuje se jen text, uzel zůstává jeho
  const fixCount = () => {
    for (const stem of document.querySelectorAll('[data-slot="tool-count-label-stem"]')) {
      const node = stem.firstChild;
      if (node?.nodeType === 3 && node.data.trim() === 'číst') node.data = node.data.replace('číst', 'čtení');
    }
    for (const name of document.querySelectorAll('[data-session-title] *')) {
      const node = name.childNodes.length === 1 && name.firstChild;
      if (node?.nodeType === 3 && node.data.trim() === 'New session') node.data = 'Nový chat'; // nový chat, než dostane jméno
    }
  };
  const sync = () => {
    if (PREFS.lang === 'cs') fixCount();
    const timelines = new Map();
    for (const row of document.querySelectorAll(ASSISTANT_TIMELINE + ' ' + TOOL_ROW)) {
      if (row.parentElement.closest(TOOL_ROW)) continue;
      const container = row.closest('[data-timeline-row="AssistantPart"]');
      const nativeSlot = container?.querySelectorAll(TOOL_ROW).length === 1 ? container : null;
      let slot = nativeSlot || row;
      const viewport = slot.closest('[data-timeline-virtual-content]');
      while (viewport && nativeSlot && slot.parentElement !== viewport) slot = slot.parentElement;
      const parent = slot.parentElement;
      if (!timelines.has(parent)) timelines.set(parent, new Map());
      timelines.get(parent).set(slot, { row, nativeSlot });
    }
    const seen = new Set();
    const grouped = new Set();
    const quiet = new Set();
    for (const [parent, items] of timelines) {
      let run = [];
      let kinds = new Map(); // druh → počet
      const flush = () => {
        if (!run.length) return;
        const first = run[0].row;
        const group = rendered.get(first) || addGroup(first);
        group.items = run;
        group.id = first.dataset.timelinePartId || first;
        place(group.button, first);
        titleFor(group, kinds);
        setGroup(group);
        seen.add(first);
        for (const { row, nativeSlot } of run) {
          grouped.add(row);
          if (row !== first && nativeSlot) quiet.add(nativeSlot);
        }
        run = [];
        kinds = new Map();
      };
      for (const slot of [...parent.children]) {
        if (slot.hasAttribute('data-czek-activity')) continue;
        const item = items.get(slot);
        if (item) {
          const next = activityKind(item.row);
          if (!next) { flush(); continue; } // errors, permissions, questions stay visible
          run.push(item);
          kinds.set(next, (kinds.get(next) || 0) + 1);
          continue;
        }
        // Only split the single box on visible content (e.g. assistant text, user message), not empty step wrappers.
        if (isVisibleBreak(slot)) flush();
      }
      flush();
    }
    for (const [first, group] of rendered) {
      if (seen.has(first)) continue;
      group.button.remove();
      rendered.delete(first);
    }
    for (const row of document.querySelectorAll('[data-czek-activity-hidden], [data-czek-step]')) {
      if (!grouped.has(row)) { row.removeAttribute('data-czek-activity-hidden'); row.removeAttribute('data-czek-step'); }
    }
    for (const slot of document.querySelectorAll('[data-czek-activity-quiet]')) {
      if (!quiet.has(slot)) slot.removeAttribute('data-czek-activity-quiet');
    }
  };
  let queued = false, at = 0;
  const schedule = () => {
    if (queued) return;
    queued = true;
    const run = () => { queued = false; at = Date.now(); sync(); }, left = at + 120 - Date.now();
    if (left > 0) setTimeout(() => requestAnimationFrame(run), left); else requestAnimationFrame(run); // při psaní odpovědi nejvýš 8× za sekundu
  };
  const relevant = node => node.nodeType === 1 &&
    (node.matches(ASSISTANT_TIMELINE) || node.querySelector(ASSISTANT_TIMELINE));
  new MutationObserver(records => {
    if (queued) return;
    if (records.some(r => {
      const target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      return !!target?.closest(ASSISTANT_TIMELINE) ||
        (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].some(relevant));
    })) schedule();
  }).observe(document.body, {childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-run','data-active','data-timeline-part-id']});
  sync();
}

// každá část zvlášť: chyba jedné (např. v prohlížeči přes most bez Electronu) nesmí vypnout ostatní
window.addEventListener('DOMContentLoaded', () => {
  for (const f of [initTrustCard, initAutoMessages, initActive, initSendWhenReady, initOfficeFiles, initNoModelsWatch, initContextUsage, initUpgradeBar, initBrainstormCard, initResultBar, initAgentNames, initPresetPicker, initTeacherSwitch, initVscodeInsert, initActivities, initBlankWatch, initFigcraftDock, initBrowserDock]) {
    try { f(); } catch (e) { try { console.error('[czek-ai]', f.name, e); window.__czekErr = `${f.name}: ${e && e.message}`; } catch {} }
  }
});
