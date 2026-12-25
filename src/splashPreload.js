'use strict';
// Úvodní okno (načítání): stav startu z hlavního procesu a tlačítko „Začít hned“.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('splash', {
  early: () => ipcRenderer.send('splash:early'), // „Začít hned“
  onState: (cb) => ipcRenderer.on('splash:state', (_e, s) => cb(s)),
});
