/**
 * Composition adaptative : la flotte d'un bot penche vers ce qui bat les unités qu'il voit chez les
 * autres (ses rapports d'espionnage), et ses défenses vers ce qui bat les flottes qui l'attaquent.
 * Sa composition personnelle (profils.ts) reste la base : chaque poids varie au plus d'un facteur
 * `IA.adaptationMax`, et il peut adopter une unité de plus, la meilleure réponse à ce qu'il rencontre.
 * Tout se déduit de sa mémoire (bots/memoire.ts), à chaque réveil.
 */
import { DEFENSES, VAISSEAUX, type DefUnite, type IdDefense, type IdUnite, type IdVaisseau } from '../contenu.ts';
import { valeurUnite } from './memoire.ts';
import { FAMILLES, type Composition } from './profils.ts';
import { IA } from './reglages.ts';
import type { EtatBot } from '../types.ts';

function definition(id: IdUnite): DefUnite {
  return Object.hasOwn(VAISSEAUX, id) ? VAISSEAUX[id as IdVaisseau] : DEFENSES[id as IdDefense];
}

/** Unités qui se battent : les autres (transporteurs, recycleurs) gardent leur poids. */
function combattante(id: IdUnite): boolean {
  const d = definition(id);
  return d.attaque >= 20 || (d.degatsMagiques ?? 0) > 0;
}

/** Vaisseaux de combat assez rapides pour un raid : seuls ceux-là peuvent être adoptés dans une flotte. */
function raideur(id: IdUnite): boolean {
  return combattante(id) && VAISSEAUX[id as IdVaisseau].vitesse >= IA.vitesseMinRaid;
}

/**
 * Avantage d'une unité face à un mélange d'unités adverses (leurs parts en valeur) : ce que le tir
 * rapide lui donne, dans les deux sens. √(son tir rapide moyen contre ces adversaires ÷ leur tir
 * rapide moyen contre elle) : 1 sans tir rapide d'aucun côté, 2,8 pour un pilonneur face à des
 * tourelles (8 tirs contre 1).
 * - Ses tirs se répartissent selon les effectifs adverses, comme au combat.
 * - Ceux des adversaires comptent selon leur puissance de feu.
 * La force brute de l'unité (attaque, coque, prix) n'y entre pas : sa composition de base en tient
 * déjà compte, et la plus grosse unité l'emporterait toujours, quel que soit l'adversaire.
 */
export function avantage(id: IdUnite, adverses: Partial<Record<IdUnite, number>>): number {
  const d = definition(id);
  let effectif = 0;
  let inverse = 0;
  let feu = 0;
  let feuSurElle = 0;
  for (const a in adverses) {
    const part = adverses[a as IdUnite] ?? 0;
    if (part <= 0) continue;
    const n = part / valeurUnite(a as IdUnite);
    const da = definition(a as IdUnite);
    effectif += n;
    inverse += n / (d.tirRapide?.[a as IdUnite] ?? 1);
    feu += n * da.attaque;
    feuSurElle += n * da.attaque * (da.tirRapide?.[id] ?? 1);
  }
  if (effectif <= 0) return 1;
  return Math.sqrt(effectif / inverse / (feu > 0 ? feuSurElle / feu : 1));
}

/**
 * Les poids d'une famille (flotte ou défenses), adaptés aux adversaires retenus. La part totale des
 * unités de combat ne change pas : seules leurs proportions bougent. Tant que la mémoire est mince
 * (moins d'une dizaine d'observations), l'adaptation est atténuée d'autant.
 */
export function adapter<K extends IdUnite>(
  base: Partial<Record<K, number>>,
  adverses: Partial<Record<IdUnite, number>>,
  adoptables: readonly K[],
): Partial<Record<K, number>> {
  let confiance = 0;
  for (const a in adverses) confiance += adverses[a as IdUnite] ?? 0;
  confiance = Math.min(1, confiance);
  const ids = (Object.keys(base) as K[]).filter((id) => (base[id] ?? 0) > 0 && combattante(id));
  if (confiance <= 0 || ids.length === 0) return base;

  const eff = new Map<K, number>();
  let poids = 0;
  let logMoyen = 0;
  for (const id of ids) {
    const e = Math.max(1e-12, avantage(id, adverses));
    eff.set(id, e);
    poids += base[id]!;
    logMoyen += base[id]! * Math.log(e);
  }
  const moyenne = Math.exp(logMoyen / poids);
  const out = { ...base };
  let apres = 0;
  for (const id of ids) {
    const facteur = Math.min(IA.adaptationMax, Math.max(1 / IA.adaptationMax, eff.get(id)! / moyenne)) ** confiance;
    out[id] = base[id]! * facteur;
    apres += out[id]!;
  }
  for (const id of ids) out[id] = (out[id]! * poids) / apres;

  // Une unité de plus : la meilleure réponse à ces adversaires, si elle surclasse nettement les siennes.
  if (confiance >= 0.5) {
    let meilleure: K | null = null;
    let max = IA.adoptionSeuil * moyenne;
    for (const id of adoptables) {
      if (base[id] !== undefined) continue;
      const e = avantage(id, adverses);
      if (e > max) {
        max = e;
        meilleure = id;
      }
    }
    if (meilleure) out[meilleure] = (IA.adoptionPoids * poids) / ids.length;
  }
  return out;
}

const FLOTTE_ADOPTABLE = FAMILLES.flotte.filter(raideur);
const DEFENSE_ADOPTABLE = FAMILLES.defense.filter(combattante);

/** La composition d'un bot, adaptée à ce qu'il a vu chez les autres (flotte) et à ce qui l'a attaqué (défenses). */
export function compositionAdaptee(base: Composition, bot: EtatBot): Composition {
  return {
    ...base,
    flotte: adapter(base.flotte, bot.adverses, FLOTTE_ADOPTABLE),
    defense: adapter(base.defense, bot.assaillants, DEFENSE_ADOPTABLE),
  };
}
