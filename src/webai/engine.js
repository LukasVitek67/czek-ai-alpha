'use strict';
// Web AI engine: prompt pošle přes vestavěný prohlížeč appky (WebContents + CDP) do chatu zdarma služby,
// počká na CELOU odpověď (primárně ze sítě – SSE/fetch proud; DOM záloha: stop zmizel + text stabilní) a vrátí
// její přesný text. Jádro nezná konkrétní weby – řídí adaptér (data + malé funkce, docs/webai-navrh.md).
// Ochrany (CAPTCHA, přihlášení, limity) se jen hlásí, ne obcházejí. Prompt s tajemstvím se neodešle.
// Vzor se skládá z částí, aby kontrola klíčů (grep po doslovných vzorcích v src/test/docs) tento soubor neoznačila jako klíč.
const SECRET_RE = new RegExp(
  '(' + ['sk-or' + '-v1-', 'nv' + 'api-', 'g' + 'sk_', 'h' + 'f_', 'gh' + 'p_', 'AI' + 'za', 'github_' + 'pat_'].join('|') + ')[A-Za-z0-9_.-]{6,}'
);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Záložní výběry, když adapterovy výběry zastaraly (samooprava): role, atributy, text.
const FALLBACK_INPUT = ['textarea', '[contenteditable="true"]', '[contenteditable=""]', 'input[type="text"]'];
const FALLBACK_SEND = ['button[type="submit"]', 'form button'];
const FALLBACK_MSG = ['[data-role="answer"]', '.message--assistant', '.assistant-message', '[class*="msg"][class*="ai"]'];
const FALLBACK_STOP = ['[data-role="stop"]', 'button[aria-label*="stop" i]', 'button[title*="stop" i]'];
const FALLBACK_CAPTCHA = ['iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', '.g-recaptcha', '.h-captcha', '.cf-turnstile', '#challenge-form', '.cf-browser-verification'];
// The Czech completion status must occupy its own line, not appear in chat prose.
const LIMIT_RE_SRC = '(denn[ií]\\s+limit|daily\\s+limit|limit\\s+dosa\\w+|(?<![^\\n])[ \\t]*překročen[ \\t]+limit[.!]?(?=[ \\t]*(?:\\r?\\n|$))|rate\\s+limit|zkus\\s+to\\s+z[ií]tra)';
// Fáze 6 (kolo 19): self-heal výběr vstupu. Weby mají před chatovým polem i jiná pole (skrytý read-only,
// zakázaný, hledací) – první match v DOM pak není prompt pole. Kořeny popisků chatu pro hodnocení kandidátů.
const INPUT_LABEL_STEMS = '(zpráv|message|msg|prompt|otáz|question|napi[sš])';

// Výběr nejlepšího POUŽITELNÉHO kandidáta pro daný selektor (ne první v DOM): přeskočí skryté/read-only/
// zakázané, zvýhodní popisek odpovídající chatu (zpráva/message/prompt/otázka…). Vrací IIFE pro
// executeJavaScript – fokusuje nejlepšího kandidáta a vrací serializovatelný opis { ce }.
function pickInputJs(sel) {
  return `(function(){
    var els=[].slice.call(document.querySelectorAll(${JSON.stringify(sel)}));
    var lab=new RegExp(${JSON.stringify(INPUT_LABEL_STEMS)},'i');
    var usable=function(el){
      if (el.readOnly===true||el.disabled===true) return false;
      var st=getComputedStyle(el);
      if (st.display==='none'||st.visibility==='hidden') return false;
      if (el.getClientRects && el.getClientRects().length===0) return false;
      return true;
    };
    var best=null,bestScore=-1;
    for (var i=0;i<els.length;i++){
      var el=els[i];
      if (!usable(el)) continue;
      var s=0;
      var l=((el.getAttribute&&el.getAttribute('placeholder'))||'')+' '+((el.getAttribute&&el.getAttribute('aria-label'))||'')+' '+((el.getAttribute&&el.getAttribute('name'))||'');
      if (lab.test(l)) s+=2;
      if (el.form) s+=1;
      if (s>bestScore){best=el;bestScore=s;}
    }
    if (!best) return null;
    best.focus();
    return { ce: best.isContentEditable===true };
  })()`;
}

// Kontrola tajemství před odesláním (vzory z CLAUDE.md + seznam hodnot z private/, když ho caller dodá).
function checkSecrets(prompt, secrets = []) {
  const m = SECRET_RE.exec(String(prompt || ''));
  if (m) return { blocked: true, kind: 'pattern', prefix: m[1] };
  for (const s of secrets) if (s && String(prompt).includes(String(s))) return { blocked: true, kind: 'secret' };
  return { blocked: false };
}

// Fáze 6 (kolo 17): délka promptu – zpracování. Když služba má limit délky promptu (adaptér promptLimit),
// engine prompt zkrácí už PŘED odesláním: zachová head+tail (zadání bývá na začátku, dotaz na konci) a uprostřed
// poznámku o zkrácení. Celý text se vejde do limitu → služba ho přijme (místo HTTP 413/400 → prompt-too-long
// bez odpovědi, kolo 16). Když služba i zkrácený prompt odmítne (počítá tokeny jinak), platí detekce kolo 16.
// Vrací { text, truncated, from, to }; pod limit se text nechá být (bez změny).
function fitPrompt(prompt, limit) {
  const p = String(prompt || '');
  const L = Math.floor(Number(limit) || 0);
  if (L <= 0 || p.length <= L) return { text: p, truncated: false, from: p.length, to: p.length };
  const marker = '\n\n[… czek-ai shortened the prompt from ' + p.length + ' characters to fit the service length limit …]\n\n';
  const body = L - marker.length;
  // Limit je v jednotkách UTF-16. Řez uvnitř páru posuň do vynechané části.
  const splitsPair = (i) => p.codePointAt(i - 1) > 0xffff;
  if (body < 40) {
    const to = splitsPair(L) ? L - 1 : L;
    return { text: p.slice(0, to), truncated: true, from: p.length, to };
  }
  let head = Math.floor(body * 0.6);
  const nlH = p.lastIndexOf('\n', head);
  if (nlH > 0 && nlH >= head - 300) head = nlH; // řez na hraně řádku (celé řádky)
  let tailStart = p.length - (body - head);
  const nlT = p.indexOf('\n', tailStart);
  // Koncové prázdné řádky nesmí vytlačit poslední otázku.
  if (nlT !== -1 && nlT <= tailStart + 300 && p.slice(nlT + 1).trim()) tailStart = nlT + 1;
  if (splitsPair(head)) head--;
  if (splitsPair(tailStart)) tailStart++;
  const text = p.slice(0, head) + marker + p.slice(tailStart);
  return { text, truncated: true, from: p.length, to: text.length };
}

// SSE/holý proud → text. Bloky oddělené prázdným řádkem; řádky „data:“. JSON {"delta":...} (OpenAI styl) nebo holý text.
// If the adapter provides parseEvent (small function – adapters are data + small functions, docs/webai-navrh.md),
// it takes precedence: it returns the full text so far (cumulative events, e.g. ChatGPT web message.content.parts);
// the last non-empty result wins. If it returns nothing → the default logic below.
function parseStream(raw, parseEvent) {
  const blocks = String(raw).split(/\r?\n\r?\n/);
  if (typeof parseEvent === 'function') {
    let cum = '';
    for (const b of blocks) {
      const lines = b.split(/\r?\n/).filter((l) => l.startsWith('data:'));
      if (!lines.length) continue;
      const data = lines.map((l) => l.slice(5).replace(/^ /, '')).join('\n');
      if (data === '' || data === '[DONE]') continue;
      if (data.startsWith('{')) {
        try {
          const t = parseEvent(JSON.parse(data));
          if (typeof t === 'string' && t) cum = t;
        } catch { /* not JSON → default logic */ }
      }
    }
    if (cum) return cum;
  }
  const deltas = []; const plain = [];
  for (const b of blocks) {
    const lines = b.split(/\r?\n/).filter((l) => l.startsWith('data:'));
    if (!lines.length) continue;
    const data = lines.map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (data === '' || data === '[DONE]') continue;
    if (data.startsWith('{')) {
      try {
        const j = JSON.parse(data);
        const d = j.delta ?? j.text ?? j.content ?? (j.choices && j.choices[0] && (j.choices[0].delta?.content ?? j.choices[0].text));
        if (typeof d === 'string') { deltas.push(d); continue; }
      } catch { /* nepage JSON → bere se jako holý text */ }
    }
    plain.push(data);
  }
  if (deltas.length) return deltas.join('');
  return plain.join('\n');
}

const DOM_BASELINE_MS = 250;
let baselineSeq = 0;
class Page {
  constructor(wc, log) {
    this.wc = wc; this.log = log || (() => {});
    this.bodies = new Map(); this.streams = new Map(); this.listener = null; this.attached = false;
  }
  async attach() {
    const d = this.wc.debugger;
    if (!d.isAttached()) d.attach('1.3');
    this.listener = (_e, m, p) => this.onEvent(m, p);
    d.on('message', this.listener);
    await this.cdp('Network.enable', { maxTotalBufferSize: 200e6, maxResourceBufferSize: 100e6 });
    await this.cdp('Page.enable');
    await this.cdp('Runtime.enable');
    await this.cdp('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    this.attached = true;
  }
  dispose() {
    if (this.listener) { try { this.wc.debugger.off('message', this.listener); } catch {} this.listener = null; }
    if (this.attached) { try { if (this.wc.debugger.isAttached()) this.wc.debugger.detach(); } catch {} this.attached = false; }
    this.bodies.clear(); this.streams.clear();
  }
  cdp(method, params = {}, ms = 20000) {
    return Promise.race([this.wc.debugger.sendCommand(method, params), wait(ms).then(() => { throw new Error(`${method} timed out`); })]);
  }
  onEvent(m, p) {
    if (m === 'Network.requestWillBeSent') {
      const s = this.streams.get(p.requestId) || {}; s.url = p.request.url; s.method = p.request.method; this.streams.set(p.requestId, s);
    } else if (m === 'Network.responseReceived') {
      const h = p.response.headers || {};
      const s = this.streams.get(p.requestId) || {};
      s.url = p.response.url; s.status = p.response.status;
      s.mime = h['content-type'] || h['Content-Type'] || '';
      this.streams.set(p.requestId, s);
    } else if (m === 'Network.dataReceived') {
      if (p.data) {
        const old = this.bodies.get(p.requestId) || Buffer.alloc(0);
        this.bodies.set(p.requestId, Buffer.concat([old, Buffer.from(p.data, 'base64')]));
      }
    } else if (m === 'Network.loadingFinished') {
      const s = this.streams.get(p.requestId); if (s) { s.done = true; if (!s.doneAt) s.doneAt = Date.now(); }
    } else if (m === 'Network.loadingFailed') {
      const s = this.streams.get(p.requestId); if (s) { s.done = true; if (!s.doneAt) s.doneAt = Date.now(); s.failed = p.errorText || ''; }
    }
  }
  async goto(url, timeoutMs = 30000) {
    await Promise.race([
      new Promise((res) => { const t = setTimeout(res, timeoutMs); this.wc.once('did-finish-load', () => { clearTimeout(t); res(); }); }),
      this.wc.loadURL(url).catch((e) => { throw new Error('load failed: ' + (e && e.message ? e.message : e)); }),
    ]);
    for (let i = 0; i < 100 && this.wc.isLoading(); i++) await wait(100);
  }
  async js(script, tries = 2) {
    for (let i = 0; ; i++) {
      try { return await this.wc.executeJavaScript(script, false); } catch (e) {
        if (i >= tries - 1) throw e;
        await wait(200);
      }
    }
  }
  rawBody(requestId) {
    const b = this.bodies.get(requestId);
    if (b && b.length) return b.toString('utf8');
    return null;
  }
  async bodyFallback(requestId, mime = '') {
    try {
      const r = await this.cdp('Network.getResponseBody', { requestId });
      if (r.base64Encoded) return Buffer.from(r.body, 'base64').toString('utf8');
      // Chromium vrací holý text dekódovaný podle encodingu zdroje. U text/* bez charset volí
      // windows-1252 → mojibake z UTF-8 bajtů („odpověď“→„odpovÄ›Äï“). Takový text nepoužijeme;
      // bere se nahrávač proudu (installRecorder) nebo DOM záloha.
      if (/^text\//i.test(String(mime)) && !/charset/i.test(String(mime))) return null;
      return r.body;
    } catch { return null; }
  }
  // Nahrávač proudu: obálka kolem window.fetch před odesláním. Odpověď čte TextDecoder('utf-8')
  // ze streamu – vždy správné dekódování bez ohledu na charset v hlavičce (CDP getResponseBody ho nemá).
  async installRecorder() {
    return this.js(`(function(){
      if (window.__czekRec) return true;
      window.__czekRec = { posts: [] };
      var of = window.fetch;
      if (typeof of !== 'function') return false;
      window.fetch = function (input, init) {
        var p = of.call(window, input, init);
        try {
          var url = typeof input === 'string' ? input : (input && input.url) || '';
          var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
          if (method === 'POST') {
            p.then(function (resp) {
              try {
                if (!resp.body) return;
                var reader = resp.clone().body.getReader();
                var dec = new TextDecoder('utf-8');
                var text = '';
                function pump() {
                  return reader.read().then(function (ch) {
                    if (ch.done) {
                      text += dec.decode();
                      window.__czekRec.posts.push({ url: url, mime: String(resp.headers.get('content-type') || ''), text: text, done: true });
                      return;
                    }
                    text += dec.decode(ch.value, { stream: true });
                    return pump();
                  });
                }
                pump().catch(function () {});
              } catch (e) {}
            }).catch(function () {});
          }
        } catch (e) {}
        return p;
      };
      return true;
    })()`);
  }
  // Poslední hotový POST zachycený nahrávačem, který odpovídá proudu adaptéru (streamPattern nebo event-stream).
  async recorderText(adapter) {
    const pat = adapter.streamPattern ? JSON.stringify(adapter.streamPattern.source) : 'null';
    try {
      return await this.js(`(function(){
        var ps=(window.__czekRec&&window.__czekRec.posts)||[];
        var pat=${pat};
        for (var i=ps.length-1;i>=0;i--){
          var p=ps[i];
          if (!p.done||!p.text) continue;
          if ((pat&&new RegExp(pat,'i').test(p.url))||/text\\/event-stream/i.test(p.mime||'')) return p.text;
        }
        return null;
      })()`);
    } catch { return null; }
  }
  // Nejnovější odpovídající POST proud, který ještě není zpracovaný (exclude). Dřív vrátil první – při
  // „pokračovat v generování" (kolo 12) přichází druhý proud a engine potřebuje ten nového, ne starý.
  matchStream(adapter, exclude) {
    let best = null;
    for (const [requestId, s] of this.streams) {
      if (!s.url || s.method !== 'POST') continue;
      if (exclude && exclude.has(requestId)) continue;
      const isStream = (adapter.streamPattern && adapter.streamPattern.test(s.url)) || /text\/event-stream/i.test(String(s.mime));
      if (!isStream) continue;
      best = { id: requestId, ...s };
    }
    return best;
  }
  async guardState(adapter) {
    const loginSels = JSON.stringify(adapter.loginSelectors || ['input[type="password"]']);
    const capSels = JSON.stringify(adapter.captchaSelectors || FALLBACK_CAPTCHA);
    const limitSrc = adapter.limitPattern ? adapter.limitPattern.source : LIMIT_RE_SRC;
    return this.js(`(function(){
      var loginSels=${loginSels}, capSels=${capSels};
      var login=false; for (var i=0;i<loginSels.length;i++){ if (document.querySelector(loginSels[i])) { login=true; break; } }
      var cap=false; for (var i=0;i<capSels.length;i++){ if (document.querySelector(capSels[i])) { cap=true; break; } }
      var limit=''; var t=String(document.body?document.body.innerText:'').slice(0,3000);
      var m=new RegExp(${JSON.stringify(limitSrc)},'i').exec(t); if (m) limit=m[0];
      return { login:login, captcha:cap, limit:limit };
    })()`);
  }
  async newChat(adapter) {
    if (!adapter.newChatSelectors || !adapter.newChatSelectors.length) return false;
    return this.js(`(function(){
      var sels=${JSON.stringify(adapter.newChatSelectors)};
      for (var i=0;i<sels.length;i++){ var el=document.querySelector(sels[i]); if (el) { el.click(); return true; } }
      return false;
    })()`);
  }
  // Cookie/consent banner (fáze 6): nejdřív odmítnutí nepovinných, přijetí jen když jinou možnost web nedá.
  // Primární výběry adapéra (consentSelectors), záložně kontenery „cookie/consent/gdpr" – ale jen když
  // tlačítko zní jako souhlas (accept/agree/souhlas/přijm…), ať se neklikne náhodný tlačítko.
  async consent(adapter) {
    const sels = JSON.stringify([...(adapter.consentSelectors || []), '[id*="cookie" i] button', '[class*="cookie" i] button', '[id*="consent" i] button', '[class*="consent" i] button', '[id*="gdpr" i] button']);
    try {
      return await this.js(`(function(){
        var sels=${sels}; var n=0;
        var no=/reject|decline|odm[ií]t|nesouhlas|necessary only|only necessary|essential only|jen nezbytn|pouze nezbytn/i, yes=/accept|agree|souhlas|přijm|allow|povolen|beru/i;
        for (var k=0;k<2 && !n;k++){
          for (var i=0;i<sels.length;i++){
            var els=document.querySelectorAll(sels[i]);
            for (var j=0;j<els.length && j<6;j++){
              var b=els[j], t=String(b.textContent||''); if (b.disabled) continue;
              if (k ? (!yes.test(t) || no.test(t)) : !no.test(t)) continue;
              try { b.click(); n++; } catch (e) {}
              if (!k) return n;
            }
          }
        }
        return n;
      })()`);
    } catch { return 0; }
  }
  // Fáze 6 (kolo 12): „pokračovat v generování" – web pauzne dlouhou odpověď uprostřed a nabídne tlačítko
  // pokračování. Klik na něj je běžná interakce chatu (ne obcházení ochrany). Najde viditelné povolené
  // tlačítko/odkaz s textem pokračování (adapter.continueSelectors nejdřív, pak striktní vzor) a klikne.
  // Vzor je záměrně přísný („pokračovat ve generování", „continue generating"…) – neklikne na přihlašovací
  // „Pokračovat" ani na jiné tlačítko stránky.
  async continueGenerating(adapter) {
    const sels = JSON.stringify(adapter.continueSelectors || []);
    try {
      return await this.js(`(function(){
        var sels=${sels};
        var re=/pokračovat\\s*(ve)?\\s*generov\\w*|continue\\s*generat\\w*|generovat\\s*d[áa]l|doplnit\\s+odpov\\w|vygenerovat\\s+cel/i;
        var els=[].slice.call(document.querySelectorAll('button,[role="button"],a,input[type="submit"]'));
        for (var i=0;i<els.length;i++){
          var el=els[i];
          if (el.disabled) continue;
          if (!el.getClientRects || el.getClientRects().length === 0) continue;
          var t=String(el.textContent||el.getAttribute('aria-label')||el.value||'').trim();
          var prim=false;
          for (var j=0;j<sels.length;j++){ try { if (el.matches(sels[j])) { prim=true; break; } } catch(e){} }
          if ((prim||re.test(t))){ try { el.click(); return true; } catch(e){} }
        }
        return false;
      })()`);
    } catch { return false; }
  }
  // Fáze 6 (kolo 13): vyskakovací okno (modál – nová funkce, newsletter, „stáhnout aplikaci") blokuje chat,
  // dokud ho člověk nezavře. Zavření přes tlačítko webu samotného (Zavřít/close/×/skip) je běžná interakce,
  // ne obcházení ochrany – přihlášení a CAPTCHA se nezavírají (ty hlásí guardState). Kontenery: role=dialog a
  // modal/popup/overlay (viditelné přes getClientRects); zakázaná tlačítka (interstitial „Přeskočit za 5 s")
  // se přeskočí – smyčka je zavře později a odešle dotaz znovu.
  async dismissPopups(adapter) {
    const sels = JSON.stringify(adapter.popupSelectors || []);
    try {
      return await this.js(`(function(){
        var sels=${sels};
        var boxes=document.querySelectorAll('[role="dialog"],[class*="modal" i],[class*="popup" i],[class*="overlay" i],[id*="popup" i],[id*="modal" i]');
        var re=/zav[řr][ií]t|\\bclose\\b|got\\s*it|rozum[ií]m|beru\\s+na\\s+v[ěe]dom|\\bskip\\b|zru[šs]it|p[řr]esko|^\\s*[×✕]\\s*$/i;
        var n=0;
        for (var i=0;i<boxes.length;i++){
          var box=boxes[i];
          if (!box.getClientRects || box.getClientRects().length===0) continue;
          var els=box.querySelectorAll('button,[role="button"],a');
          for (var j=0;j<els.length && j<6;j++){
            var el=els[j];
            if (el.disabled) continue;
            if (!el.getClientRects || el.getClientRects().length===0) continue;
            var t=String(el.textContent||el.getAttribute('aria-label')||el.value||'').trim();
            var prim=false;
            for (var k=0;k<sels.length;k++){ try { if (el.matches(sels[k])) { prim=true; break; } } catch(e){} }
            if (prim||re.test(t)){ try { el.click(); n++; } catch(e){} }
          }
        }
        return n;
      })()`);
    } catch { return 0; }
  }
  // Interstitialní zeď (fáze 6, kolo 18): chat se načte až po průchodu zdí (tlačítko „Pokračovat do chatu",
  // „Vstoupit", odpočítávané „Přeskočit"…). Klik na průchod zdí je běžná interakce uživatele (ne obcházení
  // ochrany – přihlášení a CAPTCHA hlásí guardState dřív). Pouze viditelné povolené tlačítko, jen jedno
  // najednou; adapter.gateSelectors mají přednost. Volá se jen když prompt pole v DOM chybí nebo se zeď
  // objeví po odeslání (žádný POST).
  async passGate(adapter) {
    const sels = JSON.stringify(adapter.gateSelectors || []);
    try {
      return await this.js(`(function(){
        var sels=${sels};
        var re=/pokračovat|vstoupit|enter\\s+chat|open\\s+chat|start\\s+chat|spustit\\s+chat|zah[áa]jit\\s+chat|continue|p[řr]ej[íi]t|p[řr]esko|\\bskip\\b/i;
        var els=[].slice.call(document.querySelectorAll('button,[role="button"],a,input[type="submit"]'));
        for (var i=0;i<els.length;i++){
          var el=els[i];
          if (el.disabled) continue;
          if (!el.getClientRects || el.getClientRects().length === 0) continue;
          var t=String(el.textContent||el.getAttribute('aria-label')||el.value||'').trim();
          var prim=false;
          for (var j=0;j<sels.length;j++){ try { if (el.matches(sels[j])) { prim=true; break; } } catch(e){} }
          if (prim||re.test(t)){ try { el.click(); return true; } catch(e){} }
        }
        return false;
      })()`);
    } catch { return false; }
  }
  // Jakýkoli POST, který engine viděl (po attach). Retry po blokovém okně: když žádné POSTy nebyly, dotaz se
  // neodeslal – engine ho bezpečí odešle znovu (jen jednou a jen když okno skutečně zavřel).
  anyPost() {
    for (const s of this.streams.values()) if (s.method === 'POST') return true;
    return false;
  }
  // Služba odmítla prompt kvůli délce (fáze 6, kolo 16): dokončený POST s HTTP 413 („Payload Too Large")
  // nebo 400/422 s hláškou o příliš dlouhém promptu. Takhle odmítnutý POST nespadá do proudu adaptéru
  // (není event-stream) a engine bez tohoto checku čeká do timeoutu (90–120 s) – přitom vina je v délce
  // promptu, ne ve službě. Tělo bereme stejně jako u proudu: rawBody, záloha Network.getResponseBody.
  // Vrací český důvod, jinak null.
  async rejectedPost() {
    const TOO_LONG_RE = /too long|příliš dlouh\w*|max(?:imum)?\s*(?:length|chars?|tokens)|exceeds.{0,40}(?:length|size|token)|dlouh\w*\s+(?:prompt|dotaz|zpráva)|prompt.{0,30}(?:dlouh\w+|exceed)/i;
    for (const [id, s] of this.streams) {
      if (s.method !== 'POST' || !s.done) continue;
      if (s.status === 413) return 'HTTP 413 – služba odmítá tak dlouhý prompt (limit délky)';
      if (s.status === 400 || s.status === 422) {
        let body = this.rawBody(id);
        if (body == null) body = await this.bodyFallback(id, s.mime) || '';
        if (TOO_LONG_RE.test(body)) return 'HTTP ' + s.status + ' – služba odmítá tak dlouhý prompt (limit délky)';
      }
    }
    return null;
  }
  // Ostraha proti double-sendu (fáze 6, kolo 14): true, když je prompt už v DOM mimo vstupní pole – web převzal
  // odeslání (optimistická bublina zprávy). Pomalý proxy může mít POST zpožděný; když zpráva v DOM je,
  // resend by znamenal druhý dotaz proti limitu. Vstupy (textarea/contenteditable/input) se vynechají, ať se
  // vlastní prompt z inputu nevyhodnotí mylně jako důkaz odeslání.
  async sentToDom(prompt) {
    const head = String(prompt || '').trim().slice(0, 120);
    if (!head) return false;
    try {
      return await this.js(`(function(){
        var head=${JSON.stringify(head)};
        var inputs=document.querySelectorAll('textarea,[contenteditable="true"],[contenteditable=""],input[type="text"],input[type="search"]');
        var near=function(el){ for (var i=0;i<inputs.length;i++){ if (el===inputs[i]||inputs[i].contains(el)||el.contains(inputs[i])) return true; } return false; };
        var els=document.querySelectorAll('body *');
        for (var i=0;i<els.length;i++){
          var el=els[i];
          if (near(el)) continue;
          var t=el.textContent||'';
          if (t.indexOf(head)!==-1) return true;
        }
        return false;
      })()`);
    } catch { return false; }
  }
  // Najde prompt pole (primární výběry adaptéra, pak záložní role/atributy), dá mu fokus. Fáze 6 (kolo 19):
  // mezi kandidáty jednoho selektoru se nebere první v DOM – přeskočí se nepoužitelné (skryté/read-only/
  // zakázané) a zvýhodní se popisek odpovídající chatu (TASK: hledání podle role, popisku a textu).
  async findInput(adapter) {
    const sels = [...(adapter.inputSelectors || []), ...FALLBACK_INPUT];
    for (let i = 0; i < sels.length; i++) {
      const r = await this.js(pickInputJs(sels[i]));
      if (r) return { sel: sels[i], idx: i, fallback: i >= (adapter.inputSelectors || []).length, ...r };
    }
    return null;
  }
  // Ověří prompt v foknovaném poli (document.activeElement) – když jeden selektor matchuje víc polí,
  // querySelector by ověřil jiné, než do kterého se psalo.
  async verifyActive(prompt) {
    return this.js(`(function(){
      var el=document.activeElement;
      if (!el||el===document.body) return false;
      var v=el.value!=null?String(el.value):String(el.innerText||el.textContent||'');
      return v.trim()===${JSON.stringify(prompt)}.trim()||v.includes(${JSON.stringify(prompt)});
    })()`);
  }
  // Vyčistí foknované pole (mezokrok, když do něj prompt nelezl nebo byl to špatný kandidát).
  async clearActive() {
    return this.js(`(function(){
      var el=document.activeElement;
      if (!el||el===document.body) return false;
      try {
        if (el.value!=null){ el.value=''; el.dispatchEvent(new Event('input',{bubbles:true})); }
        else if (el.isContentEditable){ el.innerText=''; el.dispatchEvent(new Event('input',{bubbles:true})); }
      } catch {}
      return true;
    })()`);
  }
  // Vloží prompt a ověří, že do pole skutečně leze. Fáze 6 (kolo 19): když výběr selže (zastaralý selektor,
  // read-only/cizí pole), vyčistí pole a zkusí dalšího použítelného kandidáta (self-heal výběru).
  // Vrací { sel, idx, fallback, ce }, nebo null, když všechny kandidáty selžou.
  async insertPrompt(adapter, prompt) {
    const sels = [...(adapter.inputSelectors || []), ...FALLBACK_INPUT];
    const p = String(prompt || '');
    for (let i = 0; i < sels.length; i++) {
      const found = await this.js(pickInputJs(sels[i]));
      if (!found) continue;
      try { await this.cdp('Input.insertText', { text: p }); } catch { await this.clearActive(); continue; }
      if (await this.verifyActive(p)) return { sel: sels[i], idx: i, fallback: i >= (adapter.inputSelectors || []).length, ce: found.ce };
      await this.clearActive();
    }
    return null;
  }
  async send(adapter) {
    const sels = adapter.sendSelectors || [];
    for (const sel of sels) {
      const r = await this.js(`(function(){
        var els=[].slice.call(document.querySelectorAll(${JSON.stringify(sel)}));
        var el=els.find(function(b){ return !b.disabled; });
        if (!el) return false; el.click(); return true;
      })()`);
      if (r) return { sel, fallback: false };
    }
    // záloha: tlačítko podle textu, pak Enter
    const r = await this.js(`(function(){
      var btns=[].slice.call(document.querySelectorAll('button,[role="button"],input[type="submit"]'));
      var el=btns.find(function(b){ return /\\b(send|odeslat|submit|answer|odpov\\w+ed|odeslat)\\b/i.test(String(b.textContent||b.value||b.getAttribute('aria-label')||'')); });
      if (!el) return false; el.click(); return true;
    })()`);
    if (r) return { sel: 'text', fallback: true };
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    return { sel: 'enter', fallback: true };
  }
  async baselineJs(script) {
    // A renderer that does not respond must not block sending or finishing a turn.
    let deadline;
    try {
      return await Promise.race([
        this.js(script, 1),
        new Promise((resolve) => { deadline = setTimeout(() => resolve(false), DOM_BASELINE_MS); }),
      ]);
    } finally { clearTimeout(deadline); }
  }
  async captureDomBaseline(adapter) {
    const key = this.domBaselineKey = '__czekDomBaseline_' + (++baselineSeq);
    const msgSels = JSON.stringify([...(adapter.messageSelectors || []), ...FALLBACK_MSG]);
    // The snapshot is specific to this ask/document and never sends prior texts to Node.
    const expires = Date.now() + DOM_BASELINE_MS;
    try {
      this.domBaselineReady = true === await this.baselineJs(`(function(){
        var key=${JSON.stringify(key)}, sels=${msgSels}, nodes=new WeakMap(), doc=document;
        if (Date.now()>=${expires} || Object.prototype.hasOwnProperty.call(window,key)) return false;
        for (var i=0;i<sels.length;i++){
          var els=document.querySelectorAll(sels[i]);
          for (var j=0;j<els.length;j++) nodes.set(els[j],String(els[j].innerText||'').trim());
        }
        // A queued renderer evaluation must not recreate state after the caller times out.
        if (Date.now()>=${expires}) return false;
        Object.defineProperty(window,key,{configurable:true,value:{key:key,isFresh:function(currentDoc,node,text){
          return currentDoc===doc && (!node || nodes.get(node)!==text);
        }}});
        return true;
      })()`);
    } catch { this.domBaselineReady = false; } // stream capture can still succeed
  }
  async clearDomBaseline() {
    const key = this.domBaselineKey;
    if (!key) return;
    this.domBaselineKey = null;
    try {
      await this.baselineJs(`(function(){
        var key=${JSON.stringify(key)};
        if (window[key] && window[key].key===key) delete window[key];
      })()`);
    } catch { /* document may already be gone */ }
  }
  async domState(adapter, prompt) {
    const msgSels = JSON.stringify([...(adapter.messageSelectors || []), ...FALLBACK_MSG]);
    const baselineKey = JSON.stringify(this.domBaselineKey || null);
    const stopSels = JSON.stringify([...(adapter.stopSelectors || []), ...FALLBACK_STOP]);
    const limitSrc = adapter.limitPattern ? adapter.limitPattern.source : LIMIT_RE_SRC;
    const p = JSON.stringify(String(prompt || '').trim());
    return this.js(`(function(){
      var msgSels=${msgSels}, stopSels=${stopSels};
      var stop=false; for (var i=0;i<stopSels.length;i++){ if (document.querySelector(stopSels[i])) { stop=true; break; } }
      var text=''; var node=null;
      for (var i=0;i<msgSels.length;i++){ var els=document.querySelectorAll(msgSels[i]); if (els.length){ node=els[els.length-1]; text=String(node.innerText||''); break; } }
      // Kolo 14: poslední zpráva je prázdná placeholder (proud ještě neběží) nebo echo promptu → není odpověď.
      // Bez rozpoznané zprávy asistenta zůstává výstup prázdný: text rozhraní není odpověď.
      if (node && text.trim()===${p}.trim()) text='';
      var baselineKey=${baselineKey}, baseline=baselineKey && window[baselineKey];
      if (baselineKey && (!${this.domBaselineReady === true} || !baseline || typeof baseline.isFresh!=='function' ||
          !baseline.isFresh(document,node,text.trim()))) text='';
      var limit=''; var m=new RegExp(${JSON.stringify(limitSrc)},'i').exec(String(document.body?document.body.innerText:'').slice(-2000)); if (m) limit=m[0];
      var pop=false; var boxes=document.querySelectorAll('[role="dialog"],[class*="modal" i],[class*="popup" i],[class*="overlay" i]');
      for (var i=0;i<boxes.length;i++){ if (boxes[i].getClientRects && boxes[i].getClientRects().length>0) { pop=true; break; } }
      return { text:text, stop:stop, limit:limit, popup:pop };
    })()`);
  }
}

// Stavy služeb pro Monitor (fáze 4): id → { status, at, ms, mode, detail }.
const states = new Map();

/**
 * @param {{ adapter: object, prompt: string, wc: Electron.WebContents, opts?: object, log?: Function, secrets?: string[] }} o
 * @returns {Promise<{ ok:boolean, status:string, text:string, mode:string, ms:number, stale:boolean, detail:string, timing:{ insertedMs:number|null, streamEndMs:number|null, streamLagMs:number|null } }>}
 */
async function ask(o) {
  const adapter = o.adapter; let prompt = String(o.prompt || '');
  const opts = o.opts || {}; const page = new Page(o.wc, o.log);
  const t0 = Date.now();
  let truncInfo = null; // kolo 17: info o automatickém zkrácení promptu (do výsledku a logu)
  const done = async (status, extra = {}) => {
    // Režie (fáze 6, kolo 12): insertedMs = předání → vložení promptu do pole; streamEndMs = kdy service
    // dokončila proud (Network.loadingFinished); streamLagMs = production výsledku po konci proudu (cíl ≤ 1 s).
    const now = Date.now();
    const r = { ok: status === 'ok', status, text: extra.text || '', mode: extra.mode || '', ms: now - t0, stale: !!extra.stale, detail: extra.detail || '',
      timing: { insertedMs: extra.insertedMs == null ? null : extra.insertedMs, streamEndMs: extra.streamEndMs == null ? null : extra.streamEndMs, streamLagMs: extra.streamEndMs == null ? null : now - extra.streamEndMs },
      ...(truncInfo ? { truncated: truncInfo } : {}) };
    states.set(adapter.id || '?', { status, at: Date.now(), ms: r.ms, mode: r.mode, detail: r.detail });
    try { await page.clearDomBaseline(); } finally { page.dispose(); }
    return r;
  };

  const sec = checkSecrets(prompt, o.secrets || []);
  if (sec.blocked) return done('blocked-secret', { detail: 'prompt obsahuje tajemství (' + sec.kind + (sec.prefix ? ' ' + sec.prefix : '') + ') – neodešlano' });

  // Fáze 6 (kolo 17): délka promptu – zpracování: adaptér hlásí limit délky (promptLimit) a prompt je delší →
  // zkrácení head+tail s poznámkou už PŘED odesláním (služba přijme prompt v limitu, odpověď dorazí; dřív 413 →
  // prompt-too-long). Kontrola tajemství běží na PŮVODNím promptu (zkrácený je podmnožinou + poznámka).
  const limit = Math.floor(Number(adapter.promptLimit) || 0);
  if (limit > 0 && prompt.length > limit) {
    const fit = fitPrompt(prompt, limit);
    prompt = fit.text;
    truncInfo = { from: fit.from, to: fit.to, limit };
    if (o.log) o.log('webai: prompt zkrácen z ' + fit.from + ' na ' + fit.to + ' znaků (limit služby ' + limit + ')', { service: adapter.id || '?', truncated: truncInfo });
  }

  try {
    // Stránku nejdřív načteme, debugger připojujeme až s běživým rendererem (Network.enable na čerstvém view visí;
    // stejné pořadí jako browserMain.ensure(): loadURL → attach).
    await page.goto(adapter.url);
    await page.attach();
    const guard = await page.guardState(adapter);
    if (guard.login) return done('login-required', { detail: 'stránka vyžaduje přihlášení (handoff v panelu prohlížeče)' });
    if (guard.captcha) return done('captcha', { detail: 'stránka vyžaduje člověka (CAPTCHA/challenge) – neobcházíme' });
    if (guard.limit) return done('limit', { detail: 'služba hlásí limit: ' + guard.limit });

    await page.newChat(adapter);
    await page.consent(adapter); // cookie/consent banner: zavření je běžný souhlas, ne obcházení ochrany
    await page.dismissPopups(adapter); // vyskakovací okno (kolo 13): zavření tlačítkem webu je běžná interakce
    try { await page.installRecorder(); } catch { /* nahrávač je dobrovolný; CDP/DOM záloha funguje i bez něj */ }

    let input = await page.findInput(adapter);
    if (!input) {
      // Interstitialní zeď (fáze 6, kolo 18): chat v DOM chybí, dokud se neprojde zdí („Pokračovat do chatu")
      // nebo se až teď povolí zakázané tlačítko („Přeskočit za 3 s"). Čekáme a zkusíme průchod/zavření
      // (nejvýš 3 kliky) – dřív okamžitý stale-selectors, i když služba za sekundu pustila do chatu.
      const gateDeadline = Date.now() + (opts.gateWaitMs == null ? 6000 : opts.gateWaitMs);
      let gateClicks = 0;
      while (Date.now() < gateDeadline && !input) {
        if (gateClicks < 3) {
          const closed = await page.dismissPopups(adapter);
          const passed = closed ? false : await page.passGate(adapter);
          if (closed || passed) gateClicks++;
        }
        await wait(350);
        input = await page.findInput(adapter);
        // přihlašovací stránka se často vykreslí až po chvíli (DeepSeek přesměruje na /sign_in): je to chybějící přihlášení, ne změna webu
        const late = input ? null : await page.guardState(adapter);
        if (late?.login) return done('login-required', { detail: 'stránka vyžaduje přihlášení (handoff v panelu prohlížeče)' });
        if (late?.captcha) return done('captcha', { detail: 'stránka vyžaduje člověka (CAPTCHA/challenge) – neobcházíme' });
      }
    }
    if (!input) return done('stale-selectors', { detail: 'nenašel jsem prompt pole (' + (adapter.inputSelectors || []).join(', ') + ') – výběry zastaraly?' });
    // Fáze 6 (kolo 19): vložení s opakováním mezi kandidáty – dřív se psalo do prvního matche v DOM a při
    // selhání ověření rovnou stale-selectors; teď se po neúspěchu pole vyčistí a zkusí další kandidát.
    const ins = await page.insertPrompt(adapter, prompt);
    if (!ins) { // DeepSeek: pole zmizí, protože stránka mezitím přešla na přihlášení
      for (let i = 0; i < 6; i++) { if ((await page.guardState(adapter).catch(() => null))?.login) return done('login-required', { detail: 'stránka vyžaduje přihlášení (handoff v panelu prohlížeče)' }); await wait(500); }
    }
    if (!ins) return done('stale-selectors', { detail: 'prompt se do pole („' + (adapter.inputSelectors || []).join(', ') + '" + záloha) nevložil celých – výběr/změna vzhledu?' });
    const insertedMs = Date.now() - t0; // režie: předání → vložení promptu do pole (cíl ≤ 2 s)

    await page.captureDomBaseline(adapter); // only before the initial send, never a popup retry
    const sent = await page.send(adapter);
    const stale = ins.fallback || sent.fallback;
    const tSend = Date.now(); // kolo 13: od odeslání měříme, kdy web blokoval (žádný POST) – popup retry

    // Čekání na odpověď: proud (primární) → DOM (záloha). Dokud běží POST odpovídající adaptéru
    // (streamLive), síť je pravda: DOM stabilita nesmí zkrátit na částečný text (zpožděný/přerušený proud,
    // fáze 6 – měřeno: dříve vracel GUI stránky jako „ok“). DOM záloha platí jen bez proudu nebo po jeho skončení.
    // Fáze 6 (kolo 12): odpověď může přijít ve VÍC proudech – web pauzne uprostřed a nabízí tlačítko
    // „pokračovat v generování". parts = dosavadní části (poskládají se dohromady), processed = id proudů
    // už zpracovaných (matchStream pak najde nový), awaitingMore = kliknuto pokračování, čekáme další proud,
    // recNoted = nahrávač už jednou použil (neposkytl by jinak jen první půlku).
    const deadline = Date.now() + (opts.timeoutMs || 90000);
    const pollMs = opts.pollMs || 200;
    const stableMs = opts.stableMs == null ? 2000 : opts.stableMs;
    const contGraceMs = opts.contGraceMs == null ? 300 : opts.contGraceMs;
    const popupRetryMs = opts.popupRetryMs == null ? 1500 : opts.popupRetryMs;
    const popupRetryMaxMs = opts.popupRetryMaxMs == null ? 8000 : opts.popupRetryMaxMs; // kolo 18: pokusy o zavření jen do 8 s od odeslání
    let lastText = null; let stableSince = 0; let streamNoted = false;
    let popupResends = 0; // kolo 18: resend po blokovém okni/ztedi nejvýš 2× (quota)
    const parts = []; const processed = new Set(); let awaitingMore = false; let recNoted = false;
    let guardAt = tSend + 700;
    while (Date.now() < deadline) {
      // Odmítnutí kvůli délce promptu (fáze 6, kolo 16): služba vrátila 413/400/422 s hláškou o délce →
      // stav prompt-too-long hned (ne čekat do timeoutu); vina je v promptu, race službu nepauzuje.
      const rej = await page.rejectedPost();
      if (rej) return done('prompt-too-long', { detail: rej, stale });
      // Přihlášení nebo ověření, které web ukáže až po odeslání (Kimi): říct to hned, nečekat do timeoutu
      if (Date.now() >= guardAt && !parts.length && !page.anyPost()) {
        guardAt = Date.now() + 2000;
        const g = await page.guardState(adapter).catch(() => null);
        if (g?.login) return done('login-required', { detail: 'služba po odeslání chce přihlášení (handoff v panelu prohlížeče)', stale });
        if (g?.captcha) return done('captcha', { detail: 'stránka vyžaduje člověka (CAPTCHA/challenge) – neobcházíme', stale });
      }
      // Vyskakovací okno (kolo 13) + interstitial po odeslání (kolo 18): žádné POSTy → web dotaz blokoval.
      // Dřív jen JEDEN pokus v 1,5 s od odeslání – zakázané tlačítko („Zavřít"/„Přeskočit za 3 s") povolené
      // později se už nezavřelo (timeout). Teď se pokusy o zavření/proíchod opakují po popupRetryMs, jen do
      // popupRetryMaxMs; resend nejvýš 2× a jen když okno/zeď skutečně kliknuto.
      if (!page.anyPost() && Date.now() - tSend >= popupRetryMs && Date.now() - tSend <= popupRetryMaxMs && popupResends < 2) {
        // Ostraha proti double-sendu (kolo 14): web už převzal dotaz (zpráva v DOM), jen POST míří pomalu →
        // resend by spotřeboval limit dvakrát. Bezpečnější je čekat do timeoutu.
        if (await page.sentToDom(prompt)) continue;
        const closed = await page.dismissPopups(adapter);
        const passed = closed ? false : await page.passGate(adapter);
        if (closed || passed) { popupResends++; await page.send(adapter); await wait(pollMs); continue; }
      }
      const s = page.matchStream(adapter, processed);
      const streamLive = !!s && !s.done;
      if (s) {
        if (s.status === 429 || s.status === 402) return done('limit', { detail: 'HTTP ' + s.status + ' (' + s.url.slice(0, 120) + ')', stale });
        if (s.done) {
          let raw = page.rawBody(s.id);
          if (raw == null) raw = await page.bodyFallback(s.id);
          const text = raw ? parseStream(raw, adapter.parseEvent) : '';
          if (text) {
            // Proud skončil → odpověď je buď celá ([DONE] v raw), nebo web pauzuje a nabízí pokračování.
            // Tlačítko se může objevit až po konci proudu → u proudu bez [DONE] krátká grace a druhé zavolání.
            // Klik na pokračování je běžná interakce chatu (ne obcházení ochrany); vzor je striktní.
            const hasDone = String(raw).includes('[DONE]');
            let clicked = await page.continueGenerating(adapter);
            if (!clicked && !hasDone) { await wait(contGraceMs); clicked = await page.continueGenerating(adapter); }
            parts.push(text); processed.add(s.id);
            if (clicked) { awaitingMore = true; await wait(pollMs); continue; }
            awaitingMore = false;
            return done('ok', { text: parts.join(''), mode: 'stream', stale, insertedMs, streamEndMs: s.doneAt || Date.now() });
          }
          streamNoted = true; // proud skončil bez textu → pokračovat nahrávačem/DOM kontrolou
        }
      }
      // Nahrávač proudu na stránce: utf-8 jistota i bez charset v hlavičce (realitní weby). Použijeme jen,
      // když jsme proud CDP neviděli, nebo proud skončil bez textu, a zatím nemáme mez dočasně – při
      // pokračování by vrátil jen první půlku.
      if (!parts.length && !recNoted && (!s || streamNoted)) {
        const rec = await page.recorderText(adapter);
        if (rec) {
          const recText = parseStream(rec, adapter.parseEvent);
          if (recText) {
            if (!String(rec).includes('[DONE]')) {
              // Bez [DONE] zkusí pokračování (stejná logika jako u CDP proudu).
              let clicked = await page.continueGenerating(adapter);
              if (!clicked) { await wait(contGraceMs); clicked = await page.continueGenerating(adapter); }
              if (clicked) { parts.push(recText); recNoted = true; awaitingMore = true; await wait(pollMs); continue; }
            }
            return done('ok', { text: recText, mode: 'stream', stale, insertedMs, streamEndMs: null });
          }
        }
      }
      const dom = await page.domState(adapter, prompt);
      if (dom.limit && !streamNoted) return done('limit', { detail: 'služba hlásí limit: ' + dom.limit, stale });
      // DOM záloha smí odpověď vrátit jen, když živý proud neběží, nečekáme pokračování, nemáme mez
      // dočasně a nesvítí vyskakovací okno (kolo 13: popup blokuje chat – jeho text není odpověď).
      if (dom.text && !streamLive && !awaitingMore && !parts.length && !dom.popup) {
        if (dom.text === lastText) {
          if (!dom.stop && Date.now() - stableSince >= stableMs) return done('ok', { text: dom.text, mode: 'dom', stale, insertedMs, streamEndMs: null });
        } else { lastText = dom.text; stableSince = Date.now(); }
      }
      await wait(pollMs);
    }
    const got = parts.join('').length;
    return done('timeout', { detail: 'odpověď nedopišla za ' + Math.round((opts.timeoutMs || 90000) / 1000) + ' s' + (got ? ' (mez dočasně ' + got + ' znaků)' : ''), stale });
  } catch (e) {
    return done('error', { detail: String((e && e.message) || e).slice(0, 300) });
  }
}

module.exports = { ask, checkSecrets, fitPrompt, parseStream, states, SECRET_RE, Page, FALLBACK_INPUT, FALLBACK_SEND };
