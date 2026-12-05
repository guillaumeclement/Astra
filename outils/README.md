# Outils d'analyse et d'équilibrage

Scripts lancés à la main, depuis la racine du projet : `node outils/<script>.ts [arguments]`. Ils importent le moteur directement (`../moteur/src/`), et `npm run verifier` les vérifie avec le reste.

La plupart lisent une sauvegarde produite par le simulateur :

```
node moteur/src/headless.ts --bots 400 --galaxies 2 --jours 90 --pas 30 --sauver partie-90j.json
node outils/analyse-longue.ts partie-90j.json
```

Ordres de grandeur : 400 bots pendant 90 jours (économie ×1, flottes ×2) prennent environ 3 minutes ; 2 000 bots, environ 19 minutes.

## Bilans d'une sauvegarde

Usage : `node outils/<script>.ts <sauvegarde.json>`.

| Script | Ce qu'il montre |
|---|---|
| `analyse-longue.ts` | Le bilan général : contenu utilisé, bâtiments, recherches, files, énergie, stocks, bourse, profils, top 10 |
| `analyse.ts` | Joueur passif, hackers, stocks des inactifs, unités avancées |
| `espions-bilan.ts` | Corruption et contre-espionnage : butin, pots-de-vin, soldes, réseaux, fuites, par profil |
| `marche-mana.ts` | Ordres de bourse ouverts par ressource et par sens, ventes de mana des raideurs |
| `maitres.ts` | Maîtres magiciens, lanceurs de sorts et mages de combat, par profil |
| `mystique.ts` | Recherches mystiques par profil, et marché du mana |
| `magie-bots.ts` | Investissement des bots dans la magie, par profil : mana produit, puits, tour des arcanes, valeur de la garnison et part magique, unités par bot |
| `profils.ts` | Où en est chaque profil (médianes des bots actifs) : points, gisements et stock de mana, recherches mystiques, maîtres, mages, transporteurs, raids menés et subis, trésor, offres en bourse, reliques, places de planète libres |
| `garnison.ts` | Garnison des bots d'un profil : composition, valeur, plafond (2e argument : le profil) |
| `deficit.ts` | Planètes en déficit d'énergie : ampleur, dômes et générateurs, centrales en cours |
| `credits-prod.ts` | Production volable et crédits produits, par planète et par joueur |
| `rentabilite-espion.ts` | Amortissement d'un espion comparé à celui d'un niveau de mine |
| `frappes.ts` | Abri, missiles, boucliers anti-nucléaires |
| `uranium.ts` | Usages de l'uranium |
| `points.ts` | Ce que les meilleurs ont dépensé, stocké et perdu |
| `stocks.ts` | Stocks de l'univers et planètes les plus riches |
| `progression.ts [âge]` | Points médians par profil et par âge ; pour les mineurs et tortues anciens : planètes sans chantier, stock face au prix de la prochaine mine, pillage subi |
| `gisements.ts` | Colonies des bots sur un gisement, comparées à l'univers ; occupation des emplacements par tranche de positions |
| `cb.ts`, `munitions.ts` | Missiles de contre-batterie ; attaques avec munitions à l'uranium |
| `migration.ts` | Reprend une vraie sauvegarde comme le serveur (migration, rattrapage du temps écoulé, vues de l'interface, valeurs aberrantes, aller-retour), sur une copie : `node outils/migration.ts serveur/donnees/partie.json` |

## Parties simulées de bout en bout

Ces scripts créent leur propre univers.

| Script | Ce qu'il montre |
|---|---|
| `suivi.ts --sortie <dossier> [--bots 2000] [--jours 365] [--pas 5] [--graine 1] [--sans <comportements>]` | La partie de référence suivie dans le temps : tous les `pas` jours, population, points par profil (et des nouveaux venus), énergie, production et stocks, crédits, bourse par ressource, combats, missiles, magie, espionnage. Relevés dans `suivi.json`, réécrits à chaque pas ; sauvegarde finale dans `partie.json`. Les relevés ne modifient pas la partie. Un an à 2 000 bots se lance en arrière-plan, avec `node --max-old-space-size=12000` |
| `suivi-rapport.ts <suivi.json> [jours par ligne]` | Les relevés de `suivi.ts` en tableaux, une ligne par période (30 jours par défaut) ; les compteurs y sont ramenés à des débits par jour |
| `longue-duree.ts <sauvegarde.json> [âge en jours : 120]` | Bilan d'une longue partie (un an et plus) : qui tient les reliques, les dix premiers, points par âge et par profil, niveaux atteints, planètes développées sans fabrique moléculaire, durées de construction et de recherche des vieux bots, attente dans les files des ateliers (hackers compris), stocks en jours de production et bots les plus riches |
| `essai.ts <comportement> [--graines 1,2] [--bots 400] [--jours 180] [--pas 30] [--sans <autres>] [--sortie essais]` | Essai d'un comportement des bots dans un même univers : il n'est donné qu'aux bots de numéro impair, et le rapport compare les deux moitiés profil par profil (points médians, écart des points avec son intervalle à 90 %, part encore active, pillage pris et subi, pertes, flotte), au fil des relevés. Une partie par graine, lancées en parallèle ; relevés dans `<sortie>/<comportement>-<graine>.json`. Comportements : `simulation`, `composition`, `reperage`, `rancune`, `defense`, `objectif`, `traits`, `prudence`, `magieCorrupteur`, `portail`, `interception`, `capture`, `coalition`… (voir `IA.comportements` dans `moteur/src/bots/reglages.ts`). Il mesure l'avantage d'un bot sur ses voisins, pas l'effet sur tout l'univers : pour celui-ci, comparer deux parties de `headless.ts` avec et sans `--sans <comportement>` (ou `--avec <comportement>`) |
| `essai.ts --rapport <relevés.json…> [--jour 90]` | Le rapport d'essais déjà joués, à un jour donné |
| `trajectoire.ts [bots] [jours]` | Prix rares et stocks de mana tous les 10 jours |
| `marche-trajectoire.ts [bots] [jours] [graine]` | Tous les 10 jours, par ressource : prix, production par jour, stock des actifs en jours de production, offres et demandes à la bourse |
| `espions-trajectoire.ts [bots] [jours]` | Corruption, soldes et désertions tous les 5 jours |
| `sante.ts` | Bilan de santé : ce qui sert, ce qui dort |
| `energie.ts` | Bilan énergétique, théorique puis réel |
| `colonies.ts` | Colonies des bots |
| `credits.ts` | Crédits produits face au piratage et aux hackers |
| `cristal.ts [jours] [variante]` | Où partent le cristal et le métal ; variantes de contenu à tester, par exemple `mineCristal.base=25` |
| `usage.ts` | Les nouveautés sont-elles utilisées par les bots ? |

## Bots

| Script | Ce qu'il montre |
|---|---|
| `compositions.ts [tirages] [graine]` | Compositions personnelles : part des bots de chaque profil qui veulent chaque unité |

## Combats à valeur égale

Ces scripts servent à calibrer les unités, sans partie.

| Script | Ce qu'il montre |
|---|---|
| `duel.ts` | Vaisseaux, troupes et défenses face à face, à valeur égale |
| `calibrage.ts [multiplicateurs]` | Vaisseaux contre troupes au sol |
| `rentabilite.ts [variantes]` | Valeur de flotte ou de troupes nécessaire pour percer une défense de valeur donnée (variantes : `ingenieur.cout=1.2`, `plasma.tirRapide.infanterie=3`…) |
| `mages.ts [variantes]` | Sorts de combat : rapport de force du mage offensif, d'une flotte mêlée de mages défensifs et des invocateurs (selon leur nombre), seuils contre les défenses ; gain d'une flotte mêlée d'illusionnistes selon l'adversaire, défenses doublées d'illusionnistes (variantes : `mageDefensif.egide=300`, `invocateur.cout=0.9`, `illusionniste.leurres=2`…) |
| `missiles-rendement.ts` | Valeur détruite par valeur de missiles, par cible |
| `stats.ts` | Tableau des statistiques de combat et du tir rapide, en Markdown |
| `couts.ts` | Récapitulatif des coûts, en Markdown |

## Captures d'écran de l'interface

1. Créer un univers de test : `node outils/univers-espions.ts test.json`. Les autres : `univers-maitres`, `univers-file`, `univers-hackers`, `univers-missiles`, `univers-debutants`, `univers-rendements` (une colonie sur un gisement : aperçu et galaxie, étapes `captures/rendements.json`), `univers-reliques` (au jour 3, le joueur prend une relique d'une attaque : aperçu, onglet « Reliques », système, rapport de combat ; étapes `captures/reliques.json`), `univers-interception` (un raideur rentre de son pillage, suivi, et un réseau d'espions montre un de ses transports : flottes repérées, formulaire, rapport ; étapes `captures/interception.json`), `univers-capture` (une colonie voisine à envahir, une colonie du joueur occupée : bandeau, sortie, invasion, occupation, colonie prise ; étapes `captures/capture.json`), `univers-portail` (trois planètes à portail, une flotte et des ressources sur la planète mère : carte du bâtiment, panneau, un saut, la recharge ; étapes `captures/portail.json`).
2. Lancer le serveur sur une copie de cette sauvegarde, après `npm run build` : `node serveur/src/main.ts --port 8090 --sauvegarde test.json`.
3. Lancer les étapes : `node outils/capture.ts outils/captures/espionnage.json`. Les images sont écrites à côté du fichier d'étapes.

`capture.ts` pilote Edge sans interface. Un fichier d'étapes enchaîne des navigations, du JavaScript à exécuter, des tailles d'écran (ordinateur ou mobile) et des captures.

## Charge du navigateur

`charge-navigateur.ts` mesure ce que coûte chaque vue de l'interface, en % d'un cœur : le processus GPU de Chrome (partagé par tous ses onglets : c'est lui qui fait perdre des images à une vidéo Twitch ouverte à côté), le rendu de la page et le navigateur.

1. Lancer le serveur sur une copie de sauvegarde : `node serveur/src/main.ts --dev --port 8090 --sauvegarde <copie.json>` (`--dev` comme `jouer.cmd` ; sans lui, l'interface compilée).
2. `node outils/charge-navigateur.ts --vues Aperçu,Bâtiments,Flottes,Galaxie [--stabilisation 45] [--duree 15]`. Une vraie fenêtre de Chrome s'ouvre (profil jetable) ; la mesure attend que son démarrage soit passé.

Le 27 novembre 2026 (mode développement) : Aperçu 17 → 1,5 % de GPU une fois la planète immobile, Flottes 9,3 → 1,3 % sans transition sur les barres de progression, Bâtiments 1,6 %, Galaxie 5,8 % (trajets des flottes à 32 images par seconde).

## Diagnostics ponctuels

Ces scripts ont servi à une enquête précise ; ils peuvent resservir pour un problème du même genre.

| Script | Enquête |
|---|---|
| `nan.ts` | Trouver, heure par heure, le premier NaN dans les stocks, les agents, les réseaux ou les statistiques |
| `deficit-bot.ts` | Rejouer un réveil de bot sur des planètes en déficit d'énergie |
| `deserteurs.ts` | Où les soldes des espions restent impayées |
| `diagnostic.ts` | Pourquoi les raideurs attaquaient si peu |
