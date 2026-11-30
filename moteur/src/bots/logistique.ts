/**
 * Transports entre les planètes d'un bot : ce qui manque à la recherche et aux unités (`approvisionner`),
 * et le regroupement des ressources pour un gros bâtiment (`regrouper`).
 */
import { RESSOURCES, VALEUR, res, type IdRessource, type Res } from '../contenu.ts';
import { construireBatiment, envoyerFlotte, sauterPortail } from '../commandes.ts';
import { capaciteCargo, total, tresor, valeur } from '../economie.ts';
import { consommation, distance } from '../galaxie.ts';
import { maxFlottes } from '../monde.ts';
import { IA, actif } from './reglages.ts';
import {
  type Ctx,
  type Projet,
  RARES,
  type Rare,
  TRANSPORTEURS,
  enCommande,
  enRouteVers,
  mesOrdres,
  ordonner,
  ressourcesEnRoute,
  transporteursDe,
  transporteursPour,
} from './contexte.ts';
import { CENTRALES } from './batiments.ts';
import { retenue } from './marche.ts';
import { limiteSaut, ressourcesSousValeur } from './portails.ts';
import type { Planete, Vaisseaux } from '../types.ts';

/**
 * Ce qu'une autre planète du bot peut donner de cette ressource : rien si elle en manque
 * elle-même. Sinon, elle garde de quoi payer son prochain bâtiment, puis donne la moitié
 * du reste : l'autre moitié sert à ses propres unités. Les crédits ne se transportent pas.
 */
function donnable(ctx: Ctx, d: Planete, r: IdRessource): number {
  if (r === 'credits' || (ctx.besoins.get(d)?.[r] ?? 0) > 0) return 0;
  const garde = ctx.reserves.get(d)?.[r] ?? 0;
  return Math.floor(Math.max(0, d.stock[r] - garde) / 2);
}

/**
 * La ressource rare qui manque à cette planète peut-elle venir ? Elle est déjà
 * en route ou commandée, une autre planète du bot peut l'envoyer, ou la bourse
 * en vend et la planète peut l'acheter.
 */
export function peutVenir(ctx: Ctx, p: Planete, r: Rare): boolean {
  const { m, j } = ctx;
  if ((enRouteVers(ctx, p)?.[r] ?? 0) > 0 || enCommande(ctx, p, r) > 0) return true;
  for (const d of ctx.planetes) {
    if (d !== p && donnable(ctx, d, r) * VALEUR[r] >= IA.envoiMinValeur && capaciteCargo(transporteursDe(d), j.recherches.soutes) > 0) return true;
  }
  if (p.batiments.comptoir === 0 || tresor(m, j) < m.bourse.reference[r]) return false;
  return m.bourse.ordres.some((o) => o.sens === 'vente' && o.ressource === r && o.joueur !== j.id);
}

/**
 * Ce qui manque aux planètes (recherche au laboratoire, unité prioritaire) :
 * le bot l'envoie depuis ses autres planètes, la plus fournie d'abord, en un
 * seul transport par donneuse. Le mana et l'uranium qui manquent encore
 * s'achètent en bourse sur la planète même (les autres ressources se
 * produisent partout) ; une planète sans comptoir achète sur celle du bot qui
 * a le plus grand comptoir : un envoi suivra.
 */
export function approvisionner(ctx: Ctx): void {
  const { m, j, bot } = ctx;
  if (ctx.besoins.size === 0) return;
  ctx.enRoute ??= ressourcesEnRoute(m, j);
  let envois = 0;
  let achats = mesOrdres(ctx).filter((o) => o.sens === 'achat' && (o.ressource === 'mana' || o.ressource === 'uranium')).length;
  const ref = m.bourse.reference;
  for (const [p, besoin] of ctx.besoins) {
    const manque = res();
    for (const r of RESSOURCES) manque[r] = Math.max(0, (besoin[r] ?? 0) - (ctx.enRoute.get(p.id)?.[r] ?? 0) - enCommande(ctx, p, r));
    if (valeur(manque) <= 0) continue;

    // Depuis les autres planètes du bot : un transport par donneuse, avec tout ce qu'elle peut donner.
    const donne = (d: Planete): Res => {
      const c = res();
      for (const r of RESSOURCES) c[r] = Math.min(manque[r], donnable(ctx, d, r));
      return c;
    };
    const donneuses = ctx.planetes
      .filter((d) => d !== p)
      .map((d) => ({ d, v: valeur(donne(d)) }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v);
    for (const { d } of donneuses) {
      if (valeur(manque) <= 0) break;
      // Par le portail, s'il est prêt : ni soute, ni carburant, ni créneau de flotte.
      const limite = limiteSaut(ctx, d, p);
      if (limite > 0) {
        const saut = ressourcesSousValeur(donne(d), limite);
        const toutLeRare = RARES.some((r) => saut[r] > 0 && saut[r] >= manque[r]);
        if ((valeur(saut) >= IA.envoiMinValeur || toutLeRare) && sauterPortail(m, j.id, d.id, p.id, {}, saut).ok) {
          for (const r of RESSOURCES) manque[r] = Math.max(0, manque[r] - saut[r]);
          continue;
        }
      }
      if (envois >= IA.envoisMax || j.flottesEnVol >= maxFlottes(j)) break;
      const dispo = transporteursDe(d);
      const capacite = capaciteCargo(dispo, j.recherches.soutes);
      if (capacite <= 0) continue;
      // L'hydrogène du trajet reste sur place.
      const charge = donne(d);
      charge.hydrogene = Math.max(0, Math.min(charge.hydrogene, donnable(ctx, d, 'hydrogene') - consommation(dispo, distance(d.coord, p.coord), 1)));
      if (total(charge) > capacite) {
        const k = capacite / total(charge);
        for (const r of RESSOURCES) charge[r] *= k;
      }
      for (const r of RESSOURCES) charge[r] = Math.floor(charge[r]);
      const toutLeRare = RARES.some((r) => charge[r] > 0 && charge[r] >= manque[r]);
      if (valeur(charge) < IA.envoiMinValeur && !toutLeRare) continue;
      if (!envoyerFlotte(m, j.id, d.id, p.coord, 'transport', transporteursPour(dispo, total(charge), j.recherches.soutes), charge).ok) continue;
      envois++;
      for (const r of RESSOURCES) manque[r] = Math.max(0, manque[r] - charge[r]);
    }

    for (const r of RARES) {
      if (manque[r] <= 0 || achats >= IA.achatsRaresMax) continue;

      // En bourse, sur la planète (sans comptoir : sur celle qui a le plus grand).
      const acheteuse =
        p.batiments.comptoir > 0 ? p : ctx.planetes.filter((q) => q.batiments.comptoir > 0).sort((a, b) => b.batiments.comptoir - a.batiments.comptoir)[0];
      if (!acheteuse || (acheteuse !== p && enCommande(ctx, acheteuse, r) > 0)) continue;
      // Fourchette centrée sur la référence (comme pour les ventes) : sinon chaque échange la ferait monter.
      const prix = Math.round(ref[r] * bot.rng.entre(0.95, 1.15) * 100) / 100;
      // Cher : la planète n'en commande qu'une part et attend le reste (voir `retenue`).
      const quantite = Math.min(Math.ceil(manque[r] * retenue(m, r)), Math.floor((tresor(m, j) * 0.8) / prix));
      if (quantite > 0 && ordonner(ctx, acheteuse, 'achat', r, quantite, prix)) achats++;
    }
  }
}

/** Mana ou uranium qui manque à l'ensemble des planètes du bot. */
export function besoinTotal(ctx: Ctx, r: Rare): number {
  let s = 0;
  for (const b of ctx.besoins.values()) s += b[r] ?? 0;
  return s;
}

/**
 * Le bot regroupe ses ressources pour payer un gros bâtiment, comme un joueur.
 * Sinon chaque planète épargne seule pour le sien, et le pillage vide ses
 * réserves : passé une centaine de jours, la prochaine mine coûte environ
 * 150 h de production, quand une planète pillée n'en garde qu'environ 54 h.
 *
 * Un seul projet à la fois : le plus rentable, d'après le score du classement
 * des bâtiments (gain horaire rapporté au coût, urgence de l'énergie), parmi
 * ceux à qui il manque de quoi justifier un transport. Il est mis en file, et
 * démarre de lui-même à l'arrivée des ressources, qui ne restent pas exposées.
 * Les autres planètes lui envoient ce qui manque avec leurs cargos. Les
 * ressources en vol ne se pillent pas. Une planète qui épargne pour sa
 * centrale garde de quoi la payer.
 *
 * Seuls les profils pacifiques regroupent. Leurs unités s'achètent sur le stock
 * des planètes : chez les profils offensifs, expédier ce stock faisait fondre
 * la flotte de combat d'environ 30 % (400 bots, 240 jours à ×8).
 */
export function regrouper(ctx: Ctx, projets: readonly (Projet | null)[]): void {
  const { m, j, profil, planetes } = ctx;
  if (profil.agressivite >= 0.3 || ctx.traits.economie <= IA.competencePatiente || planetes.length < 2) return;
  const creneauLibre = (): boolean => j.flottesEnVol < maxFlottes(j);
  // Un saut de portail ne prend pas de créneau de flotte.
  const portails = actif(m, j, 'portail');
  if (!creneauLibre() && !portails) return;

  // Le projet en cours (déjà en file), sinon le plus rentable parmi ceux qui valent un transport.
  const enRoute = ressourcesEnRoute(m, j);
  let choix: { i: number; manque: Res; score: number } | null = null;
  for (let i = 0; i < planetes.length; i++) {
    const projet = projets[i];
    if (!projet) continue;
    const p = planetes[i];
    const manque = res();
    for (const r of RESSOURCES) manque[r] = Math.max(0, projet.cout[r] - p.stock[r] - (enRoute.get(p.id)?.[r] ?? 0));
    manque.credits = 0; // le trésor est commun : les crédits ne se transportent pas
    if (p.fileBatiments.length > 0) {
      choix = { i, manque, score: Infinity };
      break;
    }
    if (total(manque) >= IA.envoiRegroupementMin && (!choix || projet.score > choix.score)) choix = { i, manque, score: projet.score };
  }
  if (!choix || valeur(choix.manque) <= 0) return;
  const receveur = planetes[choix.i];
  const projet = projets[choix.i]!;
  const manque = choix.manque;

  let envoye = false;
  for (let i = 0; i < planetes.length; i++) {
    const d = planetes[i];
    if (d === receveur) continue;
    if (!creneauLibre() && !portails) break;
    // Une donneuse qui épargne pour sa centrale la garde : l'énergie d'abord.
    const sienne = projets[i];
    const reserve = sienne && CENTRALES.has(sienne.batiment) ? sienne.cout : res();
    // Par le portail, s'il est prêt : ce qui manque, dans la limite du stock (moins sa réserve), sans soute ni carburant.
    const limite = limiteSaut(ctx, d, receveur);
    if (limite > 0) {
      const voulu = res();
      for (const r of RESSOURCES) voulu[r] = Math.max(0, Math.min(manque[r], d.stock[r] - reserve[r]));
      const saut = ressourcesSousValeur(voulu, limite);
      if (total(saut) >= IA.envoiRegroupementMin && sauterPortail(m, j.id, d.id, receveur.id, {}, saut).ok) {
        envoye = true;
        for (const r of RESSOURCES) manque[r] = Math.max(0, manque[r] - saut[r]);
        if (valeur(manque) <= 0) break;
        continue;
      }
    }
    if (!creneauLibre()) continue;
    const dispo: Vaisseaux = {};
    for (const id of TRANSPORTEURS) {
      const n = (d.vaisseaux[id] ?? 0) + (d.abri[id] ?? 0);
      if (n > 0) dispo[id] = n;
    }
    const capacite = capaciteCargo(dispo, j.recherches.soutes);
    if (capacite < IA.envoiRegroupementMin) continue;
    // Ce qui manque, dans la limite du stock (moins sa réserve) ; l'hydrogène du trajet reste sur place.
    const carburant = consommation(dispo, distance(d.coord, receveur.coord), 1);
    const charge = res();
    for (const r of RESSOURCES) {
      charge[r] = Math.floor(Math.max(0, Math.min(manque[r], d.stock[r] - reserve[r] - (r === 'hydrogene' ? carburant : 0))));
    }
    if (total(charge) > capacite) {
      const k = capacite / total(charge);
      for (const r of RESSOURCES) charge[r] = Math.floor(charge[r] * k);
    }
    if (total(charge) < IA.envoiRegroupementMin) continue;
    const envoi = transporteursPour(dispo, total(charge), j.recherches.soutes);
    if (!envoyerFlotte(m, j.id, d.id, receveur.coord, 'transport', envoi, charge).ok) continue;
    envoye = true;
    for (const r of RESSOURCES) manque[r] = Math.max(0, manque[r] - charge[r]);
    if (valeur(manque) <= 0) break;
  }
  if (envoye && receveur.fileBatiments.length === 0) construireBatiment(m, j.id, receveur.id, projet.batiment);
}
