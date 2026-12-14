'use strict';
// Checks only the local OmniRoute routes already configured by czek-ai.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { canonicalModel } = require('../src/tiers');

const root = 'http://127.0.0.1:20129';
const out = process.argv[2] || path.join(os.tmpdir(), 'czek-route-audit.jsonl');
const managed = (row) => row.description === 'zdarma-tier' || row.description === 'zdarma-united';
const refOf = (entry) => typeof entry === 'string' ? entry : entry?.model;

async function get(route) {
  const res = await fetch(root + route, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${route}: HTTP ${res.status}`);
  return res.json();
}

function sameFamily(ref, reported) {
  if (!reported) return false;
  const id = ref.slice(ref.indexOf('/') + 1);
  return ref === reported || id === reported ||
    canonicalModel({ id }).slug === canonicalModel({ id: reported }).slug;
}

async function check(ref, advertised) {
  try {
    const r = await fetch(root + '/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: ref, stream: false, max_tokens: 96, messages: [{ role: 'user', content: 'Reply with the single word READY.' }] }),
      signal: AbortSignal.timeout(17000),
    });
    const j = await r.json().catch(() => null);
    const message = j?.error?.message || '';
    const text = j?.choices?.[0]?.message?.content || '';
    let result;
    if (r.ok) {
      result = sameFamily(ref, j?.model)
        ? (/\bREADY\b/i.test(text) ? 'ready' : 'no-answer') : 'unverified-identity';
    } else if (r.status === 404 || /(not available in the active live catalog|model[_ ]not[_ ]found|unknown model)/i.test(message)) {
      result = 'gone';
    } else if (r.status === 429 || /reset after|rate.?limit|cooldown/i.test(message)) {
      result = 'limited';
    } else if (r.status === 401 || r.status === 403 || r.status === 402) {
      result = 'access';
    } else {
      result = 'upstream-error';
    }
    return { ref, advertised, status: r.status, result };
  } catch (e) {
    return { ref, advertised, result: e.name === 'TimeoutError' ? 'timeout' : 'transport' };
  }
}

(async () => {
  const [{ combos }, { data }] = await Promise.all([get('/api/combos'), get('/v1/models')]);
  const configured = combos.filter(managed);
  const refs = [...new Set(configured.flatMap((c) => c.models.map(refOf)).filter(Boolean))];
  const advertised = new Set(data.map((m) => m.id));
  const fd = fs.openSync(out, 'wx');
  const write = (value) => fs.writeSync(fd, JSON.stringify(value) + '\n');
  try {
    write({ at: new Date().toISOString(), combos: configured.length, refs });
    let next = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (next < refs.length) {
        const ref = refs[next++];
        write(await check(ref, advertised.has(ref)));
      }
    }));
    write({ completed: true });
    console.log(`Audit complete: ${refs.length} routes in ${configured.length} combos`);
  } finally { fs.closeSync(fd); }
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
