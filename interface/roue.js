// La roue de dépôt temporaire : un quart de roue autour d'une pastille, dans le coin bas gauche.
// main.js suit le curseur et décide quand elle s'ouvre (survol de la pastille, souris poussée dans le
// coin, fichier glissé dans sa zone) et quand elle se replie ; ici, on ne fait que l'afficher.
// Les fichiers sont éparpillés dans la roue, comme les idées dans le coffre, mais immobiles : chacun reste
// là où on l'a lâché, un peu de travers. Rien n'est copié, ZonMa garde le lien.
// • On ressort un fichier en le glissant vers une application ; clic : l'ouvrir ; × : le retirer.
// • On le relâche ailleurs dans la roue : il change de place.
const MAX = 12, C = 0, R_MIN = 88, R_MAX = 300, ECART = 78;   // C : la pastille est collée dans l'angle
const $ = id => document.getElementById(id);
const corps = document.body;
let fichiers = [], ouverte = false, dernierAjout = null, minuteurPose = null;

const AIDE_VIDE = "Glissez un fichier ici pour le mettre de côté.";
const AIDE_FICHIER = "Glissez-le vers une application · clic pour l'ouvrir · × pour le retirer";
const centre = () => ({ x: C, y: innerHeight - C });
const empreinte = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0) / 4294967296; };

// ---- où poser un fichier : dans le quart de roue, loin de la pastille et des autres fichiers ----
function dedans(x, y) {
  const c = centre(), d = Math.hypot(x - c.x, y - c.y);
  return d >= R_MIN && d <= R_MAX && x >= 46 && x <= innerWidth - 46 && y >= 30 && y <= innerHeight - 30;
}
const libre = (x, y, autres) => autres.every(o => Math.hypot(o.x - x, o.y - y) >= ECART);
function trouverPlace(x, y, autres) {
  if (dedans(x, y) && libre(x, y, autres)) return { x, y };
  for (let r = 10; r < 320; r += 10) {                     // en spirale autour de l'endroit visé
    for (let k = 0; k < 18; k++) {
      const a = k / 18 * Math.PI * 2 + r, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (dedans(px, py) && libre(px, py, autres)) return { x: px, y: py };
    }
  }
  return dedans(x, y) ? { x, y } : placeAuHasard("", autres);
}
function placeAuHasard(graine, autres) {
  const c = centre();
  for (let i = 0; i < 200; i++) {
    const e = graine ? empreinte(graine + i) : Math.random(), f = graine ? empreinte(i + graine) : Math.random();
    const a = (-86 + e * 82) * Math.PI / 180, r = R_MIN + 20 + f * (R_MAX - R_MIN - 40);
    const px = c.x + Math.cos(a) * r, py = c.y + Math.sin(a) * r;
    if (dedans(px, py) && libre(px, py, autres)) return { x: px, y: py };
  }
  return { x: c.x + 150, y: c.y - 150 };
}

function afficher() {
  const c = centre(), poses = [];
  let html = "";
  for (const f of fichiers) {
    // anciens dépôts sans position : une place stable tirée du nom
    const p = Number.isFinite(f.x) && Number.isFinite(f.y) && dedans(f.x, f.y) ? { x: f.x, y: f.y } : placeAuHasard(f.chemin, poses);
    poses.push(p);
    const rot = ((empreinte(f.chemin) - .5) * 16).toFixed(1);
    html += `<button class="fichier${f.chemin === dernierAjout ? " arrive" : ""}" data-chemin="${encodeURIComponent(f.chemin)}" draggable="true"
      title="${f.nom.replace(/"/g, "&quot;")}\n${AIDE_FICHIER}" style="--i:${poses.length};left:${p.x}px;top:${p.y}px;--rot:${rot}deg;--dx:${c.x - p.x}px;--dy:${c.y - p.y}px" aria-label="${f.nom.replace(/"/g, "&quot;")}">
      <span class="icone">${f.icone ? `<img src="${f.icone}" alt="">` : ""}</span><span class="nom">${f.nom.replace(/</g, "&lt;")}</span>
      <span class="retirer" role="button" aria-label="Retirer de la roue">×</span></button>`;
  }
  $("fichiers").innerHTML = html;
  $("compte").textContent = fichiers.length || "";
  corps.classList.toggle("a-fichiers", fichiers.length > 0);
  dernierAjout = null;
  etiquette();
}
// le petit texte d'aide n'apparaît que roue vide (ou pleine) ; chaque fichier porte son nom
function etiquette() {
  $("vide").textContent = fichiers.length >= MAX ? "La roue est pleine : retirez un fichier pour en ajouter." : AIDE_VIDE;
  $("vide").hidden = fichiers.length > 0 && fichiers.length < MAX;
}
async function charger() { fichiers = await window.roue.liste(); afficher(); }

// ---- ouverture / repli (décidés par main.js) ----
window.roue.surEtat(o => {
  ouverte = o;
  clearTimeout(minuteurPose);
  if (o) { charger(); requestAnimationFrame(() => corps.classList.add("ouverte")); minuteurPose = setTimeout(() => corps.classList.add("posee"), 700); }
  else { corps.classList.remove("ouverte", "survol-depot", "posee"); masquerFantome(); etiquette(); }
});
$("pastille").addEventListener("click", () => window.roue.deployer(!ouverte));

// Un fichier glissé approche du coin : la pastille grossit et l'attire
window.roue.surApproche(a => { document.documentElement.style.setProperty("--approche", a); corps.classList.toggle("attire", a > 0); });

// ---- déposer des fichiers : un fantôme montre où ils vont atterrir ----
const fantome = $("fantome");
function montrerFantome(x, y) {
  const autres = poses().filter(p => !p.enMain);
  const p = trouverPlace(x, y, autres);
  fantome.style.left = `${p.x}px`; fantome.style.top = `${p.y}px`; fantome.classList.add("visible");
  return p;
}
function masquerFantome() { fantome.classList.remove("visible"); }
const poses = () => [...document.querySelectorAll(".fichier")].map(el => ({ x: parseFloat(el.style.left), y: parseFloat(el.style.top), enMain: el.classList.contains("souleve") }));
// Ce qu'on accepte : des fichiers de l'Explorateur, mais aussi ceux de VS Code (qui les envoie en
// « codefiles » / « resourceurls » / liens file:///) et de toute appli qui passe des liens vers des fichiers.
const TYPES_FICHIERS = ["Files", "codefiles", "resourceurls", "text/uri-list"];
const porteDesFichiers = dt => TYPES_FICHIERS.some(t => dt.types.includes(t));
const cheminDeLien = u => {
  try {
    const url = new URL(u.trim());
    if (url.protocol !== "file:") return null;
    let c = decodeURIComponent(url.pathname);                 // /c:/Users/…
    if (/^\/[a-zA-Z]:/.test(c)) c = c.slice(1);
    if (url.host) c = `//${url.host}${c}`;                    // partage réseau
    return c.replace(/\//g, "\\");
  } catch (_) { return null; }
};
function cheminsDu(dt) {
  const vus = new Set(), chemins = [];
  const ajouter = c => { if (c && !vus.has(c.toLowerCase())) { vus.add(c.toLowerCase()); chemins.push(c); } };
  for (const f of dt.files) ajouter(window.roue.cheminDe(f));
  try { for (const c of JSON.parse(dt.getData("codefiles") || "[]")) ajouter(c); } catch (_) {}
  try { for (const u of JSON.parse(dt.getData("resourceurls") || "[]")) ajouter(cheminDeLien(u)); } catch (_) {}
  for (const u of (dt.getData("text/uri-list") || "").split(/\r?\n/)) if (u && !u.startsWith("#")) ajouter(cheminDeLien(u));
  return chemins;
}
let profondeur = 0;
document.addEventListener("dragenter", e => {
  if (!porteDesFichiers(e.dataTransfer)) return;
  e.preventDefault(); profondeur++;
  corps.classList.add("survol-depot");
});
document.addEventListener("dragover", e => {
  if (!porteDesFichiers(e.dataTransfer)) return;
  e.preventDefault(); e.dataTransfer.dropEffect = "copy";        // « copie » : accepté partout (rien n'est copié pour autant)
  montrerFantome(e.clientX, e.clientY);
});
document.addEventListener("dragleave", () => {
  profondeur = Math.max(0, profondeur - 1);
  if (!profondeur) { corps.classList.remove("survol-depot"); masquerFantome(); }
});
document.addEventListener("drop", async e => {
  e.preventDefault(); profondeur = 0;
  corps.classList.remove("survol-depot"); masquerFantome();
  const chemins = cheminsDu(e.dataTransfer);
  if (!chemins.length) return;
  // chaque fichier se pose là où on l'a lâché (les suivants juste à côté)
  const enMain = new Set([...document.querySelectorAll(".fichier.souleve")].map(el => decodeURIComponent(el.dataset.chemin).toLowerCase()));
  const autres = poses().filter(p => !p.enMain), elements = [];
  for (const chemin of chemins) {
    const p = trouverPlace(e.clientX, e.clientY, autres);
    autres.push(p);
    elements.push({ chemin, x: Math.round(p.x), y: Math.round(p.y) });
  }
  const r = await window.roue.deposer(elements);
  if (r.ajoutes) dernierAjout = chemins.find(c => !enMain.has(c.toLowerCase())) || null;
  await charger();
  const premier = elements[0], o = document.createElement("i");
  o.className = "onde"; o.style.left = `${premier.x}px`; o.style.top = `${premier.y}px`;
  $("fichiers").appendChild(o); setTimeout(() => o.remove(), 700);
  if (r.ajoutes) rebondir($("compte"));
  if (r.plein) { rebondir($("pastille"), "secoue"); $("vide").hidden = false; $("vide").textContent = "La roue est pleine : retirez un fichier pour en ajouter."; }
});
function rebondir(el, classe = "rebond") { el.classList.remove(classe); void el.offsetWidth; el.classList.add(classe); }

// ---- utiliser un fichier de la roue ----
const fichierDe = el => fichiers.find(f => f.chemin === decodeURIComponent(el.dataset.chemin));
$("fichiers").addEventListener("dragstart", e => {
  const b = e.target.closest(".fichier"); if (!b) return;
  e.preventDefault();
  b.classList.add("souleve"); setTimeout(() => b.classList.remove("souleve"), 1500);
  window.roue.sortir(fichierDe(b).chemin);          // glisser natif de Windows : on le lâche dans n'importe quelle application
});
$("fichiers").addEventListener("click", async e => {
  const b = e.target.closest(".fichier"); if (!b) return;
  const f = fichierDe(b);
  if (e.target.closest(".retirer")) {
    b.classList.add("part");
    await window.roue.retirer(f.chemin);
    setTimeout(charger, 220);
    return;
  }
  rebondir(b.querySelector(".icone"), "ouvre");
  window.roue.ouvrir(f.chemin);
});
$("fichiers").addEventListener("contextmenu", e => {          // clic droit : le montrer dans l'Explorateur
  const b = e.target.closest(".fichier"); if (!b) return;
  e.preventDefault(); window.roue.montrer(fichierDe(b).chemin);
});

// ---- couleurs du thème de ZonMa ----
window.roue.surCouleurs(c => { for (const [k, v] of Object.entries(c || {})) if (v) document.documentElement.style.setProperty(`--${k}`, v); });
window.roue.surMaj(charger);
charger();
