// Požadavky okna OpenCode jdou přes protocol.handle (main.js installOcPatch). Electron ale po odchodu ze stránky
// nezruší dotazy, které za ni obsluha poslala, a Chromium povolí na jednu adresu jen 6 spojení. Když je drží opuštěná
// stránka, nová nedostane ani své soubory a okno zamrzne. Držely je:
// - proud událostí (/global/event), který nikdy neskončí,
// - dotazy, na které OpenCode ještě neodpověděl (první otevření velké složky trvá i 20 s),
// - odpovědi, které stránka nestihla dočíst,
// - opakované dotazy: stará stránka žije, dokud nepřijde nová, a na zrušený dotaz se hned zeptá znovu.
// Proto se při odchodu na čtecí dotazy přestane čekat a do příchodu nové stránky se další pozdrží. Odesílací dotazy (POST…)
// doběhnou, zpráva se nesmí ztratit. Test: test/oc-stream-leak.js.
// Zrušit se ale smí jen proud událostí. Dotaz na data, na který server ještě neodpověděl, musí doběhnout: OpenCode si jinak
// zapamatuje přerušení a složka zůstane bez modelů, agentů nebo nástrojů (src/ocGet.js, test/oc-cancel.js). Data proto jdou
// přes fetch z Node.js, který nemá strop 6 spojení na adresu, takže opuštěný dotaz nové stránce nepřekáží.
const { note } = require('./ocGet');
const { shortUrl, widen } = require('./ocProviders');
const live = new Set();
const streams = new Set(); // otevřené SSE proudy (/global/event, /event) okna OpenCode pro živé obnovení katalogu
const REFRESH_PROVIDERS_SSE = new TextEncoder().encode(
  'data: {"directory":"global","payload":{"type":"integration.connection.updated","properties":{}}}\n\n',
);
/**
 * Pošle oknu OpenCode událost `integration.connection.updated`, na kterou `server-sync.tsx` přenačte všechny
 * dotazy `providers` (globální `null` i otevřené složky `C:/…`) na místě bez reloadu a bez ztráty rozepsané zprávy.
 * Obchází chybu OpenCode 1.19.5 na Windows, kde `server.instance.disposed` obnoví klíč `C:\…`, zatímco UI čte `C:/…`.
 */
function refreshProviders() {
  let n = 0;
  for (const c of [...streams]) {
    try { c.enqueue(REFRESH_PROVIDERS_SSE); n++; } catch { streams.delete(c); }
  }
  return n;
}
let leaving = null; // během odchodu: slib → true = stará stránka je pryč, false = nikam se nešlo
let held = null; // během restartu serveru: stará stránka se ho nesmí ptát, zrušený první dotaz by mu pokazil nastavení (serverStatus)
let onBroken = null, brokenAt = 0; // server vrací 499 na všechno → main.js ho vymění
/** Do konce slibu `p` se dotazy stránky na data pozdrží. */
const hold = (p) => { const mine = Promise.resolve(p).catch(() => {}).then(() => { if (held === mine) held = null; }); held = mine; };
const whenBroken = (fn) => { onBroken = fn; };

// Okno se na seznam služeb a agentů ptá víckrát v jedné chvíli a server každou odpověď skládá znovu (agenti 300 ms, 455 kB). Dotazy
// do 150 ms od sebe dostanou jednu odpověď; pozdější ne, mezitím se seznam mohl změnit.
const SAME_MS = 150, same = new Map();
function together(key, run) {
  const had = same.get(key); if (had && Date.now() - had.at < SAME_MS) return had.once();
  const got = run().then(async (r) => ({ status: r.status, statusText: r.statusText, headers: r.headers, body: await r.arrayBuffer() }));
  const it = { at: Date.now(), once: () => got.then((r) => new Response(r.body.byteLength ? r.body : null, r)) }; same.set(key, it);
  const gone = () => { if (same.get(key) === it) same.delete(key); }; got.then(gone, gone); return it.once();
}

/** Dotaz na data: když se stránka přestane ptát, vyhodí chybu, ale na serveru doběhne. */
function finish(req, signal, short) {
  const headers = new Headers(req.headers); headers.set('accept-encoding', 'identity');
  // celý katalog modelů by server na 1,5 s zastavil, okno dostane jen připojené služby (src/ocProviders.js)
  const ask = () => (!short ? fetch(req.url, { headers, redirect: 'manual' }) : fetch(short, { headers, redirect: 'manual' }).then(async (r) => (r.ok ? Response.json(widen(await r.json())) : r)));
  const run = short || new URL(req.url).pathname === '/agent' ? together(req.url + '|' + (headers.get('x-opencode-directory') || ''), ask) : ask();
  return new Promise((ok, no) => {
    const left = () => { no(signal.reason || new Error('zrušeno')); run.then((r) => r.body?.cancel(), () => {}).catch(() => {}); };
    if (signal.aborted) return left();
    signal.addEventListener('abort', left, { once: true });
    run.then((r) => { signal.removeEventListener('abort', left); ok(r); }, (e) => { signal.removeEventListener('abort', left); no(e); });
  });
}

async function ocFetch(ses, req) {
  note(req.url, (n) => req.headers.get(n));
  if (req.method !== 'GET') return ses.fetch(req, { bypassCustomProtocolHandlers: true });
  // stránka sama a její soubory patří i té nové → nikdy nerušit ani nezdržovat
  const accept = req.headers.get('accept') || '', at = new URL(req.url).pathname, own = /text\/html/i.test(accept) || at.startsWith('/assets/');
  const data = !own && !/text\/event-stream/i.test(accept) && !/\/event$/.test(at), short = data ? shortUrl(req.url) : null;
  for (;;) {
    if (!own && held) await held;
    if (!own && leaving && await leaving) return Response.error();
    const stop = new AbortController();
    const end = () => live.delete(stop);
    if (!own) live.add(stop);
    let res;
    try {
      const signal = AbortSignal.any([stop.signal, req.signal]);
      res = await (data ? finish(req, signal, short) : ses.fetch(req, { bypassCustomProtocolHandlers: true, signal }));
    } catch (e) {
      end();
      if (held && !stop.signal.aborted && !req.signal.aborted) { await held; continue; } // stránka se načítá během restartu serveru → počkat, ne prázdné okno
      if (!stop.signal.aborted) throw e;
      if (leaving) continue;
      return Response.error();
    }
    if (res.status === 499 && !stop.signal.aborted && onBroken && Date.now() - brokenAt > 20000) { brokenAt = Date.now(); onBroken(req.url); }
    if (!res.body) { end(); return res; }
    const reader = res.body.getReader();
    if (data) stop.signal.addEventListener('abort', () => { reader.cancel().catch(() => {}); }, { once: true }); // hotová odpověď, kterou nikdo nedočte, nesmí držet spojení
    let streamCtrl = null;
    const closeStream = () => { if (streamCtrl) { streams.delete(streamCtrl); streamCtrl = null; } end(); };
    const body = new ReadableStream({
      start(c) { if (!data && !own) { streamCtrl = c; streams.add(c); } },
      async pull(c) {
        try {
          const { done, value } = await reader.read();
          if (done) { closeStream(); c.close(); } else c.enqueue(value);
        } catch (e) { closeStream(); try { c.error(e); } catch { /* proud už zavřený */ } }
      },
      cancel() { closeStream(); stop.abort(); },
    });
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  }
}

/** Hlídá odchody z hlavní stránky okna: nové načtení, ne přechod uvnitř ní. */
function dropOnLeave(webContents) {
  let done = null, timer = null;
  const end = (gone) => { clearTimeout(timer); if (done) { leaving = null; done(gone); done = null; } };
  const drop = () => { for (const s of [...live]) { live.delete(s); s.abort(); } };
  webContents.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument) return;
    if (!done) leaving = new Promise((ok) => { done = ok; });
    clearTimeout(timer);
    timer = setTimeout(end, 20000, false); // pojistka: kdyby žádná z událostí níž nepřišla
    drop();
  });
  webContents.on('did-navigate', () => end(true));
  webContents.on('did-stop-loading', () => end(false)); // stažení souboru, zrušené načtení
  for (const ev of ['render-process-gone', 'destroyed']) webContents.on(ev, () => { drop(); end(true); });
}

module.exports = { ocFetch, dropOnLeave, hold, whenBroken, refreshProviders };
