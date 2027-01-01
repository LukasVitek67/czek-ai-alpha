'use strict';
// Podrobné srovnání: jedna skupina řádků najednou. Bez skriptu jsou vidět všechny.
(() => {
  const root = document.querySelector('.harnessy'), box = root.querySelector('.volby'), all = [...root.querySelectorAll('tbody')]; box.hidden = false; root.classList.add('po-jedne');
  const show = (g) => { for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.skupina === g)); for (const s of all) s.hidden = s.dataset.skupina !== g; };
  for (const b of box.children) b.addEventListener('click', () => show(b.dataset.skupina)); show(box.firstElementChild.dataset.skupina);
})();
