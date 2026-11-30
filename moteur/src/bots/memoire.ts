/**
 * Mémoire des bots : ce qu'ils retiennent de ce qu'ils voient et subissent, d'un réveil à l'autre.
 * Elle se remplit au fil des événements (rapport d'espionnage reçu, attaque subie), comme les
 * messages d'un joueur ; l'IA la lit à chaque réveil (voir adaptation.ts, reperage.ts, raids.ts).
 */
import { DEFENSES, IDS_DEFENSES, IDS_VAISSEAUX, VAISSEAUX, type IdUnite } from '../contenu.ts';
import { entrees, valeur } from '../economie.ts';
import { IA } from './reglages.ts';
import type { Defenses, EtatBot, Rival, Vaisseaux } from '../types.ts';

const VALEURS = new Map<IdUnite, number>();
for (const id of IDS_VAISSEAUX) VALEURS.set(id, valeur(VAISSEAUX[id].cout));
for (const id of IDS_DEFENSES) VALEURS.set(id, valeur(DEFENSES[id].cout));

/** Valeur d'une unité (vaisseau, troupe ou défense). */
export function valeurUnite(id: IdUnite): number {
  return VALEURS.get(id) ?? 0;
}

/**
 * Nombre de fois que la mémoire des unités adverses d'un bot a changé depuis le lancement : sa
 * composition adaptée n'est recalculée qu'alors (voir `compositionDe`). Rien n'est sauvegardé : au
 * chargement, elle est recalculée une fois, à l'identique.
 */
const versions = new WeakMap<EtatBot, number>();
export function versionMemoire(bot: EtatBot): number {
  return versions.get(bot) ?? 0;
}

/**
 * Fait entrer des unités dans une mémoire d'unités adverses : une moyenne glissante de leurs parts en
 * valeur. Chaque observation pèse `IA.oubliAdverses` : une grosse planète ne compte pas plus qu'une
 * petite, c'est la fréquence de ce qu'il rencontre qui compte. Les parts infimes sont oubliées.
 */
function retenir<K extends IdUnite>(memoire: Partial<Record<K, number>>, unites: Partial<Record<K, number>>): void {
  let somme = 0;
  for (const [id, n] of entrees(unites)) somme += n * valeurUnite(id);
  if (somme <= 0) return;
  const k = IA.oubliAdverses;
  for (const id in memoire) {
    const v = memoire[id]! * (1 - k);
    if (v < 0.001) delete memoire[id];
    else memoire[id] = v;
  }
  for (const [id, n] of entrees(unites)) memoire[id] = (memoire[id] ?? 0) + (k * n * valeurUnite(id)) / somme;
}

/** Un rapport d'espionnage lui montre des vaisseaux en position et des défenses : il s'en souvient. */
export function noterAdverses(bot: EtatBot, vaisseaux: Vaisseaux | undefined, defenses: Defenses | undefined): void {
  retenir<IdUnite>(bot.adverses, { ...vaisseaux, ...defenses });
  versions.set(bot, versionMemoire(bot) + 1);
}

/** Une flotte l'attaque : il retient sa composition (le rapport de combat la donne). */
export function noterAssaillants(bot: EtatBot, flotte: Vaisseaux): void {
  retenir(bot.assaillants, flotte);
  versions.set(bot, versionMemoire(bot) + 1);
}

/** Ce qu'un rival lui a coûté, à cette date : la rancune s'efface de moitié en `IA.demiVieRancune`. */
export function rancune(r: Rival, t: number): number {
  return r.subi * 2 ** (-(t - r.t) / IA.demiVieRancune);
}

/**
 * Un joueur l'a attaqué : il retient qui, d'où, et ce que cela lui a coûté (unités détruites, butin,
 * crédits piratés). Il garde ceux qui lui ont coûté le plus.
 */
export function noterRival(bot: EtatBot, t: number, joueur: number, planete: number, cout: number): void {
  if (cout <= 0) return;
  const ancien = bot.rivaux.find((r) => r.joueur === joueur);
  const rival: Rival = {
    joueur,
    planete,
    subi: (ancien ? rancune(ancien, t) : 0) + cout,
    t,
    sonde: ancien?.sonde ?? null,
    juge: ancien?.juge ?? null,
    aPortee: ancien?.aPortee ?? false,
  };
  bot.rivaux = [...bot.rivaux.filter((r) => r !== ancien), rival].sort((a, b) => rancune(b, t) - rancune(a, t)).slice(0, IA.rivauxMax);
}
