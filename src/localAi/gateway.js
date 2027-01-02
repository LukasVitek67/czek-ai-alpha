'use strict';
// Brána mezi OpenCode a modelem v počítači. Model spustí, až když ho chat potřebuje, a během načítání a čtení zadání drží spojení,
// takže první dotaz neskončí chybou „server neběží“ ani vypršením. Průběh čtení (kolik procent) ukazuje okno.
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');

const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const LIMIT = 64 << 20;

/**
 * @param {{ key: () => string, models: () => object[], resolve: (model) => Promise<{ url, key?, own? }>, onActivity?: (a) => void, beatMs? }} o
 * resolve spustí model, když neběží; own = náš llama-server (umí hlásit průběh).
 */
function createGateway(o) {
  const send = (res, code, body) => { if (res.headersSent) return res.end(); res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const oops = (res, stream, message, code = 503) => {
    const error = { message, type: 'local_model_error', code };
    if (stream && res.headersSent) { res.write(`data: ${JSON.stringify({ error })}\n\n`); return res.end(); }
    send(res, code, { error });
  };
  /** Otázka pro Ajaxe (nástroj research): řádky JSON, průběh a na konci výsledek. */
  async function research(body, res, signal, sid) {
    if (typeof body?.question !== 'string' || !body.question.trim()) return send(res, 400, { error: { message: 'question missing' } });
    const list = (x) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string' && v.trim()).slice(0, 20) : []), put = (v) => { if (!res.writableEnded) res.write(JSON.stringify(v) + '\n'); };
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' }); put({ wait: 1 }); const beat = setInterval(() => put({ wait: 1 }), o.beatMs || 10000), since = Date.now(), act = (x) => o.onActivity?.({ phase: x ? 'research' : 'research-end', sid, since, ...x });
    try { act({ kind: 'start' }); put({ done: await o.research({ question: body.question.slice(0, 4000), files: list(body.files), urls: list(body.urls), dir: String(body.dir || '') }, { signal, onStep: (x) => { act(x); put({ step: x }); } }) }); } catch (e) { if (!signal.aborted) put({ error: e.message }); } finally { clearInterval(beat); act(null); if (!res.writableEnded) res.end(); }
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('connection', 'close'); // žádné znovupoužití: server by je mohl zavřít zrovna, když po nich jde další dotaz
    if (!same(req.headers.authorization, 'Bearer ' + o.key())) return send(res, 401, { error: { message: 'wrong key' } });
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/v1/models') return send(res, 200, { object: 'list', data: o.models() });
    const forAjax = url.pathname === '/czek/research' && !!o.research;
    if (req.method !== 'POST' || (url.pathname !== '/v1/chat/completions' && !forAjax)) return send(res, 404, { error: { message: 'not found' } });
    const chunks = []; let size = 0, body;
    try { for await (const c of req) { size += c.length; if (size > LIMIT) return oops(res, false, 'request too large', 413); chunks.push(c); } body = JSON.parse(Buffer.concat(chunks)); } catch { return oops(res, false, 'invalid request', 400); }
    const gone = new AbortController(); res.on('close', () => { if (!res.writableFinished) gone.abort(new Error('client closed')); });
    if (forAjax) return research(body, res, gone.signal, /^[\w-]{4,80}$/.test(req.headers['x-czek-session'] || '') ? req.headers['x-czek-session'] : null);
    const stream = body.stream === true, asked = body.model, sid = /^[\w-]{4,80}$/.test(req.headers['x-czek-session'] || '') ? req.headers['x-czek-session'] : null, since = Date.now(), act = (phase, more) => o.onActivity?.({ model: asked, phase, sid, since, ...more }); let beat = null;
    // hlavičky hned: OpenCode jinak čekání na načtení modelu bere jako mrtvý server
    if (stream) { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); res.write(': czek-ai\n\n'); beat = setInterval(() => { if (!res.writableEnded) res.write(': wait\n\n'); }, o.beatMs || 10000); }
    try {
      act('loading');
      const to = await o.resolve(body.model, gone.signal);
      if (to.model) body.model = to.model;
      if (to.own && stream) body.return_progress = true;
      act('reading', { pct: 0 });
      await new Promise((resolve, reject) => {
        const data = Buffer.from(JSON.stringify(body)), up = (to.url.startsWith('https:') ? https : http).request(to.url + '/chat/completions', { method: 'POST', agent: false, signal: gone.signal, headers: { 'content-type': 'application/json', 'content-length': data.length, ...(to.key ? { authorization: `Bearer ${to.key}` } : {}) } }, (r) => {
          r.on('error', reject);
          if (r.statusCode !== 200 || !stream) {
            const all = []; r.on('data', (c) => all.push(c)); r.on('end', () => {
              const text = Buffer.concat(all).toString('utf8'); let j = null; try { j = JSON.parse(text); } catch {}
              if (r.statusCode !== 200) oops(res, stream, j?.error?.message || text.slice(0, 300) || `status ${r.statusCode}`, r.statusCode);
              else { if (j?.timings) act('done', { timings: j.timings }); send(res, 200, j); }
              resolve();
            });
            return;
          }
          let rest = '', writing = false; r.setEncoding('utf8');
          const parse = (p) => {
            const line = p.split(/\r?\n/).find((l) => l.startsWith('data:'));
            const raw = line ? line.slice(5).trim() : '';
            if (!raw.startsWith('{')) return null;
            try { return JSON.parse(raw); } catch { return null; }
          };
          r.on('data', (c) => {
            rest += c; const parts = rest.split(/\r?\n\r?\n/); rest = parts.pop(); let out = '';
            for (const p of parts) {
              const d = parse(p);
              if (d?.prompt_progress) { // jen pro okno, dál nejde
                const g = d.prompt_progress, all = g.total - g.cache; act('reading', { pct: all > 0 ? Math.min(99, Math.round((g.processed - g.cache) / all * 100)) : 99, total: g.total, cached: g.cache });
                if (!d.choices?.some((x) => x.delta?.content || x.delta?.reasoning_content || x.delta?.tool_calls)) continue;
              }
              if (d?.timings) act('done', { timings: d.timings });
              else if (!writing && d?.choices?.some((x) => x.delta?.content || x.delta?.reasoning_content || x.delta?.tool_calls)) { writing = true; act('writing'); }
              out += p + '\n\n';
            }
            if (out && !res.write(out)) { r.pause(); res.once('drain', () => r.resume()); }
          });
          r.on('end', () => {
            if (rest.trim()) {
              const d = parse(rest);
              if (d?.timings) act('done', { timings: d.timings });
              if (!d?.prompt_progress || d.choices?.some((x) => x.delta?.content || x.delta?.reasoning_content || x.delta?.tool_calls)) res.write(rest + '\n\n');
            }
            res.end(); resolve();
          });
        });
        up.on('error', reject); up.end(data);
      });
    } catch (e) { if (!gone.signal.aborted) oops(res, stream, e.message); } finally { clearInterval(beat); act('idle'); if (!res.writableEnded) res.end(); }
  });
  server.requestTimeout = 0; server.headersTimeout = 60000; server.timeout = 0;
  return {
    server,
    listen: (port = 0) => new Promise((resolve, reject) => { const onErr = (e) => { if (port && e.code === 'EADDRINUSE') { port = 0; server.listen(0, '127.0.0.1'); } else reject(e); }; server.on('error', onErr); server.listen(port, '127.0.0.1'); server.once('listening', () => { server.off('error', onErr); server.on('error', () => {}); resolve(server.address().port); }); }),
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections?.(); }),
  };
}

module.exports = { createGateway };
