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
/** Celá stránka je jedna: nejdřív co a o kolik je lepší, u každého grafu proč, pak tabulka harnessů a jak se měřilo. */
export function comparePage(lang, ctx) {
  const { t, shell, bench, models, har, loops, sit, rules, REPO, dl } = ctx, S = modelStats(models), pc = t(' %', '%'), P = (n) => n + pc, F = facts(ctx), sc = scores(bench, ctx), blob = REPO + '/blob/main/', sec = (n) => `${n}${t(' ', ' ')}s`;
  const UL = { program: t('Nový program nad účetním exportem', 'A new program for an accounting export'), bugfix: t('Oprava šesti chyb', 'Fixing six bugs'), feature: t('Nová funkce', 'A new feature'), repo: t('Úkol v hotovém projektu', 'A task in a finished project') };
  const bar = (who, c, w, text, over = false) => `<div class="mb mb-${c}${over ? ' mb-pres' : ''}"><em>${who}</em><i style="--w:${Math.max(0.004, Math.min(1, w)).toFixed(3)}"></i><b>${text}</b></div>`, pair = (oc, cz) => bar('OpenCode', 'oc', ...oc) + bar('czek-ai', 'cz', ...cz);
  const graf = (items) => `<div class="grafy">${items.map(([h, p, body]) => `<div class="g"><h3>${h}</h3>${p ? `<p>${p}</p>` : ''}${body}</div>`).join('')}</div>`;
  const part = (id, cls, h, lead, body, why) => `<section class="cast ${cls}" id="${id}"><div><div class="hlava-c"><h2>${h}</h2><p>${lead}</p></div>${body}${why ? `<p class="proc"><b>${t('Proč', 'Why')}</b> ${why}</p>` : ''}</div></section>`;
  const sum = (l) => l.reduce((n, r) => n + r.s, 0), faster = Math.round((1 - sum(har.cz) / sum(har.oc)) * 100), avg = (l, u) => Math.round(mean(l.filter((r) => r.u === u), (r) => r.s));
  const src = (f, c, e) => `<a href="${blob}${f}">${t(c, e)}</a>`;

  // 1. stejný model
  const tasks = ['feature', 'bugfix', 'repo'].map((u) => [u, avg(har.oc, u), avg(har.cz, u)]), topT = Math.max(...tasks.map((x) => x[1]));
  const same = part('cas', 'bila', t(`Stejný model, o ${faster} % méně času`, `Same model, ${faster}% less time`), t(`${har.name}, devět dvojic běhů. Všechny testy prošly v obou programech, czek-ai bylo rychlejší v každé dvojici.`, `${har.name}, nine pairs of runs. All tests passed in both programs, czek-ai was faster in every pair.`),
    graf(tasks.map(([u, a, b]) => [UL[u], '', pair([a / topT, sec(a)], [b / topT, sec(b)])])),
    t(`Model čte víc souborů jedním voláním, drobné překlepy v úpravách se opraví bez dalšího kroku a složka se nefotí po každém kroku. ${src('docs/agent/08-guard-nastroje.md', 'Jak to funguje', 'How it works')}`, `The model reads several files in one call, small slips in edits are fixed without another step, and the folder is not snapshotted after every step. ${src('docs/agent/08-guard-nastroje.md', '', 'How it works')} (in Czech)`));

  // 2. když se něco pokazí
  const SIT = [['limit', t('Model má vyčerpaný limit', 'The model ran out of its limit'), t('Nastoupí další model.', 'The next model takes over.')], ['ticho', t('Model přijme dotaz a mlčí', 'The model takes the request and goes silent'), t('Závod pustí druhý model.', 'The race starts a second model.')], ['server', t('Agent spustí server', 'The agent starts a server'), t('Server běží na pozadí, agent pokračuje.', 'The server runs in the background, the agent goes on.')], ['slozka', t('Deset kroků ve velké složce', 'Ten steps in a large folder'), t('20 000 souborů, fotí se jednou za zprávu.', '20,000 files, one snapshot per message.')]].filter(([k]) => sit?.[k]?.oc && sit[k].cz);
  const topS = SIT.length ? Math.max(...SIT.map(([k]) => sit[k].oc.s)) : 1, round = (n) => (n < 10 ? String(n).replace('.', t(',', '.')) : Math.round(n)), val = (r) => (r.ok ? sec(round(r.s)) : r.konec ? t(`chyba po ${sec(Math.round(r.s))}`, `error after ${sec(Math.round(r.s))}`) : t(`${Math.round(r.s / 60)} minut a nic`, `${Math.round(r.s / 60)} minutes, nothing`));
  const trouble = SIT.length ? part('odpoved', 'tmava-c', t('Čas do odpovědi, když se něco pokazí', 'Time to an answer when something goes wrong'), t('Stejné zadání, skutečné OpenCode, napodobený model. Po pěti minutách jsme přestali čekat. V běžné práci přišla odpověď volného modelu v czek-ai obvykle za 3,6 s (medián 237 kroků, 26. až 31. prosince).', 'The same task, the real OpenCode, a simulated model. We stopped waiting after five minutes. In everyday work a free model in czek-ai usually answered in 3.6 s (median of 237 steps, 26 to 31 December).'),
    graf(SIT.map(([k, h, p]) => [h, p, pair([sit[k].oc.s / topS, val(sit[k].oc), !sit[k].oc.ok], [sit[k].cz.s / topS, val(sit[k].cz)])])), t(`Čisté OpenCode zůstává u modelu, který sis vybral, a na příkaz čeká až do limitu dvou minut. ${src('test/bench-situace.js', 'Měřicí skript', 'The script')}`, `Stock OpenCode stays with the model you picked and waits for a command up to its two-minute limit. ${src('test/bench-situace.js', '', 'The script')}`)) : '';

  // 3. smyčky
  const LOOP = [['stejne', t('Stejné čtení dokola', 'The same read again')], ['stridave', t('Dvě čtení na střídačku', 'Two reads in turns')], ['git', t('Tři příkazy gitu dokola', 'Three git commands in a circle')], ['zpet', t('Úprava tam a zpátky', 'An edit there and back')]], topL = Math.max(...Object.values(loops).map((l) => l.oc.volani)), worst = Math.max(...Object.values(loops).map((l) => l.cz.volani));
  const loop = part('smycky', 'seda', t('Zacyklený model zastaví, OpenCode ne', 'It stops a looping model, OpenCode doesn’t'), t('Kolik volání proběhne, než harness zasáhne. Limit 8 minut na každý pokus.', 'How many calls run before the harness steps in. 8-minute limit per attempt.'),
    graf(LOOP.map(([k, h]) => [h, '', pair([loops[k].oc.volani / topL, loops[k].oc.volani + t(', nezastaví', ', never stops'), true], [loops[k].cz.volani / topL, loops[k].cz.volani])])),
    t(`OpenCode porovnává jen volání v jedné zprávě, každý krok je ale nová zpráva. My porovnáváme celý úkol i s výsledky. <a href="https://github.com/anomalyco/opencode/issues/59339">Skutečný případ z OpenCode</a>: 200 volání, 87 minut.`, `OpenCode only compares calls within one message, but every step is a new message. We compare the whole task, results included. <a href="https://github.com/anomalyco/opencode/issues/59339">A real case from OpenCode</a>: 200 calls, 87 minutes.`));

  // 4. trénink
  const R = rules.testu, cells = (l, c) => `<div class="behy5 behy5-${c}" role="img" aria-label="${l.map((n) => `${n}/${R}`).join(', ')}">${l.map((n) => `<span>${Array.from({ length: R }, (_, i) => `<i${R - i <= n ? ' class="ano"' : ''}></i>`).join('')}<small>${n}/${R}</small></span>`).join('')}</div>`, tot = (l) => l.reduce((a, b) => a + b, 0), all = R * rules.s.t.length;
  const train = part('trenink', 'bila', t('Slabší model s naším tréninkem', 'A weaker model with our training'), t(`${rules.model} psal pětkrát tentýž program. Každý sloupec je jeden běh, každé políčko jeden splněný test.`, `${rules.model} wrote the same program five times. Each column is one run, each square one passed test.`),
    `<div class="trenink"><div><h3>${t('Bez pravidel', 'Without the rules')}</h3>${cells(rules.bez.t, 'oc')}<p><b>${tot(rules.bez.t)} ${t('z', 'of')} ${all}</b> ${t(`testů, průměrně ${rules.bez.k} kroků a ${rules.bez.s} s`, `tests, ${rules.bez.k} steps and ${rules.bez.s} s on average`)}</p></div><div><h3>${t('S pravidly', 'With the rules')}</h3>${cells(rules.s.t, 'cz')}<p><b>${tot(rules.s.t)} ${t('z', 'of')} ${all}</b> ${t(`testů, průměrně ${rules.s.k} kroků a ${rules.s.s} s`, `tests, ${rules.s.k} steps and ${rules.s.s} s on average`)}</p></div></div>`,
    t(`Trénink nejsou nové váhy, ale pravidla v harnessu: model se dozví, že příkaz spadl, upozorní ho na neviditelné znaky v datech a nesmaže hotový výsledek. Vyjdou ve verzi 0.15.160. ${src('docs/research/2027-01-01-prepisy/README.md', 'Měření', 'Measurement')}`, `Training is not new weights but rules in the harness: the model learns that a command crashed, gets warned about invisible characters in the data and cannot delete the finished result. They ship in 0.15.160. ${src('docs/research/2027-01-01-prepisy/README.md', '', 'Measurement')}`));

  // 5. víc modelů
  const maxS = Math.max(1, ...S.rows.flatMap((r) => [r.oc.s, r.cz.s])), two = (r, f, x) => pair([f(r.oc), x(r.oc)], [f(r.cz), x(r.cz)]);
  const many = S.rows.length > 1 ? part('modely', 'seda', t('Modely v OpenCode a u nás', 'Models in OpenCode and with us'), t('Čtyři stejné úlohy, oba programy ve stejnou chvíli.', 'The same four tasks, both programs at the same time.'),
    `<div class="mt" role="table" aria-label="${t('Modely', 'Models')}"><div class="mr mr-h" role="row"><span role="columnheader">Model</span><span role="columnheader">${t('Splněné testy', 'Tests passed')}</span><span role="columnheader">${t('Průměrný čas úlohy', 'Average time per task')}</span></div>${[{ name: t('Všechny dohromady', 'All together'), od: t(`${S.n} dvojic běhů`, `${S.n} pairs of runs`), oc: S.oc, cz: S.cz, c: ' mr-s' }, ...S.rows].map((m) => `<div class="mr${m.c || ''}" role="row"><div role="rowheader"><b>${m.name}</b><small>${m.od}</small></div><div role="cell">${two(m, (x) => x.p / 100, (x) => P(x.p))}</div><div role="cell">${two(m, (x) => x.s / maxS, (x) => sec(x.s))}</div></div>`).join('')}</div>`, '') : '';
  const pub = sc.length ? part('benchmarky', 'bila', t('Veřejné benchmarky', 'Public benchmarks'), `${bench.model}. ${t(`czek-ai náš běh (1 pokus), ostatní <a href="${bench.source}">Harness Leaderboard</a> (3 pokusy).`, `czek-ai: our run (1 attempt), others: <a href="${bench.source}">Harness Leaderboard</a> (3 attempts).`)}`, graf(sc.map((x) => [x.name, t(`${x.n} stejných úloh`, `${x.n} identical tasks`), COLS.map((c, i) => [c, x.cells[i]]).filter((y) => y[1]).sort((a, b) => b[1].v - a[1].v).map(([c, v]) => bar(c, c === 'czek-ai' ? 'cz' : 'oc', v.v / 100, P(v.v))).join('')])), '') : '';

  // 6. tabulka a jak se měřilo
  const groups = [['chyby', t('Když model chybuje', 'When a model fails')], ['modely', t('Modely a účty', 'Models and accounts')], ['prace', t('Práce a okno', 'Work and window')]];
  const runs = S.rows.map((m) => `<tbody><tr><th scope="rowgroup" colspan="5">${m.name}</th></tr>${m.runs.map((r) => `<tr><th scope="row">${UL[r.u]}</th>${['oc', 'cz'].map((k) => `<td>${r[k].t}/${r[k].z}</td><td>${sec(r[k].s)}${r[k].cas ? t(', čas vypršel', ', timed out') : ''}</td>`).join('')}</tr>`).join('')}</tbody>`).join('');
  const title = t('Podrobné srovnání', 'Advanced comparison'), L = sit?.limit;
  const top = [[`−${faster}${pc}`, t('času se stejným modelem', 'time with the same model'), 'cas'], ...(L?.cz?.ok && !L.oc.ok ? [[sec(round(L.cz.s)), L.oc.konec ? t(`a po limitu odpoví další model, OpenCode skončí po ${sec(Math.round(L.oc.s))} chybou`, `and after a limit the next model answers, OpenCode ends with an error after ${sec(Math.round(L.oc.s))}`) : t('a po limitu odpoví další model, OpenCode čeká', 'and after a limit the next model answers, OpenCode waits'), 'odpoved']] : []), [String(worst), t(`volání a smyčka končí, OpenCode nezastavil ani po ${topL}`, `calls and the loop ends, OpenCode didn’t stop after ${topL}`), 'smycky'], [`${tot(rules.s.t)}/${all}`, t(`testů splní slabý model s pravidly, bez nich ${tot(rules.bez.t)}`, `tests passed by a weak model with the rules, ${tot(rules.bez.t)} without`), 'trenink']];
  return shell({ kind: 'srovnani', title: title + ' | czek-ai', desc: t(`Stejný model, o ${faster} % méně času než v čistém OpenCode. Naměřené časy, smyčky a srovnání ${COLS.length} harnessů.`, `Same model, ${faster}% less time than in stock OpenCode. Measured times, loops and ${COLS.length} harnesses compared.`), css: ['srovnani.css'], js: [], main: `<main id="obsah">
<section class="uvod-s"><div><h1>${t('Čisté OpenCode proti czek-ai', 'Stock OpenCode against czek-ai')}</h1><p>${t('Model je stejný. Rozdíl dělá harness kolem něj.', 'The model is the same. The harness around it makes the difference.')}</p>
  <ul>${top.map(([n, x, id]) => `<li><a href="#${id}"><b>${n}</b><span>${x}</span></a></li>`).join('')}</ul></div></section>
${[same, trouble, loop, train, many, pub].filter(Boolean).join('\n')}
<section class="srovnani harnessy" id="harnessy"><div><h2>${t('A ostatní harnessy', 'And the other harnesses')}</h2>
  <div class="posuv" tabindex="0" role="region" aria-label="${t('Srovnání harnessů', 'Harness comparison')}"><table>${head}${groups.map(([g, n]) => `<tbody><tr class="sk-nazev"><th scope="rowgroup" colspan="${COLS.length + 1}">${n}</th></tr>${F.filter((r) => r[0] === g).map((r) => line(r.slice(2))).join('')}</tbody>`).join('')}</table></div>
  <p class="pozn">${t(`Podle zdrojáků a dokumentace z 1. 1. 2027. <a href="${blob}docs/research/2026-12-31-harness-open/README.md">Doklad ke každému políčku</a>`, `According to source code and documentation, 1 January 2027. <a href="${blob}docs/research/2026-12-31-harness-open/README.md">Evidence for every cell</a> (in Czech)`)}</p></div></section>
<section class="cast seda" id="mereni"><div><div class="hlava-c"><h2>${t('Jak jsme měřili', 'How we measured')}</h2></div><ul class="jak"><li>${t('Všechno jsou naše vlastní měření na jednom počítači s Windows 11, s malým počtem běhů.', 'All of this is our own measurement on one Windows 11 computer, with a small number of runs.')}</li><li>${t('Oba programy běžely jako na čistém počítači, se stejným modelem a stejným zadáním. Závod modelů byl u úloh vypnutý.', 'Both programs ran as on a clean computer, with the same model and the same task. The model race was off for the tasks.')}</li><li>${t('Silné modely splní úlohy v obou programech, rozdíl je v čase. U slabších pomáhají pravidla i s výsledkem.', 'Strong models finish the tasks in both programs, the difference is time. With weaker ones the rules also help the result.')}</li><li><a href="${REPO}/tree/main/docs/research">${t('Zadání, skripty a všechny výsledky', 'Tasks, scripts and all results')}</a></li></ul>
  ${runs ? `<details class="behy-vse"><summary>${t('Každý běh zvlášť', 'Every run')}</summary><div class="posuv" tabindex="0" role="region" aria-label="${t('Všechny běhy', 'All runs')}"><table class="tb"><thead><tr><td></td><th scope="col" colspan="2">OpenCode</th><th scope="col" colspan="2">czek-ai</th></tr></thead>${runs}</table></div></details>` : ''}
  <p class="uvod-start">${dl}</p></div></section>
</main>` });
}
