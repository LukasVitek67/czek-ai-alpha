'use strict';
// Poskytovatelé free modelů. Všichni mluví OpenAI-kompatibilním /chat/completions.
// Každý umí vylistovat své modely a označit, které jsou zdarma a umí nástroje (tool calling).

const horde = require('./horde');

// Necenzurované / "abliterated" modely poznáme podle názvu (případně popisu). Doplňuje ruční označení v appce.
const UNCENSORED = /uncensor|abliterat|heretic|unfilter|unrestrict|unaligned|dolphin|venice|nsfw|lexi\b|hermes|stheno|rocinante|behemoth|cydonia|magnum|euryale|lunaris|mythomax|remm-|weaver|meromero|hauhau|thedrummer|pygmalion|airoboros|wizard-?vicuna|tiger-gemma|big-tiger|nous-capybara|wicked|eclipse|bluestar/i;
const isUncensored = (m) => UNCENSORED.test(`${m.id} ${m.name || ''} ${m.desc || ''}`);

const NOT_CHAT = /orpheus|playai|-image|image-|nano-banana|-live|live-|robotics|computer-use|translate|customtools|embed|rerank|whisper|tts|speech|transcri|guard|safety|moderation|reward|imagen|veo|lyria|image-gen|dall-e|audio|aqa|clip|ocr|parse|retriever|nv-embed|bge|e5-|\/toolcall(:free)?$/i; // toolcall = směrovač nástrojů s ~128 tokeny výstupu (živý test 10. 12.)

// Jedna vadná položka v seznamu modelů (null, id číslem) nesmí shodit celého poskytovatele.
const tidy = (j) => {
  const clean = (l) => l.filter((m) => m && typeof m === 'object' && (typeof m.id === 'string' || m.id === undefined || typeof m.name === 'string'));
  if (Array.isArray(j)) return clean(j);
  if (!j || typeof j !== 'object') return {};
  for (const k of ['data', 'models', 'result']) if (Array.isArray(j[k])) j[k] = clean(j[k]);
  return j;
};
async function getJson(url, headers = {}, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers, signal: ctrl.signal });
    const text = await r.text();
    if (!r.ok) {
      let msg = text.slice(0, 300);
      try { const j = JSON.parse(text); msg = j.error?.message || j.message || j.detail || msg; } catch {}
      const e = new Error(`HTTP ${r.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
      e.status = r.status;
      throw e;
    }
    return tidy(JSON.parse(text));
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Vypršel čas (server neodpovídá)');
    throw e;
  } finally { clearTimeout(t); }
}

const bearer = (key) => (key ? { Authorization: `Bearer ${key}` } : {});

// Poskytovatel, jehož /models chce klíč: s klíčem skutečný seznam (filtr), bez něj / při chybě známé modely.
async function keyedList(p, key, filter, fallback = []) {
  if (key) {
    try {
      const j = await getJson(`${p.baseUrl}/models`, p.headers(key));
      const l = (j.data || []).filter((m) => m.id && !NOT_CHAT.test(m.id) && filter(m))
        .map((m) => ({ id: m.id, name: m.name || m.display_name, context: m.context_length || m.context_window || null, tools: (m.supported_parameters || []).includes('tools') || null }));
      if (l.length) return l;
    } catch {}
  }
  return fallback.map((id) => ({ id, context: null, tools: null }));
}
const zeroPrice = (...xs) => xs.length > 0 && xs.every((x) => x != null && Number(x) === 0);
// Match a decimal zero lexically; coercion accepts blank values and underflows tiny nonzero strings.
const explicitZeroPrice = (x) => x === 0
  || (typeof x === 'string' && /^[+-]?(?:0+(?:\.0*)?|\.0+)(?:e[+-]?\d+)?$/i.test(x.trim()));

// Standardní /models → [{id, tools, context}]
async function listOpenAIModels(p, key, filter = () => true) {
  const j = await getJson(`${p.baseUrl}/models`, p.headers(key));
  const arr = Array.isArray(j) ? j : (j.data || j.models || []);
  return arr
    .map((m) => ({ id: m.id || m.name, context: m.context_length || m.context_window || m.max_context_length || null, tools: m.tools ?? null, raw: m }))
    .filter((m) => m.id && !NOT_CHAT.test(m.id) && filter(m));
}

// Rodiny modelů vhodné na chat/kód u poskytovatelů s obrovským katalogem (Together, Fireworks…) a co vynechat.
const CHAT_FAMILIES = /instruct|chat|coder|deepseek|qwen|kimi|glm|llama-?[34]|gpt-oss|mistral|minimax|nemotron|gemma|hermes/i;
const NOT_LLM = /vl\b|vision|embed|rerank|whisper|tts|image|flux|sdxl|guard|moderation|audio|ocr/i;

const PROVIDERS = [
  {
    id: 'opencode',
    name: 'OpenCode Zen',
    baseUrl: 'https://opencode.ai/inference/v1', // 14. 10. 2026 přesunuto ze /zen/v1
    needsKey: true,
    keyUrl: 'https://opencode.ai/auth',
    note: 'Free modely OpenCode (DeepSeek Flash, MiMo, Nemotron…). Přímo v OpenCode fungují bez klíče i v automaticky spravovaných tierech. Při výpadku pokračuje původní tier přes czek-ai.',
    headers: (key) => ({ ...bearer(key) }),
    async listModels(key) {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => {
          const c = m.cost?.text;
          return c && Number(c.input?.price) === 0 && Number(c.output?.price) === 0 && m.api?.['chat-completions'];
        })
        .map((m) => ({ id: m.id, name: m.name, context: m.limit?.context, tools: !!m.capabilities?.tools?.supported }));
    },
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    keyUrl: 'https://openrouter.ai/settings/keys',
    note: 'Modely s příponou :free. Zdarma ~50 požadavků/den, po dobití 10 $ kreditu 1000/den.',
    headers: (key) => ({ ...bearer(key), 'HTTP-Referer': 'http://localhost/zdarma', 'X-Title': 'Zdarma' }),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => explicitZeroPrice(m.pricing?.prompt) && explicitZeroPrice(m.pricing?.completion))
        .filter((m) => {
          const out = m.architecture?.output_modalities || ['text'];
          return out.includes('text') && !out.includes('audio') && !out.includes('image') && !NOT_CHAT.test(m.id);
        })
        .map((m) => ({ id: m.id, name: m.name, desc: /uncensor|unrestrict|unfilter/i.test(m.description || '') ? 'uncensored' : '', context: m.context_length, tools: (m.supported_parameters || []).includes('tools') }));
    },
  },
  {
    id: 'pollinations',
    name: 'Pollinations',
    baseUrl: 'https://text.pollinations.ai/openai',
    chatUrl: 'https://text.pollinations.ai/openai',
    needsKey: false,
    keyUrl: 'https://pollinations.ai',
    note: 'Funguje bez klíče i registrace (anonymní tier). Pomalejší, menší modely – dobrá záloha.',
    headers: (key) => ({ ...bearer(key) }),
    async listModels(key) {
      const j = await getJson('https://text.pollinations.ai/models', {});
      const tiers = key ? ['anonymous', 'seed'] : ['anonymous'];
      return (Array.isArray(j) ? j : [])
        .filter((m) => tiers.includes(m.tier || 'anonymous') && !(m.output_modalities || []).includes('audio'))
        .map((m) => ({ id: m.name, name: m.description, tools: !!m.tools, context: null }));
    },
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
    keyUrl: 'https://console.groq.com/keys',
    note: 'Velmi rychlé, bez karty. Limit je asi 8 000 tokenů za minutu, takže krok agenta se do něj nevejde; hodí se na krátké dotazy.',
    headers: (key) => bearer(key),
    listModels(key) { return listOpenAIModels(this, key, (m) => m.raw.active !== false); },
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    needsKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
    note: 'Zdarma v AI Studiu (Flash, Flash-Lite, Gemma), velký kontext. Google smí obsah z verze zdarma použít ke zlepšování svých služeb, neposílej přes něj nic citlivého.',
    headers: (key) => bearer(key),
    async listModels(key) {
      // Druhá jména téhož modelu (RENAMED) ven: v závodě by zabraly dvě místa, dělí se o jeden limit a měření by se rozdělilo.
      const list = (await listOpenAIModels(this, key, (m) => /gemini|gemma/i.test(m.id))).filter((m) => !RENAMED['gemini/' + m.id.replace(/^models\//, '')]);
      return list.map((m) => ({ ...m, id: m.id.replace(/^models\//, ''), tools: !/gemma/i.test(m.id) }));
    },
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    needsKey: true,
    keyUrl: 'https://cloud.cerebras.ai',
    note: 'Extrémně rychlé, ale trvalé použití zdarma skončilo: jen 5 $ na zkoušku na 30 dní a s platební metodou.',
    headers: (key) => bearer(key),
    listModels(key) { return listOpenAIModels(this, key); },
  },
  {
    id: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    needsKey: true,
    keyUrl: 'https://console.mistral.ai/api-keys',
    note: 'POZOR: účet zdarma už nemá přístup k API (chyba 402), je potřeba platit podle spotřeby nebo mít předplatné. Starší klíče můžou fungovat dál.',
    headers: (key) => bearer(key),
    async listModels(key) {
      const list = await listOpenAIModels(this, key, (m) => m.raw.capabilities?.completion_chat !== false);
      const seen = new Set();
      return list
        .filter((m) => { const n = m.raw.name || m.id; if (seen.has(n)) return false; seen.add(n); return true; })
        .map((m) => ({ ...m, tools: m.raw.capabilities ? !!m.raw.capabilities.function_calling : true, context: m.raw.max_context_length || m.context }));
    },
  },
  // GitHub Models odebrán 5. 12. 2026 (smyčka ček-perf, iterace 3, nález F1): upstream models.github.ai byl
  // stažen 30. 7. 2026 a vrací „OK“ na cokoli – start appky na něj ztrácel dotaz (naměřeno 122–395 ms) a
  // klíč v průvodci tvářil fungujícího poskytovatele. Klíč v private/keys.json zůstává (mazání bez svolení
  // uživatele); sync do OmniRoute github přeskočí sám, protože nemá žádné použitelné modely.
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    needsKey: true,
    keyUrl: 'https://build.nvidia.com/settings/api-keys',
    note: 'Zdarma pro vývojáře (~40 req/min). Desítky open modelů: Kimi K3.1 Pro, DeepSeek V4.1, GLM 5.3, Qwen, Nemotron…',
    headers: (key) => bearer(key),
    // Modely, které build.nvidia.com nabízí, ale veřejný seznam /v1/models je (zatím) neuvádí.
    extraModels: [
      { id: 'moonshotai/kimi-k3.1-pro', context: 1048576, tools: true }, // build.nvidia.com/moonshotai/kimi-k3_1-pro (od 4. 11. 2026)
    ],
    listModels(key) {
      // IT 27 (5. 12. 2026): přidány rodiny laguna/step-/inkling — živé chat modely z /v1/models, které
      // původní filtr nechytil. poolside/laguna-xs-2.1 OVĚŘEN e2e 8/8 ×2 (35,6/45,6 s, 0 chyb);
      // stepfun-ai/step-5-preview a thinkingmachines/inkling-2-small prošli živým tool-voláním probe (200).
      // 26. 12. 2026: „vl“ ve filtru zahazovalo i Nemotron 3.5 Super VL (text, obrázky, nástroje, kontext 1M). Skutečný krok agenta
      // s 49 570 tokeny: první odpověď 3,1 s, zopakovaný 0,8 s (47 696 tokenů z mezipaměti); limit 40 dotazů/min, 10 000/den.
      return listOpenAIModels(this, key, (m) => /instruct|chat|coder|deepseek|qwen|kimi|glm|nemotron|gpt-oss|llama-3|llama-4|mistral|minimax|laguna|step-|inkling/i.test(m.id) && (/super-vl/i.test(m.id) || !/vl|vision|nvclip|cosmos|parakeet|fuyu|neva|kosmos/i.test(m.id)))
        .then((l) => [...this.extraModels.filter((x) => !l.some((m) => m.id === x.id)), ...l].map((m) => ({ ...m, tools: true })));
    },
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    baseUrl: 'https://router.huggingface.co/v1',
    needsKey: true,
    keyUrl: 'https://huggingface.co/settings/tokens',
    note: 'Router přes desítky inference poskytovatelů. Účet zdarma už žádný kredit nemá (chyba 402), musí se koupit nebo mít PRO.',
    headers: (key) => bearer(key),
    async listModels(key) {
      const list = await listOpenAIModels(this, key);
      return list.map((m) => ({ ...m, tools: (m.raw.providers || []).some((p) => p.supports_tools) || null, context: (m.raw.providers || []).map((p) => p.context_length).filter(Boolean)[0] || null }));
    },
  },
  {
    id: 'sambanova',
    name: 'SambaNova',
    baseUrl: 'https://api.sambanova.ai/v1',
    needsKey: true,
    keyUrl: 'https://cloud.sambanova.ai/apis',
    note: 'Zdarma bez karty gpt-oss-120b a Gemma 4 31B, ale jen 20 požadavků a 200 000 tokenů za den. Malá záloha.',
    headers: (key) => bearer(key),
    listModels(key) { return listOpenAIModels(this, key).then((l) => l.map((m) => ({ ...m, tools: true }))); },
  },
  // --- přidáno 21. 12. 2026: další legitimní free / trial zdroje pro frontier modely (DeepSeek, Qwen, GLM) ---
  {
    id: 'modelscope',
    name: 'ModelScope API-Inference',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    needsKey: true,
    keyUrl: 'https://modelscope.cn/my/myaccesstoken',
    note: 'Asi ~125 volání/den zdarma (kvóta ~250 魔粒/den), DeepSeek/Qwen/GLM. POZOR: vyžaduje čínský účet Alibaba Cloud (cn) s čínským ověřením identity – nepropojené tokeny vrací 401.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id), [
        'deepseek-ai/DeepSeek-V3.2',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-Coder-480B-A35B-Instruct',
        'Qwen/Qwen3-235B-A22B',
        'ZhipuAI/GLM-4.7-Flash',
      ]);
    },
  },
  // --- 26. 12. 2026: ověřená adresa i seznam modelů, limity podle jejich stránek; odpověď půjde ověřit až s klíčem ---
  {
    id: 'dlnew',
    name: 'dl.new',
    baseUrl: 'https://api.dl.new/v1',
    needsKey: true,
    keyUrl: 'https://dl.new/keys',
    note: 'DeepSeek V4.1 Flash zdarma: 10 milionů tokenů týdně (opakovaný začátek dotazu se počítá jen ze 2 %), obnova v pondělí. Přihlášení přes GitHub, bez karty. Vejde se i dlouhý krok agenta.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /deepseek-v4\.1-flash/i.test(m.id), ['deepseek-v4.1-flash']);
    },
  },
  // AIHubMix: každá trasa „…-free“ má na účet vlastní denní limit, takže klíč otevře tolik limitů, kolik je modelů (src/quota.js).
  {
    id: 'aihubmix',
    name: 'AIHubMix',
    baseUrl: 'https://aihubmix.com/v1',
    needsKey: true,
    keyUrl: 'https://console.aihubmix.com/workspaces/default/keys',
    note: 'Bez dobití účtu jen 10 dotazů na zkoušku. Po dobití GLM 5.3, MiMo V2.6 Pro, MiniMax M3 a další zdarma, každý model s vlastním limitem: 100 dotazů denně (MiniMax M3 500), 1 milion tokenů denně, 5 dotazů za minutu.',
    headers: (key) => bearer(key),
    listModels(key) {
      const mine = ['coding-glm-5.3-free', 'xiaomi-mimo-v2.6-pro-free', 'coding-minimax-m3-free', 'coding-glm-5.2-free', 'coding-glm-5.3-flash-free', 'xiaomi-mimo-v2.6-flash-free', 'coding-glm-5.1-free', 'coding-minimax-m2.7-free'];
      const long = /glm-5\.[2-9]|minimax-m3|mimo-v2\.[5-9]/;
      return keyedList(this, key, (m) => /^(coding-(glm-(5|\d{2})|minimax-m(2\.7|[3-9]))|xiaomi-mimo-v(2\.[6-9]|[3-9])).*-free$/.test(m.id), mine)
        .then((l) => l.map((m) => ({ ...m, tools: true, context: m.context || (long.test(m.id) ? 1000000 : 200000) })));
    },
  },
  // Harvard SEAS (MadSys Lab), otevřený kód github.com/HarvardMadSys/hybridInference. Dotazy zaznamenává pro výzkum → říct to předem.
  {
    id: 'freeinference',
    name: 'FreeInference (Harvard)',
    baseUrl: 'https://freeinference.org/v1',
    needsKey: true,
    keyUrl: 'https://freeinference.org/signup',
    note: 'GLM 5.3 Flash a DeepSeek V4 Flash s kontextem 1M od výzkumníků z Harvardu, bez karty, denní příděl se obnovuje v 1:00 (0:00 UTC). Jen pro dospělé. Dotazy i odpovědi se ukládají pro výzkum a anonymizované se mohou zveřejnit, takže sem neposílej nic soukromého.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /^(glm-5\.3-flash|deepseek-v4-flash|qwen4-35b-a3b|qwen3\.6-35b)$/i.test(m.id), ['glm-5.3-flash', 'deepseek-v4-flash', 'qwen4-35b-a3b'])
        .then((l) => l.map((m) => ({ ...m, tools: true, context: m.context || (/qwen3/.test(m.id) ? 262144 : 1000000) })));
    },
  },
  {
    id: 'dahl',
    name: 'Dahl Inference',
    baseUrl: 'https://inference.dahl.global/v1',
    needsKey: true,
    keyUrl: 'https://inference.dahl.global/account',
    note: '100 milionů tokenů jednorázově, stačí jméno (bez e-mailu a karty): GLM 5.3 Flash, DeepSeek V4 Flash, MiniMax M2.7. Po registraci převeď na stránce účtu tokeny ke klíči, jinak vrací chybu 402. Po 7 dnech bez dotazu zbytek propadne. Dotazy zpracovávají nezávislí provozovatelé.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id), ['zai-org/GLM-5.3-Flash', 'deepseek-ai/DeepSeek-V4-Flash-0731', 'MiniMaxAI/MiniMax-M2.7'])
        .then((l) => l.map((m) => ({ ...m, tools: true })));
    },
  },
  {
    id: 'zro',
    name: 'Zro (MoonMath)',
    baseUrl: 'https://zro.moonmath.ai/v1',
    needsKey: true,
    keyUrl: 'https://zro.moonmath.ai/get-started?plan=free',
    note: 'DeepSeek V4.1 Flash zdarma každý den, kontext 256k, bez karty. Velikost denního přídělu neuvádí. Dotazy z volného přídělu si může uložit.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /^deepseek-v4\.1-flash$/i.test(m.id), ['deepseek-v4.1-flash'])
        .then((l) => l.map((m) => ({ ...m, tools: true, context: Math.min(m.context || 262144, 262144) })));
    },
  },
  {
    id: 'inferx',
    name: 'InferX',
    baseUrl: 'https://model.inferx.net/v1',
    needsKey: true,
    keyUrl: 'https://model.inferx.net/login',
    note: 'Volné otevřené modely (DeepSeek V4 Flash, Qwen 3.6 27B a 35B, Gemma 4 31B) s kontextem od 262k. Dotazy podle podmínek neukládá. Limity neuvádí.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => zeroPrice(m.pricing?.prompt, m.pricing?.completion) || /^(deepseek-v4-flash|gemma-4-31b-it-fp8|qwen3\.6-(27b|35b-a3b)-fp8)$/i.test(m.id), ['deepseek-v4-flash', 'Qwen3.6-35B-A3B-FP8', 'Qwen3.6-27B-FP8', 'gemma-4-31B-it-fp8']);
    },
  },
  {
    id: 'inferbase',
    name: 'Inferbase',
    baseUrl: 'https://api.inferbase.ai/v1',
    needsKey: true,
    keyUrl: 'https://inferbase.ai/register',
    note: 'Zdarma 5 000 dotazů měsíčně, nejvýš 100 denně, bez karty: DeepSeek V4 Flash, GPT-OSS 120B, Qwen 3.6 27B, Gemma 4 31B.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /^(openai-gpt-oss-120b|deepseek-v4-flash|qwen3-6-27b|google-gemma-4-31b-it)$/i.test(m.id), ['deepseek-v4-flash', 'openai-gpt-oss-120b', 'qwen3-6-27b', 'google-gemma-4-31b-it']);
    },
  },
  {
    id: 'vaaya',
    name: 'Vaaya',
    baseUrl: 'https://vaaya.ai/api/llm/v1',
    needsKey: true,
    keyUrl: 'https://vaaya.ai/free-llm-api/key',
    note: 'DeepSeek V4.1 Flash, GPT-OSS 120B a Gemma 4 zdarma, 200 000 tokenů denně (asi tři dlouhé kroky agenta), 30 dotazů za minutu. Účet GitHub starší 90 dní, bez karty.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /:free$/.test(m.id) && !/kokoro|whisper|embed/i.test(m.id), ['deepseek/deepseek-v4.1-flash:free', 'openai/gpt-oss-120b:free', 'google/gemma-4-26b-a4b-it:free']);
    },
  },
  {
    id: 'llmkiwi',
    name: 'LLM.kiwi',
    baseUrl: 'https://api.llm.kiwi/v1',
    needsKey: true,
    keyUrl: 'https://llm.kiwi/login',
    note: 'Nemotron 3 Ultra a Super, MiniMax M3 a M2.5 zdarma. Přihlášení přes Google nebo GitHub, bez karty. Limity neuvádí.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => m.id !== 'auto', ['nemotron-3-ultra', 'minimax-m3', 'nemotron-3-super', 'minimax-m2.5']);
    },
  },
  // --- portováno 22. 12. 2026 z MIT katalogu FreeLLMAPI (server/src/providers/index.ts) ---
  {
    id: 'cheapllm',
    name: 'cheapllm.shop',
    baseUrl: 'https://cheapllm.shop/v1',
    needsKey: true,
    keyUrl: 'https://cheapllm.shop',
    note: 'Free host pro DeepSeek V4.1 Flash (deepseek-v4.1-flash-1017). Registrace e-mailem, bez karty. Při vytížení řadí do fronty místo chyby 429.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => !NOT_CHAT.test(m.id), ['deepseek-v4.1-flash-1017']);
    },
  },
  {
    id: 'longcat',
    name: 'LongCat (Meituan)',
    baseUrl: 'https://api.longcat.chat/openai/v1',
    needsKey: true,
    keyUrl: 'https://longcat.chat',
    note: 'Denní free kvóta. Přijímá registraci e-mailem i mimo Čínu (na rozdíl od ModelScope/Qianfan nevyžaduje čínské ověření).',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => !NOT_CHAT.test(m.id), ['LongCat-Flash-Chat']);
    },
  },
  {
    id: 'anyapi',
    name: 'AnyAPI',
    baseUrl: 'https://api.anyapi.ai/v1',
    needsKey: true,
    keyUrl: 'https://anyapi.ai',
    note: 'Zdarma, bez karty, obnovitelná kvóta 100k tokenů/den na free a základní modely (Llama 3.3 70B, Qwen3 Coder, Nemotron, Gemma).',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /:free$/i.test(m.id) || (CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id)), [
        'meta-llama/llama-3.3-70b-instruct:free',
        'qwen/qwen3-coder:free',
        'nvidia/nemotron-3-ultra-550b-a55b:free',
        'google/gemma-4-26b-a4b-it:free',
      ]);
    },
  },
  {
    id: 'powertokens',
    name: 'PowerTokens',
    baseUrl: 'https://api.powertokens.ai/v1',
    needsKey: true,
    keyUrl: 'https://powertokens.ai',
    note: 'Brána s free modelem glm-4.7-flash (0 $ / 1M tokenů). Při zátěži vrací dočasné 429.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /glm-4\.7-flash/i.test(m.id), ['glm-4.7-flash']);
    },
  },
  {
    id: 'navy',
    name: 'NavyAI',
    baseUrl: 'https://api.navy/v1',
    needsKey: true,
    keyUrl: 'https://api.navy',
    note: 'Free plán: 150k tokenů/den a 20 req/min. Přihlášení přes Discord, bez karty.',
    headers: (key) => ({ ...bearer(key), 'User-Agent': 'czek-ai/1.0' }),
    listModels(key) {
      return keyedList(this, key, (m) => CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id));
    },
  },
  {
    id: 'sealion',
    name: 'SEA-LION (AI Singapore)',
    baseUrl: 'https://api.sea-lion.ai/v1',
    needsKey: true,
    keyUrl: 'https://sea-lion.ai',
    note: 'Oficiální API od AI Singapore. Přihlášení přes Google, bez karty, bez regionálního omezení, trvalý free tier 10 req/min.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => !NOT_CHAT.test(m.id));
    },
  },
  {
    id: 'radeon',
    name: 'AMD Radeon Cloud',
    baseUrl: 'https://developer.amd.com.cn/radeon/api/v1',
    needsKey: true,
    keyUrl: 'https://developer.amd.com.cn/radeon',
    note: 'Sdílené veřejné Model API od AMD – zdarma bez čerpání GPU kreditů. Experimentální nabídka modelů.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => !NOT_CHAT.test(m.id));
    },
  },
  {
    id: 'tokenreply',
    name: 'TokenReply',
    baseUrl: 'https://api.tokenreply.com/v1',
    needsKey: true,
    keyUrl: 'https://tokenreply.com',
    note: 'OpenAI-kompatibilní relay s free reasoning modely (některé vyžadují propojení s Discordem).',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /:free$/i.test(m.id) || (CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id)));
    },
  },
  {
    id: 'dashscope',
    name: 'Alibaba Cloud Model Studio (DashScope Intl)',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    needsKey: true,
    keyUrl: 'https://modelstudio.console.alibabacloud.com/?tab=model#/api-key',
    note: 'Oficiální mezinárodní endpoint (Singapur). Nový účet dostane 1M tokenů na model, jen na 90 dní, a hodně modelů už zdarma není.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => /qwen|deepseek|glm|kimi/i.test(m.id) && !NOT_LLM.test(m.id), [
        'qwen3.8-flash',
        'qwen3.7-plus',
        'qwen3.8-max',
        'qwen4-max',
      ]).then((l) => l.map((m) => ({ ...m, tools: m.tools ?? true })));
    },
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.com/v1',
    needsKey: true,
    keyUrl: 'https://cloud.siliconflow.com/account/ak',
    note: 'Mezinárodní OpenAI-kompatibilní brána. Vybrané bezplatné/promo modely (DeepSeek, Qwen) a vstupní kredity po registraci; nabídka zdarma se průběžně mění.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, (m) => CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id), [
        'deepseek-ai/DeepSeek-V3',
        'deepseek-ai/DeepSeek-R1',
        'Qwen/Qwen3-8B',
        'Qwen/Qwen3-14B',
        'Qwen/Qwen3-32B',
      ]);
    },
  },
  // --- přidáno 7. 11. 2026 (ověřeno živě nebo podle oficiální dokumentace) ---
  {
    id: 'ovh',
    name: 'OVHcloud AI Endpoints',
    baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1',
    needsKey: false,
    keyUrl: 'https://endpoints.ai.cloud.ovh.net',
    note: 'Evropský poskytovatel, funguje bez klíče i registrace: gpt-oss-120b, Qwen3.5 397B, Llama 3.3 70B… Bez klíče od listopadu 2026 jen 1 dotaz na model a IP za rok (změřeno 20. 11.: hlavička x-ratelimit-limit-year: 1, pak 429 do 1. 1.) – prakticky jen záloha. S klíčem se platí za tokeny.',
    headers: (key) => bearer(key),
    listModels(key) {
      return listOpenAIModels(this, key, (m) => !/stable-diffusion|whisper|guard|bge|e5|embed|\bvl\b|-vl-|vision/i.test(m.id))
        .then((l) => l.map((m) => ({ ...m, tools: /gpt-oss|qwen3|llama-3_3|mistral-small/i.test(m.id) ? true : null })));
    },
  },
  {
    id: 'llm7',
    name: 'LLM7.io',
    baseUrl: 'https://api.llm7.io/v1',
    needsKey: false,
    keyUrl: 'https://llm7.io',
    note: 'Funguje bez klíče (anonymně). S free tokenem z llm7.io má vyšší limity (~60 req/min, ~100 tis. tokenů/den). Zdarma jsou jen modely tieru „turbo“ (gpt-oss 20B, Codestral, Nemotron 3 Nano…), „pro“ modely jsou placené.',
    headers: (key) => bearer(key),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => String(m.tier).toLowerCase() !== 'pro' && (m.model_type || 'chat') === 'chat' && m.id && !NOT_CHAT.test(m.id))
        .map((m) => ({ id: m.id, context: (typeof m.context_window === 'object' ? m.context_window?.tokens : m.context_window) || null, tools: m.tools_calling ?? null }));
    },
  },
  {
    id: 'kilo',
    name: 'Kilo Gateway',
    baseUrl: 'https://api.kilo.ai/api/gateway',
    needsKey: false,
    keyUrl: 'https://kilo.ai',
    note: 'Free modely brány Kilo Code bez klíče (asi 200 požadavků/hod na IP): Nemotron 3 Ultra 550B, Beam, openrouter/free… Nabídka se často mění. Kilo uvádí, že vstupy free modelů může poskytovatel ukládat – nic citlivého.',
    headers: (key) => bearer(key),
    async listModels(key) {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => /:free$|-free$|\/free$/.test(m.id) || (m.pricing && explicitZeroPrice(m.pricing.prompt) && explicitZeroPrice(m.pricing.completion)))
        .filter((m) => (m.architecture?.output_modalities || ['text']).includes('text') && !NOT_CHAT.test(m.id) && (key || !/crouton-alpha/i.test(m.id)))
        .map((m) => ({ id: m.id, name: m.name, context: m.context_length || null, tools: (m.supported_parameters || []).includes('tools') || null }));
    },
  },
  {
    id: 'zai',
    name: 'Z.ai (GLM)',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    needsKey: true,
    keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    note: 'Oficiální API GLM od Z.ai. Zdarma jsou GLM-4.7-Flash (200k kontext), GLM-4.5-Flash a GLM-4.6V-Flash (vidí obrázky), ostatní GLM jsou placené. Jen 1 souběžný požadavek. Klíč typu Standard (ne GLM Coding Plan).',
    headers: (key) => bearer(key),
    // Z.ai nemá /models; zdarma podle ceníku docs.z.ai (7. 11. 2026)
    listModels() {
      return Promise.resolve([
        { id: 'glm-4.7-flash', context: 200000, tools: null },
        { id: 'glm-4.5-flash', context: 128000, tools: null },
        { id: 'glm-4.6v-flash', context: 128000, tools: null },
      ]);
    },
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts',
    needsKey: true,
    keyUrl: 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai',
    keyHint: 'Account ID:API token',
    note: '10 000 neuronů denně zdarma (gpt-oss-120b, Llama 4 Scout, Qwen3, GLM-4.7-Flash, Gemma 4…). Klíč zadej jako „Account ID:API token“: v Cloudflare → Workers AI → Use REST API vytvoř token a zkopíruj i Account ID. Kimi, DeepSeek V4 a GLM 5 jsou tu jen placené.',
    splitKey(key) {
      const s = String(key || '');
      const i = s.indexOf(':');
      return i > 0 ? { account: s.slice(0, i).trim(), token: s.slice(i + 1).trim() } : { account: '', token: s.trim() };
    },
    chatUrlFor(key) { return `${this.baseUrl}/${this.splitKey(key).account}/ai/v1/chat/completions`; },
    headers(key) { return bearer(this.splitKey(key).token); },
    async listModels(key) {
      const PAID = /kimi|deepseek-v4|glm-5/i; // jen s placeným Workers / AI Gateway kredity
      const { account, token } = this.splitKey(key);
      if (!account || !token) throw new Error('Klíč zadej jako „Account ID:API token“');
      try {
        const j = await getJson(`${this.baseUrl}/${account}/ai/models/search?task=Text%20Generation&per_page=200`, bearer(token));
        const list = (j.result || []).filter((m) => m.name && !PAID.test(m.name)).map((m) => {
          const prop = (id) => (m.properties || []).find((p) => p.property_id === id)?.value;
          return { id: m.name, context: Number(prop('context_window')) || null, tools: String(prop('function_calling')) === 'true' ? true : null };
        });
        if (list.length) return list;
      } catch (e) { if (e.status === 401 || e.status === 403) throw e; }
      return [ // záloha, kdyby vyhledávání modelů nešlo
        { id: '@cf/openai/gpt-oss-120b', context: 128000, tools: true },
        { id: '@cf/openai/gpt-oss-20b', context: 128000, tools: true },
        { id: '@cf/meta/llama-4-scout-17b-16e-instruct', context: 131000, tools: null },
        { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', context: 24000, tools: null },
        { id: '@cf/qwen/qwen3-30b-a3b-fp8', context: 32000, tools: true },
        { id: '@cf/qwen/qwen3.8-27b', context: null, tools: null },
        { id: '@cf/zai-org/glm-4.7-flash', context: null, tools: null },
        { id: '@cf/google/gemma-4-26b-a4b-it', context: null, tools: null },
        { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', context: null, tools: null },
        { id: '@cf/nvidia/nemotron-3-120b-a12b', context: null, tools: null },
      ];
    },
  },
  {
    id: 'cohere',
    name: 'Cohere',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    needsKey: true,
    keyUrl: 'https://dashboard.cohere.com/api-keys',
    note: 'Trial klíč zdarma: 1000 volání měsíčně, 20/min, jen nekomerční použití. Command A, Command R+, Aya.',
    headers: (key) => bearer(key),
    async listModels(key) {
      try {
        const j = await getJson('https://api.cohere.com/v1/models?endpoint=chat&page_size=100', bearer(key));
        const list = (j.models || []).filter((m) => m.name && !NOT_CHAT.test(m.name)).map((m) => ({ id: m.name, context: m.context_length || null, tools: (m.features || []).includes('tools') || (m.features || []).includes('tool_use') || null }));
        if (list.length) return list;
      } catch (e) { if (e.status === 401 || e.status === 403) throw e; }
      return ['command-a-03-2025', 'command-r-plus-08-2024', 'command-r-08-2024', 'command-r7b-12-2024'].map((id) => ({ id, context: 128000, tools: true }));
    },
  },
  {
    id: 'unorouter',
    name: 'UnoRouter',
    baseUrl: 'https://api.unorouter.com/v1',
    needsKey: true,
    keyUrl: 'https://unorouter.com',
    note: 'Router třetí strany se 160+ modely s příponou :free (DeepSeek V4 Flash, GLM 5.3 Flash, GLM-4.7-Flash, Qwen, Cohere…). Přihlášení přes GitHub nebo Discord, bez karty. Asi 1 požadavek/min na model. Neposílej přes něj citlivá data.',
    headers: (key) => bearer(key),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => /:free$/.test(m.id) && !NOT_CHAT.test(m.id) && (m.supported_endpoint_types || ['openai']).includes('openai'))
        .map((m) => ({ id: m.id, context: m.context_length || null, tools: null }));
    },
  },
  // ---- routery a brány s free modely (ověřeno 8. 11. 2026 z jejich veřejných /models a stránek; s klíčem
  //      neotestováno – klíč si uživatel vytvoří sám). Všechny OpenAI-kompatibilní, bez karty, není-li uvedeno jinak.
  {
    id: 'requesty',
    name: 'Requesty',
    baseUrl: 'https://router.requesty.ai/v1',
    needsKey: true,
    keyUrl: 'https://app.requesty.ai/sign-up',
    note: 'Router s free modely: Nemotron 3 Ultra 550B a Super 120B (1M kontext), Gemma 4 31B, Leanstral, Ling 3.1 Flash… Zdarma 200 požadavků/den dohromady, bez karty.',
    headers: (key) => bearer(key),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => zeroPrice(m.input_price, m.output_price) && (m.api || 'chat') === 'chat' && !NOT_CHAT.test(m.id))
        .map((m) => ({ id: m.id, context: m.context_window || null, tools: m.supports_tool_calling ?? null }));
    },
  },
  {
    id: 'orcarouter',
    name: 'OrcaRouter',
    baseUrl: 'https://api.orcarouter.ai/v1',
    needsKey: true,
    keyUrl: 'https://www.orcarouter.ai/offers',
    note: 'Router s modely za $0: DeepSeek V4.1 Flash a V4 Flash, GLM 5.3 Flash, Tencent Hy3 (10 požadavků/min, 50/den) a Hy4 Preview (50/min, 250/den). Free modely jen pro účty s GitHubem, který má nějakou historii (nový účet až po čekací době).',
    headers: (key) => bearer(key),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => /-free$|\/free$/.test(m.id) && !/orcaverify/.test(m.id) && !NOT_CHAT.test(m.id))
        .map((m) => ({ id: m.id, name: m.name, context: m.context_length || null, tools: (m.supported_parameters || []).includes('tools') || null }));
    },
  },
  {
    id: 'routeway',
    name: 'RouteWay',
    baseUrl: 'https://api.routeway.ai/v1',
    needsKey: true,
    keyUrl: 'https://routeway.ai',
    note: 'Router s modely :free: DeepSeek V4.1 Flash, MiniMax M3.1 Flash, Muse Glimmer 30B, Gemma 4… Asi 5 požadavků/min a 200/den. Kontext free modelů jen 42–131k.',
    headers: (key) => ({ ...bearer(key), 'User-Agent': 'Mozilla/5.0 czek-ai/1.0' }),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => /:free$/.test(m.id) && m.available !== false && !NOT_CHAT.test(m.id))
        .map((m) => ({ id: m.id, name: m.name, context: m.context_length || null, tools: (m.supported_parameters || []).includes('tools') || null }));
    },
  },
  {
    id: 'bazaarlink',
    name: 'BazaarLink',
    baseUrl: 'https://api.bazaarlink.ai/v1',
    needsKey: true,
    keyUrl: 'https://bazaarlink.ai/free',
    note: 'Brána s free modely: DeepSeek V4 Flash, Qwen 3.7 Flash, Nemotron 3.5 Lightning, Beam, auto:free (1M kontext). Bez karty 10 požadavků/min, 60 „jednotek“/den (delší vstup spotřebuje víc), 2 souběžné.',
    headers: (key) => bearer(key),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        // každý free model má i alias bez prefixu – brát jen kanonické ID s :free
        .filter((m) => /:free$/.test(m.id) && zeroPrice(m.pricing?.prompt, m.pricing?.completion) && !NOT_CHAT.test(m.id))
        .map((m) => ({ id: m.id, name: m.name, context: m.context_length || null, tools: null }));
    },
  },
  {
    id: 'airforce',
    name: 'Api.Airforce',
    baseUrl: 'https://api.airforce/v1',
    needsKey: true,
    keyUrl: 'https://api.airforce/signup/',
    note: 'POZOR: modely zdarma skončily, v prosinci 2026 je všech 663 modelů placených. Neoficiální brána, citlivá data přes ni neposílej.',
    headers: (key) => bearer(key),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => m.tier === 'free' && m.supports_chat && m.status !== 'major_outage' && !NOT_CHAT.test(m.id))
        .map((m) => ({ id: m.id, context: m.max_tokens || null, tools: null }));
    },
  },
  {
    id: 'xkiro',
    name: 'xKiro',
    baseUrl: 'https://api.xkiro.com/v1',
    needsKey: true,
    keyUrl: 'https://xkiro.com',
    note: 'Router, zdarma 5M tokenů/den na účet: Mistral Large a Medium 3.5, Devstral Medium, Codestral, Cohere Command A, Big Pickle… Po vyčerpání do obnovy limitu chyba 429.',
    headers: (key) => bearer(key),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => m.access_tier === 'free' && (!m.modality || /chat|text/.test(JSON.stringify(m.modality))) && !NOT_CHAT.test(m.id))
        .map((m) => ({ id: m.id, name: m.display_name, context: m.context_length || null, tools: m.capabilities?.tools ?? null }));
    },
  },
  {
    // 23. 12. 2026 ověřeno na munito.ai/pricing: trvalý free tier po ověření telefonu, bez karty, volání nástrojů ano
    id: 'munito',
    name: 'Munito AI',
    baseUrl: 'https://api.munito.ai/inference/v1',
    needsKey: true,
    keyUrl: 'https://console.munito.ai/keys',
    note: 'DeepSeek V4.1 Flash zdarma (v našem měření nejlepší na kód). Francouzská firma, trvalý free tier s denním limitem na model; stačí ověřit telefon, bez karty.',
    noteEn: 'Free DeepSeek V4.1 Flash (best at code in our tests). French company, standing free tier with a daily limit per model; phone verification, no card.',
    headers: (key) => bearer(key),
    listModels(key) { return keyedList(this, key, (m) => /deepseek|glm-?[5-9]|qwen-?(3\.[6-9]|[4-9])|inkling|kimi|minimax/i.test(m.id) && !/ablit|uncensor|ocr/i.test(m.id), ['deepseek-ai/deepseek-v4.1-flash-1214', 'deepseek-ai/deepseek-v4.1-flash-1017', 'zai-org/glm-5.3-flash']); },
  },
  {
    id: 'tokenharbor',
    name: 'TokenHarbor',
    baseUrl: 'https://tokenharbor.ai/v1',
    needsKey: true,
    keyUrl: 'https://tokenharbor.ai/models?category=free',
    note: 'Modely :free (DeepSeek V4.1 Flash, MiMo V2.6 Flash) s klouzavým týdenním limitem, 60 požadavků/min. V účtu musíš nejdřív zapnout free trasy. Po zapnutí si mohou ukládat dotazy a odpovědi.',
    headers: (key) => bearer(key),
    listModels(key) { return keyedList(this, key, (m) => /:free$/.test(m.id), ['deepseek-v4.1-flash:free', 'mimo-v2.6-flash:free']); },
  },
  {
    id: 'nara',
    name: 'NaraRouter',
    baseUrl: 'https://router.bynara.id/v1',
    needsKey: true,
    keyUrl: 'https://bynara.id',
    note: 'Free plán: 7M tokenů/den, 15 požadavků/min, 8 modelů (MiniMax M3, Mistral Large a Medium 3.5, Qwen 3.8 27B, Step 3.7 Flash, Laguna S, Agnes). API odpovídá až po propojení účtu s Telegramem.',
    headers: (key) => bearer(key),
    listModels(key) {
      return keyedList(this, key, () => true, ['minimax-m3-free', 'mistral-large', 'mistral-medium-3-5', 'qwen3.8-27b', 'stepfun-3.7-flash', 'laguna-s-2.1', 'agnes-2.5-flash', 'agnes-2.0-flash']);
    },
  },
  {
    id: 'agnes',
    name: 'Agnes AI',
    baseUrl: 'https://apihub.agnes-ai.com/v1',
    needsKey: true,
    keyUrl: 'https://agnes-ai.com',
    note: 'Trvale zdarma, bez karty: vlastní modely Agnes 2.0 / 2.5 / 3.0 Flash. Na programování spíš slabší, hodí se jako záloha.',
    headers: (key) => bearer(key),
    listModels(key) { return keyedList(this, key, () => true, ['agnes-3.0-flash', 'agnes-2.5-flash', 'agnes-2.0-flash']); },
  },
  {
    id: 'arcee',
    name: 'Arcee AI',
    baseUrl: 'https://api.arcee.ai/api/v1',
    needsKey: true,
    keyUrl: 'https://arcee.ai',
    note: 'Zdarma model Trinity Large Thinking (262k kontext), bez karty. Seznam modelů ukáže až s klíčem.',
    headers: (key) => bearer(key),
    listModels(key) { return keyedList(this, key, (m) => /trinity/i.test(m.id)); },
  },
  {
    id: 'vercel',
    name: 'Vercel AI Gateway',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    needsKey: true,
    keyUrl: 'https://vercel.com/docs/ai-gateway/pricing',
    note: 'Free modely za $0 (Nemotron 3.5 Lightning, Beam, Glyph Cluster) a k tomu $5 měsíčně na vybrané placené modely. POZOR: free kredit funguje až po zadání platební karty k týmu. Po koupi kreditu měsíční free kredit končí.',
    headers: (key) => bearer(key),
    async listModels() {
      const j = await getJson(`${this.baseUrl}/models`, {});
      return (j.data || [])
        .filter((m) => (m.type || 'language') === 'language' && zeroPrice(m.pricing?.input, m.pricing?.output) && !NOT_CHAT.test(m.id))
        .map((m) => ({ id: m.id, name: m.name, context: m.context_window || null, tools: (m.tags || []).includes('tool-use') || null }));
    },
  },
  // ---- ze seznamu github.com/OuterSpacee/free-ai-apis: jednorázový kredit nebo nejasný free tier.
  // Všechny jsou OpenAI-kompatibilní (adresy ověřené 8. 11. 2026: /models odpovídá 200/401). Bez klíče se nepoužijí.
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    needsKey: true,
    keyUrl: 'https://api.together.ai/settings/api-keys',
    note: 'Bez nabídky zdarma, platí se za tokeny. DeepSeek, Qwen3 Coder, Kimi, GLM, Llama…',
    headers: (key) => bearer(key),
    listModels(key) {
      return listOpenAIModels(this, key, (m) => (m.raw?.type || 'chat') === 'chat' && CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id));
    },
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    needsKey: true,
    keyUrl: 'https://fireworks.ai/account/api-keys',
    note: 'Bez nabídky zdarma, platí se za tokeny. Rychlé DeepSeek, Kimi, Qwen3 Coder, GLM.',
    headers: (key) => bearer(key),
    listModels(key) {
      return listOpenAIModels(this, key, (m) => CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id));
    },
  },
  {
    id: 'deepinfra',
    name: 'DeepInfra',
    baseUrl: 'https://api.deepinfra.com/v1/openai',
    needsKey: true,
    keyUrl: 'https://deepinfra.com/dash/api_keys',
    note: 'Bez nabídky zdarma: chce kartu nebo předplacený kredit, pak levné. Veřejný seznam modelů.',
    headers: (key) => bearer(key),
    listModels(key) {
      return listOpenAIModels(this, key, (m) => CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id));
    },
  },
  {
    id: 'novita',
    name: 'Novita AI',
    baseUrl: 'https://api.novita.ai/openai',
    needsKey: true,
    keyUrl: 'https://novita.ai/settings/key-management',
    note: 'Zkušební kredit jen pro některé účty, pak placené.',
    headers: (key) => bearer(key),
    listModels(key) {
      return listOpenAIModels(this, key, (m) => CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id));
    },
  },
  {
    id: 'hyperbolic',
    name: 'Hyperbolic',
    baseUrl: 'https://api.hyperbolic.xyz/v1',
    needsKey: true,
    keyUrl: 'https://app.hyperbolic.ai/settings',
    note: 'Free tier / kredit po registraci (limity neuvádí), pak placené.',
    headers: (key) => bearer(key),
    listModels(key) {
      return listOpenAIModels(this, key, (m) => CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id));
    },
  },
  {
    id: 'aimlapi',
    name: 'AI/ML API',
    baseUrl: 'https://api.aimlapi.com/v1',
    needsKey: true,
    keyUrl: 'https://aimlapi.com/app/keys',
    note: 'Agregátor, „free playground tier“ s omezeným využitím (čísla neuvádí), jinak placené.',
    headers: (key) => bearer(key),
    listModels(key) {
      return listOpenAIModels(this, key, (m) => /chat|completion/i.test(m.raw?.type || 'chat') && CHAT_FAMILIES.test(m.id) && !NOT_LLM.test(m.id));
    },
  },
  {
    id: 'deepseek',
    name: 'DeepSeek (vlastní účet)',
    baseUrl: 'https://api.deepseek.com',
    needsKey: true,
    keyUrl: 'https://platform.deepseek.com/api_keys',
    note: 'POZOR: placené (levné), bez free tieru – použij jen s vlastním kreditem. Oficiální DeepSeek API.',
    headers: (key) => bearer(key),
    listModels(key) {
      return listOpenAIModels(this, key).then((l) => l.map((m) => ({ ...m, tools: true })));
    },
  },
  {
    id: 'horde',
    name: 'AI Horde (komunitní)',
    baseUrl: 'https://aihorde.net/api/v2',
    needsKey: false,
    keyUrl: 'https://aihorde.net/register',
    note: 'Síť dobrovolníků s vlastními GPU, hlavně necenzurované komunitní modely. Funguje bez klíče; free klíč z registrace dá přednost ve frontě. Bez nativních nástrojů, menší kontext, odpověď přijde najednou.',
    kind: 'horde',
    headers: () => ({}),
    listModels() { return horde.listModels(); },
  },
  {
    id: 'ollama',
    name: 'Ollama (lokálně)',
    baseUrl: 'http://localhost:11434/v1',
    needsKey: false,
    local: true,
    keyUrl: 'https://ollama.com/download',
    note: 'Modely běžící na tvém PC. Zdarma navždy, bez limitů, jen tak rychlé jako tvoje GPU.',
    headers: (key) => bearer(key),
    listModels(key) { return listOpenAIModels(this, key).then((l) => l.map((m) => ({ ...m, tools: null }))); },
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (lokálně)',
    baseUrl: 'http://localhost:1234/v1',
    needsKey: false,
    local: true,
    keyUrl: 'https://lmstudio.ai',
    note: 'Lokální server LM Studia (Developer → Start Server).',
    headers: (key) => bearer(key),
    listModels(key) { return listOpenAIModels(this, key).then((l) => l.map((m) => ({ ...m, tools: null }))); },
  },
  {
    id: 'freellmapi',
    name: 'FreeLLMAPI',
    baseUrl: 'http://127.0.0.1:31415/v1',
    needsKey: true,
    local: true,
    keyUrl: 'http://127.0.0.1:31415',
    note: 'Spusť desktopový FreeLLMAPI, připoj v něm své účty s free kvótou a vlož sem jeho sjednocený API klíč. Modely s nástroji se zapojí automaticky. Dotazy mohou směřovat k externím poskytovatelům.',
    headers: (key) => bearer(key),
    async listModels(key) {
      if (!key) return [];
      const { data } = await getJson(`${this.baseUrl}/models?execution_status=ready`, this.headers(key), 3500);
      if (!Array.isArray(data)) throw new Error('FreeLLMAPI /v1/models: chybí seznam modelů');
      return data
        .filter((m) => typeof m?.id === 'string' && m.id && m.execution_status === 'ready' && m.available !== false && !NOT_CHAT.test(m.id))
        .map((m) => ({
          id: m.id,
          name: m.name,
          context: m.context_length || m.context_window || null,
          tools: Array.isArray(m.supported_parameters) ? m.supported_parameters.includes('tools') : null,
        }));
    },
  },
  {
    id: 'omniroute',
    name: 'OmniRoute (lokálně)',
    baseUrl: 'http://localhost:20128/v1',
    needsKey: false,
    local: true,
    keyUrl: 'https://github.com/diegosouzapw/OmniRoute',
    note: 'Lokální AI gateway (npm i -g omniroute && omniroute). Spojí další free účty, které v ní nastavíš.',
    headers: (key) => bearer(key),
    listModels(key) { return listOpenAIModels(this, key).then((l) => l.map((m) => ({ ...m, tools: null }))); },
  },
];

function makeCustomProvider(c) {
  return {
    id: c.id,
    name: c.name || c.id,
    baseUrl: String(c.baseUrl || '').replace(/\/+$/, ''),
    needsKey: false,
    custom: true,
    protocol: c.protocol || null,
    note: 'Vlastní OpenAI-kompatibilní endpoint.',
    headers: (key) => bearer(key),
    listModels(key) {
      if (c.models && c.models.trim()) {
        return Promise.resolve(c.models.split(/[\s,]+/).filter(Boolean).map((id) => ({ id, tools: null })));
      }
      return listOpenAIModels(this, key).then((l) => l.map((m) => ({ ...m, tools: m.tools ?? null })));
    },
  };
}

// Heuristika pořadí pro režim Auto: silnější kódovací modely dřív.
// Free modely, které 8. 11. 2026 v benchmarku (skutečné OpenCode, oprava 6 chyb v 5 souborech, test/capture-opencode.js
// bugfix) prošly 8/8: glyph-cluster za 6 kroků / 63k tokenů, beam-free 13 kroků, Nemotron 3 Ultra 11–15 kroků.
// Neprošly: cohere north-mini-code (2/8, vzdal to), stealth/crouton-alpha (403 bez účtu Kilo).
// 19. 11. 2026 (celá appka, těžší úloha: knihovna + fronta + časy proti 15 testům): tier Max s Nemotron 3 Ultra 15/15 za
// 120 s / 11 kroků, Gemini 3.6 Flash 15/15 za 199 s, Gemini 3 Flash 15/15 za 7 kroků; GLM 4.5 Flash 13/15 a nedokončil.
// 22. 11. 2026 (stejná úloha, docs/research/2026-11-22-claude-e2e/RESULTS.md): particle-1 15/15 za 40 s, ERNIE 5.5 Flash
// 15/15 za 50 s – do závodu vedle Nemotronu (ten 15/15 za 116–155 s).
// Od 22. 11. 2026 se seznam neskládá ručně: src/evidence.js + src/model-evidence.json (měření s datem, vyprší po 45 dnech).
// Regex výše uvedených modelů pouštěl i neměřené (gemini-3.7/3.8-flash) a staré měření nikdy nevypršelo.
const evidence = require('./evidence');
const PROVEN = evidence.matcher(evidence.load(), undefined, evidence.QUALITY);

// Dvě jména Googlu pro jeden model (odpověď hlásí to druhé, ověřeno 25. 12. 2026). V seznamu je jen druhé jméno.
const RENAMED = { 'gemini/gemini-4-helium': 'gemini/gemini-helium', 'gemini/gemini-3.5-flash': 'gemini/gemini-3.6-flash' };
/** Model, který si uživatel zvolil pod starým jménem (tiery, oblíbené), převede na nové, ať mu z výběru nezmizí. */
function renameChosen(s) {
  const to = (k) => (typeof k === 'string' ? RENAMED[k] || k : k?.key && RENAMED[k.key] ? { ...k, key: RENAMED[k.key] } : k);
  const list = (l) => { const seen = new Set(); return l.map(to).filter((k) => { const id = typeof k === 'string' ? k : k?.key; if (id == null) return true; if (seen.has(id)) return false; seen.add(id); return true; }); };
  for (const t of Object.values(s?.tiers || {})) if (Array.isArray(t?.models)) t.models = list(t.models);
  if (Array.isArray(s?.favorites)) s.favorites = list(s.favorites);
  return s;
}

// Jemné odlišení verzí uvnitř téže rodiny (5.6 > 5.5 > 5.4 > 5.3 > 5.2 > 5.1 > 5.0 > 5-turbo > 4.8 > 4.6).
function versionBonus(rawId) {
  const m = rawId.match(/(?:glm|gemini|qwen|deepseek[-_.]?v|kimi[-_.]?k|minimax[-_.]?m|mimo[-_.]?v|claude[-_](?:opus|sonnet|haiku|fable)|claude|gpt|grok|nemotron|mistral[-_](?:large|medium|small)|gemma)[-_.]?(\d+)(?:[._-](\d))?(?![\d]*b\b)/);
  if (!m) return 0;
  const v = Math.min(4, Number(m[1]) * 0.5 + Number(m[2] || 0) * 0.05);
  return /-turbo\b/.test(rawId) ? Math.max(0, v - 0.15) : v;
}

// Orientační váha velikosti jen pro neznámé rodiny mimo tabulku Arena.ai (aby 120B/550B v názvu nepřebíjelo Elo).
function effectiveSizeB(rawId) {
  const total = rawId.match(/(?<![a-z\d.])(\d+(?:\.\d+)?)b\b/);
  if (!total) return null;
  const t = Number(total[1]);
  const act = rawId.match(/[-_]a(\d+(?:\.\d+)?)b\b/) || rawId.match(/\b\d+a(\d+(?:\.\d+)?)b\b/);
  return act ? Math.sqrt(t * Number(act[1])) : t;
}

// Žebříčkové skóre podle Arena.ai (LMArena Text + Code/WebDev, prosinec 2026).
// 1 bod ve scoreModel = 1 Arena Elo bod nad 1000 (např. 1528 Elo → 528), takže pořadí přímo odpovídá veřejným benchmarkům.
const ARENA_ELO = [
  [/\bgpt-6(?:\.\d+)?[-_.]?astra/i, 1550],
  [/claude[-_]opus[-_]?5[._-]6/i, 1535],
  [/gemini-(?:4-)?carbon(?!.*lite)/i, 1528],
  [/gemini-(?:4-)?argon(?!.*lite)/i, 1523],
  [/gemini-(?:4-)?neon(?!.*lite)/i, 1515],
  [/claude[-_]fable[-_]?5[._-]?2/i, 1510],
  [/claude[-_]opus[-_]?5[._-]5/i, 1508],
  [/claude[-_]fable[-_]?5(?:[._-]1)?(?![._-]\d)/i, 1504],
  [/claude[-_]opus[-_]?(?:5(?![._-]\d)|4[._-][6-9])/i, 1502],
  [/gemini-3(?:\.\d+)?-pro/i, 1500],
  [/gemini-3\.8-flash(?!-lite)/i, 1498],
  [/glm[-_.]?5[._-][4-9](?!.*(?:flash|air))/i, 1494],
  [/mimo[-_.]v2\.[6-9][-_.]pro/i, 1491],
  [/glm[-_.]?5[._-]3(?!.*(?:flash|air))/i, 1488],
  [/kimi[-_]?k3(?:\.\d+)?(?:[-_.]pro)?/i, 1486],
  [/\bgpt-5[._-][5-9](?!.*(?:terra|mini|nano))/i, 1485],
  [/qwen-?3\.8[-_.]?(?:2\.4t|max|plus|pro|coder)|qwen-?4[-_.]?(?:max|plus|pro|coder)(?!.*a\d+b)/i, 1483],
  [/deepseek[-_.]?v4(?:\.\d+)?(?:[-_.]pro)?(?!.*flash)/i, 1482],
  [/claude[-_]sonnet[-_]?5/i, 1478],
  [/gemini-(?:4-)?(?:hydrogen|helium)(?!.*lite)/i, 1478],
  [/gemini-3\.7-flash(?!-lite)/i, 1477],
  [/gemini-3\.6-flash(?!-lite)/i, 1475],
  [/deepseek[-_.]?v4\.[1-9][-_.]?flash/i, 1474],
  [/glm[-_.]?5(?:\.\d+)?[-_.]?flash/i, 1472],
  [/\bgpt-5(?![.0-9]*[-_]?(?:mini|nano))|\bo[34](?![-_]?mini)\b/i, 1468],
  [/grok-4(?![-_]?mini)/i, 1466],
  [/claude[-_]sonnet[-_]?4[._-][5-9]/i, 1465],
  [/glm[-_.]?5[._-]2(?!.*flash)/i, 1464],
  [/glm[-_.]?5[._-]1(?!.*flash)/i, 1461],
  [/minimax[-_]?m3(?!.*flash)/i, 1460],
  [/glm[-_.]?5(?:[-_.]?turbo)?(?!.*(?:flash|[._-]\d))/i, 1458],
  [/gemma-?4[-_:]?31b/i, 1452],
  [/qwen3\.5-397b/i, 1451],
  [/mistral-large-4/i, 1450],
  [/qwen-?3-?coder.*480/i, 1444],
  [/kimi[-_]?k2\.7[-_.]?code/i, 1442],
  [/gemma-?4[-_:]?26b/i, 1441],
  [/kimi[-_]?k2(?:\.[5-9]|-instruct)?/i, 1438],
  [/deepseek[-_.]?v4[-_.]?flash|qwen3-235b|llama-3\.1-405b/i, 1434],
  [/nemotron[-_.]?3[-_.]?ultra|nemotron-ultra-253b/i, 1426],
  [/deepseek[-_.]?(?:v3|r1(?!-distill)|chat)/i, 1418],
  [/gemini-2\.5-pro/i, 1415],
  [/glm[-_.]?4\.[67](?!.*flash)/i, 1404],
  [/minimax[-_]?m2\.[5-9]/i, 1400],
  [/gemini-3-flash(?!-lite)/i, 1398],
  [/\bgpt-4\.1(?![-_]?(?:mini|nano))|\bgpt-4o(?!-mini)|grok-3(?!-mini)/i, 1395],
  [/gemini-2\.5-flash(?!-lite)/i, 1390],
  [/devstral-(?:medium|large)|magistral-medium/i, 1380],
  [/mistral-large/i, 1375],
  [/qwen-?3-?coder(?!.*(?:30b|14b|7b|flash))/i, 1370],
  [/gpt-oss[-_:]?120b/i, 1360],
  [/nemotron-3\.5-super|nemotron-3-(?:super-)?120b/i, 1350],
  [/minimax[-_]?m3.*flash|hy4[-_.]?\d*[-_.]?flash|particle-1(?=$|[:/])|glyph-cluster|beam(?:-free|-1\.0|-contributor)?(?=$|[:/])/i, 1345],
  [/qwen-?[34](?:\.[6-8])?-(?:35b|32b|27b)(?!.*a[1-4]b)|command-a|mistral-medium|devstral|big-pickle|trinity-large|ernie-5|claude[-_]?haiku|\bgpt-5-mini|\bgpt-4\.1-mini|\bo[34]-mini/i, 1330],
  [/qwen4-35b-a3b|qwen3\.[56]-35b-a3b|qwen3-30b-a3b|qwen-?[34][-_.]?(?:\d[-_.]?)?flash|nemotron-3\.5-lightning/i, 1320],
  [/gemini-3\.[5-9]-flash-lite|llama-3[._]3-70b|llama-4-(?:maverick|scout)|glm[-_.]?4\.[5-7]v?(?:[-_.]flash)?/i, 1290],
  [/mimo[-_.]v2\.[6-9][-_.]flash/i, 1265],
  [/gemini-[23](?:\.[0-4])?-flash-lite|gpt-oss[-_:]?20b|openai-fast|codestral|nemotron-?(?:3-nano|nano-?3|3-omni)|mistral-small|magistral-small|qwen3\.5-(?:27b|14b)|mixtral/i, 1230],
  [/ministral|inkling-2-(?:mini|small)|solar-mini|clef-flash|flint|muse[-_.]?ember|qwen3\.5-9b|laguna-xs|olala.*mini|lfm.*1\.7b|(?<!ge)mini(?!max)|nano|\blite\b|tiny|(?<![a-z\d.])[1-9](?:\.\d+)?b\b|(?<![a-z\d.])\d{2,3}m\b/i, 1140],
];

function arenaElo(rawId) {
  for (const [re, elo] of ARENA_ELO) if (re.test(rawId)) return elo;
  const eb = effectiveSizeB(rawId);
  return eb != null ? Math.min(1340, 1120 + Math.log2(eb + 1) * 28) : 1240;
}

function scoreModel(m) {
  // Skóre rodiny výhradně z m.id (popisek m.name nesmí zdědit cizí identitu, viz test/tiers.js).
  const rawId = String(m.id || '').toLowerCase();
  let s = arenaElo(rawId) - 1000;
  if (m.tools === true) s += 3; // jen mírná přednost před neznámým (null), aby API bez příznaku tools neztrácelo 20 bodů
  else if (m.tools === false) s -= 120;
  if (/coder|devstral|kimi-k2\.7-code/.test(rawId) && !/qwen2\.5-coder-[1-9]b/.test(rawId)) s += 2;
  s += versionBonus(rawId);
  if (m.context) s += Math.min(2, Math.log2(m.context / 32000 + 1));
  if (PROVEN.test(m.id)) s += 15; // ověřený měřením na skutečné úloze agenta (+15 Elo, src/evidence.js)
  else if (PROVEN.weak(m.id)) s -= 12; // opakovaně pod polovinou úspěšných samostatných úloh
  if (m.local) s -= 20; // lokální nechme jako zálohu (bývají pomalejší)
  if (m.eta != null) s += Math.min(5, m.workers || 1) - Math.min(25, m.eta / 10); // AI Horde: kratší fronta dřív
  return s;
}

/** Adresa /chat/completions poskytovatele (u Cloudflare závisí na Account ID v klíči). */
function chatUrlOf(p, key) {
  if (typeof p.chatUrlFor === 'function') return p.chatUrlFor(key);
  return p.chatUrl || `${p.baseUrl}/chat/completions`;
}

// Anglické popisy a názvy pro okno nastavení (jazyk English). Česky zůstává `note` přímo u poskytovatele.
const EN = {
  opencode: ['Free OpenCode models (DeepSeek Flash, MiMo, Nemotron…). OpenCode uses them without a key in automatically managed tiers. On failure, czek-ai continues through the selected tier.'],
  openrouter: ['Models with the :free suffix. About 50 requests/day free, 1000/day after a $10 top-up.'],
  pollinations: ['Works without a key or sign-up (anonymous tier). Slower, smaller models; a good backup.'],
  groq: ['Very fast, no card. The limit is about 8,000 tokens per minute, so an agent step does not fit; good for short questions.'],
  gemini: ['Free in AI Studio (Flash, Flash-Lite, Gemma), large context. Google may use content from the free tier to improve its products, so do not send anything sensitive.'],
  cerebras: ['Extremely fast, but the lasting free tier is gone: only a $5 trial for 30 days, with a payment method.'],
  mistral: ['NOTE: free accounts no longer have API access (error 402); it needs pay-as-you-go or a subscription. Older keys may keep working.'],
  nvidia: ['Free for developers (~40 req/min). Dozens of open models: Kimi K3.1 Pro, DeepSeek V4.1, GLM 5.3, Qwen, Nemotron…'],
  huggingface: ['Router across dozens of inference providers. A free account no longer has any credit (error 402); buy credits or get PRO.'],
  sambanova: ['Free without a card: gpt-oss-120b and Gemma 4 31B, but only 20 requests and 200,000 tokens per day. A small backup.'],
  modelscope: ['About ~125 free requests/day (~250 daily magic-grain quota), DeepSeek/Qwen/GLM. NOTE: requires an Alibaba Cloud CHINA-site (cn) account with Chinese real-name verification; unbound tokens return 401.'],
  cheapllm: ['Free host for DeepSeek V4.1 Flash (deepseek-v4.1-flash-1017). Email sign-up, no card. Queues under load instead of returning 429.'],
  dlnew: ['DeepSeek V4.1 Flash free: 10 million tokens a week (a repeated start of the request counts only 2%), resets on Monday. GitHub sign-in, no card. Long agent steps fit.'],
  aihubmix: ['Only 10 trial requests until you add credit. After that GLM 5.3, MiMo V2.6 Pro, MiniMax M3 and more are free, each model with its own limit: 100 requests a day (MiniMax M3 500), 1 million tokens a day, 5 requests a minute.'],
  freeinference: ['GLM 5.3 Flash and DeepSeek V4 Flash with a 1M context from researchers at Harvard, no card, the daily allowance resets at 0:00 UTC. Adults only. Requests and replies are stored for research and may be published after anonymisation, so do not send anything private.'],
  dahl: ['100 million tokens once, a username is enough (no e-mail, no card): GLM 5.3 Flash, DeepSeek V4 Flash, MiniMax M2.7. After signing up, move tokens to the key on the account page, otherwise it returns error 402. The rest expires after 7 days without a request. Requests are processed by independent operators.'],
  zro: ['DeepSeek V4.1 Flash free every day, 256k context, no card. The size of the daily allowance is not stated. Requests from the free allowance may be stored.'],
  inferx: ['Free open models (DeepSeek V4 Flash, Qwen 3.6 27B and 35B, Gemma 4 31B) with 262k+ context. Its terms say requests are not stored. Limits not stated.'],
  inferbase: ['5,000 free requests a month, at most 100 a day, no card: DeepSeek V4 Flash, GPT-OSS 120B, Qwen 3.6 27B, Gemma 4 31B.'],
  vaaya: ['DeepSeek V4.1 Flash, GPT-OSS 120B and Gemma 4 free, 200,000 tokens a day (about three long agent steps), 30 requests a minute. GitHub account older than 90 days, no card.'],
  llmkiwi: ['Nemotron 3 Ultra and Super, MiniMax M3 and M2.5 free. Google or GitHub sign-in, no card. Limits not stated.'],
  longcat: ['Daily free quota from Meituan. Accepts email sign-up from outside mainland China (no Chinese ID verification required).'],
  anyapi: ['Free, no card, recurring 100k tokens/day on free and basic models (Llama 3.3 70B, Qwen3 Coder, Nemotron, Gemma).'],
  powertokens: ['Gateway with free glm-4.7-flash ($0/1M tokens). Returns temporary 429 when overloaded.'],
  navy: ['Free plan: 150k tokens/day and 20 req/min. Discord sign-in, no card.'],
  sealion: ['Official AI Singapore API. Google sign-in, no card, no region wall, recurring 10 req/min free tier.'],
  radeon: ['AMD shared public Model API – free without consuming GPU credits. Experimental lineup.'],
  tokenreply: ['OpenAI-compatible relay with free reasoning models (some require linking Discord).'],
  dashscope: ['Official international endpoint (Singapore). A new account gets 1M tokens per model for 90 days only, and many models are no longer free.'],
  siliconflow: ['International OpenAI-compatible gateway. Selected free/promo models (DeepSeek, Qwen) and sign-up credits; the free lineup rotates periodically.'],
  ovh: ['European provider, works without a key or sign-up: gpt-oss-120b, Qwen3.5 397B, Llama 3.3 70B… Without a key, since November 2026 only 1 request per model and IP per year (measured 20 Nov: header x-ratelimit-limit-year: 1, then 429 until 1 Jan) – practically a fallback only. With a key you pay for tokens.'],
  llm7: ['Works without a key (anonymously). A free token from llm7.io gives higher limits (~60 req/min, ~100k tokens/day). Only “turbo” tier models are free (gpt-oss 20B, Codestral, Nemotron 3 Nano…); “pro” models are paid.'],
  kilo: ['Free models of the Kilo Code gateway without a key (about 200 requests/hour per IP): Nemotron 3 Ultra 550B, Beam, openrouter/free… The offer changes often. Kilo says free-model prompts may be logged by the provider – nothing sensitive.'],
  zai: ['Official GLM API from Z.ai. Free: GLM-4.7-Flash (200k context), GLM-4.5-Flash and GLM-4.6V-Flash (sees images); other GLM models are paid. Only 1 concurrent request. Use a Standard key (not the GLM Coding Plan).'],
  cloudflare: ['10,000 neurons per day free (gpt-oss-120b, Llama 4 Scout, Qwen3, GLM-4.7-Flash, Gemma 4…). Enter the key as “Account ID:API token”: in Cloudflare → Workers AI → Use REST API create a token and copy the Account ID too. Kimi, DeepSeek V4 and GLM 5 are paid here.'],
  cohere: ['Free trial key: 1000 calls per month, 20/min, non-commercial use only. Command A, Command R+, Aya.'],
  unorouter: ['Third-party router with 160+ :free models (DeepSeek V4 Flash, GLM 5.3 Flash, GLM-4.7-Flash, Qwen, Cohere…). Sign in with GitHub or Discord, no card. About 1 request/min per model. Do not send sensitive data through it.'],
  requesty: ['Router with free models: Nemotron 3 Ultra 550B and Super 120B (1M context), Gemma 4 31B, Leanstral, Ling 3.1 Flash… 200 free requests/day in total, no card.'],
  orcarouter: ['Router with $0 models: DeepSeek V4.1 Flash and V4 Flash, GLM 5.3 Flash, Tencent Hy3 (10 requests/min, 50/day) and Hy4 Preview (50/min, 250/day). Free models only for accounts with a GitHub account that has some history (new accounts after a waiting period).'],
  routeway: ['Router with :free models: DeepSeek V4.1 Flash, MiniMax M3.1 Flash, Muse Glimmer 30B, Gemma 4… About 5 requests/min and 200/day. Free model context is only 42–131k.'],
  bazaarlink: ['Gateway with free models: DeepSeek V4 Flash, Qwen 3.7 Flash, Nemotron 3.5 Lightning, Beam, auto:free (1M context). Without a card: 10 requests/min, 60 “units”/day (longer input uses more), 2 concurrent.'],
  airforce: ['NOTE: the free models are gone, in December 2026 all 663 models are paid. Unofficial gateway; do not send sensitive data through it.'],
  xkiro: ['Router, 5M free tokens/day per account: Mistral Large and Medium 3.5, Devstral Medium, Codestral, Cohere Command A, Big Pickle… After the limit, error 429 until it resets.'],
  tokenharbor: ['Free models (DeepSeek V4.1 Flash, MiMo V2.6 Flash) with a rolling weekly limit, 60 requests/min. You must enable free routes in your account first. Once enabled, they may store prompts and replies.'],
  nara: ['Free plan: 7M tokens/day, 15 requests/min, 8 models (MiniMax M3, Mistral Large and Medium 3.5, Qwen 3.8 27B, Step 3.7 Flash, Laguna S, Agnes). The API answers only after linking the account with Telegram.'],
  agnes: ['Free forever, no card: own models Agnes 2.0 / 2.5 / 3.0 Flash. Rather weak for coding, useful as a backup.'],
  arcee: ['Free Trinity Large Thinking model (262k context), no card. The model list appears only with a key.'],
  vercel: ['$0 free models (Nemotron 3.5 Lightning, Beam, Glyph Cluster) plus $5 per month for selected paid models. NOTE: the free credit works only after adding a payment card to the team; buying credit ends the monthly free credit.'],
  together: ['No free offer, you pay for tokens. DeepSeek, Qwen3 Coder, Kimi, GLM, Llama…'],
  fireworks: ['No free offer, you pay for tokens. Fast DeepSeek, Kimi, Qwen3 Coder, GLM.'],
  deepinfra: ['No free offer: needs a card or prepaid credit, then cheap. Public model list.'],
  novita: ['Trial credit for some accounts only, then paid.'],
  hyperbolic: ['Free tier / credit after sign-up (limits not stated), then paid.'],
  aimlapi: ['Aggregator, a “free playground tier” with limited use (no numbers given), otherwise paid.'],
  deepseek: ['NOTE: paid (cheap), no free tier; use only with your own credit. Official DeepSeek API.', 'DeepSeek (own account)'],
  horde: ['Network of volunteers with their own GPUs, mostly uncensored community models. Works without a key; a free key from sign-up gives queue priority. No native tools, smaller context, the reply arrives at once.', 'AI Horde (community)'],
  ollama: ['Models running on your PC. Free forever, no limits, only as fast as your GPU.', 'Ollama (local)'],
  lmstudio: ['LM Studio’s local server (Developer → Start Server).', 'LM Studio (local)'],
  freellmapi: ['Start the FreeLLMAPI desktop app, connect your accounts with free quotas there and paste its unified API key here. Ready tool models join automatic routing. Requests may reach external providers.'],
  omniroute: ['Local AI gateway (npm i -g omniroute && omniroute). Combines other free accounts you set up in it.', 'OmniRoute (local)'],
};
for (const p of PROVIDERS) {
  if (EN[p.id]) { p.noteEn = EN[p.id][0]; if (EN[p.id][1]) p.nameEn = EN[p.id][1]; }
}

module.exports = { PROVIDERS, PROVEN, RENAMED, renameChosen, makeCustomProvider, scoreModel, getJson, isUncensored, UNCENSORED, chatUrlOf };
