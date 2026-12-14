'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

async function runMaxCourse({ publicRows, markup, grade, observe, coachingFor, thresholds, transfer }) {
  const gateway = 'http://127.0.0.1:20129';
  const res = await fetch(gateway + '/api/combos', { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Max catalog HTTP ${res.status}`);
  const catalog = await res.json();
  const tiers = (process.env.CZEK_COURSE_TIERS || 'max').split(',').map((name) => 'zdarma-' + name);
  const combos = (catalog.combos || catalog).filter((x) => tiers.includes(x.name));
  if (!combos.length) throw new Error('No matching tier combo in the active router');
  const saved = process.env.CZEK_COURSE_SNAPSHOT;
  const prior = saved ? fs.readFileSync(saved, 'utf8').trim().split(/\r?\n/).map((line) => JSON.parse(line)) : [];
  const extra = process.env.CZEK_COURSE_REPLACEMENTS?.split(',').filter(Boolean) || [];
  const full = [...new Set(saved
    ? prior[0].models
    : combos.flatMap((combo) => combo.models.map((x) => x.model)))];
  const focus = process.env.CZEK_COURSE_ONLY?.split(',');
  const candidates = [...new Set([...full, ...extra])];
  const models = focus ? candidates.filter((name) => focus.includes(name)) : candidates;
  const completeAll = process.env.CZEK_COURSE_ALL === '1';
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-max-course-'));
  const log = (row) => {
    const line = JSON.stringify(row);
    fs.appendFileSync(path.join(out, 'scores.jsonl'), line + '\n');
    console.log(line);
  };
  const target = Math.ceil(full.length / 2);
  const maxCoachingRounds = Math.min(8, Math.max(1, Number(process.env.CZEK_COURSE_ROUNDS) || 4));
  log({ out, models: full, tiers, replacements: extra, selected: models.length, target, total: full.length, threshold: 124, maxCoachingRounds, transfer });
  const prompt = `Reconstruct the stylesheet for the supplied standalone HTML. Output CSS only in a fenced css block. The two measured container-width thresholds for main are ${thresholds.join('px and ')}px. Account for keyboard focus. Public Chromium measurements: ` + JSON.stringify(publicRows) + '\nHTML: ' + markup;
  const lessons = [
    'For exact width and gap, solve for the available content width first. Derive a formula from the measurements and CSS box sizing.',
    'Check 1px to either side of every container boundary. Container width excludes the outer gutters. Track count and item span are separate.',
    'Evaluate the cascade rule by rule. Add min-width: 0 to grid items with long words. Check computed geometry and focus in your head before returning the stylesheet.',
  ];
  let browserQueue = Promise.resolve();
  const gradeSerial = (css) => {
    const next = browserQueue.then(() => grade(css));
    browserQueue = next.catch(() => {});
    return next;
  };
  const review = async (css) => {
    const next = browserQueue.then(async () => {
      const failures = [];
      for (const { width, ...expected } of publicRows) {
        const actual = await observe(css, width);
        for (const [key, value] of Object.entries(expected)) {
          if (actual[key] !== value) failures.push({ width, key, got: actual[key], expected: value });
        }
      }
      return failures;
    });
    browserQueue = next.catch(() => {});
    return next;
  };
  const revision = async (css, errors, cycle) => {
    const failures = await review(css);
    const { cssReport } = await import('../src/guard/css-report.mjs');
    let map;
    try { map = cssReport(css); } catch { map = ''; }
    const scopes = map.split('\n').filter((line) => /AT-BEGIN "@(?:media|container)\b/i.test(line));
    const wrongScope = scopes.some((scope) => scope.includes('@media') && thresholds.some((threshold) => scope.includes(`${threshold}px`) || scope.includes(`${threshold - 1}px`)));
    const directive = wrongScope
      ? 'Your stylesheet placed a measured container boundary inside @media. That reads the viewport. Put container-type: inline-size on main and put the child layout rules in @container queries. Preserve @media only for viewport or user-preference queries.'
      : 'Check that main establishes an inline-size container and the child grid queries refer to that container.';
    const geometry = errors.includes('mainWidth')
      ? 'The quoted viewport widths include a 15px scrollbar. Subtract it once when deriving the fixed gutter from the uncapped mobile and tablet samples. The desktop width is a content cap. Keep the same fixed gutter at desktop and let max-inline-size center and cap the result. Remove breakpoint-specific gutter overrides. Percentages in the body already use available width. Reset the default body margin.'
      : '';
    const color = failures.filter(({ key }) => key === 'cardColor' || key === 'featureColor')
      .map(({ key, expected }) => [key, expected]);
    const colorRepair = color.length
      ? 'Copy the measured background values as literal rgb() declarations. Hex conversion introduced rounding or a wrong channel. Use the ordinary .card for cardColor and a more specific .card.featured for featureColor: ' + JSON.stringify(Object.fromEntries(color))
      : '';
    return coachingFor(errors) + '\n' + lessons[Math.min(cycle, lessons.length - 1)] +
      '\n' + directive + '\n' + geometry + '\n' + colorRepair + '\nDetected query scopes: ' + scopes.join(' | ') +
      '\nPublic Chromium discrepancies: ' + JSON.stringify(failures) +
      '\nReturn only the revised CSS. Keep declarations for checks that already pass.\n' + css;
  };
  const compareRequest = async (model, text, retry, expectedIdentity) => {
    const stream = process.env.CZEK_COURSE_NONSTREAM !== '1';
    const reply = await fetch(gateway + '/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, stream, max_tokens: 6000, messages: [{ role: 'user', content: text + (retry ? '\nBegin immediately with the CSS. No explanation.' : '') }] }),
      signal: AbortSignal.timeout(47000),
    });
    if (!reply.ok) {
      const error = await reply.json().catch(() => ({}));
      const reason = error.error?.message || '';
      throw new Error(`HTTP ${reply.status}${/not available in the active live catalog/.test(reason) ? ' (absent from live catalog)' : ''}`);
    }
    const events = stream
      ? (await reply.text()).split(/\r?\n/).flatMap((line) => line.startsWith('data: {') ? [JSON.parse(line.slice(6))] : [])
      : [await reply.json()];
    const identities = [...new Set(events.filter((e) => e.model && e.model !== 'keepalive').map((e) => e.model))];
    if (identities.length !== 1 || identities[0].startsWith('webai/')) throw new Error('Unattributed or mixed model stream');
    const [actual] = identities;
    const leaf = model.split('/').slice(1).join('/');
    if (expectedIdentity && actual !== expectedIdentity) throw new Error(`Model identity changed to ${actual}`);
    if (!expectedIdentity && actual !== model && actual !== leaf && model !== 'z-pollinations/openai-fast') {
      throw new Error(`Unexpected model: ${actual}`);
    }
    const answer = events.map((e) => e.choices?.[0]?.delta?.content || e.choices?.[0]?.message?.content || '').join('');
    const css = /\x60{3}(?:css)?\s*([\s\S]*?)\x60{3}/i.exec(answer)?.[1] ||
      (/^\s*(?:[@.#*]|main\b|body\b)\S*[\s\S]*\{/.test(answer) ? answer : '');
    if (!css) throw new Error(answer.trim() ? 'No usable CSS in response' : 'Empty response');
    return { css, actual };
  };
  let next = 0;
  let paired = 0;
  const active = new Set();
  const workers = Array.from({ length: 6 }, async () => {
    while ((completeAll || paired < target) && next < models.length) {
      const model = models[next++];
      active.add(model);
      let coaching = '';
      let baseline;
      let last;
      let best;
      let champion;
      let identity;
      let firstRound = 0;
      if (focus && Boolean(prior[0]?.transfer) === transfer) {
        const previous = prior.filter((row) => row.model === model && Number.isInteger(row.points));
        if (previous.length) {
          const strongest = previous.reduce((a, b) => a.points >= b.points ? a : b);
          baseline = previous.find((row) => row.round === 0)?.points;
          best = strongest.points;
          champion = { css: fs.readFileSync(strongest.file, 'utf8'), errors: strongest.errors };
          identity = strongest.actual;
          firstRound = Math.max(...previous.map((row) => row.round)) + 1;
          coaching = await revision(champion.css, champion.errors, firstRound - 1);
        }
      }
      const lastRound = firstRound + maxCoachingRounds - (firstRound > 0 ? 1 : 0);
      for (let round = firstRound; round <= lastRound; round++) {
        let output;
        for (let attempt = 1; attempt <= 2 && !output; attempt++) {
          try { output = await compareRequest(model, prompt + coaching, attempt > 1, identity); }
          catch (error) {
            log({ model, round, attempt, unavailable: error.message });
            if (/HTTP (401|403|404|429)|absent from live catalog/.test(error.message)) break;
          }
        }
        if (!output) {
          if (round === 0) break;
          continue;
        }
        const result = await gradeSerial(output.css);
        identity ||= output.actual;
        const errors = [...new Set(result.errors.map(({ key }) => key))];
        const file = path.join(out, `${models.indexOf(model)}-round-${round}.css`);
        fs.writeFileSync(file, output.css);
        if (round === 0) baseline = result.points;
        else last = result.points;
        if (best === undefined || result.points >= best) {
          best = result.points;
          champion = { css: output.css, errors };
        }
        log({ model, actual: output.actual, round, points: result.points, total: result.total, errors, file });
        if (round >= 1 && result.points >= 124) break;
        coaching = await revision(champion.css, champion.errors, round);
      }
      if (baseline !== undefined && last !== undefined) paired++;
      log({ model, baseline: baseline ?? null, last: last ?? null, best: best ?? null, paired, target });
      active.delete(model);
    }
  });
  await Promise.all(workers);
  log({ completed: true, paired, target, attempted: next, active: active.size, out });
}
module.exports = { runMaxCourse };
