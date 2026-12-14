// Smyčka „ralph“ (podle pluginu ralph-loop od Anthropicu, vlastní kód pro OpenCode): příkaz /ralph <úkol> [--max N]
// posílá úkol znovu, dokud model neskončí slibem <promise>DONE</promise>, nebo dokud neproběhne N kol (výchozí 10).
// Smyčku ukončí i uživatel: nová zpráva, tlačítko Stop nebo /ralph-stop. Příkazy samotné: src/commands.js.
export const START_TAG = '<czek-ralph>';
export const STOP_TAG = '<czek-ralph-stop>';
const DEFAULT_MAX = 10;

/** Zpráva z příkazu /ralph → { task, max }, jinak null. */
export function parseRalph(text) {
  const s = String(text || '');
  const i = s.indexOf(START_TAG);
  if (i < 0) return null;
  let task = s.slice(0, i).trim();
  let max = DEFAULT_MAX;
  const m = /(?:^|\s)--max(?:-iterations)?(?:\s+|=)(\d{1,4})(?=\s|$)/.exec(task);
  if (m) {
    max = Math.max(1, Math.min(100, Number(m[1])));
    task = (task.slice(0, m.index) + task.slice(m.index + m[0].length)).trim();
  }
  return task ? { task, max, round: 1 } : null;
}

export const promisedDone = (text) => /<promise>\s*DONE\s*<\/promise>/i.test(String(text || ''));

export const roundText = (loop) => `czek-ai loop, round ${loop.round}/${loop.max}. Task:\n${loop.task}\n\nCheck what is really done (read the files, run it or its tests), then do what is still missing or broken. When EVERY part is finished and verified, end your reply with <promise>DONE</promise>. Never write it before that is true. If you cannot go on without the user, ask one concrete question.`;
