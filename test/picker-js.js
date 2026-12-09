'use strict';
// IT 46: PICKER_JS byl doslova duplikovaný v test/app-models.js a test/app-models-restart.js (sjednocený IT 25),
// takže změna sondy musela být ve dvou místech. Žije tady jediná kopie, oba testy si ji require-ují.
// Proč zrovna takhle: plain .click() v aktuálním OpenCode neotevře výběr modelu a popup nemá li/option →
// starý selector vracel 0 položek, i když appka modely má (falešné selhání 1. startu). Sonda proto posílá
// celý věrnostní sled myši (pointerdown→click), počítá položky i z řádků s „·“ a nakonec selects zavře Escapem.
const PICKER_JS = `(async () => {
  const btn = [...document.querySelectorAll('button')].find(b => /Tier ·|modelů|auto\\/|Select model|Flash|GLM|Default model|Big Pickle/i.test(b.innerText) && b.closest('[data-dock-surface], form'))
    || [...document.querySelectorAll('button')].find(b => /Tier ·|modelů|Select model/.test(b.innerText));
  if (!btn) return { button: null };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) btn.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); // jen .click() výběr neotevře
  await new Promise(r => setTimeout(r, 1500));
  const pop = document.querySelector('[data-slot="model-selector-scroll"]') || document.querySelector('[role="dialog"]');
  const text = pop ? pop.innerText : '';
  const empty = /No model results/i.test(text);
  const items = pop ? Math.max(pop.querySelectorAll('[data-slot="list-item"], [role="option"], li').length, text.split('\\n').filter(l => /·|\\(/.test(l)).length) : 0; // popup v aktuální verzi nemá li/option, položky jsou řádky s „·“ nebo závorkou
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await new Promise(r => setTimeout(r, 400));
  return { button: btn.innerText.slice(0, 40), empty, items };
})()`;

module.exports = { PICKER_JS };
