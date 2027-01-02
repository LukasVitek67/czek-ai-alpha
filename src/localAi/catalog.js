'use strict';
// Které modely lokální AI nabízí a jestli se do počítače vejdou. Přesné soubory: files.json (tools/local-models.mjs).
const FILES = require('./files.json');
const GB = 1024 ** 3;

/**
 * rank   = jak dobře zvládá práci agenta (změřeno, docs/research/2026-12-31-lokalni-ai), vyšší je lepší
 * active = kolik GB se čte na jedno slovo (u modelu s experty jen jejich část) → odhad rychlosti
 * kv     = MB paměti na 1 000 tokenů kontextu, max = nejdelší kontext, který nabízíme
 * weak   = na opravu projektu nestačí, hodí se na otázky; nedoporučuje se nikdy
 * helper = pomocník: dělá výzkum pro ostatní modely, pro chat se nedoporučí
 * main   = kolik GB musí být v paměti (Qwen4 má navíc tabulku 11 GB, ze které se čte po řádcích rovnou z disku); bez údaje celý soubor
 * moe    = GB volné RAM pro experty, když se model nevejde na kartu a ta si bere jen ty, co zrovna potřebuje
 */
const MODELS = [
  { id: 'qwen4-35b', name: 'Qwen4 35B', rank: 5, active: 2.6, kv: 32, max: 262144, main: 19.1, moe: 23, mtp: 2, temp: { temp: 1, 'top-p': 0.95, 'top-k': 20, 'min-p': 0 } },
  { id: 'minicpm5-15b', name: 'MiniCPM5 15B', rank: 2.5, active: 1.8, kv: 40, max: 131072, moe: 9, temp: { temp: 0.7, 'top-p': 0.95, 'min-p': 0 } },
  { id: 'ornith-9b', name: 'Ornith 1.5 9B', rank: 3, active: 5.8, kv: 32, max: 131072, temp: { temp: 0.6, 'top-p': 0.95, 'top-k': 20, 'min-p': 0 } },
  // výzkumník pro ostatní modely (research.js): do chatu jde vybrat taky, ale nedoporučí se, na práci v souborech trénovaný není
  { id: 'ajax-9b', name: 'Ajax 9B', rank: 2, helper: true, active: 5.8, kv: 32, max: 131072, mtp: 3, temp: { temp: 1, 'top-p': 0.95 } },
  { id: 'qwen3.5-4b', name: 'Qwen3.5 4B', rank: 1, weak: true, active: 2.8, kv: 24, max: 131072, mtp: 3, temp: { temp: 0.6, 'top-p': 0.95, 'top-k': 20, 'min-p': 0 } },
];
const CONTEXTS = [16384, 32768, 65536, 131072, 262144];
const sizeOf = (files) => files.reduce((n, f) => n + f.size, 0) / GB;

/** Vlastní i nabízené modely ve stejném tvaru: { id, name, size (GB), files, repo, rev, … } */
const withFiles = (m) => ({ ...m, ...(FILES.models[m.id] || {}), size: sizeOf(FILES.models[m.id]?.files || []) });
const list = () => MODELS.map(withFiles).filter((m) => m.files?.length);

const OVERHEAD = 0.6; // výpočetní bloky motoru
const SYSTEM = 4.5; // Windows, appka a prohlížeč
const need = (m, ctx) => (m.main || m.size) + (m.kv || 40) * ctx / 1000 / 1024 + OVERHEAD;

/**
 * Vejde se model? { ok, where: 'gpu'|'split'|'shared'|'cpu', context, speed (odhad tokenů/s), why, needGb }
 * gpu = celý v paměti karty, split = zbytek v RAM, shared = grafika v procesoru, cpu = bez grafiky.
 */
function fit(m, hw, { have = false, device = 'auto' } = {}) {
  const ram = Math.max(0, hw.ramGb - SYSTEM), card = device === 'cpu' ? null : hw.gpus.find((g) => !g.shared), igpu = device === 'cpu' ? null : hw.gpus.find((g) => g.shared), vram = card ? card.gb - 0.8 : 0;
  const base = Math.min(32768, m.max || 32768), low = need(m, 16384);
  const best = (room) => [...CONTEXTS].reverse().find((c) => c <= (m.max || 131072) && need(m, c) <= room) || null;
  const disk = have || hw.diskGb === null || hw.diskGb >= Math.ceil(m.size + 2);
  const no = (why, gb) => ({ ok: false, where: null, context: base, speed: 0, why, needGb: Math.ceil(gb) });
  if (!disk) return no('disk', m.size + 2);
  const onCard = card && Math.min(131072, best(vram) || 0);
  if (onCard >= base) return { ok: true, where: 'gpu', context: onCard, speed: Math.min(200, 300 / m.active) };
  if (card && m.moe && vram >= 5 && ram >= m.moe) return { ok: true, where: 'split', context: Math.min(131072, m.max || 131072), speed: 60 };
  if (card && !m.moe && vram >= (m.main || m.size) / 2 && best(vram + ram) >= base) return { ok: true, where: 'split', context: base, speed: 90 / m.active };
  if (onCard) return { ok: true, where: 'gpu', context: onCard, speed: Math.min(200, 300 / m.active) };
  const room = best(ram);
  if (!room) return no('ram', low + SYSTEM);
  const where = igpu ? 'shared' : 'cpu';
  return { ok: true, where, context: Math.min(room, 32768), speed: (where === 'shared' ? 65 : 40) / m.active };
}

/** Všechny modely s výsledkem fit(); první doporučený = nejlepší, který se vejde a nebude se vléct. */
function plan(hw, { have = () => false, device } = {}) {
  const rows = list().map((m) => ({ ...m, fit: fit(m, hw, { have: have(m.id), device }) }));
  // schopnost rozhoduje, rychlost jen mezi podobně dobrými: na grafice v procesoru je MiniCPM5 asi 3× rychlejší než Ornith a úkol zvládl stejně
  const score = (r) => r.rank + Math.min(2, r.fit.speed / 15), pick = rows.filter((r) => r.fit.ok && !r.weak && !r.helper).sort((a, b) => score(b) - score(a))[0] || null;
  return { rows: rows.sort((a, b) => (b.id === pick?.id) - (a.id === pick?.id) || b.fit.ok - a.fit.ok || b.rank - a.rank), pick: pick?.id || null };
}

/** Která verze motoru patří k počítači: soubory ke stažení. */
function engineFor(hw, device = 'auto') {
  const f = FILES.engine.files, nvidia = device !== 'cpu' && hw.gpus.some((g) => g.vendor === 'nvidia' && !g.shared);
  if (hw.platform === 'linux') return { kind: 'linux-vulkan', parts: [f['linux-vulkan']] };
  if (hw.platform !== 'win32') return null;
  if (hw.arch === 'arm64') return { kind: 'vulkan-arm64', parts: [f['vulkan-arm64']] };
  return nvidia ? { kind: 'cuda', parts: [f.cuda, f['cuda-dll']] } : { kind: 'vulkan', parts: [f.vulkan] };
}

/** Parametry llama-server. dirs = { model, cache }, o = { context, think, device, idle } */
function serverArgs(m, hw, o, dirs, port) {
  const f = o.fit || fit(m, hw, { have: true, device: o.device }), a = ['-m', dirs.model, ...(dirs.adapter ? ['--lora', dirs.adapter] : []), '--alias', m.id, '--host', '127.0.0.1', '--port', String(port), '--no-ui', '--cors-origins', 'localhost', '--parallel', '1', '-c', String(o.context || f.context)];
  // zpracovaný začátek chatu (pokyny a nástroje) zůstane v RAM a po uspání nebo restartu se načte z disku
  a.push('--cache-ram', String(hw.ramGb >= 30 ? 4096 : hw.ramGb >= 15 ? 1536 : 512));
  if (dirs.cache) a.push('--cache-disk', dirs.cache, '--cache-disk-max-size', '6144');
  if (o.idle !== 0) a.push('--sleep-idle-seconds', String(o.idle || 300));
  if (o.device === 'cpu' || f.where === 'cpu') a.push('--device', 'none');
  if (f.where === 'split' && m.moe) a.push('--moe-cache-fit');
  // kolik slov dopředu: 2 je nejlepší s celým modelem na kartě, 4 s experty v RAM (změřeno na RTX 3060, 3090 a 5090: github.com/sudoingX/qwen4-35b-mtp)
  // na procesoru MTP zdržuje: ověření víc slov naráz tam stojí skoro tolik co každé zvlášť (Qwen3.5 4B jen 2,2 tokenu/s, 1. 1. 2027)
  if (m.mtp && o.draft !== false && f.where !== 'cpu' && o.device !== 'cpu') a.push('--spec-type', 'draft-mtp', '--spec-draft-n-max', String(f.where === 'split' && m.moe ? 4 : m.mtp));
  if (engineFor(hw, o.device)?.kind === 'cuda') a.push('-bs');
  if (o.think === 'short') a.push('--reasoning-budget', '1024');
  else if (o.think === 'off') a.push('--reasoning-budget', '0');
  for (const [k, v] of Object.entries(m.temp || {})) a.push('--' + k, String(v));
  return a;
}

module.exports = { MODELS, CONTEXTS, list, withFiles, fit, plan, need, engineFor, serverArgs, sizeOf, FILES };
