'use strict';
for (const s of [process.stdout, process.stderr]) s?.on?.('error', (e) => { if (e?.code !== 'EPIPE') throw e; });

// 1) Jednotkové invarianty reálného řazení modelů a tierů (zálohy až po hlavních modelech).
const assert = require('node:assert/strict');
{
  const { scoreModel } = require('../src/providers');
  const tiers = require('../src/tiers');
  const { ModelRegistry } = require('../src/agent');
  const mk = (provider, id, context = null) => ({ key: `${provider}/${id}`, provider, providerName: provider, id, usable: true, tools: true, ...(context ? { context } : {}) });
  const catalog = [
    mk('aihubmix', 'coding-glm-5-free', 200000),
    mk('aihubmix', 'coding-glm-5-turbo-free', 200000),
    mk('aihubmix', 'coding-glm-5.1-free', 200000),
    mk('aihubmix', 'coding-glm-5.2-free', 200000),
    mk('aihubmix', 'coding-glm-5.3-free', 200000),
    mk('aihubmix', 'coding-glm-5.4-free', 200000),
    mk('aihubmix', 'xiaomi-mimo-v2.6-pro-free', 200000),
    mk('nvidia', 'nvidia/nemotron-3-ultra-550b-a55b', 131072),
    mk('nvidia', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 262144),
    mk('nvidia', 'moonshotai/kimi-k3.1-pro', 1048576),
    mk('nvidia', 'qwen/qwen4-35b-a3b', 262144),
    mk('nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b', 262144),
    mk('nvidia', 'thinkingmachines/inkling-2-mini', 131072),
    mk('gemini', 'gemini-helium', 1048576),
    mk('gemini', 'gemini-3.8-flash', 1048576),
    mk('gemini', 'gemini-3.6-flash', 1048576),
    mk('gemini', 'gemini-3.5-flash-lite', 1048576),
    mk('gemini', 'gemini-3.1-flash-lite', 1048576),
    mk('gemini', 'gemini-4-neon', 1048576),
    mk('gemini', 'gemini-3.1-pro-preview', 1048576),
    mk('ovh', 'Qwen3.5-397B-A17B', 262144),
    mk('ovh', 'gpt-oss-120b', 131072),
    mk('ovh', 'DeepSeek-V4.1-Flash-1017', 128000),
    mk('ovh', 'laguna-xs-2.1', 32768),
    mk('mistral', 'codestral-2508', 256000),
    mk('mistral', 'ministral-8b-2512', 131072),
    mk('llm7', 'gemma4:31b', 131072),
    mk('pollinations', 'openai-fast', 131072),
    mk('zai', 'glm-4.7-flash', 200000),
    mk('openrouter', 'liquid/lfm-3-1.7b:free', 131072),
    mk('venus', 'claude-opus-4-6', 200000),
    mk('venus', 'claude-opus-5', 200000),
    mk('venus', 'claude-opus-5-5', 200000),
    mk('venus', 'claude-opus-5-6', 200000),
  ];
  const settings = { favorites: [], preferFamilies: ['kimi', 'deepseek-v4', 'glm'], tiers: {} };
  const reg = new ModelRegistry(() => settings);

  // Verze uvnitř rodiny musí jít vždy sestupně (5.4 > 5.3 > 5.2 > 5.1 > 5 > 5-turbo; Opus 5.6 > 5.5 > 5 > 4.6).
  const glmOrder = ['coding-glm-5.4-free', 'coding-glm-5.3-free', 'coding-glm-5.2-free', 'coding-glm-5.1-free', 'coding-glm-5-free', 'coding-glm-5-turbo-free'];
  for (let i = 0; i < glmOrder.length - 1; i++) {
    const a = catalog.find((m) => m.id === glmOrder[i]), b = catalog.find((m) => m.id === glmOrder[i + 1]);
    assert.ok(scoreModel(a) > scoreModel(b), `${a.id} (${scoreModel(a)}) musí mít vyšší skóre než ${b.id} (${scoreModel(b)})`);
  }
  const opusOrder = ['claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-6'];
  for (let i = 0; i < opusOrder.length - 1; i++) {
    const a = catalog.find((m) => m.id === opusOrder[i]), b = catalog.find((m) => m.id === opusOrder[i + 1]);
    assert.ok(scoreModel(a) > scoreModel(b), `${a.id} (${scoreModel(a)}) musí mít vyšší skóre než ${b.id} (${scoreModel(b)})`);
  }

  // Tier Max: všechny plnohodnotné vlajkové modely stojí PŘED Flash-Lite, A3B, Lightning, GLM 4.7 Flash, Gemma, Pollinations, Codestral, Ministral 8B, Inkling Mini.
  const maxKeys = tiers.order('max', catalog, settings, reg).map((m) => m.key);
  const frontierInMax = [
    'nvidia/nvidia/nemotron-3-ultra-550b-a55b',
    'aihubmix/coding-glm-5.4-free',
    'nvidia/moonshotai/kimi-k3.1-pro',
    'ovh/DeepSeek-V4.1-Flash-1017',
    'gemini/gemini-4-neon',
    'gemini/gemini-helium',
    'gemini/gemini-3.8-flash',
    'ovh/Qwen3.5-397B-A17B',
    'ovh/gpt-oss-120b',
    'aihubmix/xiaomi-mimo-v2.6-pro-free',
  ];
  const weakOrSmall = [
    'gemini/gemini-3.5-flash-lite',
    'gemini/gemini-3.1-flash-lite',
    'nvidia/qwen/qwen4-35b-a3b',
    'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b',
    'zai/glm-4.7-flash',
    'llm7/gemma4:31b',
    'pollinations/openai-fast',
    'mistral/codestral-2508',
    'mistral/ministral-8b-2512',
    'nvidia/thinkingmachines/inkling-2-mini',
    'openrouter/liquid/lfm-3-1.7b:free',
  ];
  for (const k of frontierInMax) assert.ok(maxKeys.includes(k), k);
  const large = Array.from({ length: 10 }, (_, i) => mk('one', 'deepseek-v4.1-pro-' + i, 128000));
  const order = tiers.order('max', [...large, mk('other', 'ministral-8b-2512', 131072)], settings, reg);
  assert.equal(order.length, 11);
  assert.equal(order.at(-1).provider, 'other', 'záložní tier nesmí předběhnout devátý silný model');
  // Samotný poskytovatel nezmění malý model na vítěze. Ruční volbu ale respektuj.
  const tiny = mk('freellmapi', 'ministral-8b-2512', 131072), leader = mk('other', 'deepseek-v4.1-pro', 1048576);
  assert.equal(reg.autoOrder([tiny, leader])[0].key, leader.key);
  assert.equal(tiers.order('mid', [tiny, leader], settings, reg)[0].key, leader.key);
  assert.equal(tiers.classify(mk('other', 'gpt-5.3-mini')), 'low');
  const crowded = [...Array.from({ length: 65 }, (_, i) => mk('one', 'deepseek-v4.1-pro-' + i)), mk('two', 'glm-5.4')];
  const balanced = tiers.order('max', crowded, settings, reg);
  assert.ok(balanced.slice(0, 60).some((m) => m.provider === 'two'));
  assert.equal(new Set(balanced.map((m) => m.key)).size, crowded.length);
  // I při velkém katalogu (>60 modelů) nesmí záložní Pollinations/LLM7 předskočit druhý silný Max model téhož poskytovatele.
  const bigCatalog = [
    ...catalog,
    ...Array.from({ length: 45 }, (_, i) => mk('extra' + (i % 5), 'gemma-4-26b-' + i, 131072)),
  ];
  const bigMax = tiers.order('max', bigCatalog, settings, reg).map((m) => m.key);
  assert.ok(bigMax.indexOf('nvidia/nvidia/nemotron-3-ultra-550b-a55b') < bigMax.indexOf('pollinations/openai-fast'), 'velký katalog: Nemotron Ultra před Pollinations');
  assert.ok(bigMax.indexOf('aihubmix/coding-glm-5.3-free') < bigMax.indexOf('llm7/gemma4:31b'), 'velký katalog: GLM 5.3 před LLM7 Gemma');
  assert.ok(bigMax.indexOf('ovh/Qwen3.5-397B-A17B') < bigMax.indexOf('mistral/codestral-2508'), 'velký katalog: Qwen 397B před Codestral');
  const manual = crowded.map((m) => m.key);
  assert.deepEqual(tiers.order('max', crowded, { tiers: { max: { models: manual } } }, reg).map((m) => m.key), manual);
  const lastFrontier = Math.max(...frontierInMax.map((k) => maxKeys.indexOf(k)));
  for (const w of weakOrSmall) {
    const idx = maxKeys.indexOf(w);
    assert.ok(idx === -1 || idx > lastFrontier, `Tier Max: ${w} (#${idx}) nesmí předběhnout vlajkový model (#${lastFrontier})`);
  }

  // Tier Context (mid): 131k 1.7B model ani Pollinations openai-fast nesmí předběhnout 128k DeepSeek V4.1; 1M Gemini 4 > 1M Flash-Lite.
  const midKeys = tiers.order('mid', catalog, settings, reg).map((m) => m.key);
  assert.ok(midKeys.indexOf('ovh/DeepSeek-V4.1-Flash-1017') < midKeys.indexOf('openrouter/liquid/lfm-3-1.7b:free'), 'Context: DeepSeek V4.1 před 1.7B');
  assert.ok(midKeys.indexOf('ovh/DeepSeek-V4.1-Flash-1017') < midKeys.indexOf('pollinations/openai-fast'), 'Context: DeepSeek V4.1 před Pollinations');
  assert.ok(midKeys.indexOf('gemini/gemini-helium') < midKeys.indexOf('gemini/gemini-3.5-flash-lite'), 'Context: Gemini 4 Helium před Flash-Lite');

  // Tier Fast (low): „mini“ uvnitř slova „gemini-“ nesmí vtáhnout Gemini 4 Neon ani Gemini 3.1 Pro mezi malé rychlé modely.
  const lowDef = tiers.BUILTIN.find((b) => b.id === 'low');
  const lowAuto = tiers.tierKeys(lowDef, catalog, reg);
  assert.ok(!lowAuto.includes('gemini/gemini-4-neon') && !lowAuto.includes('gemini/gemini-3.1-pro-preview'), 'Fast: Gemini 4 Neon a 3.1 Pro nepatří do tierKeys(low)');

  // Sjednocené modely + tiery: GLM 5.4 musí být vždy nad 120B modely (Nemotron 3.5 Super VL 120B, GPT-OSS 120B) a Claude Opus 5.6 i s tools:null nad nimi.
  assert.equal(tiers.classify(mk('nvidia', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 262144)), 'high', '120B-A12B Super VL patří do High, ne Max');
  const glm54 = 'aihubmix/coding-glm-5.4-free', super120 = 'nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b', oss120 = 'ovh/gpt-oss-120b';
  for (const tid of ['max', 'high', 'mid']) {
    const keys = tiers.order(tid, catalog, settings, reg).map((m) => m.key);
    assert.ok(keys.indexOf(glm54) >= 0 && keys.indexOf(glm54) < keys.indexOf(super120), `Tier ${tid}: GLM 5.4 musí být před Nemotron 120B`);
    assert.ok(keys.indexOf(glm54) < keys.indexOf(oss120), `Tier ${tid}: GLM 5.4 musí být před GPT-OSS 120B`);
  }
  const opusNullTools = { key: 'venus/claude-opus-5-6', provider: 'venus', providerName: 'Venus', id: 'claude-opus-5-6', usable: true, tools: null, context: 200000 };
  assert.ok(scoreModel(opusNullTools) > scoreModel(mk('nvidia', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 262144)), 'Claude Opus 5.6 (tools:null) nad 120B Super VL');
  const united = tiers.uniteModels(catalog, settings, reg);
  const uIdx = (slug) => united.findIndex((u) => u.slug === slug);
  assert.ok(uIdx('glm-5-4') < uIdx('glm-5-3'), 'Sjednocené modely: GLM 5.4 před GLM 5.3');
  assert.ok(uIdx('glm-5-4') < uIdx('nemotron-3-5-super-vl'), 'Sjednocené modely: GLM 5.4 před Nemotron 3.5 Super VL 120B');
  assert.ok(uIdx('glm-5-4') < uIdx('gpt-oss-120b'), 'Sjednocené modely: GLM 5.4 před GPT-OSS 120B');
  assert.equal(united.find((u) => u.slug === 'claude-opus-5-6')?.title, 'Claude Opus 5.6');
}

// 2) Sandboxed preload v Electronu: rychlý přehled Využití v Kontextu + řazení vyskakovací nabídky modelů.
if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(require('electron'), [__filename], { windowsHide: true, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
  return;
}

const { app, BrowserWindow, ipcMain } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'czek-ctx-usage-')));

let usageCalls = 0, queued = 'GLM 5.4', unavailable = false;
const retryAt = Date.now() + 3600000;
let openedSettingsPage = null;
const page = `<!doctype html><meta charset="utf-8">
  <main><div data-component="session-prompt-dock"><form><div data-component="prompt-input" contenteditable="true">Hi</div></form></div></main>`;
const server = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page));

ipcMain.on('oc:prefs', (e) => { e.returnValue = { lang: 'cs', locale: 'cs-CZ', strings: { 'oc.keysBtn': 'Připojení', 'oc.keysBtnTitle': 'Připojit klíč' } }; });
for (const name of ['presets:extras:get', 'presets:extras:set', 'oc:active', 'oc:blank', 'oc:result', 'fc:url', 'fr:status', 'br:state', 'app:update', 'app:brainstorm', 'oc:trust']) {
  ipcMain.handle(name, () => ({}));
}
ipcMain.handle('oc:openSettings', (_e, which) => { openedSettingsPage = which; return {}; });
ipcMain.handle('oc:panel', (_e, op) => {
  if (unavailable) return null;
  if (op === 'tiers') {
    return {
      at: Date.now(),
      via: 'omniroute',
      united: ['nemotron-3-ultra-550b', 'deepseek-v4-1-flash', 'glm-5-4', 'glm-5', 'inkling-2-mini', 'clef-flash'],
      tiers: [{
        id: 'max', name: 'Max', total: 49, ready: 38,
        now: { model: 'DeepSeek V4.1 Flash', provider: 'OpenCode', live: 'writes' },
        queue: [{ model: 'Nemotron 3 Ultra 550B', provider: 'NVIDIA' }, { model: queued, provider: 'AIHubMix' }],
      }],
    };
  }
  if (op === 'usage') {
    usageCalls++;
    return {
      ok: 14, calls: 17, tokens: 184000,
      rows: [
        { id: 'aihubmix', name: 'AIHubMix', ok: 10, calls: 11, tokens: 140000, state: 'ok', models: ['GLM 5.4'] },
        { id: 'orcarouter', name: 'OrcaRouter', ok: 4, calls: 6, tokens: 44000, state: 'limit', until: retryAt, models: ['DeepSeek V4.1'] },
      ],
      left: { aihubmix: { name: 'AIHubMix', req: 90, reqOf: 100, tok: 860000, tokOf: 1000000 } },
      money: [{ id: 'venus', name: 'Venus API', left: 0.66, of: 5 }],
    };
  }
  if (op === 'agents') {
    return { list: [{ id: 'claude', name: 'Claude Code', on: true, state: 'in', plan: 'Max', limits: [{ id: 'five_hour', used: 0.25 }] }] };
  }
  return {};
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await app.whenReady();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const win = new BrowserWindow({
    show: false, width: 1080, height: 760,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'ocPreload.js'), partition: 'czek-ctx-usage-fixture', sandbox: true, backgroundThrottling: false },
  });
  const js = (code) => win.webContents.executeJavaScript(code);
  const settle = async (code) => {
    for (let i = 0; i < 60; i++) { const v = await js(code); if (v) return v; await wait(50); }
    throw new Error('did not settle: ' + code);
  };

  await win.loadURL('http://127.0.0.1:' + server.address().port + '/fixture/session/ses_1');
  await wait(150);
  assert.equal(usageCalls, 0, 'zavřený panel Kontext neposílá zbytečné IPC dotazy na využití');

  // Otevření záložky Kontext (#review-panel .scroll-view__viewport > div > div.grid)
  await js(`(() => {
    const rp = document.createElement('aside');
    rp.id = 'review-panel';
    rp.innerHTML = '<div class="scroll-view__viewport"><div class="ctx-col"><div class="grid"><div>Tokens</div></div></div></div>';
    document.body.append(rp);
  })()`);

  await settle(`document.querySelector('[data-czek-ctx-usage]')?.textContent?.includes('DeepSeek V4.1 Flash')`);
  await settle(`document.querySelector('[data-czek-ctx-usage]')?.textContent.includes('Claude Code')`);
  const ctxText = await js(`document.querySelector('[data-czek-ctx-usage]').innerText`);
  assert.equal(await js(`document.querySelector('#review-panel .ctx-col').firstElementChild.hasAttribute('data-czek-ctx-usage')`), true, 'karta Využití je hned nahoře v Kontextu');
  assert.match(ctxText, /Využití/);
  assert.match(ctxText, /Tier · Max/);
  assert.match(ctxText, /DeepSeek V4\.1 Flash · OpenCode/);
  assert.match(ctxText, /Další: Nemotron 3 Ultra 550B, GLM 5\.4/);
  assert.match(ctxText, /připraveno 38\/49/);
  assert.match(ctxText, /Claude Code/);
  assert.match(ctxText, /zbývá 75 %/);
  assert.match(ctxText, /14 odpovědí · 184 tis\. tokenů/);
  assert.match(ctxText, /Venus API/);
  assert.match(ctxText, /AIHubMix/);
  assert.match(ctxText, /Po limitu/);

  assert.equal(await js(`[...document.querySelectorAll('.ccu-row')].find(r=>r.textContent.includes('OrcaRouter')).querySelector('.ccu-fuel i').style.width`), '0%');
  const refresh = () => js(`document.dispatchEvent(new Event('visibilitychange'))`);
  queued = 'New Queue';
  await refresh();
  await settle(`document.querySelector('.ccu-tier')?.textContent.includes('New Queue')`);
  await js(`document.querySelector('#review-panel').hidden = true`);
  const before = usageCalls;
  await refresh();
  await wait(100);
  assert.equal(usageCalls, before, 'skrytý panel neobnovuje kvóty');
  unavailable = true;
  await js(`document.querySelector('#review-panel').hidden = false`);
  await settle(`document.querySelector('.ccu-rows')?.textContent.includes('Využití není dostupné')`);
  unavailable = false;
  await refresh();
  await settle(`document.querySelector('.ccu-rows')?.textContent.includes('Claude Code')`);
  assert.equal(await js(`document.querySelectorAll('[data-czek-ctx-usage]').length`), 1);

  await js(`document.querySelector('[data-ctx-open-usage]').click()`);
  await settle(`true`);
  await wait(60);
  assert.equal(openedSettingsPage, 'usage', 'Podrobnosti otevřou Nastavení → Využití');

  // Otevření nabídky modelů: OmniRoute před OpenCode, Tiery 1..6 nahoře, silné modely před Clef Flash / Inkling Mini.
  await js(`(() => {
    const pop = document.createElement('div');
    pop.setAttribute('data-component', 'list');
    pop.innerHTML =
      '<div data-slot="list-search"><input placeholder="Search models"></div>' +
      '<div data-slot="list-scroll">' +
        '<div data-slot="list-group" id="grp-oc"><div data-slot="list-items">' +
          '<div><button data-slot="list-item" data-key="opencode:flint-v1.1-free">Flint 1.1 Free</button></div>' +
          '<div><button data-slot="list-item" data-key="opencode:deepseek-v4.1-flash-free">DeepSeek V4.1 Flash Free</button></div>' +
        '</div></div>' +
        '<div data-slot="list-group" id="grp-or"><div data-slot="list-items">' +
          '<div><button data-slot="list-item" data-key="opencode-omniroute:clef-flash">Clef Flash</button></div>' +
          '<div><button data-slot="list-item" data-key="opencode-omniroute:inkling-2-mini">Inkling 2 Mini</button></div>' +
          '<div><button data-slot="list-item" data-key="opencode-omniroute:glm-5">GLM 5</button></div>' +
          '<div><button data-slot="list-item" data-key="opencode-omniroute:glm-5-4">GLM 5.4</button></div>' +
          '<div><button data-slot="list-item" data-key="opencode-omniroute:nemotron-3-ultra-550b">Nemotron 3 Ultra 550B</button></div>' +
          '<div><button data-slot="list-item" data-key="opencode-omniroute:zdarma-low">Tier · Fast</button></div>' +
          '<div><button data-slot="list-item" data-key="opencode-omniroute:zdarma-high">Tier · Code</button></div>' +
          '<div><button data-slot="list-item" data-key="opencode-omniroute:zdarma-max">Tier · Max</button></div>' +
        '</div></div>' +
      '</div>';
    document.body.append(pop);
    document.body.click();
  })()`);
  await settle(`document.querySelector('#grp-or')?.style.order === '0'`);
  await wait(120);
  const groupOrders = await js(`[document.querySelector('#grp-or').style.order, document.querySelector('#grp-oc').style.order]`);
  assert.ok(Number(groupOrders[0]) < Number(groupOrders[1]), 'skupina OmniRoute s tiery je nad vestavěnými free modely OpenCode');
  const sortedOmni = await js(`[...document.querySelectorAll('#grp-or [data-slot="list-items"] > div')]
    .sort((a, b) => Number(a.style.order) - Number(b.style.order))
    .map((el) => el.querySelector('[data-slot="list-item"]').getAttribute('data-key').split(':')[1])`);
  assert.deepEqual(sortedOmni, [
    'zdarma-max',
    'zdarma-high',
    'zdarma-low',
    'nemotron-3-ultra-550b',
    'glm-5-4',
    'glm-5',
    'inkling-2-mini',
    'clef-flash',
  ]);
  const sortedOc = await js(`[...document.querySelectorAll('#grp-oc [data-slot="list-items"] > div')]
    .sort((a, b) => Number(a.style.order) - Number(b.style.order))
    .map((el) => el.querySelector('[data-slot="list-item"]').getAttribute('data-key').split(':')[1])`);
  assert.deepEqual(sortedOc, ['deepseek-v4.1-flash-free', 'flint-v1.1-free']);

  await js(`(() => {const input=document.querySelector('[data-slot="list-search"] input'); input.value='glm'; input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  assert.equal(await js(`document.querySelector('#grp-or [data-slot="list-items"] > div').style.order`), '', 'při hledání rozhoduje relevance výsledků');
  win.destroy();
  server.close();
  console.log('context-usage-ui OK (Context Usage overview + realistic tier & picker ordering)');
  app.exit(0);
})().catch((err) => { console.error(err); server.close(); app.exit(1); });
