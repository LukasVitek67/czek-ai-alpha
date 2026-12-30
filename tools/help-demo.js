// Ukázkový projekt pro obrázky v nápovědě: web kavárny, jeden hotový chat s úpravou, dva starší chaty. Všechno vymyšlené.
'use strict';
const path = require('path');
module.exports = function demo(cwd, tx) {
  const time = Date.now(), model = { providerID: 'opencode-omniroute', modelID: 'zdarma-max' };
  const page = (menu, contact) => `<!doctype html>\n<html lang="${tx('en', 'cs')}">\n<head>\n  <meta charset="utf-8">\n  <title>${tx('Bridge Cafe', 'Kavárna U Mostu')}</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>${tx('Bridge Cafe', 'Kavárna U Mostu')}</h1>\n  <section id="menu">\n    <h2>${tx('Menu', 'Nabídka')}</h2>\n${menu}  </section>\n${contact}</body>\n</html>\n`;
  const m1 = `    <p>Espresso 55 ${tx('CZK', 'Kč')}</p>\n`, m2 = `    <p>Espresso 59 ${tx('CZK', 'Kč')}</p>\n    <p>Cappuccino 75 ${tx('CZK', 'Kč')}</p>\n`, contact = `  <section id="${tx('contact', 'kontakt')}">\n    <h2>${tx('Contact', 'Kontakt')}</h2>\n    <p>${tx('Open daily 8 to 20', 'Otevřeno denně 8 až 20')}</p>\n  </section>\n`;
  const css = 'body {\n  margin: 0 auto;\n  max-width: 720px;\n  padding: 32px;\n  background: #f6f1e7;\n  color: #2b211a;\n  font: 18px/1.5 Georgia, serif;\n}\nh1 { color: #8a3b1f; }\n';
  const files = { 'index.html': page(m1, ''), 'style.css': css, 'src/form.js': `export function send(form) {\n  return fetch('/${tx('contact', 'kontakt')}', { method: 'POST', body: new FormData(form) });\n}\n`, 'package.json': JSON.stringify({ name: 'kavarna', private: true, scripts: { dev: 'node server.js', test: 'node --test', build: 'node build.js' } }, null, 2) + '\n', 'README.md': `# ${tx('Bridge Cafe', 'Kavárna U Mostu')}\n` };
  const edits = { 'index.html': page(m2, contact), 'style.css': css + '\n#' + tx('contact', 'kontakt') + ' {\n  padding: 24px 0;\n}\n' };
  const patch = ['@@ -8,5 +8,10 @@', '   <h1>' + tx('Bridge Cafe', 'Kavárna U Mostu') + '</h1>', '-    <p>Espresso 55 Kč</p>', '+    <p>Espresso 59 Kč</p>', '+    <p>Cappuccino 75 Kč</p>', ''].join('\n');
  const session = (id, title, ago, list) => {
    const k = id.slice(4), at = time - ago; const messages = list.map(([role, parts, extra], i) => { const n = i + 1, mid = 'msg_' + k + n, created = at - 50000 + n * 9000;
      return { info: { id: mid, role, sessionID: id, ...(role === 'user' ? { agent: 'build', model } : { mode: 'build', agent: 'build', ...model, path: { cwd, root: cwd }, cost: 0, tokens: { input: 18400, output: 620, reasoning: 0, cache: { read: 9000, write: 0 } }, finish: 'stop', parentID: 'msg_' + k + (n - 1) }), time: role === 'user' ? { created } : { created, completed: created + 8000 }, ...extra },
        parts: parts.map((p, j) => ({ id: 'prt_' + k + n + j, sessionID: id, messageID: mid, ...(typeof p === 'string' ? { type: 'text', text: p } : p) })) }; });
    return { info: { id, slug: k, projectID: 'global', directory: cwd, title, version: '1.19.5', time: { created: at - 51000, updated: at } }, messages };
  };
  const tool = (name, input, output, title) => ({ type: 'tool', callID: 'call-' + name + Math.random().toString(36).slice(2, 7), tool: name, state: { status: 'completed', input, output, title, metadata: { exit: 0 }, time: { start: time - 45000, end: time - 44000 } } });
  const sessions = [
    session('ses_000000000000000000000000a1', tx('Contact section and prices', 'Sekce Kontakt a ceny'), 60000, [
      ['user', [tx('Add a Contact section to the site and raise the espresso price to 59 CZK.', 'Přidej na web sekci Kontakt a zdraž espresso na 59 Kč.')], { summary: { diffs: [{ file: 'index.html', status: 'modified', patch, additions: 6, deletions: 1 }] } }],
      ['assistant', [tool('read', { filePath: path.join(cwd, 'index.html') }, 'ok', 'index.html'), tool('edit', { filePath: path.join(cwd, 'index.html'), oldString: 'a', newString: 'b' }, 'ok', 'index.html'), tool('write', { filePath: path.join(cwd, 'style.css'), content: 'x' }, 'ok', 'style.css'),
        tx('Done. The site has a **Contact** section with opening hours, espresso costs 59 CZK and I added cappuccino to the menu.', 'Hotovo. Web má sekci **Kontakt** s otevírací dobou, espresso stojí 59 Kč a do nabídky jsem přidal cappuccino.')]],
    ]),
    session('ses_000000000000000000000000b1', tx('Photos for the gallery', 'Fotky do galerie'), 26 * 3600000, [['user', [tx('Add a photo gallery', 'Přidej galerii fotek')]], ['assistant', [tx('The gallery is ready.', 'Galerie je hotová.')]]]),
    session('ses_000000000000000000000000c1', tx('Booking form', 'Formulář na rezervace'), 3 * 86400000, [['user', [tx('Make a booking form', 'Udělej rezervační formulář')]], ['assistant', [tx('The form sends bookings by e-mail.', 'Formulář posílá rezervace e-mailem.')]]]),
  ];
  return { files, edits, sessions, reply: tx('Done.', 'Hotovo.') };
};
