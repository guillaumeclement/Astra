/**
 * Interception : ce qu'un joueur voit des flottes des autres, et où les rejoindre.
 *
 * Le modèle n'a pas de position en vol : une flotte n'a qu'un départ, une arrivée et des dates. On
 * l'intercepte donc à son point d'arrivée (sa cible à l'aller, sa planète de départ au retour), juste
 * avant qu'elle se pose. Un joueur voit :
 * - les flottes qui vont vers une de ses planètes ;
 * - celles qui l'ont combattu, jusqu'à ce qu'elles se posent (`repereePar`) ;
 * - celles qui partent d'une planète où il a un réseau d'espions installé, ou qui s'y rendent.
 * Les missiles et les sondes ne s'interceptent pas.
 */
import { INTERCEPTION, VOL } from './contenu.ts';
import { estInstalle } from './espions.ts';
import { cleCoord, planeteEn } from './monde.ts';
import type { Coord, Flotte, Joueur, Monde } from './types.ts';

/** Date à laquelle la flotte se pose : son arrivée à l'aller, son retour sinon. */
export function echeance(f: Pick<Flotte, 'enRetour' | 'arrivee' | 'retour'>): number {
  return f.enRetour ? f.retour : f.arrivee;
}

/** Là où la flotte se pose : sa cible à l'aller, sa planète de départ au retour. */
export function pointDArrivee(m: Monde, f: Flotte): Coord {
  return f.enRetour ? m.planetes[f.origine].coord : f.cible;
}

/** Date du combat pour qui intercepte cette flotte. */
export function rendezVous(f: Pick<Flotte, 'enRetour' | 'arrivee' | 'retour'>): number {
  return echeance(f) - INTERCEPTION.avance;
}

export function interceptable(f: Flotte): boolean {
  return f.mission !== 'frappe' && f.mission !== 'espionnage';
}

/** Planètes où le joueur a un réseau installé : leur identifiant et leur position. */
function planetesInfiltrees(m: Monde, j: Joueur): { ids: Set<number>; cles: Set<number> } {
  const ids = new Set<number>();
  const cles = new Set<number>();
  for (const id of j.reseaux) {
    const r = m.reseaux.get(id);
    if (!r || !estInstalle(m, r)) continue;
    ids.add(r.cible);
    cles.add(cleCoord(m.planetes[r.cible].coord));
  }
  return { ids, cles };
}

export type Reperage = 'menace' | 'suivie' | 'reseau';

function reperage(m: Monde, j: Joueur, f: Flotte, infiltrees: { ids: Set<number>; cles: Set<number> }): Reperage | null {
  if (f.proprietaire === j.id) return null;
  if (!f.enRetour && planeteEn(m, f.cible)?.proprietaire === j.id) return 'menace';
  if (f.repereePar === j.id) return 'suivie';
  if (infiltrees.ids.has(f.origine) || (!f.enRetour && infiltrees.cles.has(cleCoord(f.cible)))) return 'reseau';
  return null;
}

/** Comment le joueur voit cette flotte adverse (null : il ne la voit pas). */
export function voitFlotte(m: Monde, j: Joueur, f: Flotte): Reperage | null {
  return reperage(m, j, f, planetesInfiltrees(m, j));
}

/** Flottes adverses que le joueur voit, hors celles qui vont vers ses planètes (elles sont ses « menaces »). */
export function flottesReperees(m: Monde, j: Joueur): { flotte: Flotte; par: Exclude<Reperage, 'menace'> }[] {
  const infiltrees = planetesInfiltrees(m, j);
  const out: { flotte: Flotte; par: Exclude<Reperage, 'menace'> }[] = [];
  for (const f of m.flottes.values()) {
    const par = reperage(m, j, f, infiltrees);
    if (par && par !== 'menace') out.push({ flotte: f, par });
  }
  return out;
}

/**
 * Part de la vitesse maximale qu'il faut pour couvrir `dist` en `duree` secondes (inverse de `dureeVol`),
 * bornée de 0,1 à 1 : l'intercepteur règle son allure sur le rendez-vous, et paie le carburant de cette allure.
 */
export function allurePour(dist: number, vitesse: number, duree: number, vitesseUnivers: number): number {
  const reste = duree * vitesseUnivers - VOL.dureeFixe;
  if (reste <= 0) return 1;
  return Math.min(1, Math.max(0.1, dist / (vitesse * (reste / VOL.dureeFacteur) ** 2)));
}
