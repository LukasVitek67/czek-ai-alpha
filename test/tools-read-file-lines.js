'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { executeTool } = require('../src/tools');

const mark = /\n\n\u2026 \[zkr\u00e1ceno (\d+) znak\u016f(?:; ([^\]\n]+))?\] \u2026\n\n/;
const arrow = '\u2192';
const hintFor = (first, last, limit) => 'vynech\u00e1ny \u0159\u00e1dky ' + first + '\u2013' + last
  + ', dopl\u0148 s offset=' + first + ', limit=' + limit;
const continuation = (count, next) => '\u2026 (soubor m\u00e1 ' + count + ' \u0159\u00e1dk\u016f, pokra\u010duj s offset=' + next + ')';
const payload = (n, length) => ('M\u011a\u0158-\u0159\u00e1dek-' + n + ': ').padEnd(length, 'x');
const numbered = (n, text) => n + arrow + text;

(async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-numbered-read-'));
  const longRows = Array.from({ length: 48 }, (_, i) => payload(i + 1, 1000));
  const aligned = Array.from({ length: 36 }, (_, i) => payload(i + 1, i === 35 ? 1461 : 1000));
  const write = (p, lines) => fs.writeFile(path.join(cwd, p), lines.join('\r\n'), 'utf8');
  const read = (file, offset, limit) => executeTool('read_file', { path: file, offset, limit }, { cwd });
  const metadata = (result, file, count) => {
    assert.equal(result.ok, true);
    assert.deepEqual(result.display, { kind: 'read', path: path.join(cwd, file), lines: count });
  };
  let failures = 0;
  const check = async (label, run) => {
    try { await run(); } catch (e) { failures++; console.error(label + ': ' + e.message); }
  };
  try {
    await write('long.txt', longRows);
    await write('aligned.txt', aligned);
    await write('single.txt', ['q'.repeat(2001)]);
    await check('complete numbered rows in both segments', async () => {
      const shown = await read('long.txt', 4, 36);
      metadata(shown, 'long.txt', 36);
      assert.ok(shown.output.length <= 30000);
      const parts = shown.output.split(mark);
      assert.equal(parts.length, 4, 'one original omission marker');
      const [head, omitted, hint, tail] = parts;
      const all = longRows.slice(3, 39).map((text, i) => numbered(i + 4, text));
      all.push(continuation(48, 40));
      const prefix = head.split('\n'), suffix = tail.split('\n');
      assert.ok(prefix.length > 1 && suffix.length > 2);
      assert.ok(suffix[0].includes(arrow), 'tail must start on a numbered source row, not a row fragment');
      assert.deepEqual(prefix, all.slice(0, prefix.length), 'head retains exact complete numbered rows');
      assert.deepEqual(suffix, all.slice(-suffix.length), 'tail keeps whole numbered rows and exact footer');
      assert.ok(prefix.length + suffix.length < all.length);
      assert.equal(Number(omitted), all.join('\n').length - head.length - tail.length);
      assert.equal(hint, hintFor(21, 29, 9), 'marker must suggest reading the exact earlier gap');
      const [, first, limit] = /offset=(\d+), limit=(\d+)$/.exec(hint);
      const filled = await read('long.txt', Number(first), Number(limit));
      metadata(filled, 'long.txt', 9);
      assert.equal(filled.output, [...longRows.slice(20, 29).map((text, i) => numbered(i + 21, text)), continuation(48, 30)].join('\n'));
    });
    await check('already aligned tail boundary', async () => {
      const shown = await read('aligned.txt', 1, 36);
      metadata(shown, 'aligned.txt', 36);
      const parts = shown.output.split(mark);
      assert.equal(parts.length, 4);
      const exactTail = aligned.slice(26).map((text, i) => numbered(i + 27, text)).join('\n');
      assert.equal(exactTail.length, 10500, 'fixture tail starts at exact budget boundary');
      assert.equal(parts[3], exactTail, 'aligned first tail row 27 must not be discarded');
    });
    await check('suggestion is limited to a small complete next page', async () => {
      const shown = await read('long.txt', 1, 48);
      metadata(shown, 'long.txt', 48);
      assert.ok(shown.output.length <= 30000);
      const [head, , hint, tail] = shown.output.split(mark);
      assert.equal(hint, hintFor(18, 38, 10), 'suggest at most ten rows while naming the full gap');
      assert.equal(head.split('\n').at(-1), numbered(17, longRows[16]));
      assert.equal(tail.split('\n')[0], numbered(39, longRows[38]));
      const [, first, limit] = /offset=(\d+), limit=(\d+)$/.exec(hint);
      const safe = await read('long.txt', Number(first), Number(limit));
      metadata(safe, 'long.txt', 10);
      assert.equal(safe.output, [...longRows.slice(17, 27).map((text, i) => numbered(i + 18, text)), continuation(48, 28)].join('\n'));
    });
    await check('legacy fractional labels are not treated as exact line numbers', async () => {
      const shown = await read('long.txt', 4.5, 36);
      metadata(shown, 'long.txt', 36);
      const [head, , hint, tail] = shown.output.split(mark);
      assert.equal(hint, undefined, 'do not suggest a range for noninteger labels');
      assert.ok(head.startsWith(numbered(4.5, longRows[3])));
      assert.ok(tail.endsWith(continuation(48, 40.5)));
    });
    await check('rounded integer-looking labels from a fractional offset stay untrusted', async () => {
      const offset = 3.9999999999999996;
      const shown = await read('long.txt', offset, 36);
      metadata(shown, 'long.txt', 37);
      const [head, , hint, tail] = shown.output.split(mark);
      assert.ok(head.startsWith(numbered(offset, longRows[2])), 'legacy slice still starts at source row 3');
      assert.match(head.split('\n').at(-1), /^\d+\u2192/);
      assert.match(tail.split('\n')[0], /^\d+\u2192/);
      assert.ok(tail.endsWith(continuation(48, 40)));
      assert.equal(hint, undefined, 'rounded labels from a fractional offset cannot produce a range');
    });
    await check('short output and per-row cap unchanged', async () => {
      const short = await read('long.txt', 4, 2);
      metadata(short, 'long.txt', 2);
      assert.equal(short.output, [numbered(4, longRows[3]), numbered(5, longRows[4]), continuation(48, 6)].join('\n'));
      const capped = await read('single.txt', 1, 1);
      metadata(capped, 'single.txt', 1);
      assert.equal(capped.output, numbered(1, 'q'.repeat(2000) + '\u2026'));
    });

    await check('per-row cap does not split a UTF-16 pair', async () => {
      const bike = '\u{1f6b2}';
      const long = 'x'.repeat(1999);
      const full = 'y'.repeat(1998) + bike;
      const bmp = 'z'.repeat(1999) + '\u010d';
      await write('unicode.txt', ['Kr\u00e1tk\u00e1 ' + bike, long + bike + 'q', full, full + 'q', bmp + 'q', 'footer']);
      const shown = await read('unicode.txt', 1, 5);
      metadata(shown, 'unicode.txt', 5);
      const rows = shown.output.split('\n');
      assert.equal(rows[0], numbered(1, 'Kr\u00e1tk\u00e1 ' + bike));
      assert.equal(rows[2], numbered(3, full), 'exactly capped complete pair is unchanged');
      assert.equal(rows[3], numbered(4, full + '\u2026'), 'truncation after a complete pair keeps it');
      assert.equal(rows[4], numbered(5, bmp + '\u2026'), 'a BMP character at the edge is retained');
      assert.equal(rows[5], continuation(6, 6), 'row numbering and pagination stay unchanged');
      assert.doesNotMatch(shown.output, /[\ud800-\udfff]/u, 'no lone UTF-16 unit at the read cutoff');
      assert.equal(rows[1], numbered(2, long + '\u2026'), 'crossing pair is omitted as a whole');
    });
    assert.equal(failures, 0, failures + '/7 numbered read scenarios failed');
    console.log('tools-read-file-lines OK (7 scenarios)');
  } finally { await fs.rm(cwd, { force: true, recursive: true }); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
