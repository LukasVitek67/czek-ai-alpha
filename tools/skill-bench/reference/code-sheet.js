function createSheet() {
  let cells = new Map(), cache = new Map(); const past = [], future = [];
  class Err { constructor(c) { this.c = c; } } const E = (c) => { throw new Err(c); };
  const colN = (s) => { let n = 0; for (const c of s) n = n * 26 + c.charCodeAt(0) - 64; return n; }, colS = (n) => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); } return s; };
  const parseRef = (s) => { const m = /^(\$?)([A-Z]{1,2})(\$?)([1-9]\d{0,2})$/i.exec(s); return m && { ac: !!m[1], c: colN(m[2].toUpperCase()), ar: !!m[3], r: +m[4] }; }, key = (c, r) => colS(c) + r, refS = (x) => (x.bad ? '#REF!' : (x.ac ? '$' : '') + colS(x.c) + (x.ar ? '$' : '') + x.r);
  function lex(s) {
    const t = []; let i = 0;
    while (i < s.length) {
      const rest = s.slice(i); let m;
      if ((m = /^\s+/.exec(rest))) t.push({ k: 'ws', s: m[0] });
      else if ((m = /^"((?:[^"]|"")*)"/.exec(rest))) t.push({ k: 'str', v: m[1].replace(/""/g, '"'), s: m[0] });
      else if ((m = /^#REF!/i.exec(rest))) t.push({ k: 'ref', x: { bad: 1 }, s: m[0] });
      else if ((m = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(rest))) t.push({ k: 'num', v: +m[0], s: m[0] });
      else if ((m = /^\$?[A-Z]{1,2}\$?[1-9]\d{0,2}(?![A-Z0-9_(])/i.exec(rest))) t.push({ k: 'ref', x: parseRef(m[0]), s: m[0] });
      else if ((m = /^[\p{L}_][\p{L}\d_.]*/u.exec(rest))) t.push({ k: 'id', v: m[0].toUpperCase(), s: m[0] });
      else if ((m = /^(<>|<=|>=|[-+*/^&=<>%(),:;])/.exec(rest))) t.push({ k: 'op', v: m[0], s: m[0] });
      else return null;
      i += m[0].length;
    }
    return t;
  }
  function parse(tk) {
    if (!tk) return null; const t = tk.filter((x) => x.k !== 'ws'); let i = 0; const is = (v) => t[i]?.k === 'op' && t[i].v === v, need = (v) => { if (!is(v)) throw 0; i++; };
    const bin = (next, ops) => () => { let a = next(); while (t[i]?.k === 'op' && ops.includes(t[i].v)) { const o = t[i++].v; a = { o, a, b: next() }; } return a; };
    const prim = () => {
      const x = t[i++]; if (!x) throw 0;
      if (x.k === 'num' || x.k === 'str') return { v: x.v };
      if (x.k === 'ref') { if (is(':')) { i++; const y = t[i++]; if (y?.k !== 'ref') throw 0; return { rng: [x.x, y.x] }; } return { ref: x.x }; }
      if (x.k === 'id') { if (is('(')) { i++; const args = []; if (!is(')')) { args.push(cmp()); while (is(',') || is(';')) { i++; args.push(cmp()); } } need(')'); return { fn: x.v, args }; } if (x.v === 'TRUE' || x.v === 'FALSE') return { v: x.v === 'TRUE' }; return { name: 1 }; }
      if (x.v === '(') { const a = cmp(); need(')'); return a; } throw 0;
    };
    const post = () => { let a = prim(); while (is('%')) { i++; a = { o: '%', a }; } return a; };
    const un = () => { if (is('-') || is('+')) { const o = t[i++].v; return { o: 'u' + o, a: un() }; } return post(); };
    const pow = () => { const a = un(); if (is('^')) { i++; return { o: '^', a, b: pow() }; } return a; };
    const cat = bin(bin(bin(pow, ['*', '/']), ['+', '-']), ['&']), cmp = bin(cat, ['=', '<>', '<', '<=', '>', '>=']);
    try { const a = cmp(); return i === t.length ? a : null; } catch (e) { if (e === 0 || e instanceof RangeError) return null; throw e; }
  }
  const mk = (s) => {
    if (s === '') return null; if (s[0] === '=') { const tk = lex(s.slice(1)); return { s, tk, f: parse(tk), isF: 1 }; } if (s[0] === "'") return { s, v: s.slice(1) };
    if (/^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(s)) return { s, v: +s }; if (/^(true|false)$/i.test(s)) return { s, v: /^t/i.test(s) }; return { s, v: s };
  };
  const num = (v) => { if (v === null || v === '') return v === null ? 0 : E('#VALUE!'); if (typeof v === 'number') return v; if (typeof v === 'boolean') return +v; return /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(v) ? +v : E('#VALUE!'); };
  const str = (v) => (v === null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v)), bool = (v) => (typeof v === 'boolean' ? v : typeof v === 'string' ? (/^true$/i.test(v) ? true : /^false$/i.test(v) ? false : num(v) !== 0) : num(v) !== 0);
  const rank = (v) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2), cmpV = (a, b) => { if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0; if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0; if (rank(a) !== rank(b)) return rank(a) - rank(b); if (typeof a === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); } return a < b ? -1 : a > b ? 1 : 0; };
  // vyhodnocení: chybějící závislost se vyhodí ven (Need), smyčka ji spočítá napřed → žádná rekurze přes buňky
  class Need { constructor(k) { this.k = k; } }
  const cell = (k) => { const c = cells.get(k); if (!c) return null; if (!c.isF) return c.v; if (!cache.has(k)) throw new Need(k); const v = cache.get(k); if (v instanceof Err) throw v; return v; };
  const rng = ([a, b]) => { if (a.bad || b.bad) E('#REF!'); const o = []; for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) { const l = []; for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) l.push(key(c, r)); o.push(l); } return o; };
  const ev = (n) => {
    if ('v' in n) return n.v; if (n.ref) return n.ref.bad ? E('#REF!') : cell(key(n.ref.c, n.ref.r)); if (n.rng) return E('#VALUE!'); if (n.name) return E('#NAME?'); if (n.fn) return (Object.hasOwn(F, n.fn) ? F[n.fn] : () => E('#NAME?'))(n.args);
    const a = ev(n.a); if (n.o === 'u-') return -num(a); if (n.o === 'u+') return num(a); if (n.o === '%') return num(a) / 100; const b = ev(n.b);
    switch (n.o) { case '+': return num(a) + num(b); case '-': return num(a) - num(b); case '*': return num(a) * num(b); case '/': { const x = num(a), y = num(b); return y === 0 ? E('#DIV/0!') : x / y; } case '^': return num(a) ** num(b); case '&': return str(a) + str(b); }
    const c = cmpV(a, b); return { '=': c === 0, '<>': c !== 0, '<': c < 0, '<=': c <= 0, '>': c > 0, '>=': c >= 0 }[n.o];
  };
  const flat = (args) => args.flatMap((a) => (a.rng ? rng(a.rng).flat().map((k) => ({ r: 1, v: cell(k) })) : a.ref ? [{ r: 1, v: ev(a) }] : [{ v: ev(a) }])), nums = (args) => flat(args).filter((x) => (x.r ? typeof x.v === 'number' : true)).map((x) => num(x.v));
  const round = (x, d) => { const s = Math.sign(x), a = Math.abs(x), sh = (v, e) => { const [m, q = 0] = String(v).split('e'); return +(m + 'e' + (+q + e)); }; return s * sh(Math.round(sh(a, d)), -d) || 0; };
  const F = {
    SUM: (a) => nums(a).reduce((s, x) => s + x, 0), AVERAGE: (a) => { const n = nums(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : E('#DIV/0!'); }, MIN: (a) => nums(a).reduce((s, x) => Math.min(s, x), Infinity), MAX: (a) => nums(a).reduce((s, x) => Math.max(s, x), -Infinity),
    COUNT: (a) => flat(a).filter((x) => typeof x.v === 'number').length, COUNTA: (a) => flat(a).filter((x) => x.v !== null).length, IF: (a) => (bool(ev(a[0])) ? ev(a[1]) : a[2] ? ev(a[2]) : false),
    AND: (a) => flat(a).every((x) => bool(x.v)), OR: (a) => flat(a).some((x) => bool(x.v)), NOT: (a) => !bool(ev(a[0])), ROUND: (a) => round(num(ev(a[0])), a[1] ? num(ev(a[1])) : 0), LEN: (a) => str(ev(a[0])).length, LEFT: (a) => str(ev(a[0])).slice(0, a[1] ? num(ev(a[1])) : 1), MID: (a) => { const p = num(ev(a[1])); return str(ev(a[0])).substr(p - 1, num(ev(a[2]))); }, UPPER: (a) => str(ev(a[0])).toUpperCase(), CONCAT: (a) => flat(a).map((x) => str(x.v)).join(''),
    IFERROR: (a) => { try { return ev(a[0]); } catch (e) { if (e instanceof Err && e.c !== '#CYCLE!') return ev(a[1]); throw e; } },
    VLOOKUP: (a) => { const v = ev(a[0]), t = rng(a[1].rng || E('#VALUE!')), c = num(ev(a[2])), ex = a[3] ? !bool(ev(a[3])) : false; if (c > t[0].length) E('#REF!'); if (c < 1) E('#VALUE!'); let hit = null; for (const r of t) { const x = cell(r[0]); if (x === null || rank(x) !== rank(v)) continue; const q = cmpV(x, v); if (ex ? q === 0 : q <= 0) { hit = r; if (ex) break; } else if (!ex) break; } return hit ? cell(hit[c - 1]) : E('#N/A'); },
    SUMIF: (a) => { const r = rng(a[0].rng || E('#VALUE!')).flat(), s = a[2] ? rng(a[2].rng).flat() : r; let c = ev(a[1]), o = '='; const m = typeof c === 'string' && /^(<>|<=|>=|=|<|>)(.*)$/.exec(c); if (m) { o = m[1]; c = m[2]; } if (typeof c === 'string' && c.trim() !== '' && !isNaN(+c)) c = +c; return r.reduce((t, k, i) => { const x = cell(k); if (x === null || (rank(x) !== rank(c) && o !== '<>')) return t; const q = cmpV(x, c), ok = { '=': q === 0, '<>': q !== 0, '<': q < 0, '<=': q <= 0, '>': q > 0, '>=': q >= 0 }[o], v = ok && s[i] ? cell(s[i]) : 0; return t + (typeof v === 'number' ? v : 0); }, 0); },
  };
  function calc(k0) {
    const st = [k0], on = new Set(st);
    while (st.length) {
      const k = st[st.length - 1], c = cells.get(k); if (!c?.isF || cache.has(k)) { st.pop(); on.delete(k); continue; }
      try { if (!c.f) E('#ERROR!'); let v = ev(c.f); if (v === null) v = 0; if (typeof v === 'number' && !isFinite(v)) E('#VALUE!'); cache.set(k, v); } catch (e) {
        if (e instanceof Need) { if (on.has(e.k)) { for (const x of st) cache.set(x, new Err('#CYCLE!')); st.length = 0; } else { st.push(e.k); on.add(e.k); } continue; } if (e instanceof Err) cache.set(k, e); else if (e instanceof RangeError) cache.set(k, new Err('#ERROR!')); else throw e;
      }
      st.pop(); on.delete(k);
    }
  }
  const change = (fn) => { past.push(cells); future.length = 0; cells = new Map(cells); fn(); cache = new Map(); };
  // rychlé set: mapa se kopíruje jen kvůli historii → pro velké listy místo kopie zápis rozdílu
  const diff = (k, n) => { past.push({ k, was: cells.get(k) || null, now: n }); future.length = 0; n ? cells.set(k, n) : cells.delete(k); cache = new Map(); };
  const render = (tk) => '=' + tk.map((x) => (x.k === 'ref' ? refS(x.x) : x.k === 'id' ? x.v : x.s)).join('');
  const remap = (c, fn) => { // fn(ref) → nový ref; rozsahy zvlášť
    if (!c?.isF || !c.tk) return c; const tk = c.tk.map((x) => ({ ...x })), real = tk.filter((x) => x.k !== 'ws');
    for (let i = 0; i < real.length; i++) if (real[i].k === 'ref' && !real[i].x.bad) { if (real[i + 1]?.v === ':' && real[i + 1].k === 'op' && real[i + 2]?.k === 'ref' && !real[i + 2].x.bad) { const [a, b] = fn(real[i].x, real[i + 2].x); if (a.bad) { real[i].x = a; real[i + 1].s = ''; real[i + 1].k = 'ws'; real[i + 2].k = 'ws'; real[i + 2].s = ''; } else { real[i].x = a; real[i + 2].x = b; } i += 2; } else real[i].x = fn(real[i].x)[0]; }
    return mk(render(tk));
  };
  const norm = (ref) => { const x = parseRef(String(ref)); return x && key(x.c, x.r); };
  const shiftRows = (n, d) => change(() => {
    const out = new Map(); for (const [k, c] of cells) { const x = parseRef(k); if (d < 0 && x.r === n) continue; const r = x.r >= n ? x.r + d : x.r;
      out.set(key(x.c, r), remap(c, (a, b) => { if (d > 0) { const m = (q) => (q.r >= n ? { ...q, r: q.r + 1 } : q); return [m(a), b && m(b)]; } if (!b) return [a.r === n ? { bad: 1 } : a.r > n ? { ...a, r: a.r - 1 } : a]; let [lo, hi] = a.r <= b.r ? [a, b] : [b, a]; if (lo.r === n && hi.r === n) return [{ bad: 1 }, { bad: 1 }]; lo = lo.r > n ? { ...lo, r: lo.r - 1 } : lo; hi = hi.r >= n ? { ...hi, r: hi.r - 1 } : hi; return [lo, hi]; })); } cells = out; });
  const step = (from, to, back) => { if (!from.length) return false; const x = from.pop(); if (x instanceof Map) { to.push(cells); cells = x; } else { const v = back ? x.was : x.now; v ? cells.set(x.k, v) : cells.delete(x.k); to.push(x); } cache = new Map(); return true; };
  return {
    set(ref, input) { const k = norm(ref); if (k) diff(k, mk(String(input))); }, get(ref) { const k = norm(ref), c = cells.get(k); if (!c) return null; if (!c.isF) return c.v; calc(k); const v = cache.get(k); return v instanceof Err ? v.c : v; },
    text(ref) { const c = cells.get(norm(ref)); return !c ? '' : c.isF && c.tk ? render(c.tk) : c.s; }, undo: () => step(past, future, true), redo: () => step(future, past, false), insertRow: (n) => shiftRows(n, 1), deleteRow: (n) => shiftRows(n, -1),
    copy(from, to) { const a = parseRef(from), b = parseRef(to), k = key(b.c, b.r), dc = b.c - a.c, dr = b.r - a.r, m = (q) => { const c = q.ac ? q.c : q.c + dc, r = q.ar ? q.r : q.r + dr; return c < 1 || r < 1 || r > 999 || c > 702 ? { bad: 1 } : { ...q, c, r }; }; diff(k, remap(cells.get(norm(from)), (x, y) => { const p = m(x), q = y && m(y); return p.bad || q?.bad ? [{ bad: 1 }, { bad: 1 }] : [p, q]; }) || null); },
  };
}
