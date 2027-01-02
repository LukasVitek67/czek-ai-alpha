'use strict';
// Programy, které už místní modely spouštějí: Ollama, LM Studio a llama-server. Najdou se samy, do chatu jdou až na zapnutí.
// Ollama dává modelům krátký kontext (na menších kartách 4 096 tokenů) a zbytek zadání tiše zahodí. Agent s tím nemůže pracovat,
// proto si pro něj appka v Ollamě založí kopii nastavení modelu s kontextem 32K (/api/create, váhy se nekopírují).
const NEED = 32768;
const BASE = { ollama: 'http://127.0.0.1:11434', lmstudio: 'http://127.0.0.1:1234', llamacpp: 'http://127.0.0.1:8080' };
const NAME = { ollama: 'Ollama', lmstudio: 'LM Studio', llamacpp: 'llama-server' };
const get = async (f, url, ms = 1200, body) => { try { const r = await f(url, { redirect: 'error', signal: AbortSignal.timeout(ms), ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }); return r.ok ? await r.json() : null; } catch { return null; } };
const NOT_CHAT = /embed|rerank|whisper|tts|bge-|nomic|\bvae\b/i, OURS = /^czek-.*:32k$/;
const aliasOf = (name) => 'czek-' + name.replace(/[^a-z0-9._-]+/gi, '-').toLowerCase() + ':32k';

/** [{ id, name, url, models: [{ id, name, context, gb }] }] – jen to, co teď běží. skip = porty, které jsou naše. */
async function findServers({ fetchFn = fetch, base = BASE } = {}) {
  const [tags, lm, lm1, props, list] = await Promise.all([get(fetchFn, base.ollama + '/api/tags'), get(fetchFn, base.lmstudio + '/api/v0/models'), get(fetchFn, base.lmstudio + '/v1/models'), get(fetchFn, base.llamacpp + '/props'), get(fetchFn, base.llamacpp + '/v1/models')]), out = [];
  if (Array.isArray(tags?.models)) {
    const all = tags.models.filter((m) => m?.name && !NOT_CHAT.test(m.name)), made = new Set(all.map((m) => m.name));
    out.push({ id: 'ollama', name: NAME.ollama, url: base.ollama, models: all.filter((m) => !OURS.test(m.name)).map((m) => ({ id: m.name, name: m.name.replace(/:latest$/, ''), gb: Math.round((m.size || 0) / 1e8) / 10, context: made.has(aliasOf(m.name)) ? NEED : null, use: made.has(aliasOf(m.name)) ? aliasOf(m.name) : null, remote: /-cloud$|:cloud$/.test(m.name) || !!m.remote_host })).filter((m) => !m.remote) });
  }
  const studio = Array.isArray(lm?.data) ? lm.data.filter((m) => /^(?:llm|vlm)$/.test(m.type || 'llm')) : Array.isArray(lm1?.data) ? lm1.data : null;
  if (studio) out.push({ id: 'lmstudio', name: NAME.lmstudio, url: base.lmstudio, models: studio.filter((m) => m?.id && !NOT_CHAT.test(m.id)).map((m) => ({ id: m.id, name: m.id.split('/').pop(), context: m.loaded_context_length || m.max_context_length || null, loaded: m.state === 'loaded', use: m.id })) });
  if (props?.default_generation_settings && Array.isArray(list?.data)) out.push({ id: 'llamacpp', name: NAME.llamacpp, url: base.llamacpp, models: list.data.filter((m) => m?.id).map((m) => ({ id: m.id, name: String(m.id).split(/[\\/]/).pop().replace(/\.gguf$/i, ''), context: props.default_generation_settings.n_ctx || null, use: m.id })) });
  return out;
}

/** Připraví modely Ollamy pro agenta: kopie nastavení s kontextem 32K. Vrátí jména, která se nepovedla. */
async function prepareOllama(names, { fetchFn = fetch, base = BASE } = {}) {
  const bad = [];
  for (const name of names) { const r = await get(fetchFn, base.ollama + '/api/create', 60000, { model: aliasOf(name), from: name, parameters: { num_ctx: NEED }, stream: false }); if (r?.status !== 'success') bad.push(name); }
  return bad;
}

/** Server v síti (domácí počítač s grafikou): „192.168.1.20:8080“ nebo celá adresa → { id, name, url, key, models } */
async function readServer(address, key, { fetchFn = fetch } = {}) {
  let u; try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(address.trim()) ? address.trim() : 'http://' + address.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username) return null;
  const root = u.origin + u.pathname.replace(/\/+$/, '').replace(/\/v1(?:\/(?:models|chat\/completions))?$/, ''), headers = key ? { authorization: `Bearer ${key}` } : {};
  const ask = async (p) => { const r = await fetchFn(root + p, { headers, redirect: 'error', signal: AbortSignal.timeout(6000) }); return { status: r.status, body: r.ok ? await r.json().catch(() => null) : null }; };
  const list = await ask('/v1/models'); if (!Array.isArray(list.body?.data)) return { status: list.status };
  const ctx = (await ask('/props').catch(() => null))?.body?.default_generation_settings?.n_ctx || null;
  return { id: 'net-' + (u.host + u.pathname).replace(/[^\w]+/g, '-').replace(/-+$/, '').toLowerCase(), name: u.host, url: root, key: key || null, net: true, models: list.body.data.filter((m) => m?.id && !NOT_CHAT.test(m.id)).slice(0, 40).map((m) => ({ id: m.id, name: String(m.id).split(/[\\/]/).pop().replace(/\.gguf$/i, ''), context: ctx || m.context_length || m.max_model_len || m.meta?.n_ctx || null, use: m.id })) };
}

module.exports = { readServer, findServers, prepareOllama, aliasOf, BASE, NEED };
