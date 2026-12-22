// Seznam skills v systémovém promptu: OpenCode vypíše u každého jméno, celý popis a cestu k souboru – v KAŽDÉM
// dotazu. Změřeno 10. 12. u uživatele (zapnuté „Všechny skills“, 148 skills): 79 181 ze 120 262 znaků promptu
// (~30 000 tokenů z okna 96 000) → po každém zkrácení historie zbývalo ~6 600 tokenů na práci a agent zkracoval
// pořád dokola. Nástroj skill bere jen jméno; kdy co načíst říká směrovač v czek-method (jméno i trigger), takže
// IT 6: výchozím je v seznamu jen jméno (popis je duplicitní s směrovačem, ~7 000 znaků v prvním dotazu).
// ZDARMA_SKILL_LIST=desc = jméno + začátek popisu (chování IT 5); ZDARMA_SKILL_LIST=full = původní seznam OpenCode.
const DESC = 60;
const MIN = 6000; // krátký seznam nechat být
const OPEN = '<available_skills>';
const CLOSE = '</available_skills>';

const short = (d) => {
  const t = d.replace(/\s+/g, ' ').trim();
  if (t.length <= DESC) return t;
  let cut = t.slice(0, DESC);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : cut.length).replace(/[,.;:(\s-]+$/, '') + '…';
};

// OpenCode v1.19.5 Skill.fmt(verbose) emits these three fields in order.
// First bound the outer regions; a nested or unmatched marker is ambiguous.
// Never compact partial entries or skip unknown fields or non-whitespace gaps.
function catalogRanges(text) {
  const ranges = [];
  let start = null;
  for (const marker of text.matchAll(/<\/?available_skills>/g)) {
    if (marker[0] === OPEN) {
      if (start !== null) return null;
      start = marker.index;
    } else {
      if (start === null) return null;
      ranges.push({ start, bodyStart: start + OPEN.length, bodyEnd: marker.index, end: marker.index + CLOSE.length });
      start = null;
    }
  }
  return start === null ? ranges : null;
}

function parseCatalog(body) {
  let pos = 0;
  const items = [];
  const space = /\s*/y;
  const skip = () => { space.lastIndex = pos; pos += space.exec(body)[0].length; };
  const take = (token) => {
    skip();
    if (!body.startsWith(token, pos)) return false;
    pos += token.length;
    return true;
  };
  const field = (tag) => {
    if (!take('<' + tag + '>')) return null;
    const tail = '</' + tag + '>';
    const end = body.indexOf(tail, pos);
    if (end < 0) return null;
    const value = body.slice(pos, end);
    pos = end + tail.length;
    return value;
  };
  while (true) {
    skip();
    if (pos === body.length) return items.length ? items : null;
    if (!take('<skill>')) return null;
    const name = field('name');
    const desc = field('description');
    const loc = field('location');
    if (!name || name !== name.trim() || /[<>\x00-\x1f\x7f]/.test(name) ||
        desc === null || /<\/?(?:available_skills|skill|name|description|location)(?:\s|>|\/)/.test(desc) ||
        !loc || /[<>\r\n]/.test(loc) || !take('</skill>')) return null;
    items.push([name, desc]);
  }
}

// Remove the redundant intro only when attached to a recognized verbose catalog.
// The hook calls this BEFORE compactSkillList, so unknown project text stays intact.
const SKILL_INTRO = 'Skills provide specialized instructions and workflows for specific tasks.\nUse the skill tool to load a skill when a task matches its description.\n';

export function dropSkillIntro(text) {
  if (typeof text !== 'string' || process.env.ZDARMA_SKILL_LIST === 'full') return text;
  if (!text.includes(SKILL_INTRO)) return text;
  const ranges = catalogRanges(text);
  if (!ranges) return text;
  let result = text;
  for (const range of ranges.reverse()) {
    const start = range.start - SKILL_INTRO.length;
    if (start < 0 || (start > 0 && text[start - 1] !== '\n') || text.slice(start, range.start) !== SKILL_INTRO) continue;
    if (!parseCatalog(text.slice(range.bodyStart, range.bodyEnd))) continue;
    result = result.slice(0, start) + result.slice(range.start);
  }
  return result;
}

/** Compact only complete known-format catalogs; keep malformed or foreign blocks. */
export function compactSkillList(text) {
  if (typeof text !== 'string' || process.env.ZDARMA_SKILL_LIST === 'full') return text;
  const withDesc = process.env.ZDARMA_SKILL_LIST === 'desc';
  const ranges = catalogRanges(text);
  if (!ranges) return text;
  let result = text;
  for (const range of ranges.reverse()) {
    if (range.bodyEnd - range.bodyStart < MIN) continue;
    const items = parseCatalog(text.slice(range.bodyStart, range.bodyEnd));
    if (!items) continue;
    const lines = items.map(([name, desc]) => '- ' + name + (withDesc && desc ? ': ' + short(desc) : ''));
    const replacement = OPEN + '\nLoad one with the skill tool by its name.\n' + lines.join('\n') + '\n' + CLOSE;
    if (replacement.length >= range.end - range.start) continue;
    result = result.slice(0, range.start) + replacement + result.slice(range.end);
  }
  return result;
}
