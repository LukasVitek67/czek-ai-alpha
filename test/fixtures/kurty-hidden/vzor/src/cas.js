'use strict';
const TVAR = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const dve = (n) => String(n).padStart(2, '0');

const naDatum = (text) => new Date(text);
const naText = (d) => `${d.getFullYear()}-${dve(d.getMonth() + 1)}-${dve(d.getDate())}T${dve(d.getHours())}:${dve(d.getMinutes())}`;
const platny = (text) => TVAR.test(text) && naText(naDatum(text)) === text;
const minut = (od, do_) => Math.round((naDatum(do_) - naDatum(od)) / 60000);
const konec = (zacatek, delka) => naText(new Date(naDatum(zacatek).getTime() + delka * 60000));
const plusTydny = (text, n) => { const d = naDatum(text); d.setDate(d.getDate() + 7 * n); return naText(d); };
const vikend = (text) => [0, 6].includes(naDatum(text).getDay());

module.exports = { naDatum, naText, platny, minut, konec, plusTydny, vikend };
