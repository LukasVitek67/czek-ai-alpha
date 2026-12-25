'use strict';
// Falešné chat weby pro testy Web AI (test/webai-engine.js): místní HTTP servery napodobující chaty zdarma služeb.
// Scénáře: SSE proud po slovech, markdown/kódy/diakritika/emoji, dlouhá odpověď, animované psaní bez proudu
// (tlačítko stop → zmizí, akce „kopírovat“), přihlašovací zeď, CAPTCHA zeď, předběžný i 429 limit, změněné výběry.
// Žádná skutečná síť: CAPTCHA iframe míří na místní route.
const http = require('http');

const ANSWER_SSE = 'Ahoj! Tady je odpověď\n\n- bod 1: diagnóza\n- bod 2: plán\n\n```js\nconsole.log("zkouška");\n```\n\nHotovo? ✅ Pěkný den!';
const ANSWER_LONG = Array.from({ length: 400 }, (_, i) => `řádek ${i}: příšěr žťoučký ďkňů ů -- emoji ✅🚀\n`).join('');
const ANSWER_TYPING = 'Krátká odpověď bez proudu: agent má plán, soubory a příkazy, které provede.';
// Fáze 6 (kolo 16): limit délky promptu – falešný web s limitem odmítne prompt delší než tato hranice.
const PROMPT_LIMIT_CHARS = 8000;

function sseWrite(res, text, chunkSize, delayMs) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
  res.flushHeaders();
  let i = 0;
  const step = () => {
    if (res.writableEnded) return;
    if (i >= text.length) { res.write('data: [DONE]\n\n'); return res.end(); }
    const part = text.slice(i, i + chunkSize); i += chunkSize;
    res.write('data: ' + JSON.stringify({ delta: part }) + '\n\n');
    setTimeout(step, delayMs);
  };
  step();
}

// SSE proud ve tvaru ChatGPT webu (docs/protocol.md public repo): události message.content.parts progresivně –
// každá udášení nese KUMULATIVNÍ celý text (poslední událost vyhrává), pak [DONE]. Ověřuje parseEvent adaptérů.
function sseWriteCumulative(res, text, chunkSize, delayMs) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
  res.flushHeaders();
  let i = 0;
  const step = () => {
    if (res.writableEnded) return;
    if (i >= text.length) { res.write('data: [DONE]\n\n'); return res.end(); }
    const part = text.slice(0, i + chunkSize); i += chunkSize;
    res.write('data: ' + JSON.stringify({ v: 1, message: { id: 'm1', author: { role: 'assistant' }, content: { content_type: 'text', parts: [part] } } }) + '\n\n');
    setTimeout(step, delayMs);
  };
  step();
}

// SSE proud se zpožděným startem a PŘERUŠENÍM uprostřed (fáze 6: „zpožděný proud" – skutečné weby pomalu
// začínají a občas na chvíli zamrznou). Engine nesmí vrátit částečný DOM text jako hotovou odpověď.
function sseWriteSlow(res, text, opts = {}) {
  const chunkSize = opts.chunkSize || 4;
  const delayMs = opts.delayMs != null ? opts.delayMs : 12;
  const startDelayMs = opts.startDelayMs || 0;
  const pauseAfter = opts.pauseAfter || 0;
  const pauseMs = opts.pauseMs || 0;
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
  res.flushHeaders();
  let i = 0; let paused = false;
  const step = () => {
    if (res.writableEnded) return;
    if (i >= text.length) { res.write('data: [DONE]\n\n'); return res.end(); }
    if (!paused && pauseAfter && i >= pauseAfter) { paused = true; return setTimeout(step, pauseMs); }
    const part = text.slice(i, i + chunkSize); i += chunkSize;
    res.write('data: ' + JSON.stringify({ delta: part }) + '\n\n');
    setTimeout(step, delayMs);
  };
  setTimeout(step, startDelayMs);
}

// Proud po částech textu (fáze 6): pošle text[from..to) po chunkách; endDone=true doplní [DONE],
// endDone=false proud jen uzavře (střed odpovědi – web pak nabízí „pokračovat v generování").
function sseWriteRange(res, text, from, to, chunkSize, delayMs, endDone) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
  res.flushHeaders();
  let i = from;
  const step = () => {
    if (res.writableEnded) return;
    if (i >= to) { if (endDone) res.write('data: [DONE]\n\n'); return res.end(); }
    const part = text.slice(i, Math.min(to, i + chunkSize)); i += chunkSize; // poslední chunk zkrátit na `to`
    res.write('data: ' + JSON.stringify({ delta: part }) + '\n\n');
    setTimeout(step, delayMs);
  };
  step();
}

// Stránka chatu: textarea (nebo contenteditable), tlačítko Odeslat, Nový chat; odpověď ze sítě nebo z JSON + animace.
function chatPage(endpoint, opts = {}) {
  const editable = opts.contenteditable
    ? '<div id="editor" contenteditable="true" data-testid="editor"></div>'
    : '<textarea id="prompt" rows="3" placeholder="Napište zprávu..."></textarea>';
  // Fáze 6 (kolo 19): past výběru – další pole před chatovým komposerem (skryté/read-only/zakázané/hledací),
  // které vypadá jako prompt pole; engine musí vybrat správně (použitelnost + popisek), ne první match v DOM.
  const trap = opts.trapHtml || '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat</title></head><body>
<h1>Fake Chat</h1>
<div id="msgs"></div>
${trap}
${editable}
<button id="send">Odeslat</button>
<button id="newchat">Nový chat</button>
<script>
(function () {
  var input = document.getElementById(${JSON.stringify(opts.contenteditable ? 'editor' : 'prompt')});
  var msgs = document.getElementById('msgs');
  function getPrompt() { return ${opts.contenteditable ? 'input.innerText' : 'input.value'}; }
  document.getElementById('newchat').addEventListener('click', function () { msgs.innerHTML = ''; window.__newChat = 1; });
  document.getElementById('send').addEventListener('click', function () {
    var p = getPrompt(); if (!p) return;
    var u = document.createElement('div'); u.className = 'msg user'; u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.className = 'msg'; msgs.appendChild(a);
    fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        if (${JSON.stringify(opts.mode || 'json')} === 'sse') {
          var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
          function pump() {
            return reader.read().then(function (ch) {
              if (ch.done) return;
              buf += dec.decode(ch.value, { stream: true });
              var parts = buf.split('\\n\\n'); buf = parts.pop();
              parts.forEach(function (blk) {
                var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
                var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
                if (!data || data === '[DONE]') return;
                try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
              });
              return pump();
            });
          }
          return pump();
        }
        return r.json().then(function (j) {
          var stop = document.createElement('button'); stop.id = 'stop'; stop.textContent = 'Stop'; msgs.appendChild(stop);
          var text = String(j.text || ''); var i = 0;
          var tick = setInterval(function () {
            if (i >= text.length) {
              clearInterval(tick); stop.remove();
              var copy = document.createElement('button'); copy.id = 'copy'; copy.textContent = 'Kopírovat'; msgs.appendChild(copy);
              return;
            }
            a.textContent += text[i]; i++;
          }, 2);
        });
      })
      .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); });
  });
})();
</script></body></html>`;
}

// Falešný web se stavem „pokračovat v generování" (fáze 6): první proud skončí uprostřed odpovědi (bez [DONE])
// a stránka zobrazí tlačítko „Pokračovat ve generování"; klik pošle druhý proud s druhou půlkou. Skutečné
// weby takhle pauzují dlouhé odpovědi – engine musí kliknout pokračování (běžná interakce chatu, ne obcházení
// ochrany) a poskládat OBĚ půlky; dřív vrátil jen první půlku jako hotovou odpověď.
function continueGenPage(ep1, ep2) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat</title></head><body>
<h1>Fake Chat</h1>
<div id="msgs"></div>
<textarea id="prompt" rows="3" placeholder="Napište zprávu..."></textarea>
<button id="send">Odeslat</button>
<button id="newchat">Nový chat</button>
<script>
(function () {
  var input = document.getElementById('prompt');
  var msgs = document.getElementById('msgs');
  var generating = false;
  document.getElementById('newchat').addEventListener('click', function () { msgs.innerHTML = ''; window.__newChat = 1; });
  function pump(r, a, after) {
    var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
    function step() {
      return reader.read().then(function (ch) {
        if (ch.done) return after();
        buf += dec.decode(ch.value, { stream: true });
        var parts = buf.split('\\n\\n'); buf = parts.pop();
        parts.forEach(function (blk) {
          var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
          var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
          if (!data || data === '[DONE]') return;
          try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
        });
        return step();
      });
    }
    return step();
  }
  function fail(e) { generating = false; var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); }
  function sendPart(ep, a, after) {
    fetch(ep, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: input.value }) })
      .then(function (r) { return pump(r, a, after); })
      .catch(fail);
  }
  document.getElementById('send').addEventListener('click', function () {
    if (generating) return;
    var p = input.value; if (!p) return;
    var u = document.createElement('div'); u.className = 'msg user'; u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.className = 'msg'; msgs.appendChild(a);
    generating = true;
    sendPart(${JSON.stringify(ep1)}, a, function () {
      var b = document.createElement('button'); b.id = 'contbtn'; b.textContent = 'Pokračovat ve generování';
      msgs.appendChild(b);
      b.addEventListener('click', function () {
        b.remove(); window.__continued = 1;
        sendPart(${JSON.stringify(ep2)}, a, function () {
          generating = false;
          var copy = document.createElement('button'); copy.id = 'copy'; copy.textContent = 'Kopírovat'; msgs.appendChild(copy);
        });
      });
    });
  });
})();
</script></body></html>`;
}

// Falešný DeepSeek web (fáze 3): DOM podle veřejných userscriptů – textarea s placeholderem obsahujícím
// „DeepSeek“, composer = form, primární tlačítko `.ds-button--primary.ds-button--filled` (během generování
// se změní na stop – SVG cesta „M2 4.88…“), zpráva asistenta `.ds-markdown`, „New chat“ v sidebaru,
// SSE proud na POST /api/v0/chat/chat. Cílem je ověřit adaptér src/webai/providers/deepseek.js, ne živý web.
function deepseekPage(endpoint) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DeepSeek</title></head><body>
<aside><button id="newchat" aria-label="New chat">Nový chat</button></aside>
<div id="msgs"></div>
<form class="composer">
  <textarea placeholder="Msg DeepSeek..." rows="3"></textarea>
  <button type="button" class="ds-button ds-button--primary ds-button--filled" role="button" aria-label="Send">
    <svg viewBox="0 0 24 24"><path d="M12 2l-8 8h5v6h6v-6h5z"></path></svg>
  </button>
</form>
<script>
(function () {
  var input = document.querySelector('textarea');
  var msgs = document.getElementById('msgs');
  var send = document.querySelector('.ds-button--primary.ds-button--filled');
  var generating = false;
  document.getElementById('newchat').addEventListener('click', function () { msgs.innerHTML = ''; window.__newChat = 1; });
  send.addEventListener('click', function () {
    if (generating) return; // během generování je tutéž tlačítko stop – fronta po jednom dotazu ho nevolá
    var p = input.value; if (!p) return;
    var u = document.createElement('div'); u.className = 'msg ds-user'; u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.className = 'ds-markdown'; msgs.appendChild(a);
    input.value = ''; generating = true;
    send.setAttribute('aria-label', 'Stop'); send.querySelector('path').setAttribute('d', 'M2 4.88h20v14.24H2z');
    fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
      .then(function (r) {
        var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
        function finish() {
          generating = false;
          send.setAttribute('aria-label', 'Send'); send.querySelector('path').setAttribute('d', 'M12 2l-8 8h5v6h6v-6h5z');
          var copy = document.createElement('button'); copy.className = 'copy'; copy.textContent = 'Kopírovat'; msgs.appendChild(copy);
        }
        function pump() {
          return reader.read().then(function (ch) {
            if (ch.done) return finish();
            buf += dec.decode(ch.value, { stream: true });
            var parts = buf.split('\\n\\n'); buf = parts.pop();
            parts.forEach(function (blk) {
              var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
              var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
              if (!data || data === '[DONE]') return;
              try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
            });
            return pump();
          });
        }
        return pump().catch(finish);
      })
      .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); });
  });
})();
</script></body></html>`;
}

// Falešný Kimi web (fáze 5): DOM podle veřejných userscriptů – contenteditable `.chat-input-editor`,
// odesílání `.send-button-container:not(.disabled) .send-button` (během generování má container třídu
// .disabled), zpráva asistenta `.segment-assistant`, SSE proud. Cílem je ověřit adaptér
// src/webai/providers/kimi.js, ne živý web.
function kimiPage(endpoint) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Kimi</title></head><body>
<aside><button id="newchat" aria-label="New chat">Nový chat</button></aside>
<div id="msgs"></div>
<div class="chat-input-editor" contenteditable="true" style="white-space: pre-wrap"></div>
<div class="send-button-container"><button type="button" class="send-button" aria-label="Send">Odeslat</button></div>
<script>
(function () {
  var input = document.querySelector('.chat-input-editor');
  var msgs = document.getElementById('msgs');
  var container = document.querySelector('.send-button-container');
  var send = document.querySelector('.send-button');
  var generating = false;
  document.getElementById('newchat').addEventListener('click', function () { msgs.innerHTML = ''; window.__newChat = 1; });
  send.addEventListener('click', function () {
    if (generating) return;
    var p = input.innerText; if (!p) return;
    var u = document.createElement('div'); u.className = 'segment-user'; u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.className = 'segment-assistant'; msgs.appendChild(a);
    input.innerText = ''; generating = true; container.classList.add('disabled');
    fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
      .then(function (r) {
        var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
        function finish() {
          generating = false; container.classList.remove('disabled');
          var copy = document.createElement('button'); copy.className = 'copy'; copy.textContent = 'Kopírovat'; msgs.appendChild(copy);
        }
        function pump() {
          return reader.read().then(function (ch) {
            if (ch.done) return finish();
            buf += dec.decode(ch.value, { stream: true });
            var parts = buf.split('\\n\\n'); buf = parts.pop();
            parts.forEach(function (blk) {
              var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
              var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
              if (!data || data === '[DONE]') return;
              try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
            });
            return pump();
          });
        }
        return pump().catch(finish);
      })
      .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); generating = false; container.classList.remove('disabled'); });
  });
})();
</script></body></html>`;
}

// Falešný ChatGPT web (fáze 5, kolo 10): DOM podle veřejných zdrojů – textarea[name="prompt-textarea"],
// tlačítko [data-testid="send-button"] (během generování zakázané + objeví se [data-testid="stop-button"]),
// zpráva asistenta [data-message-author-role="assistant"], „New chat“ odkaz v sidebaru, SSE proud na
// POST /backend-api/conversation ve tvaru message.content.parts (kumulativní). Cílem je ověřit adaptér
// src/webai/providers/chatgpt.js, ne živý web.
function chatgptPage(endpoint) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>ChatGPT</title></head><body>
<aside><a id="newchat" data-testid="create-new-chat-button" aria-label="New chat">Nový chat</a></aside>
<div id="msgs"></div>
<div class="composer">
  <textarea name="prompt-textarea" rows="3" placeholder="Msg ChatGPT..."></textarea>
  <button type="button" data-testid="send-button" aria-label="Send prompt">Odeslat</button>
</div>
<script>
(function () {
  var input = document.querySelector('textarea[name="prompt-textarea"]');
  var msgs = document.getElementById('msgs');
  var send = document.querySelector('[data-testid="send-button"]');
  var generating = false;
  document.getElementById('newchat').addEventListener('click', function () { msgs.innerHTML = ''; window.__newChat = 1; });
  send.addEventListener('click', function () {
    if (generating) return; // během generování slouží stop – fronta po jednom dotazu send nevolá
    var p = input.value; if (!p) return;
    var u = document.createElement('div'); u.setAttribute('data-message-author-role', 'user'); u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.setAttribute('data-message-author-role', 'assistant'); msgs.appendChild(a);
    input.value = ''; generating = true;
    // Živý web mění send na stop; fake ponechává send enabled (stejně jako deepseek/kimi fake), aby kontrola
    // zastaralých výběry nezávodila s koncepcí proudu – stop tlačítko při generování přibývá/odestavuje.
    var stop = document.createElement('button'); stop.setAttribute('data-testid', 'stop-button'); stop.setAttribute('aria-label', 'Stop'); stop.textContent = 'Stop';
    document.querySelector('.composer').appendChild(stop);
    fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
      .then(function (r) {
        var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
        function finish() {
          generating = false; stop.remove();
          var copy = document.createElement('button'); copy.className = 'copy'; copy.textContent = 'Kopírovat'; msgs.appendChild(copy);
        }
        function pump() {
          return reader.read().then(function (ch) {
            if (ch.done) return finish();
            buf += dec.decode(ch.value, { stream: true });
            var parts = buf.split('\\n\\n'); buf = parts.pop();
            parts.forEach(function (blk) {
              var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
              var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
              if (!data || data === '[DONE]') return;
              try {
                var j = JSON.parse(data);
                if (j.message && j.message.content && j.message.content.parts) { a.textContent = j.message.content.parts.join(''); }
                else if (typeof j.delta === 'string') { a.textContent += j.delta; }
              } catch (e) {}
            });
            return pump();
          });
        }
        return pump().catch(finish);
      })
      .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); generating = false; });
  });
})();
</script></body></html>`;
}

// Falešný web s cookies bannerem (fáze 6): overlay s „Přijmout" blokuje odesílání, dokud ho člověk (ne engine)
// nezavře. Skutečné weby banner vykreslí přes composer → klik na „Odeslat" mimo tlačítko; fake blokuje v handleru.
function cookieBannerPage(endpoint) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat</title></head><body>
<h1>Fake Chat</h1>
<div id="msgs"></div>
<div class="composer-wrap">
  <textarea id="prompt" rows="3" placeholder="Napište zprávu..."></textarea>
  <button id="send" type="button">Odeslat</button>
</div>
<div id="cookiebar" style="position:fixed;bottom:0;left:0;right:0;background:#222;color:#fff;padding:12px">
  Tenhle web používá cookies. <button id="cookieok" type="button">Přijmout</button>
</div>
<script>
(function () {
  var input = document.getElementById('prompt');
  var msgs = document.getElementById('msgs');
  var banner = function () { return document.getElementById('cookiebar'); };
  document.getElementById('cookieok').addEventListener('click', function () {
    banner().remove(); window.__cookieAccepted = 1;
  });
  function submit() {
    if (banner()) return; // overlay blokuje dokud člověk nepřijme cookies
    var p = input.value; if (!p) return;
    var u = document.createElement('div'); u.className = 'msg user'; u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.className = 'msg'; msgs.appendChild(a);
    fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
      .then(function (r) {
        var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
        function pump() {
          return reader.read().then(function (ch) {
            if (ch.done) return;
            buf += dec.decode(ch.value, { stream: true });
            var parts = buf.split('\\n\\n'); buf = parts.pop();
            parts.forEach(function (blk) {
              var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
              var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
              if (!data || data === '[DONE]') return;
              try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
            });
            return pump();
          });
        }
        return pump();
      })
      .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); });
  }
  document.getElementById('send').addEventListener('click', submit);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } });
})();
</script></body></html>`;
}

// Falešný web s vyskakovacím oknem (fáze 6, kolo 13): modál (nová funkce / „stáhnout aplikaci") se zobrazí
// při načtení a blokuje odesílání, dokud ho člověk (ne engine) nezavře tlačítkem „Zavřít". closeDelayMs =
// tlačítko zavření je prvních X ms zakázané (interstitialy „Přeskočit za 5 s") – engine musí okno zavřít
// i po odeslání (retry ve smyčce) a DOM záloha nesmí vrátit text GUI stránky jako odpověď.
function popupPage(endpoint, opts = {}) {
  const delay = opts.closeDelayMs || 0;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat</title></head><body>
<h1>Fake Chat</h1>
<div id="msgs"></div>
<textarea id="prompt" rows="3" placeholder="Napište zprávu..."></textarea>
<button id="send">Odeslat</button>
<button id="newchat">Nový chat</button>
<div id="promopop" class="popup-overlay" role="dialog" style="position:fixed;inset:0;background:rgba(0,0,0,.45)">
  <div class="popup-box" style="background:#fff;padding:20px;margin:120px auto;max-width:420px">
    <p>Nová funkce je tady! Stáhněte si aplikaci.</p>
    <button id="popupdl">Stáhnout</button>
    <button id="popupclose"${delay ? ' disabled' : ''}>Zavřít</button>
  </div>
</div>
<script>
(function () {
  var input = document.getElementById('prompt');
  var msgs = document.getElementById('msgs');
  var pop = document.getElementById('promopop');
  var closeBtn = document.getElementById('popupclose');
  ${delay ? `setTimeout(function () { closeBtn.disabled = false; }, ${delay});` : ''}
  document.getElementById('newchat').addEventListener('click', function () { msgs.innerHTML = ''; window.__newChat = 1; });
  closeBtn.addEventListener('click', function () { pop.remove(); window.__popupClosed = 1; });
  document.getElementById('popupdl').addEventListener('click', function () { window.__popupDl = 1; });
  document.getElementById('send').addEventListener('click', function () {
    if (document.getElementById('promopop')) return; // modál blokuje, dokud člověk nezavře okno
    var p = input.value; if (!p) return;
    var u = document.createElement('div'); u.className = 'msg user'; u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.className = 'msg'; msgs.appendChild(a);
    fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
      .then(function (r) {
        var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
        function pump() {
          return reader.read().then(function (ch) {
            if (ch.done) return;
            buf += dec.decode(ch.value, { stream: true });
            var parts = buf.split('\\n\\n'); buf = parts.pop();
            parts.forEach(function (blk) {
              var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
              var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
              if (!data || data === '[DONE]') return;
              try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
            });
            return pump();
          });
        }
        return pump();
      })
      .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); });
  });
})();
</script></body></html>`;
}

// Falešný web s double-send hrozbou (fáze 6, kolo 14): web přijme odeslání (user bublina v DOM okamžitě,
// optimistic UI), ale fetch issueje až za postDelayMs (pomalý proxy / pomalé client-side zpracování – CDP
// dlouho nevidí žádný POST). O popupAfterMs se zobrazí vyskakovací okno s povoleným tlačítkem Zavřít.
// Bez DOM kontroly engine usoudí „0 POSTů = neodesláno", zavře okno a odešle znovu → server přijme 2× stejný
// dotaz (double-send = 2× quota). S kontrolou: zpráva v DOM = odeslání už běží → žádný retry → 1 POST.
function doubleSendPage(endpoint, opts = {}) {
  const postDelayMs = opts.postDelayMs || 3000;
  const popupAfterMs = opts.popupAfterMs == null ? 800 : opts.popupAfterMs;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat</title></head><body>
<h1>Fake Chat</h1>
<div id="msgs"></div>
<textarea id="prompt" rows="3" placeholder="Napište zprávu..."></textarea>
<button id="send">Odeslat</button>
<button id="newchat">Nový chat</button>
<script>
(function () {
  var input = document.getElementById('prompt');
  var msgs = document.getElementById('msgs');
  window.__sendClicks = 0;
  document.getElementById('newchat').addEventListener('click', function () { msgs.innerHTML = ''; window.__newChat = 1; });
  document.getElementById('send').addEventListener('click', function () {
    window.__sendClicks++;
    var p = input.value; if (!p) return;
    var u = document.createElement('div'); u.className = 'msg user'; u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.className = 'msg'; msgs.appendChild(a);
    setTimeout(function () {
      var pop = document.createElement('div');
      pop.id = 'promopop'; pop.className = 'popup-overlay'; pop.setAttribute('role', 'dialog');
      pop.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45)';
      pop.innerHTML = '<div class="popup-box" style="background:#fff;padding:20px;margin:120px auto;max-width:420px"><p>Nová funkce je tady!</p><button id="popupclose">Zavřít</button></div>';
      document.body.appendChild(pop);
      document.getElementById('popupclose').addEventListener('click', function () { pop.remove(); window.__popupClosed = 1; });
    }, ${popupAfterMs});
    setTimeout(function () {
      fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
        .then(function (r) {
          var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
          function pump() {
            return reader.read().then(function (ch) {
              if (ch.done) return;
              buf += dec.decode(ch.value, { stream: true });
              var parts = buf.split('\\n\\n'); buf = parts.pop();
              parts.forEach(function (blk) {
                var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
                var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
                if (!data || data === '[DONE]') return;
                try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
              });
              return pump();
            });
          }
          return pump();
        })
        .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); });
    }, ${postDelayMs});
  });
})();
</script></body></html>`;
}

// Falešný DeepSeek se ZMĚNĚNÝM vzhledem (fáze 6, „nový obal"): placeholder, třídy i struktura composeru jsou
// jiné → primární výběry adaptérů selžou, jádro se musí samo opravit (záložní výběry, textové tlačítko)
// a příznak „výběry zastaraly" (stale=true) musí být vidět.
function deepseekRestylePage(endpoint) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>DeepSeek</title></head><body>
<aside><button id="sidebar-new-v2" class="newchat-v2">Nový chat</button></aside>
<div id="msgs"></div>
<div class="composer-wrap">
  <textarea placeholder="Zpráva…" rows="3"></textarea>
  <button type="button" class="btn-primary-v2">Odeslat</button>
</div>
<script>
(function () {
  var input = document.querySelector('textarea');
  var msgs = document.getElementById('msgs');
  var send = document.querySelector('.btn-primary-v2');
  var generating = false;
  send.addEventListener('click', function () {
    if (generating) return;
    var p = input.value; if (!p) return;
    var u = document.createElement('div'); u.className = 'msg ds-user'; u.textContent = p; msgs.appendChild(u);
    var a = document.createElement('div'); a.className = 'answer-box'; msgs.appendChild(a);
    input.value = ''; generating = true;
    fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
      .then(function (r) {
        var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
        function finish() { generating = false; }
        function pump() {
          return reader.read().then(function (ch) {
            if (ch.done) return finish();
            buf += dec.decode(ch.value, { stream: true });
            var parts = buf.split('\\n\\n'); buf = parts.pop();
            parts.forEach(function (blk) {
              var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
              var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
              if (!data || data === '[DONE]') return;
              try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
            });
            return pump();
          });
        }
        return pump().catch(finish);
      })
      .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); generating = false; });
  });
})();
</script></body></html>`;
}

// Falešný web s interstitialní zdí (fáze 6, kolo 18): chat v DOM neexistuje, dokud se neprojde zdí
// („Pokračovat do chatu"; skipMs > 0 = odpočítávané „Přeskočit za X s", zakázané prvních skipMs). Engine
// musí počkat a projít zdí (klik na průchod je běžná interakce, ne obcházení ochrany); dřív nenašel pole
// a hlásil okamžitě stale-selectors, i když služba za sekundu pustila do chatu.
function gatePage(endpoint, opts = {}) {
  const skipMs = opts.skipMs || 0;
  const label = skipMs ? 'Přeskočit za ' + Math.ceil(skipMs / 1000) + ' s' : 'Pokračovat do chatu';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat</title></head><body>
<div id="gate" style="position:fixed;inset:0;background:#fff;display:flex;align-items:center;justify-content:center;flex-direction:column">
  <h1>Fake Chat</h1>
  <p>Před chatem je krátká přestávka.</p>
  <button id="gatebtn"${skipMs ? ' disabled' : ''}>${label}</button>
</div>
<div id="chatroot"></div>
<script>
(function () {
  var gate = document.getElementById('gate');
  var btn = document.getElementById('gatebtn');
  ${skipMs ? `var left = Math.ceil(${skipMs} / 1000);
  var iv = setInterval(function () { left--; if (left <= 0) { clearInterval(iv); btn.disabled = false; btn.textContent = 'Přeskočit'; } else { btn.textContent = 'Přeskočit za ' + left + ' s'; } }, 1000);` : ''}
  function enter() {
    window.__gatePassed = 1;
    gate.remove();
    document.getElementById('chatroot').innerHTML = '<h1>Fake Chat</h1><div id="msgs"></div>' +
      '<textarea id="prompt" rows="3" placeholder="Napište zprávu..."></textarea>' +
      '<button id="send">Odeslat</button><button id="newchat">Nový chat</button>';
    var input = document.getElementById('prompt');
    var msgs = document.getElementById('msgs');
    document.getElementById('newchat').addEventListener('click', function () { msgs.innerHTML = ''; window.__newChat = 1; });
    document.getElementById('send').addEventListener('click', function () {
      var p = input.value; if (!p) return;
      var u = document.createElement('div'); u.className = 'msg user'; u.textContent = p; msgs.appendChild(u);
      var a = document.createElement('div'); a.className = 'msg'; msgs.appendChild(a);
      fetch(${JSON.stringify(endpoint)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: p }) })
        .then(function (r) {
          var reader = r.body.getReader(); var dec = new TextDecoder(); var buf = '';
          function pump() {
            return reader.read().then(function (ch) {
              if (ch.done) return;
              buf += dec.decode(ch.value, { stream: true });
              var parts = buf.split('\\n\\n'); buf = parts.pop();
              parts.forEach(function (blk) {
                var lines = blk.split('\\n').filter(function (l) { return l.indexOf('data:') === 0; });
                var data = lines.map(function (l) { return l.slice(5).replace(/^ /, ''); }).join('\\n');
                if (!data || data === '[DONE]') return;
                try { var j = JSON.parse(data); if (typeof j.delta === 'string') a.textContent += j.delta; } catch (e) {}
              });
              return pump();
            });
          }
          return pump();
        })
        .catch(function (e) { var d = document.createElement('div'); d.textContent = 'Chyba: ' + e.message; msgs.appendChild(d); });
    });
  }
  btn.addEventListener('click', function () { if (!btn.disabled) enter(); });
})();
</script></body></html>`;
}

const PAGES = {
  '/sse': chatPage('/api/chat-sse', { mode: 'sse' }),
  '/markdown': chatPage('/api/chat-markdown', { mode: 'sse' }),
  '/long': chatPage('/api/chat-long', { mode: 'sse' }),
  '/typing': chatPage('/api/chat-fast', { mode: 'json' }),
  '/stale': chatPage('/api/chat-sse', { mode: 'sse', contenteditable: true }),
  '/slowstream': chatPage('/api/chat-slow', { mode: 'sse' }),
  '/continuegen': continueGenPage('/api/chat-part1', '/api/chat-part2'),
  '/popup': popupPage('/api/chat-popup'),
  '/popupdelay': popupPage('/api/chat-popupdelay', { closeDelayMs: 1200 }),
  // Fáze 6 (kolo 18): interstitial po odeslání s dlouhým odpočtem (tlačítko „Zavřít" zakázané 2,6 s) –
  // jednorázový retry ve 1,5 s nestačí, engine musí pokusy o zavření opakovat.
  '/popuplate': popupPage('/api/chat-popuplate', { closeDelayMs: 2600 }),
  // Fáze 6 (kolo 18): zeď před chatem (chat v DOM chybí) – /gatecount s odpočítávaným zakázaným tlačítkem.
  '/gate': gatePage('/api/chat-gate'),
  '/gatecount': gatePage('/api/chat-gatecount', { skipMs: 2800 }),
  '/doublesend': doubleSendPage('/api/chat-doublesend'),
  // Fáze 6 (kolo 19): rozbité výběry vstupu – pasty (skrytý read-only, zakázaný, hledací) před chatovým
  // komposerem. Engine si musí správný komposer vybrat (použitelnost + popisek), ne první match v DOM.
  '/wronginput': chatPage('/api/chat-wronginput', { mode: 'sse', trapHtml: '<textarea id="trap" readonly style="display:none"></textarea>' }),
  '/wronginput2': chatPage('/api/chat-wronginput2', { mode: 'sse', contenteditable: true, trapHtml: '<textarea id="trap" disabled></textarea>' }),
  '/wronginput3': chatPage('/api/chat-wronginput3', { mode: 'sse', trapHtml: '<textarea id="search" rows="1" placeholder="Hledat ve webu"></textarea>' }),
  // Fáze 6 (kolo 16): délka promptu – stránka bez limitu (měření vložení ~30k znaků) a služba s limitem
  // délky (odmítne prompt delší než PROMPT_LIMIT_CHARS: HTTP 413, popř. 400 s hláškou o délce).
  '/longprompt': chatPage('/api/chat-longprompt', { mode: 'sse' }),
  '/promptlimit': chatPage('/api/promptlimit', { mode: 'sse' }),
  '/promptlimit400': chatPage('/api/promptlimit400', { mode: 'sse' }),
  // Fáze 6 (kolo 17): stejný limit délky jako /promptlimit, ale pro test automatického zkrácení promptu
  // (adaptér hlásí promptLimit → engine zkrácí před odesláním → služba přijme).
  '/promptfit': chatPage('/api/chat-promptfit', { mode: 'sse' }),
  '/cookiebanner': cookieBannerPage('/api/chat-cookie'),
  '/deepseek-restyle': deepseekRestylePage('/api/v0/chat/chat'),
  '/limit429': chatPage('/api/chat-429', { mode: 'json' }),
  '/deepseek': deepseekPage('/api/v0/chat/chat'),
  '/kimi': kimiPage('/api/kimi/chat'),
  '/chatgpt': chatgptPage('/backend-api/conversation'),
  // Email-first zeď (1. krok bez password pole) – ověřuje vlastní loginSelectors adaptérů ChatGPT.
  '/chatgpt-login': `<!doctype html><html><head><meta charset="utf-8"><title>ChatGPT – přihlášení</title></head><body>
<h1>Přihlásit se</h1><input type="email" id="email" placeholder="E-mail"><button data-testid="login-button" id="login">Pokračovat</button></body></html>`,
  '/kimi-login': `<!doctype html><html><head><meta charset="utf-8"><title>Kimi – přihlášení</title></head><body>
<h1>Přihlásit se</h1><input type="email" id="email" placeholder="E-mail"><input type="password" id="pw" placeholder="Heslo"><button id="login">Přihlásit</button></body></html>`,
  '/deepseek-login': `<!doctype html><html><head><meta charset="utf-8"><title>DeepSeek – přihlášení</title></head><body>
<h1>Přihlásit se</h1><input type="email" id="email" placeholder="E-mail"><input type="password" id="pw" placeholder="Heslo"><button id="login">Přihlásit</button></body></html>`,
  // přihlášení až po odeslání (skutečná Kimi bez účtu) + cookies, kde jde nepovinné odmítnout
  '/login-after': `<!doctype html><html><head><meta charset="utf-8"><title>Fake</title></head><body><div id="cookie-bar"><button onclick="window.__cookies='prijato';this.parentNode.remove()">Přijmout všechny</button><button onclick="window.__cookies='odmitnuto';this.parentNode.remove()">Odmítnout nepovinné</button></div>
<textarea id="prompt"></textarea><button id="send" onclick="setTimeout(function(){document.title='cookies:'+window.__cookies;document.body.insertAdjacentHTML('beforeend','<div role=dialog><input type=password><button>Přihlásit</button></div>')},400)">Odeslat</button></body></html>`,
  // stránka se až po chvíli změní na přihlášení (skutečný DeepSeek)
  '/login-late': `<!doctype html><html><head><meta charset="utf-8"><title>Fake</title></head><body><div id="nic"></div><script>setTimeout(function(){document.body.innerHTML='<input type="text" readonly><input type="password">'},900)</script></body></html>`,
  '/login': `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat – přihlášení</title></head><body>
<h1>Přihlásit se</h1><input type="password" id="pw" placeholder="Heslo"><button id="login">Přihlásit</button></body></html>`,
  '/captcha': `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat</title></head><body>
<h1>Fake Chat</h1><iframe src="/fake-recaptcha/anchor" title="recaptcha"></iframe></body></html>`,
  '/limit-pre': `<!doctype html><html><head><meta charset="utf-8"><title>Fake Chat</title></head><body>
<h1>Fake Chat</h1><p>Účet: denní limit dosažen. Zkus to zítra.</p></body></html>`,
  '/fake-recaptcha/anchor': `<!doctype html><html><body>anchor</body></html>`,
};

// „pokračovat v generování": odpověď se pošle ve dvou puckách – první bez [DONE] (proud skončí uprostřed),
// druhá s [DONE]. Engine musí obě poskládat do celé odpovědi.
const CONT_SPLIT = Math.floor(ANSWER_SSE.length / 2);
const ANSWERS = { '/api/chat-sse': ANSWER_SSE, '/api/chat-markdown': ANSWER_SSE, '/api/chat-long': ANSWER_LONG, '/api/chat-fast': ANSWER_TYPING, '/api/chat-slow': ANSWER_SSE, '/api/chat-cookie': ANSWER_SSE, '/api/chat-popup': ANSWER_SSE, '/api/chat-popupdelay': ANSWER_SSE, '/api/chat-popuplate': ANSWER_SSE, '/api/chat-gate': ANSWER_SSE, '/api/chat-gatecount': ANSWER_SSE, '/api/chat-doublesend': ANSWER_SSE, '/api/v0/chat/chat': ANSWER_SSE, '/api/kimi/chat': ANSWER_SSE, '/backend-api/conversation': ANSWER_SSE, '/api/chat-part1': ANSWER_SSE, '/api/chat-part2': ANSWER_SSE, '/api/chat-longprompt': ANSWER_SSE, '/api/promptlimit': ANSWER_SSE, '/api/promptlimit400': ANSWER_SSE, '/api/chat-promptfit': ANSWER_SSE, '/api/chat-wronginput': ANSWER_SSE, '/api/chat-wronginput2': ANSWER_SSE, '/api/chat-wronginput3': ANSWER_SSE };

/** Spustí falešné weby; vrací { origin, server, stats, answers }. stats: { posts: {cesta: počet}, prompts: {cesta: poslední prompt}, pages: {cesta: počet zobrazení} }. */
async function startFake() {
  const stats = { posts: {}, prompts: {}, pages: {} };
  const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (req.method === 'POST' && ANSWERS[u]) {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        stats.posts[u] = (stats.posts[u] || 0) + 1;
        let prompt = '';
        try { prompt = String((JSON.parse(body || '{}') || {}).prompt || ''); } catch {}
        stats.prompts[u] = prompt;
        if (u === '/api/chat-long') return sseWrite(res, ANSWERS[u], 500, 2);
        if (u === '/api/chat-slow') return sseWriteSlow(res, ANSWERS[u], { startDelayMs: 3000, pauseAfter: 60, pauseMs: 1200 });
        if (u === '/api/chat-cookie') return sseWrite(res, ANSWERS[u], 4, 12);
        if (u === '/api/chat-popup' || u === '/api/chat-popupdelay' || u === '/api/chat-popuplate') return sseWrite(res, ANSWERS[u], 4, 12);
        if (u === '/api/chat-part1') return sseWriteRange(res, ANSWER_SSE, 0, CONT_SPLIT, 4, 12, false); // střed odpovědi, bez [DONE]
        if (u === '/api/chat-part2') return sseWriteRange(res, ANSWER_SSE, CONT_SPLIT, ANSWER_SSE.length, 4, 12, true);
        if (u === '/backend-api/conversation') return sseWriteCumulative(res, ANSWERS[u], 4, 12);
        // Fáze 6 (kolo 16): limit délky promptu – přebytečný prompt se odmítne ještě před modelem.
        // 413 = typické „Payload Too Large"; 400 varianta = služby, které délku hlásí jako 400 s textem.
        if (u === '/api/promptlimit' || u === '/api/promptlimit400') {
          if (prompt.length > PROMPT_LIMIT_CHARS) {
            const st = u === '/api/promptlimit400' ? 400 : 413;
            res.writeHead(st, { 'content-type': 'application/json; charset=utf-8' });
            return res.end(JSON.stringify({ error: { message: 'Prompt is too long: maximum ' + PROMPT_LIMIT_CHARS + ' characters.' } }));
          }
          return sseWrite(res, ANSWERS[u], 4, 12);
        }
        if (u === '/api/chat-promptfit') {
          if (prompt.length > PROMPT_LIMIT_CHARS) {
            res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
            return res.end(JSON.stringify({ error: { message: 'Prompt is too long: maximum ' + PROMPT_LIMIT_CHARS + ' characters.' } }));
          }
          return sseWrite(res, ANSWERS[u], 4, 12);
        }
        if (u === '/api/chat-sse' || u === '/api/chat-markdown' || u === '/api/v0/chat/chat' || u === '/api/kimi/chat' || u === '/api/chat-doublesend' || u === '/api/chat-longprompt' || u === '/api/chat-gate' || u === '/api/chat-gatecount' || u === '/api/chat-wronginput' || u === '/api/chat-wronginput2' || u === '/api/chat-wronginput3') return sseWrite(res, ANSWERS[u], 4, 12);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ text: ANSWERS[u] }));
      });
      return;
    }
    if (req.method === 'POST' && u === '/api/chat-429') {
      stats.posts[u] = (stats.posts[u] || 0) + 1;
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '3600' });
      return res.end(JSON.stringify({ error: { message: 'Rate limit reached. Zkus to zítra.' } }));
    }
    if (PAGES[u]) {
      stats.pages[u] = (stats.pages[u] || 0) + 1;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(PAGES[u]);
    }
    res.writeHead(404); res.end('nope');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, server, stats, answers: ANSWERS };
}

module.exports = { startFake, ANSWER_SSE, ANSWER_LONG, ANSWER_TYPING };