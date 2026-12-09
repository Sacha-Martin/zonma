// Régénère interface/themes.js depuis les jetons du design (design/figma/la-bulle.tokens.json).
// Usage : node outils/themes.js
const fs = require('fs');
const path = require('path');

const jetons = require(path.join(__dirname, '..', 'design', 'figma', 'la-bulle.tokens.json'));
const themes = {};
for (const [nom, jeu] of Object.entries(jetons)) {
  const m = nom.match(/^(\w+)-(clair|sombre)$/);
  if (!m || !jeu.couleur) continue;
  (themes[m[1]] ||= {})[m[2]] = Object.fromEntries(Object.entries(jeu.couleur).map(([k, v]) => [k, v.value]));
}
const sortie = path.join(__dirname, '..', 'interface', 'themes.js');
fs.writeFileSync(sortie,
  '// Thèmes de couleur de ZonMa, copiés de design/figma/la-bulle.tokens.json (conversation design).\n' +
  '// Pour les régénérer après un changement du design : voir outils/themes.js.\n' +
  `window.THEMES = ${JSON.stringify(themes, null, 1)};\n`);
console.log(`Thèmes écrits : ${Object.keys(themes).join(', ')} → ${sortie}`);
