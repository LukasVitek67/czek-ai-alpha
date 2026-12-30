'use strict';
// Přehled „Využití“ v nastavení: kolik dotazů a tokenů dnes odešlo ke kterému poskytovateli a kdo má zrovna po limitu.
// Vstup jsou data, která appka stejně sbírá (call-logs OmniRoute přes omniToday, monitor), nic se nikam neptá.
const QUOTA_RE = /per[- ]?day|daily|quota|insufficient|out of credits|add \d+ credits/i;
// kdy se denní limit obnoví, když to poskytovatel sám neřekne: OpenRouter o půlnoci UTC, Gemini o půlnoci v Kalifornii
const nextUtc = (now, hour) => { const d = new Date(now); d.setUTCHours(hour, 0, 0, 0); if (d.getTime() <= now) d.setUTCDate(d.getUTCDate() + 1); return d.getTime(); };
const RESET = { openrouter: (now) => nextUtc(now, 0), gemini: (now) => nextUtc(now, 8) };

/** @returns {{ calls: number, tokens: number, rows: Array, money: Array }} */
function usageView(today, snap, nameOf = (id) => id, now = Date.now()) {
  const per = new Map();
  for (const m of today?.models || []) {
    const id = m.key.split('/')[0];
    if (!per.has(id)) per.set(id, { id, name: nameOf(id), calls: 0, ok: 0, tokens: 0, models: [], until: null, open: 0, paused: 0, okAt: 0, quotaAt: 0 });
    const r = per.get(id);
    r.calls += m.calls; r.ok += m.ok; r.tokens += m.tokens || 0;
    r.okAt = Math.max(r.okAt, m.okAt || 0); r.quotaAt = Math.max(r.quotaAt, m.quotaAt || 0);
    if (m.ok) r.models.push([m.key.split('/').pop().replace(/:free$/, ''), m.ok]);
  }
  for (const m of snap?.models || []) {
    const r = per.get(String(m.provider || m.model.split('/')[0]).replace(/^z-/, ''));
    if (!r) continue; // jen poskytovatelé, kteří dnes opravdu něco dělali
    const until = Math.max(m.pausedUntil || 0, m.classUntil || 0);
    if (until > now) { r.paused++; r.until = r.until ? Math.min(r.until, until) : until; } else r.open++;
  }
  const rows = [...per.values()].map((r) => {
    // po limitu = všechny modely v pauze, nebo naposledy odmítl kvůli kvótě a od té doby neodpověděl
    const spent = r.quotaAt > r.okAt, limited = spent || (r.paused > 0 && r.open === 0);
    const until = (r.paused > 0 && r.open === 0 && r.until) || (spent && RESET[r.id]?.(now)) || null;
    return { id: r.id, name: r.name, calls: r.calls, ok: r.ok, tokens: r.tokens, until: limited ? until : null,
      state: limited ? 'limit' : r.ok ? 'ok' : 'silent', models: r.models.sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]) };
  }).sort((a, b) => Number(b.state === 'ok') - Number(a.state === 'ok') || b.tokens - a.tokens || b.calls - a.calls);
  const money = (snap?.balances || []).filter((b) => Number.isFinite(b.remainingUsd)).map((b) => ({ id: b.id, name: b.name, left: b.remainingUsd, of: b.limitUsd || null }));
  return { calls: today?.calls || 0, ok: rows.reduce((n, r) => n + r.ok, 0), tokens: rows.reduce((n, r) => n + r.tokens, 0), rows, money };
}
/** Záznamy OmniRoute + volání mimo něj. Bez druhé části přehled hlásil „Dnes zatím nic neodešlo“, dokud OmniRoute neběžel. */
function withDirect(today, direct = []) {
  if (!direct.length) return today;
  const per = new Map((today?.models || []).map((m) => [m.key, { ...m }])); let calls = today?.calls || 0;
  for (const d of direct) {
    const m = per.get(d.key) || { key: d.key, calls: 0, ok: 0, errors: 0, tokens: 0 }; calls += d.calls;
    for (const k of ['calls', 'ok', 'errors', 'tokens']) m[k] = (m[k] || 0) + (d[k] || 0);
    for (const k of ['okAt', 'quotaAt']) m[k] = Math.max(m[k] || 0, d[k] || 0);
    per.set(d.key, m);
  }
  return { ...today, calls, models: [...per.values()] };
}
module.exports = { usageView, withDirect, QUOTA_RE };
