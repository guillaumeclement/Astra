/** Bourse des bots : ventes des surplus, achats de ce qui manque, bonnes affaires, et intérêt de chaque ressource. */
import { ECHANGEABLES, VALEUR, type IdEchangeable, type IdRessource, type Res } from '../contenu.ts';
import { annulerOrdre, purgerBourse } from '../bourse.ts';
import { debitActuel, tresor } from '../economie.ts';
import { JOUR } from '../temps.ts';
import { IA } from './reglages.ts';
import { type Ctx, type Rare, enCommande, meilleurePlanete, mesOrdres, ordonner } from './contexte.ts';
import { besoinTotal } from './logistique.ts';
import type { Monde, Planete } from '../types.ts';

/**
 * Le bot achète les ressources rares qui lui manquent, et vend ce qui déborde
 * de ses stocks (ou les ressources rares dont il n'a pas l'usage), autour du
 * prix de référence. Peu d'ordres à la fois, comme un joueur.
 */
export function commercer(ctx: Ctx): void {
  const { m, j, bot } = ctx;
  const comptoirs = ctx.planetes.filter((p) => p.batiments.comptoir > 0);
  if (comptoirs.length === 0) return;
  purgerBourse(m);
  ctx.ordres = null;
  const ouverts = mesOrdres(ctx);
  // Achats et ventes ont chacun leurs places : des achats en attente n'empêchent pas de vendre.
  // (Le mana et l'uranium qui manquent s'achètent à chaque réveil, sur la planète qui en a besoin : voir `approvisionner`.)
  const ventes = ouverts.filter((o) => o.sens === 'vente').length;
  const ref = m.bourse.reference;
  const arrondi = (x: number): number => Math.round(x * 100) / 100;

  // Une vente par réflexion : le surplus qui vaut le plus cher, parmi les ressources qui trouvent
  // preneur (un ordre d'achat ouvert, ou un échange depuis deux jours). Mettre en vente ce que personne
  // n'achète (nourriture, hydrogène en surabondance) occupait les places de vente sans rien rapporter,
  // et le cristal, très demandé, n'en trouvait plus. L'ordre reste au carnet si aucun acheteur ne
  // le prend aussitôt : les acheteurs viennent alors le prendre à son prix, centré sur la référence.
  if (ventes >= IA.ventesMax) return;
  const demandees = new Set<IdEchangeable>();
  for (const o of m.bourse.ordres) if (o.sens === 'achat' && o.joueur !== j.id) demandees.add(o.ressource);
  let choix: { r: IdEchangeable; p: Planete; quantite: number; prix: number; valeur: number } | null = null;
  for (const r of ECHANGEABLES) {
    const echangee = (m.bourse.historique[r][0]?.t ?? -Infinity) > m.t - 2 * JOUR;
    if ((!demandees.has(r) && !echangee) || ouverts.some((o) => o.ressource === r && o.sens === 'vente')) continue;
    const p = meilleurePlanete(comptoirs, (q) => q.stock[r]);
    const rare = r === 'mana' || r === 'uranium';
    const rareInutile = rare && !ctx.rares.has(r);
    // Surplus : ce qui dépasse une réserve de confort (un jour de production, au moins 30 000).
    // Quand le prix monte, la réserve fond : le bot vend plus volontiers ce qui se paie cher.
    // Mana et uranium : il garde en plus de quoi couvrir ses besoins (recherches, unités).
    const cherte = Math.max(1, ref[r] / VALEUR[r]);
    let reserve = Math.max(30_000 / cherte, (24 * 3600 * p.prodParSec[r]) / cherte ** 2);
    if (rare) reserve = Math.max(reserve, stockUtileRare(ctx, r as Rare) + 3 * besoinTotal(ctx, r as Rare));
    // Sous sa valeur de base, la réserve grossit (×2 à 0,7 ×, ×11 au prix plancher) : le bot garde son
    // stock plutôt que de le brader. Sans ce frein, le moindre surplus faisait glisser le prix au plancher.
    reserve /= Math.min(1, ref[r] / VALEUR[r]) ** 2;
    const surplus = rareInutile ? p.stock[r] - 200 : p.stock[r] - reserve;
    if (surplus < (rareInutile ? 300 : 2000)) continue;
    const quantite = Math.floor(surplus * 0.5);
    // Prix plancher : on ne brade pas en dessous de 30 % de la valeur de base. (Vendre au prix du
    // meilleur acheteur faisait passer chaque échange au-dessus de la référence : les prix montaient
    // jusqu'aux plafonds.)
    const prix = Math.max(VALEUR[r] * 0.3, ref[r] * bot.rng.entre(0.9, 1.1));
    const v = surplus * ref[r];
    if (quantite > 0 && (!choix || v > choix.valeur)) choix = { r, p, quantite, prix, valeur: v };
  }
  if (choix) ordonner(ctx, choix.p, 'vente', choix.r, choix.quantite, arrondi(choix.prix));
}

/** Ressources que le marchand négocie (la nourriture ne trouve pas preneur). */
const NEGOCE = ['metal', 'cristal', 'hydrogene', 'mana', 'uranium'] as const;

/**
 * Le marchand tient le marché : sur sa planète au plus grand comptoir, une offre d'achat et une offre de
 * vente par ressource, à `marge` du prix de référence de part et d'autre. Il gagne l'écart, commission
 * déduite, et le carnet a toujours quelqu'un en face.
 * - Achats : une part de son trésor libre, répartie entre les ressources. Rien au-dessus de `plafondAchat`
 *   fois la valeur de base (il ne suit pas une flambée), ni d'une ressource dont il a déjà pour plus que
 *   son trésor.
 * - Ventes : la moitié de ce que la planète a en plus de ce qu'elle garde pour son bâtiment (et, pour le
 *   mana et l'uranium, pour ses besoins). Rien en dessous de `plancherVente` fois la valeur de base. Une
 *   ressource chère (au-dessus de `plafondAchat`) part au prix de référence, sans marge : il freine la hausse.
 * - Une offre ancienne que le prix a laissée loin derrière est retirée ; il en posera une autre.
 * Les autres planètes reçoivent ce qu'il leur faut par le regroupement (voir `regrouper`).
 */
export function negocier(ctx: Ctx): void {
  const { m, j, bot } = ctx;
  const neg = ctx.profil.negoce;
  if (!neg) return;
  const comptoirs = ctx.planetes.filter((p) => p.batiments.comptoir > 0);
  if (comptoirs.length === 0) return;
  purgerBourse(m);
  ctx.ordres = null;
  const ref = m.bourse.reference;
  for (const o of [...mesOrdres(ctx)]) {
    if (m.t - o.t < neg.perime) continue;
    const ecart = o.sens === 'achat' ? 1 - o.prix / ref[o.ressource] : o.prix / ref[o.ressource] - 1;
    if (ecart > 2 * neg.marge) annulerOrdre(m, j.id, o.id);
  }
  ctx.ordres = null;
  const place = meilleurePlanete(comptoirs, (q) => q.batiments.comptoir);
  const arrondi = (x: number): number => Math.round(x * 100) / 100;
  const ouverte = (r: IdEchangeable, sens: 'achat' | 'vente'): boolean => mesOrdres(ctx).some((o) => o.ressource === r && o.sens === sens);
  // Trésor libre : ce que ses bâtiments ne gardent pas, moins six heures de recettes par comptoir.
  let reserve = ctx.creditsGardes;
  for (const p of comptoirs) reserve += Math.max(20_000, 6 * 3600 * Math.max(0, debitActuel(p).credits));
  const parRessource = (neg.partAchats * Math.max(0, tresor(m, j) - reserve)) / NEGOCE.length;
  for (const r of NEGOCE) {
    if (!ouverte(r, 'achat') && parRessource >= neg.offreMin && place.stock[r] * ref[r] <= tresor(m, j)) {
      const prix = arrondi(ref[r] * (1 - neg.marge) * bot.rng.entre(0.99, 1.01));
      const quantite = Math.floor(parRessource / prix);
      if (prix <= VALEUR[r] * neg.plafondAchat && quantite > 0) ordonner(ctx, place, 'achat', r, quantite, prix);
    }
    if (!ouverte(r, 'vente')) {
      const rare = r === 'mana' || r === 'uranium';
      const garde = (ctx.reserves.get(place)?.[r] ?? 0) + (rare ? stockUtileRare(ctx, r) + 3 * besoinTotal(ctx, r) : 0);
      const quantite = Math.floor((place.stock[r] - garde) / 2);
      // Chère (au-dessus de `plafondAchat` fois sa valeur de base) : il la vend au prix de référence, sans marge.
      const marge = ref[r] > VALEUR[r] * neg.plafondAchat ? 0 : neg.marge;
      const prix = arrondi(Math.max(VALEUR[r] * neg.plancherVente, ref[r] * (1 + marge) * bot.rng.entre(0.99, 1.01)));
      if (quantite * prix >= neg.offreMin) ordonner(ctx, place, 'vente', r, quantite, prix);
    }
  }
}

/** Stock de mana ou d'uranium au-delà duquel une réserve ne sert plus au bot (voir `utilite`). */
function stockUtileRare(ctx: Ctx, r: Rare): number {
  // L'arcaniste vit du mana : il en garde davantage (voir `Arcanes.reserveMana`).
  const reserve = r === 'mana' ? (ctx.profil.arcanes?.reserveMana ?? 1) : 1;
  return 20_000 * (1 + ctx.progression / 5) * reserve;
}

/** Ressources de base que les bots achètent avec leurs crédits. */
const BASE = ['metal', 'cristal', 'hydrogene'] as const;

/**
 * Pas de prix maximal : plafonnés (2 × la valeur de base, 5 × pour le mana et l'uranium), les achats
 * des bots figeaient le carnet de la ressource la plus demandée. Ses ventes, tirées autour de la
 * référence, restaient juste au-dessus du plafond, et les crédits des mineurs ne trouvaient plus
 * preneur. Sans plafond, sur 240 jours à ×8, aucun prix ne dépasse 2,1 × sa valeur de base.
 *
 * Les crédits servent à débloquer la suite. Sur chaque planète qui vise un
 * bâtiment trop cher pour l'instant, le bot achète en bourse ce qui lui manque
 * (souvent du cristal). Sinon, s'il a des crédits en trop (au-delà d'un jour
 * de production), il en convertit une partie dans la ressource de base dont il
 * a le moins d'avance. Une réserve reste pour la recherche, les unités et les
 * hackers.
 */
export function acheterManques(ctx: Ctx, reserves: (Res | null)[]): void {
  const { m, j, bot } = ctx;
  let ouverts = mesOrdres(ctx).filter((o) => o.sens === 'achat').length;
  const ref = m.bourse.reference;
  // Le trésor est commun : la réserve et l'excédent sont ceux des planètes qui commercent (celles qui ont un comptoir),
  // comme quand chacune gardait ses crédits. (Les compter toutes ne changeait rien de mesurable : A/B du 27/11/2026.)
  const credits = tresor(m, j);
  let reserveCredits = 0;
  let confort = 0;
  ctx.planetes.forEach((p, i) => {
    if (p.batiments.comptoir === 0) return;
    const debit = Math.max(0, debitActuel(p).credits);
    reserveCredits += Math.max(20_000, 6 * 3600 * debit) + (reserves[i]?.credits ?? 0);
    confort += Math.max(50_000, 24 * 3600 * debit);
  });
  let libre = credits - reserveCredits;
  let aConvertir = Math.max(0, credits - confort) * 0.3;
  ctx.planetes.forEach((p, i) => {
    if (p.batiments.comptoir === 0 || ouverts >= IA.achatsMax || libre <= 0) return;
    const vise = reserves[i];
    let budget = libre;
    const achats: [(typeof BASE)[number], number][] = [];
    if (vise) {
      for (const r of BASE) if (vise[r] > p.stock[r]) achats.push([r, vise[r] - p.stock[r]]);
    } else {
      if (aConvertir <= 0) return;
      budget = Math.min(budget, aConvertir);
      // La ressource dont la planète a le moins d'avance (en heures de production), pondérée par son
      // prix rapporté à sa valeur de base : un bot avisé achète ce qui est bradé plutôt que ce qui flambe.
      const score = (r: (typeof BASE)[number]): number => (p.stock[r] / Math.max(1, p.prodParSec[r] * 3600)) * (ref[r] / VALEUR[r]);
      const r = [...BASE].sort((a, b) => score(a) - score(b))[0];
      achats.push([r, budget / ref[r]]);
    }
    for (const [r, manque] of achats) {
      if (ouverts >= IA.achatsMax || budget <= 0) return;
      if (enCommande(ctx, p, r) > 0) continue;
      const prix = Math.round(ref[r] * bot.rng.entre(0.95, 1.15) * 100) / 100;
      // Cher : il n'en prend qu'une part et attend sa propre production pour le reste (voir `retenue`).
      const quantite = Math.min(Math.ceil(manque * retenue(m, r)), Math.floor(budget / prix));
      if (quantite < 100) continue;
      if (ordonner(ctx, p, 'achat', r, quantite, prix)) {
        budget -= quantite * prix;
        libre -= quantite * prix;
        if (!vise) aConvertir -= quantite * prix;
        ouverts++;
      }
    }
  });
}

/**
 * Retenue d'un acheteur : au-dessus de sa valeur de base, un bot n'achète qu'une part de ce
 * qui lui manque (la moitié à 1,4 ×, un quart à 2 ×, un neuvième à 3 ×) et attend sa propre
 * production pour le reste. C'est le pendant de la réserve des vendeurs sous la valeur de base
 * (voir `commercer`) : sans elle, rien ne retenait un acheteur, et la moindre pénurie faisait
 * flamber le prix (cristal jusqu'à 3,9 ×, métal jusqu'à 2,7 ×).
 */
export function retenue(m: Monde, r: IdEchangeable): number {
  return Math.min(1, VALEUR[r] / m.bourse.reference[r]) ** 2;
}

/** Ressources que les bots achètent quand elles sont bradées (la nourriture ne s'échange pas). */
const SOLDES = ['metal', 'cristal', 'hydrogene', 'mana', 'uranium'] as const;

/**
 * Bonnes affaires : quand une ressource se vend sous sa valeur de base, un bot
 * qui a des crédits en trop en achète, d'autant plus qu'elle est bradée (rien à
 * 0,9 × la valeur de base, la moitié de son excédent au plancher). Seulement ce
 * qui lui sert : le métal et le cristal (les bâtiments les absorbent), et
 * l'hydrogène, le mana et l'uranium jusqu'à un stock confortable. Pas de
 * spéculation. Avec les vendeurs qui gardent leur stock quand le prix est bas
 * (voir `commercer`), c'est ce qui ramène les prix vers la valeur de base.
 */
export function acheterSoldes(ctx: Ctx): void {
  const { m, j, bot } = ctx;
  if (mesOrdres(ctx).filter((o) => o.sens === 'achat').length >= IA.achatsMax) return;
  const comptoirs = ctx.planetes.filter((p) => p.batiments.comptoir > 0);
  if (comptoirs.length === 0) return;
  // L'excédent du trésor : au-delà du confort des planètes qui ont un comptoir. Il achète sur le plus grand.
  const confort = comptoirs.reduce((s, q) => s + Math.max(50_000, 24 * 3600 * Math.max(0, debitActuel(q).credits)), 0);
  const enTrop = tresor(m, j) - confort;
  if (enTrop <= 0) return;
  const p = meilleurePlanete(comptoirs, (q) => q.batiments.comptoir);
  const ref = m.bourse.reference;
  let choix: { r: (typeof SOLDES)[number]; decote: number; place: number } | null = null;
  for (const r of SOLDES) {
    if ((r === 'mana' || r === 'uranium') && !ctx.rares.has(r)) continue;
    const decote = 1 - ref[r] / VALEUR[r];
    if (decote < IA.decoteMin || (choix && decote <= choix.decote)) continue;
    if (enCommande(ctx, p, r) > 0) continue;
    const place = stockConfortable(ctx, r, p) - p.stock[r];
    if (place > 0) choix = { r, decote, place };
  }
  if (!choix) return;
  const budget = enTrop * IA.partSoldes * Math.min(1, choix.decote / IA.decotePleine);
  // Fourchette centrée sur la référence, comme les autres ordres des bots.
  const prix = Math.round(ref[choix.r] * bot.rng.entre(0.95, 1.15) * 100) / 100;
  const quantite = Math.min(Math.floor(choix.place), Math.floor(budget / prix));
  if (quantite >= 100) ordonner(ctx, p, 'achat', choix.r, quantite, prix);
}

/**
 * Stock au-delà duquel une ressource ne sert plus guère à la planète (voir `utilite`) :
 * pas de limite pour le métal et le cristal ; deux jours de production pour l'hydrogène ;
 * de quoi couvrir les besoins pour le mana et l'uranium.
 */
function stockConfortable(ctx: Ctx, r: (typeof SOLDES)[number], p: Planete): number {
  switch (r) {
    case 'hydrogene':
      return Math.max(30_000 * (1 + ctx.progression / 5), 2 * JOUR * p.prodParSec.hydrogene);
    case 'mana':
    case 'uranium':
      return stockUtileRare(ctx, r) + 3 * besoinTotal(ctx, r);
    default:
      return Infinity;
  }
}

/** Prix d'une ressource en crédits, d'après la bourse. */
export function prixDe(m: Monde, r: IdRessource): number {
  return r === 'credits' ? 1 : m.bourse.reference[r];
}

/**
 * Intérêt d'une ressource pour le profil. Nourriture, crédits et ressources
 * rares servent surtout aux troupes, aux unités spéciales et aux achats : leur
 * intérêt fond quand les stocks s'accumulent (ils ne sont pas plafonnés), sinon
 * les bots couvriraient leurs planètes de fermes, de comptoirs et de puits.
 */
export function utilite(ctx: Ctx, r: IdRessource, p: Planete): number {
  // Les crédits : la part du trésor qui revient à chaque planète.
  const stock = r === 'credits' ? tresor(ctx.m, ctx.j) / ctx.planetes.length : p.stock[r];
  const saturation = (seuil: number): number => Math.max(0.05, 1 - stock / seuil);
  switch (r) {
    case 'nourriture':
      // Troupes, magie et agents : au-delà de deux jours de production en stock (au moins de quoi
      // acheter, nourriture ×3 comprise), une ferme de plus ne sert à rien, et sans plancher. Avec le
      // plancher de 5 %, la ferme, bon marché, restait rentable face aux mines chères : niveau 20 en
      // médiane et 90 jours de production en stock au jour 180 à ×8.
      return (0.4 + ctx.profil.partGarnison * 4) * Math.max(0, 1 - stock / Math.max(12_000 * (1 + ctx.progression), 2 * JOUR * p.prodParSec.nourriture));
    case 'credits':
      // Recherches, vaisseaux et troupes en consomment : une ressource de premier plan.
      return (0.9 + ctx.profil.partGarnison * 2) * saturation(10_000 * (1 + ctx.progression));
    case 'hydrogene':
      // Carburant et fusion : au-delà de deux jours de production en stock (au moins de quoi voler), en
      // produire davantage ne sert plus. Sans cette limite, les bots empilaient l'hydrogène (15 jours de
      // production au jour 90 à ×8), et son prix restait au plancher de la bourse.
      return saturation(Math.max(30_000 * (1 + ctx.progression / 5), 2 * JOUR * p.prodParSec.hydrogene));
    case 'mana':
    case 'uranium':
      return (r === 'mana' && ctx.profil.arcanes ? ctx.profil.arcanes.poidsMana : ctx.rares.has(r) ? 1 : 0.7) * saturation(stockUtileRare(ctx, r));
    default:
      return 1;
  }
}
