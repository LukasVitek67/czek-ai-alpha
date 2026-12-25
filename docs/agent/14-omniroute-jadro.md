# OmniRoute 3.8.53: cesta požadavku na model

Tato kapitola popisuje, co kód OmniRoute 3.8.53 dělá s jedním požadavkem `POST /v1/chat/completions` od příjmu po odpověď. Vstupem je HTTP tělo v OpenAI formátu (nebo jiném podporovaném formátu). Nejprve se ověří tělo a API klíč, pak se rozliší model nebo combo, vybere se účet (connection), projde se brána pauz a jističe a požadavek se přeloží do formátu cílového providera. Dál se volá executor, výsledek se buď streamuje, nebo čte celý, a chyby se klasifikují do cooldownů a záznamů. Všechny hodnoty jsou z OmniRoute zdrojáků ve verzi 3.8.53 přibalené v czek-ai (`or:` kotvy) a odpovídají stavu v tomto repozitáři.

Vstup: HTTP požadavek na `/v1/chat/completions` přijatý OmniRoute serverem spuštěným czek-ai (viz `src/omniroute.js:375`).
Výstup: `Response` (JSON nebo SSE) pro klienta, záznam `call_logs`/usage a změny stavu účtů a modelů (cooldowny, zámky, breaker).

Sousední kapitoly: `02-konfigurace.md` (nastavení czek-ai), `03-okno-a-odeslani.md` (odeslání zpráv z UI), `11-omniroute-plugin.md` (plugin OpenCode), `12-zavod-modelu.md` (závod modelů před OmniRoute), `13-tierlisty-a-sync.md` (vytváření comb), `15-poskytovatele-a-zaloha.md`, `16-zaznamy-a-monitor.md`.

## 1. Mapa vrstev

| Vrstva | Soubor | Úloha |
|---|---|---|
| Vstupní handler | `or:src/sse/handlers/chat.ts` | `handleChatImplementation`, výběr combo/modelu, retry smyčka účtů |
| Jádro požadavku | `or:open-sse/handlers/chatCore.ts` | `handleChatCoreInner`: komprese, překlad, dispatch, odpověď |
| Combo | `or:open-sse/services/combo.ts`, `or:open-sse/services/combo/*` | `handleComboChat`, strategie, cíle |
| Dispatch na executor | `or:open-sse/handlers/chatCore/executeProviderRequest.ts` | semafory, rate limit, volání executoru, dedup, stream recovery |
| Překlad formátu | `or:open-sse/translator/index.ts` | `translateRequest` |
| Registr strategií | `or:open-sse/services/combo/strategyRegistry.ts` | traity strategií (tabulka) |

## 2. Příjem a předběžné kontroly (`handleChatImplementation`)

Pořadí kroků v `handleChatImplementation` (`or:src/sse/handlers/chat.ts:375`):

1. Peer odmítnutí: `rejectPeerRequest(request?.headers, log.warn, errorResponse)`, vrací odpověď jen při zamítnutí (`or:src/sse/handlers/chat.ts:383` «const peerRejection = rejectPeerRequest(»).
2. Vytvoří se `RequestTelemetry`. Pokud `checkConnectionCapacity()` vrátí `shouldReject`, vrátí se jeho odpověď (`or:src/sse/handlers/chat.ts:390` «const backpressure = checkConnectionCapacity();»).
3. Parse těla přes `resolveChatRequestBody`. Chyba parsování → `400 "Invalid JSON body"` (`or:src/sse/handlers/chat.ts:402` «log.warn("CHAT", "Invalid JSON body");»).
4. `rejectPayload`, pak se z kopie těla smažou interní pole, která smí nastavit jen server: `_omnirouteReasoningRule`, `_omnirouteReasoningRouteTrace`, `_omniroutePreviousResponseResumed` (`or:src/sse/handlers/chat.ts:418` «delete body._omnirouteReasoningRule;»).
5. `sourceFormat = detectFormatFromUrl(body, request.url)` (`or:src/sse/handlers/chat.ts:423` «const sourceFormat = detectFormatFromUrl(»).
6. Validace zpráv (vše `400`, typ `HTTP_STATUS.BAD_REQUEST`):
   - `messages` přítomno a není pole → `"messages: Expected array"` (`or:src/sse/handlers/chat.ts:438` «errorResponse(HTTP_STATUS.BAD_REQUEST, "messages: Expected array")»).
   - prázdné pole → `"messages: at least one message is required"` (`or:src/sse/handlers/chat.ts:450` «"messages: at least one message is required"»).
   - položka není objekt nebo je pole → `"messages: Expected array of objects"` (`or:src/sse/handlers/chat.ts:470` «"messages: Expected array of objects"»).
   - chybí `messages` i `input` a formát není `antigravity` → `"messages: Expected array, received undefined"` (`or:src/sse/handlers/chat.ts:484` «"messages: Expected array, received undefined"»).
7. `model` nesmí být jiný typ než string (kromě `null`/`undefined`). Chyba: `"model: Expected string, received <typ>"` (`or:src/sse/handlers/chat.ts:507` «`model: Expected string, received ${Array.isArray(rawModel)»).
8. Rozsahy parametrů (`or:src/sse/handlers/chat.ts:537`–`558`):
   - `temperature`: číslo, `0 ≤ t ≤ 2` → jinak `"temperature: must be between 0 and 2"`. Řádek `or:src/sse/handlers/chat.ts:540` «return badParam("temperature", "must be between 0 and 2");».
   - `top_p`: číslo, `0 ≤ p ≤ 1` (`or:src/sse/handlers/chat.ts:548` «return badParam("top_p", "must be between 0 and 1");»).
   - `max_tokens`: celé číslo `≥ 1` (`or:src/sse/handlers/chat.ts:553` «return badParam("max_tokens", "must be a positive integer");»).
   - `n`: celé číslo `≥ 1` (`or:src/sse/handlers/chat.ts:558` «return badParam("n", "must be a positive integer");»).
9. `Accept: text/event-stream` s vynechaným `stream` přepne na `stream: true` přes `acceptHeaderForcesStream` (`or:src/sse/handlers/chat.ts:571` «if (acceptHeaderForcesStream(acceptHeader, body.stream)) {»). Explicitní `stream` v těle vyhrává.
10. Alias `no-think/` přes `applyNoThinkingAlias` (`or:src/sse/handlers/chat.ts:586` «const noThinking = applyNoThinkingAlias(body, {»). Pro cestu obsahující `/messages` se zapíná `claudeFormat`.
11. Výběr modelu:
    - `resolveRoutingModel(request, body, await resolveApiKeyForcedModel(request, log))` (`or:src/sse/handlers/chat.ts:597` «let modelStr = resolveRoutingModel(request, body,»). Přednost: model vynucený klíčem přepisuje hlavičku `X-Route-Model` i `body.model`; hlavička přepisuje `body.model` (podle komentáře nad řádkem).
    - Pokud přesný combo název neexistuje, odstraní se kontextová přípona (`stripContextWindowSuffix`, `or:src/sse/handlers/chat.ts:603` «modelStr = stripContextWindowSuffix(modelStr) || modelStr;»).
    - cc alias `claude/…` (`or:src/sse/handlers/chat.ts:614` «const ccAliasStrip = await resolveCcDiscoveryAliasStrip(modelStr);»).
    - `extractReasoningIntent(modelStr, body)` se volá před routingem (`or:src/sse/handlers/chat.ts:622`), aby pravidla vždy viděla vstupní záměr.
    - `normalizeReasoningRequest(body)` (`or:src/sse/handlers/chat.ts:627`).
12. Chybí model → `400 "Missing model"` (`or:src/sse/handlers/chat.ts:662` «errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing model")»).
13. Modely jen pro generování obrázků na chat endpointu → `400` s textem „is an image-generation model and cannot be used on /v1/chat/completions“ (`or:src/sse/handlers/chat.ts:689`). Výjimka: přesný název uloženého comba (`isExactStoredCombo`, `or:src/sse/handlers/chat.ts:683`).
14. Neshoda koncového bodu (`getRequestedModelEndpointMismatch(modelStr, "chat")`) → `400` (`or:src/sse/handlers/chat.ts:704` «const endpointMismatch = await getRequestedModelEndpointMismatch(»).
15. Identita relace: `externalSessionId` z hlavičky, jinak `generateStableSessionId(body)`; `sessionAffinityKey = extractSessionAffinityKey(body, headers) || sessionId`; připojená hlavička `x-omniroute-connection` je `requestedConnectionId` (`or:src/sse/handlers/chat.ts:717`–`720`). `touchSession(sessionId)` (`or:src/sse/handlers/chat.ts:722`).
16. Politika klíče: `enforceApiKeyPolicy(request, modelStr, DEFER_METERED_BUDGET)` s `{ meteredBudget: "defer-to-candidate" }` (`or:src/sse/handlers/chat.ts:301` «const DEFER_METERED_BUDGET =»; volání `or:src/sse/handlers/chat.ts:727`). Odmítnutí se vrací beze změny.
17. Exkluzivní lease klíče (`isExclusiveLeaseManagedKey`) → validace a `ManagedLeaseDispatchContext` (`or:src/sse/handlers/chat.ts:744`).
18. Rekonstrukce `previous_response_id` (`or:src/sse/handlers/chat.ts:782`–`816`). Běží, pokud:
    - `responsesPreviousResponseIdMode` není `"preserve"`,
    - model není ChatGPT Web Codex,
    - `sourceFormat === FORMATS.OPENAI_RESPONSES` a `previous_response_id` je string.
    Uloženy stav se nenajde → `previousResponseNotFoundRejection`. Jinak `input = [...stored.input, ...stored.output, ...deltaInput]`, pole `previous_response_id` se smaže a nastaví se `_omniroutePreviousResponseResumed = true` (`or:src/sse/handlers/chat.ts:811` «body = { ...body, input: [...stored.input, ...stored.output, ...deltaInput] };»). Rekonstrukce se zapisuje do DB jen při `detailedLoggingEnabled`.
19. Admise: `admissionContext.acquire(apiKeyInfo?.id, { signal }, body)` (`or:src/sse/handlers/chat.ts:818`). Odmítnutí se loguje a vrací.
20. Pre-call guardrails: `guardrailRegistry.runPreCallHooks` (`or:src/sse/handlers/chat.ts:847`). Blokace → `400`, text z guardrailu, bez něj `"Request rejected: suspicious content detected"` (`or:src/sse/handlers/chat.ts:870`).
21. Sledování konverzace: `resolveConversationId` (`or:src/sse/handlers/chat.ts:912`). Chyba se jen loguje, požadavek pokračuje bez ní.
22. Limit aktivních relací klíče (`apiKeyInfo.maxSessions`, 0 = bez limitu) → `HTTP_STATUS.RATE_LIMITED` (`or:src/sse/handlers/chat.ts:940`).
23. Pre-request hooky: `runHooks(hookContext)` (`or:src/sse/handlers/chat.ts:964`). Hook může změnit model nebo vrátit přímou odpověď.
24. Task-aware routing jen při `getTaskRoutingConfig().enabled` (`or:src/sse/handlers/chat.ts:992`).
25. Web-search routing: jen pokud `hasNativeWebSearchTool(body)` (`or:src/sse/handlers/chat.ts:1014`).
26. Reasoning routing (`applyReasoningRouting`, `or:src/sse/handlers/chat.ts:1031`), auto routing (`resolveAutoRoutingState`, `or:src/sse/handlers/chat.ts:1045`).
27. Hledání comba: `getComboForModel(resolvedModelStr)` (`or:src/sse/handlers/chat.ts:1050`). Pokud nic, a název začíná `auto/`, zkusí se kandidáti `auto/best-<suffix>` a potom `auto/<suffix>` (`or:src/sse/handlers/chat.ts:1057`).
28. Combo: `handleComboChat({...})` (`or:src/sse/handlers/chat.ts:1198`). Výsledek se zkontroluje. Pokud je `502` nebo `503` a `settings.globalFallbackModel` není prázdný, spustí se jednorázově `handleSingleModelChat` s tímto modelem (`or:src/sse/handlers/chat.ts:1312`–`1314` «[502, 503].includes(response.status)»).
29. Bez comba: pokud prefix před `/` odpovídá combo jménu, uloží se `routingComboId` (`or:src/sse/handlers/chat.ts:1410`). Pak `handleSingleModelChat` (`or:src/sse/handlers/chat.ts:1417`).

Všechny odpovědi se na konci obalí hlavičkami: `withSessionHeader`, `withCorrelationId`, `withConversationId`, `withModalityBridgeHeader` (`or:src/sse/handlers/chat.ts:1392`–`1398`).

Globální cache combo seznamu: TTL 10 s a verze cache (`or:src/sse/handlers/chat.ts:300` «const COMBOS_CACHE_TTL_MS = 10_000;»). Při změně verze combo záznamů se cache přeskočí (komentář #3147 v `or:src/sse/handlers/chat.ts:334`).

## 3. Combo (`handleComboChat`)

### 3.1 Vstup do comba a příprava

`handleComboChat` `or:open-sse/services/combo.ts:768` «export async function handleComboChat(» přidělí `invocationId` (z voleb, z comba nebo nový), volitelně obalí běh latchem bezpečnostních zastavení (`PROVIDER_SAFETY_STOPS_TERMINAL`), po dokončení nastaví hlavičku `or:open-sse/services/combo.ts:785` «response.headers.set("X-OmniRoute-Combo-Trace"» a uzavře trace.

Strategie se normalizuje takto: `or:open-sse/services/combo/comboSetup.ts:81` «normalizeRoutingStrategy(combo.strategy || "priority")». Funkce `or:src/shared/constants/routingStrategies.ts:68` «export function normalizeRoutingStrategy» vrací `"priority"` pro neřetězec i neznámou hodnotu, ostatní ořízne (`trim`), převede na malá písmena a mapuje aliasy `usage` → `least-used`, `context` → `context-optimized`, `weekly-reset` a `reset-window-order` → `reset-window`.

Příprava (`phaseComboSetup`):
- Pin modelu jen při `combo.context_cache_protection`: session id je `relayOptions.sessionId`, jinak `deriveComboSessionKey(body)`; poslední model relace přepíše `body.model` a stane se `pinnedModel`.
- Aplikuje se middleware comba (`system_message`, `tool_filter_regex`).
- `clientRequestedStream = body.stream === true`.
- Výchozí timeout cíle určí `resolveComboTargetTimeoutMsForCombo` (kapitola 3.5).

`handleComboChatInner` pak postupuje v tomto pořadí a první použitelná větev běh ukončí: pinned model (`tryPinnedModelDispatch`), fúze (`tryFusionDispatch`), chaos (`dispatchChaosFromCombo`), pipeline (`tryPipelineDispatch`), runtime jednotky vnořených comb (`tryRuntimeUnitDispatch`), nativní Codex pin (jen pro klientem spravovaný Responses kontext). Pokud má strategie `usesRoundRobinLoop` a není nativní pin, běží `handleRoundRobinCombo` (kapitola 3.6). Jinak:

- `maxRetries = config.maxRetries ?? 1` (pokusy na stejném cíli navíc), `maxSetRetries = pin ? 0 : (config.maxSetRetries ?? 0)`, `setRetryDelayMs` výchozí 2 000 ms.
- `resolveComboTargetPipeline` (kapitola 3.3). Prázdný seznam cílů: zapíše selhání comba a vrátí `404` se zprávou `"Combo has no executable targets"`, kód `model_not_found`, typ `invalid_request_error`.
- Spustí se shadow routing, pro `quota-share` se vezme slot souběhu (`queueTimeoutMs ?? 30000`).
- `dispatchWithCooldownRetry` (kapitola 3.4).

### 3.2 Strategie

Výchozí traity `or:open-sse/services/combo/strategyRegistry.ts:89` «export const DEFAULT_STRATEGY_TRAITS» jsou: řazení `declared`, bez prelude, bez round-robin smyčky, bez vážených kroků, bez sticky pinu, bez pre-screenu, `promptCacheAffinityScope: global`, brána kvótového prahu zapnutá, bez inflight rezervace. Registr `or:open-sse/services/combo/strategyRegistry.ts:184` «export const COMBO_STRATEGY_REGISTRY» přepisuje: `priority` (respektuje fallback-only cíle, sticky respektuje deklarované pořadí, pre-screen cílů, chrání první cíl, scope `model`), `weighted` (vážené kroky, sticky), `round-robin` (vlastní smyčka), `context-relay`, `fill-first`, `auto` (smart pipeline, bez kvótové brány), `cache-optimized`, `fusion` a `pipeline` (prelude), interní `quota-share` (slot souběhu).

Řazení (`applyStrategyOrdering`):

| Strategie | Pořadí cílů |
|---|---|
| `priority`, `fill-first`, neznámé | beze změny (deklarované pořadí) |
| `lkgp` | cíl z posledního úspěchu (`getLKGP`, shoda provider + connectionId, jinak provider nebo prefix modelu) na začátek |
| `strict-random` | balíček `combo:<jméno>`, vybraný cíl první, zbytek zamíchán |
| `random` | zamíchání |
| `p2c` | ze dvou náhodných cílů vyhrává vyšší skóre `successRate/100` (výchozí 0,5) + `1/log10(avgLatency+10)` (výchozí 0,25), minus 0,25 při `HALF_OPEN`; `OPEN` má `-Infinity`; vítěz je první |
| `least-used` | vzestupně podle počtu požadavků cíle; bez metrik beze změny |
| `cost-optimized` | vzestupně podle ceny vstupu (neznámá = nekonečno); při `config.manifestRouting === true` navíc manifest routing |
| `reset-aware`, `reset-window`, `headroom`, `quota-weighted` | řazení podle kvót (`quotaStrategies.ts`) |
| `context-optimized` | největší kontext první |
| `cache-optimized` | afinita prompt cache |
| `quota-share` | DRR + P2C (`selectQuotaShareTarget`) |

### 3.3 Sestavení seznamu cílů

`resolveComboTargetPipeline` provede v tomto pořadí: rozvinutí zástupných znaků; u `weighted` výběr (vyřazuje cíle s `OPEN` jističem, cooldownem providera, zámkem modelu, vyčerpaným free tierem Alibaba a nedostupným modelem; všechny vyřazené → `503` s `Retry-After`); vnořená comba do hloubky `maxComboDepth`; routing podle tagů požadavku; rozvinutí cílů na jednotlivá připojení; prázdný seznam → cooling-down odpověď; smart pipeline (`auto` nebo `config.pipeline_enabled`); řazení podle strategie; kontinuita (sticky relace, pokud ji nevypíná `disableSessionStickiness` nebo uplatněná afinita `cache-optimized`); řazení podle eval skóre; filtr kompatibility požadavku (nic nezbude → `400` kód `capability_mismatch`; `compatFilterFailOpen === true` filtr obchází); požadavky na kontext (nic nezbude → `404` `model_not_found`); task-aware řazení pro strategie `smart`, `task`, `task-aware`, `task_aware`, `auto`; afinita prompt cache (`settings.promptCacheAffinityEnabled !== false`); převod inflight rezervace; jen u `priority` pre-screen cílů (souběžnost 5).

### 3.4 Smyčka pokusů (`dispatchWithCooldownRetry`)

Vnější smyčka opakuje celou sadu `0..maxSetRetries`. Mezi sadami čeká `max(1, setRetryDelayMs)`; přerušení klientem vrací `499 "Client disconnected"`. Trvale vyčerpané providery se mezi sadami přenášejí, přechodné se mažou.

- Pojistný časovač celé smyčky je `comboTimeoutMs`, jinak `or:open-sse/services/combo/comboPredicates.ts:58` «export const COMBO_LOOP_SAFETY_TIMEOUT_MS = 10 * 60». Vypršení vrací `504` kód `COMBO_TIMEOUT`, typ `server_error`, se zprávou `Combo global timeout (<ms>ms) without a terminal response`.
- Cíle se zkouší postupně. Odpověď `ok` ukončí combo. I neúspěšná odpověď, kterou cíl vrátí jako konečnou, ukončí combo.
- Výjimka tasku → `502 "Combo target failed with an unexpected error"`.
- Hedging (druhý souběžný cíl) běží jen při `zeroLatencyOptimizationsEnabled === true`, `config.hedging`, těle do `or:open-sse/services/combo/comboAttemptLoop.ts:76` «const HEDGE_MAX_BODY_BYTES = 256 * 1024;» a bez chráněného prvního cíle; zpoždění `hedgeDelayMs` výchozí 500 ms. Poražení se ruší s důvodem `hedge-cancelled`.
- Tři po sobě jdoucí chyby modelu se stavem 400 a stejným textem (`or:open-sse/services/combo/comboPredicates.ts:146` «export const IDENTICAL_MODEL_ERROR_STREAK = 3;») smyčku zastaví a sada se neopakuje.
- Když žádný cíl nedal stav a nebyl žádný pokus: při zapnutém cooldown wait se čeká na reset jističe nebo zámku modelu (kapitola 3.7). Jinak `503 "Service temporarily unavailable: all targets were skipped by pre-dispatch filters"` kód `ALL_TARGETS_SKIPPED` (`429` při rate limitu). Pokusy bez stavu → `"Service temporarily unavailable: all upstream accounts are inactive"`, kód `ALL_ACCOUNTS_INACTIVE` (`429`/`503`).
- Jinak se spočítá konečný stav (`resolveComboTerminalStatus`), zpráva je souhrn chyb cílů, jinak poslední chyba, jinak `"All combo models unavailable"`; odpověď může nést `Retry-After`. Selhání comba se počítá a po `or:open-sse/services/combo/failureTracker.ts:33` «export const COMBO_FAILURE_THRESHOLD = 3 as const;» selháních se pin zruší.
- Záložní zpráva: `or:open-sse/services/combo/comboAttemptLoop.ts:931` «Combo routing completed without an upstream response» (`503`).

### 3.5 Brány a pokus na jednom cíli

Před pokusem (`evaluateExecuteTargetGates`) se cíl přeskočí v tomto pořadí testů: otevřený jistič; cooldown providera (jen je-li zapnutý); uložený cooldown připojení; vyčerpání v rámci požadavku; zámek modelu; kvótový práh (podle traitu); `OMNIROUTE_QUOTA_AWARE_ROUTING=1` a `canAffordRequest`; `isModelAvailable`; zdraví CLIProxyAPI; kontrola přihlašovacích údajů; plný semafor účtu; admission cíle. Každé přeskočení zvýší počítadlo fallbacků.

Pokus (`executeTargetAttempt`), smyčka `retry = 0..maxRetries`:

1. Přerušení klientem → `499`.
2. Celkový počet pokusů nad `maxGlobalAttempts` (výchozí `or:open-sse/services/combo/comboPredicates.ts:131` «export const MAX_GLOBAL_ATTEMPTS = 30;», tvrdý strop 200) → odpověď o vyčerpaném rozpočtu.
3. Při zero-latency a `predictiveTtftMs > 0` se pomalý cíl přeskočí (nejméně 5 vzorků).
4. Před opakováním čeká `retryDelayMs` (výchozí 2 000 ms).
5. Při zero-latency a ne prvním cíli záložní komprese (výchozí režim `lite`, práh 1 000 tokenů); universal handoff jen u prvního cíle; navýšení `max_tokens` pro reasoning; šablona `system_message`.
6. Volání s časovačem cíle. Per-cílový timeout je `providerSpecificData.timeoutMs` připojení, jinak výchozí comba; `<= 0` = bez časovače. Po vypršení `504` se zprávou `Model <model> timed out`, typ i kód `or:open-sse/services/combo/targetTimeoutRunner.ts:24` «export const COMBO_TARGET_TIMEOUT_CODE». U úspěšného SSE se čeká i na první výstup nejvýš `max(timeout, min(deklarovaný limit, 180000))`.

Výchozí timeout cíle: základ je `or:open-sse/services/comboConfig.ts:32` «export const DEFAULT_COMBO_TARGET_TIMEOUT_MS = 120_000;»; při zapnutém cooldown wait (`config.comboCooldownWaitEnabled !== false`) `max(120000, budgetMs + 10000)`, tedy 310 000 ms s výchozími hodnotami; výsledek je omezen shora `FETCH_TIMEOUT_MS`. Explicitní `config.targetTimeoutMs` má přednost bez tohoto omezení. czek-ai nastavuje `FETCH_TIMEOUT_MS` 45 000 ms, takže bez `targetTimeoutMs` je timeout cíle 45 s.

Po úspěchu: kontrola useknutého streamu a kvality odpovědi (selhání kvality → zámek `quality_failure` jen je-li lockout zapnutý, rodinný sourozenec, jinak další cíl), agentní stall (opt-in), účetnictví (metriky, úspěch providera, sticky, pin modelu při `context_cache_protection`, handoff, LKGP, webhooky).

Po selhání: `499` ukončí combo; zrušený hedge se ignoruje; plná lokální fronta se vrací hned bez fallbacku; chyba délky kontextu při stejnorodém zbytku sady ukončí combo; některá `400` vázaná na tělo ukončí combo. Chyba `400` vázaná na model u per-model kvót zamkne model na 3 600 000 ms s důvodem `model_capacity`. Selhání se zapíše jističi providera. Za přechodnou se bere stav z `or:open-sse/services/combo/executeTargetAttempt.ts:1135` «[408, 429, 500, 502, 503, 504].includes(result.status)» (mimo readiness, limit tokenů a scoped chyby); stejný model se opakuje, jen když zbývá `retry`, provider není vyčerpaný, model nebyl právě zamčen a `failoverBeforeRetry` nebylo nastaveno explicitně při existujícím dalším cíli. Před dalším cílem se čeká jen u `502/503/504`: `min(cooldownMs, fallbackDelayMs)`, když `fallbackDelayMs > 0` (výchozí 0) a cooldown je nejvýš `or:open-sse/services/combo/comboPredicates.ts:130` «export const MAX_FALLBACK_WAIT_MS = 5000;».

Výchozí konfigurace comba (`DEFAULT_COMBO_CONFIG`, přepisují ji `comboDefaults`, `providerOverrides` a `combo.config`): `strategy priority`, `maxRetries 1`, `retryDelayMs 2000`, `fallbackDelayMs 0`, `concurrencyPerModel` z `COMBO_CONCURRENCY_PER_MODEL`, jinak 3 (1–32), `queueTimeoutMs 120000`, `maxComboDepth 3` (strop 10), `maxGlobalAttempts 30`, `failoverBeforeRetry true`, `maxSetRetries 0`, `setRetryDelayMs 2000`, hedging vypnutý, `hedgeDelayMs 500`. czek-ai vytváří comba s `strategy: 'priority'` nebo `'lkgp'` a `config: { maxRetries: 0 }` (sjednocené modely navíc `failoverBeforeRetry: true`): `src/omniroute.js:890` «config: { maxRetries: 0, failoverBeforeRetry: true },».

### 3.6 Round-robin (`handleRoundRobinCombo`)

- Souběžnost na model `or:open-sse/services/combo/roundRobinCombo.ts:207` «const concurrency = Math.min(Math.max(», připojení ji může přepsat svým `maxConcurrent`. Čekání ve frontě `queueTimeoutMs` (z `DEFAULT_COMBO_CONFIG` 120 000 ms), hloubka fronty `queueDepth` výchozí 20.
- Cíle: zástupné znaky, vnořená comba, rozvinutí připojení, tagy, eval skóre, filtr kompatibility (`400 capability_mismatch`, případně `"Round-robin combo has no executable targets"`).
- Počítadlo rotace je v paměti, nejvýš `or:open-sse/services/combo/rrState.ts:21` «export const MAX_RR_COUNTERS = 500;» záznamů. `stickyRoundRobinLimit > 1` drží cíl po dávkách. Sticky relace a afinita prompt cache mohou přepsat počáteční index.
- Smyčka přes cíle od indexu rotace: přeskočí odmítnuté, uložený cooldown, nedostupný model, cooldown providera, vyčerpané. Pro cíl se bere semafor `combo:<jméno>:<klíč cíle>`; `SEMAPHORE_TIMEOUT` nebo `SEMAPHORE_QUEUE_FULL` → další model. Při přechodné chybě se semafor označí jako rate-limited na dobu cooldownu.
- Po úspěchu (bez sticky) je počítadlo `index modelu + 1`.
- Chyby: pojistný časovač → `504 "Round-robin combo exceeded <ms>ms without a terminal response"`; neočekávaná → `500 "Unexpected error in round-robin combo"`; jinak `ALL_TARGETS_SKIPPED`, `ALL_ACCOUNTS_INACTIVE` nebo `"All round-robin combo models unavailable"`.

### 3.7 Čekání na krátký cooldown

Čekat se smí, jen když je `comboCooldownWait.enabled`, důvod je v `or:open-sse/services/combo/comboCooldownRetry.ts:53` «export const COMBO_COOLDOWN_RETRYABLE_REASONS» (`rate_limit`, `rate_limited`, `transient`, `overloaded`, `server_error`, `circuit_open`; nikdy `quota_exhausted`, `auth_error`, `not_found`, `not_found_local`), `0 < waitMs <= maxWaitMs` (90 000), pokus `< maxAttempts` (5) a zbývá rozpočet `budgetMs` (300 000 na požadavek). `waitMs` je větší z nejkratšího zbývajícího zámku a `Retry-After`, plus `or:open-sse/services/combo/comboCooldownRetry.ts:195` «export const COMBO_COOLDOWN_WAIT_MARGIN_MS = 50;».

## 4. Výběr účtu a brány (`handleSingleModelChat`)

Jeden cílový model prochází `handleSingleModelChat` (`or:src/sse/handlers/chat.ts:1472`). Kroky:

1. `resolveModelOrError(modelStr, body, endpoint, headers)` (`or:src/sse/handlers/chat.ts:1526`). Pokud výsledek nese `combo` (auto fuzzy), přesměruje se do combo cesty (`or:src/sse/handlers/chat.ts:1537`).
2. Politika modelu pro klíč: `createVisibleResolvedModelGate` a kontrola `[provider/model]` (`or:src/sse/handlers/chat.ts:1632`–`1642`).
3. Metered budget klíče: `rejectIfMeteredBudgetExceeded(apiKeyInfo?.id, provider, modelStr)` (`or:src/sse/handlers/chat.ts:1644`).
4. Pevný účet: `forcedConnectionId` (z `requestedConnectionId` nebo cíle comba) (`or:src/sse/handlers/chat.ts:1647`).
5. Omezení připojení: `resolveConnectionRestrictions`, potom `constrainConnectionsToQuota` pro klíče s `allowedQuotas` (`or:src/sse/handlers/chat.ts:1653`–`1663`). Prázdný seznam → `503 "No eligible connections matched the requested routing constraints"` (`or:src/sse/handlers/chat.ts:1738`).
6. Tlak zdrojů: `checkResourcePressureBeforeProviderWork()` (`or:src/sse/handlers/chat.ts:1672`). Přidá se před kontrolu stavu providera.
7. Brány: `checkPipelineGates(provider, model, {...})` (`or:src/sse/handlers/chat.ts:1675`). Obejití jističe a cooldownu modelu platí jen pro live test combo a pro pevné připojení. Odmítnutí zapíše `recordGateRejection`.
8. Jistič providera: `getCircuitBreaker(resolveProviderId(provider), {...})` (`or:src/sse/handlers/chat.ts:1701`). Pokud je zapnutý opt-in `useUpstream429BreakerHints`, `cooldownByKind` má `rate_limit: 60_000` (1 min) a `quota_exhausted: 3_600_000` (1 h) (`or:src/sse/handlers/chat.ts:1710`–`1711`). Selhání počítá `breakerCountsAsFailure`, který vylučuje lokální chyby životního cyklu streamu (`or:src/sse/handlers/chat.ts:366`).
9. Nastavení retry podle cooldownu: `resolveCooldownAwareRetrySettings`, pak `disableCooldownAwareRetry` pro `claude-web`, combo, live test a `emergencyFallbackTried` (`or:src/sse/handlers/chat.ts:1719`–`1728`). Celkový rozpočet čekání `requestRetryBudgetLeftMs = retrySettings.budgetMs` (`or:src/sse/handlers/chat.ts:1733`).
10. MUSE vlastník (`claimMuseOwner`), antigravity lease (`startAntigravityLeaseRequest`) (`or:src/sse/handlers/chat.ts:1766`–`1777`).

### 4.1 Smyčka výběru účtu

- Vnější smyčka `requestAttemptLoop: while (true)` (`or:src/sse/handlers/chat.ts:1780`), vnitřní `while (true)` (`or:src/sse/handlers/chat.ts:1791`).
- Vyloučené účty: `excludedConnectionIds` se plní jen z antigravity leasu nebo ze selhání, která vedou k `continue` (viz 4.2).
- Výběr `selectCredentials(excluded)` volá `getProviderCredentialsWithQuotaPreflight(provider, null, allowedConnections, model, {...})` s `reserveOAuthSession: true`, `excludeConnectionIds`, `sessionKey: occupancySessionKey`, `preferredConnectionIds` z klíče, `requireToolCalling: hasQoderCallerTools(body)` (`or:src/sse/handlers/chat.ts:1802`–`1850`). Pokud po vyloučení v rámci prázdného poolu není nic, zkusí se znovu bez vyloučení empty-turn účtu (`or:src/sse/handlers/chat.ts:1855`–`1862`) pouze při `EMPTY_STREAM_SIBLING_RECOVERY_ENABLED`.
- Preselekce z combo kroku (`preselectedCredentials`) se použije jen pokud `emptyTurnExcluded.size === 0`, není antigravity lease a není MUSE (`or:src/sse/handlers/chat.ts:1851`–`1854`).

### 4.2 Žádné použitelné účty

Pokud je `credentials` prázdné, `allRateLimited`, `allExpired` nebo bez `connectionId` (`or:src/sse/handlers/chat.ts:1881`–`1886`):

1. V czek-ai se nečeká: `waitForCooldown` je od startu vypnuté (kapitola 13), závod má vlastní náhradníky. Ve výchozím nastavení OmniRoute (až 5 čekání po 90 s, celkem 300 s) vypadal model s vyčerpaným limitem za minutu jako mlčící. Pokud `allRateLimited`, spočítá se `getCooldownAwareRetryDecision({retryAfter, settings, attempt, budgetLeftMs, lastErrorCode})`. Při `shouldRetry` a neopakovaném antigravity 429 se čeká přes `waitForCooldownAwareRetry` a pokračuje se `continue requestAttemptLoop` (`or:src/sse/handlers/chat.ts:1904`–`1926`). Přerušení klientem → `499 "Request aborted"` (`or:src/sse/handlers/chat.ts:1917`).
2. Jistič providera dostane `_onFailure()` jen když: není live test, `allRateLimited`, status je provider-breaker failure, nejde o `proxy_unreachable`, ani o `RATE_LIMIT_QUEUE_TIMEOUT`/`RATE_LIMIT_QUEUE_WEDGED`, a není probe původ (`or:src/sse/handlers/chat.ts:1941`–`1952`).
3. Vrací se `handleNoCredentials(...)` a `withSelectedConnectionHeader` (`or:src/sse/handlers/chat.ts:1965`–`1984`).

### 4.3 Dispatch a výsledek

- Maskování účtu v logu: `credentials.connectionId.slice(0, 8)` se zobrazí jen při flagu `AUTH_LOG_INCLUDE_ACCOUNT_ID` (`or:src/sse/handlers/chat.ts:2001`–`2007`), jinak `***`.
- Bare model → `defaultModel` z připojení (`resolveBareModelToConnectionDefault`, `or:src/sse/handlers/chat.ts:2014`).
- Reasoning pravidla připojení (`applyConnectionReasoningRule`, `or:src/sse/handlers/chat.ts:2025`), opětovná kontrola politiky modelu (`or:src/sse/handlers/chat.ts:2043`).
- Předání kontextu (`context-relay`): pokud existuje handoff pro jiný účet, vloží se do těla (`injectHandoffIntoBody`, `or:src/sse/handlers/chat.ts:2064`–`2068`).
- Obnova tokenu `checkAndRefreshToken(provider, credentials)` (`or:src/sse/handlers/chat.ts:2080`).
- Proxy: `safeResolveProxy(connectionId, apiKeyId, provider, comboName)` (`or:src/sse/handlers/chat.ts:2125`).
- Dispatch: `dispatchChatWithAffinityEviction({...}, runtimeOptions)` (`or:src/sse/handlers/chat.ts:2149`). Předává breaker, tělo, proxy, `modelApiFormat`, `resolvedThinkingEffort`, `skipUpstreamRetry`, `forcedConnectionId` a `allowedConnections`.

Úspěch (`result.success`):

- `clearModelLock(provider, connectionId, model)`, `markQuotaHealthy(connectionId)` (`or:src/sse/handlers/chat.ts:2247`–`2248`).
- Breaker `_onSuccess()` jen když `classifyProviderBreakerResult(...) === "success"` (`or:src/sse/handlers/chat.ts:2250`–`2255`).
- Smazání handoffu (`deleteHandoff`, `or:src/sse/handlers/chat.ts:2257`).
- Stream: odpověď se vrací a uvolnění OAuth session je navázáno na konec streamu (`or:src/sse/handlers/chat.ts:2265`–`2270`). Nestream: `releaseOAuthSession()` hned (`or:src/sse/handlers/chat.ts:2271`).

### 4.4 Klasifikace selhání

Selhání se zpracuje v tomto pořadí. První shodná větev rozhodne:

| Pořadí | Podmínka | Akce | Kotva |
|---|---|---|---|
| 1 | `managedLease` a `lease_error` / `LEASE_*` | vrátí výsledek, bez změny účtu | `or:src/sse/handlers/chat.ts:2310` |
| 2 | `errorCode === "quota_share_blocked"` | vrátí 429 bez cooldownu účtu | `or:src/sse/handlers/chat.ts:2325` |
| 3 | chybějící Cloud Code projekt (antigravity) | označí se, vrátí 422 | `or:src/sse/handlers/chat.ts:2332` |
| 4 | `isRequestShapeError(status, error, provider)` | vrátí výsledek, účet se nepenalizuje | `or:src/sse/handlers/chat.ts:2340` |
| 5 | `STREAM_READINESS_TIMEOUT`, `shouldRetryStreamReadinessTimeout` (max 1 retry, jen mimo combo) | `continue` na nový upstream požadavek | `or:src/sse/handlers/chat.ts:2352` |
| 6 | `stream_timeout`, `stream_early_eof`, `empty_response` (nebo `empty_content` s flagem) | jeden retry na stejném účtu; poté volitelně sourozenecký failover; jinak vrátí původní 502 | `or:src/sse/handlers/chat.ts:2368` |
| 7 | antigravity stream readiness | `markAccountUnavailable`, při `shouldFallback` jiný účet | `or:src/sse/handlers/chat.ts:2442` |
| 8 | antigravity 504 před hlavičkami | `markAccountUnavailable`, jiný účet | `or:src/sse/handlers/chat.ts:2486` |
| 9 | `account_semaphore_capacity` | jiný účet (pinovaný krok vrací výsledek) | `or:src/sse/handlers/chat.ts:2536` |
| 10 | emergency fallback (402, billing, quota) | jednou na volný model, jen mimo combo | `or:src/sse/handlers/chat.ts:2560` |
| 11 | denní kvóta modelu | zámek do půlnoci | `or:src/sse/handlers/chat.ts:2647` |
| 12 | retryable pre-output transport (1× stejný účet) | čekání 2–3 s, pak `continue` | `or:src/sse/handlers/chat.ts:2704` |
| 13 | `markAccountUnavailable` + `shouldFallback` | eviction pinu, vyloučení účtu, `continue` | `or:src/sse/handlers/chat.ts:2795` |
| 14 | jinak | breaker `_onFailure()`, vrátí výsledek | `or:src/sse/handlers/chat.ts:2824` |

Detaily větví:

- Klasifikace 429: `isSubscriptionQuotaText(text, provider)` → `quota_exhausted`, jinak `classify429FromError({status, message})` (`or:src/sse/handlers/chat.ts:2641`–`2646`).
- Denní kvóta: regulární výraz `/today's quota for model ([^,]+)/` (`or:src/sse/handlers/chat.ts:2649` «const match = errorStr.match(/today's quota for model ([^,]+)/);»). Zámek `recordModelLockoutFailure(..., "quota_exhausted", status, 0, ...)`, `scope: "exact"` jen pro antigravity, až do půlnoci. Pokud není zapnutý `resolveModelLockoutSettings`, zámek se nezapíše, ale `dailyQuotaExhausted` se nastaví vždy (`or:src/sse/handlers/chat.ts:2652`–`2678`).
- Retry na stejném účtu: `shouldRetrySameAccountTransport` s `attempt < SAME_ACCOUNT_TRANSPORT_RETRY_MAX` (`or:src/sse/services/sameAccountTransportRetry.ts:20` «export const SAME_ACCOUNT_TRANSPORT_RETRY_MAX = 1;»). Zpoždění `2000 + 1000·u` ms, kde `u ∈ [0, 1]` (`or:src/sse/services/sameAccountTransportRetry.ts:21` «export const SAME_ACCOUNT_TRANSPORT_RETRY_MIN_DELAY_MS = 2000;», `or:src/sse/services/sameAccountTransportRetry.ts:22` «export const SAME_ACCOUNT_TRANSPORT_RETRY_JITTER_MS = 1000;»). Neplatí pro antigravity 504, pinovaný účet ani emergency hop.
- Anti-Avalanche: jen při `resolveAvalancheSettings().enabled` a status `429` nebo `400` (`or:src/sse/handlers/chat.ts:2745`–`2753`). Výsledek může potlačit kaskádový failover a přidat hlavičky.
- Účet se označí jako nedostupný přes `markAccountUnavailable(connectionId, status, errorStr, provider, model, providerProfile, buildExhaustionOptions(...))` (`or:src/sse/handlers/chat.ts:2756`–`2778`). `skipConnectionDisable` je pravdivé pro `isRefusalReplay` nebo `shouldSkipConnDisable(result, is401, hasExtraKeys, provider)`. Pokud klient přišel s 401 a účet má extra klíče, zakázání se přeskočí (komentář A3 v `or:src/sse/handlers/chat.ts:2734`).
- Pinovaný účet (`hasForcedConnection`) se nikdy nepřepíná na sourozence, jen se označí cooldown a výsledek se vrátí do combo orchestrace (`or:src/sse/handlers/chat.ts:2788`–`2795`).

### 4.5 Anti-spam a stavy v paměti

- `sameAccountTransportRetries: Map<connectionId, počet>` (`or:src/sse/handlers/chat.ts:1760`).
- `streamEarlyEofRetries`, `streamReadinessTimeoutRetries`, `antigravity429AlreadyRetried` žijí mimo obě smyčky, aby nemohly být resetovány (komentáře v `or:src/sse/handlers/chat.ts:1748`–`1756`).
- Anti-loop pro jeden sourozenecký hop: `earlyEofOriginal` (`or:src/sse/handlers/chat.ts:1759`).

### 4.6 Výběr účtu (`getProviderCredentials`)

`or:src/sse/services/auth.ts:884` «export async function getProviderCredentials(» běží pod mutexem na providera. Provider bez autentizace dostane syntetické připojení `noauth`. U ostatních se z aktivních připojení vyřadí: vyloučená, s vyloučeným nebo neinzerovaným modelem, s `rateLimitedUntil` v budoucnosti, terminální (`or:src/sse/services/auth.ts:278` «status === "credits_exhausted" || status === "banned"»), se zamčeným modelem a s omezeným Codex scope. Vynucené připojení (`forcedConnectionId`) zužuje výběr. Když nezbude nic, vrací se `allRateLimited` s nejbližším `retryAfter`, nebo `allExpired`.

Strategie účtů je `or:src/sse/services/auth.ts:1759` «providerOverride.fallbackStrategy || settings.». Přednost má aktivní lease, pak účty preferované API klíčem, pak session afinita, pak strategie: `fill-first` (první podle priority), `round-robin` (drží naposledy použitý účet do `stickyRoundRobinLimit`, výchozí 3, pak nejdéle nepoužitý s nižším `backoffLevel`), `p2c`, `random`, `least-used`, `cost-optimized` (podle priority), `strict-random` (balíček `conn:<provider>`). OAuth účty se předtím řadí podle priority (výchozí 999) a dostupnosti relací.

### 4.7 Zámek modelu (lockout)

Nastavení `or:src/lib/resilience/modelLockoutSettings.ts:12` «DEFAULT_MODEL_LOCKOUT_SETTINGS» má výchozí `enabled: false`, `errorCodes [403, 404, 429, 502, 503, 504]`, `baseCooldownMs 120000`, `maxCooldownMs 1800000`, `maxBackoffSteps 10`, exponenciální backoff zapnutý. Combo smyčka zapisuje zámek ze svého selhání jen při `enabled`. Zápis dělá `or:open-sse/services/accountFallback.ts:836` «export function recordModelLockoutFailure(»: počet selhání je předchozí + 1, pokud od posledního uplynulo nejvýš okno resetu plus poslední cooldown, jinak 1. Cooldown je buď přesná hodnota, nebo `min(base * 2^min(počet-1, maxBackoffSteps), max)`. `quota_exhausted` bez přesné hodnoty zamyká do půlnoci. `lockModel` nechává delší existující zámek. Úspěch počet selhání postupně snižuje. Konstanta `BACKOFF_STEPS_MS` se na této cestě nepoužívá: čte ji jen `getBackoffDuration` `or:open-sse/services/accountFallback.ts:1715` «export function getBackoffDuration», která nemá volajícího.

## 5. Jádro požadavku (`handleChatCoreInner`)

`handleChatCore` (`or:open-sse/handlers/chatCore.ts:357`) jen obalí `handleChatCoreInner` do `withResilienceActionsContext` (každá noha comba má vlastní store). `handleChatCoreInner` (`or:open-sse/handlers/chatCore.ts:363`) provádí:

1. Kontrola tlaku zdrojů `checkResourcePressureGuard()` (přeskočí se při `skipResourcePressureGuard`, chyby jsou tiché) (`or:open-sse/handlers/chatCore.ts:440`).
2. `resolveChatCoreRequestSetup` (`or:open-sse/handlers/chatCore.ts:447`) — `apiFormat`, `customModelTargetFormat`, `requestedModel`.
3. `traceId = crypto.randomUUID()` (`or:open-sse/handlers/chatCore.ts:459`); událost `request.started` přes `setImmediate` (`or:open-sse/handlers/chatCore.ts:461`).
4. Trace v logu jen při `OMNIROUTE_TRACE === "true"` nebo `DEBUG === "true"` (`or:open-sse/handlers/chatCore.ts:470`).
5. Vlastní systémový prompt (`applyCustomSystemPrompt`, `or:open-sse/handlers/chatCore.ts:489`).
6. Plugin gate `runPluginRequestGate` — blokace vrací 403 `plugin_block` (`or:open-sse/handlers/chatCore.ts:492`).
7. Sledování zařízení klíče `trackRequestDevice` (jen v paměti) (`or:open-sse/handlers/chatCore.ts:505`).
8. `resolveAgentGoalPolicy` (`or:open-sse/handlers/chatCore.ts:510`).
9. Idempotence: `checkIdempotencyCache` (`or:open-sse/handlers/chatCore.ts:578`); při shodě vrátí uloženou odpověď.
10. Turn guard: `acquireTurnExecutionWithWait(idempotencyKey, {...})` (`or:open-sse/handlers/chatCore.ts:595`). Duplicitní turn → `createTurnInProgressResult` (409 „An identical request is already in progress“).
11. Lifecycle modelu `checkLifecycle` (`or:open-sse/handlers/chatCore.ts:637`) a bypass odpovědi `handleBypassRequest` (`or:open-sse/handlers/chatCore.ts:641`).
12. Klasifikátor Claude: krátký okruh „default-allow“ přes `shouldDefaultAllowClassifier` (`or:open-sse/handlers/chatCore.ts:651`).
13. Redirekce background úloh `resolveBackgroundTaskRedirect` (`or:open-sse/handlers/chatCore.ts:677`); audit `routing.background_task_redirect`.
14. `resolveCopilotAuto` (`or:open-sse/handlers/chatCore.ts:705`), `resolveLifecycle` (`or:open-sse/handlers/chatCore.ts:709`).
15. Efort varianty: `applyClaudeEffortVariant` a `applyKimiCodingEffortVariant` (`or:open-sse/handlers/chatCore.ts:730`, `or:open-sse/handlers/chatCore.ts:744`).
16. Cílový formát `resolveChatCoreTargetFormat` (`or:open-sse/handlers/chatCore.ts:751`).
17. Pending záznam `trackPendingRequest(model, provider, pendingConnId, true, {...})` (`or:open-sse/handlers/chatCore.ts:773`).
18. `initializeRateLimits()` jednou (`or:open-sse/handlers/chatCore.ts:788`).
19. Náhrady webového hledání a fetch (`prepareWebSearchFallbackBody` `or:open-sse/handlers/chatCore.ts:803`, `prepareWebFetchFallbackBody` `or:open-sse/handlers/chatCore.ts:836`). Pro Responses klienty a Claude klienty na Cursoru se stream vynutí na `false` (`or:open-sse/handlers/chatCore.ts:819`–`827`).
20. Nastavení: `const settings = cachedSettings ?? (await getCachedSettings());` (`or:open-sse/handlers/chatCore.ts:853`).
21. Echo modelu: `echoRequestedModelName`, Codex Responses nebo Claude Code klient (`or:open-sse/handlers/chatCore.ts:886`).
22. Detailní logování jen při `call_log_pipeline_enabled` a bez `noLog` klíče (`or:open-sse/handlers/chatCore.ts:894`–`898`).
23. Stream: `resolveStreamFlag(body?.stream, acceptHeader, sourceFormat, {...})` (`or:open-sse/handlers/chatCore.ts:1061`). Kompaktní Codex endpoint je vždy nestream (`or:open-sse/handlers/chatCore.ts:1062`).
24. Globální rychlý režim Codex a `applyApiKeyCodexServiceMode` (`or:open-sse/handlers/chatCore.ts:1073`–`1079`).
25. Režim Gemini cache: `geminiPromptCacheMode` (`or:open-sse/handlers/chatCore.ts:854`).
26. Sémantická cache: `isSemanticCacheEnabled(settings, apiKeyInfo)` (`or:open-sse/handlers/chatCore.ts:1082`), kontrola `checkSemanticCache` (`or:open-sse/handlers/chatCore.ts:1149`).
27. Kontrola kompatibility reasoning continuity (`isReasoningContinuationIncompatible`, `or:open-sse/handlers/chatCore.ts:1173`). Nekompatibilní → `400 "Reasoning continuation is not compatible with the selected target"`.
28. `sanitizeChatRequestBody(body, sourceFormat, targetFormat)` (`or:open-sse/handlers/chatCore.ts:1193`).
29. Paměť a dovednosti: `injectMemoryAndSkills` (`or:open-sse/handlers/chatCore.ts:1203`). Hlavička `x-omniroute-no-memory: true` vypne injekci (komentář `or:open-sse/handlers/chatCore.ts:1194`).
30. Komprese (kapitola 6), proaktivní a poslední záchrana kontextu.
31. Kontrola výstupního rozpočtu `enforceFinalOutputTokenBudget` (`or:open-sse/handlers/chatCore.ts:2071`); chyba → `400` typ `context_length_exceeded` (`or:open-sse/handlers/chatCore.ts:2084`–`2093`).
32. `applyProviderSystemTransforms(provider, translatedBody)` (`or:open-sse/handlers/chatCore.ts:2106`).
33. Odstranění nekompatibilních částí obsahu (`stripIncompatibleMessageContent`, `or:open-sse/handlers/chatCore.ts:2139`).
34. `cache_control` podle `shouldPreserveCacheControl` (`or:open-sse/handlers/chatCore.ts:2156`).
35. Překlad těla (kapitola 7) a finalizace (`finalizeTranslatedRequest`, `or:open-sse/handlers/chatCore.ts:2398`).
36. Kontrola nástrojů: `checkToolCallingRequiredButUnsupported` (`or:open-sse/handlers/chatCore.ts:2429`) → `400 tool_calling_not_supported`.
37. `normalizeUpstreamRequestParams` (`or:open-sse/handlers/chatCore.ts:2443`).
38. Executor `resolveChatExecutor` (`or:open-sse/handlers/chatCore.ts:2492`). Search-only provider → typed 400.
39. Quota Share předběžná kontrola `runQuotaSharePreHook` (`or:open-sse/handlers/chatCore.ts:2464`).
40. Kapacitní filtr (jen s flagem `CAPABILITY_FILTER_ENABLED`) (`or:open-sse/handlers/chatCore.ts:2478`).
41. Deduplikace hash (`shouldDeduplicate` a `computeRequestHash`) (`or:open-sse/handlers/chatCore.ts:2542`–`2558`).
42. Per-klíč token limity `checkTokenLimits` (Tier 2, selhání je fail-open) (`or:open-sse/handlers/chatCore.ts:2646`). Výsledek `TOKEN_LIMIT_EXCEEDED` s HTTP 429 (`or:open-sse/handlers/chatCore.ts:2662`).
43. Gemini předběžná kontrola TPM (`isTpmExhausted`) → 429 `GEMINI_TPM_EXHAUSTED` (`or:open-sse/handlers/chatCore.ts:2680`–`2690`).
44. Vrstva `applyProviderFailureClassification` (kapitola 9) a potom větev:
    - stream: `runStreamingResponse` (`or:open-sse/handlers/chatCore.ts:3186`),
    - nestream: `runNonStreamingResponse` (`or:open-sse/handlers/chatCore.ts:3267`),
    - obě větve končí `runStreamingTail` (`or:open-sse/handlers/chatCore.ts:3410`).
45. `finally`: pokud nebyl turn předán streamu, `drainUnpersistedHttpAttempts()` a `releaseTurnExecution()` (`or:open-sse/handlers/chatCore.ts:3496`–`3502`).

## 6. Komprese a kontext

Komprese běží jen pokud `!validationExecutorFence` a existují zprávy (`or:open-sse/handlers/chatCore.ts:1273`). Pořadí:

1. Odhad tokenů `estimateTokens(allMessages)` a `resolveCompressionSettings(log)` (`or:open-sse/handlers/chatCore.ts:1274`–`1275`).
2. Vyloučení modelu (`isCompressionExcluded`) a klíčový opt-out `apiKeyInfo.compressionEnabled !== false` (`or:open-sse/handlers/chatCore.ts:1287`–`1294`). Vyloučení se zapíše do analytiky jako `skip` s důvodem `excluded` (`or:open-sse/handlers/chatCore.ts:1302`).
3. `reactiveContextCompactionEnabled = enabled && !compressionExcluded` (`or:open-sse/handlers/chatCore.ts:1297`); reaktivní kompakce vypnuta, pokud je vypnuto globální přepínání.
4. Výběr combo komprese: podle `comboMode` z konfigurace comba (`off`, `lite`, `standard`, `aggressive`, `ultra`, `rtk`, `stacked`) (`or:open-sse/handlers/chatCore.ts:1386`–`1392`). Výchozí combo se použije jen pokud je strategie `stacked` (`or:open-sse/handlers/chatCore.ts:1489`).
5. Hlavička `x-omniroute-compression` (`resolveCompressionHeader`, `or:open-sse/handlers/chatCore.ts:1466`). Hodnota `off` vypne výstupní styly (`or:open-sse/handlers/chatCore.ts:1532`).
6. `selectCompressionStrategy` a `selectCompressionPlan` (`or:open-sse/handlers/chatCore.ts:1473`, `or:open-sse/handlers/chatCore.ts:1586`). Adaptivní rozpočet přes `modelContextLimit` a `requestMaxTokens`.
7. Pokud `mode !== "off"` (`or:open-sse/handlers/chatCore.ts:1639`), běží `applyCompressionAsync` (`or:open-sse/handlers/chatCore.ts:1718`), nebo živá zóna `runLiveZoneCompression` při `liveZone.enabled` (`or:open-sse/handlers/chatCore.ts:1704`).
8. OmniGlyph běží po překladu, pokud cílový formát je Claude, OpenAI nebo OpenAI Responses (`or:open-sse/handlers/chatCore.ts:1690`–`1696`).
9. Limit kontextu: `contextLimit = getTokenLimit(provider, effectiveModel)` (`or:open-sse/handlers/chatCore.ts:1262`). Pro combo se přepočítá `resolveComboContextLimit` (`or:open-sse/handlers/chatCore.ts:1892`).
10. Práh proaktivní komprese: `threshold = max(1, floor((max(1, ceiling) − reservedTokens) · ratio))`, kde `ratio = getProactiveCompressionRatio()` (`or:open-sse/handlers/chatCore.ts:1918`). `reservedTokens = estimateTokens(body.tools)` (`or:open-sse/handlers/chatCore.ts:1914`).
11. Pokud `estimatedTokens > threshold` a reaktivní kompakce je zapnutá, `compressContext(body, {maxTokens: threshold, reserveTokens: 0})` (`or:open-sse/handlers/chatCore.ts:1950`).
12. Poslední záchrana: pokud `finalEstimatedInputTokens >= effectiveCompactionCeiling` (`or:open-sse/handlers/chatCore.ts:2029`), cíl je `max(1, ceiling − toolsReserve − 1)` (`or:open-sse/handlers/chatCore.ts:2032`).
13. Výstupní rozpočet a závěrečná kontrola (`enforceFinalOutputTokenBudget`, kapitola 2 bod 31).

Konstanty kompakce:

- Výchozí poměr proaktivní komprese `0.7` (70 %) (`or:src/lib/db/compression.ts:1056` «const PROACTIVE_COMPRESSION_DEFAULT_RATIO = 0.7;»).
- Rozsah přepsaného poměru `0.1 … 0.99` (`or:src/lib/db/compression.ts:1057` «const PROACTIVE_COMPRESSION_RATIO_MIN = 0.1;», `or:src/lib/db/compression.ts:1058` «const PROACTIVE_COMPRESSION_RATIO_MAX = 0.99;»). Mimo rozsah se použije výchozí.
- Cache poměru 30 s (`or:src/lib/db/compression.ts:1059` «const PROACTIVE_COMPRESSION_CACHE_TTL_MS = 30_000;»).

Zápisy do analytiky: `writeCompressionAnalytics` při `compressed`, `fallbackApplied` nebo output styles, jinak `writeCompressionSkip(…, "no_savings")` (`or:open-sse/handlers/chatCore.ts:1747`–`1788`). Chyba pipeline je nefatální (`or:open-sse/handlers/chatCore.ts:1835` «"Compression pipeline error (non-fatal): "»).

## 7. Překlad formátu

Větve v `handleChatCoreInner` (`or:open-sse/handlers/chatCore.ts:2192`–`2344`), v tomto pořadí:

1. `nativeResponsesPassthrough` (Codex, xAI, OpenAI-kompatibilní Responses): tělo se jen označí (`stampNativeResponsesPassthroughBody`, `or:open-sse/handlers/chatCore.ts:2194`) a nepřekládá se (`or:open-sse/handlers/chatCore.ts:2193`).
2. `isClaudeCodeCompatible`: `buildClaudeCodeBridgeBody` (`or:open-sse/handlers/chatCore.ts:2213`).
3. `isClaudePassthrough` (zdroj i cíl Claude): tělo se předá beze změny přes `buildClaudePassthroughBody` (`or:open-sse/handlers/chatCore.ts:2235`–`2238`).
4. Jinak `translatedBody = {...body}`:
   - u cíle Claude: `_disableToolPrefix = true` jen pro `provider === "claude"` (`or:open-sse/handlers/chatCore.ts:2269`–`2271`), pak `normalizeClaudeUpstreamMessages` (`or:open-sse/handlers/chatCore.ts:2273`),
   - normalizace nástrojů na funkce jen pro providery ze seznamu `shouldNormalizeFunctionToolsOnly` (`or:open-sse/handlers/chatCore.ts:2286`–`2288`),
   - `injectSystemPromptPreTranslation` (`or:open-sse/handlers/chatCore.ts:2320`),
   - `translateRequest(sourceFormat, targetFormat, model, translatedBody, stream, credentials, provider, reqLogger, options)` (`or:open-sse/handlers/chatCore.ts:2321`).
5. Chyba překladu → `buildRequestTranslationErrorResult` (`or:open-sse/handlers/chatCore.ts:2348`).

Uvnitř `translateRequest` (`or:open-sse/translator/index.ts:348`) je pořadí:

1. Claude Code `tool_addition` bloky se přesunou do `tools[]`, pokud cíl není Claude nativní (`hoistToolAdditions`, `or:open-sse/translator/index.ts:380`–`384`).
2. `normalizeReasoningRequest(…, provider)`, `applyThinkingBudget`, `applyReasoningRuleDirective`, `normalizeThinkingConfig` (`or:open-sse/translator/index.ts:385`–`402`).
3. Replay rozhodnutí o reasoning: `requiresReasoningReplay` (`or:open-sse/translator/index.ts:413`).
4. `ensureToolCallIds(result, {use9CharId})` (9místné id jen pro `normalizeToolCallId === true`), `repairDisplacedToolResults`, `fixMissingToolResponses` (`or:open-sse/translator/index.ts:421`–`426`).
5. `stripOrphanedToolResults` jen když cíl není Claude (`or:open-sse/translator/index.ts:429`–`432`).
6. `normalizeRoles(messages, provider, model, targetFormat, preserveDeveloperRole)`: `developer` → `system` pokud není zachován, `system` → `user` pro nekompatibilní modely (`or:open-sse/translator/index.ts:436`–`445`).
7. Systém na indexu > 0 se přesune na 0 pro providery, které to vyžadují (`systemMessageMustBeFirst`, komentář #7293 `or:open-sse/translator/index.ts:447`).
8. Pro GLM rodinu a `opencode-go`/`opencode-zen` se doplní syntetická user zpráva, pokud žádná nezůstane (`isGlmFamilyUpstream`, `or:open-sse/translator/index.ts:401`–`406`).

9. Samotný překlad při `sourceFormat !== targetFormat`: existuje-li přímý překladač a ani jedna strana není OpenAI, použije se přímo (`or:open-sse/translator/index.ts:515` «if (directTranslator && sourceFormat !== FORMATS.OPENAI»). Jinak se jde přes OpenAI mezikrok: zdroj → OpenAI, pro cíl `openai-responses` u reasoning modelu doplnění uvažování do historie, a OpenAI → cíl.

Obsah jednotlivých překladačů (`translator/request/*`, `translator/response/*`) tato kapitola nerozepisuje.

## 8. Úpravy zpráv a nástrojů

V pořadí zpracování v `chatCore`:

- `sanitizeChatRequestBody` (`or:open-sse/handlers/chatCore.ts:1193`).
- `injectMemoryAndSkills` (`or:open-sse/handlers/chatCore.ts:1203`), slučování vlastníků nástrojů `mergeInjectedFallbackOwnerNames` (`or:open-sse/handlers/chatCore.ts:1220`).
- Náhrada web search (`or:open-sse/handlers/chatCore.ts:803`) a web fetch (`or:open-sse/handlers/chatCore.ts:836`) jen pro cíle bez nativní podpory; výsledek je `omniroute_web_search` / `web_fetch` smyčka (`interceptSearch`, `interceptFetch` z `resolveInterceptSearch`/`resolveInterceptFetch`, `or:open-sse/handlers/chatCore.ts:793`, `or:open-sse/handlers/chatCore.ts:835`).
- Systémový prompt pro konkrétní endpoint `applyCustomSystemPrompt` (`or:open-sse/handlers/chatCore.ts:489`).
- Odstranění nepodporovaných parametrů: `getUnsupportedParams(provider, model)` (`or:open-sse/handlers/chatCore.ts:2420`); parametry pro reasoning modely a providery bez podpory se odstraní v `normalizeUpstreamRequestParams` (`or:open-sse/handlers/chatCore.ts:2443`).
- Odstranění `stream_options` pro cíl Responses (`or:open-sse/handlers/chatCore.ts:2704`–`2711`).
- Neslučitelné části obsahu podle `getStripTypesForProviderModel` (`or:open-sse/handlers/chatCore.ts:2136`).

Stripping non-stream aliasů: `non_stream`, `disable_stream`, `disable_streaming`, `streaming` se smažou (`or:open-sse/handlers/chatCore.ts:1039`–`1042`).

## 9. Cache, idempotence a deduplikace

- Idempotence: klíč z hlavičky spolu s digestem sémantických polí těla (`or:open-sse/handlers/chatCore/idempotency.ts:11` «const IDEMPOTENCY_SEMANTIC_FIELDS = [»). Uložené odpovědi se vrací přes `checkIdempotency` (`or:open-sse/handlers/chatCore/idempotency.ts:157` «const cachedIdemp = checkIdempotency(idempotencyKey);»).
- Klíč idempotence: hlavička `idempotency-key`, jinak `x-request-id` `or:src/lib/idempotencyLayer.ts:45` «get("idempotency-key") || get("x-request-id")». Bez hlavičky se idempotence nepoužije. Úložný klíč je `rawKey|apiKeyId|provider|model|digest`, kde digest je prvních 16 hex znaků SHA-256 ze stabilně seřazeného JSON sémantických polí (`nodigest` při chybě). Odpověď z úložiště nese `X-OmniRoute-Idempotent: true`. Okno je `or:src/lib/idempotencyLayer.ts:15` «const DEFAULT_WINDOW_MS = 5000;» ms (přepíše `idempotencyWindowMs`), úložiště je mapa v paměti čištěná po 30 s. Ukládá jen nestreamovaná cesta.
- Sémantická cache čte i zapisuje jen pro `temperature === 0`, bez `x-omniroute-no-cache: true` a bez `no-cache` v `Cache-Control`. Výchozí meze LRU: 50 položek, 2 MiB, TTL 1 800 000 ms. Zásah u streamu se vrací jako syntetické SSE; provider `muse-code` je vyloučen.
- Turn guard: `TURN_WAIT_TIMEOUT_MS = 60_000` (60 s), `TURN_WAIT_POLL_MS = 500` (`or:open-sse/handlers/chatCore/turnExecutionGuard.ts:81`–`82`). Zpráva 409: `"An identical request is already in progress"` (`or:open-sse/handlers/chatCore/turnExecutionGuard.ts:13`).
- Sémantická cache: zapnutá, pokud není klíč `cacheDefaultMode === "bypass"`, nastavení `semanticCacheEnabled !== false` a DB `cache.semanticCacheEnabled !== false` (`or:open-sse/handlers/chatCore/semanticCache.ts:17`–`28`). Při `bypass` se čtení přeskočí (`or:open-sse/handlers/chatCore/semanticCache.ts:67`).
- Deduplikace in-flight: `shouldDeduplicate` vrací `false` pro `stream: true` a pro `temperature > 0.1`. Chybějící teplota se bere jako `1.0` (`or:open-sse/services/requestDedup.ts:211`–`213`). Konfigurace: `enabled: true`, `maxTemperatureForDedup: 0.1`, `timeoutMs: 60_000` (`or:open-sse/services/requestDedup.ts:21`–`24`). Maximum souběžných hashů je `MAX_INFLIGHT = 1000` (`or:open-sse/services/requestDedup.ts:13`).
- Hash je namespaced podle klíče a připojení: `${apiKeyInfo?.id}:${connectionId}` (`or:open-sse/handlers/chatCore.ts:2555`). Kvůli úniku odpovědi mezi klíči (GHSA-6c7w-56xp-wpc6, komentář u `or:open-sse/handlers/chatCore.ts:2543`).
- Deduplikace se spouští jen pro první pokus (`allowDedup`) v `executeProviderRequest` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:744` «if (allowDedup && dedupEnabled && dedupHash) {»), volání `deduplicate(dedupHash, execute)` na `or:open-sse/handlers/chatCore/executeProviderRequest.ts:745`.

## 10. Dispatch na executor (`executeProviderRequest`)

Funkce `executeProviderRequest` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:160`) pro každý pokus:

1. `prepareUpstreamBody` (tool limity, payload pravidla, `prompt_cache_key`) (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:212`).
2. Globální systémový prompt po překladu `injectSystemPromptPostTranslation` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:238`).
3. Počet pokusů: `maxAttempts = isModelScope ? 3 : (provider === "codex" ? 3 : 1)` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:250`).
4. Semafory: `acquireConcurrencyGates` se čtyřmi klíči `global`, `provider:<id>`, účet (`accountSemaphoreKey`), model (`modelGate.key`) (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:299`–`317`). Limity: `globalConcurrentRequests` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:303`), `providerConcurrency` z `providerQuotaOverrides`, `timeoutMs: maxWaitMs`, `maxQueueSize: maxQueueDepth` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:319`–`320`).
5. `withRateLimit(provider, connectionId, model, fn, signal, remainingAfterGate, correlationId, …)` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:332`).
6. `executeWithUpstreamStartTimeout({executor, connectionTimeoutMs: resolveConnectionTimeoutMs(…), …})` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:342`–`346`).
7. `executor.execute({model, body, stream: upstreamStream, credentials, signal, upstreamExtraHeaders, clientHeaders, skipUpstreamRetry, contextEditing, correlationId})` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:352`–`367`).
8. Po odpovědi:
   - Codex: `persistCodexChildQuotaResponse` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:402`).
   - 429: `invalidateQuotaCacheOnStatus` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:422`).
   - Gemini: `incrementRequestCount(wireModel)` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:432`).
   - Zdraví klíče `recordKeyHealthStatus` pro 2xx, 401, 403, 429 ve streamu (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:439`–`463`). `Retry-After` se parsuje přes `parseRetryAfterMs`.
9. ModelScope 429: opakování s `getModelScopeRetryDelayMs` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:465`–`481`), pouze když `attempts < maxAttempts - 1`.
10. Stream: semafor se uvolní až po dočtení nebo zrušení (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:485`–`489`). Při chybě nebo ne-2xx se uvolní hned (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:492`–`498`).
11. Stream recovery: default vypnuto. Zapíná se `resilience.streamRecovery.enabled`, nebo cílem goal policy, pokud operátor výslovně nenastavil (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:519`–`520`). Opakování streamu přes `createRecoverableStream` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:610`). Mid-stream pokračování přes `makeContinuationBody` jen pro `continueMidStream === true` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:598`–`607`).
12. Nestream: tělo se čte celé přes `readNonStreamingResponseBody` (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:693`), semafor se uvolní hned po čtení (`or:open-sse/handlers/chatCore/executeProviderRequest.ts:718`).

Semafor účtu (`accountSemaphore.ts`): bez limitu (`null` nebo `<= 0`) se obchází; čekání výchozích 30 000 ms, fronta 20, pořadí FIFO přes všechny klíče najednou; chyby `SEMAPHORE_QUEUE_FULL` a `SEMAPHORE_TIMEOUT`.

`withRateLimit` čeká jen u připojení se zapnutou ochranou (ručně, nebo automaticky pro aktivní připojení s API klíčem, `or:open-sse/services/rateLimitManager/autoProtection.ts:41` «getProviderCategory(conn.provider) === "apikey"»); jinak volá funkci přímo. Limiter Bottleneck je na `provider:connection[:model]`; výchozí 60 požadavků za minutu, 350 ms mezi požadavky, 6 souběžně. Čekání ve frontě je výchozí 30 000 ms (`RATE_LIMIT_MAX_WAIT_MS`), běh 600 000 ms, hloubka fronty 0 = neomezená. Limiter se učí z hlaviček odpovědí: `minTime = floor(60000/limit) - 10`, při zbytku pod 10 % limitu nastaví rezervoár, při `429` limiter zahodí i s frontou, při „over limit“ přidá 200 ms.

HTTP egress (`BaseExecutor.execute`, pokud ho provider nepřepisuje) prochází URL providera po sobě:

- Čekání na hlavičky je `getTimeoutMs()` (`config.timeoutMs`, jinak `FETCH_TIMEOUT_MS`); u streamu ho navíc stropuje `or:open-sse/utils/fetchStartTimeoutPolicy.ts:37` «export const DEFAULT_FETCH_START_TIMEOUT_CAP_MS = 110_000;» (`OMNIROUTE_FETCH_START_TIMEOUT_CAP_MS`, 0 = bez stropu).
- `429`: nejvýš 2 opakování stejné URL; čeká se nápověda upstreamu, je-li nejvýš 4 000 ms, jinak 1 000–2 000 ms (jitter z 2 000).
- `400` s textem odpovídajícím `/content[_-]blocked/i`: nejvýš 2 opakování, základ 1 500 ms a 3 000 ms s jitterem na polovinu až celek.
- Přetrvávající `429` nebo výjimka fetch přejde na další URL; na poslední URL se výjimka propaguje. `skipUpstreamRetry` tato opakování vypíná.

Timeouty (vše v ms, výchozí z `src/shared/utils/runtimeTimeouts.ts`):

| Konstanta | Výchozí | Env | Kotva |
|---|---|---|---|
| `DEFAULT_FETCH_TIMEOUT_MS` | 600 000 (10 min) | `REQUEST_TIMEOUT_MS`, `FETCH_TIMEOUT_MS` | `or:src/shared/utils/runtimeTimeouts.ts:9` «export const DEFAULT_FETCH_TIMEOUT_MS = 600_000;» |
| `DEFAULT_STREAM_IDLE_TIMEOUT_MS` | 600 000 | `STREAM_IDLE_TIMEOUT_MS` | `or:src/shared/utils/runtimeTimeouts.ts:10` «export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 600_000;» |
| `DEFAULT_STREAM_ACTIVE_TIMEOUT_MS` | 1 260 000 (21 min) | `STREAM_ACTIVE_TIMEOUT_MS` (0 = vypnuto) | `or:src/shared/utils/runtimeTimeouts.ts:24` «export const DEFAULT_STREAM_ACTIVE_TIMEOUT_MS = 1_260_000;» |
| `DEFAULT_SSE_HEARTBEAT_INTERVAL_MS` | 15 000 | `SSE_HEARTBEAT_INTERVAL_MS` | `or:src/shared/utils/runtimeTimeouts.ts:26` «export const DEFAULT_SSE_HEARTBEAT_INTERVAL_MS = 15_000;» |
| `DEFAULT_STREAM_READINESS_TIMEOUT_MS` | 80 000 | `STREAM_READINESS_TIMEOUT_MS` | `or:src/shared/utils/runtimeTimeouts.ts:27` «export const DEFAULT_STREAM_READINESS_TIMEOUT_MS = 80_000;» |
| `DEFAULT_STREAM_READINESS_MAX_TIMEOUT_MS` | 180 000 | `STREAM_READINESS_MAX_TIMEOUT_MS` | `or:src/shared/utils/runtimeTimeouts.ts:28` «export const DEFAULT_STREAM_READINESS_MAX_TIMEOUT_MS = 180_000;» |
| `DEFAULT_STREAM_DISCONNECT_GRACE_PERIOD_MS` | 10 000 | `STREAM_DISCONNECT_GRACE_PERIOD_MS` | `or:src/shared/utils/runtimeTimeouts.ts:52` «export const DEFAULT_STREAM_DISCONNECT_GRACE_PERIOD_MS = 10_000;» |

Pozn.: `STREAM_READINESS_TIMEOUT_MS` a `STREAM_IDLE_TIMEOUT_MS` dědí `REQUEST_TIMEOUT_MS`, pokud je nastaven (`or:src/shared/utils/runtimeTimeouts.ts:182` «sharedRequestTimeoutMs ?? DEFAULT_STREAM_READINESS_TIMEOUT_MS»).

Re-export v `or:open-sse/config/constants.ts:17` «export const FETCH_TIMEOUT_MS = upstreamTimeouts.fetchTimeoutMs;», `or:open-sse/config/constants.ts:52` «export const STREAM_READINESS_TIMEOUT_MS = upstreamTimeouts.streamReadinessTimeoutMs;».

Časové limity a další proměnné, které czek-ai předává procesu (přepisují zděděné prostředí):

| Proměnná | Hodnota | Kotva |
|---|---|---|
| `REQUIRE_API_KEY` | `false` | `src/omniroute.js:416` «REQUIRE_API_KEY: 'false',» |
| `STREAM_READINESS_TIMEOUT_MS` | 30 000 ms | `src/omniroute.js:420` «STREAM_READINESS_TIMEOUT_MS: '30000',» |
| `STREAM_READINESS_MAX_TIMEOUT_MS` | 45 000 ms | `src/omniroute.js:421` «STREAM_READINESS_MAX_TIMEOUT_MS: '45000',» |
| `STREAM_IDLE_TIMEOUT_MS` | 90 000 ms | `src/omniroute.js:422` «STREAM_IDLE_TIMEOUT_MS: '90000',» |
| `FETCH_TIMEOUT_MS` | 45 000 ms | `src/omniroute.js:426` «FETCH_TIMEOUT_MS: '45000',» |
| `FETCH_HEADERS_TIMEOUT_MS` | 45 000 ms | `src/omniroute.js:427` «FETCH_HEADERS_TIMEOUT_MS: '45000',» |
| `FETCH_BODY_TIMEOUT_MS` | 300 000 ms | `src/omniroute.js:428` «FETCH_BODY_TIMEOUT_MS: '300000',» |
| `CALL_LOG_RETENTION_DAYS` | 7 | `src/omniroute.js:431` «CALL_LOG_RETENTION_DAYS: '7',» |

Po startu czek-ai přes API nastaví `proxyEnabled: false` a s nástěnkou také `setupComplete`, `hideNoThinkVariants` a `blockedProviders`.

## 11. Proud a odpověď klientovi

### 11.1 Stream nebo JSON

`or:open-sse/utils/aiSdkCompat.ts:75` «export function resolveStreamFlag(» rozhoduje v tomto pořadí: provider vyžadující stream → `true`; `body.stream` `true`/`false` vyhrává; zdroj `claude` nebo `openai-responses` → podle `text/event-stream` v `Accept`; klient s User-Agentem `/nextcloud\s+openai\/localai\s+integration/i` bez SSE v `Accept` → `false`; `streamDefaultMode "json"` bez SSE → `false`; `Accept` obsahující `application/json` → `false`; zdroj `openai` → `true` jen při `text/event-stream`; ostatní → `true`, pokud klient neříká, že chce JSON. Vynucený upstream stream se pro klienta, který chtěl JSON, složí zpět do JSON.

### 11.2 Připravenost streamu

Před odesláním klientovi se čeká na první smysluplnou SSE událost (`ensureStreamReadiness` `or:open-sse/utils/streamReadiness.ts:851` «export async function ensureStreamReadiness(»). Limit je základ `STREAM_READINESS_TIMEOUT_MS` (czek-ai 30 000 ms) s příplatky: více než 400 položek historie +45 000, více než 150 +20 000; aspoň 15 nástrojů +15 000; tělo nad 750 000 znaků +45 000, nad 250 000 +20 000; vysoká snaha uvažování (`high`, `xhigh`, `max`, nebo přípona modelu `/-(?:x?high|max)\b/`) +30 000; model `/-thinking(?:-|$)/` +30 000; provider s formátem `claude` mimo `claude`/`anthropic` +30 000. Strop je `max(základ, STREAM_READINESS_MAX_TIMEOUT_MS, timeout executoru)`; pro czek-ai 45 000 ms, pokud executor nemá vlastní delší timeout. Nevyhovění vrací `504` s kódem `STREAM_READINESS_TIMEOUT` (typ `stream_timeout`) a zprávou `Stream produced no non-ping SSE event within <ms>ms (max=<ms>ms)`; prázdný obsah kód `empty_content`; předčasný konec kód `STREAM_EARLY_EOF`. Selhání se zapíše do logu a usage.

### 11.3 Transformace a ochrany

Upstream, který vrátil JSON místo SSE, se převede (`maybeConvertJsonBodyToSse`). Transformace: překlad `openai-responses` → `openai`, překlad z cílového formátu do klientského, nebo průchod (`createPassthroughStreamWithLogger`). Řetěz (`assembleStreamingPipeline`): hlídače, transformace, PII (je-li zapnuto), redakce přihlašovacích údajů, progress (na hlavičku), SSE heartbeat, echo modelu. Hlídač ticha má `STREAM_IDLE_TIMEOUT_MS` (czek-ai 90 000 ms) a chybu `stream stall timeout`, hlídač celkové délky chybu `stream active timeout`. Heartbeat se vkládá jen na hranici rámce; komentářový vypíná `OMNIROUTE_SSE_COMMENTS=off`.

Chyby `runStreamingResponse`: plná kapacita semaforu → `429`; zrušený hedge → `599 "Superseded by hedge sibling"` kód `hedge_cancelled`; přerušení klientem → `499 "Request aborted"`.

### 11.4 Nestream

`runNonStreamingResponse` počítá usage a cenu, zapisuje sémantickou cache a idempotenci a rozhoduje o gamifikaci. Echo jména modelu do odpovědi jen při `echoRequestedModelName`, Codex Responses nebo Claude Code klientovi. Dokončení po odpojení klienta řídí `createChatStreamController` s lhůtou `STREAM_DISCONNECT_GRACE_PERIOD_MS`.

## 12. Chyby upstreamu: klasifikace a zápis stavu

Funkce `applyProviderFailureClassification` (`or:open-sse/handlers/chatCore.ts:2810`) volá `classifyProviderError(statusCode, message, provider)`. Pro `429` u ModelScope se typ přepíše podle `classifyModelScope429` (`or:open-sse/handlers/chatCore.ts:2826`–`2836`). Pak se podle typu provede:

| Typ chyby | Zápis stavu | Kotva |
|---|---|---|
| `FORBIDDEN` | `testStatus: "banned"`, `isActive: false` (u probe jen loguje) | `or:open-sse/handlers/chatCore.ts:2859` |
| `ACCOUNT_DEACTIVATED` | s extra klíči zůstane aktivní; jinak `deactivated`, `isActive: false` | `or:open-sse/handlers/chatCore.ts:2881` |
| `QUOTA_EXHAUSTED` | u probe `credits_exhausted` bez deaktivace; jinak cooldown modelu (`lockModelIfPerModelQuota`), výchozí `COOLDOWN_MS.rateLimit`; jinak `credits_exhausted` | `or:open-sse/handlers/chatCore.ts:2920` |
| `UNAUTHORIZED` | jen `lastErrorType`, `lastError`, `errorCode` | `or:open-sse/handlers/chatCore.ts:3067` |
| `OAUTH_INVALID_TOKEN` | jen záznam, refresh je dostupný | `or:open-sse/handlers/chatCore.ts:3073` |
| `GEO_BLOCKED` | `excludeConnectionForCooldown`, `COOLDOWN_MS.geoBlocked` (24 h) | `or:open-sse/handlers/chatCore.ts:3092` |
| `REQUEST_REJECTED` | `handleRequestRejectedFailure` (růstový cooldown modelu, nikdy ban) | `or:open-sse/handlers/chatCore.ts:3105` |
| `GCP_PROJECT_REQUIRED` | `excludeConnectionForCooldown`, 24 h | `or:open-sse/handlers/chatCore.ts:3114` |
| `MODEL_NOT_FOUND` | `lockModel(…, "model_not_found", COOLDOWN_MS.notFound)` (2 min), pokud to nepřevezme `learnCopilotModelRejection` | `or:open-sse/handlers/chatCore.ts:3126` |

Chybové kódy cooldownů (`or:open-sse/config/errorConfig.ts:68` «export const COOLDOWN_MS = {»):

- `unauthorized`, `paymentRequired`, `notFound`: 2 min (`or:open-sse/config/errorConfig.ts:69` «unauthorized: 2 * 60 * 1000,»; `or:open-sse/config/errorConfig.ts:71` «notFound: 2 * 60 * 1000,»).
- `requestNotAllowed`: 5 s (`or:open-sse/config/errorConfig.ts:76` «requestNotAllowed: 5 * 1000,»).
- `rateLimit`: 2 min (`or:open-sse/config/errorConfig.ts:84` «rateLimit: 2 * 60 * 1000,»).
- `geoBlocked`: 24 h (`or:open-sse/config/errorConfig.ts:90` «geoBlocked: 24 * 60 * 60 * 1000,»).
- `TRANSIENT_COOLDOWN_MS`: 5 s (`or:open-sse/config/errorConfig.ts:65` «export const TRANSIENT_COOLDOWN_MS = 5 * 1000;»).
- Eskalaci zámku modelu popisuje kapitola 4.7.

Zápis `updateFromHeaders` a `updateFromResponseBody` (rate limit manager) se volá po každé chybě s hlavičkami (`or:open-sse/handlers/chatCore.ts:3144`–`3154`).

## 13. Záznamy volání a účtování

- Pending záznam: `trackPendingRequest(model, provider, connId, true, {…})` na startu (`or:open-sse/handlers/chatCore.ts:773`). Každá předčasná návratová cesta volá `trackPendingRequest(…, false, …)` (např. `or:open-sse/handlers/chatCore.ts:2085`, `or:open-sse/handlers/chatCore.ts:2487`).
- Log startu: `appendRequestLog({ status: "PENDING" })` (`or:open-sse/handlers/chatCore.ts:2638`).
- Pokus je zapsán přes `persistAttemptLogs` (`or:open-sse/handlers/chatCore.ts:935`). Detailní obsah těla se ukládá jen při zapnutém `call_log_pipeline_enabled` (`or:open-sse/handlers/chatCore.ts:896`–`898`).
- Selhání bez odpovědi: `saveRequestUsage(buildFailureUsageRecord(…))` (`or:open-sse/handlers/chatCore.ts:535`).
- Odpověď combo bez úspěchu v chat.ts: `recordRejectedRequestUsage` (`or:src/sse/handlers/chat.ts:1375`).
- Telemetrie: `recordTelemetry(telemetry)` na všech úspěšných i chybových exitech chat.ts (`or:src/sse/handlers/chat.ts:1367`, `or:src/sse/handlers/chat.ts:1445`).
`persistAttemptLogs` (`chatCore/attemptLogging.ts`) uloží neúspěšné HTTP pokusy, audit varování providera a nález porušení tool-call, a zavolá `saveCallLog` s poli: metoda `POST`, cesta (výchozí `/v1/chat/completions`), stav, model a požadovaný model, provider, připojení, trvání, TTFT, tokeny, zkrácené tělo požadavku a odpovědi, chyba, zdrojový a cílový formát, údaje comba, `cacheSource` (`semantic` nebo `upstream`), API klíč, `correlationId`, čekání ve frontě. Pak přes `setImmediate` vyšle `request.completed` (stav 200–399 bez chyby), nebo `request.failed`. `or:src/lib/usage/callLogs.ts:861` «export function saveCallLog(» zapisuje řádek do SQLite tabulky `call_logs` a artefakt do souboru; při `noLog` jsou těla `null`. czek-ai nastavuje retenci `CALL_LOG_RETENTION_DAYS: '7'`.

- Audit: `logAuditEvent` u proaktivní komprese (`or:open-sse/handlers/chatCore.ts:1975`) a u redirekce background úlohy (`or:open-sse/handlers/chatCore.ts:693`).

## 14. Konstanty (přehled)

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| `COMBOS_CACHE_TTL_MS` | 10 000 | ms | TTL cache seznamu comb v chat.ts | `or:src/sse/handlers/chat.ts:300` |
| `DEFER_METERED_BUDGET` | `defer-to-candidate` | — | odklad metered rozpočtu na kandidáta | `or:src/sse/handlers/chat.ts:301` |
| `TOKEN` `temperature` rozsah | 0 … 2 | — | validace vstupu | `or:src/sse/handlers/chat.ts:540` |
| `TOKEN` `top_p` rozsah | 0 … 1 | — | validace vstupu | `or:src/sse/handlers/chat.ts:548` |
| breaker `rate_limit` cooldown | 60 000 | ms | jistič s opt-in 429 hinty | `or:src/sse/handlers/chat.ts:1710` |
| breaker `quota_exhausted` cooldown | 3 600 000 | ms | jistič s opt-in 429 hinty | `or:src/sse/handlers/chat.ts:1711` |
| `STREAM_EARLY_EOF_MAX_RETRIES` | 1 | počet | retry stejného účtu při předčasném EOF | `or:src/sse/handlers/chatHelpers.ts:955` «export const STREAM_EARLY_EOF_MAX_RETRIES = 1;» |
| `STREAM_READINESS_TIMEOUT_MAX_RETRIES` | 1 | počet | retry při readiness timeoutu (mimo combo) | `or:src/sse/handlers/chatHelpers.ts:979` «export const STREAM_READINESS_TIMEOUT_MAX_RETRIES = 1;» |
| `SAME_ACCOUNT_TRANSPORT_RETRY_MAX` | 1 | počet | retry transportní chyby na stejném účtu | `or:src/sse/services/sameAccountTransportRetry.ts:20` |
| `SAME_ACCOUNT_TRANSPORT_RETRY_MIN_DELAY_MS` | 2 000 | ms | základní čekání před retry | `or:src/sse/services/sameAccountTransportRetry.ts:21` |
| `SAME_ACCOUNT_TRANSPORT_RETRY_JITTER_MS` | 1 000 | ms | jitter, vzorek ∈ [0, 1000) | `or:src/sse/services/sameAccountTransportRetry.ts:22` |
| `TURN_WAIT_TIMEOUT_MS` | 60 000 | ms | čekání na běžící identický turn | `or:open-sse/handlers/chatCore/turnExecutionGuard.ts:81` |
| `TURN_WAIT_POLL_MS` | 500 | ms | perioda kontroly turnu | `or:open-sse/handlers/chatCore/turnExecutionGuard.ts:82` |
| `DEFAULT_DEDUP_CONFIG.maxTemperatureForDedup` | 0.1 | — | nad touto teplotou se nededuplikuje | `or:open-sse/services/requestDedup.ts:23` |
| `DEFAULT_DEDUP_CONFIG.timeoutMs` | 60 000 | ms | timeout deduplikace | `or:open-sse/services/requestDedup.ts:24` |
| `MAX_INFLIGHT` | 1 000 | počet | max. souběžných dedup hashů | `or:open-sse/services/requestDedup.ts:13` |
| `PROACTIVE_COMPRESSION_DEFAULT_RATIO` | 0.7 | poměr | práh proaktivní komprese | `or:src/lib/db/compression.ts:1056` |
| `PROACTIVE_COMPRESSION_CACHE_TTL_MS` | 30 000 | ms | cache poměru | `or:src/lib/db/compression.ts:1059` |
| `DEFAULT_FETCH_TIMEOUT_MS` | 600 000 | ms | výchozí timeout požadavku | `or:src/shared/utils/runtimeTimeouts.ts:9` |
| `DEFAULT_STREAM_IDLE_TIMEOUT_MS` | 600 000 | ms | idle timeout streamu | `or:src/shared/utils/runtimeTimeouts.ts:10` |
| `DEFAULT_STREAM_ACTIVE_TIMEOUT_MS` | 1 260 000 | ms | tvrdý strop streamu | `or:src/shared/utils/runtimeTimeouts.ts:24` |
| `DEFAULT_SSE_HEARTBEAT_INTERVAL_MS` | 15 000 | ms | keepalive SSE | `or:src/shared/utils/runtimeTimeouts.ts:26` |
| `DEFAULT_STREAM_READINESS_TIMEOUT_MS` | 80 000 | ms | čekání na první událost | `or:src/shared/utils/runtimeTimeouts.ts:27` |
| `DEFAULT_STREAM_READINESS_MAX_TIMEOUT_MS` | 180 000 | ms | horní mez adaptivního prodloužení | `or:src/shared/utils/runtimeTimeouts.ts:28` |
| `DEFAULT_STREAM_DISCONNECT_GRACE_PERIOD_MS` | 10 000 | ms | ochranná lhůta po odpojení klienta | `or:src/shared/utils/runtimeTimeouts.ts:52` |
| `COOLDOWN_MS.rateLimit` | 120 000 | ms | cooldown účtu po 429 | `or:open-sse/config/errorConfig.ts:84` |
| `COOLDOWN_MS.requestNotAllowed` | 5 000 | ms | cooldown při „request not allowed“ | `or:open-sse/config/errorConfig.ts:76` |
| `COOLDOWN_MS.notFound` | 120 000 | ms | zámek modelu při 404 | `or:open-sse/config/errorConfig.ts:71` |
| `COOLDOWN_MS.geoBlocked` | 86 400 000 | ms | geo blokace (24 h) | `or:open-sse/config/errorConfig.ts:90` |
| `TRANSIENT_COOLDOWN_MS` | 5 000 | ms | přechodný cooldown | `or:open-sse/config/errorConfig.ts:65` |
| `BACKOFF_CONFIG` | základ 1 000, max. 120 000, úroveň 15 | ms | exponenciální cooldown (`base*2^level`) | `or:open-sse/config/errorConfig.ts:59` «export const BACKOFF_CONFIG» |
| `DEFAULT_STRATEGY_TRAITS` | — | — | výchozí traity strategie | `or:open-sse/services/combo/strategyRegistry.ts:89` |
| Výchozí strategie comba | `"priority"` | — | pokud není uvedena nebo je neznámá | `or:open-sse/services/combo/comboSetup.ts:81` «normalizeRoutingStrategy(combo.strategy || "priority")» |
| `DEFAULT_COMBO_TARGET_TIMEOUT_MS` | 120 000 | ms | základ timeoutu cíle | `or:open-sse/services/comboConfig.ts:32` «export const DEFAULT_COMBO_TARGET_TIMEOUT_MS = 120_000;» |
| `DECLARED_FIRST_OUTPUT_WAIT_CAP_MS` | 180 000 | ms | strop čekání na první výstup | `or:open-sse/services/comboConfig.ts:42` «export const DECLARED_FIRST_OUTPUT_WAIT_CAP_MS = 180_000;» |
| `COMBO_TARGET_TIMEOUT_WAIT_BUFFER_MS` | 10 000 | ms | rezerva nad rozpočet čekání | `or:open-sse/services/comboConfig.ts:52` «export const COMBO_TARGET_TIMEOUT_WAIT_BUFFER_MS = 10_000;» |
| `COMBO_LOOP_SAFETY_TIMEOUT_MS` | 600 000 | ms | pojistka smyčky comba | `or:open-sse/services/combo/comboPredicates.ts:58` «export const COMBO_LOOP_SAFETY_TIMEOUT_MS = 10 * 60» |
| `COMBO_SAFETY_DRAIN_MS` | 2 000 | ms | doběh po pojistce | `or:open-sse/services/combo/comboPredicates.ts:62` «export const COMBO_SAFETY_DRAIN_MS = 2000;» |
| `MAX_COMBO_DEPTH` | 3 (strop 10) | počet | vnoření comb | `or:open-sse/services/combo/comboPredicates.ts:125` «export const MAX_COMBO_DEPTH = 3;» |
| `MAX_GLOBAL_ATTEMPTS` | 30 (strop 200) | počet | pokusy na požadavek | `or:open-sse/services/combo/comboPredicates.ts:131` «export const MAX_GLOBAL_ATTEMPTS = 30;» |
| `MAX_FALLBACK_WAIT_MS` | 5 000 | ms | nejdelší čekání před dalším cílem | `or:open-sse/services/combo/comboPredicates.ts:130` «export const MAX_FALLBACK_WAIT_MS = 5000;» |
| `IDENTICAL_MODEL_ERROR_STREAK` | 3 | počet | stejné chyby 400 zastaví combo | `or:open-sse/services/combo/comboPredicates.ts:146` «export const IDENTICAL_MODEL_ERROR_STREAK = 3;» |
| `COMBO_FAILURE_THRESHOLD` | 3 | počet | selhání comba před zrušením pinu | `or:open-sse/services/combo/failureTracker.ts:33` «export const COMBO_FAILURE_THRESHOLD = 3 as const;» |
| `HEDGE_MAX_BODY_BYTES` | 262 144 | B | největší hedgované tělo | `or:open-sse/services/combo/comboAttemptLoop.ts:76` «const HEDGE_MAX_BODY_BYTES = 256 * 1024;» |
| `MAX_RR_COUNTERS` | 500 | počet | počítadla rotace | `or:open-sse/services/combo/rrState.ts:21` «export const MAX_RR_COUNTERS = 500;» |
| `COMBO_COOLDOWN_WAIT_MARGIN_MS` | 50 | ms | rezerva k čekání | `or:open-sse/services/combo/comboCooldownRetry.ts:195` «export const COMBO_COOLDOWN_WAIT_MARGIN_MS = 50;» |
| `DEFAULT_WINDOW_MS` | 5 000 | ms | okno idempotence | `or:src/lib/idempotencyLayer.ts:15` «const DEFAULT_WINDOW_MS = 5000;» |
| `INTRA_RETRY_MAX_HINT_MS` | 4 000 | ms | nejdelší nápověda pro opakování 429 | `or:open-sse/executors/rateLimitIntraRetry.ts:12` «export const INTRA_RETRY_MAX_HINT_MS = 4_000;» |
| `RETRY_CONFIG` | 2× / 2 000 | počet / ms | opakování 429 v executoru | `or:open-sse/executors/base.ts:632` «static readonly RETRY_CONFIG = { maxAttempts: 2» |
| `DEFAULT_FETCH_START_TIMEOUT_CAP_MS` | 110 000 | ms | strop čekání na hlavičky streamu | `or:open-sse/utils/fetchStartTimeoutPolicy.ts:37` «export const DEFAULT_FETCH_START_TIMEOUT_CAP_MS = 110_000;» |
| `DEFAULT_MAX_TIMEOUT_MS` | 180 000 | ms | strop adaptivní připravenosti bez nastavení | `or:open-sse/utils/streamReadinessPolicy.ts:23` «const DEFAULT_MAX_TIMEOUT_MS = 180_000;» |
| Max. pokusů executoru | 1 (3 pro `codex` a ModelScope) | počet | smyčka v executeProviderRequest | `or:open-sse/handlers/chatCore/executeProviderRequest.ts:250` |
| Sleep ModelScope retry | `getModelScopeRetryDelayMs` | ms | odložené opakování 429 | `or:open-sse/handlers/chatCore/executeProviderRequest.ts:479` |

## 15. Vypínače (proměnné prostředí a příznaky)

| Vypínač | Výchozí | Efekt na cestu | Kotva |
|---|---|---|---|
| `OMNIROUTE_TRACE` / `DEBUG` | vypnuto | stage trace v logu | `or:open-sse/handlers/chatCore.ts:470` |
| `EMPTY_STREAM_SIBLING_RECOVERY_ENABLED` (flag) | vypnuto | sourozenecké zotavení z prázdného streamu | `or:src/sse/handlers/chat.ts:1465` |
| `STREAM_EARLY_EOF_SIBLING_FAILOVER_ENABLED` (flag) | vypnuto | jeden sourozenecký hop po předčasném EOF | `or:src/sse/handlers/chatHelpers.ts:999` |
| `AUTH_LOG_INCLUDE_ACCOUNT_ID` (flag) | vypnuto | prefix id účtu v logu | `or:src/sse/handlers/chat.ts:2003` |
| `CAPABILITY_FILTER_ENABLED` (flag) | vypnuto | kontrola schopností modelu vůči požadavku | `or:open-sse/handlers/chatCore.ts:2478` |
| `NATIVE_CODEX_REACTIVE_COMPACTION_ENABLED` (flag) | vypnuto | reaktivní kompakce u nativní Codex historie | `or:open-sse/handlers/chatCore.ts:1253` |
| `PROVIDER_SAFETY_STOPS_TERMINAL` (flag) | vypnuto | latch bezpečnostních zastavení v combo | `or:open-sse/services/combo.ts:776` |
| `STREAM_ACTIVE_TIMEOUT_MS` | 1 260 000 ms, 0 = vypnuto | tvrdý strop streamu | `or:src/shared/utils/runtimeTimeouts.ts:172` |
| `REQUEST_TIMEOUT_MS` | 600 000 ms | sdílený timeout pro FETCH/STREAM | `or:src/shared/utils/runtimeTimeouts.ts:146` |
| `STREAM_IDLE_TIMEOUT_MS` | dědí `REQUEST_TIMEOUT_MS` | idle timeout | `or:src/shared/utils/runtimeTimeouts.ts:163` |
| `STREAM_READINESS_TIMEOUT_MS` | dědí `REQUEST_TIMEOUT_MS` | čekání na první událost | `or:src/shared/utils/runtimeTimeouts.ts:182` |
| `SSE_HEARTBEAT_INTERVAL_MS` | 15 000 ms | keepalive | `or:src/shared/utils/runtimeTimeouts.ts:199` |
| `STREAM_DISCONNECT_GRACE_PERIOD_MS` | 10 000 ms | ochranná lhůta po odpojení | `or:src/shared/utils/runtimeTimeouts.ts:208` |
| `OMNIROUTE_PROVIDER_BREAKER_OAUTH_COOLDOWN_MS` | 300 000 ms | cooldown jističe OAuth profilu | `or:open-sse/config/constants.ts:295` |
| `x-omniroute-compression` (hlavička) | — | per-požadavek přepis komprese (`off` vypne výstupní styly) | `or:open-sse/handlers/chatCore.ts:1466` |
| `x-omniroute-no-memory` (hlavička) | — | vypne injekci paměti | `or:open-sse/handlers/chatCore.ts:1194` |
| `x-omniroute-thinking-marker` (hlavička) | UA politika | zapnutí/vypnutí `</think>` markeru | `or:open-sse/handlers/chatCore.ts:1020` |
| `x-omniroute-session-id` (hlavička) | — | session tag pro call_logs | `or:open-sse/handlers/chatCore.ts:916` |
| `x-internal-test: combo-health-check` | — | live test comba, obchází jistič a cooldown | `or:src/sse/handlers/chat.ts:658` |
| `echoRequestedModelName` (nastavení) | vypnuto | echo názvu požadovaného modelu v odpovědi | `or:open-sse/handlers/chatCore.ts:886` |
| `call_log_pipeline_enabled` (nastavení) | vypnuto | detailní logování těla a chunků | `or:open-sse/handlers/chatCore.ts:896` |
| `globalFallbackModel` (nastavení) | prázdné | globální záloha po 502/503 comba | `or:src/sse/handlers/chat.ts:1315` |
| Hlavičky w/ `X-Route-Model` | — | přepis modelu pro routing | `or:src/sse/handlers/chat.ts:597` |

Nastavení czek-ai, která mění běh OmniRoute (z `src/omniroute.js`):

- `OMNIROUTE_SERVER_HOST: '127.0.0.1'` — bind jen na loopback (`src/omniroute.js:410` «OMNIROUTE_SERVER_HOST: '127.0.0.1',»).
- `OMNIROUTE_BASE_URL: this.url` (`src/omniroute.js:412` «OMNIROUTE_BASE_URL: this.url,»).
- `OMNIROUTE_NO_UPDATE_NOTIFIER: '1'` (`src/omniroute.js:378`).
- `OMNIROUTE_CLI_SKIP_REPO_ENV: '1'` (`src/omniroute.js:379`) — nečíst vzorový `.env` z balíčku.
- `OMNIROUTE_AGENT_GOAL_POLICY_ENABLED: 'false'` (`src/omniroute.js:432` «OMNIROUTE_AGENT_GOAL_POLICY_ENABLED: 'false',»). Bez toho by heuristika „/goal“ mohla prodloužit čekání až na 600 s.

## Hranice výkladu

Tato kapitola nepopisuje vnitřek jednotlivých překladačů (`translator/request/*`, `translator/response/*`), executory, které přepisují `BaseExecutor.execute`, strategie řazené podle kvót (`combo/quotaStrategies.ts`, `quotaShareStrategy.ts`), `checkFallbackError`, předletovou kontrolu kvót účtu, vnitřek `streamingTail.ts` a `nonStreamingResponse.ts`, úložiště cache a kompresní enginy. Jejich názvy jsou uvedeny jen tam, kde je volá popsaná cesta.
