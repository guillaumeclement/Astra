/** Espions des bots : contre-espions, espions, et réseaux de corruption lancés vers les cibles rentables. */
import { AGENTS, ESPIONS, IDS_PRODUCTEURS, PILLABLES, PRODUCTEURS, VALEUR, type IdBatiment, type Res } from '../contenu.ts';
import { construireUnites, corrompre, rappelerReseau } from '../commandes.ts';
import { espionsPourPlafond, maxReseaux, tauxParEspion } from '../espions.ts';
import { debitActuel, debiter, multiplier, prerequisOk, prodProducteur, tresor } from '../economie.ts';
import { JOUR, rythmeEco } from '../temps.ts';
import { IA } from './reglages.ts';
import { type Ctx, enProduction, meilleurePlanete, nbAchetable, protege } from './contexte.ts';
import type { Monde, Planete } from '../types.ts';

/**
 * Contre-espions voulus sur une planète : un par tranche de 25 000 de
 * production horaire (dissuasion) ; si une fuite est visible, 1,5 fois le
 * nombre d'espions qu'elle trahit au plus (la fuite / la part d'un espion sans
 * recherche).
 */
function contreEspionsVoulus(p: Planete): number {
  const dissuasion = Math.floor(productionVolable(p) / 25_000);
  const riposte = p.fuite > 0 ? Math.ceil((1.5 * p.fuite) / ESPIONS.tauxParEspion) : 0;
  return Math.max(dissuasion, riposte);
}

/** Production horaire d'une planète qu'un réseau pourrait détourner (valeur). */
function productionVolable(p: Planete): number {
  const d = debitActuel(p);
  let v = 0;
  for (const r of PILLABLES) v += Math.max(0, d[r]) * VALEUR[r];
  return v * 3600;
}

/**
 * Agents salariés d'une planète : ses contre-espions d'abord, puis, sur la
 * planète d'où partent les raids d'un profil offensif, les espions de quoi
 * lancer les réseaux qu'il s'autorise (le corrupteur : sur toutes ses
 * planètes). Jamais plus que la planète ne peut payer : leur solde (réseaux
 * qui en sont partis compris) reste sous le quart de ses crédits produits
 * (`partSolde` chez le corrupteur). Au plus la moitié du budget.
 */
export function acheterEspions(ctx: Ctx, p: Planete, budget: Res): void {
  const { m, j } = ctx;
  let enMission = 0;
  for (const id of j.reseaux) {
    const r = m.reseaux.get(id)!;
    if (r.origine === p.id) enMission += r.espions;
  }
  const cor = ctx.profil.corruption;
  let places = Math.floor(((cor?.partSolde ?? 0.25) * p.prodParSec.credits * 3600) / (ESPIONS.solde * rythmeEco(m.config))) - enMission;
  const acheter = (id: 'contreEspion' | 'espion', voulu: number): void => {
    const def = AGENTS[id];
    if (!prerequisOk(j, p, def.prerequis)) return;
    const presents = (p.agents[id] ?? 0) + enProduction(p, id);
    places -= presents;
    const nb = Math.min(voulu - presents, places, nbAchetable(def.cout, budget, 0.5));
    if (nb > 0 && construireUnites(m, j.id, p.id, id, nb).ok) {
      debiter(budget, multiplier(def.cout, nb));
      places -= nb;
    }
  };
  acheter('contreEspion', contreEspionsVoulus(p));
  // Le corrupteur, sur chacune de ses planètes : de quoi lancer deux réseaux de plus, au plafond de détournement.
  if (cor) {
    if (ctx.progression >= cor.des) acheter('espion', 2 * espionsPourPlafond(j));
    return;
  }
  // Pas de réseaux avant d'avoir de quoi payer les pots-de-vin : en début de partie, les crédits manquent.
  if (ctx.profil.agressivite >= 0.3 && p === ctx.origineRaids && ctx.progression >= 12) {
    acheter('espion', IA.espionsParReseau * Math.max(0, maxReseaux(j) - j.reseaux.length));
  }
}

/** Production horaire (valeur) d'une cible d'après les bâtiments d'un rapport : seules les mines, sans l'énergie. */
export function productionEstimee(m: Monde, batiments: Record<IdBatiment, number>, cible: Planete): number {
  let v = 0;
  for (const id of IDS_PRODUCTEURS) {
    const r = PRODUCTEURS[id].ressource;
    if (r === 'credits' || batiments[id] === 0) continue;
    v += prodProducteur(id, batiments[id], cible) * VALEUR[r];
  }
  return v * rythmeEco(m.config);
}

/**
 * Corruption, chez les profils offensifs (un réseau de plus, jusqu'à leur
 * niveau d'Espionnage) et le corrupteur (plusieurs par réveil, sans limite) :
 * vers la cible la plus rentable parmi les rapports récents assez détaillés (bâtiments connus).
 * Gain net horaire = butin × (1 - pots-de-vin) - solde, réduit selon les
 * contre-espions vus dans le rapport. Les réseaux décimés sont rappelés.
 */
export function lancerReseaux(ctx: Ctx): void {
  const { m, j, profil } = ctx;
  for (const id of [...j.reseaux]) {
    const r = m.reseaux.get(id)!;
    if (r.retour === null && m.t >= r.arrivee && r.espions < 5) rappelerReseau(m, j.id, id);
  }
  const visees = new Set(j.reseaux.map((id) => m.reseaux.get(id)!.cible));
  // Le corrupteur : plusieurs réseaux par réveil, sans autre limite que ses espions, ses crédits et ses rapports,
  // chacun depuis sa planète qui a le plus d'espions.
  const cor = profil.corruption;
  if (cor) {
    if (ctx.progression < cor.des) return;
    for (let k = 0; k < cor.parReveil; k++) {
      if (!lancerUnReseau(ctx, meilleurePlanete(ctx.planetes, (p) => p.agents.espion ?? 0), visees)) return;
    }
    return;
  }
  if (profil.agressivite < 0.3 || j.reseaux.length >= maxReseaux(j)) return;
  lancerUnReseau(ctx, ctx.origineRaids, visees);
}

/** Lance un réseau depuis cette planète vers la cible la plus rentable qui n'en a pas déjà un. */
function lancerUnReseau(ctx: Ctx, o: Planete, visees: Set<number>): boolean {
  const { m, j } = ctx;
  const dispo = o.agents.espion ?? 0;
  if (dispo < 10) return false;
  const n = Math.min(dispo, espionsPourPlafond(j));
  const taux = tauxParEspion(j);
  let choix: { cible: Planete; score: number; potsDeVin: number } | null = null;
  for (const r of j.rapports.values()) {
    if (!r.batiments || m.t - r.t > 2 * JOUR || visees.has(r.planete)) continue;
    const cible = m.planetes[r.planete];
    if (cible.proprietaire !== r.proprietaire || protege(ctx, m.joueurs[cible.proprietaire])) continue;
    const butin = productionEstimee(m, r.batiments, cible) * n * taux;
    const net = butin * (1 - ESPIONS.potsDeVin) - n * ESPIONS.solde * rythmeEco(m.config);
    const score = net / (1 + (r.agents?.contreEspion ?? 0) / n);
    if (net > 0 && (!choix || score > choix.score)) choix = { cible, score, potsDeVin: butin * ESPIONS.potsDeVin };
  }
  // Le trésor paie : il lui faut un jour de pots-de-vin d'avance, sinon la solde ne suivrait plus.
  if (!choix || tresor(m, j) < 24 * choix.potsDeVin) return false;
  if (!corrompre(m, j.id, o.id, choix.cible.coord, n).ok) return false;
  visees.add(choix.cible.id);
  return true;
}
