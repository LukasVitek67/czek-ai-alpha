// Synchronizace přes repozitář (src/sync.js) na místním bare repozitáři: dva „počítače“, chaty i klíče tam a zpět,
// novější vyhrává, agent dostane poznámku o cizím počítači. Na GitHub nesahá.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { syncOnce, run } = require('../src/sync');

(async () => {
  const { originNote } = await import('../src/guard/origin.mjs');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-sync-'));
  const bare = path.join(base, 'remote.git');
  await run('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  const pc = (name, keys) => {
    const chats = new Map();
    const o = {
      dir: path.join(base, name), url: bare, device: { id: `pc-${name}`, name, platform: 'win32' }, originsFile: path.join(base, `${name}-origins.json`),
      oc: {
        list: async () => [...chats.values()].map((c) => c.info),
        read: async (id) => chats.get(id),
        write: async (data) => { chats.set(data.info.id, structuredClone(data)); },
      },
      keys: {
        export: () => ({ format: 'czek-ai-keys', version: 1, providers: { ...keys } }),
        merge: (j) => { let n = 0; for (const [k, v] of Object.entries(j.providers || {})) if (!keys[k]) { keys[k] = v; n++; } return n; },
      },
    };
    return { o, chats, keys };
  };
  const chat = (id, updated, text) => ({ info: { id, directory: 'C:\\x', time: { created: 1, updated } }, messages: [{ info: { id: 'msg_1' }, parts: [{ type: 'text', text }] }] });

  const a = pc('doma', { groq: 'klic-a' });
  const b = pc('skola', { nvidia: 'klic-b' });
  a.chats.set('ses_aaaa', chat('ses_aaaa', 100, 'z domu'));
  let r = await syncOnce(a.o);
  assert.deepStrictEqual([r.pulled, r.pushed], [0, 1]);

  r = await syncOnce(b.o);
  assert.strictEqual(r.pulled, 1);
  assert.strictEqual(b.chats.get('ses_aaaa').messages[0].parts[0].text, 'z domu');
  assert.strictEqual(b.keys.groq, 'klic-a');
  const note = originNote('ses_aaaa', b.o.originsFile, { id: 'pc-skola', name: 'skola' });
  assert.match(note, /ANOTHER computer \("doma", id pc-doma/);
  assert.strictEqual(originNote('ses_aaaa', b.o.originsFile, { id: 'pc-doma' }), '');

  b.chats.set('ses_aaaa', chat('ses_aaaa', 200, 'pokračování ve škole'));
  b.chats.set('ses_bbbb', chat('ses_bbbb', 150, 'jen škola'));
  r = await syncOnce(b.o);
  assert.strictEqual(r.pushed, 2);
  r = await syncOnce(a.o);
  assert.strictEqual(r.pulled, 2);
  assert.strictEqual(a.chats.get('ses_aaaa').messages[0].parts[0].text, 'pokračování ve škole');
  assert.strictEqual(a.keys.nvidia, 'klic-b');

  r = await syncOnce(a.o);
  assert.deepStrictEqual([r.pulled, r.pushed, r.keys], [0, 0, 0], 'beze změn se nic nepřenáší');

  // customProviders v keys.json se nesmí při syncu z jiného PC ztratit (ani prázdným místním klíčem)
  const cKeys = (customProviders) => ({
    export: () => ({ format: 'czek-ai-keys', version: 1, providers: { groq: 'klic-a' }, customProviders }),
    merge: () => 0,
  });
  await syncOnce({ ...a.o, keys: cKeys([{ id: 'venus', baseUrl: 'https://venus.test/v1/', key: 'vk-1' }]) });
  await syncOnce({ ...b.o, keys: cKeys([{ id: 'other', baseUrl: 'https://other.test/v1', key: 'ok-1' }, { id: 'venus', baseUrl: 'https://venus.test/v1', key: '' }]) });
  const mergedKeys = JSON.parse(fs.readFileSync(path.join(b.o.dir, 'keys.json'), 'utf8'));
  assert.strictEqual(mergedKeys.customProviders.length, 2, 'vlastní poskytovatelé se sloučí bez duplicit');
  assert.strictEqual(mergedKeys.customProviders.find((x) => x.id === 'venus')?.key, 'vk-1', 'vzdálený klíč vlastního poskytovatele se nesmaže');
  assert.strictEqual(mergedKeys.customProviders.find((x) => x.id === 'other')?.key, 'ok-1');

  // kolo, které spadne po zápisu chatu (třeba u klíčů), ho nesmí nechat navždy nenahraný; zbylý .tmp po pádu na GitHub nepatří
  a.chats.set('ses_pad1', chat('ses_pad1', 900, 'po pádu')); await assert.rejects(syncOnce({ ...a.o, keys: { export: () => null, merge: () => { throw new Error('pád'); } } }), /pád/);
  fs.writeFileSync(path.join(a.o.dir, 'chats', 'ses_pad1.json.tmp'), 'půlka'); r = await syncOnce(a.o); const nahrano = await run('git', ['ls-tree', '-r', '--name-only', 'origin/main'], { cwd: a.o.dir }); assert.ok(/chats\/ses_pad1\.json/.test(nahrano), 'chat zapsaný před pádem se nahraje'); assert.ok(!/\.tmp/.test(nahrano), 'rozepsaný soubor se nenahraje');

  a.chats.set('ses_velky', chat('ses_velky', 300, 'x'.repeat(2000)));
  r = await syncOnce({ ...a.o, maxBytes: 1000 });
  assert.deepStrictEqual([r.pushed, r.failed], [0, 1], 'moc velký chat se přeskočí a zbytek projde');
  a.chats.delete('ses_velky');

  await syncOnce({ ...a.o, keys: null });
  assert.ok(!fs.existsSync(path.join(a.o.dir, 'keys.json')), 'vypnuté klíče z repozitáře zmizí');
  console.log('sync OK');
  fs.rmSync(base, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
