import { inspectPage } from './render-check.mjs';
import effortRules from './effort.cjs';
import tracer from './trace.cjs';
import { Ongoing } from './ongoing.mjs';
import { SlowBuilds } from './slowbuild.mjs';
import { Plans, planSchema, hidden } from './plan.mjs';
import { outcome } from './outcome.mjs';
import { Lookalike, shownFiles } from './lookalike.mjs';
import { Example } from './example.mjs';
import { Syntax } from './syntax.mjs';
import { CodeFacts, codeRules } from './codefacts.mjs';
import { bypassed } from './bypass.mjs';
import { oldCopy, drop as dropOld } from './oldcopy.mjs';
import { retested, lostTexts, rewritten, turnChanges, uncalled } from './difffacts.mjs';
import { wroteFile, ranCommand, editsCode, unrun } from './unrun.mjs';
import { missingOutputs } from './outputs.mjs';
import { scanLimit, restoreLost } from './timedout.mjs';
import { StepOrder } from './order.mjs';
import { Frames } from './frames.mjs';
import { KeepTests } from './keep-tests.mjs';
import { READ_DESC, READ_SCHEMA, splitRead, readRest, cleanReads } from './readlist.mjs';
import { acceptance, isContinuation, messageSessionID } from './acceptance.mjs';
// czek-guard: plugin OpenCode proti smyčkám a drobení editů (logika v guard-core.mjs).
// Pozor: OpenCode zavolá KAŽDÝ export souboru pluginu jako plugin → tady smí být jen jeden export.
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { Guard, SHELL_ENV, announcesNext, plansOnly } from './guard-core.mjs';
import { autoCheck, CompilerEvidence } from './autocheck.mjs';
import { searchTools, loadPluginApi, findRg, pluginApiWasShim } from './search.mjs';
import { lookTool } from './look.mjs';
import { footYearCheck } from './footyear.mjs';
import { docsOn, seesPdf, readDocs, moreDocs, mentioned, attached } from './docs.mjs';
import { designTool, htmlBoardsReady } from './design.mjs';
import { brainstormTool } from './brainstorm.mjs';
import { cloneSiteTool } from './clonesite.mjs';
import { browserTools } from './browser.mjs';
import { desktopRoot, appArg, dragNote, portNote, hintNote, startNote, BuildClock, DeskTurn } from './desktop.mjs';
import { webaiTool } from './webai.mjs';
import { researchTool } from './research.mjs';
import { webSearchTool, webRead, webOn, asksFacts, FACTS_NOTE, allowExplore, page, fetchSchema, FETCH_DESC } from './web.mjs';
import { photosTool, siteTool } from './photos.mjs';
import { baseCss, guide, pickCharacter } from './sitebase.mjs';
import { gameTool, inlineBase } from './game.mjs';
import { pickPair, fontCss } from './fontpairs.mjs';
import { saveReply, rescueText } from './rescue.mjs';
import { codeModeTools } from './codemode.mjs';
import { toolGate, dropUnused, dropClaudeRules } from './toolgate.mjs';
import { wholeDisk, WHOLE_DISK_NOTE } from './wholedisk.mjs';
import { wideKill, wideKillNote } from './widekill.mjs';
import { agentTools, wrapAgents } from './agents.mjs';
import { wideDelete, wideDeleteNote } from './widedelete.mjs';
import { strayInstall, keepHere } from './stray-install.mjs';
import { withPython3 } from './python.mjs';
import { survive } from './survive.mjs';
import { Results, keepNote } from './keepresult.mjs';
import { onlyTests, specNamed, reviewDue, reviewText, sameWanted, testsChanged, specFiles, specTexts, projectRules, untouched, claimsTests, wantsTests } from './review.mjs';
import { contractGaps, contractText } from './contract.mjs';
import { isAction, isRisky } from './ask.mjs';
import { isCode, testRun } from './testrun.mjs';
import { shapeShell, editResult } from './shape.mjs';
import { quietGit } from './gitquiet.mjs';
import { allowOwnDirs, backgroundize, releaseLocks, pruneLogs, findLaunch } from './launch.mjs';
import { loadPresets, presetBlock, presetSkillsBlock, isTitleRequest, loadExtras, extrasOf, extraBlock, outputRules } from './presets.mjs';
import { cssTool, cssFindTool, cssConditionsTool } from './css-tool.mjs';
import { PENDING_MS, loadTeacher, sessionState, stripKit, hasKit, onBlock, OFF_BLOCK } from './teacher.mjs';
import { originNote } from './origin.mjs';
import { compactSkillList, dropSkillIntro } from './skilllist.mjs';
import { isLocal, isLean, localTools, localSystem, localTitle, CLOUD_TOOLS, CLOUD_BLOCK } from './local.mjs';
import { BlindWrites } from './blind-write.mjs';
import { SameOutput } from './same-output.mjs';
import { readManyTool, readOnly, singleReads, isEdit, STREAK_NOTE, EDIT_STREAK_NOTE, isRun, RUN_STREAK_NOTE } from './readmany.mjs';
import { trimCut, trimToolOutputs, trimReasoning } from './trim.mjs';
import { toolDescHook } from './tooldesc.mjs';
import { Finish, FINISH_PREFIX } from './finish.mjs';
import { basePromptTrim } from './baseprompt.mjs';
import { omission, OMIT_TEXT, lazyEnding, LAZY_TEXT } from './lazy.mjs';
import { parseRalph, promisedDone, roundText, STOP_TAG } from './ralph.mjs';
import { zenTierRouter, FREE_LIMIT } from './zen-tiers.mjs';
import { webCheck, webText, MAX_ROUNDS } from './webcheck.mjs';
import { taskKind, isInternalPrompt, isQuestion } from './task-kind.mjs';
import { keepRequest } from './keep-request.mjs';
import { fixArgs, fileOf } from './args.mjs';
import { fixWinPaths } from './winpath.mjs';
import { Encodings, readText } from './encoding.mjs';
import { fileList } from './filelist.mjs';
import { fixEdit } from './edit-fix.mjs';
import { noSnapshot } from './big-dir.mjs';
import { LazySnapshots, Shots, savePart } from './snapshots.mjs';
import { asksToStart, START_TEXT, repeatedComplaint, complaintNote } from './user-signals.mjs';
import { editHints } from './edit-hint.mjs';
import { isClaude55Plus, stripLegacyForClaude55, CLAUDE_55_PROFILE } from './claude55.mjs';

// Úplný log czek-ai: každé rozhodnutí guardu (blok, přepis příkazu, poznámka modelu, kontrola po editu,
// zastavení opakování, zkrácení kontextu) jako JSON řádek do souboru z CZEK_GUARD_LOG (nastaví czek-ai).
// Záznam všeho (trace.cjs): provoz k modelům, spuštěné programy a co který háček změnil. Řídí se souborem ve složce záznamu, vypnutý nic nedělá.
let traced = null;
function traceAll(hooks) {
  if (!process.env.CZEK_TRACE_DIR) return hooks;
  if (!traced) { traced = (globalThis.__czekTrace ||= new tracer.Trace({ dir: process.env.CZEK_TRACE_DIR, name: 'opencode' }).watch()); tracer.tapFetch(traced); tracer.tapSpawn(traced); }
  return tracer.tapHooks(traced, hooks);
}
const glog = (kind, msg, data) => {
  const f = process.env.CZEK_GUARD_LOG;
  if (!f) return;
  try { fs.appendFileSync(f, JSON.stringify({ t: new Date().toISOString(), kind, msg, ...data }) + '\n'); } catch {}
};

// Join tool-derived text literally: replacement strings interpret dollar
// sequences such as $$ and $&. Insert before the final guard-owned suffix,
// not the first matching substring that might occur in the note's content.
const REMINDER_END = '\n</system-reminder>';
function appendGuardNote(note, text) {
  if (note?.endsWith(REMINDER_END)) {
    return note.slice(0, -REMINDER_END.length) + '\n' + text + REMINDER_END;
  }
  return (note || '') + '\n\n<system-reminder>\n' + text + REMINDER_END;
}

const guards = new Map(); // sessionID → Guard
const guardOf = (id, opts, directory) => {
  let g = guards.get(id);
  if (!g) { g = new Guard(opts, directory); guards.set(id, g); if (guards.size > 50) guards.delete(guards.keys().next().value); }
  g.directory = directory;
  return g;
};

/** @type {import('@opencode-ai/plugin').Plugin} */
export const CzekGuard = async (ctx, options) => {
  const opts = options && typeof options === 'object' ? options : {};
  const userSaid = new Map(); // sessionID → poslední vlastní zpráva uživatele (widekill.mjs)
  const pending = new Map(); // session+callID → args a vlastnictví kontroly před editem
  const pendingKey = (sessionID, callID) => JSON.stringify([sessionID, callID]);
  let compilerBeforeSeen = false;
  // projekty Tauri/Electron: tažení, které v okně nefunguje, zbytečná sestavení, neprohlédnuté okno (desktop.mjs)
  const desk = opts.desktop !== false && process.env.CZEK_DESKTOP !== '0' ? { turn: new DeskTurn(), builds: new BuildClock(opts.slowBuildMs), told: new Set() } : null;
  let releaseBrowserApp = null, browserAppOpen = () => ''; // appka otevřená nástrojem browser (drží svůj .exe)
  const lastApp = new Map(); // sessionID → název procesu appky spuštěné naposledy (výchozí cíl nástroje look)
  const appName = (exe) => String(exe || '').replace(/\\/g, '/').split('/').pop().replace(/\.exe$/i, '');
  // build / instalace závislostí: výchozí limit nástroje bash je 120 s. Release build Tauri trval 100–300 s → OpenCode
  // ho zabil a agent ho pustil znovu (15.–17. 11.: 4× zbytečně). 10 minut = strop nástroje.
  const BUILD = /\b(?:cargo\s+(?:build|test|install|tauri\s+build)|tauri\s+build|npm\s+(?:run\s+(?:build|tauri\s+build)|install|ci|i)\b|pnpm\s+(?:build|install)|yarn\s+(?:build|install)|dotnet\s+(?:build|publish)|gradlew?\s+\w|mvn\s|go\s+build|pip\s+install)/;
  const BUILD_TIMEOUT = 600000;
  pruneLogs(); quietGit(ctx?.directory);
  // Hotový web se po doběhnutí sám otevře a prokliká (webcheck.mjs); opts.webCheck === false vypne.
  // OpenCode zavře nečinné spojení po pár sekundách; první požadavek po pauze pak skončí ECONNRESET a výzva by se ztratila
  // (19. 12.: kontrola webu našla chybu, model se to nedozvěděl). Zavřené spojení nic nepřijalo → bezpečně zopakovat.
  const saidModel = new Map(); // relace → model zprávy uživatele i se silou přemýšlení; bez ní by výzvy hlídače běžely na výchozí
  const sendPrompt = async (o) => { const m = saidModel.get(o?.path?.id), b = o?.body; if (b?.model && !b.variant && m?.variant && m.providerID === b.model.providerID && m.modelID === b.model.modelID) o = { ...o, body: { ...b, variant: m.variant } }; for (let go = 0; ; go++) { try { return await ctx?.client?.session?.promptAsync?.(o); } catch (e) { if (go > 2 || !/ECONNRESET|socket connection was closed|ECONNREFUSED|EPIPE/i.test(`${e?.code} ${e?.message || e}`)) throw e; await new Promise((r) => setTimeout(r, 250 * (go + 1))); } } };
  const history = async (id) => { try { const r = await ctx?.client?.session?.messages?.({ path: { id } }); return Array.isArray(r) ? r : r?.data ?? null; } catch { return null; } };
  // snímky složky na pozadí místo tří focení v každém kroku (snapshots.mjs)
  const snaps = opts.lazySnapshots !== false && process.env.CZEK_LAZY_SNAP !== '0' && ctx?.project?.vcs === 'git' && ctx.project.id && ctx.worktree && ctx.directory
    ? new LazySnapshots({ shots: new Shots({ directory: ctx.directory, worktree: ctx.worktree, projectID: ctx.project.id }), save: savePart(ctx), log: (kind, text, data) => glog(kind, data?.session ? `relace ${data.session}: ${text}` : text, data) }) : null;
  const putRequestBack = keepRequest(history, { isInternal: isInternalPrompt, isContinuation });
  // „záložky stále nejdou přesouvat“: poznámka ke zprávě, ať model nejdřív najde, proč minulá oprava nezabrala (user-signals.mjs)
  const noteForComplaint = async (id, messageID) => {
    const all = (await history(id) || []).filter((m) => m?.info?.id !== messageID);
    const said = (m) => (m.parts || []).filter((p) => p?.type === 'text' && !p.synthetic).map((p) => p.text || '').join('\n').trim();
    const replies = all.filter((m) => m?.info?.role === 'assistant' && !m.info.summary);
    if (!replies.some((m) => (m.parts || []).some((p) => p?.type === 'tool'))) return ''; // nic se ještě nezkoušelo opravit
    const claim = replies.map(said).filter(Boolean).pop() || '';
    const earlier = all.filter((m) => m?.info?.role === 'user').map(said).filter((t) => t && !isInternalPrompt(t) && repeatedComplaint(t));
    // desktopová appka, na které se v chatu pracuje → zkoušet přímo v jejím okně
    const files = replies.slice(-60).flatMap((m) => (m.parts || []).filter((p) => p?.type === 'tool' && /^(?:edit|write|multiedit)$/.test(p.tool)).map((p) => p.state?.input?.filePath)).filter((f) => typeof f === 'string');
    const d = desk && tools.browser ? files.reverse().map((f) => desktopRoot(path.resolve(ctx?.directory || process.cwd(), f))).find(Boolean) : null;
    return complaintNote({ claim: claim.slice(-300), earlier, look: !!tools.look, browser: !!tools.browser, app: d ? appArg(ctx?.directory, d.root) : '' });
  };
  // obsah souborů webu před první úpravou v zadání (webcheck.mjs: nehlásit, co na stránce bylo už dřív)
  const editedFiles = (tool, args) => !/^(?:write|edit|multiedit|apply_patch|patch)$/.test(tool) ? [] : [args?.filePath, ...(Array.isArray(args?.edits) ? args.edits.map((e) => e?.filePath) : []), ...[...String(args?.patchText || '').matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((m) => m[1].trim())].filter((f) => typeof f === 'string');
  const keepBefore = (w, tool, args) => {
    if (!w?.before || w.before.size > 60) return;
    for (const f of editedFiles(tool, args)) {
      if ( !/\.(?:html?|css|scss|[cm]?[jt]sx?|vue|svelte|astro|py|rb|php|go|rs|java|kt|cs|swift|dart|c|cc|cpp|h|hpp|sql|sh|ps1|lua|md|txt|json|ya?ml|toml)$/i.test(f)) continue;
      const p = path.resolve(ctx?.directory || process.cwd(), f); if (w.before.has(p)) continue;
      try { w.before.set(p, !fs.existsSync(p) ? null : fs.statSync(p).size < 400_000 ? readText(p) : ''); } catch {}
    }
  };
  const webTurn = new Map(); // sessionID → { at, text, rounds, last, running } od poslední zprávy uživatele
  const finishWeb = async (id, la) => {
    const w = webTurn.get(id);
    if (opts.webCheck === false || !w || w.running || w.rounds >= MAX_ROUNDS || !ctx?.directory) return;
    w.running = true;
    try {
      const info = await ctx.client?.session?.get?.({ path: { id } }).catch(() => null);
      if (info?.data?.parentID) return; // podagent: kontroluje se až hlavní relace
      const r = await webCheck(info?.data?.directory || ctx.directory, w.at, { userText: w.text, before: /^(?:web|bugfix)$/.test(taskKind(w.text)?.id || '') || repeatedComplaint(w.text) ? null : w.before }); // stížnost na stránku: hlásit i staré chyby
      if (!r || webTurn.get(id) !== w) return; // nic k ověření, nebo uživatel mezitím napsal
      const bad = r.pages.filter((p) => p.problems.length);
      const sig = JSON.stringify(bad);
      glog('webcheck', `relace ${id}: ${r.pages.map((p) => `${p.file} ${p.problems.length ? p.problems.length + ' chyb' : 'ok'}`).join(', ')} (${r.took} ms)`, { session: id, pages: r.pages, round: w.rounds, ms: r.took });
      const oneFile = () => { for (const p of r.pages) if (inlineBase(path.resolve(info?.data?.directory || ctx.directory, p.file), w.text)) glog('game-inline', `relace ${id}: základ hry vložen do ${p.file}`, { session: id }); };
      if (!bad.length) { oneFile(); return; }
      if (sig === w.last) { oneFile(); glog('webcheck-stop', `relace ${id}: stejné chyby i po opravě → dál nevyzývám`, { session: id }); return; }
      w.last = sig; w.rounds++;
      const text = webText(r.pages, w.rounds, w.text); skipReview(id); // opravy podle téhle kontroly už další kontrolu nespustí
      remember(id, text);
      await sendPrompt({ path: { id }, body: { parts: [{ type: 'text', text }], ...(la.providerID && la.modelID ? { model: { providerID: la.providerID, modelID: la.modelID } } : {}), ...(la.agent ? { agent: la.agent } : {}) } });
    } catch (e) { glog('webcheck-error', `kontrola webu relace ${id} selhala: ${e?.message || e}`, { session: id }); } finally { w.running = false; }
  };
  const dollars = new Map(); // volání edit se zdvojenými $ → { from: co napsal model, to: co dostal nástroj }
  const failedSeen = new Set(); // callID chyb, které už guard započítal (událost přijde i vícekrát)
  // Nekonečné opakování: OpenCode 1.19.5 zkouší „opakovatelnou“ chybu (429/5xx) bez horní hranice.
  // Živě 13. 11.: Z.ai GLM Flash vracel 529 „[1305] The service may be temporarily overloaded“ a relace
  // visela v „retrying … attempt #N“, seznam úkolů se pořád ukazoval (OpenCode ho kreslí, dokud relace
  // není idle). Přes OmniRoute už byly zkoušené všechny modely combo, další opakování nepomůže.
  const maxRetries = Number(opts.maxRetries ?? 3);
  const aborted = new Set();
  // Přetečení kontextu, které OpenCode nepozná: zkracování spustí jen u chyb ze svého seznamu frází
  // („prompt is too long“, „maximum context length“…), hlášku Z.ai „Prompt exceeds max length“ tam nemá
  // (ověřeno v binárce 1.19.5). Živě 13. 11.: kontext dorostl na 98,7k, OpenCode zkracuje až od
  // 131072 − 32000 = 99 072 (kontroluje součet z MINULÉHO kroku), další dotaz i s rezervou na odpověď
  // (max_tokens 32000) přetekl → chyba a konec. Guard počká, až relace stojí, a zavolá zkrácení s auto:true
  // (OpenCode po něm sám pokračuje, stejně jako u přetečení, které pozná). Nejvýš 2× za 10 min na relaci.
  const OVERFLOW = /prompt exceeds max(imum)? length|exceeds (the )?max(imum)? (input |prompt |context )?length|too many (input )?tokens|context (length|window|size) (exceeded|is exceeded)|input (is )?too long|prompt (is )?too long/i;
  // Dočasný limit poskytovatele, NE přetečení kontextu (IT 11/12): Groq free tier vrací 413 „Request too large …
  // tokens per minute (TPM): Limit 8000, Requested 8832 … retry_after 62“, když agentní konverzace přesáhne
  // minutový tokenový rozpočet. OpenCode z takového 413 (InvalidRequest, retryable:false) udělá
  // „compact“ → kompresi + syntetickou zprávu „media attachments“ → model odkloní (IT 10: 2/2, IT 11: 3/3).
  // Guard takovou chybu zapisuje jako limit a hook níže vypne vpravování syntetické zprávy.
  const TRANSIENT = /request too large|tokens per minute|\(tpm\)|retry_after/i;
  // F9 (5. 12., živý probe gpt-oss-20b přes OmniRoute): model poslal neplatné volání nástroje a provider
  // request odmítl („Tool call validation failed … parameters for tool read did not match schema …“ /
  // „attempted to call tool 'edit' which was not in request.tools“, invalid_request_error/bad_request).
  // OpenCode běžně takovou chybu vrátí modelu jako výsledek nástroje a pokračuje sám (ověřeno testy s
  // falešným modelem), ale v probe skončila chyba na assistant zprávě (tokeny 0/0, finish null) a relace
  // po idle zůstala stát — guard dosud neměl větev pro chybu zprávy → dead end. Po idle proto pošle
  // výzvu zopakovat volání správně, nejvýš 2× za hodinu na relaci (model je nedeterministický).
  const TOOLVAL = /tool call validation failed|did not match schema|not in request\.tools/i;
  const toCompact = new Map(); // sessionID → { providerID, modelID }
  const compacted = new Map(); // sessionID → [časy]
  const compactionBlocked = new Map(); // sessionID → čas, kdy guard vypnul syntetickou zprávu po kompresi (IT 12)
  // Dočasný limit viditelný jen jako událost session.error: v binárce 1.19.5 SessionProcessor.halt u
  // InvalidRequest (413) chybu NE NAPISZE na assistant zprávu (jen ji publikuje jako událost), takže hook
  // experimental.compaction.autocontinue nedostane v input.message žádnou chybu. Guard si proto limit
  // zapamatuje tady a hook si ho přečte (okno 120 s — kompresi předchází shrnující LLM volání).
  const transientSeen = new Map(); // sessionID → čas poslední dočasné chyby limitu
  const toolvalSeen = new Map(); // sessionID → čas poslední session.error s validací nástrojů (F9)
  const toolvalSent = new Map(); // sessionID → [časy] pokračování po chybě validace nástrojů (F9, max 2×/hod)
  // Výstupní limit (finish „length“, např. 8192 tokenů spotřebovaných na uvažování, bez nástroje): OpenCode 1.19.5
  // pak relaci ukončí a uživatel musí napsat „pokračuj“. Guard to udělá sám: po idle relace pošle pokračování
  // se stejným modelem a agentem. Nejvýš 2× za 10 min na relaci (smyčka by jinak nikdy neskončila).
  const lastAsst = new Map(); // sessionID → { finish, providerID, modelID, agent } poslední dokončená odpověď asistenta
  const continued = new Map(); // sessionID → [časy automatických pokračování]
  const CONTINUE_TEXT = 'Your previous reply was cut off at the output token limit. Continue exactly where you stopped. Keep reasoning brief; write large files in several smaller write/edit calls.';
  // Volání nástroje napsané jako TEXT (nebo v uvažování) místo skutečného volání: odpověď skončí „stop“ bez
  // nástroje a OpenCode úkol ukončí. Změřeno 15. 11. (oprava chyb v projektu, tier Unlimited): po přepnutí modelu
  // uprostřed úkolu (Nemotron → GLM 4.5 Flash) napsal GLM do uvažování „<tool_call>proxy_read <arg_key>filePath…“
  // a agent skončil po 4 krocích s neopravenými testy. Guard to pozná a pošle výzvu zavolat nástroj správně.
  const TOOL_AS_TEXT = /<tool_call>|(?:^|\s)\[tool_call: ?\w|<\/tool_call>|<arg_key>|<arg_value>|<function=|<invoke\s+name=|<\|tool_call|\bproxy_(?:read|edit|write|bash|glob|grep|task|webfetch|skill)\b|"tool_calls"\s*:\s*\[/;
  const TOOLTEXT_TEXT = 'Your previous reply wrote a tool call as plain text (for example <tool_call>...), so nothing was executed and the task is not finished. Make the same call again through the real function-calling interface. Never write tool calls inside your text or reasoning.';
  const partsOf = new Map(); // sessionID → { messageID, texts: Map(id dílu → text), tool: bylo volání nástroje }
  // Agent skončí („stop“, bez nástroje), ale poslední kontrola po editu hlásila chyby = projekt nejde přeložit.
  // Živě 20. 11. (FurryBee): po 83 editech napsal „Currently stuck fixing 3 … errors. Next: fix these errors …“ a relace
  // stála do rána. Guard pošle pokračování (ne když se model ptá uživatele), nejvýš 3× za hodinu na relaci.
  const broken = new CompilerEvidence(); // sessionID → potvrzené chyby podle projektu a kompilátoru
  const brokenSent = new Map(); // sessionID → [časy]
  // Závod modelů (src/race.js): vítěz začal odpovídat a pak 90 s nic → proxy krok ukončí chybou „stream_stalled“.
  // OpenCode takovou chybu nezopakuje (ověřeno test/oc-race.js) a relace by stála; guard pošle pokračování.
  // Free modely OpenCode Zen (vestavěný poskytovatel „opencode“, src/opencode.js applyZen): limit / chyba / utnutý
  // stream → pokračovat na tieru czek-ai (OmniRoute, záloha a hlídání zaseknutí). Uživatel 26. 11.: dsh-our-free-model.
  const ZEN_FALLBACK = opts.zenFallback || { providerID: 'opencode-omniroute', modelID: 'zdarma-max' };
  const nativeTiers = zenTierRouter(ctx?.client, opts.zenTiers, opts.zenTierAliases, opts.zenLimitFile || (/[\\/]src[\\/]guard$/.test(path.dirname(fileURLToPath(import.meta.url))) ? null : path.join(path.dirname(fileURLToPath(import.meta.url)), 'zen-limit.json')));
  const zenSpent = (next) => { const until = nativeTiers.limit(next); glog('zen-limit', `společný limit volných modelů OpenCode vyčerpán → do ${new Date(until).toISOString()} se nezkouší`, { until }); };
  const ZEN_WATCHDOG_MS = Number(process.env.CZEK_ZEN_WATCHDOG_MS) || 180000;
  const zenWatch = new Map(); // sessionID → { timer, tools: Set<callID> }
  const clearZenWatch = (id) => {
    const w = zenWatch.get(id);
    if (w?.timer) clearTimeout(w.timer);
    zenWatch.delete(id);
  };
  const armZenWatch = (id) => {
    if (!id || process.env.CZEK_ZEN_WATCHDOG === '0') return;
    const route = nativeRoute.get(id);
    const lm = lastModel.get(id);
    const modelID = route?.modelID || (lm?.providerID === 'opencode' ? lm.modelID : null);
    if (!modelID) { clearZenWatch(id); return; }
    let w = zenWatch.get(id);
    if (!w) { w = { timer: null, tools: new Set() }; zenWatch.set(id, w); }
    if (w.timer) { clearTimeout(w.timer); w.timer = null; }
    if (w.tools.size > 0) return; // právě běží nástroj (cargo build, dotaz uživateli…) → neměřit LLM timeout
    w.timer = setTimeout(async () => {
      w.timer = null;
      if (zenAborted.has(id) || w.tools.size > 0) return;
      zenAborted.add(id);
      nativeTiers.slow(modelID);
      const sec = Math.round(ZEN_WATCHDOG_MS / 1000);
      zenFail.set(id, `Zen model ${modelID} exceeded ${sec}s step limit`);
      glog('zen-watchdog-abort', `relace ${id}: Zen model ${modelID} trvá přes ${sec} s → krátká pauza 3 min a přechod na ${(route?.fallback || ZEN_FALLBACK).modelID}`, { session: id, model: modelID, ms: ZEN_WATCHDOG_MS });
      try { await ctx?.client?.session?.abort({ path: { id } }); } catch (e) { glog('retry-abort-error', `zastavení relace ${id} selhalo: ${e?.message || e}`, { session: id }); }
    }, ZEN_WATCHDOG_MS);
    w.timer.unref?.();
  };
  const slowBuilds = opts.slowBuild !== false && process.env.CZEK_SLOW_BUILD !== '0' ? new SlowBuilds() : null, bashStart = new Map(); // slowbuild.mjs; callID → začátek
  const { autoEffort } = effortRules, autoLevel = new Map(); // sessionID → { text, model, level } pro effort „Auto“
  const nativeRoute = new Map(); // sessionID → native model and the tier selected by the user
  const zenFail = new Map(); // sessionID → důvod selhání Zen (při nečinnosti relace → pokračování na tieru Max)
  const zenAborted = new Set(); // relace, kde opakování na Zen zastavil guard (ne uživatel)
  const ZEN_TEXT = (why, target) => `The previous model (a free OpenCode Zen model) stopped: ${String(why).replace(/[.\s]+$/, '')}. czek-ai continued this chat through ${target}. Continue the task exactly where it stopped; do not repeat steps that already finished.`;
  // Zastavení opakování (retry-abort) nesmí skončit stojící relací: poskytovatel je přetížený (529) nebo v limitu, ale za chvíli
  // se vrátí. Guard počká (5 → 30 → 90 → 240 s), přepne tier Unlimited na Max a sám pošle pokračování. Zpráva od
  // uživatele čekání zruší; úspěšná odpověď počítadlo vynuluje. retryResumeSec: [] vypne.
  const RESUME_TEXT = (why) => `The previous attempt failed because the model provider was overloaded or out of quota (${String(why || '').slice(0, 160)}). The provider has had time to recover. Continue the task from where it stopped (repeat the last tool call if it did not run).`;
  const envWaits = process.env.CZEK_RETRY_RESUME_SEC; // „1,1“ = čekání v s; prázdné = vypnuto (testy)
  const resumeWaits = Array.isArray(opts.retryResumeSec) ? opts.retryResumeSec : envWaits != null ? (envWaits.trim() === '' ? [] : envWaits.split(',')).map(Number).filter((n) => n >= 0) : [5, 30, 90, 240];
  const resumeTimers = new Map(); const resumeCount = new Map(); const lastModel = new Map(); // model a agent z poslední zprávy (odpověď, která selhala, nemusí mít model uložený)
  const scheduleRetryResume = (id, why) => {
    const la = lastAsst.get(id)?.providerID ? lastAsst.get(id) : lastModel.get(id);
    if (!la?.providerID || !la.modelID) { glog('retry-resume-skip', `relace ${id}: neznám model, nemám jak pokračovat`, { session: id }); return; }
    const n = resumeCount.get(id) || 0;
    if (n >= resumeWaits.length) { glog('retry-resume-giveup', `relace ${id}: ${n}× pokračování po přetížení bez úspěchu → vzdávám to, napiš pokračuj`, { session: id }); return; }
    clearTimeout(resumeTimers.get(id));
    const model = { providerID: la.providerID, modelID: String(la.modelID).replace(/unlimited$/, 'max') };
    const agent = la.agent;
    glog('retry-resume', `relace ${id}: pokračuji sama za ${resumeWaits[n]} s (${n + 1}. pokus)${model.modelID !== la.modelID ? `, tier ${la.modelID} → ${model.modelID}` : ''}`, { session: id, attempt: n + 1, waitSec: resumeWaits[n], ...model });
    const t = setTimeout(() => {
      resumeTimers.delete(id); resumeCount.set(id, n + 1);
      const text = RESUME_TEXT(why);
      remember(id, text);
      sendPrompt({ path: { id }, body: { parts: [{ type: 'text', text }], model, ...(agent ? { agent } : {}) } }).catch((e) => glog('continue-error', `pokračování relace ${id} po přetížení selhalo: ${e?.message || e}`, { session: id }));
    }, resumeWaits[n] * 1000);
    t.unref?.();
    resumeTimers.set(id, t);
  };
  const STALLED_TEXT = 'The model stopped responding in the middle of your previous step, so that step was cancelled. Continue the task from where it stopped (repeat the last tool call if it did not run).';
  // Falešné přetečení (IT 12): guard vypnul syntetickou zprávu po kompresi (hook experimental.compaction.autocontinue)
  // a pokud OpenCode sám nepokračuje, relace po kompresi zůstane stát → guard pošle pokračování s shrnutím.
  const COMPACTION_TEXT = 'The conversation was compacted after a temporary provider rate limit (this was not a context overflow and no media was removed). The summary above is the full context. Continue the task exactly where it stopped; do not repeat steps that already finished.';
  // F9: neplatné volání nástroje odmítnuté providerelem (validace schématu / nástroj není v request.tools).
  // OpenCode u cesty „chyba na assistant zprávě“ relaci ukončí; guard pošle výzvu zopakovat volání správně.
  const TOOLVAL_TEXT = 'Your previous tool call was rejected by validation before it ran (the parameters did not match the tool schema, or the tool is not available). Nothing was executed and the task is not done. Make the call again correctly: use only tools that are actually available and pass every required parameter with the right type and name. If you truly cannot proceed, say what is missing instead of stopping.';
  const BROKEN_TEXT = (n) => `The previous attempt failed verification: confirmed compiler checks reported ${n} error${n > 1 ? 's' : ''} for which no later matching clean check has verified a fix. Recheck if permitted, then address any remaining errors using the full compiler messages (read their note/help lines). If you truly cannot go on without the user, ask one concrete question instead of stopping.`;
  // Slíbil, ale nic neudělal: uživatel zadal úkol („udělej mi web“), model napsal „jasně, tady to máš“ / „hotovo“
  // (nebo kód jen do chatu) a skončil bez jediného nástroje → v projektu nic nevzniklo. Hlášení 25. 11. (kamarád
  // uživatele: po odmítnuté první zprávě druhá „udělej web“ → „jasně“ a konec). Jednou za zadání uživatele.
  // co je úkol, pozná ask.mjs (isAction)
  const PROMISE = /tady (to )?(m[aá][sš]|je)|hotovo|jasn[eě]|vytvo[rř](il|ím|im)|ud[eě]l(al|ám|am)|p[rř]ipravil|nap[ií][sš](u|e)|here('s| is| you go)|i('ll| will) (now )?(create|build|make|write|add|fix)|let me|sure|done|i('ve| have) (created|built|made|written|added|fixed)|```/i;
  const REFUSE = /neud[eě]l[aá]m|nem[uů][zž]u|nemohu|nepom[uů][zž]u|can'?t help|cannot|won'?t|i'?m (not able|unable)|unable to/i;
  const PROMISED_TEXT = 'You answered as if the task was done (or showed code in the chat), but you did not call any tool, so nothing was created or changed in the project. Do the task now with your tools: write/edit the files and run what is needed. If you truly need something from the user first, ask one concrete question.';
  const ANNOUNCED_TEXT = 'You announced the next step but ended your reply without calling a tool, so the task stopped unfinished. Do that step now with your tools and keep going until everything the user asked for exists and is checked.';
  // zadání, u kterého se má model nejdřív zeptat nebo jen navrhnout → otázku „můžu začít?“ nechat na uživateli
  // „udělej přehled z plánu“ / „podle docs/PLAN.md“ je práce podle hotového plánu, ne přání jen plánovat (31. 12. 2026: kontrola proti zadání se kvůli tomu přeskočila)
  const WANTS_PLAN = /(?<!\p{L})(?:(?<!(?:^|[^\p{L}])(?:z|ze|podle|dle|v|ve|do|the|from|per|this)\s(?:toho\s|na[sš]eho\s|dom?luven[eé]ho\s)?)pl[aá]n(?!et|\.\w)|nejd[rř][ií]v|nejprve|zeptej|ptej se|po[cč]kej|schv[aá]l|odsouhlas|jen navrhni|zat[ií]m ne)|brainstorm|(?<!(?:the|from|per|this|docs?[\\/])\s?)\bplan\b(?!\.\w)|\bask me\b|before you|\bwait\b|don'?t (?:start|implement|code)|\bproposal\b|\bapprov/iu;
  const WRITES = /^(?:write|edit|multiedit|apply_patch|patch|site_start|game_start|clone_site|design)$/;
  // Práce podagenta (nástroj task) patří chatu, který ho pustil. 1. 1. 2027, dlouhá zkouška: Nemotron Ultra předal opravu podagentovi, v hlavním
  // chatu se nic nezapsalo a závěrečná kontrola nepřišla: chyběl řádek v CHANGELOG i jedna podmínka (7 z 9).
  const parentOf = new Map(), rootOf = (id) => { for (let i = 0; i < 5 && parentOf.has(id); i++) id = parentOf.get(id); return id; };
  const askOf = new Map(); // sessionID → { action: zadání uživatele je úkol, tool: v tomto kole proběhl nástroj, wrote: něco už změnil, plan, sent }
  // IT 17 (nález IT 16 / běh 0715): zprávy, které guard sám odeslal (autoContinue). OpenCode je zpracuje
  // jako nové zprávy a chat.message na ně jinak přepíše askOf — TEXT continuationů obsahuje „Make the
  // call again…“ → isAction=true a odpověď modelu „Hotovo…“ po nich spustila falešnou větev promised
  // (3. request providera). Tyto zprávy proto askOf nenastavují (prefixový regex níže zůstává fallback).
  const guardSent = new Map(); // sessionID → [{ text, at }]
  const remember = (id, text) => { // jediné místo zápisu, ať meze platí pro všechny výzvy guardu
    const now = Date.now();
    guardSent.set(id, [...(guardSent.get(id) || []).filter((g) => now - g.at < 600000).slice(-4), { text, at: now }]);
    if (guardSent.size > 200) guardSent.delete(guardSent.keys().next().value);
  };
  const ralph = new Map(); // sessionID → { task, max, round } smyčka z příkazu /ralph (ralph.mjs)
  const omitBlocks = new Map(); // „relace|soubor“ → kolikrát odmítnutý zástupný komentář (lazy.mjs)
  const ralphNext = (id, la, text) => {
    const loop = ralph.get(id);
    const end = (kind, msg) => { ralph.delete(id); glog(kind, `relace ${id}: ${msg}`, { session: id, rounds: loop.round }); };
    if (promisedDone(text)) return end('ralph-done', `smyčka hotová po ${loop.round}. kole (model potvrdil DONE)`);
    if (/\?\s*$/.test(String(text || '').trim())) return end('ralph-ask', 'model se ptá uživatele → smyčka ukončena');
    if (loop.round >= loop.max) return end('ralph-max', `smyčka skončila po ${loop.max} kolech bez potvrzení DONE`);
    const m = la?.providerID && la.modelID ? la : lastModel.get(id);
    if (!m?.providerID || !m.modelID) return end('ralph-skip', 'neznám model, nemám jak pokračovat');
    loop.round += 1;
    const next = roundText(loop);
    remember(id, next);
    glog('ralph-round', `relace ${id}: ${loop.round}. kolo z ${loop.max}`, { session: id, round: loop.round });
    setTimeout(() => { sendPrompt({ path: { id }, body: { parts: [{ type: 'text', text: next }], model: { providerID: m.providerID, modelID: m.modelID }, ...(m.agent ? { agent: m.agent } : {}) } }).catch((e) => glog('continue-error', `další kolo smyčky v relaci ${id} selhalo: ${e?.message || e}`, { session: id })); }, 300);
  };
  // Presety chatu (presets.mjs): agent zprávy uživatele → plán + skills presetu do systémového promptu relace.
  const presets = opts.presets === false ? {} : loadPresets(opts.presetsFile); // presetsFile jen pro testy
  const canvasDue = new Map();
  const presetOf = new Map(); // sessionID → agent presetu
  const autoPreset = new Map(); // relace → postup, který zvolila appka sama podle zadání ('off' = uživatel ho vypnul)
  let trimLogged = false;
  let baseTrimLogged = false;
  const docText = new Map(); // příloha → její text (docs.mjs)
  const footYearSeen = new Set(); // „relace|soubor“ – poznámka o roku v patičce jen jednou (footyear.mjs)
  const rulesOff = opts.claudeRulesOff || path.join(path.dirname(fileURLToPath(import.meta.url)), 'claude-rules-off'); // zapisuje src/main.js
  const gate = toolGate(opts.toolgateFile || path.join(/[\\/]src[\\/]guard$/.test(path.dirname(fileURLToPath(import.meta.url))) ? os.tmpdir() : path.dirname(fileURLToPath(import.meta.url)), 'toolgate.json')); // testy ze zdrojáků do nich nic nepíšou
  const teacherFile = opts.teacherFile; // jen pro testy (jinak teacher.json vedle pluginu)
  const teacherAdopted = new Map(); // sessionID → stav z přepnutí v rozepsaném chatu (pending)
  const teacherSeen = new Map(); // sessionID → naposledy použitý stav (log jen při změně)
  const extrasFile = opts.extrasFile; // jen pro testy (jinak preset-extras.json vedle pluginu)
  const extrasAdopted = new Map(); // sessionID → přidané presety z rozepsaného chatu (pending)
  const extrasSeen = new Map(); // sessionID → naposledy zalogovaná kombinace
  // Kontrola proti zadání (review.mjs): jednou na zadání, ne u podagenta (jeho výsledek posoudí nadřízená relace)
  const okTests = new Map(); // „relace|příkaz“ → kolik testů v tomhle chatu už prošlo
  const REVIEW = opts.review !== false && process.env.CZEK_FINISH_REVIEW !== '0';
  const skipReview = (id) => { const a = askOf.get(id); if (a && !a.reviewed) a.reviewed = { writes: a.writes?.size || 0, calls: a.calls?.size || 0 }; };
  // co domluvy chtějí u každé změny a ještě se nestalo; test jen když se změnil program, ne u barvy tlačítka
  const missedRules = (id, dir, rules) => { const w = webTurn.get(id); if (!dir) return []; const l = untouched(dir, { text: codeRules(dir, rules?.text) }, w?.at ?? 0); return [...(w?.before?.keys() || [])].some((p) => !/\.(?:css|s[ac]ss|less|html?|svg|md|txt|json|ya?ml|toml|sql|csv)$/i.test(p)) ? l : l.filter((x) => x !== 'any test'); };
  const finishReview = async (id, la, ask, see) => {
    if (!la?.providerID || !la.modelID) return false;
    const request = webTurn.get(id)?.text || userSaid.get(id) || '';
    let info = null; try { const s = await ctx?.client?.session?.get({ path: { id } }); info = s?.data ?? s; } catch {}
    if (!request || info?.parentID || askOf.get(id) !== ask || (ask.reviewed && !reviewDue(ask))) return false; // mezitím přišla nová zpráva
    const dir = info?.directory || ctx?.directory, files = specFiles(request, dir), gaps = contractGaps(request, dir, files), rules = dir ? projectRules(dir) : null, missed = missedRules(id, dir, rules);
    if (!ask.missing?.length && ask.test?.state === 'ok' && !see && !files.length && !gaps.length && !missed.length && onlyTests(request)) { glog('review-skip', `relace ${id}: zadání chtělo jen opravit testy a ty po poslední úpravě prošly → bez kontroly`, { session: id }); return false; }
    if (ask.missing?.length) ask.named = true; else if (ask.reviewed) ask.again = true;
    ask.reviewed = { writes: ask.writes?.size || 0, calls: ask.calls?.size || 0 };
    const changes = dir && process.env.CZEK_DIFF_FACTS !== '0' ? turnChanges(webTurn.get(id)?.before, dir, readText) : [], renamed = lostTexts(changes, request), rewrote = rewritten(changes, rules?.text), retest = retested(changes, request), siblings = uncalled(changes); let bypasses = []; try { if (changes.length && !siblings.length) bypasses = bypassed(changes, dir); } catch (e) { glog('error', `bypass: ${e?.message || e}`, {}); }
    if (renamed.length || rewrote.length || retest.length || siblings.length || bypasses.length) glog('review-facts', `relace ${id}: ${[...renamed.map((x) => `„${x.from}“ → „${x.to}“`), ...rewrote.map((x) => `${x}: přepsaný řádek`), ...retest.map((x) => `přepsané očekávání: ${x.to.slice(0, 120)}`), ...siblings.map((x) => `${x.fn} nevolá ${x.missing.join(', ')}`), ...bypasses.map((x) => `${x.fn} obchází ${x.others.join(', ')}`)].join(', ')}`, { session: id, renamed, rewrote, siblings, bypasses });
    const text = reviewText({ retest, pred: sameWanted(request) ? oldCopy(dir, webTurn.get(id)?.before) : '', renamed, rewrote, siblings, bypasses, request, files, texts: dir ? specTexts(files, dir) : {}, see, test: ask.test, unproven: ask.unproven, missing: ask.missing, unrun: ask.unrun, example: ask.example, fits: ask.fits?.edits === (editCount.get(id) || 0) ? ask.fits.what : '', gaps, rules, missed, passed: ask.test?.state === 'fail' ? okTests.get(id + '|' + ask.test.what) : 0 });
    if (gaps.length) glog('contract', `relace ${id}: v kódu chybí domluvené názvy ${gaps.flatMap((g) => g.names).join(', ')}`, { session: id, gaps });
    glog('review', `relace ${id}: práce hotová (${ask.reviewed.writes} zápisů, ${ask.reviewed.calls} volání${ask.missing?.length ? ', chybí ' + ask.missing.map((m) => m.name).join(', ') : ask.test?.state === 'fail' ? ', poslední testy neprošly' : ask.unproven ? ', testy po poslední změně nespuštěné' : ask.unrun?.length ? ', nespuštěno: ' + ask.unrun.join(', ') : ''}) → posílám kontrolu proti zadání`, { session: id, ...ask.reviewed, files });
    remember(id, text);
    setTimeout(() => { sendPrompt({ path: { id }, body: { parts: [{ type: 'text', text }], model: { providerID: la.providerID, modelID: la.modelID }, ...(la.agent ? { agent: la.agent } : {}) } }).catch((e) => glog('continue-error', `kontrola relace ${id} selhala: ${e?.message || e}`, { session: id })); }, 300);
    return true;
  };
  // malá úprava kontrolu nedostane, ale když domluvy projektu chtějí ke každé změně test nebo řádek do CHANGELOG a nic takového nevzniklo, ano
  const ruleDue = (id, ask) => { const w = webTurn.get(id); if (!w || !ctx?.directory || !ask?.action || !ask.code || ask.plan || ask.reviewed) return false; if (sameWanted(w.text)) return true; try { return missedRules(id, ctx.directory, projectRules(ctx.directory)).length > 0; } catch { return false; } };
  // Domluvené názvy z dokumentu, které v kódu pořád nejsou (contract.mjs): jednou za zadání, i po kontrole proti zadání
  const finishContract = async (id, la, ask) => {
    if (!REVIEW || !ask?.action || !ask.wrote || ask.contractSent || !la?.providerID || !la.modelID) return false;
    const request = webTurn.get(id)?.text || userSaid.get(id) || '';
    let info = null; try { const s = await ctx?.client?.session?.get({ path: { id } }); info = s?.data ?? s; } catch {}
    const dir = info?.directory || ctx?.directory, gaps = request && !info?.parentID ? contractGaps(request, dir, specFiles(request, dir)) : [];
    if (!gaps.length || askOf.get(id) !== ask) return false;
    ask.contractSent = true; skipReview(id);
    const text = contractText(gaps, request);
    glog('contract', `relace ${id}: v kódu chybí domluvené názvy ${gaps.flatMap((g) => g.names).join(', ')} → výzva`, { session: id, gaps });
    remember(id, text);
    await sendPrompt({ path: { id }, body: { parts: [{ type: 'text', text }], model: { providerID: la.providerID, modelID: la.modelID }, ...(la.agent ? { agent: la.agent } : {}) } });
    return true;
  };
  const autoContinue = (id, la, why = 'length') => {
    if (!la.providerID || !la.modelID) return;
    const now = Date.now();
    const recent = (continued.get(id) || []).filter((t) => now - t < 600000);
    const model = { providerID: la.providerID, modelID: la.modelID };
    if (recent.length >= 2) { glog('continue-skip', `automatické pokračování relace ${id} přeskočeno: už 2× za 10 min`, { session: id, ...model, count: recent.length, why }); return; }
    if (why === 'broken') {
      const hour = (brokenSent.get(id) || []).filter((t) => now - t < 3600000);
      if (hour.length >= 3) { glog('continue-skip', `pokračování relace ${id} s chybami překladu přeskočeno: už 3× za hodinu`, { session: id, ...model, count: hour.length }); return; }
      brokenSent.set(id, [...hour, now]);
    }
    if (why === 'toolval') {
      const all = toolvalSent.get(id) || [];
      // IT 16: OpenCode u stavu chyby předložil message.updated vícekrát a poslalo víc idle událostí
      // (baseline IT 15/16: 2× do 5–6 ms → 2× TOOLVAL_TEXT a 3. request providera). Deduplikace:
      // pokračování do 2 s od posledního na stejnou relaci přeskočí.
      if (all.length && now - all[all.length - 1] < 2000) { glog('continue-skip', `duplicitní idlová událost relace ${id} do 2 s od pokračování po chybě validace nástrojů → přeskočeno`, { session: id, ...model, why }); return; }
      const hour = all.filter((t) => now - t < 3600000);
      if (hour.length >= 2) { glog('continue-skip', `pokračování relace ${id} po chybě validace nástrojů přeskočeno: už 2× za hodinu`, { session: id, ...model, count: hour.length, why }); return; }
      toolvalSent.set(id, [...hour, now]);
    }
    continued.set(id, [...recent, now]);
    const errs = broken.count(id);
    glog('continue', why === 'rescue' ? `relace ${id}: stránka z chatu uložena → posílám pokračování` : why === 'promised' ? `relace ${id}: model odpověděl, jako by úkol udělal, ale nezavolal žádný nástroj → posílám výzvu udělat ho opravdu (${recent.length + 1}. za 10 min)`
      : why === 'announced' ? `relace ${id}: model oznámil další krok, ale skončil bez nástroje → posílám výzvu pokračovat (${recent.length + 1}. za 10 min)`
      : why === 'start' ? `relace ${id}: model dostal úkol, nic neudělal a ptá se, jestli smí začít → posílám, že ano (${recent.length + 1}. za 10 min)`
      : why === 'lazy' ? `relace ${id}: model kus práce přehodil na uživatele („${la.lazyPhrase}“) → posílám výzvu to dodělat (${recent.length + 1}. za 10 min)`
      : why === 'desktop' ? `relace ${id}: model změnil okno desktopové appky a nepodíval se na něj → posílám výzvu vyzkoušet ho (${recent.length + 1}. za 10 min)`
      : why === 'tooltext' ? `odpověď relace ${id} obsahovala volání nástroje jako text → posílám výzvu zavolat ho správně (${recent.length + 1}. za 10 min)`
      : why === 'zen' ? `free model Zen v relaci ${id} skončil (${la.zenWhy}) → pokračuji na ${model.providerID}/${model.modelID} (${recent.length + 1}. za 10 min)`
      : why === 'stalled' ? `model v relaci ${id} zmlkl uprostřed odpovědi (závod modelů krok ukončil) → posílám pokračování (${recent.length + 1}. za 10 min)`
      : why === 'toolval' ? `relace ${id}: předchozí volání nástroje odmítl provider (validace schématu / nástroj není k dispozici) → posílám výzvu zopakovat ho správně (${recent.length + 1}. za 10 min)`
      : why === 'compaction' ? `relace ${id} po kompresi (falešné přetečení, syntetická zpráva vypnuta) zůstala stát → posílám pokračování se shrnutím (${recent.length + 1}. za 10 min)`
      : why === 'broken' ? `relace ${id} skončila, ale neověřené opravy kompilátoru (${errs} hlášených chyb) → posílám pokračování (${recent.length + 1}. za 10 min)`
        : `odpověď relace ${id} skončila limitem výstupu → posílám pokračování (${recent.length + 1}. za 10 min)`, { session: id, ...model, agent: la.agent, count: recent.length + 1, why, ...(why === 'broken' ? { errors: errs } : {}) });
    const text = why === 'rescue' ? rescueText(la.savedAs) : why === 'zen' ? ZEN_TEXT(la.zenWhy, model.modelID) : why === 'promised' ? PROMISED_TEXT : why === 'announced' ? ANNOUNCED_TEXT : why === 'start' ? START_TEXT : why === 'lazy' ? LAZY_TEXT(la.lazyPhrase) : why === 'tooltext' ? TOOLTEXT_TEXT : why === 'broken' ? BROKEN_TEXT(errs) : why === 'stalled' ? STALLED_TEXT : why === 'toolval' ? TOOLVAL_TEXT : why === 'compaction' ? COMPACTION_TEXT : why === 'desktop' ? la.deskText : CONTINUE_TEXT;
    // zprávu, kterou guard sám odesílá, si zapamatuj: chat.message na ni nesmí přepsat askOf (IT 17)
    remember(id, text);
    // až po doběhnutí obsluhy události; promptAsync jen odešle zprávu a hned vrátí (neblokuje hook)
    setTimeout(() => { sendPrompt({ path: { id }, body: { parts: [{ type: 'text', text }], model, ...(la.agent ? { agent: la.agent } : {}) } }).catch((e) => glog('continue-error', `pokračování relace ${id} selhalo: ${e?.message || e}`, { session: id })); }, 300);
  };
  // Model blok ignoruje a volá totéž dál (8. 12.: 130× za sebou jeden grep; 38 takových smyček, 675 kroků,
  // 57 minut). Chybová hláška ho nezastaví → guard relaci zastaví a jednou pošle výzvu jít jinudy; když to
  // udělá znovu, zůstane zastavená. U podagenta (task) jen zastaví – výsledek dostane nadřízená relace.
  const LOOP_PREFIX = 'czek-ai stopped a loop';
  const LOOP_TEXT = (tool, what) => `${LOOP_PREFIX}: you kept calling ${tool} (${what}) after it was blocked, so nothing new happened. Do not call it again. Use the results you already have in this conversation and take a different next step. If the task is done, say so in a few sentences. If something blocks you, tell the user exactly what.`;
  const loopNudge = new Map(); // sessionID → výzva, která se pošle, až se relace zastaví
  const localSeen = new Set(), titled = new Set(); // local.mjs
  const finish = opts.finish !== false && process.env.CZEK_FINISH !== '0' ? new Finish() : null, toolNames = new Set(['bash', 'read', 'edit', 'write', 'glob', 'grep', 'invalid']); // finish.mjs; jména nástrojů z tool.definition
  // Hotovo, jen model neumí skončit: zastavit a jednou si říct o závěrečnou zprávu. U podagenta stačí jeho poslední výstup.
  const askFinal = (id, text) => {
    glog('finish', `relace ${id}: hotovo, ale model dál jen hlásí konec → výzva k závěrečné zprávě bez nástrojů`, { session: id });
    setTimeout(async () => {
      let child = false; try { const s = await ctx?.client?.session?.get({ path: { id } }); child = !!(s?.data ?? s)?.parentID; } catch {}
      if (!child) loopNudge.set(id, text);
      try { await ctx?.client?.session?.abort({ path: { id } }); } catch (e) { glog('retry-abort-error', `zastavení relace ${id} selhalo: ${e?.message || e}`, { session: id }); }
    }, 0);
  };
  const breakLoop = (id, verdict, tool, args) => {
    const what = String(args?.command || args?.filePath || args?.pattern || JSON.stringify(args || {})).replace(/\s+/g, ' ').slice(0, 120);
    glog('loop-stop', `relace ${id}: ${tool} se opakuje i po zablokování → ${verdict === 'nudge' ? 'zastavuji a pošlu výzvu jít jinudy' : 'zastavuji (výzva už jednou nepomohla)'}`, { session: id, tool, what, verdict });
    setTimeout(async () => {
      if (verdict === 'nudge') {
        let child = false;
        try { const s = await ctx?.client?.session?.get({ path: { id } }); child = !!(s?.data ?? s)?.parentID; } catch {}
        if (!child) loopNudge.set(id, LOOP_TEXT(tool, what));
      }
      try { await ctx?.client?.session?.abort({ path: { id } }); } catch (e) { glog('retry-abort-error', `zastavení relace ${id} selhalo: ${e?.message || e}`, { session: id }); }
    }, 0);
  };
  const sendLoopNudge = (id) => {
    const text = loopNudge.get(id);
    loopNudge.delete(id);
    const la = lastModel.get(id) || lastAsst.get(id);
    if (!la?.providerID || !la.modelID) return;
    remember(id, text);
    setTimeout(() => { sendPrompt({ path: { id }, body: { parts: [{ type: 'text', text }], model: { providerID: la.providerID, modelID: la.modelID }, ...(la.agent ? { agent: la.agent } : {}) } }).catch((e) => glog('continue-error', `výzva po smyčce v relaci ${id} selhala: ${e?.message || e}`, { session: id })); }, 300);
  };
  glog('start', `plugin načten pro ${ctx?.directory || '?'}`, { options: opts });
  // Uvažování modelu přes OmniRoute. Samotné OpenCode posílá u GLM přímo na Z.ai `thinking: {type: "enabled",
  // clear_thinking: false}` (+ teplota 1), u dalších rodin podobné volby, ale jen podle ID poskytovatele/modelu.
  // Přes OmniRoute je model `auto/coding` / combo, takže OpenCode nepošle nic a OmniRoute uvažování nezapne
  // (Z.ai jde formátem Claude: thinking jen z `thinking` / `reasoning_effort` v požadavku, jinak bez něj a
  // s vyhozeným reasoning_content z historie; openai-to-claude.ts v omniroute 3.8.53). `reasoning_effort` je
  // univerzální volba, kterou OmniRoute převádí pro každého poskytovatele zvlášť a u nepodporujících modelů maže.
  // Volba pluginu reasoningEffort: 'medium' (výchozí), 'low' / 'high', 'off' = neposílat.
  const effort = opts.reasoningEffort ?? 'medium';
  // glob/grep přes rg bez node_modules (search.mjs); search:false vypne
  // místní chat: snímek obrazovky ani stránky nesmí k modelu na internetu
  const localChat = (sid) => isLocal(lastModel.get(sid)), visionUrl = (sid) => (localChat(sid) ? '' : opts.visionUrl || process.env.CZEK_VISION_URL);
  const tools = opts.search === false ? {} : await searchTools(ctx).catch(() => ({}));
  // read_many: víc čtení a hledání jedním voláním (readmany.mjs); readMany:false nebo CZEK_READ_MANY=0 vypne
  const sameOut = opts.sameOutput !== false && process.env.CZEK_SAME_OUTPUT !== '0' ? new SameOutput() : null; // same-output.mjs
  const blind = opts.blindWrite !== false && process.env.CZEK_BLIND_WRITE !== '0' ? new BlindWrites() : null; // blind-write.mjs
  const encodings = new Encodings(); // soubory v cp1250 a jiných starých kódováních (encoding.mjs)
  const readStreak = new Map(); // relace → kolik posledních kroků bylo jediné čtení (záporně: jediná úprava)
  const runStreak = new Map(); // relace → kolik posledních kroků byl jediný spuštěný příkaz
  const stepCalls = new Map(); // relace → kolik nástrojů už zavolala tahle zpráva
  const many = opts.readMany !== false && process.env.CZEK_READ_MANY !== '0';
  const keepTests = new KeepTests(); // „testy neměň“
  const fileLists = new Map(); // sessionID → soubory projektu na začátku chatu (filelist.mjs)
  const results = new Results(); // co agent vytvořil a zadání jmenuje, to po sobě neuklidí
  const example = new Example(), syntax = new Syntax(), codeFacts = new CodeFacts(), odd = process.env.CZEK_LOOKALIKE === '0' ? null : new Lookalike(); // znaky, které model ve výpisu nerozezná
  const codeFrames = new Frames(), lastEdited = new Map(), editCount = new Map(); // řádky, na které ukazuje chyba; počet úprav v chatu
  const order = new StepOrder(); // příkaz počká na úpravy ze stejného kroku
  // seznam souborů bere přímo read (readlist.mjs); zvláštní read_many je pak navíc
  const readList = many && opts.readList !== false && process.env.CZEK_READ_LIST !== '0', plans = opts.plan !== false && process.env.CZEK_PLAN !== '0' ? new Plans() : null;
  if (many && !readList) { const plug = await loadPluginApi().catch(() => null); if (plug?.tool?.schema) tools.read_many = readManyTool(plug, ctx, { grep: tools.grep || null }); }
  if (opts.css !== false && ctx.directory) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) {
      tools.css_inspect = cssTool(plug, ctx);
      tools.css_find = cssFindTool(plug, ctx);
      tools.css_conditions = cssConditionsTool(plug, ctx);
    }
  }
  // Tichá degradace: když se glob/grep nenasadí (chybí rg nebo plugin), OpenCode použije vestavěné bez
  // časového stropu a bez vyloučení node_modules/target → hledání může viset stovky sekund (sebe-audit 23. 11.:
  // rg byl v ~/.cache, hledalo se jen v ~/.local/share → 160–225 s). Ať je to příště hned v logu, ne tiše.
  if (opts.search !== false && !Object.keys(tools).length) {
    glog('search-fallback', findRg()
      ? 'guard glob/grep se nenasadil: plugin @opencode-ai/plugin nenačten → OpenCode použije vestavěné hledání (bez stropu, bez vyloučení node_modules/target)'
      : 'guard glob/grep se nenasadil: ripgrep nenalezen (PATH ani opencode/bin v ~/.local/share či ~/.cache) → OpenCode použije vestavěné hledání (bez stropu, bez vyloučení node_modules/target)',
    { rg: findRg() || null });
  } else if (opts.search !== false && pluginApiWasShim()) {
    // balíček @opencode-ai/plugin/zod není na disku → schéma nástrojů staví shim (viz search.mjs); žádné čekání
    glog('search-shim', 'guard glob/grep nasazené přes schema shim (@opencode-ai/plugin/zod není na disku) → OpenCode vloží prosté JSON Schema; pole optional budou v required (advisory), po restartu s balíčkem se použije pravé zod');
  }
  // look: snímek okna appky + popis od modelu s viděním (look.mjs); look:false vypne
  if (opts.look !== false && process.platform === 'win32') {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) tools.look = lookTool(plug, ctx, { visionUrl, lastApp: (id) => lastApp.get(id) || null, canDrive: () => !!tools.browser });
  }
  // design: plátno czek-ai (design.mjs); design:false vypne. Jen když běží v czek-ai (CZEK_DESIGN_URL) nebo v testu.
  if (opts.design !== false && (process.env.CZEK_DESIGN_URL || opts.designUrl)) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) tools.design = designTool(plug, ctx, { visionUrl, designUrl: () => opts.designUrl || process.env.CZEK_DESIGN_URL });
  }
  // photos: skutečné fotky (CC0) do projektu + paleta z nich, photos.mjs; photos:false vypne
  if (opts.photos !== false) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) { tools.photos = photosTool(plug, ctx); tools.game_start = gameTool(plug, ctx); tools.site_start = siteTool(plug, ctx, { baseCss, guide, pickPair, fontCss, pickCharacter }); }
  }
  // brainstorm: těžká úvaha silnému modelu (api přes OmniRoute / webový chat se schránkou), brainstorm.mjs; brainstorm:false vypne.
  // Jen když běží v czek-ai (CZEK_BRAINSTORM_URL) nebo v testu (opts.brainstormUrl).
  if (opts.brainstorm !== false && (process.env.CZEK_BRAINSTORM_URL || opts.brainstormUrl)) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) tools.brainstorm = brainstormTool(plug, ctx, { brainstormUrl: () => opts.brainstormUrl || process.env.CZEK_BRAINSTORM_URL });
  }
  // clone_site: věrná kopie živého webu jako vzor pro design (Chrome/Edge skrytě → offline/index.html, snímky, design.json), clonesite.mjs;
  // cloneSite:false vypne. Vždy dostupný (potřebuje jen Chrome/Edge v počítači).
  if (opts.cloneSite !== false) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) tools.clone_site = cloneSiteTool(plug, ctx);
  }
  // browser + browser_js: prohlížeč czek-ai pro agenta (browser.mjs → src/browserMain.js); browser:false vypne.
  // Jen když běží v czek-ai (CZEK_BROWSER_URL) nebo v testu (opts.browserUrl). Brzda smyček: browserBudget.
  let browserBudget = null;
  if (opts.browser !== false && (process.env.CZEK_BROWSER_URL || opts.browserUrl)) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) {
      const bt = browserTools(plug, ctx, { visionUrl, browserUrl: () => opts.browserUrl || process.env.CZEK_BROWSER_URL });
      Object.assign(tools, bt.tools);
      browserBudget = bt.budget; releaseBrowserApp = bt.releaseApp; browserAppOpen = bt.appOpen;
    }
  }
  // web_ai: prompt odešle zdarma chatu na webu (Web AI, src/webai/control.js → race proxy /czek/webai); webai:false vypne.
  // Jen když běží v czek-ai (CZEK_WEBAIL_URL) nebo v testu (opts.webaiUrl). Výchozí stav VYPNUTO – czek-ai env
  // nastaví jen když uživatel službu zapne. Brzda smyček: webaiBudget (stejný prompt 2× → blok).
  let webaiBudget = null;
  if (opts.webai !== false && (process.env.CZEK_WEBAIL_URL || opts.webaiUrl)) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) {
      const wt = webaiTool(plug, ctx, { webaiUrl: () => opts.webaiUrl || process.env.CZEK_WEBAIL_URL });
      tools.web_ai = wt.tool;
      webaiBudget = wt.budget;
    }
  }
  // web_search: hledání pro každý model kromě místního (web.mjs)
  let webSearch = null; const webUrl = () => opts.webUrl || process.env.CZEK_WEB_URL;
  if (webOn() && webUrl()) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) { webSearch = webSearchTool(plug, { url: webUrl, log: glog }); tools.web_search = webSearch.tool; }
  }
  // research: otázku vyřídí Ajax v počítači (research.mjs), jen když tam je
  let researchBudget = null;
  if (opts.research !== false && (process.env.CZEK_RESEARCH_URL || opts.researchUrl)) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) { const rt = researchTool(plug, ctx, { log: glog, url: () => opts.researchUrl || process.env.CZEK_RESEARCH_URL, ...(opts.researchKey ? { key: () => opts.researchKey } : {}) }); tools.research = rt.tool; researchBudget = rt.budget; }
  }
  // Code Mode: MCP servery z codemode.json (czek-ai je tam přesune z konfigurace OpenCode) jako mcp_search + mcp_execute
  // místo desítek samostatných nástrojů; codemode:false vypne, opts.codemodeFile = jiný soubor (testy)
  if (opts.codemode !== false) {
    const plug = await loadPluginApi().catch(() => null);
    const cm = plug?.tool?.schema ? codeModeTools(plug, opts.codemodeFile ? { file: opts.codemodeFile } : {}) : null;
    if (cm) {
      Object.assign(tools, cm.tools);
      glog('codemode', `Code Mode: MCP servery ${cm.hub.names.join(', ')} jako mcp_search + mcp_execute`, { servers: cm.hub.names });
      process.once('exit', () => cm.hub.close());
    }
  }
  // programy s předplatným (Claude Code, Codex, Antigravity; src/agents): jejich kroky v chatu a svolení
  let agentSaid = () => '';
  if (process.env.CZEK_AGENTS_URL && process.env.CZEK_AGENTS) {
    const plug = await loadPluginApi().catch(() => null);
    if (plug?.tool?.schema) Object.assign(tools, agentTools(plug, { url: process.env.CZEK_AGENTS_URL, key: process.env.CZEK_AGENTS_KEY, names: process.env.CZEK_AGENTS.split(','), saidOf: (id) => agentSaid(id), log: glog }));
  }
  const hooks = {
    ...(Object.keys(tools).length ? { tool: tools } : {}),
    // každá otevřená složka má vlastní instanci: velká nebo plná cizích repozitářů → bez snímků (big-dir.cjs)
    config: async (cfg) => { allowOwnDirs(cfg); try { if (noSnapshot(cfg, ctx?.directory)) glog('snapshot', `snímky vypnuté, zdržovaly by: ${ctx.directory}`, { dir: ctx.directory }); } catch (e) { glog('snapshot-error', String(e?.message || e), {}); } if (webSearch) allowExplore(cfg); snaps?.config(cfg); },
    'experimental.text.complete': async (input) => { await snaps?.text(input.sessionID, input.messageID); },
    'chat.headers': async (input, output) => {
      if (['czek-puter', 'czek-free-llm-router'].includes(input.model?.providerID) &&
          lastModel.get(input.sessionID)?.providerID !== input.model.providerID) {
        throw new Error('Select this connection directly in the chat model picker.');
      }
      if (localChat(input.sessionID) && !isLocal(input.model)) {
        throw new Error('This chat runs on a model on this computer; nothing from it goes to another model.');
      }
      if (isLocal(input.model) && input.sessionID) output.headers['x-czek-session'] = input.sessionID; // brána ví, u kterého chatu ukázat průběh
      if (['zdarma', 'opencode-omniroute'].includes(input.model?.providerID) &&
          input.sessionID && !['title', 'summary', 'compaction'].includes(input.agent)) {
        output.headers['x-czek-session'] = input.sessionID;
      }
    },
    'chat.params': async (input, output) => {
      if (gate.keep(input?.sessionID, input?.message)) glog('toolgate-keep', `relace ${input.sessionID}: zpráva bez seznamu nástrojů (zkrácená historie) → doplněn`, { session: input.sessionID });
      if (isLocal(input?.model) && input.message) input.message.tools = localTools(input.message.tools, isLean(input.model?.limit?.context), gate.groups(input.sessionID));
      const auto = autoLevel.get(input?.sessionID), can = input?.model?.variants;
      if (auto && can && output?.options && auto.model === input.model.id && !input.message?.model?.variant && !['title', 'summary', 'compaction'].includes(input.agent)) {
        if (auto.level === undefined) { auto.level = autoEffort({ text: auto.text, name: `${input.model.name || ''} ${input.model.id}`, levels: Object.keys(can).filter((k) => !can[k]?.disabled), plan: auto.plan, before: auto.before }); glog('auto-effort', `relace ${input.sessionID}: ${input.model.id} → ${auto.level || 'bez změny'}`, { session: input.sessionID, model: input.model.id, level: auto.level }); }
        if (auto.level) Object.assign(output.options, can[auto.level]);
      }
      if (!effort || effort === 'off' || !output?.options) return;
      if (input?.model?.providerID !== 'opencode-omniroute' || input?.agent === 'title') return;
      if (output.options.reasoningEffort == null) output.options.reasoningEffort = effort;
    },
    // nová zpráva uživatele → počty „za úkol“ od nuly
    'chat.message': async (input, output) => {
      snaps?.message(input?.sessionID, output?.message?.id);
      const said = (output?.parts || []).filter(p => p?.type === 'text' && !p.synthetic).map(p => p.text || '').join(' ').trim();
      const fromGuard = !!said && (guardSent.get(input?.sessionID) || []).some(g => Date.now() - g.at < 600000 && (said === g.text || said.startsWith(g.text.slice(0, 80))));
      const ownText = fromGuard || isInternalPrompt(said);
      if (said && !ownText && output?.message?.model) { saidModel.set(input.sessionID, output.message.model); if (saidModel.size > 300) saidModel.delete(saidModel.keys().next().value); }
      if (said && !ownText) { codeFrames.fresh(input.sessionID); keepTests.said(input.sessionID, said); userSaid.set(input.sessionID, said); if (userSaid.size > 300) userSaid.delete(userSaid.keys().next().value); }
      const continuing = isContinuation(said);
      const fresh = !!said && !ownText && !continuing;
      const request = fresh ? taskKind(said) : null;
      // jen nástroje, které chat potřebuje (definice jdou s každým krokem, toolgate.mjs)
      if (output?.message && input?.sessionID) {
        const now = gate.apply(input.sessionID, output.message, ownText ? '' : said, { fresh, kind: request?.id || null, presetId: presets[input.agent]?.id || request?.preset || null, dir: ctx?.directory || null });
        if (now) glog('toolgate', `relace ${input.sessionID}: skupiny nástrojů ${now.join(', ') || 'základ'}`, { session: input.sessionID, groups: now });
      }
      // stav překladu jen z editů v tomto kole (dotaz uživatele bez editů → žádné pokračování „oprav build“)
      if (input?.sessionID) {
        const texts = (output?.parts || []).map((p) => (p?.type === 'text' ? String(p.text || '') : '')), final = texts.some((t) => t.startsWith(FINISH_PREFIX)), own = final || texts.some((t) => t.startsWith(LOOP_PREFIX));
        if (final && output?.message) output.message.tools = { ...output.message.tools, ...Object.fromEntries([...toolNames].map((n) => [n, false])) }; // jen u téhle zprávy
        finish?.turn(input.sessionID, own || ownText);
        if (!own) loopNudge.delete(input.sessionID); // uživatel napsal sám → naši výzvu už neposílat
        guardOf(input.sessionID, opts, ctx.directory).userTurn(own); lastAsst.delete(input.sessionID); toolvalSeen.delete(input.sessionID); broken.clear(input.sessionID); browserBudget?.userTurn(input.sessionID); webSearch?.userTurn(input.sessionID); researchBudget?.userTurn(input.sessionID); webaiBudget?.userTurn(input.sessionID);
      }
      if (input?.sessionID && input.model?.providerID && input.model?.modelID) { lastModel.set(input.sessionID, { providerID: input.model.providerID, modelID: input.model.modelID, agent: input.agent }); if (lastModel.size > 200) lastModel.delete(lastModel.keys().next().value); }
      if (fresh && isLocal(input.model) && !titled.has(input.sessionID)) { // titulek by psal model na internetu → vezme se ze zprávy
        titled.add(input.sessionID); const sid = input.sessionID, title = localTitle(said);
        if (title) ctx.client?.session?.get?.({ path: { id: sid } }).then((r) => { const now = r?.data?.title ?? r?.title; if (/^(?:New session|Child session) - \d{4}-/.test(now || '')) return ctx.client.session.update({ path: { id: sid }, body: { title } }); }).catch((e) => glog('local-title', String(e?.message || e), { session: sid }));
      }
      if (input?.sessionID && resumeTimers.has(input.sessionID)) {
        if (!said.startsWith('The previous attempt failed because the model provider')) { clearTimeout(resumeTimers.get(input.sessionID)); resumeTimers.delete(input.sessionID); resumeCount.delete(input.sessionID); glog('retry-resume-cancel', `relace ${input.sessionID}: uživatel napsal → automatické pokračování zrušeno`, { session: input.sessionID }); }
      }
      // zadání uživatele: je to úkol? (výzvy guardu samotného se nepočítají – kolo pokračuje)
      if (input?.sessionID) {
        if (fresh) {
          canvasDue.delete(input.sessionID);
          // An API or game for the web does not need a website mockup.
          const website = request?.id === 'web' || (!request && /\bframer\b/i.test(said));
          const creation = /\b(?:build|create|redesign|design|generate|make|develop|from scratch|ud[eě]lej|postav|vytvo[řr]|navrhni|od nuly|p[řr]ed[ěe]lej|vygeneruj)(?![\p{L}\p{N}_])/iu.test(said);
          const wantsCanvas = /figcraft|pl[aá]tn|canvas|mockup|wireframe/i.test(said);
          const skipsCanvas = /bez (?:pl[aá]tna|figcraftu?|n[aá]vrhu)|nepou[zž][ií]vej (?:figcraft|pl[aá]tno)|(?:no|skip|without|avoid|don.t use|do not use) (?:the )?(?:canvas|figcraft|design)|code only|jen k[oó]d/i.test(said);
          const defaultAgent = !input.agent || input.agent === 'build';
          const webPreset = presets[input.agent]?.id === 'web-design';
          if (tools.design && !skipsCanvas && !isQuestion(said) && (defaultAgent || webPreset || presets[input.agent]?.id === 'ui-design')
            && ((website && creation) || (wantsCanvas && (creation || webPreset)))) {
            canvasDue.set(input.sessionID, { reminded: false });
            if (canvasDue.size > 200) canvasDue.delete(canvasDue.keys().next().value);
          }
        }
        const selected = output?.message?.model;
        if (said && !ownText && selected) {
          if (selected.providerID !== 'opencode' || nativeRoute.get(input.sessionID)?.modelID !== selected.modelID) nativeRoute.delete(input.sessionID);
          const native = await nativeTiers.select(selected, output.parts || []);
          if (native) {
            output.message.model = native;
            nativeRoute.set(input.sessionID, { modelID: native.modelID, fallback: selected });
            if (nativeRoute.size > 200) nativeRoute.delete(nativeRoute.keys().next().value);
            lastModel.set(input.sessionID, { ...native, agent: input.agent });
            glog('zen-tier', `relace ${input.sessionID}: ${selected.modelID} → ${native.modelID}`, { session: input.sessionID, tier: selected.modelID, model: native.modelID });
          }
        }
        // effort „Auto“: model si uživatel vybral sám a úroveň nechal na nás; tiery a programy s předplatným si ho řídí jinde
        if (said && !ownText && opts.autoEffort !== false) {
          const m = output?.message?.model, own = m && !m.variant && !nativeRoute.has(input.sessionID) && !/^(?:opencode-omniroute|zdarma|czek-local|agent-.*)$/.test(m.providerID);
          if (own) { autoLevel.set(input.sessionID, { text: said, model: m.modelID, plan: input.agent === 'plan', before: autoLevel.get(input.sessionID)?.level }); if (autoLevel.size > 200) autoLevel.delete(autoLevel.keys().next().value); } else autoLevel.delete(input.sessionID);
        }
        if (said && !ownText) {
          const action = continuing ? !!askOf.get(input.sessionID)?.action : isAction(said) || repeatedComplaint(said); // „stále to nejde“ je taky úkol
          const plan = continuing ? !!askOf.get(input.sessionID)?.plan : WANTS_PLAN.test(said);
          if (plans && !continuing) plans.start(input.sessionID, action && !plan && !/^agent-/.test(selected?.providerID || '') && effortRules.weigh(said) !== 'low');
          askOf.set(input.sessionID, { action, tool: false, wrote: false, plan, sent: false, risky: isRisky(said) });
        }
        if (docsOn()) for (const p of output?.parts || []) if (p?.type === 'text' && p.synthetic) { const t = await mentioned(p.text); if (t) p.text = t; }
        // uložená skrytá část zprávy: model ji má i v dalších krocích a po restartu, uživatel ji v chatu nevidí
        if (fresh && opts.complaints !== false && process.env.CZEK_COMPLAINTS !== '0' && output?.message?.id && output.parts?.length && repeatedComplaint(said)) {
          const note = await noteForComplaint(input.sessionID, output.message.id);
          const last = output.parts[output.parts.length - 1];
          if (note && typeof last?.id === 'string') {
            output.parts.push({ id: last.id.slice(0, -4) + 'zzzz', sessionID: input.sessionID, messageID: output.message.id, type: 'text', synthetic: true, text: `\n\n<system-reminder>\n${note}\n</system-reminder>` });
            glog('complaint', `relace ${input.sessionID}: uživatel píše, že oprava nezabrala → model má nejdřív najít proč`, { session: input.sessionID, said: said.slice(0, 200) });
          }
        }
        if (fresh && webSearch && !localChat(input.sessionID) && !isLocal(input.model) && !/^agent-/.test(input.model?.providerID || '') && typeof output?.parts?.at(-1)?.id === 'string' && asksFacts(said)) {
          output.parts.push({ id: output.parts.at(-1).id.slice(0, -4) + 'zzzy', sessionID: input.sessionID, messageID: output.message.id, type: 'text', synthetic: true, text: `\n\n<system-reminder>\n${FACTS_NOTE}\n</system-reminder>` });
          glog('web-facts', `relace ${input.sessionID}: otázka na údaj, který se mění → model má hledat`, { session: input.sessionID, said: said.slice(0, 200) });
        }
        if (said && !ownText && !said.startsWith(LOOP_PREFIX)) {
          const previous = continuing ? webTurn.get(input.sessionID) : null;
          if (!continuing) desk?.turn.start(input.sessionID);
          webTurn.set(input.sessionID, { at: previous?.at ?? Date.now() - 1500, text: previous?.text ?? said, rounds: 0, last: '', running: false, before: previous?.before ?? new Map() });
          if (webTurn.size > 200) webTurn.delete(webTurn.keys().next().value);
        }
        if (askOf.size > 200) askOf.delete(askOf.keys().next().value);
        // smyčka /ralph: příkaz ji spustí, /ralph-stop nebo jakákoli další zpráva uživatele ukončí
        const loop = said.includes(STOP_TAG) ? null : parseRalph(said);
        if (loop) {
          ralph.set(input.sessionID, loop);
          if (ralph.size > 50) ralph.delete(ralph.keys().next().value);
          askOf.set(input.sessionID, { action: true, tool: false, sent: false });
          glog('ralph-start', `relace ${input.sessionID}: smyčka spuštěna, nejvýš ${loop.max} kol`, { session: input.sessionID, max: loop.max });
        } else if (said && !ownText && !said.startsWith(LOOP_PREFIX) && ralph.delete(input.sessionID)) {
          glog('ralph-cancel', `relace ${input.sessionID}: uživatel napsal → smyčka ukončena`, { session: input.sessionID });
        }
      }
      // pravidla učitele: rozepsaný chat přepnutý před 1. zprávou → stav převezme tahle relace
      if (input?.sessionID) {
        const t = loadTeacher(teacherFile);
        if (t?.pending && sessionState(t, input.sessionID, teacherAdopted) === undefined && Date.now() - t.pending.at < PENDING_MS) {
          teacherAdopted.set(input.sessionID, t.pending.on);
          if (teacherAdopted.size > 200) teacherAdopted.delete(teacherAdopted.keys().next().value);
        }
      }
      // kombinace presetů: výběr v rozepsaném chatu → převezme první zpráva relace
      if (input?.sessionID) {
        const x = loadExtras(extrasFile);
        if (x?.pending && !Object.prototype.hasOwnProperty.call(x.sessions, input.sessionID) && !extrasAdopted.has(input.sessionID) && Date.now() - x.pending.at < PENDING_MS) {
          extrasAdopted.set(input.sessionID, x.pending.extras);
          if (extrasAdopted.size > 200) extrasAdopted.delete(extrasAdopted.keys().next().value);
        }
      }
      // preset relace = agent zprávy uživatele (přepnutí na jiného agenta, např. build, preset vypne)
      if (input?.sessionID && input?.agent) {
        const p = presets[input.agent];
        if (p) {
          autoPreset.delete(input.sessionID);
          if (presetOf.get(input.sessionID) !== input.agent) glog('preset', `relace ${input.sessionID}: preset ${p.name} (${p.skills.length} skills)`, { session: input.sessionID, preset: p.id });
          presetOf.set(input.sessionID, input.agent);
        } else if (input.agent === 'build') {
          // Keep the current workflow for follow-ups. A newly recognized request may change
          // domains, including a task with no playbook. Never override an explicit selection.
          const id = input.sessionID;
          const was = presetOf.get(id);
          if (was && was !== 'build' && !autoPreset.has(id)) autoPreset.set(id, 'off');
          const mode = autoPreset.get(id);
          const picked = extrasOf(loadExtras(extrasFile), id, extrasAdopted).length;
          const enabled = mode !== 'off' && !picked && opts.autoPreset !== false && process.env.CZEK_AUTO_PRESET !== '0';
          const auto = enabled && (request ? request.preset : mode);
          if (auto && presets[auto]) {
            if (was !== auto) glog('preset', `relace ${id}: postup ${presets[auto].name} zvolen automaticky podle zadání`, { session: id, preset: presets[auto].id, auto: true });
            presetOf.set(id, auto);
            autoPreset.set(id, auto);
          } else {
            if (mode !== 'off') autoPreset.delete(id);
            presetOf.set(id, 'build');
          }
          if (autoPreset.size > 200) autoPreset.delete(autoPreset.keys().next().value);
        }
        else presetOf.delete(input.sessionID);
        if (presetOf.size > 200) presetOf.delete(presetOf.keys().next().value);
      }
    },
    // staré dlouhé výstupy nástrojů v dotazu zkrátit (trim.mjs), ať OpenCode nemusí shrnovat celou historii
    // Claude 5.5+: neupravovat dřívější zprávy (validace preserved thinking -> HTTP 400 na Opus 5.6).
    'experimental.chat.messages.transform': async (input, output) => { try {
      const sid = messageSessionID(input, output?.messages);
      if (sid) snaps?.flush(sid);
      if (many && sid) { stepCalls.delete(sid); readStreak.set(sid, singleReads(output?.messages) || -singleReads(output?.messages, isEdit)); // úpravy se záporným znaménkem
        runStreak.set(sid, singleReads(output?.messages, isRun)); if (runStreak.size > 200) runStreak.delete(runStreak.keys().next().value);
        if (readStreak.size > 200) readStreak.delete(readStreak.keys().next().value); }
      const back = await putRequestBack(output?.messages).catch((e) => { glog('keep-request-error', `zadání po zkrácení se nepovedlo vrátit: ${e?.message || e}`, { session: sid }); return null; });
      if (back) glog('keep-request', `relace ${back.sessionID}: po zkrácení historie vrácena poslední zpráva uživatele (${back.chars} znaků, příloh ${back.files})`, { session: back.sessionID, chars: back.chars, files: back.files });
      if (docsOn()) for (const m of output?.messages || []) if (m?.info?.role === 'user' && !seesPdf(m.info.model?.providerID)) for (const [i, p] of (m.parts || []).entries()) { // přiložené PDF: model ho nevidí → text
        if (p?.type !== 'file' || p.mime !== 'application/pdf') continue; let text = docText.get(p.id); if (text === undefined) { text = await attached(p).catch(() => null); if (docText.size > 100) docText.delete(docText.keys().next().value); docText.set(p.id, text); if (text) glog('doc', `relace ${sid}: přiložené ${p.filename || 'PDF'} jde modelu jako text (${text.length} znaků)`, { session: sid, file: p.filename }); }
        if (text) m.parts[i] = { id: p.id, sessionID: p.sessionID, messageID: p.messageID, type: 'text', synthetic: true, text };
      }
      const msgModel = output?.messages?.findLast?.((m) => m?.info?.modelID)?.info?.modelID;
      // SameOutput a BlindWrites zprávy jen čtou → běží i tam, kde se dřívější zprávy upravovat nesmí (Claude 5.5+)
      if (sid) encodings.undo(sid); // úprava, která skončila chybou
      const watch = () => { if (sameOut && sid) sameOut.see(sid, output?.messages); if (blind && sid) blind.see(sid, output?.messages); };
      if (isClaude55Plus(msgModel || lastModel.get(sid)?.modelID)) return watch();
      const guardNotes = (sid && guardSent.get(sid)) || [];
      const isInternal = text => isInternalPrompt(text)
        || guardNotes.some(note => text === note.text);
      const cut = trimCut(output?.messages); // před poznámkami guardu, ať hranice závisí jen na skutečných výstupech
      acceptance(output?.messages, { isInternal });
      const hinted = editHints(output?.messages, { root: ctx?.directory });
      if (hinted) glog('edit-hint', `${sid ? `relace ${sid}` : 'edit-hint'}: přidán tip pro neúspěšný edit (${hinted}×)`, { session: sid || null, count: hinted });
      const r = trimToolOutputs(output?.messages, undefined, { isInternal, cut }), rs = trimReasoning(output?.messages, { cut });
      r.trimmed += rs.trimmed; r.saved += rs.saved;
      watch();
      if (r.trimmed && !trimLogged) { trimLogged = true; glog('trim', `starší výstupy nástrojů zkrácené: ${r.trimmed}, ušetřeno ${r.saved} znaků`, r); }
    } finally { restoreLost(output?.messages); if (readList) cleanReads(output?.messages); } }, // až po všem, co v historii hledá přečtené soubory
    // preset relace: povinné skills + plán postupu na konec systémového promptu (titulek relace ne)
    'experimental.chat.system.transform': async (input, output) => {
      if (!Array.isArray(output?.system) || isTitleRequest(output.system)) return;
      const c55 = isClaude55Plus(input?.model?.modelID || input?.model?.id || lastModel.get(input?.sessionID)?.modelID);
      if (c55) {
        let stripped = 0;
        for (let i = 0; i < output.system.length; i++) {
          const r = stripLegacyForClaude55(output.system[i]);
          if (r.removed.length) { output.system[i] = r.text; stripped += r.removed.length; }
        }
        if (stripped) glog('claude55', `Claude 5.5+ profil: odstraněno ${stripped} starých bloků/pravidel`, { session: input?.sessionID });
      }
      let baseSaved = 0;
      for (let i = 0; i < output.system.length; i++) {
        output.system[i] = dropSkillIntro(output.system[i]);
        output.system[i] = compactSkillList(output.system[i]);
        if (fs.existsSync(rulesOff)) output.system[i] = dropClaudeRules(output.system[i]);
        output.system[i] = dropUnused(output.system[i], gate.groups(input?.sessionID));
        if (!c55) {
          const lenBefore = output.system[i].length;
          output.system[i] = basePromptTrim(output.system[i]);
          if (output.system[i].length < lenBefore) baseSaved += lenBefore - output.system[i].length;
        }
      }
      if (isLocal(input?.model) || localChat(input?.sessionID)) {
        const lean = isLean(input?.model?.limit?.context), cut = localSystem(output.system, lean);
        if (cut && input?.sessionID && !localSeen.has(input.sessionID)) { localSeen.add(input.sessionID); glog('local-prompt', `relace ${input.sessionID}: místní model, pokyny kratší o ${cut} znaků${lean ? ' (stručná verze)' : ''}`, { session: input.sessionID, cut, lean }); }
      }
      if (baseSaved && !baseTrimLogged) { baseTrimLogged = true; glog('baseprompt', `základní prompt OpenCode zkrácen o ${baseSaved} znaků (B6)`); }
      const elsewhere = input?.sessionID ? originNote(input.sessionID, opts.originsFile || process.env.CZEK_ORIGINS_FILE) : '';
      if (elsewhere) output.system.push(elsewhere);
      if (input?.sessionID && opts.fileList !== false && process.env.CZEK_FILELIST !== '0' && ctx?.directory) { // jednou za chat, dál beze změny
        if (!fileLists.has(input.sessionID)) { fileLists.set(input.sessionID, fileList(ctx.directory)); if (fileLists.size > 300) fileLists.delete(fileLists.keys().next().value); }
        if (fileLists.get(input.sessionID)) output.system.push(fileLists.get(input.sessionID));
      }
      // pravidla učitele (Agentic Starter Kit): zapnuto → platí; vypnuto → bloky kitu pryč z promptu + „ignoruj i dřívější“
      const t = loadTeacher(teacherFile);
      if (t && input?.sessionID) {
        const st = sessionState(t, input.sessionID, teacherAdopted);
        const on = st ?? t.default;
        const projectKit = hasKit(output.system);
        if (!t.kitDir) {
          if (on) output.system.push('# Czek AI teacher rules\nRespect the project instructions. Explain the goal and acceptance criteria briefly, teach the reasoning behind key choices with concrete examples, make small verifiable changes and check the result against the assignment. End with a short explanation of what was verified and one way the learner can check it. Use the user’s language.');
        } else if (on) output.system.push(onBlock(t.kitDir, projectKit));
        else {
          const removed = [];
          for (let i = 0; i < output.system.length; i++) { const r = stripKit(output.system[i]); if (r.removed.length) { output.system[i] = r.text; removed.push(...r.removed); } }
          if (removed.length || st === false) output.system.push(OFF_BLOCK);
        }
        const key = on ? (projectKit ? 'on:project' : 'on:kit') : 'off';
        if (teacherSeen.get(input.sessionID) !== key) {
          glog('teacher', `relace ${input.sessionID}: pravidla učitele ${on ? 'zapnutá' : 'vypnutá'}${projectKit ? ' (projekt má AGENTS.md kitu)' : ''}`, { session: input.sessionID, on, projectKit, explicit: st !== undefined });
          teacherSeen.set(input.sessionID, key);
          if (teacherSeen.size > 200) teacherSeen.delete(teacherSeen.keys().next().value);
        }
      }
      const a = input?.sessionID ? presetOf.get(input.sessionID) : null;
      const p = a ? presets[a] : null;
      if (p) output.system.push(presetBlock(p, autoPreset.get(input.sessionID) === a));
      if (canvasDue.has(input.sessionID)) {
        output.system.push('For this website or canvas request, use design draft with desktop and mobile boards (or design with action html to convert complete HTML+CSS into editable Desktop 1440 and Phone 390 layers) before implementation. Use the actual headings, visual hierarchy and primary action. If continuing an existing design, make the changes with design batch. Use the saved previews and implement the chosen composition in the requested stack.');
      }
      // přidané presety (kombinace): každý svůj blok, primární při rozporu vyhrává; duplicita primárního se přeskočí
      if (input?.sessionID) {
        const extra = extrasOf(loadExtras(extrasFile), input.sessionID, extrasAdopted).filter((x) => x !== a && presets[x]);
        for (const x of extra) output.system.push(extraBlock(presets[x], p));
        const names = new Set([...(p?.skills || []), ...extra.flatMap((x) => presets[x].skills)]);
        if (names.size) output.system[output.system.length - 1] += '\n\n' + presetSkillsBlock(names, opts.presetsFile, opts.userSkills, opts.preload === 'full');
        const key = extra.join('+');
        if ((extrasSeen.get(input.sessionID) || '') !== key) {
          glog('preset-combo', `relace ${input.sessionID}: ${extra.length ? 'kombinace ' + [p?.name, ...extra.map((x) => presets[x].name)].filter(Boolean).join(' + ') : 'bez přidaných presetů'}`, { session: input.sessionID, primary: p?.id || null, extras: extra.map((x) => presets[x].id) });
          extrasSeen.set(input.sessionID, key);
          if (extrasSeen.size > 200) extrasSeen.delete(extrasSeen.keys().next().value);
        }
        const rules = outputRules(a, extra, opts.presetsFile);
        if (rules) output.system.push(rules);
      }
      if (c55) output.system.push(CLAUDE_55_PROFILE);
    },
    // Po kompresi se OpenCode ptá pluginu hookem experimental.compaction.autocontinue, jestli má vpravit
    // syntetickou user zprávu („The previous request exceeded the provider's size limit due to large media
    // attachments. The conversation was compacted and media files were removed from context…“ + „Continue if
    // you have next steps…“) — v binárce 1.19.5 offset ~125511900; když výsledek .enabled, zpráva se vpraví.
    // U falešného přetečení (dočasný limit poskytovatele, např. Groq 413 TPM — IT 11) zprávu model odkloní
    // (mluví o přílohách, ztrácí práci — IT 10: 2/2, IT 11: 3/3). Guard ji v takovém případě vypne a po idle
    // relaci pokračuje sám (níže); u skutečného přetečení (bez chyby nebo overflow chyba) nechá běžet.
    'experimental.compaction.autocontinue': async (input, output) => {
      if (!output || typeof output !== 'object') return;
      const sid = input?.sessionID;
      const err = JSON.stringify(input?.message?.error ?? null);
      const seen = sid ? Date.now() - (transientSeen.get(sid) || 0) < 120000 : false;
      if (!TRANSIENT.test(err) && !seen) return;
      output.enabled = false;
      if (sid) compactionBlocked.set(sid, Date.now());
      glog('compaction-guard', `syntetická zpráva po kompresi vypnuta: relace ${sid} narazila na dočasný limit poskytovatele (${TRANSIENT.test(err) ? 'chyba zprávy' : 'událost session.error'}${input?.overflow === true ? ', overflow' : ''})`, { session: sid, overflow: input?.overflow === true });
    },
    // B6: popisy bash/compress/task (10 860 znaků dohromady) jsou verbose → zkrácené popisy stejné sémantiky.
    'tool.definition': async (input, output) => {
      if (input?.toolID) toolNames.add(input.toolID);
      toolDescHook(input, output);
      if (readList && input?.toolID === 'read') { output.description = READ_DESC; output.jsonSchema = READ_SCHEMA; }
      if (webOn() && input?.toolID === 'webfetch') { output.description = FETCH_DESC; output.jsonSchema = fetchSchema(output.jsonSchema); }
      if (plans && output) output.jsonSchema = planSchema(input?.toolID, output.jsonSchema);
    },
    'tool.execute.before': (input, output) => hidden(output?.args, async (own) => {
      order.begin(input.sessionID, input.callID, input.tool); // před prvním await
      try {
      const waited = await order.before(input.sessionID, input.tool); if (waited > 50) glog('order', `relace ${input.sessionID}: ${input.tool} počkal ${waited} ms na úpravy ze stejného kroku`, { session: input.sessionID, tool: input.tool, waited });
      gate.used(input?.sessionID, input?.tool);
      await snaps?.before(input.sessionID, input.tool);
      const planMoved = plans?.take(input.sessionID, own), readMore = input.tool === 'read' && many ? splitRead(output?.args, ctx?.directory || process.cwd(), own.files ?? own.paths) : [];
      const fixed = fixArgs(input.tool, output?.args, ctx?.directory);
      const docs = input.tool === 'read' && docsOn() && output?.args ? await readDocs(output.args, readMore, ctx?.directory || process.cwd(), { pdf: !seesPdf(lastModel.get(input.sessionID)?.providerID) }) : null;
      if (docs?.from) glog('doc', `relace ${input.sessionID}: ${docs.from} čte jako text`, { session: input.sessionID, file: docs.from, text: output.args.filePath });
      if (input.tool === 'edit' && output?.args && !output.args.filePath) { const last = lastEdited.get(input.sessionID), root = ctx?.directory || process.cwd(), f = fileOf(output.args.oldString, [last && path.resolve(root, last), ...(webTurn.get(input.sessionID)?.before?.keys() || [])]); if (f) { output.args.filePath = f; fixed.push('doplněný filePath ' + f); } }
      const winPath = input.tool === 'bash' && process.platform === 'win32' ? fixWinPaths(output?.args?.command, path.resolve(ctx?.directory || process.cwd(), typeof output?.args?.workdir === 'string' ? output.args.workdir : '.')) : null;
      if (winPath) { glog('win-path', `relace ${input.sessionID}: cesta z Windows bez uvozovek opravena: ${output.args.command.slice(0, 160)}`, { session: input.sessionID, from: output.args.command, to: winPath }); output.args.command = winPath; }
      for (const id of new Set([input.sessionID, rootOf(input.sessionID)])) keepBefore(webTurn.get(id), input.tool, output?.args);
      const touched = editedFiles(input.tool, output?.args); if (touched.length) encodings.before(input.sessionID, touched.map((f) => path.resolve(ctx?.directory || process.cwd(), f)));
      if (many) { stepCalls.set(input.sessionID, (stepCalls.get(input.sessionID) || 0) + 1); if (stepCalls.size > 200) stepCalls.delete(stepCalls.keys().next().value); }
      if (fixed.length) glog('args', `relace ${input.sessionID}: ${input.tool} – opravené argumenty: ${fixed.join(', ')}`, { session: input.sessionID, tool: input.tool, fixed });
      if (localChat(input.sessionID) && CLOUD_TOOLS.includes(input.tool)) {
        throw new Error(CLOUD_BLOCK);
      }
      // One corrective turn, never a loop. A failed or unavailable canvas cannot stall the site.
      const canvas = canvasDue.get(input.sessionID);
      if (canvas && !canvas.reminded && ['write', 'edit', 'apply_patch', 'site_start'].includes(input.tool)
          && (input.tool === 'site_start' || /\.(?:html?|css|scss|tsx|jsx|vue|svelte|astro)\b/i.test(
            output.args?.filePath || output.args?.file_path || output.args?.patchText || ''))) {
        canvas.reminded = true;
        throw new Error('czek-ai: Before coding, use design draft with desktop and mobile boards and the actual copy (or design with action html for complete HTML+CSS converted into editable Desktop 1440 and Phone 390 layers), or draw in an existing FigCraft file with design batch. Preview both frames. For a from-scratch site, write your own CSS and skip site_start. If FigCraft is down, continue with original CSS.');
      }
      const compilerEdit = opts.autoCheck !== false && /^(edit|write|multiedit)$/.test(input.tool);
      if (compilerEdit) compilerBeforeSeen = true;
      const compilerTurn = compilerEdit ? broken.turn(input.sessionID) : null;
      // text, který model opsal o pár znaků jinak, dosadit podle souboru (jinak edit spadne a krok přijde vniveč)
      const editFix = input.tool === 'edit' && opts.editFix !== false && process.env.CZEK_EDIT_FIX !== '0' ? fixEdit(output.args, ctx?.directory) : null;
      if (editFix) glog('edit-fix', `relace ${input.sessionID}: edit ${output.args.filePath} – oldString dosazen podle souboru (${editFix.how}), řádky ${editFix.lines.join('–')}`, { session: input.sessionID, file: output.args.filePath, how: editFix.how });
      const pendingCall = { args: output.args, compilerTurn, widened: null, editFix: editFix?.note };
      if (readMore.length) pendingCall.readMore = readMore; if (docs?.more.length) pendingCall.docs = docs.more; if (planMoved) pendingCall.planMoved = true;
      pending.set(pendingKey(input.sessionID, input.callID), pendingCall);
      if (input.tool === 'bash') { bashStart.set(pendingKey(input.sessionID, input.callID), Date.now()); if (bashStart.size > 200) bashStart.delete(bashStart.keys().next().value); }
      if (pending.size > 200) pending.delete(pending.keys().next().value);
      if (input.tool === 'bash' && wholeDisk(output.args?.command)) throw new Error(WHOLE_DISK_NOTE);
      const killed = input.tool === 'bash' && wideKill(output.args?.command, userSaid.get(input.sessionID));
      if (killed) { glog('widekill', `relace ${input.sessionID}: neprovedeno, ukončilo by každý ${killed}: ${output.args.command.slice(0, 200)}`, { session: input.sessionID, command: output.args.command }); throw new Error(wideKillNote(killed)); }
      const result = input.tool === 'bash' && results.lost(input.sessionID, output.args?.command, { dir: output.args?.workdir || ctx.directory, said: webTurn.get(input.sessionID)?.text || userSaid.get(input.sessionID) });
      if (result) { glog('keep-result', `relace ${input.sessionID}: nesmazáno, ${result} je výsledek ze zadání`, { session: input.sessionID, command: output.args.command }); throw new Error(keepNote(result)); }
      const wiped = input.tool === 'bash' && wideDelete(output.args?.command, { dir: output.args?.workdir || ctx.directory, said: userSaid.get(input.sessionID) });
      if (wiped) { glog('widedelete', `relace ${input.sessionID}: neprovedeno, smazalo by ${wiped}: ${output.args.command.slice(0, 200)}`, { session: input.sessionID, command: output.args.command }); throw new Error(wideDeleteNote(wiped)); }
      // instalace, která by skončila v domovské složce místo v projektu (stray-install.mjs)
      const stray = input.tool === 'bash' ? strayInstall(output.args?.command, { cwd: path.resolve(ctx?.directory || process.cwd(), typeof output.args?.workdir === 'string' ? output.args.workdir : '.') }) : null;
      if (stray) { try { pendingCall.stray = keepHere(stray); glog('stray-install', `relace ${input.sessionID}: ${pendingCall.stray}`, { session: input.sessionID, dir: stray.dir, to: stray.to, command: output.args.command }); } catch { /* složka jen pro čtení */ } }
      const g = guardOf(input.sessionID, opts, ctx.directory);
      const cmdBefore = output.args?.command;
      if (g.widen(input.tool, output.args)) {
        pendingCall.widened = g.takeWidened(output.args);
        glog('widen', `příkaz s uříznutým výstupem rozšířen: ${cmdBefore} → ${output.args.command}`, { session: input.sessionID, from: cmdBefore, to: output.args.command });
      }
      const scan = input.tool === 'bash' && scanLimit(output?.args);
      if (scan) { glog('timeout', `hledání po složkách dostalo limit ${scan / 1000} s: ${String(output.args.command).slice(0, 160)}`, { session: input.sessionID, command: output.args.command }); output.args.timeout = scan; }
      // Normalize the existing build timeout before comparing the effective call.
      if (input.tool === 'bash' && typeof output.args?.command === 'string' && BUILD.test(output.args.command) && !(Number(output.args.timeout) >= BUILD_TIMEOUT)) {
        glog('timeout', `build dostal limit ${BUILD_TIMEOUT / 60000} min místo ${Math.round((Number(output.args.timeout) || 120000) / 1000)} s: ${output.args.command}`, { session: input.sessionID, command: output.args.command });
        output.args.timeout = BUILD_TIMEOUT;
      }
      const final = finish?.before(input.sessionID, input.tool, output.args);
      if (final) { askFinal(input.sessionID, final); throw new Error('czek-ai: the work is finished. Stop calling tools and write the final message for the user.'); }
      const msg = g.before(input.tool, output.args);
      if (msg) {
        glog('block', `ZABLOKOVÁNO ${input.tool}: ${msg}`, { session: input.sessionID, tool: input.tool, args: output.args });
        const verdict = opts.loopStop === false ? null : g.loopVerdict();
        if (verdict) breakLoop(input.sessionID, verdict, input.tool, output.args);
        throw new Error(msg);
      }
      const kept = await keepTests.checkAll(input.sessionID, input.tool, output.args, ctx?.directory, async (id) => { const s = await ctx?.client?.session?.get({ path: { id } }); return (s?.data ?? s)?.parentID || ''; });
      if (kept) { glog('keep-tests', `relace ${input.sessionID}: úprava testu zastavena, uživatel ji zakázal`, { session: input.sessionID, tool: input.tool }); throw new Error('czek-ai: ' + kept); }
      // cizí soubor, který model v chatu neviděl → jednou zastavit, podruhé pustit a původní uložit stranou
      if (blind && input.tool === 'write') {
        const b = blind.check(input.sessionID, output.args, ctx?.directory);
        if (b?.block) { glog('blind-write', `relace ${input.sessionID}: zápis přes neotevřený soubor ${output.args.filePath} zastaven`, { session: input.sessionID, file: output.args.filePath }); throw new Error('czek-ai: ' + b.block); }
        if (b?.backup) { pendingCall.backup = b.backup; glog('blind-write', `relace ${input.sessionID}: ${output.args.filePath} přepsán na druhý pokus, původní je v ${b.backup}`, { session: input.sessionID, file: output.args.filePath, backup: b.backup }); }
      }
      // zástupný komentář místo kódu by skutečný kód smazal → odmítnout (lazy.mjs); potřetí pustit, kdyby ho tam model chtěl
      if (opts.lazy !== false) {
        const line = omission(input.tool, output.args, ctx?.directory);
        if (line) {
          const file = output.args.filePath || output.args.file_path;
          const key = `${input.sessionID}|${file}`;
          const n = (omitBlocks.get(key) || 0) + 1;
          omitBlocks.set(key, n);
          if (omitBlocks.size > 200) omitBlocks.delete(omitBlocks.keys().next().value);
          if (n <= 2) {
            glog('omission', `ZABLOKOVÁNO ${input.tool}: zástupný komentář místo kódu v ${file}: ${line.slice(0, 120)}`, { session: input.sessionID, tool: input.tool, file, line, attempt: n });
            throw new Error(OMIT_TEXT(input.tool, line));
          }
          glog('omission-pass', `model na komentáři trvá (${n}. pokus) → ${input.tool} ${file} pouštím`, { session: input.sessionID, file, line });
        }
      }
      // appka / dev server → na pozadí s logem (jinak nástroj visí do limitu 120 s a pak appku zabije), viz launch.mjs;
      // build / kopírování → nejdřív ukončit appky spuštěné v téže relaci (zamčený .exe)
      if (input.tool === 'bash' && typeof output.args?.command === 'string') {
        pendingCall.startedAt = Date.now(); pendingCall.typed = output.args.command;
        if (releaseBrowserApp && /\b(?:build|cargo|cp|copy|mv|move|Copy-Item|electron-builder|dist)\b/.test(output.args.command)) await releaseBrowserApp(input.sessionID);
      }
      if (input.tool === 'bash' && typeof output.args?.command === 'string' && opts.background !== false) {
        const orig = output.args.command;
        const bg = backgroundize(orig, { session: input.sessionID, cwd: output.args.workdir || ctx?.directory });
        if (bg) {
          output.args.command = bg.command;
          pendingCall.background = { ...bg, workdir: output.args.workdir };
          const L = findLaunch(orig);
          if (L) lastApp.set(input.sessionID, appName(L.exe));
          glog('background', `dlouho běžící příkaz spuštěn na pozadí (výstup ${bg.log}): ${orig}`, { session: input.sessionID, from: orig, log: bg.log });
        } else {
          const rl = releaseLocks(orig, { session: input.sessionID });
          if (rl) { output.args.command = rl; glog('release', `před příkazem ukončeny appky spuštěné na pozadí: ${orig}`, { session: input.sessionID, command: orig }); }
        }
      }
      // s replaceAll volá OpenCode content.replaceAll(hledaný, newString): $$ $& $` $' by se tiše vyhodnotily jako
      // náhradní vzory → zdvojit. Až úplně nakonec, ať kontroly výše i hash hlídače vidí text modelu.
      const a = output.args;
      if (input.tool === 'edit' && a?.replaceAll === true && a.oldString && typeof a.newString === 'string' && a.newString !== a.oldString) {
        const from = a.newString;
        let to = from.replace(/\$(?=[$&`'])/g, '$$$$');
        if (to === a.oldString) to = from.replace(/\$/g, '$$$$'); // OpenCode by shodu s oldString odmítl
        if (to !== from) {
          a.newString = to;
          pendingCall.dollars = from;
          dollars.set(pendingKey(input.sessionID, input.callID), { from, to });
          if (dollars.size > 200) dollars.delete(dollars.keys().next().value);
        }
      }
      } catch (e) { encodings.undo(input.sessionID); order.end(input.sessionID, input.callID); throw e; }
    }),
    'tool.execute.after': (input, output) => hidden(input.args, async () => {
      if (isEdit(input.tool)) { const bad = encodings.after(input.sessionID); if (bad) { glog('encoding', `relace ${input.sessionID}: ${bad}`, { session: input.sessionID }); output.output = bad; } }
      order.end(input.sessionID, input.callID);
      const key = pendingKey(input.sessionID, input.callID), rawOut = input.tool === 'bash' && typeof output?.output === 'string' ? output.output : ''; // celý výpis, než se zkrátí
      const before = pending.get(key);
      const args = input.args ?? before?.args;
      // Compatible with after-only integrations, but once compiler before hooks
      // have been observed, an evicted/missing entry cannot acquire a fresh turn.
      const compilerTurn = opts.autoCheck !== false && /^(edit|write|multiedit)$/.test(input.tool)
        ? (before ? before.compilerTurn : compilerBeforeSeen ? null : broken.turn(input.sessionID)) : null;
      pending.delete(key);
      if (before?.dollars != null && args) args.newString = before.dollars;
      const coding = input.tool === 'read' && typeof output.output === 'string' ? [args?.filePath, ...(before?.readMore || []).map((x) => x.filePath || x.path || x.file)].filter((f) => typeof f === 'string').map((f) => path.resolve(ctx?.directory || process.cwd(), f)) : [], seen = coding.length ? encodings.read(input.sessionID, coding[0], output.output) : null; // starší kódování: text správně a věta, čím ho otevřít
      if (seen) { output.output = seen.output; glog('encoding', `relace ${input.sessionID}: ${coding[0]} není v UTF-8, model dostal správný text`, { session: input.sessionID, file: coding[0] }); }
      if (before?.readMore && typeof output.output === 'string') output.output += '\n\n' + await readRest(before.readMore, ctx?.directory || process.cwd());
      if (before?.docs && typeof output.output === 'string') output.output += '\n\n' + await moreDocs(before.docs);
      if (plans) { const items = plans.items(input.sessionID); if (before?.planMoved && items.length) output.metadata = { ...output.metadata, czekPlan: items }; }
      if (input.tool === 'design' && canvasDue.has(input.sessionID)) {
        const action = args?.action;
        const result = String(output.output || '');
        let steps = args?.commands;
        if (typeof steps === 'string') { try { steps = JSON.parse(steps); } catch { steps = []; } }
        if (/canvas is not available|the canvas did not start|FigCraft could not be downloaded|the czek-ai OpenCode window is not open/i.test(result)) canvasDue.delete(input.sessionID);
        else if (action === 'status') output.output = result + '\nWeb Design: status is read-only. Next use design draft (or design with action html) for a blank desktop and mobile concept, or design batch in the matching existing file.';
        else if (!result.startsWith('design ') && !/autosave failed/i.test(result) && ((action === 'draft' && result.startsWith('Draft saved to '))
          || (action === 'html' && htmlBoardsReady(result, args.widths))
          || (action === 'run' && /^node\.(create|set|update)$/.test(args.command))
          || (action === 'batch' && Array.isArray(steps) && steps.some(step => /^node\.(create|set|update)$/.test(step?.command))))) canvasDue.delete(input.sessionID);
      }
      if (input.tool === 'webfetch') {
        const url = localChat(input.sessionID) ? null : webUrl(), p = await page(args || {}, output, { request: userSaid.get(input.sessionID), read: url && ((u) => webRead(url, u)) }).catch(() => null);
        if (p) { glog('web', `relace ${input.sessionID}: stránka ${p.why}, ${p.from || ''} → ${p.output.length} znaků`, { session: input.sessionID, url: args?.url, query: args?.query, why: p.why, from: p.from, to: p.output.length }); output.output = p.output; }
      }
      const g = guardOf(input.sessionID, opts, ctx.directory);
      const short = g.shrink(input.tool, args, output.output);
      if (short != null && typeof output.output === 'string') { glog('shrink', `výstup ${input.tool} zkrácen pro model`, { session: input.sessionID, tool: input.tool, original: output.output, shortened: short }); output.output = short; }
      const shellMeta = input.tool === 'bash' ? {
        exit: Number.isInteger(output.metadata?.exit) || output.metadata?.exit === null ? output.metadata.exit : undefined,
        truncated: typeof output.metadata?.truncated === 'boolean' ? output.metadata.truncated : undefined,
      } : undefined;
      // Generated launch wrappers contain a polling sleep, but must be
      // distinguished from arbitrary model-written scripts. Use the same
      // bounded session/call receipt and exact effective command/workdir.
      const bg = input.tool === 'bash' && before?.background
        && before.background.command === args?.command && before.background.workdir === args?.workdir
        ? before.background : null;
      let note = g.after(input.tool, args, output.output, { widened: before?.widened ?? null, shellMeta, backgroundLaunch: !!bg });
      if (before?.stray) note = appendGuardNote(note, before.stray);
      // cargo run: název binárky z „Running `target\\debug\\x.exe`“
      if (bg && typeof output.output === 'string') { const m = /Running `([^`]+?\.exe)/.exec(output.output); if (m) lastApp.set(input.sessionID, appName(m[1])); }
      if (bg) {
        note = appendGuardNote(note, bg.note);
      }
      const ran = input.tool === 'bash' && bashStart.get(key) ? Date.now() - bashStart.get(key) : 0; bashStart.delete(key);
      if (input.tool === 'bash' && slowBuilds) {
        const tip = slowBuilds.after(input.sessionID, args?.command, ran); if (tip) { note = appendGuardNote(note, tip); glog('slow-build', `relace ${input.sessionID}: ostrý build ${Math.round(ran / 1000)} s → rada na rychlou variantu`, { session: input.sessionID, ms: ran }); }
      }
      // po úspěšném editu kontrolu (cargo check / tsc) spustí guard sám, viz autocheck.mjs
      const file = args?.filePath || args?.file_path;
      if (opts.autoCheck !== false && /^(edit|write|multiedit)$/.test(input.tool) && file) {
        const abs = path.isAbsolute(file) ? file : path.resolve(ctx?.directory || process.cwd(), file);
        if (opts.browser !== false && /\.x?html?$/i.test(file)) {
          const audit = await inspectPage({url: opts.browserUrl || process.env.CZEK_BROWSER_URL, root: ctx?.directory, file, tool: input.tool});
          if (audit && typeof output.output === 'string') output.output += audit;
        }
        const t0 = Date.now();
        const checked = broken.current(input.sessionID, compilerTurn)
          ? await autoCheck(abs, { structured: true, owner: input.sessionID, ownerCurrent: () => broken.current(input.sessionID, compilerTurn) }).catch((e) => { glog('autocheck-error', `kontrola po editu selhala: ${e?.message || e}`, { file: abs }); return { text: '', errors: null }; })
          : { text: '', errors: null };
        const currentTurn = broken.current(input.sessionID, compilerTurn);
        const rep = currentTurn ? checked.text : 'czek-guard: the inline check belongs to a previous or unverified request, not verification of the current task.';
        if (rep) glog('autocheck', `kontrola po editu ${abs} (${Date.now() - t0} ms): ${rep}`, { session: input.sessionID, file: abs, ms: Date.now() - t0, report: rep });
        // stav překladu relace pro pokračování po „stop“ (jen celý výsledek kontroly, ne věta „checked together“)
        if (currentTurn) broken.record(input.sessionID, checked, compilerTurn);
        if (rep) note = appendGuardNote(note, rep);
        else { const bad = await syntax.note(input.sessionID, abs); if (bad) { note = appendGuardNote(note, bad); glog('syntax', `relace ${input.sessionID}: ${abs}: ${bad}`, { session: input.sessionID, file: abs }); }
          else { const w = webTurn.get(rootOf(input.sessionID)) || webTurn.get(input.sessionID), fact = w?.before?.has(abs) ? codeFacts.note(rootOf(input.sessionID), abs, { old: w.before.get(abs), dir: ctx?.directory, section: () => projectRules(ctx?.directory)?.text }) : ''; if (fact) { note = appendGuardNote(note, fact); glog('code-fact', `relace ${input.sessionID}: ${fact}`, { session: input.sessionID, file: abs }); } } }
      }
      if (desk) {
        const sid = input.sessionID;
        const tell = (kind, text, about) => { // každé upozornění jednou za chat
          if (!text || desk.told.has(sid + kind)) return;
          if (desk.told.size > 500) desk.told.clear(); desk.told.add(sid + kind);
          glog('desktop-' + kind, `relace ${sid}: upozornění k ${about}`, { session: sid, file: about });
          note = appendGuardNote(note, text);
        };
        if (file && /^(read|edit|write|multiedit)$/.test(input.tool)) {
          const abs = path.isAbsolute(file) ? file : path.resolve(ctx?.directory || process.cwd(), file);
          const d = desktopRoot(abs);
          if (d) {
            if (tools.browser && !browserAppOpen(sid)) tell('hint', hintNote(d, ctx?.directory), d.root);
            if (input.tool !== 'read') { desk.turn.edited(sid, abs, d); tell('drag', dragNote(abs, args, d), abs); tell('port', portNote(abs, args, d), abs); }
          }
        } else if (input.tool === 'look' && /^Screenshot of/.test(output.output || '')) desk.turn.looked(sid);
        else if (input.tool === 'browser' && (/(?:^|\n)Opened the desktop app /.test(output.output || '') || (browserAppOpen(sid) && /^(?:act|shot|snapshot|eval)$/.test(args?.action)))) desk.turn.looked(sid, !/(?:^|\n)Opened the desktop app /.test(output.output || ''));
        else if (input.tool === 'bash' && before?.startedAt) {
          const slow = tools.browser ? desk.builds.after(sid, before.typed, Date.now() - before.startedAt, { cwd: args?.workdir, dir: ctx?.directory }) : '';
          if (slow) { glog('desktop-build', `relace ${sid}: ${slow}`, { session: sid, command: before.typed }); note = appendGuardNote(note, slow); }
          if (tools.browser) tell('start', startNote(before.typed, { cwd: args?.workdir, dir: ctx?.directory }), before.typed);
        }
      }
      // rok v patičce webu (© 2025 místo aktuálního roku) – footyear.mjs
      if (opts.footYear !== false && file) {
        const abs = path.isAbsolute(file) ? file : path.resolve(ctx?.directory || process.cwd(), file);
        const fy = footYearCheck({ tool: input.tool, file: abs, session: input.sessionID, seen: footYearSeen });
        if (fy) {
          glog('foot-year', `relace ${input.sessionID}: zastaralý rok v patičce ${abs}`, { session: input.sessionID, file: abs });
          note = appendGuardNote(note, fy);
        }
      }
      // až po kontrolách výše (ty potřebují celý výstup): kratší výpis a co je po úpravě v souboru (shape.mjs)
      if (typeof output.output === 'string') {
        if (input.tool === 'bash') {
          const shaped = shapeShell(output.output, args?.command);
          if (shaped != null) { if (output.output.length - shaped.length > 2000) glog('shape', `výpis zkrácen o ${output.output.length - shaped.length} znaků`, { session: input.sessionID, from: output.output.length, to: shaped.length }); output.output = shaped; }
        } else if (/^(edit|multiedit)$/.test(input.tool)) output.output += editResult(output.metadata?.diff, file);
      }
      const again = sameOut?.check(input.sessionID, input.tool, output.output);
      if (again) { glog('same-output', `relace ${input.sessionID}: ${input.tool} vrátil totéž, co je v dotazu celé (${output.output.length} znaků) → jen odkaz`, { session: input.sessionID, tool: input.tool, chars: output.output.length }); output.output = again; }
      // třetí (šestá…) zpráva po sobě s jediným čtením → připomenout read_many; zůstane v historii, začátek dotazu se nemění
      const before3 = stepCalls.get(input.sessionID) > 1 ? 0 : readStreak.get(input.sessionID) || 0, streak = many && (tools.read_many || readList) && readOnly(input.tool, args) && !before?.readMore ? Math.max(0, before3) + 1 : 0;
      if (streak && streak % 3 === 0) { note = appendGuardNote(note, STREAK_NOTE(streak, readList)); readStreak.set(input.sessionID, 0); }
      // třetí, šestá… zpráva po sobě s jediným příkazem, který prošel → zbylé zkoušky jedním příkazem, v projektu s testy rovnou jako testy
      const runs = many && stepCalls.get(input.sessionID) === 1 && isRun(input.tool, args) && !(Number(output.metadata?.exit) > 0) ? (runStreak.get(input.sessionID) || 0) + 1 : 0;
      if (runs && runs % 3 === 0) note = appendGuardNote(note, RUN_STREAK_NOTE(runs, !!editCount.get(input.sessionID) && testsChanged(ctx?.directory || process.cwd()) > 0));
      // druhá, pátá… zpráva po sobě s jedinou povedenou úpravou → připomenout, že jich jde poslat víc najednou
      const edits = many && isEdit(input.tool) ? Math.max(0, -before3) + 1 : 0;
      if (edits % 3 === 2) { note = appendGuardNote(note, EDIT_STREAK_NOTE(edits, process.env.CZEK_EDIT_MANY !== '0' && /^(?:opencode-omniroute|bench)$/.test(lastModel.get(input.sessionID)?.providerID || ''))); readStreak.set(input.sessionID, 0); }
      if (isEdit(input.tool)) { if (args?.filePath) lastEdited.set(input.sessionID, args.filePath); if (lastEdited.size > 300) lastEdited.delete(lastEdited.keys().next().value); for (const id of new Set([input.sessionID, rootOf(input.sessionID)])) editCount.set(id, (editCount.get(id) || 0) + 1); if (editCount.size > 300) editCount.delete(editCount.keys().next().value); }
      else if (input.tool === 'bash' && rawOut && !/^(?:grep|rg|ls|cat|find|sed|head|tail)\b/.test(String(args?.command || '').trim()) && (Number(output.metadata?.exit) > 0 || testRun(args?.command, rawOut, output.metadata?.exit)?.state === 'fail')) {
        const lines = codeFrames.note(input.sessionID, rawOut, path.resolve(ctx?.directory || process.cwd(), args?.workdir || '.'), editCount.get(input.sessionID) || 0, lastEdited.get(input.sessionID));
        if (lines) { note = appendGuardNote(note, lines); if (/now survived/.test(lines)) glog('stuck', `relace ${input.sessionID}: stejná chyba přežila další úpravy`, { session: input.sessionID, command: args?.command }); }
      }
      const end = finish?.after(input.sessionID, input.tool, args, rawOut, output.metadata?.exit);
      if (end) { glog('finish-note', `relace ${input.sessionID}: ${input.tool} po hotové práci → jak skončit`, { session: input.sessionID, tool: input.tool, command: args?.command || args?.tool }); note = appendGuardNote(note, end); }
      if (input.tool === 'write' && args?.filePath) results.wrote(input.sessionID, path.resolve(ctx?.directory || process.cwd(), args.filePath));
      if (odd && (input.tool === 'read' || (input.tool === 'bash' && !(Number(output.metadata?.exit) > 0)))) {
        const from = path.resolve(ctx?.directory || process.cwd(), args?.workdir || '.'), files = input.tool === 'read' ? [args?.filePath, ...(before?.readMore || []).map((x) => x.filePath || x.path || x.file)] : shownFiles(args?.command);
        for (const f of files.filter(Boolean)) { const n = odd.note(input.sessionID, path.resolve(from, String(f).replace(/^\/([a-z])\//i, process.platform === 'win32' ? '$1:/' : '/$1/'))); if (n) { note = appendGuardNote(note, n); glog('lookalike', `relace ${input.sessionID}: ${n}`, { session: input.sessionID, file: f }); } }
      }
      if (input.tool === 'bash' && !bg && rawOut) { // výstup proti ukázce JSON ze zadání (example.mjs)
        const request = webTurn.get(input.sessionID)?.text || userSaid.get(input.sessionID), ask = askOf.get(input.sessionID), diff = request ? example.check({ request, dir: ctx?.directory, files: specFiles(request, ctx?.directory), command: args?.command, output: rawOut, exit: output.metadata?.exit }) : undefined;
        if (diff !== undefined && ask) { ask.example = diff; ask.fits = diff ? null : { what: String(args?.command || '').trim().slice(0, 160), edits: editCount.get(input.sessionID) || 0 }; } else if (ask && editsCode(args?.command)) ask.fits = null; const n = diff && example.once(input.sessionID, diff); if (n) { note = appendGuardNote(note, n); glog('example', `relace ${input.sessionID}: ${diff}`, { session: input.sessionID, command: args?.command }); }
      }
      // očekávaná hodnota staršího testu přepsaná, aby prošel: hned u úpravy, jednou za soubor a zadání
      if (isEdit(input.tool) && args?.filePath && process.env.CZEK_DIFF_FACTS !== '0') { const w = webTurn.get(input.sessionID), p = path.resolve(ctx?.directory || process.cwd(), args.filePath), old = w?.before?.get(p); if (old && !(w.retold ??= new Set()).has(p)) { let r = []; try { r = retested([{ file: path.relative(ctx?.directory || process.cwd(), p).replace(/\\/g, '/'), old, now: readText(p) }], w.text); } catch { /* nejde přečíst */ } if (r.length) { w.retold.add(p); note = appendGuardNote(note, `czek-ai: you changed what an older test expects: \`${r[0].from}\` → \`${r[0].to}\`. If the request does not ask for this new value, the code is wrong, not the test: put the expectation back and change the code.`); glog('retest', `relace ${input.sessionID}: ${args.filePath}: přepsané očekávání staršího testu`, { session: input.sessionID, file: p, retest: r }); } } }
      // řádek do CHANGELOG po prošlých testech: v měřených bězích šlo takhle 32 z 276 spuštění testů, po kterých se v kódu nic nezměnilo
      if (isEdit(input.tool) && args?.filePath && !isCode(args.filePath)) { const a = askOf.get(input.sessionID); if (a?.test?.state === 'ok' && !a.textTold) { a.textTold = true; note = appendGuardNote(note, `czek-ai: ${path.basename(args.filePath)} is not code, so the result of \`${a.test.what}\` still counts. Do not run the tests again because of this change.`); } }
      for (const n of [seen?.note, ...coding.slice(1).map((f) => encodings.note(input.sessionID, f))]) if (n) note = appendGuardNote(note, n);
      if (input.tool === 'todowrite') plans?.own(input.sessionID); const askPlan = plans?.ask(input.sessionID); if (askPlan) note = appendGuardNote(note, askPlan);
      if (before?.backup) note = appendGuardNote(note, `The previous version was saved as ${before.backup}. Tell the user that the old file was replaced and where the copy is.`);
      if (before?.editFix && input.tool === 'edit') note = appendGuardNote(note, before.editFix);
      if (note) glog('note', `poznámka modelu k ${input.tool}: ${note.replace(/<\/?system-reminder>/g, '').trim()}`, { session: input.sessionID, tool: input.tool, note });
      if (input.tool === 'bash' && !bg && typeof output.output === 'string') output.output += outcome(output.metadata?.exit, ran, output.output);
      if (note && typeof output.output === 'string') output.output += note;
    }),
    // Nástroj, který skončí výjimkou (edit „Could not find oldString“…), tool.execute.after nespustí
    // (ověřeno v binárce 1.19.5). Selhání proto guard bere z události o části zprávy.
    event: async ({ event }) => {
      if (event?.type === 'session.created' || event?.type === 'session.updated') { const s = event.properties?.info; if (s?.id && s.parentID && !parentOf.has(s.id)) { parentOf.set(s.id, s.parentID); if (parentOf.size > 500) parentOf.delete(parentOf.keys().next().value); } }
      if (event?.type === 'message.updated') {
        const m = event.properties?.info;
        snaps?.info(m);
        // uživatel zmáčkl Stop (zastavení, které neudělal guard sám) → smyčka /ralph končí
        if (m?.role === 'assistant' && m.error?.name === 'MessageAbortedError' && ralph.has(m.sessionID) && !aborted.has(m.sessionID) && !zenAborted.has(m.sessionID) && !loopNudge.has(m.sessionID)) {
          ralph.delete(m.sessionID);
          glog('ralph-cancel', `relace ${m.sessionID}: zastaveno → smyčka ukončena`, { session: m.sessionID });
        }
        // Zen selhal (limit, chyba, utnutý stream; ne zastavení uživatelem) → po doběhnutí pokračovat na tieru Max
        if (m?.role === 'assistant' && m.sessionID && m.providerID === 'opencode' && m.error && (m.error.name !== 'MessageAbortedError' || zenAborted.has(m.sessionID))) {
          // přerušení od guardu (watchdog, retry) nese jen text přerušení → uložený důvod a chlazení nechat
          const ours = m.error.name === 'MessageAbortedError';
          if (!zenFail.has(m.sessionID)) glog('zen-fail', `free model Zen ${m.modelID} v relaci ${m.sessionID} selhal: ${m.error?.data?.message || m.error?.name}`, { session: m.sessionID, model: m.modelID, error: m.error });
          if (!ours || !zenFail.has(m.sessionID)) zenFail.set(m.sessionID, String(m.error?.data?.message || m.error?.name || 'error').replace(/\s+/g, ' ').slice(0, 200));
          if (nativeRoute.get(m.sessionID)?.modelID === m.modelID) nativeTiers.failed(m.modelID, zenFail.get(m.sessionID));
          if (!ours && FREE_LIMIT.test(JSON.stringify(m.error))) zenSpent(0);
          if (zenFail.size > 200) zenFail.delete(zenFail.keys().next().value);
        }
        if (m?.role === 'assistant' && m.sessionID && m.finish && !m.error) {
          resumeCount.delete(m.sessionID);
          // povedená odpověď vzniklá po chybě validace → opakovat už není co (jinak by idle poslal TOOLVAL_TEXT zbytečně)
          if (!(m.time?.created < toolvalSeen.get(m.sessionID))) toolvalSeen.delete(m.sessionID);
          // m.time.completed - m.time.created includes tool execution time (e.g. cargo build / tests).
          // Never penalize a model for a step that succeeded — clear any stale cooldown instead.
          if (m.providerID === 'opencode' && nativeRoute.get(m.sessionID)?.modelID === m.modelID) {
            nativeTiers.ok?.(m.modelID);
          }
        }
        if (m?.role === 'assistant' && m.sessionID) lastAsst.set(m.sessionID, { id: m.id, finish: m.finish, providerID: m.providerID, modelID: m.modelID, agent: m.mode, summary: !!m.summary, stalled: /stream_stalled/.test(JSON.stringify(m.error || '')), toolval: TOOLVAL.test(JSON.stringify(m.error || '')) });
        // Dočasný limit poskytovatele (Groq 413 TPM, IT 11) ≠ přetečení kontextu → neglogovat jako overflow a
        // nekrátit; OpenCode si z toho může udělat kompresi, hook výše vypne syntetickou zprávu a po idle
        // pokračuje guard sám (níže). Jen záznam, ať je limit v logu vidět.
        if (m?.role === 'assistant' && m.sessionID && m.error && m.error.name !== 'ContextOverflowError' && TRANSIENT.test(JSON.stringify(m.error))) {
          glog('rate-limit', `dočasný limit poskytovatele (${m.providerID}/${m.modelID}): ${String(m.error?.data?.message || m.error?.name).replace(/\s+/g, ' ').slice(0, 160)}`, { session: m.sessionID, error: m.error });
        } else if (m?.role === 'assistant' && m.error && m.error.name !== 'ContextOverflowError' && m.providerID && m.modelID
          && OVERFLOW.test(JSON.stringify(m.error))) {
          toCompact.set(m.sessionID, { providerID: m.providerID, modelID: m.modelID });
          glog('overflow', `přetečení kontextu, které OpenCode nepozná (${m.providerID}/${m.modelID}): ${m.error?.data?.message || m.error?.name} → zkrátím, až relace stojí`, { session: m.sessionID, error: m.error });
        }
        // model po kompresi reálně odpověděl → OpenCode pokračoval sám → obnova guardu níže není potřeba
        if (m?.role === 'assistant' && !m.summary && m.sessionID) compactionBlocked.delete(m.sessionID);
        return;
      }
      // Dočasný limit poskytovatele (Groq 413 TPM, IT 11/12): halt() u InvalidRequest chybu nezapíše do
      // zprávy, ale publikuje ji jako událost session.error → zapamatuj si ji pro hook autocontinue níže.
      if (event?.type === 'session.error') {
        const p = event.properties;
        if (p?.sessionID && p.error && TRANSIENT.test(JSON.stringify(p.error))) {
          transientSeen.set(p.sessionID, Date.now());
          if (transientSeen.size > 200) transientSeen.delete(transientSeen.keys().next().value);
          glog('rate-limit', `dočasný limit poskytovatele (${String(p.error?.name || 'error')}): ${String(p.error?.data?.message || p.error?.message || '').replace(/\s+/g, ' ').slice(0, 160)}`, { session: p.sessionID });
        } else if (p?.sessionID && p.error && TOOLVAL.test(JSON.stringify(p.error))) {
          // F9: invalid_request_error s validací nástrojů OpenCode 1.19.5 u některých cest nezapíše do
          // zprávy, jen ji publikuje jako událost → zapamatuj si ji pro větev idle níže (okno 120 s).
          toolvalSeen.set(p.sessionID, Date.now());
        }
        return;
      }
      if (event?.type === 'session.deleted') { const id = event.properties?.info?.id || event.properties?.sessionID; if (id) snaps?.idle(id); return; }
      if (event?.type === 'session.status') {
        const id = event.properties?.sessionID;
        const st = event.properties?.status;
        if (st?.type === 'busy') armZenWatch(id);
        if (st?.type === 'idle') { clearZenWatch(id); snaps?.idle(id); }
        // relace zastavená kvůli smyčce → jen naše výzva, žádná další „pokračování“
        if (st?.type === 'idle' && loopNudge.has(id)) { aborted.delete(id); partsOf.delete(id); sendLoopNudge(id); lastAsst.delete(id); return; }
        const overflowIdle = st?.type === 'idle' && toCompact.has(id);
        if (st?.type === 'idle') {
          const la = lastAsst.get(id);
          lastAsst.delete(id);
          const contBefore = continued.get(id); // autoContinue při odeslání vytvoří nové pole (délka se po vypadnutí starých záznamů lišit nemusí)
          let savedAs = null;
          const zenWhy = zenFail.get(id);
          zenFail.delete(id); zenAborted.delete(id);
          if (zenWhy && !overflowIdle) {
            const route = nativeRoute.get(id);
            nativeRoute.delete(id);
            autoContinue(id, { ...(lastModel.get(id) || {}), ...(la || {}), ...(route?.fallback || ZEN_FALLBACK), zenWhy }, 'zen');
          }
          else if (la?.finish === 'length' && !overflowIdle) autoContinue(id, la);
          // vítěz závodu modelů zmlkl uprostřed odpovědi a proxy krok ukončila chybou (src/race.js) → pokračovat
          else if (la?.stalled && !overflowIdle) autoContinue(id, la, 'stalled');
          // F9: neplatné volání nástroje odmítnutá validací providera → relace po idle stojí → vyzvat k opakování
          else if ((la?.toolval || Date.now() - (toolvalSeen.get(id) || 0) < 120000) && !overflowIdle) { toolvalSeen.delete(id); autoContinue(id, la || {}, 'toolval'); }
          else if (la?.finish === 'stop' && !overflowIdle) {
            const rec = partsOf.get(id);
            const text = rec && rec.messageID === la.id && !rec.tool ? [...rec.texts.values()].join(' ') : null;
            const ask = askOf.get(id);
            const lazy = text != null && ask?.action && !ask.lazySent && la.agent !== 'plan' && !la.summary ? lazyEnding(text) : null;
            // celá stránka vypsaná do chatu místo do souboru → uložit ji (do nového souboru) a nechat model dokončit
            if (!ralph.has(id) && text != null && ask?.action && !ask.tool && !ask.saved && la.agent !== 'plan' && ctx?.directory && (savedAs = saveReply(ctx.directory, text, webTurn.get(id)?.text))) {
              ask.saved = true; ask.sent = true; ask.tool = true;
              glog('rescue', `relace ${id}: stránka z chatu uložena do ${savedAs}`, { session: id, file: savedAs });
              autoContinue(id, { ...la, savedAs }, 'rescue');
            }
            else if (text != null && TOOL_AS_TEXT.test(text)) autoContinue(id, la, 'tooltext');
            // smyčka /ralph: dokud model nepotvrdí DONE, další kolo (má vlastní strop kol); shrnutí historie není odpověď
            else if (ralph.has(id) && !la.summary) ralphNext(id, la, rec && rec.messageID === la.id ? [...rec.texts.values()].join(' ') : '');
            // úkol od uživatele, celé kolo bez nástroje, odpověď „hotovo/tady to máš“ nebo kód v chatu (ne otázka, ne odmítnutí)
            else if (text != null && ask?.action && !ask.tool && !ask.sent && la.agent !== 'plan' && PROMISE.test(text) && !REFUSE.test(text) && !/\?\s*$/.test(text.trim())) { ask.sent = true; autoContinue(id, la, 'promised'); }
            // dostal úkol, nic nezměnil a ptá se, jestli smí začít („Máš k tomu poznámku, nebo jedu?“) → jednou za zadání: ano
            else if (text != null && ask?.action && !ask.wrote && !ask.plan && !ask.risky && !ask.startSent && !la.summary && la.agent !== 'plan' && opts.asksToStart !== false && asksToStart(text)) { ask.startSent = true; autoContinue(id, la, 'start'); }
            // po práci s nástroji oznámil další krok („Let me run…“) a skončil → pokračovat (stačí strop 2× za 10 min)
            else if (text != null && ask?.tool && la.agent !== 'plan' && announcesNext(text)) autoContinue(id, la, 'announced');
            // u úkolu jen popsal, co udělá („Přidám… Ověřím…“), a nic nezapsal → jednou za zadání pokračovat
            else if (text != null && ask?.action && ask.tool && !ask.wrote && !ask.plan && !ask.plansSent && !la.summary && la.agent !== 'plan' && plansOnly(text)) { ask.plansSent = true; autoContinue(id, la, 'announced'); }
            // kus práce přehodil na uživatele („pro stručnost…“, „you can add the remaining pages“) → jednou za zadání dodělat
            else if (lazy) { ask.lazySent = true; autoContinue(id, { ...la, lazyPhrase: lazy }, 'lazy'); }
            // projekt nejde přeložit a model se uživatele neptá → pokračovat
            else if (text != null && broken.count(id) > 0 && !/\?\s*$/.test(text.trim())) autoContinue(id, la, 'broken');
            // nic z výše uvedeného nezasáhlo a model se neptá → vyzkoušet hotovou stránku
            if (!ralph.has(id) && !la.summary && la.agent !== 'plan' && continued.get(id) === contBefore && !/\?\s*$/.test(rec && rec.messageID === la.id ? [...rec.texts.values()].join(' ').trim() : '')) {
              // okno desktopové appky změněné a neprohlédnuté → jednou za zprávu uživatele výzva; jinak vyzkoušet stránku
              const see = desk && tools.browser ? desk.turn.due(id, ctx?.directory) : '';
              if (ask?.reviewed && ctx?.directory && sameWanted(webTurn.get(id)?.text)) dropOld(ctx.directory);
              if (ask?.reviewed) glog('review-result', `relace ${id}: po kontrole proti zadání ${(ask.writes?.size || 0) - ask.reviewed.writes} úprav`, { session: id, writes: (ask.writes?.size || 0) - ask.reviewed.writes, calls: (ask.calls?.size || 0) - ask.reviewed.calls });
              if (ask) ask.gaveUp = codeFrames.gaveUp(id) && ask.test?.state === 'fail' && text != null && !claimsTests(text);
              // testy v tomhle zadání už pouštěl a kód pak ještě změnil: v DeepSWE takhle skončilo asi 7 ze 108 veřejných běhů OpenCode, většina neúspěšně (1. 1. 2027)
              if (ask) ask.unproven = text != null && !!ask.code && !ask.test && (claimsTests(text) || wantsTests(webTurn.get(id)?.text || userSaid.get(id)) || (!!ask.tested && process.env.CZEK_STALE_TESTS !== '0'));
              if (ask) ask.unrun = text != null && !ask.unproven && !ask.reviewed ? unrun(ask, webTurn.get(id)?.text || userSaid.get(id), ctx?.directory) : [];
              if (ask) ask.missing = text != null && !ask.named && ask.tool ? missingOutputs(webTurn.get(id)?.text || userSaid.get(id), ctx?.directory, { since: webTurn.get(id)?.at }) : [];
              if (ask) ask.spec = text != null && !!ask.code && !ask.reviewed && specNamed(webTurn.get(id)?.text || userSaid.get(id), ctx?.directory);
              const review = text != null && REVIEW && (reviewDue(ask) || ruleDue(id, ask)), finishRest = () => finishContract(id, la, ask).catch(() => false).then((sent) => { if (!sent) finishWeb(id, la); });
              if (review) finishReview(id, la, ask, see).then((sent) => { if (!sent) { if (see) { skipReview(id); autoContinue(id, { ...la, deskText: see }, 'desktop'); } else finishRest(); } });
              else if (see) { skipReview(id); autoContinue(id, { ...la, deskText: see }, 'desktop'); } else finishRest();
            }
          }
          // Falešné přetečení (IT 12): kompresi guard podstoupil, ale syntetickou zprávu „media attachments“
          // vypnul (hook experimental.compaction.autocontinue výše — dočasný limit poskytovatele). Pokud relace
          // zůstala stát bez toho, že by model po kompresi reálně odpověděl (marker smaže message.updated níže),
          // OpenCode sám nepokračuje → guard pošle pokračování se shrnutím (autoContinue sám hlídá max 2×/10 min).
          const cb = compactionBlocked.get(id);
          if (cb && Date.now() - cb < 600000 && !overflowIdle && continued.get(id) === contBefore) {
            compactionBlocked.delete(id);
            autoContinue(id, la || {}, 'compaction');
          }
          partsOf.delete(id);
        }
        if (st?.type === 'idle' && toCompact.has(id)) {
          const body = toCompact.get(id);
          toCompact.delete(id);
          const now = Date.now();
          const recent = (compacted.get(id) || []).filter((t) => now - t < 600000);
          if (recent.length < 2) {
            compacted.set(id, [...recent, now]);
            glog('compact', `spouštím zkrácení kontextu relace ${id} (auto, pak pokračuje sama)`, { session: id, ...body });
            // až po doběhnutí obsluhy události (relace musí být opravdu volná)
            setTimeout(() => { ctx?.client?.session?.summarize({ path: { id }, body: { ...body, auto: true } }).catch((e) => glog('compact-error', `zkrácení relace ${id} selhalo: ${e?.message || e}`, { session: id })); }, 300);
          } else glog('compact-skip', `zkrácení relace ${id} přeskočeno: už 2× za 10 min`, { session: id });
        }
        if (st?.type !== 'retry') { if (st?.type === 'idle') aborted.delete(id); return; }
        // opakování na Zen (limit free modelů je na IP a hodiny, čekání nepomůže) → hned zastavit a jít na tier Max
        if (id && lastAsst.get(id)?.providerID === 'opencode' && !zenAborted.has(id)) {
          zenAborted.add(id);
          const route = nativeRoute.get(id);
          if (route) nativeTiers.failed(route.modelID, String(st.message || ''));
          if (st.action?.reason === 'free_tier_limit' || FREE_LIMIT.test(String(st.message || ''))) zenSpent(Number(st.next) || 0);
          glog('zen-retry-abort', `relace ${id}: Zen opakuje (${st.message}) → zastavuji a pokračuji na ${(route?.fallback || ZEN_FALLBACK).modelID}`, { session: id, attempt: st.attempt, message: st.message });
          if (!zenFail.has(id)) zenFail.set(id, String(st.message || 'retry').slice(0, 200));
          try { await ctx?.client?.session?.abort({ path: { id } }); } catch (e) { glog('retry-abort-error', `zastavení relace ${id} selhalo: ${e?.message || e}`, { session: id }); }
          return;
        }
        const paidEmpty = /token quota is not enough|czek_paid_balance|token remain quota|insufficient.{0,24}(?:balance|funds)|paid api balance|nedostatečný zůstatek/i.test(String(st.message || ''));
        if (paidEmpty && id && !aborted.has(id)) {
          aborted.add(id);
          glog('retry-abort', `relace ${id}: vyčerpaný zůstatek placeného API – zastavuji bez opakování; důvod: ${st.message}`, { session: id, attempt: st.attempt, message: st.message, paidBalance: true });
          try { await ctx?.client?.session?.abort({ path: { id } }); } catch (e) { glog('retry-abort-error', `zastavení relace ${id} selhalo: ${e?.message || e}`, { session: id }); }
          return;
        }
        if (maxRetries > 0 && st.attempt >= maxRetries && id && !aborted.has(id)) {
          aborted.add(id);
          glog('retry-abort', `relace ${id}: pokus ${st.attempt} – zastavuji nekonečné opakování; důvod chyby: ${st.message}`, { session: id, attempt: st.attempt, message: st.message });
          try { await ctx?.client?.session?.abort({ path: { id } }); } catch (e) { glog('retry-abort-error', `zastavení relace ${id} selhalo: ${e?.message || e}`, { session: id }); }
          scheduleRetryResume(id, st.message);
        }
        return;
      }
      if (event?.type !== 'message.part.updated') return;
      let p = event.properties?.part;
      snaps?.part(p);
      // text a uvažování poslední odpovědi (kvůli TOOL_AS_TEXT); text celý kvůli stránce vypsané do chatu (rescue.mjs)
      if (p?.sessionID && p.messageID && (p.type === 'text' || p.type === 'reasoning' || p.type === 'tool')) {
        let rec = partsOf.get(p.sessionID);
        if (!rec || rec.messageID !== p.messageID) { rec = { messageID: p.messageID, texts: new Map(), tool: false }; partsOf.set(p.sessionID, rec); }
        // „od února stojí víkend 320“ není rozkaz, ale model kvůli tomu mění kód → je to úkol
        if (p.type === 'tool') { rec.tool = true; for (const a of new Set([askOf.get(p.sessionID), askOf.get(rootOf(p.sessionID))])) if (a) { a.tool = true; if (p.state?.status === 'completed') { (a.calls ??= new Set()).add(p.callID); if (WRITES.test(p.tool)) { a.wrote = true; (a.writes ??= new Set()).add(p.callID); if (p.tool === 'write' && p.state.metadata?.exists === false) wroteFile(a, p.state.input?.filePath); /* jen nový program, oprava modulu ne */ if (isCode(p.state.input?.filePath)) { a.test = null; a.code = true; a.action = true; } } else if (p.tool === 'bash') { ranCommand(a, p.state.input?.command); if (a.test && editsCode(p.state.input?.command)) a.test = null; const t = testRun(p.state.input?.command, p.state.output, p.state.metadata?.exit); if (t !== undefined) { if (t) a.tested = true; if (t || a.test?.state !== 'ok') a.test = t; /* uříznutý výpis (| tail -5) už doložený výsledek neruší */ if (t?.state === 'ok' && t.n) okTests.set(p.sessionID + '|' + t.what, t.n); } } } } }
        else if (typeof p.text === 'string') rec.texts.set(p.id, p.text.slice(p.type === 'text' ? -300000 : -4000));
        if (partsOf.size > 200) partsOf.delete(partsOf.keys().next().value);
      }
      if (p?.sessionID && p.type === 'tool' && p.callID) {
        const w = zenWatch.get(p.sessionID);
        if (p.state?.status === 'running') {
          if (w) { w.tools.add(p.callID); if (w.timer) { clearTimeout(w.timer); w.timer = null; } }
        } else if (w && (p.state?.status === 'completed' || p.state?.status === 'error')) {
          w.tools.delete(p.callID);
          armZenWatch(p.sessionID);
        }
      }
      // OpenCode si uložil argumenty se zdvojenými $ (stav běžícího nástroje) → v historii vrátit text modelu
      const d = p?.type === 'tool' && /^(?:completed|error)$/.test(p.state?.status) ? dollars.get(pendingKey(p.sessionID, p.callID)) : null;
      if (d) {
        dollars.delete(pendingKey(p.sessionID, p.callID));
        if (p.state.input?.newString === d.to) {
          p = { ...p, state: { ...p.state, input: { ...p.state.input, newString: d.from } } };
          await savePart(ctx)(p).catch((e) => glog('edit-dollar-error', `text editu v historii se nepovedlo vrátit: ${e?.message || e}`, { session: p.sessionID }));
        }
      }
      if (p?.type === 'tool' && p.state?.status === 'error') order.end(p.sessionID || event.properties?.sessionID, p.callID);
      if (!p || p.type !== 'tool' || p.state?.status !== 'error' || failedSeen.has(p.callID)) return;
      failedSeen.add(p.callID);
      if (failedSeen.size > 500) failedSeen.delete(failedSeen.values().next().value);
      const key = pendingKey(p.sessionID || event.properties?.sessionID, p.callID);
      const args = p.state.input ?? pending.get(key)?.args;
      pending.delete(key);
      glog('tool-fail', `nástroj ${p.tool} selhal (započítáno): ${p.state.error}`, { session: p.sessionID, tool: p.tool, args, error: p.state.error });
      guardOf(p.sessionID || event.properties?.sessionID, opts, ctx.directory).fail(p.tool, args, p.state.error);
    },
    'shell.env': async (_input, output) => {
      for (const name of ['CZEK_STRATA_LOCAL_KEY', 'CZEK_LOCAL_KEY', 'CZEK_PUTER_CHAT_KEY', 'CZEK_FREE_LLM_ROUTER_KEY', 'CZEK_AGENTS_KEY']) output.env[name] = '';
      for (const [k, v] of Object.entries(SHELL_ENV)) if (output.env[k] == null) output.env[k] = v;
      await withPython3(output.env); // python3 i ve Windows (python.mjs)
    },
  };
  const agents = wrapAgents(hooks, { snaps, directory: ctx?.directory }); agentSaid = agents.said;
  // „vylepšuj dál“: další kolo sám, dokud je co dělat (ongoing.mjs)
  const ongoing = new Ongoing({ send: sendPrompt, isInternal: isInternalPrompt, isContinuation, offFile: path.join(path.dirname(fileURLToPath(import.meta.url)), 'ongoing-off'), child: async (id) => { const s = await ctx?.client?.session?.get({ path: { id } }); return !!(s?.data ?? s)?.parentID; }, log: glog });
  return traceAll(survive(ongoing.wrap(agents.hooks), glog));
};
