'use strict';
// Test: adaptér AI Horde (src/horde) – výběr šablony promptu podle modelu,
// skládání promptu se zkrácením historie na rozpočet kontextu workeru a
// oddělení uvažování <think>…</think> od odpovědi. Čisté funkce, bez sítě.
const { templateFor, buildPrompt, splitThink } = require('../src/horde');

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log(`FAIL ${what}`); } };
const eq = (got, want, what) => { if (got !== want) { fails++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };

// ---- šablona podle jména modelu ----
eq(templateFor('Meta-Llama-3-70B-Instruct'), 'llama3', 'llama 3 → llama3');
eq(templateFor('L3-8B-Stheno'), 'llama3', 'l3- → llama3');
eq(templateFor('gemma-2-9b-it'), 'gemma', 'gemma → gemma');
eq(templateFor('phi-3-mini-4k'), 'phi3', 'phi-3 → phi3');
eq(templateFor('phi3'), 'phi3', 'phi3 → phi3');
eq(templateFor('mistral-7b-instruct'), 'chatml', 'ostatní → chatml');
eq(templateFor('Qwen2.5-Coder-32B'), 'chatml', 'qwen → chatml');

// ---- chatml: system + user, otevření asistentem ----
{
  const { prompt, stop } = buildPrompt('mistral-7b', [
    { role: 'system', content: 'Jsi nápomocný.' },
    { role: 'user', content: 'Ahoj' },
  ], 4096, 512);
  eq(prompt, '<|im_start|>system\nJsi nápomocný.<|im_end|>\n<|im_start|>user\nAhoj<|im_end|>\n<|im_start|>assistant\n', 'chatml přesné skládání');
  ok(stop.includes('<|im_end|>'), 'chatml stop sekvence');
}

// ---- llama3: begin_of_text + header id ----
{
  const { prompt } = buildPrompt('Meta-Llama-3-8B', [{ role: 'user', content: 'Hi' }], 4096, 512);
  ok(prompt.startsWith('<|begin_of_text|>'), 'llama3 begin');
  ok(prompt.includes('<|start_header_id|>user<|end_header_id|>\n\nHi<|eot_id|>'), 'llama3 user turn');
  ok(prompt.endsWith('<|start_header_id|>assistant<|end_header_id|>\n\n'), 'llama3 open');
}

// ---- gemma: bez role system, splyne s první uživatelskou zprávou ----
{
  const { prompt } = buildPrompt('gemma-2-9b', [
    { role: 'system', content: 'SYS' },
    { role: 'user', content: 'USR' },
  ], 4096, 512);
  ok(!prompt.includes('system'), 'gemma nemá system turn');
  ok(prompt.includes('<start_of_turn>user\nSYS\n\nUSR<end_of_turn>'), 'gemma system přilepen k uživateli');
  ok(prompt.endsWith('<start_of_turn>model\n'), 'gemma open');
}

// ---- zkrácení historie na rozpočet: drží se nejnovější zprávy ----
{
  // rozpočet = max(256, 512-64-64) = 384 tokenů ≈ 1267 znaků; tři zprávy po ~182 tokenech
  const { prompt } = buildPrompt('mistral-7b', [
    { role: 'user', content: 'a'.repeat(600) },
    { role: 'user', content: 'b'.repeat(600) },
    { role: 'user', content: 'c'.repeat(600) },
  ], 512, 64);
  ok(prompt.includes('c'.repeat(50)), 'nejnovější zpráva zachována celá');
  ok(!prompt.includes('b'.repeat(50)), 'prostřední zpráva vyhozena');
  ok(!prompt.includes('a'.repeat(50)), 'nejstarší zpráva vyhozena');
}

// ---- poslední zpráva je delší než rozpočet → zkrátí na konec, prompt neselže ----
{
  const big = 'HEAD' + 'x'.repeat(4996) + 'TAIL'; // ~1517 tokenů > rozpočet 298
  const { prompt } = buildPrompt('mistral-7b', [{ role: 'user', content: big }], 512, 150);
  ok(prompt.length < big.length, 'zkrácený prompt kratší než vstup');
  ok(prompt.includes('TAIL'), 'konec poslední zprávy zachován');
  ok(!prompt.includes('HEAD'), 'počátek přebytečné zprávy zahozen');
  ok(prompt.endsWith('<|im_start|>assistant\n'), 'prompt končí otevřením asistenta');
}

// ---- role tool → user (Horde nemá tool zprávy) ----
{
  const { prompt } = buildPrompt('mistral-7b', [{ role: 'tool', content: 'výsledek' }], 4096, 512);
  ok(prompt.includes('<|im_start|>user\nvýsledek<|im_end|>'), 'tool zpráva jako user');
}

// ---- splitThink: uvažování odděleně od odpovědi ----
eq(splitThink('<think>přemýšlím</think>hotovo').content, 'hotovo', 'splitThink content');
eq(splitThink('<think>přemýšlím</think>hotovo').reasoning, 'přemýšlím', 'splitThink reasoning');
eq(splitThink('prostá odpověď').content, 'prostá odpověď', 'bez tagů → vše content');
eq(splitThink('prostá odpověď').reasoning, '', 'bez tagů → prázdné reasoning');
{
  const r = splitThink('<think>a</think>b<think>c</think>d');
  eq(r.content, 'bd', 'více bloků: content');
  eq(r.reasoning, 'ac', 'více bloků: reasoning');
}
eq(splitThink('').content, '', 'prázdný vstup');
eq(splitThink(null).content, '', 'null vstup');

console.log(fails ? `horde FAILED (${fails})` : 'horde OK (7 šablon, chatml/llama3/gemma skládání, zkrácení kontextu, tool→user, splitThink)');
process.exit(fails ? 1 : 0);