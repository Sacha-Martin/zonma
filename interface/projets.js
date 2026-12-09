// ================= Projets : bibliothèque et tableau de bord =================
// Chargé après strates.js (il en reprend $, ecranVers, cle, AUJ, plusJours, jourSem…).
// Tout est dans localStorage « zonma-projets » :
//   [{ id, nom, couleur, cree, notes, taches: [{ id, titre, faite, date ("AAAA-MM-JJ" ou ""), faiteLe }] }]
// L'avancement d'un projet est la part de ses tâches cochées.

const lireProjets = () => { try { return JSON.parse(localStorage.getItem("zonma-projets")) || []; } catch (_) { return []; } };
const ecrireProjets = l => { try { localStorage.setItem("zonma-projets", JSON.stringify(l)); return true; } catch (_) { return false; } };
// Les couleurs proposées : l'accent de chacun des thèmes du guide de style
const COULEURS_PROJET = Object.values(window.THEMES || {}).map(t => t.clair["accent-debut"]).filter(Boolean);
const dateDeCle = k => { const [a, m, j] = k.split("-").map(Number); return new Date(a, m - 1, j); };
const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const dateCourte = k => { const d = dateDeCle(k); return estAuj(d) ? "Aujourd'hui" : cle(d) === cle(plusJours(AUJ, 1)) ? "Demain" : `${d.getDate()} ${MOIS_COURTS[d.getMonth()]}${d.getFullYear() !== AUJ.getFullYear() ? " " + d.getFullYear() : ""}`; };
const enRetard = t => !t.faite && t.date && dateDeCle(t.date) < AUJ;
function avancement(p) {
  const total = p.taches.length, faites = p.taches.filter(t => t.faite).length;
  return { total, faites, pourcent: total ? Math.round(faites / total * 100) : 0 };
}
// Tâches à faire d'abord (par échéance, puis dans l'ordre d'ajout), les tâches faites en bas
const trierTaches = l => [...l].sort((a, b) => (a.faite - b.faite) || ((a.date || "9999") < (b.date || "9999") ? -1 : (a.date || "9999") > (b.date || "9999") ? 1 : 0));

let projetId = null, moisProjet = new Date(AUJ.getFullYear(), AUJ.getMonth(), 1), jourFiltre = null, tacheAnimeeProjet = null;
const projetCourant = () => lireProjets().find(p => p.id === projetId);
function modifierProjet(f) {
  const l = lireProjets(), p = l.find(x => x.id === projetId);
  if (!p) return null;
  f(p); ecrireProjets(l);
  return p;
}

// ---------- Bibliothèque ----------
function bibliotheque() {
  const l = lireProjets();
  const enCours = l.filter(p => { const a = avancement(p); return !a.total || a.faites < a.total; }).length;
  $("pj-resume").textContent = l.length ? `${l.length} projet${l.length > 1 ? "s" : ""} · ${enCours} en cours` : "Créez votre premier projet pour suivre ses tâches et son avancement.";
  $("pj-grille").innerHTML = `<button class="pj-carte pj-nouveau" type="button" id="pj-nouveau"><span class="pj-plus">+</span><b>Nouveau projet</b></button>` +
    l.map(p => {
      const a = avancement(p), prochaine = trierTaches(p.taches).find(t => !t.faite && t.date), retard = p.taches.filter(enRetard).length;
      return `<button class="pj-carte" type="button" data-id="${p.id}" style="--pc:${p.couleur}">
        <span class="pj-pastille"></span>
        <b class="pj-nom">${echapper(p.nom)}</b>
        <span class="pj-detail">${a.total ? `${a.faites} / ${a.total} tâche${a.total > 1 ? "s" : ""}` : "Aucune tâche"}${retard ? ` · <em>${retard} en retard</em>` : prochaine ? ` · ${dateCourte(prochaine.date)}` : ""}</span>
        <span class="pj-barre"><i style="width:${a.pourcent}%"></i></span>
        <span class="pj-pourcent">${a.pourcent} %</span>
      </button>`;
    }).join("");
}
// La carte « Projets » de l'écran principal : les projets en cours d'abord, avec leur avancement
function carteProjets() {
  const l = lireProjets().map(p => ({ p, a: avancement(p) }))
    .sort((x, y) => ((x.a.total && x.a.faites === x.a.total) - (y.a.total && y.a.faites === y.a.total)));
  $("mini-projets").innerHTML = l.length ? l.map(({ p, a }) => `<li><button type="button" data-id="${p.id}" style="--pc:${p.couleur}" title="${echapper(p.nom)} · ${a.faites} / ${a.total} tâche${a.total > 1 ? "s" : ""}">
      <span class="point"></span><b>${echapper(p.nom)}</b><small>${a.pourcent} %</small><span class="barre"><i style="width:${a.pourcent}%"></i></span></button></li>`).join("")
    : `<li class="vide">Aucun projet pour l'instant.</li>`;
}
carteProjets();
$("mini-projets").addEventListener("click", e => { const b = e.target.closest("button[data-id]"); if (b) ouvrirProjet(b.dataset.id); });
$("voir-projets").onclick = () => ecranVers("projets");
$("mini-nouveau").onclick = () => creerProjet();
$("retour-projets").onclick = () => ecranVers("jour");
$("pj-grille").addEventListener("click", e => {
  const carte = e.target.closest(".pj-carte"); if (!carte) return;
  if (carte.id === "pj-nouveau") creerProjet();
  else ouvrirProjet(carte.dataset.id);
});
function creerProjet() {
  const l = lireProjets();
  const p = { id: nouvelId(), nom: "Nouveau projet", couleur: COULEURS_PROJET[l.length % COULEURS_PROJET.length] || "#4A55D6", cree: new Date().toISOString(), notes: "", taches: [] };
  l.push(p); ecrireProjets(l);
  ouvrirProjet(p.id, true);
}
function ouvrirProjet(id, renommer = false) {
  projetId = id; jourFiltre = null; moisProjet = new Date(AUJ.getFullYear(), AUJ.getMonth(), 1);
  ecranVers("projet");
  if (renommer) setTimeout(() => { $("pd-nom").focus(); $("pd-nom").select(); }, 50);
  else setTimeout(() => $("pd-nouvelle").focus({ preventScroll: true }), 50);
}

// ---------- Tableau de bord ----------
function tableauProjet() {
  const p = projetCourant();
  if (!p) { ecranVers("projets"); return; }
  document.querySelector(".projet").style.setProperty("--pc", p.couleur);
  if (document.activeElement !== $("pd-nom")) $("pd-nom").value = sansAccents(p.nom);   // Baste n'a pas d'accents
  if (document.activeElement !== $("pd-notes")) $("pd-notes").value = p.notes || "";
  $("pd-couleurs").innerHTML = COULEURS_PROJET.map(c => `<button type="button" role="radio" aria-checked="${c === p.couleur}" aria-label="Couleur ${c}" data-couleur="${c}" style="--c:${c}"></button>`).join("");
  afficherAvancement(p);
  afficherTachesProjet(p);
  afficherCalendrierProjet(p);
}

function afficherAvancement(p) {
  const a = avancement(p), retard = p.taches.filter(enRetard).length;
  const prochaine = trierTaches(p.taches).find(t => !t.faite && t.date);
  const perimetre = 2 * Math.PI * 50;
  $("pd-arc").style.strokeDasharray = `${perimetre}`;
  $("pd-arc").style.strokeDashoffset = `${perimetre * (1 - a.pourcent / 100)}`;
  $("pd-pourcent").textContent = `${a.pourcent} %`;
  $("pd-chiffres").innerHTML = `
    <div class="chiffre"><span>Avancement</span><b>${a.faites} / ${a.total}</b><span>tâche${a.total > 1 ? "s" : ""} faite${a.faites > 1 ? "s" : ""}</span></div>
    <div class="chiffre"><span>Prochaine échéance</span><b class="${prochaine && enRetard(prochaine) ? "retard" : ""}">${prochaine ? dateCourte(prochaine.date) : "—"}</b><span>${prochaine ? echapper(prochaine.titre) : "Aucune date prévue"}</span></div>
    ${retard ? `<div class="chiffre"><span>En retard</span><b class="retard">${retard}</b><span>tâche${retard > 1 ? "s" : ""}</span></div>` : ""}`;
}

function afficherTachesProjet(p) {
  const toutes = trierTaches(p.taches), liste = jourFiltre ? toutes.filter(t => t.date === jourFiltre) : toutes;
  $("pd-filtre").innerHTML = jourFiltre ? `${dateCourte(jourFiltre)} · <button type="button" id="pd-tout">Tout voir</button>` : "";
  $("pd-liste").innerHTML = liste.length ? liste.map(t => `
    <li class="${t.faite ? "faite" : ""}${enRetard(t) ? " retard" : ""}${t.id === tacheAnimeeProjet ? " vient" : ""}" data-id="${t.id}">
      <button type="button" class="pd-coche" role="checkbox" aria-checked="${t.faite}" aria-label="${t.faite ? "Décocher" : "Cocher"} « ${echapper(t.titre)} »"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg></button>
      <input class="pd-tache-nom" type="text" maxlength="100" value="${echapper(t.titre)}" aria-label="Nom de la tâche" data-modifie="1">
      <label class="pd-tache-date${t.date ? "" : " vide"}" title="${t.date ? "Changer l'échéance" : "Ajouter une échéance"}"><span>${t.date ? dateCourte(t.date) : "Date"}</span><input type="date" value="${t.date || ""}" data-modifie="1"></label>
      <button type="button" class="pd-suppr" aria-label="Supprimer la tâche">×</button>
    </li>`).join("")
    : `<li class="vide">${jourFiltre ? "Aucune tâche ce jour-là. Ajoutez-en une : elle prendra cette date." : "Aucune tâche pour l'instant. Écrivez la première au-dessus, puis Entrée."}</li>`;
  tacheAnimeeProjet = null;
}

function afficherCalendrierProjet(p) {
  $("pd-mois").textContent = `${sansAccents(MOIS_NOMS[moisProjet.getMonth()]).toUpperCase()} ${moisProjet.getFullYear()}`;
  $("pd-cal-jours").innerHTML = NOMS_JOURS.map(j => `<span>${j[0]}</span>`).join("");
  const debut = plusJours(moisProjet, -jourSem(moisProjet));
  const finMois = new Date(moisProjet.getFullYear(), moisProjet.getMonth() + 1, 0);
  const semaines = Math.ceil((jourSem(moisProjet) + finMois.getDate()) / 7);
  const parJour = {};
  for (const t of p.taches) if (t.date) (parJour[t.date] ||= []).push(t);
  let html = "";
  for (let i = 0; i < semaines * 7; i++) {
    const d = plusJours(debut, i), k = cle(d), ts = trierTaches(parJour[k] || []);
    const classes = ["pd-cal-case"];
    if (d.getMonth() !== moisProjet.getMonth()) classes.push("hors-mois");
    if (estAuj(d)) classes.push("aujourdhui");
    if (k === jourFiltre) classes.push("choisi");
    if (ts.some(enRetard)) classes.push("retard");
    const titre = `${JOURS_LONGS[jourSem(d)]} ${d.getDate()} ${MOIS_NOMS[d.getMonth()]}${ts.length ? " · " + ts.map(t => (t.faite ? "✓ " : "") + t.titre).join(", ") : ""}`;
    html += `<button class="${classes.join(" ")}" type="button" data-cle="${k}" title="${echapper(titre)}">
      <span class="pd-cal-num">${d.getDate()}</span>
      ${ts.slice(0, 1).map(t => `<span class="pd-puce${t.faite ? " faite" : ""}">${echapper(t.titre)}</span>`).join("")}
      ${ts.length > 1 ? `<span class="pd-plus-de">+${ts.length - 1}</span>` : ""}
    </button>`;
  }
  $("pd-cal-grille").innerHTML = html;
  $("pd-aide").innerHTML = jourFiltre
    ? `Nouvelles tâches datées du jour choisi (${dateCourte(jourFiltre).toLowerCase()}). <button type="button" id="pd-journee">Emploi du temps de ce jour →</button>`
    : "Cliquez sur un jour pour voir ses tâches et en prévoir de nouvelles.";
}

// Nom, couleur, suppression
// Le nom s'affiche sans accents (Baste) ; pendant qu'on l'écrit, on retrouve le vrai nom
$("pd-nom").addEventListener("focus", () => { const p = projetCourant(); if (p) $("pd-nom").value = p.nom; });
$("pd-nom").addEventListener("blur", () => { const p = projetCourant(); if (p) $("pd-nom").value = sansAccents(p.nom); });
$("pd-nom").addEventListener("input", e => modifierProjet(p => { p.nom = e.target.value.trim() || "Sans nom"; }));
$("pd-nom").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("pd-nouvelle").focus(); } });
$("pd-couleurs").addEventListener("click", e => {
  const b = e.target.closest("[data-couleur]"); if (!b) return;
  modifierProjet(p => { p.couleur = b.dataset.couleur; });
  tableauProjet();
});
let confirmerSuppression = null;
$("pd-supprimer").onclick = () => {
  const b = $("pd-supprimer");
  if (!confirmerSuppression) {                       // premier clic : on demande confirmation
    b.textContent = "Cliquez encore pour supprimer définitivement"; b.classList.add("danger");
    confirmerSuppression = setTimeout(() => { b.textContent = "Supprimer le projet"; b.classList.remove("danger"); confirmerSuppression = null; }, 3500);
    return;
  }
  clearTimeout(confirmerSuppression); confirmerSuppression = null;
  b.textContent = "Supprimer le projet"; b.classList.remove("danger");
  ecrireProjets(lireProjets().filter(p => p.id !== projetId));
  projetId = null;
  ecranVers("projets");
};
$("retour-projet").onclick = () => ecranVers("projets");

// Ajouter une tâche
$("pd-ajout").addEventListener("submit", e => {
  e.preventDefault();
  const titre = $("pd-nouvelle").value.trim(); if (!titre) return;
  const t = { id: nouvelId(), titre, faite: false, date: $("pd-date").value || jourFiltre || "", faiteLe: null };
  const p = modifierProjet(p => { p.taches.push(t); });
  tacheAnimeeProjet = t.id;
  $("pd-nouvelle").value = ""; if (!jourFiltre) $("pd-date").value = "";
  tableauProjet();
  $("pd-nouvelle").focus();
});

// Cocher, renommer, dater, supprimer
$("pd-liste").addEventListener("click", e => {
  if (e.target.id === "pd-tout") return;
  const li = e.target.closest("li[data-id]"); if (!li) return;
  if (e.target.closest(".pd-coche")) {
    let faite;
    modifierProjet(p => { const t = p.taches.find(x => x.id === li.dataset.id); t.faite = !t.faite; t.faiteLe = t.faite ? new Date().toISOString() : null; faite = t.faite; });
    li.classList.toggle("faite", faite);                 // l'animation de la coche, puis la liste se réordonne
    li.querySelector(".pd-coche").setAttribute("aria-checked", String(faite));
    const p = projetCourant(); afficherAvancement(p); afficherCalendrierProjet(p);
    setTimeout(() => afficherTachesProjet(projetCourant()), 450);
  } else if (e.target.closest(".pd-suppr")) {
    let titre = "";
    modifierProjet(p => { titre = p.taches.find(x => x.id === li.dataset.id)?.titre || ""; p.taches = p.taches.filter(x => x.id !== li.dataset.id); });
    tableauProjet();
    signaler(`« ${titre} » supprimée`);
  }
});
$("pd-filtre").addEventListener("click", e => { if (e.target.id === "pd-tout") { jourFiltre = null; $("pd-date").value = ""; tableauProjet(); } });
$("pd-liste").addEventListener("change", e => {
  const li = e.target.closest("li[data-id]"); if (!li) return;
  if (e.target.type === "date") { modifierProjet(p => { p.taches.find(x => x.id === li.dataset.id).date = e.target.value; }); tableauProjet(); }
  else if (e.target.classList.contains("pd-tache-nom")) {
    const v = e.target.value.trim();
    if (!v) { e.target.value = projetCourant().taches.find(x => x.id === li.dataset.id).titre; return; }
    modifierProjet(p => { p.taches.find(x => x.id === li.dataset.id).titre = v; });
    const p = projetCourant(); afficherAvancement(p); afficherCalendrierProjet(p);
  }
});
$("pd-liste").addEventListener("keydown", e => {
  if (!e.target.classList.contains("pd-tache-nom")) return;
  if (e.key === "Enter") { e.preventDefault(); e.target.blur(); }
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.target.value = projetCourant().taches.find(x => x.id === e.target.closest("li").dataset.id).titre; e.target.blur(); }
});
// la date s'ouvre au clic sur l'étiquette
$("pd-liste").addEventListener("click", e => { const lab = e.target.closest(".pd-tache-date"); if (lab) { e.preventDefault(); try { lab.querySelector("input").showPicker(); } catch (_) { lab.querySelector("input").focus(); } } });

// Calendrier du projet
$("pd-cal-grille").addEventListener("click", e => {
  const c = e.target.closest(".pd-cal-case"); if (!c) return;
  jourFiltre = jourFiltre === c.dataset.cle ? null : c.dataset.cle;
  $("pd-date").value = jourFiltre || "";
  tableauProjet();
});
$("pd-aide").addEventListener("click", e => {
  if (e.target.id !== "pd-journee") return;
  jourJn = dateDeCle(jourFiltre); tacheChoisie = null; nouvelleDebut = null;
  retourJournee = "projet";
  ecranVers("journee");
  $("retour-journee").innerHTML = "Projet <kbd>Échap</kbd>";
});
$("retour-journee").addEventListener("click", () => { $("retour-journee").innerHTML = "Calendrier <kbd>Échap</kbd>"; });
$("pd-mois-prec").onclick = () => { moisProjet = new Date(moisProjet.getFullYear(), moisProjet.getMonth() - 1, 1); afficherCalendrierProjet(projetCourant()); };
$("pd-mois-suiv").onclick = () => { moisProjet = new Date(moisProjet.getFullYear(), moisProjet.getMonth() + 1, 1); afficherCalendrierProjet(projetCourant()); };
$("pd-mois-auj").onclick = () => { moisProjet = new Date(AUJ.getFullYear(), AUJ.getMonth(), 1); afficherCalendrierProjet(projetCourant()); };

// Notes du projet, enregistrées à chaque frappe
let minuteurNotesProjet = null;
$("pd-notes").addEventListener("input", e => {
  const ok = !!modifierProjet(p => { p.notes = e.target.value; });
  const etat = $("pd-notes-etat");
  etat.textContent = ok ? "Enregistré" : "Non enregistré"; etat.style.opacity = 1;
  clearTimeout(minuteurNotesProjet); minuteurNotesProjet = setTimeout(() => { etat.style.opacity = 0; }, 1500);
});

// Ctrl+Z dans ces champs annule le texte, pas l'emploi du temps
for (const champ of document.querySelectorAll(".projet input, .projet textarea")) champ.dataset.modifie = "1";
