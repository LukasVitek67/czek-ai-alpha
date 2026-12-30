'use strict';

const { internal } = require('../guard/task-kind.cjs');
const core = require('../workspaceCore')(internal);
const { ocGet } = require('../ocGet');

// Only visible conversation text, never tool payloads, private reasoning, hidden directives or attachments.
function visible(items) {
  return items.filter(row => row?.visibility === 'local' && !row.item?.senderThreadId &&
    ['user_message', 'assistant_message'].includes(row.item?.type) && typeof row.item.text === 'string')
    .map(({ item }) => ({ role: item.type === 'user_message' ? 'user' : 'assistant', text: item.text }));
}
function scrub(text) {
  return text.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi, '[…]')
    .replace(/\b(?:sk-|nvapi-|gsk_|hf_|gh[pousr]_|github_pat_|AIza)[\w.-]{12,}/g, '[…]')
    .replace(/((?:api[_-]?key|password|token|secret|heslo|authorization)["']?\s*[:=]\s*["']?|bearer\s+)(?:bearer\s+)?[^\s"',;]+/gi, '$1[…]')
    .replace(/(\w+:\/\/)[^\s/@:]+:[^\s/@]+@/g, '$1[…]@');
}
function excerpt(messages, en) {
  const turns = messages.filter(m => m.text?.trim()).slice(-8);
  let budget = 7400;
  const output = [];
  for (const m of turns.reverse()) {
    if (budget < 180) break;
    const label = m.role === 'user' ? (en ? 'Request' : 'Zadání') : (en ? 'Response' : 'Odpověď');
    const text = scrub(m.text.trim()), limit = Math.min(2800, budget);
    const value = text.length <= limit ? text : text.slice(0, Math.floor(limit / 2)) + '\n[…]\n' + text.slice(-Math.floor(limit / 2));
    output.unshift(label + '\n' + value);
    budget -= value.length + 20;
  }
  return output.join('\n\n');
}

async function chatText(target, en) {
  const { origin, dir, id } = target;
  if (!/^ses_[\w-]+$/.test(id || '')) return '';
  const r = await ocGet(origin + '/session/' + id + '/message?limit=30&directory=' + encodeURIComponent(dir));
  if (!r.ok) throw new Error('history');
  const data = await r.json();
  return excerpt(core.history(data).flatMap(turn => turn.messages), en);
}
async function studioText(server, id, en) {
  if (!id) return '';
  const data = await server.json('/api/orchestration/threads/' + encodeURIComponent(id) + '/transcript');
  return excerpt(visible(data.items), en);
}

// Run in the selected editor only, after the user previews and confirms. Never dispatch Enter or replace a draft.
function insert(text, studio, url) {
  const hasModal = [...document.querySelectorAll('dialog[open],[role="dialog"]:not([hidden]):not([data-state="closed"]):not([data-closed])')]
    .some(d => !d.closest('[aria-hidden="true"],[inert]') && (typeof d.checkVisibility === 'function'
      ? d.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      : d.getClientRects().length > 0));
  if (location.href !== url || hasModal) return false;
  const selector = studio
    ? '[data-chat-composer-main-surface] [contenteditable="true"],[data-testid="composer-editor"][contenteditable="true"],[data-testid="composer-editor"] [contenteditable="true"]'
    : '[data-component="prompt-input"][contenteditable="true"],form [contenteditable="true"][aria-label="Prompt"]';
  const fields = [...document.querySelectorAll(selector)].filter(n => n.getClientRects().length && !n.closest('[inert]'));
  if (fields.length !== 1) return false;
  const field = fields[0];
  field.focus();
  const sel = getSelection();
  sel.selectAllChildren(field); sel.collapseToEnd();
  return document.execCommand('insertText', false, (field.innerText.trim() ? '\n\n' : '') + text);
}
async function addToDraft(wc, text, studio, url) {
  if (!wc || wc.isDestroyed() || wc.getURL() !== url || typeof text !== 'string' || text.length > 12000 || !text.trim()) return false;
  return wc.executeJavaScript('(' + insert + ')(...' + JSON.stringify([text, studio, url]) + ')');
}
module.exports = { visible, scrub, excerpt, chatText, studioText, insert, addToDraft };
