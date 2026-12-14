'use strict';
// IT 95 (focus #1 soudu IT 94): formátování diagnostického logu – samostatně testovatelné.
// logLine spojoval argumenty join(' ') → prázdný argument (ternáry typu `frozen ? '…' : ''`)
// dělal v logu DVOU MEZER ("…60 s (OmniRoute nedostupný?)  → reload předtím nepomohl…",
// committnutý log docs/research/loop-czek-app-qwen4/2026-12-10-it89-warmconv/run-1/2026-12-10.jsonl).
// Prázdné a nullish argumenty se vynechají; řádky bez prázdných argumentů zůstávají bajtově identické.
function formatLogLine(parts) {
  return parts
    .filter((p) => p !== '' && p !== undefined && p !== null)
    .map((p) => (typeof p === 'string' ? p : JSON.stringify(p)))
    .join(' ');
}
module.exports = { formatLogLine };