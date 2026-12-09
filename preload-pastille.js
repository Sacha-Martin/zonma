const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pastille', {
  revenir: () => ipcRenderer.send('zonma:revenir'),
  taille: (largeur) => ipcRenderer.send('zonma:pastille-taille', largeur),
  surInfo: (cb) => ipcRenderer.on('zonma:info', (_e, info) => cb(info)),
});
