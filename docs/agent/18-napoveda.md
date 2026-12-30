# 18 · Nápověda a help chat

Zadání uživatele (30. 12. 2026): stručná, graficky přehledná nápověda přímo v appce, help chat s levným modelem, který poradí a ukáže fotku s odkazem do
nápovědy, a podrobná verze téže dokumentace jen pro AI.

## 1. Dvě verze jednoho textu

| Soubor | Kdo ho čte | Co v něm je |
|---|---|---|
| `src/help/topics.js` | uživatel | 38 stránek česky i anglicky: jedna věta, nejvýš čtyři kroky, případně tip, odkaz na místo v appce (`go`) a slova pro hledání |
| `src/help/ai.md` | jen model help chatu | stejné stránky (`## id`) podrobně: přesné názvy tlačítek, výjimky, limity, časté potíže |

`test/help.js` hlídá, že každá stránka má obě verze a že krátká zůstává krátká (krok nejvýš 13 slov, stránka nejvýš 62). Podrobnou verzi okno
nedostane. **Kdo změní ovládání, upraví obě verze.** Co v `ai.md` není, to help chat neví a řekne to.

## 2. Obrázky

`src/help/img/<id>.<cs|en>.<dark|light>.webp`, polohy značek v `shots.json`. Fotí je `node tools/help-shots.js` (asi 9 minut, nebo jen jmenované stránky):
spustí appku skrytě s vymyšleným projektem kavárny a napodobeninami programů, projde obrazovky z `tools/help-scenes.js` a uloží výřez i polohu prvků,
na které kroky ukazují. Značka číslo N patří ke kroku N. Fotka účtu Windows se před focením schovává. Bez obrázku jsou `shortcuts`, `privacy` a `artifacts`.
Po změně vzhledu nebo názvu tlačítka obrázky vyfoť znovu.

## 3. Okno (`src/ocHelp.js`)

Otevře ho F1, **Nápověda** v nabídce profilu a v menu okna, příkaz v Ctrl+K nebo `window.__czekOpenHelp(id)`. Jedno pole hledá při psaní a po Enteru se
zeptá. **Ukázat v appce** okno zavře, otevře dané místo a na 2,6 s ho orámuje. Data dávají operace `help`, `helpShot` a `helpAsk` v `src/panelMain.js`.

## 4. Help chat (`src/help/answer.js`)

1. `rank()` seřadí stránky podle slov v otázce (bez diakritiky, české koncovky podle společného začátku).
2. `prompt()` pošle modelu nejvýš 7 podrobných stránek, seznam všech id a stav appky (verze, počet klíčů, předplatná). Je to asi 2 až 4 tisíce tokenů.
3. `oneAnswer('low', …)` v `src/main.js` se zeptá tieru **Fast** přes závod modelů, bez OmniRoute přes záložní proxy. Limit je 45 s.
4. První řádek odpovědi je `PAGE: <id>`. Podle něj okno ukáže fotku a odkaz; vymyšlené id nahradí nejbližší skutečná stránka, `none` znamená bez fotky.
5. Když žádný model neodpoví, odpoví nápověda sama kroky nejbližší stránky.

Text modelu se vykresluje jen jako text, HTML se nevykoná. Otázka se nepíše do běžného logu.

**Změřeno 30. 12. 2026** (`node tools/help-bench.js`, 16 otázek napsaných jako v běžné řeči, skutečné modely zdarma): správná stránka 16 z 16, správný postup
16 z 16, medián 3,3 s a 28 slov. Odpovídal hlavně DeepSeek V4.1 Flash.
