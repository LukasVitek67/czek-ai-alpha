# Ruční český test místního Qwenu

`CZ-ROZPIS-01@1` je veřejný dvoutahový scénář. Pro porovnání různých nastavení opakuj stejnou verzi a vždy začni v novém lokálním chatu.

1. V kořeni repozitáře spusť `node test/grade-local-qwen.js CZ-ROZPIS-01@1 prompts`. Z výpisu pošli zvlášť první text a až po úplné odpovědi druhý. Značky `[1]` a `[2]` do chatu nekopíruj. Mezi tahy chat nemaž ani nezavírej Nastavení. První odpověď má být `PŘEVZATO`.
2. Celou finální odpověď zkopíruj beze změn do `odpoved.txt` v kódování UTF‑8. Pro kontrolu spusť například z Windows PowerShellu:

   ```powershell
   cmd /d /c "node test\grade-local-qwen.js CZ-ROZPIS-01@1 answered < odpoved.txt"
   ```

   Přesměrování přes `cmd` předá původní bajty souboru. Nevyřezávej JSON z odpovědi obalené vysvětlením. Nástroj přijme nejvýš 16 KiB a kontroluje přesnou strukturu a hodnoty JSON. Opakovaný klíč v tomtéž objektu je chyba, i když je zapsaný pomocí Unicode úniku nebo má stejnou hodnotu.

3. Pokud žádná dokončená odpověď nedorazila (výpadek, časový limit nebo useknutí), použij `node test/grade-local-qwen.js CZ-ROZPIS-01@1 not-received`.

Výsledkem je `correct`, `incorrect` nebo `unscored`. Poslední znamená, že nebylo co hodnotit, ne nesprávnou odpověď. `invalid-input` s návratovým kódem 2 znamená neplatný příkaz, prázdný či příliš velký vstup nebo neplatné UTF‑8. Nástroj u hodnocení vypíše jen verzi případu a stav.

Nástroj čte jen standardní vstup, model nespouští ani nepřipojuje a odpověď neukládá ani nevypisuje. Název zvoleného modelu a nastavení si zapiš sám. Jeden veřejný případ neověřuje, který model odpověděl, ani neprokazuje celkovou kvalitu.
