const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('okno', { zavrit: () => ipcRenderer.send('okno', 'zavrit'), minimalizovat: () => ipcRenderer.send('okno', 'minimalizovat') });
