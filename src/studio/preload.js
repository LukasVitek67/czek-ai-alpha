'use strict';
// This preload belongs to the local toolbar only. The T3 web client has no Electron bridge.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  act: (name, value) => ipcRenderer.invoke('studio:action', name, value),
  listen: fn => ipcRenderer.on('studio:state', (_event, state) => fn(state)),
});
