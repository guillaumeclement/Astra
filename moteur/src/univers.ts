/**
 * Création d'un univers complet : le joueur, puis les bots, tous présents dès
 * le départ par défaut. Le nombre de bots actifs reste ensuite constant : chaque
 * abandon est remplacé par un nouveau venu (voir bots/cycle.ts).
 */
import { creerBot } from './bots/creation.ts';
import { bouclierNucleaireA, mettreAJour, recalculer } from './economie.ts';
import { creerJoueur, installerPlanetePrincipale, nouveauMonde, planifier } from './monde.ts';
import { planifierApparition } from './reliques.ts';
import { rythmeEco } from './temps.ts';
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

/**
 * Change les vitesses d'un univers en cours. Ce qui est déjà lancé garde sa date de fin (vols, constructions,
 * recherches, unités en file, recharge des portails) ; la production change dès maintenant.
 */
export function reglerVitesses(m: Monde, v: { vitesseEco?: number; vitesseFlotte?: number }): void {
  if (v.vitesseFlotte !== undefined) m.config.vitesseFlotte = v.vitesseFlotte;
  if (v.vitesseEco === undefined || v.vitesseEco === m.config.vitesseEco) return;
  // La production et la recharge des boucliers sont d'abord arrêtées à maintenant, à l'ancienne vitesse.
  const planetes = m.planetes.filter((p) => !p.detruite);
  for (const p of planetes) {
    mettreAJour(p, m.t);
    if (p.bouclierNucleaire) p.bouclierNucleaire = { valeur: bouclierNucleaireA(p, m.t, rythmeEco(m.config)), t: m.t };
  }
  m.config.vitesseEco = v.vitesseEco;
  for (const p of planetes) recalculer(m, p);
}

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
