'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { otevri } = require('./db');
const { Rezervace, Chyba } = require('./rezervace');
const { csv } = require('./export');

const VEREJNE = path.join(__dirname, '..', 'public');
const TYPY = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function telo(req) {
  return new Promise((ok, ne) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { s += d; });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { ne(new Chyba(400, 'Tělo není platný JSON.')); } });
  });
}

function createApp({ soubor, ted = () => new Date() }) {
  const db = otevri(soubor);
  const rezervace = new Rezervace(db, ted);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const json = (stav, data) => { res.writeHead(stav, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
    try {
      const jedna = /^\/api\/rezervace\/([\w-]+)$/.exec(url.pathname);
      if (url.pathname === '/api/rezervace' && req.method === 'GET') return json(200, rezervace.seznam({ den: url.searchParams.get('den') }));
      if (url.pathname === '/api/rezervace' && req.method === 'POST') return json(201, rezervace.pridej(await telo(req)));
      if (jedna && req.method === 'PATCH') return json(200, rezervace.uprav(jedna[1], await telo(req)));
      if (jedna && req.method === 'DELETE') return json(200, rezervace.zrus(jedna[1]));
      const serie = /^\/api\/serie\/([\w-]+)$/.exec(url.pathname);
      if (serie && req.method === 'DELETE') return json(200, rezervace.zrusSerii(serie[1]));
      if (url.pathname === '/api/prehled' && req.method === 'GET') return json(200, rezervace.prehled(url.searchParams.get('mesic')));
      if (url.pathname === '/api/export.csv' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="rezervace.csv"' });
        return res.end(csv(rezervace.seznam({})));
      }
      const f = path.join(VEREJNE, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
      if (req.method === 'GET' && f.startsWith(VEREJNE) && fs.existsSync(f) && fs.statSync(f).isFile()) {
        res.writeHead(200, { 'content-type': TYPY[path.extname(f)] || 'application/octet-stream' });
        return res.end(fs.readFileSync(f));
      }
      return json(404, { chyba: 'Tohle tu není.' });
    } catch (e) {
      if (e instanceof Chyba) return json(e.stav, { chyba: e.message, ...e.navic });
      console.error(e);
      return json(500, { chyba: 'Něco se pokazilo.' });
    }
  });
}

module.exports = { createApp };
