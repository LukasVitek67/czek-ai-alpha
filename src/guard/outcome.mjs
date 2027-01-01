// Jak příkaz dopadl. OpenCode pošle modelu jen výpis: kód konce má v metadatech, model ho nevidí. Příkaz, který tiše spadl, tak vypadá jako
// povedený „(no output)“. Terminal-Bench 1. 1. 2027: z 113 našich příkazů 12 skončilo chybou a model se to nedozvěděl ani jednou; Oppi to píše
// (myšlenka z něj, 12 % jeho příkazů v žebříčku). Doba běhu od 30 s pomáhá plánovat další kroky. CZEK_EXIT_CODE=0 vypne.
const WHY = { 124: 'timed out', 126: 'not executable', 127: 'command not found', 134: 'aborted', 137: 'killed, possibly out of memory', 139: 'crashed: segmentation fault', 143: 'terminated', 3221225477: 'crashed: access violation', 3221225781: 'a required DLL is missing', 3221226505: 'crashed' };
const time = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
/** Řádek za výpis, nebo ''. 141 = `| head` zavřel rouru, to chyba není. */
export function outcome(exit, ms, text = '') {
  if (process.env.CZEK_EXIT_CODE === '0') return ''; const code = Number(exit), out = [];
  if (Number.isInteger(code) && code !== 0 && code !== 141) { const why = WHY[code >>> 0] || ''; out.push(`exit code ${code}${why && !String(text).slice(-400).toLowerCase().includes(why.split(':').pop().trim()) ? ` (${why})` : ''}`); }
  if (ms >= 30_000) out.push(`took ${time(ms)}`);
  return out.length ? `\n[${out.join(', ')}]` : '';
}
