/**
 * Création d'un univers complet : le joueur, puis les bots, tous présents dès
 * le départ par défaut. Le nombre de bots actifs reste ensuite constant : chaque
 * abandon est remplacé par un nouveau venu (voir bots/cycle.ts).
 */
import { creerBot } from './bots/creation.ts';
import { creerJoueur, installerPlanetePrincipale, nouveauMonde, planifier } from './monde.ts';
import { planifierApparition } from './reliques.ts';
import type { ConfigMonde, Monde } from './types.ts';

export const CONFIG_DEFAUT: ConfigMonde = {
  graine: 1,
  // 8 galaxies pour 2000 bots : environ 7 planètes chacun, plus les inactifs, sur 30 000 positions.
  galaxies: 8,
  systemes: 250,
  positions: 15,
  vitesseEco: 1,
  vitesseFlotte: 1,
  nbBots: 2000,
  etalementArriveesJours: 0,
  avecJoueur: true,
};

export function creerUnivers(options: Partial<ConfigMonde> = {}): Monde {
  const config: ConfigMonde = { ...CONFIG_DEFAUT, ...options };
  const m = nouveauMonde(config);
  if (config.avecJoueur) {
    const joueur = creerJoueur(m, 'Kiaranah', null, 0);
    installerPlanetePrincipale(m, joueur);
  }
  const noms = new Set<string>();
  for (let i = 0; i < config.nbBots; i++) {
    const bot = creerBot(m, noms);
    planifier(m, { t: bot.arrivee, type: 'arriveeJoueur', joueur: bot.id });
  }
  planifierApparition(m);
  return m;
}
