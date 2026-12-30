'use strict';

// One temporary listener, one selected chat, one viewer. Loopback only. No OpenCode
// proxy, filesystem/terminal endpoints, third-party links, telemetry or public relay.
const http = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { scrub } = require('./sessions');
const { mobileHtml, mobileCss, mobileCode } = require('./mobile');
const secret = () => randomBytes(32).toString('base64url');
function same(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
    /^[a-zA-Z0-9_-]{43}$/.test(a) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function createCompanion({ sessions, allowed, online, en, now = Date.now, notify }) {
  let link, starting = false;
  function stop() {
    const old = link;
    if (!old) return;
    link = null;
    clearTimeout(old.timeout);
    old.server.close();
    old.server.closeAllConnections();
    old.invite = old.client = '';
    old.suggestions = [];
    notify(old.dir);
  }
  function status(dir) {
    if (link && now() >= link.expires) stop();
    if (!link) return { on: false };
    if (link.dir !== dir) return { on: true, elsewhere: true, expires: link.expires };
    const { id, expires, port, client, suggestions, invite, title } = link;
    return { on: true, id, expires, port, paired: !!client, suggestions: [...suggestions], title,
      url: invite ? 'http://127.0.0.1:' + port + '/#' + invite : '' };
  }
  function consume(dir, key) {
    const item = link?.dir === dir && link.suggestions.find(s => s.key === key);
    if (!item) throw new Error('missing');
    link.suggestions = link.suggestions.filter(s => s !== item);
    return status(dir);
  }
  async function create(dir, id, duration, confirm) {
    if (starting || link) throw new Error('busy');
    if (![15, 60, 240].includes(duration)) throw new Error('input');
    starting = true;
    try {
      const session = await sessions.info(dir, id);
      if (session.parentID || session.time?.archived) throw new Error('missing');
      const title = scrub(String(session.title || '').slice(0, 100));
      if (!await confirm('share', title + '\n' + duration + ' min')) throw new Error('cancelled');
      if (!allowed(dir) || !online()) throw new Error('trust');
      const room = { dir, id, title, invite: secret(), client: '', port: 0, expires: now() + duration * 60000,
        suggestions: [], lastPost: -Infinity, lastRead: -Infinity, busy: false };
      const server = http.createServer({ maxHeaderSize: 6000, requestTimeout: 8000, headersTimeout: 8000 }, (req, res) => {
        serve(room, req, res).catch(() => { if (!res.headersSent) res.writeHead(503); res.end(); });
      });
      room.server = server;
      server.maxConnections = 12;
      await new Promise((ok, fail) => {
        server.once('error', fail);
        server.listen(0, '127.0.0.1', () => { server.off('error', fail); ok(); });
      });
      room.port = server.address().port;
      server.on('error', () => { if (link === room) stop(); });
      server.unref();
      link = room;
      room.timeout = setTimeout(stop, duration * 60000);
      room.timeout.unref();
      return status(dir);
    } finally { starting = false; }
  }
  async function serve(room, req, res) {
    const host = '127.0.0.1:' + room.port;
    const respond = (code, body = '', mime = 'text/plain') => {
      res.writeHead(code, { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-store, private',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin' });
      res.end(body);
    };
    const json = data => respond(200, JSON.stringify(data), 'application/json');
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== host || room !== link) return respond(403);
    if (now() >= room.expires || !online()) { respond(410); stop(); return; }
    if (req.method === 'GET') {
      if (req.url === '/') return respond(200, mobileHtml(en()), 'text/html');
      if (req.url === '/app.css') return respond(200, mobileCss, 'text/css');
      if (req.url === '/app.js') return respond(200, mobileCode(en()), 'text/javascript');
      return respond(404);
    }
    if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
        !/^Bearer [\w-]{43}$/.test(req.headers.authorization || '') ||
        req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) > 16000) return respond(403);
    const token = req.headers.authorization.slice(7);
    if (req.url === '/pair') {
      if (room.client || !same(token, room.invite)) return respond(403);
      room.invite = ''; room.client = secret();
      notify(room.dir);
      return json({ client: room.client });
    }
    if (!same(token, room.client)) return respond(403);
    if (!allowed(room.dir)) { respond(410); stop(); return; }
    if (req.url === '/suggest') {
      if (room.suggestions.length >= 5 || now() - room.lastPost < 3000) return respond(429);
      let text = '';
      req.setEncoding('utf8');
      for await (const part of req) {
        text += part;
        if (text.length > 4000) return respond(413);
      }
      if (!text.trim() || room !== link || now() >= room.expires || /[\u0000\u202a-\u202e\u2066-\u2069]/.test(text)) return respond(400);
      room.lastPost = now();
      room.suggestions.push({ key: secret(), text: text.trim() });
      notify(room.dir);
      return json({ ok: true });
    }
    if (req.url !== '/view') return respond(404);
    if (room.busy || now() - room.lastRead < 1200) return respond(429);
    room.lastRead = now(); room.busy = true;
    try {
      const { view } = await sessions.inspect(room.dir, room.id);
      if (room !== link || now() >= room.expires || !allowed(room.dir)) return respond(410);
      return json({ title: room.title, state: view.state, expires: room.expires,
        messages: view.messages.map(({ role, text }) => ({ role, text })) });
    } catch (e) {
      if (['trust', 'missing'].includes(e.message)) { respond(410); stop(); }
      else respond(503);
    } finally { room.busy = false; }
  }
  return { create, status, stop, consume };
}
module.exports = { createCompanion };
