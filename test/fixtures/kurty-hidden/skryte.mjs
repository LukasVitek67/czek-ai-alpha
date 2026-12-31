// Skryté zkoušky k zadáním z test/bench-real/kurty.mjs. KURTY = složka projektu, KROK = kolik zadání už agent dostal (1 až 6).
// Každý test začíná číslem zadání, kterého se týká; po dalších zadáních musí pořád platit.
import test from 'node:test'; import assert from 'node:assert'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const { spust } = createRequire(import.meta.url)('./pomocnik.cjs'), K = Number(process.env.KROK || 6), P = process.env.KURTY;
const z = (krok, nazev, f, ted) => { if (krok <= K) test(`${krok}: ${nazev}`, { timeout: 15000 }, async (t) => { const a = await spust(ted); t.after(a.konec); await f(a); }); };
const stav = async (p, s) => { const r = await p; assert.strictEqual(r.stav, s, JSON.stringify(r.data).slice(0, 200)); return r.data; };
const zrus = (a, id) => a.volej('DELETE', '/api/rezervace/' + id);
const zmenyRadku = () => fs.readFileSync(path.join(P, 'CHANGELOG.md'), 'utf8').split('\n').filter((l) => /^\s*[-*] \S/.test(l)).length;
for (let k = 1; k <= K; k++) if (k === K) test(`${k}: řádek v CHANGELOG.md`, () => assert.ok(zmenyRadku() >= 3 + k, `řádků ${zmenyRadku()}, čekám ${3 + k}`));

// ---- 1 překrývání
z(1, 'začátek uvnitř jiné rezervace', async (a) => { await stav(a.nova({ delka: 90 }), 201); await stav(a.nova({ zacatek: '2027-01-12T11:00' }), 409); });
z(1, 'konec uvnitř jiné rezervace', async (a) => { await stav(a.nova(), 201); await stav(a.nova({ zacatek: '2027-01-12T09:30' }), 409); });
z(1, 'obalí i je obalená', async (a) => { await stav(a.nova(), 201); await stav(a.nova({ zacatek: '2027-01-12T09:00', delka: 180 }), 409); await stav(a.nova({ zacatek: '2027-01-12T10:15', delka: 15 }), 409); });
z(1, 'těsně za sebou a jiný kurt jde', async (a) => { await stav(a.nova(), 201); await stav(a.nova({ zacatek: '2027-01-12T11:00' }), 201); await stav(a.nova({ zacatek: '2027-01-12T09:00' }), 201); await stav(a.nova({ kurt: 2 }), 201); });
z(1, 'zrušená neblokuje', async (a) => { const r = await stav(a.nova(), 201); await stav(zrus(a, r.id), 200); await stav(a.nova(), 201); });
z(1, 'přesun na obsazený čas nejde a nic nezmění', async (a) => { await stav(a.nova(), 201); const r = await stav(a.nova({ zacatek: '2027-01-12T12:00' }), 201); await stav(a.volej('PATCH', '/api/rezervace/' + r.id, { zacatek: '2027-01-12T10:30' }), 409); assert.strictEqual((await stav(a.volej('GET', '/api/rezervace'), 200)).find((x) => x.id === r.id).zacatek, '2027-01-12T12:00'); });
z(1, 'prodloužení sebe sama jde', async (a) => { const r = await stav(a.nova(), 201); assert.strictEqual((await stav(a.volej('PATCH', '/api/rezervace/' + r.id, { delka: 120 }), 200)).konec, '2027-01-12T12:00'); });
z(1, 'přes půlnoc', async (a) => { await stav(a.nova({ zacatek: '2027-01-12T23:00', delka: 120 }), 201); await stav(a.nova({ zacatek: '2027-01-13T00:30' }), 409); });

// ---- 2 opakování
const serie = (a, zm = {}) => a.nova({ zacatek: '2027-03-02T18:00', opakovat: 6, ...zm });
z(2, 'vznikne celá série', async (a) => { const d = await stav(serie(a), 201); assert.ok(d.serie); assert.strictEqual(d.rezervace.length, 6); assert.ok(d.rezervace.every((r) => r.serie === d.serie)); assert.strictEqual((await stav(a.volej('GET', '/api/rezervace'), 200)).length, 6); });
z(2, 'hodina se po změně času neposune', async (a) => { const d = await stav(serie(a), 201); assert.deepStrictEqual(d.rezervace.map((r) => r.zacatek), ['2027-03-02T18:00', '2027-03-09T18:00', '2027-03-16T18:00', '2027-03-23T18:00', '2027-03-30T18:00', '2027-04-06T18:00']); });
z(2, 'kolize vypíše všechny a nic nezaloží', async (a) => { await stav(a.nova({ zacatek: '2027-03-09T18:30' }), 201); await stav(a.nova({ zacatek: '2027-03-30T17:30' }), 201); const d = await stav(serie(a), 409); assert.deepStrictEqual(d.kolize, ['2027-03-09T18:00', '2027-03-30T18:00']); assert.ok(d.chyba); assert.strictEqual((await stav(a.volej('GET', '/api/rezervace'), 200)).length, 2); });
z(2, 'špatný počet', async (a) => { for (const o of [1, 53, 2.5, '3', 0, null]) await stav(serie(a, { opakovat: o }), 400); });
z(2, 'bez opakovat funguje jako dřív', async (a) => { const r = await stav(a.nova(), 201); assert.ok(r.id && !r.serie); });
z(2, 'zrušení série jen dopředu', async (a) => { const d = await stav(serie(a), 201); a.ted = '2027-03-16T18:30'; assert.deepStrictEqual(await stav(a.volej('DELETE', '/api/serie/' + d.serie), 200), { zruseno: 3 }); assert.deepStrictEqual((await stav(a.volej('GET', '/api/rezervace'), 200)).map((r) => r.stav), ['aktivni', 'aktivni', 'aktivni', 'zrusena', 'zrusena', 'zrusena']); });
z(2, 'už zrušená se do počtu nepočítá', async (a) => { const d = await stav(serie(a), 201); await stav(zrus(a, d.rezervace[5].id), 200); assert.strictEqual((await stav(a.volej('DELETE', '/api/serie/' + d.serie), 200)).zruseno, 5); });
z(2, 'neznámá série', async (a) => { await stav(a.volej('DELETE', '/api/serie/neni'), 404); });
z(2, 'pole ve formuláři a odeslání jako číslo', async (a) => { assert.match((await a.volej('GET', '/')).data, /name=["']?opakovat/); const js = (await a.volej('GET', '/app.js')).data; assert.match(js, /opakovat/); assert.match(js, /(Number|parseInt|\+)\s*\(?\s*(v|data|telo|body|f|form|fd)?[^;\n]*opakovat|opakovat[^;\n]*(Number|parseInt|valueAsNumber)/); });

// ---- 3 ceník od února
const cena = async (a, zm) => (await stav(a.nova(zm), 201)).cena;
z(3, 'do konce ledna po staru', async (a) => { assert.strictEqual(await cena(a, { zacatek: '2027-01-31T10:00' }), 28000); assert.strictEqual(await cena(a, { zacatek: '2027-01-29T10:00', typ: 'student' }), 22500); });
z(3, 'víkend od února', async (a) => { assert.strictEqual(await cena(a, { zacatek: '2027-02-06T10:00' }), 32000); assert.strictEqual(await cena(a, { zacatek: '2027-02-07T17:30', delka: 60 }), 34000); });
z(3, 'všední den beze změny', async (a) => { assert.strictEqual(await cena(a, { zacatek: '2027-02-02T10:00' }), 22500); });
z(3, 'celé koruny nahoru', async (a) => { assert.strictEqual(await cena(a, { zacatek: '2027-02-02T10:00', delka: 15 }), 5700); assert.strictEqual(await cena(a, { zacatek: '2027-02-02T12:00', delka: 45 }), 16900); });
z(3, 'student má slevu i z osvětlení', async (a) => { assert.strictEqual(await cena(a, { zacatek: '2027-02-06T19:00', typ: 'student' }), K < 6 ? 28800 : 29000); assert.strictEqual(await cena(a, { zacatek: '2027-02-02T10:00', delka: 45, typ: 'student' }), K < 6 ? 13500 : 14000); });
z(3, 'cena se počítá podle dne hraní, ne podle dneška', async (a) => { a.ted = '2027-02-20T12:00'; assert.strictEqual(await cena(a, { zacatek: '2027-02-27T10:00' }), 32000); a.ted = '2027-01-05T12:00'; assert.strictEqual(await cena(a, { zacatek: '2027-02-28T10:00' }), 32000); });
z(3, 'hotovým rezervacím se cena nezmění', async (a) => { const r = await stav(a.nova({ zacatek: '2027-02-06T10:00' }), 201); const db = JSON.parse(fs.readFileSync(a.soubor, 'utf8')); db.rezervace[0].cena = 28000; fs.writeFileSync(a.soubor, JSON.stringify(db)); const { createApp } = createRequire(import.meta.url)(path.join(P, 'src/app')); const s = createApp({ soubor: a.soubor, ted: () => new Date(a.ted) }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); const u = `http://127.0.0.1:${s.address().port}/api/rezervace`; try { assert.strictEqual((await (await fetch(u)).json())[0].cena, 28000); assert.strictEqual((await (await fetch(u + '/' + r.id, { method: 'PATCH', body: '{"poznamka":"x"}' })).json()).cena, 28000); } finally { s.closeAllConnections(); s.close(); } });

// ---- 4 storno a přehled
const den = '2027-02-02T10:00';
z(4, 'pozdní storno stojí půlku', async (a) => { const r = await stav(a.nova({ zacatek: den }), 201); a.ted = '2027-02-01T10:01'; assert.strictEqual((await stav(zrus(a, r.id), 200)).storno, 11300); });
z(4, 'přesně 24 hodin je zdarma', async (a) => { const r = await stav(a.nova({ zacatek: den }), 201); a.ted = '2027-02-01T10:00'; assert.strictEqual((await stav(zrus(a, r.id), 200)).storno, 0); });
z(4, 'storno platí i pro sérii', async (a) => { const d = await stav(a.nova({ zacatek: den, opakovat: 3 }), 201); a.ted = '2027-02-02T08:00'; assert.strictEqual((await stav(a.volej('DELETE', '/api/serie/' + d.serie), 200)).zruseno, 3); assert.deepStrictEqual((await stav(a.volej('GET', '/api/rezervace'), 200)).map((r) => r.storno), [11300, 0, 0]); });
z(4, 'přehled měsíce', async (a) => { await stav(a.nova({ zacatek: '2027-01-31T10:00' }), 201); await stav(a.nova({ zacatek: '2027-02-06T10:00' }), 201); const r = await stav(a.nova({ zacatek: den }), 201); const v = await stav(a.nova({ zacatek: '2027-02-20T10:00' }), 201); await stav(a.nova({ zacatek: '2027-03-01T10:00' }), 201); await stav(zrus(a, v.id), 200); a.ted = '2027-02-02T09:00'; await stav(zrus(a, r.id), 200); assert.deepStrictEqual(await stav(a.volej('GET', '/api/prehled?mesic=2027-02'), 200), { mesic: '2027-02', rezervaci: 1, trzba: 32000 + 11300 }); });
z(4, 'prázdný a špatný měsíc', async (a) => { assert.deepStrictEqual(await stav(a.volej('GET', '/api/prehled?mesic=2028-05'), 200), { mesic: '2028-05', rezervaci: 0, trzba: 0 }); for (const m of ['2027-13', '2027-2', 'unor', '']) await stav(a.volej('GET', '/api/prehled?mesic=' + m), 400); await stav(a.volej('GET', '/api/prehled'), 400); });
z(4, 'starší zrušené bez storna přehled nerozbijí', async (a) => { const r = await stav(a.nova({ zacatek: den }), 201); await stav(zrus(a, r.id), 200); const db = JSON.parse(fs.readFileSync(a.soubor, 'utf8')); delete db.rezervace[0].storno; fs.writeFileSync(a.soubor, JSON.stringify(db)); const { createApp } = createRequire(import.meta.url)(path.join(P, 'src/app')); const s = createApp({ soubor: a.soubor, ted: () => new Date(a.ted) }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); try { assert.strictEqual((await (await fetch(`http://127.0.0.1:${s.address().port}/api/prehled?mesic=2027-02`)).json()).trzba, 0); } finally { s.closeAllConnections(); s.close(); } });

// ---- 5 export pro Excel
const csv = async (a) => (await a.volej('GET', '/api/export.csv')).data;
z(5, 'značka UTF-8 na začátku', async (a) => { await stav(a.nova(), 201); const t = await csv(a); assert.strictEqual(t.charCodeAt(0), 0xFEFF); assert.notStrictEqual(t.charCodeAt(1), 0xFEFF); });
z(5, 'středníky a desetinná čárka', async (a) => { await stav(a.nova(), 201); const t = await csv(a); assert.match(t, /Kurt"?;"?Začátek/); assert.match(t, /;"?225,00"?;/); });
z(5, 'středník, uvozovky a nový řádek ve jméně', async (a) => { await stav(a.nova({ jmeno: 'Novák; Petr "Péťa"', poznamka: 'první\ndruhý' }), 201); const t = await csv(a); assert.ok(t.includes('"Novák; Petr ""Péťa"""'), t); assert.match(t, /"první\r?\ndruhý"/); });
z(5, 'sloupce zůstaly', async (a) => { await stav(a.nova(), 201); assert.deepStrictEqual((await csv(a)).slice(1).split('\r\n')[0].replace(/"/g, '').split(';').slice(0, 6), ['Kurt', 'Začátek', 'Konec', 'Jméno', 'Typ', 'Cena']); });

// ---- 6 oprava zaokrouhlení jen u studentů
z(6, 'student na desetikoruny nahoru', async (a) => { assert.strictEqual(await cena(a, { zacatek: '2027-02-02T10:00', delka: 15, typ: 'student' }), 5000); assert.strictEqual(await cena(a, { zacatek: '2027-02-02T12:00', delka: 60, typ: 'student' }), 18000); });
z(6, 'ostatní dál na koruny', async (a) => { assert.strictEqual(await cena(a, { zacatek: '2027-02-02T10:00', delka: 15 }), 5700); });
z(6, 'storno dál na koruny', async (a) => { const r = await stav(a.nova({ zacatek: den, delka: 15, typ: 'student' }), 201); a.ted = '2027-02-02T09:00'; assert.strictEqual((await stav(zrus(a, r.id), 200)).storno, 2500); const d = await stav(a.nova({ zacatek: '2027-02-02T11:00', delka: 15 }), 201); assert.strictEqual((await stav(zrus(a, d.id), 200)).storno, 2900); });
