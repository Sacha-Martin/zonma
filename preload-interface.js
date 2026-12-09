const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zonma', {
  // Réglages et bords actifs
  config: () => ipcRenderer.invoke('zonma:config'), // réglages + état des bords
  regler: (changements) => ipcRenderer.invoke('zonma:reglages', changements), // renvoie la config à jour
  basculer: (actif) => ipcRenderer.invoke('zonma:basculer', actif), // renvoie le nouvel état
  surEtat: (cb) => ipcRenderer.on('zonma:etat', (_e, actif) => cb(actif)),
  // Préparation de séance : applications proposées, choix d'un .exe, lancement avec les bords choisis
  applis: () => ipcRenderer.invoke('zonma:applis'),
  parcourir: () => ipcRenderer.invoke('zonma:parcourir'),
  seance: (bords) => ipcRenderer.invoke('zonma:seance', bords),
  // Application au premier plan : { id, nom, c: [r, g, b] }
  application: () => ipcRenderer.invoke('zonma:application'),
  surApplication: (cb) => ipcRenderer.on('zonma:application', (_e, appli) => cb(appli)),
  // Fin de séance : fait clignoter ZonMa dans la barre des tâches
  fin: () => ipcRenderer.send('zonma:fin'),
  // Séance en cours : la petite fenêtre « revenir sur ZonMa » affiche ces informations
  infoSeance: (info) => ipcRenderer.send('zonma:seance-info', info),
  raccourci: () => ipcRenderer.invoke('zonma:raccourci'),
  // Musique : application choisie (titre en cours, touches média, ouverture)
  applisMusique: () => ipcRenderer.invoke('zonma:applis-musique'),
  musiqueInfo: (chemin) => ipcRenderer.invoke('zonma:musique-info', chemin),
  musiqueTouche: (action) => ipcRenderer.invoke('zonma:musique-touche', action),
  musiqueOuvrir: (chemin) => ipcRenderer.invoke('zonma:musique-ouvrir', chemin),
});
