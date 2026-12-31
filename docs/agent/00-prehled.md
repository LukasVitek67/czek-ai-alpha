# Jak funguje agent czek-ai: přehled

Šestnáct kapitol popisuje celou cestu agenta tak, aby podle nich šlo stejné chování napsat znovu: od spuštění exe přes konfiguraci, okno, smyčku OpenCode, zásahy pluginu, výběr modelu až po záznamy. Tahle stránka říká, kde co najít a co se stane s jednou zprávou.

Popis odpovídá kódu v tomto repozitáři. Každé podstatné tvrzení má kotvu `soubor:řádek` «kus kódu». Kontroluje je skript:

```bash
node tools/agent-doc.mjs            # která místa v popisu už nesedí s kódem
node tools/agent-doc.mjs --oprav    # posunutá čísla řádků opraví sám
```

Po změně kódu ukáže přesně ty odstavce, které je potřeba přepsat. Kotvy `oc:` míří do OpenCode 1.19.5 (`OC_SRC=<klon anomalyco/opencode, značka v1.19.5>`), `or:` do balíčku OmniRoute 3.8.53 (`OR_SRC=<…/node_modules/omniroute>`).

## Kapitoly

| Soubor | O čem je |
|---|---|
| `01-start.md` | od spuštění exe po okno připravené psát: pořadí, souběh, porty, instalace, zotavení |
| `02-konfigurace.md` | `opencode.json` klíč po klíči, agenti, oprávnění, pokyny, skills, plugin OmniRoute |
| `03-okno-a-odeslani.md` | od Enteru po HTTP dotaz, události, povolování, název chatu, zotavení okna |
| `04-opencode-smycka.md` | smyčka kroků v OpenCode: systémový prompt, historie, volání modelu, opakování, zkrácení |
| `05-opencode-nastroje.md` | každý nástroj OpenCode: argumenty, postup, limity, chyby |
| `06-guard-rizeni.md` | plugin czek-guard: háčky, paměť, automatická pokračování, brzdy smyček |
| `07-guard-vstup.md` | co plugin mění na tom, co model dostane |
| `08-guard-nastroje.md` | co plugin mění na volání a výsledcích nástrojů, snímky složky |
| `09-guard-weby-a-hry.md` | nástroje a kontroly pro weby, plátno a hry |
| `10-prohlizec-a-okna.md` | prohlížeč agenta, okna desktopových appek, pohled na obrazovku |
| `11-omniroute-plugin.md` | plugin OmniRoute uvnitř OpenCode: seznam modelů a úpravy dotazu |
| `12-zavod-modelu.md` | závod modelů: kdo startuje, kdo vyhraje, co po selhání |
| `13-tierlisty-a-sync.md` | jak z klíčů vzniknou tiery Max, High…, kontrola zdraví, pauzy |
| `14-omniroute-jadro.md` | cesta dotazu uvnitř OmniRoute až k poskytovateli |
| `15-poskytovatele-a-zaloha.md` | poskytovatelé, klíče, záložní cesta bez OmniRoute |
| `16-zaznamy-a-monitor.md` | co se zaznamenává, kde to je a jak z toho složit jeden krok |
| `17-programy-s-predplatnym.md` | Claude Code, Codex a Antigravity v chatu na předplatné uživatele: podmínky, cesta zprávy, pasti |
| `19-lokalni-ai.md` | Modely v počítači: výběr podle hardwaru, motor llama.cpp, brána, co z místního chatu nesmí ven, měření |
| `18-napoveda.md` | Nápověda v appce: stručná verze pro uživatele, podrobná pro help chat, obrázky, měření |

## Procesy a adresy

```
okno czek-ai (Electron) ──► server OpenCode :4096 ──► závod modelů :20139 ──► OmniRoute :20129 ──► poskytovatelé
   │ ocPreload.js              │ czek-guard, plugin OmniRoute    │ race.js           (nebo záložní proxy :4545)
   └ prohlížeč, plátno ◄───────┘ nástroje browser, design, look ─┘
```

## Jedna zpráva krok za krokem

Časy jsou ze skutečného běhu z 24. 12. 2026 (`tools/agent-trace/record.cjs`, malý projekt v Node, tier Max), počítané od Enteru. V závorce je kapitola s podrobnostmi.

1. **0 ms** Enter. Okno založí relaci (`POST /session`), za 0,24 s vykreslí zprávu a pošle `POST /session/:id/prompt_async` (03).
2. **0,3 s** OpenCode zavolá `chat.message`. Plugin určí druh úkolu, preset, model a skupiny nástrojů a na pozadí začne fotit složku (07, 08 oddíl 6.12). Zpráva se uloží.
3. **0,4 s** Vedle toho jde dotaz na název chatu (tier Low, bez nástrojů). Hlavní smyčka na něj nečeká (04).
4. Smyčka kroků (04). Každý krok:
   1. Sestaví nástroje; `tool.definition` zkrátí jejich popisy (07).
   2. `messages.transform`: vrácené zadání po zkrácení, poznámka o neověřené práci, tipy k editům, zkrácení starých výstupů po dávkách (07). Zároveň se na pozadí zjistí, co změnil minulý krok (08).
   3. `system.transform`: ze 124 000 znaků systémového promptu zbude 29 000 – vlastní základní prompt, krátký seznam skills, preset (07).
   4. Dotaz jde do závodu modelů (12). Vedoucí startuje hned, další po 1,5 s, náhradník po 4 s ticha; vyhraje první, kdo odpovídá, silnější má krátkou přednost.
   5. OmniRoute vybere účet, převede formát a zavolá poskytovatele (14).
   6. Model zavolá nástroj. `tool.execute.before` opraví argumenty, zastaví nebezpečné a zbytečné příkazy, dev server spustí na pozadí (08). OpenCode nástroj provede (05). `tool.execute.after` výstup zkrátí, spustí kontrolu překladu a připíše poznámky (08).
   7. Další krok, dokud model volá nástroje.
5. Poslední krok má jen text. Změnila-li odpověď soubory, OpenCode složku vyfotí a spočítá seznam změn u zprávy.
6. `session.idle`: plugin rozhodne, jestli je opravdu hotovo. Useknutá odpověď, ohlášený, ale neprovedený krok, rozbitý překlad nebo nevyzkoušený web = sám pošle pokračování, s pevnými stropy (06, 09).

## Kam jde čas

Stejný úkol (malý projekt v Node, „udělej issue 42 a ať projdou testy“), celá appka, skuteční modelé tieru Max. Jeden běh před změnami z 25. 12. 2026 a jeden po nich; modely se mezi běhy liší, vlastní režie na nich nezávisí.

| | před | po |
|---|---|---|
| vlastní režie na krok | 2,8 s | 0,4 s |
| vlastní režie celkem | 107,7 s z 360 s (30 %) | 19,3 s z 342 s (6 %) |
| příprava prvního dotazu | 6,1 s | 0,4 s |
| kolikrát se změnil začátek dotazu | 34× za 39 dotazů | 1× za 49 dotazů |
| nástroje poslané modelu | 23 (38 900 znaků) | 14 (23 700 znaků) |
| vstup prvního dotazu | 18 512 tokenů | 14 560 tokenů |
| výsledek | čas vypršel, 22 testů z 23 | hotovo, 23 z 23 |

Kam šel čas po změnách: model 83 %, nástroje 11 %, vlastní režie 6 %. Další zrychlení tedy leží ve výběru modelu a v počtu kroků.

Co se změnilo a kde je to popsané:

- složka se fotí jednou za zprávu na pozadí místo třikrát za krok (08, oddíl 6.12),
- vnitřní služby a skilly OpenCode se načtou hned po otevření okna (01),
- plugin DCP je vypnutý, jeho práci dělá czek-guard (02),
- poznámka o neověřené práci zůstává u svého výstupu a nemění začátek dotazu (07, oddíl 4.1),
- nástroje na weby dostane jen chat, který je potřebuje (07),
- model, který zachránil minulý krok, startuje v dalším dřív (12).

## Jak si to nahrát

```bash
node tools/agent-trace/record.cjs .tmp/beh "udělej prosím issue docs/ISSUE-42.md a ať projdou testy"
node tools/agent-trace/breakdown.mjs .tmp/beh      # rozpad času po krocích
node tools/agent-trace/timeline.mjs .tmp/beh       # jedna osa: okno, události, háčky, modely
node tools/agent-trace/step.mjs . dnes             # režie kroku s falešným modelem (~30 s, nic nečerpá)
```

`record.cjs` spustí celou appku skrytě z kopie zdrojáků s měřicím obalem pluginu. Tvůj profil jen čte, ale skutečným modelům čerpá denní limity.
