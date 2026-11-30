/**
 * Points et classements. Points : 1 point = 1000 ressources investies
 * (bâtiments, recherches, unités existantes). Points militaires : la part des
 * unités de combat. Économie : la production horaire, pondérée par la valeur
 * des ressources.
 */
import { rythmeEco } from './temps.ts';
import { AGENTS, DEFENSES, MISSILES, REGLES, res, RESSOURCES, VAISSEAUX, VALEUR, type IdVaisseau, type Res } from './contenu.ts';
import { reliquesDe, sommeCouts, total } from './economie.ts';
import type { Joueur, Monde, Vaisseaux } from './types.ts';

/** Coût total (toutes ressources) d'une unité de chaque type, calculé une fois. */
function coutsTotaux<K extends string>(defs: Record<K, { cout: Res }>): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const id in defs) out[id] = total(defs[id].cout);
  return out;
}
const COUTS = { vaisseaux: coutsTotaux(VAISSEAUX), defenses: coutsTotaux(DEFENSES), agents: coutsTotaux(AGENTS), missiles: coutsTotaux(MISSILES) };

/**
 * Ressources investies dans ces unités. Même résultat que `total(sommeCouts(…))`, sans rien allouer :
 * coûts et effectifs sont entiers, la somme est exacte dans les deux cas. Les points se lisent des
 * milliers de fois par réveil de bot (protection des débutants) : c'était 18 % du temps de calcul.
 */
function investi<K extends string>(unites: Partial<Record<K, number>>, couts: Record<K, number>): number {
  let s = 0;
  for (const id in unites) {
    const n = unites[id];
    if (n !== undefined && n > 0) s += n * couts[id];
  }
  return s;
}

/** Points d'un joueur, hors flottes en vol (rapide : ne parcourt que ses planètes). */
export function pointsApprox(m: Monde, j: Joueur): number {
  let unites = 0;
  for (const id of j.planetes) {
    const p = m.planetes[id];
    unites +=
      investi(p.vaisseaux, COUTS.vaisseaux) +
      investi(p.abri, COUTS.vaisseaux) +
      investi(p.defenses, COUTS.defenses) +
      investi(p.agents, COUTS.agents) +
      investi(p.missiles, COUTS.missiles);
  }
  return j.pointsInvestis + unites / 1000;
}

/**
 * Inactivité affichée publiquement (classement, vue de la galaxie) au bout de
 * 7 jours sans jeu. Le joueur voit la même information que les bots.
 */
export function inactifVisible(m: Monde, j: Joueur): boolean {
  const b = j.bot;
  return b !== null && b.inactif && b.abandon !== null && m.t - b.abandon >= REGLES.delaiInactifVisible;
}

/**
 * La cible est-elle protégée contre cet agresseur (protection des débutants) ?
 * Oui si elle a moins de 20 % de ses points, sous un plafond qui suit la
 * vitesse de l'économie, qu'elle n'est pas signalée inactive et qu'elle ne
 * détient aucune relique. `pointsDe` : pour qui a déjà lu les points de la cible (voir bots/contexte.ts).
 */
export function protegeDe(m: Monde, agresseur: Joueur, cible: Joueur, pointsDe: (m: Monde, j: Joueur) => number = pointsApprox): boolean {
  if (agresseur === cible || inactifVisible(m, cible) || reliquesDe(m, cible).length > 0) return false;
  const { ratio, plafond } = REGLES.protectionDebutants;
  const points = pointsDe(m, cible);
  return points < plafond * rythmeEco(m.config) && points < ratio * pointsDe(m, agresseur);
}

/** Vaisseaux civils : ils ne comptent pas dans les points militaires. */
export const CIVILS: ReadonlySet<IdVaisseau> = new Set(['sonde', 'navette', 'cargo', 'recycleur', 'colonisateur']);

/** Coût total des unités de combat d'un ensemble de vaisseaux (troupes et unités magiques comprises). */
function coutMilitaire(v: Vaisseaux): number {
  let s = 0;
  for (const id in v) {
    const n = v[id as IdVaisseau];
    if (n !== undefined && n > 0 && !CIVILS.has(id as IdVaisseau)) s += n * COUTS.vaisseaux[id as IdVaisseau];
  }
  return s;
}

/** Points militaires d'un joueur, hors flottes en vol : vaisseaux de combat, troupes, défenses et missiles. */
export function pointsMilitaires(m: Monde, j: Joueur): number {
  let s = 0;
  for (const id of j.planetes) {
    const p = m.planetes[id];
    s += coutMilitaire(p.vaisseaux) + coutMilitaire(p.abri) + investi(p.defenses, COUTS.defenses) + investi(p.missiles, COUTS.missiles);
  }
  return s / 1000;
}

/** Production horaire de toutes ses planètes, chaque ressource pondérée par sa valeur (cristal ×1,5, hydrogène ×3…). */
export function scoreEconomie(m: Monde, j: Joueur): number {
  const somme = res();
  for (const id of j.planetes) {
    const prod = m.planetes[id].prodParSec;
    for (const k of RESSOURCES) somme[k] += prod[k];
  }
  let s = 0;
  for (const k of RESSOURCES) s += Math.max(0, somme[k]) * VALEUR[k];
  return s * 3600;
}

export type TypeClassement = 'points' | 'militaire' | 'economie';

export interface LigneClassement {
  joueur: Joueur;
  /** Le score du classement demandé : points, points militaires, ou production horaire pondérée. */
  points: number;
}

/** Classement des joueurs présents dans l'univers (au moins une planète), flottes en vol comprises. */
export function classement(m: Monde, type: TypeClassement = 'points'): LigneClassement[] {
  const enVol = new Float64Array(m.joueurs.length);
  if (type !== 'economie') {
    for (const f of m.flottes.values()) {
      enVol[f.proprietaire] += type === 'militaire' ? coutMilitaire(f.vaisseaux) : total(sommeCouts(f.vaisseaux, VAISSEAUX));
    }
  }
  const score = (j: Joueur): number =>
    type === 'economie' ? scoreEconomie(m, j)
    : type === 'militaire' ? pointsMilitaires(m, j) + enVol[j.id] / 1000
    : pointsApprox(m, j) + enVol[j.id] / 1000;
  return m.joueurs
    .filter((joueur) => joueur.planetes.length > 0)
    .map((joueur) => ({ joueur, points: score(joueur) }))
    .sort((a, b) => b.points - a.points || a.joueur.id - b.joueur.id);
}
