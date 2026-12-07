'use strict';
// Režim „povolit vše“: agent OpenCode se zeptá na oprávnění (událost permission.asked / permission.updated) a czek-ai za
// uživatele odpoví „povolit jednou“ přes API OpenCode. „Jednou“, ne „vždy“: do konfigurace se nic trvale nezapisuje.
// Novější API: POST /permission/<id>/reply {reply}; starší: POST /session/<sid>/permissions/<id> {response}.
function replyFor(ev) {
  const t = ev?.payload?.type; const pr = ev?.payload?.properties || {};
  if ((t !== 'permission.asked' && t !== 'permission.updated') || !pr.id) return null;
  const q = ev.directory && ev.directory !== 'global' ? '?directory=' + encodeURIComponent(ev.directory) : '';
  const id = encodeURIComponent(pr.id);
  if (t === 'permission.asked') return { path: `permission/${id}/reply${q}`, body: { reply: 'once' }, pr };
  return { path: `session/${encodeURIComponent(pr.sessionID)}/permissions/${id}${q}`, body: { response: 'once' }, pr };
}
// vrací Promise (nebo null, když událost není žádost o oprávnění); chyby jen do logu
function autoAllow(base, ev, log = () => {}) {
  const r = replyFor(ev);
  if (!r) return null;
  return fetch(String(base).replace(/\/?$/, '/') + r.path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r.body), signal: AbortSignal.timeout(10000) })
    .then((res) => { log('[povolit vše]', res.ok ? 'povoleno' : 'HTTP ' + res.status, String(r.pr.permission || r.pr.type || ''), JSON.stringify(r.pr.patterns || r.pr.pattern || '').slice(0, 120)); return res.ok; })
    .catch((e) => { log('[povolit vše] selhalo:', e.message); return false; });
}
module.exports = { autoAllow, replyFor };
