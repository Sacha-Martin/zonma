// Fabrique l'icône de ZonMa à partir de design/figma/Icone.svg :
//  - interface/icone.svg (copie, pour la page) ;
//  - interface/icone.png (256 px) et interface/icone.ico (16 à 256 px) pour la fenêtre et la barre des tâches.
// Windows n'accepte pas le SVG comme icône : on le dessine avec Electron, puis on assemble l'ICO.
// Usage : npx electron outils/icone.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const racine = path.join(__dirname, '..');
const source = path.join(racine, 'design', 'figma', 'Icone.svg');
const TAILLES = [16, 24, 32, 48, 64, 128, 256];

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(source, 'utf8');
  fs.writeFileSync(path.join(racine, 'interface', 'icone.svg'), svg);
  const fenetre = new BrowserWindow({ width: 256, height: 256, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const pngs = [];
  for (const t of TAILLES) {
    const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${t}" height="${t}" style="display:block"></body></html>`;
    await fenetre.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`);
    await new Promise((r) => setTimeout(r, 150));
    const image = await fenetre.webContents.capturePage({ x: 0, y: 0, width: t, height: t });
    pngs.push(image.resize({ width: t, height: t, quality: 'best' }).toPNG());
  }
  fs.writeFileSync(path.join(racine, 'interface', 'icone.png'), pngs[pngs.length - 1]);

  // ICO : un en-tête, une entrée par taille, puis les images PNG telles quelles.
  const entete = Buffer.alloc(6 + 16 * pngs.length);
  entete.writeUInt16LE(0, 0); entete.writeUInt16LE(1, 2); entete.writeUInt16LE(pngs.length, 4);
  let decalage = entete.length;
  pngs.forEach((png, i) => {
    const t = TAILLES[i], o = 6 + 16 * i;
    entete.writeUInt8(t >= 256 ? 0 : t, o); entete.writeUInt8(t >= 256 ? 0 : t, o + 1);
    entete.writeUInt16LE(1, o + 4); entete.writeUInt16LE(32, o + 6);
    entete.writeUInt32LE(png.length, o + 8); entete.writeUInt32LE(decalage, o + 12);
    decalage += png.length;
  });
  fs.writeFileSync(path.join(racine, 'interface', 'icone.ico'), Buffer.concat([entete, ...pngs]));
  console.log(`Icône écrite : interface/icone.ico (${TAILLES.join(', ')} px), icone.png, icone.svg`);
  app.quit();
});
