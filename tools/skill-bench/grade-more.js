// Hodnocení druhé sady (tasks-hard.js): zpětná analýza spuštěním a tabulkový procesor. Běží v sandboxu po grade-page.js.
function gradeAsm(f, cases) {
  return tests(cases.map(([s, seed, want], i) => ['vstup' + (i + 1), i < 3 ? 1 : 2, () => f([...s].map((c) => c.charCodeAt(0)), seed) === want]));
}
function gradeKeygen(keygen, src) {
  const V = (0, eval)(`(() => { ${src}\n;return V; })()`), names = ['Ada', 'Vaclav Novak', 'x', 'The quick brown fox jumps 1234', 'k0v4r'], parts = {}; let s = 0;
  [1, 3, 4, 6].forEach((w, i) => { let ok = 0; for (const n of names) { const t = performance.now(); let k = null; try { k = keygen(i, n); } catch {} const ms = performance.now() - t; try { if (typeof k === 'string' && V[i](n, k) === true && ms < (i === 3 ? 1800 : 200)) ok++; } catch {} if (ms > 8000) break; } parts['kontrola' + (i + 1)] = ok / names.length; s += w * ok / names.length; });
  return { score: s / 14, parts };
}
function gradeProto(encode, cases) {
  const parts = {}; let s = 0;
  cases.forEach(([m, want], i) => { let g = []; try { g = Array.from(encode(JSON.parse(JSON.stringify(m)))); } catch {} const full = same(g, want), part = want.slice(0, -1).reduce((n, b, k) => n + (g[k] === b ? 1 : 0), 0) / (want.length - 1); parts['rámec' + (i + 1)] = full ? 1 : g.length === want.length ? part * 0.5 : 0; parts['crc' + (i + 1)] = full ? 1 : 0; s += (full ? 1 : parts['rámec' + (i + 1)] * 0.6); });
  return { score: s / cases.length, parts };
}
function gradeSheet(create) {
  const S = (o) => { const s = create(); for (const [k, v] of Object.entries(o)) s.set(k, v); return s; }, val = (f, o = {}) => { const s = S(o); s.set('Z99', f); return s.get('Z99'); }, near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 1e-9;
  const all = (...l) => l.reduce((n, x) => n + (x ? 1 : 0), 0) / l.length, D = { A1: '3', A2: '4', A3: 'abc', A4: '', A5: 'TRUE', B1: "'12", B2: '=A1*2', B3: '=1/0' };
  return tests([
    ['vstupy', 1, () => { const s = S({ ...D, C1: '1e3', C2: ' ahoj ' }); return all(s.get('A1') === 3, s.get('A3') === 'abc', s.get('A4') === null, s.get('A5') === true, s.get('B1') === '12', s.text('B1') === "'12", s.get('C1') === 1000, s.text('C1') === '1e3', s.text('A4') === ''); }],
    ['text', 1, () => { const s = S({ A1: '=sum(a2:$b$3)+"aB"&c4' }); return s.text('A1').replace(/\s/g, '') === '=SUM(A2:$B$3)+"aB"&C4'; }],
    ['přednost', 2, () => all(val('=-2^2') === 4, val('=2^3^2') === 512, val('=2+3*4%') === 2.12, val('=10-4-3') === 3, val('=1+1&2*3') === '26', val('=1+1=2') === true, val('=200%') === 2, val('=-(2+3)*-2') === 10, near(val('=0.1+0.2'), 0.3))],
    ['porovnání', 1, () => all(val('="a"="A"') === true, val('=5<"a"') === true, val('="z"<TRUE') === true, val('=2<>2') === false, val('="b">"a"') === true, val('=3<=3') === true)],
    ['prázdno', 1, () => all(val('=A4+1', D) === 1, val('="x"&A4', D) === 'x', val('=B1+1', D) === 13, val('=LEN(A4)', D) === 0)],
    ['uvozovky', 1, () => all(val('="a""b"') === 'a"b', val('=LEN("""")') === 1)],
    ['součty', 2, () => all(val('=SUM(A1:B2)', D) === 13, val('=COUNT(A1:A5)', D) === 2, val('=COUNTA(A1:A5)', D) === 4, val('=AVERAGE(A1:A4)', D) === 3.5, val('=MIN(A1:A2,-1)', D) === -1, val('=MAX(B2,A1:A2)', D) === 6, val('=SUM(B2:A1)', D) === 13)],
    ['funkce', 2, () => all(val('=ROUND(2.5,0)') === 3, val('=ROUND(-2.5,0)') === -3, val('=ROUND(1234,-2)') === 1200, near(val('=ROUND(1.005,2)'), 1.01), val('=LEFT("Praha",2)') === 'Pr', val('=MID("Praha",2,3)') === 'rah', val('=UPPER("čaj")') === 'ČAJ', val('=CONCAT("a",1,TRUE)') === 'a1TRUE')],
    ['logika', 1, () => all(val('=IF(1>2,1/0,"ok")') === 'ok', val('=AND(TRUE,1>2)') === false, val('=OR(1>2,3)') === true, val('=NOT(0)') === true, val('=IF(FALSE,1)') === false, val('=IFERROR(1/0,"x")') === 'x')],
    ['hledání', 2, () => { const t = { A1: 'a', A2: 'b', A3: 'c', B1: '10', B2: '20', B3: '30' }; return all(val('=VLOOKUP("B",A1:B3,2,FALSE)', t) === 20, val('=VLOOKUP("q",A1:B3,2,FALSE)', t) === '#N/A', val('=SUMIF(B1:B3,">15",B1:B3)', t) === 50, val('=SUMIF(A1:A3,"c",B1:B3)', t) === 30, val('=VLOOKUP(25,C1:D3,2,TRUE)', { C1: '10', C2: '20', C3: '30', D1: 'x', D2: 'y', D3: 'z' }) === 'y'); }],
    ['chyby', 2, () => all(val('=1/0') === '#DIV/0!', val('="a"+1') === '#VALUE!', val('=FOO(1)') === '#NAME?', val('=foo') === '#NAME?', val('=1+') === '#ERROR!', val('=(1') === '#ERROR!', val('=SUM(B3,1)', D) === '#DIV/0!', val('=B3&"x"', D) === '#DIV/0!')],
    ['přepočet', 1, () => { const s = S({ A1: '1', B1: '=A1+1', C1: '=B1*B1' }); s.set('A1', '4'); const a = s.get('C1'); s.set('A1', ''); return all(a === 25, s.get('C1') === 1); }],
    ['cyklus', 2, () => { const s = S({ A1: '=B1', B1: '=C1+1', C1: '=A1', D1: '=A1+1', E1: '=5' }); const a = all(...['A1', 'B1', 'C1', 'D1'].map((x) => s.get(x) === '#CYCLE!'), s.get('E1') === 5); s.set('C1', '7'); return a * 0.5 + all(s.get('A1') === 8, s.get('D1') === 9) * 0.5; }],
    ['cyklusSám', 1, () => { const s = S({ A1: '=SUM(A1:A3)', B1: '=IF(TRUE,1,B1)' }); return s.get('A1') === '#CYCLE!'; }],
    ['vložení', 3, () => { const s = S({ A1: '1', A2: '2', A3: '3', B1: '=SUM(A1:A3)', B2: '=A3*$A$1', C5: '=A2' }); s.insertRow(2); const a = all(s.get('A3') === 2, s.get('A2') === null, s.text('B1') === '=SUM(A1:A4)', s.text('B3') === '=A4*$A$1', s.get('B3') === 3, s.text('C6') === '=A3'); s.set('A2', '10'); return (a + (s.get('B1') === 16 ? 1 : 0)) / 2; }],
    ['mazání', 3, () => { const s = S({ A1: '1', A2: '2', A3: '3', B1: '=SUM(A1:A3)', B4: '=A2+1', B5: '=A3', C1: '=SUM(A2:A2)' }); s.deleteRow(2); return all(s.text('B1') === '=SUM(A1:A2)', s.get('B1') === 4, s.get('B3') === '#REF!', /#REF!/.test(s.text('B3')), s.text('B4') === '=A2', s.get('B4') === 3, s.get('C1') === '#REF!'); }],
    ['kopie', 2, () => { const s = S({ A1: '1', A2: '5', B1: '=A1+$A$1+A$1+$A1', C9: '=A1' }); s.copy('B1', 'C2'); s.copy('C9', 'A5'); return all(s.text('C2') === '=B2+$A$1+B$1+$A2', /#REF!/.test(s.text('A5')), s.get('A5') === '#REF!'); }],
    ['zpět', 3, () => { const s = create(); const a = s.undo() === false; s.set('A1', '1'); s.set('A2', '=A1+1'); s.set('A1', '5'); s.insertRow(1); s.copy('A3', 'B3'); const r = [s.get('A3') === 6]; s.undo(); r.push(s.get('B3') === null); s.undo(); r.push(s.get('A1') === 5 && s.text('A2') === '=A1+1'); s.undo(); r.push(s.get('A2') === 2); r.push(s.redo() === true && s.get('A2') === 6); s.set('C1', 'x'); r.push(s.redo() === false); s.undo(); s.undo(); s.undo(); s.undo(); r.push(s.get('A1') === null && s.undo() === false); return all(a, ...r); }],
    ['zpětMazání', 2, () => { const s = S({ A1: '1', A2: '2', B5: '=A2&"x"' }); s.deleteRow(2); const a = s.get('B4') === '#REF!'; s.undo(); return all(a, s.text('B5') === '=A2&"x"', s.get('B5') === '2x', s.get('A2') === 2); }],
    ['řetěz', 3, () => { const s = create(); s.set('A1', '1'); for (let i = 999; i > 1; i--) for (const c of ['A']) s.set(c + i, `=${c}${i - 1}+1`); for (const [c, p] of [['B', 'A'], ['C', 'B'], ['D', 'C'], ['E', 'D']]) { s.set(c + 1, `=${p}999+1`); for (let i = 999; i > 1; i--) s.set(c + i, `=${c}${i - 1}+1`); } const a = s.get('E999') === 4995; s.set('A1', '2'); return all(a, s.get('E999') === 4996); }],
    ['rychlost', 2, () => { const s = create(); s.set('A1', '1'); const col = (i) => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + i % 26), t0 = performance.now(); for (let c = 1; c <= 25; c++) for (let r = 1; r <= 800; r++) s.set(col(c) + r, `=$A$1*${r}+1`); if (performance.now() - t0 > 15000) return 0; s.get('B2'); const t = performance.now(); s.set('A1', '3'); let n = 0; for (let c = 1; c <= 25; c++) for (let r = 1; r <= 800; r++) n += s.get(col(c) + r) === 3 * r + 1 ? 1 : 0; const ms = performance.now() - t; return n === 20000 ? (ms < 1000 ? 1 : ms < 3000 ? 0.4 : 0) : 0; }],
  ]);
}
const MORE = { 'reverse-asm': (f, t) => gradeAsm(f, t.cases), 'reverse-keygen': (f, t) => gradeKeygen(f, t.checks), 'reverse-proto': (f, t) => gradeProto(f, t.cases), 'code-sheet': (f) => { const r = gradeSheet(f); return { ...r, score: r.score ** 1.5 }; } };
