'use strict';
// Předplatné, které uživatel už má (ChatGPT Plus/Pro, GitHub Copilot, SuperGrok, Poe, GitLab Duo) → modely přímo v chatu.
// Přihlášení i dotazy dělá samo OpenCode svými vestavěnými přihlášeními (GET /provider/auth); GitHub to pro Copilot
// výslovně podporuje (github.blog/changelog 16. 1. 2026). czek-ai jen spustí přihlášení, otevře stránku v prohlížeči
// uživatele a počká na výsledek. Tokeny nevidí, nikam neposílá a přes OmniRoute ani závod modelů nejdou.
const ACCOUNTS = [
  { id: 'openai', name: 'ChatGPT', plan: ['Předplatné Plus nebo Pro', 'Plus or Pro plan'], models: /^gpt-(5\.[3-9]|[6-9])/, show: 'GPT-6', prefer: /browser/i },
  { id: 'github-copilot', name: 'GitHub Copilot', plan: ['Pro a vyšší; Free a studentský účet jen s omezením GitHubu', 'Pro and up; Free and Student only within GitHub limits'], models: /./, show: 'Claude Opus, GPT-6, Gemini 4, Grok', inputs: { deploymentType: 'github.com' } },
  { id: 'xai', name: 'SuperGrok', plan: ['Předplatné SuperGrok', 'SuperGrok plan'], models: /^grok-\d/, show: 'Grok 4' },
  { id: 'poe', name: 'Poe', plan: ['Body z účtu Poe', 'Points of a Poe account'], models: /./, show: 'Claude, GPT, Gemini' },
  { id: 'gitlab', name: 'GitLab Duo', plan: ['Předplatné s GitLab Duo', 'Plan with GitLab Duo'], models: /./, show: 'Claude', inputs: { instanceUrl: 'https://gitlab.com' } },
];
const WAIT_MS = 10 * 60000;

/** @param {{ ocUrl: () => string|null, openUrl: (url: string) => any, log?: Function, onChange?: Function, waitMs?: number }} o */
function ocAccounts(o) {
  const log = o.log || (() => {});
  let pending = null; // { id, url, code: potřebuje opsat kód, text, stop, method }
  const last = new Map(); // id → poslední chyba
  // Celý katalog (/provider) server na 1,5 s zastaví (src/ocProviders.js) → jednou; kdo je připojený, řekne pokaždé malý seznam.
  // Přihlášení, které OpenCode načte až po restartu, si do té doby pamatuje `fresh`.
  let known = null; const fresh = new Map();
  const api = async (method, p, body, ms = 15000, signal) => {
    const base = o.ocUrl(); if (!base) throw new Error('OpenCode neběží');
    // zrušit jde jen čekání na přihlášení (signal); obyčejný dotaz se nechá doběhnout
    const r = await (signal ? (u, o2) => fetch(u, { ...o2, signal: AbortSignal.any([AbortSignal.timeout(ms), signal]) }) : (u, o2) => require('./ocGet').ocGet(u, ms, o2))(base.replace(/\/$/, '') + p, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    if (!r.ok) throw new Error((j?.data?.message || j?.message || j?.name || `HTTP ${r.status}`).slice(0, 200));
    return j;
  };
  const methodOf = (a, list) => { const m = (list || []).map((x, i) => ({ ...x, i })).filter((x) => x.type === 'oauth'); return (a.prefer && m.find((x) => a.prefer.test(x.label || ''))) || m[0] || null; };

  async function state() {
    let auth, now, all;
    try {
      [auth, now] = await Promise.all([api('GET', '/provider/auth'), api('GET', '/config/providers')]); const mine = new Map((now?.providers || []).map((p) => [p.id, p]));
      if (!known) { const full = await api('GET', '/provider'); if (!full?.all?.length) return { ready: true, list: [] }; known = new Map(full.all.filter((p) => ACCOUNTS.some((a) => a.id === p.id)).map((p) => [p.id, p])); for (const id of full.connected || []) if (!mine.has(id)) fresh.set(id, true); }
      all = new Map([...known, ...mine]); now = new Set(mine.keys());
    } catch (e) { return { ready: false, error: e.message, list: [] }; }
    for (const [id, v] of fresh) if (now.has(id) === v) fresh.delete(id);
    const on = { has: (id) => fresh.get(id) ?? now.has(id) };
    const list = ACCOUNTS.filter((a) => methodOf(a, auth?.[a.id]) && all.has(a.id)).map((a) => {
      const models = Object.values(all.get(a.id).models || {}).filter((m) => a.models.test(m.id) && m.status !== 'deprecated');
      return { id: a.id, name: a.name, plan: a.plan, show: a.show, connected: on.has(a.id), count: models.length, error: last.get(a.id) || '',
        waiting: pending?.id === a.id ? { url: pending.url, code: pending.code, text: pending.text } : null };
    });
    return { ready: true, list };
  }

  function cancel() { const p = pending; pending = null; p?.stop.abort(); }

  /** Spustí přihlášení a hned se vrátí; dokončení oznámí onChange. Druhý klik otevře tutéž stránku. */
  async function login(id) {
    const a = ACCOUNTS.find((x) => x.id === id); if (!a) throw new Error('neznámý účet');
    if (pending?.id === id) { await o.openUrl(pending.url); return { waiting: true }; }
    cancel(); last.delete(id);
    const m = methodOf(a, (await api('GET', '/provider/auth'))?.[id]); if (!m) throw new Error('tahle verze OpenCode přihlášení neumí');
    const r = await api('POST', `/provider/${id}/oauth/authorize`, { method: m.i, ...(a.inputs ? { inputs: a.inputs } : {}) }, 30000);
    if (!/^https:\/\//.test(r?.url || '')) throw new Error('OpenCode nevrátilo adresu přihlášení');
    const p = pending = { id, url: r.url, code: r.method === 'code', text: String(r.instructions || '').slice(0, 300), stop: new AbortController(), method: m.i };
    await o.openUrl(r.url); log(`[účty] ${id}: přihlášení otevřeno v prohlížeči`);
    if (!p.code) finish(p);
    return { waiting: true };
  }
  async function finish(p, code) {
    try {
      await api('POST', `/provider/${p.id}/oauth/callback`, { method: p.method, ...(code ? { code } : {}) }, o.waitMs || WAIT_MS, p.stop.signal);
      if (pending === p) pending = null;
      last.delete(p.id); fresh.set(p.id, true); log(`[účty] ${p.id}: přihlášeno`); o.onChange?.({ id: p.id, connected: true });
    } catch (e) {
      if (pending !== p) return; // zrušeno nebo nahrazeno jiným přihlášením
      pending = null; last.set(p.id, e.name === 'TimeoutError' ? 'přihlášení nebylo dokončené do 10 minut' : e.message);
      log(`[účty] ${p.id}: přihlášení selhalo: ${e.message}`); o.onChange?.({ id: p.id, connected: false, error: e.message });
    }
  }
  /** Kód opsaný ze stránky (jen u přihlášení, která ho chtějí). */
  async function submit(id, code) { const p = pending; if (p?.id !== id || !p.code || !String(code || '').trim()) throw new Error('přihlášení neběží'); await finish(p, String(code).trim()); if (last.has(id)) throw new Error(last.get(id)); }
  async function logout(id) {
    if (!ACCOUNTS.some((x) => x.id === id)) throw new Error('neznámý účet');
    if (pending?.id === id) cancel();
    await api('DELETE', `/auth/${id}`); last.delete(id); fresh.set(id, false); log(`[účty] ${id}: odhlášeno`); o.onChange?.({ id, connected: false });
  }
  return { state, login, submit, logout, cancel, get pending() { return pending?.id || null; } };
}
module.exports = { ocAccounts, ACCOUNTS };
