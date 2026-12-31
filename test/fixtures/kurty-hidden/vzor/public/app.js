const seznam = document.querySelector('#seznam');
const hlaska = document.querySelector('#hlaska');
const kc = (h) => (h / 100).toLocaleString('cs-CZ', { style: 'currency', currency: 'CZK' });

async function nacti() {
  const data = await (await fetch('/api/rezervace')).json();
  seznam.replaceChildren(...data.map((r) => {
    const tr = document.createElement('tr');
    tr.className = r.stav;
    for (const t of [r.kurt, r.zacatek.replace('T', ' '), r.konec.slice(11), r.jmeno, kc(r.cena)]) tr.insertCell().textContent = t;
    const b = document.createElement('button');
    b.textContent = 'Zrušit';
    b.disabled = r.stav === 'zrusena';
    b.onclick = async () => { await fetch('/api/rezervace/' + r.id, { method: 'DELETE' }); nacti(); };
    tr.insertCell().append(b);
    return tr;
  }));
}

document.querySelector('#nova').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  if (v.opakovat) v.opakovat = Number(v.opakovat); else delete v.opakovat;
  const r = await fetch('/api/rezervace', { method: 'POST', body: JSON.stringify({ ...v, kurt: Number(v.kurt), delka: Number(v.delka) }) });
  const d = await r.json();
  hlaska.textContent = r.ok ? 'Zarezervováno.' : d.chyba;
  if (r.ok) nacti();
});
nacti();
