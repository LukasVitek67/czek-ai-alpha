// Po automatickém zkrácení historie dostane model shrnutí a za ním jen větu OpenCode „Continue if you have next steps,
// or stop and ask for clarification…“. Poslední zpráva uživatele zmizí i s obrázky. Živě (kopie logů):
// 23. 12. 11:47 „search engine vubec nevypada jak má, dávám ti fotku…“ + 2 snímky → zkráceno dřív, než je model viděl →
// 2 minuty je hledal po disku a upravoval něco jiného. 20. 12. 22:18 totéž, model skončil otázkou „nebo jedu?“.
// Tady se zpráva doslova i s obrázky vrátí na místo té věty. Bere se z historie relace (ne z paměti), takže je
// v každém kroku i po restartu stejná – předpona promptu se nemění (cache, u Claude 5.5+ kontrola historie).
// CZEK_KEEP_REQUEST=0 vypne.

const CONTINUE = /^Continue if you have next steps\b/;
const MAX_TEXT = 6000;
const MAX_FILES = 6;
const KEEP_FILE = /^(?:image\/|application\/pdf)/i;

const ownText = (parts) => (parts || []).filter((p) => p?.type === 'text' && !p.synthetic && !p.ignored).map((p) => p.text || '').join('\n').trim();
// poznámka guardu uložená u zprávy („stále to nejde“, user-signals.mjs) patří k ní
const ownNote = (parts) => (parts || []).filter((p) => p?.type === 'text' && p.synthetic && /^\s*<system-reminder>\s*czek-ai: /.test(p.text || '')).map((p) => p.text.trim()).join('\n\n');
const keptFiles = (parts) => (parts || []).filter((p) => p?.type === 'file' && !p.synthetic && KEEP_FILE.test(p.mime || '') && p.url).slice(0, MAX_FILES);
const clip = (s, n) => (s.length <= n ? s : `${s.slice(0, Math.floor(n * 2 / 3))}\n…\n${s.slice(-Math.floor(n / 3))}`);

/** Pořadí zprávy se syntetickým „Continue…“ po posledním zkrácení, nebo -1. */
export function continueIndex(messages) {
  for (let i = (messages || []).length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.info?.role === 'user' && (m.parts || []).some((p) => p?.type === 'text' && p.synthetic && CONTINUE.test(p.text || ''))) return i;
  }
  return -1;
}

/**
 * Poslední skutečná zpráva uživatele před zprávou contId v celé historii relace.
 * isInternal = výzvy, které poslal guard; isContinuation = holé „pokračuj“ (k němu patří i zadání před ním).
 */
export function lastRequest(all, contId, { isInternal = () => false, isContinuation = () => false } = {}) {
  const at = (all || []).findIndex((m) => m?.info?.id === contId);
  let nudge = '';
  for (let i = (at < 0 ? (all || []).length : at) - 1; i >= 0; i--) {
    const m = all[i];
    if (m?.info?.role !== 'user') continue;
    const text = ownText(m.parts), files = keptFiles(m.parts);
    if ((!text && !files.length) || (text && isInternal(text))) continue;
    if (text && !files.length && isContinuation(text)) { nudge = nudge || text; continue; }
    return { id: m.info.id, text, files, nudge, note: ownNote(m.parts) };
  }
  return null;
}

/** Vrátí zadání na místo věty „Continue…“. Mění messages na místě; true = vráceno. */
export function putBack(messages, i, req) {
  const m = messages?.[i];
  if (!m || !req || messages.some((x) => x?.info?.id === req.id)) return false; // zpráva ve zkrácené historii zůstala celá
  const part = m.parts.find((p) => p?.type === 'text' && p.synthetic && CONTINUE.test(p.text || ''));
  if (!part) return false;
  part.text = [
    'Continue if you have next steps: the earlier conversation was shortened to the summary above, and the user\'s latest message is repeated here '
      + (req.text.length > MAX_TEXT ? 'with its middle left out because it is very long (only the beginning and the end, marked by …).' : 'word for word so that nothing is lost.')
      + (req.files.length ? ` The ${req.files.length === 1 ? 'image' : `${req.files.length} files`} they attached to it ${req.files.length === 1 ? 'is' : 'are'} attached here again.` : ''),
    'Carry on with it now. The summary says what is already done, so do not start over; ask the user only if something essential is missing.',
    `The user's latest message:\n${clip(req.text, MAX_TEXT) || '(only the attached files)'}`,
    req.nudge ? `After that they only wrote: "${req.nudge.slice(0, 200)}"` : '',
    req.note || '',
  ].filter(Boolean).join('\n\n');
  const have = new Set(m.parts.filter((p) => p?.type === 'file').map((p) => p.url));
  for (const f of req.files) if (!have.has(f.url)) m.parts.push({ ...f, sessionID: m.info.sessionID, messageID: m.info.id });
  return true;
}

/** Hlídač pro index.mjs: history(sessionID) → celá historie relace. Zadání se ke každému zkrácení hledá jen jednou. */
export function keepRequest(history, tests) {
  const found = new Map(); // id zprávy „Continue…“ → zadání
  return async (messages) => {
    if (process.env.CZEK_KEEP_REQUEST === '0') return null;
    const i = continueIndex(messages);
    if (i < 0) return null;
    const { id, sessionID } = messages[i].info;
    let first = false;
    if (!found.has(id)) {
      const all = await history(sessionID);
      if (!Array.isArray(all)) return null; // historie teď není k dispozici → zkusit v dalším kroku
      found.set(id, lastRequest(all, id, tests)); first = true;
      if (found.size > 50) found.delete(found.keys().next().value);
    }
    const req = found.get(id);
    return putBack(messages, i, req) && first ? { sessionID, chars: req.text.length, files: req.files.length } : null;
  };
}
