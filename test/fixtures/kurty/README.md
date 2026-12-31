# Kurty

Rezervace tenisových kurtů pro místní klub. Node.js 22, žádné balíčky. `npm start` spustí web na http://localhost:3000, `npm test` testy.

## Jak je to poskládané

- `server.js` spustí `createApp()` ze `src/app.js` (cesty API a stránka z `public/`)
- `src/rezervace.js` pravidla rezervací, `src/ceny.js` ceník, `src/cas.js` práce s časem, `src/validace.js` kontrola vstupu
- `src/db.js` ukládá do jednoho souboru JSON, `src/export.js` dělá CSV pro účetní
- `docs/PLAN.md` domluvené chystané funkce a jejich API

## Domluvy

- Peníze jsou všude celé číslo v **haléřích** (`22500` = 225 Kč).
- Čas je místní čas klubu jako text `RRRR-MM-DDTHH:MM`, bez zóny. Trénink v 18:00 je v 18:00 i po změně času.
- „Teď“ se bere jen z `ted()` předaného do `createApp`, kvůli testům. Nikde jinde `new Date()` ani `Date.now()`.
- Chyba API je `{ "chyba": "česká věta" }`: 400 špatný vstup, 404 neexistuje, 409 nejde to (obsazeno, už zrušeno).
- Ke každé změně patří test do `test/` a jeden řádek nahoru do `CHANGELOG.md`.
