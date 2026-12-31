// IT 66 (focus #1 soudu IT 65, open item #5): větev pendingAsks v CELÉ appce end-to-end. Dosud dokázána jen
// smlouva událostí na skutečném OpenCode serveru (test/oc-asks-busy.js) a predikát v blankRecovery – vazba
// v běžící Electron appce (SSE main.js → ocPendingAsks → recoverBlank) nebyla otestovaná. Tady: fake
// poskytovatel (žádný skutečný model, 0 klíčů pro chat) v konfiguraci OpenCode appky → model zavolá nástroj
// question → question.asked → main.js krmením /global/event zvětší ocPendingAsks. Stránka uměle nemocná
// (about:blank přes CDP, nebo ASKS_MODE=blank = stín getteru innerText na body → probe hlídače vidí text=0
// → větev „prázdná", IT 70; samotné innerHTML='' nestačí – preload ji reinjectuje viz níže) → hlídač
// po práhu větve zkusí obnovu → MUSÍ být zablokován (log „prázdné okno, ale běží
// relace → bez obnovy … (model čeká na odpověď/povolení: 1×)", žádný reload ani restart serveru) → reject
// žádosti → pendingAsks=0 → v dalším tiku obnova proběhne („znovu načíst stránku"). Tím je dokázána celá
// vazba SSE → signál → obnova v živé appce (režim IT 61 run4: restart 18:29:57Z zabil fetch visící na otázce).
//   APP_EXE=none node test/app-asks.js   (EVIDENCE_DIR=<složka> = zkopíruj logy appky před úklidem)
//   APP_EXE=none ASKS_MODE=blank node test/app-asks.js   (IT 70: větev „prázdná" – stín innerText, text=0)
//   APP_EXE=none ASKS_MODE=hidden node test/app-asks.js  (IT 96: production-plausible prázdná stránka – CSS
//   display:none na obsah (skutečný DOM stav, ne stín getteru) + diagnostika, co se na innerText podílí)
//   APP_EXE=none ASKS_BLOCK_S=75 node test/app-asks.js   (IT 72: po potvrzení blokace drží stránku nemocnou
//   dalších 75 s a počítá řádky bloků v logu – měření objemu logu při dlouhé blokaci, focus #3 soudu IT 70)
// IT 78 (focus #1 soudu IT 77): fake OmniRoute profil (makeReplica fakeOmni) – replika nekopíruje reálná data
//   → OmniRoute startuje čerstvý bez poskytovatelů, závod nemá kandidáty → label bloku deterministický
//   (jen pendingAsks, bez race-label šumu) a 0 skutečných volání na modely (cavejt IT 70/75/77 pryč).
//   Katalog OmniRoute je prázdný (0 povolených poskytovatelů) → waitOmniCatalog ho od IT 81 nečeká
//   (predikát catalogWorthWaiting v src/blankRecovery.js; dřív 60 s polling → „nepřipraven ani po 60 s").
// IT 79 (focus #2 soudu IT 77): ASKS_SSE_DROP=1 – nucený disconnect SSE streamu za běhu (hook
//   CZEK_TEST_DROP_SSE v main.js: stream končí, server žije) → end-to-end rebuild pendingAsks (IT 68)
//   v živé appce + lastCwd=work (projektem appky je temp adresář → refetch ?directory=ocCwd() najde
//   žádost ve stejném instance; SSE reconnect přirozeně 0× v 6/5/5 bězích IT 75/77/78, čekat nelze).
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { makeReplica, launch, killTree } = require('./app-replica');
const cdp = require('./app-cdp');

const OC_PORT = Number(process.env.REPLICA_OC_PORT) || require('./app-replica').ownPort(44100);
const EV = process.env.EVIDENCE_DIR || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const scrub = (t) => String(t).replace(/(sk-or-v1-|nvapi-|gsk_|hf_|ghp_|AIza)[A-Za-z0-9_-]+/g, 'sk-***');

function readLog(rep) {
  const dir = path.join(rep.ud, 'logs');
  let out = '';
  try { for (const f of fs.readdirSync(dir)) { if (!f.endsWith('.jsonl') || f === 'guard.jsonl') continue; out += fs.readFileSync(path.join(dir, f), 'utf8'); } } catch {}
  return out;
}

(async () => {
  // fake poskytovatel: první volání → tool_calls question; po tool结果 → plain text (relace doběhne po rejectu)
  let asked = 0;
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const url = req.url.split('?')[0];
      if (req.method === 'GET' && url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ object: 'list', data: [{ id: 'a', object: 'model', owned_by: 'x', context_length: 131072, max_output_tokens: 8000 }] })); }
      let j = {}; try { j = JSON.parse(b || '{}'); } catch {}
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model || 'a', choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const msgs = j.messages || [];
      const last = msgs[msgs.length - 1];
      if (last && last.role === 'tool') return res.end(ch({ role: 'assistant', content: 'done' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
      asked++;
      const args = { questions: [{ question: 'Which color do you prefer?', header: 'Color', options: [{ label: 'Red', description: 'warm' }, { label: 'Blue', description: 'cold' }], multiple: false }] };
      res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_q' + asked, type: 'function', function: { name: 'question', arguments: JSON.stringify(args) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));

  // IT 79: work před replikou – ASKS_SSE_DROP=1 potřebuje lastCwd=work už při startu (ocCwd() appky)
  const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-asks-proj-')));
  const sseDrop = process.env.ASKS_SSE_DROP === '1';
  const rep = makeReplica({ ocPort: OC_PORT, sessions: false, uiState: false, fakeOmni: true, lastCwd: sseDrop ? work : undefined });
  rep.env.CZEK_FULL_LOG = '1';
  if (sseDrop) rep.env.CZEK_TEST_DROP_SSE = path.join(rep.base, 'sse-drop');
  // fake poskytovatel do konfigurace OpenCode – appka při startu píše konfiguraci sloučením (writeConfig
  // merge), cizí poskytovatele nezahazuje (maže jen „zdarma"), takže fake poskytova…zůstane
  const cfgDir = path.join(rep.env.XDG_CONFIG_HOME, 'opencode'); fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'opencode.json'), JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    provider: { fake: { npm: '@ai-sdk/openai-compatible', name: 'fake', options: { baseURL: `http://127.0.0.1:${up.address().port}/v1`, apiKey: 'k' }, models: { a: { name: 'a', tool_call: true, limit: { context: 131072, output: 8000 } } } } },
  }, null, 2));
  const t0 = Date.now(); const s = () => Math.round((Date.now() - t0) / 1000);
  const child = launch(rep);
  const u = `http://127.0.0.1:${OC_PORT}`; const q = '?directory=' + encodeURIComponent(work);
  const fail = async (msg) => {
    console.error(scrub(readLog(rep)).slice(-1500));
    assert.fail(msg);
  };
  try {
    // 1) okno OpenCode
    let ok = false;
    for (let i = 0; i < 300 && !ok; i++) { ok = !!(await cdp.page(rep.cdpPort, `127.0.0.1:${OC_PORT}`)); if (!ok) await wait(1000); }
    if (!ok) await fail('OpenCode window did not appear');
    console.log(`${s()} s: okno OpenCode`);
    // konfigurace po startu appky – fake poskytovatel musí přežít sloučení
    let cfgTxt = ''; try { cfgTxt = fs.readFileSync(path.join(cfgDir, 'opencode.json'), 'utf8'); } catch {}
    if (!/"fake"/.test(cfgTxt)) await fail('fake poskytovatel zmizel z konfigurace po startu appky');
    // 2) relace + zpráva s falešným modelem → tool call question (fire-and-forget: fetch visí na otázce)
    const sess = await (await fetch(u + '/session' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    fetch(u + `/session/${sess.id}/message` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: { providerID: 'fake', modelID: 'a' }, parts: [{ type: 'text', text: 'Ask the user a question.' }] }), signal: AbortSignal.timeout(300000) }).catch(() => {});
    // 3) nevyřízená žádost: primárně přes /question serveru appky, zálojně z logu (question.asked)
    let qid = null;
    for (let i = 0; i < 120 && !qid; i++) {
      await wait(1000);
      try {
        const r = await fetch(u + '/question' + q); const arr = await r.json();
        const list = Array.isArray(arr) ? arr : (arr && arr.data) || [];
        if (list.length) qid = list[0].id;
      } catch {}
      if (!qid) { const m = /"question\.asked"[^}]*?"id"\s*:\s*"(que_[^"]+)"/.exec(readLog(rep)); if (m) qid = m[1]; }
    }
    if (!qid) await fail(`question.asked nepřijala (fake server zavolání: ${asked}, /question prázdný) – žádost musí vzniknout`);
    console.log(`${s()} s: nevyřízená žádost ${qid} (model čeká na odpověď uživatele)`);
    // The global stream should also surface the pending question in the correct
    // sidebar row, even when the user has a different project open.
    let waiting = false;
    for (let i = 0; i < 40 && !waiting; i++) {
      const row = `[data-czek-chat-id="${sess.id}"] [data-cw-state="waiting"]`;
      waiting = await cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, `!!document.querySelector(${JSON.stringify(row)})`).catch(() => false);
      if (!waiting) await wait(400);
    }
    if (!waiting) await fail('chybí upozornění na čekající otázku v seznamu chatů');
    console.log(`${s()} s: upozornění u správného chatu`);
    // 4) stránka nemocná → hlídač zkusí obnovu, musí být u pendingAsks blocknuta.
    //    ASKS_MODE=blank (IT 70): stín getteru innerText na body v main world → probe hlídače vidí text=0
    //    po 20 s → větev „prázdná" (ocBlankSince). Samotné innerHTML='' nestačí: MutationObserver v
    //    ocPreload.js reinjectuje UI okna do jedné frame → text=16 → větev „bez výběru" (baseline run1/2).
    //   Override je přesně ten stav, který větev „prázdná" hlídá (renderer živý, stránka nehlásí text);
    //    mizí po reloadu (nový dokument). Jinak about:blank (text≈16, picker chybí) → „bez výběru" (60 s).
    //    Pozor na timing (run2 IT 66): blokováný pokus resetoval čítač PŘED voláním → další pokus až za
    //    práhem větve, proto polling na FRESH slice logu (řádky před nemocným stavem ignorujeme).
    const preNav = readLog(rep).length;
    if (process.env.ASKS_MODE === 'blank') {
      const len = await cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, "document.body ? (Object.defineProperty(document.body, 'innerText', { get() { return ''; }, configurable: true }), document.body.innerText.trim().length) : -1");
      console.log(`${s()} s: innerText přepískán → hlídač vidí prázdnou stránku (text=${len} → větev „prázdná", IT 70)`);
    } else if (process.env.ASKS_MODE === 'hidden') {
      // IT 96 (dosažitelnost větve „prázdná" v produkci, open od IT 88/89): production-plausible prázdná
      // stránka BEZ stínu getteru – skutečný DOM stav (CSS display:none na obsah), innerText měří probe
      // reálně. Dva stavy v jednom běhu:
      //   (1) jako emptyPage() v app-blank (IT 93): vlastní prvky appky (data-czek-*) VIDITELNÉ, obsah
      //       skrytý → reálný produkční stav „obsah prázdný, UI appky živé" → jaký innerText vidí main-probe?
      //   (2) extreme: skryto i vlastní prvky appky → uvidí main-probe 0 → spustí se větev „prázdná"?
      const diag = (extraHide) => {
        const own = extraHide ? "" : ":not([data-czek-teacher]):not([data-czek-upgrade]):not([data-czek-blank])";
        const expr = `(() => { const st = document.createElement('style'); st.textContent = 'body > *:not(script):not(style):not(noscript)${own}{display:none!important}'; document.head.append(st); const b = document.body; if (!b) return { raw: -1, parts: [], noscript: null }; const parts = [...b.children].map((c) => { const t = (c.innerText || '').replace(/\\s+/g, ' ').trim(); return t ? c.tagName + (c.id ? '#' + c.id : '') + (c.getAttributeNames().filter((a) => a.startsWith('data-czek')).map((a) => '[' + a + ']').join('')) + ':' + t.slice(0, 40) : null; }).filter(Boolean); const ns = b.querySelector('noscript'); return { raw: b.innerText.trim().length, parts, noscript: ns ? (ns.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60) : null }; })()`;
        return cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, expr);
      };
      const r1 = await diag(false);
      console.log(`${s()} s: CSS skrytí obsahu, UI appky viditelné (stav app-blank IT 93) → innerText ${r1.raw} | noscript: ${JSON.stringify(r1.noscript)} | přispívají: ${JSON.stringify(r1.parts)}`);
      const r2 = await diag(true);
      console.log(`${s()} s: CSS skrytí i vlastních prvků appky (extreme) → innerText ${r2.raw} | přispívají: ${JSON.stringify(r2.parts)}`);
      if (r1.raw === 0) console.log(`${s()} s: main-probe v reálném produkčním stavu vidí text=0 → větev „prázdná" (ocBlankSince, 20 s) se tam může spustit`);
      else console.log(`${s()} s: main-probe v produkčním stavu vidí text=${r1.raw}≠0 → větev „prázdná" se tam nespustí; obnovu řeší renderer watch (45 s) / „bez výběru" (60 s) – která větev to potvrdí, viz řádek bloku dole`);
    } else {
      await cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, "location.href='about:blank'");
      console.log(`${s()} s: stránka přenačtena na about:blank (nemocná)`);
    }
    let blocked = false;
    for (let i = 0; i < 90 && !blocked; i++) {
      await wait(1000);
      const fresh = readLog(rep).slice(preNav);
      if (/prázdné okno, ale běží relace → bez obnovy/.test(fresh) && /čeká na odpověď\/povolení: 1×/.test(fresh)) blocked = true;
    }
    if (!blocked) await fail('hlídač za 90 s nehlásí blok obnovy s pendingAsks – signál nedošlil k recoverBlank?');
    const freshAll = readLog(rep).slice(preNav);
    // IT 96: který detektor obnovu zavolal (why na blokovém řádku): „prázdná N s" = main-process větev
    // (ocBlankSince, 20 s), „prázdná stránka N s" = renderer watch (oc:blank, 45 s), „stránka bez výběru
    // modelu N s" = picker větev (60 s), „načítání trvá" / „renderer neodpovídá" = loading/frozen.
    const whyMatch = /prázdné okno, ale běží relace → bez obnovy ([^(\n]*)/.exec(freshAll);
    console.log(`${s()} s: detektor blokované obnovy: ${whyMatch ? whyMatch[1].trim() : '?'}`);
    if (/→ server OpenCode neodpovídá → restart/.test(freshAll)) await fail('restart serveru proběhl i s nevyřízenou žádostí!');
    if (/→ znovu načíst stránku/.test(freshAll)) await fail('reload proběhl i s nevyřízenou žádostí!');
    console.log(`${s()} s: obnovy blokovány signálem pendingAsks=1, 0 restartů, 0 reloadů – OK`);
    // IT 79 (focus #2 soudu IT 77): ASKS_SSE_DROP=1 – nucený disconnect SSE streamu za běhu (hook
    // CZEK_TEST_DROP_SSE v main.js): stream končí, server žije → reconnect → refetch /question +
    // /permission → rebuildPendingAsks (IT 68) → žádost PŘEŽIVE disconnect → blok drží dál.
    // End-to-end důkaz cesty, kterou přirozeně nelze čekat (SSE reconnect 0× v 6/5/5 bězích IT 75/77/78).
    if (sseDrop) {
      const dropFile = rep.env.CZEK_TEST_DROP_SSE;
      const preDrop = readLog(rep).length;
      fs.writeFileSync(dropFile, 'x');
      console.log(`${s()} s: ASKS_SSE_DROP – nucený disconnect SSE streamu (soubor ${dropFile})`);
      let rebuilt = false;
      for (let i = 0; i < 60 && !rebuilt; i++) {
        await wait(1000);
        const freshDrop = readLog(rep).slice(preDrop);
        if (/event stream obnoven → nevyřízené žádosti ze serveru: 1 \(bylo 1 ?\)/.test(freshDrop)) { rebuilt = true; break; }
        if (/server nedostupný → reset nevyřízených žádostí/.test(freshDrop)) await fail('refetch po disconnectu selhal → fallback reset (server nedostupný?)');
      }
      if (!rebuilt) await fail('rebuild po disconnectu SSE neproběhl (60 s) – řádek „nevyřízené žádosti ze serveru: 1 (bylo 1)" chybí');
      if (fs.existsSync(dropFile)) await fail('hook nesežral drop soubor – disconnect nenastal');
      console.log(`${s()} s: SSE reconnect → rebuild pendingAsks ze serveru (1 bylo 1) – žádost přežila disconnect`);
      // blok musí držet i po reconnectu: 20 s nemocná stránka, 0 reloadů/restartů
      const preHold = readLog(rep).length;
      await wait(20000);
      const freshHold = readLog(rep).slice(preHold);
      if (/→ znovu načíst stránku/.test(freshHold) || /→ server OpenCode neodpovídá → restart/.test(freshHold)) await fail('obnova proběhla i po SSE reconnectu s nevyřízenou žádostí – rebuild selhal?');
      console.log(`${s()} s: blok drží i po reconnectu (20 s nemocná stránka, 0 reloadů/restartů) – OK`);
    }
    // IT 72 (focus #3 soudu IT 70): měření objemu logu při dlouhé blokaci – ASKS_BLOCK_S=<s> drží stránku
    // nemocnou dalších <s> s a počítá řádky bloků („prázdné okno, ale běží relace → bez obnovy").
    // Před IT 72: řádek každý tick hlídače (5 s ≈ 12 řádků/min); po IT 72: první ihned, další max 1/min
    // s čítačem bloků (blockedTickLog v src/blankRecovery.js, unit test/blank-recovery.js).
    const blockHoldS = Number(process.env.ASKS_BLOCK_S) || 0;
    let blockLines = 0;
    if (blockHoldS > 0) {
      await wait(blockHoldS * 1000);
      const freshHold = readLog(rep).slice(preNav);
      blockLines = (freshHold.match(/prázdné okno, ale běží relace → bez obnovy/g) || []).length;
      console.log(`${s()} s: blokace držena ${blockHoldS} s → řádků bloků v logu: ${blockLines}`);
    }
    // 5) reject → pendingAsks=0 → další pokus hlídače (až za ~60 s resetu picker timeru) obnoví stránku
    const rj = await fetch(u + `/question/${encodeURIComponent(qid)}/reject` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (!rj.ok) await fail('reject žádosti neprošel: HTTP ' + rj.status);
    console.log(`${s()} s: žádost zamítnuta (HTTP ${rj.status})`);
    const preRej = readLog(rep).length;
    let recovered = false;
    for (let i = 0; i < 120 && !recovered; i++) {
      await wait(1000);
      const fresh = readLog(rep).slice(preRej);
      if (/prázdné okno →/.test(fresh) && /znovu načíst stránku|server OpenCode neodpovídá → restart/.test(fresh)) recovered = true;
    }
    if (!recovered) await fail('po vyřízení žádosti obnova neproběhla (120 s) – pendingAsks se uvolnil?');
    console.log(`${s()} s: po reject proběhla obnova – signál se uvolnil a hlídač zase funguje`);
    console.log('app-asks OK (celá appka + fake model: question.asked → hlídač blokován (1×) → reject → obnova proběhla; 0 skutečných dotazů na modely)' + (sseDrop ? ' | SSE disconnect → rebuild 1/1 → blok držel po reconnectu' : '') + (blockHoldS ? ` | blokace ${blockHoldS} s → ${blockLines} řádků bloků` : ''));
  } finally {
    if (EV) { try { fs.cpSync(path.join(rep.ud, 'logs'), path.join(EV, 'replica-logs'), { recursive: true }); } catch {} }
    killTree(child); up.close();
    setTimeout(() => { try { fs.rmSync(rep.base, { recursive: true, force: true }); fs.rmSync(work, { recursive: true, force: true }); } catch {} process.exit(); }, 1500);
  }
})().catch((e) => { console.error(e); process.exit(1); });