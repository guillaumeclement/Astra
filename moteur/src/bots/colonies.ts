/** Colonies des bots : colonisateur prioritaire, choix de l'emplacement selon ce qu'il produirait. */
import { GISEMENTS, IDS_PRODUCTEURS, PRODUCTEURS, RESSOURCES, VAISSEAUX, type Res } from '../contenu.ts';
import { construireUnites, envoyerFlotte } from '../commandes.ts';
import { disponible, facteurEmplacement, peutPayer, prerequisOk, RESSOURCES_LOCALES, valeur } from '../economie.ts';
import { emplacementLibre, gisementsEn, maxFlottes, maxPlanetes, placesPrises, temperatureEn } from '../monde.ts';
import { IA } from './reglages.ts';
import { type Ctx, enProduction, meilleurePlanete, noterBesoin } from './contexte.ts';
import { prixDe } from './marche.ts';
import type { Coord, Planete } from '../types.ts';

/**
 * Une place de planète libre (Astrophysique) que rien n'occupe encore : ni colonisateur prêt ou en
 * construction, ni colonisation en vol.
 */
function placeDeColonie(ctx: Ctx): boolean {
  const { j, planetes } = ctx;
  let occupees = placesPrises(j);
  for (const p of planetes) occupees += (p.vaisseaux.colonisateur ?? 0) + (p.abri.colonisateur ?? 0) + enProduction(p, 'colonisateur');
  for (const f of ctx.miennes) if (!f.enRetour && (f.vaisseaux.colonisateur ?? 0) > 0) occupees += f.vaisseaux.colonisateur ?? 0;
  return occupees < maxPlanetes(j);
}

/**
 * Forte priorité au colonisateur, les colonies étant le premier levier de croissance : avec une place
 * de planète libre, il le construit dès son réveil, avant ses bâtiments, sur la planète qui le peut et
 * qui a le plus de ressources. Sinon il en garde le coût sur cette planète (bâtiments et unités n'y
 * touchent pas) et ses autres planètes lui envoient ce qui manque. Avant, un tirage à chaque réveil
 * (20 à 50 % selon le profil) le décidait, et seulement s'il était déjà payable.
 */
export function preparerColonisateur(ctx: Ctx): Ctx['colonisateur'] {
  const { m, j, planetes } = ctx;
  if (!placeDeColonie(ctx)) return null;
  // Le conquérant garde sa place libre pour une colonie à prendre, passé ses premières fondations (voir `Conquete`).
  const conquete = ctx.profil.conquete;
  if (conquete && planetes.length > conquete.coloniesFondees && !ctx.bot.rng.chance(conquete.impatience)) return null;
  const def = VAISSEAUX.colonisateur;
  const possibles = planetes.filter((p) => prerequisOk(j, p, def.prerequis));
  if (possibles.length === 0) return null;
  const p = meilleurePlanete(possibles, (q) => valeur(disponible(m, q)));
  if (peutPayer(disponible(m, p), def.cout)) {
    construireUnites(m, j.id, p.id, 'colonisateur', 1);
    return null;
  }
  const stock = disponible(m, p);
  for (const r of RESSOURCES) if (def.cout[r] > stock[r]) noterBesoin(ctx, p, r, def.cout[r] - stock[r]);
  return { planete: p, cout: def.cout };
}

/** Ce que la planète peut dépenser pour ses bâtiments, une fois gardé le coût du colonisateur voulu. */
export function horsColonisateur(ctx: Ctx, p: Planete): Res {
  const d = disponible(ctx.m, p);
  if (ctx.colonisateur?.planete !== p) return d;
  for (const r of RESSOURCES) d[r] = Math.max(0, d[r] - ctx.colonisateur.cout[r]);
  return d;
}

/**
 * Ce que vaut un emplacement : la production de ses ressources locales
 * (hydrogène et nourriture selon la température, mana et uranium selon les
 * gisements), à niveau de bâtiment égal, au prix de la bourse et selon
 * l'intérêt du profil. Métal, cristal et crédits rendent partout autant : ils
 * n'entrent pas dans la comparaison.
 */
function valeurEmplacement(ctx: Ctx, e: Pick<Planete, 'temperature' | 'gisements'>): number {
  const interet: Record<(typeof RESSOURCES_LOCALES)[number], number> = {
    hydrogene: ctx.profil.poidsHydrogene,
    nourriture: 0.4 + ctx.profil.partGarnison * 4,
    mana: ctx.profil.arcanes?.poidsMana ?? (ctx.rares.has('mana') ? 1 : 0.5),
    uranium: ctx.rares.has('uranium') ? 1 : 0.5,
  };
  let v = 0;
  for (const id of IDS_PRODUCTEURS) {
    const r = PRODUCTEURS[id].ressource;
    if ((RESSOURCES_LOCALES as readonly string[]).includes(r)) v += PRODUCTEURS[id].base * prixDe(ctx.m, r) * interet[r as keyof typeof interet] * facteurEmplacement(r, e);
  }
  return v;
}

export function coloniser(ctx: Ctx): void {
  const { m, j, bot, planetes } = ctx;
  if (m.t < bot.colonisationJusqua || placesPrises(j) >= maxPlanetes(j)) return;
  const avec = planetes.find((p) => (p.vaisseaux.colonisateur ?? 0) > 0);
  if (!avec) {
    // Arrivé entre-temps (transports des autres planètes) : construit dès qu'il est payable.
    const c = ctx.colonisateur;
    if (c && peutPayer(disponible(m, c.planete), c.cout)) construireUnites(m, j.id, c.planete.id, 'colonisateur', 1);
    return;
  }
  if (j.flottesEnVol >= maxFlottes(j)) return;
  // Une douzaine d'emplacements libres alentour, toutes positions confondues, notés selon ce qu'ils produiraient.
  const { g, s } = avec.coord;
  let choix: { coord: Coord; score: number } | null = null;
  for (let essai = 0; essai < IA.candidatsColonie; essai++) {
    const coord = emplacementLibre(m, bot.rng, { g, sMin: s - 15, sMax: s + 15 }, 10);
    if (!coord) continue;
    const score = valeurEmplacement(ctx, { temperature: temperatureEn(m.config.graine, coord), gisements: gisementsEn(m.config.graine, coord) }) * bot.rng.entre(1, 1.1);
    if (!choix || score > choix.score) choix = { coord, score };
  }
  // L'arcaniste cherche en plus des gisements de mana, aux confins et plus loin : s'il en trouve, il n'ira pas ailleurs.
  const arc = ctx.profil.arcanes;
  if (arc) {
    let mana: { coord: Coord; score: number } | null = null;
    const examiner = (coord: Coord | null): void => {
      if (!coord) return;
      const gisements = gisementsEn(m.config.graine, coord);
      if (gisements.mana <= 0) return;
      const score = valeurEmplacement(ctx, { temperature: temperatureEn(m.config.graine, coord), gisements }) * bot.rng.entre(1, 1.1);
      if (!mana || score > mana.score) mana = { coord, score };
    };
    if (choix) examiner(choix.coord);
    for (let essai = 0; essai < arc.candidatsMana; essai++) {
      examiner(emplacementLibre(m, bot.rng, { g, sMin: s - 30, sMax: s + 30, pMin: GISEMENTS.mana.positions[1] + 1 }, 10));
    }
    if (mana) choix = mana;
  }
  if (!choix) return;
  const r = envoyerFlotte(m, j.id, avec.id, choix.coord, 'colonisation', { colonisateur: 1 });
  if (r.ok && r.id !== undefined) bot.colonisationJusqua = m.flottes.get(r.id)?.arrivee ?? m.t;
}
