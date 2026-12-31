// Jazyk závěrečné zprávy jmenovitě. „In the user's language“ slabší modely přehlédnou: 31. 12. 2026 odpověděl Nemotron po kontrole
// na česká zadání šestkrát anglicky, s odškrtávacím seznamem pravidel projektu.
export function langOf(text) {
  const t = String(text || '').replace(/```[\s\S]*?```|`[^`]*`|https?:\S+/g, ' ');
  if (/[ľĺŕ]|(?<!\p{L})(?:som|nie je|aby si|sprav|urob|pridaj|prosím ťa|čo)(?!\p{L})/iu.test(t)) return 'Slovak';
  if (/[ěřů]|(?<!\p{L})(?:že|ať|jsem|není|jde to|udělej|přidej|oprav|prosím|když|nech|taky|jestli|kdyz|udelej|pridej|protoze|jeste)(?!\p{L})/iu.test(t)) return 'Czech';
  if (/(?<!\p{L})(?:the|please|add|fix|make|with|should|when)(?!\p{L})/iu.test(t) && !/[^\x00-\x7F]/.test(t.replace(/[“”‘’–—…]/g, ''))) return 'English';
  return '';
}
export const inLang = (text) => { const l = langOf(text); return l ? `in ${l}` : "in the user's language"; };
/** Jak má vypadat poslední zpráva: krátká odpověď člověku, ne protokol o kontrole. */
export const finalForm = (text) => `Write it ${inLang(text)}, as 2-5 plain sentences to a person: no headings, no check marks, no list of requirements or project rules.`;
