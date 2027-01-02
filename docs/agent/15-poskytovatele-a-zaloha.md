# 15. Poskytovatelé, klíče a záložní cesta bez OmniRoute

Kapitola popisuje, které zdroje modelů appka zná (`src/providers.js`, 52 položek plus vlastní endpoint), jak se k nim načítají seznamy modelů a klíče, a co dělá záložní proxy `src/proxy.js` ve chvíli, kdy OmniRoute neběží nebo ještě nenaběhl. Proxy přijímá OpenAI-kompatibilní `POST /v1/chat/completions`, vybírá kandidáty z registru, posílá dotaz přes `src/llm.js` (`streamChat`), a při chybě modelu ho chladí a jde na další. Zvláštní větve jsou AI Horde (`src/horde.js`, bez `/chat/completions`), modely bez nativních nástrojů (textový protokol `<tool_call>`) a limity výstupu, které se učí z hlášek poskytovatelů. Zbytek souborů z výčtu (lokální Strata, Qwen, FreeLLMAPI, Puter, trezor klíčů, průvodce, REA, Web AI) běží mimo tuto cestu nebo jen vedle ní; přesné rozdělení je v oddílu 7.

Vstup: požadavek OpenCode (nebo klienta z `/v1/chat/completions`) s polem `model`, `messages`, `tools`, `max_tokens`; nastavení `settings` (klíče, `proxyPort`, `fallback`, `reasoningEffort`); stav OmniRoute (`omni.ready`, `omni.url`, `comboFor`).

Výstup: streamovaná nebo jednorázová odpověď ve tvaru OpenAI `chat.completion` / `chat.completion.chunk` s hlavičkou `X-Zdarma-Model`; při neúspěchu HTTP 400 s typem `zdarma_no_model_available`; v paměti a na disku stav pauz, limitů a záznamy pro monitor.

Sousední kapitoly (existující): `02-konfigurace.md` (zápis konfigurace OpenCode), `11-omniroute-plugin.md` (plugin a combo), `12-zavod-modelu.md` (závodní proxy `src/race.js`, která stojí nad touto proxy).

Registr modelů (`ModelRegistry`, `cooldownFor`, `providerWide`, `toTextMode`, `lenientJson`) je v `src/agent.js` a je popsán v oddílech 3.1, 4.8 a 4.11. Tierlisty (`src/tiers.js`) a skóre oborů patří do `13-tierlisty-a-sync.md`, `lessons.js` do `07-guard-vstup.md`, závodní proxy do `12-zavod-modelu.md`, nástroj `web_ai` do `07-guard-vstup.md`.

---

## 1. Kde část leží v cestě požadavku

Appka má tři stavy směrování. Který nastane, rozhodne `syncOpencodeConfig` v `src/main.js` při zápisu konfigurace OpenCode.

| Stav | Kdy | Kam jde OpenCode | Kotva |
|---|---|---|---|
| A. OmniRoute připraven | `omni.ready` a existuje `apiKey` | plugin OmniRoute → závodní proxy `raceUrl` → OmniRoute | `src/main.js:1745` «omniUrl: process.env.ZDARMA_TEST_PLUGIN_URL» |
| B. Zahřívání přes klíč | `!omni.ready` a `omniWarming` a `settings.router !== 'zdarma'` | jako A, závod ale ohřívá přes záložní proxy | `src/main.js:1734` «const warmKey = !omni?.ready && omniWarming» |
| C. Bez OmniRoute | ostatní (klíč nebo OmniRoute chybí) | provider `zdarma` → `http://127.0.0.1:<port>/v1` → `src/proxy.js` | `src/main.js:1768` «const r = opencode.writeConfig(proxy.port || settings.proxyP» |

Ve stavu C je `src/proxy.js` jediný uzel mezi OpenCode a poskytovateli. Stav B nastane jen s uloženým klíčem OmniRoute ze souboru `<data>/omniroute/zdarma-opencode.key` (`src/main.js:725` «'zdarma-opencode.key'»). Rychlý start se zapne, když `settings.fastStart !== false`, existuje klíč, `findOmni()`, mezipaměť katalogu pluginu a adresa závodu se rovná `settings.warmUrl`, a proxy běží nebo je port obsazený (`src/main.js:751` «if (settings.fastStart !== false && key && findOmni()», `src/main.js:753` «if (st.running || proxy.portBusy) {»).

Ve stavu A dostává `proxy.js` požadavek jen od klienta, který má jeho adresu z dřívějška. Vlastní dotazy appky (mimo agenta) jdou na `raceUrl`, když je `omni.ready && raceUrl`, jinak na záložní proxy, kterou si v případě potřeby samy spustí (`src/main.js:2929` «else if (omni?.ready && raceUrl) {», `src/main.js:2935` «if (!proxy.server) await startProxy({ fallbackPort: true });»). Předaný objekt `omni` se čte živě (`src/main.js:1128` «omni: () => (omni?.ready ? omni : null),»).

Závodní proxy (`createRaceProxy`, port `RACE_PORT`) je nad touto cestou. Její `warm` vrací adresu `proxy.js`, pokud běží zahřívání OmniRoute (`src/main.js:670` «warm: () => (omniWarming && proxy.port ?»). Tím se záložní proxy stává cílem závodu během startu.

Start proxy (`startProxy`, `src/main.js:1004–1059`):

1. `settings.proxy === false` → proxy se nespustí (`src/main.js:1123` «if (settings.proxy === false) return proxyStatus();»).
2. Port = `Number(settings.proxyPort) || DEFAULTS.proxyPort`; výchozí `4545` (`src/main.js:281` «proxyPort: 4545,»; `src/main.js:1124` «const port = Number(settings.proxyPort) || DEFAULTS.proxyPor»).
3. `createProxy(...)`, pak `listen(server, port)`; naslouchá jen na `127.0.0.1` (`src/proxy.js:890` «server.listen(port, '127.0.0.1');»).
0. `startProxy` nejdřív zastaví běžící proxy a vynuluje `proxy.error`, `portBusy`, `note` (`src/main.js:1119` «await stopProxy();»).
4. Při `EADDRINUSE` a `fallbackPort`: zdraví `GET /health` na obsazeném portu; pokud je to `zdarma-proxy` se stejnou verzí, proxy se „půjčí“ (nespustí se nová); jinak se naslouchá na portu `0` (`src/main.js:1160` «const same = h?.name === 'zdarma-proxy' && h.version === VER», `src/main.js:1163` «proxy.port = await listen(server, 0);»).

Pokud proxy nenaběhla a OmniRoute není připraven, start appky hlásí chybu (`src/main.js:2282` «if (!st.running && !proxy.portBusy) throw new Error(`Proxy s»).

---

## 2. Poskytovatelé (`src/providers.js`)

### 2.1 Společné části

- `getJson(url, headers, timeoutMs)`: výchozí strop 12 000 ms (`src/providers.js:21` «async function getJson(url, headers = {}, timeoutMs = 12000)»). Vypršení vyhodí `Vypršel čas (server neodpovídá)` (`src/providers.js:36` «Vypršel čas (server neodpovídá)»). Při HTTP chybě je zpráva prvních 300 znaků těla, přebitá `error.message`, `message` nebo `detail` z JSON; text chyby je `HTTP <status>: <zpráva>` a chyba má `status` (`src/providers.js:30` «const e = new Error(`HTTP ${r.status}»).
- `bearer(key)`: `{ Authorization: 'Bearer <klíč>' }`, bez klíče `{}` (`src/providers.js:41` «const bearer = (key) =>»).
- `keyedList(p, key, filter, fallback = [])` (`src/providers.js:44` «async function keyedList(p, key, filter, fallback = [])»): s klíčem `GET {baseUrl}/models`; z `data` zůstanou položky s `id`, které projdou `!NOT_CHAT` a `filter`, a mapují se na `{id, name: name||display_name, context: context_length||context_window||null, tools: true|null podle supported_parameters}`. Neprázdný výsledek se vrátí. Prázdný výsledek, libovolná chyba (`src/providers.js:51` «} catch {}») i chybějící klíč vedou na statický seznam `{id, context: null, tools: null}` (`src/providers.js:53` «return fallback.map((id)»).
- `listOpenAIModels(p, key, filter)`: chybu nezachytává; přijímá pole, `data` nebo `models`; vrací `{id: id||name, context: context_length||context_window||max_context_length||null, tools: tools??null, raw}` po odfiltrování `NOT_CHAT` a `filter` (`src/providers.js:61` «async function listOpenAIModels(p, key, filter»).
- `zeroPrice(...xs)`: aspoň jedna hodnota a každá je ne-null a `Number(x) === 0` (`src/providers.js:55` «const zeroPrice = (...xs)»). `explicitZeroPrice(x)`: číslo `0` nebo řetězec podle `/^[+-]?(?:0+(?:\.0*)?|\.0+)(?:e[+-]?\d+)?$/i` po `trim` (`src/providers.js:57` «const explicitZeroPrice = (x) => x === 0»).
- `isUncensored(m)` testuje `UNCENSORED` na řetězec `id name desc` (`src/providers.js:9` «const isUncensored = (m) => UNCENSORED.test»).
- Anglické popisy a názvy jsou v objektu `EN`; cyklus na konci souboru z nich nastaví `noteEn` a u některých `nameEn` (`src/providers.js:1105` «const EN = {», `src/providers.js:1168` «if (EN[p.id]) { p.noteEn»). Poskytovatel `munito` má `noteEn` i přímo v definici.

Regulární výrazy doslova (`src/providers.js:8` «const UNCENSORED = /uncensor|abliterat|», `src/providers.js:11` «const NOT_CHAT = /orpheus|playai|», `src/providers.js:70` «const CHAT_FAMILIES = /instruct|chat|», `src/providers.js:71` «const NOT_LLM = /vl\b|vision|embed|»):

```
UNCENSORED    = /uncensor|abliterat|heretic|unfilter|unrestrict|unaligned|dolphin|venice|nsfw|lexi\b|hermes|stheno|rocinante|behemoth|cydonia|magnum|euryale|lunaris|mythomax|remm-|weaver|meromero|hauhau|thedrummer|pygmalion|airoboros|wizard-?vicuna|tiger-gemma|big-tiger|nous-capybara|wicked|eclipse|bluestar/i
NOT_CHAT      = /orpheus|playai|-image|image-|nano-banana|-live|live-|robotics|computer-use|translate|customtools|embed|rerank|whisper|tts|speech|transcri|guard|safety|moderation|reward|imagen|veo|lyria|image-gen|dall-e|audio|aqa|clip|ocr|parse|retriever|nv-embed|bge|e5-|\/toolcall(:free)?$/i
CHAT_FAMILIES = /instruct|chat|coder|deepseek|qwen|kimi|glm|llama-?[34]|gpt-oss|mistral|minimax|nemotron|gemma|hermes/i
NOT_LLM       = /vl\b|vision|embed|rerank|whisper|tts|image|flux|sdxl|guard|moderation|audio|ocr/i
```

### 2.2 Tabulka poskytovatelů

Sloupec „Seznam“: `živě` = `GET /models` (s klíčem, nebo bez klíče, jak je uvedeno), `keyed` = `keyedList` s pádem na statický seznam, `statický` = jen pevný seznam v kódu. „Klíč“ je hodnota `needsKey`. Kotva ukazuje na řádek `baseUrl`.

| id | název | adresa (baseUrl) | klíč | seznam a zvláštnost | kotva |
|---|---|---|---|---|---|
| opencode | OpenCode Zen | https://opencode.ai/inference/v1 | true (seznam i bez klíče) | živě, cena 0 a `chat-completions` | `src/providers.js:77` «https://opencode.ai/inference/v1» |
| openrouter | OpenRouter | https://openrouter.ai/api/v1 | true (seznam bez klíče) | živě, `:free` / nulová cena, výstup jen text | `src/providers.js:95` «https://openrouter.ai/api/v1» |
| pollinations | Pollinations | https://text.pollinations.ai/openai | false | živě (`/models` na jiné adrese), tier `anonymous`, s klíčem i `seed` | `src/providers.js:114` «https://text.pollinations.ai/openai» |
| groq | Groq | https://api.groq.com/openai/v1 | true | živě, `active !== false` | `src/providers.js:131` «https://api.groq.com/openai/v1» |
| gemini | Google Gemini | https://generativelanguage.googleapis.com/v1beta/openai | true | živě, jen `gemini|gemma`, `models/` pryč, tools false u gemma, druhá jména téhož modelu ven (`RENAMED`: `gemini-4-helium`, `gemini-3.5-flash`; zvolené v tierech a oblíbených převede `renameChosen` při načtení nastavení) | `src/providers.js:141` «https://generativelanguage.googleapis.com/v1beta/openai» |
| cerebras | Cerebras | https://api.cerebras.ai/v1 | true | živě | `src/providers.js:155` «https://api.cerebras.ai/v1» |
| mistral | Mistral | https://api.mistral.ai/v1 | true | živě, dedupe podle jména, tools z `function_calling` | `src/providers.js:165` «https://api.mistral.ai/v1» |
| nvidia | NVIDIA NIM | https://integrate.api.nvidia.com/v1 | true | živě, regex rodin + `extraModels` (kimi-k3.1-pro) | `src/providers.js:185` «https://integrate.api.nvidia.com/v1» |
| huggingface | Hugging Face | https://router.huggingface.co/v1 | true | živě, tools z `providers[].supports_tools` | `src/providers.js:207` «https://router.huggingface.co/v1» |
| sambanova | SambaNova | https://api.sambanova.ai/v1 | true | živě, tools vždy true | `src/providers.js:220` «https://api.sambanova.ai/v1» |
| modelscope | ModelScope | https://api-inference.modelscope.cn/v1 | true | keyed (5 id) | `src/providers.js:231` «https://api-inference.modelscope.cn/v1» |
| cheapllm | cheapllm.shop | https://cheapllm.shop/v1 | true | keyed (1 id) | `src/providers.js:367` «https://cheapllm.shop/v1» |
| longcat | LongCat | https://api.longcat.chat/openai/v1 | true | keyed (1 id) | `src/providers.js:379` «https://api.longcat.chat/openai/v1» |
| anyapi | AnyAPI | https://api.anyapi.ai/v1 | true | keyed (`:free` nebo CHAT_FAMILIES, 4 id) | `src/providers.js:391` «https://api.anyapi.ai/v1» |
| powertokens | PowerTokens | https://api.powertokens.ai/v1 | true | keyed (jen glm-4.7-flash) | `src/providers.js:408` «https://api.powertokens.ai/v1» |
| navy | NavyAI | https://api.navy/v1 | true | keyed, hlavička `User-Agent: czek-ai/1.0` | `src/providers.js:420` «https://api.navy/v1» |
| sealion | SEA-LION | https://api.sea-lion.ai/v1 | true | keyed | `src/providers.js:432` «https://api.sea-lion.ai/v1» |
| radeon | AMD Radeon Cloud | https://developer.amd.com.cn/radeon/api/v1 | true | keyed | `src/providers.js:444` «https://developer.amd.com.cn/radeon/api/v1» |
| tokenreply | TokenReply | https://api.tokenreply.com/v1 | true | keyed (`:free` nebo CHAT_FAMILIES) | `src/providers.js:456` «https://api.tokenreply.com/v1» |
| dashscope | Alibaba DashScope Intl | https://dashscope-intl.aliyuncs.com/compatible-mode/v1 | true | keyed (4 id), tools výchozí true | `src/providers.js:468` «https://dashscope-intl.aliyuncs.com/compatible-mode/v1» |
| siliconflow | SiliconFlow | https://api.siliconflow.com/v1 | true | keyed (5 id) | `src/providers.js:485` «https://api.siliconflow.com/v1» |
| ovh | OVHcloud AI Endpoints | https://oai.endpoints.kepler.ai.cloud.ovh.net/v1 | false | živě bez klíče; tools jen u gpt-oss/qwen3/llama-3_3/mistral-small | `src/providers.js:504` «https://oai.endpoints.kepler.ai.cloud.ovh.net/v1» |
| llm7 | LLM7.io | https://api.llm7.io/v1 | false | živě bez klíče, `tier !== pro` | `src/providers.js:517` «https://api.llm7.io/v1» |
| kilo | Kilo Gateway | https://api.kilo.ai/api/gateway | false | živě bez klíče, `:free` nebo nulová cena, bez klíče pryč `crouton-alpha` | `src/providers.js:532` «https://api.kilo.ai/api/gateway» |
| zai | Z.ai (GLM) | https://api.z.ai/api/paas/v4 | true | statický (3 modely, bez `/models`) | `src/providers.js:548` «https://api.z.ai/api/paas/v4» |
| cloudflare | Cloudflare Workers AI | https://api.cloudflare.com/client/v4/accounts | true, formát `Account ID:API token` | vyhledávání modelů, PAID vyloučeno, záloha 10 id | `src/providers.js:565` «https://api.cloudflare.com/client/v4/accounts» |
| cohere | Cohere | https://api.cohere.ai/compatibility/v1 | true | živě `api.cohere.com/v1/models`, záloha 4 id | `src/providers.js:606` «https://api.cohere.ai/compatibility/v1» |
| unorouter | UnoRouter | https://api.unorouter.com/v1 | true | živě, `:free` | `src/providers.js:623` «https://api.unorouter.com/v1» |
| requesty | Requesty | https://router.requesty.ai/v1 | true | živě, nulová cena `input_price`/`output_price` | `src/providers.js:640` «https://router.requesty.ai/v1» |
| orcarouter | OrcaRouter | https://api.orcarouter.ai/v1 | true | živě, `-free` / `/free` | `src/providers.js:655` «https://api.orcarouter.ai/v1» |
| routeway | RouteWay | https://api.routeway.ai/v1 | true | živě, `:free` a `available !== false` | `src/providers.js:670` «https://api.routeway.ai/v1» |
| bazaarlink | BazaarLink | https://api.bazaarlink.ai/v1 | true | živě, `:free` a nulová cena | `src/providers.js:685` «https://api.bazaarlink.ai/v1» |
| airforce | Api.Airforce | https://api.airforce/v1 | true | živě, `tier === free`, `status !== major_outage` | `src/providers.js:701` «https://api.airforce/v1» |
| xkiro | xKiro | https://api.xkiro.com/v1 | true | živě, `access_tier === free` | `src/providers.js:716` «https://api.xkiro.com/v1» |
| munito | Munito AI | https://api.munito.ai/inference/v1 | true | keyed (3 id), regex rodin | `src/providers.js:732` «https://api.munito.ai/inference/v1» |
| tokenharbor | TokenHarbor | https://tokenharbor.ai/v1 | true | keyed (`:free`, 2 id) | `src/providers.js:743` «https://tokenharbor.ai/v1» |
| nara | NaraRouter | https://router.bynara.id/v1 | true | keyed (vše, 8 id) | `src/providers.js:753` «https://router.bynara.id/v1» |
| agnes | Agnes AI | https://apihub.agnes-ai.com/v1 | true | keyed (vše, 3 id) | `src/providers.js:765` «https://apihub.agnes-ai.com/v1» |
| arcee | Arcee AI | https://api.arcee.ai/api/v1 | true | keyed (`trinity`) | `src/providers.js:775` «https://api.arcee.ai/api/v1» |
| vercel | Vercel AI Gateway | https://ai-gateway.vercel.sh/v1 | true | živě, nulová cena `input`/`output` | `src/providers.js:785` «https://ai-gateway.vercel.sh/v1» |
| together | Together AI | https://api.together.xyz/v1 | true | živě, `type` chat + CHAT_FAMILIES | `src/providers.js:802` «https://api.together.xyz/v1» |
| fireworks | Fireworks AI | https://api.fireworks.ai/inference/v1 | true | živě, CHAT_FAMILIES | `src/providers.js:814` «https://api.fireworks.ai/inference/v1» |
| deepinfra | DeepInfra | https://api.deepinfra.com/v1/openai | true | živě, CHAT_FAMILIES | `src/providers.js:826` «https://api.deepinfra.com/v1/openai» |
| novita | Novita AI | https://api.novita.ai/openai | true | živě, CHAT_FAMILIES | `src/providers.js:838` «https://api.novita.ai/openai» |
| hyperbolic | Hyperbolic | https://api.hyperbolic.xyz/v1 | true | živě, CHAT_FAMILIES | `src/providers.js:850` «https://api.hyperbolic.xyz/v1» |
| aimlapi | AI/ML API | https://api.aimlapi.com/v1 | true | živě, `type` chat/completion + CHAT_FAMILIES | `src/providers.js:862` «https://api.aimlapi.com/v1» |
| deepseek | DeepSeek (vlastní účet) | https://api.deepseek.com | true | živě, tools true; placený, bez free tieru | `src/providers.js:874` «https://api.deepseek.com» |
| horde | AI Horde | https://aihorde.net/api/v2 | false | `horde.listModels()`; `kind: 'horde'` | `src/providers.js:886` «https://aihorde.net/api/v2» |
| ollama | Ollama (lokálně) | http://localhost:11434/v1 | false, `local: true` | živě lokálně | `src/providers.js:897` «http://localhost:11434/v1» |
| lmstudio | LM Studio (lokálně) | http://localhost:1234/v1 | false, `local: true` | živě lokálně | `src/providers.js:908` «http://localhost:1234/v1» |
| freellmapi | FreeLLMAPI | http://127.0.0.1:31415/v1 | true, `local: true` | živě jen s klíčem, `execution_status=ready`, bez klíče `[]` | `src/providers.js:919` «http://127.0.0.1:31415/v1» |
| omniroute | OmniRoute (lokálně) | http://localhost:20128/v1 | false, `local: true` | živě lokálně | `src/providers.js:942` «http://localhost:20128/v1» |

Poznámky k tabulce:

- Ve výčtu chybí `github`: GitHub Models byl odebrán 5. 12. 2026 (`src/providers.js:178` «GitHub Models odebrán 5. 12. 2026»).
- `chatProviders.js` (Puter, Free-LLM Router) a `localStrata.js` (`czek-local`) nejsou v `PROVIDERS`; oddíly 3.4, 6.3 a 7.
- Vlastní endpoint `makeCustomProvider(c)`: `name` je `c.name || c.id`, `baseUrl` bez koncových `/`, `needsKey: false`, `custom: true`, `protocol: c.protocol || null`; neprázdné `c.models` se dělí `/[\s,]+/`, jinak živý seznam (`src/providers.js:952` «function makeCustomProvider(c) {», `src/providers.js:964` «c.models.split(/[\s,]+/)»).
- `chatUrl` mají jen `pollinations` (shodná s `baseUrl`, takže se k ní nepřidává `/chat/completions`) a `cloudflare` má `chatUrlFor` (`src/providers.js:115` «chatUrl: 'https://text.pollinations.ai/openai',»).

#### Zvláštní hlavičky

| poskytovatel | hlavičky navíc | kotva |
|---|---|---|
| openrouter | `HTTP-Referer: http://localhost/zdarma`, `X-Title: Zdarma` | `src/providers.js:99` «'HTTP-Referer': 'http://localhost/zdarma'» |
| navy | `User-Agent: czek-ai/1.0` | `src/providers.js:424` «'User-Agent': 'czek-ai/1.0'» |
| routeway | `User-Agent: Mozilla/5.0 czek-ai/1.0` | `src/providers.js:674` «'User-Agent': 'Mozilla/5.0 czek-ai/1.0'» |
| cloudflare | `Authorization` jen s částí klíče za první dvojtečkou | `src/providers.js:576` «headers(key) { return bearer(this.splitKey(key).token); }» |
| horde | `headers()` vrací `{}`; skutečné hlavičky skládá `src/horde.js` | `src/providers.js:891` «headers: () => ({}),» |

#### Filtry seznamů doslova

- `opencode`: `GET /models` bez hlaviček; položka projde, když `cost.text.input.price` i `cost.text.output.price` jsou `0` a existuje `api['chat-completions']`; `context = limit.context`, `tools = capabilities.tools.supported` (`src/providers.js:86` «const c = m.cost?.text;»).
- `openrouter`: nulová cena podle `explicitZeroPrice` u `pricing.prompt` i `pricing.completion`; `architecture.output_modalities` (výchozí `['text']`) obsahuje `text` a neobsahuje `audio` ani `image`; `!NOT_CHAT`; `desc = 'uncensored'`, když popis odpovídá `/uncensor|unrestrict|unfilter/i`.
- `pollinations`: `GET https://text.pollinations.ai/models`; bez audio výstupu; `id = name`, `name = description`.
- `groq`: `raw.active !== false`. `gemini`: `/gemini|gemma/i`. `mistral`: `capabilities.completion_chat !== false`, bez `capabilities` je `tools: true`.
- `nvidia`: rodiny `/instruct|chat|coder|deepseek|qwen|kimi|glm|nemotron|gpt-oss|llama-3|llama-4|mistral|minimax|laguna|step-|inkling/i` a zároveň ne `/vl|vision|nvclip|cosmos|parakeet|fuyu|neva|kosmos/i`; `moonshotai/kimi-k3.1-pro` (1 048 576) se přidá na začátek, když v seznamu není; všem `tools: true` (`src/providers.js:200` «return listOpenAIModels(this, key, (m) => /instruct»).
- `huggingface`: `context` = první neprázdný `providers[].context_length`, `tools` = `true`, když některý `supports_tools`, jinak `null`.
- `anyapi`, `tokenreply`: `/:free$/i` nebo (`CHAT_FAMILIES` a ne `NOT_LLM`). `modelscope`, `navy`, `siliconflow`: `CHAT_FAMILIES` a ne `NOT_LLM`. `powertokens`: `/glm-4\.7-flash/i`. `dashscope`: `/qwen|deepseek|glm|kimi/i` a ne `NOT_LLM`. `cheapllm`, `longcat`, `sealion`, `radeon`: jen `!NOT_CHAT`. `tokenharbor`: `/:free$/`. `nara`, `agnes`: vše. `arcee`: `/trinity/i`.
- `munito`: `/deepseek|glm-?[5-9]|qwen-?(3\.[6-9]|[4-9])|inkling|kimi|minimax/i` a ne `/ablit|uncensor|ocr/i`.
- `ovh`: ne `/stable-diffusion|whisper|guard|bge|e5|embed|\bvl\b|-vl-|vision/i`; `tools` je `true` pro `/gpt-oss|qwen3|llama-3_3|mistral-small/i`, jinak `null`.
- `llm7`: `tier` malými není `pro`, `model_type` (výchozí `chat`) je `chat`, `!NOT_CHAT`; `context_window` může být objekt s `tokens`.
- `kilo`: id podle `/:free$|-free$|\/free$/` nebo nulová cena; výstup obsahuje `text`; `!NOT_CHAT`; bez klíče ne `/crouton-alpha/i`.
- `cohere`: `GET https://api.cohere.com/v1/models?endpoint=chat&page_size=100`; `tools` z `features` (`tools` nebo `tool_use`).
- `unorouter`: `/:free$/` a `supported_endpoint_types` (výchozí `['openai']`) obsahuje `openai`.
- `requesty`: `zeroPrice(input_price, output_price)` a `api` (výchozí `chat`) je `chat`. `orcarouter`: `/-free$|\/free$/` a ne `/orcaverify/`. `routeway`: `/:free$/` a `available !== false`. `bazaarlink`: `/:free$/` a `zeroPrice(pricing.prompt, pricing.completion)`. `airforce`: `tier === 'free'`, `supports_chat`, `status !== 'major_outage'`. `xkiro`: `access_tier === 'free'` a `modality` chybí nebo její JSON odpovídá `/chat|text/`. `vercel`: `type` (výchozí `language`) je `language` a `zeroPrice(pricing.input, pricing.output)`; `tools` z tagu `tool-use`.
- `together`: `type` (výchozí `chat`) je `chat`, `CHAT_FAMILIES`, ne `NOT_LLM`. `fireworks`, `deepinfra`, `novita`, `hyperbolic`: `CHAT_FAMILIES`, ne `NOT_LLM`. `aimlapi`: navíc `type` odpovídá `/chat|completion/i`. `sambanova`, `deepseek`: bez filtru, `tools: true`. `ollama`, `lmstudio`, `omniroute`: bez filtru, `tools: null`.
- `freellmapi`: `GET /models?execution_status=ready`, strop 3 500 ms; položka má neprázdné textové `id`, `execution_status === 'ready'`, `available !== false`, `!NOT_CHAT` (`src/providers.js:927` «/models?execution_status=ready»). Bez klíče `[]`; bez pole `data` chyba `FreeLLMAPI /v1/models: chybí seznam modelů`.
- `cloudflare`: klíč se dělí na první dvojtečce; bez účtu nebo tokenu chyba `Klíč zadej jako „Account ID:API token“`; `GET {baseUrl}/{account}/ai/models/search?task=Text%20Generation&per_page=200`; vyřazené `/kimi|deepseek-v4|glm-5/i`; chyba 401/403 se propaguje, jiná chyba nebo prázdný seznam vede na zálohu (`src/providers.js:578` «const PAID = /kimi|deepseek-v4|glm-5/i;»).

#### Statické seznamy

| poskytovatel | id (v pořadí z kódu) |
|---|---|
| modelscope | `deepseek-ai/DeepSeek-V3.2`, `deepseek-ai/DeepSeek-R1`, `Qwen/Qwen3-Coder-480B-A35B-Instruct`, `Qwen/Qwen3-235B-A22B`, `ZhipuAI/GLM-4.7-Flash` |
| cheapllm | `deepseek-v4.1-flash-1017` |
| longcat | `LongCat-Flash-Chat` |
| anyapi | `meta-llama/llama-3.3-70b-instruct:free`, `qwen/qwen3-coder:free`, `nvidia/nemotron-3-ultra-550b-a55b:free`, `google/gemma-4-26b-a4b-it:free` |
| powertokens | `glm-4.7-flash` |
| dashscope | `qwen3.8-flash`, `qwen3.7-plus`, `qwen3.8-max`, `qwen4-max` |
| siliconflow | `deepseek-ai/DeepSeek-V3`, `deepseek-ai/DeepSeek-R1`, `Qwen/Qwen3-8B`, `Qwen/Qwen3-14B`, `Qwen/Qwen3-32B` |
| munito | `deepseek-ai/deepseek-v4.1-flash-1214`, `deepseek-ai/deepseek-v4.1-flash-1017`, `zai-org/glm-5.3-flash` |
| tokenharbor | `deepseek-v4.1-flash:free`, `mimo-v2.6-flash:free` |
| nara | `minimax-m3-free`, `mistral-large`, `mistral-medium-3-5`, `qwen3.8-27b`, `stepfun-3.7-flash`, `laguna-s-2.1`, `agnes-2.5-flash`, `agnes-2.0-flash` |
| agnes | `agnes-3.0-flash`, `agnes-2.5-flash`, `agnes-2.0-flash` |
| navy, sealion, radeon, tokenreply, arcee | prázdný statický seznam |
| zai (vždy) | `glm-4.7-flash` (200 000), `glm-4.5-flash` (128 000), `glm-4.6v-flash` (128 000); `tools: null` |
| cohere (záloha) | `command-a-03-2025`, `command-r-plus-08-2024`, `command-r-08-2024`, `command-r7b-12-2024`; 128 000, `tools: true` |

Záloha `cloudflare` (id, context, tools): `@cf/openai/gpt-oss-120b` 128000 true; `@cf/openai/gpt-oss-20b` 128000 true; `@cf/meta/llama-4-scout-17b-16e-instruct` 131000 null; `@cf/meta/llama-3.3-70b-instruct-fp8-fast` 24000 null; `@cf/qwen/qwen3-30b-a3b-fp8` 32000 true; `@cf/qwen/qwen3.8-27b`, `@cf/zai-org/glm-4.7-flash`, `@cf/google/gemma-4-26b-a4b-it`, `@cf/mistralai/mistral-small-3.1-24b-instruct`, `@cf/nvidia/nemotron-3-120b-a12b` všechny null null.

#### Limity, jak je uvádějí popisky v kódu

Jde o texty `note` zobrazené uživateli. Kód je nevynucuje.

| poskytovatel | limit podle popisku |
|---|---|
| openrouter | asi 50 požadavků/den, po dobití 10 $ 1000/den |
| groq | asi 8 000 tokenů/min (krok agenta se nevejde) |
| cerebras | bez trvalého použití zdarma, 5 $ na 30 dní na zkoušku |
| mistral | účet zdarma nemá API (402); starší klíče můžou fungovat |
| nvidia | asi 40/min |
| huggingface | účet zdarma bez kreditu (402) |
| sambanova | 20 požadavků a 200 000 tokenů za den |
| modelscope | asi 125 volání/den; vyžaduje čínský účet |
| anyapi / navy | 100k / 150k tokenů za den; navy 20/min |
| sealion | 10/min |
| ovh | bez klíče 1 dotaz na model a IP za rok |
| llm7 | s tokenem asi 60/min, 100 tis. tokenů/den |
| kilo | asi 200/hod na IP |
| zai | 1 souběžný požadavek |
| cloudflare | 10 000 neuronů/den |
| cohere | 1000/měsíc, 20/min, nekomerčně |
| unorouter | asi 1/min na model |
| requesty | 200/den |
| orcarouter | Hy3 10/min a 50/den, Hy4 Preview 50/min a 250/den |
| routeway | asi 5/min, 200/den, kontext 42–131k |
| bazaarlink | 10/min, 60 „jednotek“/den, 2 souběžné |
| airforce | 1/min, 1000/den |
| xkiro | 5M tokenů/den |
| tokenharbor | týdenní klouzavý limit, 60/min |
| nara | 7M tokenů/den, 15/min |
| together / fireworks / novita | jednorázový kredit 5 $ / 1 $ / 0,50 $ |

### 2.3 Výběr modelů a hodnocení (`scoreModel`)

`scoreModel(m)` pracuje s `id = "<id> <name>"` malými písmeny a sčítá (`src/providers.js:1082` «function scoreModel(m) {»):

| podmínka | body |
|---|---|
| `tools === true` / `tools === false` | +20 / −40 |
| `/coder\|code\|devstral\|codestral/` | +6 |
| `/deepseek\|glm-5\|kimi\|qwen3\|big-pickle\|beam\|minimax\|gpt-oss-120b\|nemotron-3-ultra\|ultra\|gemini-3\|gemini-2\.5-pro\|large/` | +8 |
| `/flash\|mini\|nano\|lite\|small\|lightning\|2b\|3b\|4b\|7b\|8b\|9b\|fast/` | −4 |
| shoda `/(\d+)b\b/` s číslem n | +min(8, log2(n + 1)) |
| `context` | +min(4, log2(context / 32000 + 1) × 2) |
| `PROVEN.test(m.id)` | +15 |
| `local` | −10 |
| `eta != null` (AI Horde) | +min(5, workers || 1) − min(25, eta / 10) |

`PROVEN = evidence.matcher(evidence.load(), undefined, evidence.QUALITY)` (`src/providers.js:982` «const PROVEN = evidence.matcher(»). `QUALITY = {minRuns: 3, minFixtures: 2, solo: true}` a měření vyprší po 45 dnech (`src/evidence.js:9` «const QUALITY = { minRuns: 3, minFixtures: 2, solo: true };», `src/evidence.js:5` «const MAX_AGE_DAYS = 45;»).

`chatUrlOf(p, key)`: `p.chatUrlFor(key)`, jinak `p.chatUrl`, jinak `${p.baseUrl}/chat/completions` (`src/providers.js:1099` «function chatUrlOf(p, key) {»).

---

## 3. Načítání modelů a ukládání klíčů

### 3.1 Registr modelů (`ModelRegistry` v `src/agent.js`)

Instance v appce dostává `cacheFile = <data>/provider-models.json` (`src/main.js:1014` «const registry = new ModelRegistry(»).

1. `providers()` = `PROVIDERS` + vlastní z `settings.customProviders` s `id` a `baseUrl`. Klíč = `settings.providers[id].key`, jinak klíč vlastního poskytovatele, jinak proměnná prostředí `<ID velkými>_API_KEY`; `enabled = cfg.enabled !== false` (`src/agent.js:42` «const envKey = process.env[`${p.id.toUpperCase()}_API_KEY`]»).
2. `list(force)`: bez `force` vrací mezipaměť mladší 10 minut a sdílí rozběhnuté stahování `this.listing` (`src/agent.js:71` «Date.now() - this.cacheAt < 10 * 60 * 1000»). `invalidate()` mezipaměť zahodí.
3. `listModels(key)` se volá souběžně pro každého zapnutého poskytovatele, i bez klíče. Vypnutý dostane stav `off`. `usable = !needsKey || !!key`.
4. Když pro poskytovatele existuje seznam z minula (ne `force`, ne `local`) a `waitMs > 0` (2500 ms, `ZDARMA_LIST_WAIT_MS`), čeká se nejvýš `waitMs`; pak se použije starý seznam (`cached: true`) a čerstvý se po dokončení uloží a mezipaměť zneplatní; chyba na pozadí se ignoruje (`src/agent.js:101` «const got = await Promise.race([fresh.then»). Bez seznamu z minula se na poskytovatele čeká celou dobu.
5. Model v registru: `{key: '<poskytovatel>/<id>', provider, providerName, id, name, tools, context, local, usable, uncAuto, maxLen?, workers?, eta?}`.
6. Stavy chyb: `needsKey && !key` → `nokey`; lokální (bez potřeby klíče nebo `ECONNREFUSED`) → `offline`, `neběží`; jinak `error` se zprávou.
7. Neprázdné seznamy se zapisují do `cacheFile` jako `{v: 1, providers: {id: {at, list}}}` přes `.tmp` a `rename`, bez pole `raw` (`src/agent.js:65` «fs.writeFileSync(tmp, JSON.stringify({ v: 1,»).

Stav registru jen v paměti procesu: `cooldown` (klíč → `{until, reason}`, prošlý záznam se maže při čtení), `textMode` (množina klíčů modelů, nemaže se do restartu), `stickyUnited` (slug → klíč posledního úspěšného modelu) (`src/agent.js:32` «this.cooldown = new Map();», `src/agent.js:34` «this.stickyUnited = new Map();»). `coolingInfo(key)` zkouší klíč i `provider:<část před lomítkem>` (`src/agent.js:137` «coolingInfo(key) {»).

`autoOrder(models, unfiltered)` (`src/agent.js:195` «autoOrder(models, unfiltered = false) {»): použitelné modely s `tools !== false` (u `unfiltered` jen necenzurované podle názvu nebo `settings.uncensoredMarks`); nejdřív `favorites`; zbytek se dělí na ověřené (`PROVEN`, podle pořadí z měření, pak skóre), preferované rodiny `settings.preferFamilies`, ostatní podle skóre a na konec `huggingface` a `groq`; v každé skupině se poskytovatelé prokládají po jednom. Bez oblíbeného z `freellmapi` se první jeho model s `tools === true` přesune na začátek hodnocené části (`src/agent.js:7` «const TAIL_PROVIDERS = new Set(['huggingface', 'groq']);»).

`unitedOrder(slug, models)` vrátí použitelné modely sjednoceného modelu (bez prefixu `united:`), naposledy úspěšný nechlazený dá na první místo (`src/agent.js:155` «unitedOrder(slug, models) {»).

### 3.2 Klíče v nastavení

- Klíče jsou v `settings.providers[id].key` a `settings.customProviders[].key`. Na disku je `enc:` + base64 z Electron `safeStorage`; bez dostupného šifrování se klíč uloží čitelně a jednou se zapíše varování do logu (`src/main.js:336` «if (safeStorage.isEncryptionAvailable()) return 'enc:'»). `loadSettings` doplňuje klíče i ze starší datové složky `Zdarma` (`src/main.js:376` «const s = { ...DEFAULTS, ...(oldRaw || {}), ...raw };»).
- Každý `saveSettings()` naplánuje synchronizaci OmniRoute, zapíše soubor klíčů (`writeKeysFile`) a naplánuje synchronizaci trezoru (`src/main.js:431` «writeKeysFile();», `src/main.js:432` «scheduleVaultSync();»).
- Při startu: `syncKeysFile()`, pak `runVaultSync('start')` (je-li kód), pak `importOpencodeKeys()` (`src/main.js:4787` «syncKeysFile(); // klíče z private/keys.json»).
- `importOpencodeKeys`: z `auth.json` OpenCode (`XDG_DATA_HOME` nebo `~/.local/share`, složka `opencode`) převezme záznamy `type === 'api'` pro `zai`, `groq`, `mistral`, `openrouter`, `cerebras`, `google` (→ `gemini`), `nvidia`, `huggingface`, jen kde appka klíč nemá; `zai-coding-plan` se přeskakuje (`src/main.js:3681` «const OC_PROVIDER_MAP = {»). Poskytovatelé OpenCode, jejichž klíč appka má, se předávají zápisu konfigurace jako `routed`, pokud `settings.ocDirectProviders !== true`.
- Cesta k souboru klíčů: `CZEK_KEYS_FILE` → `settings.keysFile` → s `ZDARMA_USER_DATA` žádná → jednou za běh `findRepoFile()` (`src/main.js:3819` «if (process.env.CZEK_KEYS_FILE) return»). Příkazová řádka `--keys-file=…` nastaví `settings.keysFile`.
- `toExport` bere jen neprázdné klíče; vlastní poskytovatele s `key` nebo `baseUrl`; tvar `{format: 'czek-ai-keys', version: 1, providers: {id: klíč}, customProviders}` (`src/keysync.js:17` «const customProviders = (settings.customProviders || [])»).
- `mergeObject` doplňuje jen chybějící (hodnota se ořízne `trim`); vlastní poskytovatel se shoduje podle `id` nebo `baseUrl` a doplní se celý, nebo jen jeho klíč (`src/keysync.js:56` «if (p.key) continue;»).
- `write` zapisuje jen při změně proti souboru (bez `updatedAt`), přes `.tmp` a `rename`, čitelně s odsazením 2 (`src/keysync.js:29` «function write(file, settings) {»).
- `findRepoFile(roots)` hledá do hloubky 3 v `Desktop`, `OneDrive/Desktop`, `Documents`, `OneDrive/Documents`, domovské složce, `source/repos`, `code`; bere jen složku s `package.json` `name: "czek-ai"`, `.git` a existujícím `private/keys.json`; přeskakuje tečkované, `node_modules`, `AppData`, `dist`, `Windows`, `Program Files*` (`src/keysync.js:89` «if (isRepo(d) && fs.existsSync(»). Soubor se sám nezakládá.
- Kontrola klíčů přes OmniRoute (`runKeyHealth`) běží 2 minuty po startu a pak každých 30 minut; bez připraveného OmniRoute nedělá nic (`src/main.js:3720` «setInterval(() => { if (idleChecks().keys()) runKeyHealth(true); }, 30 * 60e3);»).

### 3.3 Trezor klíčů (`src/keyVault.js`)

- Kód: 13 náhodných bajtů, z nich 20 znaků abecedy `0123456789ABCDEFGHJKMNPQRSTVWXYZ` (100 bitů) po 4 s pomlčkou (`src/keyVault.js:17` «function newCode() {»).
- `normCode`: velká písmena, pryč `/[\s-]/g`, `O`→`0`, `I` a `L`→`1`, pak `/^[0-9A-HJKMNP-TV-Z]{20}$/`, jinak `null`; `derive` na neplatný kód vyhodí `bad code`.
- Odvození: `scryptSync(kód, 'czek-ai-key-vault-v1', 64, {N: 1<<15, r: 8, p: 1, maxmem: 64 MiB})`; `id` = bajty 0–15 (hex), klíč = 16–47, `token` = 48–63 (hex); výsledek se drží v mapě `derived` do konce procesu (`src/keyVault.js:39` «crypto.scryptSync(c, 'czek-ai-key-vault-v1', 64»).
- `seal`: AES-256-GCM, IV 12 B; base64 z JSON `{v: 1, iv, tag, ct}` (hodnoty base64). `open` odmítne jiné `v` chybou `unknown format`.
- Server: `POST {URL}/rest/v1/rpc/<jméno>` s hlavičkami `apikey` a `content-type`, strop 15 000 ms; `vault_put {p_id, p_token, p_blob}`, `vault_get {p_id}`, `vault_delete {p_id, p_token}` (`src/keyVault.js:65` «/rest/v1/rpc/${name}»). Chyba: `forbidden`, `rate limit`, `no server` (zpráva + status odpovídá `/Could not find the function|PGRST202|404/`), jinak prvních 200 znaků.
- `push` šifruje `toExport` + `at`. `pull` vrací `{found, imported, rev, count}`. `sync`: stáhne, doplní, a když se `providers` a `customProviders` (porovnání `JSON.stringify`) liší od vzdálených a lokálně něco je, nahraje (`src/keyVault.js:107` «if (!same && (Object.keys(mine.providers).length»).
- V `main.js`: synchronizace po změně klíčů s prodlevou 2500 ms; s `ZDARMA_USER_DATA` jen s `CZEK_VAULT_URL` (`src/main.js:3736` «vaultTimer = setTimeout(() => runVaultSync('změna klíčů')»). Připojení (`vault:join`) stáhne a hned nahraje sjednocení; odpojení s `wipe` smaže schránku na serveru.
- Bez serveru `toFile`/`fromFile`, formát `{format: 'czek-ai-key-vault', v: 1, blob}`; cizí formát vyhodí `not a czek-ai key file`.

### 3.4 Chat poskytovatelé s vlastním klíčem (`src/chatProviders.js`)

| id | název | baseURL | proměnná | modely (kontext / výstup) |
|---|---|---|---|---|
| `czek-puter` | Puter | `https://api.puter.com/puterai/openai/v1` | `CZEK_PUTER_CHAT_KEY` | `gpt-5.3-codex`, `claude-sonnet-5-5`, `gpt-5.4-nano`: 131072 / 8192 |
| `czek-free-llm-router` | Free-LLM Router | `http://127.0.0.1:4000/v1` | `CZEK_FREE_LLM_ROUTER_KEY` | `auto:coding`, `auto:smart`: 32768 / 4096 |

- `configure(settings, env)`: bez klíče nebo s `enabled === false` smaže proměnnou a blok nevytvoří; jinak nastaví proměnnou a vrátí `{name, npm: '@ai-sdk/openai-compatible', options: {baseURL, apiKey: '{env:NAME}'}, models: {…: {name, tool_call: true, limit}}}` (`src/chatProviders.js:33` «function configure(settings, env = process.env) {»).
- `validate(source, key)`: klíč je řetězec o 8 až 4096 znacích bez bílých znaků, jinak `Invalid API token.`. Jen pro router `GET /models` s `Bearer`, `redirect: 'error'`, 3500 ms. Texty chyb: `Start Free-LLM Router at 127.0.0.1:4000 and retry.`, `Free-LLM Router rejected its API key.` (401/403), `Free-LLM Router did not return its model catalog.`, `The local service does not expose the Free-LLM Router coding profile.` (chybí `auto:coding`).

### 3.5 Průvodce klíči (`src/wizard.js`)

- Kroky v pořadí: `nvidia`, `openrouter`, `gemini` (`adult: true`), `zai`, `mistral`, `opencode`. `ENOUGH = 3`.
- `hasKey` bere `key` i `hasKey`. `keyed` = počet kroků s klíčem; `needsWizard = !wizardDone && keyed === 0`; `firstOpen` = index prvního kroku bez klíče, jinak počet kroků (`src/wizard.js:30` «function needsWizard(settings)»).
- `PREFIXES`: `^nvapi-` nvidia, `^sk-or-` openrouter, `^AIza[0-9A-Za-z_-]{20,}$` gemini, `^gsk_` groq, `^hf_` huggingface, `^csk-` cerebras. `ownerOf` vrací první shodu po `cleanKey`.
- `cleanKey`: ořízne okolní uvozovky a koncové `;,`, pak `export `, `$env:`, `NAZEV=`, `Authorization:`, `Bearer ` a všechny bílé znaky (`src/wizard.js:51` «function cleanKey(v) {»).
- `notKey`: `url` (`/^https?:\/\/|^www\./i`), `email` (`/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i`), `short` (délka < 16), jinak `null`.

---

## 4. Záložní proxy `src/proxy.js`

### 4.1 Konstanty a limity (výstup a časy)

| konstanta | hodnota | kotva |
|---|---|---|
| `MAX_ATTEMPTS` | 15 pokusů | `src/proxy.js:17` «const MAX_ATTEMPTS = 15;» |
| `SELF_WAIT_MS` | 20 000 ms (`ZDARMA_SELF_WAIT_MS`) | `src/proxy.js:18` «const SELF_WAIT_MS = Number(process.env.ZDARMA_SELF_WAIT_MS)» |
| `MAX_OUT` | 32 768 tokenů (`ZDARMA_MAX_OUT`) | `src/proxy.js:22` «const MAX_OUT = Number(process.env.ZDARMA_MAX_OUT) || 32768;» |
| `DEFAULT_OUT` | 16 384 tokenů (`ZDARMA_DEFAULT_OUT`) | `src/proxy.js:25` «const DEFAULT_OUT = Number(process.env.ZDARMA_DEFAULT_OUT) |» |
| `ADAPT_OUT` | zapnuto, vypne `ZDARMA_ADAPT_OUT=0` | `src/proxy.js:30` «const ADAPT_OUT = process.env.ZDARMA_ADAPT_OUT !== '0';» |
| `HARD_CAP_TTL_MS` | 60 min (`ZDARMA_CAP_TTL_MS`) | `src/proxy.js:31` «const HARD_CAP_TTL_MS = Number(process.env.ZDARMA_CAP_TTL_MS» |
| `QUOTA_TTL_MS` | 60 s (`ZDARMA_QUOTA_TTL_MS`) | `src/proxy.js:32` «const QUOTA_TTL_MS = Number(process.env.ZDARMA_QUOTA_TTL_MS)» |
| `OMNI_FIRST_MS` | 120 000 ms (`ZDARMA_OMNI_FIRST_MS`) | `src/proxy.js:89` «const OMNI_FIRST_MS = Number(process.env.ZDARMA_OMNI_FIRST_M» |
| `OMNI_IDLE_MS` | 120 000 ms (`ZDARMA_OMNI_IDLE_MS`) | `src/proxy.js:90` «const OMNI_IDLE_MS = Number(process.env.ZDARMA_OMNI_IDLE_MS)» |
| `FIRST_BYTE_MS` | 45 000 ms (`ZDARMA_FIRST_BYTE_MS`) | `src/proxy.js:97` «const FIRST_BYTE_MS = Number(process.env.ZDARMA_FIRST_BYTE_M» |
| `DEEP_TIERS` | `max`, `high`, `mid`, `auto` | `src/proxy.js:92` «const DEEP_TIERS = new Set(['max', 'high', 'mid', 'auto']);» |
| `EFFORT_PROVIDERS` | nvidia, kilo, openrouter, opencode, huggingface, ovh, gemini, groq, orcarouter | `src/proxy.js:95` «const EFFORT_PROVIDERS = new Set(['nvidia', 'kilo', 'openrou» |
| odhad tokenů | délka JSON / 3,2 | `src/proxy.js:98` «const estTokens = (x) => Math.ceil(JSON.stringify(x).length» |

Limity lokálních modelů: `timeoutMs` 600 000 ms a `firstByteMs` 600 000 ms, u vzdálených 150 000 ms a `FIRST_BYTE_MS` (`src/proxy.js:328` «timeoutMs: model.local ? 600000 : 150000,»).

### 4.2 HTTP vstup

Server je `http.createServer` (`src/proxy.js:824`). Pořadí kontrol:

1. Požadavek s hlavičkou `Origin` → HTTP 403 `Požadavky z prohlížeče nejsou povolené` (`src/proxy.js:827`). Brání webovým stránkám v prohlížeči.
2. `GET /` nebo `GET /health` → `{ok: true, name: 'zdarma-proxy', version}` (`src/proxy.js:830`).
3. `GET /v1/models` nebo `GET /models` → seznam: tierlisty z `tiers.activeTiers`, pak `auto` a `auto-unfiltered` (`src/proxy.js:362–363`), pak všechny `usable` modely z registru, `owned_by` = poskytovatel (`src/proxy.js:364`).
4. `POST /v1/chat/completions` nebo `POST /chat/completions`:
   - bez `application/json` v `Content-Type` → HTTP 415 `Content-Type musí být application/json` (`src/proxy.js:833`);
   - tělo nad 64 MiB → HTTP 413 `Požadavek je moc velký` (`src/proxy.js:835`);
   - nevalidní JSON → HTTP 400 `Neplatný JSON` (`src/proxy.js:837`);
   - jinak `chat(req, res, body)`; počítadlo `server.inflight` (`src/proxy.js:838–839`).
5. Jen `GET` a jen když je předané `diagApi`: `/zdarma/diag?session=`, `/zdarma/live`, `/zdarma/full`, `/zdarma/requests` (`src/proxy.js:862` «if (req.method === 'GET' && diagApi && p.startsWith»). Počet `n = Math.max(1, Math.min(2000, Number(n) || 0))`; bez parametru vyjde 1, takže výchozí hodnoty 200, 5 a 100 se nepoužijí (`src/proxy.js:863` «const n = Math.max(1, Math.min(2000,»).
6. Ostatní → HTTP 404 `Neznámá cesta`.

Cesta se porovnává bez koncových lomítek. Nezachycená výjimka vrací HTTP 500, po odeslání hlaviček se odpověď jen ukončí. `server.lastAt` se nastaví po každém chatu. Nastavení serveru: `keepAliveTimeout` 65 000 ms, `requestTimeout` 0 (bez limitu, `src/proxy.js:858–859`).

### 4.3 Zprávy od klienta (`sanitize`, `src/proxy.js:121–143`)

- Ze zprávy zůstávají jen `role`, `content`, `tool_calls` a `tool_call_id`. Obsah s jinou než textovou částí (obrázek) zůstává polem.
- `developer` se převádí na `system` (`src/proxy.js:124`).
- `tool_calls` se normalizují na `{id, type:'function', function:{name, arguments}}`; `arguments` bez řetězce se serializuje JSON (`src/proxy.js:127–131`).
- Obsah: pole textových částí `text` / `input_text` se spojí přes `\n` (`src/proxy.js:116`).
- Více systémových zpráv na začátku se spojí do jedné, oddělené `\n\n` (`src/proxy.js:139`).
- Zpráva `tool` dostane `tool_call_id`; obsah bez řetězce se serializuje (`src/proxy.js:134–135`).

### 4.4 Průběh `chatInner` (krok po kroku)

Pořadí je závazné; každý krok je ověřen v kódu.

1. Požadavek bez `messages` po `sanitize` → HTTP 400 `messages chybí` (`src/proxy.js:620`).
2. `requested = body.model || 'auto'`, prefix `zdarma/` se odstraní (`src/proxy.js:612`).
3. `stream` = `body.stream`; `includeUsage` = `body.stream_options.include_usage` (`src/proxy.js:613–614`).
4. `tools` = jen položky s `function.name` (`src/proxy.js:615`).
5. Vložení hlubšího přemýšlení: `effort = settings.reasoningEffort === undefined ? 'high' : settings.reasoningEffort` (`src/proxy.js:625`); podmínka `effort && effort !== 'off' && tools && DEEP_TIERS.has(requested) && body.reasoning_effort == null && body.reasoning == null` (`src/proxy.js:626`). Pak se nastaví `reasoning_effort` a `effortInjected = true`.
6. `estTok = estTokens(messages) + estTokens(tools)` (`src/proxy.js:631`); `project` z řádku `Working directory:` v systémové zprávě (`src/proxy.js:106–113`, regulár `/Working directory:\s*([^\r\n<]+)/`).
7. `maxOut = Math.min(body.max_tokens || body.max_completion_tokens || DEFAULT_OUT, MAX_OUT)` (`src/proxy.js:640`).
8. Zrušení klienta: `res.on('close')` bez `writableFinished` → `ctrl.abort()` (`src/proxy.js:643`).
9. `eng = omni()`; `route = requested === 'auto' ? tiers.routeAuto(messages, tools, estTok) : requested` (`src/proxy.js:647`). `combo = eng?.comboFor(route)`, a když chybí a `route` se liší od `requested`, `eng.comboFor(requested)` (`src/proxy.js:664` «(route !== requested && eng?.comboFor(requested))»). `routeAuto`: preset zpětné analýzy, `tokens >= 48000` nebo slova analýzy → `mid`; ladění a opravy → `high`; bez nástrojů, pod 4000 tokenů a začátek překladu či shrnutí → `low`; jinak `max` (`src/tiers.js:141` «function routeAuto(messages, tools, tokens) {»).
10. Pokud je `combo`, zavolá se `viaOmni(...)`. Výsledek `'fallback'` znamená pokračovat v tomto kroku; jinak `return` (`src/proxy.js:649–652`).
11. `registry.list()` (`src/proxy.js:654`); `skill = skills.skill(messages)` (`src/proxy.js:655`).
12. `candidates({ …, requested: route, fallback: settings.fallback !== false, … })` (`src/proxy.js:656`).
13. Smyčka `for (let pass = 0; pass < 2; pass++)` (`src/proxy.js:683`), uvnitř `for (let attempt = 0, i = 0; attempt < MAX_ATTEMPTS && i < list.length; attempt++)` (`src/proxy.js:687`).
14. Přeskok kandidátů: `cooling = registry.isCooling(m.key) || registry.isCooling('provider:' + m.provider)` (`src/proxy.js:692`); kandidát se přeskočí, pokud je chlazený nebo vypnutý (`!p.enabled`). Přeskočí se i neznámý poskytovatel. Výjimka z chlazení: první kandidát, když `requested` není `auto` ani `auto-unfiltered` a `settings.fallback === false` (tedy i tierlist) (`src/proxy.js:709` «requested !== 'auto-unfiltered' && settings.fallback»). Přeskočení nespotřebuje pokus; opakování téhož modelu (`continue`) pokus spotřebuje.
15. `callModel(...)` s `candidateOut = retryOut.get(model.key) ?? maxOut` (`src/proxy.js:698–709`).
16. Úspěch: viz 4.7.
17. Chyba: viz 4.8.
18. Po průchodu obou průchodů → HTTP 400 (viz 4.9).

### 4.5 `candidates` (`src/proxy.js:205–233`)

- Okno kontextu: model projde, když `tiers.knownContext(m)` je prázdný, nebo když `c >= estTok + 1024` (`src/proxy.js:207`).
- Tierlist (`tiers.isTier(requested, settings)`): `tiers.order(...)`, pak uvnitř prvního tieru `skills.order(own, skill)`, zbytek za ním (`src/proxy.js:210–215`).
- `auto` nebo `auto-unfiltered`: `registry.autoOrder(models, unfiltered)` (`src/proxy.js:217–218`).
- Sjednocený model (`registry.unitedOrder`): držet jednoho poskytovatele, po vyčerpání přepnout na jiného se stejným modelem (`src/proxy.js:219–223`).
- Konkrétní `poskytovatel/model`: pokud není v registru, vytvoří se záznam s `providerName = pid` a `id = rest.join('/')` (`src/proxy.js:224–228`).
- Zadaný model jde první; zbytek jen když `fallback` je pravda (`src/proxy.js:232`).

### 4.6 Volání jednoho modelu (`callModel`, `src/proxy.js:297–330`)

1. `isHorde` = `prov.p.kind === 'horde'` (`src/proxy.js:298`).
2. `textMode = isHorde || model.tools === false || registry.textMode.has(model.key)` (`src/proxy.js:299`). `skill` se předává jen pro tierlist (`src/proxy.js:722` «skill: tiers.isTier(route, settings) ? taskSkill : null,»).
3. `told = withLessons(body.messages, model.id, skill)`: jen pro obor z `lessons.json` a silný model (a ne `CZEK_LESSONS=0`) přidá za první systémovou zprávu (nebo jako novou) text `Known pitfalls for this kind of task, check them before you finish:` a odrážky oboru (`src/lessons.js:9` «return 'Known pitfalls for this kind of task»).
4. Text mode: `toTextProtocol(told, tools)` (`src/proxy.js:301`). Gemini: `withSignatures` (`src/proxy.js:302`).
5. Horde: `horde.chat({key, model, messages, signal, ctx, maxLen})` (`src/proxy.js:303–307`), návrat `{textMode, res}`.
6. Jinak: `up = {model, messages}` a z požadavku se kopírují `temperature`, `top_p`, `stop`, `seed`, `response_format`, `reasoning_effort`, `reasoning` (`src/proxy.js:312`). Pokud je `maxOut`, `max_tokens = min(maxOut, outCapOf(model.key) || maxOut)` (`src/proxy.js:313`).
7. Nástroje a `tool_choice` jen mimo text mode (`src/proxy.js:314–317`).
8. `streamChat({ url: chatUrlOf(prov.p, prov.key), headers: prov.p.headers(prov.key), body: up, signal, onDelta: textMode ? null : onDelta, … })` (`src/proxy.js:318–328`). V text mode se text nestreamuje, aby se vyřízly bloky `<tool_call>`.
9. Když proxy úroveň sama doplnila (`effortInjected`): poskytovateli mimo `EFFORT_PROVIDERS` se `reasoning_effort` odstraní; jinak se pošle `effortFor(model.id) || <doplněná úroveň>`. `effortFor` bez druhého argumentu vrátí hodnotu z `lessons.json` podle rodiny (`low` pro `glm-5.3-flash`, `glm-4.7-flash`, `glm-4.5-flash`), a ta přebije i nastavení uživatele (`src/proxy.js:723` «effortFor(model.id) || clean.reasoning_effort», `src/lessons.js:23` «(now == null || now === 'medium') && L.effort?.»).
10. Přímá cesta neposílá `stream_options`, takže `usage` přijde jen od poskytovatelů, kteří ho posílají sami; jinak se odhaduje. `streamChat` vždy nastaví `stream: true` (`src/llm.js:76` «body: JSON.stringify({ ...body, stream: true }),»).

#### 4.6.1 `streamChat` (`src/llm.js:58–168`)

- Dva časovače: `firstByteMs` do prvního řádku `data:` (`src/llm.js:137` «if (!started && /(^|\n)data:/.test(buf)) started = true;»), pak `timeoutMs` jako ticho mezi kusy (`src/llm.js:67`: `started ? timeoutMs : firstByteMs`). Výchozí `timeoutMs = 120000` (`src/llm.js:58`).
- Hlášky: `Server neodpověděl včas (N s)` (`src/llm.js:83`, typ `timeout`), `Server nezačal odpovídat do N s` (`src/llm.js:161`), `Server přestal odpovídat` (`src/llm.js:162`), `Síťová chyba: <kód>` (`src/llm.js:84`, typ `network`), `Zastaveno` (typ `aborted`).
- Server bez streamu (`Content-Type` bez `event-stream`): přečte celé JSON a zpracuje ho jako jeden kus (`src/llm.js:121–128`).
- `[DONE]`: při `stopOnDone` se čtení ukončí (`src/llm.js:145–148`). Parametr se předává jen z `src/agent.js:668`; proxy ho nepředává.
- Chybová odpověď HTTP: text se převede `errorText` (`src/llm.js:27–38`; u OpenRouter se přidá `error.metadata.raw`, max 300 znaků) a `ProviderError` dostane `kind = classify(status, msg)` a `retryAfter` z hlavičky `retry-after` (`src/llm.js:94–96`).
- Hlavičky limitů: `rateHeaders` (`src/llm.js:41–53`) sjednotí `x-ratelimit-*` a `ratelimit-*` do tvaru `{reqLimit, reqRemaining, reqReset, tokLimit, tokRemaining, tokReset}`; uloží se do `out.rate` a do záznamu o využití.
- Volání nástrojů ze streamu se skládají `addToolCallDeltas` (`src/llm.js:174–198`) a uzavírají `finishToolCalls` (`src/llm.js:201–208`); chybějící `id` se doplní `call_<čas36>_<index>`.

#### 4.6.2 Klasifikace chyb (`classify`, `src/llm.js:13–25`)

Zpráva se převede na malá písmena. První splněná podmínka vyhrává.

| pořadí | typ | stavová podmínka | kotva |
|---|---|---|---|
| 1 | `no_tools` | jen regulár A | `src/llm.js:15` «return 'no_tools';» |
| 2 | `context` | regulár B a status 400 | `src/llm.js:16` «return 'context';» |
| 3 | `too_large` | status 413 nebo regulár C | `src/llm.js:17` «return 'too_large';» |
| 4 | `quota` | regulár D nebo status 402 | `src/llm.js:18` «return 'quota';» |
| 5 | `rate` | status 429 nebo regulár E | `src/llm.js:19` «return 'rate';» |
| 6 | `auth` | status 401, 403 nebo regulár F | `src/llm.js:20` «return 'auth';» |
| 7 | `not_found` | status 404 nebo regulár G | `src/llm.js:21` «return 'not_found';» |
| 8 | `server` | status ≥ 500 | `src/llm.js:22` «if (status >= 500) return 'server';» |
| 9 | `bad_request` | status 400 nebo 422 | `src/llm.js:23` «if (status === 400 || status === 422) return 'bad_request';» |
| 10 | `other` | jinak | `src/llm.js:24` «return 'other';» |

```
A = /(does not|doesn't|not) support (tools|tool|function)|tool[s_ ]*(calling|use)? (is )?not supported|no endpoints found that support tool|tool_choice/i
B = /context length|context_length|maximum context|too many tokens|reduce the length|prompt is too long|input is too long|max_tokens/i
C = /request too large|on tokens per minute|request entity too large/i
D = /freeusagelimit|free usage limit|quota|per[- ]day|per[- ]month|daily|exceeded your|insufficient|credits|billing|payment/i
E = /rate limit|rate-limit|too many requests|overloaded|capacity|busy/i
F = /api key|unauthorized|authentication|invalid token|forbidden/i
G = /model .*not found|no such model|does not exist|unknown model|not a valid model/i
```

Chyba uvnitř proudu (`j.error`) se klasifikuje podle `Number(j.error.code) || 0` (`src/llm.js:106` «kind: classify(Number(j.error.code) || 0, msg)»). Typy `too_large` a `not_found` nemají ve smyčce proxy vlastní větev; liší se jen délkou pauzy (4.8).

### 4.7 Úspěšná odpověď (`src/proxy.js:710–752`)

1. Pokud nepřišly nativní nástroje, a nástroje existují, a text obsahuje `<tool_call>` nebo ` ``` `, zkusí se `parseTextCalls` (`src/proxy.js:712–715`).
2. Volání nástrojů: jméno `cleanName`, argumenty `coerceArgs` (`src/proxy.js:716–723`).
3. Prázdná odpověď (bez textu i bez volání) → `ProviderError('Model vrátil prázdnou odpověď', {kind: 'server'})` (`src/proxy.js:724`); pak se pokračuje jako u chyby.
4. `finish = r.finishReason === 'length' ? 'length' : toolCalls.length ? 'tool_calls' : 'stop'` (`src/proxy.js:728`).
5. `registry.noteUnitedSuccess`, `tracker.record(…)`, `activity.last`, záznam do trasy a do úplného záznamu (`src/proxy.js:729–734`).
Kroky 1 a 2 mění `content` jen v konečné odpovědi. Mimo text mode se text při `stream` posílá klientovi průběžně, takže textově zapsané `<tool_call>` klient dostane jako obsah a potom ještě jako `tool_calls` (`src/proxy.js:326` «onDelta: textMode ? null : onDelta,»). Průběžně se posílá i `reasoning_content`, a to i v text mode; od prvního takového kusu platí `started` a pozdější chyba (včetně prázdné odpovědi) už nepřepadne na jiný model (`src/proxy.js:725` «onReasoning: (d) => delta({ reasoning_content: d }),»).

6. Stream: u text mode nebo Horde se obsah posílá až celý (`src/proxy.js:737–740`); volání nástrojů jedním kusem s `index` (`src/proxy.js:741`); pak `chunk({}, finish)`; `include_usage` posílá zvlášť usage; konec `data: [DONE]`.
7. Nestream: `message` s `content` (nebo `null` při volání nástrojů), `reasoning_content`, `tool_calls`; hlavička `X-Zdarma-Model: <klíč modelu>` (`src/proxy.js:747–751`).

**Hláška místo odpovědi** (`src/notice.js`, kapitola 12, 8.0): začátek textu, který by mohl být oznámení o limitu, se nepošle hned. Je-li celá odpověď oznámení, model skončí chybou `quota` (pauza 60 min, u účtového limitu celý poskytovatel) a zkusí se další. V cestě přes OmniRoute (4.10) se dokud text tak vypadá neposílají ani hlavičky; oznámení dá modelu pauzu a krok převezme vlastní směrování (`return 'fallback'`).

### 4.8 Chyba jednoho modelu (`src/proxy.js:754–809`)

Vyhodnocení v tomto pořadí (první platná větev končí `continue`, `i++` nebo `return`):

1. Zrušeno klientem (`ctrl.signal.aborted` nebo `kind === 'aborted'`) → `return` bez odpovědi (`src/proxy.js:755`).
2. Odpověď už začala odcházet (`started`) → chybový kus `data: {"error":…}`, `[DONE]`, konec; **jiný model se nezkouší** (`src/proxy.js:761–766`).
3. `no_tools` a model ještě není v `registry.textMode` → přidá se do textového režimu a pokus se opakuje hned (`src/proxy.js:768`).
4. `context`:
   - `cap = outCapFromError(message)`; pokud `cap >= 512`, je menší než požadovaný výstup a model ještě nebyl zkoušen s capem → `setCap(hardCaps, model.key, cap, HARD_CAP_TTL_MS)`, `retryOut`, opakování (`src/proxy.js:773–777`);
   - jinak, pokud je výstup > 4096, opakuje se s 4096 (`src/proxy.js:779`);
   - jinak se přeskočí na další model (`src/proxy.js:780`).
5. Kvóta na výstupní tokeny za minutu: `rem = outLimitFromQuota(message)`; pokud `rem >= 512`, je menší než výstup a model ještě nebyl zkoušen, `setCap(quotaCaps, model.key, rem, QUOTA_TTL_MS)` a opakování (`src/proxy.js:786–791`).
6. Jinak: `wide = providerWide(err, provider)`; `cool = rem != null ? Math.min(cooldownFor(err), QUOTA_TTL_MS) : cooldownFor(err)`; `registry.cool(wide ? 'provider:'+provider : model.key, cool, …)`; `i++` (`src/proxy.js:793–797`).

Délka pauzy `cooldownFor(err)` je `max(základ, min(retryAfter, 24 h))` (`src/agent.js:491` «function cooldownFor(err) {»):

| `kind` | základ |
|---|---|
| `rate` | 60 s |
| `quota` | 60 min |
| `auth`, `not_found` | 24 h |
| `too_large` | 30 min |
| `server`, `network` | 2 min |
| `timeout` | 15 min |
| ostatní (`context`, `bad_request`, `no_tools`, `other`) | 5 min |

`providerWide(err, provider)` pauzuje celý účet (`provider:<id>`): vždy u `auth`; u `quota` jen mimo `gemini` a `groq` a když zpráva neodpovídá `/for model|model .* (has|is)|per model|model:\s*\S/i` (`src/agent.js:512` «function providerWide(err, provider) {»). Důvod pauzy je český název typu z `KIND_CZ`, případně ` (celý účet)`, a přípona ` [proxy]` (`src/agent.js:521` «const KIND_CZ = { rate: 'limit požadavků'»). Výjimka, která není `ProviderError`, se zabalí jako `kind: 'other'`.

Regulární výrazy pro `outCapFromError` (`src/proxy.js:33–39`): `at most (\d{3,7})`, `less than or equal to [`"]?(\d{3,7})`, `no more than (\d{3,7})`, `maximum (?:output )?tokens?[^\d]{0,12}(\d{3,7})`, `max(?:imum)?_tokens?[^\d]{0,12}(\d{3,7})`. Zpráva s `context|input|prompt` bez `max_tokens` se nepovažuje za strop (`src/proxy.js:42`).

`outLimitFromQuota` (`src/proxy.js:52`): `/output tokens per minute[^:]*: ?Limit (\d+)(?:, Used (\d+))?/i`; výsledek `Limit − Used`, nejméně 0.

`setCap` (`src/proxy.js:56–62`): platný strop je v rozmezí 512 až `MAX_OUT`; přepíše jen uvolněný nebo volnější strop.

`capRetry` (`src/proxy.js:82–85`) je použit ve `viaOmni`; podmínka `ADAPT_OUT && learned >= 512 && learned < out && attempt < 2`.

### 4.9 Konec průchodu a konečná chyba

- Po průchodu bez úspěchu: `soon` = nejbližší konec chlazení mezi kandidáty (`src/proxy.js:803`). Čeká se (a průchod se opakuje, nejvýš jednou), jen když: `pass === 0`, `soon` existuje, `soon − now ≤ SELF_WAIT_MS` (20 s) a `now − t0 ≤ 90000` (`src/proxy.js:804`). Čekání je `soon − now + 250` ms (`src/proxy.js:806`).
- `soon` se počítá z `coolingInfo` klíčů všech kandidátů. Nejkratší základní pauza je 60 s, takže pauza právě nastavená v prvním průchodu podmínku 20 s nesplní; čeká se jen na pauzy, které dobíhají. Druhý průchod začíná znovu od prvního kandidáta s čítačem pokusů 0; `capTried`, `quotaTried` a `retryOut` zůstávají.
- Konečná zpráva (`src/proxy.js:811–813`): `Žádný free model teď neodpověděl. Poslední: <model>: <zpráva>` pokud byla chyba; jinak `Není dostupný žádný necenzurovaný model.` (u `auto-unfiltered`) nebo `Není dostupný žádný free model (všechny mají pauzu, nebo chybí klíče v Zdarma → Nastavení).`
- Odpověď HTTP 400 s typem `zdarma_no_model_available` a koncovkou `Zkus to za chvíli znovu, nebo přidej klíče / jiný tierlist.` (`src/proxy.js:821`). Záměr (komentář `src/proxy.js:817–819`): 429 a 5xx by OpenCode opakoval donekonečna.

### 4.10 Cesta přes OmniRoute uvnitř proxy (`viaOmni`, `src/proxy.js:370–596`)

Běží jen když `omni()` vrátí objekt a existuje `combo`. Odlišnosti od přímé cesty:

- Výstup: `outFor(combo, maxOut)` (`src/proxy.js:376`) = `min(požadované, naučený strop combo)`, `max_tokens` se pošle explicitně (`src/proxy.js:377`).
- Tělo je původní `body` klienta (i s doplněným `reasoning_effort`) s přepsaným `model`, `messages` po `sanitize` a `max_tokens`; `max_completion_tokens` a `max_output_tokens` se přepíšou, jen když je klient poslal; při `stream` se vynutí `stream_options.include_usage`. Jediná hlavička je `content-type` (`src/proxy.js:379` «const up = { ...body, model: combo, messages, max_tokens», `src/proxy.js:396` «eng.url + '/v1/chat/completions'»).
- Model pro záznamy: `eng.modelKeyFrom(r.headers, combo)`; dokud je to jméno comba, doplní se z pole `model` odpovědi přes `eng.keyForModel`.
- Watchdog: prvních `OMNI_FIRST_MS` do hlaviček, pak `OMNI_IDLE_MS` ticha; `octrl.abort('first')` / `'idle'` (`src/proxy.js:388–389`).
- Chyba spojení: pokud klient neodešel a nejde o timeout, vrací `'fallback'` (`src/proxy.js:407–409`), což spustí přímou cestu v `chatInner`. Timeout vrací HTTP 400 s textem `Žádný model z tierlistu nezačal odpovídat do N s.` (`src/proxy.js:399`).
- Strop naučený v této větvi se vždy ukládá do `hardCaps` (60 min), i když pochází z hlášky o minutové kvótě (`outLimitFromQuota`) (`src/proxy.js:455` «setCap(hardCaps, combo, learned, HARD_CAP_TTL_MS);»). Opakování je rekurzivní volání s `attempt + 1`, nejvýš dvě.
- HTTP chyba OmniRoute: pokud `capRetry` najde strop, zopakuje se se sníženým `max_tokens` (`src/proxy.js:451–455`); jinak HTTP 400 `Žádný free model teď neodpověděl (OmniRoute …)` (`src/proxy.js:458`), ne `fallback`.
- Bez streamu se JSON odpovědi přepošle s opravenými `tool_calls` a `finish_reason: 'tool_calls'`. Ve streamu se `delta.tool_calls` a `delta.name` z kusů odstraní, `finish_reason` se zadrží, pošlou se jen kusy s `role`, `content`, `reasoning_content` nebo `reasoning`, a `flush` pak pošle celá volání a konec; `[DONE]` se doplní, když chybí (`src/proxy.js:522` «const flush = (reason) => {»).
- Chyba v proudu (`o.error`) se klientovi přepošle doslova. Ticho: `model <klíč> přestal odpovídat (120 s ticha)`. Před hlavičkami HTTP 400 `OmniRoute: <zpráva>. Zkus to znovu.`, po nich `data:` s chybou a `[DONE]`. Na přímou cestu se už nepadá.
- Streamy: kusy se skládají; volání nástrojů se posílají až celá (`done()`, `src/proxy.js:471–481`), argumenty se srovnají podle schématu. Stream: idle watchdog se pokaždé prodlouží (`kick()`, `src/proxy.js:555`).
- Dotaz na `/api/usage/call-logs` se po 1500 ms pošle pro každý požadavek s živým záznamem a hlavičkou `x-correlation-id` nebo `x-request-id` (`src/proxy.js:415–422`, `live` je vždy předán z `src/main.js`).

### 4.11 Úpravy a paměť

- Argumenty nástrojů: `coerceValue` (`src/proxy.js:239–255`) převádí text na číslo (`/^-?\d+(\.\d+)?$/`), `true`/`false` na boolean (`/^(true|false)$/i`), JSON text na pole nebo objekt; jen když schéma typ povoluje a neobsahuje `string`.
- Gemini: `thought_signature` si proxy pamatuje podle `id` volání (`sigCache`, `src/proxy.js:273`), max 5000 položek (`src/proxy.js:277`). Bez uložené hodnoty se u prvního volání v historii použije `skip_thought_signature_validator` (`src/proxy.js:272`, `src/proxy.js:289`).
- Textový protokol (modely bez nástrojů): `textToolPrompt(tools)` (`src/proxy.js:145–153`). Statická část (od nadpisu `# Calling tools` po řádek `Available tools`) má 433 znaků. Její první věta je `This model has no native function calling.` (`src/proxy.js:147`), poslední `When you need no more tools, answer normally without any block.` (`src/proxy.js:149`). Za ní následuje seznam `- <jméno>: <popis, max 800 znaků>` a JSON schéma parametrů.
Celý text `textToolPrompt` (před ním dva prázdné řádkové zlomy; `src/proxy.js:147` «function textToolPrompt(tools) {»):

```
# Calling tools
This model has no native function calling. To call a tool, write a block in exactly this form (one JSON object inside, nothing else):
<tool_call>{"name": "TOOL_NAME", "arguments": {"param": "value"}}</tool_call>
You may write several blocks one after another. After the block(s) END your reply and wait – the results arrive in a <tool_result> message. When you need no more tools, answer normally without any block.

Available tools (JSON Schema of parameters):
```

  Text se přidá na konec první systémové zprávy, bez ní vznikne nová (oříznutá). Historie (`toTextMode`): volání asistenta jako řádky `<tool_call>{"name": …, "arguments": …}</tool_call>` za jeho textem; výsledky nástrojů jako `<tool_result name="…">\n…\n</tool_result>` v uživatelské zprávě, po sobě jdoucí se spojí (`src/agent.js:392` «function toTextMode(messages) {»). `lenientJson`: `JSON.parse`, pak bez čárek před `}`/`]`, pak výřez od prvního `{` po poslední `}`, jinak `null`; prázdný řetězec dá `{}` (`src/agent.js:446` «function lenientJson(s) {»).
- Parser textových volání: `<tool_call>(.*?)</tool_call>` regulárem `/<tool_call>\s*([\s\S]*?)\s*(?:<\/tool_call>|$)/g` (`src/proxy.js:179`), JSON přes `lenientJson` (nečteno v `agent.js`). Bez `<tool_call>` se hledá blok ```` ```json ```` s klíčem `name` známého jména (`src/proxy.js:187`).
- `cleanName` (`src/proxy.js:168–173`) odstraní tokeny `<|…|>` a prefixy `functions.`/`tools.`, pak shodu se jmény nástrojů.

### 4.12 Záznamy a trasa

- Výsledky jdou do `tracker.record` (využití, `src/proxy.js:731`), do trasy `trace` (`src/proxy.js:733`, bez obsahu zpráv), do úplného záznamu `capture` (`src/proxy.js:734`) a živého záznamu `live` (`src/proxy.js:636`).
- Proxy neukládá klíče; hlavičky se do záznamů nedávají (`headers` se do `trace` nepíší).

---

## 5. Záložní cesta bez OmniRoute: sled kroků

Stav C (OmniRoute není připraven):

1. Start: `startProxy` nastaví `proxy.server` a `proxy.port` (`src/main.js:1038`).
2. `syncOpencodeConfig` zapíše přes `writeConfig` (`src/opencode.js:898`, `providerBlock`) do konfigurace provider `zdarma` s `baseURL = http://127.0.0.1:<proxy.port>/v1` a `apiKey = 'zdarma'` (`src/opencode.js:288–289`) a modely z `registry.list()` (`src/main.js:1576–1577`). Blok dále obsahuje `timeout: false`, `chunkTimeout: 600000`, položky tierlistů a sjednocených modelů, `auto` s kontextem 96 000 a výstupem 16 000 a jednotlivé modely jen s `onlyTiers === false` (`src/opencode.js:345` «timeout: false,», `src/opencode.js:351` «limit: { context: 96000, output: COMBO_OUTPUT }»).
3. OpenCode posílá `POST /v1/chat/completions` s `model` = tierlist (např. `zdarma-max`), `auto` nebo `provider/model`.
4. `chatInner` (oddíl 4.4): `viaOmni` se nespustí (`eng` je `null`), `candidates` z registru, smyčka pokusů, chlazení, textový režim, cap učení.
5. Odpověď OpenCode. Nic se neposílá na OmniRoute.

Zápis do konfigurace předem odstraní z `enabled_providers` identifikátory `czek-local`, `czek-puter` a `czek-free-llm-router` (`src/opencode.js:914` «const generated = new Set([localId,»).

Stav B (rychlý start): konfigurace OpenCode je stejná jako s OmniRoute a závodní proxy posílá dotazy na `proxy.js`, dokud OmniRoute nenaběhne (`src/main.js:670` «warm: () => (omniWarming && proxy.port ?»). Po naběhnutí se konfigurace přepíše jen tehdy, když se změnil klíč (`src/main.js:762` «if (now && now !== key) await refreshOpencodeModels();»).

---

## 6. Lokální modely

### 6.1 Ollama, LM Studio, OmniRoute (přes registr)

- Ve výčtu poskytovatelů `local: true` (`src/providers.js:770–771`, `:781–782`, `:816–817`). Bez klíče, bez seznamu z cache.
- Ve skóre −10 (`src/providers.js:868`).
- Požadavek: `timeoutMs` a `firstByteMs` 600 000 ms (`src/proxy.js:326–327`).

### 6.2 FreeLLMAPI (`src/freellmGateway.js`)

- Port 31415 (`src/freellmGateway.js:8`). Hledání binárky v pořadí: proměnná `CZEK_FREELLM_BIN`, `<userData>/gateway/FreeLLMAPI.exe`, `<appPath>/gateway/FreeLLMAPI.exe`, `<resourcesPath>/gateway/FreeLLMAPI.exe` (`src/freellmGateway.js:12–19`).
- `isRunning`: `GET /v1/models` s limitem 450 ms, stav 200 nebo 401 znamená běží (`src/freellmGateway.js:30–36`).
- `start`: pokud běží, nic (`src/freellmGateway.js:53`). Jinak `spawn` bez okna (`src/freellmGateway.js:61–67`), čeká se nejvýš `waitMs` = 8000 ms (`src/freellmGateway.js:85`), kontrola každých 350 ms (`src/freellmGateway.js:90`).
- `stop` ukončí jen proces, který spustila appka (`src/freellmGateway.js:95–101`).
- Při startu appky se spouští po 800 ms (`src/main.js:4750` «setTimeout(() => freellmGateway.start»).
- Vlastní požadavky na FreeLLMAPI jdou jako běžný poskytovatel `freellmapi` přes registr (`src/providers.js:789–810`).

### 6.3 Strata (`src/localStrata.js`, poskytovatel `czek-local`)

- Jen `win32` x64, jinak `install` vyhodí `Strata extension currently requires Windows x64.` (`src/localStrata.js:60` «const supported = platform === 'win32'»).
- Vydání: `strata-control-0.1.100-windows-x86_64.zip` z `github.com/Niko1221/Strata`, tag `v0.2.48`, 64 521 326 B, SHA-256 `88fe5281…424e2` (`src/localStrata.js:19` «size: 64521326,»); dřívější 0.1.85 funguje dál, dokud uživatel neklikne na Aktualizovat. `download` použije už stažený platný soubor, jinak streamuje (strop 15 min) do `.part`, za běhu ověří velikost i SHA-256 a pak přejmenuje; vadný `.part` smaže (`src/releaseUpdate.js:118` «return st.size === rel.size»).
- Instalace do `<data>/local-ai/strata/0.1.100`: nainstalováno = existuje `python/python.exe` a `strata.py`; existující neúplná složka → `The Strata control directory is incomplete.`; rozbalení `tar.exe -xf` (120 s) do `install-*`, kontrola `--version` (30 s) obsahuje `0.1.100`, pak `rename`; pracovní složka se vždy smaže (`src/localStrata.js:107` «if (existsSync(path.join(root(), CONTROL)))»).
- Prostředí procesu: bez proměnných `/^(STRATA_|PYTHON|CZEK_STRATA_)/i`; `APPDATA`, `LOCALAPPDATA`, `STRATA_HOME` = `<root>/profile`, `STRATA_PROFILE_DIR`, `STRATA_RUNTIME_DIR`, `STRATA_SETTINGS_FILE`, `PYTHONNOUSERSITE=1`, `PYTHONUTF8=1`, `CZEK_STRATA_LOCAL_KEY=<klíč>`; `maxBuffer` 8 MiB (`src/localStrata.js:82` «const env = Object.fromEntries(»).
- Volby: `family` `qwen4-35b-a3b` (sestavy `Compact`, `Balanced`, `Ultra`, `UD-Q4_K_XL`) nebo `qwen36` (`UD-Q4_K_XL`, `UD-Q6_K_XL`, `Q8_0`); `context` 4096/8192/16384/32768/65536/131072; `parallel` 1/2/4/8; `vision` off/gpu/cpu; `kv` int8/q4_0; `tune` skip/quick/thorough. Neplatná hodnota → výchozí `{qwen4-35b-a3b, Compact, 16384, 1, off, int8, skip}` (u `build` první sestava rodiny).
- Argumenty: `launch --family --model --context --vision --parallel --kv --tune --access local --port --data-dir <root>/models --api-key-env CZEK_STRATA_LOCAL_KEY --output json` (`src/localStrata.js:121` «return ['launch', '--family', o.family,»).
- Odpověď je poslední řádek výstupu, který je JSON s booleovským `ok`; chyby `Strata took too long to respond.`, `Strata did not finish. Check hardware support and available storage.`, `Strata returned an unexpected response.`; klíč se v textu chyby nahradí `[redacted]`.
- `plan`: klíč = uložený nebo 32 náhodných bajtů hex, port = uložený nebo volný; `--plan` (120 s); `blocked`, když varování odpovídá `/not offered|won't run|will not run|cannot run|not supported|may not start/i`; text `About N GB of model files[, plus the Strata engine].` nebo `Model files are already available.`; plán zůstává v paměti (`src/localStrata.js:166` «checkedPlan = { o, key, port,»).
- `start`: bez shodného plánu `Check hardware and download size first.`; blokovaný plán vyhodí varování; běžící model se stejnými volbami se vrátí, s jinými `Stop the running model before changing its settings.`; před spuštěním uloží `{port, key}`; `--save-preset "Czek AI" --yes --no-tui` (6 h); 20 pokusů po 500 ms na `/v1/models`, jinak `Strata started but did not expose a model on its local endpoint.`; uloží `{port, key, id, options}` do `connection.json` (mode `0o600`, přes `.tmp`).
- `stop`: bez portu nic; `launch --status` (30 s), bez `running` nic; `launch --stop` (45 s); pokud model stále odpovídá, `Strata is still running.`.
- `modelAt`: port 1024–65535, klíč `/^[a-f0-9]{64}$/`, `GET /v1/models` s `Bearer`, 2000 ms, `data[0].id` o 1–160 znacích.
- `operation(op)`: `status`, `install`, `plan`, `start`, `stop`; současná druhá operace → `A Strata operation is already in progress.`; neznámá → `Unknown Strata operation.`.
- `provider()` vrátí blok jen s instalací, `options`, `id`, platným klíčem a portem: `name: 'Local AI'`, `baseURL http://127.0.0.1:<port>/v1`, `apiKey {env:CZEK_STRATA_LOCAL_KEY}`, `timeout` 15 min, model `Qwen 3.6|4 35B · Strata`, `tool_call: true`, `attachment` a obraz podle `vision`, `limit.output = min(8192, floor(context/4))` (`src/localStrata.js:222` «limit: { context: value.options.context, output»). Proměnnou s klíčem nastavuje `syncOpencodeConfig`; blok jde do OpenCode přímo, ne přes proxy (`src/main.js:1719` «const localProvider = local?.config;»).

### 6.4 Lokální Qwen v nastavení (`src/localQwen.js`, `src/localQwenPresets.js`)

- Jen IPC z okna nastavení (`src/main.js:2830–2849`), ne z OpenCode.
- Předvolby: `strata` 127.0.0.1:8080 (tři identifikátory), `ollama` 11434, `llamacpp` 9931 (`src/localQwenPresets.js:9–13`). Timeout požadavku 90 000 ms (`src/localQwenPresets.js:14`).
- Limity: katalog 512 KB (`src/localQwen.js:5`), kontext 16 KB (`src/localQwen.js:6`), 3 dvojice historie (`src/localQwen.js:7`), odpověď 256 KB (`src/localQwen.js:8`), výstup 1024 nebo 4096 tokenů (`src/localQwen.js:9–10`, `:140`).
- Identifikátory: `strata` = `qwen4-35b-a3b`, `qwen4-35b-a3b-gsq-rco-iq3_xxs`, `qwen4-35b-a3b-ud-q4_k_xl`; `ollama` = `qwen4:35b-a3b`; `llamacpp` = `qwen4-35b-a3b` (`src/localQwenPresets.js:10` «['strata', local(8080,»).
- `checkLocalQwen` vrací `invalid`, `timeout`, `unreachable`, `invalid-catalog`, `catalog-match`, `not-ready` nebo `missing`. Id zopakované v katalogu se neuzná.
- `askLocalQwen`: otázka neprázdná do 16 384 B, nejvýš 3 dvojice historie `{user, assistant}`; nejstarší dvojice se vypouštějí, dokud se součet vejde do 16 384 B (`contextTrimmed`). Katalog se před dotazem ověří (2000 ms), tělo je `{model, messages, stream: false, max_tokens}`; `longReply` musí být boolean. Stavy: `invalid`, `cancelled`, `timeout`, `answer`, `length`, `output-limit`, `no-visible-text` (jen `strata`), `invalid-answer`, `model-mismatch`, `unreachable`; `catalogLost: true` u selhání ve fázi katalogu (kromě zrušení), neshody modelu a chyby spojení (`src/localQwen.js:117` «async function askLocalQwen(runtime, model, prompt, {»).
- Kontrola katalogu: stav `loaded` nebo `ready`; chybějící stav je jen shoda názvu, ne úspěch (`src/localQwen.js:68–70`).
- Odpověď se přijme jen s jedním `choice`, `role: assistant`, bez `function_call` nebo `tool_calls` a s `finish_reason` `stop` nebo `length` (`src/localQwen.js:147–150`).

### 6.5 Shrnutí historie bez modelu (`src/localSummary.js`)

Volá ho jen závodní proxy: požadavek projde `isSummaryRequest`, `summarize` vrátí text a `reply` odpoví bez modelu; při `null` nebo výjimce jde dotaz na model. `ZDARMA_SUMMARY=model` to vypne (`src/race.js:616` «process.env.ZDARMA_SUMMARY !== 'model'», `src/race.js:1522` «if (body && LOCAL_SUMMARY && localSummary.isSummaryRequest»).

**Rozpoznání:** aspoň 2 zprávy, žádné nástroje, v prvních 400 znacích první zprávy `You are a context summarization agent` (`src/localSummary.js:34` «function isSummaryRequest(body) {»).

**Vstup:** z poslední zprávy úsek mezi `<conversation>` a posledním `</conversation>`; dělí se před řádky `[User]:`, `[Assistant]:`, `[Assistant reasoning]:`, `[Assistant tool call]:`, `[Tool result]:`, `[Tool error]:`. Z textů se odstraní bloky `<system-reminder>` a `<dcp-…>`. Za blokem se hledá `<prior-summary>`; jeho oddíly jsou nadpisy `##`/`###` (malými písmeny) a odrážky; `(none)` se vynechá. Bez bloku, nebo bez záznamů i bez minulého shrnutí, vrací `null`.

**Regulární výrazy:**

```
SYNTHETIC = /^(Continue if you have next steps|The previous attempt failed|Your previous (reply|tool call)|You announced|You ended with a question about starting|You answered as if|The model stopped|The project still does not compile|The conversation was compacted|The previous model \(|czek-ai stopped a loop|The previous request exceeded)/
EDITS     = /^(edit|write|multiedit|apply_patch)$/
FAILED    = /(^|\n)\s*(error\b|Error:|Traceback|fatal:)|command not found|No such file or directory|exit code [1-9]|SyntaxError|skončilo s kódem [1-9]/
NEXT      = /^(?:(?:ok(?:ay)?|so|good|great|now)\b[,:.! ]*)?(?:now|next|then|let me|let'?s|i'?ll|i will|i need to|i should|we need to|teď|nyní|dále|musím|pojďme)\b/i
```

**Sběr faktů** (`src/localSummary.js:113` «function facts(entries) {»):

- `User` bez shody se `SYNTHETIC` je zadání; posune `noteFloor` (starší poznámky se už neberou jako plán).
- Text a úvahy asistenta jsou poznámky.
- Volání nástroje `jmeno(json` čeká ve frontě; výsledky se párují v pořadí. Výsledek obsahující `Blocked by czek-guard` se zahodí.
- Úspěšný `skill` s hlavičkou `<skill_content name="…">` shodnou s `name` v argumentech se zapíše jako načtený.
- Úpravy souborů (`EDITS`, cesta z `filePath`/`file_path`; `\` → `/`, `/c/` → `C:/`): úspěch počítá úpravu a maže chyby souboru, chyba se zapíše. `read` počítá čtení. `bash`: chyba podle `isError` nebo `FAILED` v prvních 3000 znacích; příkaz oříznutý na 150 znaků nahradí dřívější stejný; výsledek 140. Jiný nástroj s chybou → chyba; jiný úspěšný kromě `skill`, `todowrite`, `compress` → záznam „Ran“ (výsledek 100 znaků).
- Řádek výsledku: u chyby první řádek se shodou `/error|not found|failed|fatal|no such/i`, jinak první; u úspěchu poslední; prázdný `no output`.
- `todowrite`: platí poslední seznam; hotové úkoly se uznají jen z úplného a potvrzeného volání.

**Skládání:**

1. Objective: nejvýš 2 cíle z minula (po 300 znacích), jinak první zadání; na konec `Latest user request: "<300 znaků>"`. Zkracování zadání nechá dvě třetiny začátku a třetinu konce s `…` uprostřed.
2. Important Details: starší detaily (ne `User said`, po 280 znacích, bez duplicit, 4 první a 4 poslední), pak `User said: "<400 znaků>"` (3 první a 5 posledních), pak `Skills already loaded (do not load them again): …` (nejvýš 20).
3. Completed: 10 posledních z minula (220), až 12 `Changed <soubor> (N edits)` od nejnovějšího, 6 posledních úspěšných `Ran `; bez duplicit, posledních 22.
4. Active: 2 poslední poznámky (450), jinak 3 z minula (300). Blocked: 3 poslední chyby; bez nových záznamů 3 z minula.
5. Next Move: nejvýš 3 – věta podle `NEXT` delší než 15 znaků z posledních 4 poznámek (ne starších než `noteFloor`), pak úkoly `in_progress` a `pending`; jinak 2 z minula (250) bez hotových; jinak `Continue the latest user request: "<200 znaků>"`.
6. Relevant Files: 14 souborů `cesta: changed|read`, doplněné z minula do 20 (160 znaků).

Tvar: `## Objective`, `## Important Details`, `## Work State` (`### Completed`, `### Active`, `### Blocked`), `## Next Move` (číslovaný), `## Relevant Files`; prázdný oddíl `- (none)`. Nad 7000 znaků se ubírají nejstarší Completed (do 6), pak třetí položka Details (do 6); nakonec řez na 8500 (`src/localSummary.js:294` «while (out.length > MAX_CHARS && c.length > 6)»).

`reply`: `id czek-summary-<čas36>`, `model` z požadavku nebo `czek-ai`, hlavička `x-czek-summary: local`; usage = délka JSON zpráv / 4 a délka textu / 4; ve streamu obsah jedním kusem, konec, usage jen na požádání, `[DONE]`.

### 6.6 AI Horde (`src/horde.js`)

- Hlavičky: `Content-Type`, `apikey` (klíč nebo `0000000000`), `Client-Agent: Zdarma:0.9.2:unknown`. Chyby HTTP: 429 `rate`, 401 `auth`, 403 a ostatní 4xx `bad_request`, ≥ 500 `server`; text `AI Horde HTTP <status>: <zpráva>`. Volání API nemají vlastní časový limit.
- `listModels`: `GET /workers?type=text` a `/status/models?type=text` (chyba → `[]`); jen online workeři bez údržby; kontext workeru výchozí 2048, délka 512. Kontext modelu = `min(16384, medián sestupně seřazených)`, délka = nejmenší u workerů s aspoň tímto kontextem. Položka `{id, name: '<id> · N× worker · kontext C', context, maxLen, tools: false, workers, eta}` (`src/horde.js:110` «async function listModels() {»).
- Šablona podle jména: `llama3` pro `/llama-?3|(^|[/_-])l3[.-]|stheno|lunaris|euryale/`, `gemma`, `phi3` pro `/phi-3|phi3/`, jinak `chatml` (`src/horde.js:14` «function templateFor(model) {»).

| šablona | začátek | tah | otevření odpovědi | stop |
|---|---|---|---|---|
| chatml | – | `<\|im_start\|>role\ntext<\|im_end\|>\n` | `<\|im_start\|>assistant\n` | `<\|im_end\|>`, `<\|im_start\|>`, `<\|endoftext\|>` |
| llama3 | `<\|begin_of_text\|>` | `<\|start_header_id\|>role<\|end_header_id\|>\n\ntext<\|eot_id\|>` | `<\|start_header_id\|>assistant<\|end_header_id\|>\n\n` | `<\|eot_id\|>`, `<\|start_header_id\|>`, `<\|end_of_text\|>` |
| gemma | – | `<start_of_turn>user\|model\ntext<end_of_turn>\n` | `<start_of_turn>model\n` | `<end_of_turn>`, `<start_of_turn>`, `<eos>` |
| phi3 | – | `<\|role\|>\ntext<\|end\|>\n` | `<\|assistant\|>\n` | `<\|end\|>`, `<\|user\|>`, `<\|endoftext\|>` |

- `buildPrompt`: role `tool` → `user`; rozpočet `max(256, ctx − maxLen − 64)` tokenů (znaky / 3,3); systém nad polovinu rozpočtu se ořízne a dostane `\n…`; historie se bere od konce (+8 tokenů na zprávu); nevejde-li se ani poslední, zůstane její konec (aspoň 200 znaků) s `…` na začátku. U `gemma` se systém přilepí před první zprávu uživatele.
- `chat`: `C = min(ctx || 4096, 16384)`, `L = min(maxLen || 512, 1024, floor(C/2))`; `POST /generate/text/async` s `params {max_context_length, max_length, stop_sequence, temperature: 0.7, rep_pen: 1.08}` a `models: [model]`. Stav se čte každých 2500 ms z `/generate/text/status/<id>`; neúspěšné čtení se ignoruje. Chyby: `AI Horde: fronta je moc dlouhá, vypršel čas` (240 s), `AI Horde: úloha selhala u workeru`, `AI Horde: pro tento model teď neběží žádný vhodný worker`, `AI Horde: fronta se nehýbe (pozice N); bez klíče máš nejnižší prioritu` (`rate`, po 60 s bez zpracování). Po chybě `DELETE` úlohy (`src/horde.js:140` «timeoutMs = 240000, queueTimeoutMs = 60000»).
- Výsledek: text se ořízne na prvním stop řetězci, `<think>…</think>` jde do `reasoning`; `{content, reasoning, toolCalls: [], finishReason: 'stop', usage: null}`. Teplota a ostatní parametry klienta se Hordě nepředávají.

### 6.7 Záznamy a diagnostika (`src/diagnostics.js`)

- `traceWriter(dir)` připisuje JSONL do `requests.jsonl`; nad 8 MiB se soubor přejmenuje na `.1`; chyby zápisu polyká (`src/diagnostics.js:12` «function traceWriter(dir) {»). Proxy záznam se sem píše a zároveň do živého záznamu (`src/main.js:1130` «(traceWrite ||= diag.traceWriter(DIAG_DIR()))(rec);»).
- `readTrace(dir, 300)` čte nejvýš poslední 2 MiB. `modelStats` počítá za 24 h po modelech požadavky, úspěchy, medián ms, tokeny, nástroje, špatné a opravené argumenty, chyby (80 znaků) a tierlisty.
- `tailFile(file, 120, 256 KiB)`, `jsonlWriter(file, maxBytes)` (přidá `t`, rotace na `.1`), `readJsonl(file, 100, 4 MiB)`, `cut(s, n)` → `…(+zbytek)`, `sizeOf` rekurzivně.
- `omniErrors(file, 60)`: z posledních 2000 řádků (1 MiB) logu jen `level >= 40` (≥ 50 `error`, jinak `warn`), bez `/checkpoint|Evict(ing|ed) idle limiter/i`; zpráva 300 znaků.
- Databáze OpenCode `<XDG_DATA_HOME nebo ~/.local/share>/opencode/opencode.db` se čte jen pro čtení přes `node:sqlite` (`src/diagnostics.js:103` «const base = process.env.XDG_DATA_HOME ||»). `sessions(limit 50)`, `usageTotals` (`session`, `project`, `all`, `today` od místní půlnoci; složky se porovnávají s `/`, bez koncového lomítka, malými písmeny), `sessionDetail` (kroky – posledních 400; smyčka = stejný nástroj a prvních 220 znaků vstupu aspoň 3×, nejvýš 20).
- `findings` (klíče textů): `diag.fModelFails` (≥ 3 požadavky, ≥ 50 % chyb), `diag.fModelSlow` (medián > 40 s), `diag.fFixedArgs`, v 5 posledních relacích `diag.fHugeSession` (> 2 000 000 vstupních tokenů) a `diag.fParentDir` (složka podle `/[\\/]Claude code$/i`), `diag.fLoops`, `diag.fBigDb` (> 300 MiB), `diag.fProxyDown`, `diag.fOmniDown` (`src/diagnostics.js:256` «diag.fParentDir»).
- `opencodeEventSummarizer(write)` převádí události na záznamy `status`, `session-error`, `compacted`, `step` (hotová odpověď asistenta), `tool` (jen `completed`/`error`; vstup 600, výstup a chyba 800 znaků), `user` a `say` (1500), `compaction`, `permission`; už zapsané díly drží v množině, kterou nad 20 000 položek vyprázdní.

### 6.8 REA (`src/rea.js`)

- Balíček `rea-agents@7.0.0` v `<data>/tools/rea`. Node musí být `^22.23.4`, `^24.22.1` nebo `>=26.12.1`; hledá se `ZDARMA_REA_NODE`, přenosný Node appky, pak `node` (`--version`, 15 s) (`src/rea.js:20` «function nodeOk(v) {»).
- `applyEnv` při startu (když `settings.rea !== false`) přepíše `<data>/tools/rea-bin/` (`shim.cjs`, `rea.cmd`, `rea`) a přidá složku na začátek `PATH` (`src/rea.js:67` «function applyEnv(data, env = process.env) {»).
- Shim: bez `CZEK_REA_URL` skončí kódem 2 s textem `rea: spuštěno mimo czek-ai (chybí CZEK_REA_URL). Ručně: npx rea-agents (potřebuje Node.js >= 24.22.1).`; volá `/ensure?wait=80`; `error` → `rea: instalace selhala: …` a kód 1; jiný než `ready` → `rea: czek-ai právě instaluje REA (…). První instalace trvá pár minut. Zavolej stejný příkaz znovu za ~1 minutu; mezitím dělej něco jiného.` a kód 75; nedostupná appka → `rea: czek-ai neodpovídá (…)`, kód 1.
- `createManager.ensure({waitMs})`: stavy `idle`, `installing`, `ready`, `error`; instalace běží jen jednou. Kroky: najít Node (jinak `installNode`), `npm install rea-agents@7.0.0 --prefix … --no-audit --no-fund --loglevel=error` (20 min), ověření `rea.mjs --version` (60 s). Chyba se vrátí a stav se vrátí na `idle`, takže další volání instaluje znovu. Koncový bod `/czek/rea/ensure` je v závodní proxy (`12-zavod-modelu.md`).

### 6.9 Web AI (`src/guard/webai.mjs`)

Nástroj `web_ai` posílá `POST <CZEK_WEBAIL_URL>/ask` `{prompt, service, context, dir}` se stropem 150 s; brzda: stejný klíč (SHA-1 z `service`, `prompt`, `context`, 12 znaků) se blokuje, 6. volání přidá poznámku, po 12 voláních od zprávy uživatele se blokuje; stav nejvýš pro 200 relací (`src/guard/webai.mjs:10` «const LIMITS = { same: 2, note: 6, stop: 12 };»). Popis nástroje a texty pro model popisuje `07-guard-vstup.md`.

---

## 7. Soubory z výčtu na cestě agenta

Rozdělení podle skutečného volání v kódu. „Proxy“ = `src/proxy.js`; „OpenCode“ = zápis konfigurace a přímé spojení.

| soubor | použití | na cestě požadavku modelu? | kotva |
|---|---|---|---|
| `src/providers.js` | seznam poskytovatelů, `listModels`, skóre, `chatUrlOf` | ano (registr, `chatUrlOf` v proxy) | `src/proxy.js:15` «const { chatUrlOf } = require('./providers');» |
| `src/proxy.js` | záložní proxy, výběr, volání, chyby | ano (stav C a cíl závodu při zahřívání) | `src/main.js:22` «const { createProxy, listen } = require('./proxy');» |
| `src/llm.js` | `streamChat`, `ProviderError`, klasifikace | ano (`proxy.js:7`) | `src/proxy.js:9` «const { streamChat, ProviderError, addToolCallDeltas, finish» |
| `src/horde.js` | AI Horde (seznam i chat) | ano, jen pro `kind: 'horde'` | `src/proxy.js:305` «if (isHorde) {» |
| `src/chatProviders.js` | Puter a Free-LLM Router v chatu | ne přes proxy: přímo z OpenCode | `src/main.js:1721` «...chatProviders.configure(settings), ...agents.configure()» |
| `src/localStrata.js` | lokální Strata, provider `czek-local` | ne přes proxy: přímo z OpenCode | `src/opencode.js:913` «const localId = require('./localStrata').PROVIDER;» |
| `src/freellmGateway.js` | spuštění binárky FreeLLMAPI | jen spuštění; požadavky jdou přes registr | `src/main.js:3561` «const freellmGateway = require('./freellmGateway');» |
| `src/localQwen.js` | lokální Qwen v nastavení | ne (IPC z okna nastavení) | `src/main.js:3267` «return await require('./localQwen').askLocalQwen(runtime, mo» |
| `src/localQwenPresets.js` | předvolby portů a ID modelů | ne (jen `localQwen.js`) | `src/localQwen.js:4` «const { forRuntime, requestTimeoutMs } = require('./localQwe» |
| `src/localSummary.js` | shrnutí historie bez modelu | ano na cestě přes závodní proxy (odpovídá místo modelu) | `src/race.js:19` «const localSummary = require('./localSummary');» |
| `src/keyVault.js` | sdílení klíčů přes trezor | ne (nastavení a synchronizace) | `src/main.js:3726` «const keyVault = require('./keyVault');» |
| `src/keysync.js` | soubor klíčů v soukromém repu, doplnění při startu | ne (nastavení a start) | `src/main.js:3722` «const keysync = require('./keysync');» |
| `src/diagnostics.js` | zápis trasy a diagnostika | ne (nevstupuje do rozhodnutí; jen `main.js` předává zápisy) | `src/main.js:112` «const diag = require('./diagnostics');» |
| `src/wizard.js` | průvodce klíči, počet klíčů | ne (UI; `keyed` pro hlášku závodu) | `src/main.js:679` «keyedCount: () => WIZARD.keyed(settings),» |
| `src/rea.js` | příkaz `rea` v PATH a instalace | ne (jiná cesta, `/czek/rea`) | `src/main.js:4386` «if (settings.rea !== false) try { require('./rea').applyEnv(» |
| `src/guard/webai.mjs` | nástroj `web_ai` v guardu | ne přes proxy; jen když je `CZEK_WEBAIL_URL` | `src/guard/index.mjs:596` «if (opts.webai !== false && (process.env.CZEK_WEBAIL_URL ||» |

Nejpřesněji „nepoužité na cestě“ (nemají žádné volání z `src/proxy.js` ani z přímé cesty modelu): `localQwen.js`, `localQwenPresets.js` (jen nastavení), `wizard.js` (UI), `diagnostics.js` (jen zápis), `keyVault.js`, `keysync.js` (jen synchronizace a start). Ostatní jsou v cestě jinou větví, jak je uvedeno.

---

## 8. Chování, která se snadno přehlédnou

- Výběr `zdarma` provideru je v OpenCode zapsán jen ve stavu C (`src/opencode.js:859–860` maže `zdarma`, když je plugin OmniRoute). Proxy tedy v běžném stavu A nic nepřijímá.
- Chyba spojení na OmniRoute v `viaOmni` vede na `fallback`, ale HTTP chyba OmniRoute (např. 500) ne; ta se vrací jako 400 (`src/proxy.js:437–460`).
- Po zahájení odpovědi se chyba modelu nepřepadává; klient dostane chybový kus v proudu (`src/proxy.js:761–766`).
- Strop `max_tokens` se učí jen z hlášek, ne z katalogu; katalog kapacitu neuvádí (`src/proxy.js:53–55`, komentář u `outLimitFromQuota`).
- Odhad tokenů z délky JSON / 3,2 a `usage_est` se počítá jen při chybějícím `usage` (`src/proxy.js:98–101`); `usage_est` v `viaOmni` vytváří řetězec `'x'.repeat(content)` (`src/proxy.js:585`), tj. paměť úměrnou délce odpovědi jen kvůli délce.

---

## 9. Tabulka konstant

| jméno | hodnota | jednotka | význam | kotva |
|---|---|---|---|---|
| `UNCENSORED` | regulár | — | poznávání necenzurovaných modelů | `src/providers.js:8` «const UNCENSORED = /uncensor|abliterat|» |
| `NOT_CHAT` | regulár | — | vyloučení ne-chatových modelů | `src/providers.js:11` «const NOT_CHAT = /orpheus|playai|» |
| `CHAT_FAMILIES` | regulár | — | rodiny vhodné na chat/kód | `src/providers.js:70` «const CHAT_FAMILIES = /instruct|chat|coder|» |
| `NOT_LLM` | regulár | — | vyloučení nejazykových modelů | `src/providers.js:71` «const NOT_LLM = /vl\b|vision|embed|» |
| výchozí timeout `getJson` | 12 000 | ms | čas na HTTP odpověď seznamu modelů | `src/providers.js:21` «timeoutMs = 12000) {» |
| timeout seznamu FreeLLMAPI | 3 500 | ms | `GET /models` na 127.0.0.1:31415 | `src/providers.js:927` «this.headers(key), 3500);» |
| bonus ověřeného modelu | +15 | body | `PROVEN` ve skóre | `src/providers.js:1091` «if (PROVEN.test(m.id)) s += 15;» |
| malus lokálního modelu | −20 | body | ve skóre | `src/providers.js:1093` «if (m.local) s -= 20;» |
| výchozí timeout streamu | 120 000 | ms | `streamChat` bez explicitního limitu | `src/llm.js:58` «timeoutMs = 120000, firstByteMs» |
| `MAX_ATTEMPTS` | 15 | pokusy | pokusů na jeden požadavek | `src/proxy.js:17` «const MAX_ATTEMPTS = 15;» |
| `SELF_WAIT_MS` | 20 000 | ms | nejdelší čekání na uvolnění modelu | `src/proxy.js:18` «const SELF_WAIT_MS = Number(process.env.ZDARMA_SELF_WAIT_MS)» |
| `MAX_OUT` | 32 768 | tokeny | strop výstupu | `src/proxy.js:22` «const MAX_OUT = Number(process.env.ZDARMA_MAX_OUT)» |
| `DEFAULT_OUT` | 16 384 | tokeny | výstup, když klient neposlal `max_tokens` | `src/proxy.js:25` «const DEFAULT_OUT = Number(process.env.ZDARMA_DEFAULT_OUT)» |
| `HARD_CAP_TTL_MS` | 3 600 000 | ms | platnost stropu z hlášky „max tokens“ | `src/proxy.js:31` «const HARD_CAP_TTL_MS = Number(process.env.ZDARMA_CAP_TTL_MS» |
| `QUOTA_TTL_MS` | 60 000 | ms | platnost stropu z OTPM kvóty | `src/proxy.js:32` «const QUOTA_TTL_MS = Number(process.env.ZDARMA_QUOTA_TTL_MS)» |
| minimální strop | 512 | tokeny | nižší strop se neukládá | `src/proxy.js:60` «if (c < 512 || c > MAX_OUT) return;» |
| `OMNI_FIRST_MS` | 120 000 | ms | čekání OmniRoute do prvních hlaviček | `src/proxy.js:89` «const OMNI_FIRST_MS = Number(process.env.ZDARMA_OMNI_FIRST_M» |
| `OMNI_IDLE_MS` | 120 000 | ms | ticho uprostřed odpovědi OmniRoute | `src/proxy.js:90` «const OMNI_IDLE_MS = Number(process.env.ZDARMA_OMNI_IDLE_MS)» |
| `FIRST_BYTE_MS` | 45 000 | ms | čekání na první data vzdáleného modelu | `src/proxy.js:97` «const FIRST_BYTE_MS = Number(process.env.ZDARMA_FIRST_BYTE_M» |
| timeout lokálního modelu | 600 000 | ms | `timeoutMs` i `firstByteMs` | `src/proxy.js:328` «timeoutMs: model.local ? 600000 : 150000,» |
| timeout vzdáleného modelu | 150 000 | ms | `timeoutMs` | `src/proxy.js:328` «timeoutMs: model.local ? 600000 : 150000,» |
| limit doby čekání na druhý průchod | 90 000 | ms | po něm se druhý průchod nekoná | `src/proxy.js:823` «now - t0 > 90000» |
| čekání před dalším průchodem | `soon − now + 250` | ms | pauza před opakováním | `src/proxy.js:825` «setTimeout(r, soon - now + 250)» |
| limit velikosti těla | 64 MiB | bajty | nad ním HTTP 413 | `src/proxy.js:855` «raw.length > 64 * 1024 * 1024» |
| hlavička odpovědi `connection: close` | vždy | | spojení na jedno použití, zavírané nečinné spojení shazovalo dotazy na `ECONNRESET` | `src/proxy.js:844` «res.setHeader('connection', 'close');» |
| prodleva watchdogu u `viaOmni` po prvním kusu | 1 500 | ms | dotaz na call-logs OmniRoute | `src/proxy.js:424` «}, 1500);» |
| max. položek cache podpisů | 5 000 | položky | `sigCache` | `src/proxy.js:279` «if (sigCache.size > 5000)» |
| odhad tokenů | 3,2 | znaky/token | `estTokens` v proxy | `src/proxy.js:98` «const estTokens = (x) => Math.ceil(JSON.stringify(x).length» |
| rezerva okna kontextu | 1 024 | tokeny | `fits` v kandidátech | `src/proxy.js:209` «return !c || c >= estTok + 1024;» |
| `DEFAULT_PORT` (FreeLLMAPI) | 31 415 | port | 127.0.0.1 | `src/freellmGateway.js:8` «const DEFAULT_PORT = 31415;» |
| timeout kontroly FreeLLMAPI | 450 | ms | `isRunning` | `src/freellmGateway.js:30` «async function isRunning(port = DEFAULT_PORT, timeoutMs = 45» |
| čekání na start FreeLLMAPI | 8 000 | ms | `start` | `src/freellmGateway.js:85` «const deadline = Date.now() + (opts.waitMs ?? 8000);» |
| perioda kontroly FreeLLMAPI | 350 | ms | čekání ve `start` | `src/freellmGateway.js:90` «await new Promise((r) => setTimeout(r, 350));» |
| timeout validace Free-LLM Routeru | 3 500 | ms | `GET /models` | `src/chatProviders.js:58` «signal: AbortSignal.timeout(3500)» |
| `ENOUGH` průvodce | 3 | klíče | práh „dost klíčů“ | `src/wizard.js:24` «const ENOUGH = 3;» |
| `API` AI Horde | `https://aihorde.net/api/v2` | URL | základ API | `src/horde.js:7` «const API = 'https://aihorde.net/api/v2';» |
| `ANON` AI Horde | `0000000000` | klíč | anonymní klíč | `src/horde.js:8` «const ANON = '0000000000';» |
| `CLIENT` AI Horde | `Zdarma:0.9.2:unknown` | řetězec | hlavička `Client-Agent` | `src/horde.js:9` «const CLIENT = 'Zdarma:0.9.2:unknown';» |
| odhad tokenů Horde | 3,3 | znaky/token | `toks` a `buildPrompt` | `src/horde.js:47` «const toks = (s) => Math.ceil(s.length / 3.3);» |
| strop kontextu Horde | 16 384 | tokeny | `listModels` a `chat` | `src/horde.js:124` «const ctx = Math.min(16384, sorted[Math.floor((sorted.length» |
| výchozí kontext/délka Horde | 4 096 / 512 | tokeny | když chybí | `src/horde.js:141` «const C = Math.min(ctx || 4096, 16384);» |
| strop délky odpovědi Horde | 1 024 | tokeny | `L` | `src/horde.js:142` «const L = Math.min(maxLen || 512, 1024, Math.floor(C / 2));» |
| rezerva promptu Horde | 256 / 64 | tokeny | `budget` | `src/horde.js:54` «const budget = Math.max(256, ctx - maxLen - 64);» |
| timeout úlohy Horde | 240 000 | ms | `chat` | `src/horde.js:140` «timeoutMs = 240000, queueTimeoutMs = 60000» |
| limit fronty bez klíče | 60 000 | ms | `queueTimeoutMs` | `src/horde.js:140` «timeoutMs = 240000, queueTimeoutMs = 60000» |
| perioda dotazu na stav Horde | 2 500 | ms | `chat` | `src/horde.js:156` «await new Promise((r) => setTimeout(r, 2500));» |
| `LIMITS.same` | 2 | volání | stejný prompt znovu | `src/guard/webai.mjs:10` «const LIMITS = { same: 2, note: 6, stop: 12 };» |
| `LIMITS.note` | 6 | volání | poznámka guardu | `src/guard/webai.mjs:10` «const LIMITS = { same: 2, note: 6, stop: 12 };» |
| `LIMITS.stop` | 12 | volání | 13. volání se blokuje | `src/guard/webai.mjs:10` «const LIMITS = { same: 2, note: 6, stop: 12 };» |
| timeout Web AI | 150 000 | ms | `fetch` na `/ask` | `src/guard/webai.mjs:62` «AbortSignal.timeout(150000),» |
| `VERSION` REA | 7.0.0 | verze | `rea-agents` | `src/rea.js:12` «const VERSION = '7.0.0';» |
| čekání `ensure` REA | 80 | s | `?wait=80` | `src/rea.js:47` «fetch(base + '/ensure?wait=80')» |
| návratový kód „zkuste znovu“ | 75 | kód | `process.exit(75)` | `src/rea.js:49` «process.exit(75)» |
| timeout instalace npm REA | 20 × 60 000 | ms | `setTimeout` | `src/rea.js:101` «}, 20 * 60000);» |
| timeout `--version` REA | 60 000 | ms | `spawnSync` | `src/rea.js:106` «timeout: 60000 })» |
| `MAX_TRACE_BYTES` | 8 388 608 | bajty | rotace `requests.jsonl` | `src/diagnostics.js:9` «const MAX_TRACE_BYTES = 8 * 1024 * 1024;» |
| práh pomalého modelu | 40 000 | ms | medián v upozornění | `src/diagnostics.js:251` «s.medianMs > 40000» |
| podíl chyb pro upozornění | 0,5 z ≥ 3 požadavků | poměr | `findings` | `src/diagnostics.js:250` «s.failed / s.requests >= 0.5» |
| práh velké relace | 2 000 000 | tokeny | `tokensIn` | `src/diagnostics.js:255` «(se.tokensIn || 0) > 2e6» |
| práh velké DB | 300 MiB | bajty | upozornění | `src/diagnostics.js:259` «300 * 1024 * 1024» |
| `CONTROL` Strata | 0.1.100 | verze | kontrola `--version` | `src/localStrata.js:15` «const CONTROL = '0.1.100'» |
| výchozí kontext Strata | 16 384 | tokeny | `DEFAULTS` | `src/localStrata.js:28` «const DEFAULTS = { family: 'qwen4-35b-a3b'» |
| čekání na model Strata | 20 × 500 | pokusy × ms | po startu | `src/localStrata.js:184` «attempt < 20 && !id; attempt++» |
| perioda čekání Strata | 500 | ms | `setTimeout` | `src/localStrata.js:186` «if (!id) await new Promise(resolve => setTimeout(resolve, 50» |
| timeout tar Strata | 120 000 | ms | rozbalení | `src/localStrata.js:113` «await execute('tar.exe', ['-xf', archive, '-C', stage], { wi» |
| timeout plánu Strata | 120 000 | ms | `--plan` | `src/localStrata.js:161` «'--plan'], key, 120000)» |
| timeout startu Strata | 6 × 3 600 000 | ms | `--save-preset` | `src/localStrata.js:182` «p.key, 6 * 3600000);» |
| timeout stopu Strata | 45 000 | ms | `--stop` | `src/localStrata.js:199` «current.key, 45000);» |
| timeout kontroly modelu Strata | 2 000 | ms | `modelAt` | `src/localStrata.js:147` «signal: AbortSignal.timeout(2000),» |
| timeout OpenCode k Strata | 15 min | ms | `timeout` v konfiguraci | `src/localStrata.js:218` «timeout: 15 * 60000» |
| strop výstupu Strata | min(8 192, kontext/4) | tokeny | v konfiguraci | `src/localStrata.js:222` «Math.min(8192, Math.floor(value.options.context / 4))» |
| `MAX_CATALOG_BYTES` | 524 288 | bajty | katalog Qwen | `src/localQwen.js:5` «const MAX_CATALOG_BYTES = 512 * 1024;» |
| `MAX_CONTEXT_BYTES` | 16 384 | bajty | kontext Qwen | `src/localQwen.js:6` «const MAX_CONTEXT_BYTES = 16 * 1024;» |
| `MAX_CONTEXT_PAIRS` | 3 | dvojice | historie Qwen | `src/localQwen.js:7` «const MAX_CONTEXT_PAIRS = 3;» |
| `MAX_RESPONSE_BYTES` | 262 144 | bajty | odpověď Qwen | `src/localQwen.js:8` «const MAX_RESPONSE_BYTES = 256 * 1024;» |
| `DEFAULT_OUTPUT_TOKENS` | 1 024 | tokeny | výstup Qwen | `src/localQwen.js:9` «const DEFAULT_OUTPUT_TOKENS = 1024;» |
| `LONG_OUTPUT_TOKENS` | 4 096 | tokeny | dlouhá odpověď Qwen | `src/localQwen.js:10` «const LONG_OUTPUT_TOKENS = 4096;» |
| timeout kontroly Qwen | 2 000 | ms | `checkLocalQwen` | `src/localQwen.js:76` «timeoutMs = 2000 }» |
| timeout katalogu Qwen | 2 000 | ms | `AbortSignal.any` | `src/localQwen.js:127` «AbortSignal.timeout(2000)]);» |
| timeout požadavku Qwen | 90 000 | ms | `requestTimeoutMs` | `src/localQwenPresets.js:14` «requestTimeoutMs: 90000» |
| `MAX_CHARS` shrnutí | 7 000 | znaky | cíl délky | `src/localSummary.js:16` «const MAX_CHARS = 7000;» |
| horní mez shrnutí | 8 500 | znaky | `MAX_CHARS + 1500` | `src/localSummary.js:296` «return out.slice(0, MAX_CHARS + 1500);» |
| poslední poznámky agenta | 4 | poznámky | `nextStep` | `src/localSummary.js:189` «const cutoff = Math.max(noteFloor, notes.length - 4);» |
| limit „aktivní“ poznámky | 450 | znaky | `clip` | `src/localSummary.js:245` «f.notes.slice(-2).map((n) => clip(n, 450))» |
| timeout RPC trezoru | 15 000 | ms | `fetch` | `src/keyVault.js:66` «AbortSignal.timeout(15000),» |
| znaky kódu trezoru | 20 (100 bitů) | znaky | Crockford base32 | `src/keyVault.js:18` «const b = crypto.randomBytes(13);» |
| parametry scrypt | N = 2^15, r 8, p 1, 64 B | — | odvození z kódu | `src/keyVault.js:39` «crypto.scryptSync(c, 'czek-ai-key-vault-v1', 64» |
| hloubka hledání repozitáře | 3 | úrovně | `findRepoFile` | `src/keysync.js:99` «const f = walk(r, 3);» |
| port závodní proxy | 20 139 | port | výchozí, `CZEK_RACE_PORT` | `src/main.js:448` «const RACE_PORT = Number(process.env.CZEK_RACE_PORT) || 2013» |
| výchozí port proxy | 4 545 | port | `proxyPort` | `src/main.js:281` «proxyPort: 4545,» |
| odklad startu FreeLLMAPI | 800 | ms | `setTimeout` | `src/main.js:4750` «setTimeout(() => freellmGateway.start» |
| mezipaměť registru | 600 000 | ms | platnost `list()` | `src/agent.js:71` «10 * 60 * 1000» |
| `waitMs` registru | 2 500 | ms | čekání na poskytovatele se starým seznamem | `src/agent.js:28` «ZDARMA_LIST_WAIT_MS ?? opts.waitMs ?? 2500» |
| pauza `rate` | 60 000 | ms | `cooldownFor` | `src/agent.js:494` «case 'rate': base = 60_000;» |
| pauza `quota` | 3 600 000 | ms | `cooldownFor` | `src/agent.js:495` «case 'quota': base = 60 * 60_000;» |
| pauza `auth`, `not_found` | 86 400 000 | ms | `cooldownFor` | `src/agent.js:496` «base = 24 * 60 * 60_000;» |
| pauza `too_large` | 1 800 000 | ms | `cooldownFor` | `src/agent.js:497` «case 'too_large': base = 30 * 60_000;» |
| pauza `server`, `network` | 120 000 | ms | `cooldownFor` | `src/agent.js:498` «base = 2 * 60_000; break;» |
| pauza `timeout` | 900 000 | ms | `cooldownFor` | `src/agent.js:500` «case 'timeout': base = 15 * 60_000;» |
| pauza ostatní | 300 000 | ms | `cooldownFor` | `src/agent.js:501` «default: base = 5 * 60_000;» |
| strop `Retry-After` | 86 400 | s | horní mez z hlavičky | `src/agent.js:504` «24 * 3600) * 1000» |
| prodleva synchronizace trezoru | 2 500 | ms | po změně klíčů | `src/main.js:3736` «runVaultSync('změna klíčů')» |
| kontrola klíčů | 2, pak každých 30 | min | `runKeyHealth` | `src/main.js:3719` «runKeyHealth(idleChecks().keys()), 2 * 60e3» |
| timeout stažení Strata | 900 000 | ms | `download` | `src/releaseUpdate.js:136` «AbortSignal.timeout(15 * 60000)» |
| `chunkTimeout` provideru `zdarma` | 600 000 | ms | konfigurace OpenCode | `src/opencode.js:346` «chunkTimeout: 600000,» |

---

## 10. Vypínače a proměnné prostředí

| proměnná nebo nastavení | efekt | kotva |
|---|---|---|
| `settings.proxy === false` | proxy se nespustí | `src/main.js:1123` «if (settings.proxy === false) return proxyStatus();» |
| `settings.proxyPort` | port proxy (výchozí 4545) | `src/main.js:1124` «const port = Number(settings.proxyPort) || DEFAULTS.proxyPor» |
| `settings.fallback === false` | bez přepadu na další model; první kandidát (mimo `auto` a `auto-unfiltered`) jde i přes chlazení | `src/proxy.js:709` «settings.fallback === false)) && p && p.enabled) break;» |
| `settings.reasoningEffort` | `'off'` nebo nepravda = bez přidání `reasoning_effort` | `src/proxy.js:642` «if (effort && effort !== 'off' && tools && DEEP_TIERS.has(re» |
| `ZDARMA_SELF_WAIT_MS` | čekání na uvolnění modelu (20 s) | `src/proxy.js:18` «const SELF_WAIT_MS = Number(process.env.ZDARMA_SELF_WAIT_MS)» |
| `ZDARMA_MAX_OUT` | strop výstupu (32 768) | `src/proxy.js:22` «const MAX_OUT = Number(process.env.ZDARMA_MAX_OUT) || 32768;» |
| `ZDARMA_DEFAULT_OUT` | výchozí výstup (16 384) | `src/proxy.js:25` «const DEFAULT_OUT = Number(process.env.ZDARMA_DEFAULT_OUT) |» |
| `ZDARMA_ADAPT_OUT=0` | vypne učení stropů z hlášek | `src/proxy.js:30` «const ADAPT_OUT = process.env.ZDARMA_ADAPT_OUT !== '0';» |
| `ZDARMA_CAP_TTL_MS` | platnost tvrdého stropu (60 min) | `src/proxy.js:31` «const HARD_CAP_TTL_MS = Number(process.env.ZDARMA_CAP_TTL_MS» |
| `ZDARMA_QUOTA_TTL_MS` | platnost stropu z kvóty (60 s) | `src/proxy.js:32` «const QUOTA_TTL_MS = Number(process.env.ZDARMA_QUOTA_TTL_MS)» |
| `ZDARMA_OMNI_FIRST_MS` | čekání OmniRoute do prvních dat (120 s) | `src/proxy.js:89` «const OMNI_FIRST_MS = Number(process.env.ZDARMA_OMNI_FIRST_M» |
| `ZDARMA_OMNI_IDLE_MS` | ticho uprostřed odpovědi OmniRoute (120 s) | `src/proxy.js:90` «const OMNI_IDLE_MS = Number(process.env.ZDARMA_OMNI_IDLE_MS)» |
| `ZDARMA_FIRST_BYTE_MS` | čekání na první data od vzdáleného modelu (45 s) | `src/proxy.js:97` «const FIRST_BYTE_MS = Number(process.env.ZDARMA_FIRST_BYTE_M» |
| `CZEK_FREELLM_BIN` | cesta k binárce FreeLLMAPI | `src/freellmGateway.js:14` «if (process.env.CZEK_FREELLM_BIN) list.push» |
| `CZEK_PUTER_CHAT_KEY` | klíč Puter pro chat (env) | `src/chatProviders.js:9` «keyEnv: 'CZEK_PUTER_CHAT_KEY',» |
| `CZEK_FREE_LLM_ROUTER_KEY` | klíč Free-LLM Routeru pro chat (env) | `src/chatProviders.js:22` «keyEnv: 'CZEK_FREE_LLM_ROUTER_KEY',» |
| `CZEK_STRATA_LOCAL_KEY` | klíč lokální Strata (env) | `src/localStrata.js:14` «const KEY_ENV = 'CZEK_STRATA_LOCAL_KEY';» |
| `CZEK_VAULT_URL`, `CZEK_VAULT_KEY` | adresa a veřejný klíč trezoru (testy) | `src/keyVault.js:11` «const URL = () => process.env.CZEK_VAULT_URL» |
| `CZEK_WEBAIL_URL` | zapne nástroj web_ai v guardu (jen když je nastaveno) | `src/guard/webai.mjs:49` «const url = (o.webaiUrl || (() => process.env.CZEK_WEBAIL_UR» |
| `ZDARMA_REA_NODE` | cesta k Node pro REA | `src/rea.js:34` «for (const c of [process.env.ZDARMA_REA_NODE, ...portable, '» |
| `CZEK_RACE_PORT` | port závodní proxy (testy; výchozí 20139) | `src/main.js:448` «const RACE_PORT = Number(process.env.CZEK_RACE_PORT) || 2013» |
| `ZDARMA_LIST_WAIT_MS` | čekání registru na pomalého poskytovatele (2500 ms) | `src/agent.js:28` «process.env.ZDARMA_LIST_WAIT_MS» |
| `<ID>_API_KEY` | klíč poskytovatele, když není v nastavení | `src/agent.js:42` «${p.id.toUpperCase()}_API_KEY» |
| `ZDARMA_SUMMARY=model` | shrnutí historie dělá model | `src/race.js:616` «process.env.ZDARMA_SUMMARY !== 'model'» |
| `CZEK_LESSONS=0` | bez poučení a bez snížené úrovně přemýšlení | `src/lessons.js:8` «process.env.CZEK_LESSONS === '0'» |
| `CZEK_EVIDENCE_FILE` | jiný soubor měření pro `PROVEN` | `src/evidence.js:238` «process.env.CZEK_EVIDENCE_FILE» |
| `CZEK_KEYS_FILE`, `--keys-file=` | cesta k souboru klíčů | `src/main.js:3819` «process.env.CZEK_KEYS_FILE» |
| `ZDARMA_USER_DATA` | testovací profil: nehledá soubor klíčů, trezor jen s `CZEK_VAULT_URL` | `src/main.js:3732` «const vaultAllowed = () =>» |
| `ZDARMA_SKIP_NET` | stav FreeLLMAPI bez dotazu na síť | `src/main.js:3589` «offline: !!process.env.ZDARMA_SKIP_NET» |
| `XDG_DATA_HOME` | složka dat OpenCode (`auth.json`, `opencode.db`) | `src/main.js:3687` «process.env.XDG_DATA_HOME» |
| `ZDARMA_TEST_PLUGIN_URL` | testy: adresa pro plugin | `src/main.js:1745` «process.env.ZDARMA_TEST_PLUGIN_URL» |
| `ZDARMA_TEST_MODEL_URL` | testy: adresa vlastních dotazů appky | `src/main.js:2928` «process.env.ZDARMA_TEST_MODEL_URL» |
| `settings.ocDirectProviders === true` | neskrývat v OpenCode poskytovatele, které má appka | `src/main.js:1752` «routed: settings.ocDirectProviders === true» |
| `settings.fastStart === false` | bez rychlého startu | `src/main.js:751` «settings.fastStart !== false» |
| `settings.rea === false` | bez příkazu `rea` | `src/main.js:710` «if (settings.rea !== false)» |

## Zkouška vloženého klíče

`testProvider(id)` (`src/main.js`) pošle klíčem jeden malý dotaz (až 3 modely po 25 s) a `keyVerdict` (`src/keyTest.js`) výsledek přeloží: `ok`, `bad` (služba klíč neuznala), `refused` (403 z jiného důvodu), `limit` (klíč platí, limit je vyčerpaný), `paid`, `down`, `nomodel`, `other`. Používá ho průvodce klíči i Nastavení → Připojení: po uložení klíče se zkouška spustí sama (`keyTest` v `src/panelMain.js`) a výsledek se změní jen v řádku dané služby, ať se nesmaže klíč rozepsaný u jiné. Odkaz, e-mail nebo kus klíče se neuloží, klíč jiné služby (podle předpony) se uloží k ní. Neplatný klíč z pravidelné kontroly OmniRoute (`keyHealth`) má v řádku červenou tečku. Seznam modelů: vadné položky zahodí `tidy` v `src/providers.js`, ať nespadne celý poskytovatel. Test: `test/key-test.js` (52 poskytovatelů × 6 podvržených odpovědí; hlídá i to, že klíč odejde jen na adresy své služby).
