const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bulle', {
  entree: (type) => ipcRenderer.send('bande:entree', type), // 'fichier' ou 'souris' (ignoré : main.js détecte le survol)
  sortie: () => ipcRenderer.send('bande:sortie'),
  surEtat: (cb) => ipcRenderer.on('etat', (_e, etat) => cb(etat)),
  // Cadre : icône, nom de l'application du bord et couleurs du thème
  surCadre: (cb) => ipcRenderer.on('cadre', (_e, info) => cb(info)),
});
