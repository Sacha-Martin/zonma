// ZonMa — bords d'écran actifs.
// Chaque bord configuré de l'écran principal a son application. Si la souris (avec ou sans
// fichier glissé) reste `delaiMs` ms sur un bord, l'application de ce bord est lancée ou ramenée
// devant (en plein écran). Il n'y a pas de « retour » : on passe d'une application à l'autre par
// les bords, et Ctrl + Alt + Z ramène ZonMa.

const { app, BrowserWindow, ipcMain, screen, dialog, Menu, globalShortcut, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const win32 = require('./win32');

// config.json donne les valeurs par défaut ; les réglages faits dans la fenêtre sont enregistrés
// dans le dossier de données d'Electron (reglages.json) et passent par-dessus.
const config = {
  pleinEcran: true, // les fenêtres des bords arrivent agrandies
  theme: 'bleu', // couleur par défaut
  mode: 'auto', // auto (comme Windows), clair ou sombre
  dureeMin: 25, // durée d'une séance (ou d'un cycle en Pomodoro)
  cadre: true, // pendant la session, les bords sont réservés : un cadre ZonMa autour des applications
  epaisseurCadre: 16, // épaisseur du cadre, en pixels logiques
  pomodoro: false, // séance découpée en cycles travail / pause
  pomoCycles: 4,
  pomoPause: 5, // minutes de pause entre deux cycles
  recents: [], // applications déjà choisies pour un bord
  ...JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')),
};
const BORDS = ['gauche', 'droite', 'haut'];
const REGLABLES = ['bords', 'delaiMs', 'survolSansFichier', 'largeurBande', 'attenteLancementMs', 'pleinEcran', 'theme', 'mode', 'dureeMin', 'recents',
  'pomodoro', 'pomoCycles', 'pomoPause', 'cadre', 'epaisseurCadre'];
const fichierReglages = () => path.join(app.getPath('userData'), 'reglages.json');

function garderReglables(o) {
  const r = {};
  for (const k of REGLABLES) if (o && o[k] !== undefined) r[k] = o[k];
  if (r.bords) r.bords = Object.fromEntries(Object.entries(r.bords).filter(([b, chemin]) => BORDS.includes(b) && chemin));
  return r;
}

// Version 2 : le thème par défaut devient le bleu. Les réglages enregistrés avant gardaient le
// rose par défaut (pas un vrai choix) : on l'oublie une fois, pour que le bleu s'applique.
const VERSION_REGLAGES = 2;
function chargerReglages() {
  try {
    const lus = JSON.parse(fs.readFileSync(fichierReglages(), 'utf8'));
    if ((lus.version || 1) < 2 && lus.theme === 'rose') delete lus.theme;
    Object.assign(config, garderReglables(lus));
    if ((lus.version || 1) < VERSION_REGLAGES) sauverReglages();
  } catch (_) { /* pas encore de réglages enregistrés */ }
}

function sauverReglages() {
  try {
    fs.writeFileSync(fichierReglages(), JSON.stringify({ version: VERSION_REGLAGES, ...garderReglables(config) }, null, 2));
  } catch (err) {
    log('Réglages non enregistrés :', err.message);
  }
}

// Electron n'accepte pas de fenêtre plus étroite qu'environ 29 px. Chaque bande fait donc
// EPAISSEUR px, mais déborde hors de l'écran : seuls `largeurBande` px restent visibles.
// (Ne marche que sur un vrai bord : au-delà, il ne doit pas y avoir d'autre écran.)
const EPAISSEUR = 40;
// Distance au bord (en pixels logiques) à partir de laquelle une bande est réarmée.
const DISTANCE_REARMEMENT = 40;

const bandes = new Map(); // bord -> { fenetre, application, minuteur, cadre, reservation }
let enCours = false; // une seule action à la fois, tous bords confondus
let fenetrePrincipale = null; // l'interface (interface/index.html)

function log(...msg) {
  console.log(new Date().toISOString().slice(11, 23), ...msg);
}

function zoneEcran() {
  return screen.getPrimaryDisplay().workArea; // en pixels logiques (DIP)
}

function geometrieBande(bord) {
  const zone = zoneEcran();
  const hors = EPAISSEUR - config.largeurBande;
  if (bord === 'gauche') return { x: zone.x - hors, y: zone.y, width: EPAISSEUR, height: zone.height };
  if (bord === 'droite') return { x: zone.x + zone.width - config.largeurBande, y: zone.y, width: EPAISSEUR, height: zone.height };
  return { x: zone.x, y: zone.y - hors, width: zone.width, height: EPAISSEUR };
}

function envoyerEtat(b, etat) {
  if (!b.fenetre.isDestroyed()) b.fenetre.webContents.send('etat', etat);
}

function creerBande(bord, application) {
  const fenetre = new BrowserWindow({
    ...geometrieBande(bord),
    frame: false,
    thickFrame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  fenetre.setAlwaysOnTop(true, 'screen-saver');
  fenetre.setMinimumSize(1, 1);
  // La bande laisse tout passer (clics, glisser) : elle ne fait qu'afficher le trait.
  // Le survol est détecté par la position du curseur (voir surveillerBandes).
  fenetre.setIgnoreMouseEvents(true);
  fenetre.webContents.on('will-navigate', (e) => e.preventDefault());
  const b = { bord, fenetre, application, minuteur: null, cadre: config.cadre, reservation: null };
  if (b.cadre) {
    // Cadre : une bande pleine, réservée comme la barre des tâches (rien ne passe dessous)
    // coins arrondis : la bande du haut arrondit ses extrémités seulement s'il n'y a pas de bande sur le côté
    const cotes = Object.keys(config.bords || {});
    fenetre.loadFile('cadre.html', { query: { bord, epaisseur: String(config.epaisseurCadre), rayon: String(RAYON_CADRE),
      coinGauche: cotes.includes('gauche') ? '0' : '1', coinDroit: cotes.includes('droite') ? '0' : '1' } });
    fenetre.once('ready-to-show', () => {
      fenetre.showInactive();
      const d = screen.getPrimaryDisplay();
      const ecran = screen.dipToScreenRect(null, d.bounds);
      b.reservation = win32.reserverBord(fenetre.getNativeWindowHandle(), bord, ecran, Math.round(config.epaisseurCadre * d.scaleFactor));
      envoyerCadre(b);
      log(`Cadre ${bord} réservé → ${path.basename(application)}`, b.reservation ? JSON.stringify(b.reservation.rc) : '(refusé par Windows)');
      // Windows réorganise l'écran juste après la réservation et peut pousser la fenêtre : on la
      // replace un peu plus tard, puis à chaque fois qu'elle bouge.
      placerCadre(b);                                   // tout de suite : sinon la zone réservée reste vide un instant
      setTimeout(() => placerCadre(b), 250);
      setTimeout(() => placerCadre(b), 900);
      fenetre.on('move', () => setTimeout(() => placerCadre(b), 50));
    });
  } else {
    fenetre.loadFile('edge.html', {
      query: {
        bord,
        largeur: String(config.largeurBande),
        survol: config.survolSansFichier ? '1' : '0',
      },
    });
    fenetre.once('ready-to-show', () => {
      fenetre.showInactive();
      fenetre.setBounds(geometrieBande(bord));
      log(`Bande ${bord} prête → ${path.basename(application)}`, JSON.stringify(fenetre.getBounds()));
    });
  }
  bandes.set(bord, b);
  return b;
}

// La fenêtre du cadre fait EPAISSEUR (40) px, plus que la bande réservée (Electron refuse les
// fenêtres de moins de 29 px) : elle déborde hors de l'écran, ou sur l'écran voisin à droite, où elle
// est transparente et laisse tout passer. Seule la bande sur l'écran est dessinée (cadre.html).
// La fenêtre dépasse aussi de RAYON_CADRE px côté applications, pour dessiner les coins intérieurs
// arrondis (transparents et traversés par la souris, sauf le petit coin lui-même).
const RAYON_CADRE = 12;
function geometrieCadre(b) {
  if (!b.reservation) return null;
  const r = b.reservation.rc;
  const R = screen.screenToDipRect(null, { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top });
  if (b.bord === 'gauche') return { x: R.x + R.width + RAYON_CADRE - EPAISSEUR, y: R.y, width: EPAISSEUR, height: R.height };
  if (b.bord === 'droite') return { x: R.x - RAYON_CADRE, y: R.y, width: EPAISSEUR, height: R.height };
  return { x: R.x, y: R.y + R.height + RAYON_CADRE - EPAISSEUR, width: R.width, height: EPAISSEUR };
}
function placerCadre(b) {
  if (b.fenetre.isDestroyed() || !b.reservation) return;
  const g = geometrieCadre(b), a = b.fenetre.getBounds();
  if (g && (g.x !== a.x || g.y !== a.y || g.width !== a.width || g.height !== a.height)) {
    b.fenetre.setBounds(g);
    if (!b.replacee) log(`Cadre ${b.bord} déplacé par Windows (${a.x},${a.y}) : remis à sa place (${g.x},${g.y}).`);
    b.replacee = true;                                          // une seule ligne de journal par bande
  }
}

// Le cadre affiche l'icône et le nom de l'application de son bord, aux couleurs du thème.
let couleursCadre = null;
async function envoyerCadre(b) {
  if (b.fenetre.isDestroyed()) return;
  if (!b.icone) {
    try { b.icone = (await app.getFileIcon(b.application, { size: 'normal' })).toDataURL(); } catch (_) { b.icone = ''; }
  }
  if (!b.fenetre.isDestroyed()) b.fenetre.webContents.send('cadre', { icone: b.icone, nom: infoApplication(b.application).nom, couleurs: couleursCadre });
}

// Détection des bords, toutes les 40 ms, à partir de la vraie position du curseur.
// Les bandes ne captent jamais la souris (clics et glisser passent toujours à travers) : elles ne
// servent plus qu'à afficher le trait. Avant, la détection reposait sur les événements de la page
// (survol transmis par Electron), qui pouvaient rester « bloqués » sur une bande : le mauvais bord
// se déclenchait alors (par exemple VS Code en allant vers le haut).
// Un bord s'arme quand le curseur est dans sa zone (les `largeurBande` premiers pixels de l'écran)
// et se déclenche après `delaiMs`. Dans un coin, seul le bord où l'on est entré en premier compte.
let boutonAvant = false, appuiHorsBord = false, bordEnCours = null;
function zoneDuCurseur(p) {
  const cadre = [...bandes.values()].some((b) => b.cadre);
  const z = cadre ? screen.getPrimaryDisplay().bounds : zoneEcran();
  const e = cadre ? config.epaisseurCadre : Math.max(2, config.largeurBande);
  const dans = { x: p.x >= z.x && p.x < z.x + z.width, y: p.y >= z.y && p.y < z.y + z.height };
  const touches = [];
  if (bandes.has('gauche') && dans.y && p.x < z.x + e && p.x >= z.x - 2) touches.push('gauche');
  if (bandes.has('droite') && dans.y && p.x >= z.x + z.width - e && p.x < z.x + z.width + 2) touches.push('droite');
  if (bandes.has('haut') && dans.x && p.y < z.y + e && p.y >= z.y - 2) touches.push('haut');
  return touches;
}
let tic = 0;
function surveillerBandes() {
  setInterval(() => {
    if (!bandes.size) { bordEnCours = null; return; }
    // Toutes les 200 ms : Windows (ou Electron) pousse parfois une bande du cadre dans la zone des
    // applications, par exemple quand une fenêtre s'agrandit. On la remet aussitôt à sa place.
    if (++tic % 5 === 0) for (const x of bandes.values()) if (x.cadre) placerCadre(x);
    const p = screen.getCursorScreenPoint();
    const bouton = win32.boutonGaucheEnfonce();
    if (bouton && !boutonAvant) appuiHorsBord = zoneDuCurseur(p).length === 0;   // un glisser venu d'ailleurs
    boutonAvant = bouton;
    // après un aller (mode cadre), un bord reste muet tant que la souris ne s'en est pas éloignée
    const B = screen.getPrimaryDisplay().bounds;
    for (const x of bandes.values()) {
      if (!x.attendSortie) continue;
      const loin = x.bord === 'gauche' ? p.x > B.x + DISTANCE_REARMEMENT
        : x.bord === 'droite' ? p.x < B.x + B.width - DISTANCE_REARMEMENT : p.y > B.y + DISTANCE_REARMEMENT;
      if (loin) x.attendSortie = false;
    }
    const touches = zoneDuCurseur(p).filter((bord) => bandes.get(bord).fenetre.isVisible() && !bandes.get(bord).attendSortie);
    // garder le bord déjà armé tant qu'on y est ; sinon prendre le premier touché
    const bord = touches.includes(bordEnCours) ? bordEnCours : (touches[0] || null);
    if (bord !== bordEnCours) {
      if (bordEnCours && bandes.has(bordEnCours)) {
        const ancien = bandes.get(bordEnCours);
        if (ancien.depuis && !enCours) envoyerEtat(ancien, 'repos');
        ancien.depuis = null;
      }
      bordEnCours = bord;
      if (!bord) return;
      const b = bandes.get(bord);
      const type = bouton ? (appuiHorsBord ? 'fichier' : null) : 'souris';
      if (!type || (type === 'souris' && !config.survolSansFichier) || enCours) { b.depuis = null; return; }
      b.depuis = Date.now(); b.type = type;
      envoyerEtat(b, 'survol');
      return;
    }
    if (!bord) return;
    const b = bandes.get(bord);
    if (b.depuis && !enCours && Date.now() - b.depuis >= config.delaiMs) {
      b.depuis = null;
      log(`${b.type === 'fichier' ? 'Fichier' : 'Souris'} contre le bord ${bord}.`);
      declencher(b, b.type);
    }
  }, 40);
}

// Les bords qui touchent un autre écran ne sont pas de vrais bords (la souris passe de l'autre côté).
function bordsReels() {
  const p = screen.getPrimaryDisplay().bounds;
  const reels = { gauche: true, droite: true, haut: true };
  for (const d of screen.getAllDisplays()) {
    const b = d.bounds;
    if (b.x === p.x && b.y === p.y) continue;
    const chevaucheV = b.y < p.y + p.height && b.y + b.height > p.y;
    const chevaucheH = b.x < p.x + p.width && b.x + b.width > p.x;
    if (chevaucheV && b.x >= p.x + p.width) reels.droite = false;
    if (chevaucheV && b.x + b.width <= p.x) reels.gauche = false;
    if (chevaucheH && b.y + b.height <= p.y) reels.haut = false;
  }
  return reels;
}

function placer(hwnd, bord) {
  return config.pleinEcran ? win32.amenerEnPleinEcran(hwnd) : win32.amenerSousCurseur(hwnd, bord);
}

function bandeDe(sender) {
  for (const b of bandes.values()) if (b.fenetre.webContents === sender) return b;
  return null;
}

function attendre(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function estANous(hwnd) {
  return Boolean(hwnd) && win32.processusDe(hwnd) === process.pid;
}

async function attendreFenetre(application, avecFichier) {
  const fin = Date.now() + config.attenteLancementMs;
  while (Date.now() < fin) {
    await attendre(200);
    if (avecFichier && !win32.boutonGaucheEnfonce()) {
      log('Fichier relâché pendant le lancement : abandon.');
      return [];
    }
    const fenetres = win32.trouverFenetres(application);
    if (fenetres.length) return fenetres;
  }
  log(`Aucune fenêtre après ${config.attenteLancementMs} ms.`);
  return [];
}

function terminer(b) {
  enCours = false;
  envoyerEtat(b, 'repos');
}

function loinDuBord(bord) {
  const p = screen.getCursorScreenPoint();
  const z = zoneEcran();
  if (bord === 'gauche') return p.x > z.x + DISTANCE_REARMEMENT;
  if (bord === 'droite') return p.x < z.x + z.width - DISTANCE_REARMEMENT;
  return p.y > z.y + DISTANCE_REARMEMENT;
}

// Après un déclenchement (bandes sans cadre), la bande est masquée : le glisser « voit » alors la
// fenêtre placée dessous, et le curseur ne redéclenche pas tout de suite. Elle revient dès que
// la souris s'est éloignée du bord, même si le fichier n'est pas encore relâché.
function rearmerPlusTard(b) {
  b.fenetre.hide();
  const id = setInterval(() => {
    if (b.fenetre.isDestroyed()) { clearInterval(id); enCours = false; return; } // bords arrêtés entre-temps
    if (!loinDuBord(b.bord)) return;
    clearInterval(id);
    b.fenetre.showInactive();
    b.fenetre.setAlwaysOnTop(true, 'screen-saver');
    terminer(b);
  }, 100);
}

async function aller(b, type, t0) {
  let fenetres = win32.trouverFenetres(b.application);
  if (!fenetres.length) {
    log(`${path.basename(b.application)} fermé : lancement…`);
    envoyerEtat(b, 'lancement');
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    spawn(b.application, [], { detached: true, stdio: 'ignore', env }).unref();
    fenetres = await attendreFenetre(b.application, type === 'fichier');
  }
  if (!fenetres.length) return false;

  const r = placer(fenetres[0], b.bord);
  log(
    `Aller ${b.bord} → ${path.basename(b.application)} en ${Date.now() - t0} ms :`,
    `x=${r.x} y=${r.y} ${r.w}×${r.h}, curseur ${r.curseur.x},${r.curseur.y},`,
    `focus ${r.focus ? 'accepté' : 'refusé (fenêtre quand même au-dessus)'}`
  );
  return true;
}

async function declencher(b, type) {
  b.minuteur = null;
  if (enCours) return;
  enCours = true;
  const t0 = Date.now();
  envoyerEtat(b, 'declenche');

  log(`Déclenchement ${b.bord} (${type}).`);

  // Toujours le même geste : l'application du bord arrive devant (même si elle y est déjà)
  const ok = await aller(b, type, t0);
  if (b.fenetre.isDestroyed()) enCours = false; // bords arrêtés pendant le lancement
  else if (ok && !b.cadre) rearmerPlusTard(b);
  else { if (ok) b.attendSortie = true; terminer(b); }   // cadre : il faut s'éloigner du bord avant qu'il ne redéclenche
}

// ---- Démarrer / arrêter les bords depuis l'interface ----

function bordsActifs() {
  return bandes.size > 0;
}

function demarrerBords() {
  if (bordsActifs()) return;
  const entrees = Object.entries(config.bords || {});
  if (!entrees.length) log('Aucun bord configuré dans config.json.');
  for (const [bord, application] of entrees) {
    if (!fs.existsSync(application)) log(`Attention : application introuvable pour le bord ${bord} : ${application}`);
    creerBande(bord, application);
  }
  log('Bords actifs lancés.');
}

function arreterBords() {
  if (!bordsActifs()) return;
  for (const b of bandes.values()) {
    clearTimeout(b.minuteur);
    win32.libererBord(b.reservation);                          // l'espace du cadre est rendu à Windows
    b.reservation = null;
    if (!b.fenetre.isDestroyed()) b.fenetre.destroy();
  }
  bandes.clear();
  log('Bords actifs arrêtés.');
}

function signalerEtat() {
  if (fenetrePrincipale && !fenetrePrincipale.isDestroyed()) {
    fenetrePrincipale.webContents.send('zonma:etat', bordsActifs());
  }
}

function redemarrerBordsSiActifs() {
  if (!bordsActifs()) return;
  arreterBords();
  demarrerBords();
}

const configPourInterface = () => ({ ...config, actif: bordsActifs(), bordsReels: bordsReels() });

ipcMain.handle('zonma:config', configPourInterface);

// ---- Voile de chargement : pendant que le cadre se pose (ou se retire), les fenêtres se décalent ----
// Un voile couvre l'écran principal, avec un petit cadre qui se dessine : on voit que ZonMa prépare
// l'espace, au lieu d'avoir l'impression d'un bug. Il ne sert qu'avec le cadre (les traits seuls ne
// décalent rien).
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function sousVoile(titre, detail, action, dureeMin = 1300) {
  if (!config.cadre) { action(); return; }
  // Le voile déborde de 40 px à gauche et en haut (hors de l'écran) : même poussé par Windows au moment où
  // le cadre est réservé, il couvre encore tout. (À droite se trouve le second écran : pas de débordement.)
  const d = screen.getPrimaryDisplay().bounds, c = couleursCadre || {};
  const ecran = { x: d.x - 40, y: d.y - 40, width: d.width + 40, height: d.height + 40 };
  const voile = new BrowserWindow({
    ...ecran, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false, show: false,
  });
  voile.setAlwaysOnTop(true, 'screen-saver');
  voile.setIgnoreMouseEvents(true);
  const query = { titre, detail };
  for (const k of ['matiere', 'texte', 'a']) if (c[k]) query[k] = c[k];
  await voile.loadFile(path.join('interface', 'chargement.html'), { query });
  voile.setBounds(ecran);
  voile.showInactive();
  const debut = Date.now();
  await pause(260);                                   // le voile est posé (et opaque) avant que tout bouge
  // Les bandes du cadre sont créées après le voile, au même niveau « toujours au-dessus » : on le remet
  // devant en continu, sinon on les verrait apparaître et être replacées par Windows.
  // Windows pousse aussi le voile quand il réserve le cadre (comme les bandes) : on le remet en place.
  const garderDevant = setInterval(() => {
    if (voile.isDestroyed()) return;
    voile.setAlwaysOnTop(true, 'screen-saver'); voile.moveTop();
    const v = voile.getBounds();
    if (v.x !== ecran.x || v.y !== ecran.y || v.width !== ecran.width || v.height !== ecran.height) voile.setBounds(ecran);
    // la zone réservée au cadre est interdite au voile : seule la bande du cadre peut la couvrir, on la
    // remet donc en place aussi vite (sinon on y verrait le fond d'écran)
    for (const b of bandes.values()) if (b.cadre) placerCadre(b);
  }, 5);
  action();
  // On ne lève le voile que quand plus rien ne bouge : zone de travail, bandes du cadre, fenêtre de ZonMa
  // (au moins dureeMin, au plus 4 s).
  const etat = () => JSON.stringify([screen.getPrimaryDisplay().workArea,
    [...bandes.values()].map((b) => (b.fenetre.isDestroyed() ? null : [b.fenetre.getBounds(), !!b.reservation])),
    fenetrePrincipale && !fenetrePrincipale.isDestroyed() ? fenetrePrincipale.getBounds() : null]);
  let dernier = etat(), stableDepuis = Date.now();
  while (Date.now() - debut < 4000) {
    await pause(60);
    const e = etat();
    if (e !== dernier) { dernier = e; stableDepuis = Date.now(); }
    const cadresPoses = [...bandes.values()].every((b) => !b.cadre || b.reservation || b.fenetre.isDestroyed());
    if (cadresPoses && Date.now() - stableDepuis > 500 && Date.now() - debut > dureeMin) break;
  }
  clearInterval(garderDevant);
  if (!voile.isDestroyed()) {
    await voile.webContents.executeJavaScript("document.body.classList.add('part')").catch(() => {});
    await pause(380);
    if (!voile.isDestroyed()) voile.destroy();
  }
}

ipcMain.handle('zonma:basculer', async (_e, actif) => {
  if (actif && !bordsActifs()) await sousVoile('Préparation de votre espace', 'Les fenêtres se placent dans le cadre', demarrerBords);
  else if (!actif && bordsActifs()) await sousVoile('Retour à la normale', "L'écran retrouve toute sa place", arreterBords, 900);
  signalerEtat();
  return bordsActifs();
});

// Réglages modifiés dans la fenêtre : appliqués tout de suite et enregistrés.
ipcMain.handle('zonma:reglages', (_e, changements) => {
  const r = garderReglables(changements);
  const touchentLesBandes = ['bords', 'largeurBande', 'survolSansFichier', 'cadre', 'epaisseurCadre'].some((k) => k in r);
  Object.assign(config, r);
  sauverReglages();
  if (touchentLesBandes) redemarrerBordsSiActifs();
  signalerEtat();
  return configPourInterface();
});

// Début de séance : les applications choisies pour chaque bord, puis les bords se lancent.
ipcMain.handle('zonma:seance', async (_e, bords) => {
  config.bords = garderReglables({ bords }).bords || {};
  config.recents = [...new Set([...Object.values(config.bords), ...config.recents])].slice(0, 12);
  sauverReglages();
  const relancer = () => { arreterBords(); if (Object.keys(config.bords).length) demarrerBords(); };
  if (!bordsActifs() && Object.keys(config.bords).length) await sousVoile('Préparation de votre espace', 'Les fenêtres se placent dans le cadre', relancer);
  else relancer();                                    // bords déjà en place : on change juste les applications
  signalerEtat();
  return configPourInterface();
});

// Les applications proposées pour les bords : déjà choisies, puis ouvertes en ce moment.
async function infoApplicationAvecIcone(chemin) {
  const info = { chemin, ...infoApplication(chemin) };
  // Raccourci du Microsoft Store (…/WindowsApps/Spotify.exe) : il n'a pas d'icône à lui. On prend celle du
  // vrai programme s'il tourne ; sinon, pas d'icône (l'interface affiche la pastille de couleur de l'appli).
  let source = chemin;
  if (path.dirname(chemin).toLowerCase().endsWith(`${path.sep}windowsapps`)) {
    const nom = path.basename(chemin).toLowerCase();
    const equivalents = { 'mediaplayer.exe': 'microsoft.media.player.exe' };
    source = win32.applicationsOuvertes().find((c) => [nom, equivalents[nom]].includes(path.basename(c).toLowerCase())) || null;
  }
  try {
    if (source) info.icone = (await app.getFileIcon(source, { size: 'normal' })).toDataURL();
  } catch (_) { /* pas d'icône */ }
  return info;
}

ipcMain.handle('zonma:applis', async () => {
  const windows = (process.env.SystemRoot || 'C:\\Windows').toLowerCase();
  const ouvertes = win32.applicationsOuvertes().filter((c) => {
    const l = c.toLowerCase();
    if (l === process.execPath.toLowerCase()) return false; // ZonMa elle-même
    if (l.startsWith(windows) && !l.endsWith('\\explorer.exe')) return false; // composants de Windows
    return !FENETRES_SYSTEME.has(path.basename(l, '.exe'));
  });
  const chemins = [];
  const vus = new Set();
  for (const c of [...Object.values(config.bords || {}), ...config.recents, ...ouvertes]) {
    if (!c || vus.has(c.toLowerCase()) || !fs.existsSync(c)) continue;
    vus.add(c.toLowerCase());
    chemins.push(c);
  }
  return Promise.all(chemins.map(infoApplicationAvecIcone));
});

ipcMain.handle('zonma:parcourir', async () => {
  const r = await dialog.showOpenDialog(fenetrePrincipale, {
    title: 'Choisir une application',
    defaultPath: process.env.ProgramFiles || 'C:\\Program Files',
    filters: [{ name: 'Applications', extensions: ['exe'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return infoApplicationAvecIcone(r.filePaths[0]);
});

// ---- Application au premier plan (pour le sable de l'écran « strates ») ----

// Couleur du sable de chaque application connue ; les autres reçoivent une couleur tirée de leur nom.
const APPLIS_CONNUES = {
  code: ['VS Code', [70, 128, 206]],
  chrome: ['Chrome', [236, 196, 84]],
  figma: ['Figma', [236, 120, 96]],
  notion: ['Notion', [200, 192, 184]],
  slack: ['Slack', [128, 72, 122]],
  msedge: ['Edge', [52, 160, 190]],
  firefox: ['Firefox', [232, 112, 48]],
  explorer: ['Explorateur', [176, 150, 110]],
  windowsterminal: ['Terminal', [110, 118, 130]],
  discord: ['Discord', [96, 108, 226]],
  spotify: ['Spotify', [62, 180, 100]],
  winword: ['Word', [52, 98, 178]],
  excel: ['Excel', [40, 140, 80]],
  powerpnt: ['PowerPoint', [208, 84, 52]],
  claude: ['Claude', [204, 120, 92]],
  blender: ['Blender', [232, 125, 13]],
  illustrator: ['Illustrator', [240, 150, 30]],
  afterfx: ['After Effects', [120, 120, 220]],
  mediaplayer: ['Lecteur multimédia', [232, 96, 60]],
  'microsoft.media.player': ['Lecteur multimédia', [232, 96, 60]],
  wmplayer: ['Windows Media Player', [70, 130, 200]],
  deezer: ['Deezer', [162, 56, 255]],
  itunes: ['iTunes', [250, 80, 110]],
  applemusic: ['Apple Music', [250, 60, 90]],
  vlc: ['VLC', [240, 130, 20]],
  tidal: ['TIDAL', [60, 60, 60]],
  qobuz: ['Qobuz', [40, 40, 40]],
  foobar2000: ['foobar2000', [90, 90, 90]],
  musicbee: ['MusicBee', [240, 180, 40]],
  aimp: ['AIMP', [240, 120, 40]],
  'amazon music': ['Amazon Music', [40, 160, 220]],
};
// Fenêtres de Windows qui ne sont pas « du travail » : menu Démarrer, recherche, écran de verrouillage…
const FENETRES_SYSTEME = new Set(['searchhost', 'startmenuexperiencehost', 'shellexperiencehost', 'lockapp', 'textinputhost']);
const BULLE = { id: 'bulle', nom: 'ZonMa', c: [217, 86, 126] };
const REPOS = { id: 'repos', nom: 'Aucune application', c: [150, 140, 145] };

function couleurAuto(nom) {
  let h = 0;
  for (const ch of nom) h = (h * 31 + ch.charCodeAt(0)) % 360;
  // HSL(h, 50 %, 58 %) → RGB : des couleurs franches mais pas criardes
  const s = 0.5, l = 0.58, k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [f(0), f(8), f(4)];
}

function applicationAuPremierPlan() {
  const h = win32.fenetreAuPremierPlan();
  if (!h) return REPOS;
  if (estANous(h)) return BULLE;
  const classe = win32.classeFenetre(h);
  if (win32.estBureau(h) || classe === 'Shell_TrayWnd' || classe === 'Shell_SecondaryTrayWnd') return REPOS;
  const chemin = win32.cheminFenetre(h);
  if (!chemin) return { id: 'protegee', nom: 'Application protégée', c: [150, 140, 145] }; // lancée en administrateur
  const info = infoApplication(chemin);
  return FENETRES_SYSTEME.has(info.id) ? REPOS : info;
}

// Nom et couleur de sable d'un exécutable
function infoApplication(chemin) {
  const id = path.basename(chemin).replace(/\.exe$/i, '').toLowerCase();
  const connue = APPLIS_CONNUES[id];
  if (connue) return { id, nom: connue[0], c: connue[1] };
  const nom = path.basename(chemin).replace(/\.exe$/i, '');
  return { id, nom: nom.charAt(0).toUpperCase() + nom.slice(1), c: couleurAuto(id) };
}

let applicationActuelle = REPOS;
function surveillerPremierPlan() {
  setInterval(() => {
    let a;
    try { a = applicationAuPremierPlan(); } catch (err) { return; }
    if (a.id === applicationActuelle.id) return;
    applicationActuelle = a;
    if (fenetrePrincipale && !fenetrePrincipale.isDestroyed()) fenetrePrincipale.webContents.send('zonma:application', a);
    majPastille();
  }, 700);
}

ipcMain.handle('zonma:application', () => applicationActuelle);

// ---- Revenir sur ZonMa : raccourci global et petite fenêtre pendant la séance ----
const RACCOURCI = 'Control+Alt+Z';
const RACCOURCI_LISIBLE = 'Ctrl + Alt + Z';
let pastille = null;      // la petite fenêtre, en bas à droite de l'écran principal
let infoSeance = { actif: false };

function revenirSurZonma() {
  if (!fenetrePrincipale || fenetrePrincipale.isDestroyed()) return;
  if (fenetrePrincipale.isMinimized()) fenetrePrincipale.restore();
  fenetrePrincipale.show();
  // « Toujours au-dessus » un instant : Windows ramène la fenêtre devant même sans le focus
  fenetrePrincipale.setAlwaysOnTop(true);
  fenetrePrincipale.focus();
  fenetrePrincipale.setAlwaysOnTop(false);
  if (!fenetrePrincipale.isMaximized()) fenetrePrincipale.maximize();
}

function placerPastille() {
  if (!pastille || pastille.isDestroyed()) return;
  const zone = screen.getPrimaryDisplay().workArea, [l, h] = pastille.getSize();
  pastille.setPosition(zone.x + zone.width - l - 24, zone.y + zone.height - h - 24);
}

function creerPastille() {
  pastille = new BrowserWindow({
    width: 260, height: 52, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true,
    hasShadow: false, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload-pastille.js') },
  });
  pastille.setAlwaysOnTop(true, 'floating');
  pastille.loadFile(path.join('interface', 'pastille.html'), { query: { raccourci: RACCOURCI_LISIBLE } });
  pastille.webContents.on('will-navigate', (e) => e.preventDefault());
  placerPastille();
}

// La pastille se montre pendant une séance, quand ZonMa n'est pas devant (sur ZonMa, elle ne sert à rien).
function majPastille() {
  if (!pastille || pastille.isDestroyed()) return;
  const voir = infoSeance.actif && applicationActuelle.id !== 'bulle';
  if (voir) {
    pastille.webContents.send('zonma:info', infoSeance);
    if (!pastille.isVisible()) { placerPastille(); pastille.showInactive(); }
  } else if (pastille.isVisible()) pastille.hide();
}

ipcMain.on('zonma:seance-info', (_e, info) => {
  infoSeance = info || { actif: false };
  majPastille();
  if (info && info.couleurs && JSON.stringify(info.couleurs) !== JSON.stringify(couleursCadre)) {
    couleursCadre = info.couleurs;
    for (const b of bandes.values()) if (b.cadre) envoyerCadre(b);
    if (roue && !roue.isDestroyed()) roue.webContents.send('roue:couleurs', couleursCadre);
  }
});
ipcMain.on('zonma:revenir', revenirSurZonma);
ipcMain.on('zonma:pastille-taille', (_e, largeur) => {
  if (!pastille || pastille.isDestroyed()) return;
  const l = Math.max(180, Math.min(520, Math.round(largeur)));
  if (pastille.getSize()[0] !== l) { pastille.setSize(l, 52); placerPastille(); }
});
ipcMain.handle('zonma:raccourci', () => RACCOURCI_LISIBLE);

// ---- La roue : une zone de dépôt temporaire dans le coin bas gauche de l'écran principal ----
// Une pastille discrète, toujours au-dessus ; elle se déploie en quart de roue (8 places) quand on la
// survole ou qu'on y glisse un fichier. Elle garde des liens (rien n'est copié), enregistrés dans
// roue.json, jusqu'à ce qu'on les retire. On ressort un fichier en le glissant vers une application.
const ROUE_PLACES = 12, ROUE_TAILLE = 330, ROUE_MARGE = 0, ROUE_CENTRE = 0, ROUE_RAYON = 290;
let roue = null, roueOuverte = false;
const fichierRoue = () => path.join(app.getPath('userData'), 'roue.json');
function lireRoue() {
  try { return JSON.parse(fs.readFileSync(fichierRoue(), 'utf8')).filter((e) => e && e.chemin); } catch (_) { return []; }
}
function ecrireRoue(l) {
  try { fs.writeFileSync(fichierRoue(), JSON.stringify(l, null, 1)); } catch (err) { log(`Roue : enregistrement impossible (${err.message})`); }
}
// La fenêtre garde toujours la même taille (pas de saut à l'ouverture) ; repliée, elle laisse passer la souris.
function placerRoue() {
  if (!roue || roue.isDestroyed()) return;
  const zone = screen.getPrimaryDisplay().workArea;
  const voulu = { x: zone.x + ROUE_MARGE, y: zone.y + zone.height - ROUE_TAILLE - ROUE_MARGE, width: ROUE_TAILLE, height: ROUE_TAILLE }, b = roue.getBounds();
  if (b.x !== voulu.x || b.y !== voulu.y || b.width !== voulu.width || b.height !== voulu.height) roue.setBounds(voulu);
}
function creerRoue() {
  roue = new BrowserWindow({
    width: ROUE_TAILLE, height: ROUE_TAILLE, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload-roue.js'), backgroundThrottling: false },
  });
  roue.setAlwaysOnTop(true, 'screen-saver');          // au-dessus des bandes des bords, qui couvrent aussi ce coin
  roue.setIgnoreMouseEvents(true);
  setInterval(placerRoue, 1500);                     // la zone de travail change quand le cadre se pose ou se retire
  roue.loadFile(path.join('interface', 'roue.html'));
  roue.webContents.on('will-navigate', (e) => e.preventDefault());   // un fichier lâché à côté n'ouvre pas de page
  roue.once('ready-to-show', () => { placerRoue(); roue.showInactive(); if (couleursCadre) roue.webContents.send('roue:couleurs', couleursCadre); });
  placerRoue();
  surveillerRoue();
}
// Le survol est suivi par la position du curseur (comme les bords) : fiable même avec un fichier glissé,
// et sans dépendre des événements d'une fenêtre transparente qui ne prend pas le focus.
//  • curseur sur la pastille (ou dans le coin de l'écran) : la roue s'ouvre ;
//  • un fichier glissé qui approche du coin : la pastille grossit et attire (« approche » de 0 à 1) ;
//  • curseur sorti de la roue un instant : elle se replie.
// Ne s'ouvre que si la souris atteint vraiment la pastille (dans l'angle) et s'y arrête un instant : glisser un
// calque ou un fichier près du coin dans une autre application (After Effects…) ne l'ouvre plus.
const ROUE_DELAI_SURVOL = 220, ROUE_DELAI_GLISSER = 300, ROUE_RAYON_PASTILLE = 40;
// Windows retire parfois le « toujours au-dessus » d'une fenêtre restée en arrière-plan : on le remet, et on la
// passe devant les autres fenêtres à chaque ouverture.
function roueDevant() {
  if (!roue || roue.isDestroyed()) return;
  roue.setAlwaysOnTop(true, 'screen-saver');
  roue.moveTop();
}
function surveillerRoue() {
  let depuisDedans = 0, depuisDehors = 0, approche = -1, interactive = false, dernierDevant = 0;
  setInterval(() => {
    if (!roue || roue.isDestroyed() || !roue.isVisible()) return;
    const p = screen.getCursorScreenPoint(), b = roue.getBounds();
    const cx = b.x + ROUE_CENTRE, cy = b.y + b.height - ROUE_CENTRE, d = Math.hypot(p.x - cx, p.y - cy);
    const glisse = win32.boutonGaucheEnfonce();
    const now = Date.now();
    if (now - dernierDevant > 2000) { dernierDevant = now; if (!roueOuverte) roue.setAlwaysOnTop(true, 'screen-saver'); }
    if (!roueOuverte) {
      if (d < ROUE_RAYON_PASTILLE) {
        if (!depuisDedans) depuisDedans = now;
        if (now - depuisDedans > (glisse ? ROUE_DELAI_GLISSER : ROUE_DELAI_SURVOL)) {
          roueOuverte = true; depuisDedans = 0;
          roueDevant();
          roue.webContents.send('roue:etat', true);
        }
      } else depuisDedans = 0;
      // quelque chose glissé tout près de la pastille : elle s'éclaire un peu, pour montrer qu'elle est là
      const a = glisse && d < 120 ? Math.round((1 - d / 120) * 10) / 10 : 0;
      if (a !== approche) { approche = a; roue.webContents.send('roue:approche', a); }
    } else {
      depuisDedans = 0;
      if (d > ROUE_RAYON + 55) {
        if (!depuisDehors) depuisDehors = now;
        if (now - depuisDehors > (glisse ? 500 : 280)) { roueOuverte = false; depuisDehors = 0; roue.webContents.send('roue:etat', false); }
      } else depuisDehors = 0;
    }
    // la fenêtre ne capte la souris que sur la pastille ou la roue ouverte
    const capter = roueOuverte || d < 34;
    if (capter !== interactive) { interactive = capter; roue.setIgnoreMouseEvents(!capter); }
  }, 30);
}
const majRoue = () => { if (roue && !roue.isDestroyed()) roue.webContents.send('roue:maj'); };
ipcMain.handle('roue:liste', async () => {
  const l = lireRoue();
  const presents = l.filter((e) => fs.existsSync(e.chemin));                   // fichier supprimé entre-temps : il disparaît
  if (presents.length !== l.length) ecrireRoue(presents);
  return Promise.all(presents.map(async (e) => {
    let icone = null;
    try {
      const img = await app.getFileIcon(e.chemin, { size: 'normal' });
      if (!img.isEmpty()) { iconesRoue.set(e.chemin, img); icone = img.toDataURL(); }   // gardée pour le glisser
    } catch (_) {}
    let dossier = false;
    try { dossier = fs.statSync(e.chemin).isDirectory(); } catch (_) {}
    return { ...e, nom: path.basename(e.chemin), icone, dossier };
  }));
});
// Dépôt : [{ chemin, x, y }] — l'endroit où le fichier a été lâché dans la roue. Un fichier déjà dans la roue
// (qu'on y a relâché après l'avoir pris) est simplement déplacé.
ipcMain.handle('roue:deposer', (_e, elements) => {
  const l = lireRoue();
  let ajoutes = 0, deplaces = 0, plein = false;
  for (const { chemin, x, y } of elements || []) {
    if (!chemin || !fs.existsSync(chemin)) continue;
    const deja = l.find((e) => e.chemin.toLowerCase() === chemin.toLowerCase());
    if (deja) { deja.x = x; deja.y = y; deplaces++; continue; }
    if (l.length >= ROUE_PLACES) { plein = true; break; }
    l.push({ chemin, x, y, ajoute: new Date().toISOString() });
    ajoutes++;
  }
  ecrireRoue(l);
  if (ajoutes) log(`Roue : ${ajoutes} fichier(s) déposé(s).`);
  return { ajoutes, deplaces, plein };
});
ipcMain.handle('roue:retirer', (_e, chemin) => {
  ecrireRoue(lireRoue().filter((e) => e.chemin !== chemin));
  return true;
});
// Sécurité : on n'ouvre, ne montre et ne fait glisser que des fichiers que vous avez vous-même déposés dans la roue.
const dansLaRoue = (chemin) => typeof chemin === 'string' && lireRoue().some((e) => e.chemin.toLowerCase() === chemin.toLowerCase()) && fs.existsSync(chemin);
ipcMain.on('roue:ouvrir', (_e, chemin) => { if (dansLaRoue(chemin)) shell.openPath(chemin); });
ipcMain.on('roue:montrer', (_e, chemin) => { if (dansLaRoue(chemin)) shell.showItemInFolder(chemin); });
// Le glisser doit partir tout de suite (pendant que le bouton de la souris est encore enfoncé) :
// l'icône est déjà prête, préparée à l'affichage de la roue.
const iconesRoue = new Map();
ipcMain.on('roue:sortir', (e, chemin) => {
  if (!dansLaRoue(chemin)) return;
  e.sender.startDrag({ file: chemin, icon: iconesRoue.get(chemin) || path.join(__dirname, 'interface', 'icone.png') });
});
ipcMain.on('roue:deployer', (_e, ouverte) => {          // clic sur la pastille
  if (!roue || roue.isDestroyed() || roueOuverte === !!ouverte) return;
  roueOuverte = !!ouverte;
  if (roueOuverte) roueDevant();
  roue.webContents.send('roue:etat', roueOuverte);
});

// ---- Musique : l'application de musique choisie dans la carte « Musique » ----
// Titre en cours (lu dans le titre de sa fenêtre, comme « Artiste - Morceau » chez Spotify),
// touches média de Windows, ouverture de l'application.
// Un raccourci du Microsoft Store (…\WindowsApps\Spotify.exe) n'est visible qu'avec lstat
function existeExe(chemin) {
  if (fs.existsSync(chemin)) return true;
  try { fs.lstatSync(chemin); return true; } catch (_) { return false; }
}
const MOTS_MUSIQUE = /spotify|deezer|tidal|itunes|apple ?music|amazon ?music|qobuz|vlc|foobar|musicbee|aimp|winamp|soundcloud|media ?player|wmplayer|zune/i;
// Applications de musique qu'on peut ouvrir : raccourcis du Microsoft Store, emplacements habituels,
// raccourcis du menu Démarrer, et celles qui tournent déjà
function applisMusique() {
  const env = process.env, trouves = [];
  const ajouter = (chemin, nom) => { if (chemin && existeExe(chemin)) trouves.push({ chemin, nom }); };
  const alias = path.join(env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps');
  try { for (const f of fs.readdirSync(alias)) if (/\.exe$/i.test(f) && MOTS_MUSIQUE.test(f)) ajouter(path.join(alias, f)); } catch (_) {}
  for (const [base, rel] of [
    [env.APPDATA, 'Spotify/Spotify.exe'], [env.LOCALAPPDATA, 'Programs/deezer-desktop/Deezer.exe'], [env.LOCALAPPDATA, 'TIDAL/TIDAL.exe'],
    [env.LOCALAPPDATA, 'Amazon Music/Amazon Music.exe'], [env.LOCALAPPDATA, 'Qobuz/Qobuz.exe'], [env.ProgramFiles, 'iTunes/iTunes.exe'],
    [env.ProgramFiles, 'VideoLAN/VLC/vlc.exe'], [env['ProgramFiles(x86)'], 'VideoLAN/VLC/vlc.exe'], [env.ProgramFiles, 'foobar2000/foobar2000.exe'],
    [env['ProgramFiles(x86)'], 'foobar2000/foobar2000.exe'], [env.ProgramFiles, 'MusicBee/MusicBee.exe'], [env['ProgramFiles(x86)'], 'MusicBee/MusicBee.exe'],
    [env.ProgramFiles, 'AIMP/AIMP.exe'], [env['ProgramFiles(x86)'], 'AIMP/AIMP.exe'], [env.ProgramFiles, 'Windows Media Player/wmplayer.exe'],
  ]) if (base) ajouter(path.join(base, ...rel.split('/')));
  // menu Démarrer
  const parcourirLnk = (dossier, prof) => {
    let entrees = [];
    try { entrees = fs.readdirSync(dossier, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entrees) {
      const p = path.join(dossier, e.name);
      if (e.isDirectory() && prof < 3) parcourirLnk(p, prof + 1);
      else if (/\.lnk$/i.test(e.name) && MOTS_MUSIQUE.test(e.name)) {
        try { const c = shell.readShortcutLink(p).target; if (/\.exe$/i.test(c)) ajouter(c, e.name.replace(/\.lnk$/i, '')); } catch (_) {}
      }
    }
  };
  for (const d of [path.join(env.ProgramData || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), path.join(env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs')]) parcourirLnk(d, 0);
  // déjà ouvertes (sauf les exécutables internes du Store, qu'on ne peut pas lancer directement)
  for (const c of win32.applicationsOuvertes()) if (MOTS_MUSIQUE.test(c) && !c.toLowerCase().includes(`${path.sep}windowsapps${path.sep}`)) ajouter(c);
  // un seul exemplaire par exécutable (même nom de fichier), sans les outils internes (Spotify_cli…),
  // les services de streaming d'abord, puis les lecteurs
  const vus = new Set();
  const ORDRE = ['spotify', 'deezer', 'applemusic', 'itunes', 'tidal', 'amazon', 'qobuz', 'soundcloud'];
  const rang = (c) => { const n = path.basename(c).toLowerCase().replace(/\s/g, ''); const i = ORDRE.findIndex((o) => n.startsWith(o)); return i < 0 ? ORDRE.length : i; };
  return trouves
    .filter(({ chemin }) => !/(_cli|helper|crash|update|uninst)/i.test(path.basename(chemin)))
    .filter(({ chemin }) => { const k = path.basename(chemin).toLowerCase(); if (vus.has(k)) return false; vus.add(k); return true; })
    .sort((a, b) => rang(a.chemin) - rang(b.chemin));
}
ipcMain.handle('zonma:applis-musique', async () => Promise.all(applisMusique().map(async ({ chemin, nom }) => {
  const info = await infoApplicationAvecIcone(chemin);
  if (nom && !APPLIS_CONNUES[info.id]) info.nom = nom;     // le nom du raccourci est plus parlant que celui du .exe
  return info;
})));

ipcMain.handle('zonma:musique-info', async (_e, chemin) => {
  if (!chemin || !existeExe(chemin)) return null;
  const info = await infoApplicationAvecIcone(chemin);
  const titres = win32.titresDe(chemin);
  const nom = info.nom.toLowerCase();
  // le titre d'un morceau : sans le nom de l'application ; vide si la fenêtre ne montre que ce nom (en pause)
  const sansNom = (t) => {
    // « … - Spotify », « … - Google Chrome », « … – Mozilla Firefox »…
    for (const suffixe of [nom, `google ${nom}`, `microsoft ${nom}`, `mozilla ${nom}`]) {
      for (const sep of [' - ', ' – ', ' | ']) {
        if (t.toLowerCase().endsWith(sep + suffixe)) return t.slice(0, -(sep.length + suffixe.length)).trim();
      }
    }
    return t.trim();
  };
  const morceau = titres.map(sansNom).find((t) => t && !t.toLowerCase().startsWith(nom)) || '';
  return { ...info, ouverte: titres.length > 0, morceau };
});
ipcMain.handle('zonma:musique-touche', (_e, action) => win32.toucheMedia(action));
ipcMain.handle('zonma:musique-ouvrir', (_e, chemin) => {
  if (!chemin || !existeExe(chemin)) return false;
  if (win32.ramenerDevant(chemin)) return true;
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  spawn(chemin, [], { detached: true, stdio: 'ignore', env }).unref();
  return true;
});

ipcMain.on('zonma:fin', () => {
  if (fenetrePrincipale && !fenetrePrincipale.isFocused()) fenetrePrincipale.flashFrame(true);
});

function creerFenetrePrincipale() {
  const sombre = require('electron').nativeTheme.shouldUseDarkColors;
  fenetrePrincipale = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'ZonMa',
    icon: path.join(__dirname, 'interface', 'icone.ico'), // design/figma/Icone.svg (voir outils/icone.js)
    autoHideMenuBar: true,
    backgroundColor: sombre ? '#1C1719' : '#F2EAED',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-interface.js'),
      // La séance continue de compter quand la fenêtre est cachée derrière une autre application.
      backgroundThrottling: false,
    },
  });
  fenetrePrincipale.webContents.on('will-navigate', (e) => e.preventDefault());
  fenetrePrincipale.loadFile(path.join('interface', 'index.html'));
  fenetrePrincipale.once('ready-to-show', () => {
    fenetrePrincipale.maximize();
    fenetrePrincipale.show();
  });
  fenetrePrincipale.on('focus', () => fenetrePrincipale.flashFrame(false));
  // Fermer l'interface arrête tout, bords compris.
  fenetrePrincipale.on('closed', () => {
    fenetrePrincipale = null;
    app.quit();
  });
}

// Les bandes signalaient elles-mêmes le survol ; c'est maintenant main.js qui le détecte
// (surveillerBandes). Ces messages sont ignorés.
ipcMain.on('bande:entree', () => {});
ipcMain.on('bande:sortie', () => {});

// Sécurité : aucune page de ZonMa ne peut ouvrir de nouvelle fenêtre, naviguer ailleurs (site web, fichier
// lâché par erreur) ni intégrer de <webview>. Les pages restent isolées de Node.js (bac à sable).
app.on('web-contents-created', (_e, contenu) => {
  contenu.setWindowOpenHandler(() => ({ action: 'deny' }));
  contenu.on('will-navigate', (ev) => ev.preventDefault());
  contenu.on('will-attach-webview', (ev) => ev.preventDefault());
});

if (!app.requestSingleInstanceLock()) {
  console.log('La bulle tourne déjà dans un autre terminal. Arrêtez-la (Ctrl+C) avant de la relancer.');
  app.quit();
} else {
  app.on('second-instance', () => {
    log('Nouvelle tentative de lancement ignorée : ZonMa tourne déjà.');
    if (fenetrePrincipale) {
      if (fenetrePrincipale.isMinimized()) fenetrePrincipale.restore();
      fenetrePrincipale.focus();
    }
  });
  app.whenReady().then(() => {
    chargerReglages();
    // Sécurité : ZonMa ne demande ni caméra, ni micro, ni position, ni notifications du navigateur.
    const { session } = require('electron');
    // Seule exception : écrire dans le presse-papiers (copier une tâche de l'emploi du temps).
    const permise = (p) => p === 'clipboard-sanitized-write';
    session.defaultSession.setPermissionRequestHandler((_c, p, repondre) => repondre(permise(p)));
    session.defaultSession.setPermissionCheckHandler((_c, p) => permise(p));
    // Pas de menu d'application : ses raccourcis (Ctrl+Z, Ctrl+C…) passeraient avant ceux de la fenêtre.
    Menu.setApplicationMenu(null);
    log('ZonMa — prototype bords actifs');
    log(`Délai ${config.delaiMs} ms, survol sans fichier ${config.survolSansFichier ? 'activé' : 'désactivé'}, plein écran ${config.pleinEcran ? 'oui' : 'non'}.`);
    log(`Réglages : ${fichierReglages()}`);
    creerFenetrePrincipale();
    surveillerPremierPlan();
    surveillerBandes();
    creerPastille();
    creerRoue();
    if (!globalShortcut.register(RACCOURCI, revenirSurZonma)) log(`Raccourci ${RACCOURCI_LISIBLE} indisponible (déjà pris par une autre application).`);
    else log(`Raccourci pour revenir sur ZonMa : ${RACCOURCI_LISIBLE}`);
    screen.on('display-metrics-changed', () => {
      placerPastille();
      placerRoue();
      for (const b of bandes.values()) if (!b.cadre) b.fenetre.setBounds(geometrieBande(b.bord));
    });
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { globalShortcut.unregisterAll(); arreterBords(); });
  process.on('exit', () => { for (const b of bandes.values()) win32.libererBord(b.reservation); });
  process.on('SIGINT', () => { arreterBords(); app.quit(); });
}
