'use strict';
// Programy s předplatným posílají celé skripty bez popisu: „$wt = …; $env:OPENCODE_BIN = …“ v řádku kroku nic neřeklo (Antigravity 2. 1. 2027).
/** Z příkazu to, co člověku něco řekne: nápis, který si agent vypisuje („=== Testy ===“), jinak první skutečný příkaz bez nastavování proměnných a složek. */
function shortCommand(cmd) {
  const s = String(cmd || ''), said = /(?:^|[\n;&|]\s*)(?:Write-Host|Write-Output|echo)\s+["']?\s*(?:={2,}|-{2,}|#{2,})\s*([^"'\n]*?)\s*(?:={2,}|-{2,}|#{2,})?\s*["']?\s*(?=[\n;&|]|$)/i.exec(s);
  if (said?.[1]) return said[1].slice(0, 120);
  const skip = /^(?:\$[\w:.]+\s*=|[A-Z_][A-Z0-9_]*=\S*$|cd\b|pushd\b|popd\b|(?:Push|Pop|Set)-Location\b|export\b|set\s|Write-(?:Host|Output)\b|echo\b|#|sleep\b|Start-Sleep\b|[{}()]+$)/i;
  const part = s.split(/\n|;|&&|\|\|/).map((x) => x.trim()).filter(Boolean); return (part.find((x) => !skip.test(x)) || part[0] || '').replace(/\s+/g, ' ').slice(0, 120);
}
module.exports = { shortCommand };
