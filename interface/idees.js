// ================= Idées : un coffre où les mots flottent =================
// Chargé après strates.js (il en reprend $, ecranVers, signaler, nouvelId, echapper).
// On écrit une idée dans le champ de la carte « Idées », Entrée : elle part dans le coffre
// (plein écran), où les idées se baladent au hasard, rebondissent sur
// les bords et s'écartent doucement les unes des autres. Dans le coffre, on peut les attraper,
// les lancer, et les jeter dans la corbeille (en les y glissant ou en les y lançant). Tout est dans localStorage « zonma-idees » : [{ id, texte, cree }].

const lireIdees = () => { try { return JSON.parse(localStorage.getItem("zonma-idees")) || []; } catch (_) { return []; } };
const ecrireIdees = l => { try { localStorage.setItem("zonma-idees", JSON.stringify(l)); } catch (_) {} };

// Les anciennes notes (un seul texte) deviennent des idées, une par ligne, une seule fois
try {
  const anciennes = localStorage.getItem("zonma-notes");
  if (anciennes && !localStorage.getItem("zonma-idees")) {
    ecrireIdees(anciennes.split(/\n+/).map(s => s.trim()).filter(Boolean).map(texte => ({ id: nouvelId(), texte, cree: new Date().toISOString() })));
  }
} catch (_) {}

// Un nombre stable tiré du texte : chaque idée garde sa teinte et sa taille d'un lancement à l'autre
const empreinte = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0) / 4294967296; };

// ---------- Un espace où les idées flottent ----------
class Flottoir {
  constructor(boite, { vitesse, grand, ecran, corbeille = null, obstacles = [], jeter = null }) {
    this.boite = boite; this.vitesse = vitesse; this.grand = grand; this.ecran = ecran;
    this.corbeille = corbeille; this.obstacles = obstacles; this.jeter = jeter;
    this.bulles = new Map();           // id -> { el, x, y, vx, vy, w, h, pause, tenue }
    this.dernier = 0;
    requestAnimationFrame(t => this.pas(t));
  }
  visible() { return document.documentElement.dataset.ecran === this.ecran && this.boite.clientWidth > 0; }
  synchroniser(idees, nouvelle = null, depart = null) {
    const W = this.boite.clientWidth || 300, H = this.boite.clientHeight || 200;
    const ids = new Set(idees.map(i => i.id));
    for (const [id, b] of this.bulles) if (!ids.has(id)) { b.el.remove(); this.bulles.delete(id); }
    for (const i of idees) {
      if (this.bulles.has(i.id)) continue;
      const e = empreinte(i.texte), el = document.createElement("div");
      el.className = "idee" + (i.id === nouvelle ? " arrive" : "");
      el.style.setProperty("--dose", `${Math.round(14 + e * 30)}%`);
      if (this.grand) el.style.fontSize = `${Math.round(15 + e * 9 + Math.max(0, 14 - i.texte.length) * .5)}px`;
      el.innerHTML = `<span>${echapper(i.texte)}</span>`;
      el.title = i.texte;
      el.dataset.id = i.id;
      this.boite.appendChild(el);
      const w = el.offsetWidth || 80, h = el.offsetHeight || 28;
      const angle = e * Math.PI * 2, v = this.vitesse * (.6 + empreinte(i.id) * .8);
      const b = { el, w, h, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, pause: false, tenue: null,
                  x: Math.random() * Math.max(1, W - w), y: Math.random() * Math.max(1, H - h) };
      if (i.id === nouvelle && depart) { b.x = Math.min(Math.max(0, depart.x - w / 2), W - w); b.y = Math.min(Math.max(0, depart.y), H - h); b.vy = -Math.abs(b.vy) - this.vitesse; }
      el.addEventListener("pointerenter", () => { b.pause = true; });
      el.addEventListener("pointerleave", () => { b.pause = false; });
      if (this.grand) this.rendreAttrapable(b);
      this.bulles.set(i.id, b);
      el.style.translate = `${b.x}px ${b.y}px`;
    }
  }
  // Coffre : on attrape une idée, on la déplace, et on la lance en la lâchant
  rendreAttrapable(b) {
    b.el.addEventListener("pointerdown", e => {
      if (e.button !== 0 || b.jetee) return;
      e.preventDefault();
      b.el.setPointerCapture(e.pointerId);
      b.tenue = { dx: e.clientX - b.x, dy: e.clientY - b.y, traces: [[e.clientX, e.clientY, performance.now()]] };
      b.el.classList.add("tenue");
    });
    b.el.addEventListener("pointermove", e => {
      if (!b.tenue) return;
      b.x = e.clientX - b.tenue.dx; b.y = e.clientY - b.tenue.dy;
      b.tenue.traces.push([e.clientX, e.clientY, performance.now()]);
      if (b.tenue.traces.length > 6) b.tenue.traces.shift();
      this.corbeille?.classList.toggle("ouverte", this.dansCorbeille(b));
    });
    const lacher = () => {
      if (!b.tenue) return;
      if (this.dansCorbeille(b)) { b.tenue = null; b.el.classList.remove("tenue"); this.avaler(b); return; }   // lâchée sur la corbeille
      const tr = b.tenue.traces, a = tr[0], z = tr[tr.length - 1], dt = Math.max(16, z[2] - a[2]) / 1000;
      const max = this.vitesse * 45;
      b.vx = Math.max(-max, Math.min(max, (z[0] - a[0]) / dt));
      b.vy = Math.max(-max, Math.min(max, (z[1] - a[1]) / dt));
      if (Math.hypot(b.vx, b.vy) < this.vitesse * .5) { const ang = Math.random() * Math.PI * 2; b.vx = Math.cos(ang) * this.vitesse; b.vy = Math.sin(ang) * this.vitesse; }
      b.lancee = Math.hypot(b.vx, b.vy) > this.vitesse * 3;   // lancée : elle peut finir dans la corbeille
      b.tenue = null; b.pause = false;
      b.el.classList.remove("tenue");
      this.corbeille?.classList.remove("ouverte");
    };
    b.el.addEventListener("pointerup", lacher);
    b.el.addEventListener("pointercancel", lacher);
  }
  // Rectangles des éléments posés dans l'espace, dans les coordonnées de la boîte
  rectDans(el) {
    const r = el.getBoundingClientRect(), o = this.boite.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  }
  dansCorbeille(b) {
    if (!this.corbeille) return false;
    const c = this.rectDans(this.corbeille), cx = b.x + b.w / 2, cy = b.y + b.h / 2, m = 18;
    return cx > c.x - m && cx < c.x + c.w + m && cy > c.y - m && cy < c.y + c.h + m;
  }
  // L'idée tombe dans la corbeille : elle rétrécit vers son centre, puis disparaît
  avaler(b) {
    b.jetee = true;
    const c = this.rectDans(this.corbeille);
    b.x = c.x + c.w / 2 - b.w / 2; b.y = c.y + c.h / 2 - b.h / 2;
    b.el.style.translate = `${b.x}px ${b.y}px`;
    b.el.classList.add("avalee");
    this.corbeille.classList.add("ouverte", "mange");
    setTimeout(() => this.corbeille.classList.remove("ouverte", "mange"), 450);
    this.jeter?.(b.el.dataset.id);
  }
  pas(t) {
    requestAnimationFrame(tt => this.pas(tt));
    const dt = Math.min(.05, (t - (this.dernier || t)) / 1000); this.dernier = t;
    if (!this.visible() || !dt) return;
    const W = this.boite.clientWidth, H = this.boite.clientHeight, liste = [...this.bulles.values()].filter(b => !b.jetee);
    const murs = this.obstacles.map(el => this.rectDans(el));
    const murCorbeille = this.corbeille ? this.rectDans(this.corbeille) : null;
    for (const b of liste) {
      b.w = b.el.offsetWidth; b.h = b.el.offsetHeight;
      if (b.tenue) continue;
      // une petite dérive au hasard, et la vitesse revient peu à peu vers l'allure de croisière
      const ang = Math.atan2(b.vy, b.vx) + (Math.random() - .5) * 1.2 * dt;
      let v = Math.hypot(b.vx, b.vy); v += (this.vitesse - v) * Math.min(1, dt * (b.lancee ? .55 : .8));
      let dir = b.lancee ? Math.atan2(b.vy, b.vx) : ang;
      // lancée à peu près vers la corbeille : elle s'y oriente un peu, pour que le geste soit facile
      if (b.lancee && this.corbeille) {
        const c = this.rectDans(this.corbeille), vise = Math.atan2(c.y + c.h / 2 - (b.y + b.h / 2), c.x + c.w / 2 - (b.x + b.w / 2));
        const ecart = Math.atan2(Math.sin(vise - dir), Math.cos(vise - dir));
        if (Math.abs(ecart) < .6) dir += Math.sign(ecart) * Math.min(Math.abs(ecart), 2.5 * dt);
      }
      b.vx = Math.cos(dir) * v; b.vy = Math.sin(dir) * v;
    }
    // les idées qui se chevauchent s'écartent doucement
    for (let i = 0; i < liste.length; i++) for (let j = i + 1; j < liste.length; j++) {
      const a = liste[i], c = liste[j];
      const dx = (c.x + c.w / 2) - (a.x + a.w / 2), dy = (c.y + c.h / 2) - (a.y + a.h / 2);
      const ox = (a.w + c.w) / 2 + 6 - Math.abs(dx), oy = (a.h + c.h) / 2 + 6 - Math.abs(dy);
      if (ox > 0 && oy > 0) {
        const f = 90 * dt, sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
        if (ox < oy * 2) { a.vx -= sx * f; c.vx += sx * f; } else { a.vy -= sy * f; c.vy += sy * f; }
      }
    }
    for (const b of liste) {
      if (!b.pause && !b.tenue) { b.x += b.vx * dt; b.y += b.vy * dt; }
      // rebond sur les bords
      if (b.x < 0) { b.x = 0; b.vx = Math.abs(b.vx); } else if (b.x > W - b.w) { b.x = Math.max(0, W - b.w); b.vx = -Math.abs(b.vx); }
      if (b.y < 0) { b.y = 0; b.vy = Math.abs(b.vy); } else if (b.y > H - b.h) { b.y = Math.max(0, H - b.h); b.vy = -Math.abs(b.vy); }
      if (b.lancee && Math.hypot(b.vx, b.vy) < this.vitesse * 1.6) b.lancee = false;
      if (!b.tenue && b.lancee && this.dansCorbeille(b)) { this.avaler(b); continue; }   // lancée dans la corbeille
      // les idées qui dérivent rebondissent sur le champ et sur la corbeille
      if (!b.tenue) for (const m of b.lancee || !murCorbeille ? murs : [...murs, murCorbeille]) {   // lancée : la corbeille l'avale au lieu de la renvoyer
        const ox = Math.min(b.x + b.w, m.x + m.w) - Math.max(b.x, m.x), oy = Math.min(b.y + b.h, m.y + m.h) - Math.max(b.y, m.y);
        if (ox <= 0 || oy <= 0) continue;
        if (ox < oy) { const g = b.x + b.w / 2 < m.x + m.w / 2; b.x += g ? -ox : ox; b.vx = g ? -Math.abs(b.vx) : Math.abs(b.vx); }
        else { const h = b.y + b.h / 2 < m.y + m.h / 2; b.y += h ? -oy : oy; b.vy = h ? -Math.abs(b.vy) : Math.abs(b.vy); }
      }
      b.el.style.translate = `${b.x}px ${b.y}px`;
    }
  }
}

// La corbeille : une idée qu'on y lâche ou qu'on y lance est supprimée (Ctrl+Z la fait revenir)
const corbeille = [];                                // les idées jetées, la dernière à la fin
function jeterIdee(id) {
  const l = lireIdees(), i = l.find(x => x.id === id); if (!i) return;
  corbeille.push(i);
  ecrireIdees(l.filter(x => x.id !== id));
  setTimeout(() => afficherIdees(), 450);
  $("corbeille").dataset.nombre = corbeille.length;
  signaler(`« ${i.texte.length > 30 ? i.texte.slice(0, 30) + "…" : i.texte} » à la corbeille · Ctrl+Z pour la récupérer`);
}
const flottoirCoffre = new Flottoir($("idees-coffre"), { vitesse: 26, grand: true, ecran: "idees",
  corbeille: $("corbeille"), obstacles: [$("coffre-pied")], jeter: jeterIdee });
// Ctrl+Z dans le coffre (hors d'un texte en cours) : la dernière idée jetée revient
addEventListener("keydown", e => {
  if (document.documentElement.dataset.ecran !== "idees" || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z" || e.shiftKey) return;
  if (e.target.tagName === "INPUT" && e.target.value) return;          // le champ garde son annulation
  e.preventDefault(); e.stopImmediatePropagation();
  const i = corbeille.pop(); if (!i) return;
  const l = lireIdees(); l.push(i); ecrireIdees(l);
  $("corbeille").dataset.nombre = corbeille.length || "";
  afficherIdees(i.id, $("corbeille"));
  signaler(`« ${i.texte.length > 30 ? i.texte.slice(0, 30) + "…" : i.texte} » est revenue`);
}, true);

function afficherIdees(nouvelle = null, depuis = null) {
  const l = lireIdees();
  for (const f of [flottoirCoffre]) {
    let depart = null;
    if (depuis && f.visible()) { const r = f.boite.getBoundingClientRect(), s = depuis.getBoundingClientRect(); depart = { x: s.left + s.width / 2 - r.left, y: Math.max(0, s.top - r.top - 60) }; }
    f.synchroniser(l, nouvelle, depart);
  }
  $("idees-compte").textContent = l.length ? `${l.length} idée${l.length > 1 ? "s" : ""}` : "";
  $("coffre-vide").hidden = l.length > 0;
  $("coffre-compte").textContent = l.length ? `${l.length} idée${l.length > 1 ? "s" : ""} dans le coffre` : "Le coffre est vide";
}

// Écrire une idée : Entrée l'envoie flotter
function brancherChamp(champ) {
  champ.dataset.modifie = "1";                       // Ctrl+Z annule le texte, pas l'emploi du temps
  champ.addEventListener("keydown", e => {
    e.stopPropagation();                             // Espace ne met pas la séance en pause
    if (e.key === "Escape") { e.preventDefault(); champ.blur(); if (champ.id === "coffre-champ") ecranVers("jour"); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const texte = champ.value.trim(); if (!texte) return;
    const idee = { id: nouvelId(), texte, cree: new Date().toISOString() };
    const l = lireIdees(); l.push(idee); ecrireIdees(l);
    champ.value = "";
    afficherIdees(idee.id, champ);
    if (champ.id === "idees-champ") {                 // depuis la carte : l'idée part au coffre, sans s'afficher ici
      const p = $("idees-envoi"); p.textContent = "Envoyée dans le coffre"; p.classList.remove("visible"); void p.offsetWidth; p.classList.add("visible");
    }
  });
}
brancherChamp($("idees-champ"));
brancherChamp($("coffre-champ"));

// Ouvrir le coffre : depuis le lien de la carte
const ouvrirCoffre = () => { ecranVers("idees"); setTimeout(() => { afficherIdees(); $("coffre-champ").focus(); }, 60); };
$("ouvrir-coffre").onclick = ouvrirCoffre;
$("retour-idees").onclick = () => ecranVers("jour");

// Ctrl+N : écrire une idée, depuis l'écran principal
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "n" && $("assistant").hidden) {
    const ec = document.documentElement.dataset.ecran;
    if (ec !== "jour" && ec !== "idees") return;
    e.preventDefault(); e.stopImmediatePropagation();
    $(ec === "idees" ? "coffre-champ" : "idees-champ").focus();
  }
}, true);

// La taille des espaces change (fenêtre redimensionnée, écran qui change) : on garde les idées dedans
addEventListener("resize", () => afficherIdees());
afficherIdees();
