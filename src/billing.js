'use strict';
// Zůstatky a spotřeba placených OpenAI/Anthropic-kompatibilních API (např. Venus / NewAPI / OneAPI).
// Nikdy nevrací ani neloguje API klíč.

const QUOTA_UNIT = 500000; // standardní přepočet NewAPI/OneAPI: 500 000 jednotek = 1 USD
const AMT_RE = /remain(?:ing)?\s+quota\s*[:=]\s*[$＄]?\s*([0-9]+(?:\.[0-9]+)?)|need\s+quota\s*[:=]\s*[$＄]?\s*([0-9]+(?:\.[0-9]+)?)/gi;

function parseQuotaError(text) {
  const s = String(text || '');
  if (!/quota|balance|insufficient/i.test(s)) return null;
  let remainingUsd = null;
  let neededUsd = null;
  for (const m of s.matchAll(AMT_RE)) {
    if (m[1] != null) remainingUsd = Number(m[1]);
    if (m[2] != null) neededUsd = Number(m[2]);
  }
  if (remainingUsd == null && neededUsd == null) return null;
  return { remainingUsd, neededUsd, raw: s.slice(0, 200) };
}

function originOf(baseUrl) {
  try { return new URL(String(baseUrl || '').trim()).origin; } catch { return ''; }
}

async function getJsonSafe(fetchImpl, url, headers, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  t.unref?.();
  try {
    const r = await fetchImpl(url, { method: 'GET', headers, signal: ctrl.signal });
    const status = r.status;
    if (!r.ok) return { ok: false, status, data: null };
    return { ok: true, status, data: await r.json().catch(() => null) };
  } catch (e) {
    return { ok: false, status: 0, error: e?.message || String(e), data: null };
  } finally {
    clearTimeout(t);
  }
}

async function fetchProviderBalance(prov, opts = {}) {
  const fetchImpl = opts.fetchImpl || global.fetch;
  const id = prov?.id || '';
  const name = prov?.name || id;
  const origin = originOf(prov?.baseUrl);
  const key = prov?.key || '';
  const out = {
    id,
    name,
    origin,
    remainingUsd: null,
    usedUsd: null,
    limitUsd: null,
    neededUsd: null,
    source: 'none',
    checkedAt: Date.now(),
    error: null,
  };
  if (!origin || !key || typeof fetchImpl !== 'function') {
    const parsed = parseQuotaError(opts.lastError);
    if (parsed) Object.assign(out, parsed, { source: 'error-403' });
    return out;
  }

  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };

  // 1) Standard NewAPI / OneAPI / OpenAI-style billing endpoints
  const sub = await getJsonSafe(fetchImpl, `${origin}/v1/dashboard/billing/subscription`, headers, opts.timeoutMs);
  if (sub.ok && sub.data && typeof sub.data.hard_limit_usd === 'number') {
    out.limitUsd = sub.data.hard_limit_usd;
    const now = new Date();
    const start = new Date(now.getTime() - 30 * 86400e3).toISOString().slice(0, 10);
    const end = new Date(now.getTime() + 86400e3).toISOString().slice(0, 10);
    const use = await getJsonSafe(fetchImpl, `${origin}/v1/dashboard/billing/usage?start_date=${start}&end_date=${end}`, headers, opts.timeoutMs);
    if (use.ok && use.data && typeof use.data.total_usage === 'number') {
      out.usedUsd = use.data.total_usage / 100;
      if (out.limitUsd >= 0 && out.limitUsd < 1e7) out.remainingUsd = Math.max(0, out.limitUsd - out.usedUsd);
    }
    out.source = 'billing-api';
    return out;
  }

  // 2) Fallback NewAPI /api/user/self
  const self = await getJsonSafe(fetchImpl, `${origin}/api/user/self`, headers, opts.timeoutMs);
  const d = self.data?.data || self.data;
  if (self.ok && d && (typeof d.quota === 'number' || typeof d.used_quota === 'number')) {
    if (typeof d.quota === 'number') out.remainingUsd = d.quota / QUOTA_UNIT;
    if (typeof d.used_quota === 'number') out.usedUsd = d.used_quota / QUOTA_UNIT;
    if (out.remainingUsd != null && out.usedUsd != null) out.limitUsd = out.remainingUsd + out.usedUsd;
    out.source = 'user-self';
    return out;
  }

  // 3) Fallback to last 403 quota error if available
  const parsed = parseQuotaError(opts.lastError);
  if (parsed) {
    out.remainingUsd = parsed.remainingUsd;
    out.neededUsd = parsed.neededUsd;
    out.source = 'error-403';
    out.error = sub.status ? `billing HTTP ${sub.status}` : sub.error || null;
    return out;
  }

  out.error = sub.status ? `HTTP ${sub.status}` : self.status ? `HTTP ${self.status}` : (sub.error || self.error || null);
  return out;
}

// Služba, která zůstatek na tenhle klíč neprozradí (401, 403, 404), se neptá znovu každou minutu, ale až za 6 h nebo s jiným klíčem.
const refused = new Map(), REFUSED_MS = 6 * 3600e3;
async function fetchAllBalances(customProviders, opts = {}) {
  const list = (Array.isArray(customProviders) ? customProviders : []).filter((c) => c && c.id && c.baseUrl && c.key);
  const lastErrors = opts.lastErrors || {};
  const now = opts.now || Date.now();
  return Promise.all(list.map(async (c) => {
    const id = `${c.id}|${c.baseUrl}|${c.key}`, lastError = lastErrors[c.id] || '', old = refused.get(id);
    if (old && now - old.at < REFUSED_MS && old.lastError === lastError) return old.r;
    const r = await fetchProviderBalance(c, { ...opts, lastError });
    if (/HTTP 40[134]$/.test(r.error || '')) refused.set(id, { at: now, lastError, r }); else refused.delete(id);
    return r;
  }));
}

function summarizeOmniUsage(rows) {
  let calls = 0; let ok = 0; let tokensIn = 0; let tokensOut = 0; let cacheRead = 0; let cacheWrite = 0;
  for (const r of rows || []) {
    if (!r || r.status === 0) continue;
    calls++;
    if (Number(r.status) >= 200 && Number(r.status) < 300) ok++;
    tokensIn += Number(r.tokensIn ?? r.prompt_tokens ?? r.tokens_in ?? 0) || 0;
    tokensOut += Number(r.tokensOut ?? r.completion_tokens ?? r.tokens_out ?? 0) || 0;
    cacheRead += Number(r.cacheRead ?? r.cache_read_input_tokens ?? 0) || 0;
    cacheWrite += Number(r.cacheWrite ?? r.cache_creation_input_tokens ?? 0) || 0;
  }
  const denom = tokensIn + cacheRead;
  const cacheHitPct = denom > 0 ? Math.round((cacheRead / denom) * 100) : null;
  return { calls, ok, tokensIn, tokensOut, cacheRead, cacheWrite, cacheHitPct };
}

module.exports = { parseQuotaError, fetchProviderBalance, fetchAllBalances, summarizeOmniUsage, QUOTA_UNIT };
