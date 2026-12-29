'use strict';
// Přehled tierů ve Využití (uživatel 26. 12. 2026): který model tier použil předtím, který teď a který je na řadě, a po rozkliknutí
// celý seznam s tím, co zrovna dělá. Historii plní každé hotové volání (závod, záložní proxy, volné modely v OpenCode).
const fs = require('fs'), path = require('path');
const { canonicalModel } = require('./tiers');
const KEEP = 12; // střídání na tier
const KIND = [
  ['limit', /429|rate.?limit|quota|cooling|per[- ]day|credit|kredit|limit|402/i],
  ['big', /413|too large|longer than|kontext|context/i],
  ['gone', /404|no longer|zmizel|not found|410/i],
  ['error', /./],
];
const why = (text) => (text ? KIND.find(([, re]) => re.test(text))[0] : null);
const tierId = (combo) => String(combo || '').replace(/^zdarma-/, '');
/** „z-kilo/stealth/glyph-cluster“ → { provider: 'kilo', id: 'stealth/glyph-cluster' } */
const split = (ref) => { const s = String(ref || ''), i = s.indexOf('/'); return { provider: s.slice(0, i).replace(/^z-/, ''), id: s.slice(i + 1) }; };

/** Kdo v tieru odpovídal, naposledy první; po sobě jdoucí kroky téhož modelu jsou jeden záznam. */
function tierHistory({ file = null, delay = 2000 } = {}) {
  let tiers = {}, timer = null;
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && typeof j.tiers === 'object') tiers = j.tiers; } catch { /* první spuštění */ }
  const write = () => { clearTimeout(timer); timer = null; if (!file) return; try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ tiers })); } catch { /* jen přehled */ } };
  const save = () => { if (file && !timer) { timer = setTimeout(write, delay); timer.unref?.(); } };
  function add(tier, model, { at = Date.now(), ms = null, left = null } = {}) {
    if (!tier || !model) return;
    const list = tiers[tier] ||= [], last = list[0];
    if (last?.model === model) { last.at = at; last.ms = ms; last.steps++; } else {
      if (last && left) last.left = left; // proč předchozí skončil
      list.unshift({ model, at, ms, steps: 1 }); if (list.length > KEEP) list.length = KEEP;
    }
    save();
  }
  /** Hotové volání ze závodu (src/race.js onCall). */
  function record(rec) {
    const model = rec?.upstream?.model, combo = rec?.fallback || rec?.combo;
    if (rec?.kind !== 'agent' || rec.error || !model || model === 'czek-ai/shrnuti' || !(rec.upstream.status >= 200 && rec.upstream.status < 300) || !/^zdarma-/.test(combo || '')) return;
    const tier = tierId(combo), last = tiers[tier]?.[0];
    let left = null;
    if (last && last.model !== model) {
      const r = (rec.runners || []).find((x) => x.model === last.model);
      left = !r ? 'turn' : why(r.why) || (r.ttftMs == null ? 'slow' : 'turn');
    }
    add(tier, model, { at: Date.parse(rec.t) + (rec.totalMs || 0) || Date.now(), ms: rec.ttftMs ?? rec.totalMs ?? null, left });
  }
  // Tři poslední kroky tieru za 6 minut bez odpovědi do 15 s → příští zprávu ať vezme volný model přímo v OpenCode (gatewayReady).
  const recent = new Map();
  const pace = (rec, now = Date.now()) => {
    if (rec?.kind !== 'agent' || !/^zdarma-/.test(rec.combo || '')) return;
    const l = recent.get(rec.combo) || []; l.push({ at: now, bad: !!rec.error || !(rec.upstream?.status < 400) || !(rec.ttftMs <= 15000) }); recent.set(rec.combo, l.slice(-3));
  };
  const weak = (combo, now = Date.now()) => { const l = (recent.get(combo) || []).filter((x) => now - x.at < 6 * 60000); return l.length === 3 && l.every((x) => x.bad); };
  return { add, record, pace, weak, write, of: (tier) => tiers[tier] || [], get empty() { return !Object.keys(tiers).length; } };
}

/** Naplní prázdnou historii ze záznamu volání (poslední dva dny), ať přehled není po aktualizaci prázdný. */
async function seed(history, dir, days = 2) {
  if (!history.empty) return 0;
  let n = 0;
  try {
    const list = (await fs.promises.readdir(dir)).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).sort().slice(-days);
    for (const f of list) for (const l of (await fs.promises.readFile(path.join(dir, f), 'utf8')).split('\n')) { if (!l) continue; try { history.record(JSON.parse(l)); n++; } catch { /* neúplný řádek */ } }
  } catch { /* žádný záznam */ }
  return n;
}

/**
 * @param tiers    [{ id, name, desc, models: [{ ref, provider, id, context }], dead?: Set<ref> }] v pořadí, jak je tier nabízí
 * @param backup   (tier) → ref volných modelů, které má k dispozici přímo OpenCode (src/guard/zen-tiers.mjs)
 * @param history  tierHistory()
 * @param active   běžící závody (race.active())
 * @param stateOf  (model) → { state, until?, ttft? }; ready | limit | silent | slow | flaky | gone
 * @param nextOf   (tier, vyřazený model) → ref dalšího na řadě
 * @param queueOf  (tier, vyřazený model) → refs v pořadí, v jakém by nastupovali (fronta jako v Tetrisu)
 */
function tierView({ tiers, backup = () => [], history, active = [], stateOf = () => ({ state: 'ready' }), nextOf = () => null, queueOf = null, nameOf = (id) => id, now = Date.now() }) {
  const label = (ref) => { const m = split(ref); return { ref, model: canonicalModel(m).title, provider: nameOf(m.provider) }; };
  return tiers.map((t) => {
    const past = history.of(t.id), run = active.filter((a) => (!a.kind || a.kind === 'agent') && tierId(a.fallback || a.combo) === t.id).sort((a, b) => b.t - a.t)[0];
    const waiting = run && !run.winner ? run.runners.find((r) => r.state === 'odpovídá') || run.runners.find((r) => r.state === 'čeká') : null;
    const nowRef = run?.winner || waiting?.model || past[0]?.model || null;
    const cur = nowRef ? { ...label(nowRef), live: run ? (run.winner ? 'writes' : 'waits') : null, since: run?.t || null, at: past[0]?.model === nowRef ? past[0].at : null, ms: past[0]?.model === nowRef ? past[0].ms : null, steps: past[0]?.model === nowRef ? past[0].steps : 0 } : null;
    const before = past.find((p) => p.model !== nowRef), prev = before ? { ...label(before.model), at: before.at, left: before.left || null, steps: before.steps } : null;
    const known = new Map(past.map((p) => [p.model, p]));
    const models = t.models.map((m) => {
      const s = m.ref === nowRef ? { ...stateOf(m), state: 'now' } : stateOf(m);
      return { ...label(m.ref), state: s.state, until: s.until > now ? s.until : null, ...(s.left ? { left: s.left } : {}), ms: s.ttft ?? known.get(m.ref)?.ms ?? null, at: known.get(m.ref)?.at || null };
    });
    const next = nextOf(t, nowRef) || models.find((m) => m.state === 'ready' && m.ref !== nowRef)?.ref || null;
    const nx = next ? { ...label(next), ms: models.find((m) => m.ref === next)?.ms ?? null } : null;
    if (nx) { const m = models.find((x) => x.ref === next); if (m) m.next = true; }
    const full = (ref) => { const m = models.find((x) => x.ref === ref); return { ...label(ref), ms: m?.ms ?? null, ...(m?.left ? { left: m.left } : {}) }; };
    const line = queueOf ? queueOf(t, nowRef) : [next, ...models.filter((m) => m.state === 'ready').map((m) => m.ref)];
    const queue = [...new Set(line.filter((ref) => ref && ref !== nowRef))].slice(0, 5).map(full);
    if (cur) Object.assign(cur, { left: models.find((m) => m.ref === nowRef)?.left || null });
    const spare = backup(t).filter((ref) => ref !== nowRef).map((ref) => ({ ...label(ref), state: 'backup', until: null, ms: known.get(ref)?.ms ?? null }));
    return { id: t.id, name: t.name, desc: t.desc, prev, now: cur, next: nx, queue, models, backup: spare, total: models.length, ready: models.filter((m) => m.state === 'ready' || m.state === 'now').length };
  });
}
module.exports = { tierHistory, tierView, seed, split, why };
