import fs from 'node:fs';
// Native OpenCode sessions keep the standard tools, skills and preset hooks.
// deepseek-v4.1-flash-free measured 444/444 OK (7.4 s median!) on native OpenCode; when Zen temporarily
// throttles it past 90 s, nativeTiers.slow() cools it down for 3 min so fast models take over automatically.
const fast = ['deepseek-v4.1-flash-free', 'mimo-v2.6-flash-free', 'nemotron-3.5-lightning-free', 'hy4-flash-free', 'iceman-free'];
const code = ['deepseek-v4.1-flash-free', 'mimo-v2.6-flash-free', 'muse-ember-1.1-free', 'flint-v1.1-free', 'big-pickle'];
const context = ['nemotron-3.5-super-vl-free', 'muse-ember-1.1-free', 'subq-savant-1.4-free', 'hy4-flash-free'];
const all = (...lists) => [...new Set(lists.flat())];
export const candidates = {
  auto: all(code, fast, context), max: all(code, context, fast),
  high: all(code, fast, context), mid: context, low: all(fast, code, context),
};
const contextFloor = { auto: 128000, max: 128000, high: 128000, mid: 512000, low: 128000 };
const tierProviders = new Set(['zdarma', 'opencode-omniroute']);
const freeWithTools = (model) => model?.providerID === 'opencode' && model.cost?.input === 0 && model.cost?.output === 0
  && model.capabilities?.toolcall === true;

// Volný limit OpenCode je společný pro všechny jeho volné modely (26. 12. 2026: šest modelů odmítlo v tutéž chvíli „Free usage limit
// reached“). Dřív se odložil jen ten, který narazil, a každá další zpráva zkoušela další z téže vyčerpané sady. OpenCode k odmítnutí
// přidává, kdy to zkusit znovu; do té doby se žádný volný model nezkouší. V souboru vedle pluginu, ať to vědí všechny otevřené složky.
export const FREE_LIMIT = /free usage (?:limit|exceeded)|FreeUsageLimit|free_tier_limit/i;
const LIMIT_MIN = 5 * 60000, LIMIT_MAX = 24 * 3600000;

export function zenTierRouter(client, enabled, aliases = {}, limitFile = null) {
  let spent = 0, readAt = 0;
  const spentUntil = () => {
    if (limitFile && Date.now() - readAt > 2000) { readAt = Date.now(); try { spent = Number(JSON.parse(fs.readFileSync(limitFile, 'utf8')).until) || 0; } catch { /* bez limitu */ } }
    return spent > Date.now() && spent < Date.now() + LIMIT_MAX + 60000 ? spent : 0;
  };
  const setSpent = (until) => { spent = until; readAt = Date.now(); if (limitFile) try { if (until) fs.writeFileSync(limitFile, JSON.stringify({ until })); else fs.rmSync(limitFile, { force: true }); } catch { /* jen v paměti */ } };
  const tiers = new Set(Array.isArray(enabled) ? enabled : []);
  const cooling = new Map();
  let catalog;
  let expires = 0;
  // delší pauzu kratší nepřepíše (chyba po watchdogu by 3 min zkrátila na 2)
  const cool = (id, ms) => { if (id) cooling.set(id, Math.max(cooling.get(id) || 0, Date.now() + ms)); };
  return {
    async select(model, parts) {
      if (!tiers.size || !tierProviders.has(model?.providerID) || spentUntil()) return null;
      const tier = (Object.hasOwn(aliases, model.modelID) ? aliases[model.modelID] : model.modelID)?.replace(/^zdarma-/, '');
      if (!tiers.has(tier) || !Object.hasOwn(candidates, tier) || parts.some((p) => p?.type === 'file')) return null;
      // The local router owns the live connection state, including key changes after startup.
      const route = process.env.CZEK_ROUTE_URL; let first = null; // jen tyhle modely mají přednost před závodem (změřené, src/main.js zenFirst)
      if (route && /^http:\/\/127\.0\.0\.1:\d+\/czek\/free-route\/$/.test(route)) {
        try {
          const r = await fetch(route + tier, { redirect: 'error', signal: AbortSignal.timeout(350) });
          if (r.status === 204) return null;
          if (r.status === 200) { const j = await r.json(); if (Array.isArray(j?.first)) first = j.first; }
        } catch { /* Offline router: keep native Zen fallback. */ }
      }
      if (Date.now() >= expires) {
        try {
          // bez zrušení: zrušený první dotaz by složku nechal bez modelů (src/ocGet.js)
          const result = await Promise.race([client?.config?.providers(), new Promise((_, no) => { setTimeout(no, 1500, new Error('timeout')).unref?.(); })]);
          catalog = result?.data?.providers?.find((p) => p.id === 'opencode')?.models;
          expires = Date.now() + (catalog ? 60000 : 10000);
        } catch { return null; }
      }
      const extra = Object.keys(catalog || {}).filter((key) => key.endsWith('-free')).sort();
      const id = (first || all(candidates[tier], extra)).find((key) => (cooling.get(key) || 0) <= Date.now()
        && freeWithTools(catalog?.[key]) && catalog[key].limit?.context >= contextFloor[tier]);
      return id ? { providerID: 'opencode', modelID: id } : null;
    },
    failed(modelID, why = '') { // vyčerpaný volný limit se za dvě minuty neobnoví
      cool(modelID, /limit|quota|429/i.test(why) ? 30 * 60000 : 2 * 60000);
    },
    /** Došel společný volný limit; next = kdy to podle OpenCode zkusit znovu. Vrací, do kdy se volné modely vynechají. */
    limit(next = 0) {
      const now = Date.now(), until = next > now ? Math.min(now + LIMIT_MAX, Math.max(now + LIMIT_MIN, next)) : now + 30 * 60000;
      if (!(next > now) && spentUntil()) return spent; // přesný čas nepřepisovat odhadem
      setSpent(until); return until;
    },
    slow(modelID) { // volá jen watchdog po překročení svého limitu, ať je nastavený jakkoli
      cool(modelID, 3 * 60000);
    },
    ok(modelID) {
      if (modelID) cooling.delete(modelID);
      if (spentUntil()) setSpent(0); // odpověděl → limit se už uvolnil
    },
  };
}
