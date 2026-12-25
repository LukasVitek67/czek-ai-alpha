// Drobné opravy guardu přes skutečné hooky pluginu: $ v editu s replaceAll, dvě výzvy po starém pokračování, důvod po
// watchdogu Zen, zastaralá chyba validace, mez guardSent, zápis naslepo u Claude 5.5+.   node test/guard-fixes.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CzekGuard } from '../src/guard/index.mjs';

const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-fixes-')));
process.env.CZEK_GUARD_LOG = path.join(dir, 'guard.jsonl');
process.env.CZEK_ZEN_WATCHDOG_MS = '50';
const prompts = [], patched = [];
const client = { session: { promptAsync: async (r) => { prompts.push(r); return {}; }, abort: async () => {} }, _client: { patch: async (r) => { patched.push(r.body); return {}; } } };
const h = await CzekGuard({ client, directory: dir }, { search: false, look: false, presets: false, webCheck: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (type, properties) => h.event({ event: { type, properties } });
const upd = (sessionID, info) => ev('message.updated', { info: { role: 'assistant', sessionID, id: 'm1', mode: 'build', providerID: 'opencode-omniroute', modelID: 'auto/coding', ...info } });
const status = (sessionID, type) => ev('session.status', { sessionID, status: { type } });
const sent = (id) => prompts.filter((p) => p.path.id === id).map((p) => p.body.parts[0].text);
const failed = [];
const check = async (name, run) => { try { await run(); } catch (e) { failed.push(`${name}: ${e.message.split('\n')[0]}`); } };

await check('edit s replaceAll nesmí vyhodnotit $$ a $&', async () => {
  for (const [oldString, newString] of [['a', "x$$y$&z$`$'$1 $"], ['$$$', '$$']]) {
    const args = { filePath: 'neni.js', oldString, newString, replaceAll: true }, call = { sessionID: 'd', callID: 'c' + oldString, tool: 'edit' };
    await h['tool.execute.before'](call, { args });
    const given = args.newString;
    assert.notEqual(given, oldString, 'OpenCode by odmítl „No changes“');
    assert.equal(oldString.replaceAll(oldString, given), newString);
    await h['tool.execute.after']({ ...call, args }, { output: 'Edit applied successfully.', metadata: {} });
    assert.equal(args.newString, newString, 'argumenty zpět');
    const part = { id: 'p', messageID: 'm', sessionID: 'd', type: 'tool', tool: 'edit', callID: call.callID, state: { status: 'completed', input: { ...args, newString: given } } };
    await ev('message.part.updated', { part });
    assert.equal(patched.at(-1)?.state.input.newString, newString, 'historie má text modelu');
  }
  const one = { filePath: 'neni.js', oldString: 'a', newString: '$$' };
  await h['tool.execute.before']({ sessionID: 'd', callID: 'jednou', tool: 'edit' }, { args: one });
  assert.equal(one.newString, '$$', 'bez replaceAll OpenCode replaceAll nevolá');
});

await check('po starém pokračování jen jedna výzva', async () => {
  const real = Date.now;
  await upd('o', { finish: 'length' }); await status('o', 'idle');
  Date.now = () => real() + 11 * 60000;
  try {
    await upd('o', { finish: 'length' });
    await ev('session.error', { sessionID: 'o', error: { name: 'APIError', data: { message: 'Request too large: tokens per minute' } } });
    await h['experimental.compaction.autocontinue']({ sessionID: 'o', message: {} }, { enabled: true });
    await status('o', 'idle');
  } finally { Date.now = real; }
  await sleep(450);
  assert.equal(sent('o').length, 2, 'po jedné výzvě za každé zastavení');
});

await check('po watchdogu Zen zůstane důvod překročení času', async () => {
  await h['chat.message']({ sessionID: 'z', model: { providerID: 'opencode', modelID: 'slow-free' }, agent: 'build' }, { parts: [{ type: 'text', text: 'ahoj' }] });
  await status('z', 'busy'); await sleep(150);
  await upd('z', { providerID: 'opencode', modelID: 'slow-free', error: { name: 'MessageAbortedError', data: { message: 'The operation was aborted.' } } });
  await status('z', 'idle'); await sleep(450);
  assert.match(sent('z')[0] || '', /exceeded \d+s step limit/);
});

await check('chyba validace neplatí po nové zprávě ani po povedené odpovědi', async () => {
  const bad = { sessionID: 'v', error: { name: 'UnknownError', data: { message: 'Tool call validation failed' } } };
  await ev('session.error', bad);
  await h['chat.message']({ sessionID: 'v' }, { parts: [{ type: 'text', text: 'ahoj' }] });
  await upd('v', { finish: 'stop' }); await status('v', 'idle');
  await ev('session.error', { ...bad, sessionID: 'w' });
  await upd('w', { finish: 'stop' }); await status('w', 'idle');
  await sleep(450);
  assert.deepEqual([...sent('v'), ...sent('w')], []);
});

await check('guardSent má jediné místo zápisu s mezí', () => {
  // mez mapy zvenku vidět není (všechny výzvy guardu pozná i isInternalPrompt) → hlídá se zdroj
  assert.equal(fs.readFileSync(new URL('../src/guard/index.mjs', import.meta.url), 'utf8').match(/guardSent\.set\(/g).length, 1);
});

await check('Claude 5.5+: zápis přes neotevřený soubor se hlídá', async () => {
  fs.writeFileSync(path.join(dir, 'index.html'), '<p>obsah</p>\n'.repeat(60));
  const messages = [{ info: { sessionID: 'c', role: 'user', time: { created: Date.now() + 60000 } }, parts: [{ type: 'text', text: 'udělej hru' }] },
    { info: { sessionID: 'c', role: 'assistant', modelID: 'claude-opus-5-6' }, parts: [] }];
  const before = JSON.stringify(messages);
  await h['experimental.chat.messages.transform']({}, { messages });
  assert.equal(JSON.stringify(messages), before, 'zprávy beze změny');
  await assert.rejects(h['tool.execute.before']({ sessionID: 'c', callID: 'w', tool: 'write' }, { args: { filePath: 'index.html', content: 'nový' } }), /already exists/);
});

for (const f of fs.readdirSync(dir)) try { fs.unlinkSync(path.join(dir, f)); } catch {}
try { fs.rmdirSync(dir); } catch {}
if (failed.length) { console.error('guard-fixes FAIL\n' + failed.join('\n')); process.exit(1); }
console.log('guard-fixes OK');
process.exit(0);
