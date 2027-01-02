'use strict';
// Upozornění systému, že agent opravdu skončil (nebo se na něco ptá), když uživatel dělá něco jiného. OpenCode ho posílá
// při každém „idle“, jenže po něm czek-guard často hned pokračuje: kontrola proti zadání, chyby na stránce, useknutá
// odpověď. „Hotovo“ pak přišlo uprostřed práce a podruhé na konci. Tady se po „idle“ počká, jestli práce nepokračuje.
const WAIT_MS = 3000; // guard posílá pokračování do 1 s od konce
const ASK_MS = 1500; // žádosti, které appka povolí sama (plný automat), zmizí dřív

class DoneNotice {
  /**
   * show({ kind: 'done' | 'error' | 'ask', session, directory }) = ukázat; volá se jen u relací uživatele.
   * info(session, directory) → { title, child } (podagent se neoznamuje), away() = uživatel appku nemá před sebou.
   */
  constructor({ show, info, away = () => true, waitMs = WAIT_MS, askMs = ASK_MS }) { Object.assign(this, { show, info, away, waitMs, askMs }); this.runs = new Map(); this.asks = new Map(); this.openAsks = new Map(); }
  dropAsks(sid) { for (const [k, s] of [...this.openAsks]) if (s === sid) { clearTimeout(this.asks.get(k)); this.asks.delete(k); this.openAsks.delete(k); } }
  hasOpenAsk(sid) { for (const s of this.openAsks.values()) if (s === sid) return true; return false; }
  /** obj = událost z /global/event: { directory, payload: { type, properties } } */
  onEvent(obj) {
    const pl = obj?.payload, p = pl?.properties; if (!pl?.type || !p) return;
    const id = p.sessionID || p.info?.sessionID || p.info?.id || p.id, dir = obj.directory;
    if (pl.type === 'session.deleted') {
      const run = this.runs.get(id); if (run) { clearTimeout(run.timer); this.runs.delete(id); }
      this.dropAsks(id); return;
    }
    if (pl.type === 'session.status' || pl.type === 'session.idle') {
      const busy = pl.type === 'session.status' && p.status?.type && p.status.type !== 'idle';
      const run = this.runs.get(id) || {}; clearTimeout(run.timer);
      if (busy) { this.runs.set(id, { on: true }); return; }
      if (!run.on || this.hasOpenAsk(id)) return; // „idle“ bez práce nebo čeká na odpověď uživatele
      run.timer = setTimeout(() => { this.runs.delete(id); if (!run.aborted && !this.hasOpenAsk(id)) this.tell(run.error ? 'error' : 'done', id, dir); }, this.waitMs); run.timer.unref?.();
      this.runs.set(id, run);
    } else if (pl.type === 'session.error') {
      const run = this.runs.get(id), stop = /abort/i.test(String(p.error?.name)); if (stop) this.dropAsks(id); // zastavená otázka už odpověď nedostane
      if (run) { if (stop) run.aborted = true; else run.error = true; }
    } else if (/^(?:permission|question)\.asked$/.test(pl.type)) {
      const key = p.id || p.requestID; if (!key || this.openAsks.has(key)) return;
      this.openAsks.set(key, p.sessionID);
      const run = this.runs.get(p.sessionID); if (run) clearTimeout(run.timer);
      const t = setTimeout(() => { this.asks.delete(key); this.tell('ask', p.sessionID, dir); }, this.askMs); t.unref?.(); this.asks.set(key, t);
    } else if (/^(?:permission|question)\.(?:replied|rejected)$/.test(pl.type)) {
      const key = p.requestID || p.permissionID || p.id; clearTimeout(this.asks.get(key)); this.asks.delete(key); this.openAsks.delete(key);
    }
  }
  async tell(kind, session, directory) {
    if (!session || !this.away()) return;
    const i = await Promise.resolve(this.info(session, directory)).catch(() => null);
    if (!i || i.child || !this.away()) return;
    this.show({ kind, session, directory, title: i.title || '' });
  }
}
module.exports = { DoneNotice, WAIT_MS };
