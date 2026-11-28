/**
 * Reliques : une par ressource, uniques dans l'univers (réglages : `RELIQUES`
 * dans contenu.ts).
 *
 * - Chacune donne +25 % de production de sa ressource à toutes les planètes de
 *   son détenteur ; les sept ensemble, +50 % sur chacune (`bonusDeReliques`).
 * - Elles apparaissent au jour 3 sur la planète principale de bots actifs tirés
 *   au hasard, un par relique.
 * - Gagner un combat sur la planète qui en porte (le défenseur n'a plus rien en
 *   position) les fait passer aussitôt à l'attaquant, sur la planète d'où
 *   partait l'attaque.
 * - Celles d'un joueur retiré de l'univers réapparaissent chez d'autres bots.
 * - Leur détenteur perd la protection des débutants (voir `protegeDe`).
 *
 * Le bonus change la production : les planètes des joueurs concernés sont
 * soldées au débit d'avant, puis recalculées.
 */
import { RELIQUES, RESSOURCES, type IdRessource } from './contenu.ts';
import { mettreAJour, recalculer, reliquesDe } from './economie.ts';
import { planifier } from './monde.ts';
import { JOUR } from './temps.ts';
import type { Joueur, Monde, Planete } from './types.ts';

/** Reliques que porte cette planète. */
export function reliquesSur(m: Pick<Monde, 'reliques'>, p: Pick<Planete, 'id'>): IdRessource[] {
  return RESSOURCES.filter((r) => m.reliques[r] === p.id);
}

/** Ce joueur détient-il au moins une relique ? */
export function detientRelique(m: Pick<Monde, 'reliques' | 'planetes'>, j: Pick<Joueur, 'id'>): boolean {
  return reliquesDe(m, j).length > 0;
}

/** Solde la production de ces joueurs au débit actuel, applique le changement, puis recalcule leurs planètes. */
function changerDetenteurs(m: Monde, joueurs: readonly Joueur[], changement: () => void): void {
  const planetes = [...new Set(joueurs.flatMap((j) => j.planetes))].map((id) => m.planetes[id]);
  for (const p of planetes) mettreAJour(p, m.t);
  changement();
  for (const p of planetes) recalculer(m, p);
}

/** Bots actifs qui peuvent recevoir une relique : ni inactifs ni retirés, et sans relique. */
function receveurs(m: Monde, exclu?: Joueur): Joueur[] {
  return m.joueurs.filter((j) => j.bot && !j.bot.inactif && !j.supprime && j !== exclu && j.planetes.length > 0 && !detientRelique(m, j));
}

/**
 * Place ces reliques sur la planète principale de bots tirés au hasard (un par relique).
 * Renvoie celles qui n'ont pas trouvé de bot.
 */
function placer(m: Monde, reliques: readonly IdRessource[], exclu?: Joueur): IdRessource[] {
  const restantes: IdRessource[] = [];
  for (const r of reliques) {
    const candidats = receveurs(m, exclu);
    if (candidats.length === 0) {
      restantes.push(r);
      continue;
    }
    const j = m.rng.choisir(candidats);
    changerDetenteurs(m, [j], () => {
      m.reliques[r] = j.planetes[0];
    });
    m.stats.reliquesPlacees++;
  }
  return restantes;
}

/**
 * Événement d'apparition : les reliques visées (toutes par défaut) qui ne sont sur aucune planète
 * y sont placées ; celles qui n'ont pas trouvé de bot font un nouvel essai un jour plus tard.
 */
export function apparitionReliques(m: Monde, visees: readonly IdRessource[] = RESSOURCES): void {
  reessayer(m, placer(m, visees.filter((r) => m.reliques[r] === null)));
}

function reessayer(m: Monde, reliques: IdRessource[]): void {
  if (reliques.length > 0) planifier(m, { t: m.t + JOUR, type: 'apparitionReliques', reliques });
}

/** Planifie l'apparition des reliques (création de l'univers, ou migration d'une partie en cours). */
export function planifierApparition(m: Monde): void {
  planifier(m, { t: Math.max(m.t, RELIQUES.apparition), type: 'apparitionReliques' });
}

/**
 * L'attaquant a gagné sur cette planète : ses reliques passent sur `vers`
 * (sa planète de départ). Renvoie celles qui ont changé de mains.
 */
export function prendreReliques(m: Monde, cible: Planete, vers: Planete): IdRessource[] {
  const prises = reliquesSur(m, cible);
  if (prises.length === 0 || vers.proprietaire === cible.proprietaire) return [];
  changerDetenteurs(m, [m.joueurs[cible.proprietaire], m.joueurs[vers.proprietaire]], () => {
    for (const r of prises) m.reliques[r] = vers.id;
  });
  m.stats.reliquesVolees += prises.length;
  return prises;
}

/** Ce joueur quitte l'univers : ses reliques réapparaissent chez d'autres bots (ou plus tard, s'il n'y en a aucun). */
export function libererReliques(m: Monde, j: Joueur): void {
  const siennes = reliquesDe(m, j);
  if (siennes.length === 0) return;
  for (const r of siennes) m.reliques[r] = null;
  // Ses planètes vont disparaître : inutile de les recalculer.
  reessayer(m, placer(m, siennes, j));
}
