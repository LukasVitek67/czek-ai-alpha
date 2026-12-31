// Pořadí volání v jednom kroku. OpenCode spouští všechna volání jedné odpovědi zároveň, model ale počítá s tím, že jdou po sobě: pošle úpravu
// a hned za ní test. V chatech uživatele začal příkaz dřív, než byla úprava zapsaná, v 11 ze 16 takových kroků (do 31. 12. 2026), takže test
// zkoušel starý kód. Příkaz a čtení proto počkají na úpravy, které model poslal před nimi. Čtení a příkazy mezi sebou běží dál souběžně.
export const EDITS = /^(?:edit|write|multiedit|apply_patch)$/, WAITS = /^(?:bash|read|grep|glob|look|browser)$/;
export class StepOrder {
  constructor(capMs = 120000) { this.cap = capMs; this.open = new Map(); }
  /** Volat hned na začátku tool.execute.before, ještě před prvním await. */
  begin(sid, id, tool) { if (!EDITS.test(tool)) return; let done; const p = new Promise((r) => { done = r; }); const m = this.open.get(sid) || new Map(); this.open.set(sid, m); m.set(id, { p, done }); }
  end(sid, id) { const m = this.open.get(sid), x = m?.get(id); if (!x) return; m.delete(id); if (!m.size) this.open.delete(sid); x.done(); }
  /** Kolik ms se čekalo (0 = nebylo na co). Úprava může čekat na svolení, proto strop. */
  async before(sid, tool) {
    const m = WAITS.test(tool) && this.open.get(sid); if (!m?.size) return 0;
    const t = Date.now(); let timer; await Promise.race([Promise.all([...m.values()].map((x) => x.p)), new Promise((r) => { timer = setTimeout(r, this.cap); timer.unref?.(); })]); clearTimeout(timer); return Date.now() - t || 1;
  }
}
