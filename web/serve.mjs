// Místní náhled webu: node web/serve.mjs [port]   (po každém načtení /  se stránka sestaví znovu)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), dist = path.join(here, 'dist'), T = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) { p += 'index.html'; try { execFileSync(process.execPath, [path.join(here, 'build.mjs')], { stdio: 'inherit' }); } catch {} }
  const f = path.join(dist, p); if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('404'); }
  r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(fs.readFileSync(f));
}).listen(Number(process.argv[2]) || 4880, '127.0.0.1', () => console.log('http://127.0.0.1:' + (process.argv[2] || 4880)));
