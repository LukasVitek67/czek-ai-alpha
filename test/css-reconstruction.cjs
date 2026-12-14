'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

let reference = `
  @layer reset, structure, detail;
  @layer reset { * { box-sizing: border-box } body { margin: 0 } }
  @layer structure {
    main { width: min(1120px, calc(100% - 48px)); margin-inline: auto; container: work / inline-size }
    .hero { display: grid; grid-template-columns: 2fr 1fr; gap: 24px; align-items: end; padding-block: 48px }
    .projects { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px }
    .card { aspect-ratio: 4 / 3; min-width: 0; overflow-wrap: anywhere }
    @container work (width < 840px) { .projects { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px } }
    @container work (width < 540px) { .projects, .hero { grid-template-columns: 1fr } .hero { padding-block: 24px; gap: 12px } }
  }
  @layer detail {
    .card { background: rgb(218, 234, 224); padding: 18px }
    .card.featured { background: rgb(255, 222, 155) }
    @container work (width >= 840px) { .featured { grid-column: span 2 } }
    a:focus-visible { outline: 3px solid rgb(0, 76, 110); outline-offset: 4px }
    .card { transition: transform 160ms ease }
    @media (prefers-reduced-motion: reduce) { .card { transition-duration: 0s } }
  }`;
const markup = '<main><header class="hero"><h1>Northline Studio</h1><a href="#work">Explore projects</a></header><section id="work" class="projects"><article class="card featured">Systems</article><article class="card">Product</article><article class="card">Fieldwork</article><article class="card">ExtraordinarilyLongUnbrokenProjectNameForOverflow</article></section></main>';
let codexReconstruction = `
  *, ::before, ::after { box-sizing: border-box }
  body { margin: 0 }
  main { inline-size: calc(100% - 48px); max-inline-size: 1120px; margin: auto; container-type: inline-size }
  .hero { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); align-items: end; gap: 24px; padding: 48px 0 }
  .projects { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr) }
  .card { aspect-ratio: 4 / 3; min-inline-size: 0; overflow-wrap: anywhere; padding: 18px; background: #daeae0 }
  .featured { background: #ffde9b }
  a:focus-visible { outline: solid 3px #004c6e; outline-offset: 4px }
  @container (inline-size < 540px) { .hero { grid-template-columns: minmax(0, 1fr); padding: 24px 0; gap: 12px } }
  @container (inline-size >= 540px) { .projects { grid-template-columns: repeat(2, minmax(0, 1fr)) } }
  @container (inline-size >= 840px) { .projects { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px } .featured { grid-column-end: span 2 } }
`;
const transfer = process.env.CZEK_COURSE_TRANSFER === '1';
const thresholds = transfer ? [600, 900] : [540, 840];
const visible = transfer ? [420, 810, 1330] : [390, 750, 1280];
const hidden = transfer
  ? [320, 670, 671, 672, 970, 971, 972, 1235, 1236, 1530]
  : [320, 587, 588, 589, 887, 888, 889, 1167, 1168, 1510];
if (transfer) {
  const alter = (css) => css.replace('1120px', '1180px').replace('100% - 48px', '100% - 56px')
    .replaceAll('540px', '600px').replaceAll('840px', '900px')
    .replace('218, 234, 224', '216, 226, 249').replace('#daeae0', '#d8e2f9')
    .replace('255, 222, 155', '244, 211, 224').replace('#ffde9b', '#f4d3e0');
  reference = alter(reference);
  codexReconstruction = alter(codexReconstruction);
}
function coachingFor(failureTypes) {
  const reminders = [
    [['mainWidth', 'pageOverflow'], 'Derive the fixed outer gutter from the mobile samples and the content cap from the desktop sample. Allow tracks and items to shrink below their min-content width.'],
    [['heroTracks', 'heroGap', 'heroPadding', 'projectTracks', 'projectGap'], 'Evaluate both breakpoint boundaries against the main container inline size. Test one pixel below and exactly at each threshold. Set track count, gap and padding separately.'],
    [['featureWidth', 'cardWidth'], 'Infer the featured span only after choosing the correct track count. Include the internal grid gap in the measured width of a spanning item.'],
    [['focusOutline'], 'Use :focus-visible and check the outline width after keyboard focus.'],
  ];
  return '\nPrevious submission missed ' + failureTypes.join(', ') + '. ' +
    reminders.filter(([keys]) => keys.some((key) => failureTypes.includes(key))).map(([, tip]) => tip).join(' ');
}
const mode = process.argv[2];
if (!process.versions.electron) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-reconstruct-'));
  try {
    const env = { ...process.env, CZEK_RECON_PROFILE: tmp };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [__filename, ...process.argv.slice(2)], { env, windowsHide: true, stdio: 'inherit', timeout: mode === '--max-course' ? 45 * 60 * 1000 : 240000 });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', process.env.CZEK_RECON_PROFILE);
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false });
    // Benchmark CSS is untrusted. Serve all documents locally and forbid external requests.
    win.webContents.session.webRequest.onBeforeRequest((request, done) => done({ cancel: !/^(?:about:|data:)/.test(request.url) }));
    await win.loadURL('about:blank');
    const observe = (css, width) => win.webContents.executeJavaScript(`(${async ({ css, width, markup }) => {
      const frame = document.createElement('iframe');
      frame.style.width = width + 'px';
      frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' + markup;
      const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
      document.body.append(frame);
      await loaded;
      const doc = frame.contentDocument;
      const sheet = doc.createElement('style');
      sheet.textContent = css;
      doc.head.append(sheet);
      const $ = (s) => doc.querySelector(s);
      const style = (s) => frame.contentWindow.getComputedStyle($(s));
      const box = (s) => Math.round($(s).getBoundingClientRect().width);
      $('a').focus();
      const values = {
        mainWidth: box('main'), heroTracks: style('.hero').gridTemplateColumns.split(' ').length,
        heroGap: style('.hero').gap, heroPadding: style('.hero').paddingTop,
        projectTracks: style('.projects').gridTemplateColumns.split(' ').length, projectGap: style('.projects').gap,
        featureWidth: box('.featured'), cardWidth: box('.card:nth-child(2)'),
        cardRatio: style('.card').aspectRatio, featureColor: style('.featured').backgroundColor,
        cardColor: style('.card:nth-child(2)').backgroundColor, focusOutline: style('a').outlineWidth,
        pageOverflow: doc.documentElement.scrollWidth > width,
      };
      frame.remove();
      return values;
    }})(${JSON.stringify({ css, width, markup })})`);
    const publicRows = [];
    for (const width of visible) publicRows.push({ width, ...await observe(reference, width) });
    if (mode === '--evidence') console.log(JSON.stringify({ publicRows }));
    const targets = new Map();
    for (const width of hidden) targets.set(width, await observe(reference, width));
    const grade = async (css) => {
      const errors = [];
      for (const [width, expected] of targets) {
        const actual = await observe(css, width);
        for (const [key, value] of Object.entries(expected)) if (actual[key] !== value) errors.push({ width, key, expected: value, actual: actual[key] });
      }
      return { points: hidden.length * 13 - errors.length, total: hidden.length * 13, errors };
    };
    assert.equal((await grade(reference)).points, 130);
    const codex = await grade(codexReconstruction);
    console.log(JSON.stringify({ codex: codex.points, total: codex.total, hiddenViewports: hidden.length, failures: codex.errors }));
    if (mode === '--grade') {
      const file = process.argv[3];
      if (!file || fs.statSync(file).size > 512 * 1024) throw new Error('Provide a CSS file up to 512 KiB');
      const result = await grade(fs.readFileSync(file, 'utf8'));
      console.log(JSON.stringify(result));
    }
    if (mode === '--max-course') {
      const { runMaxCourse } = require('./css-max-course.cjs');
      await runMaxCourse({ publicRows, markup, grade, observe, coachingFor, thresholds, transfer });
    }
    if (mode === '--live') {
      const { PROVIDERS } = require('../src/providers');
      const { Agent, ModelRegistry } = require('../src/agent');
      const proxy = require('../src/proxy');
      const model = process.argv[3] || 'kilo/reflection/beam-contributor';
      const choices = model === 'max' ? ['kilo', 'opencode', 'llm7'] : [model.split('/')[0]];
      const settings = { providers: Object.fromEntries(PROVIDERS.map(({ id }) => [id, { enabled: choices.includes(id) }])), customProviders: [], fallback: model === 'max' };
      const registry = new ModelRegistry(() => settings);
      const server = proxy.createProxy({ registry, getSettings: () => settings });
      const port = await proxy.listen(server, 0);
      try {
        const prompt = 'Reconstruct CSS for the supplied standalone HTML. Output only a fenced css block. Public inspection located two container-width thresholds, 540px and 840px, on main. Public Chromium measurements: ' + JSON.stringify(publicRows) + '\nHTML: ' + markup;
        const askAgent = async (text) => {
          let answer = '';
          let actualModel = model;
          await new Agent(registry, () => settings).run({
            session: { id: 'course', cwd: process.env.CZEK_RECON_PROFILE, messages: [] },
            model, text, mode: 'ask', signal: AbortSignal.timeout(70000),
            askPermission: async () => ({ decision: 'deny' }),
            emit: (event) => {
              if (event.type === 'assistant_done') {
                answer = event.content || answer;
                actualModel = event.model || actualModel;
              }
            },
          });
          return { answer, actualModel, finish: '' };
        };
        const askProxy = async (text) => {
          const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ model, stream: true, max_tokens: 5000, messages: [{ role: 'user', content: text }] }),
            signal: AbortSignal.timeout(70000),
          });
          if (!response.ok) throw new Error(`Model HTTP ${response.status}`);
          const events = (await response.text()).split(/\r?\n/).flatMap((line) => line.startsWith('data: {') ? [JSON.parse(line.slice(6))] : []);
          const answer = events.map((event) => event.choices?.[0]?.delta?.content || '').join('');
          const finish = events.findLast((event) => event.choices?.[0]?.finish_reason)?.choices[0].finish_reason;
          return { answer, finish, actualModel: events.findLast((event) => event.model)?.model };
        };
        const solve = async (coaching) => {
          const { answer, finish, actualModel } = await (process.env.CZEK_RECON_DIRECT ? askAgent : askProxy)(prompt + coaching);
          const css = /\x60{3}(?:css)?\s*([\s\S]*?)\x60{3}/i.exec(answer)?.[1] ||
            (/^\s*(?:[@.#*]|main\b|body\b)\S*[\s\S]*\{/.test(answer) ? answer : '');
          if (!css) {
            throw new Error(answer.trim() ? 'Model returned text without CSS' : `Model returned an empty answer (finish=${finish || 'missing'})`);
          }
          return { ...await grade(css), actualModel };
        };
        let coaching = '';
        for (let round = 1; round <= 2; round++) {
          try {
            const result = await solve(coaching);
            const failureTypes = [...new Set(result.errors.map(({ key }) => key))];
            console.log(JSON.stringify({ model, actualModel: result.actualModel, round, points: result.points, total: result.total, failureTypes }));
            if (!failureTypes.length) break;
            coaching = coachingFor(failureTypes);
          } catch (error) {
            console.log(JSON.stringify({ model, round, unavailable: error.message }));
            coaching ||= '\nStart with CSS rules matching the visible geometry. Return a complete fenced CSS block before explaining any decisions.';
          }
        }
      } finally { server.closeAllConnections(); server.close(); }
    }
    app.quit();
  }).catch((error) => { console.error(error); app.exit(1); });
}
