'use strict';
// Seznam úkolů běžící práce pro okno (řádky nad polem zprávy, src/ocPreload.js paintPlan). Zdroje: metadata volání nástrojů od czek-guard
// (czekPlan, src/guard/plan.mjs) a vlastní seznamy programů s předplatným (Claude Code, Codex, Antigravity; src/agents).
const OK = new Set(['todo', 'now', 'done']);
const tidy = (list) => (Array.isArray(list) ? list : []).filter((i) => i && i.text && OK.has(i.status)).map((i) => ({ text: String(i.text).replace(/\s+/g, ' ').trim().slice(0, 120), status: i.status })).slice(0, 20);
/** Stav kroku, jak ho píší různé programy → todo | now | done; null = krok zrušený */
const statusOf = (s) => ({ completed: 'done', done: 'done', in_progress: 'now', inProgress: 'now', pending: 'todo', blocked: 'todo' })[s] || (/^(?:cancelled|canceled|deleted|skipped)$/.test(s) ? null : 'todo');

class PlanTracker {
  /** auto = pozná zprávu, kterou agentovi poslala czek-ai sama (pokračování po chybě, kontrola): ta seznam nemaže. */
  constructor(auto = null) { this.s = new Map(); this.asks = new Map(); this.auto = auto; }
  /** loose = seznam vedený parametry nástrojů: model nemusel poslední kroky ohlásit. */
  set(sid, items, loose = false) {
    const list = tidy(items); if (!sid) return; if (!list.length) { this.s.delete(sid); return; }
    this.s.delete(sid); this.s.set(sid, { items: list, loose, over: false, failed: false }); if (this.s.size > 100) this.s.delete(this.s.keys().next().value);
  }
  /** Událost OpenCode (payload z /global/event). */
  event(p) {
    const pr = p?.properties || {}, part = pr.part, sid = pr.sessionID || pr.info?.sessionID || part?.sessionID;
    if (p?.type === 'message.part.updated') {
      if (part?.type === 'tool' && part.state?.metadata?.czekPlan) this.set(sid, part.state.metadata.czekPlan, true);
      else if (part?.type === 'text' && !part.synthetic && this.asks.get(sid) === part.messageID) { this.asks.set(sid, ''); if (!this.auto?.test(String(part.text || '').trimStart())) this.s.delete(sid); } // nové zadání od uživatele
    } else if (p?.type === 'message.updated' && pr.info?.role === 'user') { if (!this.asks.has(sid) || this.asks.get('id:' + sid) !== pr.info.id) { this.asks.set(sid, pr.info.id); this.asks.set('id:' + sid, pr.info.id); if (this.asks.size > 400) for (const k of [...this.asks.keys()].slice(0, 2)) this.asks.delete(k); } }
    else if (p?.type === 'session.error') { const x = this.s.get(sid); if (x) x.failed = true; }
    else if (p?.type === 'session.idle' || (p?.type === 'session.status' && pr.status?.type === 'idle')) this.idle(sid);
    else if (p?.type === 'session.status' && pr.status?.type === 'busy') { const x = this.s.get(sid); if (x) { x.over = false; x.failed = false; } }
    else if (p?.type === 'session.deleted') this.s.delete(pr.info?.id || sid);
  }
  /** Agent skončil. Rozdělaný poslední krok je hotový; seznam, který model přestal vést v půlce, zmizí, ať u hotové práce nevisí „2 z 5“. Po chybě nebo zastavení zůstane stát tam, kde práce skončila. */
  idle(sid) {
    const x = this.s.get(sid); if (!x || x.over) return; x.over = true; if (x.failed) return;
    const last = x.items.at(-1); if (last.status === 'now' && x.items.slice(0, -1).every((i) => i.status === 'done')) last.status = 'done';
    if (x.loose && x.items.some((i) => i.status !== 'done')) this.s.delete(sid);
  }
  get(sid) { const x = this.s.get(sid); return x ? { items: x.items, over: x.over, failed: x.failed } : null; }
}
module.exports = { PlanTracker, statusOf };
