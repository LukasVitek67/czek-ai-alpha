'use strict';

// A small view of the existing OpenCode event stream, shared across project folders.
// Only IDs, request counts and state cross into the chat page. Never forward the
// prompt, permission targets, tool arguments, or provider error body.
function threadActivity(publish) {
  const running = new Set(), errors = new Set(), requests = new Map();
  let last = '';
  const snapshot = () => {
    const waiting = new Map();
    for (const id of requests.values()) waiting.set(id, 1 + (waiting.get(id) || 0));
    return { running: [...running], errors: [...errors], waiting: [...waiting] };
  };
  const emit = () => {
    const state = snapshot(), next = JSON.stringify(state);
    if (last !== next) { last = next; publish(state); }
  };
  function update(event) {
    const p = event?.properties;
    if (!p) return;
    const type = event.type;
    const id = p.sessionID || p.info?.sessionID;
    if (/^(question|permission)\.(replied|rejected)$/.test(type)) {
      if (requests.delete(p.requestID || p.permissionID || p.id)) emit();
      return;
    }
    if (type === 'session.deleted') {
      const removed = p.info?.id || id;
      running.delete(removed); errors.delete(removed);
      for (const [k, sid] of requests) if (sid === removed) requests.delete(k);
    } else if (typeof id !== 'string' || !id) return;
    else if (type === 'session.status' || type === 'session.idle') {
      if (p.status?.type === 'busy' || p.status?.type === 'retry') {
        if (running.has(id) && !errors.has(id)) return;
        running.add(id); errors.delete(id);
      } else if (!running.delete(id)) return;
    } else if (type === 'session.error') {
      running.delete(id);
      if (!/abort/i.test(p.error?.name || '')) errors.add(id);
      if (errors.size > 200) errors.delete(errors.values().next().value);
    } else if ((type === 'question.asked' || type === 'permission.asked') && p.id) {
      requests.set(p.id, id);
    } else return;
    emit();
  }
  function reconnect(items = []) {
    running.clear(); requests.clear();
    for (const p of items) if (typeof p?.id === 'string' && typeof p.sessionID === 'string') requests.set(p.id, p.sessionID);
    emit();
  }
  return { update, reconnect, snapshot };
}
module.exports = threadActivity;
