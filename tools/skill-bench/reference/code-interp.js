function run(src) {
  const toks = []; let line = 1, i = 0, depth = []; const fail = (l, m) => { throw new Error(l + ': ' + m); };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { if (!['(', '['].includes(depth.at(-1))) toks.push({ t: ';', l: line }); line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '"') { let s = '', l = line; i++; while (src[i] !== '"') { if (i >= src.length) fail(l, 'string'); if (src[i] === '\\') { i++; s += src[i] === 'n' ? '\n' : src[i]; i++; } else { if (src[i] === '\n') line++; s += src[i++]; } } i++; toks.push({ t: 'str', v: s, l }); continue; }
    let m = /^\d+/.exec(src.slice(i, i + 40)); if (m) { toks.push({ t: 'num', v: BigInt.asIntN(64, BigInt(m[0])), l: line }); i += m[0].length; continue; }
    m = /^[A-Za-z_]\w*/.exec(src.slice(i, i + 80)); if (m) { toks.push({ t: ['let', 'print', 'if', 'else', 'while', 'return', 'fn', 'true', 'false', 'nil', 'and', 'or', 'not'].includes(m[0]) ? m[0] : 'id', v: m[0], l: line }); i += m[0].length; continue; }
    m = /^(\*\*|==|!=|<=|>=|[-+*/%<>=()[\]{},;])/.exec(src.slice(i, i + 2)); if (!m) fail(line, 'char ' + c);
    if ('([{'.includes(m[0])) depth.push(m[0]); if (')]}'.includes(m[0])) depth.pop();
    toks.push({ t: m[0], l: line }); i += m[0].length;
  }
  toks.push({ t: 'eof', l: line }); let p = 0;
  const pk = () => toks[p].t, nx = () => toks[p++], need = (t) => (pk() === t ? nx() : fail(toks[p].l, 'expected ' + t));
  const block = (end) => { const b = []; for (;;) { while (pk() === ';') p++; if (pk() === end) { p++; return b; } if (pk() === 'eof') fail(toks[p].l, 'eof'); b.push(stmt()); if (![';', end].includes(pk()) && toks[p - 1].t !== '}') fail(toks[p].l, 'separator'); } };
  const body = () => { need('{'); return block('}'); };
  const ifs = () => { const c = expr(), a = body(); let b = null, q = p; while (toks[q].t === ';') q++; if (toks[q].t === 'else') { p = q + 1; if (pk() === 'if') { p++; b = [ifs()]; } else b = body(); } return { k: 'if', c, a, b }; };
  function stmt() {
    const t = toks[p];
    if (t.t === 'let') { p++; const n = need('id').v; need('='); return { k: 'let', n, e: expr(), l: t.l }; }
    if (t.t === 'print') { p++; return { k: 'print', e: expr() }; }
    if (t.t === 'if') { p++; return ifs(); }
    if (t.t === 'while') { p++; const c = expr(); return { k: 'while', c, a: body() }; }
    if (t.t === 'return') { p++; return { k: 'ret', e: [';', '}', 'eof'].includes(pk()) ? null : expr() }; }
    const e = expr(); if (pk() === '=') { const l = nx().l; if (e.k !== 'id' && e.k !== 'idx') fail(l, 'target'); return { k: 'set', to: e, e: expr(), l }; } return { k: 'ex', e };
  }
  const bin = (ops, next) => () => { let a = next(); while (ops.includes(pk())) { const o = nx(); a = { k: 'bin', o: o.t, a, b: next(), l: o.l }; } return a; };
  function prim() {
    const t = nx(); let e;
    if (t.t === 'num' || t.t === 'str') e = { k: 'lit', v: t.v }; else if (t.t === 'true') e = { k: 'lit', v: true }; else if (t.t === 'false') e = { k: 'lit', v: false }; else if (t.t === 'nil') e = { k: 'lit', v: null };
    else if (t.t === 'id') e = { k: 'id', n: t.v, l: t.l }; else if (t.t === '(') { e = { k: 'par', e: expr() }; need(')'); } else if (t.t === '[') { e = { k: 'list', v: list(']') }; }
    else if (t.t === 'fn') { need('('); const a = []; while (pk() !== ')') { a.push(need('id').v); if (pk() !== ')') need(','); } p++; e = { k: 'fn', a, b: body() }; } else fail(t.l, 'unexpected ' + t.t);
    for (;;) { if (pk() === '(') { const l = nx().l; e = { k: 'call', f: e, v: list(')'), l }; } else if (pk() === '[') { const l = nx().l, x = expr(); need(']'); e = { k: 'idx', e, x, l }; } else return e; }
  }
  function list(end) { const v = []; while (pk() !== end) { v.push(expr()); if (pk() !== end) need(','); } p++; return v; }
  const pow = () => { const a = prim(); if (pk() === '**') { const l = nx().l; return { k: 'bin', o: '**', a, b: un(), l }; } return a; };
  const un = () => { if (pk() === '-') { const l = nx().l; return { k: 'neg', e: un(), l }; } return pow(); };
  const mul = bin(['*', '/', '%'], un), add = bin(['+', '-'], mul), C = ['==', '!=', '<', '<=', '>', '>='];
  const cmp = () => { const a = add(); if (!C.includes(pk())) return a; const o = nx(), b = add(); if (C.includes(pk())) fail(toks[p].l, 'chained'); return { k: 'bin', o: o.t, a, b, l: o.l }; };
  const not = () => { if (pk() === 'not') { p++; return { k: 'not', e: not() }; } return cmp(); };
  const and = bin(['and'], not), or = bin(['or'], and); function expr() { return or(); }
  const prog = block('eof'), out = [];
  const show = (v, q) => (v === null ? 'nil' : typeof v === 'string' ? (q ? '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"' : v) : Array.isArray(v) ? '[' + v.map((x) => show(x, true)).join(', ') + ']' : v && v.fn ? 'fn' : String(v));
  const same = (a, b) => (Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => same(x, b[i])) : a === b), yes = (v) => v !== null && v !== false, wrap = (v) => BigInt.asIntN(64, v);
  const find = (s, n, l) => { while (s) { if (s.v.has(n)) return s.v; s = s.up; } return fail(l, 'undeclared ' + n); };
  // vyhodnocení generátory s vlastním zásobníkem → hloubka rekurze nezávisí na zásobníku JS
  function* ev(e, s) {
    switch (e.k) {
      case 'lit': return e.v; case 'par': return yield ev(e.e, s); case 'id': return find(s, e.n, e.l).get(e.n); case 'fn': return { fn: e, s };
      case 'list': { const r = []; for (const x of e.v) r.push(yield ev(x, s)); return r; }
      case 'not': return !yes(yield ev(e.e, s)); case 'neg': { const v = yield ev(e.e, s); if (typeof v !== 'bigint') fail(e.l, 'type'); return wrap(-v); }
      case 'idx': { const a = yield ev(e.e, s), x = yield ev(e.x, s); if (typeof x !== 'bigint' || !(Array.isArray(a) || typeof a === 'string')) fail(e.l, 'index'); const i = Number(x) < 0 ? a.length + Number(x) : Number(x); return a[i] ?? null; }
      case 'call': {
        const f = yield ev(e.f, s), v = []; for (const x of e.v) v.push(yield ev(x, s)); if (f && f.js) return f.js(v, e.l); if (!f || !f.fn) fail(e.l, 'not a function');
        const c = { v: new Map(f.fn.a.map((n, i) => [n, v[i] ?? null])), up: f.s }, r = yield ex(f.fn.b, { v: new Map(), up: c }); return r ? r.v : null;
      }
      default: {
        const a = yield ev(e.a, s); if (e.o === 'and') return yes(a) ? yield ev(e.b, s) : a; if (e.o === 'or') return yes(a) ? a : yield ev(e.b, s);
        const b = yield ev(e.b, s); if (e.o === '==') return same(a, b); if (e.o === '!=') return !same(a, b); if (e.o === '+' && (typeof a === 'string' || typeof b === 'string')) return show(a) + show(b);
        if (C.includes(e.o) && typeof a === 'string' && typeof b === 'string') return e.o === '<' ? a < b : e.o === '<=' ? a <= b : e.o === '>' ? a > b : a >= b;
        if (typeof a !== 'bigint' || typeof b !== 'bigint') fail(e.l, 'type');
        switch (e.o) { case '+': return wrap(a + b); case '-': return wrap(a - b); case '*': return wrap(a * b); case '<': return a < b; case '<=': return a <= b; case '>': return a > b; case '>=': return a >= b;
          case '**': { if (b < 0n) fail(e.l, 'exponent'); let r = 1n, x = a, n = b; while (n) { if (n & 1n) r = wrap(r * x); x = wrap(x * x); n >>= 1n; } return r; }
          default: { if (b === 0n) fail(e.l, 'zero'); let q = a / b, m = a % b; if (m !== 0n && (m < 0n) !== (b < 0n)) { q--; m += b; } return wrap(e.o === '/' ? q : m); } }
      }
    }
  }
  function* ex(b, s) {
    for (const x of b) {
      if (x.k === 'let') s.v.set(x.n, yield ev(x.e, s)); else if (x.k === 'print') out.push(show(yield ev(x.e, s))); else if (x.k === 'ex') yield ev(x.e, s); else if (x.k === 'ret') return { v: x.e ? yield ev(x.e, s) : null };
      else if (x.k === 'if') { const c = yes(yield ev(x.c, s)) ? x.a : x.b; if (c) { const r = yield ex(c, { v: new Map(), up: s }); if (r) return r; } } else if (x.k === 'while') { while (yes(yield ev(x.c, s))) { const r = yield ex(x.a, { v: new Map(), up: s }); if (r) return r; } }
      else if (x.to.k === 'id') { const v = yield ev(x.e, s); find(s, x.to.n, x.to.l).set(x.to.n, v); } else { const a = yield ev(x.to.e, s), i = yield ev(x.to.x, s), v = yield ev(x.e, s); const q = Number(i) < 0 ? a.length + Number(i) : Number(i); if (!Array.isArray(a) || q < 0 || q >= a.length) fail(x.l, 'index'); a[q] = v; }
    }
    return null;
  }
  const g = { v: new Map([['len', { js: ([x], l) => (x == null || x.length == null ? fail(l, 'len') : BigInt(x.length)) }], ['push', { js: ([a, x], l) => { if (!Array.isArray(a)) fail(l, 'push'); a.push(x ?? null); return null; } }]]), up: null };
  const st = [ex(prog, { v: new Map(), up: g })]; let v; while (st.length) { const r = st.at(-1).next(v); if (r.done) { st.pop(); v = r.value; } else { st.push(r.value); v = undefined; } }
  return out;
}
