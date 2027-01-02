'use strict';
// Okno OpenCode ukazuje během přemýšlení nadpis úvahy, pozná ho ale jen jako tučný řádek. Antigravity a Claude Code posílají souvislý text, takže bylo
// dlouhé minuty vidět jen „Thinking“ (2. 1. 2027). První věta úvahy se proto pošle jako nadpis; text zůstává celý.
const MAX = 110;
/** push(kus) → co poslat oknu ('' = ještě čeká na konec první věty); end() → zbytek a konec úvahy. */
function thought() {
  let buf = '', open = true;
  const head = (force) => {
    if (/^\s*(?:\*\*|#|<h\d)/.test(buf)) { open = false; return buf; } // nadpis už má (Codex)
    const m = /^\s*([^\n]*?[.!?…])(?=\s|$)|^\s*([^\n]+)\n/.exec(buf), done = m && (m[2] !== undefined || buf.length > m[0].length || force); if (!done && !force && buf.trim().length < 400) return '';
    open = false; const first = (done ? m[1] ?? m[2] : buf).trim(); if (first.length < 4) return buf;
    const short = first.length > MAX ? first.slice(0, MAX).replace(/\s+\S*$/, '') + '…' : first.replace(/[.:]$/, '');
    return `**${short.replace(/\*/g, '')}**\n\n${first.length > MAX || !done ? buf.trimStart() : buf.slice(m[0].length).trimStart()}`;
  };
  return { push(d) { if (!open) return d; buf += d; return head(false); }, end() { return open && buf ? head(true) : ''; } };
}
module.exports = { thought };
