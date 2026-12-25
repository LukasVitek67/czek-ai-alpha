// Požadavky okna OpenCode jdou přes protocol.handle (main.js installOcPatch). Electron ale po odchodu ze stránky
// nezruší dotazy, které za ni obsluha poslala, a Chromium povolí na jednu adresu jen 6 spojení. Když je drží opuštěná
// stránka, nová nedostane ani své soubory a okno zamrzne. Držely je:
// - proud událostí (/global/event), který nikdy neskončí,
// - dotazy, na které OpenCode ještě neodpověděl (první otevření velké složky trvá i 20 s),
// - odpovědi, které stránka nestihla dočíst,
// - opakované dotazy: stará stránka žije, dokud nepřijde nová, a na zrušený dotaz se hned zeptá znovu.
// Proto se při odchodu čtecí dotazy zruší a do příchodu nové stránky se další pozdrží. Odesílací dotazy (POST…)
// doběhnou, zpráva se nesmí ztratit. Test: test/oc-stream-leak.js.
const live = new Set();
let leaving = null; // během odchodu: slib → true = stará stránka je pryč, false = nikam se nešlo
let held = null; // během restartu serveru: stará stránka se ho nesmí ptát, zrušený první dotaz by mu pokazil nastavení (serverStatus)
let onBroken = null, brokenAt = 0; // server vrací 499 na všechno → main.js ho vymění
/** Do konce slibu `p` se dotazy stránky na data pozdrží. */
const hold = (p) => { const mine = Promise.resolve(p).catch(() => {}).then(() => { if (held === mine) held = null; }); held = mine; };
const whenBroken = (fn) => { onBroken = fn; };

async function ocFetch(ses, req) {
  if (req.method !== 'GET') return ses.fetch(req, { bypassCustomProtocolHandlers: true });
  // stránka sama a její soubory patří i té nové → nikdy nerušit ani nezdržovat
  const own = /text\/html/i.test(req.headers.get('accept') || '') || new URL(req.url).pathname.startsWith('/assets/');
  for (;;) {
    if (!own && held) await held;
    if (!own && leaving && await leaving) return Response.error();
    const stop = new AbortController();
    const end = () => live.delete(stop);
    if (!own) live.add(stop);
    let res;
    try {
      res = await ses.fetch(req, { bypassCustomProtocolHandlers: true, signal: AbortSignal.any([stop.signal, req.signal]) });
    } catch (e) {
      end();
      if (held && !stop.signal.aborted && !req.signal.aborted) { await held; continue; } // stránka se načítá během restartu serveru → počkat, ne prázdné okno
      if (!stop.signal.aborted) throw e;
      if (leaving) continue;
      return Response.error();
    }
    if (res.status === 499 && !stop.signal.aborted && onBroken && Date.now() - brokenAt > 20000) { brokenAt = Date.now(); onBroken(); }
    if (!res.body) { end(); return res; }
    const reader = res.body.getReader();
    const body = new ReadableStream({
      async pull(c) {
        try {
          const { done, value } = await reader.read();
          if (done) { end(); c.close(); } else c.enqueue(value);
        } catch (e) { end(); try { c.error(e); } catch { /* proud už zavřený */ } }
      },
      cancel() { end(); stop.abort(); },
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

module.exports = { ocFetch, dropOnLeave, hold, whenBroken };
