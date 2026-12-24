let poznamky = JSON.parse(localStorage.getItem('poznamky') || 'null') || [
  { nazev: 'Nákup', text: 'mléko, chleba, máslo' },
  { nazev: 'Škola', text: 'referát do pátku' },
  { nazev: 'Nápady', text: '' },
];
let aktivni = poznamky[0];

const lista = document.getElementById('lista');
const text = document.getElementById('text');

function uloz() { localStorage.setItem('poznamky', JSON.stringify(poznamky)); }

function vykresli() {
  lista.replaceChildren(...poznamky.map((p) => {
    const el = document.createElement('div');
    el.className = 'zalozka' + (p === aktivni ? ' aktivni' : '');
    el.setAttribute('role', 'tab');
    el.tabIndex = 0;
    el.textContent = p.nazev;
    el.addEventListener('pointerdown', (e) => zacniTahnout(e, el, p));
    return el;
  }));
  text.value = aktivni.text;
}

function vyber(p) { aktivni = p; vykresli(); }

function zacniTahnout(e, el, p) {
  const start = e.clientX;
  let tahne = false;
  const pohyb = (ev) => {
    if (!tahne && Math.abs(ev.clientX - start) < 6) return;
    tahne = true;
    el.classList.add('tazena');
  };
  const konec = (ev) => {
    removeEventListener('pointermove', pohyb);
    removeEventListener('pointerup', konec);
    if (!tahne) return vyber(p);
    const kam = Math.max(0, Math.min(poznamky.length - 1, Math.floor((ev.clientX - lista.getBoundingClientRect().left) / 140)));
    poznamky.splice(poznamky.indexOf(p), 1);
    poznamky.splice(kam, 0, p);
    uloz();
    vyber(p);
  };
  addEventListener('pointermove', pohyb);
  addEventListener('pointerup', konec);
}

text.addEventListener('input', () => { aktivni.text = text.value; uloz(); });
document.getElementById('nova').addEventListener('click', () => { const p = { nazev: 'Nová ' + (poznamky.length + 1), text: '' }; poznamky.push(p); uloz(); vyber(p); });
document.getElementById('min').addEventListener('click', () => window.okno?.minimalizovat());
document.getElementById('zavrit').addEventListener('click', () => window.okno?.zavrit());
vykresli();
