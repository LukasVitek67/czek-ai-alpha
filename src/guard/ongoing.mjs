// Otevřené zadání („vylepšuj dál“, „keep improving“) nemá konec, který by model poznal: udělá jednu dávku, vypíše další nápady a skončí větou
// „stačí napsat vylepšuj dál a jedu další kolo“ (uživatel 2. 1. 2027: „nepracuje dost dlouho“; 6 minut práce, pak 4 minuty ticha, a to pořád dokola).
// Tady se takové zadání pozná a agent dostane další kolo sám, dokud je co dělat. Platí pro všechny modely i programy s předplatným, kterým jinak
// žádné výzvy neposíláme: tuhle práci si uživatel výslovně řekl. Končí po LONG ms od zadání (uživatel 2. 1. 2027: „Ano, 3 hodiny“, předtím 8 kol = 30 minut), když kolo
// nic neudělá, po třech drobných kolech za sebou (méně než SMALL nástrojů), zprávou nebo Stop uživatele.
import fs from 'node:fs';
const LONG = 3 * 3600e3, SMALL = 5, WAIT = 1500; // upozornění „hotovo“ čeká 3 s (src/doneNotice.js)
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const GO = /\b(?:vylepsuj|zlepsuj|zdokonaluj)(?:te)?\b|\b(?:vylepsoval|zlepsoval|vylepsovat|zlepsovat)[ao]?\b|\bpracuj(?:te)? (?:porad )?dal\b|\bhledej(?:te)? dalsi (?:veci|chyby|vylepseni)|\bkeep (?:on )?(?:improving|polishing|working on it)\b|\bcontinue (?:improving|to improve)\b|\bimprove (?:it |this |the app )?(?:further|continuously)\b/;
const LIMIT = /\b(?:jen|jenom|pouze|only|just|jednou|once)\b|\bpak (?:se )?(?:zastav|skonci|pockej)|\bthen (?:stop|wait)\b|\b(?:navrhni|napis mi|vypis|suggest|list|nic nemen|don'?t change)\b/;
/** Chce uživatel práci, která sama nekončí? */
export function openEnded(text) { const t = plain(text).slice(0, 3000); return GO.test(t) && !LIMIT.test(t) && !/^\s*(?:co|jak|proc|kdy|kolik|what|how|why|when)\b/.test(t) && !/\?\s*$/.test(t.trim()); }
const DONE = /\b(?:nic dalsiho|neni (?:uz )?co|uz nic|nenasel jsem nic|zadne dalsi (?:chyby|zmeny|vylepseni)|nothing (?:else |more )?(?:left|worth|useful)|no (?:further|more) (?:changes|improvements))\b/;
// rozhodnutí, které je na uživateli; pouhé „mám pokračovat?“ sem nepatří
const USERS = /\b(?:zaplat|plac|koup|pay|purchas|heslo|password|api.?(?:klic|key)|prihlas|log ?in|sign ?in|smaz|delete|vydat|release|zverejn|publish)\w*[^.?!\n]{0,120}\?\s*$/;
export const PREFIX = 'czek-ai: keep going, round';
export const roundText = (round, left, request) => `${PREFIX} ${round}. About ${Math.max(1, Math.round(left / 60000))} minutes are left for this work. The user asked for ongoing work („${String(request).replace(/\s+/g, ' ').trim().slice(0, 300)}“), so one batch is not the end and you do not need permission to go on.
Take the next most valuable thing: a candidate you listed yourself, or something you find by really using what you are improving. Prefer what the user would notice or what fails in real use over small clean-ups. Finish it, check it, then take another one. Do not repeat checks that already passed and have not been affected since.
If nothing worth doing is left, change nothing and say so in one sentence. Answer in the user's language.`;

export class Ongoing {
  constructor({ send, isInternal = () => false, isContinuation = () => false, child = async () => false, log = () => {}, offFile = '', long = LONG, wait = WAIT }) { Object.assign(this, { send, isInternal, isContinuation, child, log, offFile, long, wait }); this.chats = new Map(); }
  off() { if (process.env.CZEK_ONGOING === '0') return true; try { return !!this.offFile && fs.existsSync(this.offFile); } catch { return false; } }
  said(id, text, message, agent) {
    const t = String(text || '').trim(); if (!id || !t) return; const x = this.chats.get(id);
    if (x) { clearTimeout(x.timer); x.timer = null; x.tools = 0; x.done = null; x.last = null; x.texts = new Map(); } if (this.isInternal(t)) return;
    if (x && this.isContinuation(t)) { x.round = 1; x.small = 0; x.at = Date.now(); return; }
    this.chats.delete(id); if (!openEnded(t) || agent === 'plan') return;
    this.chats.set(id, { request: t, round: 1, at: Date.now(), tools: 0, texts: new Map(), model: message?.model, agent: message?.agent || agent }); if (this.chats.size > 100) this.chats.delete(this.chats.keys().next().value);
  }
  event(e) {
    const p = e?.properties || {}, id = p.sessionID || p.info?.sessionID || p.part?.sessionID, x = id && this.chats.get(id); if (!x) return;
    if (e.type === 'session.deleted') { clearTimeout(x.timer); this.chats.delete(id); return; }
    if (e.type === 'message.updated' && p.info?.role === 'assistant') { if (!p.info.summary && p.info.agent !== 'title') x.last = p.info; if (p.info.error?.name === 'MessageAbortedError') { clearTimeout(x.timer); this.chats.delete(id); } return; } // Stop platí pro celou práci
    if (e.type === 'message.part.updated') { const q = p.part; if (q?.type === 'text' && typeof q.text === 'string') { let parts = x.texts.get(q.messageID); if (!parts) x.texts.set(q.messageID, (parts = new Map())); parts.set(q.id || '', q.text); } else if (q?.type === 'tool' && q.state?.status === 'completed') { (x.done ??= new Set()).add(q.callID || q.id || x.done.size); x.tools = x.done.size; } return; }
    if (e.type !== 'session.status') return; clearTimeout(x.timer); x.timer = null; if (p.status?.type !== 'idle') return; // pracuje dál, třeba po jiné výzvě hlídače
    x.timer = setTimeout(() => { this.next(id, x).catch((err) => this.log('ongoing-error', `další kolo relace ${id} selhalo: ${err?.message || err}`, { session: id })); }, this.wait); x.timer.unref?.();
  }
  async next(id, x) {
    if (this.chats.get(id) !== x || this.off()) return; const end = (why) => { this.chats.delete(id); this.log('ongoing-end', `relace ${id}: otevřené zadání končí po ${x.round}. kole: ${why}`, { session: id, rounds: x.round, why }); };
    const l = x.last, parts = x.texts.get(l?.id), text = plain(parts ? [...parts.values()].filter(Boolean).join('\n') : ''); if (!l || l.error || l.finish !== 'stop') return end(l?.error ? 'chyba modelu' : 'model neskončil normálně');
    if (!x.tools) return end('kolo bez práce'); if (x.round > 1 && DONE.test(text.slice(-1200))) return end('model už nic dalšího nemá'); if (USERS.test(text.trim().slice(-400))) return end('rozhodnutí je na uživateli');
    x.small = x.tools < SMALL ? (x.small || 0) + 1 : 0; if (x.small >= 3) return end('tři drobná kola za sebou'); const left = this.long - (Date.now() - x.at); if (left <= 0) return end('uplynuly 3 hodiny'); if (await this.child(id)) return end('podagent'); if (this.chats.get(id) !== x || !x.last) return;
    x.round++; this.log('ongoing', `relace ${id}: otevřené zadání → ${x.round}. kolo, zbývá ${Math.round(left / 60000)} min`, { session: id, round: x.round, tools: x.tools, left }); const m = x.model || l;
    await this.send({ path: { id }, body: { parts: [{ type: 'text', text: roundText(x.round, left, x.request) }], model: { providerID: m.providerID, modelID: m.modelID }, ...(x.agent ? { agent: x.agent } : {}), ...(m.variant ? { variant: m.variant } : {}) } });
  }
  /** Obalí hotové háčky hlídače, takže platí i pro chaty programů s předplatným. */
  wrap(hooks) {
    const msg = hooks['chat.message'], ev = hooks.event;
    return { ...hooks,
      'chat.message': async (i, o) => { try { this.said(i?.sessionID, (o?.parts || []).filter((p) => p?.type === 'text' && !p.synthetic).map((p) => p.text || '').join(' '), o?.message, i?.agent); } catch { /* bez pokračování */ } return msg?.(i, o); },
      event: async (x) => { const r = await ev?.(x); try { this.event(x?.event); } catch { /* nic */ } return r; } };
  }
}
