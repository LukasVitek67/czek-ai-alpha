'use strict';
// Kroky programů s předplatným (Claude Code, Codex, Antigravity, ACP) v okně OpenCode. Jsou to volání nástroje pluginu, takže je OpenCode kreslilo
// jako „Voláno `codex`  Úprava a.js“ bez výstupu. Tady se při načtení rozhraní přesměrují na vlastní karty OpenCode: příkaz s výstupem,
// úprava s rozdílem, čtení, stránka. Druh kroku a data posílá src/agents/index.js (shape) a src/agents/change.js. Starší kroky bez druhu a
// pomocné nástroje se kreslí jako dřív; když se místo v novém OpenCode nenajde, nic se nemění.

/** Běží uvnitř rozhraní: krok a registr karet → komponenta, nebo undefined. */
function czekStep(part, registry) {
  const kind = /^(?:claude_code|codex|antigravity|acp)$/.test(part.tool) && part.state && part.state.input && part.state.input.kind;
  const name = { bash: 'bash', edit: 'edit', read: 'read', web: 'webfetch' }[kind], card = name && registry.render(name); if (!card) return undefined;
  const made = (window.__czekSteps = window.__czekSteps || {}); // stejná komponenta pro stejný druh, jinak by se karta při každé změně stavěla znovu
  return (made[kind] = made[kind] || ((props) => card(new Proxy(props, { get: (t, k) => (k === 'tool' ? name : k === 'metadata' ? t.metadata || {} : t[k]) }))));
}
const STEP_RE = /([\w$]+)\.render\(([\w$]+)\(\)\.tool\)\?\?([\w$]+)/g;
function patchSteps(code) {
  if ((code.match(STEP_RE) || []).length !== 1) return code;
  return code.replace(STEP_RE, (_a, registry, part, generic) => `(${czekStep})(${part}(),${registry})??${registry}.render(${part}().tool)??${generic}`);
}
module.exports = { patchSteps, czekStep, STEP_RE };
