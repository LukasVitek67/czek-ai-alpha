const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

// poloha a vlastnosti okna z minula
const okno = require('./okno.json');

app.whenReady().then(() => {
  const win = new BrowserWindow({ ...okno, frame: false, show: false, title: 'Poznámky', webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.loadFile('index.html');
  win.once('ready-to-show', () => win.showInactive());
  ipcMain.on('okno', (_e, co) => { if (co === 'zavrit') win.close(); else win.minimize(); });
});
app.on('window-all-closed', () => app.quit());
