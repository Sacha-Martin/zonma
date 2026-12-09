# ZonMa — bureau sans distraction

Application de bureau Windows (Electron + koffi pour les appels Win32). L'écran principal n'a
qu'un bouton, **Commencer une session**, qui ouvre de petites fenêtres de paramétrage :

- **Minuteur** : une durée de travail, et c'est tout.
- **Pomodoro** : des cycles de travail et de pause, puis l'**espace de travail** : une
  application derrière chaque bord de l'écran (gauche, haut, droite).

Pendant la session, dès que vous travaillez dans une autre application, son sable tombe dans
ZonMa, aux couleurs du thème : chaque passage forme une couche. Les journées sont enregistrées
pour le calendrier (clic sur la date), l'emploi du temps de chaque jour, le bilan et les statistiques.

À gauche de l'écran, sous la date, deux cartes restent toujours sous la main, même pendant une
session : **Idées** et **Projets** (les projets en cours avec leur avancement ; un clic ouvre le projet).

**Idées** fonctionne comme un brainstorming : on écrit un mot ou une idée dans le champ (**Ctrl + N**),
Entrée, et elle part dans le coffre (la carte ne montre que le champ). « Le coffre » ouvre le **coffre à idées** en plein écran :
toutes les idées s'y baladent au hasard ; on peut en écrire d'autres, en attraper une pour la lancer,
la survoler pour l'arrêter. Pour supprimer une idée, on la glisse ou on la **lance dans la corbeille**
(en bas à droite) ; **Ctrl + Z** fait revenir la dernière idée jetée.

La carte **Musique** a deux sources :
- **Lo-fi** : de la musique lo-fi composée en direct par ZonMa (Web Audio, aucun fichier ni connexion) :
  accords jazzy, basse, batterie feutrée, craquements de vinyle, et la pluie en option. Un nouveau
  morceau toutes les 32 mesures, ou tout de suite avec le bouton suivant.
- **Mon appli** : l'application de musique choisie (Spotify, Deezer, un navigateur…), pilotée par les
  touches média de Windows (précédent, lecture/pause, suivant), avec le titre en cours lu dans sa fenêtre.

« Tout voir » ouvre la **bibliothèque de projets** : une carte par projet, avec son avancement.
Chaque projet a son **tableau de bord** sur un seul écran : tâches à cocher (avec une échéance
facultative), pourcentage d'avancement (part des tâches cochées), calendrier du mois avec les
échéances (un clic sur un jour filtre ses tâches et date les nouvelles ; un lien ouvre l'emploi du
temps de ce jour) et notes propres au projet. Nom et couleur se changent directement en haut.

## La roue (dépôt temporaire)

Dans l'angle bas gauche de l'écran principal, un petit quart de cercle discret reste au-dessus de
tout, tant que ZonMa est ouvert. Arrêtez la souris dessus un instant (avec ou sans fichier en main) : elle
se déploie en quart de roue. Un simple passage, ou un glisser près du coin dans une autre application, ne l'ouvre pas. Lâchez un ou plusieurs fichiers ou dossiers (depuis l'Explorateur, VS Code, etc.)
n'importe où dans la roue : ils restent là où vous les avez lâchés, éparpillés comme les idées du
coffre mais immobiles (12 au plus). ZonMa ne copie rien, il garde le lien (dans `roue.json`), jusqu'à
ce que vous le retiriez, même après un redémarrage. Pour reprendre un fichier, **glissez-le de la roue
vers n'importe quelle application** ; relâché dans la roue, il change de place ; un clic l'ouvre, un
clic droit le montre dans l'Explorateur, × le retire. Un fichier supprimé entre-temps disparaît.

## Les bords (session Pomodoro)

- ZonMa réserve un **cadre** autour de l'écran principal, comme la barre des tâches : les
  applications s'agrandissent à l'intérieur, et les bords ne font jamais partie de leur écran.
- Pendant qu'il se pose (ou se retire), un **voile de chargement** couvre l'écran une seconde :
  les fenêtres se décalent derrière, sans donner l'impression d'un bug.
- Laissez la souris sur un bord du cadre environ 0,25 s, avec ou sans fichier glissé :
  **l'application de ce bord arrive devant**, en plein écran (elle se lance si elle est fermée).
- Il n'y a pas de « retour » : on passe d'une application à l'autre par les bords, et
  **Ctrl + Alt + Z** ramène ZonMa depuis n'importe où. Une petite fenêtre en bas à droite le
  rappelle pendant toute la session (tâche, temps restant ; un clic dessus ramène aussi ZonMa).
- Après un déclenchement, un bord ne réagit plus tant que la souris ne s'en est pas éloignée.
- À la fin de la session (ou en fermant ZonMa), le cadre est retiré et l'espace rendu à Windows.

Sans cadre (option dans les réglages), les bords sont des bandes invisibles de quelques pixels
qui laissent passer les clics.

## Lancer

```powershell
npm install
npm start
```

Le terminal affiche le journal (heure à la milliseconde) : bord détecté, application amenée,
placement du cadre. Pour arrêter : `Ctrl+C` dans le terminal, ou fermez la fenêtre.
Une seule instance tourne à la fois.

Regarder l'interface dans un navigateur, sans Electron (touches 1 à 4 pour simuler l'application
au premier plan, `?vitesse=200` pour accélérer le temps) :

```powershell
node outils/apercu.js
```

Autres commandes :

```powershell
npm run diagnostic
```

```powershell
npm run icone
```

(`diagnostic` vérifie les appels Windows sans rien modifier ; `icone` refait l'icône à partir de
`design/figma/Icone.svg`.)

## Réglages

Tout se règle dans la fenêtre (roue dentée en haut à droite) : couleur (les six thèmes du guide de
style, en clair, en sombre ou comme Windows), cadre, temps avant de changer de fenêtre, plein écran,
souris seule, épaisseur du trait, attente au lancement, durée de séance. Le type de session, les
cycles Pomodoro et les applications des bords se choisissent dans les fenêtres de nouvelle session.
Tout est enregistré dans `reglages.json`, dans le dossier de données d'Electron (le chemin s'affiche
dans le terminal au démarrage). `config.json` ne donne que les valeurs de départ.

Sur cette configuration, le bord **droit** de l'écran principal touche l'écran ASUS : la souris
peut passer de l'autre côté si elle va vite.

## Polices

Titres en **Baste** (version d'essai, licence limitée aux maquettes et tests locaux), texte en
**Chillax** (Fontshare). Les deux fichiers sont copiés dans `interface/polices/`, exclu de git :
sur un autre ordinateur, il faut les y remettre.

## Fichiers

- `main.js` : fenêtre principale, bords (détection par la position du curseur, cadre réservé),
  application au premier plan, raccourci, petite fenêtre de séance, réglages.
- `win32.js` : appels à l'API Windows via `koffi` (fenêtres, placement, curseur, barres d'application).
- `cadre.html`, `edge.html`, `preload.js` : l'affichage des bords (cadre ou trait).
- `interface/roue.html`, `interface/roue.js`, `preload-roue.js` : la roue de dépôt temporaire.
- `interface/` : l'écran principal (`index.html`, `strates.css`, `strates.js`, `projets.js`, `idees.js`, `musique.js`, `themes.js`),
  la petite fenêtre (`pastille.html`) et l'icône. Avec `preload-interface.js` et `preload-pastille.js`.
- `outils/` : `diagnostic.js`, `apercu.js`, `themes.js` (thèmes depuis les jetons du design), `icone.js`.
