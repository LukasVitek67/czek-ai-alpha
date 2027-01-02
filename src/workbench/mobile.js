'use strict';

function mobileHtml(en) {
  return '<!doctype html><html lang="' + (en ? 'en' : 'cs') + '"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
    '<title>czek-ai</title><link rel="stylesheet" href="/app.css"><script defer src="/app.js"></script></head>' +
    '<body><header><b>czek-ai</b><span role="status" id="status"></span></header><main><h1></h1><section></section>' +
    '<form hidden><label for="message">' + (en ? 'Suggest a draft for desktop review' : 'Navrhnout zprávu ke kontrole na počítači') +
    '</label><textarea rows="3" maxlength="4000" required id="message"></textarea><button>' +
    (en ? 'Send suggestion' : 'Odeslat návrh') + '</button><output></output></form></main></body></html>';
}
const mobileCss = [
  '*{box-sizing:border-box}body{margin:0;color:#e8e8ec;background:#1f2022;font:15px/1.6 system-ui,sans-serif}',
  'header{display:flex;align-items:center;justify-content:space-between;background:#232426;border-bottom:1px solid #ffffff1a;position:sticky;top:0;padding:14px 5%}',
  'header b{font-size:17px}header b::before{content:"";display:inline-block;width:8px;height:8px;background:#f2b632;transform:rotate(45deg);margin:0 10px 2px 0}',
  'main{width:min(720px,92%);margin:20px auto 50px}h1{font-size:19px;line-height:1.35;overflow-wrap:anywhere}',
  'article{white-space:pre-wrap;overflow-wrap:anywhere;margin:14px 0;padding:12px 14px}article b{display:block;color:#a6a8ad;font-size:12px;margin-bottom:6px}',
  '.user,form{background:#292a2d;border-radius:10px}form{padding:16px}label,output,header span{font-size:13px;color:#c5c6cb}',
  'textarea{width:100%;margin:8px 0;border-radius:7px;resize:vertical;padding:10px;background:#1f2022;color:inherit;border:1px solid #ffffff25;font:16px/1.5 system-ui}',
  'button{background:#f2b632;color:#222;border:0;border-radius:6px;font:600 14px system-ui;padding:11px 16px;cursor:pointer}output{display:block;margin-top:8px}',
  'button:disabled{opacity:.55}:focus-visible{outline:2px solid #f2b632;outline-offset:3px}',
].join('\n');

function client(en) {
  const tx = (english, czech) => en ? english : czech;
  const node = s => document.querySelector(s);
  const title = node('h1'), status = node('#status'), messages = node('section'), form = node('form');
  let token = location.hash.slice(1), active = true, last = '', timer;
  history.replaceState(null, '', '/');
  async function api(endpoint, body = '') {
    const r = await fetch('/' + endpoint, { method: 'POST', credentials: 'omit', headers: { authorization: 'Bearer ' + token }, body });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }
  function end() {
    clearTimeout(timer);
    active = false; token = ''; form.hidden = true; messages.replaceChildren(); title.textContent = '';
    status.textContent = tx('Link closed or expired.', 'Přístup skončil nebo vypršel.');
  }
  async function update() {
    try {
      const result = await api('view');
      if (!active) return;
      const states = en ? { running: 'Running', done: 'Complete', idle: 'Idle', error: 'Error' } :
        { running: 'Pracuje', done: 'Hotovo', idle: 'Nečinný', error: 'Chyba' };
      title.textContent = result.title;
      status.textContent = (states[result.state] || '') + ' · ' + new Date(result.expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const key = JSON.stringify(result.messages);
      if (last !== key) {
        const follow = !last || document.body.scrollHeight - scrollY - innerHeight < 120;
        last = key;
        messages.replaceChildren(...result.messages.map(m => {
          const article = document.createElement('article'), role = document.createElement('b');
          article.className = m.role === 'user' ? 'user' : 'assistant';
          role.textContent = m.role === 'user' ? tx('You', 'Ty') : 'Agent';
          article.append(role, m.text);
          return article;
        }));
        form.hidden = false;
        if (follow && !form.contains(document.activeElement)) window.scrollTo(0, document.body.scrollHeight);
      }
    } catch (e) {
      if (['403', '410', '404'].includes(e.message)) { end(); return; }
      status.textContent = tx('Reconnecting…', 'Obnovuji spojení…');
    }
    if (active) timer = setTimeout(update, document.hidden ? 15000 : 4000);
  }
  const draft = node('textarea');
  draft.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && active && token) { clearTimeout(timer); update(); } });
  form.onsubmit = async e => {
    e.preventDefault();
    const text = node('textarea'), output = node('output');
    if (!text.value.trim()) return;
    node('button').disabled = true;
    try {
      await api('suggest', text.value);
      text.value = ''; output.textContent = tx('Waiting for review on desktop.', 'Čeká na kontrolu na počítači.');
    } catch { output.textContent = tx('Could not send. Check the connection.', 'Návrh nešel odeslat. Zkontroluj spojení.'); }
    finally { node('button').disabled = false; }
  };
  if (!token) { end(); return; }
  status.textContent = tx('Connecting…', 'Připojuji…');
  api('pair').then(({ client }) => { token = client; update(); }).catch(end);
  window.addEventListener('pagehide', end);
}
const mobileCode = en => '(' + client + ')(' + !!en + ');';
module.exports = { mobileHtml, mobileCss, mobileCode };
