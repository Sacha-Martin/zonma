// ================= Musique : lo-fi généré et application de musique =================
// Chargé après strates.js (il en reprend $, api, echapper, iconeHtml, signaler).
// Deux sources dans la carte « Musique » :
//  • Lo-fi ZonMa : de la musique lo-fi composée en direct par le navigateur (Web Audio) — accords
//    jazzy façon piano électrique, basse ronde, batterie feutrée, craquements de vinyle, pluie au
//    choix. Rien n'est téléchargé, aucun fichier audio : chaque morceau est nouveau.
//  • Mon appli : l'application de musique de l'utilisateur (Spotify, Deezer…) pilotée par les
//    touches média de Windows, avec le titre en cours lu dans sa fenêtre.
// Préférences dans localStorage « zonma-musique » : { source, volume, pluie, appli }.

const PREF_MUSIQUE = (() => { try { return { source: "lofi", volume: .6, pluie: false, appli: "", ...JSON.parse(localStorage.getItem("zonma-musique")) }; } catch (_) { return { source: "lofi", volume: .6, pluie: false, appli: "" }; } })();
const garderMusique = () => { try { localStorage.setItem("zonma-musique", JSON.stringify(PREF_MUSIQUE)); } catch (_) {} };

// ---------- Le générateur lo-fi ----------
const ACCORDS = { maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], dom9: [0, 4, 10, 14], m9: [0, 3, 10, 14], maj9: [0, 4, 11, 14], m11: [0, 3, 10, 17] };
const GRILLES = [                                       // [fondamentale MIDI, accord] × 4 mesures
  [[50, "m9"], [43, "dom9"], [48, "maj9"], [45, "m7"]],  // ii – V – I – vi
  [[53, "maj7"], [52, "m7"], [50, "m9"], [48, "maj7"]],
  [[45, "m9"], [50, "m11"], [43, "dom9"], [48, "maj7"]],
  [[51, "maj7"], [50, "m7"], [48, "m9"], [46, "dom9"]],
  [[52, "m7"], [45, "m9"], [50, "m7"], [43, "dom9"]],
  [[48, "maj9"], [52, "m7"], [53, "maj7"], [55, "dom9"]],
];
const MOTS_A = ["Brume", "Pluie", "Thé", "Néons", "Carnet", "Lune", "Vinyle", "Fenêtre", "Ruelle", "Velours", "Café", "Nuage"];
const MOTS_B = ["du matin", "sur la ville", "tiède", "de minuit", "en sourdine", "au ralenti", "d'octobre", "bleu nuit", "près du radiateur", "lointain"];
const auHasard = (a, b) => a + Math.random() * (b - a);
const choisir1 = l => l[Math.floor(Math.random() * l.length)];
const freq = m => 440 * 2 ** ((m - 69) / 12);

class Lofi {
  constructor() { this.ctx = null; this.joue = false; }
  // Le graphe audio n'est créé qu'au premier « play » (les navigateurs l'exigent après un geste)
  preparer() {
    if (this.ctx) return;
    const ctx = this.ctx = new AudioContext();
    this.sortie = ctx.createGain(); this.sortie.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    const chaleur = ctx.createBiquadFilter(); chaleur.type = "lowpass"; chaleur.frequency.value = 3600;
    // « wow » de cassette : un délai très court qui ondule fait légèrement varier la hauteur
    this.wow = ctx.createDelay(.05); this.wow.delayTime.value = .012;
    const lfo = ctx.createOscillator(), prof = ctx.createGain(); lfo.frequency.value = .45; prof.gain.value = .0016;
    lfo.connect(prof).connect(this.wow.delayTime); lfo.start();
    this.bus = ctx.createGain(); this.bus.gain.value = .9;
    this.bus.connect(this.wow).connect(chaleur).connect(comp).connect(this.sortie).connect(ctx.destination);
    // piano électrique : filtré, avec un léger trémolo
    this.busPiano = ctx.createGain(); this.busPiano.gain.value = .26;
    const fp = ctx.createBiquadFilter(); fp.type = "lowpass"; fp.frequency.value = 2000;
    const trem = ctx.createOscillator(), tg = ctx.createGain(); trem.frequency.value = 4.2; tg.gain.value = .07;
    trem.connect(tg).connect(this.busPiano.gain); trem.start();
    this.busPiano.connect(fp).connect(this.bus);
    // mélodie : un peu d'écho
    this.busMelo = ctx.createGain(); this.busMelo.gain.value = .12;
    const echo = ctx.createDelay(1), retour = ctx.createGain(); retour.gain.value = .32;
    this.busMelo.connect(this.bus); this.busMelo.connect(echo); echo.connect(retour).connect(echo); echo.connect(this.bus);
    this.echo = echo;
    // bruits : une seconde de bruit blanc, réutilisée
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.bruit = b;
    // vinyle : souffle + craquements
    const v = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), dv = v.getChannelData(0);
    for (let i = 0; i < dv.length; i++) dv[i] = (Math.random() * 2 - 1) * .015 + (Math.random() < .0004 ? (Math.random() * 2 - 1) * .7 : 0);
    const vinyle = ctx.createBufferSource(); vinyle.buffer = v; vinyle.loop = true;
    const fv = ctx.createBiquadFilter(); fv.type = "bandpass"; fv.frequency.value = 2500; fv.Q.value = .5;
    const gv = ctx.createGain(); gv.gain.value = .5;
    vinyle.connect(fv).connect(gv).connect(this.sortie); vinyle.start();
    // pluie : bruit filtré qui respire lentement
    const pluie = ctx.createBufferSource(); pluie.buffer = b; pluie.loop = true;
    const p1 = ctx.createBiquadFilter(); p1.type = "lowpass"; p1.frequency.value = 1400;
    const p2 = ctx.createBiquadFilter(); p2.type = "highpass"; p2.frequency.value = 300;
    this.gainPluie = ctx.createGain(); this.gainPluie.gain.value = 0;
    const resp = ctx.createOscillator(), rg = ctx.createGain(); resp.frequency.value = .08; rg.gain.value = .03;
    resp.connect(rg).connect(this.gainPluie.gain); resp.start();
    pluie.connect(p1).connect(p2).connect(this.gainPluie).connect(this.sortie); pluie.start();
    this.nouveauMorceau();
  }
  nouveauMorceau() {
    this.bpm = Math.round(auHasard(66, 82));
    this.transpo = Math.round(auHasard(-3, 3));
    this.grille = choisir1(GRILLES);
    this.nom = `${choisir1(MOTS_A)} ${choisir1(MOTS_B)}`;
    this.motif = { kick: choisir1([[0, 10], [0, 7, 10], [0, 9], [0, 3, 10]]), hats: Math.random() < .5 ? 2 : 1 };
    this.pas16 = 0; this.mesure = 0;
    if (this.ctx) { this.prochain = this.ctx.currentTime + .1; this.echo.delayTime.value = 60 / this.bpm * .75; }
  }
  // ---- les instruments ----
  piano(m, t, duree, vel) {
    const ctx = this.ctx, f = freq(m), car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    car.frequency.value = f; mod.frequency.value = f * 2; mg.gain.setValueAtTime(f * 1.2, t); mg.gain.exponentialRampToValueAtTime(f * .05, t + .6);
    mod.connect(mg).connect(car.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + .015); g.gain.exponentialRampToValueAtTime(vel * .35, t + .9);
    g.gain.exponentialRampToValueAtTime(.0001, t + duree);
    car.connect(g).connect(this.busPiano);
    car.start(t); mod.start(t); car.stop(t + duree + .05); mod.stop(t + duree + .05);
  }
  basse(m, t, duree) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = "triangle"; o.frequency.value = freq(m); f.type = "lowpass"; f.frequency.value = 420;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.42, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + duree);
    o.connect(f).connect(g).connect(this.bus); o.start(t); o.stop(t + duree + .05);
  }
  kick(t) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + .14);
    g.gain.setValueAtTime(.8, t); g.gain.exponentialRampToValueAtTime(.0001, t + .38);
    o.connect(g).connect(this.bus); o.start(t); o.stop(t + .4);
  }
  bruitCourt(t, type, fq, q, vel, duree) {
    const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.bruit; f.type = type; f.frequency.value = fq; f.Q.value = q;
    g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(.0001, t + duree);
    s.connect(f).connect(g).connect(this.bus); s.start(t, Math.random()); s.stop(t + duree + .02);
  }
  melodie(m, t) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.value = freq(m);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .7);
    o.connect(g).connect(this.busMelo); o.start(t); o.stop(t + .75);
  }
  // ---- la partition, pas à pas (doubles croches, avec du swing) ----
  jouerPas(t) {
    const p = this.pas16, croche = 60 / this.bpm / 2;
    const [racine, type] = this.grille[this.mesure % 4], r = racine + this.transpo;
    if (p === 0) {                                      // nouvel accord : voicing serré entre 52 et 72
      const notes = ACCORDS[type].map(iv => { let n = r + iv; while (n < 52) n += 12; while (n >= 72) n -= 12; return n; }).sort((a, b) => a - b);
      notes.forEach((n, i) => this.piano(n, t + i * .018 + auHasard(0, .01), croche * 7.5, auHasard(.16, .22)));
      this.basse(r - 12, t, croche * 3.2);
    }
    if (p === 8 && Math.random() < .55) {                // accord rejoué en contretemps, plus doux
      ACCORDS[type].slice(1).forEach((iv, i) => { let n = r + iv; while (n < 52) n += 12; while (n >= 72) n -= 12; this.piano(n, t + i * .02, croche * 3.5, .1); });
    }
    if (p === 10 && Math.random() < .6) this.basse(r - 12 + choisir1([7, 12, 0]), t, croche * 1.8);
    if (this.motif.kick.includes(p)) this.kick(t);
    if (p === 4 || p === 12) { this.bruitCourt(t, "bandpass", 1800, .7, .32, .2); this.bruitCourt(t, "lowpass", 400, .5, .12, .08); }
    if (p % this.motif.hats === 0 && Math.random() < .88) this.bruitCourt(t, "highpass", 7500, .5, auHasard(.04, .08), .05);
    if (p % 2 === 0 && this.mesure % 2 === 1 && Math.random() < .28) {   // mélodie clairsemée, pentatonique sur l'accord
      const gamme = [0, 3, 5, 7, 10, 12, 15].map(iv => r + 12 + iv);
      this.melodie(choisir1(gamme), t);
    }
    this.pas16 = (p + 1) % 16;
    if (this.pas16 === 0) { this.mesure++; if (this.mesure >= 32) this.nouveauMorceau(); }   // un nouveau morceau toutes les 32 mesures
  }
  ordonnancer() {
    const croche16 = 60 / this.bpm / 4;
    while (this.prochain < this.ctx.currentTime + .15) {
      const swing = this.pas16 % 2 === 1 ? croche16 * .18 : 0;
      this.jouerPas(this.prochain + swing);
      this.prochain += croche16;
    }
  }
  async lecture() {
    this.preparer();
    await this.ctx.resume();
    this.prochain = this.ctx.currentTime + .1;
    clearInterval(this.minuteur);
    this.minuteur = setInterval(() => this.ordonnancer(), 25);
    this.joue = true;
    this.reglerVolume(); this.reglerPluie();
  }
  pause() {
    if (!this.ctx) return;
    this.joue = false;
    const t = this.ctx.currentTime;
    this.sortie.gain.cancelScheduledValues(t); this.sortie.gain.setTargetAtTime(0, t, .15);
    setTimeout(() => { if (!this.joue) { clearInterval(this.minuteur); this.ctx.suspend(); } }, 700);
  }
  reglerVolume() { if (this.ctx && this.joue) this.sortie.gain.setTargetAtTime(PREF_MUSIQUE.volume * .9, this.ctx.currentTime, .2); }
  reglerPluie() { if (this.ctx) this.gainPluie.gain.setTargetAtTime(PREF_MUSIQUE.pluie ? .1 : 0, this.ctx.currentTime, .6); }
}
const lofi = new Lofi();

// ---------- La carte ----------
const ICONES_MUSIQUE = {
  lecture: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>`,
  suivant: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6v12l8.5-6zM16 6h2.2v12H16z"/></svg>`,
  precedent: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6v12l-8.5-6zM5.8 6H8v12H5.8z"/></svg>`,
};

function afficherSource() {
  for (const b of document.querySelectorAll("#musique-source button")) b.setAttribute("aria-pressed", String(b.dataset.source === PREF_MUSIQUE.source));
  $("musique-lofi").hidden = PREF_MUSIQUE.source !== "lofi";
  $("musique-appli").hidden = PREF_MUSIQUE.source !== "appli";
  if (PREF_MUSIQUE.source === "appli") rafraichirAppli();
}
function afficherLofi() {
  $("lofi-lecture").innerHTML = lofi.joue ? ICONES_MUSIQUE.pause : ICONES_MUSIQUE.lecture;
  $("lofi-lecture").setAttribute("aria-label", lofi.joue ? "Mettre en pause" : "Lancer le lo-fi");
  $("lofi-nom").textContent = lofi.joue ? lofi.nom : "Lo-fi ZonMa";
  $("lofi-detail").textContent = lofi.joue ? `${lofi.bpm} BPM · composé en direct` : "Composé en direct, sans fin";
  $("carte-musique").classList.toggle("joue", lofi.joue);
  $("lofi-pluie").setAttribute("aria-pressed", String(PREF_MUSIQUE.pluie));
}
$("musique-source").addEventListener("click", e => {
  const b = e.target.closest("button[data-source]"); if (!b) return;
  PREF_MUSIQUE.source = b.dataset.source; garderMusique(); afficherSource();
});
$("lofi-lecture").onclick = async () => { if (lofi.joue) lofi.pause(); else await lofi.lecture(); afficherLofi(); };
$("lofi-suivant").onclick = async () => { lofi.nouveauMorceau(); if (!lofi.joue) await lofi.lecture(); afficherLofi(); };
$("lofi-pluie").onclick = () => { PREF_MUSIQUE.pluie = !PREF_MUSIQUE.pluie; garderMusique(); lofi.reglerPluie(); afficherLofi(); };
$("lofi-volume").value = Math.round(PREF_MUSIQUE.volume * 100);
$("lofi-volume").addEventListener("input", e => { PREF_MUSIQUE.volume = e.target.value / 100; garderMusique(); lofi.reglerVolume(); });
// le morceau change tout seul toutes les 32 mesures : on met le nom à jour
setInterval(() => { if (lofi.joue && $("lofi-nom").textContent !== lofi.nom) afficherLofi(); }, 2000);

// Mon appli : choix, titre en cours, touches média
let infoAppli = null;
async function rafraichirAppli() {
  if (!api?.musiqueInfo) { $("appli-vide").hidden = false; $("appli-choisie").hidden = true; return; }
  infoAppli = PREF_MUSIQUE.appli ? await api.musiqueInfo(PREF_MUSIQUE.appli) : null;
  $("appli-vide").hidden = !!infoAppli; $("appli-choisie").hidden = !infoAppli;
  if (!infoAppli) return;
  $("appli-icone").innerHTML = iconeHtml(infoAppli);
  $("appli-nom").textContent = infoAppli.nom;
  $("appli-morceau").textContent = !infoAppli.ouverte ? "Fermée" : infoAppli.morceau || "Rien en lecture";
  $("appli-morceau").title = infoAppli.morceau || "";
  $("appli-ouvrir").textContent = infoAppli.ouverte ? "Afficher" : "Ouvrir";
}
setInterval(() => { if (PREF_MUSIQUE.source === "appli" && document.documentElement.dataset.ecran === "jour" && document.visibilityState === "visible") rafraichirAppli(); }, 2500);
$("appli-controles").addEventListener("click", async e => {
  const b = e.target.closest("button[data-touche]"); if (!b) return;
  if (b.dataset.touche === "lecture" && lofi.joue) { lofi.pause(); afficherLofi(); }   // pas deux musiques en même temps
  await api.musiqueTouche(b.dataset.touche);
  setTimeout(rafraichirAppli, 700);
});
$("appli-ouvrir").onclick = async () => { await api.musiqueOuvrir(PREF_MUSIQUE.appli); setTimeout(rafraichirAppli, 1500); };

// Le petit menu de choix de l'application (les applications ouvertes et récentes, ou un .exe)
const menuMusique = $("menu-musique");
async function ouvrirMenuMusique(bouton) {
  if (!menuMusique.hidden) { menuMusique.hidden = true; return; }
  // d'abord les applications de musique installées (qu'on peut ouvrir), puis les autres applications
  const [musique, autres] = await Promise.all([api.applisMusique ? api.applisMusique() : [], api.applis()]);
  const dejaLa = new Set(musique.map(a => a.chemin.toLowerCase().split("\\").pop()));
  const nomsLa = new Set(musique.map(a => a.nom.toLowerCase()));
  const reste = autres.filter(a => !dejaLa.has(a.chemin.toLowerCase().split("\\").pop()) && !nomsLa.has(a.nom.toLowerCase()));
  const ligne = a => `<button role="menuitem" data-chemin="${echapper(a.chemin)}" title="${echapper(a.chemin)}">${iconeHtml(a)}<span>${echapper(a.nom)}</span></button>`;
  menuMusique.innerHTML = `<p class="menu-section">Musique</p>`
    + (musique.length ? musique.map(ligne).join("") : `<p class="menu-vide">Aucune application de musique trouvée</p>`)
    + (reste.length ? `<p class="menu-section">Autres applications</p>` + reste.map(ligne).join("") : "")
    + `<hr><button role="menuitem" data-action="parcourir" class="secondaire">Autre application…</button>`
    + (PREF_MUSIQUE.appli ? `<button role="menuitem" data-action="aucune" class="secondaire">Aucune application</button>` : "");
  const r = bouton.getBoundingClientRect();
  menuMusique.hidden = false;
  menuMusique.style.left = `${Math.max(12, r.left)}px`;
  menuMusique.style.top = `${Math.max(12, Math.min(innerHeight - menuMusique.offsetHeight - 12, r.top - menuMusique.offsetHeight - 8))}px`;
  menuMusique.querySelector("button")?.focus();
}
for (const id of ["appli-choisir", "appli-changer"]) $(id).onclick = e => ouvrirMenuMusique(e.currentTarget);
menuMusique.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  let chemin = b.dataset.chemin;
  if (b.dataset.action === "parcourir") { const a = await api.parcourir(); chemin = a?.chemin || (typeof a === "string" ? a : ""); if (!chemin) return; }
  if (b.dataset.action === "aucune") chemin = "";
  PREF_MUSIQUE.appli = chemin; garderMusique();
  menuMusique.hidden = true;
  rafraichirAppli();
});
document.addEventListener("pointerdown", e => { if (!menuMusique.hidden && !e.target.closest("#menu-musique, #appli-choisir, #appli-changer")) menuMusique.hidden = true; });
menuMusique.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); menuMusique.hidden = true; } });

afficherSource();
afficherLofi();
