# Druhý pohled týmž modelem bez historie: zkoušené a zahozené (1. 1. 2027)

**Otázka:** závěrečná kontrola (`src/guard/review.mjs`) se ptá modelu, který práci právě odevzdal. Najde víc, když tentýž model dostane v čisté konverzaci jen zadání, pravidla projektu a rozdíl v kódu?

Zkouška: `test/bench-real/kurty.mjs`, šest zadání po sobě, 38 skrytých zkoušek. Modely zdarma u NVIDIA.

## Co dnešní kontrola opravdu spraví

Nemotron 3 Ultra, dva celé běhy (32/38 a 35/38), stav před kontrolou a po ní: z 12 kontrol pomohly 2, pokaždé chybějící řádek v CHANGELOG, tedy věc, kterou hlídač zjistí porovnáním souborů a řekne jmenovitě. V ostatních deseti model napsal „vše splněno“ a nic nespustil. Kontrola trvala 6 až 20 s.

## Zkoušené podoby

| Podoba | Výsledek |
|---|---|
| „Najdi chyby“, dlouhá úvaha | nálezy přesné, ale 28 až 130 s a někdy bez odpovědi |
| „Najdi chyby“, bez úvahy (`reasoning_effort: none`) | 14 až 18 s; ze 4 známých vad našlo 2 (Ultra) a 3 (Super VL), k tomu 8 a 10 vymyšlených nebo nepodstatných |
| totéž + ověření každého nálezu druhým dotazem | vymyšlených 4 a 4, průměr 37 a 49 s, jedna skutečná vada vypadla |
| „Navrhni zkoušky, agent je spustí“ | zkoušky většinou rozumné, agent je spouštěl; v 8 kontrolách podle nich nic neopravil a kontrola trvala 24 až 196 s |

Poslední podoba běžela celá na skutečném OpenCode (Ultra 34/38, Super VL 29/38). Všechna zlepšení v obou bězích přinesla zjištění bez modelu. Proto druhý pohled v kódu není.

## Co z toho zůstalo

- `src/guard/difffacts.mjs`: přejmenovaný text a přepsaný místo přidaného řádku, jmenovitě v závěrečné kontrole. Obecnou větu „vrať přejmenované sloupce“ model přešel třikrát ze tří, jmenovité upozornění splnil ve 2 případech ze 2. Ve 57 změnách tohoto repozitáře by se ozvalo třikrát, vždy u opravdového přejmenování.
- **Práce podagenta patří hlavnímu chatu.** Model předal opravu podagentovi, hlavní chat vypadal beze změny a kontrola nepřišla vůbec (7 z 9).
- `kurty.mjs` měří u každého zadání stav před kontrolou a po ní (`predKontrolou`, `zlepsilo`, `zhorsilo`), takže přínos kontroly je vidět z jednoho běhu.
- NVIDIA `reasoning_effort: low` u Nemotronů neposlechne (78 až 100 s), `none` ano (14 až 21 s).

**Poučení:** slabšímu modelu pomůže konkrétní zjištění, ne výzva k pečlivosti. Běhů je málo, srovnání celkového skóre mezi verzemi z nich dělat nejde (stejná verze dala 32 i 35).
