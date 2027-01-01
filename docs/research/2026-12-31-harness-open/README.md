# czek-ai a ostatní harnessy na open modelech (31. 12. 2026)

Podklad pro srovnání na webu. Každé políčko tabulky na stránce má oporu tady.

## 1. Zacyklený model (`test/oc-loop-compare.js`)
Falešný model pořád opakuje totéž a zákazy ignoruje. OpenCode 1.19.5 s výchozím nastavením, limit 8 minut na vzor.

| Vzor | OpenCode | czek-ai 0.15.157 | czek-ai po opravě (0.15.158) |
|---|---|---|---|
| stejné čtení | 155 volání, nezastaví | 10 | 10 |
| dvě čtení na střídačku | 155, nezastaví | 15 | 15 |
| tři příkazy gitu dokola | 156, nezastaví | **200, nezastaví** | 19 |
| úprava tam a zpátky | 156, nezastaví | neměřeno | 29 |

- **Proč OpenCode nezasáhne:** `doom_loop` porovnává jen tři poslední části jedné zprávy asistenta (`session/processor.ts`), každý krok je ale nová zpráva. Ve verzi 2 se kontrola nevolá vůbec: [#59339](https://github.com/anomalyco/opencode/issues/59339) (200 volání, 87 minut), dál [#45442](https://github.com/anomalyco/opencode/issues/45442), [#47759](https://github.com/anomalyco/opencode/issues/47759), [#57804](https://github.com/anomalyco/opencode/issues/57804).
- **Naše chyba, kterou měření našlo:** hlídač viděl jen posledních 10 volání, kolečko tří příkazů se do nich vejde nejvýš třikrát a zákaz přichází po čtvrtém. Oprava `Guard.cycle`: totéž volání se stejným výsledkem počtvrté a od druhého opakování nic nového.

## 2. Stejný open model, stejné úlohy (`test/bench-real/repo.mjs`)
Úlohy `feature`, `bugfix`, `repo`, 3 kola, oba programy ve stejnou chvíli, limit 8 minut. Oba jako na čistém počítači (`OPENCODE_DISABLE_CLAUDE_CODE=1`, `OPENCODE_DISABLE_EXTERNAL_SKILLS=1`), závod modelů vypnutý, takže se měří jen harness.

| Model | OpenCode | czek-ai | Stav |
|---|---|---|---|
| DeepSeek V4.1 Flash | 9/9, 443 s | 9/9, **278 s** | dokončeno, czek-ai rychlejší v každé dvojici |
| Nemotron 3.5 Lightning | 1/2 (11/15 a vypršel čas; 132 s) | 2/2 (450 s; 142 s) | jen 2 dvojice |
| MiMo V2.6 Flash | 2/2 (399 s; 89 s) | 1/3 (0/15; 99 s; 20/29) | **neplatné pro czek-ai**, viz níže |

- Tokeny: czek-ai posílá na úlohu víc vstupu (víc kratších kroků), většinu z mezipaměti. Čísla jsou ve `vysledky/behy.json`.
- **První pokus byl nefér a zahodil jsem ho:** čisté OpenCode si načetlo osobní skills a `CLAUDE.md` z `~/.claude` (360k tokenů místo 62k).
- **MiMo:** po výpadku volného modelu přechází czek-guard na jiný model, který v měření neexistoval, takže běh skončil. `repo.mjs` teď pokračuje na tomtéž. Opakování zastavil vyčerpaný denní limit OpenCode Zen (21:52 až 21:56), Nemotron a MiMo je potřeba dodělat: 2 kola, příkaz v `run.sh` níže.
- Na webu je jen DeepSeek, protože jen ta řada je celá.

```bash
export OPENCODE_DISABLE_CLAUDE_CODE=1 OPENCODE_DISABLE_EXTERNAL_SKILLS=1 LIMIT_MIN=8
for k in 1 2; do for f in feature bugfix repo; do for arm in cisty .; do BENCH_FIXTURE=$f node test/bench-real/repo.mjs $arm opencode/nemotron-3.5-lightning-free <složka>/nemotron-3.5-lightning-free & done; wait; done; done
node web/harness.mjs <složka> DeepSeek,Nemotron,MiMo      # → web/harness.json
```

## 3. Tabulka „Proti ostatním“ (stav 1. 1. 2027)
**Skóre** jsou z veřejných dat [Harness Leaderboardu](https://huggingface.co/spaces/harness-hub/harness-leaderboard) 0.1.25 (`cells.csv`, stahuje `web/benchmark.mjs`): DeepSeek V4.1 Flash, úsilí high, Terminal-Bench 2.1 (87 úloh) a DeepSWE 1.1 (108 úloh), každá třikrát. Interval spolehlivosti je asi ±9 bodů, proto jsou na webu celá procenta. T3 Code agenta nemá, spouští cizí. Sloupec harness2 zmizel: je to ladicí nástroj a skoro všude by stálo „podle agenta“; místo něj je Codex.

| Tvrzení | Doklad |
|---|---|
| OpenCode po limitu čeká | `session/retry.ts`: 5 opakování téhož modelu, náhradní model není |
| Codex: smyčky nezastaví, po limitu čeká | v `codex-rs/core/src` žádné hlídání opakování není; `UsageLimitReached` práci ukončí, `begin_model_fallback` je zatím nepoužitý kód („used by the sampling loop in the next PR“) |
| Oppi: smyčky nezastaví, po limitu čeká | `extension/oppi.ts` (416 řádků) nic takového nemá; Pi detektor nemá, opakuje podle `rpc-commands.md` |
| DeepSeek Harness připomene, po limitu čeká | `packages/guard/repeat-tool-reminder`: „The reminder is advisory: it never blocks“; náhradní model jen při zkracování historie |
| Qwen Code: až po 1 000 voláních, další model | `docs/design/2026-11-25-remove-loop-detection.md`, `modelFallbacks` v nastavení |
| Modely bez účtu | OpenCode: „free models that you can use without creating an account“ (opencode.ai/download); ostatní chtějí účet nebo klíč |
| Předplatné | OpenCode `docs/providers` (Claude přes Claude Code, ChatGPT, Copilot), Codex jen ChatGPT, T3 Code `docs/user/providers-*.md`, Pi `docs/subscriptions.md` (Oppi je doplněk do Pi; nejznámější tři z tabulky), DeepSeek Harness jen klíče (`providers.md`), Qwen Code `auth.md` |
| Local model | OpenCode a Codex (`--oss`) najdou běžící Ollamu nebo LM Studio, Pi, DeepSeek Harness a Qwen Code přes adresu serveru v nastavení, T3 Code přes agenta |
| Prohlížeč u chatu | OpenCode Desktop „built-in browser“, aplikace Codexu (learn.chatgpt.com/codex/browser), T3 Code `docs/user/browser.md`; Qwen Code ovládá cizí Chrome přes rozšíření, DeepSeek Harness má jen balík pro připojení |
| Běží na | stránky ke stažení a dokumentace každého programu |
| Závod modelů (každý krok víc modelům, platí první dobrá odpověď) | v dokumentaci ani zdrojácích ostatních nic takového není. Řádek se dřív jmenoval „víc modelů naráz“ a to bylo nepřesné, viz další |
| Jedno zadání víc modelům | T3 Code `docs/user/thread-sidebar.md` („Same prompt, multiple models“, každý ve vlastním worktree), Qwen Code `features/arena.md` (Agent Arena, „experimental“); OpenCode, Codex, Pi a DeepSeek Harness v dokumentaci nic |
| Kontrola po úpravě kódu | OpenCode `tool/edit.ts` připojí diagnostiku LSP, `lsp.mdx`: „LSP is disabled by default“; Qwen Code `features/lsp.md`: diagnostika po nastavení `.lsp.json`; DeepSeek Harness `packages/lsp`: jen navigace v kódu; Codex a Oppi nic |
| Stažení local modelu | czek-ai `src/localAi`; u ostatních v dokumentaci jen připojení k běžícímu serveru |
| Podagenti, režim plánu | Codex learn.chatgpt.com/codex/agent-configuration/subagents a `/plan`; T3 Code `subagents.md`, `permission-modes.md`; Pi README: „skips features like sub-agents and plan mode“; DeepSeek Harness `packages/subagent`, `packages/plan`; Qwen Code `sub-agents.md`, `/plan`; OpenCode `agents.mdx` |
| Opakované úlohy | Codex learn.chatgpt.com/docs/automations (v aplikaci), T3 Code `workflows.md`, DeepSeek Harness `packages/schedule`, Qwen Code `scheduled-tasks.md` („gone when you exit“); OpenCode a Pi v dokumentaci nic |
| Worktree | OpenCode `src/worktree`, Codex a Qwen Code příkaz `/worktree`, resp. `worktree.md`, T3 Code „each thread can work in its own worktree“, DeepSeek Harness `packages/experimental/client-ui-worktree` |
| Kde se ovládá, licence | README a soubor LICENSE každého projektu |
| co máme od koho | `THIRD-PARTY-NOTICES.md` |

## Co tím doložené není
Že je czek-ai nejlepší ze všech. S Codexem, Oppi, DeepSeek Harness a Qwen Code jsme se na stejných úlohách neměřili a na veřejném
Harness Leaderboardu czek-ai není. Přidat se dá jako komunitní harness (složka `community/<id>/manifest.json` s instalací pro Linux).
