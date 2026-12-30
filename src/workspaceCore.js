'use strict';

// Runs in the OpenCode page as well as in tests. No DOM, Node globals, or model calls.
function workspaceCore(internal) {
  const clean = (s) => typeof s === 'string' ? s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim() : '';
  const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const contains = (text, query) => {
    const hay = fold(text);
    return fold(query).trim().split(/\s+/).every(word => hay.includes(word));
  };

  function findChats(chats, query, pinned, busy) {
    const q = fold(query).trim();
    // Stable sort preserves recency within a group. Never turn a query into a regexp.
    return chats.map(chat => {
      const title = fold(chat.title || '');
      const dir = fold(chat.directory || '');
      const match = q.split(/\s+/).every(word => title.includes(word) || dir.includes(word));
      const score = (title === q ? 16 : q && title.startsWith(q) ? 8 : q && title.includes(q) ? 4 : 0)
        + (pinned.has(chat.id) ? 2 : 0) + (busy(chat.id) ? 1 : 0);
      return { chat, match, score };
    }).filter(row => row.match).sort((a, b) => b.score - a.score).map(row => row.chat);
  }

  // Don't retain attachments, tool output, prompts injected by the server, or reasoning
  // when someone pages back through a long session. Only visible content is searchable.
  function historyPage(messages) {
    return messages.filter(m => m?.info?.id && Array.isArray(m.parts)).map(({ info, parts }) => ({
      info: {
        id: info.id, parentID: info.parentID, role: info.role, time: { created: info.time?.created },
        summary: info.role === 'user' ? { diffs: files(info.summary?.diffs) } : !!info.summary,
      },
      parts: parts.filter(p => p && !p.ignored && !p.synthetic && (p.type === 'text' || p.type === 'file'))
        .map(p => p.type === 'text' ? { type: p.type, text: p.text } : { type: p.type }),
    }));
  }
  // Group internal verification prompts with their real user turn. Only index visible text.
  function history(messages) {
    const turns = [], owners = new Map(), seen = new Set();
    let turn;
    for (const { info, parts } of messages) {
      if (!info?.id || seen.has(info.id) || !Array.isArray(parts)) continue;
      seen.add(info.id);
      const text = parts.filter(p => p.type === 'text' && !p.synthetic && !p.ignored && typeof p.text === 'string')
        .map(p => p.text.trim()).filter(Boolean).join('\n');
      if (info.role === 'user') {
        if (!internal.test(text.slice(0, 200)) && (text || parts.some(p => p.type === 'file'))) {
          turn = { id: info.id, title: clean(text).slice(0, 120), messages: [], steps: [], created: info.time?.created };
          turns.push(turn);
          if (text) turn.messages.push({ id: info.id, role: 'user', text });
        }
        if (!turn) continue; // page starts halfway through a turn, load earlier messages first
        owners.set(info.id, turn);
        turn.steps.push({ id: info.id, diffs: files(info.summary?.diffs) });
      } else if (info.role === 'assistant' && text && !info.summary) {
        const owner = info.parentID ? owners.get(info.parentID) : turn;
        owner?.messages.push({ id: info.id, role: 'assistant', text });
      }
    }
    return turns;
  }

  function files(rows) {
    if (!Array.isArray(rows)) return [];
    const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
    return rows.filter(x => clean(x?.file || x?.path)).map(x => ({
      file: clean(x.file || x.path), status: ['added', 'modified', 'deleted'].includes(x.status) ? x.status : '',
      patch: typeof x.patch === 'string' ? x.patch : '',
      additions: count(x.additions), deletions: count(x.deletions),
    }));
  }

  // Parse unified patches. +/- are source lines even if the source itself starts with ++/--.
  // Stop at hunk boundaries and never assign a line number to a binary/metadata-only change.
  function parsePatch(patch, limit = 4000) {
    let a = 0, b = 0, left = 0, right = 0, clipped = false;
    const rows = [];
    for (let i = 0; i < patch.length;) {
      const end = patch.indexOf('\n', i), stop = end < 0 ? patch.length : end;
      const line = patch.slice(i, stop).replace(/\r$/, '');
      i = stop + 1;
      if (rows.length >= limit) { clipped = true; break; }
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hunk) {
        a = Number(hunk[1]); left = Number(hunk[2] ?? 1);
        b = Number(hunk[3]); right = Number(hunk[4] ?? 1);
        if (![a, b, left, right].every(Number.isSafeInteger)) { left = right = 0; continue; }
        rows.push({ kind: '@', text: line });
      } else if (line[0] === '-' && left) {
        rows.push({ kind: '-', old: a++, text: line.slice(1) }); left--;
      } else if (line[0] === '+' && right) {
        rows.push({ kind: '+', line: b++, text: line.slice(1) }); right--;
      } else if (line[0] === ' ' && left && right) {
        rows.push({ kind: ' ', old: a++, line: b++, text: line.slice(1) }); left--; right--;
      }
    }
    return { rows, clipped };
  }

  function splitPatch(rows) {
    const result = [];
    for (let i = 0; i < rows.length;) {
      const current = rows[i];
      if (current.kind === '@') { result.push(current); i++; continue; }
      if (current.kind === ' ') { result.push({ left: current, right: current }); i++; continue; }
      const left = [], right = [];
      while (rows[i]?.kind === '-') left.push(rows[i++]);
      while (rows[i]?.kind === '+') right.push(rows[i++]);
      if (!left.length && !right.length) { i++; continue; }
      for (let n = 0; n < Math.max(left.length, right.length); n++) result.push({ left: left[n], right: right[n] });
    }
    return result;
  }

  // A note contains only the user's comment and its location. No code, shell output or keys
  // are sent to the composer merely because someone opened a diff.
  const ref = (note, tx) => note.file + (note.line ? ':' + note.line : '') +
    (note.removed ? tx(' (removed line)', ' (smazaný řádek)') : '');
  function feedback(notes, tx) {
    return [tx('Review feedback. Verify each location against the current files, make the requested fixes and run the relevant checks.',
      'Připomínky ke změnám. Ověř umístění v aktuálních souborech, proveď požadované opravy a spusť odpovídající kontroly.'),
    ...notes.map((n, i) => `${i + 1}. ${ref(n, tx)} — ${n.text.trim()}`)].join('\n');
  }
  return { contains, fold, findChats, historyPage, history, files, parsePatch, splitPatch, ref, feedback };
}

module.exports = workspaceCore;
