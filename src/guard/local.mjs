// Model běžící v tomhle počítači (poskytovatel czek-local). Dvě věci:
//  1) nic z chatu nesmí ven. Nápověda to slibuje, ale do 31. 12. 2026 šel přes brainstorm text a přes look, otázku k browser shot
//     a design screenshot obrázek modelům na internetu; zakázané byly jen task a web_ai. Teď je místní chat vůbec nedostane.
//  2) malý model na slabém počítači čte zadání sám a pomalu. První dotaz měl ~8 000 tokenů (změřeno tools/agent-trace/local-size.cjs):
//     při 200 tokenech/s 40 s čekání, než napíše první slovo. Model s krátkým kontextem dostane stručné pokyny a jen základní nástroje.
// CZEK_LOCAL_LEAN=0 vypne bod 2; bod 1 vypnout nejde.
export const LOCAL = 'czek-local';
export const isLocal = (m) => m?.providerID === LOCAL;

/** Nástroje, které by chat poslaly jinému modelu. */
export const CLOUD_TOOLS = ['task', 'web_ai', 'brainstorm', 'look', 'research', 'web_search', 'websearch'];
/** Co malému modelu jen zabírá místo: návody (skill, 2 000 až 5 000 tokenů každý) a dotazník; zeptat se může textem. */
const HEAVY_TOOLS = ['skill', 'question'];
export const LEAN_BELOW = 49152;

/** Krátký kontext = malý nebo pomalý model. Neznámý kontext se bere jako dost velký. */
export const isLean = (context) => process.env.CZEK_LOCAL_LEAN !== '0' && Number(context) > 0 && Number(context) < LEAN_BELOW;

/** Nástroje zprávy: { název: false } navíc k tomu, co už zpráva má. */
export function localTools(tools, lean, groups = null) {
  const off = [...CLOUD_TOOLS, ...(lean ? HEAVY_TOOLS : []), ...(lean && groups && !groups.includes('web') ? ['browser'] : [])]; // prohlížeč (4 700 znaků) jen u webu
  return { ...(tools || {}), ...Object.fromEntries(off.map((n) => [n, false])) };
}

export const CLOUD_BLOCK = 'This chat runs on a model on this computer and nothing from it may leave the machine; this tool would send it out. Go on with the other tools.';

/** Stručná náhrada za pokyny appky (zdarma-agent, coaching, czek-method, caveman: ~11 000 znaků). */
const RULES = `# How you work
- Goal: a finished result that works the first time the user opens it. Reply in the user's language, short, answer first.
- Read the real code before you change it. Copy oldString exactly from what you read; if an edit fails, read that part again.
- Get all errors at once, fix all of them, then run the tests or the program again. A failing check is information: fix the cause.
- Never leave placeholders. Never delete or overwrite work you did not create.
- Shell is Git Bash: forward slashes in paths. Start an app or dev server with its plain command, it runs in the background by itself. Never kill processes by name.
- A page the user opens as a file must work by double-click: classic <script>, no ES modules, no fetch of local files.
- When everything is done and checked, answer in plain text without a tool call: what you made, where it is (path), how you checked it.`;

const OURS = /(?:^|\n)Instructions from: [^\n]*[\\/]opencode[\\/](?:zdarma-coaching|zdarma-agent|czek-method|czek-caveman)\.md\n[\s\S]*?(?=\nInstructions from: |\n<available_skills>|\nSkills provide specialized|$)/g;

/** Systémový prompt pro místní model (mění pole na místě). */
export function localSystem(system, lean) {
  let cut = 0;
  for (let i = 0; i < system.length; i++) {
    const was = system[i]; if (typeof was !== 'string') continue;
    let s = was.replace(/^- For file search, prefer the Task tool[^\n]*\n/m, '');
    // odstavce o nástrojích, které místní chat nemá
    s = s.replace(/^- For an app with a window, "it built and started"[^\n]*\n/m, '').replace(/^- Images the user sends reach you as text[^\n]*\n/m, '')
      .replace(/^- The task tool has a read-only "reviewer"[^\n]*\n/m, '').replace(/; the `brainstorm` tool gives a second plan/, '');
    if (lean) {
      const had = s.length;
      s = s.replace(OURS, '').replace(/\n?<available_skills>[\s\S]*?<\/available_skills>/, '').replace(/\nSkills provide specialized[^\n]*(?:\n[^\n<]+)*/, '');
      if (s.length < had) s = s.trimEnd() + '\n\n' + RULES;
    }
    system[i] = s; cut += was.length - s.length;
  }
  return cut;
}

/** Jméno chatu z první zprávy: titulky jinak píše model na internetu. */
export function localTitle(text) {
  const t = String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const first = /^.{12,}?[.!?](?=\s|$)/u.exec(t)?.[0].replace(/[.!?]$/, '') || t;
  return first.length <= 60 ? first : first.slice(0, 60).replace(/\s+\S*$/, '') + '…';
}
