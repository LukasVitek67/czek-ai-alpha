// Ukončení programu podle sdíleného jména (src/guard/widekill.mjs): co neprovést a co ano.
import assert from 'node:assert/strict';
import { wideKill, wideKillNote } from '../src/guard/widekill.mjs';
const stop = { // příkaz → jméno
  'taskkill //F //IM "electron.exe" 2>/dev/null || true': 'electron', 'taskkill //F //IM chrome.exe 2>&1 | tail -1; echo "---"': 'chrome', 'taskkill /IM node.exe /F': 'node',
  'cmd //c "taskkill /F /IM node.exe /T"': 'node', 'cd x && taskkill /f /t /im python.exe & npm start': 'python', 'taskkill /F /IM foo.exe /IM msedge.exe': 'msedge',
  'powershell -Command "Stop-Process -Name node -Force"': 'node', 'powershell "Get-Process chrome | Stop-Process -Force"': 'chrome', 'powershell -c "Get-Process -Name code,foo -ErrorAction SilentlyContinue | Stop-Process"': 'code',
  'pkill node': 'node', 'pkill -9 electron || true': 'electron', 'killall -9 node; npm start': 'node', "wmic process where name='node.exe' delete": 'node', 'wmic process where "name=\'electron.exe\'" call terminate': 'electron', 'taskkill /F /IM "*"': '*',
};
for (const [c, n] of Object.entries(stop)) assert.equal(wideKill(c), n, c);
for (const c of ['taskkill //PID 14888 //T //F', 'taskkill //F //IM poznamky.exe', 'taskkill //F //IM moje-appka.exe //T', 'taskkill /F /IM node.exe /FI "PID eq 4120"', 'taskkill /F /IM electron.exe /FI "WINDOWTITLE eq Poznamky*"',
  'powershell "Stop-Process -Id 4120 -Force"', 'powershell "Get-Process poznamky | Stop-Process"', 'pkill -f "vite --port 5199"', 'pkill poznamky', 'kill 4120', 'kill -9 $PID', 'tasklist | grep -i electron.exe', 'echo "taskkill node"',
  'powershell "Get-Process node | Select Id, Path"', 'npm run kill-port 3000', 'npx kill-port 3000', 'node server.js', 'git commit -m "stop killing node"', 'git commit -m "no taskkill /IM node.exe"', 'cat > a.bat <<X\ntaskkill /IM node.exe /F\nX', 'git commit -F - <<\'EOF\'\nnever run taskkill /IM node.exe\nEOF']) assert.equal(wideKill(c), '', c);
assert.equal(wideKill('cat > a <<X\ntext\nX\ntaskkill /IM node.exe'), 'node', 'příkaz za heredocem');
const t0 = performance.now(); wideKill('echo ' + 'taskkill get-process pkill '.repeat(7500)); wideKill('x '.repeat(100000) + 'taskkill'); wideKill('a <<X\n'.repeat(5000) + 'kill'); assert.ok(performance.now() - t0 < 1000, 'dlouhý příkaz nezdrží: ' + Math.round(performance.now() - t0) + ' ms');
// uživatel si o to řekl
assert.equal(wideKill('taskkill /F /IM chrome.exe', 'zavři mi chrome'), ''); assert.equal(wideKill('taskkill /F /IM node.exe', 'ukonči všechny node procesy'), ''); assert.equal(wideKill('taskkill /F /IM msedge.exe', 'kill Edge please'), '');
assert.equal(wideKill('taskkill /F /IM chrome.exe', 'otevři to v chrome'), 'chrome'); assert.equal(wideKill('taskkill /F /IM node.exe', 'zavři chrome'), 'node'); assert.equal(wideKill('taskkill /F /IM electron.exe', 'záložky nejdou zavřít, oprav to'), 'electron');
assert.match(wideKillNote('electron'), /not run.*every electron.*czek-ai itself.*browser action="close".*PID/); assert.doesNotMatch(wideKillNote('chrome'), /czek-ai itself/);
process.env.CZEK_WIDEKILL = '0'; assert.equal(wideKill('taskkill /IM node.exe'), '');
console.log('guard-widekill OK');
