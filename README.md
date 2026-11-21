# Ogame

Ce dossier contient deux choses indépendantes :

- **[compteCelestia/](compteCelestia/)** : les données et analyses de mon compte sur le vrai jeu ;
- **le jeu Astra** (titre provisoire) : un jeu de stratégie spatiale solo, dans un univers peuplé de 1000 bots.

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
- **Sauvegarde :** la partie est enregistrée toutes les minutes dans `serveur/donnees/partie.json`.

### Options de lancement

```sh
npm run dev -- --nouvelle --vitesse 4 --bots 1000 --etalement 7
```

| Option | Effet | Défaut |
|---|---|---|
| `--nouvelle` | Crée un nouvel univers ; l'ancien est archivé, jamais écrasé | |
| `--vitesse` | Vitesse de l'économie et des flottes | 4 |
| `--bots` | Nombre de bots | 1000 |
| `--etalement` | Les bots arrivent pendant N jours (0 = tous dès le départ) | 7 |
| `--port` | Port du serveur | 8080 |
| `--sauvegarde` | Fichier de partie à utiliser (pour avoir plusieurs univers) | `serveur/donnees/partie.json` |

`npm run dev` sert l'interface en mode développement : une modification du code s'affiche aussitôt. `npm run build` puis `npm start` servent la version compilée, plus légère.

## Organisation

| Dossier | Rôle |
|---|---|
| [moteur/](moteur/) | Simulation : règles, économie, combats, IA des bots, sauvegarde. Voir son [README](moteur/README.md). |
| [serveur/](serveur/) | Fait vivre le monde à l'heure réelle, sauvegarde, expose l'API et prévient l'interface en temps réel. |
| [client/](client/) | Interface (React + PixiJS) : galaxie animée, planètes, flottes, messages. Utilisable sur PC et sur mobile. |

```sh
npm test             # tests du moteur
npm run verifier     # vérification des types des trois paquets
npm run simuler -- --bots 1000 --jours 30    # simulation sans interface (équilibrage)
```

## Sécurité

Le serveur n'écoute que cet ordinateur (`127.0.0.1`). Avant de l'ouvrir au réseau ou de l'héberger pour jouer depuis un téléphone, il faudra ajouter une authentification.
