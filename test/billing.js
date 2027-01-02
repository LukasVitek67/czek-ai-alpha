'use strict';
const assert = require('assert');
const { parseQuotaError, fetchProviderBalance, summarizeOmniUsage, QUOTA_UNIT } = require('../src/billing');

(async () => {
  // 1) parseQuotaError (ASCII $ and fullwidth ＄)
  const p1 = parseQuotaError('[403]: token quota is not enough, token remain quota: \uFF040.656774, need quota: \uFF041.385352');
  assert.strictEqual(p1.remainingUsd, 0.656774);
  assert.strictEqual(p1.neededUsd, 1.385352);
  const p2 = parseQuotaError('token remain quota: $2.50, need quota: $3.00');
  assert.strictEqual(p2.remainingUsd, 2.5);
  assert.strictEqual(p2.neededUsd, 3);
  assert.strictEqual(parseQuotaError('some random 500 error'), null);

  // 2) billing-api success
  const b1 = await fetchProviderBalance(
    { id: 'venus', name: 'Venus API', baseUrl: 'https://api.venusapi.dev/v1', key: 'fake-key' },
    {
      fetchImpl: async (url) => {
        if (url.includes('/billing/subscription')) return { ok: true, status: 200, json: async () => ({ hard_limit_usd: 10 }) };
        if (url.includes('/billing/usage')) return { ok: true, status: 200, json: async () => ({ total_usage: 350 }) };
        return { ok: false, status: 404, json: async () => ({}) };
      },
    }
  );
  assert.strictEqual(b1.source, 'billing-api');
  assert.strictEqual(b1.limitUsd, 10);
  assert.strictEqual(b1.usedUsd, 3.5);
  assert.strictEqual(b1.remainingUsd, 6.5);

  // 3) user-self fallback
  const b2 = await fetchProviderBalance(
    { id: 'venus', name: 'Venus API', baseUrl: 'https://api.venusapi.dev/v1', key: 'fake-key' },
    {
      fetchImpl: async (url) => {
        if (url.includes('/api/user/self')) return { ok: true, status: 200, json: async () => ({ data: { quota: QUOTA_UNIT * 1.5, used_quota: QUOTA_UNIT * 8.5 } }) };
        return { ok: false, status: 401, json: async () => ({}) };
      },
    }
  );
  assert.strictEqual(b2.source, 'user-self');
  assert.strictEqual(b2.remainingUsd, 1.5);
  assert.strictEqual(b2.usedUsd, 8.5);
  assert.strictEqual(b2.limitUsd, 10);

  // 4) 403 error fallback when endpoints return 401
  const b3 = await fetchProviderBalance(
    { id: 'venus', name: 'Venus API', baseUrl: 'https://api.venusapi.dev/v1', key: 'fake-key' },
    {
      fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }),
      lastError: '[403]: token quota is not enough, token remain quota: \uFF040.656774, need quota: \uFF041.385352',
    }
  );
  assert.strictEqual(b3.source, 'error-403');
  assert.strictEqual(b3.remainingUsd, 0.656774);
  assert.strictEqual(b3.neededUsd, 1.385352);

  // 5) Never leaks key
  assert.ok(!JSON.stringify([b1, b2, b3]).includes('fake-key'));

  // 6) summarizeOmniUsage
  const sum = summarizeOmniUsage([
    { status: 200, tokensIn: 1000, tokensOut: 200, cacheRead: 9000, cacheWrite: 500 },
    { status: 200, tokensIn: 0, tokensOut: 100, cacheRead: 0, cacheWrite: 0 },
    { status: 403, tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0 },
    { status: 0, tokensIn: 99999, tokensOut: 0 },
  ]);
  assert.strictEqual(sum.calls, 3);
  assert.strictEqual(sum.ok, 2);
  assert.strictEqual(sum.tokensIn, 1000);
  assert.strictEqual(sum.tokensOut, 300);
  assert.strictEqual(sum.cacheRead, 9000);
  assert.strictEqual(sum.cacheHitPct, 90);

  // klíč, na který služba zůstatek neprozradí, se neptá každou minutu znovu; jiný klíč a 6 h ano
  { let n = 0; const fetchImpl = async () => { n++; return { ok: false, status: 401 }; }, c = { id: 'venus', baseUrl: 'https://x.test/v1', key: 'k1' }, now = Date.now(), jdi = (p, at) => require('../src/billing').fetchAllBalances([p], { fetchImpl, now: at });
    const a = await jdi(c, now), prvni = n; await jdi(c, now + 60000); assert.strictEqual(n, prvni, 'za minutu bez dotazu'); assert.strictEqual(a[0].error, 'HTTP 401'); await jdi({ ...c, key: 'k2' }, now + 60000); assert.ok(n > prvni, 'nový klíč se zkusí'); const m = n; await jdi(c, now + 7 * 3600e3); assert.ok(n > m, 'po 6 h znovu'); }

  console.log('billing OK');
})();
