import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CzekGuard } from '../src/guard/index.mjs';

const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-continue-')));
const log = path.join(dir, 'guard.jsonl');
process.env.CZEK_GUARD_LOG = log;
const prompts = [];
const h = await CzekGuard({ client: { session: { promptAsync: async (req) => { prompts.push(req); return {}; } } } }, { search: false, look: false, presets: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const upd = (sessionID, info) => h.event({ event: { type: 'message.updated', properties: { info: { role: 'assistant', sessionID, ...info } } } });
const idle = (sessionID) => h.event({ event: { type: 'session.status', properties: { sessionID, status: { type: 'idle' } } } });
const part = (sessionID, messageID, text) => h.event({ event: { type: 'message.part.updated', properties: { part: { sessionID, messageID, id: 'p1', type: 'text', text } } } });
const MODEL = { providerID: 'opencode-omniroute', modelID: 'auto/coding' };

async function reply(sessionID, followup) {
  for (const text of ['Build a site', followup]) {
    await h['chat.message']({ sessionID }, { parts: [{ type: 'text', text }] });
  }
  await upd(sessionID, { id: 'm1', ...MODEL, mode: 'build', finish: 'stop' });
  await part(sessionID, 'm1', 'I will build it now.');
  await idle(sessionID);
}

try {
  await reply('resume', 'Continue.');
  await reply('changed', 'Continue with an explanation only');
  await sleep(400);
  assert.deepStrictEqual(prompts.map(p => p.path.id), ['resume']);
  assert.match(prompts[0].body.parts[0].text, /You answered as if/);
  console.log('guard-continuation OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
