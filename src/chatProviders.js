'use strict';

// These providers are picked explicitly in the chat. The free tier router never sees their credentials.
const PROVIDERS = [{
  id: 'czek-puter',
  name: 'Puter',
  keyUrl: 'https://puter.com/dashboard#account',
  baseURL: 'https://api.puter.com/puterai/openai/v1',
  keyEnv: 'CZEK_PUTER_CHAT_KEY',
  note: 'Používá kvótu a případný kredit tvého účtu Puter. Po připojení vybírej Puter přímo v chatu.',
  noteEn: 'Uses your Puter account quota and any credit. Select Puter explicitly in the chat model picker.',
  models: {
    'gpt-5.3-codex': { name: 'GPT-5.3 Codex', context: 131072, output: 8192 },
    'claude-sonnet-5-5': { name: 'Claude Sonnet 5.5', context: 131072, output: 8192 },
    'gpt-5.4-nano': { name: 'GPT-5.4 Nano', context: 131072, output: 8192 },
  },
}, {
  id: 'czek-free-llm-router',
  name: 'Free-LLM Router',
  keyUrl: 'https://free-llm.com/router/docs',
  baseURL: 'http://127.0.0.1:4000/v1',
  keyEnv: 'CZEK_FREE_LLM_ROUTER_KEY',
  note: 'Spusť Free-LLM Router na portu 4000 a vlož jeho klíč z panelu. Brána směruje dotazy na poskytovatele s bezplatnou kvótou.',
  noteEn: 'Run Free-LLM Router on port 4000 and enter the key from its dashboard. The router sends requests to providers with a free quota.',
  models: {
    'auto:coding': { name: 'Coding', context: 32768, output: 4096 },
    'auto:smart': { name: 'Smart', context: 32768, output: 4096 },
  },
}];

const sourceFor = id => PROVIDERS.find(source => source.id === id);

function configure(settings, env = process.env) {
  const block = {};
  for (const source of PROVIDERS) {
    const saved = settings.providers?.[source.id];
    const key = saved?.enabled !== false && saved?.key;
    if (!key) { delete env[source.keyEnv]; continue; }
    env[source.keyEnv] = key;
    block[source.id] = {
      name: source.name, npm: '@ai-sdk/openai-compatible',
      options: { baseURL: source.baseURL, apiKey: `{env:${source.keyEnv}}` },
      models: Object.fromEntries(Object.entries(source.models).map(([id, model]) => [id, {
        name: model.name, tool_call: true, limit: { context: model.context, output: model.output },
      }])),
    };
  }
  return block;
}

async function validate(source, key, fetchFn = fetch) {
  if (typeof key !== 'string' || key.length < 8 || key.length > 4096 || /\s/.test(key))
    throw new Error('Invalid API token.');
  if (source.id !== 'czek-free-llm-router') return;
  let response;
  try {
    response = await fetchFn(source.baseURL + '/models', {
      headers: { authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(3500),
    });
  } catch {
    throw new Error('Start Free-LLM Router at 127.0.0.1:4000 and retry.');
  }
  if ([401, 403].includes(response.status)) throw new Error('Free-LLM Router rejected its API key.');
  if (!response.ok) throw new Error('Free-LLM Router did not return its model catalog.');
  const result = await response.json();
  if (!Array.isArray(result.data) || !result.data.some(model => model?.id === 'auto:coding'))
    throw new Error('The local service does not expose the Free-LLM Router coding profile.');
}

module.exports = { PROVIDERS, sourceFor, configure, validate };
