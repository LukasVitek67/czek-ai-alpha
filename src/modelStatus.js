'use strict';

// Keep global usage logs (including failed probes and race losers) out of chat status.
function modelStatus({ label = () => null } = {}) { // label(poskytovatel, model) = jména programů s předplatným (src/agents)
  const completed = new Map();
  function remember(sid, answer) {
    completed.delete(sid);
    completed.set(sid, answer);
    if (completed.size > 100) completed.delete(completed.keys().next().value);
  }
  function recordProxy({ session, model, providerName, tier, at, ms, ok, outputTruncated }) {
    if (!session || !model || ok !== true) return;
    remember(session, { ok, model, providerName, tier, at, ms,
      ...(outputTruncated === true ? { outputTruncated: true } : {}) });
  }
  function record(rec) {
    const sid = rec.headers?.['x-czek-session'];
    const up = rec.upstream;
    // Local compaction is traced like a successful call, but no model answered it.
    if (!sid || rec.error || !up?.model || up.model === 'czek-ai/shrnuti' || !(up.status >= 200 && up.status < 300)) return;
    // Only the explicit united-model quota fallback in race.js sets this top-level field.
    const quotaFallbackToMax = rec.fallback === 'zdarma-max' && !!rec.combo
      && rec.combo !== rec.fallback && up.model !== rec.fallback && up.model !== rec.combo;
    remember(sid, { ok: true, model: up.model, providerName: up.provider || 'OmniRoute',
      tier: rec.combo, at: Date.now(), ms: rec.totalMs,
      ...(rec.response?.finish === 'length' ? { outputTruncated: true } : {}),
      ...(quotaFallbackToMax ? { quotaFallbackToMax: true } : {}) });
  }
  function direct(key, since) {
    if (!key || /^(zdarma|opencode-omniroute)\//.test(key)) return null;
    const [provider, ...name] = key.split('/');
    const own = label(provider, name.join('/')); if (own) return { ...own, since };
    return { model: name.join('/'), providerName: provider === 'opencode' ? 'OpenCode' : provider, since };
  }
  function read(sid, s, races, proxy) {
    if (!sid) return { current: [], last: null };
    const race = races.filter(r => r.session === sid).sort((a,b) => b.t - a.t)[0];
    const current = [];
    if (race?.winner) current.push({ model: race.winner, providerName: 'OmniRoute', tier: race.combo, since: race.t });
    else if (race) {
      for (const r of race.runners.filter(r => ['čeká','odpovídá'].includes(r.state))) {
        current.push({ model: r.model, providerName: 'OmniRoute', tier: race.combo, since: r.since, pending: true });
      }
    }
    for (const [id, row] of proxy?.current || []) if (proxy.sessions?.get(id) === sid) current.push(row);
    const native = direct(s?.model, s?.modelAt);
    if (!current.length && native && !s.failed && s.status === 'busy' && s.modelAt >= s.since - 1000 && Date.now() - s.lastAt < 180000) current.push(native);
    const previous = direct(s?.lastSuccess?.model, s?.lastSuccess?.at);
    const last = [completed.get(sid), proxy?.last?.session === sid && proxy.last.ok && proxy.last,
      previous && { ...previous, ok: true, at: previous.since, ms: 0 }].filter(Boolean).sort((a,b) => b.at - a.at)[0];
    return { current, last: last || null };
  }
  return { record, recordProxy, read };
}
module.exports = modelStatus;
