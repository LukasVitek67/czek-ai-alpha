'use strict';
// A source path printed by grep must identify the same file when passed to read_file.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { executeTool, resolvePath } = require('../src/tools');

(async () => {
  const pkg = 'bal\u00ed\u010dek';
  const nested = pkg + '/src/index.ts';
  const decoy = 'src/index.ts';
  const needle = 'M\u011a\u0158-07';
  const intended = needle + ': spr\u00e1vn\u00fd m\u00edstn\u00ed \u00fadaj';
  const wrong = needle + ': star\u00fd \u00fadaj z ko\u0159ene';
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-grep-path-'));
  const ctx = { cwd };
  const makeFile = async (relative, text) => {
    const target = path.join(cwd, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, '// fixture\n' + text + '\n', 'utf8');
  };
  const cases = [
    ['scoped directory', { path: pkg }, [nested]],
    ['single file', { path: nested }, [nested]],
    ['unscoped project', {}, [nested, decoy]],
    ['include is relative to search folder', { path: pkg, include: 'src/*.ts' }, [nested]],
  ];
  try {
    await makeFile(decoy, wrong);
    await makeFile(nested, intended);
    await makeFile(pkg + '/doc/ignored.md', 'other');
    let failures = 0;
    for (const [label, args, expected] of cases) {
      try {
        const found = await executeTool('grep', { pattern: needle, ...args }, ctx);
        assert.equal(found.ok, true);
        const matches = [];
        for (const row of found.output.split('\n')) {
          const m = /^(.*):(\d+): (.*)$/.exec(row);
          assert.ok(m, 'expected a path, line number and text');
          const [, relative, line, excerpt] = m;
          assert.equal(line, '2');
          const source = await executeTool('read_file', { path: relative, offset: Number(line), limit: 1 }, ctx);
          assert.equal(source.ok, true, 'printed path must resolve from project cwd');
          assert.equal(source.output.split('\n')[0], '2\u2192' + excerpt, 'printed grep path must read the matched file');
          matches.push(relative);
        }
        assert.deepEqual(matches.sort(), expected.slice().sort(), 'exact cwd-relative source paths');
      } catch (e) { failures++; console.error(label + ': ' + e.message); }
    }
    assert.equal(failures, 0, failures + '/' + cases.length + ' grep path scenarios failed');
    await makeFile(pkg + '/node_modules/ignored/index.ts', 'not in the workspace search results');
    const globCases = [
      ['scoped directory', { path: pkg, pattern: '**/index.ts' }, [nested]],
      ['nested pattern relative to scope', { path: pkg, pattern: 'src/*.ts' }, [nested]],
      ['absolute in-project scope', { path: path.join(cwd, pkg), pattern: 'index.ts' }, [nested]],
      ['unscoped project', { pattern: '**/index.ts' }, [nested, decoy]],
      ['explicit project root', { path: '.', pattern: '**/index.ts' }, [nested, decoy]],
      ['no match', { path: pkg, pattern: 'absent.ts' }, []],
    ];
    const contents = new Map([[nested, intended], [decoy, wrong]]);
    for (const [label, args, expected] of globCases) {
      try {
        const found = await executeTool('glob', args, ctx);
        assert.equal(found.ok, true);
        if (!expected.length) {
          assert.equal(found.output, 'Nic nenalezeno.');
          continue;
        }
        const paths = found.output.split('\n');
        const read = [];
        for (const relative of paths) {
          const source = await executeTool('read_file', { path: relative, offset: 2, limit: 1 }, ctx);
          assert.equal(source.ok, true, 'printed glob path must resolve from project cwd');
          read.push(source.output.split('\n')[0]);
        }
        assert.deepEqual(read.sort(), expected.map((relative) => '2\u2192' + contents.get(relative)).sort(),
          'printed glob path must read the matched file');
        assert.deepEqual(paths.sort(), expected.slice().sort(), 'exact cwd-relative glob paths');
      } catch (e) { failures++; console.error('glob ' + label + ': ' + e.message); }
    }
    assert.equal(failures, 0, failures + '/' + globCases.length + ' glob path scenarios failed');

    const marker = '… [zkráceno]';
    const previewEnd = 300 - marker.length;
    const prefix = 'SCHVÁLENO;'.padEnd(292, 'á') + ';cena=';
    // Match beyond the prefix; a supplementary character straddles the cut.
    const emojiHead = 'é'.repeat(previewEnd - 1);
    const previews = [
      ['exact cap', prefix + '12', '^SCHVÁLENO;', prefix + '12'],
      ['clip decimal digits', prefix + '1200', '^SCHVÁLENO;', (prefix + '1200').slice(0, previewEnd) + marker],
      ['literal ellipsis', 'SCHVÁLENO; poznámka …', '^SCHVÁLENO;', 'SCHVÁLENO; poznámka …'],
      ['emoji boundary and match beyond cap', emojiHead + '😀' + 'x'.repeat(50) + 'POSLEDNÍ', 'POSLEDNÍ$', emojiHead + marker],
    ];
    assert.equal(previews[0][1].length, 300, 'test row at the exact limit');
    assert.equal(previews[1][1].length, 302, 'test row above the limit');
    let previewFailures = 0;
    for (const [label, row, pattern, expected] of previews) {
      const file = 'docs/rozpočet.txt';
      await makeFile(file, row);
      const result = await executeTool('grep', { pattern, path: file }, ctx);
      const actual = result.output.slice((file + ':2: ').length);
      try {
        assert.equal(result.ok, true);
        assert.ok(result.output.startsWith(file + ':2: '), 'same path and numbered result');
        assert.equal(actual, expected, 'expected explicit marker only on clipped content');
        assert.ok(actual.length <= 300, 'marker stays within excerpt budget');
      } catch (e) {
        previewFailures++;
        console.error(label + ': ' + e.message);
      }
    }
    assert.equal(previewFailures, 0, previewFailures + '/' + previews.length + ' grep preview scenarios failed');
    // Match that cannot be recovered by following the citation with read_file.
    const lateFile = 'docs/late.txt', value = 'SCHVÁLENO=-7 Kč';
    const past = 'x'.repeat(2100), beyond = 'y'.repeat(400);
    const leftMarker = '[zkráceno] …';
    const lateCases = [
      ['late middle', past + value + beyond, 'schváleno=-7 kč', value, true],
      ['late end with indentation', ' '.repeat(60) + past + value, 'SCHVÁLENO=-7 Kč$', value, false],
      ['cross read bound', 'x'.repeat(1999) + value + beyond, 'SCHVÁLENO=-7 Kč', value, true],
      ['at exact read bound', 'x'.repeat(2000 - value.length) + value + beyond, 'SCHVÁLENO=-7 Kč', null],
      ['read bound splits emoji', 'x'.repeat(1999) + '😀' + beyond, '😀', '😀', true],
      ['leading trim already shows match', ' '.repeat(2200) + value + beyond, 'SCHVÁLENO=-7 Kč', null],
      ['first match in preview', value + past + value + beyond, 'SCHVÁLENO=-7 Kč', null],
      ['first match in readable prefix', 'x'.repeat(400) + value + past + value, 'SCHVÁLENO=-7 Kč', null],
      ['zero width', past + value, '(?=SCHVÁLENO)', null],
      ['oversize match', past + 'Z'.repeat(310), 'Z{310}', null],
      ['match extends into trailing trim', past + value + ' ', 'Kč $', null],
      ['left and right may cut an emoji', '😀'.repeat(1100) + value + '😀'.repeat(200), 'SCHVÁLENO=-7 Kč', value, true],
    ];
    for (const [label, raw, pattern, shown, rightOmitted] of lateCases) {
      await makeFile(lateFile, raw);
      const found = await executeTool('grep', { pattern, path: lateFile, ignore_case: true }, ctx);
      const prefix = lateFile + ':2: ';
      assert.ok(found.ok && found.output.startsWith(prefix), label + ': citation');
      const excerpt = found.output.slice(prefix.length), trimmed = raw.trim();
      assert.ok(excerpt.length <= 300 && excerpt.isWellFormed(), label + ': intact bounded preview');
      if (shown !== null) {
        const read = await executeTool('read_file', { path: lateFile, offset: 2, limit: 1 }, ctx);
        assert.ok(read.ok && !read.output.includes(shown), label + ': read_file cannot recover this match');
        assert.ok(excerpt.includes(shown), label + ': exact matched source text missing');
        assert.ok(excerpt.startsWith(leftMarker), label + ': omitted start must be marked');
        assert.equal(excerpt.endsWith(marker), rightOmitted, label + ': truthful right edge');
        const slice = excerpt.slice(leftMarker.length, rightOmitted ? -marker.length : undefined);
        assert.ok(raw.includes(slice) && slice.includes(shown), label + ': no invented/disjoint evidence');
      } else {
        const end = trimmed.codePointAt(previewEnd - 1) > 0xffff ? previewEnd - 1 : previewEnd;
        assert.equal(excerpt, trimmed.length <= 300 ? trimmed : trimmed.slice(0, end) + marker, label + ': legacy output');
      }
    }
    console.log('tools-grep-late OK (' + lateCases.length + ' scenarios)');
    // R118: generated paths must be literal project paths, never shorthand for someone's home.
    const literalFiles = [
      ['~', './~', 'DOTA118 kořen'],
      ['~projekt/src/sig.txt', './~projekt/src/sig.txt', 'DOTA118 projekt'],
      [pkg + '/~uvnitř/inner.txt', pkg + '/~uvnitř/inner.txt', 'DOTA118 vnitřní'],
    ];
    for (const [file, , text] of literalFiles) await makeFile(file, text);
    const safeRead = async (toolCtx, emitted, expected, file, text) => {
      // Prove the exact expected spelling before asking the resolver or opening anything.
      assert.equal(emitted, expected, 'emitted path must be literal, never a home shorthand');
      const abs = resolvePath(toolCtx.cwd, emitted);
      const relative = path.relative(cwd, abs);
      assert.ok(relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
      assert.equal(abs, path.join(cwd, file));
      const lexicalRoot = await fs.realpath(cwd), real = await fs.realpath(abs);
      assert.equal(real, path.join(lexicalRoot, file));
      const result = await executeTool('read_file', { path: emitted, offset: 2, limit: 1 }, toolCtx);
      assert.equal(result.ok, true);
      assert.equal(result.output.split('\n')[0], '2→' + text);
    };
    const checkTildeGrep = async (sourceCtx, args, entries) => {
      const match = await executeTool('grep', { pattern: '^DOTA118 ', ...args }, sourceCtx);
      assert.equal(match.ok, true);
      assert.deepEqual(match.output.split('\n').sort(), entries.map(([, emitted, text]) => emitted + ':2: ' + text).sort(),
        'real grep must return exact reusable literal citations');
      for (const row of match.output.split('\n')) {
        const [, emitted, line, excerpt] = /^(.*):([1-9]\d*): (.*)$/.exec(row);
        const [file, expected, text] = entries.find(([, candidate]) => candidate === emitted);
        assert.equal(line, '2');
        assert.equal(excerpt, text);
        await safeRead(sourceCtx, emitted, expected, file, text);
      }
    };
    const checkTildeGlob = async (sourceCtx, args, entries) => {
      const match = await executeTool('glob', args, sourceCtx);
      assert.equal(match.ok, true);
      assert.deepEqual(match.output.split('\n').sort(), entries.map(([, emitted]) => emitted).sort(),
        'real glob must return exact reusable literal paths');
      for (const emitted of match.output.split('\n')) {
        const [file, expected, text] = entries.find(([, candidate]) => candidate === emitted);
        await safeRead(sourceCtx, emitted, expected, file, text);
      }
    };
    await checkTildeGrep(ctx, {}, literalFiles);
    await checkTildeGrep(ctx, { path: './~' }, [literalFiles[0]]);
    await checkTildeGrep(ctx, { path: './~projekt', include: 'src/*.txt' }, [literalFiles[1]]);
    await checkTildeGlob(ctx, { pattern: '~' }, [literalFiles[0]]);
    await checkTildeGlob(ctx, { path: './~projekt', pattern: 'src/*.txt' }, [literalFiles[1]]);
    await checkTildeGlob(ctx, { path: pkg, pattern: '~uvnitř/*.txt' }, [literalFiles[2]]);
    const packageCtx = { cwd: path.join(cwd, pkg) };
    const parentFile = [[literalFiles[0][0], '../~', literalFiles[0][2]]];
    await checkTildeGrep(packageCtx, { path: '../~' }, parentFile);
    await checkTildeGlob(packageCtx, { path: '..', pattern: '~' }, parentFile);

    // Check existing user-supplied shorthand purely against a fake home; do not touch any real home path.
    const originalHome = os.homedir;
    try {
      const fakeHome = path.join(cwd, 'unopened-fake-home');
      os.homedir = () => fakeHome;
      assert.equal(resolvePath(cwd, '~'), fakeHome);
      assert.equal(resolvePath(cwd, '~/příklad'), path.join(fakeHome, 'příklad'));
      assert.equal(resolvePath(cwd, '~projekt'), path.join(fakeHome, 'projekt'));
    } finally { os.homedir = originalHome; }
    console.log('tools-grep-path R118 OK (8 real grep/glob round-trips and unchanged direct shorthand)');
    console.log('tools-grep-preview OK (' + previews.length + ' scenarios)');
    console.log('tools-grep-path OK (' + cases.length + ' grep, ' + globCases.length + ' glob scenarios)');
  } finally { await fs.rm(cwd, { force: true, recursive: true }); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
