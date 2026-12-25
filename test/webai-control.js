'use strict';
// Web AI control (src/webai/control.js) v čistém Node (bez Electronu): injectované askFn/getWc. Měří:
// výchozí stav VYPNUTÝ (0 requestů ven), zapnutí per-service, kontrola tajemství PŘED odesláním, frontu po
// jednom dotazu na službu, paralelnost různých služeb a brzdu smyček web_ai (src/guard/webai.mjs WebAiBudget).
const { webaiControl } = require('../src/webai/control');
const providers = require('../src/webai/providers');
const { WebAiBudget } = require('../src/guard/webai.mjs');

const results = [];
const ok = (name, cond, info = '') => {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : '  ' + String(info).slice(0, 300)));
};

// Tajemství se skládá z částí (grep kontrola klíčů nesmí najít literal v testu).
const SEC_LIST = 'MY' + '-LOCAL-SECRET-42'; // není ve wzorech klíčů → testuje cestu „secret“ v seznamu
const SEC_PATTERN = 'sk-or' + '-v1-' + 'LOCALTEST123'; // wzor klíče → testuje cestu „pattern“

async function main() {
  // --- 1) výchozí stav: webai chybí / enabled false → disabled, 0 ask volání
  let asked = 0;
  const askFn = async () => { asked++; return { ok: true, status: 'ok', text: 'odpověď', ms: 1 }; };
  const getWc = async () => ({ fake: true });
  const logs = [];
  const cOff = webaiControl({ settings: () => ({}), log: (m) => logs.push(m), askFn, getWc, secrets: () => [] });
  let r = await cOff.call('ask', { prompt: 'Ahoj', service: 'zai' });
  ok('disabled: stav disabled', r.status === 'disabled', JSON.stringify(r));
  ok('disabled: 0 ask volání', asked === 0);
  ok('disabled: varování o třetí straně v textu', /třetí straně/i.test(r.text), r.text);
  const st = await cOff.call('status', {});
  ok('status: OFF text', /OFF/i.test(st.text) && st.ok === true, st.text);

  // starší tvar nastavení: webai jako boolean false (nepropuští nic)
  const cOff2 = webaiControl({ settings: () => ({ webai: false }), askFn, getWc });
  r = await cOff2.call('ask', { prompt: 'Ahoj' });
  ok('webai:false (boolean): disabled', r.status === 'disabled' && asked === 0);

  // --- 2) enabled, ale žádná služba zapnutá → service-off, 0 ask
  const cNoSvc = webaiControl({ settings: () => ({ webai: { enabled: true, services: {} } }), askFn, getWc });
  r = await cNoSvc.call('ask', { prompt: 'Ahoj' });
  ok('service-off: žádná služba', r.status === 'service-off' && asked === 0, JSON.stringify(r));

  // --- 3) služba zapnuta, adaptér neexistuje → unknown-service, 0 ask
  const cNoAd = webaiControl({ settings: () => ({ webai: { enabled: true, services: { 'neznámá': { enabled: true } } } }), askFn, getWc });
  r = await cNoAd.call('ask', { prompt: 'Ahoj', service: 'neznámá' });
  ok('unknown-service: bez adaptérů', r.status === 'unknown-service' && asked === 0, JSON.stringify(r));

  // --- 4) adaptér registrován, prázdný prompt → no-prompt, 0 ask
  const ad = providers.register({ id: 'test-webai', title: 'Test web', url: 'https://example.invalid/chat' });
  const cOn = webaiControl({ settings: () => ({ webai: { enabled: true, services: { 'test-webai': { enabled: true } } } }), log: (m) => logs.push(m), askFn, getWc, secrets: () => [SEC_LIST] });
  r = await cOn.call('ask', { prompt: '   ' });
  ok('no-prompt: prázdný dotaz', r.status === 'no-prompt' && asked === 0, JSON.stringify(r));

  // --- 5) tajemství PŘED odesláním: seznam i wzor → blocked-secret, 0 ask ven
  r = await cOn.call('ask', { prompt: 'Hodnoty: ' + SEC_LIST });
  ok('blocked-secret (seznam): 0 ask', r.status === 'blocked-secret' && asked === 0, JSON.stringify(r));
  r = await cOn.call('ask', { prompt: 'Klíč: ' + SEC_PATTERN });
  ok('blocked-secret (wzor): 0 ask', r.status === 'blocked-secret' && asked === 0, JSON.stringify(r));

  // --- 6) happy path: adaptér + prompt bez tajemství → odpověď projde, log zavolán
  asked = 0;
  let seen = null;
  const ask2 = async (a) => { asked++; seen = a; return { ok: true, status: 'ok', text: 'úplná odpověď ✅', ms: 42, mode: 'sse' }; };
  const cOk = webaiControl({ settings: () => ({ webai: { enabled: true, services: { 'test-webai': { enabled: true } } } }), log: (m) => logs.push(m), askFn: ask2, getWc, secrets: () => [SEC_LIST] });
  r = await cOk.call('ask', { prompt: 'Vysvětli krátkou dobou' });
  ok('happy: ok + text', r.ok === true && r.status === 'ok' && r.text === 'úplná odpověď ✅', JSON.stringify(r));
  ok('happy: adapter + prompt + wc předány askFn', seen && seen.adapter === ad && seen.prompt === 'Vysvětli krátkou dobou' && seen.wc && seen.wc.fake === true);
  ok('happy: log zapsán', logs.some((m) => m.includes('webai: test-webai → ok')), logs.join('|').slice(0, 200));
  ok('happy: 1 ask volání', asked === 1);

  // --- 7) fronta po jednom na službu: 2 dotazy téže služby nepřekryjí askFn
  let active = 0; let maxActive = 0; const order = [];
  const slow = async () => { active++; maxActive = Math.max(maxActive, active); order.push('start'); await new Promise((s) => setTimeout(s, 40)); active--; order.push('end'); return { ok: true, status: 'ok', text: 'x', ms: 40 }; };
  const cQ = webaiControl({ settings: () => ({ webai: { enabled: true, services: { 'test-webai': { enabled: true } } } }), askFn: slow, getWc });
  const [q1, q2] = await Promise.all([cQ.call('ask', { prompt: 'dotaz 1' }), cQ.call('ask', { prompt: 'dotaz 2' })]);
  ok('fronta: obě odpovědí', q1.status === 'ok' && q2.status === 'ok');
  ok('fronta: max 1 souběh na službu', maxActive === 1, 'maxActive=' + maxActive);
  ok('fronta: pořadí start/end/start/end', order.join(',') === 'start,end,start,end', order.join(','));

  // --- 8) různé služby běží paralelně
  providers.register({ id: 'test-webai-2', title: 'Test web 2', url: 'https://example.invalid/chat2' });
  const settings2 = { webai: { enabled: true, services: { 'test-webai': { enabled: true }, 'test-webai-2': { enabled: true } } } };
  active = 0; maxActive = 0;
  const cP = webaiControl({ settings: () => settings2, askFn: slow, getWc });
  await Promise.all([cP.call('ask', { prompt: 'p1', service: 'test-webai' }), cP.call('ask', { prompt: 'p2', service: 'test-webai-2' })]);
  ok('paralelní služby: max ≥ 2 souběh', maxActive >= 2, 'maxActive=' + maxActive);

  // --- 9) brzda smyček web_ai: stejný prompt 2× → blok; poznámka od N.; stop od M.; userTurn reset
  const s3 = new WebAiBudget({ same: 3 });
  s3.after('s0', 'k0');
  ok('brzda: mez opakování jde nastavit (same)', !s3.before('s0', 'k0').block);
  const b = new WebAiBudget({ note: 3, stop: 5 });
  const k = 'hash-abc';
  ok('brzda: 1. volání prošlo', !b.before('s1', k).block);
  b.after('s1', k); // n=1
  ok('brzda: stejný prompt 2× zablokován', /already sent/i.test(b.before('s1', k).block || ''), JSON.stringify(b.before('s1', k)));
  b.after('s1', 'h2'); // n=2, žádná poznámka
  ok('brzda: jiný prompt prošel', !b.before('s1', 'h2x').block);
  const note = b.after('s1', 'h3'); // n=3 → poznámka
  ok('brzda: poznámka od 3. volání', /3 web_ai calls/.test(note || ''), String(note).slice(0, 120));
  b.after('s1', 'h4'); b.after('s1', 'h5'); // n=5
  ok('brzda: stop od 5. volání', /Stop asking/.test(b.before('s1', 'h6').block || ''));
  b.userTurn('s1');
  ok('brzda: userTurn reset → prošlo znovu', !b.before('s1', k).block);

  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} OK` + (failed.length ? ' – SELHÁNÍ: ' + failed.map((f) => f.name).join(', ') : ''));
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('FAIL výjimka:', e); process.exit(1); });