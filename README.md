# Astral

**Astra** (titre provisoire) est un jeu de stratégie spatiale solo, dans un univers peuplé de 2 000 bots.

## Jouer

Il faut Node.js 23.6 ou plus récent.

**Le plus simple :** double-cliquer sur [jouer.cmd](jouer.cmd). Il installe ce qu'il faut au premier lancement, démarre le serveur et ouvre le jeu dans le navigateur.

**Depuis un terminal :**

```sh
npm install          # une seule fois
npm run dev          # lance le serveur de jeu, puis ouvrir http://localhost:8080
```

Dans PowerShell, Windows bloque par défaut les scripts comme `npm`. Il suffit alors d'écrire `npm.cmd` à la place de `npm`.

- **Fermeture :** Ctrl+C dans le terminal arrête le serveur et sauvegarde la partie.
- **Absences :** l'univers continue de vivre quand le serveur est éteint. Au redémarrage, le temps écoulé est rattrapé en quelques secondes, et les bots ont joué pendant ce temps.
- **Avance rapide :** le bouton ⏩ en haut à droite fait vivre d'un coup à l'univers la durée choisie, en minutes ou en heures (une semaine au plus), comme si la partie avait commencé plus tôt. Les nuits des bots restent calées sur l'heure réelle. Le pourcentage remplace le bouton pendant le calcul, et les ordres sont refusés jusqu'à la fin. Avec 2 000 bots à la vitesse ×1, comptez de quelques secondes par jour de jeu en tout début de partie à environ une minute par jour quelques jours plus tard.
- **Pause :** le bouton ⏸ à côté arrête l'horloge du jeu : plus rien ne se produit, ni chez vous ni chez les bots. Le bouton reste allumé (▷ Pause) ; un clic relance le jeu là où il s'était arrêté. En pause, les ordres restent possibles (ils s'exécuteront à la reprise) et l'avance rapide fait vivre l'univers de la durée choisie, toujours en pause. La pause est enregistrée avec la partie : elle tient après un arrêt du serveur, sans temps à rattraper.
- **Simulateur de combat :** bouton « Simuler » d'un rapport d'espionnage, ou « Simulateur » dans Flottes. Il préremplit la cible depuis le rapport et vos technologies, refait le calcul à chaque modification avec les règles d'une vraie attaque, et le bouton « Envoyer cette flotte » ouvre l'envoi avec la flotte choisie.
- **Reliques :** sept reliques, une par ressource, donnent +25 % de production de leur ressource à toutes les planètes de leur détenteur (+50 % sur tout pour qui les a toutes). Gagner un combat sur la planète qui en porte une la prend. L'onglet « Reliques » du classement montre où elles sont, et depuis quand.
- **Coalitions :** contre un détenteur de relique trop fort pour vous seul. Dans l'onglet « Reliques », « Appeler » ouvre un appel sur sa planète ; d'autres joueurs y promettent leur flotte. Le chef lance l'assaut en fixant un rendez-vous (1 à 24 h) ; chaque flotte qui le rejoint part aussitôt et arrive à l'heure dite, pour un seul combat commun. Butin selon les soutes, une relique par joueur dans l'ordre de la valeur engagée. Les appels sont publics : la messagerie vous prévient quand une coalition se forme, contre vous ou contre un autre.
- **Sauvegarde :** la partie est enregistrée toutes les minutes dans `serveur/donnees/partie.json`.

### Options de lancement

```sh
npm run dev -- --nouvelle --bots 2000
npm run dev -- --vitesse-flottes 2        # change la vitesse des flottes de la partie en cours
```

| Option | Effet | Défaut |
|---|---|---|
| `--nouvelle` | Crée un nouvel univers ; l'ancien est archivé, jamais écrasé | |
| `--vitesse-eco` | Vitesse de l'économie : production, durées de construction, de recherche et de formation. Sans `--nouvelle`, change celle de la partie en cours | 1 |
| `--vitesse-flottes` | Vitesse des flottes : durées de vol. Sans `--nouvelle`, change celle de la partie en cours | 1 |
| `--bots` | Nombre de bots en jeu, maintenu constant : chaque abandon est remplacé | 2000 |
| `--galaxies` | Taille de l'univers | une pour 250 bots |
| `--etalement` | Les bots arrivent pendant N jours (0 = tous dès le départ) | 0 |
| `--port` | Port du serveur | 8080 |
| `--sauvegarde` | Fichier de partie à utiliser (pour avoir plusieurs univers) | `serveur/donnees/partie.json` |

`npm run dev` sert l'interface en mode développement : une modification du code s'affiche aussitôt. `npm run build` puis `npm start` servent la version compilée, plus légère.

## Organisation

| Dossier | Rôle |
|---|---|
| [moteur/](moteur/) | Simulation : règles, économie, combats, IA des bots, sauvegarde. Voir son [README](moteur/README.md). |
| [serveur/](serveur/) | Fait vivre le monde à l'heure réelle, sauvegarde, expose l'API et prévient l'interface en temps réel. |
| [client/](client/) | Interface (React + PixiJS) : galaxie animée, planètes, flottes, messages. Utilisable sur PC et sur mobile. |
| [outils/](outils/) | Scripts d'analyse et d'équilibrage : bilans de sauvegardes, combats à valeur égale, captures d'écran. Voir son [README](outils/README.md). |

```sh
npm test             # tests du moteur
npm run verifier     # vérification des types (moteur, serveur, interface, outils)
npm run simuler -- --bots 400 --jours 90    # simulation sans interface (équilibrage, économie ×1 et flottes ×1)
```

## Sécurité

Le serveur n'écoute que cet ordinateur (`127.0.0.1`). Avant de l'ouvrir au réseau ou de l'héberger pour jouer depuis un téléphone, il faudra ajouter une authentification.
