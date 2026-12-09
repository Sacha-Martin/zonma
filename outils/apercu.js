// Petit serveur local pour regarder l'interface dans un navigateur, sans Electron.
// Usage : node outils/apercu.js   puis ouvrir http://localhost:4874/
const http = require('http');
const fs = require('fs');
const path = require('path');

const racine = path.join(__dirname, '..', 'interface');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const port = Number(process.env.PORT) || 4874;

http.createServer((req, res) => {
  const chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const fichier = path.join(racine, chemin === '/' ? 'index.html' : chemin);
  if (!fichier.startsWith(racine)) { res.writeHead(403).end(); return; }
  fs.readFile(fichier, (err, data) => {
    if (err) { res.writeHead(404).end('Introuvable'); return; }
    res.writeHead(200, { 'Content-Type': `${types[path.extname(fichier)] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log(`Aperçu de l'interface : http://localhost:${port}/`));
