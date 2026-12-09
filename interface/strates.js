// Écran « strates » de ZonMa, repris de design/maquettes/strates.html (conversation design).
// Dans ZonMa, rien ne tombe. Pendant une séance, dès que vous travaillez dans une autre
// application, son sable coule dans sa couleur : chaque passage forme une couche.
//
// Différences avec la maquette :
//  - l'application au premier plan vient d'Electron (window.zonma), plus du sélecteur de démo ;
//  - les journées sont réelles et enregistrées (localStorage, dans le dossier de données d'Electron) ;
//  - le temps compte en temps réel, même quand la fenêtre est cachée derrière une autre :
//    les grains « en attente » tombent d'un coup quand on revient sur ZonMa ;
//  - la tâche est un champ que l'on remplit soi-même.
// Pour accélérer pendant les essais : index.html?vitesse=40

const api = window.zonma || simulation();
const params = new URLSearchParams(location.search);

const ecran = document.getElementById("ecran");
const champTache = document.getElementById("tache");
const CELL = 4;
let W, H, grille, teinte;

// ---------- Applications et couleurs ----------
// Le sable prend les couleurs du thème choisi : une palette de nuances autour de sa teinte
// (voir paletteDuTheme). Chaque application garde toujours la même place dans la palette,
// d'un jour à l'autre (ordre d'apparition, enregistré). ZonMa ne fait rien tomber.
const TYPES = {
  bulle: { nom: "ZonMa", c: [217, 86, 126] },
  repos: { nom: "Aucune application", c: [150, 140, 145] },
};
const SANS_SABLE = new Set(["bulle", "repos"]);
const enregistrerType = (id, nom, c) => { if (id && !TYPES[id] && c) TYPES[id] = { nom, c }; };
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
const nomType = t => (TYPES[t] || { nom: t }).nom;
let PALETTE = [[217, 86, 126]];
let RANGS = {};
try { RANGS = JSON.parse(localStorage.getItem("zonma-rangs-applis")) || {}; } catch (_) {}
function rangApplication(t) {
  if (!(t in RANGS)) {
    RANGS[t] = Object.keys(RANGS).length;
    try { localStorage.setItem("zonma-rangs-applis", JSON.stringify(RANGS)); } catch (_) {}
  }
  return RANGS[t];
}
const couleurType = t => SANS_SABLE.has(t) || !t ? TYPES.repos.c : PALETTE[rangApplication(t) % PALETTE.length];

// Huit nuances autour de la teinte de l'accent du thème : teintes voisines et clartés alternées,
// pour que deux couches qui se suivent restent bien distinctes.
function paletteDuTheme(t, sombre) {
  const hsl = hexEnHsl(t["accent-debut"]);
  const decalages = [0, -14, 12, -26, 22, -6, 18, -20];
  const clartes = sombre ? [58, 74, 46, 66, 52, 80, 62, 42] : [54, 72, 40, 64, 48, 78, 60, 34];
  return decalages.map((d, i) => hslEnRgb((hsl[0] + d + 360) % 360, Math.min(78, Math.max(32, hsl[1] - (i % 3) * 8)), clartes[i]));
}
function hexEnHsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, s * 100, l * 100];
}
function hslEnRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [f(0), f(8), f(4)];
}

// ---------- Dates et données ----------
const cle = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const AUJ = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })();
const plusJours = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const jourSem = d => (d.getDay() + 6) % 7;                    // 0 = lundi
const estAuj = d => cle(d) === cle(AUJ);
const NOMS_JOURS = ["LUN", "MAR", "MER", "JEU", "VEN", "SAM", "DIM"];
const JOURS_LONGS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const NOMS_JOURS_LONGS = ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI", "SAMEDI", "DIMANCHE"];
// Baste (titres) en version d'essai n'a pas d'accents : les titres s'écrivent sans.
const sansAccents = s => s.normalize("NFD").replace(/\p{Diacritic}/gu, "");
const MOIS_NOMS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
function semaineIso(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 3 - (t.getUTCDay() + 6) % 7);
  const s1 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - s1) / 864e5 - 3 + (s1.getUTCDay() + 6) % 7) / 7);
}

// Un passage : { h: "9 h 30", nom: tâche, min, type: id de l'application, app: son nom, c: sa couleur }
function lireJour(d) {
  let l = [];
  try { l = JSON.parse(localStorage.getItem("zonma-jour-" + cle(d))) || []; } catch (_) {}
  l.forEach(s => enregistrerType(s.type, s.app, s.c));
  return l;
}
const JOURNEE = lireJour(AUJ);
const sauverJournee = () => { try { localStorage.setItem("zonma-jour-" + cle(AUJ), JSON.stringify(JOURNEE)); } catch (_) {} };
const cacheJours = new Map();
const seances = d => estAuj(d) ? JOURNEE : (cacheJours.has(cle(d)) ? cacheJours.get(cle(d)) : cacheJours.set(cle(d), lireJour(d)).get(cle(d)));
const minutes = d => seances(d).reduce((t, s) => t + s.min, 0);
const fmt = m => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;

// S.couche : numéro de la couche en cours (toujours JOURNEE.length + 1). S.app : application au premier plan.
const S = { etat: "pret", p: 0, duree: 25 * 60, vitesse: Math.max(1, +params.get("vitesse") || 1), couche: JOURNEE.length + 1, cumul: 0,
            source: 0.5, type: "bulle", app: "bulle", debutSeance: JOURNEE.length + 1, passageMin: 0, passageDebut: "", enAttente: {}, horloge: 0 };
// couleur d'une couche : celle de l'application de son passage
const couleurCouche = v => couleurType((JOURNEE[v - 1] || { type: S.type }).type);
let epaisseur;     // hauteur d'une couche de 25 minutes, en cellules
let hauteurs = []; // dessus de chaque couche terminée, colonne par colonne

function init() {
  W = Math.max(1, Math.floor(ecran.clientWidth / CELL)); H = Math.max(1, Math.floor(ecran.clientHeight / CELL));
  grille = new Uint16Array(W * H); teinte = new Uint8Array(W * H);
  epaisseur = Math.round(H * 0.105);
  // Couches déjà déposées aujourd'hui : ondulées, comme un vrai sédiment
  hauteurs = [];
  let bas = new Float32Array(W);
  JOURNEE.forEach((s, k) => {
    const f = 0.012 + (k % 8) * 0.007, ph = k * 2.1, amp = 3 + (k % 8) * 1.5, haut = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const ep = epaisseur * s.min / 25, a2 = Math.min(amp, ep * .3);
      haut[x] = Math.min(H - 1, Math.max(bas[x], bas[x] + ep + a2 * Math.sin(x * f + ph) + Math.min(1.5, ep * .1) * Math.sin(x * 0.09 + ph * 3)));
      for (let y = Math.floor(bas[x]); y < haut[x]; y++) {
        const i = (H - 1 - y) * W + x; grille[i] = k + 1; teinte[i] = Math.random() * 255;
      }
    }
    hauteurs.push(haut); bas = haut;
  });
  legendes();
}

// Dépose n grains « instantanément » en simulant leur chute (grains tombés pendant que la fenêtre était cachée)
function deposer(n, v = S.couche) {
  for (let g = 0; g < n; g++) {
    let x = Math.round(W * (S.source + (Math.random() - .5) * 0.08)), y = 0;
    x = Math.min(W - 1, Math.max(0, x));
    if (grille[x]) return;                                   // l'écran est plein
    while (true) {
      const b = (y + 1) * W + x;
      if (y + 1 < H && !grille[b]) { y++; continue; }
      const d = Math.random() < .5 ? -1 : 1;
      if (y + 1 < H && x + d >= 0 && x + d < W && !grille[(y + 1) * W + x + d]) { y++; x += d; continue; }
      if (y + 1 < H && x - d >= 0 && x - d < W && !grille[(y + 1) * W + x - d]) { y++; x -= d; continue; }
      break;
    }
    grille[y * W + x] = v; teinte[y * W + x] = Math.random() * 255;
  }
}

// Rendu « sédiment » : les couches deviennent des courbes lisses, avec un grain de sable fin par-dessus
const lisse = document.getElementById("lisse"), lctx = lisse.getContext("2d");
let motif;
function grainDeSable() {
  const c = document.createElement("canvas"); c.width = c.height = 160;
  const g = c.getContext("2d"), d = g.createImageData(160, 160);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = Math.random();
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v > .5 ? 255 : 0;
    d.data[i + 3] = Math.abs(v - .5) * (Math.random() < .25 ? 150 : 50);
  }
  g.putImageData(d, 0, 0);
  motif = lctx.createPattern(c, "repeat");
}
function peindre() {
  const dpr = window.devicePixelRatio || 1, Wp = Math.round(ecran.clientWidth * dpr), Hp = Math.round(ecran.clientHeight * dpr);
  if (lisse.width !== Wp || lisse.height !== Hp || !motif) { lisse.width = Wp; lisse.height = Hp; grainDeSable(); }
  const k = Wp / W, ky = Hp / H;
  lctx.clearRect(0, 0, Wp, Hp);
  // hauteur cumulée de chaque couche, colonne par colonne (grains posés seulement)
  const n = S.couche + 1, bords = Array.from({ length: n }, () => new Float32Array(W));
  for (let x = 0; x < W; x++) {
    const cpt = new Int32Array(n);
    let y = 0; while (y < H) { const v = grille[(H - 1 - y) * W + x]; if (!v) break; if (v < n) cpt[v]++; y++; }
    let cum = 0; for (let c = 1; c < n; c++) { cum += cpt[c]; bords[c][x] = cum; }
  }
  for (let c = 1; c < n; c++) {          // lissage horizontal léger, sauf la couche en cours : chaque grain posé compte
    if (c === S.couche) continue;
    const b = bords[c], o = new Float32Array(W);
    for (let x = 0; x < W; x++) { let t = 0, m = 0; for (let d = -2; d <= 2; d++) { const q = x + d; if (q >= 0 && q < W) { t += b[q]; m++; } } o[x] = t / m; }
    bords[c] = o;
  }
  const chemin = (b) => {
    lctx.moveTo(0, Hp - b[0] * ky);
    for (let x = 1; x < W; x++) lctx.quadraticCurveTo((x - 1) * k, Hp - b[x - 1] * ky, (x - .5) * k, Hp - (b[x - 1] + b[x]) / 2 * ky);
    lctx.lineTo(Wp, Hp - b[W - 1] * ky);
  };
  for (let c = n - 1; c >= 1; c--) {     // de la plus haute à la plus basse
    lctx.beginPath(); chemin(bords[c]); lctx.lineTo(Wp, Hp); lctx.lineTo(0, Hp); lctx.closePath();
    lctx.fillStyle = rgb(couleurCouche(c)); lctx.fill();
  }
  // Les grains : même taille, même nuance et même texture qu'une fois posés.
  const r = Math.max(k, ky) * .62;
  const grain = (i, x, y, a) => {
    const c = couleurCouche(grille[i]), t = 0.86 + teinte[i] / 255 * 0.22;
    lctx.fillStyle = `rgba(${Math.min(255, c[0] * t) | 0},${Math.min(255, c[1] * t) | 0},${Math.min(255, c[2] * t) | 0},${a})`;
    lctx.beginPath(); lctx.arc((x + .5) * k, (y + .5) * ky, r, 0, 7); lctx.fill();
  };
  for (let x = 0; x < W; x++) {          // surface de la couche en cours : le bord reste granuleux
    let y = H - 1; while (y >= 0 && grille[y * W + x]) y--;
    for (let j = 1; j <= 2; j++) { const yy = y + j, i = yy * W + x; if (yy < H && grille[i] === S.couche && !masque.has(i)) grain(i, x, yy, j === 1 ? 1 : .8); }
  }
  // grain libre (en chute, en glissade ou éclat) : position en cases, avec étirement selon la vitesse
  const libre = (x, y, v, t, a, etire = 1, rr = r) => {
    const c = couleurCouche(v), f = 0.86 + t / 255 * 0.22;
    lctx.fillStyle = `rgba(${Math.min(255, c[0] * f) | 0},${Math.min(255, c[1] * f) | 0},${Math.min(255, c[2] * f) | 0},${a})`;
    lctx.beginPath(); lctx.ellipse((x + .5) * k, (y + .5) * ky, rr, rr * etire, 0, 0, 7); lctx.fill();
  };
  for (const g of glissants) {           // glissade le long de la pente, qui ralentit à l'arrivée
    const u = Math.min(1, (S.horloge - g.debut) / g.duree), e = 1 - Math.pow(1 - u, 3), f = e * (g.chemin.length - 1);
    const j = Math.max(0, Math.min(Math.floor(f), g.chemin.length - 2)), q = Math.min(1, f - j), A = g.chemin[j], B = g.chemin[j + 1] || A;
    libre(A[0] + (B[0] - A[0]) * q, A[1] + (B[1] - A[1]) * q, g.v, g.t, 1);
  }
  for (const p of particules) {          // chute : le grain accélère et s'étire un peu
    const etire = 1 + Math.min(p.vy / 70, 1.4);
    libre(p.x, p.y - p.vy * .018, p.v, p.t, .28, etire);
    libre(p.x, p.y, p.v, p.t, 1, etire);
  }
  for (const q of poses) {               // le grain qui se pose s'éclaire un instant
    const a = .45 * (1 - (S.horloge - q.t0) / .25); if (a <= 0) continue;
    lctx.fillStyle = `rgba(255,255,255,${a})`; lctx.beginPath(); lctx.arc((q.i % W + .5) * k, ((q.i / W | 0) + .5) * ky, r * 1.1, 0, 7); lctx.fill();
  }
  for (const e of eclats) libre(e.x, e.y, e.v, e.t, Math.max(0, 1 - e.age / e.vie), 1, r * .5);   // petits éclats à l'impact
  lctx.save(); lctx.globalCompositeOperation = "source-atop"; lctx.fillStyle = motif; lctx.fillRect(0, 0, Wp, Hp); lctx.restore();
  lctx.lineWidth = 1.2 * dpr; lctx.strokeStyle = "rgba(255,255,255,.28)";   // fine arête claire sur les couches terminées
  for (let c = 1; c < n; c++) { if (c === S.couche && S.etat !== "fin") continue; lctx.beginPath(); chemin(bords[c]); lctx.stroke(); }
}

function legendes() {
  const zone = document.getElementById("legendes"), x = Math.max(0, W - 8);
  const cpt = new Int32Array(S.couche + 2);
  let y = 0; while (y < H) { const v = grille[(H - 1 - y) * W + x]; if (!v) break; if (v < cpt.length) cpt[v]++; y++; }
  let cum = 0, prec = Infinity, html = "";
  for (let v = 1; v <= JOURNEE.length; v++) {
    const n = cpt[v]; cum += n;
    if (n < 4) continue;                                   // couche trop fine à cet endroit : pas d'étiquette
    const yy = Math.min((H - (cum - n / 2)) * CELL, prec - 30); prec = yy;
    const s = JOURNEE[v - 1];
    html += `<div class="legende" style="top:${yy}px" title="${echapper(s.nom)} · ${s.h}"><i style="background:${rgb(couleurType(s.type))}"></i>${echapper(nomType(s.type))} · ${s.min} min</div>`;
  }
  zone.innerHTML = html;
  const total = JOURNEE.reduce((t, s) => t + s.min, 0);
  document.getElementById("total").innerHTML = `Aujourd'hui · <b>${fmt(total)}</b> de travail<span class="fleche">→</span>`;
  if (document.documentElement.dataset.ecran === "stats") statistiques();
}
const echapper = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Changer d'application : le passage précédent devient une couche, le suivant commence.
// Un passage de moins de 30 secondes ne fait pas de couche (ses grains rejoignent la suivante).
const heureTxt = () => { const d = new Date(); return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, "0")}`; };
function finirPassage() {
  if (S.passageMin >= 0.5 && !SANS_SABLE.has(S.type)) {
    const t = TYPES[S.type];
    JOURNEE.push({ h: S.passageDebut || heureTxt(), nom: champTache.value.trim() || "Sans titre", min: Math.max(1, Math.round(S.passageMin)), type: S.type, app: t.nom, c: t.c });
    sauverJournee();
    S.couche = JOURNEE.length + 1;
    S.passageMin = 0;
  }
  S.passageDebut = heureTxt();
}
function changerAppli(info) {
  if (!info || info.id === S.app) return;
  enregistrerType(info.id, info.nom, info.c);
  if (!SANS_SABLE.has(info.id) && info.id !== S.type) finirPassage();   // une autre application : nouvelle couche
  S.app = info.id;
  if (!SANS_SABLE.has(info.id)) S.type = info.id;
  legendes(); texte();
}
const enSeance = () => S.etat === "focus" && !SANS_SABLE.has(S.app);

const ACTIONS = {
  pret:  [["Commencer une session", "", () => ouvrirAssistant(), "grand"]],
  focus: [["Pause", "Espace", () => aller("pause"), true], ["Terminer", "", () => terminer(true)]],
  pause: [["Reprendre", "Espace", () => aller("focus"), true], ["Terminer", "", () => terminer(true)]],
  fin:   [["Nouvelle session", "Entrée", suivante, true], ["Bilan de la journée", "", () => { jourBilan = AUJ; ecranVers("bilan"); }]],
  // Pomodoro : la pause entre deux cycles, puis l'attente de votre signal pour reprendre
  recre:   [["Passer la pause", "Entrée", reprendreCycle, true], ["Terminer la séance", "", finirPomodoro]],
  relance: [["Reprendre", "Entrée", reprendreCycle, true], ["Terminer la séance", "", finirPomodoro]],
};
function commencer(cycleSuivant = false) {
  S.duree = CFG.dureeMin * 60;
  if (!cycleSuivant) { S.pomodoro = !!CFG.pomodoro; S.cycle = 1; S.nbCycles = CFG.pomoCycles || 4; }
  S.debutSeance = S.couche; S.passageDebut = heureTxt(); S.passageMin = 0;
  champTache.blur();
  aller("focus");
  // Pomodoro : les applications choisies passent derrière leurs bords, et les bords se lancent.
  // Minuteur : juste le temps de travail, sans bords.
  if (!cycleSuivant) {
    if (S.pomodoro) api.seance(bordsChoisis).then(c => { CFG = c; afficherBords(c.actif); });
    else if (CFG.actif) api.basculer(false).then(afficherBords);
  }
}
// Pomodoro : fin d'un cycle de travail → pause (comptée en temps réel), puis reprise sur votre signal.
function lancerRecre() {
  S.finRecre = performance.now() + (CFG.pomoPause || 5) * 60000 / S.vitesse;
  aller("recre");
}
function reprendreCycle() {
  if (S.etale) return;                                        // la couche du cycle finit de se poser
  S.cycle++; S.p = 0; S.cumul = 0;
  commencer(true);
}
function finirPomodoro() {
  S.pomodoro = false;
  aller("fin");
  if (CFG.actif) api.basculer(false).then(afficherBords);
}
function aller(etat) {
  S.etat = etat;
  document.documentElement.dataset.etat = etat;
  fermerMenu();
  document.getElementById("actions").replaceChildren(...ACTIONS[etat].map(([t, k, fn, p]) => {
    const b = document.createElement("button"); b.innerHTML = t + (k ? `<kbd>${k}</kbd>` : ""); b.onclick = fn; if (p) b.className = p === "grand" ? "principal grand" : "principal"; return b;
  }));
  texte();
}
function texte() {
  const r = Math.ceil((1 - S.p) * S.duree / 60), m = r > 1 ? "minutes" : "minute", rest = r > 1 ? "restantes" : "restante";
  const cycle = S.pomodoro ? ` · cycle <b>${S.cycle}</b> sur ${S.nbCycles}` : "";
  const recre = S.etat === "recre" ? Math.max(0, Math.ceil((S.finRecre - performance.now()) * S.vitesse / 60000)) : 0;
  document.getElementById("reste").innerHTML =
    S.etat === "pret" ? ""
    : S.etat === "recre" ? `Pause · <b>${recre} min</b> · cycle ${S.cycle} sur ${S.nbCycles} terminé, levez les yeux de l'écran`
    : S.etat === "relance" ? `Pause terminée · prêt pour le cycle <b>${S.cycle + 1}</b> sur ${S.nbCycles}`
    : S.etat === "fin" ? `Séance terminée · <b>${Math.round(S.duree / 60) * (S.cycleFini || 1)} minutes</b> déposées${S.cycleFini > 1 ? ` en ${S.cycleFini} cycles` : ""}`
    : S.etat === "pause" ? `En pause · <b>${r} ${m}</b> ${rest}`
    : S.app === "bulle" ? `Vous êtes dans ZonMa · <b>le sable attend</b> que vous ouvriez une application`
    : S.app === "repos" ? `Aucune application au premier plan · <b>le sable attend</b>`
    : `<b>${r} ${m}</b> ${rest}${cycle} · sable <b style="color:${rgb(couleurType(S.app))}">${echapper(nomType(S.app))}</b>`;
  if (S.etat === "pause" && S.pomodoro) document.getElementById("reste").innerHTML += cycle;
  envoyerInfoSeance(r, recre);
}
// La petite fenêtre de séance (hors de ZonMa) : tâche, temps restant, raccourci pour revenir.
let derniereInfo = "";
function envoyerInfoSeance(r, recre) {
  const actif = ["focus", "pause", "recre", "relance"].includes(S.etat);
  const cyc = S.pomodoro ? ` · cycle ${S.cycle}/${S.nbCycles}` : "";
  const detail = S.etat === "focus" ? `${r} min restantes${cyc}`
    : S.etat === "pause" ? `En pause · ${r} min${cyc}`
    : S.etat === "recre" ? `Pause · ${recre} min · levez les yeux`
    : S.etat === "relance" ? `Pause terminée · revenez pour reprendre` : "";
  const st = getComputedStyle(document.documentElement);
  const info = { actif, titre: champTache.value.trim() || "Séance en cours", detail,
                 couleurs: { matiere: st.getPropertyValue("--matiere").trim(), texte: st.getPropertyValue("--texte").trim(), a: st.getPropertyValue("--a").trim() } };
  const cle = JSON.stringify(info);
  if (cle !== derniereInfo) { derniereInfo = cle; api.infoSeance(info); }
}
function terminer(manuel) {
  finirPassage();
  S.cycleFini = S.pomodoro ? S.cycle : 1;
  S.p = 1; S.etale = true; S.passes = 0; S.cible = null;   // la couche se pose : le tas s'étale, puis on l'ajoute à la coupe
  // Pomodoro : un cycle fini (pas le dernier, et pas arrêté à la main) ouvre la pause
  if (S.pomodoro && manuel !== true && S.cycle < S.nbCycles) lancerRecre();
  else { S.pomodoro = false; aller("fin"); if (CFG.actif) api.basculer(false).then(afficherBords); }   // fin de session : les bords s'arrêtent
  api.fin();                                                              // fait clignoter ZonMa dans la barre des tâches
}
function suivante() {
  if (S.etale) return;
  S.p = 0; S.cumul = 0;
  aller("pret");   // retour à l'accueil : un seul bouton
}

// Reste-t-il des grains en train de tomber ? (on attend qu'ils soient posés avant d'étaler)
function enVol() { return particules.length > 0 || glissants.length > 0; }
function hauteurCol(x) { let y = 0; while (y < H && grille[(H - 1 - y) * W + x]) y++; return y; }
// Niveau final : la couche remplit d'abord les creux de la précédente, comme de l'eau, puis monte à plat
function niveauCible() {
  const base = hauteurs[hauteurs.length - 1] || new Float32Array(W);
  let n = 0; for (let i = 0; i < grille.length; i++) if (grille[i] >= S.debutSeance) n++;
  const b = Array.from(base, v => Math.round(v));
  let lo = 0, hi = H;
  for (let it = 0; it < 30; it++) { const L = (lo + hi) / 2; let t = 0; for (const v of b) t += Math.max(0, Math.floor(L - v)); if (t > n) hi = L; else lo = L; }
  const T = new Int16Array(W); let t = 0;
  for (let x = 0; x < W; x++) { T[x] = Math.max(b[x], b[x] + Math.floor(lo - b[x])); t += T[x] - b[x]; }
  const ordre = [...Array(W).keys()].sort((p, q) => T[p] - T[q]);
  for (let k = 0; t < n && k < W; k++, t++) T[ordre[k]]++;
  return T;
}
function etaler() {
  if (!S.cible) S.cible = niveauCible();
  const T = S.cible, h = new Int16Array(W);
  for (let x = 0; x < W; x++) h[x] = hauteurCol(x);
  const g = new Int32Array(W), dr = new Int32Array(W);
  let last = -1; for (let x = 0; x < W; x++) { if (h[x] < T[x]) last = x; g[x] = last; }
  last = -1; for (let x = W - 1; x >= 0; x--) { if (h[x] < T[x]) last = x; dr[x] = last; }
  let bouge = 0;
  for (let x = 0; x < W; x++) {
    if (h[x] <= T[x]) continue;
    const haut = (H - h[x]) * W + x;
    if (grille[haut] < S.debutSeance) continue;
    const dg = g[x] < 0 ? 1e9 : x - g[x], dd = dr[x] < 0 ? 1e9 : dr[x] - x;
    if (dg === 1e9 && dd === 1e9) continue;
    const sens = dg < dd || (dg === dd && Math.random() < .5) ? -1 : 1, n = x + sens * Math.min(3, sens < 0 ? dg : dd);
    const dest = (H - 1 - h[n]) * W + n;
    grille[dest] = grille[haut]; teinte[dest] = teinte[haut]; grille[haut] = 0;
    h[x]--; h[n]++; bouge++;
  }
  S.passes = (S.passes || 0) + 1;
  if (S.passes > 4000) bouge = 0;   // assez plat : on arrête
  if (bouge === 0) {
    // finition : les quelques grains encore au-dessus du niveau vont combler les derniers creux
    const hh = new Int16Array(W); for (let x = 0; x < W; x++) hh[x] = hauteurCol(x);
    const creux = [...Array(W).keys()].filter(x => hh[x] < T[x]);
    for (let x = 0; x < W && creux.length; x++) {
      while (hh[x] > T[x] && creux.length) {
        const src = (H - hh[x]) * W + x, c = creux[creux.length - 1], dst = (H - 1 - hh[c]) * W + c;
        grille[dst] = grille[src]; teinte[dst] = teinte[src]; grille[src] = 0;
        hh[x]--; hh[c]++; if (hh[c] >= T[c]) creux.pop();
      }
    }
    // rangement : dans chaque colonne, la séance devient des sous-couches parallèles, une par application, dans l'ordre
    const base = hauteurs[hauteurs.length - 1] || new Float32Array(W), cptId = {};
    let tot = 0; for (let i = 0; i < grille.length; i++) if (grille[i] >= S.debutSeance) { cptId[grille[i]] = (cptId[grille[i]] || 0) + 1; tot++; }
    const ids = Object.keys(cptId).map(Number).sort((p, q) => p - q);
    if (tot) for (let x = 0; x < W; x++) {
      const b0 = Math.round(base[x]), h1 = hauteurCol(x), L = h1 - b0;
      let y = b0, cum = 0;
      for (const id of ids) { cum += cptId[id] / tot; const fin = b0 + Math.round(L * cum); for (; y < fin; y++) grille[(H - 1 - y) * W + x] = id; }
    }
    S.etale = false;
    const hautCouche = new Float32Array(W); for (let x = 0; x < W; x++) hautCouche[x] = hauteurCol(x);
    hauteurs.push(hautCouche);
    legendes();
  }
}

// ---------- Physique des grains ----------
// En l'air, un grain est une particule : il accélère (gravité), puis à l'impact il glisse le long de la pente
// jusqu'à sa place, en ralentissant. Les impacts rapides projettent deux ou trois éclats minuscules.
const particules = [], glissants = [], eclats = [], masque = new Set(), poses = [];
const GRAVITE = 120;                                       // cases par seconde²
function rouler(x, y) {
  const chemin = [[x, y]];
  for (let n = 0; n < 400; n++) {
    if (y + 1 < H && !grille[(y + 1) * W + x]) { y++; chemin.push([x, y]); continue; }
    const d = Math.random() < .5 ? -1 : 1;
    if (y + 1 < H && x + d >= 0 && x + d < W && !grille[(y + 1) * W + x + d]) { y++; x += d; chemin.push([x, y]); continue; }
    if (y + 1 < H && x - d >= 0 && x - d < W && !grille[(y + 1) * W + x - d]) { y++; x -= d; chemin.push([x, y]); continue; }
    const d2 = 2 * d;
    if (Math.random() < .35 && y + 1 < H && x + d2 >= 0 && x + d2 < W && !grille[y * W + x + d] && !grille[(y + 1) * W + x + d2]) { y++; x += d2; chemin.push([x, y]); continue; }
    break;
  }
  return chemin;
}
function atterrir(p, x, y) {
  const chemin = rouler(x, Math.max(0, y)), [fx, fy] = chemin[chemin.length - 1], i = fy * W + fx;
  if (grille[i]) return;                                   // place prise entre-temps (rare) : le grain se perd
  grille[i] = p.v; teinte[i] = p.t; masque.add(i);
  glissants.push({ chemin: [[p.x, y], ...chemin.slice(1)], debut: S.horloge, duree: Math.min(.32, .07 + chemin.length * .035), v: p.v, t: p.t, i });
  if (p.vy > 45 && Math.random() < .7) {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let k = 0; k < n; k++) eclats.push({ x: p.x, y: y - .3, vx: (Math.random() < .5 ? -1 : 1) * (6 + Math.random() * 14), vy: -(8 + Math.random() * 14), age: 0, vie: .35 + Math.random() * .2, v: p.v, t: p.t });
  }
}
function physique(dt) {
  const haut = new Int16Array(W); for (let x = 0; x < W; x++) haut[x] = hauteurCol(x);
  for (let k = particules.length - 1; k >= 0; k--) {
    const p = particules[k];
    p.vy += GRAVITE * dt; p.x = Math.min(W - 1, Math.max(0, p.x + p.vx * dt)); p.y += p.vy * dt;
    const x = Math.round(p.x), surf = H - 1 - haut[x];
    if (p.y >= surf) { particules.splice(k, 1); atterrir(p, x, surf); haut[x] = hauteurCol(x); }
  }
  for (let k = glissants.length - 1; k >= 0; k--) if (S.horloge - glissants[k].debut >= glissants[k].duree) { const g = glissants[k]; masque.delete(g.i); poses.push({ i: g.i, t0: S.horloge }); glissants.splice(k, 1); }
  for (let k = poses.length - 1; k >= 0; k--) if (S.horloge - poses[k].t0 > .25) poses.splice(k, 1);
  for (let k = eclats.length - 1; k >= 0; k--) {
    const e = eclats[k]; e.age += dt; e.vy += GRAVITE * dt; e.x += e.vx * dt; e.y += e.vy * dt;
    if (e.age >= e.vie) eclats.splice(k, 1);
  }
}

// ---------- Horloge ----------
// Le temps de séance compte en temps réel (même fenêtre cachée). Le sable coule pendant le focus,
// hors de ZonMa, et s'arrête net en pause. Fenêtre cachée : rien n'est dessiné, les grains
// s'accumulent et tombent d'un coup au retour.
let avant = performance.now();
setInterval(() => {
  const t = performance.now(), reel = Math.min(60, (t - avant) / 1000), dt = Math.min(.05, reel); avant = t;
  if (S.etat === "pause") return;                           // tout est figé, même les grains en chute
  if (S.etat === "recre") {                                 // pause Pomodoro : on compte, puis on attend votre signal
    if (performance.now() >= S.finRecre) { aller("relance"); api.fin(); }
    else if (Math.floor(t / 1000) !== S.derniereSeconde) { S.derniereSeconde = Math.floor(t / 1000); texte(); }
  }
  if (enSeance()) {
    const sim = reel * S.vitesse;
    S.p += sim / S.duree; S.passageMin += sim / 60;
    S.cumul += W * epaisseur * sim / S.duree;               // grains à émettre
    S.source = 0.5 + 0.18 * Math.sin(t / 9000) + 0.06 * Math.sin(t / 2300);   // la source se balade lentement
    const n = Math.floor(S.cumul); S.cumul -= n;
    if (!document.hidden && n < 200) {
      const sx = W * S.source;
      for (let k = 0; k < n; k++) particules.push({ x: sx + (Math.random() - .5) * .9, y: -Math.random() * 2, vx: (Math.random() - .5) * 1.2, vy: 3 + Math.random() * 4, v: S.couche, t: Math.random() * 255 });
    } else if (n) S.enAttente[S.couche] = (S.enAttente[S.couche] || 0) + n;
    if (S.p >= 1) terminer();
    texte();
  }
  if (document.hidden) return;
  for (const v in S.enAttente) deposer(S.enAttente[v], +v);
  S.enAttente = {};
  S.horloge += dt;
  physique(dt);
  if (S.etale && !enVol()) for (let k = 0; k < 6 && S.etale; k++) etaler();
  peindre();
}, 16);

// Fenêtre redimensionnée : on reconstruit les couches, et le sable de la séance en cours retombe d'un coup.
let attenteTaille;
addEventListener("resize", () => {
  clearTimeout(attenteTaille);
  attenteTaille = setTimeout(() => {
    if (S.etale) { S.etale = false; hauteurs = []; }
    particules.length = glissants.length = eclats.length = poses.length = 0; masque.clear();
    init();
    S.debutSeance = S.couche;
    if (S.etat === "focus" || S.etat === "pause") deposer(Math.floor(W * epaisseur * S.passageMin / 25));
    if (document.documentElement.dataset.ecran === "stats") statistiques();
    if (document.documentElement.dataset.ecran === "bilan") bilan(jourBilan);
  }, 150);
});

// ================= Statistiques =================
function graine(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const graineJour = d => d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate();
let vueStats = "semaine";

let ecranPrec = "jour";
function ecranVers(e) {
  const avantEcran = document.documentElement.dataset.ecran;
  if (e === "bilan" && avantEcran !== "bilan") ecranPrec = avantEcran;
  document.documentElement.dataset.ecran = e;
  document.getElementById("info").style.opacity = 0;
  fermerMenu();
  if (e === "stats") statistiques();
  if (e === "bilan") bilan(jourBilan);
  if (e === "reglages") afficherReglages();
  if (e === "calendrier") calendrier();
  if (e === "journee") journee(avantEcran !== "bilan");
  if (e === "jour" && typeof carteProjets === "function") carteProjets();
  if (e === "projets") bibliotheque();
  if (e === "projet") tableauProjet();
}

const NS = "http://www.w3.org/2000/svg";
const el = (nom, attrs, parent) => { const n = document.createElementNS(NS, nom); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
// courbe lisse passant par des points (Catmull-Rom → Bézier)
function lissePts(pts) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
}
function filtreGrain(svg) {
  const defs = el("defs", {}, svg);
  defs.innerHTML = `<filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="2" seed="7" result="bruit"/>
    <feColorMatrix in="bruit" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3 1.5" result="t0"/>
    <feComponentTransfer in="t0" result="taches"><feFuncA type="linear" slope=".45"/></feComponentTransfer>
    <feComposite in="taches" in2="SourceGraphic" operator="in" result="grains"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="grains"/></feMerge></filter>`;
  return defs;
}
function survol(svg, noeud, html) {
  const info = document.getElementById("info");
  noeud.addEventListener("mouseenter", () => { svg.classList.add("survol"); noeud.classList.add("actif"); info.innerHTML = html; info.style.opacity = 1; });
  noeud.addEventListener("mousemove", e => { const r = ecran.getBoundingClientRect(); info.style.left = (e.clientX - r.left + 14) + "px"; info.style.top = (e.clientY - r.top - 12) + "px"; });
  noeud.addEventListener("mouseleave", () => { svg.classList.remove("survol"); noeud.classList.remove("actif"); info.style.opacity = 0; });
}
// Les applications présentes sur ces jours, de la plus utilisée à la moins utilisée
function totauxParType(jours) {
  const tot = {}; jours.forEach(d => seances(d).forEach(s => tot[s.type] = (tot[s.type] || 0) + s.min));
  return tot;
}
function typesListe(jours) {
  const tot = totauxParType(jours);
  return `<div class="types">${Object.keys(tot).sort((a, b) => tot[b] - tot[a])
    .map(t => `<div><i style="background:${rgb(couleurType(t))}"></i>${echapper(nomType(t))}<small>${fmt(tot[t])}</small></div>`).join("")}</div>`;
}

function statistiques() {
  const svg = document.getElementById("graphe");
  svg.replaceChildren(); svg.classList.remove("survol");
  const { width: w, height: h } = svg.getBoundingClientRect();
  if (!w) return;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  filtreGrain(svg);
  const g = el("g", { filter: "url(#grain)" }, svg);
  if (vueStats === "semaine") semaine(svg, g, w, h); else mois(svg, g, w, h);
}

// Semaine : une carotte de sédiment par jour, une couche par passage
function semaine(svg, g, w, h) {
  document.getElementById("stats-titre").textContent = `SEMAINE ${semaineIso(AUJ)}`;
  const lundi = plusJours(AUJ, -jourSem(AUJ)), jours = Array.from({ length: 7 }, (_, i) => plusJours(lundi, i)), bas = h - 48;
  const passes = jours.filter(d => d <= AUJ);
  const maxi = Math.max(240, ...passes.map(minutes)), k = (bas - 10) / maxi;
  const cw = Math.min(84, w / 7 * .52), pas = w / 7;
  jours.forEach((d, i) => {
    const x = pas * i + (pas - cw) / 2, futur = d > AUJ, tot = futur ? 0 : minutes(d);
    el("text", { x: x + cw / 2, y: bas + 24, "text-anchor": "middle", class: "jour-lbl" + (estAuj(d) ? " aujourdhui" : "") }, svg).textContent = NOMS_JOURS[i];
    el("text", { x: x + cw / 2, y: bas + 42, "text-anchor": "middle" }, svg).textContent = futur ? "" : (tot ? fmt(tot) : "repos");
    if (futur || !tot) { el("rect", { x, y: bas - 3, width: cw, height: 3, rx: 1.5, fill: "var(--texte-2)", opacity: .25 }, svg); return; }
    const id = "c" + cle(d);
    const clip = el("clipPath", { id }, svg.querySelector("defs"));
    el("rect", { x, y: bas - tot * k, width: cw, height: tot * k, rx: Math.min(14, cw / 4) }, clip);
    const carotte = el("g", { "clip-path": `url(#${id})`, class: "carotte-lien" }, g);
    carotte.addEventListener("click", () => { jourBilan = d; ecranVers("bilan"); });
    const alea = graine(graineJour(d) * 7);
    let prec = Array.from({ length: 6 }, (_, j) => [x - 2 + j * (cw + 4) / 5, bas]);
    let cum = 0;
    seances(d).forEach(s => {
      cum += s.min;
      const top = prec.map(([px]) => [px, bas - cum * k + (alea() - .5) * 5]);
      const couche = el("path", { d: `${lissePts(top)} L${prec[5][0]},${prec[5][1] + .6} ${[...prec].reverse().map(p => `L${p[0]},${p[1] + .6}`).join(" ")} Z`, fill: rgb(couleurType(s.type)), class: "couche" }, carotte);
      survol(svg, couche, `${echapper(s.nom)}<small>${echapper(nomType(s.type))} · ${JOURS_LONGS[i]} · ${s.h} · ${s.min} min</small>`);
      prec = top;
    });
  });
  const total = passes.reduce((a, d) => a + minutes(d), 0);
  const avantSem = passes.reduce((a, d) => a + minutes(plusJours(d, -7)), 0);   // même période la semaine passée
  const meilleur = passes.reduce((m, d) => minutes(d) > minutes(m) ? d : m, passes[0]);
  const ecart = avantSem ? Math.round((total - avantSem) / avantSem * 100) : null;
  document.getElementById("chiffres").innerHTML = `
    <div class="chiffre"><span>Cette semaine</span><b>${fmt(total)}</b><span>${ecart === null ? "première semaine mesurée" : `<em>${ecart >= 0 ? "+" : ""}${ecart} %</em> par rapport à la semaine passée`}</span></div>
    ${total ? `<div class="chiffre"><span>Meilleur jour</span><b>${JOURS_LONGS[jourSem(meilleur)]}</b><span>${fmt(minutes(meilleur))}</span></div>` : ""}
    ${typesListe(passes)}`;
}

// ================= Bilan d'une journée =================
let jourBilan = AUJ;
const enMin = h => { const [a, b] = h.split(" h "); return +a * 60 + +b; };
const enH = m => { m = ((m % 1440) + 1440) % 1440; return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
function bilan(d) {
  const ss = seances(d), tot = minutes(d), prec = plusJours(d, -1), suiv = plusJours(d, 1);
  document.getElementById("bilan-jour").textContent = `${NOMS_JOURS_LONGS[jourSem(d)]} ${d.getDate()}`;
  document.getElementById("bilan-mois").textContent = `${MOIS_NOMS[d.getMonth()]} · bilan de la journée`;
  document.getElementById("jour-suiv").disabled = d >= AUJ;
  document.getElementById("jour-prec").textContent = `← ${JOURS_LONGS[jourSem(prec)].slice(0, 3)}. ${prec.getDate()}`;
  document.getElementById("jour-suiv").textContent = d < AUJ ? `${JOURS_LONGS[jourSem(suiv)].slice(0, 3)}. ${suiv.getDate()} →` : "→";
  let note = ""; try { note = localStorage.getItem("zonma-note-" + cle(d)) || ""; } catch (_) {}
  document.getElementById("note-jour").value = note;

  // la coupe : une couche par passage, du premier (en bas) au dernier
  const svg = document.getElementById("coupe");
  svg.replaceChildren(); svg.classList.remove("survol");
  const { width: w, height: h } = svg.getBoundingClientRect();
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  filtreGrain(svg);
  const g = el("g", { filter: "url(#grain)" }, svg);
  const bas = h, k = (h - 20) / Math.max(300, tot), alea = graine(graineJour(d) * 13);
  const onde = () => { const f = .004 + alea() * .006, ph = alea() * 6, a = 3 + alea() * 4, f2 = f * 2.7, ph2 = alea() * 6;
    return x => a * Math.sin(x * f + ph) + a * .4 * Math.sin(x * f2 + ph2); };
  const X = []; for (let x = 0; x <= w; x += 6) X.push(x); if (X[X.length - 1] < w) X.push(w);
  let precPts = X.map(x => [x, bas]), cum = 0;
  if (!tot) {
    el("rect", { x: 0, y: bas - 3, width: w, height: 3, rx: 1.5, fill: "var(--texte-2)", opacity: .25 }, svg);
    el("text", { x: w / 2, y: bas - 40, "text-anchor": "middle", class: "repos-msg", style: "font-size:22px" }, svg).textContent = estAuj(d) ? "Rien encore aujourd'hui" : "Journée de repos";
  }
  ss.forEach(s => {
    cum += s.min;
    const o = onde(), top = X.map((x, j) => [x, Math.min(precPts[j][1] - 4, bas - cum * k + o(x))]);
    const dP = "M" + top.map(p => p.join(",")).join(" L") + " L" + [...precPts].reverse().map(p => p.join(",")).join(" L") + " Z";
    const couche = el("path", { d: dP, fill: rgb(couleurType(s.type)), class: "couche" }, g);
    survol(svg, couche, `${echapper(nomType(s.type))}<small>${echapper(s.nom)} · ${s.h} · ${s.min} min</small>`);
    el("path", { d: "M" + top.map(p => p.join(",")).join(" L"), fill: "none", stroke: "rgba(255,255,255,.28)", "stroke-width": 1.2, "pointer-events": "none" }, svg);
    precPts = top;
  });

  // chiffres
  const debut = ss.length ? enMin(ss[0].h) : 0, fin = ss.length ? enMin(ss[ss.length - 1].h) + ss[ss.length - 1].min : 0;
  let serie = ss.length ? 1 : 0, cour = 1;
  for (let i = 1; i < ss.length; i++) { const ecart = enMin(ss[i].h) - (enMin(ss[i - 1].h) + ss[i - 1].min); cour = ecart <= 15 ? cour + 1 : 1; serie = Math.max(serie, cour); }
  const parType = totauxParType([d]);
  const dominant = Object.keys(parType).sort((a, b) => parType[b] - parType[a])[0];
  const avantJours = Array.from({ length: 30 }, (_, i) => minutes(plusJours(AUJ, -1 - i))).filter(Boolean);
  const moyenne = avantJours.length ? Math.round(avantJours.reduce((a, b) => a + b, 0) / avantJours.length) : 0;
  const ecartMoy = tot && moyenne ? Math.round((tot - moyenne) / moyenne * 100) : null;
  document.getElementById("bilan-chiffres").innerHTML = tot ? `
    <div class="chiffre"><span>Temps de travail</span><b>${fmt(tot)}</b><span>${estAuj(d) ? "journée en cours" : ecartMoy !== null ? `<em>${ecartMoy >= 0 ? "+" : ""}${ecartMoy} %</em> par rapport à votre moyenne` : ""}</span></div>
    <div class="chiffre"><span>${ss.length} passage${ss.length > 1 ? "s" : ""} dans vos applications · de ${enH(debut)} à ${enH(fin)}</span></div>
    <div class="chiffre"><span>Plus longue série · ${serie} passage${serie > 1 ? "s" : ""} enchaînés</span></div>
    <div class="chiffre"><span>Surtout · <em style="margin:0">${echapper(nomType(dominant))}</em></span></div>` : `<div class="chiffre"><span>Aucune séance</span><b>${estAuj(d) ? "À venir" : "Repos"}</b></div>`;
  document.getElementById("fil-jour").innerHTML = [...ss].reverse().map(s =>
    `<li><span>${s.h}</span><i style="background:${rgb(couleurType(s.type))}"></i>${echapper(nomType(s.type))} · <span>${echapper(s.nom)}</span><small>${s.min} min</small></li>`).join("");
}

// Mois : une falaise. Chaque application forme une strate continue, épaisse les jours où on l'a beaucoup utilisée
function mois(svg, g, w, h) {
  document.getElementById("stats-titre").textContent = sansAccents(MOIS_NOMS[AUJ.getMonth()]).toUpperCase();
  const debutMois = new Date(AUJ.getFullYear(), AUJ.getMonth(), 1);
  const n = new Date(AUJ.getFullYear(), AUJ.getMonth() + 1, 0).getDate(), pas = w / n, bas = h - 40;
  const faits = Array.from({ length: AUJ.getDate() }, (_, i) => plusJours(debutMois, i));
  const parType = faits.map(d => totauxParType([d]));
  const totaux = totauxParType(faits), ordre = Object.keys(totaux).sort((a, b) => totaux[b] - totaux[a]);
  const maxi = Math.max(240, ...faits.map(minutes)), k = (bas - 10) / maxi;
  const xs = faits.map((_, i) => pas * i + pas / 2);
  // moyenne glissante sur 3 jours, puis interpolation en cosinus : une falaise douce, jamais sous la base
  const doux = v => v.map((x, i) => ((v[i - 1] ?? x) + 2 * x + (v[i + 1] ?? x)) / 4);
  const X = []; for (let x = 0; x <= xs[xs.length - 1] + pas / 2; x += 3) X.push(x);
  const echant = v => X.map(x => {
    const f = Math.min(Math.max((x - pas / 2) / pas, 0), v.length - 1), i = Math.floor(f), t = f - i;
    const ww = (1 - Math.cos(Math.PI * t)) / 2; return v[i] * (1 - ww) + (v[Math.min(i + 1, v.length - 1)]) * ww;
  });
  const cumul = faits.map(() => 0);
  let prec = X.map(x => [x, bas]);
  ordre.forEach(t => {
    faits.forEach((_, i) => cumul[i] += parType[i][t] || 0);
    const top = echant(doux(doux([...cumul]))).map((v, j) => [X[j], bas - v * k]);
    const d = "M" + top.map(p => p.join(",")).join(" L") + " L" + [...prec].reverse().map(p => p.join(",")).join(" L") + " Z";
    const strate = el("path", { d, fill: rgb(couleurType(t)), class: "couche" }, g);
    survol(svg, strate, `${echapper(nomType(t))}<small>${fmt(totaux[t])} ce mois-ci · cliquez un jour pour son bilan</small>`);
    prec = top;
  });
  if (!ordre.length) el("rect", { x: 0, y: bas - 3, width: xs[xs.length - 1] + pas / 2, height: 3, rx: 1.5, fill: "var(--texte-2)", opacity: .25 }, svg);
  g.style.cursor = "default";
  g.addEventListener("click", e => { const r = svg.getBoundingClientRect(); const i = Math.min(faits.length - 1, Math.max(0, Math.floor((e.clientX - r.left) / pas))); jourBilan = faits[i]; ecranVers("bilan"); });
  // repères : les lundis, et aujourd'hui
  faits.forEach((d, i) => {
    if (jourSem(d) === 0 || estAuj(d)) {
      el("text", { x: xs[i], y: bas + 24, "text-anchor": "middle", class: estAuj(d) ? "jour-lbl aujourdhui" : "" }, svg).textContent = estAuj(d) ? "AUJ." : `lun. ${d.getDate()}`;
    }
  });
  for (let j = faits.length + 1; j <= n; j++) el("rect", { x: pas * (j - 1) + pas * .2, y: bas - 3, width: pas * .6, height: 3, rx: 1.5, fill: "var(--texte-2)", opacity: .25 }, svg);
  const total = faits.reduce((a, d) => a + minutes(d), 0), actifs = faits.filter(d => minutes(d) > 0).length;
  let serie = 0; for (let d = AUJ; minutes(d) > 0; d = plusJours(d, -1)) serie++;
  document.getElementById("chiffres").innerHTML = `
    <div class="chiffre"><span>Ce mois-ci</span><b>${fmt(total)}</b><span>${actifs} jour${actifs > 1 ? "s" : ""} de travail sur ${faits.length}</span></div>
    <div class="chiffre"><span>Série en cours</span><b>${serie} jour${serie > 1 ? "s" : ""}</b><span>sans interruption</span></div>
    ${typesListe(faits)}`;
}

// ================= Clavier et boutons =================
document.addEventListener("keydown", e => {
  const ec = document.documentElement.dataset.ecran;
  if (!$("assistant").hidden) {                              // fenêtres de nouvelle session
    if (e.key === "Escape") { e.preventDefault(); if (!menu.hidden) fermerMenu(); else fermerAssistant(); }
    else if (e.key === "Enter" && !e.target.closest(".choix, .menu-applis, .as-carte")) {
      e.preventDefault();
      document.querySelector(".as-etape:not([hidden]) .as-suite")?.click();
    }
    return;
  }
  if (e.target === champTache) {
    if (e.key === "Enter" && (S.etat === "pret" || S.etat === "fin")) { e.preventDefault(); document.querySelector(".actions .principal")?.click(); }
    if (e.key === "Escape") champTache.blur();
    return;
  }
  if (e.key === "Escape" && !menu.hidden) { fermerMenu(); return; }
  if (e.target.tagName === "INPUT" && e.target.type !== "range" && e.target.type !== "checkbox") { if (e.key === "Escape") e.target.blur(); return; }
  if (e.key === "Escape" && (ec === "stats" || ec === "reglages" || ec === "calendrier")) { ecranVers("jour"); return; }
  if (e.key === "Escape" && ec === "projets") { ecranVers("jour"); return; }
  if (e.key === "Escape" && ec === "idees") { ecranVers("jour"); return; }
  if (e.key === "Escape" && ec === "projet") { ecranVers("projets"); return; }
  if (e.key === "Escape" && ec === "journee") { $("retour-journee").click(); return; }
  if (ec === "journee" && e.key === "ArrowLeft") { $("jn-prec").click(); return; }
  if (ec === "journee" && e.key === "ArrowRight") { $("jn-suiv").click(); return; }
  if (ec === "calendrier" && e.key === "ArrowLeft") { $("mois-prec").click(); return; }
  if (ec === "calendrier" && e.key === "ArrowRight") { $("mois-suiv").click(); return; }
  if (e.key === "Escape" && ec === "bilan") { ecranVers(ecranPrec === "bilan" ? "jour" : ecranPrec); return; }
  if (ec === "bilan" && e.key === "ArrowLeft") { document.getElementById("jour-prec").click(); return; }
  if (ec === "bilan" && e.key === "ArrowRight") { document.getElementById("jour-suiv").click(); return; }
  if (ec !== "jour") return;
  if (e.code === "Space" && e.target.tagName !== "BUTTON") { e.preventDefault(); if (S.etat === "focus") aller("pause"); else if (S.etat === "pause") aller("focus"); }
  if (e.key === "Enter" && e.target.tagName !== "BUTTON" && ["fin", "pret", "recre", "relance"].includes(S.etat)) document.querySelector(".actions .principal")?.click();
});
document.getElementById("total").onclick = () => ecranVers("stats");
document.getElementById("retour").onclick = () => ecranVers("jour");
document.getElementById("retour-bilan").onclick = () => ecranVers(ecranPrec === "bilan" ? "jour" : ecranPrec);
document.getElementById("jour-prec").onclick = () => { jourBilan = plusJours(jourBilan, -1); bilan(jourBilan); };
document.getElementById("jour-suiv").onclick = () => { if (jourBilan < AUJ) { jourBilan = plusJours(jourBilan, 1); bilan(jourBilan); } };
document.getElementById("note-jour").addEventListener("input", e => { try { localStorage.setItem("zonma-note-" + cle(jourBilan), e.target.value); } catch (_) {} });
document.getElementById("onglets").onclick = e => { const b = e.target.closest("button"); if (!b) return;
  vueStats = b.dataset.vue; document.querySelectorAll("#onglets button").forEach(x => x.setAttribute("aria-pressed", x === b)); statistiques(); };

// La tâche est gardée d'une séance à l'autre
try { champTache.value = localStorage.getItem("zonma-tache") || ""; } catch (_) {}
champTache.addEventListener("input", () => { try { localStorage.setItem("zonma-tache", champTache.value); } catch (_) {} });

// ================= Réglages =================
// La config vient d'Electron (config.json + réglages enregistrés). Valeurs de secours pour l'aperçu.
let CFG = { theme: "bleu", mode: "auto", cadre: true, dureeMin: 25, pomodoro: false, pomoCycles: 4, pomoPause: 5, delaiMs: 250, pleinEcran: true, survolSansFichier: true,
            largeurBande: 6, attenteLancementMs: 10000, bords: {}, bordsReels: { gauche: true, droite: true, haut: true }, actif: false };
const sombreWindows = matchMedia("(prefers-color-scheme: dark)");

// Couleurs : le thème choisi (rose, jaune, vert, bleu, violet, orange), en clair ou en sombre
function appliquerTheme() {
  const mode = CFG.mode === "auto" ? (sombreWindows.matches ? "sombre" : "clair") : CFG.mode;
  const t = (window.THEMES[CFG.theme] || window.THEMES.bleu)[mode];
  const r = document.documentElement;
  r.dataset.mode = mode;
  r.style.setProperty("--matiere", t.matiere);
  r.style.setProperty("--texte", t.texte);
  r.style.setProperty("--texte-2", t["texte-2"]);
  r.style.setProperty("--a", t.icone);
  r.style.setProperty("--a-fin", t["accent-fin"]);
  r.style.setProperty("--fond", t["fond-1"]);
  PALETTE = paletteDuTheme(t, mode === "sombre");   // le sable suit le thème
  if (grille) { legendes(); texte(); }
  if (r.dataset.ecran === "stats") statistiques();
  if (r.dataset.ecran === "bilan") bilan(jourBilan);
  if (r.dataset.ecran === "calendrier") calendrier();
  if (r.dataset.ecran === "journee") journee();
}
sombreWindows.addEventListener("change", appliquerTheme);

const NOMS_THEMES = { rose: "Rose", jaune: "Jaune", vert: "Vert", bleu: "Bleu", violet: "Violet", orange: "Orange" };
const $ = id => document.getElementById(id);
const REGLAGES_CURSEURS = [
  // id du curseur, clé de config, affichage de la valeur
  ["r-delai", "delaiMs", v => `${v} ms`, "v-delai"],
  ["r-trait", "largeurBande", v => `${v} px`, "v-trait"],
  ["r-attente", "attenteLancementMs", v => `${v / 1000} s`, "v-attente"],
  ["r-duree", "dureeMin", v => `${v} min`, "v-duree"],
];
function afficherReglages() {
  $("pastilles").innerHTML = Object.keys(window.THEMES).map(t => {
    const c = window.THEMES[t].clair;
    return `<button class="pastille" role="radio" data-theme="${t}" aria-checked="${t === CFG.theme}" title="${NOMS_THEMES[t] || t}" aria-label="${NOMS_THEMES[t] || t}"
      style="background:linear-gradient(135deg, ${c["accent-debut"]}, ${c["accent-fin"]})"></button>`;
  }).join("");
  document.querySelectorAll("#modes button").forEach(b => { b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(b.dataset.mode === CFG.mode)); });
  for (const [id, cleCfg, fmtV, sortie] of REGLAGES_CURSEURS) { $(id).value = CFG[cleCfg]; $(sortie).textContent = fmtV(CFG[cleCfg]); }
  $("r-plein").checked = CFG.pleinEcran;
  $("r-cadre").checked = CFG.cadre !== false;
  $("r-survol").checked = CFG.survolSansFichier;
}
async function regler(changements, memo = true) {
  if (memo) memoriser({ type: "reglages", libelle: "réglage", avant: Object.fromEntries(Object.keys(changements).map(k => [k, CFG[k]])), apres: { ...changements } });
  Object.assign(CFG, changements);
  appliquerTheme();
  texte();
  const c = await api.regler(changements);
  if (c) CFG = c;
}
$("pastilles").addEventListener("click", e => { const b = e.target.closest("[data-theme]"); if (!b) return; regler({ theme: b.dataset.theme }).then(afficherReglages); afficherReglages(); });
$("modes").addEventListener("click", e => { const b = e.target.closest("[data-mode]"); if (!b) return; regler({ mode: b.dataset.mode }); CFG.mode = b.dataset.mode; afficherReglages(); });
for (const [id, cleCfg, fmtV, sortie] of REGLAGES_CURSEURS) {
  $(id).addEventListener("input", e => { $(sortie).textContent = fmtV(+e.target.value); });
  $(id).addEventListener("change", e => regler({ [cleCfg]: +e.target.value }));
}
$("r-plein").addEventListener("change", e => regler({ pleinEcran: e.target.checked }));
$("r-cadre").addEventListener("change", e => regler({ cadre: e.target.checked }));
$("r-survol").addEventListener("change", e => regler({ survolSansFichier: e.target.checked }));
$("bouton-reglages").onclick = () => ecranVers("reglages");
$("retour-reglages").onclick = () => ecranVers("jour");

// ================= Préparation de séance : une application par bord =================
const NOMS_BORDS = { gauche: "Bord gauche", haut: "Bord du haut", droite: "Bord droit" };
const FLECHES = { gauche: "←", haut: "↑", droite: "→" };
let bordsChoisis = {};      // bord -> chemin de l'exécutable
let applis = [];            // applications proposées : { chemin, id, nom, c, icone }
const infoDe = chemin => applis.find(a => a.chemin.toLowerCase() === String(chemin).toLowerCase())
  || { chemin, nom: String(chemin).split(/[\\/]/).pop().replace(/\.exe$/i, ""), c: [150, 140, 145] };
const iconeHtml = a => a.icone ? `<img src="${a.icone}" alt="">` : `<i class="pastille-appli" style="background:${rgb(a.c || [150, 140, 145])}"></i>`;

function afficherPreparation() {
  document.querySelectorAll(".emplacement").forEach(el => {
    const bord = el.dataset.bord, chemin = bordsChoisis[bord];
    const a = chemin ? infoDe(chemin) : null;
    el.innerHTML = `<span class="etiq">${NOMS_BORDS[bord]}</span>
      <button class="choix${a ? "" : " vide"}" type="button" data-bord="${bord}" aria-haspopup="menu">
        ${a ? `${iconeHtml(a)}<span>${echapper(a.nom)}</span>` : "<span>+ Choisir</span>"}</button>
      ${CFG.bordsReels && CFG.bordsReels[bord] === false ? `<span class="alerte-bord">Ce bord touche votre autre écran : la souris risque de passer de l'autre côté.</span>` : ""}`;
  });
  afficherResumeBords();
}
function afficherResumeBords() {
  const source = S.etat === "pret" ? bordsChoisis : (CFG.bords || {});
  const lignes = ["gauche", "haut", "droite"].filter(b => source[b]).map(b => `<span>${FLECHES[b]} <b>${echapper(infoDe(source[b]).nom)}</b></span>`);
  $("bords-resume").innerHTML = (lignes.join("") || "<span>Aucune application derrière les bords</span>")
    + `<button type="button" class="modifier-bords" id="modifier-bords">Modifier</button>`;
}
// Pendant une session : « Modifier » rouvre l'espace de travail pour changer les applications des bords.
// Le changement s'applique tout de suite (choisir() relance les bords s'ils sont actifs).
function modifierEspace() {
  bordsChoisis = { ...(CFG.bords || {}) };
  pileEtapes.length = 0;
  $("assistant").hidden = false;
  $("assistant").classList.add("edition");
  montrerEtape("espace", false);
}
$("bords-resume").addEventListener("click", e => { if (e.target.closest("#modifier-bords")) modifierEspace(); });

const menu = $("menu-applis");
let menuBord = null;
function fermerMenu() { if (menu) { menu.hidden = true; menuBord = null; } }
async function ouvrirMenu(bouton) {
  const bord = bouton.dataset.bord;
  if (menuBord === bord) { fermerMenu(); return; }
  menuBord = bord;
  applis = await api.applis();
  const autres = Object.entries(bordsChoisis).filter(([b]) => b !== bord).map(([, c]) => c.toLowerCase());
  menu.innerHTML = applis.filter(a => !autres.includes(a.chemin.toLowerCase())).map(a =>
    `<button role="menuitem" data-chemin="${echapper(a.chemin)}" title="${echapper(a.chemin)}">${iconeHtml(a)}<span>${echapper(a.nom)}</span></button>`).join("")
    + `<hr><button role="menuitem" data-action="parcourir" class="secondaire">Autre application…</button>`
    + (bordsChoisis[bord] ? `<button role="menuitem" data-action="aucune" class="secondaire">Aucune application</button>` : "");
  const r = bouton.getBoundingClientRect(), e = ecran.getBoundingClientRect();
  menu.hidden = false;
  menu.style.left = Math.min(e.width - menu.offsetWidth - 12, Math.max(12, r.left + r.width / 2 - menu.offsetWidth / 2)) + "px";
  menu.style.top = Math.min(e.height - menu.offsetHeight - 12, r.bottom + 8) + "px";
  menu.querySelector("button")?.focus();
}
async function choisir(bord, chemin, memo = true) {
  const avant = { ...bordsChoisis };
  if (chemin) bordsChoisis[bord] = chemin; else delete bordsChoisis[bord];
  if (memo) memoriser({ type: "bords", libelle: `choix du ${NOMS_BORDS[bord].toLowerCase()}`, avant, apres: { ...bordsChoisis } });
  fermerMenu();
  afficherPreparation();
  animer(document.querySelector(`.emplacement[data-bord="${bord}"] .choix`), "apparition");
  // Bords déjà en marche : le changement s'applique tout de suite.
  if (CFG.actif) { const c = await api.seance(bordsChoisis); CFG = c; afficherBords(c.actif); }
}
$("preparation").addEventListener("click", e => { const b = e.target.closest(".choix"); if (b) ouvrirMenu(b); });
menu.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b || !menuBord) return;
  const bord = menuBord;
  if (b.dataset.action === "parcourir") {
    fermerMenu();
    const a = await api.parcourir();
    if (a) { applis.push(a); choisir(bord, a.chemin); }
  } else choisir(bord, b.dataset.action === "aucune" ? null : b.dataset.chemin);
});
document.addEventListener("mousedown", e => { if (!menu.hidden && !menu.contains(e.target) && !e.target.closest(".choix")) fermerMenu(); });

// ================= Bouton des bords actifs =================
const boutonBords = $("bouton-bords");
function afficherBords(actif) {
  CFG.actif = actif;
  boutonBords.setAttribute("aria-pressed", String(actif));
  $("bb-titre").textContent = actif ? "Bords actifs en marche" : "Bords actifs à l'arrêt";
  $("bb-etat").textContent = actif ? "Arrêter" : "Activer";
  boutonBords.title = actif
    ? "Amenez la souris contre un bord pour ouvrir son application. Cliquez pour arrêter."
    : "Cliquez pour que chaque bord de l'écran ouvre son application.";
  afficherResumeBords();
}
boutonBords.onclick = async () => {
  if (!CFG.actif) {
    // Activer : avec les applications choisies (ou celles de la dernière séance)
    const bords = Object.keys(bordsChoisis).length ? bordsChoisis : (CFG.bords || {});
    if (!Object.keys(bords).length) {
      ecranVers("jour");
      if (S.etat !== "pret") return;
      document.querySelector(".choix")?.click();
      return;
    }
    const c = await api.seance(bords); CFG = c; afficherBords(c.actif);
  } else afficherBords(await api.basculer(false));
};
api.surEtat(afficherBords);

// L'en-tête du jour
$("jour").textContent = `${NOMS_JOURS_LONGS[jourSem(AUJ)]} ${AUJ.getDate()}`;

// L'heure, sous la date (Baste n'a pas de « : » : elle est en Chillax)
function afficherHeure() {
  const d = new Date();
  $("heure").textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
afficherHeure();
setInterval(afficherHeure, 5000);

// ================= Calendrier =================
// Un mois sur une grille : chaque jour travaillé montre son temps et ses couches de sable.
let moisCal = new Date(AUJ.getFullYear(), AUJ.getMonth(), 1);
function calendrier() {
  $("cal-titre").textContent = `${sansAccents(MOIS_NOMS[moisCal.getMonth()]).toUpperCase()} ${moisCal.getFullYear()}`;
  $("cal-jours").innerHTML = NOMS_JOURS.map(j => `<span>${j}</span>`).join("");
  const debut = plusJours(moisCal, -jourSem(moisCal));
  const finMois = new Date(moisCal.getFullYear(), moisCal.getMonth() + 1, 0);
  const semaines = Math.ceil((jourSem(moisCal) + finMois.getDate()) / 7);
  const PLEIN = 8 * 60;                                     // 8 h de travail = 70 % de la case
  let html = "";
  for (let i = 0; i < semaines * 7; i++) {
    const d = plusJours(debut, i), futur = d > AUJ, ss = futur ? [] : seances(d), tot = ss.reduce((a, s) => a + s.min, 0);
    const classes = ["cal-case"];
    if (d.getMonth() !== moisCal.getMonth()) classes.push("hors-mois");
    if (estAuj(d)) classes.push("aujourdhui");
    const couches = ss.map(s => `<i style="height:${Math.min(70, s.min / PLEIN * 70)}%;background:${rgb(couleurType(s.type))}"></i>`).join("");
    const nbTaches = lireTaches(d).length;
    const titre = `${JOURS_LONGS[jourSem(d)]} ${d.getDate()} ${MOIS_NOMS[d.getMonth()]}${tot ? ` · ${fmt(tot)} de travail` : ""}${nbTaches ? ` · ${nbTaches} tâche${nbTaches > 1 ? "s" : ""}` : ""}`;
    html += `<button class="${classes.join(" ")}" type="button" data-cle="${cle(d)}" title="${titre}">
      <span class="cal-num">${d.getDate()}</span>${tot ? `<span class="cal-temps">${fmt(tot)}</span>` : ""}${nbTaches ? `<span class="cal-taches">${nbTaches} tâche${nbTaches > 1 ? "s" : ""}</span>` : ""}
      <span class="cal-sable" style="height:100%">${couches}</span></button>`;
  }
  $("cal-grille").innerHTML = html;
}
$("ouvrir-calendrier").onclick = () => { moisCal = new Date(AUJ.getFullYear(), AUJ.getMonth(), 1); ecranVers("calendrier"); };
$("retour-calendrier").onclick = () => ecranVers("jour");
$("mois-prec").onclick = () => { moisCal = new Date(moisCal.getFullYear(), moisCal.getMonth() - 1, 1); calendrier(); };
$("mois-suiv").onclick = () => { moisCal = new Date(moisCal.getFullYear(), moisCal.getMonth() + 1, 1); calendrier(); };
$("mois-auj").onclick = () => { moisCal = new Date(AUJ.getFullYear(), AUJ.getMonth(), 1); calendrier(); };
$("cal-grille").addEventListener("click", e => {
  const b = e.target.closest(".cal-case"); if (!b) return;
  const [a, m, j] = b.dataset.cle.split("-").map(Number);
  jourJn = new Date(a, m - 1, j); tacheChoisie = null; nouvelleDebut = null;
  ecranVers("journee");                                     // l'emploi du temps de ce jour
});

// ================= Journée : emploi du temps =================
// Les tâches prévues d'un jour, sur une colonne d'heures. Clic sur une heure : nouvelle tâche ;
// clic sur une tâche : la modifier. Le travail réel (passages dans les applications) s'affiche
// en fine colonne de sable à côté, pour comparer le prévu et le fait.
const HEURE_DEBUT = 6, HEURE_FIN = 24, PX_HEURE = 56;
const lireTaches = d => { try { return JSON.parse(localStorage.getItem("zonma-taches-" + cle(d))) || []; } catch (_) { return []; } };
const ecrireTaches = (d, l) => { try { localStorage.setItem("zonma-taches-" + cle(d), JSON.stringify(l)); } catch (_) {} };
const hhmmEnMin = hhmm => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const minEnHhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const yDe = min => (min - HEURE_DEBUT * 60) / 60 * PX_HEURE;
let jourJn = AUJ, tacheChoisie = null, nouvelleDebut = null, tacheAnimee = null, sensJour = 0;

function journee(defiler = false) {
  const d = jourJn, prec = plusJours(d, -1), suiv = plusJours(d, 1);
  $("jn-titre").textContent = `${NOMS_JOURS_LONGS[jourSem(d)]} ${d.getDate()} ${sansAccents(MOIS_NOMS[d.getMonth()]).toUpperCase()}`;
  $("jn-prec").textContent = `← ${JOURS_LONGS[jourSem(prec)].slice(0, 3)}. ${prec.getDate()}`;
  $("jn-suiv").textContent = `${JOURS_LONGS[jourSem(suiv)].slice(0, 3)}. ${suiv.getDate()} →`;
  $("jn-bilan").disabled = d > AUJ;
  const taches = lireTaches(d).sort((a, b) => hhmmEnMin(a.debut) - hhmmEnMin(b.debut));

  // la colonne des heures
  let html = "";
  for (let h = HEURE_DEBUT; h < HEURE_FIN; h++) {
    html += `<div class="ligne-heure" style="top:${yDe(h * 60)}px"><span>${String(h).padStart(2, "0")}:00</span></div>`;
    html += `<div class="ligne-heure demi" style="top:${yDe(h * 60 + 30)}px"></div>`;
  }
  if (d <= AUJ) for (const s of seances(d)) {
    html += `<i class="passage-reel" style="top:${yDe(enMin(s.h))}px;height:${Math.max(3, s.min / 60 * PX_HEURE)}px;background:${rgb(couleurType(s.type))}" title="${echapper(nomType(s.type))} · ${s.h} · ${s.min} min"></i>`;
  }
  const placer = (a, b) => `top:${yDe(a) + 1}px;height:${Math.max(24, (Math.max(a + 15, b) - a) / 60 * PX_HEURE - 2)}px`;
  for (const tc of taches) {
    const classes = ["bloc-tache"];
    if (tc.faite) classes.push("faite");
    if (tc.id === tacheChoisie) classes.push("choisie");
    if (tc.id === tacheAnimee) classes.push("apparition");
    html += `<div class="${classes.join(" ")}" role="button" tabindex="0" data-id="${tc.id}" data-debut="${hhmmEnMin(tc.debut)}" data-fin="${hhmmEnMin(tc.fin)}" style="${placer(hhmmEnMin(tc.debut), hhmmEnMin(tc.fin))}"><span class="poignee haut"></span><b class="nom" title="Cliquer pour renommer">${echapper(tc.titre)}</b><small>${tc.debut} – ${tc.fin}</small><span class="poignee bas"></span></div>`;
  }
  // La tâche en train d'être créée apparaît tout de suite, en pointillés, à l'heure cliquée.
  if (!tacheChoisie && nouvelleDebut !== null) {
    html += `<div class="bloc-tache brouillon apparition" id="brouillon" data-debut="${nouvelleDebut}" data-fin="${finNouvelle()}" style="${placer(nouvelleDebut, finNouvelle())}"><span class="poignee haut"></span><b>Nouvelle tâche</b><small>${minEnHhmm(nouvelleDebut)} – ${minEnHhmm(finNouvelle())}</small><span class="poignee bas"></span></div>`;
  }
  if (estAuj(d)) { const n = new Date(); html += `<div class="maintenant" style="top:${yDe(n.getHours() * 60 + n.getMinutes())}px"></div>`; }
  html += `<div class="survol-creneau" id="survol-creneau"><span></span></div>`;   // le créneau sous la souris
  creneauSurvole = null;
  const zone = $("agenda-heures");
  zone.style.height = `${(HEURE_FIN - HEURE_DEBUT) * PX_HEURE}px`;
  const defilement = $("agenda").scrollTop;
  zone.innerHTML = html;
  $("agenda").scrollTop = defilement;

  // la liste à droite
  $("liste-taches").innerHTML = taches.length
    ? taches.map(tc => `<li class="${tc.faite ? "faite" : ""}${tc.id === tacheAnimee ? " apparition" : ""}${tc.id === tacheChoisie ? " choisie" : ""}"><button type="button" data-id="${tc.id}"><span>${tc.debut} – ${tc.fin}</span><b>${echapper(tc.titre)}</b></button></li>`).join("")
    : `<li class="vide">Aucune tâche ce jour-là. Cliquez sur une heure de l'emploi du temps pour placer une tâche d'une heure.</li>`;
  tacheAnimee = null;

  remplirFiche(taches);
  if (sensJour) { animer($("agenda"), sensJour > 0 ? "glisse-gauche" : "glisse-droite"); animer($("jn-titre"), "titre-change"); sensJour = 0; }
  if (defiler) {
    const n = new Date(), cible = estAuj(d) ? n.getHours() * 60 + n.getMinutes() - 60 : (taches[0] ? hhmmEnMin(taches[0].debut) - 30 : 8 * 60);
    $("agenda").scrollTop = Math.max(0, yDe(cible));
  }
}
function remplirFiche(taches = lireTaches(jourJn)) {
  const tc = taches.find(x => x.id === tacheChoisie);
  const brouillon = !tc && nouvelleDebut !== null;
  $("fiche-titre").textContent = tc ? "Modifier la tâche" : "Nouvelle tâche";
  $("fiche-suppr").hidden = !tc && !brouillon;
  $("fiche-suppr").textContent = tc ? "Supprimer" : "Annuler";
  $("fiche").classList.toggle("en-cours", Boolean(tc || brouillon));
  if (tc) {
    $("fiche-nom").value = tc.titre; $("fiche-debut").value = tc.debut; $("fiche-fin").value = tc.fin; $("fiche-faite").checked = !!tc.faite;
  } else {
    const derniere = taches.length ? hhmmEnMin(taches[taches.length - 1].fin) : 9 * 60;
    const debut = nouvelleDebut ?? Math.min(22 * 60, derniere);
    $("fiche-nom").value = ""; $("fiche-debut").value = minEnHhmm(debut); $("fiche-fin").value = minEnHhmm(Math.min(23 * 60 + 59, nouvelleDebut !== null ? finNouvelle() : debut + 60)); $("fiche-faite").checked = false;
  }
}
// Ce qu'on tape dans la fiche se voit en direct sur le bloc (nom, horaires, « faite »).
function majApercu() {
  const bloc = $("brouillon") || document.querySelector(".bloc-tache.choisie");
  if (!bloc) return;
  const debut = $("fiche-debut").value, fin = $("fiche-fin").value;
  bloc.querySelector("b").textContent = $("fiche-nom").value.trim() || (bloc.id === "brouillon" ? "Nouvelle tâche" : "Sans nom");
  if (debut && fin) {
    const a = hhmmEnMin(debut), b = hhmmEnMin(fin);
    bloc.style.top = `${yDe(a) + 1}px`;
    bloc.style.height = `${Math.max(24, (Math.max(a + 15, b) - a) / 60 * PX_HEURE - 2)}px`;
    bloc.querySelector("small").textContent = `${debut} – ${fin}`;
  }
  bloc.classList.toggle("faite", $("fiche-faite").checked);
}
["fiche-nom", "fiche-debut", "fiche-fin", "fiche-faite"].forEach(id => $(id).addEventListener("input", majApercu));
$("fiche-faite").addEventListener("change", majApercu);

// Choisir une tâche la sélectionne (Ctrl+C, Ctrl+X, Suppr agissent sur elle) ; on clique dans
// la fiche pour la modifier. Le champ n'a donc pas le focus, sinon Ctrl+C copierait du texte.
function choisirTache(id) {
  tacheChoisie = id; nouvelleDebut = null;
  journee();
  document.activeElement?.blur();
}
$("agenda").addEventListener("click", e => {
  if (ignorerClic) { ignorerClic = false; return; }
  const bloc = e.target.closest(".bloc-tache:not(.brouillon)");
  if (bloc && e.target.closest(".nom")) { renommerSurPlace(bloc.dataset.id); return; }
  if (bloc) { choisirTache(bloc.dataset.id); return; }
  if (e.target.closest(".brouillon")) { $("fiche-nom").focus(); return; }
  // Clic sur un créneau vide : une tâche d'une heure se pose là, en brouillon ; on règle
  // ensuite son nom et ses horaires dans la fiche à droite.
  const r = $("agenda-heures").getBoundingClientRect(), y = e.clientY - r.top;
  nouvelleDebut = Math.max(HEURE_DEBUT * 60, Math.min(23 * 60, HEURE_DEBUT * 60 + Math.floor(y / PX_HEURE * 2) * 30));
  // une heure, ou moins si la tâche suivante commence avant (pas de chevauchement)
  const suivante = Math.min(23 * 60 + 59, ...autresTaches(null).filter(o => o.debut >= nouvelleDebut + 15).map(o => o.debut));
  if (!libre(autresTaches(null), nouvelleDebut, nouvelleDebut + 15)) { nouvelleDebut = null; signaler("Ce créneau est déjà pris"); journee(); return; }
  nouvelleFin = Math.min(suivante, nouvelleDebut + 60);
  tacheChoisie = null;
  journee();
  onde($("agenda-heures"), e.clientX - r.left, y);
  $("fiche-nom").focus();
});

// Boutons −15 / +15 à côté de l'heure de fin : allonger ou raccourcir la tâche d'un quart d'heure.
$("fiche").addEventListener("click", e => {
  const b = e.target.closest("[data-pas]"); if (!b) return;
  const debut = hhmmEnMin($("fiche-debut").value || "09:00");
  const finActuelle = hhmmEnMin($("fiche-fin").value || minEnHhmm(debut + 60));
  const plafond = Math.min(23 * 60 + 59, ...autresTaches(tacheChoisie).filter(o => o.debut >= debut).map(o => o.debut));
  const nouvelle = Math.max(debut + 15, Math.min(plafond, finActuelle + Number(b.dataset.pas)));
  if (nouvelle === plafond && Number(b.dataset.pas) > 0 && finActuelle >= plafond) signaler("La tâche suivante commence juste après");
  $("fiche-fin").value = minEnHhmm(nouvelle);
  if (!tacheChoisie && nouvelleDebut !== null) nouvelleFin = nouvelle;
  majApercu();
});

// Durée de la nouvelle tâche : une heure par défaut, ajustable dans la fiche à droite.
let nouvelleFin = null;
const finNouvelle = () => nouvelleFin ?? nouvelleDebut + 60;
$("liste-taches").addEventListener("click", e => { const b = e.target.closest("[data-id]"); if (b) choisirTache(b.dataset.id); });

// Survol de l'emploi du temps : le créneau d'une demi-heure sous la souris se colore (tache
// organique, comme les boutons) et annonce l'heure à laquelle un clic ajoutera une tâche.
let creneauSurvole = null;
$("agenda").addEventListener("pointermove", e => {
  const c = $("survol-creneau"); if (!c) return;
  if (geste?.actif || e.target.closest(".bloc-tache")) { c.classList.remove("visible"); creneauSurvole = null; return; }
  const r = $("agenda-heures").getBoundingClientRect(), y = e.clientY - r.top;
  const debut = Math.max(HEURE_DEBUT * 60, Math.min(23 * 60 + 30, HEURE_DEBUT * 60 + Math.floor(y / PX_HEURE * 2) * 30));
  if (debut === creneauSurvole) return;
  creneauSurvole = debut;
  c.style.top = `${yDe(debut) + 1}px`;
  c.style.height = `${PX_HEURE / 2 - 2}px`;
  c.querySelector("span").textContent = `+ ${minEnHhmm(debut)}`;
  c.style.setProperty("--forme", formeHasard());
  c.style.setProperty("--rot", `${hasard(0, 359)}deg`);
  const rc = c.getBoundingClientRect();                    // la tache part de là où est la souris
  c.style.setProperty("--x", `${Math.round((e.clientX - rc.left) / Math.max(1, rc.width) * 100)}%`);
  c.classList.add("visible");
  animer(c, "pousse");
});
$("agenda").addEventListener("pointerleave", () => { $("survol-creneau")?.classList.remove("visible"); creneauSurvole = null; });
$("fiche").addEventListener("submit", e => {
  e.preventDefault();
  const titre = $("fiche-nom").value.trim();
  if (!titre) { $("fiche-nom").focus(); animer($("fiche-nom"), "secoue"); return; }   // nom manquant : le champ tremble
  let debut = $("fiche-debut").value || "09:00", fin = $("fiche-fin").value || "10:00";
  if (hhmmEnMin(fin) <= hhmmEnMin(debut)) fin = minEnHhmm(Math.min(23 * 60 + 59, hhmmEnMin(debut) + 30));
  const taches = lireTaches(jourJn), faite = $("fiche-faite").checked;
  const tc = taches.find(x => x.id === tacheChoisie);
  const gene = autresTaches(tacheChoisie).find(o => hhmmEnMin(debut) < o.fin && o.debut < hhmmEnMin(fin));
  if (gene) {                                                  // pas de chevauchement : on refuse et on dit pourquoi
    animer($("fiche").querySelector(".fiche-heures"), "secoue");
    signaler(`Ce créneau chevauche « ${gene.titre} » (${minEnHhmm(gene.debut)} – ${minEnHhmm(gene.fin)})`);
    return;
  }
  let id = tc && tc.id;
  if (tc) Object.assign(tc, { titre, debut, fin, faite });
  else { id = nouvelId(); taches.push({ id, titre, debut, fin, faite }); }
  modifierTaches(jourJn, taches, tc ? `modification de « ${titre} »` : `ajout de « ${titre} »`);
  tacheChoisie = null; nouvelleDebut = null; tacheAnimee = id;
  journee();
  confirmer($("fiche").querySelector(".fiche-ok"), tc ? "Modifiée ✓" : "Ajoutée ✓");
});
$("fiche-suppr").onclick = () => supprimerTache();
async function supprimerTache(libelle = "suppression") {
  if (tacheChoisie) {
    const id = tacheChoisie, tc = lireTaches(jourJn).find(x => x.id === id);
    document.querySelectorAll(`[data-id="${id}"]`).forEach(el => el.closest("li, .bloc-tache").classList.add("disparition"));
    await new Promise(r => setTimeout(r, 200));                // le bloc s'efface avant de disparaître
    modifierTaches(jourJn, lireTaches(jourJn).filter(x => x.id !== id), `${libelle} de « ${tc ? tc.titre : "la tâche"} »`);
    tacheChoisie = null; nouvelleDebut = null;
    journee();
    if (libelle === "suppression") signaler("Tâche supprimée · Ctrl+Z pour annuler");
  } else {
    $("brouillon")?.classList.add("disparition");
    nouvelleDebut = null;
    setTimeout(journee, 200);
  }
};
$("jn-prec").onclick = () => { jourJn = plusJours(jourJn, -1); tacheChoisie = null; nouvelleDebut = null; sensJour = -1; journee(true); };
$("jn-suiv").onclick = () => { jourJn = plusJours(jourJn, 1); tacheChoisie = null; nouvelleDebut = null; sensJour = 1; journee(true); };
$("jn-bilan").onclick = () => { if (jourJn <= AUJ) { jourBilan = jourJn; ecranVers("bilan"); } };
// L'emploi du temps revient là d'où on l'a ouvert : le calendrier, ou le tableau de bord d'un projet
let retourJournee = "calendrier";
$("retour-journee").onclick = () => {
  if (retourJournee === "projet") { retourJournee = "calendrier"; ecranVers("projet"); return; }
  moisCal = new Date(jourJn.getFullYear(), jourJn.getMonth(), 1); ecranVers("calendrier");
};

// ================= Retour visuel à chaque interaction =================
// Discret, pour rester dans le calme : un léger enfoncement des boutons, un fondu quand une
// tâche apparaît ou disparaît, et la confirmation écrite sur le bouton « Enregistrer ».
function animer(el, classe) {
  if (!el) return;
  el.classList.remove(classe);
  void el.offsetWidth;                                       // relance l'animation même si elle vient de jouer
  el.classList.add(classe);
  el.addEventListener("animationend", () => el.classList.remove(classe), { once: true });
}
function onde(el, x, y) {
  const o = document.createElement("span"), taille = 80;
  o.className = "onde-libre";
  Object.assign(o.style, { width: `${taille}px`, height: `${taille}px`, left: `${x - taille / 2}px`, top: `${y - taille / 2}px` });
  el.appendChild(o);
  o.addEventListener("animationend", () => o.remove(), { once: true });
}
function confirmer(bouton, texte) {
  const avant = bouton.dataset.texte || bouton.textContent;
  bouton.dataset.texte = avant;
  bouton.textContent = texte;
  bouton.classList.add("confirme");
  clearTimeout(bouton._minuteur);
  bouton._minuteur = setTimeout(() => { bouton.textContent = avant; bouton.classList.remove("confirme"); }, 1300);
}
// Survol : la tache de couleur (voir strates.css) prend une forme, une rotation et un point de
// départ un peu différents à chaque fois, pour un effet organique.
const SURVOL_ORGANIQUE = ".bouton-bords, .bouton-reglages, .total, .date-heure, .choix, .actions button, .retour, .nav-mois button, .nav-jours button, .onglets button, .segments button, .cal-case, .pj-carte, .bloc-tache, .liste-taches li button, .menu-applis button, .fiche-ok, .fiche-suppr, .pas-duree";
const hasard = (min, max) => Math.round(min + Math.random() * (max - min));
const formeHasard = () => `${hasard(30, 70)}% ${hasard(30, 70)}% ${hasard(30, 70)}% ${hasard(30, 70)}% / ${hasard(30, 70)}% ${hasard(30, 70)}% ${hasard(30, 70)}% ${hasard(30, 70)}%`;
document.addEventListener("pointerover", e => {
  const el = e.target.closest(SURVOL_ORGANIQUE);
  if (!el || el.contains(e.relatedTarget)) return;            // on était déjà dessus
  el.style.setProperty("--forme", formeHasard());
  el.style.setProperty("--forme2", formeHasard());
  el.style.setProperty("--rot", `${hasard(0, 359)}deg`);
  el.style.setProperty("--x", `${hasard(42, 58)}%`);
  el.style.setProperty("--y", `${hasard(40, 60)}%`);
});

// Chaque bouton s'enfonce très légèrement au clic (et au clavier).
document.addEventListener("pointerdown", e => {
  const b = e.target.closest("button, .interrupteur");
  if (b && !b.disabled && e.button === 0) animer(b, "appuye");
}, true);
document.addEventListener("click", e => { if (e.detail === 0) { const b = e.target.closest("button"); if (b) animer(b, "appuye"); } }, true);
// Mois du calendrier : la grille glisse dans le sens choisi
$("mois-prec").addEventListener("click", () => animer($("cal-grille"), "glisse-droite"));
$("mois-suiv").addEventListener("click", () => animer($("cal-grille"), "glisse-gauche"));
$("mois-auj").addEventListener("click", () => animer($("cal-grille"), "titre-change"));
// Réglages : la valeur affichée rebondit quand on la change


appliquerTheme();
init(); aller("pret");
afficherPreparation();
api.config().then(c => {
  CFG = c;
  bordsChoisis = { ...(c.bords || {}) };
  appliquerTheme(); texte(); afficherBords(c.actif);
  return api.applis();
}).then(l => { applis = l || []; afficherPreparation(); });
api.surApplication(changerAppli);
api.application().then(changerAppli);

// Ouverte seule dans un navigateur (aperçu, sans Electron) : touches 1 à 4 pour simuler
// le changement d'application (1 = ZonMa, 2 = VS Code, 3 = Chrome, 4 = Figma).
function simulation() {
  const applisDemo = [
    { id: "bulle", nom: "ZonMa", c: [217, 86, 126] },
    { id: "code", nom: "VS Code", c: [70, 128, 206], chemin: "C:\\Programmes\\Code.exe" },
    { id: "chrome", nom: "Chrome", c: [236, 196, 84], chemin: "C:\\Programmes\\chrome.exe" },
    { id: "figma", nom: "Figma", c: [236, 120, 96], chemin: "C:\\Programmes\\Figma.exe" },
  ];
  let cfg = null, rappel = () => {};
  addEventListener("keydown", e => { if (e.target.tagName !== "INPUT" && applisDemo[+e.key - 1]) rappel(applisDemo[+e.key - 1]); });
  const copie = () => JSON.parse(JSON.stringify(cfg));
  return {
    config: async () => { cfg ||= { ...CFG, bords: { gauche: applisDemo[1].chemin, haut: applisDemo[2].chemin }, bordsReels: { gauche: true, haut: true, droite: false } }; return copie(); },
    regler: async (ch) => { Object.assign(cfg, ch); return copie(); },
    basculer: async (v) => (cfg.actif = v),
    seance: async (bords) => { cfg.bords = { ...bords }; cfg.actif = Object.keys(bords).length > 0; return copie(); },
    applis: async () => applisDemo.slice(1),
    parcourir: async () => null,
    surEtat: () => {},
    application: async () => applisDemo[0],
    infoSeance: () => {},
    raccourci: async () => "Ctrl + Alt + Z",
    surApplication: (cb) => { rappel = cb; },
    fin: () => {},
  };
}

// ================= Raccourcis : annuler, rétablir, copier, couper, coller =================
// Ctrl+Z / Ctrl+Y (ou Ctrl+Maj+Z) annulent et rétablissent les tâches, les choix de bords et
// les réglages. Dans l'emploi du temps : Ctrl+C, Ctrl+X, Ctrl+V et Suppr sur la tâche choisie
// (ou survolée) ; le collage se fait sur le créneau survolé, sinon juste après la tâche choisie.
// Dans un champ de texte, les raccourcis gardent leur effet habituel sur le texte.
const historique = [], aRefaire = [];
let pressePapier = null, tacheSurvolee = null;
function nouvelId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function memoriser(action) { historique.push(action); if (historique.length > 100) historique.shift(); aRefaire.length = 0; }
function modifierTaches(d, taches, libelle) {
  memoriser({ type: "taches", libelle, cle: cle(d), avant: lireTaches(d), apres: JSON.parse(JSON.stringify(taches)) });
  ecrireTaches(d, taches);
}
function appliquerEtat(a, cote) {
  if (a.type === "taches") {
    try { localStorage.setItem("zonma-taches-" + a.cle, JSON.stringify(a[cote])); } catch (_) {}
    tacheChoisie = null; nouvelleDebut = null;
    const ec = document.documentElement.dataset.ecran;
    if (ec === "journee") journee(); else if (ec === "calendrier") calendrier();
  } else if (a.type === "reglages") {
    regler(a[cote], false);
    if (document.documentElement.dataset.ecran === "reglages") afficherReglages();
  } else if (a.type === "bords") {
    bordsChoisis = { ...a[cote] };
    afficherPreparation();
    if (CFG.actif) api.seance(bordsChoisis).then(c => { CFG = c; afficherBords(c.actif); });
  }
}
function annuler() {
  const a = historique.pop(); if (!a) { signaler("Rien à annuler"); return; }
  appliquerEtat(a, "avant"); aRefaire.push(a); signaler(`Annulé : ${a.libelle}`);
}
function retablir() {
  const a = aRefaire.pop(); if (!a) { signaler("Rien à rétablir"); return; }
  appliquerEtat(a, "apres"); historique.push(a); signaler(`Rétabli : ${a.libelle}`);
}
function tacheVisee() { const id = tacheChoisie || tacheSurvolee; return id ? lireTaches(jourJn).find(x => x.id === id) : null; }
function copier(couper = false) {
  const tc = tacheVisee(); if (!tc) return false;
  pressePapier = { ...tc };
  navigator.clipboard?.writeText(tc.titre).catch(() => {});
  if (couper) { tacheChoisie = tc.id; supprimerTache("coupe"); signaler(`« ${tc.titre} » coupée · Ctrl+V pour coller`); }
  else signaler(`« ${tc.titre} » copiée · Ctrl+V pour coller`);
  return true;
}
function coller() {
  if (!pressePapier) { signaler("Rien à coller : copiez d'abord une tâche (Ctrl+C)"); return; }
  const duree = Math.max(15, hhmmEnMin(pressePapier.fin) - hhmmEnMin(pressePapier.debut));
  const choisie = tacheChoisie && lireTaches(jourJn).find(x => x.id === tacheChoisie);
  let debut = creneauSurvole ?? (choisie ? hhmmEnMin(choisie.fin) : hhmmEnMin(pressePapier.debut));
  debut = Math.min(debut, 23 * 60 + 59 - duree);
  // Pas de chevauchement : on décale après les tâches qui gênent, jusqu'à trouver la place
  const autres = autresTaches(null);
  for (let gene; (gene = autres.find(o => debut < o.fin && o.debut < debut + duree));) debut = gene.fin;
  if (debut + duree > 24 * 60 - 1) { signaler("Plus de place libre ce jour-là pour cette tâche"); return; }
  const taches = lireTaches(jourJn), id = nouvelId();
  taches.push({ ...pressePapier, id, debut: minEnHhmm(debut), fin: minEnHhmm(debut + duree), faite: false });
  modifierTaches(jourJn, taches, `collage de « ${pressePapier.titre} »`);
  tacheChoisie = id; nouvelleDebut = null; tacheAnimee = id;
  journee();
  signaler(`Collée à ${minEnHhmm(debut)}`);
}
// Un petit message discret en bas de l'écran, qui s'efface tout seul
function signaler(texte) {
  let s = document.getElementById("signal");
  if (!s) { s = document.createElement("div"); s.id = "signal"; s.className = "signal"; s.setAttribute("role", "status"); ecran.appendChild(s); }
  s.textContent = texte;
  s.classList.add("visible");
  clearTimeout(s._minuteur);
  s._minuteur = setTimeout(() => s.classList.remove("visible"), 1800);
}
document.addEventListener("pointerover", e => { const b = e.target.closest(".bloc-tache:not(.brouillon)"); tacheSurvolee = b ? b.dataset.id : null; });
const dansChampTexte = el => el && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["range", "checkbox", "button", "submit"].includes(el.type)));
document.addEventListener("keydown", e => {
  const k0 = e.key.toLowerCase(), annulation = (e.ctrlKey || e.metaKey) && (k0 === "z" || k0 === "y");
  if (dansChampTexte(e.target) && !(annulation && !e.target.dataset.modifie)) return;   // le texte garde ses raccourcis habituels
  const ec = document.documentElement.dataset.ecran, mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); annuler(); return; }
  if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); e.stopImmediatePropagation(); retablir(); return; }
  if (ec !== "journee") return;
  if (mod && k === "c") { if (copier()) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
  if (mod && k === "x") { if (copier(true)) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
  if (mod && k === "v") { e.preventDefault(); e.stopImmediatePropagation(); coller(); return; }
  if ((e.key === "Delete" || e.key === "Backspace") && tacheChoisie) { e.preventDefault(); e.stopImmediatePropagation(); supprimerTache(); }
}, true);


// ================= Emploi du temps : déplacer et redimensionner les tâches =================
// • Haut ou bas d'une tâche : on tire la poignée pour avancer le début ou reculer la fin.
// • Le reste de la tâche : on la fait glisser directement, ou on reste appuyé 0,3 s puis on bouge.
//   Ça marche à toute étape : tâche enregistrée, sélectionnée, faite, ou en cours de création.
// Les bords s'aimantent aux débuts et fins des autres tâches (à 10 min près), avec un trait
// de couleur comme ancre. Tout passe par l'historique (Ctrl+Z). Échap annule le geste en cours.
const AIMANT = 10;
let geste = null, ignorerClic = false;
const minuteDe = e => (e.clientY - $("agenda-heures").getBoundingClientRect().top) / PX_HEURE * 60 + HEURE_DEBUT * 60;
const auQuart = m => Math.round(m / 15) * 15;
function ancresAutres(id) {
  const l = [];
  for (const tc of lireTaches(jourJn)) if (tc.id !== id) l.push(hhmmEnMin(tc.debut), hhmmEnMin(tc.fin));
  return l;
}
function aimanter(m, ancres) {
  let meilleure = null;
  for (const a of ancres) if (Math.abs(a - m) <= AIMANT && (meilleure === null || Math.abs(a - m) < Math.abs(meilleure - m))) meilleure = a;
  return meilleure;
}
function montrerAncre(m) {
  let a = $("ancre");
  if (m === null) { a?.remove(); return; }
  if (!a) { a = document.createElement("div"); a.id = "ancre"; a.className = "ancre"; $("agenda-heures").appendChild(a); }
  a.style.top = `${yDe(m)}px`;
}
function poserBloc(el, debut, fin) {
  el.style.top = `${yDe(debut) + 1}px`;
  el.style.height = `${Math.max(24, (fin - debut) / 60 * PX_HEURE - 2)}px`;
  el.querySelector("small").textContent = `${minEnHhmm(debut)} – ${minEnHhmm(fin)}`;
}
function demarrerGeste(g, pointerId) {
  g.actif = true;
  g.el.classList.add("en-geste");
  if (g.type === "deplacer") g.el.classList.add("souleve");
  try { $("agenda").setPointerCapture(pointerId); } catch (_) {}
  $("survol-creneau")?.classList.remove("visible");
}
$("agenda").addEventListener("pointerdown", e => {
  const el = e.target.closest(".bloc-tache");
  if (!el || e.button !== 0 || el.querySelector(".nom[contenteditable]")) return;
  const debut = Number(el.dataset.debut), fin = Number(el.dataset.fin);
  const id = el.id === "brouillon" ? null : el.dataset.id;
  const poignee = e.target.closest(".poignee");
  geste = { el, id, debut, fin, debut0: debut, fin0: fin, x0: e.clientX, y0: e.clientY, prise: minuteDe(e) - debut, ancres: ancresAutres(id), autres: autresTaches(id), actif: false,
            type: poignee ? (poignee.classList.contains("haut") ? "haut" : "bas") : "deplacer", pointerId: e.pointerId };
  e.preventDefault();                                         // pas de sélection de texte pendant le geste
  if (poignee) demarrerGeste(geste, e.pointerId);
  else geste.minuteur = setTimeout(() => { if (geste && !geste.actif) demarrerGeste(geste, geste.pointerId); }, 300);
});
$("agenda").addEventListener("pointermove", e => {
  const g = geste; if (!g) return;
  if (!g.actif) {
    if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 5) return;
    clearTimeout(g.minuteur);
    demarrerGeste(g, e.pointerId);                            // on fait glisser : la tâche suit tout de suite
  }
  e.preventDefault();
  const m = minuteDe(e);
  let ancre = null;
  if (g.type === "bas") {
    let fin = auQuart(m);
    const a = aimanter(m, g.ancres.filter(x => x > g.debut));
    if (a !== null) { fin = a; ancre = a; }
    const plafond = Math.min(24 * 60 - 1, ...g.autres.filter(o => o.debut >= g.debut0).map(o => o.debut));   // pas au-delà de la tâche suivante
    g.fin = Math.max(g.debut + 15, Math.min(plafond, fin));
    if (g.fin === plafond && plafond < 24 * 60 - 1) ancre = plafond;
  } else if (g.type === "haut") {
    let debut = auQuart(m);
    const a = aimanter(m, g.ancres.filter(x => x < g.fin));
    if (a !== null) { debut = a; ancre = a; }
    const plancher = Math.max(HEURE_DEBUT * 60, ...g.autres.filter(o => o.fin <= g.fin0).map(o => o.fin));   // pas avant la tâche précédente
    g.debut = Math.min(g.fin - 15, Math.max(plancher, debut));
    if (g.debut === plancher && plancher > HEURE_DEBUT * 60) ancre = plancher;
  } else {
    const duree = g.fin0 - g.debut0, brut = m - g.prise;
    let debut = auQuart(brut);
    const aD = aimanter(brut, g.ancres), aF = aimanter(brut + duree, g.ancres);
    if (aD !== null && (aF === null || Math.abs(aD - brut) <= Math.abs(aF - brut - duree))) { debut = aD; ancre = aD; }
    else if (aF !== null) { debut = aF - duree; ancre = aF; }
    debut = Math.max(HEURE_DEBUT * 60, Math.min(24 * 60 - 1 - duree, debut));
    // Une autre tâche est sur le chemin : on se colle à elle (avant ou après, le plus proche
    // de la souris) si la place est libre ; sinon la tâche reste à sa dernière place libre.
    const gene = g.autres.find(o => debut < o.fin && o.debut < debut + duree);
    if (gene) {
      const essais = [gene.fin, gene.debut - duree].filter(d => d >= HEURE_DEBUT * 60 && d + duree <= 24 * 60 - 1 && libre(g.autres, d, d + duree))
        .sort((p, q) => Math.abs(p - brut) - Math.abs(q - brut));
      if (essais.length) { debut = essais[0]; ancre = debut === gene.fin ? gene.fin : gene.debut; }
      else debut = g.debut;
    }
    g.debut = debut; g.fin = debut + duree;
  }
  poserBloc(g.el, g.debut, g.fin);
  montrerAncre(ancre);
  const r = $("agenda").getBoundingClientRect();              // près des bords, l'emploi du temps défile
  if (e.clientY < r.top + 28) $("agenda").scrollTop -= 10; else if (e.clientY > r.bottom - 28) $("agenda").scrollTop += 10;
});
function finirGeste(annule = false) {
  const g = geste; if (!g) return;
  geste = null;
  clearTimeout(g.minuteur);
  montrerAncre(null);
  if (!g.actif) return;                                       // simple clic : il sélectionne (ou renomme)
  ignorerClic = true;
  setTimeout(() => { ignorerClic = false; }, 0);
  g.el.classList.remove("souleve", "en-geste");
  if (annule || (g.debut === g.debut0 && g.fin === g.fin0)) { poserBloc(g.el, g.debut0, g.fin0); return; }
  if (!g.id) {                                                // le brouillon : la fiche suit
    nouvelleDebut = g.debut; nouvelleFin = g.fin;
    $("fiche-debut").value = minEnHhmm(g.debut); $("fiche-fin").value = minEnHhmm(g.fin);
    g.el.dataset.debut = g.debut; g.el.dataset.fin = g.fin;
    return;
  }
  const taches = lireTaches(jourJn), tc = taches.find(x => x.id === g.id);
  if (!tc) return;
  tc.debut = minEnHhmm(g.debut); tc.fin = minEnHhmm(g.fin);
  modifierTaches(jourJn, taches, `${g.type === "deplacer" ? "déplacement" : "durée"} de « ${tc.titre} »`);
  journee();
}
$("agenda").addEventListener("pointerup", () => finirGeste());
$("agenda").addEventListener("pointercancel", () => finirGeste(true));
document.addEventListener("keydown", e => { if (e.key === "Escape" && geste?.actif) { e.stopImmediatePropagation(); finirGeste(true); } }, true);
// Au clavier, Entrée sur une tâche la sélectionne
$("agenda").addEventListener("keydown", e => {
  const bloc = e.target.closest?.(".bloc-tache:not(.brouillon)");
  if (bloc && e.target === bloc && e.key === "Enter") { e.preventDefault(); choisirTache(bloc.dataset.id); }
});

// ---- Renommer une tâche directement sur son bloc ----
function renommerSurPlace(id) {
  const bloc = document.querySelector(`.bloc-tache[data-id="${id}"]`); if (!bloc) return;
  const nom = bloc.querySelector(".nom"), avant = nom.textContent;
  nom.contentEditable = "plaintext-only";
  nom.focus();
  const plage = document.createRange(); plage.selectNodeContents(nom);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(plage);
  let fini = false;
  const terminer = (garder) => {
    if (fini) return; fini = true;
    nom.removeAttribute("contenteditable");
    const nouveau = nom.textContent.trim();
    if (!garder || !nouveau || nouveau === avant) { nom.textContent = avant; return; }
    const taches = lireTaches(jourJn), tc = taches.find(x => x.id === id);
    if (!tc) return;
    tc.titre = nouveau;
    modifierTaches(jourJn, taches, `renommage de « ${avant} »`);
    journee();
  };
  nom.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); terminer(true); }
    if (e.key === "Escape") { e.preventDefault(); terminer(false); }
  });
  nom.addEventListener("blur", () => terminer(true), { once: true });
}

// Un champ « modifié » garde Ctrl+Z pour son propre texte ; remis à zéro à chaque focus.
document.addEventListener("focusin", e => { if (dansChampTexte(e.target)) delete e.target.dataset.modifie; });
document.addEventListener("input", e => { if (dansChampTexte(e.target)) e.target.dataset.modifie = "1"; });

// ---- Pas de chevauchement entre tâches ----
// Les autres tâches du jour (sauf celle qu'on modifie), en minutes.
function autresTaches(id) {
  return lireTaches(jourJn).filter(x => x.id !== id).map(x => ({ id: x.id, titre: x.titre, debut: hhmmEnMin(x.debut), fin: hhmmEnMin(x.fin) }));
}
// Le créneau [a, b[ est-il libre ? (deux tâches peuvent se toucher, pas se chevaucher)
function libre(autres, a, b) { return !autres.some(o => a < o.fin && o.debut < b); }

// ================= Pomodoro : réglage dans la préparation de séance =================
// Un interrupteur, puis trois valeurs ajustables (− / +) : nombre de cycles, minutes de travail
// par cycle (la durée de séance), minutes de pause. Enregistré comme les autres réglages.
const POMO = [
  ["pomoCycles", 2, 8, 1, v => `<b>${v}</b> cycles`],
  ["dureeMin", 5, 90, 5, v => `<b>${v}</b> min de travail`],
  ["pomoPause", 3, 30, 1, v => `<b>${v}</b> min de pause`],
];
function afficherPomodoro() {
  $("pomo-details").innerHTML = POMO.map(([cle, min, max, pas, f]) => `
    <span class="pomo-valeur"><button type="button" class="pas-duree" data-pomo="${cle}" data-sens="-1" aria-label="Moins"${CFG[cle] <= min ? " disabled" : ""}>−</button>
    <span>${f(CFG[cle])}</span>
    <button type="button" class="pas-duree" data-pomo="${cle}" data-sens="1" aria-label="Plus"${CFG[cle] >= max ? " disabled" : ""}>+</button></span>`).join("");
}
$("pomo-details").addEventListener("click", e => {
  const b = e.target.closest("[data-pomo]"); if (!b) return;
  const [cle, min, max, pas] = POMO.find(x => x[0] === b.dataset.pomo);
  const v = Math.max(min, Math.min(max, CFG[cle] + pas * Number(b.dataset.sens)));
  if (v !== CFG[cle]) { regler({ [cle]: v }); afficherPomodoro(); afficherDuree(); }
});
afficherPomodoro();
api.config().then(() => afficherPomodoro());

// Le raccourci pour revenir ici, rappelé sous le plan des bords
api.raccourci().then(r => { const el = document.getElementById("rappel-raccourci"); if (el && r) el.innerHTML = `Pendant la séance, <kbd>${r}</kbd> vous ramène ici depuis n'importe quelle application`; });

// ================= Nouvelle session : les petites fenêtres =================
// L'accueil n'a qu'un bouton. Il ouvre une fenêtre : Minuteur (une durée, puis on lance) ou
// Pomodoro (cycles, puis l'espace de travail : une application derrière chaque bord, puis on lance).
const pileEtapes = [];
function montrerEtape(nom, empiler = true) {
  const actuelle = document.querySelector(".as-etape:not([hidden])");
  if (empiler && actuelle) pileEtapes.push(actuelle.dataset.etape);
  document.querySelectorAll(".as-etape").forEach(s => { s.hidden = s.dataset.etape !== nom; });
  if (nom === "minuteur") afficherDuree();
  if (nom === "pomodoro") afficherPomodoro();
  if (nom === "espace") afficherPreparation();
  const champ = document.querySelector(`.as-etape[data-etape="${nom}"] .as-nom`);
  if (champ) { champ.value = champTache.value; }
  document.querySelector(`.as-etape[data-etape="${nom}"] .as-suite, .as-etape[data-etape="${nom}"] .as-carte`)?.focus();
}
function ouvrirAssistant() {
  pileEtapes.length = 0;
  $("assistant").classList.remove("edition");
  $("assistant").hidden = false;
  montrerEtape("type", false);
}
function fermerAssistant() {
  // en modification pendant une session : les bords non actifs gardent quand même le nouveau choix
  if ($("assistant").classList.contains("edition") && !CFG.actif) regler({ bords: { ...bordsChoisis } });
  $("assistant").hidden = true; $("assistant").classList.remove("edition"); fermerMenu();
  afficherResumeBords();
}
function afficherDuree() {
  const v = CFG.dureeMin;
  $("as-duree").innerHTML = `<span class="pomo-valeur"><button type="button" class="pas-duree" data-duree="-5" aria-label="Moins"${v <= 5 ? " disabled" : ""}>−</button>
    <span><b>${v}</b> min de travail</span>
    <button type="button" class="pas-duree" data-duree="5" aria-label="Plus"${v >= 180 ? " disabled" : ""}>+</button></span>`;
}
$("as-duree").addEventListener("click", e => {
  const b = e.target.closest("[data-duree]"); if (!b) return;
  const v = Math.max(5, Math.min(180, CFG.dureeMin + Number(b.dataset.duree)));
  if (v !== CFG.dureeMin) { regler({ dureeMin: v }); afficherDuree(); }
});
$("assistant").addEventListener("click", e => {
  if (e.target === $("assistant")) { fermerAssistant(); return; }          // clic à côté de la fenêtre
  const carte = e.target.closest("[data-type]");
  if (carte) { regler({ pomodoro: carte.dataset.type === "pomodoro" }); montrerEtape(carte.dataset.type); return; }
  if (e.target.closest("[data-retour]")) { montrerEtape(pileEtapes.pop() || "type", false); return; }
  const suite = e.target.closest("[data-suivant]");
  if (suite) { const nom = document.querySelector(".as-etape:not([hidden]) .as-nom"); if (nom) champTache.value = nom.value.trim(); montrerEtape(suite.dataset.suivant); return; }
  if (e.target.closest("[data-lancer]") && $("assistant").classList.contains("edition")) { fermerAssistant(); return; }   // « Terminé »
  if (e.target.closest("[data-lancer]")) {
    const nom = document.querySelector(".as-etape:not([hidden]) .as-nom");
    champTache.value = nom ? nom.value.trim() : champTache.value;
    try { localStorage.setItem("zonma-tache", champTache.value); } catch (_) {}
    fermerAssistant();
    commencer();
  }
});
$("as-fermer").onclick = fermerAssistant;
$("cal-stats").onclick = () => ecranVers("stats");



// ================= Baste sans accents =================
// La police des titres (Baste, version d'essai) n'a pas d'accents : tout texte écrit en Baste les perd,
// y compris ce qui s'affiche après coup (noms de projets, titres des écrans, cartes…).
const EN_BASTE = ".bilan-jour, .stats-titre, svg text.jour-lbl, .jour, .cal-jours span, .cal-num, .as-titre, .pj-nom, .pd-titre, .pd-anneau b, .pd-cal-jours span, .pd-cal-num, .carte-titre";
function retirerAccentsBaste(racine) {
  const zones = racine.nodeType === 1 ? [...(racine.matches(EN_BASTE) ? [racine] : []), ...racine.querySelectorAll(EN_BASTE)] : [];
  if (racine.nodeType === 3 && racine.parentElement?.closest(EN_BASTE)) zones.push(racine.parentElement);
  if (racine.nodeType === 1 && !zones.length && racine.closest?.(EN_BASTE)) zones.push(racine);
  for (const z of zones) {
    const marche = document.createTreeWalker(z, NodeFilter.SHOW_TEXT);
    for (let n = marche.nextNode(); n; n = marche.nextNode()) {
      const s = sansAccents(n.nodeValue);
      if (s !== n.nodeValue) n.nodeValue = s;          // on ne réécrit que si besoin (pas de boucle)
    }
  }
}
retirerAccentsBaste(document.body);
new MutationObserver(ms => { for (const m of ms) { if (m.type === "characterData") retirerAccentsBaste(m.target); else m.addedNodes.forEach(retirerAccentsBaste); } })
  .observe(document.body, { subtree: true, childList: true, characterData: true });
