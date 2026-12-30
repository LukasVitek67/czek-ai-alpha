'use strict';

const $ = s => document.querySelector(s);
const act = window.studio.act;
let english, phase, direction = 'toStudio', draftRequest = 0;
const tx = (en, cs) => english ? en : cs;
const show = (selector, on) => { $(selector).hidden = !on; };
const text = (selector, value) => { $(selector).textContent = value; };
const data = { toStudio: null, toChat: null };
function configure(en, build) {
  english = en;
  document.documentElement.lang = en ? 'en' : 'cs';
  const mb = build && Math.ceil(build.size / 1000000);
  text('#start', tx('Download and open', 'Stáhnout a otevřít') + ' · ' + mb + ' MB');
  text('#file', tx('Use archive', 'Vybrat archiv'));
  if (build) $('#file').title = build.file;
  text('#cancel', tx('Cancel', 'Zrušit'));
  text('#retry', tx('Try again', 'Zkusit znovu'));
  text('#transfer span', tx('Hand off', 'Předat kontext'));
  text('#handoff h1', tx('Hand off a task', 'Předat úkol'));
  text('#toStudio', tx('Chat → Studio', 'Chat → Studio'));
  text('#toChat', tx('Studio → Chat', 'Studio → Chat'));
  text('#hint', tx('Review up to 8 recent messages. Only text is appended to the draft. Nothing is sent.',
    'Zkontroluj až 8 posledních zpráv. Do konceptu přibude jen text. Nic se neodešle.'));
  text('#dismiss', tx('Back', 'Zpět'));
  text('#insert', tx('Append to draft', 'Vložit na konec zprávy'));
  const labels = {
    'pull-requests': tx('Pull requests', 'Pull requesty'),
    workflows: tx('Workflows', 'Pracovní postupy'),
    'scheduled-tasks': tx('Scheduled tasks', 'Plánované úlohy'),
    providers: tx('Agents and providers', 'Agenti a poskytovatelé'),
    access: tx('Devices and sharing', 'Zařízení a sdílení'),
  };
  for (const b of document.querySelectorAll('[data-route]')) {
    const name = labels[b.dataset.route];
    b.title = name; b.setAttribute('aria-label', name);
    b.onclick = () => act('route', b.dataset.route);
  }
  for (const [label, body] of [
    [tx('Agents', 'Agenti'), tx('Choose czek-ai models or your own signed-in tools.', 'Vyber modely czek-ai nebo vlastní přihlášené nástroje.')],
    ['Git', tx('Review changes and run tasks in separate worktrees.', 'Kontroluj změny a pracuj na větvích v oddělených složkách.')],
    [tx('Privacy', 'Soukromí'), tx('Local server. Remote access stays off until you enable it.', 'Server běží na počítači. Vzdálený přístup zapínáš sám.')],
  ]) {
    const row = document.createElement('div'), tag = document.createElement('b'), desc = document.createElement('span');
    tag.textContent = label; desc.textContent = body; row.append(tag, desc); $('#features').append(row);
  }
}
function render(state) {
  if (english === undefined) configure(state.en, state.build);
  phase = state.phase;
  const { build, percent, error, project } = state;
  const ready = phase === 'ready', offer = phase === 'offer', failed = phase === 'error';
  text('#project', project || '');
  $('#project').title = state.dir || '';
  show('nav', ready);
  show('main', !ready || !!state.transfer);
  show('#setup', !ready);
  show('#handoff', ready && state.transfer);
  if (ready) return;
  const errors = {
    integrity: tx('The file does not match the official release. It was not opened.', 'Soubor neodpovídá oficiálnímu vydání. Nespustil se.'),
    download: tx('Check your connection or select the official archive.', 'Zkontroluj připojení nebo vyber oficiální archiv.'),
    offline: tx('Downloads are off. Select a local release archive.', 'Stahování je vypnuté. Vyber archiv z počítače.'),
    extract: tx('Could not unpack the archive. Check disk space and tar.', 'Archiv nejde rozbalit. Zkontroluj volné místo a dostupnost programu tar.'),
    platform: tx('No compatible build is available for this system.', 'Pro tento systém chybí kompatibilní sestavení.'),
    settings: tx('Studio settings could not be read. The original file was kept.', 'Nastavení Studia nejde načíst. Původní soubor zůstal zachovaný.'),
    auth: tx('Could not authorize the local session.', 'Přihlášení k místnímu serveru se nezdařilo.'),
    identity: tx('Local server identity check failed.', 'Identita místního serveru nesouhlasí.'),
    opencode: tx('OpenCode is unavailable. Reopen the project in chat.', 'OpenCode není připravený. Otevři projekt znovu v chatu.'),
    project: tx('Open a trusted folder in chat first.', 'Nejdřív v chatu otevři důvěryhodnou složku.'),
    version: tx('The server version is incompatible.', 'Verze serveru není kompatibilní.'),
    timeout: tx('The server took too long to start.', 'Spuštění serveru trvalo příliš dlouho.'),
    server: tx('The local server stopped. Your saved threads are still on this computer.', 'Místní server se zastavil. Uložená vlákna zůstala v počítači.'),
    view: tx('The view could not load. Retry to reconnect.', 'Rozhraní se nepodařilo načíst. Zkus se připojit znovu.'),
  };
  const labels = {
    offer: tx('Open this project in Studio', 'Otevřít projekt ve Studiu'),
    download: tx('Preparing Studio', 'Příprava Studia'),
    extract: tx('Unpacking the verified archive', 'Rozbaluji ověřený archiv'),
    boot: tx('Starting the local server', 'Spouštím místní server'),
    opening: tx('Opening the project', 'Otevírám projekt'),
    error: tx('Studio could not open', 'Studio se nepodařilo otevřít'),
  };
  text('#setup h1', labels[phase] || labels.boot);
  text('#message', failed ? errors[error] || errors.server : offer
    ? tx('Studio uses the official T3 Code web client. Your czek-ai chats and drafts stay open in the first window.',
      'Studio používá oficiální webové rozhraní T3 Code. Chaty a koncepty czek-ai zůstanou otevřené v prvním okně.')
    : phase === 'download' ? build.file + ' · ' + percent + '%'
    : state.dir || '');
  const needsBuild = (offer || failed && !state.installed) && !!build && error !== 'project';
  show('#features', offer);
  show('#start', needsBuild); show('#file', needsBuild);
  show('#retry', failed && !needsBuild && !!build);
  show('#cancel', !offer && !failed);
  show('progress', !offer && !failed);
  if (phase === 'download') $('progress').value = percent;
  else $('progress').removeAttribute('value');
  text('#footnote', needsBuild ? 'GitHub · pingdotgg/t3code · v' + build.version + ' · SHA-256 · ' +
    tx('Unofficial integration by czek-ai, not affiliated with or endorsed by T3 Tools, Inc. The download stays in this profile.',
      'Neoficiální integrace czek-ai; není spojená se společností T3 Tools, Inc. ani jí podporovaná. Stažený balík zůstane v tomto profilu.') : '');
}

async function edit(which) {
  const request = ++draftRequest;
  direction = which;
  for (const id of Object.keys(data)) $('#' + id).setAttribute('aria-pressed', String(id === which));
  text('#feedback', tx('Loading…', 'Načítám…'));
  const area = $('#excerpt');
  area.disabled = true; area.value = ''; $('#insert').disabled = true;
  const result = data[which] || await act('context', which).catch(() => null);
  if (request !== draftRequest) return;
  if (!result) { text('#feedback', tx('Open a local thread and a chat first.', 'Nejdřív otevři místní vlákno a chat.')); return; }
  data[which] = result;
  area.value = result.text;
  text('#feedback', result.text ? '' : tx('No recent text. Write your own handoff.', 'Žádný text z historie. Napiš vlastní zadání.'));
  area.disabled = false;
  $('#insert').disabled = !area.value.trim();
  area.focus();
}
$('#excerpt').oninput = e => { data[direction].text = e.target.value; $('#insert').disabled = !e.target.value.trim(); };
$('#transfer').onclick = async () => {
  if (!$('#handoff').hidden) return;
  data.toStudio = null; data.toChat = null;
  await act('transfer'); edit('toStudio');
};
$('#insert').onclick = async () => {
  const btn = $('#insert');
  btn.disabled = true;
  const success = await act('insert', { direction, text: $('#excerpt').value }).catch(() => false);
  if (!success) {
    text('#feedback', tx('The destination changed or the composer is unavailable. Reopen the thread and try again.',
      'Cíl se změnil nebo pole zprávy není dostupné. Otevři vlákno a zkus to znovu.'));
    btn.disabled = false;
  }
};
for (const id of Object.keys(data)) $('#' + id).onclick = () => edit(id);
for (const id of ['start', 'file', 'cancel', 'retry', 'back', 'dismiss']) $('#' + id).onclick = () => act(id);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#handoff').hidden && phase === 'ready') act('dismiss');
});
window.studio.listen(render);
act('init');
