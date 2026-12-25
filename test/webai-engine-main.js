'use strict';
// Electron část testu test/webai-engine.js: Web AI engine (src/webai/engine.js) proti falešným chat webům
// (test/webai-fake/server.js) v skrytém prohlížeči (dočasná data, partition bez „persist:“, žádné okno).
const { app, BrowserWindow, WebContentsView, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-webai-'));
app.setPath('userData', path.join(tmp, 'ud'));

const { startFake, ANSWER_SSE, ANSWER_LONG, ANSWER_TYPING } = require('./webai-fake/server');
const { ask, checkSecrets, parseStream } = require('../src/webai/engine');
const providers = require('../src/webai/providers');

const results = [];
const ok = (name, cond, info = '') => {
  results.push({ name, ok: !!cond, info: cond ? '' : String(info).slice(0, 800) });
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : '\n' + String(info).slice(0, 800)));
};

const PROMPT_MULTI = 'vícetý řádekprompt\ns druhým \"řádkem\" ✅ a ćťěďůů\n\todsazením? ne, bez tabu';
const PROMPT_STALE = 'Stale prompt bez řádků a bez zvláštních znaků';

app.whenReady().then(async () => {
  const fake = await startFake();
  const host = new BrowserWindow({ show: false, width: 1280, height: 800, skipTaskbar: true, webPreferences: { sandbox: true } });
  const view = new WebContentsView({ webPreferences: { session: session.fromPartition('webai-test'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  host.contentView.addChildView(view);
  const wc = view.webContents;

  const A = (id, url, extra = {}) => ({ id, title: id, url, inputSelectors: ['textarea#prompt'], sendSelectors: ['button#send'], messageSelectors: ['.msg'], stopSelectors: ['#stop'], newChatSelectors: ['#newchat'], streamPattern: /\/api\/chat/, ...extra });
  const opts = { timeoutMs: 12000, pollMs: 120, stableMs: 500 }; // zkráceno (IT 3): zaseknutý dotaz a priori spadne dřív

  try {
    // --- unit: parseStream a checkSecrets (bez prohlížeče)
    ok('unit parseStream: JSON delta po wordech', parseStream('data: {"delta":"Ahoj"}\n\ndata: {"delta":"! ✅"}\n\ndata: [DONE]\n\n') === 'Ahoj! ✅');
    ok('unit parseStream: holé řádky', parseStream('data: první\n\ndata: druhý\n\n') === 'první\ndruhý');
    ok('unit parseStream: OpenAI styl', parseStream('data: {"choices":[{"delta":{"content":"ř"}}]}\n\n') === 'ř');
    // Falešné vzory se skládají z částí – kontrola klíčů (grep) nesmí zachytit doslovný vzor ani v testu.
    ok('unit checkSecrets: vzory', checkSecrets('klíč ' + 'sk-or' + '-v1-' + 'abcdef123456').blocked && checkSecrets('gh' + 'p_abcdef123456').blocked && !checkSecrets('obyčejný prompt').blocked);
    ok('unit checkSecrets: seznam hodnot', checkSecrets('obsahuje TAJEMNE-42', ['TAJEMNE-42']).blocked);

    // --- 1) SSE proud po slovech: odpověď znak po znaku, prompt vcelku, nový chat kliknut
    let r = await ask({ adapter: A('fake-sse', fake.origin + '/sse'), prompt: PROMPT_MULTI, wc, opts });
    ok('sse: ok + stream + přesný text', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail, text: r.text.slice(0, 120) }));
    ok('sse: prompt dorazil vcelku (řádky, diakritika, emoji)', fake.stats.prompts['/api/chat-sse'] === PROMPT_MULTI, JSON.stringify(fake.stats.prompts['/api/chat-sse']));
    ok('sse: nový chat kliknut', (await wc.executeJavaScript('window.__newChat === 1', false)) === true);
    ok('sse: doba < 10 s', r.ms < 10000, r.ms + ' ms');
    // Režie času (fáze 6, cíle soudce): předání promptu → vložení do pole ≤ 2 s; konec proudu → výsledek ≤ 1 s.
    ok('režie: předání → vložení promptu ≤ 2 s', r.timing && r.timing.insertedMs != null && r.timing.insertedMs <= 2000, JSON.stringify(r.timing || null));
    ok('režie: konec proudu → výsledek ≤ 1 s', r.timing && r.timing.streamLagMs != null && r.timing.streamLagMs <= 1000, JSON.stringify({ timing: r.timing || null, ms: r.ms }));

    // --- 2) markdown/kódy/diakritika/emoji přes SSE
    r = await ask({ adapter: A('fake-markdown', fake.origin + '/markdown'), prompt: 'co je na obrázku', wc, opts });
    ok('markdown: kód, odrážky, emoji, diakritika přesně', r.ok && r.text === ANSWER_SSE && r.mode === 'stream', JSON.stringify({ status: r.status, detail: r.detail }));

    // --- 3) dlouhá odpověď (20k+ znaků)
    r = await ask({ adapter: A('fake-long', fake.origin + '/long'), prompt: 'rekapituluj', wc, opts });
    ok('long: ' + ANSWER_LONG.length + ' znaků přesně', r.ok && r.text === ANSWER_LONG && r.text.length === ANSWER_LONG.length, 'délka ' + (r.text || '').length + ', status ' + r.status);

    // --- 4) animované psaní bez proudu → DOM záloha (stop zmizel + stabilní text)
    r = await ask({ adapter: A('fake-typing', fake.origin + '/typing', { streamPattern: null }), prompt: 'zkus odpověď bez proudu', wc, opts });
    ok('typing: DOM záloha, přesný text', r.ok && r.status === 'ok' && r.mode === 'dom' && r.text === ANSWER_TYPING, JSON.stringify({ status: r.status, mode: r.mode, detail: r.detail, text: (r.text || '').slice(0, 80) }));

    // --- 5) přihlašovací zeď → login-required, žádný dotaz
    r = await ask({ adapter: A('fake-login', fake.origin + '/login'), prompt: 'ahoj', wc, opts });
    ok('login: login-required bez odeslání', r.status === 'login-required' && !r.ok, JSON.stringify({ status: r.status, detail: r.detail }));
    let tl = Date.now(); r = await ask({ adapter: A('fake-login-after', fake.origin + '/login-after'), prompt: 'ahoj', wc, opts });
    ok('login po odeslání: hned login-required, ne čekání do timeoutu', r.status === 'login-required' && Date.now() - tl < 6000, JSON.stringify({ status: r.status, ms: Date.now() - tl }));
    ok('cookies: nepovinné odmítnuté', wc.getTitle() === 'cookies:odmitnuto', wc.getTitle());
    tl = Date.now(); r = await ask({ adapter: A('fake-login-late', fake.origin + '/login-late'), prompt: 'ahoj', wc, opts });
    ok('pozdní přihlašovací stránka: login-required, ne „stránka se změnila“', r.status === 'login-required', JSON.stringify({ status: r.status, ms: Date.now() - tl }));

    // --- 6) CAPTCHA zeď → captcha, neobcházel
    r = await ask({ adapter: A('fake-captcha', fake.origin + '/captcha'), prompt: 'ahoj', wc, opts });
    ok('captcha: captcha bez odeslání', r.status === 'captcha' && !r.ok, JSON.stringify({ status: r.status, detail: r.detail }));

    // --- 7) předběžný limit → limit před odesláním
    r = await ask({ adapter: A('fake-limitpre', fake.origin + '/limit-pre'), prompt: 'ahoj', wc, opts });
    ok('limit-pre: limit před odesláním', r.status === 'limit' && !r.ok, JSON.stringify({ status: r.status, detail: r.detail }));

    // --- 8) 429 při odeslání → limit
    r = await ask({ adapter: A('fake-429', fake.origin + '/limit429'), prompt: 'ahoj', wc, opts });
    ok('limit-429: limit z HTTP 429', r.status === 'limit' && /429/.test(r.detail), JSON.stringify({ status: r.status, detail: r.detail }));

    // --- 9) změněné výběry → samooprava (contenteditable + textové tlačítko), příznak stale
    r = await ask({ adapter: A('fake-stale', fake.origin + '/stale', { inputSelectors: ['textarea'], sendSelectors: ['button#send'], newChatSelectors: [] }), prompt: PROMPT_STALE, wc, opts });
    ok('stale: samooprava výběrů, stale příznak, přesný text', r.ok && r.stale === true && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, stale: r.stale, detail: r.detail, text: (r.text || '').slice(0, 60) }));

    // --- 10) tajemství v promptu → neodešle se (0 requestů na fake server)
    const before = JSON.stringify(fake.stats.posts);
    r = await ask({ adapter: A('fake-secret', fake.origin + '/sse'), prompt: 'tady je klíč ' + 'sk-or' + '-v1-' + 'SECRETsecret123456', wc, opts });
    ok('secret: blocked-secret, 0 requestů ven', r.status === 'blocked-secret' && !r.ok && JSON.stringify(fake.stats.posts) === before, JSON.stringify({ status: r.status, detail: r.detail }));
    r = await ask({ adapter: A('fake-secret2', fake.origin + '/sse'), prompt: 'obsahuje TAJEMNE-HODNOTA-42', wc, opts, secrets: ['TAJEMNE-HODNOTA-42'] });
    ok('secret: hodnota ze seznamu také blokována', r.status === 'blocked-secret', JSON.stringify({ status: r.status, detail: r.detail }));

    // --- 11) DeepSeek adaptér (fáze 3) na falešném DeepSeek webu: registrovaný, primární výběry, proud
    const ds = providers.get('deepseek');
    ok('deepseek: adaptér registrován v registry', !!ds && providers.list().some((p) => p.id === 'deepseek'), JSON.stringify(providers.list()));
    r = await ask({ adapter: { ...ds, id: 'deepseek-fake', url: fake.origin + '/deepseek' }, prompt: PROMPT_MULTI, wc, opts });
    ok('deepseek: ok + stream + přesný text', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail, text: (r.text || '').slice(0, 80) }));
    ok('deepseek: prompt dorazil vcelku (řádky, diakritika, emoji)', fake.stats.prompts['/api/v0/chat/chat'] === PROMPT_MULTI, JSON.stringify(fake.stats.prompts['/api/v0/chat/chat']));
    ok('deepseek: primární výběry (stale=false), nový chat kliknut', r.stale === false && (await wc.executeJavaScript('window.__newChat === 1', false)) === true, JSON.stringify({ stale: r.stale }));
    // přihlášená zeď DeepSeek → login-required, žádný dotaz
    const dsPostsBefore = JSON.stringify(fake.stats.posts);
    r = await ask({ adapter: { ...ds, id: 'deepseek-login', url: fake.origin + '/deepseek-login' }, prompt: 'ahoj', wc, opts });
    ok('deepseek: login-required bez odeslání', r.status === 'login-required' && !r.ok && JSON.stringify(fake.stats.posts) === dsPostsBefore, JSON.stringify({ status: r.status, detail: r.detail }));

    // --- 12) Kimi adaptér (fáze 5) na falešném Kimi webu: registrovaný, contenteditable vstup, proud bez streamPattern (jen mime)
    const km = providers.get('kimi');
    ok('kimi: adaptér registrován v registry', !!km && providers.list().some((p) => p.id === 'kimi'), JSON.stringify(providers.list()));
    r = await ask({ adapter: { ...km, id: 'kimi-fake', url: fake.origin + '/kimi' }, prompt: PROMPT_MULTI, wc, opts });
    ok('kimi: ok + stream + přesný text', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail, text: (r.text || '').slice(0, 80) }));
    ok('kimi: prompt dorazil vcelku (řádky, diakritika, emoji)', fake.stats.prompts['/api/kimi/chat'] === PROMPT_MULTI, JSON.stringify(fake.stats.prompts['/api/kimi/chat']));
    ok('kimi: primární výběry (stale=false), nový chat kliknut', r.stale === false && (await wc.executeJavaScript('window.__newChat === 1', false)) === true, JSON.stringify({ stale: r.stale, detail: r.detail }));
    // přihlášená zeď Kimi → login-required, žádný dotaz
    const kmPostsBefore = JSON.stringify(fake.stats.posts);
    r = await ask({ adapter: { ...km, id: 'kimi-login', url: fake.origin + '/kimi-login' }, prompt: 'ahoj', wc, opts });
    ok('kimi: login-required bez odeslání', r.status === 'login-required' && !r.ok && JSON.stringify(fake.stats.posts) === kmPostsBefore, JSON.stringify({ status: r.status, detail: r.detail }));

    // --- 13) ChatGPT adaptér (fáze 5, kolo 10) na falešném ChatGPT webu: registrace, kumulativní parts proud, zeď
    const cg = providers.get('chatgpt');
    ok('chatgpt: adaptér registrován v registry', !!cg && providers.list().some((p) => p.id === 'chatgpt'), JSON.stringify(providers.list()));
    ok('unit parseEvent: kumulativní parts – poslední vyhrává; usage/delta/ping → null',
      cg.parseEvent({ message: { content: { parts: ['Ahoj', 'Ahoj!'] } } }) === 'Ahoj!' && cg.parseEvent({ usage: { total_tokens: 3 } }) === null && cg.parseEvent({ type: 'delta', text: 'x' }) === null && cg.parseEvent(null) === null);
    ok('unit parseStream + parseEvent: proud message.content.parts',
      parseStream('data: {"message":{"content":{"parts":["Á","Áhoj"]}}}\n\ndata: {"usage":{"total_tokens":2}}\n\ndata: [DONE]\n\n', cg.parseEvent) === 'Áhoj');
    r = await ask({ adapter: { ...cg, id: 'chatgpt-fake', url: fake.origin + '/chatgpt' }, prompt: PROMPT_MULTI, wc, opts });
    ok('chatgpt: ok + stream (kumulativní parts) + přesný text', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail, text: (r.text || '').slice(0, 80) }));
    ok('chatgpt: prompt dorazil vcelku (řádky, diakritika, emoji)', fake.stats.prompts['/backend-api/conversation'] === PROMPT_MULTI, JSON.stringify(fake.stats.prompts['/backend-api/conversation']));
    ok('chatgpt: primární výběry (stale=false), nový chat kliknut', r.stale === false && (await wc.executeJavaScript('window.__newChat === 1', false)) === true, JSON.stringify({ stale: r.stale, detail: r.detail }));
    const cgPostsBefore = JSON.stringify(fake.stats.posts);
    r = await ask({ adapter: { ...cg, id: 'chatgpt-login', url: fake.origin + '/chatgpt-login' }, prompt: 'ahoj', wc, opts });
    ok('chatgpt: login-required bez odeslání', r.status === 'login-required' && !r.ok && JSON.stringify(fake.stats.posts) === cgPostsBefore, JSON.stringify({ status: r.status, detail: r.detail }));

    // --- 14) fáze 6: rozbité varianty falešných webů (zpožděný proud, cookies banner, změněný vzhled)
    // Zpožděný proud: 3 s start + 1,2 s přerušení uprostřed (> stableMs) → engine nesmí vrátit částečný
    // DOM text jako hotovou odpověď; musí počkat na konec proudu (síť = pravda).
    r = await ask({ adapter: A('fake-slow', fake.origin + '/slowstream'), prompt: 'pomalu', wc, opts });
    ok('slowstream: přerušený proud doběhne, přesný text', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, mode: r.mode, detail: r.detail, text: (r.text || '').slice(0, 80), len: (r.text || '').length }));
    ok('slowstream: doba zahrnuje zpoždění i přerušení (< 9 s)', r.ms < 9000, r.ms + ' ms');
    // Cookies banner: overlay blokuje odesílání → engine ho zavře (klik na přijetí) a odešle dotaz
    r = await ask({ adapter: A('fake-cookie', fake.origin + '/cookiebanner'), prompt: 's cookies', wc, opts });
    ok('cookiebanner: banner zavřen + přesný text', r.ok && r.status === 'ok' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, mode: r.mode, detail: r.detail, text: (r.text || '').slice(0, 80) }));
    ok('cookiebanner: banner zmizel, prompt dorazil', (await wc.executeJavaScript('window.__cookieAccepted === 1', false)) === true && fake.stats.prompts['/api/chat-cookie'] === 's cookies', JSON.stringify({ posts: fake.stats.posts['/api/chat-cookie'], prompt: fake.stats.prompts['/api/chat-cookie'] }));
    // DeepSeek se změněným vzhledem: primární výběry selžou → jádro se samo opraví + příznak stale
    r = await ask({ adapter: { ...ds, id: 'deepseek-restyle', url: fake.origin + '/deepseek-restyle' }, prompt: PROMPT_STALE, wc, opts });
    ok('restyle: samooprava výběrů (stale=true), přesný text', r.ok && r.stale === true && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, stale: r.stale, detail: r.detail, text: (r.text || '').slice(0, 60) }));
    // Fáze 6: stav „pokračovat v generování" – první proud skončí uprostřed odpovědi (bez [DONE]) a web nabízí
    // pokračování tlačítkem. Engine musí kliknout pokračování (běžná interakce chatu) a poskládat obě půlky;
    // dřív vrátil jen první půlku jako hotovou odpověď.
    r = await ask({ adapter: A('fake-cont', fake.origin + '/continuegen'), prompt: 'pokračuj', wc, opts });
    ok('continuegen: celá odpověď z obou proudů (přesný text)', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, mode: r.mode, detail: r.detail, len: (r.text || '').length, want: ANSWER_SSE.length }));
    ok('continuegen: tlačítko pokračování kliknuto, oba proudy dorazily', (await wc.executeJavaScript('window.__continued === 1', false)) === true && fake.stats.posts['/api/chat-part1'] === 1 && fake.stats.posts['/api/chat-part2'] === 1, JSON.stringify({ cont: await wc.executeJavaScript('window.__continued', false), posts: { p1: fake.stats.posts['/api/chat-part1'], p2: fake.stats.posts['/api/chat-part2'] } }));
    ok('continuegen: doba rozumna (< 8 s)', r.ms < 8000, r.ms + ' ms');
    // --- 15) fáze 6 (kolo 13): vyskakovací okno (modál) blokuje odesílání. Engine dřív vrátil text GUI
    // stránky jako „ok" odpověď s 0 POSTy. Zavření přes tlačítko webu samotného (Zavřít/close/×) je běžná
    // interakce, ne obcházení ochrany (přihlášení/CAPTCHA se nezavírá – ty hlásí guardState).
    r = await ask({ adapter: A('fake-popup', fake.origin + '/popup'), prompt: 's popupem', wc, opts });
    ok('popup: okno zavřeno + přesný text', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, mode: r.mode, detail: r.detail, text: (r.text || '').slice(0, 80) }));
    ok('popup: Zavřít kliknuto, prompt dorazil (1 POST)', (await wc.executeJavaScript('window.__popupClosed === 1', false)) === true && fake.stats.prompts['/api/chat-popup'] === 's popupem' && fake.stats.posts['/api/chat-popup'] === 1, JSON.stringify({ closed: await wc.executeJavaScript('window.__popupClosed', false), posts: fake.stats.posts['/api/chat-popup'] }));
    ok('popup: doba rozumna (< 10 s)', r.ms < 10000, r.ms + ' ms');
    await wc.executeJavaScript('window.__popupClosed = 0;', false);
    // Varianta se zakázaným tlačítkem zavření (prvních 1,2 s – interstitial „Přeskočit za 5 s"): pre-send
    // zavření selže → engine okno zavře až ve smyčce (retry po blokovém odeslání) a DOM záloha nesmí
    // vrátit text GUI jako odpověď (dřív ano – „ok" s textem popupu, 0 POSTů).
    r = await ask({ adapter: A('fake-popupdelay', fake.origin + '/popupdelay'), prompt: 'se zmeškaným zavřením', wc, opts });
    ok('popupdelay: okno zavřeno až po odeslání + přesný text', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, mode: r.mode, detail: r.detail, text: (r.text || '').slice(0, 80) }));
    ok('popupdelay: Zavřít kliknuto, prompt dorazil (1 POST)', (await wc.executeJavaScript('window.__popupClosed === 1', false)) === true && fake.stats.prompts['/api/chat-popupdelay'] === 'se zmeškaným zavřením' && fake.stats.posts['/api/chat-popupdelay'] === 1, JSON.stringify({ closed: await wc.executeJavaScript('window.__popupClosed', false), posts: fake.stats.posts['/api/chat-popupdelay'] }));
    ok('popupdelay: doba včetně retry rozumna (< 8 s)', r.ms < 8000, r.ms + ' ms');

    // --- 16) fáze 6 (kolo 14): double-send při pomalém odpovědním proudu. Web přijme odeslání (user bublina
    // v DOM okamžitě), ale POST issueje až za 3 s (pomalý proxy – CDP dlouho nevidí žádný POST) a o 800 ms se
    // zobrazí popup. Retry z kola 13 vyhodnotil „0 POSTů = neodesláno" → zavřel okno a odešle znovu → server
    // přijal 2× stejný dotaz (2× quota). Oprava: DOM kontrola – zpráva v DOM = odeslání už běží → neodesílat.
    r = await ask({ adapter: A('fake-doublesend', fake.origin + '/doublesend'), prompt: 'pomalý proud', wc, opts });
    ok('doublesend: přesný text + odesláno jen 1× (žádný double-send)', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE && (await wc.executeJavaScript('window.__sendClicks', false)) === 1, JSON.stringify({ status: r.status, mode: r.mode, detail: r.detail, clicks: await wc.executeJavaScript('window.__sendClicks', false), text: (r.text || '').slice(0, 60) }));
    ok('doublesend: doba rozumna (< 8 s)', r.ms < 8000, r.ms + ' ms');
    await new Promise((res) => setTimeout(res, 2200)); // počkat na eventualní 2. POST (retry+3 s by dorazil až po odpovědi)
    ok('doublesend: server přijal 1 POST (quota nevyčerpána 2×)', fake.stats.posts['/api/chat-doublesend'] === 1, JSON.stringify({ posts: fake.stats.posts['/api/chat-doublesend'], prompt: fake.stats.prompts['/api/chat-doublesend'] }));

    // --- Fáze 6 (kolo 16): délka promptu. Služba bez limitu: dlouhý prompt (~30k znaků) se vloží a dorazí
    // vcelku (měření režie vložení). Služba s limitem délky přebytečný prompt odmítne (HTTP 413, popř. 400 s
    // hláškou) → engine musí odmítnutí poznat HNEĎ (stav prompt-too-long), ne čekat do timeoutu.
    const PROMPT_BIG = Array.from({ length: 500 }, (_, i) => `příšěr řádek ${i}: diakritika ćťěďůů řšž ✅ DELKA-${i}`).join('\n');
    ok('délka: testovací prompt má ~30k znaků', PROMPT_BIG.length > 25000 && PROMPT_BIG.length < 40000, PROMPT_BIG.length + ' znaků');
    r = await ask({ adapter: A('longprompt', fake.origin + '/longprompt'), prompt: PROMPT_BIG, wc, opts });
    ok('délka: dlouhý prompt dorazil vcelku + odpověď přesná', r.ok && r.status === 'ok' && r.text === ANSWER_SSE && fake.stats.prompts['/api/chat-longprompt'] === PROMPT_BIG, JSON.stringify({ status: r.status, detail: r.detail, dorazilo: (fake.stats.prompts['/api/chat-longprompt'] || '').length, poslal: PROMPT_BIG.length }));
    ok('délka: vložení ~30k znaků ≤ 2 s (režie)', r.timing && r.timing.insertedMs != null && r.timing.insertedMs <= 2000, JSON.stringify({ insertedMs: r.timing && r.timing.insertedMs }));
    const bigInsertedMs = r.timing && r.timing.insertedMs; const bigTotalMs = r.ms;
    r = await ask({ adapter: A('promptlimit', fake.origin + '/promptlimit'), prompt: PROMPT_BIG, wc, opts });
    ok('limit délky: HTTP 413 → prompt-too-long hned (ne timeout ' + opts.timeoutMs + ' ms)', r.status === 'prompt-too-long' && r.ms < 8000, JSON.stringify({ status: r.status, ms: r.ms, detail: r.detail }));
    const rej413Ms = r.ms;
    ok('limit délky: 1 POST ven (quota nevyčerpána 2×), důvod česky', fake.stats.posts['/api/promptlimit'] === 1 && /dlouh/.test(r.detail || ''), JSON.stringify({ posts: fake.stats.posts['/api/promptlimit'], detail: r.detail }));
    r = await ask({ adapter: A('promptlimit400', fake.origin + '/promptlimit400'), prompt: PROMPT_BIG, wc, opts });
    ok('limit délky: HTTP 400 s hláškou o délce → prompt-too-long', r.status === 'prompt-too-long' && /400/.test(r.detail || ''), JSON.stringify({ status: r.status, detail: r.detail }));
    const rej400Ms = r.ms;
    r = await ask({ adapter: A('promptlimit', fake.origin + '/promptlimit'), prompt: PROMPT_MULTI, wc, opts });
    ok('limit délky: krátký prompt na téže stránce projde (limituje jen délku)', r.ok && r.status === 'ok' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail }));

    // --- Fáze 6 (kolo 17): délka promptu – ZPRACOVÁNÍ (kolo 16 odmítnutí jen poznalo). Služba s limitem
    // délky (/promptfit odmítá > 8000 znaků, 413) a adaptér s promptLimit: engine zkrácí prompt (head+tail
    // s poznámkou) už PŘED odesláním → služba ho přijme a odpověď dorazí (dřív: 413 → prompt-too-long).
    ok('unit fitPrompt: nad limit zkrátí head+tail s poznámkou, pod limit nechá být', (() => {
      const fp = require('../src/webai/engine').fitPrompt;
      if (typeof fp !== 'function') return false;
      const short = fp('krátký prompt', 1000);
      if (short.truncated || short.text !== 'krátký prompt') return false;
      const big = fp(PROMPT_BIG, 6000);
      return !!big.truncated && big.text.length <= 6000 && big.text.startsWith('příšěr řádek 0') && big.text.endsWith('DELKA-499') && /shortened the prompt/.test(big.text);
    })(), 'fitPrompt chybí nebo výsledek nesedí');
    r = await ask({ adapter: A('promptfit', fake.origin + '/promptfit', { promptLimit: 6000 }), prompt: PROMPT_BIG, wc, opts });
    const sentFit = fake.stats.prompts['/api/chat-promptfit'] || '';
    ok('zkrácení: dlouhý prompt pod limit adaptéra dorazil + odpověď přesná (dřív 413 → prompt-too-long)', r.ok && r.status === 'ok' && r.text === ANSWER_SSE && sentFit.length > 0 && sentFit.length <= 6000, JSON.stringify({ status: r.status, detail: r.detail, dorazilo: sentFit.length }));
    ok('zkrácení: 1 POST ven, head+tail vcelku, info o zkrácení ve výsledku', fake.stats.posts['/api/chat-promptfit'] === 1 && sentFit.startsWith('příšěr řádek 0') && sentFit.endsWith('DELKA-499') && !!r.truncated && r.truncated.from === PROMPT_BIG.length && r.truncated.to <= 6000, JSON.stringify({ posts: fake.stats.posts['/api/chat-promptfit'], truncated: r.truncated || null }));
    r = await ask({ adapter: A('promptfit-short', fake.origin + '/promptfit', { promptLimit: 6000 }), prompt: PROMPT_MULTI, wc, opts });
    ok('zkrácení: krátký prompt se NEZKRACUJE (žádné falešné zkrácení)', r.ok && r.text === ANSWER_SSE && !r.truncated && fake.stats.prompts['/api/chat-promptfit'] === PROMPT_MULTI, JSON.stringify({ status: r.status, truncated: r.truncated || null, dorazilo: (fake.stats.prompts['/api/chat-promptfit'] || '').slice(0, 60) }));
    r = await ask({ adapter: A('promptfit-over', fake.origin + '/promptfit', { promptLimit: 10000 }), prompt: PROMPT_BIG, wc, opts });
    ok('zkrácení: limit adaptéra větší než limit služby → detekce odmítnutí zůstává (prompt-too-long)', r.status === 'prompt-too-long', JSON.stringify({ status: r.status, detail: r.detail }));

    // --- Fáze 6 (kolo 18): interstitialní zeď – chat v DOM neexistuje, dokud se neprojde zdí.
    // Dřív: findInput nenašel pole → okamžitý stale-selectors, i když služba za sekundu pustila do chatu.
    r = await ask({ adapter: A('fake-gate', fake.origin + '/gate'), prompt: 'prompt za zdí', wc, opts });
    ok('gate: zeď projdena + odpověď celá (stream)', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail, text: String(r.text).slice(0, 80) }));
    ok('gate: průchod zdí kliknut, prompt dorazil vcelku (1 POST)', (await wc.executeJavaScript('window.__gatePassed === 1', false)) === true && fake.stats.prompts['/api/chat-gate'] === 'prompt za zdí' && fake.stats.posts['/api/chat-gate'] === 1, JSON.stringify({ prompt: fake.stats.prompts['/api/chat-gate'], posts: fake.stats.posts['/api/chat-gate'] }));
    ok('gate: doba < 10 s (čekání na zeď nebrzdí režii)', r.ms < 10000, r.ms + ' ms');
    r = await ask({ adapter: A('fake-gatecount', fake.origin + '/gatecount'), prompt: 'prompt se zakázaným tlačítkem', wc, opts });
    ok('gatecount: zakázané „Přeskočit za 3 s" počkalo, zeď projdena + odpověď celá', r.ok && r.status === 'ok' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail }));
    ok('gatecount: prompt dorazil vcelku (1 POST) + doba < 10 s', fake.stats.prompts['/api/chat-gatecount'] === 'prompt se zakázaným tlačítkem' && fake.stats.posts['/api/chat-gatecount'] === 1 && r.ms < 10000, JSON.stringify({ prompt: fake.stats.prompts['/api/chat-gatecount'], posts: fake.stats.posts['/api/chat-gatecount'], ms: r.ms }));

    // --- Fáze 6 (kolo 18): interstitial PO odeslání s dlouhým odpočtem (2,6 s). Dřív: jednorázový retry
    // ve 1,5 s nestačil (zakázané tlačítko) → timeout; pokusy o zavření se musí opakovat, resend jen 1×.
    r = await ask({ adapter: A('fake-popuplate', fake.origin + '/popuplate'), prompt: 'dotaz před zavřeným oknem', wc, opts });
    ok('popuplate: okno zavřeno po povolení tlačítka + odpověď celá (1 POST)', r.ok && r.status === 'ok' && r.text === ANSWER_SSE && fake.stats.posts['/api/chat-popuplate'] === 1, JSON.stringify({ status: r.status, detail: r.detail, posts: fake.stats.posts['/api/chat-popuplate'] }));
    ok('popuplate: doba < 10 s', r.ms < 10000, r.ms + ' ms');

    // --- Fáze 6 (kolo 19): rozbité výběry vstupu – self-heal výběru (TASK: hledání podle role, popisku
    // a textu). Dřív: engine vzal PRVNÍ match v DOM – skrytý read-only past → stale-selectors, zakázaný
    // past → stale-selectors, hledací pole → prompt do špatného pole (0 POSTů, text GUI jako „ok").
    // Teď: nepoužitelní kandidáti se přeskočí, popisek rozhodne, vložení se zkusí i na dalším kandidátovi.
    r = await ask({ adapter: A('fake-wronginput', fake.origin + '/wronginput', { inputSelectors: ['.chat-input-v2'] }), prompt: 'prompt přes skrytý past', wc, opts });
    ok('wronginput: skrytý read-only past přeskočen, odpověď celá (stream)', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail, text: String(r.text).slice(0, 80) }));
    ok('wronginput: prompt dorazil do chatu vcelku (1 POST)', fake.stats.prompts['/api/chat-wronginput'] === 'prompt přes skrytý past' && fake.stats.posts['/api/chat-wronginput'] === 1, JSON.stringify({ prompt: fake.stats.prompts['/api/chat-wronginput'], posts: fake.stats.posts['/api/chat-wronginput'] }));
    r = await ask({ adapter: A('fake-wronginput2', fake.origin + '/wronginput2', { inputSelectors: ['.chat-input-v2'] }), prompt: 'prompt přes zakázaný past', wc, opts });
    ok('wronginput2: zakázané textarea přeskočeno, contenteditable nalezen, odpověď celá', r.ok && r.status === 'ok' && r.text === ANSWER_SSE, JSON.stringify({ status: r.status, detail: r.detail, text: String(r.text).slice(0, 80) }));
    ok('wronginput2: prompt dorazil do editoru vcelku (1 POST)', fake.stats.prompts['/api/chat-wronginput2'] === 'prompt přes zakázaný past' && fake.stats.posts['/api/chat-wronginput2'] === 1, JSON.stringify({ prompt: fake.stats.prompts['/api/chat-wronginput2'], posts: fake.stats.posts['/api/chat-wronginput2'] }));
    r = await ask({ adapter: A('fake-wronginput3', fake.origin + '/wronginput3', { inputSelectors: ['.chat-input-v2'] }), prompt: 'prompt přes hledací past', wc, opts });
    const searchVal = await wc.executeJavaScript('document.getElementById("search").value', false);
    ok('wronginput3: hledací pole neblbne (popisek rozhodl), odpověď celá (stream)', r.ok && r.status === 'ok' && r.mode === 'stream' && r.text === ANSWER_SSE && searchVal === '', JSON.stringify({ status: r.status, detail: r.detail, search: searchVal, text: String(r.text).slice(0, 80) }));
    ok('wronginput3: prompt jen v chatovém poli (1 POST, search prázdné)', fake.stats.prompts['/api/chat-wronginput3'] === 'prompt přes hledací past' && fake.stats.posts['/api/chat-wronginput3'] === 1 && searchVal === '', JSON.stringify({ prompt: fake.stats.prompts['/api/chat-wronginput3'], posts: fake.stats.posts['/api/chat-wronginput3'], search: searchVal }));

    // --- souhrn časů
    console.log('\nČasy (ms): sse/markdown/long/typing/limity/stale viz výše; vložení ~30k promptu: ' + bigInsertedMs + ' ms (celkem ' + bigTotalMs + ' ms); odmítnutí délky: 413 → ' + rej413Ms + ' ms, 400 → ' + rej400Ms + ' ms (před kolo 16: timeout ' + opts.timeoutMs + ' ms); engine stavů: ' + JSON.stringify([...require('../src/webai/engine').states.keys()]));
  } catch (e) {
    ok('test doběhl bez výjimky', false, String((e && e.stack) || e));
  } finally {
    host.close();
    fake.server.close();
  }
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} OK` + (failed ? ` – ${failed} SELHÁNÍ` : ''));
  app.exit(failed ? 1 : 0);
});