'use strict';
// Nastavení appky krok za krokem (uživatel 26. 12. 2026: ať každý využije plný potenciál): které kroky jsou hotové a kdy připomínat.
// Okno průvodce a připomínka nad polem zprávy: src/setupGuide.js. Co je hotové, se pozná ze skutečného nastavení; kde rozhoduje
// uživatel („předplatné nemám“, „zálohu nechci“), platí jeho odpověď uložená v settings.setup.done.
const WIZARD = require('./wizard');
const STEPS = ['look', 'keys', 'plans', 'agent', 'sync', 'test'];
const LOCAL = new Set(['freellmapi', 'ollama', 'lmstudio', 'omniroute']);

/** Kolik služeb s modely má klíč, který naposledy neselhal. */
const keyCount = (settings, bad = []) => Object.entries(settings?.providers || {}).filter(([id, p]) => p?.key && p.enabled !== false && !LOCAL.has(id) && !bad.includes(id)).length;

/** @returns {{ steps: {id, done}[], done: number, total: number, finished: boolean, keys: number, enough: number }} */
function status(settings, { bad = [], account = false } = {}) {
  const said = settings?.setup?.done || {}, keys = keyCount(settings, bad);
  const is = { look: !!said.look, keys: keys >= WIZARD.ENOUGH, plans: account || !!said.plans, agent: !!said.agent, sync: !!settings?.sync?.enabled || !!said.sync, test: !!said.test };
  const steps = STEPS.map((id) => ({ id, done: is[id] })), done = steps.filter((s) => s.done).length;
  return { steps, done, total: STEPS.length, finished: done === STEPS.length, keys, enough: WIZARD.ENOUGH };
}
/** Uživatel krok potvrdil. Klíče potvrdit nejde, ty musí opravdu být. */
function confirm(settings, id) {
  if (!STEPS.includes(id) || id === 'keys') return false;
  settings.setup = { ...settings.setup, done: { ...settings.setup?.done, [id]: Date.now() } };
  return true;
}
module.exports = { STEPS, status, confirm, keyCount };
