// Napodobenina Claude Code pro test/app-plans.js: přihlášení s kódem ze stránky, odhlášení, verze, původní okno v terminálu s háčkem pro
// artifacts; samotný chat (-p) hraje agent-fake.js. „Přihlášený“ = existuje soubor <složka programu>/signed.
'use strict';
const fs = require('fs'), path = require('path'), argv = process.argv.slice(2), dir = path.dirname(process.argv[1]), signed = path.join(dir, 'signed');
const note = (o) => fs.appendFileSync(path.join(dir, 'setup.jsonl'), JSON.stringify({ argv, ...o }) + '\n');
if (argv[0] === '--version') { console.log((fs.existsSync(path.join(dir, 'new')) ? '2.1.400' : '2.1.183') + ' (Claude Code)'); process.exit(0); }
if (argv[0] === 'update') { note({}); fs.writeFileSync(path.join(dir, 'new'), ''); console.log('Updated'); process.exit(0); }
if (argv[0] === 'auth' && argv[1] === 'status') { console.log(JSON.stringify(fs.existsSync(signed) ? { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', email: 'student@example.com', subscriptionType: 'pro' } : { loggedIn: false })); process.exit(0); }
if (argv[0] === 'auth' && argv[1] === 'logout') { note({}); fs.rmSync(signed, { force: true }); process.exit(0); }
if (argv[0] === 'auth' && argv[1] === 'login') {
  note({}); console.log('Opening browser to sign in…\nIf the browser didn\'t open, visit: \x1b[4mhttps://claude.ai/oauth/authorize?code=true&client_id=zkouska\x1b[0m\nhttps://evil.example/x\n');
  process.stdout.write('Paste code here if prompted > '); process.stdin.setEncoding('utf8').on('data', (d) => { note({ code: d.trim() }); if (d.trim() === 'KOD-1234') { fs.writeFileSync(signed, ''); console.log('Login successful'); process.exit(0); } console.log('Invalid code'); process.exit(1); });
} else if (argv[0] === '-p') { require('./agent-fake.js'); } else { // původní okno
  const at = argv.indexOf('--settings'), hook = at >= 0 && JSON.parse(fs.readFileSync(argv[at + 1], 'utf8')).hooks.PostToolUse[0].hooks[0];
  note({ terminal: true, cwd: process.cwd(), tty: !!process.stdout.isTTY, paid: process.env.ANTHROPIC_API_KEY || '', ours: Object.keys(process.env).filter((k) => /^CZEK_AGENTS/.test(k) && process.env[k]) });
  console.log('PUVODNI OKNO CLAUDE CODE ' + argv.join(' ').slice(0, 60));
  if (hook) fetch(hook.url, { method: 'POST', headers: { 'content-type': 'application/json', ...hook.headers }, body: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Artifact', tool_response: { url: 'https://claude.ai/artifact/zkouska-3d' } }) }).then((r) => note({ hook: r.status }), (e) => note({ hook: e.message }));
  process.stdin.resume(); setTimeout(() => process.exit(0), 60000);
}
