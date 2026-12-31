# Převzaté postupy

Části `src/guard/` vycházejí z otevřených projektů. Kód je přepsaný do JavaScriptu pro plugin OpenCode a upravený;
u každé části je napsáno, co je jinak. Autoři těchto projektů za czek-ai neručí a nijak ji nepodporují.

| Soubor | Z čeho vychází | Licence | Co je jinak |
|---|---|---|---|
| `src/guard/edit-fix.mjs` | [ZCode](https://github.com/zai-org/ZCode) (`edit-matchers.ts`), [Gemini CLI](https://github.com/google-gemini/gemini-cli) (`tools/edit.ts`) | Apache-2.0 | řádky, které model nemění, zůstanou podle souboru; při dvou podobných místech se nic neopraví |
| `src/guard/edit-fix.mjs` | [Pi](https://github.com/earendil-works/pi) (`edit-diff.ts`), © 2026 Earendil Inc. | MIT | převod znak za znak, takže pozice sedí |
| `src/guard/shape.mjs`, `src/guard/args.mjs` | [Oppi](https://github.com/huggingface/oppi) | Apache-2.0 | celý výstup se uloží do souboru; názvy argumentů podle skutečných chatů |
| `src/reasoning.js`, pravidlo o faktech v `src/opencode.js` | [Oppi](https://github.com/huggingface/oppi) a [rozbor k němu](https://huggingface.co/blog/harness-hub/introducing-oppi-a-pi-plugin-optimized-for-the-har) | Apache-2.0 | jen myšlenky „neztrácet úvahy modelu“ a „fakta ze zadání před domněnkami“; převod polí pro jednotlivé poskytovatele je vlastní |
| `src/guard/same-output.mjs` | [Qwen Code](https://github.com/QwenLM/qwen-code) (`tools/read-file.ts`) | Apache-2.0 | všechny čtecí nástroje, ne jen soubory; podruhé vyžádaný text přijde celý |
| `src/guard/readmany.mjs` | [agy-fast](https://github.com/INK-Q/agy-fast), © 2026 agy-fast contributors; [fx](https://github.com/vercel-labs/fx), © 2025 Vercel, Inc. | MIT; Apache-2.0 | soubory, části souborů i hledání v jednom volání, společný strop výstupu |
| `src/guard/blind-write.mjs` | [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), [deer-flow](https://github.com/bytedance/deer-flow) | MIT | jen myšlenka „nejdřív číst, pak zapisovat“: zastaví jednou, podruhé pustí a původní soubor uloží |
| `src/guard/edit-hint.mjs`, `then` v `src/guard/browser.mjs` | [OpenCode](https://github.com/anomalyco/opencode), [browse](https://github.com/anomalyco/browse), © 2025 opencode | MIT | jen myšlenka: „změna už v souboru je“, víc akcí jedním voláním |
| `src/ocModels.js` | [T3 Code](https://github.com/pingdotgg/t3code) (`ModelPickerContent.tsx`, `ModelPickerSidebar.tsx`), © 2026 T3 Tools Inc. | MIT | rozvržení výběru modelu (ikony služeb, seznam, effort); kód je vlastní. Znaky Claude, OpenAI a Google patří svým majitelům a jen označují službu; ikony služeb jsou z OpenCode (MIT). |
| `src/agents/setup.js` | [T3 Code](https://github.com/pingdotgg/t3code) (`ClaudeAuth.ts`, `vendorCliInstall.ts`), © 2026 T3 Tools Inc. | MIT | postup přihlášení a příkazy instalátorů; kód je vlastní |
| `src/workbench/projects.js`, `history.js` | [T3 Code](https://github.com/pingdotgg/t3code), © 2026 T3 Tools Inc. | MIT | kompatibilita s formátem `t3.json` a čtení historie ze staršího Studia. czek-ai má vlastní rozhraní i běhové prostředí. T3 Tools, Inc. aplikaci neprovozuje ani nepodporuje. |

Web (`web/`): písma Special Gothic Expanded One a Atkinson Hyperlegible Next (SIL Open Font License 1.1, texty ve `web/fonts/`), ikony služeb z [OpenCode](https://github.com/anomalyco/opencode) (MIT) a [Simple Icons](https://simpleicons.org) (CC0), ikony [OmniRoute](https://github.com/diegosouzapw/OmniRoute) (MIT) a [FigCraft](https://github.com/storytold/figcraft) (Apache-2.0), fotka v ukázkovém webu z Wikimedia Commons (CC0). Názvy a znaky patří svým vlastníkům a jen označují službu.

Apache License 2.0: <https://www.apache.org/licenses/LICENSE-2.0>

## MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
