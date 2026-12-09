const { contextBridge, ipcRenderer, webUtils } = require('electron');

// La roue de dépôt temporaire (coin bas gauche) : des liens vers des fichiers mis de côté.
contextBridge.exposeInMainWorld('roue', {
  liste: () => ipcRenderer.invoke('roue:liste'),                       // [{ chemin, nom, icone, dossier }]
  deposer: (elements) => ipcRenderer.invoke('roue:deposer', elements),   // [{ chemin, x, y }]
  retirer: (chemin) => ipcRenderer.invoke('roue:retirer', chemin),
  ouvrir: (chemin) => ipcRenderer.send('roue:ouvrir', chemin),
  montrer: (chemin) => ipcRenderer.send('roue:montrer', chemin),       // dans l'Explorateur
  sortir: (chemin) => ipcRenderer.send('roue:sortir', chemin),         // commence le glisser vers une autre application
  deployer: (ouverte) => ipcRenderer.send('roue:deployer', ouverte),   // clic sur la pastille
  // chemin réel d'un fichier glissé depuis l'Explorateur
  cheminDe: (fichier) => webUtils.getPathForFile(fichier),
  surCouleurs: (cb) => ipcRenderer.on('roue:couleurs', (_e, c) => cb(c)),
  surMaj: (cb) => ipcRenderer.on('roue:maj', () => cb()),
  surEtat: (cb) => ipcRenderer.on('roue:etat', (_e, ouverte) => cb(ouverte)),          // ouverte / repliée (décidé par main)
  surApproche: (cb) => ipcRenderer.on('roue:approche', (_e, a) => cb(a)),              // un glisser approche du coin (0 à 1)
});
