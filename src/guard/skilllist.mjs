// Seznam skills v systémovém promptu: OpenCode vypíše u každého jméno, celý popis a cestu k souboru – v KAŽDÉM
// dotazu. Změřeno 10. 12. u uživatele (zapnuté „Všechny skills“, 148 skills): 79 181 ze 120 262 znaků promptu
// (~30 000 tokenů z okna 96 000) → po každém zkrácení historie zbývalo ~6 600 tokenů na práci a agent zkracoval
// pořád dokola. Nástroj skill bere jen jméno; kdy co načíst říká směrovač v czek-method (jméno i trigger), takže
// IT 6: výchozím je v seznamu jen jméno (popis je duplicitní s směrovačem, ~7 000 znaků v prvním dotazu).
// ZDARMA_SKILL_LIST=desc = jméno + začátek popisu (chování IT 5); ZDARMA_SKILL_LIST=full = původní seznam OpenCode.
const DESC = 60;
const MIN = 6000; // krátký seznam nechat být

const short = (d) => {
  const t = d.replace(/\s+/g, ' ').trim();
  if (t.length <= DESC) return t;
  const cut = t.slice(0, DESC);
  return cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : DESC).replace(/[,.;:(\s-]+$/, '') + '…';
};

// IT 17: dvě věty nad <available_skills> („Skills provide specialized instructions… Use the skill tool…")
// duplikují popis nástroje skill (SHORT v tooldesc.mjs říká totéž) i směrovač czek-method; odebrat je lze jen
// při doslovné shodě – když OpenCode text změní, zůstane. ZDARMA_SKILL_LIST=full vrátí původní stav.
const SKILL_INTRO = 'Skills provide specialized instructions and workflows for specific tasks.\nUse the skill tool to load a skill when a task matches its description.\n';

/** Odebere redundánní úvodní věty o skills (jen doslovná shoda; =full je vypne). */
export function dropSkillIntro(text) {
  if (typeof text !== 'string' || process.env.ZDARMA_SKILL_LIST === 'full') return text;
  return text.replace(SKILL_INTRO, '');
}

/** Zkrátí blok <available_skills> v textu systémového promptu; text bez bloku nebo s krátkým blokem vrátí beze změny. */
export function compactSkillList(text) {
  if (typeof text !== 'string' || process.env.ZDARMA_SKILL_LIST === 'full') return text;
  const withDesc = process.env.ZDARMA_SKILL_LIST === 'desc';
  return text.replace(/<available_skills>([\s\S]*?)<\/available_skills>/g, (all, body) => {
    if (body.length < MIN) return all;
    const items = [...body.matchAll(/<skill>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?(?:<description>([\s\S]*?)<\/description>[\s\S]*?)?<\/skill>/g)];
    if (!items.length) return all;
    const lines = items.map(([, name, desc]) => `- ${name.trim()}${withDesc && desc ? ': ' + short(desc) : ''}`);
    return `<available_skills>\nLoad one with the skill tool by its name.\n${lines.join('\n')}\n</available_skills>`;
  });
}
