// Vérifie les appels Windows sans rien modifier : position du curseur, zone de travail
// de l'écran sous le curseur, et fenêtres trouvées pour l'application de chaque bord.
// Usage : npm run diagnostic

const fs = require('fs');
const path = require('path');
const win32 = require('../win32');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8'));

const curseur = win32.positionCurseur();
console.log('Curseur :', curseur);
console.log('Zone de travail sous le curseur :', win32.zoneTravailSous(curseur));
console.log('Bouton gauche enfoncé :', win32.boutonGaucheEnfonce());

for (const [bord, application] of Object.entries(config.bords || {})) {
  const trouvee = fs.existsSync(application);
  const fenetres = trouvee ? win32.trouverFenetres(application).length : 0;
  console.log(`Bord ${bord} : ${application} ${trouvee ? '(trouvée)' : '(INTROUVABLE)'}, ${fenetres} fenêtre(s) ouverte(s)`);
}
