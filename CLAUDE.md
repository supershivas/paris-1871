@.claude/conventions.md

# Paris 1871

## Description

Outil de repérages pour les BD de Jérôme : une caméra libre dans la ville de *Pierre et les
rats* (Paris, 1871), des personnages à placer, et une vue **gravée à la façon de Piranèse**
(traits tremblés, hachures croisées, aucune droite) exportée en PNG 1 bit à 300 dpi pour
servir de fond à une case de Fusain.

- **Production** : https://supershivas.github.io/paris-1871/
- **Catégorie** : secondaire (choix par défaut, à confirmer par Jérôme).
- **Cible** : mobile et bureau.

## Stack

Vanilla JS (modules ES), aucun build. three.js 0.170.0 copié dans `vendor/` (aucun CDN).
GitHub Pages par GitHub Actions (`.github/workflows/pages.yml`, à chaque push sur `main`). Données dans `localStorage` (`paris-1871`).

## Structure

- `js/app.js` : la page : caméra, réglages, lieux, personnages, export, import.
- `js/gravure.js` : **le graveur**. `relever` : la carte graphique donne, par pixel, distance,
  normale, encre propre, matière, ombre (un seul passage, trois images ; gardé tant que la scène
  ne bouge pas). `graver` (générateur, interruptible) : arêtes et contours des passants, pendant
  que les ouvriers font le reste. Tout trait passe par `bend` : rien n'est droit.
- `js/equipe.js`, `js/ouvrier.js` : **les ouvriers** (Web Workers) : la carte de gris par bandes
  (`js/valeurs.js`), puis les cinq passes de hachures en parallèle (`js/tailles.js`). Sans
  Worker ni OffscreenCanvas, la page fait le même travail. Ces modules ne touchent ni au DOM ni à
  `ville` : une pièce leur est décrite par `murs`. Hasard et outils communs : `js/outils.js`.
- `js/ville.js` : la ville en volumes et en traits (aucune texture). Les maisons ont un état
  simple et un état fouillé (embrasures, moulures), bâti seulement de près (`carve`).
- `js/meteo.js` : **la météo** (`TEMPS`). `climat` : soleil voilé, gris du ciel, distance où l'air
  efface tout ; `flaques` : reflets sur le pavé ; `tomber` : gouttes et flocons, noirs sur clair,
  papier sur noir, cachés par ce qui est devant eux. Rien ne tombe dans une pièce (`b.dedans`).
- `js/rue.js` : les objets de 1871 (charrettes, étals, bouquinistes, barricades, barques…) et
  la place des passants. `kit` : boîtes, perches, tonneaux, roues ; sert aussi aux meubles.
- `js/passants.js` : **les personnages en 3D** : trapus, larges d'épaules, petite tête, longs
  manteaux. `POSES` : où sont les mains et les pieds, le reste se calcule. `contours` : les
  lignes de silhouette selon le point de vue.
- `js/interieurs.js` : `piece` (boutique, salon, chambre, mansarde : à sa vraie place dans
  l'immeuble, les fenêtres donnent sur la rue ; les cases occupées s'effacent de la ville),
  `nef` (Notre-Dame, à part, à x = 40000), `adresse` (où trouver un genre de pièce).
- `js/plan.js` : le plan vu de dessus : placer, déplacer, tourner, entrer.
- `js/ville/`, `data/ville.json` : **copiés de `pierre-et-les-rats` v2.3.0** (plan, grille
  déformée, cathédrale, ponts, mobilier). Une correction de la ville se fait là-bas d'abord.
- Copies à ne pas éditer : `design-tokens.json`, `css/mobile.css`, `js/app-update.js`,
  `.claude/conventions.md`.

Matières (`kind`) : 1 mur, 2 vitre, 3 toit, 4 sol, 5 eau, 6 bois et fer, 8 manteau, 9 peau et
linge, 10 autre drap. Unité : 1 = 5 cm ; une case = 60 ; un étage = 60.

## Données

Export JSON : `schemaVersion: 1`, réglages (dont `meteo`, `force`, `vent`, facultatifs), `cast` (personnages placés : id, sd = la graine de la
personne, x, y, z, a = cap, pose = rang dans `POSES`, lieu = '' ou l'id de la pièce), `gone`
(passants du hasard retirés). **Ajouter les nouvelles poses à la fin de `POSES`** : le rang est
enregistré.

## Vérifications

Charger la page en 375 et 1280 px, graver un point de vue dehors et un dedans, placer
quelqu'un, exporter. Après un changement de `version.json` : `node scripts/stamp-version.mjs`.

## Exceptions aux conventions

- L'interface est toujours sombre (table de travail autour de la planche blanche).
- Le plan a ses propres couleurs, dessinées dans un canvas.

## Pièges connus

- Géométrie : un personnage ou un coin de rue se bâtit une fois, puis on le pose. Ne jamais refaire
  toute la foule à chaque pas (c'était 1 à 2 s de blocage par changement de vue).
- `warp.inv` est lent : jamais par pixel (une pièce a `large`, un test de polygone).
- Un trait tout près de l'objectif mesure des milliers de pixels hors cadre : `seg` le coupe
  au bord avant de le parcourir.
- Dans `cathedral3d.js`, la seconde tour de Notre-Dame est mal posée ; `ville.js` la corrige au
  chargement (le bug est encore dans le jeu).
