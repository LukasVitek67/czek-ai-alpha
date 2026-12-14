'use strict';
// Slash příkazy czek-ai v OpenCode (po napsání „/“):
//   /ralph <úkol> [--max N], /ralph-stop   smyčka až do hotova (src/guard/ralph.mjs, podle ralph-loop od Anthropicu)
//   /unlazy <úkol>                          skill unlazy (github.com/Leonxlnx/unlazy, MIT)
//   pracovní režimy src/modes/*.md          z github.com/Jakeschincariol/unhinged-claude-skills (MIT), hrubá jména
//                                           přejmenovaná (appku používá i třída)
// Příkazy nejsou v promptu modelu, dokud je uživatel nepoužije.
const fs = require('fs');
const path = require('path');
const I18N = require('./i18n');

const MARK = 'czek-ai:'; // naše příkazy v konfiguraci poznáme podle začátku popisu
const MODES_DIR = path.join(__dirname, 'modes');
// anglické popisy do nabídky „/“ (české režimů jsou v jejich souborech)
const EN = {
  ralph: 'loop: repeats the task until it is finished and verified (--max 10)',
  'ralph-stop': 'stops the /ralph loop',
  unlazy: 'thorough work: write down what "done" means, then prove each point',
  rigor: 'maximum care: read everything, check every assumption',
  simple: 'the simplest version that works, nothing extra',
  minimal: 'the smallest possible change',
  'fix-build': 'fix build errors until the build passes',
  spec: 'turn an idea into a spec: requirements, tasks, done criteria',
  optimize: 'make a slow or bloated system faster and simpler',
  ideas: '20 quick ideas to pick from',
  speedrun: 'the shortest path to a working result',
  incident: 'something is on fire: stop the damage, then a small safe fix',
};

const RALPH = '$ARGUMENTS\n\n<czek-ralph>\nThis task runs in a czek-ai loop: after each reply czek-ai asks you to continue until the task is really finished. Do the whole task now with your tools and verify it. When EVERY part is finished and verified, end your reply with <promise>DONE</promise>. Never write it before that is true.\n</czek-ralph>';
const RALPH_STOP = '<czek-ralph-stop>\nThe user stopped the czek-ai loop. Reply with two sentences: what is finished and what is not.\n</czek-ralph-stop>';
const UNLAZY = 'Load the `unlazy` skill with the skill tool and follow it for this task:\n\n$ARGUMENTS';

function modes() {
  let files = [];
  try { files = fs.readdirSync(MODES_DIR).filter((f) => f.endsWith('.md')).sort(); } catch {}
  return files.map((f) => {
    const raw = fs.readFileSync(path.join(MODES_DIR, f), 'utf8').replace(/\r\n/g, '\n');
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
    const description = (fm?.[1].match(/^description:\s*(.+)$/m)?.[1] || f).trim();
    return { name: f.replace(/\.md$/, ''), description, template: (fm ? raw.slice(fm[0].length) : raw).trim() + '\n\nTask: $ARGUMENTS\n' };
  });
}

/** { jméno: { template, description } }; bez guardu chybí smyčka (tu řídí plugin). */
function commands({ guard = true } = {}) {
  const list = [
    ...(guard ? [
      { name: 'ralph', description: 'smyčka – opakuje úkol, dokud není hotový a ověřený (--max 10)', template: RALPH },
      { name: 'ralph-stop', description: 'ukončí smyčku /ralph', template: RALPH_STOP },
    ] : []),
    { name: 'unlazy', description: 'důsledná práce: nejdřív kritéria „hotovo“, pak je jedno po druhém ověřit', template: UNLAZY },
    ...modes(),
  ];
  return Object.fromEntries(list.map((c) => [c.name, { template: c.template, description: `${MARK} ${(I18N.lang === 'en' && EN[c.name]) || c.description}` }]));
}

/** Zapíše naše příkazy do konfigurace OpenCode; vlastní příkaz uživatele se stejným jménem nechá být. */
function applyCommands(cfg, on, o) {
  const cmds = cfg.command && typeof cfg.command === 'object' ? { ...cfg.command } : {};
  for (const [k, v] of Object.entries(cmds)) if (typeof v?.description === 'string' && v.description.startsWith(MARK)) delete cmds[k];
  if (on) for (const [name, c] of Object.entries(commands(o))) if (!cmds[name]) cmds[name] = c;
  if (Object.keys(cmds).length) cfg.command = cmds; else delete cfg.command;
}

module.exports = { applyCommands, commands, MARK };
