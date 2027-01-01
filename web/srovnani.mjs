// Podrobné srovnání (/srovnani/, /en/comparison/) a tabulka „Proti ostatním“ na úvodní stránce. Každé políčko má doklad v docs/research/2026-12-31-harness-open/README.md,
// modely jsou z vlastního měření (web/modely.mjs → modely.json, docs/research/2027-01-01-modely), skóre z web/benchmark.mjs.
export const COLS = ['czek-ai', 'OpenCode', 'Codex', 'T3 Code', 'Oppi', 'DeepSeek Harness', 'Qwen Code'];

/** Řádky: [skupina, je i na úvodní stránce, název, czek-ai, OpenCode, Codex, T3 Code, Oppi, DeepSeek Harness, Qwen Code] */
export function facts({ t, online }) {
  const yes = t('Ano', 'Yes'), no = t('Ne', 'No'), A = `<svg class="fajfka" viewBox="0 0 24 18" role="img" aria-label="${yes}"><path d="M2 9.5 8.5 16 22 2"/></svg>`, N = `<span class="pomlcka" role="img" aria-label="${no}"></span>`;
  const agent = t('podle agenta', 'up to the agent'), waits = t('čeká', 'waits'), hand = t('ručně', 'by hand'), goes = t('nezastaví', 'doesn’t stop'), next = t('další model', 'next model'), all3 = 'Win, Mac, Linux', win = t('okno, terminál, web', 'window, terminal, web');
  return [
    ['chyby', 1, t('Zacyklený model', 'Looping model'), t('do 29 volání', 'within 29 calls'), goes, goes, agent, goes, t('připomene', 'reminds'), t('po 1 000 voláních', 'after 1,000 calls')],
    ['chyby', 1, t('Model na limitu', 'Model at its limit'), next, waits, waits, agent, waits, waits, next],
    ['chyby', 1, t('Závod modelů', 'Model race'), A, N, N, N, N, N, N],
    ['chyby', 0, t('Kontrola po úpravě kódu', 'Code check after an edit'), t('automaticky', 'automatic'), t('po zapnutí LSP', 'if LSP is turned on'), N, agent, N, N, t('po nastavení LSP', 'if LSP is set up')],
    ['modely', 1, t('Modely bez účtu', 'Without an account'), A, A, N, N, N, N, N],
    ['modely', 1, t('Předplatné', 'Your plan'), 'Claude, ChatGPT, Gemini', 'Claude, ChatGPT, Copilot, Go', 'ChatGPT', 'Claude, ChatGPT, Gemini', 'ChatGPT, Copilot, Gemini', N, 'Qwen'],
    ['modely', 1, 'Local model', 'Strata / Ollama', 'Ollama', 'Ollama', agent, hand, hand, hand],
    ['modely', 0, t('Stažení local modelu', 'Local model download'), t('jedním tlačítkem', 'one button'), N, N, N, N, N, N],
    ['modely', 0, t('Jedno zadání víc modelům', 'One task, several models'), A, N, N, A, N, N, t('pokusně', 'experimental')],
    ['prace', 1, t('Prohlížeč u chatu', 'Built-in browser'), A, A, A, A, N, N, N],
    ['prace', 0, t('Podagenti', 'Subagents'), A, A, A, A, N, A, A],
    ['prace', 0, t('Režim plánu', 'Plan mode'), A, A, A, A, N, A, A],
    ['prace', 0, t('Opakované úlohy', 'Scheduled tasks'), A, N, A, A, N, A, t('do zavření', 'until you quit')],
    ['prace', 0, t('Kopie projektu (worktree)', 'Project copies (worktree)'), A, A, A, A, N, t('pokusně', 'experimental'), A],
    ['prace', 0, t('Kde se ovládá', 'Where you use it'), t('okno', 'window'), win, win, t('okno, web, telefon', 'window, web, phone'), t('terminál', 'terminal'), win, win],
    ['prace', 1, t('Běží na', 'Runs on'), 'Windows', all3, all3, all3 + t(', telefon', ', phone'), all3, all3, all3],
    ['prace', 0, t('Licence', 'Licence'), 'MIT', 'MIT', 'Apache 2.0', 'MIT', 'Apache 2.0', 'MIT', 'Apache 2.0'],
  ];
}
/** Skóre až s naším číslem ze stejných úloh a modelu (bench.czek); bez něj by u nás bylo prázdné políčko. */
export function scores(bench, { t }) {
  const ids = ['czek', 'opencode', 'codex', null, 'oppi', 'deepseek-harness', 'qwen-code'];
  return [['Terminal-Bench', 'terminal-bench-2.1'], ['DeepSWE', 'deep-swe']].filter(([, b]) => typeof bench.czek?.[b] === 'number').map(([name, b]) => { const s = { ...bench.scores[b], czek: bench.czek[b] }, round = (k) => Math.round(s[k]), top = Math.max(...ids.filter(Boolean).map(round)); return { name, n: bench.tasks[b], cells: ids.map((k) => (k ? { v: round(k), top: round(k) === top } : null)), html: [name, ...ids.map((k) => { if (!k) return t('podle agenta', 'up to the agent'); const n = round(k) + t(' %', '%'); return round(k) === top ? `<b>${n}</b>` : n; })] }; });
}
const head = `<thead><tr><td></td>${COLS.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead>`, line = ([h, ...c]) => `<tr><th scope="row">${h}</th>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`;
export const homeTable = (ctx, bench) => `<div class="posuv" tabindex="0" role="region" aria-label="${ctx.t('Srovnání', 'Comparison')}"><table>${head}<tbody>${[...scores(bench, ctx).map((x) => x.html), ...facts(ctx).filter((r) => r[1]).map((r) => r.slice(2))].map(line).join('')}</tbody></table></div>`;

const mean = (l, f) => l.reduce((n, x) => n + f(x), 0) / l.length;
export function modelStats(M) {
  const rows = M.models.map((m) => { const of = (k) => ({ p: Math.round(100 * mean(m.runs, (r) => r[k].t / r[k].z)), s: Math.round(mean(m.runs, (r) => r[k].s)), full: m.runs.filter((r) => r[k].t === r[k].z).length }); return { ...m, oc: of('oc'), cz: of('cz') }; }).sort((a, b) => b.cz.p - a.cz.p || a.cz.s - b.cz.s);
  const runs = M.models.flatMap((m) => m.runs), sum = (k) => ({ p: Math.round(100 * mean(runs, (r) => r[k].t / r[k].z)), s: Math.round(mean(runs, (r) => r[k].s)), full: runs.filter((r) => r[k].t === r[k].z).length }); return { rows, n: runs.length, oc: runs.length ? sum('oc') : null, cz: runs.length ? sum('cz') : null };
}
export function comparePage(lang, ctx) {
  const { t, shell, bench, models, REPO } = ctx, en = lang === 'en', S = modelStats(models), pc = t(' %', '%'), P = (n) => n + pc, F = facts(ctx), sc = scores(bench, ctx), max = Math.max(...S.rows.flatMap((r) => [r.oc.s, r.cz.s]));
  const UL = { program: t('Nový program nad účetním exportem', 'A new program for an accounting export'), bugfix: t('Oprava šesti chyb', 'Fixing six bugs'), feature: t('Tři nové moduly', 'Three new modules'), repo: t('Úkol v hotovém projektu', 'A task in a finished project') };
  const bar = (who, c, w, text) => `<div class="mb mb-${c}"><em>${who}</em><i style="--w:${w.toFixed(3)}"></i><b>${text}</b></div>`, two = (r, f, txt) => bar('OpenCode', 'oc', f(r.oc), txt(r.oc)) + bar('czek-ai', 'cz', f(r.cz), txt(r.cz));
  const runs = S.rows.map((m) => `<tbody><tr><th scope="rowgroup" colspan="5">${m.name}</th></tr>${m.runs.map((r) => `<tr><th scope="row">${UL[r.u]}</th>${['oc', 'cz'].map((k) => `<td>${r[k].t}/${r[k].z}</td><td>${r[k].s} s${r[k].cas ? t(', čas vypršel', ', timed out') : ''}</td>`).join('')}</tr>`).join('')}</tbody>`).join('');
  const groups = [['chyby', t('Když model chybuje', 'When a model fails')], ['modely', t('Modely a účty', 'Models and accounts')], ['prace', t('Práce a okno', 'Work and window')]];
  const title = t('Podrobné srovnání', 'Advanced comparison'), h1 = `<h1>${title}</h1>`, few = (n) => t(`${n} ${n < 5 ? 'modely' : 'modelů'}`, `${n} models`);
  return shell({ kind: 'srovnani', title: title + ' | czek-ai', desc: S.n ? t(`Stejné open modely v OpenCode a v czek-ai na stejných úlohách a srovnání ${COLS.length} harnessů.`, `The same open models in OpenCode and in czek-ai on the same tasks, and ${COLS.length} harnesses compared.`) : t(`Srovnání ${COLS.length} harnessů pro open modely.`, `${COLS.length} harnesses for open models compared.`), css: ['srovnani.css'], js: ['srovnani.js'], main: `<main id="obsah">
${S.n ? `<section class="modely"><div>
  ${h1}
  <div class="modely-uvod"><h2>${t('Stejný model v OpenCode a v czek-ai', 'The same model in OpenCode and in czek-ai')}</h2><p>${t('Model zůstává stejný. czek-ai mu přidá postupy, kontroly a opravy jeho chyb.', 'The model stays the same. czek-ai adds workflows, checks and fixes for its mistakes.')}</p></div>
  <div class="mt" role="table" aria-label="${t('Modely', 'Models')}"><div class="mr mr-h" role="row"><span role="columnheader">${t('Model', 'Model')}</span><span role="columnheader">${t('Splněné testy', 'Tests passed')}</span><span role="columnheader">${t('Průměrný čas úlohy', 'Average time per task')}</span></div>
  <div class="mr mr-s" role="row"><div role="rowheader"><b>${t('Všechny dohromady', 'All together')}</b><small>${t(`${S.n} dvojic běhů`, `${S.n} pairs of runs`)}</small></div><div role="cell">${two(S, (x) => x.p / 100, (x) => P(x.p))}</div><div role="cell">${two(S, (x) => x.s / max, (x) => x.s + ' s')}</div></div>
  ${S.rows.map((m) => `<div class="mr" role="row"><div role="rowheader"><b>${m.name}</b><small>${m.od}</small></div><div role="cell">${two(m, (x) => x.p / 100, (x) => P(x.p))}</div><div role="cell">${two(m, (x) => x.s / max, (x) => x.s + ' s')}</div></div>`).join('\n  ')}</div>
  <details class="behy-vse"><summary>${t('Každý běh zvlášť a jak jsme měřili', 'Every run and how we measured')}</summary>
    <p>${t(`Čtyři úlohy, ${few(S.rows.length)}. Oba programy běžely ve stejnou chvíli, každý nejvýš 8 minut, czek-ai z hlavní větve k 1. 1. 2027. Výsledek hodnotí testy, které model předem nevidí nebo nesmí měnit. Závod modelů byl vypnutý. Je to naše vlastní měření na malém počtu běhů.`, `Four tasks, ${few(S.rows.length)}. Both programs ran at the same time, 8 minutes at most, czek-ai from the main branch as of 1 January 2027. The result is judged by tests the model either cannot see or must not change. The model race was off. This is our own measurement with a small number of runs.`)} <a href="${REPO}/tree/main/docs/research/2027-01-01-modely">${t('Zadání, skripty a data', 'Tasks, scripts and data')}</a></p>
    <div class="posuv" tabindex="0" role="region" aria-label="${t('Všechny běhy', 'All runs')}"><table class="tb"><thead><tr><td></td><th scope="col" colspan="2">OpenCode</th><th scope="col" colspan="2">czek-ai</th></tr></thead>${runs}</table></div></details>
</div></section>` : ''}
${sc.length ? `<section class="skore"><div><h2>${t('Veřejné benchmarky', 'Public benchmarks')}</h2><div class="sk">${sc.map((x) => `<div><h3>${x.name}</h3>${COLS.map((c, i) => [c, x.cells[i]]).filter((y) => y[1]).sort((a, b) => b[1].v - a[1].v).map(([c, v]) => bar(c, c === 'czek-ai' ? 'cz' : 'oc', v.v / 100, P(v.v))).join('')}<p>${t(`${x.n} stejných úloh`, `${x.n} identical tasks`)}</p></div>`).join('')}</div>
  <p class="pozn">${bench.model}. ${t(`czek-ai náš běh (1 pokus), ostatní <a href="${bench.source}">Harness Leaderboard</a> (3 pokusy).`, `czek-ai: our run (1 attempt), others: <a href="${bench.source}">Harness Leaderboard</a> (3 attempts).`)}</p></div></section>` : ''}
<section class="srovnani harnessy" id="harnessy"><div>
  ${S.n ? '' : h1}
  <div class="hlava-h"><h2>${t('Harness proti harnessu', 'Harness against harness')}</h2><div class="volby" role="group" aria-label="${t('Co porovnat', 'What to compare')}" hidden>${groups.map(([g, n], i) => `<button type="button" data-skupina="${g}" aria-pressed="${!i}">${n}</button>`).join('')}</div></div>
  <div class="posuv" tabindex="0" role="region" aria-label="${t('Srovnání harnessů', 'Harness comparison')}"><table>${head}${groups.map(([g, n]) => `<tbody data-skupina="${g}"><tr class="sk-nazev"><th scope="rowgroup" colspan="${COLS.length + 1}">${n}</th></tr>${F.filter((r) => r[0] === g).map((r) => line(r.slice(2))).join('')}</tbody>`).join('')}</table></div>
  <p class="pozn">${t(`Podle zdrojáků a dokumentace z 1. 1. 2027. <a href="${REPO}/blob/main/docs/research/2026-12-31-harness-open/README.md">Doklad ke každému políčku</a>`, `According to source code and documentation, 1 January 2027. <a href="${REPO}/blob/main/docs/research/2026-12-31-harness-open/README.md">Evidence for every cell</a> (in Czech)`)}</p>
</div></section>
</main>` });
}
