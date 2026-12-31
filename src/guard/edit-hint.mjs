// Self-healing hint when a free model's `edit` tool fails with "Could not find oldString"
// or "found multiple times". Runs read-only in experimental.chat.messages.transform because
// OpenCode skips tool.execute.after when a tool throws. Never mutates user history on disk.
import fs from 'node:fs';
import path from 'node:path';

const MARK = '[Czek AI / edit hint]';
const MAX_FILE_BYTES = 256 * 1024;
const MAX_SNIPPET_CHARS = 1000;
const SENSITIVE_RE = /(?:^|[\\/])(?:\.env(?:\.[^\\/]+)?|keys\.json|credentials\.json|secrets?\.json|id_(?:rsa|ed25519|ecdsa)|.*\.(?:pem|key|pfx|p12))$/i;
const NOT_FOUND_RE = /could not find oldstring|oldstring not found|no match found/i;
const MULTIPLE_RE = /found multiple times|multiple matches|more than once/i;

const normLine = (s) => String(s || '').trim().replace(/\s+/g, ' ');
const tokensOf = (s) => {
  const m = normLine(s).toLowerCase().match(/[a-z0-9_$]{2,}/g);
  return m ? new Set(m) : new Set();
};

function safeResolve(root, filePath) {
  if (!root || !filePath || typeof filePath !== 'string') return null;
  if (SENSITIVE_RE.test(filePath)) return null;
  let realRoot;
  try { realRoot = fs.realpathSync(root); } catch { return null; }
  const candidate = path.isAbsolute(filePath) ? filePath : path.resolve(realRoot, filePath);
  let realFile;
  try { realFile = fs.realpathSync(candidate); } catch { return null; }
  const rel = path.relative(realRoot, realFile);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (SENSITIVE_RE.test(rel)) return null;
  try {
    const st = fs.statSync(realFile);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) return null;
  } catch { return null; }
  return realFile;
}

function lineScore(needle, hay) {
  const a = normLine(needle);
  const b = normLine(hay);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return 0.72 * (Math.min(a.length, b.length) / Math.max(a.length, b.length)) + 0.2;
  const ta = tokensOf(a);
  const tb = tokensOf(b);
  if (!ta.size || !tb.size) return 0;
  let hit = 0;
  for (const t of ta) if (tb.has(t)) hit++;
  return hit / Math.max(ta.size, tb.size);
}

function bestWindow(fileLines, oldLines) {
  const want = oldLines.filter((l) => normLine(l).length > 0);
  if (!want.length || !fileLines.length) return null;
  const anchor = want[0];
  let best = { idx: -1, len: 1, score: 0 };
  const span = Math.min(Math.max(oldLines.length, 1), 12);

  // Score candidate starts anchored by non-empty lines in oldString.
  for (let i = 0; i < fileLines.length; i++) {
    const s0 = lineScore(anchor, fileLines[i]);
    if (s0 < 0.45 && want.length === 1) continue;
    if (s0 < 0.35 && want.length > 1) continue;
    let sum = s0;
    const checks = Math.min(want.length, 6);
    for (let k = 1; k < checks; k++) {
      let bestK = 0;
      const limit = Math.min(fileLines.length, i + span + 2);
      for (let j = i + 1; j < limit; j++) {
        const sc = lineScore(want[k], fileLines[j]);
        if (sc > bestK) bestK = sc;
      }
      sum += bestK;
    }
    const avg = sum / checks;
    if (avg > best.score) best = { idx: i, len: span, score: avg };
  }
  return best.score >= 0.48 && best.idx >= 0 ? best : null;
}

function findMultiples(fileText, oldString) {
  const normFile = fileText.replace(/\r\n/g, '\n');
  const normOld = oldString.replace(/\r\n/g, '\n');
  if (!normOld) return [];
  const lineNums = [];
  let pos = 0;
  while (lineNums.length < 6) {
    const at = normFile.indexOf(normOld, pos);
    if (at < 0) break;
    const line = normFile.slice(0, at).split('\n').length;
    lineNums.push(line);
    pos = at + Math.max(1, normOld.length);
  }
  return lineNums;
}

function formatSnippet(fileLines, startIdx, len) {
  const from = Math.max(0, startIdx - 1);
  const to = Math.min(fileLines.length, startIdx + len + 1);
  const body = [];
  let chars = 0;
  for (let i = from; i < to; i++) {
    const row = `${i + 1}: ${fileLines[i]}`;
    if (chars + row.length + 1 > MAX_SNIPPET_CHARS) break;
    body.push(row);
    chars += row.length + 1;
  }
  return { from: from + 1, to: from + body.length, text: body.join('\n') };
}

// Tip patří k volání natrvalo: OpenCode ho neuloží, takže bez paměti by v dalším kroku zmizel, model by přišel o řádky,
// podle kterých má opravovat, a poskytovatel by konec historie počítal znovu.
const known = new Map(); // callID → tip
const keep = (id, hint) => { if (!id) return; known.set(id, hint); if (known.size > 500) known.delete(known.keys().next().value); };
/** Tipy z dřívějších kroků zpátky na stejná místa (poslední zprávu řeší editHints). */
function restore(messages) {
  if (!known.size) return;
  for (const m of messages) for (let j = 0; j < (m?.parts?.length || 0); j++) {
    const p = m.parts[j], hint = p?.type === 'tool' && p.state?.status === 'error' ? known.get(p.callID) : null, err = String(p?.state?.error || '');
    if (hint && !err.includes(MARK)) m.parts[j] = { ...p, state: { ...p.state, error: `${err}\n\n${hint}` } };
  }
}

export function editHints(messages, { root } = {}) {
  if (!Array.isArray(messages) || !root || process.env.CZEK_EDIT_HINT === '0') return 0;
  restore(messages);
  // Inspect only the most recent assistant message so older failed edits are not re-annotated.
  const last = messages.at(-1);
  if (!Array.isArray(last?.parts)) return 0;
  let added = 0;
  for (let j = 0; j < last.parts.length; j++) {
    const p = last.parts[j];
    if (p?.type !== 'tool' || p.tool !== 'edit' || p.state?.status !== 'error') continue;
    if (p.state.time?.compacted) continue;
    const err = String(p.state.error || '');
    if (!err || err.includes(MARK)) continue;
    const isNotFound = NOT_FOUND_RE.test(err);
    const isMultiple = MULTIPLE_RE.test(err);
    // úprava, která nic nemění (Gemini 3.5 Flash-Lite 31. 12. 2026: 4× za jeden běh, pokaždé se stejným omylem o příčině)
    if (/no changes to apply/i.test(err)) { const h = `${MARK} Nothing was changed: newString is the same text as oldString, so this code already says what you wanted. The cause of your problem is therefore not here. Do not send this edit again; go back to the exact error and find which value or line differs from what you assumed.`; keep(p.callID, h); last.parts[j] = { ...p, state: { ...p.state, error: `${err}\n\n${h}` } }; added++; continue; }
    if (!isNotFound && !isMultiple) continue;
    const input = p.state.input || {};
    const filePath = input.filePath || input.file_path;
    const oldString = typeof input.oldString === 'string' ? input.oldString : '';
    const abs = safeResolve(root, filePath);
    if (!abs || !oldString) continue;
    let raw;
    try { raw = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    const crlf = raw.includes('\r\n');
    const fileLines = raw.replace(/\r\n/g, '\n').split('\n');
    let hint = '';
    if (isMultiple) {
      const locs = findMultiples(raw, oldString);
      if (locs.length >= 2) {
        hint = `${MARK} Found at line(s): ${locs.join(', ')}. Include 2–3 unique surrounding lines in oldString (or set replaceAll: true if intended).`;
      }
    } else if (isNotFound) {
      // změna už v souboru je (opakovaný edit po zkrácení historie) → neopravovat, jít dál; nápad z OpenCode v2 (MIT)
      const next = typeof input.newString === 'string' ? input.newString.replace(/\r\n/g, '\n') : '', at = next.trim().length >= 12 ? fileLines.join('\n').indexOf(next) : -1;
      if (at >= 0) {
        const line = fileLines.join('\n').slice(0, at).split('\n').length;
        hint = `${MARK} newString is already in the file (from line ${line}) and oldString is not, so this change has been made. Do not repeat it; continue with the next step.`;
      }
      const oldLines = oldString.replace(/\r\n/g, '\n').split('\n');
      const match = hint ? null : bestWindow(fileLines, oldLines);
      if (match) {
        const snap = formatSnippet(fileLines, match.idx, match.len);
        const eolNote = crlf ? ' File uses CRLF line endings.' : '';
        hint = `${MARK} Closest match on disk (${path.basename(abs)}:${snap.from}-${snap.to}).${eolNote} Retry edit with the exact indentation/text below:\n${snap.text}`;
      }
    }
    if (!hint) continue;
    keep(p.callID, hint);
    last.parts[j] = { ...p, state: { ...p.state, error: `${err}\n\n${hint}` } };
    added++;
  }
  return added;
}
