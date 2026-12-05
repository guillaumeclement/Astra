/**
 * Unités des bots : partage du budget entre flotte, défenses, garnison, défense magique, hackers et
 * missiles, et achat selon la composition voulue.
 */
import {
  AGENTS,
  DEFENSES,
  IDS_MISSILES,
  MISSILES,
  REGLES,
  RESSOURCES,
  VAISSEAUX,
  VALEUR,
  res,
  type DefUnite,
  type IdMissile,
  type IdUnite,
  type IdVaisseau,
  type Res,
} from '../contenu.ts';
import { construireUnites, porteeMissiles } from '../commandes.ts';
import {
  atelierDe,
  attenteArcanes,
  debitActuel,
  debiter,
  dureeUnite,
  entrees,
  facteurCryptographie,
  formeParMaitres,
  multiplier,
  placesOccupees,
  placesSilo,
  prerequisOk,
  rythmeArcanes,
  sommeCouts,
  tresor,
  valeur,
} from '../economie.ts';
import { HEURE, JOUR } from '../temps.ts';
import { reliquesSur } from '../reliques.ts';
import { gardeMagique } from './profils.ts';
import { IA, actif } from './reglages.ts';
import { type Ctx, enProduction, hackersPourSurclasser, nbAchetable, noterBesoin } from './contexte.ts';
import { manaPourRecherche } from './recherches.ts';
import { acheterEspions } from './corruption.ts';
import { peutVenir } from './logistique.ts';
import { reliquesEnVue, rivauxAPortee } from './reperage.ts';
import type { LotChantier, Planete, Rapport, Vaisseaux } from '../types.ts';

/**
 * Crédits que chaque planète consacre à ses unités : le trésor, moins ce que
 * gardent les bâtiments (à proportion de la part économique du profil, comme
 * les autres ressources), partagé selon la production de crédits de chacune.
 */
export function repartirCredits(ctx: Ctx, reserves: readonly (Res | null)[]): number[] {
  const k = 1 - partHorsEpargne(ctx);
  const garde = reserves.reduce((s, r) => s + (r?.credits ?? 0), 0);
  const libre = Math.max(0, tresor(ctx.m, ctx.j) - k * garde);
  const debits = ctx.planetes.map((p) => Math.max(0, debitActuel(p).credits));
  const somme = debits.reduce((s, d) => s + d, 0);
  return debits.map((d) => (somme > 0 ? (libre * d) / somme : libre / debits.length));
}

/** Part du surplus que le bot ne met pas de côté pour ses bâtiments : sa part militaire ; pour un arcaniste, celle de son armée de mages. */
function partHorsEpargne(ctx: Ctx): number {
  return Math.max(ctx.partMilitaire, ctx.profil.arcanes?.partArmee ?? 0);
}

export function acheterUnites(ctx: Ctx, p: Planete, reserve: Res | null, credits: number): void {
  const { m, j, bot, profil } = ctx;
  // On ne met de côté pour le prochain bâtiment qu'à proportion de la part
  // économique du profil : un raideur arme sa flotte même en période d'épargne.
  const k = 1 - partHorsEpargne(ctx);
  const budget = res();
  for (const r of RESSOURCES) budget[r] = Math.max(0, p.stock[r] - k * (reserve?.[r] ?? 0));
  budget.credits = credits; // sa part du trésor (voir `repartirCredits`)
  // Le laboratoire garde le mana de la recherche qu'il attend : sinon les unités magiques le prendraient à
  // chaque arrivage (avec la défense magique, Maîtrise des arcanes 4 au lieu de 7 au jour 180).
  budget.mana = Math.max(0, budget.mana - manaPourRecherche(ctx, p));
  // Attaqué récemment : le bot renforce ses défenses et ses hackers.
  const recent = bot.derniereAttaqueSubie !== null && m.t - bot.derniereAttaqueSubie < 2 * JOUR;
  // Souvent pillé (raids subis par jour de jeu) : il renforce ses défenses durablement, pas seulement après une attaque.
  const pression = Math.min(2, j.bilan.raidsSubis / Math.max(1, (m.t - j.arrivee) / JOUR));
  // Une planète qui porte une relique est la cible de tout l'univers.
  const menace = (recent ? 2 : 1) * (1 + pression) * (reliquesSur(m, p).length > 0 ? IA.menaceRelique : 1);

  if (p.batiments.centreEspionnage > 0) acheterHackers(ctx, p, budget, recent ? 3 : 1);
  if (p.batiments.centreEspionnage > 0) acheterEspions(ctx, p, budget);
  if (p.batiments.siloMissiles > 0) acheterMissiles(ctx, p, multiplier(budget, ctx.partMilitaire));

  // Garnison (caserne, tour des arcanes) : elle reste sur la planète et la défend,
  // dans une limite proportionnelle au développement (sinon, nourriture et crédits
  // abondants donneraient des armées démesurées). Celle qui est à l'abri compte
  // aussi : le bot ne rachète pas des unités qu'il a mises de côté. La défense
  // magique n'y compte pas, et passe après : plafonnée, la garnison ne lui prend
  // pas tout le mana, alors que l'inverse privait la planète de ses maîtres.
  const avecMagie = profil.partMagie > 0;
  if (p.batiments.caserne > 0) {
    const garnison: Vaisseaux = {};
    const compte = (id: IdVaisseau): boolean => VAISSEAUX[id].terrestre === true && !(avecMagie && gardeMagique(id));
    for (const [id, n] of entrees(p.vaisseaux)) if (compte(id)) garnison[id] = n;
    for (const [id, n] of entrees(p.abri)) if (compte(id)) garnison[id] = (garnison[id] ?? 0) + n;
    // ×2 le 28/11/2026 (1 000 avant) : 53 à 73 % des planètes avec caserne étaient à leur plafond au jour 180 à ×8,
    // avec 4 à 8 M de nourriture en stock.
    const plafond = 2000 * (1 + ctx.progression) ** 2 * (1 + profil.partGarnison * 10);
    if (valeurPourPlafond(garnison) < plafond) {
      // Le mana ne sert qu'à la recherche (servie avant) et aux unités magiques : la garnison
      // dispose de tout le stock. Sinon le mana acheté pour elle ne suffirait jamais (5 % du stock).
      const budgetGarnison = multiplier(budget, profil.partGarnison);
      budgetGarnison.mana = budget.mana;
      acheterSelon(ctx, p, ctx.composition.garnison, VAISSEAUX, garnison, budgetGarnison, IA.lotGarnison);
    }
  }

  // Défense magique (profils défensifs) : des lanceurs de sorts achetés comme des défenses, sans plafond,
  // et davantage après des attaques. Ils restent en position quand le reste se met à l'abri.
  if (avecMagie && p.batiments.tourArcanes > 0) {
    const lanceurs: Vaisseaux = {};
    for (const src of [p.vaisseaux, p.abri]) for (const [id, n] of entrees(src)) if (gardeMagique(id)) lanceurs[id] = (lanceurs[id] ?? 0) + n;
    // Tout le mana que la garnison a laissé (hors celui de la recherche).
    const budgetMagie = multiplier(budget, Math.min(0.3, profil.partMagie * menace));
    budgetMagie.mana = Math.max(0, Math.min(budget.mana, p.stock.mana - manaPourRecherche(ctx, p)));
    acheterSelon(ctx, p, ctx.composition.magie, VAISSEAUX, lanceurs, budgetMagie, IA.lotGarnison);
  }
  if (p.batiments.chantierSpatial === 0) return;

  // Les profils offensifs gardent quelques sondes sur leur planète principale ; le corrupteur, beaucoup.
  // Les autres aussi, dès qu'une relique est en vue dans leur galaxie, ou qu'un rival est à leur portée.
  if ((profil.agressivite >= 0.3 || profil.corruption || reliquesEnVue(ctx).length > 0 || rivauxAPortee(ctx).length > 0) && p.id === j.planetes[0]) {
    const manque = (profil.corruption?.sondesGardees ?? profil.conquete?.sondesGardees ?? 6) - (p.vaisseaux.sonde ?? 0) - enProduction(p, 'sonde');
    if (manque > 0 && prerequisOk(j, p, VAISSEAUX.sonde.prerequis)) {
      const nb = Math.min(manque, nbAchetable(VAISSEAUX.sonde.cout, budget, 1));
      if (nb > 0 && construireUnites(m, j.id, p.id, 'sonde', nb).ok) debiter(budget, multiplier(VAISSEAUX.sonde.cout, nb));
    }
  }

  // Au plus 60 % du budget (flotte comprise) : au-delà, la défense étoufferait l'économie qu'elle protège.
  // Le chasseur de reliques fortifie la planète qui porte les siennes, au-delà de ce plafond.
  const defenseRelique = reliquesSur(m, p).length > 0 ? profil.reliques?.defenseRelique : undefined;
  const partDefense = defenseRelique ?? Math.min(0.6 - profil.partMilitaire, profil.partDefense * menace);
  // Flotte et défenses partagent la file du chantier : les profils pacifiques servent d'abord leurs défenses.
  const defenseDabord = profil.agressivite < 0.3 || defenseRelique !== undefined;
  if (defenseDabord) acheterSelon(ctx, p, ctx.composition.defense, DEFENSES, p.defenses, multiplier(budget, partDefense));
  acheterSelon(ctx, p, ctx.composition.flotte, VAISSEAUX, p.vaisseaux, multiplier(budget, ctx.partMilitaire));
  if (!defenseDabord) acheterSelon(ctx, p, ctx.composition.defense, DEFENSES, p.defenses, multiplier(budget, partDefense));
}

/** Valeur d'un coût, la nourriture comptée à son ancien prix (IA.nourritureAncienPrix). */
function valeurAncienne(cout: Res): number {
  return valeur(cout) - (1 - IA.nourritureAncienPrix) * cout.nourriture * VALEUR.nourriture;
}

/** Valeur d'une garnison face à son plafond, la nourriture à son ancien prix. */
function valeurPourPlafond(garnison: Vaisseaux): number {
  return valeurAncienne(sommeCouts(garnison, VAISSEAUX));
}

/**
 * Hackers du bot. Ils travaillent en réseau : ceux de toutes ses planètes
 * comptent ensemble, face au trésor entier. Au piratage, c'est tout ou rien :
 * il faut en avoir plus que l'adversaire. Le bot raisonne comme un joueur :
 * - dissuasion : une petite part de son trésor ;
 * - défense : un de plus que les pirates déjà subis (le rapport de combat
 *   donne leur nombre), si les crédits à protéger valent la dépense ;
 * - attaque : un de plus que les cibles riches repérées, si le butin vaut la dépense.
 * La première planète qui a un centre d'espionnage les forme.
 */
function acheterHackers(ctx: Ctx, p: Planete, budget: Res, menace: number): void {
  const def = AGENTS.hacker;
  const prix = def.cout.credits;
  let presents = 0;
  for (const q of ctx.planetes) presents += (q.agents.hacker ?? 0) + enProduction(q, 'hacker');
  const credits = tresor(ctx.m, ctx.j);
  const enJeu = credits * REGLES.tauxPiratage;
  const part = Math.min(0.5, ctx.profil.partHackers * menace);
  let voulu = Math.floor((part * (credits + presents * prix)) / prix);
  // La force des pirates subis (leurs hackers, bonifiés par leur Cryptographie), ramenée à ses propres hackers.
  const hostiles = Math.floor(ctx.bot.hackersHostiles / facteurCryptographie(ctx.j.recherches.cryptographie)) + 1;
  if (hostiles > voulu && (hostiles - presents) * prix < enJeu) voulu = hostiles;
  if (ctx.profil.corruption?.pirate !== false) voulu = Math.max(voulu, hackersPourPirater(ctx));
  const quota = quotaHackers(ctx);
  const nb = Math.min(voulu - presents, nbAchetable(def.cout, budget, 1), placesHackers(ctx, p), Math.floor(quota));
  if (nb > 0 && construireUnites(ctx.m, ctx.j.id, p.id, 'hacker', nb).ok) {
    budget.credits -= nb * prix;
    if (quota !== Infinity) ctx.bot.quotaHackers = { t: ctx.m.t, reste: quota - nb };
  }
}

/**
 * Hackers qu'il peut encore commander aujourd'hui : `IA.hackersParJour` par jour de jeu, pour toutes ses planètes.
 * Ce qu'il en restait à sa dernière commande, plus ce qui s'est reconstitué depuis, sans dépasser un jour de quota.
 */
function quotaHackers(ctx: Ctx): number {
  if (!actif(ctx.m, ctx.j, 'fileHackers')) return Infinity;
  const q = ctx.bot.quotaHackers;
  if (!q) return IA.hackersParJour;
  return Math.min(IA.hackersParJour, q.reste + ((ctx.m.t - q.t) * IA.hackersParJour) / JOUR);
}

/**
 * Remplit le silo. Si un voisin à portée a des missiles (rapport récent), le
 * bot prépare d'abord de la contre-batterie ; sinon, le missile de frappe le
 * plus lourd débloqué et abordable.
 */
function acheterMissiles(ctx: Ctx, p: Planete, budget: Res): void {
  const libres = placesSilo(p) - placesOccupees(p);
  if (libres <= 0) return;
  const priorite: IdMissile[] = siloAPortee(ctx, p) ? ['missileContreBatterie'] : [];
  for (const id of [...priorite, ...[...IDS_MISSILES].reverse().filter((x) => !MISSILES[x].destruction)]) {
    const d = MISSILES[id];
    if (ctx.j.recherches.ogives < d.ogives) continue;
    const nb = Math.min(Math.floor(libres / d.places), nbAchetable(d.cout, budget, 1));
    if (nb > 0 && construireUnites(ctx.m, ctx.j.id, p.id, id, nb).ok) return;
  }
}

/** Le rapport récent d'un silo adverse garni, à portée de cette planète (celui qui contient le plus de missiles). */
export function siloAPortee(ctx: Ctx, p: Planete): Rapport | null {
  const { m, j } = ctx;
  const portee = porteeMissiles(j);
  let choix: Rapport | null = null;
  let meilleur = 0;
  for (const r of j.rapports.values()) {
    if (!r.missiles || m.t - r.t > 12 * HEURE) continue;
    const cible = m.planetes[r.planete];
    if (cible.proprietaire !== r.proprietaire || cible.coord.g !== p.coord.g || Math.abs(cible.coord.s - p.coord.s) > portee) continue;
    const v = valeur(sommeCouts(r.missiles, MISSILES));
    if (v > meilleur) {
      meilleur = v;
      choix = r;
    }
  }
  return choix;
}

/** Un hacker de plus que la mieux protégée des cibles fraîchement espionnées dont les crédits valent la dépense. */
function hackersPourPirater(ctx: Ctx): number {
  const prix = AGENTS.hacker.cout.credits;
  let besoin = 0;
  for (const r of ctx.j.rapports.values()) {
    if (r.exploite || !r.agents || ctx.m.t - r.t > IA.rapportFrais) continue;
    const n = hackersPourSurclasser(ctx.j, r);
    if (n > besoin && r.ressources.credits * REGLES.tauxPiratage > 2 * n * prix) besoin = n;
  }
  return besoin;
}

/**
 * Fait tendre la planète vers la composition voulue : achète, avec tout le
 * budget, le type d'unité débloqué le plus en retard sur sa part visée. Découper
 * le budget entre tous les types laisserait des parts trop petites pour payer
 * la moindre unité.
 *
 * S'il manque à l'unité prioritaire de quoi en payer `lot` sur le stock de la
 * planète, le bot le fait venir (voir `approvisionner`) et l'attend. Si c'est
 * du mana ou de l'uranium qui ne peut pas venir, il prend l'unité payable
 * suivante, même en avance sur sa part : sinon une ressource rare absente
 * gelait toute la composition (une garnison sans mana n'achetait plus
 * d'infanterie, et la nourriture s'empilait). Les autres ressources se
 * produisent sur place : il les attend.
 */
function acheterSelon<K extends IdUnite>(
  ctx: Ctx,
  p: Planete,
  composition: Partial<Record<K, number>>,
  defs: Record<K, DefUnite>,
  presents: Partial<Record<K, number>>,
  budget: Res,
  lot = 3,
): void {
  const dispo: { id: K; poids: number; valeur: number }[] = [];
  let sommePoids = 0;
  let sommeValeurs = 0;
  for (const [id, poids] of entrees(composition)) {
    if (!prerequisOk(ctx.j, p, defs[id].prerequis)) continue;
    // Les parts se comptent en valeur, la nourriture à son ancien prix (voir IA.nourritureAncienPrix).
    const v = ((presents[id] ?? 0) + enProduction(p, id)) * valeurAncienne(defs[id].cout);
    dispo.push({ id, poids, valeur: v });
    sommePoids += poids;
    sommeValeurs += v;
  }
  if (sommePoids === 0) return;
  const classees = dispo
    .map((u) => ({ id: u.id, retard: u.poids / sommePoids - (sommeValeurs > 0 ? u.valeur / sommeValeurs : 0) }))
    .sort((a, b) => b.retard - a.retard);
  const retards = classees.filter((u) => u.retard > 0 || sommeValeurs === 0);
  const acheter = (id: K): boolean => {
    const nb = Math.min(nbAchetable(defs[id].cout, budget, 1), placesEnFile(ctx, p, id, defs[id]));
    if (nb < 1) return false;
    construireUnites(ctx.m, ctx.j.id, p.id, id, nb);
    return true;
  };
  for (const { id } of retards) if (acheter(id)) return;

  // Rien d'abordable. S'il manque à l'unité prioritaire une ressource absente du stock, on note le besoin de la planète.
  const prioritaire = retards[0];
  if (!prioritaire) return;
  const cout = defs[prioritaire.id].cout;
  let injoignable = false;
  for (const r of RESSOURCES) {
    if (cout[r] === 0) continue;
    const voulu = cout[r] * lot;
    if (voulu > p.stock[r]) noterBesoin(ctx, p, r, voulu - p.stock[r]);
    if ((r === 'mana' || r === 'uranium') && cout[r] > budget[r] && !peutVenir(ctx, p, r)) injoignable = true;
  }
  // Bloquée par une ressource rare qui ne peut pas venir : l'unité payable suivante.
  if (injoignable) for (const { id } of classees) if (id !== prioritaire.id && acheter(id)) return;
}

/** Durée de production restante d'une file (le premier lot est compté entier). */
export function attente(file: readonly LotChantier[]): number {
  let s = 0;
  for (const lot of file) s += lot.restant * lot.dureeUnitaire;
  return s;
}

/**
 * Nombre de hackers qui tiennent encore dans la file du centre d'espionnage, comme pour les autres ateliers
 * (`IA.attenteAtelierMax`). Les espions et contre-espions, peu nombreux, ne sont pas limités : ils passent
 * derrière un jour de hackers au plus (avant, derrière des mois). Sans cette limite, un bot riche payait d'avance des hackers qu'il
 * recevrait dans des mois : au bout de deux ans, 31 bots sur 400 avaient plus d'un jour de formation en file,
 * 11 plus d'un mois (641 jours pour le pire), et 15 G de crédits y dormaient (le tiers des trésors).
 */
function placesHackers(ctx: Ctx, p: Planete): number {
  if (!actif(ctx.m, ctx.j, 'fileHackers')) return Infinity;
  const libre = IA.attenteAtelierMax - attente(p.fileEspionnage);
  if (libre <= 0) return 0;
  return Math.max(1, Math.floor(libre / dureeUnite(ctx.m, AGENTS.hacker.cout, p.batiments.centreEspionnage, p.batiments.fabriqueMoleculaire)));
}

/** Nombre d'unités de ce type qui tiennent encore dans la file de leur atelier. */
function placesEnFile(ctx: Ctx, p: Planete, id: IdUnite, def: DefUnite): number {
  if (formeParMaitres(id)) {
    // File des arcanes : elle avance au rythme des maîtres en position (ou de la tour seule, sans maître).
    const libre = IA.attenteAtelierMax - attenteArcanes(p);
    if (libre <= 0) return 0;
    return Math.max(1, Math.floor((libre * rythmeArcanes(p)) / dureeUnite(ctx.m, def.cout, 0, p.batiments.fabriqueMoleculaire)));
  }
  const atelier = atelierDe(def);
  const file = atelier === 'chantierSpatial' ? p.chantier : p.caserne;
  const libre = IA.attenteAtelierMax - attente(file);
  if (libre <= 0) return 0;
  return Math.max(1, Math.floor(libre / dureeUnite(ctx.m, def.cout, p.batiments[atelier], p.batiments.fabriqueMoleculaire)));
}
