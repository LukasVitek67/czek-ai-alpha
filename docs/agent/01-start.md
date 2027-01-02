# 01 Start appky: od spuštění exe po okno připravené psát

Kapitola popisuje, co czek-ai (Electron, v tomto repozitáři) dělá od spuštění `czek-ai.exe` až po okno OpenCode, do kterého lze psát. Hlavní soubor je `src/main.js`: při načtení nastaví globální stav a hlídače, v `app.whenReady` načte nastavení, zapíše zástupce a spustí úvodní okno. Úvodní okno pak paralelně zajistí OpenCode a Git Bash (`ensureOpencode`, `ensureGit`) a OmniRoute (`startOmniOrWarm`, nebo na čistém PC `installOmniBackground`). Záložní proxy (`startProxy`) a závodní proxy (`startRace`) běží vedle, aby OpenCode měl na co směrovat ještě před naběhnutím OmniRoute. Nakonec `openMain` → `openOpencodeWindow` spustí server OpenCode (`src/opencodeServer.js`), zapíše mu konfiguraci (`syncOpencodeConfig`), upraví jeho webové rozhraní (`src/ocPatch.js`) a otevře okno.

Vstup: spuštění `czek-ai.exe` (nebo `node`/Electron se zdrojáky), volitelně přepínače `--proxy`, `--classic`, `--keys-file=`, `--export-keys=`, `--import-keys=`, `--self-report`, `--priprav-tridu`.

Výstup: otevřené okno `czek-ai` s webovým rozhraním OpenCode (`ocWin`), běžící server OpenCode na portu 4096 (nebo náhradním), závodní proxy na portu 20139, záložní proxy na `settings.proxyPort` (4545), a OmniRoute na portu 20129 (nebo náhradním), pokud se podařilo nastartovat.

Sousední kapitoly: `02-konfigurace.md` (zápis konfigurace OpenCode), `03-okno-a-odeslani.md` (okno OpenCode a odeslání zprávy), `06-guard-rizeni.md` až `09-guard-weby-a-hry.md` (plugin czek-guard), `10-prohlizec-a-okna.md`, `11-omniroute-plugin.md` (OmniRoute a jeho plugin), `12-zavod-modelu.md` (závodní proxy).

## 1. Načtení modulu (před `app.whenReady`)

Pořadí shora dolů podle souboru `src/main.js`:

1. `src/main.js:2` ignoruje chyby `EPIPE` na stdout/stderr.
2. `src/main.js:7-8` obalí `ipcMain.handle` a `ipcMain.on`, aby se každý kanál uložil do mapy `bridgeHandlers` a `bridgeSync` (kvůli webovému mostu VS Code).
3. `src/main.js:62-75` obalí `ipcMain.handle` podruhé: každé volání z oken se zapisuje do úplného logu (`fullLog`). Opakované stejné argumenty se nezapisují, jen se počítají a jednou za 5 minut se zapíše souhrn (`setInterval` na `300000` ms, `src/main.js:57-61`). Klíče (`key`, `apikey`, `api_key`, `token`, `secret`, `password`) se nahrazují `[REDACTED]` (`SECRET_KEY`, `src/main.js:39`).
4. `src/main.js:105` `HEADLESS = process.argv.includes('--proxy')`: bez okna, jen proxy.
5. `src/main.js:108` `CLASSIC = process.argv.includes('--classic')`: původní chat místo OpenCode.
6. `src/main.js:111` pokud je `ZDARMA_USER_DATA`, nastaví se `userData` na tuto cestu (testy).
7. `src/main.js:113-116` jazyk prohlížeče: čte `lang` z `settings.json` v `userData`; `cs` → `--lang=cs`, jinak `en-US`. Při chybě čtení `en-US`.
8. `src/main.js:117-122` při `ZDARMA_HIDDEN` přidá přepínače `CalculateNativeWinOcclusion`, `disable-renderer-backgrounding`, `disable-backgrounding-occluded-windows`, aby okno mimo obrazovku dál kreslilo.
9. `src/main.js:128` vytvoří `PublicTier` (veřejný tierlist); `src/main.js:131-143` funkci `startPublicTier` jen definuje, volá se až na konci `whenReady` (krok 2.26).
10. `src/main.js:145-153` `logLine` zapisuje do `userData/zdarma.log`. Když soubor přesáhne 1 MB (`1024 * 1024`), přejmenuje se na `.old`.
11. `src/main.js:234-235` registruje `uncaughtException` a `unhandledRejection` do logu.
12. `src/main.js:242-275` výchozí `DEFAULTS` nastavení (viz tabulka vypínačů níže).
13. `src/main.js:402` `raceN()` (sekce 6).
14. `src/main.js:1069` `ocWin = null`; `src/main.js:1065` `ocServer = new OpencodeServer()`.
15. `openOpencodeWindow` je definovaná v `src/main.js:1921` (viz krok 8).

Při načtení modulu se dále zaregistrují časovače a posluchače, které běží nezávisle na sekvenci v sekci 2 (každý sám kontroluje, zda má co dělat):

| Perioda | Co dělá | Podmínka | Kotva |
|---|---|---|---|
| 60 s | dotáže se FreeLLMAPI na seznam modelů, při změně `registry.invalidate()` a `scheduleOmniSync()` | OmniRoute `ready`, poskytovatel zapnutý s klíčem | `src/main.js:948` «}, 60000).unref();» |
| 5 s | zamrzlé okno (`ocHangSince`, sekce 12) | | `src/main.js:1390` «if (!ocHangSince» |
| 5 s | hlídač obsahu stránky (sekce 12) | | `src/main.js:1389` «setInterval(async () => {» |
| 20 s | `omni.healExpired()` a `omni.syncCooldowns()` | OmniRoute `ready` | `src/main.js:2588` «}, 20000).unref?.();» |
| 15 s | upozornění monitoru, soubor `logs/monitor-now.json` | úplný log zapnutý | `src/main.js:2599` «}, 15000).unref?.();» |
| poprvé za 2 min, pak 30 min | `runKeyHealth(true)`: OmniRoute ověří uložené klíče | OmniRoute `ready`, modely zdarma použité za posledních 48 h a od minulé zkoušky přes 6 h (`idleChecks().keys()`) | `src/main.js:3703` «setTimeout(() => runKeyHealth(idleChecks().keys()), 2 * 60e3);» |

Mimo hlavní handler jsou registrované další `app.whenReady().then(...)`: kontrola okna po probuzení PC (`src/main.js:1450`), kontrola vydání jen když je `UPDATE_KIND` (`src/main.js:3094` «if (UPDATE_KIND) app.whenReady().then») a na Linuxu zápis značky pro X11 záchranu (`src/main.js:4086`). `UPDATE_KIND` je `null` při `CZEK_NO_AUTO_UPDATE`, jinak `CZEK_UPDATE_KIND`, jinak u zabalené appky `portable`, `setup` nebo `linux`. `INSTALLED` = `UPDATE_KIND === 'setup'`. Kontrola vydání: první za `CZEK_UPDATE_DELAY_MS` (10000 ms), jen když je známá novější verze nebo od poslední kontroly uběhlo 15 min; dál každých 5 min se stejnou podmínkou 15 min (`src/main.js:3093` «const UPDATE_INTERVAL_MS = 15 * 60000;»). Nainstalovaná verze nový instalátor rovnou stáhne do `%TEMP%/czek-ai-update` (časový limit dotazu na API 15 s, stažení 15 min; ověřuje velikost a SHA-256), ostatní druhy jen upozorní (`src/releaseUpdate.js`).

Zámek jedné instance: `src/main.js:4062-4063` `app.requestSingleInstanceLock()`, při neúspěchu `app.exit(0)`. Druhé spuštění pošle `second-instance` (`src/main.js:4089-4098`): s `--proxy` nic, s `--classic` otevře `openZdarma('chat')`, jinak fokusuje `ocWin` nebo zavolá `openMain()`. Volání je odloženo přes `setTimeout(..., 0)`, protože okno vytvořené přímo v události shazovalo renderer (komentář `src/main.js:4091-4092`). Běží-li ještě start (úvodní okno je otevřené), handler jen fokusuje úvodní okno a hlavní okno nechá na hlavní sekvenci (`src/main.js:4676` «if (splashOpen()) { splash.focus(); return; }»).

Záchrana Waylandu na Linuxu: `src/main.js:4075-4088` na Linuxu s `WAYLAND_DISPLAY` (a bez `CZEK_NO_X11_FALLBACK`, bez `--ozone-platform=`) spustí odpojený podproces `node -e` s `X11_WATCHDOG` (`src/main.js:4070-4074`). Po `CZEK_X11_FALLBACK_MS` (výchozí `15000` ms, `src/main.js:4079`) zkontroluje značku `czek-ready-<pid>` v `os.tmpdir()`. Když existuje, smaže ji a skončí. Když chybí a rodič žije, zapíše do logu, pošle rodiči `SIGKILL` a po 1000 ms spustí `APPIMAGE` nebo `execPath` se stejnými argumenty plus `--ozone-platform=x11`. Marker zapisuje `app.whenReady` (`src/main.js:4086`).

## 2. `app.whenReady` (hlavní sekvence)

Handler je `src/main.js:4109`. Běží v tomto pořadí:

1. `if (!gotLock) return;` (`src/main.js:4110`).
2. Log `[app] start <verze> <exe>` (`src/main.js:4111`).
3. Vývojová verze (`DEV_DIR`, `src/main.js:4112-4122`): pokud není `--dev-updated`, zavolá `devUpdate.startup(...)`. Výsledek `relaunch` restartuje s `--dev-updated`, `helper`/`busy` ukončí. Potom `git rev-parse --short HEAD` do logu. `devRoot` uzná složku jen se značkou `.git/czek-dev-channel`. `devUpdate.startup`: probíhá-li aktualizace (`.git/czek-dev-updating` mladší než 5 min) vrací `busy`; `git fetch origin main` s limitem 6000 ms; nové commity použije jen na čisté větvi `main` bez vlastních commitů. Změna `package.json` nebo `package-lock.json` na Windows spustí pomocný skript (`helper`: sloučit, `npm install`, spustit znovu), jinak `git merge --ff-only`; `relaunch` se vrací jen při změně v `src/`, `skills/`, `build/` nebo `package*.json`.
4. `loadSettings()` (`src/main.js:4123`, tělo v `src/main.js:331-372`, viz krok 3).
5. `nativeTheme.themeSource = settings.colorScheme`, pokud je nastavené (`src/main.js:4124`).
6. Instalovaná verze na Windows (`INSTALLED`): pokud chybí `czek-ai.lnk` v nabídce Start, vytvoří ho `shell.writeShortcutLink` (cíl `process.execPath`, popis `czek-ai`, `appUserModelId` shodné s `appId` sestavení, `src/main.js:4125-4140`).
7. FreeLLM brána: pokud není `ZDARMA_SKIP_NET` a (`autoStart === true`, nebo je klíč a `autoStart !== false`), spustí `freellmGateway.start` za 800 ms (`src/main.js:4141-4143`).
8. `setLocalToolDirs()` (`src/main.js:4144`, sekce 4.5).
9. `cleanStaleSnapshotLocks()` (`src/main.js:4145-4148`) maže soubory `index.lock` starší než 5 min ve složkách `~/.local/share/opencode/snapshot` a `$XDG_DATA_HOME/opencode/snapshot`, do hloubky 3 (`src/cleanup.js:72` «minAgeMs = 5 * 60e3»).
10. Příkazové přepínače bez okna (`src/main.js:4151-4159`): `--keys-file=` nastaví `settings.keysFile` a zavolá `syncKeysFile()`, `--import-keys=` doplní klíče a uloží nastavení, `--export-keys=` je zapíše; pak `app.quit()` (ne `app.exit`, aby se zapsal šifrovací klíč `safeStorage`). Obdobně `--self-report[=dny]` (`src/main.js:4161-4167`, výchozí 2 dny) zapíše report a skončí a `--priprav-tridu[=cesta]` (`src/main.js:4168-4175`) ukáže úvodní okno, připraví složku pro třídu (sekce 4.6), okno zavře a skončí.
11. `withSplash = !HEADLESS && !CLASSIC` (`src/main.js:4177`); při `true` se ukáže úvodní okno (`showSplash`, `src/main.js:4178`).
12. `syncKeysFile()` (`src/main.js:4179`, sekce 10).
13. Pokud je `settings.vaultCode`, `runVaultSync('start')` na pozadí (`src/main.js:4180`).
14. `importOpencodeKeys()` (`src/main.js:4181`), `startFullLog()` (`src/main.js:4182`, sekce 10).
15. `HEADLESS` (`src/main.js:4183-4197`): `--port=N` přepíše `settings.proxyPort`, `settings.proxy = true`, `startProxy()`. Když proxy neběží, ukončí se s kódem `0`, pokud `proxy.portBusy`, jinak `1`. Jinak vypíše adresu a spustí `startOmni()` na pozadí.
16. `CLASSIC` (`src/main.js:4198`): `createWindow('chat')`, `startOmni()`, `startProxy({ fallbackPort: true })`, konec.
17. `splashSet('setup', 'done')` (`src/main.js:4199`).
18. Paralelně (`src/main.js:4201-4204`): `toolsReady = Promise.all([ensureOpencode(), ensureGit()])`. Po něm, bez čekání sekvence, `ensureAgentBrowser()` (přeskočí se při `settings.agentBrowser === false`, `ZDARMA_SKIP_NET`, nebo `ZDARMA_USER_DATA` bez `CZEK_AGENT_BROWSER`) a `ensureRemoteSkills()` (přeskočí se při `settings.remoteSkills === false`, `ZDARMA_SKIP_NET`, nebo `ZDARMA_USER_DATA` bez `CZEK_REMOTE_SKILLS`; po úspěšném stažení `syncSkills()` a `refreshOpencodeModels()`).
19. Větvení OmniRoute (`src/main.js:4206-4218`):
   - `settings.router === 'zdarma'`: úvodní okno `omni` → `skip` s textem `splash.omniOff`.
   - OmniRoute nenalezen (`!findOmni()`): nastaví `splashState.hint`, `splashSet('omni', 'run', …, 0)` a `omniReady = installOmniBackground()` (neblokuje, ale níže se čeká).
   - OmniRoute nalezen: úvodní okno `omni` → `run` (`splash.omniWait`), `await startOmniOrWarm()`. Když `omni.ready` nebo `omniWarming`, úvodní okno `done`, jinak `skip`. Běží-li to déle než 6 s, úvodní okno nabídne „Začít hned“ (oddíl 4).
20. `if (!proxy.server) startProxy({ fallbackPort: true })` (`src/main.js:4219`), neblokuje.
21. `await toolsReady` (`src/main.js:4220`).
22. Průvodce: během instalace OmniRoute (okno chatu ještě není) se otevře průvodce klíči ve vlastním okně (`openWizardIfNeeded`, když `WIZARD.needsWizard(settings)`; `ZDARMA_HIDDEN` jen se `ZDARMA_WIZARD=1`). Jakmile je okno chatu připravené, vlastní okno se zavře (pokud v něm není rozepsaný klíč) a pokračuje **průvodce nastavením přímo v okně chatu** (`src/setupGuide.js`): při prvním spuštění se otevře sám (`settings.setup.seen`), má 6 kroků (`src/setup.js`: vzhled, klíče, předplatné, agent, záloha, zkouška). Hotovost se počítá ze skutečného nastavení, klíče nejde jen potvrdit (musí jich být aspoň 3). Dokud nejsou hotové všechny, je nad polem zprávy připomínka; skrytí platí jen do dalšího spuštění (`remindMuted` v paměti hlavního procesu). V testech (`ZDARMA_HIDDEN`) jen s `CZEK_SETUP=1`.
23. `await omniReady` (`src/main.js:4233`). Na čistém PC to znamená čekat na celou instalaci OmniRoute (viz kapitola 5), před otevřením okna OpenCode. „Začít hned“ čekání ukončí (oddíl 4, `earlyStart`).
24. `await startDesign()` (`src/main.js:4234`): když `settings.design !== false`, spustí server plátna (`src/designMain.js`), ten nastaví `CZEK_DESIGN_URL`; chyba se jen zapíše. Potom `await openMain()` (`src/main.js:4235`).
25. Po otevření okna: pokud průvodce zůstal otevřený, pořád chybí klíč a není `ZDARMA_HIDDEN`, přenese se dopředu (`win.show(); win.moveTop(); win.focus()`, `src/main.js:4239-4243`).
26. `startPublicTier()` (`src/main.js:4244`), `startWebBridge()` (`src/main.js:4245`, chyba do logu).
27. Vývojová verze: `tick` každých `CZEK_DEV_POLL_MS` (výchozí `10 * 60e3` ms), první po `min(60e3, every)` (`src/main.js:4246-4251`).
28. Minutu po startu `cleanBrowserProfiles()` (`src/cleanup.js:108` «async function cleanBrowserProfiles(») smaže v dočasné složce `czek-web-`, `czek-app-` a `czek-clone-` + 6 znaků starší než 24 h (profily skrytého prohlížeče po pádu). Úklid starých rozbalených kopií přenosné verze (`PORTABLE_EXECUTABLE_FILE`, jen zabalené exe): 30 s po startu, `cleanStaleUnpacks()` (`src/main.js:4252-4263`).
29. Diagnostika `ZDARMA_DEBUG_OPEN` (`src/main.js:4265-4276`), jen v testech.

Pozor na pořadí: `await omniReady` a `await startDesign()` jsou před `openMain()`, takže okno OpenCode se neotevře, dokud neskončí instalace OmniRoute (když chyběla). Komentář u průvodce to potvrzuje (`src/main.js:4230-4238`). Výjimka je „Začít hned“ (oddíl 4).

## 3. Nastavení (`loadSettings`, `saveSettings`)

- Soubor: `userData/settings.json` (`SETTINGS_FILE`, `src/main.js:236`). `userData` = `app.getPath('userData')` (`src/main.js:124`), nebo `ZDARMA_USER_DATA`.
- Migrace ze staré složky `%APPDATA%\Zdarma` (`src/main.js:333-343`): kopíruje `usage.json`, `usage-projects.json`, `sessions` jen tam, kde v nové složce chybí. Nastavení se čte také ze staré složky a sloučí se (`src/main.js:347-350`); nové hodnoty mají přednost. Migrace se přeskočí při `ZDARMA_USER_DATA`. Nečitelný nebo chybějící soubor znamená prázdný objekt, tedy `DEFAULTS`.
- Úpravy po načtení: `ocClassicLayout` se vždy nastaví na `true` (`src/main.js:393` «s.ocClassicLayout = true;»), `ocLook === 'opencode'` se smaže (`src/main.js:394` «delete s.ocLook;»), starý zapnutý `unfiltered` bez `showUnfiltered` zapne `showUnfiltered`, `vaultCode` se dešifruje, nastaví se jazyk `I18N`. Byl-li klíč zachráněn ze staré složky, nastavení se hned uloží (`src/main.js:399` «if (recovered)»).
- `DEFAULTS` (`src/main.js:242-275`): `providers: {}`, `customProviders: []`, `favorites: []`, `model: 'auto'`, `mode: 'ask'`, `fallback: true`, `temperature: ''`, `lastCwd: ''`, `recentCwds: []`, `unfiltered: false`, `uncensoredMarks: []`, `proxy: true`, `proxyPort: 4545`, `pinnedFolders: []`, `recentFolders: []`, `forgotFolders: []`, `ocClassicLayout: true`, `tiers: {}`, `ocOnlyTiers: true`, `ocProviders: true`, `preferFamilies: ['kimi', 'deepseek-v4', 'glm']`, `router: 'omniroute'`, `lang: 'en'`, `showUnfiltered: false`, `browser: true`, `browserAutoShow: true`, `webai: { enabled: false, services: {} }`, `ocAutoAllow: false`, `ocFullAuto: false`, `keysFile: ''`.
- Klíče jsou šifrované přes `safeStorage` s prefixem `enc:` (`enc`, `src/main.js:308-318`). Bez keyringu se uloží čitelně a zapíše se jednou varování do logu. `dec` (`src/main.js:319-329`) zkusí `safeStorage.decryptString`, pak legacy DPAPI klíč z `Local State` staré složky (`decLegacy`, `src/main.js:295-305`, PowerShell s `ProtectedData.Unprotect` s timeoutem `8000` ms, `src/main.js:288`).
- Při uložení (`saveSettings`, `src/main.js:374-384`) se šifruje klíče poskytovatelů, vlastních poskytovatelů a `vaultCode`, zapíše JSON s odsazením 2, pak `scheduleOmniSync()` (za 1500 ms, jen když OmniRoute běží), `writeKeysFile()` a `scheduleVaultSync()` (za 2500 ms, jen s `vaultCode` a když se otisk klíčů liší od posledního synchronizovaného).
- `publicSettings()` (`src/main.js:861-880`) před odesláním do okna znovu načte klíče z disku, když v paměti chybí, a maskuje je funkcí `mask` (`src/main.js:859`): klíč delší než 10 znaků se zkrátí na prvních 4 a posledních 4 znaků oddělené `…`, kratší na `••••`.

## 4. Úvodní okno a stahování nástrojů (`ensureOpencode`, `ensureGit`)

### 4.1 Společné

- `retryOffline(step, fn)` (`src/main.js:3901-3912`): při síťové chybě (`isNetErr`, `src/main.js:3900`) opakuje `fn` každých `ZDARMA_OFFLINE_RETRY_MS` (výchozí `10000` ms), nejdéle `ZDARMA_OFFLINE_WAIT_MIN` (výchozí `30` min). Pokaždé zapíše do logu a do úvodního okna hlášku `splash.offline`.
- **„Začít hned“** (`src/main.js:4327` «function offerEarly() {»): až je připravený OpenCode a Git, úvodní okno ukáže tlačítko, když se OmniRoute instaluje, nebo když nabíhá déle než 6 s. Klik (`splash:early`) nebo „Teď ne, chci psát“ v průvodci vyřeší `earlyStart` (`src/main.js:724` «const earlyStart = new Promise((resolve) => {»): okno se otevře v záložním směrování a `createOpencodeWindow` místo čekání na OmniRoute jen spustí závod, aby měl agent prohlížeč a další nástroje. Pod polem je „Dokončuji instalaci na pozadí (N %)“. `switchToOmni` (`src/main.js:730` «async function switchToOmni() {») pak počká, až agent nepracuje a v poli není nic rozepsaného, zapíše nastavení s OmniRoute a restartuje OpenCode; chat zůstane otevřený. Měřeno 25. 12. 2026 (OmniRoute na disku, čistá data): okno za 13 s místo 83 s.
- Úvodní okno (`showSplash`, `src/main.js:3769-3788`): 440 × 380 px bez rámu, neměnitelná velikost, soubor `renderer/splash.html`, preload `splashPreload.js`; ukáže se na `ready-to-show`. Kroky v pořadí `setup`, `opencode`, `git`, `omni`, `server`, `window` (`src/main.js:4306` «const SPLASH_STEPS = ['setup'»), stavy `wait`, `run`, `done`, `skip`, `error`. `splashSet(id, state, detail, progress)` stav uloží a pošle zprávu `splash:state` (jazyk, verze, čas startu, nadpis, nápověda `splashState.hint` nebo `splash.hint`, kroky). `closeSplash()` okno zničí.
- `splashDownload(step)`: při `download` píše `splash.dl` s MB a procenty, nejvýš jednou za 150 ms (`src/main.js:4451` «if (now - last < 150»); při `cache` píše `splash.fromClass` se 100 %; při `extract` a `verify` `splash.ocVerify` se 100 %.
- Za síťovou chybu se považuje shoda s regulárním výrazem (přes `message`, `cause.code` a `cause.message`) `/fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR|socket hang up|terminated|network|timeout|aborted due to timeout/i` (`src/main.js:3899`). Jiná chyba se vyhodí hned.

### 4.2 OpenCode (`ensureOpencode`, `src/main.js:4012-4029`)

1. `setOcLocalDir(OC_LOCAL_DIR())` (`src/main.js:4013`).
2. Pokud `findOpencode()` najde binárku, úvodní okno `opencode` → `done`, vrátí `true`.
3. Jinak jednou stáhne přes `installOpencode({ dir: OC_LOCAL_DIR(), … })` (zapouzdřeno `retryOffline`). Při úspěchu `done`, při chybě `error` s textem chyby a `false`. Souběžná volání sdílejí `ocInstallPromise`. Po neúspěchu sekvence pokračuje; `createOpencodeWindow` zavolá `ensureOpencode()` znovu a když binárka dál chybí, `ocServer.start` vyhodí chybu a `openMain` přejde na okno `chat` (sekce 8.1).


`findOpencode` (`src/opencodeServer.js:19-28`) hledá v tomto pořadí a bere první soubor s velikostí > 0 (`statSync().isFile()`):
1. `OPENCODE_BIN`,
2. `%APPDATA%\npm\node_modules\opencode-ai\bin\opencode.exe` (Windows),
3. `~/.opencode/bin/opencode(.exe)`,
4. každá složka z `PATH`,
5. `localDir` (vlastní instalace czek-ai).

### 4.3 Git Bash (`ensureGit`, `src/main.js:3916-3932`)

- Pouze Windows (`process.platform !== 'win32'` → `true`).
- `findGitBash()` (`src/opencodeServer.js:33-44`) kandidáti v tomto pořadí: `OPENCODE_GIT_BASH_PATH`; pro každou složku z `PATH`, kde je `git.exe`, cesta `..\bin\bash.exe`; `ProgramFiles\Git\bin\bash.exe`, `ProgramFiles(x86)\Git\bin\bash.exe`, `LOCALAPPDATA\Programs\Git\bin\bash.exe`; nakonec `localGitDir\bin\bash.exe`. `ZDARMA_IGNORE_SYSTEM_GIT` vyprázdní kandidáty z prostředí. Vrací první existující soubor s velikostí > 0.
- Když Git chybí: `installGit({ dir: GIT_LOCAL_DIR(), … })` (přenosný Git for Windows) s `retryOffline`. Úspěch → `done`, chyba → `skip` s hláškou `splash.gitFail` a výsledek `false` (aplikace jede dál, bez Git Bash).

### 4.4 Prostředí procesu OpenCode (`serveEnv`, `src/opencodeServer.js:46-51`)

- Kopie `process.env`.
- Na Windows, když chybí `SHELL`, nastaví `SHELL` na nalezený Git Bash (aby nástroj `bash` v OpenCode neběžel v PowerShellu).
- Když je `XDG_DATA_HOME` a není `OPENCODE_DATA_DIR`, nastaví `OPENCODE_DATA_DIR = XDG_DATA_HOME/opencode`.

### 4.5 `setLocalToolDirs` (`src/main.js:3802-3827`)

1. Nastaví vlastní složku OpenCode (`userData/opencode-bin`).
2. Když `settings.agentBrowser !== false`: `agentBrowser.applyEnv` předřadí složku nástroje do `PATH`, nastaví `AGENT_BROWSER_EXECUTABLE_PATH` (nalezený systémový prohlížeč) a `AGENT_BROWSER_SKILLS_DIR`, pokud nejsou nastavené.
3. Když `settings.rea !== false`: `rea.applyEnv` předřadí složku příkazu `rea` do `PATH`; chyba se zapíše.
4. Nastaví složky Git (`userData/git`), OmniRoute (`userData/omniroute-app`) a přenosného Node (`userData/node`).
5. Když `userData` obsahuje ne-ASCII znak, zavolá `findSafeNode` (`src/main.js:3811`).
6. Složka pro třídu: první z `ZDARMA_CLASS_CACHE`, `<složka exe>/czek-ai-cache`, `<složka instalátoru>/czek-ai-cache` (cesta ze souboru `setup-dir.txt` vedle exe), která má `manifest.json` s polem `czekai`.
7. Přečte `userData/omniroute-app/czek-install.json`; liší-li se hlavní verze zapsaného Node od nalezeného a existuje `userData/node/node.exe`, nastaví `ZDARMA_IGNORE_SYSTEM_NODE=1`.

`findSafeNode(dir)` (`src/main.js:3841-3849`): `findNode()`; když `cpSyncBroken(node, dir)` (jen ne-ASCII cesta: zkusí `fs.cpSync` v podprocesu, limit 30 s), nastaví `ZDARMA_IGNORE_SYSTEM_NODE=1` a hledá znovu. `findNode()` (`src/omniroute.js:128-148`): výstup `where node` (`which node`), na Windows navíc `ProgramFiles\nodejs\node.exe`, pak přenosný; bere první s verzí >= 22.22.2 v řadě 22, nebo >= 24.

### 4.6 Instalátor (`src/installer.js`)

Všechny instalace jdou do `userData`, bez admina. Přejmenování hotové složky nebo souboru zkouší `renameRetry` při `EPERM`, `EACCES`, `EBUSY` s pauzou od 100 ms (násobek 1,5, strop 2000 ms) nejdéle `ZDARMA_RENAME_RETRY_MS` (60000 ms, `src/installer.js:34`). Soubor ze složky pro třídu (`files/<jméno z URL>`) se použije místo stažení, jen když sedí kontrolní součet.

| Co | Verze a zdroj | Postup |
|---|---|---|
| OpenCode `installOpencode` | `1.19.5` (`src/installer.js:12` «const OC_VERSION = '1.19.5';»), balíček `opencode-<windows, darwin, linux>-<arch>` z `ZDARMA_NPM_REGISTRY` nebo `https://registry.npmjs.org` | Pořadí variant podle AVX2 (PowerShell `IsProcessorFeaturePresent(40)`, limit 5 s; nelze-li zjistit, běžná), pak `-baseline`. Metadata verze z registru, tarball, ověření `sha512` proti `dist.integrity`, rozbalení `package/bin/opencode(.exe)` do `.part`, spuštění `--version` (30 s), přejmenování, zápis `installed.json`. Selže-li varianta, zkusí se druhá; po obou chyba s radou `npm i -g opencode-ai@1.19.5` |
| Node.js `installNode` | `24.22.1` (`src/installer.js:183`), nodejs.org, SHA-256 zapsaný v kódu; jen Windows a Linux x64 | rozbalení `tar` (limit 300 s, synchronně), kontrola `--version`, přejmenování na `userData/node` |
| Git `installGit` | PortableGit `2.56.0.4` (`src/installer.js:202`), GitHub, SHA-256 v kódu; jen Windows | samorozbalovací `7z.exe` s `-o<cíl> -y` (limit 10 min), kontrola `bash -lc "echo ok"` (60 s), přejmenování na `userData/git` |
| ripgrep `ensureRipgrep` | `15.1.0`, jen Linux x64, SHA-256 v kódu | když `rg` není v `PATH` ani ve složkách OpenCode, uloží ho do `$XDG_CACHE_HOME` nebo `~/.cache` `/opencode/bin/rg` |
| OmniRoute `installOmniroute` | `3.8.53` (`src/installer.js:206`) | má-li složka pro třídu `omniroute-app.tar`, rozbalí ho (`tar -xf`); když to selže, pokračuje npm. `node npm-cli.js install omniroute@3.8.53 --omit=dev --no-audit --no-fund --loglevel=info --prefix <dir>.part`; env: `PATH` s předřazenou složkou Node, `npm_config_update_notifier=false`, `npm_config_fund=false`, `npm_config_audit=false`. Cache npm ze složky pro třídu se zkopíruje a přidá `--cache <kopie> --prefer-offline`. Strop 40 min (`src/installer.js:426`), přerušení signálem ukončí strom procesů (`taskkill /T /F`). Po úspěchu (kód 0 a existuje `bin/omniroute.mjs`) smaže `onnxruntime-node`, `onnxruntime-web`, `@huggingface/transformers` a `omniroute/dist/docs/i18n` (ne při `ZDARMA_OMNI_FULL=1`) a přejmenuje `.part` |

Průběh npm se počítá z řádků výstupu: řádek `.tgz` zvyšuje `tgz` (cíl 1327), jiný `npm http` zvyšuje `meta` (1388), `npm info run` sleduje instalační skripty (7), zapsané bajty se odhadují z úbytku volného místa (cíl 2624 MiB), hlášení každou 1 s. Příprava složky pro třídu (`prepareClassCache`) stáhne Node, Git a obě varianty OpenCode (každou nejvýš 3 pokusy s pauzou 5 a 10 s), nainstaluje OmniRoute přenosným Node do dočasné složky, zabalí ho do `omniroute-app.tar`, po úspěchu smaže `npm/` a zapíše `manifest.json`.

## 5. OmniRoute (`startOmniOrWarm`, `startOmni`, `installOmniBackground`)

### 5.1 Rozhodnutí (`startOmniOrWarm`, `src/main.js:650-671`)

Rychlý start se použije, když platí všechny podmínky (`src/main.js:654`):
- `settings.fastStart !== false`,
- uložený klíč OmniRoute existuje (`savedOmniKey`, čte `userData/omniroute/zdarma-opencode.key`, pole `key`, `src/main.js:646-648`),
- `findOmni()` najde instalaci,
- `opencode.omniPluginCacheExists()` (diskový katalog pluginu existuje),
- `await startRace() === settings.warmUrl` (závodní proxy naběhla pod adresou, kterou minule zapsala OpenCode konfigurace).

Potom `startProxy({ fallbackPort: true })`. Když `st.running || proxy.portBusy`, nastaví `omniWarming = true`, log `[start] rychlý start: okno hned, OmniRoute na pozadí, dotazy zatím přes záložní proxy` a spustí `startOmni()` bez čekání. Po naběhnutí (`src/main.js:660-666`) zapíše log a když se `now !== key` (klíč se změnil), zavolá `refreshOpencodeModels()`. Uložený seznam modelů se při obnově jen přejmenuje na `.prev` a start ho vrátí, když nový ještě nevznikl; dřív po ukončení uprostřed obnovy (tichá aktualizace) čekalo okno 25 s místo 5. Důvod vynechaného rychlého startu je v logu (`[start] bez rychlého startu: …`). Jinak se čeká na `startOmni()` (`src/main.js:670`).

Hned na začátku se funkce vrací, když `omni.ready` nebo `omniWarming` (`src/main.js:651`). `omniWarming` se zpátky na `false` nevrací: zapne ji rychlý start a nově i pád OmniRoute za běhu (`omniCrashed`, `src/main.js:879` «omniWarming = true; // do restartu odpovídá záložní proxy»), který zároveň spustí záložní proxy, když neběží. Do restartu OmniRoute proto chat obsluhuje záložní proxy bez ohledu na způsob startu; dřív po normálním startu vracela závodní proxy `502`.

### 5.2 Samotný start (`startOmni`, `src/main.js:673-734`)

- Pokud je `omni.ready` nebo běží `omniStartPromise`, vrátí se stávající.
- `settings.router === 'zdarma'` → `null`. Pokud `findOmni()` nic nenajde, chybová hláška `main.omniInstalling` nebo `main.omniMissing`, `null`.
- Vytvoří `new OmniRoute({ dataDir: userData/omniroute, port: lastOmniPort, dashboard: true, log, onExit: omniCrashed })`. Výchozí `lastOmniPort = 20129` (`src/main.js:391`).
- Souběžně `registry.list()` (stažení seznamů modelů od poskytovatelů, `src/main.js:690`).
- `await eng.start()`; uspěch: `omni = eng`, `lastOmniPort = eng.port`, `await startRace()`, `omniStartRetries = 0`.
- Na pozadí po startu (`src/main.js:700-705`): `omniSync()` → `runRebalance()` → `omni.probeHeads()` → `omni.syncCooldowns()` → `runRebalance()`. Chyba se zapíše jako `sync/kontrola zdraví na pozadí selhala`.
- Časovače: kontrola zdraví každých `30 * 60 * 1000` ms (`src/main.js:709-712`) a přerovnání každé `2 * 60 * 1000` ms (`src/main.js:714`).
- Selhání startu (`src/main.js:716-726`): `eng.stop()`, `omni = null`; pokud není `quitting`, `omniStartRetries < 3`, router není `zdarma` a OmniRoute existuje, za 15000 ms nový pokus. Počítadlo do 3.
- `finally` (`src/main.js:727-731`): `omniState.starting = false`, `omniStartPromise = null`, odešle `proxy:changed`.

Vlastní start (`OmniRoute.start`, `src/omniroute.js:408-466`):

1. Bez instalace nebo bez vhodného Node chyba. Instalace se hledá v `ZDARMA_OMNIROUTE_ROOT`, `%APPDATA%\npm\node_modules\omniroute`, pak `userData/omniroute-app`.
2. Port: chtěný (`lastOmniPort`), když na něm jde poslouchat, jinak volný (`src/omniroute.js:416`).
3. Nástěnka: `omniroute setup --non-interactive` přes asynchronní `runAsync` s limitem 25 s (`src/omniroute.js:513` «stdio: 'ignore', timeout: 25000,»), při každém startu. Hlavní proces během něj nestojí (dřív `spawnSync` zastavil i záložní proxy).
4. `spawn(node, [bin, 'serve', '--no-open', '--no-tray', '--port', port])` (bez nástěnky `--headless`), `cwd` = `userData/omniroute`, stdout i stderr do `zdarma-omniroute.log` (připojování).
5. Čekání na `GET /api/monitoring/health` (limit 3 s) po 700 ms, nejdéle 90 s (`src/omniroute.js:477` «while (Date.now() - t0 < 90000)»).
6. CLI token: `runAsync` Node s `bin/cli/utils/cliToken.mjs`, limit 30 s, musí být 64 hex znaků.
7. `PUT /api/settings {proxyEnabled:false}`, `PATCH /api/resilience {waitForCooldown:{enabled:false}}` (odmítnutý dotaz vrátit hned); s nástěnkou `POST /api/settings/require-login {requireLogin:false}`, `PATCH /api/settings {setupComplete:true, hideNoThinkVariants:true, blockedProviders:[...]}` a `ensureKey()`. Zakázaní poskytovatelé: `cloudflare-playground`, `duckduckgo-web`, `uncloseai`, `devin-cli-agentic`, `auggie`, `zcode`, `codex-app-server`, `aihorde`, `veoaifree-web`.
8. `ensureKey()`: klíč ze souboru `userData/omniroute/zdarma-opencode.key` (`{id, key}`) platí, jen když `GET /api/keys` obsahuje stejné `id`; jinak `POST /api/keys {name:'czek-ai (OpenCode)'}` a zápis souboru.

`stop()` ukončí strom procesu (Windows `taskkill /T /F`). `onExit` (a tím `omniCrashed`) se volá jen u procesu, který už byl `ready`.

Proměnné prostředí procesu OmniRoute (kopie `process.env` a navíc, `src/omniroute.js:370-398`):

| Proměnná | Hodnota |
|---|---|
| `DATA_DIR` | `userData/omniroute` |
| `PORT` | zvolený port |
| `OMNIROUTE_SERVER_HOST`, `API_HOST` | `127.0.0.1` |
| `OMNIROUTE_BASE_URL` | `http://127.0.0.1:<port>` |
| `OMNIROUTE_NO_UPDATE_NOTIFIER`, `OMNIROUTE_CLI_SKIP_REPO_ENV`, `OMNIROUTE_CLI_SKIP_DEFAULT_DATA_ENV` | `1` |
| `REQUIRE_API_KEY`, `OMNIROUTE_AGENT_GOAL_POLICY_ENABLED` | `false` |
| `STREAM_READINESS_TIMEOUT_MS` | `30000` |
| `STREAM_READINESS_MAX_TIMEOUT_MS`, `FETCH_TIMEOUT_MS`, `FETCH_HEADERS_TIMEOUT_MS` | `45000` |
| `STREAM_IDLE_TIMEOUT_MS` | `90000` |
| `FETCH_BODY_TIMEOUT_MS` | `300000` |
| `CALL_LOG_RETENTION_DAYS` | `7` |

### 5.3 Pády za běhu (`omniCrashed`, `src/main.js:779-796`)

- Zapamatuje časy pádů za posledních 10 minut (`10 * 60e3`). Při více než `OMNI_RESTARTS = 5` pádech (`src/main.js:777`) nastaví chybu `main.omniCrashLoop` a nerestartuje (až do zapnutí v Nastavení nebo restartu appky).
- Jinak restart za 3000 ms, když v tu chvíli není `omni` a router není `zdarma` (příznak `quitting` se zde nekontroluje).

### 5.4 Instalace na čistém PC (`installOmniBackground`, `src/main.js:3957-4008`)

1. `omniInstall = { running, started, phase, error, abort }` (`src/main.js:3937`). Pokud už běží, nebo OmniRoute existuje, nebo router je `zdarma`, konec.
2. `findSafeNode(DATA())`. Pokud je archiv třídy (`classTar()`) a hlavní verze Node nesedí na přenosný Node (`PORTABLE_NODE.version`), nastaví `ZDARMA_IGNORE_SYSTEM_NODE=1` a použije `findNode()`.
3. Když Node chybí, `installNode({ dir: NODE_LOCAL_DIR(), … })`, průběh do úvodního okna `splash.omniNode`.
4. `installOmniroute({ dir: OMNI_LOCAL_DIR(), node, signal, onLine, onProgress: omniSplashProgress })`. `omniSplashProgress` (`src/main.js:3943-3956`) mapuje postup npm na procenta: zjišťování balíčků 5–20 %, stažení 20–30 % (`10 * fr(tgz,total)`), rozbalení 30–95 % (`65 * fr(written,size)`), skripty 95–98 % (`3 * fr(scripts)`). Začíná na 5 %.
5. Zapíše `czek-install.json` s použitým Node (`src/main.js:3985`).
6. Pak `startOmni()`. Pokud je `ready`, úvodní okno `omni` → `done` a `refreshOpencodeModels()`. Jinak `skip`.
7. Chyba: `omniState.error = main.omniInstallFail`, úvodní okno `skip`.
8. `finally`: `running = false`, zruší hint, pošle `proxy:changed`.

Abort: `will-quit` volá `omniInstall.abort?.abort()` (`src/main.js:4100`). Controller vzniká až před npm částí, takže signál nepokrývá stahování Node.

## 6. Závodní proxy (`startRace`, `src/main.js:578-639`)

- Port `RACE_PORT = Number(process.env.CZEK_RACE_PORT) || 20139` (`src/main.js:399`). `startRace` je idempotentní (`raceUrl`). Když je port obsazený, proxy poslouchá na libovolném volném (`src/race.js:1716` «if (port && e.code === 'EADDRINUSE')»); pak se adresa liší od `settings.warmUrl` a rychlý start se nepoužije. Volá ji `startOmniOrWarm` (jen když projdou předchozí podmínky) a `startOmni` po startu OmniRoute. Na čisté instalaci tedy vzniká až po instalaci OmniRoute; při `router = 'zdarma'` nebo selhání OmniRoute nevznikne a proměnné `CZEK_*_URL` z ní nejsou nastavené.
- `createRaceProxy({...})` (`src/main.js:580-625`) dostává callbacky. Klíčové:
  - `gatewayReady(tier)`: false, když tier třikrát za sebou nestíhal (`tierLog().weak`, kapitola 16, 6.3); jinak true, když combo tieru existuje, OmniRoute je `ready` a alespoň jeden kandidát z `omni.raceCandidates(name, 8, max(2, raceN()), 0)` má poskytovatele s klíčem nebo lokální model (`provId !== 'opencode'`, `enabled`, `key` nebo `p.local` nebo `freellmapi`).
  - `target`: `omni.url` pokud je `ready`, jinak `null`.
  - `warm`: `http://127.0.0.1:<proxy.port>` pokud `omniWarming`, jinak `null`.
  - `memoFile`: `userData/race-memo.json`; `ttftFile`: `userData/race-ttft.json`.
  - `keysSig()`: SHA-256 (zkráceno na 16 hexa znaků) z klíčů a zapnutých poskytovatelů. Po změně klíčů závod zapomene vyřazené modely.
  - `imageDir`: `userData/obrazky`.
  - `log`: zapisuje do fullLog a do `logLine` jen zprávy obsahující `selhalo`.
- Po `listen(RACE_PORT)` (`src/main.js:627`) se nastaví env proměnné pro proces OpenCode (dědí je přes `serveEnv`):
  - `CZEK_ROUTE_URL` = `<raceUrl>/czek/free-route/` (`src/main.js:629`),
  - `CZEK_VISION_URL` = `<raceUrl>/czek/vision` (`src/main.js:630`),
  - `CZEK_BRAINSTORM_URL` = `<raceUrl>/czek/brainstorm`, pokud `settings.brainstorm !== false` (`src/main.js:631`),
  - `CZEK_REA_URL` = `<raceUrl>/czek/rea`, pokud `settings.rea !== false` (`src/main.js:632`),
  - `CZEK_BROWSER_URL` = `<raceUrl>/czek/browser`, pokud `settings.browser !== false` (`src/main.js:633`),
  - `CZEK_WEBAIL_URL` = `<raceUrl>/czek/webai`, jen když `settings.webai.enabled` (`src/main.js:634`). Název proměnné je `CZEK_WEBAIL_URL` (s dvojitým L), tak jak je v kódu.
- Chyba listen: log `proxy nenaběhla`, `raceUrl = null` (`src/main.js:637`).
- Počet závodníků `raceN()` (`src/main.js:402`): `0` při `settings.race === false`. Jinak `Math.min(4, Math.max(2, Number(settings.raceN) || (WIZARD.keyed(settings) >= 4 ? 3 : 2)))`. Výchozí je 3 při 4 a více klíčích, jinak 2; rozsah 2 až 4.

Obsah závodu (výběr modelů, výhra prvního odpovídajícího) je popsán v kapitole 04.

## 7. Záložní proxy (`startProxy`, `src/main.js:1004-1061`)

- Port `settings.proxyPort` (výchozí `4545`, `src/main.js:255`, pokud je hodnota nepravdivá, `DEFAULTS.proxyPort`).
- `usageTracker` = `Usage(userData/usage.json, userData/usage-projects.json)`.
- `createProxy({ registry, getSettings, version, usage, omni: () => (omni?.ready ? omni : null), trace, capture, live, diagApi, onLog })`.
- `onLog`: každý záznam do `proxy.log` (max 200 položek, `src/main.js:1031`). Při `ms > 40000` a tier `zdarma-…` v `tried` naplánuje přerovnání (`scheduleSlowRebalance`, zpoždění 5000 ms).
- `listen(server, port)`. Při chybě: `portBusy = (code === 'EADDRINUSE')`, chybová hláška `main.portBusy`.
- S `fallbackPort: true` a `EADDRINUSE`: zjistí `proxyHealth(port)` (`GET /health`, timeout 2000 ms). Když je to `zdarma-proxy` se stejnou verzí, port se půjčí (nic se nespouští). Jinak `listen(server, 0)`, tj. náhodný volný port, a poznámka `main.portOld` nebo `main.portOther`.
- `writeEndpoint()` (`src/main.js:3520-3531`) se volá po úspěšném poslechu na nastaveném i na náhradním portu. Zapisuje `userData/diagnostics/endpoint.json`: `version`, `pid`, `at`, `proxy`, `diag`, `live`, `full`, `requests`, `files`.
- `startProxy` nejdřív zavolá `stopProxy()`; při `settings.proxy === false` nic nespustí. Server poslouchá jen na `127.0.0.1` (`src/proxy.js`).
- `proxyStatus()` (`src/main.js:965-987`) vrací pole `enabled`, `running`, `port`, `url` (`http://127.0.0.1:<port>/v1`), `router.engine` (`omniroute` nebo `zdarma`), `opencodeConfigured`.

## 8. OpenCode server a okno (`openMain`, `openOpencodeWindow`, `OpencodeServer`)

### 8.1 `openMain` (`src/main.js:4034-4059`)

1. `syncSkills()`: `skills.sync` z přibalené složky `skills` (zabalená appka `resources/skills`) do `<složka konfigurace OpenCode>/skills`, včetně stažených vzdálených; chyba jen do konzole.
2. Ripgrep pro guard (`ensureRipgrep`): nejvýš 8000 ms (`Promise.race` se `setTimeout(r, 8000)`, `src/main.js:4042`). Chyba se jen zapíše.
3. `installOcPatch()` (sekce 9).
4. `await openOpencodeWindow()`.
5. Při chybě: úvodní okno ukáže první krok ve stavu `run` jako `error`, otevře se `createWindow('chat')`, zavře se úvodní okno. Nativní dialog `dlg.ocFailed` jen mimo `ZDARMA_HIDDEN`.

`openOpencodeWindow` (`src/main.js:1921-1924`) sdílí jeden běžící Promise (`openingOpencode`), aby se okno nevytvořilo dvakrát.

### 8.2 `createOpencodeWindow` (`src/main.js:1926-2000`), pořadí

1. Když `ocWin` existuje a není zničené, fokus a konec (`src/main.js:1927`).
2. Pokud `settings.router !== 'zdarma'`: `await startOmniOrWarm()` (`src/main.js:1928`).
3. Pokud není `omni.ready`, není `proxy.server` a není `proxy.portBusy`: `startProxy({ fallbackPort: true })`. Když ani pak neběží, chyba `Proxy se nespustila` (`src/main.js:1929-1933`).
4. Když chybí OpenCode, `ensureOpencode()` (`src/main.js:1934`).
5. Úvodní okno `server` → `run`.
6. `syncOpencodeConfig()` (`src/main.js:1936`, viz kapitola 03). Když se konfigurace změnila a server běží, `ocServer.restart()`.
7. Když je `omni.ready` a neexistuje diskový katalog pluginu (`<datová složka OpenCode>/plugins/omniroute-opencode-omniroute.json` nebo `omniroute-omniroute.json`): `waitOmniCatalog()` (až 60 000 ms, `src/main.js:1745-1771`, kontrola každé 2000 ms, dotaz `GET /v1/models` s timeoutem 10000 ms; hotovo, jakmile `data` není prázdné). Pokud katalog existuje, jen se zapíše log. Před čekáním se ověřuje počet povolených poskytovatelů (`it81CatalogWorthWaiting`); při 0 se nečeká.
8. `ocServer.start(Number(process.env.ZDARMA_OC_PORT) || 4096, ocCwd())` (`src/main.js:1943`).
9. Předběžné zahřátí bootstrapu adresáře (`src/main.js:1949-1956`): když `ocCwd()` není `/` ani kořen disku Windows, fire-and-forget `GET /session/status?directory=<cwd>` s timeoutem 20000 ms.
   Po načtení okna navíc `warmDir(url)` (`src/main.js:2431` «function warmDir(href) {»): za 400 ms na pozadí postupně `GET /config/providers` (na seznam modelů čeká okno, proto první), `GET /skill` a `GET /file?path=.` pro složku z adresy okna (base64url v prvním dílu cesty, jinak `ocCwd()`, kořen disku ne). OpenCode tím načte vnitřní služby složky a skilly, na které by jinak čekala první zpráva (3–4 s). Volá se i při přechodu na jinou složku a při návratu do okna; pro stejný server a složku nejvýš jednou za 55 minut, protože OpenCode služby po hodině nečinnosti zahodí. Úspěch zapíše log `[boot] složka připravená na první zprávu za … ms`.
10. Úvodní okno `server` → `done`, `window` → `run`. `startOcEvents()` (sekce 12.2).
11. Vynuluje `ocWorkerReloads` a `ocGoneReloads` (`src/main.js:1960`).
12. `browserControl()` (`src/main.js:1963`), když `settings.browser !== false`.
13. `new BrowserWindow({ width: 1400, height: 920, minWidth: 720, minHeight: 500, title: 'czek-ai', show: !ZDARMA_HIDDEN && !withSplash, … })` (`src/main.js:1964-1973`). `webPreferences`: `partition: 'persist:opencode'`, `preload: ocPreload.js`, `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `backgroundThrottling: false`, `autoplayPolicy: 'no-user-gesture-required'`.
14. Připojí `watchWindow(ocWin, 'opencode')` a `watchRendererCdp` (CDP záchyt chyb rendereru), `dropOnLeave`, `setMenu(opencodeMenu())`.
15. Navigace: `setWindowOpenHandler` a `will-navigate` povolí jen `ocOrigin()`, ostatní odkazy `http(s)` jdou do prohlížeče (`shell.openExternal`). `page-title-updated` se potlačí.
16. Každou 1000 ms (`src/main.js:1985`) přepíše titulek: `czek-ai`, případně `oc.selecting`, `win.working` nebo `win.last`; prefix `⚠` při `ocFullAuto` (má přednost) nebo `ocAutoAllow`; během instalace OmniRoute prefix `⏳` s minutami a u oken bez rámu také zpráva `oc:frame-status`.
17. Hlídač instancí (`watchInstances`): první běh za 5000 ms, pak za 30000 ms, po chybě za 5000 ms; po `did-navigate-in-page` za 2000 ms (`src/main.js:2362` «watchLoop(ocWatch.nextCheck(badRuns));» (při trvalém výpadku po 6 marných pokusech 15 s, po 12 60 s)).
18. Na `dom-ready` vloží CSS (`ocPatch.OC_CSS`, `TODO_HIDE_CSS` pokud není `settings.ocTodo === true`, vzhled `LOOK_CSS`, případně rám), skripty nastavení (`settingsScript`) a panel chatů (`chatsScript`).
19. `await loadURL(url)`. Chyba `ERR_FAILED` (nebo `errno -2`) → jeden pokus znovu s hlavičkou `Cache-Control: no-cache`. Chyba obsahující `ERR_ABORTED` se toleruje, jiná se vyhodí do `openMain`. Zničené okno nebo `quitting` → tichý návrat.
20. `finally`: jednou zapíše `[boot] okno OpenCode načteno za …`, okno ukáže (pokud bylo schované kvůli úvodnímu oknu), `window` → `done`, `closeSplash()`.

Adresa okna OpenCode: `ocServer.url` = `http://127.0.0.1:<port>/`. Pracovní složka `ocCwd()` (`src/main.js:1600-1605`): `settings.lastCwd`, pokud existuje; jinak `Dokumenty/Claude code`, pokud existuje; jinak `Dokumenty/czek-ai`, kterou appka založí.

### 8.3 `OpencodeServer.start` (`src/opencodeServer.js:96-124`)

- Uloží `cwd`. Když `this.child` běží a `isOpencodeAt(this.port)` (GET `/`, timeout 1500 ms, odpověď s `<title>OpenCode</title>`), vrátí existující URL.
- Bez binárky (`findOpencode`) chyba `OpenCode není nainstalovaný. Nainstaluj ho příkazem: npm i -g opencode-ai`.
- Pokud na `preferredPort` už běží OpenCode, použije ho (`src/opencodeServer.js:102`). Takový server nemá `this.child`: jeho prostředí a konfigurace se nemění, `syncOpencodeConfig` ho nerestartuje, `stop()` ho neukončí a `restart()` se na něj znovu jen připojí, pokud port zůstane 4096.
- Pokud je port obsazený jiným programem (test `listen` na `127.0.0.1`), vezme volný port (`freePort`, `listen(0)`).
- Spawn: `opencode serve --port <port> --hostname 127.0.0.1` + `this.extraArgs` (s úplným logem `--print-logs --log-level INFO`); `cwd` = `cwd`, když existuje, jinak domovská složka; `windowsHide: true`; `stdio: ['ignore','pipe','pipe']`; `env = serveEnv()`.
- Výstup stdout i stderr se ukládá do `this.log` (max 200 položek, `src/opencodeServer.js:108`) a volá se `onOutput`.
- Čekání: až 120 pokusů po 500 ms (= 60 s), v každém `isOpencodeAt(port)`. Když proces mezitím skončil (`this.child` je `null`), přeruší se.
- Po neúspěchu: `this.stop()`. Pokud výstup obsahuje `database is locked` (regulární výraz `/database is locked/i`, `src/opencodeServer.js:122`) a `attempt < 4`, čeká 3000 ms a zkusí znovu (rekurzivně, `attempt + 1`). Jinak chyba `OpenCode server se nespustil.` s posledními 600 znaky výstupu.

### 8.4 Zastavení a restart

- `stop()` (`src/opencodeServer.js:126-135`): na Windows `taskkill /pid <pid> /T /F` (strom procesů), jinak `kill()`. Vynuluje `child` a `port`.
- `restart()` (`src/opencodeServer.js:137-142`): jeden po druhém (`lastRestart`), čekající se spojí (`nextRestart`); `stop()`, 400 ms a pak až 6 s, než se port uvolní, potom `start(this.home, this.cwd)` na stejném portu (okno má podle adresy uložený stav). Po naběhnutí appka jako první načte `/global/config` dotazem, který se neruší (`serverStatus`): OpenCode si výsledek prvního načtení nastavení pamatuje, i když ho přerušil zrušený dotaz, a pak vrací na všechno 499. Server se stavem 499 se vymění (nejvýš 4 pokusy). Stará stránka během restartu na data čeká (`ocFetch.hold`); 499 za běhu nahlásí `ocFetch.whenBroken` a main server vymění.
- `busy()` (`src/opencodeServer.js:72-93`): `GET /session/status` pro výchozí instanci a pro složky otevřené od startu serveru (`opened` v `src/ocGet.js`: zapisují je dotazy okna, appky, mostu a události serveru; kromě kořene disku). Dotaz na složku ji totiž v OpenCode otevře i s pluginy a MCP servery, takže všech projektů z historie (`GET /project`) se ptá jen u cizího běžícího serveru. Když je některá relace `type !== 'idle'`, vrací `true`. Každý dotaz má timeout 3000 ms. Při chybě vrací `true` (raději počkat).
- `will-quit` volá `ocServer.stop()` (`src/main.js:4100`).

### 8.5 Proměnné prostředí, které proces OpenCode dostane

`serveEnv()` kopíruje `process.env` hlavního procesu v okamžiku spuštění serveru. Appka do něj předtím zapisuje:

| Proměnná | Kdy | Kotva |
|---|---|---|
| `CZEK_ROUTE_URL`, `CZEK_VISION_URL` | po poslechu závodní proxy | `src/main.js:700` «process.env.CZEK_ROUTE_URL» |
| `CZEK_BRAINSTORM_URL`, `CZEK_REA_URL`, `CZEK_BROWSER_URL` | totéž a příslušné nastavení není `false` | `src/main.js:702` «process.env.CZEK_BRAINSTORM_URL» |
| `CZEK_WEBAIL_URL` | totéž a `settings.webai.enabled` | `src/main.js:705` «process.env.CZEK_WEBAIL_URL» |
| `CZEK_ORIGINS_FILE`, `CZEK_DEVICE_ID`, `CZEK_DEVICE_NAME` | `panel.env(process.env)` v `startRace` | `src/panelMain.js:531` «env.CZEK_ORIGINS_FILE» |
| `CZEK_DESIGN_URL` | po startu serveru plátna | `src/designMain.js:565` «process.env.CZEK_DESIGN_URL» |
| `CZEK_GUARD_LOG` | úplný log zapnutý (`logs/guard.jsonl`) | `src/main.js:2108` «process.env.CZEK_GUARD_LOG» |
| `CZEK_LOCAL_KEY` | brána místních modelů (kapitola 19), v `syncOpencodeConfig` | `src/main.js:1706` «process.env[localKeyEnv] = local.key;» |
| proměnné klíčů chat poskytovatelů | `chatProviders.configure` v `syncOpencodeConfig` | `src/chatProviders.js:39` «env[source.keyEnv] = key;» |
| `PATH` (agent-browser, rea), `AGENT_BROWSER_EXECUTABLE_PATH`, `AGENT_BROWSER_SKILLS_DIR` | `setLocalToolDirs` | `src/agentBrowser.js:49` «env[key] = [d» |
| `SHELL`, `OPENCODE_DATA_DIR` | `serveEnv` (sekce 4.4) | `src/opencodeServer.js:49` «env.SHELL = b;» |

## 9. Úpravy webu OpenCode (`src/ocPatch.js`)

Soubor `src/ocPatch.js` (101 řádků) upravuje hlavní skript rozhraní `/assets/index-<hash>.js` při načtení do okna, bez změny souborů na disku OpenCode.

- `isMainBundle(url)` (`src/ocPatch.js:99`): regulární výraz `/\/assets\/index-[\w-]+\.js(\?|$)/`.
- `patchBundle(code, { picker = true })` (`src/ocPatch.js:31-50`) provádí pět záměn:
  1. Výběr složky (`PICKER_RE`, `src/ocPatch.js:11-14`): podmínka `native && desktop` se rozšíří o `window.__ZDARMA__` a volání `openDirectoryPickerDialog` se nahradí `window.__ZDARMA__.pickFolder`, když je přítomné.
  2. Datum rozvržení (`LAYOUT_CUTOFF_RE`, `src/ocPatch.js:19`): `new Date(y,m,d)` se přepíše na `new Date(9999,0,1)`, takže se zapíná klasické rozvržení s chaty vlevo. Záměna jen při přesně jedné shodě.
  3. Migrace rozvržení (`LAYOUT_MIGRATION_RE`, `src/ocPatch.js:24`): před volání migrace se přidá `!window.__ZDARMA__&&`. Jen při jedné shodě.
  4. Blobová tabulka: `openKeyCursor()` se nahradí `openCursor()` u `objectStore("blobs")`, když je v okolí `.delete()`. Důvod je komentář `src/ocPatch.js:43-44`: Chromium vyhodí `InvalidStateError`.
  5. Upozornění na oprávnění (`ALERT_OBSERVER_RE`, `src/ocPatch.js:28`): při přesně jedné shodě se přidá `window.__ZDARMA__?.bypassPermissionNotices?.()===true||` před volání `autoResponds`.
- Vzhled `OC_CSS` (`src/ocPatch.js:56-88`) mění barvy segmentů „Rozdělení kontextu“ a rozměry výběru modelu (`--czek-model-w: 640px`, `--czek-model-h: 560px`). `TODO_HIDE_CSS` (`src/ocPatch.js:94-96`) skryje `[data-component="session-todo-dock"]`.
- `installOcPatch()` (`src/main.js:2254-2289`, jednou za běh) pracuje jen na relaci `persist:opencode`:
  - `protocol.handle('http')`: požadavek jde přes `ocFetch`. Odpověď ze serveru OpenCode s hlavičkou CSP bez `frame-src` dostane `frame-src` pro server plátna, když běží. Úspěšný hlavní skript ze serveru OpenCode se přepíše `patchBundle`; když `patched` je 0, vypíše se varování do konzole.
  - `ocFetch.dropOnLeave`: při odchodu z hlavní stránky zruší rozběhnuté čtecí (GET) požadavky kromě HTML a `/assets/`, nové pozdrží do `did-navigate` nebo `did-stop-loading`, pojistka 20000 ms (`src/ocFetch.js:55`).

## 10. Klíče, úplný log a služby po startu

- `syncKeysFile()` (`src/main.js:3312-3321`): cesta `CZEK_KEYS_FILE`, pak `settings.keysFile`, pak (ne při `ZDARMA_USER_DATA`, jednou za běh) `keysync.findRepoFile()`. To synchronně prochází plochu, Dokumenty (i varianty v OneDrive), domovskou složku, `source/repos` a `code` do hloubky 3 a hledá klon s `package.json` jména `czek-ai`, složkou `.git` a `private/keys.json` (`src/keysync.js:93` «for (const r of list)»). Nalezená cesta se uloží do nastavení; nenalezená se zkusí znovu až za 24 h (`settings.keysSearchedAt`). S cestou: doplní chybějící klíče (`keysync.merge`), pak `saveSettings()`, která soubor srovná.
- `runVaultSync('start')`: jen s `vaultCode`; při `ZDARMA_USER_DATA` jen s `CZEK_VAULT_URL`. Doplněné klíče uloží a pošle oknu `keys:changed`, chyba jen do logu.
- `importOpencodeKeys()` (`src/main.js:3158-3175`): čte `auth.json` z `$XDG_DATA_HOME/opencode` nebo `~/.local/share/opencode`, pro poskytovatele z `OC_PROVIDER_MAP` s `type: 'api'` doplní klíč, jen když v nastavení chybí. Chyby se potlačí.
- `startFullLog()` (`src/main.js:1783-1823`): jen když `CZEK_FULL_LOG=1`, nebo `settings.fullLog`, nebo (není-li nastaveno) existuje soubor klíčů. Vytvoří `FullLog` a `CallLog` v `userData/logs` s maskováním klíčů, smaže obsah `guard.jsonl` a nastaví `CZEK_GUARD_LOG`, sleduje `guard.jsonl` a `omniroute/zdarma-omniroute.log`, každých 10000 ms čte `GET /api/usage/call-logs?limit=200`, serveru OpenCode přidá `--print-logs --log-level INFO` a jeho výstup zapisuje do logu.
- `startWebBridge()` (`src/main.js:2601-2610`, ne při `settings.vscodeBridge === false`): port `ZDARMA_BRIDGE_PORT`, `settings.bridgePort`, jinak 4097; zapíše `userData/vscode.json` `{port, token, version, pid, at}`; token (40 hex znaků) se z předchozího souboru zachová.

## 11. Chování při zavření

- `before-quit` (`src/main.js:4103`): `quitting = true`, `usageTracker.flush()`, log `ukončení (before-quit)`.
- `before-quit` také ukončí náhledové servery, které spustil agent (kapitola 08, 6.11).
- `will-quit` (`src/main.js:4100`): zavře `webBridge`, `designCanvas`, `freellmGateway.stop`, přeruší `omniInstall.abort`, `ocEvAbort`, `ocServer.stop()` (`taskkill /T /F` na Windows, jen vlastní proces) a `stopOmni()` (zruší časovače a ukončí strom OmniRoute). Záložní a závodní proxy se výslovně nezavírají, skončí s procesem.
- **Běh na pozadí** (`src/background.js`): zavření okna ho jen schová (`close` → `hide`), appka zůstane u hodin a agent dopracuje. Nabídka ikony: Otevřít, co agent dělá, Spustit po přihlášení, Ukončit (`finishApp`). Vypnutá volba (Nastavení → Obecné, `settings.background === false`) nebo Linux bez zapnuté volby = zavření appku ukončí. `--background` = start bez okna i úvodního okna (spuštění po přihlášení do Windows); druhé spuštění okno ukáže. V testech vypnuté, `CZEK_BACKGROUND=1` zapne bez skutečné ikony.
- `window-all-closed` (`src/main.js:4278-4288`): v `HEADLESS` nic. Jinak přeruší běžící relace (`running.values()` → `abort()`), když `omni.ready` a sdílení tierlistu je zapnuté, odešle poslední souhrn (`publicTier.flush(4000)`), a byla-li v běhu aktivita modelu (`sawModelActivity`, událost `step-finish`), zapíše self-report (`writeSelfReport('zavření')`). Pak `app.quit()`.
- Zavření okna nastavení při otevřeném okně OpenCode zavolá `refreshOpencodeModels()` (`src/main.js:1054` «refreshOpencodeModels().catch»).
- Stav `quitting` brání obnově okna, novému pokusu o start OmniRoute po neúspěšném startu; chyba `loadURL` se při `quitting` ignoruje.

## 12. Hlídání okna OpenCode (po otevření)

### 12.1 Obnova prázdného nebo zamrzlého okna

- `watchWindow` (`src/main.js:154-208`) loguje `did-fail-load`, `preload-error`, `render-process-gone`, `unresponsive`, konzoli. Konzolová zpráva shodná s `/Failed to finish bootstrap instance/i` naplánuje za 6000 ms kontrolu a při prázdné stránce `recoverBlank` (`src/main.js:169-187`). Navigace hlavního rámce ji zruší.
- `unresponsive` nastaví `ocHangSince`; po více než 45 s (kontrola po 5 s) provede probe a když vrátí 0, -1 nebo -2, zavolá `recoverBlank` (`frozen` při -2).
- Probe `OC_TEXT_PROBE_JS` (`src/main.js:1108-1119`): bez `body` 0; viditelný prompt (`[data-component="prompt-input"]`, `[aria-label="Prompt"]`, `form [contenteditable="true"]`) vrací 1; jinak sčítá nebílé znaky viditelného textu mimo vlastní prvky czek-ai (selektor `OWN`) a vrací součet od 5 znaků, jinak 0. `ocProbeLen` má limit 8000 ms, výsledek -2 = čas vypršel, -1 = chyba.
- Hlavní hlídač (`src/main.js:1310-1449`), tik 5 s, nepřekrývá se. Při `settings.ocAutoRecover === false`, `quitting` nebo bez okna jen nuluje stav.
  - Stránka se načítá: od 30 s log; od 45 s probe. Po 3 po sobě jdoucích timeoutech se zeptá serveru (`GET /path`, 3000 ms): neodpovídá → `recoverBlank` (restart serveru); odpovídá → zmrazený renderer → `recoverBlank({frozen:true})`, ne však do 3 min od poslední takové obnovy. Bez ohledu na probe po 90 s (60 s, když posledních 10 min proběhl reload) `recoverBlank`.
  - Probe -1 nebo -2 mimo načítání po 45 s → `recoverBlank` (`frozen` jen při -2).
  - Obsah > 0: po 60 s zdraví v kuse zapomene `ocLastFix`.
  - Obsah 0: po 20 s v kuse (`src/blankRecovery.js:151` «const BLANK_MISSING_MS = 20000;») `recoverBlank`; čítač se vynuluje jen po provedené obnově.
- IPC `oc:blank` z preloadu: `action: 'restart'` restartuje server a načte kořen, `'reload'` obnoví stránku (obojí bez kontroly zaneprázdnění), jinak `recoverBlank`.
- `recoverBlank` (`src/main.js:1145-1242`): jedna najednou; nejvýš 3 obnovy za 10 min. Neprovede se, když agent pracuje: aktivní závod, rozpracovaný dotaz záložní proxy nebo dokončený před méně než 15 s, událost `session.status` jiná než `idle` před méně než 15 s, nevyřízená otázka či žádost o povolení, nebo `ocServer.busy()` (chyba zde znamená `false`). Zablokované pokusy loguje nejvýš jednou za 60 s. Když poslední obnova do 10 min byla reload nebo `GET /path` (15000 ms) neodpoví → `ocServer.restart()` a znovu načíst (zachová cestu na stejném originu). Jinak reload; u zmrazeného rendereru nejdřív `forcefullyCrashRenderer()` (pauza 700 ms) a načte se kořen, stejně tak u adresy `/server/…`.
- Po probuzení PC (`powerMonitor` `resume`): za 15000 ms, když probe vrátí 0, `recoverBlank` s opakovaným potvrzením.
- Pád rendereru (`recoverOpencodeGone`): nejvýš jeden reload za život okna, když `ocRecover.shouldReloadOnGone`; úmyslný pád z obnovy se ignoruje.
- Konzolová hláška o pádu markdown workeru (`ocRecover.markdownWorkerFailed`) se jen zapíše, okno se nenačítá znovu.

### 12.2 Proud událostí (`startOcEvents`, `src/main.js:3538-3633`)

Spouští se jednou. Čte `GET <server>/global/event` (SSE); bez adresy serveru čeká 3000 ms, po ukončení proudu se za 3000 ms připojí znovu. Události: sledování otázek a žádostí (`question.asked`, `permission.asked`, odstraní `question.replied`, `question.rejected`, `permission.replied`), `session.status` (čas poslední práce; `idle` pošle oknu `oc:idle`), automatické povolení při `ocAutoAllow`, živý záznam, monitor, úplný log. Po obnoveném spojení načte nevyřízené žádosti z `GET /question` a `GET /permission` s `?directory=` (limit 4000 ms); když to nejde, množinu vymaže.

## Konstanty

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| start OmniRoute: health | 90 / 700 | s / ms | strop a perioda čekání | `src/omniroute.js:477` «while (Date.now() - t0 < 90000)» |
| omniroute setup | 25000 | ms | synchronní příprava nástěnky | `src/omniroute.js:513` «stdio: 'ignore', timeout: 25000,» |
| npm install OmniRoute | 40 | min | strop instalace | `src/installer.js:426` «setTimeout(killTree, 40 * 60000);» |
| rozbalení Git | 10 | min | strop samorozbalení | `src/installer.js:331` «}, 10 * 60000);» |
| rozbalení Node | 300000 | ms | strop tar | `src/installer.js:283` «const r = spawnSync(TAR(), ['-xf', zip» |
| renameRetry | 60000 | ms | strop opakování přejmenování | `src/installer.js:34` «ZDARMA_RENAME_RETRY_MS) » |
| kontrola vydání | 15 / 5 | min | minimální rozestup / perioda | `src/main.js:3093` «const UPDATE_INTERVAL_MS = 15 * 60000;» |
| první kontrola vydání | 10000 | ms | zpoždění | `src/main.js:3097` «CZEK_UPDATE_DELAY_MS) » |
| zámek dev aktualizace | 5 | min | stáří značky | `src/devUpdate.js:21` «const BUSY_MS = 5 * 60e3;» |
| dev fetch při startu | 6000 | ms | limit git fetch | `src/devUpdate.js:101` «fetchMs = 6000» |
| stáří index.lock | 5 | min | mazání zámků | `src/cleanup.js:72` «minAgeMs = 5 * 60e3» |
| stáří rozbalené kopie | 10 | min | mazání kopií | `src/cleanup.js:34` «minAgeMs = 10 * 60e3» |
| pojistka ocFetch | 20000 | ms | uvolnění pozdržených dotazů | `src/ocFetch.js:115` «timer = setTimeout(end, 20000, false);» |
| zmrazení: počet timeoutů | 3 | pokusy | po sobě jdoucí | `src/blankRecovery.js:38` «const FROZEN_STREAK_MAX = 3;» |
| zmrazení: odstup obnov | 3 | min | ochrana proti smyčce | `src/blankRecovery.js:39` «const FROZEN_RETRY_MS = 3 * 60000;» |
| zdravá stránka | 60000 | ms | reset eskalace | `src/blankRecovery.js:19` «const HEALTHY_RESET_MS = 60000;» |
| reload nepomohl | 10 | min | okno eskalace na restart | `src/blankRecovery.js:7` «const RELOAD_WINDOW_MS = 10 * 60000;» |
| signály práce agenta | 15000 | ms | okno po poslední aktivitě | `src/blankRecovery.js:75` «const PROXY_BUSY_RECENT_MS = 15000;» |
| webový most | 4097 | port | výchozí port | `src/main.js:3008` «Number(settings.bridgePort) » |
| OpenCode | 1.19.5 | verze | instalovaný OpenCode | `src/installer.js:12` «const OC_VERSION = '1.19.5';» |
| RACE_PORT | 20139 | port | port závodní proxy (env CZEK_RACE_PORT) | `src/main.js:448` «const RACE_PORT = Number(process.env.CZEK_RACE_PORT)» |
| lastOmniPort | 20129 | port | výchozí port OmniRoute | `src/main.js:440` «let lastOmniPort = 20129;» |
| DEFAULTS.proxyPort | 4545 | port | port záložní proxy | `src/main.js:281` «proxyPort: 4545,» |
| OC port | 4096 | port | výchozí port serveru OpenCode (env ZDARMA_OC_PORT) | `src/main.js:2281` «ocServer.start(Number(process.env.ZDARMA_OC_PORT)» |
| raceN min / max | 2 / 4 | počet | rozsah závodníků | `src/main.js:451` «const raceN = () => (settings.race === false» |
| raceN výchozí při klíčích >= 4 | 3 | počet | výchozí závodníci | `src/main.js:451` «WIZARD.keyed(settings) >= 4 ? 3 : 2» |
| OMNI_RESTARTS | 5 | pády | počet pádů OmniRoute za 10 min, pak se nerestartuje | `src/main.js:871` «const OMNI_RESTARTS = 5;» |
| pád OmniRoute okno | 10 | min | okno pro počítání pádů | `src/main.js:882` «now - omniCrashes[0] > 10 * 60e3» |
| restart po pádu OmniRoute | 3000 | ms | zpoždění restartu OmniRoute | `src/main.js:891` «if (!omni && settings.router !== 'zdarma') startOmni();» |
| opakování startu OmniRoute | 3 pokusy, 15000 ms | pokusy / ms | nový pokus po chybě startu | `src/main.js:815` «if (!quitting && omniStartRetries < 3» |
| kontrola zdraví OmniRoute | 30 | min | interval probeHeads | `src/main.js:806` «}, 30 * 60 * 1000);» |
| přerovnání OmniRoute | 2 | min | interval rebalance | `src/main.js:808` «setInterval(() => runRebalance(), 2 * 60 * 1000)» |
| sync OmniRoute po změně | 1500 | ms | zpoždění scheduleOmniSync | `src/main.js:953` «omniTimer = setTimeout(() => omniSync()» |
| pomalý požadavek → přerovnání | 40000 / 5000 | ms | práh a zpoždění | `src/main.js:1140` «if (e.ms > 40000 && omni?.ready» |
| čekání na katalog OmniRoute | 60000 / 2000 / 10000 | ms | strop, perioda, timeout dotazu | `src/main.js:2067` «while (Date.now() - t0 < 60000)» |
| bootstrap check OpenCode | 6000 | ms | zpoždění kontroly bootstrapu | `src/main.js:214` «}, 6000);» |
| hlídač stránky | 5000 | ms | perioda tiku | `src/main.js:1586` «}, 5000);» |
| probe textu | 8000 | ms | timeout executeJavaScript | `src/main.js:1256` «async function ocProbeLen(wc, timeoutMs = 8000)» |
| prázdná stránka práh | 20000 | ms | BLANK_MISSING_MS | `src/blankRecovery.js:151` «const BLANK_MISSING_MS = 20000;» |
| probe při načítání a neodezva | 45 | s | od kdy se zjišťuje zmrazení | `src/main.js:1485` «if (ls >= 45) {» |
| limit načítání | 90 / 60 | s | isLoading strop (60 po neúspěšném reloadu) | `src/main.js:1529` «const loadLimit = it32ReloadDidntHelp(ocLastFix) ? 60 : 90;» |
| blank obnova | 3 za 10 | pokusy / min | strop obnov prázdného okna | `src/main.js:1302` «if (recent.length >= 3)» |
| probe serveru | 15000 | ms | ocServerAlive timeout | `src/main.js:1275` «async function ocServerAlive(ms = 15000)» |
| restart serveru OpenCode | 400 + až 24 × 250 | ms | čekání na uvolnění portu | `src/opencodeServer.js:166` «setTimeout(r, i ? 250 : 400)» |
| čekání na start serveru | 60 000 | ms | prvních 10 s po 100 ms, pak po 500 ms | `src/opencodeServer.js:130` «for (const t0 = Date.now(); Date.now() - t0 < 60000;) {» |
| database is locked retry | 4 pokusy, 3000 | pokusy / ms | opakování startu | `src/opencodeServer.js:141` «if (attempt < 4 && /database is locked/i» |
| zdraví OpenCode (isOpencodeAt) | 1500 | ms | timeout GET / | `src/opencodeServer.js:62` «signal: AbortSignal.timeout(1500)» |
| busy() dotaz | 3000 | ms | timeout dotazů na server | `src/opencodeServer.js:90` «setTimeout(no, 3000, new Error('timeout'))» |
| pre-warm bootstrapu | 120000 | ms | jak dlouho se čeká, dotaz se neruší | `src/main.js:2293` «/session/status?directory=${encodeURIComponent(dir)}`, 120000)» |
| offline opakování | 10000 / 30 | ms / min | perioda a celkový čas | `src/main.js:4466` «ZDARMA_OFFLINE_RETRY_MS) || 10000» |
| ripgrep | 8000 | ms | strop čekání před serverem | `src/main.js:4621` «new Promise((r) => setTimeout(r, 8000)),» |
| OpenCode po probuzení | 15000 | ms | zpoždění resume kontroly | `src/main.js:1608` «}, 15000);» |
| X11 záchrana | 15000 | ms | čekání na značku ready | `src/main.js:4658` «CZEK_X11_FALLBACK_MS) || 15000» |
| FreeLLM start | 800 | ms | zpoždění | `src/main.js:4733` «), 800).unref?.();» |
| úklid rozbalených kopií | 30000 | ms | zpoždění | `src/main.js:4859` «}, 30000);» |
| dev kontrola aktualizace | 10 | min | interval (env CZEK_DEV_POLL_MS) | `src/main.js:4845` «CZEK_DEV_POLL_MS) || 10 * 60e3» |
| veřejný tierlist | 10 / 20 | min | interval sběru / odeslání (každý 2. tik) | `src/main.js:167` «ZDARMA_PUBLIC_TIER_MS) || 10 * 60000» |
| log velikost | 1 | MB | přejmenování zdarma.log na .old | `src/main.js:176` «if (fs.statSync(f).size > 1024 * 1024)» |
| okno OpenCode | 1400 × 920 (min 720 × 500) | px | rozměry | `src/main.js:2304` «width: 1400, height: 920, minWidth: 720» |
| okno nastavení | 1180 × 840 (min 720 × 500) | px | rozměry | `src/main.js:1033` «width: 1180, height: 840, minWidth: 720» |
| okno OmniRoute | 1320 × 880 | px | rozměry | `src/main.js:844` «width: 1320, height: 880, minWidth: 720» |
| ping záložní proxy | 2000 | ms | timeout /health | `src/main.js:1104` «AbortSignal.timeout(2000)» |
| půjčení záložní proxy | – | – | obsazený port se použije jen od czek-ai stejné verze **a stejného profilu** (`profile` v `/health` = otisk složky s daty); cizí profil by odpovídal přes svoje klíče | `src/main.js:1153` «h.profile === profileId()» |
| nový pokus záložní proxy | 0 | port | náhodný volný port při obsazení | `src/main.js:1156` «proxy.port = await listen(server, 0);» |
| log proxy | 200 | položek | max záznamů v paměti | `src/main.js:1138` «if (proxy.log.length > 200)» |
| log serveru OpenCode | 200 | položek | max řádků výstupu | `src/opencodeServer.js:124` «if (this.log.length > 200)» |
| zachycení závodu | 8 | kandidátů | strop v gatewayReady | `src/main.js:656` «omni.raceCandidates(name, 8,» |
| vidění: cache seznamu | 10 | min | obnova seznamu modelů s viděním | `src/main.js:468` «Date.now() - visionList.at < 10 * 60000» |
| vidění: pauza po chybě | 10 / 5 | min | pauza modelu po HTTP chybě / výjimce | `src/main.js:500` «visionCool.set(id, Date.now() + 10 * 60000)» |
| vidění: timeout | 30000 | ms | požadavek na model s viděním | `src/main.js:493` «signal: AbortSignal.timeout(30000),» |
| vidění: max modelů | 5 | modely | strop pokusů za dotaz | `src/main.js:488` «if (++tried > 5) break;» |
| brainstorm: timeout | 90000 / 3 | ms / pokusy | čas a počet pokusů | `src/main.js:527` «tries: 3, timeoutMs: 90000» |

## Vypínače (proměnné prostředí a nastavení)

| Vypínač | Kde | Účinek |
|---|---|---|
| `--proxy` | argv | bez okna, jen proxy (`HEADLESS`) |
| `--classic` | argv | původní chat místo OpenCode (`CLASSIC`) |
| `--keys-file=`, `--export-keys=`, `--import-keys=` | argv | práce s klíči bez okna, pak konec |
| `--self-report[=dny]` | argv | report o výkonu bez okna |
| `--priprav-tridu[=cesta]` | argv | příprava složky pro třídu, pak konec |
| `--dev-updated` | argv | po aktualizaci dev verze, přeskočí kontrolu |
| `--ozone-platform=` | argv | pokud je přítomné, X11 záchrana se nespustí |
| `ZDARMA_USER_DATA` | env | jiný profil (`userData`) |
| `ZDARMA_HIDDEN` | env | okna mimo obrazovku, bez dialogů |
| `ZDARMA_WIZARD` | env | v `ZDARMA_HIDDEN` přesto otevře průvodce (`=1`) |
| `ZDARMA_SKIP_NET` | env | nespustí FreeLLM bránu, stahování vzdálených skills a agent-browser |
| `ZDARMA_OFFLINE_WAIT_MIN`, `ZDARMA_OFFLINE_RETRY_MS` | env | čas a perioda opakování při offline |
| `CZEK_KEYS_FILE` | env | soubor s klíči |
| `CZEK_VAULT_URL` | env | server sdílení klíčů v testovacím profilu |
| `CZEK_NO_AUTO_UPDATE` | env | vypne kontrolu vydání |
| `CZEK_UPDATE_KIND`, `CZEK_UPDATE_API`, `CZEK_UPDATE_WEB`, `CZEK_UPDATE_DELAY_MS` | env | druh sestavení, adresy a zpoždění kontroly (testy) |
| `CZEK_FRAME=1` | env | klasická lišta okna |
| `CZEK_FREELLM_BIN` | env | cesta k FreeLLMAPI |
| `CZEK_REMOTE_SKILLS`, `CZEK_REMOTE_SKILLS_BASE`, `CZEK_AGENT_BROWSER` | env | stahování skills a agent-browser v testovacím profilu |
| `ZDARMA_OMNIROUTE_ROOT` | env | instalace OmniRoute |
| `ZDARMA_OMNI_FULL=1` | env | po instalaci nic nemazat |
| `ZDARMA_NPM_REGISTRY` | env | jiný registr npm |
| `ZDARMA_CLASS_CACHE` | env | složka pro třídu |
| `ZDARMA_RENAME_RETRY_MS` | env | strop opakování přejmenování |
| `ZDARMA_BRIDGE_PORT` | env | port webového mostu |
| `XDG_DATA_HOME` | env | datová složka OpenCode |
| `settings.agentBrowser`, `settings.rea`, `settings.design`, `settings.remoteSkills`, `settings.vscodeBridge`, `settings.selfReport` | nastavení | `false` vypne příslušnou část |
| `settings.ocTodo = true` | nastavení | neskrývá seznam úkolů |
| `ZDARMA_OC_PORT` | env | port serveru OpenCode (testy) |
| `ZDARMA_TEST_PLUGIN_URL` | env | adresa OmniRoute pro plugin (testy) |
| `ZDARMA_PUBLIC_TIER_MS` | env | perioda veřejného tierlistu |
| `ZDARMA_IGNORE_SYSTEM_NODE` | env | nastaví se sám při nesouladu Node; ignoruje systémový Node |
| `ZDARMA_IGNORE_SYSTEM_GIT` | env | ignoruje Git z PATH (testy) |
| `CZEK_RACE_PORT` | env | port závodní proxy |
| `CZEK_FULL_LOG=1` | env | vynutí úplný log |
| `CZEK_NO_X11_FALLBACK=1` | env | vypne X11 záchranu na Waylandu |
| `CZEK_X11_FALLBACK_MS` | env | čekání na značku ready (výchozí 15000) |
| `CZEK_DEV_POLL_MS` | env | perioda kontroly dev verze |
| `ZDARMA_DEBUG`, `ZDARMA_DEBUG_OPEN`, `ZDARMA_DEBUG_OPEN_MS` | env | ladicí výpisy a automatické otevření oken |
| `OPENCODE_BIN` | env | cesta k binárce OpenCode (`findOpencode`) |
| `OPENCODE_GIT_BASH_PATH` | env | cesta k bash.exe (`findGitBash`) |
| `settings.fastStart = false` | nastavení | vypne rychlý start (okno čeká na OmniRoute) |
| `settings.router = 'zdarma'` | nastavení | bez OmniRoute, jen vlastní směrování |
| `settings.race = false` | nastavení | závod vypnutý (raceN 0) |
| `settings.raceN` | nastavení | ruční počet závodníků (2 až 4) |
| `settings.proxy = false` | nastavení | záložní proxy vypnutá |
| `settings.proxyPort` | nastavení | port záložní proxy (výchozí 4545) |
| `settings.ocAutoRecover = false` | nastavení | vypne automatickou obnovu prázdného okna |
| `settings.browser = false` | nastavení | prohlížeč pro agenta vypnutý |
| `settings.brainstorm`, `settings.rea`, `settings.webai.enabled` | nastavení | vypínače nástrojů; web AI výchozí vypnuto |
| `settings.ocBuiltinFree = false` | nastavení | free modely OpenCode Zen vypnuté |
| `settings.caveman`, `settings.presets`, `settings.teacher` | nastavení | pravidla a presety v konfiguraci OpenCode |
| `settings.sysContext = false` | nastavení | bez oddílu o počítači v systémovém promptu |
| `settings.fullLog` | nastavení | úplný log (výchozí jen na PC vlastníka klíčů) |
| `settings.ocAutoAllow`, `settings.ocFullAuto` | nastavení | automatické povolení oprávnění, plný automatický režim |
| `settings.warmUrl` | nastavení | adresa závodní proxy z minula (pro rychlý start) |
