'use strict';
for (const s of [process.stdout, process.stderr]) s?.on?.('error', (e) => { if (e?.code !== 'EPIPE') throw e; });
// The fixture uses the same preload and DOM slots as OpenCode.
if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(require('electron'), [__filename], { windowsHide: true, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
  return;
}
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'czek-chat-ui-')));
const presets = [{agent:'build',name:'General'}, {agent:'web-design',name:'Web Studio',skills:2}];
const page = `<!doctype html><meta charset="utf-8">
  <style>body{margin:0}main{display:flex;flex-direction:column;height:100vh}
  [data-component=session-prompt-dock]{padding:12px}form{border:1px solid grey;height:70px}</style>
  <main><div class="pb-30 items-center justify-center text-center"><svg></svg></div>
  <div data-component="session-prompt-dock"><div class="max-w-200"><form>
  <div data-component="prompt-input" contenteditable="true">Write a message</div></form></div></div></main>`;
const server = http.createServer((req, res) => res.writeHead(200, {'content-type':'text/html; charset=utf-8'}).end(page));
ipcMain.on('oc:prefs', e => { e.returnValue = {lang:'en',presets}; });
for (const name of ['presets:extras:get','presets:extras:set','oc:active','oc:blank','fc:url','fr:status','br:state','app:update','app:brainstorm']) {
  ipcMain.handle(name, () => ({}));
}
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  await app.whenReady();
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const win = new BrowserWindow({ show:false, width:1080, height:760,
    webPreferences:{preload:path.join(__dirname,'..','src','ocPreload.js'),partition:'czek-activity-fixture',sandbox:true,backgroundThrottling:false} });
  const js = code => win.webContents.executeJavaScript(code);
  const settle = async code => {
    for(let i=0;i<60;i++){ const ok=await js(code); if(ok)return ok; await wait(50); }
    throw new Error('render did not settle: '+code);
  };
  await win.loadURL('http://127.0.0.1:'+server.address().port+'/fixture/session');
  assert.ok(await settle(`document.querySelector('[data-czek-welcome-panel]')?.nextElementSibling.matches('[data-component=session-prompt-dock]')`));
  assert.equal(await js(`!!document.querySelector('[data-component=session-prompt-dock] [data-czek-presets], form [data-czek-presets]')`),false);
  assert.ok(await js(`document.querySelector('[data-czek-presets]').getBoundingClientRect().bottom <= document.querySelector('form').getBoundingClientRect().top`));

  await js(`(() => {
    history.pushState({},'','/fixture/session/ses_1');
    const timeline = document.createElement('section');
    timeline.setAttribute('data-slot','session-turn-assistant-content');
    document.querySelector('main').insertBefore(timeline,document.querySelector('[data-component=session-prompt-dock]'));
    const tool = (id,title,more='') => '<div data-component="tool-part-wrapper" data-timeline-part-id="'+id+'">'+
      '<div data-component="tool-trigger"><span data-slot="basic-tool-tool-title">'+title+'</span>'+more+'</div></div>';
    // naše upřesnění agentovi (chyba začínající „czek-ai:“) je běžný krok, ne červené selhání
    timeline.innerHTML = tool('redirect','write','<i data-component="tool-error-card-icon"></i><span data-slot="basic-tool-tool-subtitle">Czek-ai</span>') + tool('read','Read') + tool('css1','Write','<b>styles.css</b>') + tool('css2','Edit','<span data-run="true">site.html</span>') +
      '<div data-component="text-part">Visible assistant note</div>' + tool('test','Shell','<span>node --check app.js</span>') +
      tool('error','Shell','<i data-component="tool-error-card-icon"></i>') + tool('perm','Shell','<button data-slot="permission-footer-actions">Allow</button>') +
      tool('question','Questions','<button data-slot="question-footer-actions">Answer</button>');
    // OpenCode 1.19 virtualizes each part in its own row for the same turn.
    timeline.removeAttribute('data-slot');
    timeline.setAttribute('data-timeline-virtual-content','');
    for (const part of [...timeline.children]) {
      const row=document.createElement('div'), content=document.createElement('div');
      row.dataset.timelineRow='AssistantPart';
      row.dataset.messageId='turn-1';
      content.setAttribute('data-slot','session-turn-assistant-content');
      const outer=document.createElement('div'), measured=document.createElement('div');
      part.before(outer); outer.append(measured); measured.append(row); row.append(content); content.append(part);
    }
  })()`);
  await settle(`document.querySelectorAll('[data-czek-activity]').length === 2`);
  assert.ok(await settle(`!document.querySelector('[data-czek-welcome-panel]')`), 'úvod nového chatu po odeslání zmizí');
  const ui = `[...document.querySelectorAll('[data-czek-activity]')].find(e=>/Working|UI edit/.test(e.textContent))`;
  const visibility = id => js(`getComputedStyle(document.querySelector('[data-timeline-part-id="${id}"]')).display !== 'none'`);
  assert.match(await js(ui+'.textContent'),/Working.*4 actions/, 'běžící skupina: co se děje a kolik toho je');
  assert.equal(await js(ui+'.hasAttribute("data-live")'),true);
  assert.equal(await visibility('redirect'),false); assert.equal(await visibility('error'),true);
  assert.equal(await visibility('read'),false);
  assert.equal(await visibility('css1'),false);
  assert.equal(await visibility('css2'),false);
  assert.equal(await visibility('error'),true);
  assert.equal(await visibility('perm'),true);
  assert.equal(await visibility('question'),true);
  assert.match(await js('document.body.innerText'),/Visible assistant note/);
  await js('void '+ui+'.click()');
  assert.equal(await visibility('read'),true);
  assert.equal(await visibility('css1'),true);
  assert.equal(await visibility('css2'),true);
  assert.equal(await js(ui+'.getAttribute("aria-expanded")'),'true');
  await js(`document.querySelector('[data-timeline-part-id=css2] [data-run]').setAttribute('data-run','false')`);
  await settle(ui+'.textContent === "2 UI edits, read 1 file, used 1 tool"'); // hotovo: co se stalo, ne že se to pořád děje
  assert.equal(await visibility('css1'),true);
  await js('void '+ui+'.click()');
  assert.equal(await visibility('css2'),false);
  // české názvy karet (src/ocCzech.js) se řadí stejně jako anglické
  const { FIX } = require('../src/ocCzech');
  for (const [title, re] of [[FIX['ui.messagePart.title.edit'], /1 file edit/], [FIX['ui.messagePart.title.write'], /1 file edit/], ['Čtení', /read 1 file/i], [FIX['ui.tool.shell'], /ran 1 command/i], [FIX['ui.tool.webfetch'], /1 browser step/], [FIX['ui.tool.websearch'], /1 browser step/]]) {
    await js(`document.querySelector('[data-timeline-part-id="test"] [data-slot="basic-tool-tool-title"]').textContent=${JSON.stringify(title)};document.querySelector('[data-timeline-part-id="test"] [data-component="tool-trigger"] > span:last-child').textContent='app.js';document.querySelector('[data-timeline-virtual-content]').append(document.createElement('i'))`);
    await settle(`[...document.querySelectorAll('[data-czek-activity]')].some(e=>${re}.test(e.textContent))`);
  }
  win.destroy();
  server.close();
  console.log('chat activity UI OK (welcome placement, disclosure, live status, errors, questions, permissions)');
  app.exit(0);
})().catch(err=>{console.error(err); server.close(); app.exit(1);});
