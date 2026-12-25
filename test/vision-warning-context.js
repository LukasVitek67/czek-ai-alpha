'use strict';
// A synthetic proxy replay: preserve what the upstream actually receives.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createRaceProxy } = require('../src/race');

const PNG = 'data:image/png;base64,' + Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201e221bc330000000049454e44ae426082', 'hex'
).toString('base64');
const NO_DESCRIPTION = PNG + 'AAAA'; // different synthetic payload/cache key
const text = (value) => ({ type: 'text', text: value });
const image = (url = PNG, filename) => ({ type: 'image_url', image_url: { url }, ...(filename === undefined ? {} : { filename }) });
const user = (...content) => ({ role: 'user', content });
const warning = (file = 'image.png') => 'ERROR: Cannot read "' + file + '" (this model does not support image input). Inform the user.';
const canonical = text(warning());
const other = text(warning('jiný.png'));
const quoted = text(warning() + '\nVysvětli chybu česky a nic neupravuj.');
const trailing = text(warning() + '\n');
const ordinary = text('Přepiš přesné údaje ze snímku, prosím.');
const description = 'Na kartě je MĚŘ-07.';

(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-vision-warning-'));
  const blocked = path.join(temp, 'not-a-directory');
  const seen = [], calls = [];
  let dir = temp, proxy;
  const fake = http.createServer(async (req, res) => {
    try {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.headers.authorization, undefined);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      seen.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"fixture":"ok"}');
    } catch (error) {
      res.writeHead(500).end(error.message);
    }
  });
  const listen = () => new Promise((resolve, reject) => {
    fake.once('error', reject);
    fake.listen(0, '127.0.0.1', resolve);
  });
  try {
    await fs.writeFile(blocked, 'storage unavailable in this fixture');
    await listen();
    proxy = createRaceProxy({
      target: () => 'http://127.0.0.1:' + fake.address().port,
      candidates: () => [],
      n: () => 0,
      imageDir: () => dir,
      vision: async (images) => {
        assert.equal(images.length, 1);
        assert.ok(images[0] === PNG || images[0] === NO_DESCRIPTION);
        calls.push(images[0]);
        if (images[0] === NO_DESCRIPTION) throw new Error('simulated vision failure');
        return { text: description, model: 'fixture-vision' };
      },
    });
    const url = await proxy.listen(0);
    const cases = [
      ['exact obsolete warning removed, neighbouring Czech text untouched',
        [user(ordinary, image(), canonical, quoted, trailing)], [[ordinary, quoted, trailing]], 1],
      ['previous image does not erase the latest user query',
        [user(image(), canonical), user(other, quoted)], [[], [other, quoted]], 1],
      ['nonuser warning left alone even in an image turn',
        [{ role: 'assistant', content: [image(), canonical] }, user(ordinary)], [[canonical], [ordinary]], 1],
      ['known matching filename', [user(image(PNG, 'jiný.png'), other)], [[]], 1],
      ['different known filename', [user(image(PNG, 'diagram.png'), other)], [[other]], 1],
      ['ambiguous image count', [user(image(), image(NO_DESCRIPTION), canonical)], [[canonical]], 2],
      ['ambiguous warning count', [user(image(), canonical, other)], [[canonical, other]], 1],
      ['no image', [user(canonical, ordinary, quoted)], [[canonical, ordinary, quoted]], 0],
      ['saved source alone is sufficient', [user(image(NO_DESCRIPTION), canonical)], [[]], 1, temp, 'saved-failure'],
      ['failed storage and description preserve warning', [user(image(NO_DESCRIPTION), canonical)], [[canonical]], 1, blocked, 'unbacked'],
      ['description alone is sufficient', [user(image(), canonical)], [[]], 1, blocked, 'desc-only'],
    ];
    const failures = [];
    for (const [label, messages, expected, imageCount, useDir = temp, mode = 'normal'] of cases) {
      dir = useDir;
      const before = seen.length;
      const body = { model: 'fixture-vision-context', messages };
      const response = await fetch(url + '/v1/chat/completions', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { fixture: 'ok' });
      assert.equal(seen.length, before + 1, 'exactly one upstream request');
      const forwarded = seen.at(-1);
      assert.equal(forwarded.model, body.model);
      assert.deepEqual(forwarded.messages.map((m) => m.role), messages.map((m) => m.role));
      if (!imageCount) assert.deepEqual(forwarded, body);
      const replacements = [];
      const actual = forwarded.messages.map((m) => m.content.filter((p) => {
        assert.equal(p.type, 'text', 'no image bytes or image part reached the text upstream');
        if (p.text.startsWith('[Image from the user,')) { replacements.push(p.text); return false; }
        return true;
      }));
      assert.equal(replacements.length, imageCount);
      if (mode === 'saved-failure') assert.match(replacements[0], /saved as ".+"[\s\S]+A description could not be obtained/);
      if (mode === 'unbacked') assert.match(replacements[0], /could not be saved[\s\S]+A description could not be obtained/);
      if (mode === 'desc-only') {
        assert.match(replacements[0], /could not be saved/);
        assert.ok(replacements[0].includes(description));
      }
      try {
        assert.deepEqual(actual, expected);
      } catch {
        failures.push(label);
      }
    }
    assert.deepEqual(calls, [PNG, NO_DESCRIPTION], // neúspěch se 5 minut nezkouší znovu (RETRY_MS)
      'only the injected vision function ran, and successful descriptions were cached');
    assert.deepEqual(failures, [], 'forwarded text changed in: ' + failures.join('; '));
    console.log('vision-warning-context OK (' + cases.length + ' isolated wire scenarios)');
  } finally {
    if (proxy?.server.listening) {
      const closed = proxy.close();
      proxy.server.closeAllConnections();
      await closed;
    }
    if (fake.listening) {
      await new Promise((resolve) => {
        fake.close(resolve);
        fake.closeAllConnections();
      });
    }
    await fs.rm(temp, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
