// Génère la-bulle.tokens.json (format Tokens Studio pour Figma).
// Lancer depuis la racine du projet :  node design/figma/generer-tokens.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// ---------- Couleurs de base choisies ----------
const THEMES = {
  rose:   { a: "#D9567E", b: "#F6B8CA", clair: "#F2EAED", sombre: "#2B2528" },
  jaune:  { a: "#D9A21B", b: "#F3D57A", clair: "#F3F0E6", sombre: "#2A2822" },
  vert:   { a: "#4E9A6B", b: "#A8D8B5", clair: "#EBF0EC", sombre: "#232926" },
  bleu:   { a: "#4A55D6", b: "#A9B3FF", clair: "#EAECF3", sombre: "#24262E" },
  violet: { a: "#8A5BD6", b: "#CDB6F5", clair: "#EEEAF3", sombre: "#27242E" },
  orange: { a: "#E06A2F", b: "#F6B98E", clair: "#F3ECE7", sombre: "#2A2522" },
};

// Valeurs validées à la main pour le rose ; les autres thèmes sont dérivés
// avec les mêmes écarts de luminosité.
const ROSE_EXACT = {
  clair:  { matiere: "#F2EAED", ombre: "#DDD1D6", reflet: "#FFFFFF", texte: "#3A2E33", "texte-2": "#6E5F65", icone: "#D2577E",
            "fond-1": "#DCCBD2", "fond-2": "#EEE4E8", "fond-3": "#CFBBC4" },
  sombre: { matiere: "#2B2528", ombre: "#1E1A1C", reflet: "#3A3236", texte: "#F1E6EA", "texte-2": "#B3A3AA", icone: "#F08BAA" },
};

// ---------- Outils couleur (HSL) ----------
const toHsl = hex => {
  let [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > .5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s * 100, l * 100];
};
const toHex = (h, s, l) => {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return "#" + [0, 8, 4].map(n => Math.round(f(n) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
};

function derive(t, mode) {
  const [hA, sA] = toHsl(t.a);
  const [hM, sM, lM] = toHsl(t[mode]);
  if (mode === "clair") return {
    matiere: t.clair, ombre: toHex(hM, sM * .55, lM - 9.2), reflet: "#FFFFFF",
    texte: toHex(hA, 11, 20), "texte-2": toHex(hA, 7, 40), icone: toHex(hA, Math.min(sA, 60), 48),
    "fond-1": toHex(hM, sM * .7, 83), "fond-2": toHex(hM, sM * .8, 91.5), "fond-3": toHex(hM, sM * .6, 77),
  };
  return {
    matiere: t.sombre, ombre: toHex(hM, sM, lM - 4.7), reflet: toHex(hM, sM, lM + 5.3),
    texte: toHex(hA, 30, 92), "texte-2": toHex(hA, 9, 67), icone: toHex(hA, Math.min(sA, 78), 74),
    "fond-1": toHex(hM, sM, 7), "fond-2": toHex(hM, sM, 14), "fond-3": toHex(hM, sM, 6),
  };
}

// ---------- Tokens ----------
const c = v => ({ value: v, type: "color" });
const out = {};

for (const [nom, t] of Object.entries(THEMES)) {
  for (const mode of ["clair", "sombre"]) {
    const v = { ...derive(t, mode), ...(nom === "rose" ? ROSE_EXACT[mode] : {}) };
    out[`${nom}-${mode}`] = {
      couleur: {
        matiere: c(v.matiere), ombre: c(v.ombre), reflet: c(v.reflet),
        texte: c(v.texte), "texte-2": c(v["texte-2"]), icone: c(v.icone),
        "accent-debut": c(t.a), "accent-fin": c(t.b),
        "fond-1": c(v["fond-1"]), "fond-2": c(v["fond-2"]), "fond-3": c(v["fond-3"]),
      },
      degrade: {
        accent: c(`linear-gradient(90deg, ${t.a} 0%, ${t.b} 100%)`),
        fond: c(`linear-gradient(135deg, ${v["fond-1"]} 0%, ${v["fond-2"]} 50%, ${v["fond-3"]} 100%)`),
      },
    };
  }
}

const n = (v, type) => ({ value: String(v), type });
const typo = (fontFamily, fontWeight, fontSize, lineHeight, letterSpacing = "0%", textCase = "none") =>
  ({ value: { fontFamily, fontWeight, fontSize: String(fontSize), lineHeight, letterSpacing, textCase }, type: "typography" });

out.base = {
  rayon: {
    bloc: n(28, "borderRadius"), carte: n(22, "borderRadius"), touche: n(18, "borderRadius"),
    bouton: n(12, "borderRadius"), pilule: n(999, "borderRadius"),
  },
  espace: Object.fromEntries([4, 8, 12, 16, 24, 32, 48, 64].map(x => [String(x), n(x, "spacing")])),
  relief: {
    bosse: { type: "boxShadow", value: [
      { x: "4", y: "4", blur: "8", spread: "0", color: "{couleur.ombre}", type: "dropShadow" },
      { x: "-4", y: "-4", blur: "8", spread: "0", color: "{couleur.reflet}", type: "dropShadow" } ] },
    creux: { type: "boxShadow", value: [
      { x: "2", y: "2", blur: "5", spread: "0", color: "{couleur.ombre}", type: "innerShadow" },
      { x: "-2", y: "-2", blur: "5", spread: "0", color: "{couleur.reflet}", type: "innerShadow" } ] },
  },
  texte: {
    "titre-xl": typo("Baste A TRIAL", "Black", 62, "100%", "1%"),
    "titre-l":  typo("Baste A TRIAL", "Black", 40, "100%", "1%"),
    "titre-m":  typo("Baste A TRIAL", "Black", 28, "110%", "2%"),
    "jour":     typo("Manrope", "SemiBold", 32, "120%"),
    "minuteur": typo("Manrope", "ExtraLight", 64, "100%", "-2%"),
    "corps-l":  typo("Manrope", "Medium", 28, "130%"),
    "corps":    typo("Manrope", "Regular", 16, "150%"),
    "petit":    typo("Manrope", "Medium", 13, "140%"),
    "etiquette": typo("Manrope", "Medium", 13, "140%", "20%", "uppercase"),
  },
};

const ordre = ["base", ...Object.keys(out).filter(k => k !== "base")];
const fichier = { ...Object.fromEntries(ordre.map(k => [k, out[k]])), $metadata: { tokenSetOrder: ordre } };
const dest = join(dirname(fileURLToPath(import.meta.url)), "la-bulle.tokens.json");
writeFileSync(dest, JSON.stringify(fichier, null, 2));
console.log("écrit :", dest, `(${ordre.length} jeux)`);
