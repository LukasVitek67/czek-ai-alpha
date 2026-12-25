// czek-guard: nástroje browser + browser_js – prohlížeč czek-ai pro agenta (src/browserMain.js, src/browserCdp.js).
// Uživatel 9. 12.: agent se zacyklí, protože web nevidí; chce screenshot, cache a reverse engineering JS. Akce jdou
// přes HTTP do czek-ai (CZEK_BROWSER_URL = race proxy /czek/browser). Tady navíc brzda doomloopu: stejné volání se
// stejným výsledkem 3× za sebou → blok, 30 volání od zprávy uživatele → poznámka, 50 → blok, opakovaná blokáda webu → stop.
import { describe } from './look.mjs';

export const SHOT_PROMPT = 'You are the eyes of a developer who cannot see this web page screenshot. Describe precisely what is on it: layout, main sections, visible text, buttons and form fields (with their labels), menus, popups/overlays (cookie banners, modals, captchas, login walls), errors and anything that looks broken. Be concrete, no preamble.';

const ACTIONS = new Set(['open', 'snapshot', 'act', 'shot', 'network', 'console', 'storage', 'eval', 'design', 'cache', 'handoff', 'close', 'reset']);
const LIMITS = { same: 3, note: 30, stop: 50, blockedSame: 2 };
const h = (s) => { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return x; };

/** Brzda smyček pro prohlížeč (testovatelná bez OpenCode). */
export class BrowserBudget {
  constructor(limits = {}) { this.l = { ...LIMITS, ...limits }; this.s = new Map(); }
  st(id) { let x = this.s.get(id); if (!x) { x = { n: 0, hist: [], blocked: new Map(), stopped: false }; this.s.set(id, x); if (this.s.size > 200) this.s.delete(this.s.keys().next().value); } return x; }
  userTurn(id) { const x = this.st(id); x.n = 0; x.hist = []; x.stopped = false; }
  /** před voláním: { block } nebo {} */
  before(id, key) {
    const x = this.st(id);
    if (x.stopped || x.n >= this.l.stop) { x.stopped = true; return { block: `Blocked by czek-guard: ${x.n} browser calls since the user's last message. Stop browsing and write your findings now (cite the files in .czek/web/). The user can tell you to continue.` }; }
    const last = x.hist.slice(-(this.l.same - 1));
    if (last.length === this.l.same - 1 && last.every((c) => c.key === key) && new Set(last.map((c) => c.res)).size === 1) {
      return { block: `Blocked by czek-guard: this exact browser call already ran ${last.length} times in a row with the same result. Repeating it cannot help. Change approach: browser network (what the page requests), browser_js listeners ref=… (what an element does), browser_js search pattern=… (find the logic), browser shot question=… (look at the page), or brainstorm.` };
    }
    return {};
  }
  /** po volání: poznámka, kterou přidat k výsledku (nebo '') */
  after(id, key, text) {
    const x = this.st(id); x.n++;
    x.hist.push({ key, res: h(String(text).replace(/\d+ ?ms\b/g, '')) }); if (x.hist.length > 10) x.hist.shift();
    const notes = [];
    const m = /BLOCKED: ([\w-]+)/.exec(text);
    const host = (/^Opened (\S+)/.exec(text) || [])[1]?.split('/')[0] || '';
    if (m && host) {
      const c = (x.blocked.get(host) || 0) + 1; x.blocked.set(host, c);
      if (c >= this.l.blockedSame) notes.push(`czek-guard: ${host} blocked you ${c}× (${m[1]}). Do not retry it. Either browser handoff (the user passes the check) or report the blocker and continue with public sources.`);
    }
    if (x.n === this.l.note) notes.push(`czek-guard: ${x.n} browser calls since the user's last message. Summarise what you know now; at ${this.l.stop} calls the browser stops until the user replies.`);
    return notes.join('\n');
  }
}

async function callBrowser(url, action, body, timeoutMs) {
  const r = await fetch(`${url}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, deadline: Date.now() + timeoutMs }), signal: AbortSignal.timeout(timeoutMs) })
    .catch((e) => { throw Object.assign(new Error(e.message), { refused: REFUSED.test(`${e.message} ${e.code} ${e.cause?.code}`) }); }); // jen spojení s czek-ai, ne stránka, která neběží
  const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
  if (j.error) throw new Error(j.error);
  return j;
}

/** Další akce v jednom volání: JSON pole, pole objektů, nebo stručně „shot; console error“. Nejvýš 8. */
export function chain(v) {
  let a = v;
  if (typeof a === 'string') { const t = a.trim(); if (!t) return []; try { a = JSON.parse(t); } catch { if (/^[[{]/.test(t)) return { error: 'then is not valid JSON. Use e.g. [{"action":"shot"},{"action":"console","level":"error"}]' }; a = t.split(/[;\n]+/).map((x) => x.trim()).filter(Boolean); } }
  a = (Array.isArray(a) ? a : a && typeof a === 'object' ? [a] : []).map((x) => { if (x && typeof x === 'object') return x; const [action, ...rest] = String(x).split(/\s+/); return { action, ...(rest.length ? { [{ console: 'level', eval: 'js', shot: 'question', open: 'url', snapshot: 'selector', network: 'filter' }[action] || 'text']: rest.join(' ') } : {}) }; });
  return a.slice(0, 8);
}
function keyOf(tool, args) { const { dir, ...a } = args || {}; return tool + ':' + JSON.stringify(a, Object.keys(a).sort()); }

const REFUSED = /ECONNREFUSED|ConnectionRefused|Unable to connect/i;
/** @param {{ browserUrl?: () => string|undefined, visionUrl?: () => string|undefined, budget?: BrowserBudget }} o */
export function browserTools(plug, ctx, o = {}) {
  const z = plug.tool.schema;
  const budget = o.budget || new BrowserBudget();
  const apps = new Map(); // relace → desktopová appka otevřená v prohlížeči
  const run = async (tool, action, args, toolCtx, timeoutMs, out = {}) => {
    const url = (o.browserUrl || (() => process.env.CZEK_BROWSER_URL))();
    if (!url) return 'The czek-ai browser is not available (this OpenCode is not running inside czek-ai). Use webfetch or agent-browser instead.';
    const sid = toolCtx?.sessionID || 'x';
    const dir = toolCtx?.directory || ctx?.directory || process.cwd();
    const key = keyOf(tool, args);
    const pre = budget.before(sid, key);
    if (pre.block) return pre.block;
    let text;
    try {
      // odmítnuté spojení = nic se neprovedlo, za chvíli jde zkusit znovu (czek-ai se zrovna restartuje)
      const r = await callBrowser(url, action, { ...args, dir }, timeoutMs).catch(async (e) => { if (!e.refused) throw e; await new Promise((res) => setTimeout(res, o.retryMs ?? 1500)); return callBrowser(url, action, { ...args, dir }, timeoutMs); });
      out.failed = !!r.failed;
      if (action === 'open') { if (args.app && !r.failed) apps.set(sid, String(args.app)); else if (!r.kept) apps.delete(sid); } else if (action === 'close') apps.delete(sid);
      text = r.text || 'ok';
      if (action === 'shot' && r.png) {
        const q = String(args.question || '').trim();
        const vurl = (o.visionUrl || (() => process.env.CZEK_VISION_URL))();
        if (q && vurl) {
          try { const v = await describe(vurl, r.png, SHOT_PROMPT + `\n\nThe developer asks: ${q}\nAnswer that explicitly at the end.`); text += `\n\nWhat a vision model (${v.model}) sees:\n${v.text}`; }
          catch (e) { text += `\n(vision model failed: ${e.message}; if your model reads images, open the PNG with the read tool)`; }
        } else if (!q) text += '\n(add question="…" to get a description from a vision model, or open the PNG with the read tool if your model reads images)';
      }
    } catch (e) {
      text = e.refused ? `${tool} ${action} failed: czek-ai's browser is not running right now (connection refused). This is not caused by your page or app, and repeating the call will not help. Finish without it: check with bash, or the look tool for a window you start yourself, and tell the user plainly what you could not try.` : `${tool} ${action} failed: ${e.message}`;
      if (/timed out|aborted/i.test(e.message)) text += '\nThe page may be hung or paused in the debugger: browser_js resume, or browser close and open again.';
    }
    // appku po každé změně otevřít znovu je v pořádku; do smyčky se počítá jen otevření, které selhalo
    const note = budget.after(sid, action === 'open' && args.app && !/^browser open failed:/.test(text) ? key + Date.now() : key, text);
    return note ? `${text}\n${note}` : text;
  };

  const browser = plug.tool({
    description: [
      'A real web browser (Chromium) inside czek-ai – the user sees it in a panel next to the chat. Use it whenever you need to SEE or UNDERSTAND a live web page or web app (yours on localhost too): what is rendered after JavaScript runs, which elements are interactive, what the page requests from its API, why something does not work. Do not guess from raw HTML. Load the web-reverse skill for the full method.',
      'It also drives the window of a DESKTOP APP built with Tauri/WebView2 or Electron (open app=…): real clicks, typing and dragging inside the running app, its console and screenshots. Test features of such an app there, not in a browser preview or with synthetic events: window drag regions, native drag and drop and Tauri commands behave differently.',
      'Actions:',
      '- open url (wait: load|idle|selector|js, mobile): load a page → status, anti-bot check, frameworks, API calls, first interactive elements with refs (@e12).',
      '- open app="<project folder or .exe>": start the desktop app with its own temporary data and connect to its window; all other actions then work in it until open url or close. The project folder runs the development version (Tauri: look changes appear by themselves, no release build needed).',
      '- snapshot (selector, page): visible interactive elements with refs, headings, forms; "state: … UNCHANGED" means nothing changed since you last looked.',
      '- act ref=@e12 do=click|dblclick|hover|fill|type|press|select|scroll|drag (text, key, to): real mouse/keyboard input → what changed on the page, new requests, console errors. press without ref: key=Enter|Tab|Escape|ArrowDown…; scroll without ref: text=down|up. drag: to=@e15 drops on that element, or text="120,0" moves by pixels.',
      '- shot (full, ref, question): screenshot PNG into .czek/web/<host>/shots/; with question a vision model describes it.',
      '- network (filter, type: api|script|document|…, body=<#n>): request log; body=#n shows the request body and the JSON shape of the response.',
      '- console (level: error|warning), storage (cookies, localStorage, sessionStorage, IndexedDB), eval js="<expression>" (runs in the page, 5 s limit).',
      '- design: measure how the open page looks – section order, heights, backgrounds, columns, type scale (font, size, weight, line height), palette, radii, content width, image slots – as a brief for building a similar design on the FigCraft canvas (design tool). Full JSON + full-page PNG in .czek/web/<host>/. Measures at 1440 px wide (390 after open mobile:true; width overrides) whatever the panel size. Use it before rebuilding a site or template in your own design.',
      '- cache: save everything for offline analysis to .czek/web/<host>/<time>/ (page.html, page.mhtml, page.png, snapshot.md, network.json, console.json, scripts/, original sources from source maps). Then read/grep those files instead of reloading.',
      '- handoff (reason): when the page shows a captcha/bot check, cookie wall or login, ask the user to do it in the panel; waits until they click Done. Never solve captchas or bypass protections yourself, never type the user\'s passwords.',
      '- close, reset (clear cookies/storage of the browser profile).',
      'Do several things in ONE call with then: a JSON array of further actions run in order (it stops at the first failure). Every separate message costs the user about 30 seconds, so after a change ask for everything at once.',
      'Examples: {"action":"open","url":"http://localhost:3000","then":"[{\\"action\\":\\"console\\",\\"level\\":\\"error\\"},{\\"action\\":\\"shot\\",\\"question\\":\\"Is any text cut off?\\"}]"}; {"action":"act","ref":"@e3","do":"click"}.',
    ].join('\n'),
    args: {
      action: z.enum(['open', 'snapshot', 'act', 'shot', 'network', 'console', 'storage', 'eval', 'design', 'cache', 'handoff', 'close', 'reset']).describe('What to do.'),
      url: z.string().optional().describe('open: the http(s) URL.'),
      app: z.string().optional().describe('open: instead of url, the desktop app: Tauri or Electron project folder ("." = this project) or the full path of its .exe.'),
      wait: z.enum(['load', 'idle', 'selector', 'js']).optional().describe('open: when the page counts as loaded (idle = no network for 0.6 s).'),
      selector: z.string().optional().describe('open wait=selector: CSS selector to wait for; snapshot: only inside this element.'),
      js: z.string().optional().describe('eval: JavaScript expression (await allowed); open wait=js: condition to wait for.'),
      mobile: z.boolean().optional().describe('open: emulate a phone (390x844, touch); design: measure the phone layout at 390.'),
      width: z.number().optional().describe('design: viewport width to measure at (default 1440, or 390 on a mobile page).'),
      page: z.number().optional().describe('snapshot: page of the element list (60 per page).'),
      ref: z.string().optional().describe('act/shot: element ref from open/snapshot, e.g. "@e12".'),
      do: z.enum(['click', 'dblclick', 'hover', 'fill', 'type', 'press', 'select', 'scroll', 'drag']).optional().describe('act: what to do with the element.'),
      text: z.string().optional().describe('act fill/type: text to enter; select: option value or label; scroll: up|down; drag: "dx,dy" in pixels when there is no target element.'),
      to: z.string().optional().describe('act drag: ref of the element to drop on, e.g. "@e15".'),
      key: z.string().optional().describe('act press: key name (Enter, Tab, Escape, ArrowDown…); fill/type: key to press after typing.'),
      full: z.boolean().optional().describe('shot: the whole page instead of the viewport.'),
      question: z.string().optional().describe('shot: what a vision model should look for / answer about the screenshot.'),
      filter: z.string().optional().describe('network: regex/text the URL must contain, e.g. "/api/".'),
      type: z.string().optional().describe('network: request type: api (xhr+fetch+websocket), script, document, image…'),
      body: z.string().optional().describe('network: request number (e.g. "#12") to show its request body and response.'),
      level: z.string().optional().describe('console: only this level (error, warning).'),
      then: z.string().optional().describe('JSON array of further browser actions to run right after this one in the same call, each with the same parameters as here, e.g. [{"action":"act","ref":"@e5","do":"fill","text":"Eva"},{"action":"act","ref":"@e6","do":"click"},{"action":"shot"}].'),
      reason: z.string().optional().describe('handoff: what the user should do in the panel (in the user\'s language).'),
    },
    async execute(args, toolCtx) {
      const one = (x, out) => run('browser', x.action, x, toolCtx, x.action === 'handoff' ? 16 * 60e3 : x.action === 'cache' ? 240e3 : x.action === 'open' && x.app ? 330e3 : /^(open|design)$/.test(x.action) ? 90e3 : 150e3, out);
      const { then, ...first } = args, more = chain(then);
      if (more.error) return `${await one(first)}\n\n${more.error}`;
      if (!more.length) return one(first);
      const out = []; let left = [first, ...more];
      while (left.length) {
        const x = left.shift(), res = {};
        const text = ACTIONS.has(x.action) ? await one(x, res) : `browser ${x.action} failed: unknown action`;
        out.push(`[${out.length + 1}] ${x.action}${x.do ? ' ' + x.do : ''}${x.ref ? ' ' + x.ref : ''}\n${text}`);
        // chyba, brzda nebo ochrana proti robotům → další akce by běžely na jiné stránce, než model čeká
        if ((res.failed || /^browser \S+ failed:|^Blocked by czek-guard|\nBLOCKED: |not available \(this OpenCode/.test(text)) && left.length) { out.push(`[stopped – not run: ${left.map((y) => y.action).join(', ')}]`); break; }
      }
      return out.join('\n\n');
    },
  });

  const browserJs = plug.tool({
    description: [
      'Reverse-engineer the JavaScript of the page open in the czek-ai browser (open it first with the browser tool). Use it to find out HOW a page works: which code runs on a click, how API requests are built (URLs, headers, signing, auth), where state lives.',
      'Actions:',
      '- scripts: list loaded scripts (sN ids) and save their source to .czek/web/<host>/scripts/ (minified ones also as .pretty.js) so you can grep them with your normal tools.',
      '- search pattern="fetch\\(|/api/|token" (regex): matches across all scripts with script:line:col and surrounding code.',
      '- source id=sN (line, lines): read part of a script (minified code is pretty-printed).',
      '- listeners ref=@eN: what an element does – React/Vue handlers and native event listeners on it and its ancestors, with script:line.',
      '- framework: frameworks and global state roots (__NEXT_DATA__, __NUXT__, Redux store…).',
      '- break text="<exact code from search>" (id) | xhr="/api/cart" | event=click | clear=true: pause the page there. Then trigger it with browser act; the act result shows the call stack and local variables.',
      '- paused, step (into: true|"out"), resume, eval js="<expr>" (evaluated in the paused frame: read arguments, headers, keys).',
      'Example: {"action":"search","pattern":"/api/login"} → {"action":"break","xhr":"/api/login"} → browser act on the login button → read the stack and variables → {"action":"resume"}.',
    ].join('\n'),
    args: {
      action: z.enum(['scripts', 'search', 'source', 'listeners', 'framework', 'break', 'paused', 'step', 'resume', 'eval']).describe('What to do.'),
      pattern: z.string().optional().describe('search: regex (or plain text with regex=false).'),
      regex: z.boolean().optional().describe('search: false = pattern is plain text.'),
      id: z.string().optional().describe('source/break: script id from scripts, e.g. "s4".'),
      line: z.number().optional().describe('source: first line to show.'),
      lines: z.number().optional().describe('source: how many lines (max 200).'),
      ref: z.string().optional().describe('listeners: element ref from browser snapshot, e.g. "@e12".'),
      text: z.string().optional().describe('break: exact piece of code to pause at (copy it from search output).'),
      xhr: z.string().optional().describe('break: pause before any XHR/fetch whose URL contains this.'),
      event: z.string().optional().describe('break: pause in the next handler of this DOM event (click, submit, input…).'),
      clear: z.boolean().optional().describe('break: remove all breakpoints.'),
      into: z.union([z.boolean(), z.string()]).optional().describe('step: true = step into, "out" = step out, default step over.'),
      js: z.string().optional().describe('eval: expression; while paused it runs in the paused frame and sees its local variables.'),
    },
    async execute(args, toolCtx) {
      const a = args.action === 'eval' ? 'js_eval' : args.action;
      return run('browser_js', a, args, toolCtx, a === 'scripts' ? 180e3 : 60e3);
    },
  });

  return {
    tools: { browser, browser_js: browserJs }, budget,
    /** Desktopová appka otevřená v prohlížeči v této relaci (cesta, jak ji zadal model), nebo ''. */
    appOpen: (sid) => apps.get(sid) || '',
    /** Běží v prohlížeči .exe z této relace? Před buildem se zavře, jinak by držel soubor zamčený. */
    async releaseApp(sid) { const url = (o.browserUrl || (() => process.env.CZEK_BROWSER_URL))(); if (!url || !/\.exe$/i.test(apps.get(sid) || '')) return false; apps.delete(sid); try { await callBrowser(url, 'app_release', {}, 5000); return true; } catch { return false; } },
  };
}
