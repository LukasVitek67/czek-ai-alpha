'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require(path.join(process.env.KURTY, 'src/app'));

// Spustí appku nad prázdnou databází; čas jde posouvat přes a.ted.
async function spust(ted = '2027-01-10T12:00') {
  const slozka = fs.mkdtempSync(path.join(os.tmpdir(), 'kurty-'));
  const a = { ted, soubor: path.join(slozka, 'db.json') };
  const server = createApp({ soubor: a.soubor, ted: () => new Date(a.ted) });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  a.volej = async (metoda, cesta, telo) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${cesta}`, { method: metoda, body: telo && JSON.stringify(telo) });
    const text = Buffer.from(await r.arrayBuffer()).toString('utf8');
    let data = text;
    try { data = JSON.parse(text); } catch { /* CSV a stránka */ }
    return { stav: r.status, data };
  };
  a.nova = (zmeny) => a.volej('POST', '/api/rezervace', { kurt: 1, zacatek: '2027-01-12T10:00', delka: 60, jmeno: 'Jana Nová', ...zmeny });
  a.konec = () => { server.closeAllConnections(); server.close(); fs.rmSync(slozka, { recursive: true, force: true }); };
  return a;
}

module.exports = { spust };
