import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { cssReport } from '../src/guard/css-report.mjs';
import { inspectCss, findDeclarations, listConditions } from '../src/guard/css-tool.mjs';
import agent from '../src/agent.js';
import proxy from '../src/proxy.js';
import providers from '../src/providers.js';

const sheet = (name, width, color, before, after) => `@layer reset, theme;
@layer theme {
  .${name} { --ink: ${color}; padding: ${before}px; }
  @media (min-width: ${width}px) {
    .${name} { padding: ${after}px; }
  }
}
@layer reset { .${name} { padding: 1px; } }
.${name}::before { content: "a;{b}"; }
.${name} { color: var(--ink); }
`;
const cases = [
  { width: 640, color: 'teal', before: 12, after: 26, name: 'tile' },
  { width: 720, color: 'navy', before: 14, after: 32, name: 'card' },
  { width: 810, color: 'olive', before: 17, after: 39, name: 'panel' },
];
const advanced = process.argv.includes('--advanced');
const css = ({ name, width, color, before, after }) => {
  const normal = sheet(name, width, color, before, after);
  if (!advanced) return normal;
  return normal + `@layer theme { .${name} { padding: 2px !important; color: red !important; } }
@layer reset {
  @media (min-width: ${width}px) {
    :where(.${name}) { padding: 6px !important; color: var(--ink) !important; }
  }
}
.${name} { padding: 99px !important; color: black !important; }
`;
};
const ask = ({ width }) => `Return JSON only with keys low, edge, high, color, content, winningLayer, overrideLine, trigger. Give numeric padding in px at widths ${width - 1}, ${width}, ${width + 1}; resolved color at the highest width; exact ::before content without surrounding CSS quotes; winning layer at the highest width for padding; source line of the high-width padding declaration; and the full condition including parentheses, excluding @media. Assume no other styles.\n\n`;
const basicReference = [
  { low: 12, edge: 26, high: 26, color: 'teal', content: 'a;{b}', winningLayer: 'theme', overrideLine: 5, trigger: '(min-width: 640px)' },
  { low: 14, edge: 32, high: 32, color: 'navy', content: 'a;{b}', winningLayer: 'theme', overrideLine: 5, trigger: '(min-width: 720px)' },
  { low: 17, edge: 39, high: 39, color: 'olive', content: 'a;{b}', winningLayer: 'theme', overrideLine: 5, trigger: '(min-width: 810px)' },
];
const reference = advanced ? basicReference.map((answer) => ({
  ...answer, low: 2, edge: 6, high: 6, winningLayer: 'reset', overrideLine: 14,
})) : basicReference;
const score = (got, expected) => {
  const mistakes = Object.keys(expected).filter((key) => got?.[key] !== expected[key]);
  return { score: 8 - mistakes.length, mistakes };
};
const lesson = 'Read source line numbers and enclosing at-rules. Use declared layer order. For normal declarations later layers win, with unlayered rules above named layers. For important declarations earlier layers win, and named layers outrank unlayered important rules. Compare specificity only inside the same cascade priority. Min-width is inclusive. Follow var() to its authored declaration. Quoted punctuation is literal. Check every answer against its line.';
const reminders = {
  overrideLine: 'Copy the SOURCE LINE number on the winning DECL row. A selector or @media line number is a different field.',
  trigger: 'Copy the condition from the enclosing @media row, keeping the parentheses.',
  content: 'Preserve punctuation inside CSS strings and remove only the enclosing quotes.',
};
const { ModelRegistry } = agent;
if (process.argv.includes('--browser')) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-css-oracle-'));
  try {
    const fixtures = cases.map((fixture, i) => ({ ...fixture, css: css(fixture), answer: reference[i] }));
    await fs.writeFile(path.join(tmp, 'data.json'), JSON.stringify(fixtures));
    const entry = path.join(tmp, 'app.cjs');
    await fs.writeFile(entry, `
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
app.setPath('userData', __dirname);
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('about:blank');
  for (const fixture of require('./data.json')) {
    for (const [offset, key] of [[-1,'low'],[0,'edge'],[1,'high']]) {
      const actual = await window.webContents.executeJavaScript(` + JSON.stringify(`(async ({width, css, name, color}) => {
        const frame = document.createElement('iframe');
        frame.style.width = width + 'px';
        frame.srcdoc = '<style>' + css + '</style><div class="' + name + '"></div>';
        const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
        document.body.append(frame);
        await loaded;
        const doc = frame.contentDocument;
        const computed = frame.contentWindow.getComputedStyle.bind(frame.contentWindow);
        const element = doc.querySelector('div');
        const style = computed(element);
        const swatch = doc.createElement('span');
        swatch.style.color = color;
        doc.body.append(swatch);
        const result = { pad: parseFloat(style.paddingTop), color: style.color, expectedColor: computed(swatch).color, content: JSON.parse(computed(element,'::before').content) };
        frame.remove();
        return result;
      })`) + ` + '(' + JSON.stringify({ ...fixture, width: fixture.width + offset }) + ')');
      assert.equal(actual.pad, fixture.answer[key], fixture.name + ' ' + key);
      assert.equal(actual.content, fixture.answer.content);
      if (key === 'high') assert.equal(actual.color, actual.expectedColor);
    }
  }
  console.log('Chromium oracle OK, 9 viewport checks');
  app.quit();
}).catch((error) => { console.error(error); app.exit(1); });
`);
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const runner = spawnSync(createRequire(import.meta.url)('electron'), [entry], { env, windowsHide: true, stdio: 'inherit', timeout: 25000 });
    if (runner.error) throw runner.error;
    process.exitCode = runner.status ?? 1;
  } finally { await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
} else if (!process.argv.includes('--live')) {
  for (const [i, fixture] of cases.entries()) {
    const report = cssReport(css(fixture));
    assert.ok(report.includes(`SOURCE LINE 5       DECL "padding: ${fixture.after}px"`));
    assert.ok(report.includes('SOURCE LINE 9'));
    assert.match(findDeclarations(report, 'padding'), /@media[^\n]+\n[^\n]+RULE[^\n]+\n[^\n]+DECL "padding:/);
    assert.match(listConditions(report), /SOURCE LINE 4\s+AT-BEGIN "@media/);
    assert.equal(score(reference[i], { ...reference[i], edge: 'wrong' }).score, 7);
  }
  assert.match(cssReport('.x { --tokens: { a: b }; color: red }'), /DECL "--tokens: \{ a: b \}"/);
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-css-'));
  try {
    await fs.writeFile(path.join(project, 'site.css'), css(cases[0]).repeat(500));
    const first = await inspectCss(project, 'site.css', 1);
    assert.equal(first, await inspectCss(project, 'site.css', 1));
    assert.notEqual(first, await inspectCss(project, 'site.css', 2));
    await assert.rejects(inspectCss(project, path.join(project, 'site.css'), 1), /project-relative/);
    await assert.rejects(inspectCss(project, 'site.css', 0), /positive integer/);
  } finally { await fs.rm(project, { recursive: true, force: true }); }
  console.log('css-course fixture checks OK');
} else {
  const enabled = (process.env.CZEK_COURSE_PROVIDERS || 'kilo,llm7').split(',');
  const settings = { providers: Object.fromEntries(providers.PROVIDERS.map(({ id }) => [id, { enabled: enabled.includes(id) }])), customProviders: [], fallback: false };
  const registry = new ModelRegistry(() => settings);
  const server = proxy.createProxy({ registry, getSettings: () => settings });
  const port = await proxy.listen(server, 0);
  try {
    const { models } = await registry.list();
    const ordered = registry.autoOrder(models.filter((m) => m.usable && enabled.includes(m.provider)));
    const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
    const selections = wanted.length ? wanted : enabled.map((p) => ordered.find((m) => m.provider === p)?.key).filter(Boolean);
    if (!selections.length) throw new Error('No usable course models');
    await Promise.all(selections.map(async (model) => {
      const missed = new Set();
      const scores = [];
      for (const [i, fixture] of cases.entries()) {
        const phase = ['raw', 'map', 'lesson'][i];
        try {
          const raw = css(fixture).trimEnd().split('\n').map((line, at) => `${at + 1}  ${line}`).join('\n');
          const coaching = [lesson, ...[...missed].map((key) => reminders[key]).filter(Boolean)].join('\n');
          const prompt = ask(fixture) + (i === 2 ? coaching + '\n\n' : '') + (i ? cssReport(css(fixture)) : raw);
          const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0, max_tokens: 4096, stream: true }),
            signal: AbortSignal.timeout(65000),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.json()).error?.message?.slice(0, 130) || ''}`);
          const output = (await res.text()).split(/\r?\n/).flatMap((line) => {
            if (!line.startsWith('data: {')) return [];
            return [JSON.parse(line.slice(6))];
          });
          const response = output.map((event) => event.choices?.[0]?.delta?.content || '').join('');
          const json = response.match(/\{[\s\S]*\}/)?.[0];
          const result = score(json ? JSON.parse(json) : null, reference[i]);
          scores.push(result.score);
          if (json) for (const key of result.mistakes) missed.add(key);
          console.log(JSON.stringify({ model, actualModel: output.at(-1)?.model, phase, ...result, ...(!json && { formatError: response ? response.slice(0, 140) : 'empty answer' }) }));
        } catch (error) {
          scores.push(null);
          console.log(JSON.stringify({ model, phase, unavailable: error.message }));
        }
      }
      console.log(JSON.stringify({ model, scores, reference: [8, 8, 8], passed: scores.every((points) => points === 8) }));
    }));
  } finally { server.closeAllConnections(); server.close(); }
}
