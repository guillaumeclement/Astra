/**
 * Simulateur de combat : rejoue une attaque avec les règles du jeu (voir
 * `attaquer` dans flottes.ts), sans toucher au monde.
 *
 * - Combat : `combattre`, avec les technologies de chaque camp, les munitions
 *   à l'uranium, les dômes du défenseur et la magie.
 * - Défenses : le résultat est celui du combat. Les remises en état qui le
 *   suivent (`REGLES.reconstructionDefenses`) ne sont pas comptées : elles
 *   faisaient croire à un combat perdu (16 tourelles → 11 après une victoire).
 * - Débris : `REGLES.tauxDebris` du coût des unités mobiles détruites, crédits
 *   exceptés (pas des défenses, pas des unités passées à l'adversaire).
 * - Butin (si l'attaquant gagne) : `REGLES.tauxPillage` des ressources
 *   pillables, dans la limite de la soute libre des survivants et de ce que
 *   leurs siphonneurs envoient sans soute.
 * - Piratage : avec des hackers plus forts que ceux du défenseur (leur nombre, bonifié par la
 *   Cryptographie), `REGLES.tauxPiratage` de ses crédits, quelle que soit l'issue.
 *
 * Sans unité magique, un combat est entièrement déterministe : une seule
 * simulation suffit. Avec, on fait la moyenne de `simulations` tirages.
 */
import { Rng } from './aleatoire.ts';
import { combattre, groupesCombat, type EtapeCombat, type NiveauxMagie } from './combat.ts';
import { DEFENSES, PILLABLES, REGLES, RESSOURCES, SORTS_ALEATOIRES, URANIUM, VAISSEAUX, res, type IdDefense, type IdRecherche, type IdUnite, type IdVaisseau, type Res } from './contenu.ts';
import { ajouterDebrisDe, capaciteLibre, capaciteSiphon, facteurCryptographie, pillable, total, uraniumMunitions, valeur } from './economie.ts';
import type { Camp, Defenses, JournalMagie, Joueur, Vaisseaux } from './types.ts';

/** Technologies qui comptent dans un combat. */
export type TechCombat = Pick<Record<IdRecherche, number>, 'armement' | 'bouclier' | 'blindage' | 'entrainementMystique' | 'arcanes' | 'soutes' | 'cryptographie'>;
export const TECHS_COMBAT = ['armement', 'bouclier', 'blindage', 'entrainementMystique', 'arcanes', 'soutes', 'cryptographie'] as const satisfies readonly (keyof TechCombat)[];

export interface CampSimule {
  tech: TechCombat;
  vaisseaux: Vaisseaux;
  hackers: number;
}

export interface EntreeSimulation {
  attaquant: CampSimule & {
    /** Munitions à l'uranium (il faut Armement 6) : +20 % d'attaque. */
    munitions: boolean;
  };
  defenseur: CampSimule & {
    defenses: Defenses;
    /** Absorption des dômes par round, telle que le rapport d'espionnage la donne. */
    dome: number;
    /** Stock de la planète : butin, crédits piratés, et uranium de ses munitions (dès Armement 6). */
    ressources: Res;
  };
  simulations: number;
  graine?: number;
}

/** Déroulé d'une simulation : effectifs après chaque étape, et ce qu'a fait la magie. */
export interface DerouleSimule {
  vainqueur: Camp | 'nul';
  etapes: EtapeCombat[];
  magie: JournalMagie;
}

/** Déroulés gardés (les premières simulations). */
const MAX_DEROULES = 50;

export interface LigneSimulee {
  unite: IdUnite;
  estDefense: boolean;
  /** Unités gagnées par envoûtement (absentes au départ). */
  volees?: boolean;
  avant: number;
  /** Moyenne sur les simulations, à la fin du combat (avant toute remise en état des défenses). */
  apres: number;
}

export interface ResultatSimulation {
  simulations: number;
  /** Part des simulations gagnées par chaque camp (0 à 1). */
  issues: Record<Camp | 'nul', number>;
  rounds: number;
  attaquant: LigneSimulee[];
  defenseur: LigneSimulee[];
  /** Valeur des pertes (unités gagnées par envoûtement non comprises), moyenne. */
  pertes: Record<Camp, number>;
  debris: Res;
  butin: Res;
  /** Crédits piratés par les hackers de l'attaquant. */
  pirates: number;
  /** Soute libre des survivants de l'attaquant, en moyenne. */
  soute: number;
  /** Butin que ses siphonneurs survivants peuvent envoyer sans soute, en moyenne. */
  siphon: number;
  /** Bonus d'attaque des munitions de chaque camp (0 à 0,2). */
  munitions: Record<Camp, number>;
  deroules: DerouleSimule[];
}

function joueurSimule(tech: TechCombat): Joueur {
  // Le combat ne lit que les recherches du joueur.
  return { recherches: tech } as unknown as Joueur;
}

export function simulerCombat(e: EntreeSimulation): ResultatSimulation {
  const { attaquant: a, defenseur: d } = e;
  const bonusA = a.munitions && a.tech.armement >= URANIUM.armementMunitions ? URANIUM.bonusMunitions : 0;
  // Le défenseur brûle ses munitions automatiquement, en proportion de l'uranium qu'il a.
  let bonusD = 0;
  if (d.tech.armement >= URANIUM.armementMunitions) {
    const besoin = uraniumMunitions(d.vaisseaux, d.defenses);
    bonusD = besoin > 0 ? URANIUM.bonusMunitions * Math.min(1, d.ressources.uranium / besoin) : 0;
  }
  const gA = groupesCombat(joueurSimule(a.tech), a.vaisseaux, {}, bonusA);
  const gD = groupesCombat(joueurSimule(d.tech), d.vaisseaux, d.defenses, bonusD);
  const niveaux: Record<Camp, NiveauxMagie> = {
    attaquant: { arcanes: a.tech.arcanes },
    defenseur: { arcanes: d.tech.arcanes },
  };
  // Les sorts de combat (déflagration, égide, invocation) sont déterministes : une simulation leur suffit.
  const magie = [...gA, ...gD].some((g) => g.sort && SORTS_ALEATOIRES.has(g.sort));
  const n = magie ? Math.max(1, Math.floor(e.simulations)) : 1;
  const rng = new Rng(e.graine ?? 1);

  const issues = { attaquant: 0, defenseur: 0, nul: 0 };
  const apresA = new Map<IdUnite, number>();
  const apresD = new Map<IdUnite, number>();
  const pertes = { attaquant: 0, defenseur: 0 };
  const debris = res();
  const butin = res();
  let rounds = 0;
  let soute = 0;
  let siphon = 0;
  const deroules: DerouleSimule[] = [];

  for (let i = 0; i < n; i++) {
    const etapes: EtapeCombat[] | undefined = i < MAX_DEROULES ? [] : undefined;
    const r = combattre(gA, gD, REGLES.rounds, rng, niveaux, d.dome, etapes);
    if (etapes) deroules.push({ vainqueur: r.vainqueur, etapes, magie: r.magie });
    issues[r.vainqueur]++;
    rounds += r.rounds;
    const survivants: Vaisseaux = {};
    for (const g of r.attaquant) {
      const id = g.unite as IdVaisseau;
      survivants[id] = (survivants[id] ?? 0) + g.nb;
      // Unités gagnées par envoûtement : elles rentrent avec la flotte (ligne à part).
      apresA.set(g.unite, (apresA.get(g.unite) ?? 0) + g.nb);
      if (!g.converti) pertes.attaquant += (g.initial - g.nb) * valeur(VAISSEAUX[id].cout);
      ajouterDebris(debris, g.unite, g.estDefense, g.initial - g.nb - g.perduesParMagie);
    }
    for (const g of r.defenseur) {
      if (g.estDefense) {
        apresD.set(g.unite, (apresD.get(g.unite) ?? 0) + g.nb);
        pertes.defenseur += (g.initial - g.nb) * valeur(DEFENSES[g.unite as IdDefense].cout);
      } else {
        apresD.set(g.unite, (apresD.get(g.unite) ?? 0) + g.nb);
        if (!g.converti) pertes.defenseur += (g.initial - g.nb) * valeur(VAISSEAUX[g.unite as IdVaisseau].cout);
        ajouterDebris(debris, g.unite, false, g.initial - g.nb - g.perduesParMagie);
      }
    }
    const place = capaciteLibre(survivants, a.tech.soutes);
    const siphonneurs = capaciteSiphon(survivants, a.tech.arcanes);
    soute += place;
    siphon += siphonneurs;
    if (r.vainqueur === 'attaquant') {
      const dispo = pillable(d.ressources);
      const t = total(dispo);
      const part = t > 0 ? Math.min(1, (place + siphonneurs) / t) : 0;
      for (const k of PILLABLES) butin[k] += Math.floor(dispo[k] * part);
    }
  }

  const moyenne = (x: number): number => x / n;
  for (const k of RESSOURCES) {
    debris[k] /= n;
    butin[k] /= n;
  }
  const lignes = (initiaux: readonly { unite: IdUnite; estDefense: boolean; nb: number }[], apres: Map<IdUnite, number>): LigneSimulee[] => {
    const vus = new Set<IdUnite>();
    const out: LigneSimulee[] = initiaux.map((g) => {
      vus.add(g.unite);
      return { unite: g.unite, estDefense: g.estDefense, avant: g.nb, apres: moyenne(apres.get(g.unite) ?? 0) };
    });
    // Unités gagnées par envoûtement, absentes au départ.
    for (const [unite, nb] of apres) if (!vus.has(unite)) out.push({ unite, estDefense: false, volees: true, avant: 0, apres: moyenne(nb) });
    return out;
  };
  return {
    simulations: n,
    issues: { attaquant: moyenne(issues.attaquant), defenseur: moyenne(issues.defenseur), nul: moyenne(issues.nul) },
    rounds: moyenne(rounds),
    attaquant: lignes(gA, apresA),
    defenseur: lignes(gD, apresD),
    pertes: { attaquant: moyenne(pertes.attaquant), defenseur: moyenne(pertes.defenseur) },
    debris,
    butin,
    pirates: a.hackers * facteurCryptographie(a.tech.cryptographie) > d.hackers * facteurCryptographie(d.tech.cryptographie) ? Math.floor(d.ressources.credits * REGLES.tauxPiratage) : 0,
    soute: moyenne(soute),
    siphon: moyenne(siphon),
    munitions: { attaquant: bonusA, defenseur: bonusD },
    deroules,
  };
}

function ajouterDebris(debris: Res, unite: IdUnite, estDefense: boolean, perdus: number): void {
  if (estDefense || perdus <= 0) return;
  ajouterDebrisDe(debris, VAISSEAUX[unite as IdVaisseau].cout, perdus);
}
