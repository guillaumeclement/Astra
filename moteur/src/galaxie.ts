/** Distances, durées de vol et consommation de carburant. */
import { REGLES, TECHNOS, VAISSEAUX, VOL } from './contenu.ts';
import { entrees } from './economie.ts';
import type { Coord, Joueur, Vaisseaux } from './types.ts';

export function distance(a: Coord, b: Coord): number {
  if (a.g !== b.g) return VOL.galaxieBase + VOL.parGalaxie * Math.abs(a.g - b.g);
  if (a.s !== b.s) return VOL.systemeBase + VOL.parSysteme * Math.abs(a.s - b.s);
  if (a.p !== b.p) return VOL.positionBase + VOL.parPosition * Math.abs(a.p - b.p);
  return VOL.memePosition;
}

/**
 * Vitesse du vaisseau le plus lent (les troupes embarquées ne comptent pas), bonifiée par la propulsion.
 * La Postcombustion accélère d'abord les vaisseaux lents (vitesse de base sous `TECHNOS.vitesseLente`).
 */
export function vitesseFlotte(v: Vaisseaux, j: Pick<Joueur, 'recherches'>): number {
  const lents = 1 + TECHNOS.bonusPostcombustion * (j.recherches.postcombustion ?? 0);
  let min = Infinity;
  for (const [id] of entrees(v)) {
    const d = VAISSEAUX[id];
    if (!d.terrestre) min = Math.min(min, d.vitesse < TECHNOS.vitesseLente ? d.vitesse * lents : d.vitesse);
  }
  return min * (1 + REGLES.bonusParNiveauTech * j.recherches.propulsion);
}

/** Durée d'un trajet aller, en secondes. `pct` : vitesse choisie, de 0,1 à 1. */
export function dureeVol(dist: number, vitesse: number, pct: number, vitesseUnivers: number): number {
  return Math.max(1, Math.round((VOL.dureeFixe + VOL.dureeFacteur * Math.sqrt(dist / (vitesse * pct))) / vitesseUnivers));
}

/** Hydrogène consommé pour l'aller-retour (payé au départ). Voler lentement coûte moins cher. */
export function consommation(v: Vaisseaux, dist: number, pct: number): number {
  let base = 0;
  for (const [id, n] of entrees(v)) base += VAISSEAUX[id].conso * n;
  return Math.ceil(1 + ((base * dist) / VOL.diviseurConso) * ((pct + 0.5) ** 2 / 2.25));
}
