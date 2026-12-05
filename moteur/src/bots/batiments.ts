/**
 * Bâtiments des bots : classement par rentabilité (l'énergie d'abord), file de construction, épargne
 * pour le prochain, et file laissée avant une longue absence.
 */
import {
  FORAGES,
  BATIMENTS,
  DOME,
  FRAPPES,
  IDS_PRODUCTEURS,
  PRODUCTEURS,
  RESSOURCES,
  VAISSEAUX,
  VALEUR,
  res,
  type IdBatiment,
  type IdProducteur,
  type Res,
} from '../contenu.ts';
import { annulerBatiment, construireBatiment, MAX_FILE_BATIMENTS, niveauxPrevus } from '../commandes.ts';
import {
  consoEnergie,
  consoFission,
  consoFusion,
  coutNiveau,
  crediter,
  disponible,
  gisementRequis,
  nbUnites,
  niveauMaxBatiment,
  peutPayer,
  prerequisOk,
  prodEnergie,
  prodFission,
  prodFusion,
  prodProducteur,
  productionHoraire,
  richesse,
  total,
  valeur,
} from '../economie.ts';
import { HEURE } from '../temps.ts';
import { IA, actif } from './reglages.ts';
import { type Ctx, type Projet, RARES, noterBesoin } from './contexte.ts';
import { peutVenir } from './logistique.ts';
import { attente } from './unites.ts';
import { horsColonisateur } from './colonies.ts';
import { prixDe, utilite } from './marche.ts';
import { portailVise } from './portails.ts';
import type { EtatBot, Joueur, Monde, Planete } from '../types.ts';

/** Centrales : une planète qui épargne pour l'une d'elles ne cède pas ses ressources (voir `regrouper`). */
export const CENTRALES: ReadonlySet<IdBatiment> = new Set<IdBatiment>(['centraleSolaire', 'centraleFusion', 'reacteurFission']);

/** Énergie que le niveau suivant de ce bâtiment consommerait en plus (0 s'il n'en consomme pas). */
function energieEnPlus(id: IdBatiment, b: Record<IdBatiment, number>): number {
  if (id === 'generateurBouclier') return FRAPPES.energieParGenerateur;
  if (id === 'domeBouclier') return DOME.energieParDome;
  if (Object.hasOwn(PRODUCTEURS, id)) return consoEnergie(id as IdProducteur, b[id] + 1) - consoEnergie(id as IdProducteur, b[id]);
  return 0;
}

/** L'énergie d'abord : un bâtiment qui consomme ne se construit que si le surplus d'énergie le couvre déjà. */
function energieSuffit(id: IdBatiment, b: Record<IdBatiment, number>, bilan: number): boolean {
  const besoin = energieEnPlus(id, b);
  return besoin <= 0 || besoin <= bilan;
}

/**
 * Choisit et lance le meilleur bâtiment de la planète. S'il n'est pas encore
 * payable, le renvoie : le bot met de côté au lieu de tout dépenser en unités
 * (sauf s'il est peu compétent), et peut y regrouper ses ressources.
 *
 * L'énergie d'abord : un bâtiment qui consomme de l'énergie (producteur, dôme,
 * générateur) n'est retenu que si le surplus le couvre déjà. Sinon la centrale
 * passe avant, et la planète ne tombe jamais en déficit par ses propres choix.
 */
export function choisirBatiment(ctx: Ctx, p: Planete): Projet | null {
  if (p.construction) return null;
  const b = p.batiments;
  const bilan = p.energie.production - p.energie.consommation;
  // Un bâtiment attend en tête de file : le bot y regroupe ses ressources (voir `regrouper`).
  if (p.fileBatiments.length > 0) {
    const id = p.fileBatiments[0];
    if (energieSuffit(id, b, bilan)) return { batiment: id, cout: coutNiveau(BATIMENTS[id], b[id] + 1), score: Infinity };
    // L'énergie ne le couvre plus : il quitte la file (il n'a encore rien coûté), la centrale passe avant.
    annulerBatiment(ctx.m, ctx.j.id, p.id, id, 0);
  }
  const classees = classerBatiments(ctx, p, b, bilan, true);
  if (!classees) return null;

  for (const [id, score] of classees) {
    const cout = coutNiveau(BATIMENTS[id], b[id] + 1);
    if (peutPayer(horsColonisateur(ctx, p), cout)) {
      construireBatiment(ctx.m, ctx.j.id, p.id, id);
      return null;
    }
    // Inaccessible pour l'instant (ressource non produite) : on regarde l'option suivante.
    if (!atteignable(ctx, p, cout)) continue;
    // Un bot compétent patiente pour la meilleure option ; un bot faible prend ce qu'il peut payer.
    if (ctx.traits.economie > IA.competencePatiente) return { batiment: id, cout, score };
  }
  return null;
}

/**
 * Comme un joueur attentif, le bot ne lance pas qu'un bâtiment par connexion :
 * il met en file ceux qui suivent, d'après les niveaux prévus, tant que son
 * stock les paie déjà et que l'énergie les couvre. Sa file est d'autant plus
 * longue qu'il est compétent (2 à 10, construction en cours comprise).
 *
 * Un bâtiment mieux classé mais pas encore payable (le projet de
 * `choisirBatiment`, ou un suivant) : le bot compétent met son coût de côté et
 * dépense le reste, au lieu de tout garder (sinon, faute d'hydrogène pour le
 * laboratoire, le métal s'entassait). Un bâtiment en tête de file qui attend
 * ses ressources bloque la file : rien n'est ajouté derrière lui.
 *
 * Renvoie ce que le bot garde de côté (bâtiments en file pas encore démarrés,
 * qui se paient au démarrage, et ceux qu'il attend), ou null.
 */
export function remplirFile(ctx: Ctx, p: Planete, projet: Projet | null): Res | null {
  const { m, j } = ctx;
  if (!p.construction && p.fileBatiments.length > 0) {
    ctx.creditsGardes += projet?.cout.credits ?? 0;
    return projet?.cout ?? null;
  }
  const max = Math.min(MAX_FILE_BATIMENTS, 1 + Math.round(9 * ctx.traits.economie));
  const tech = { energie: j.recherches.energie, fissionControlee: j.recherches.fissionControlee };
  const garde = res();
  const prevus = { ...p.batiments };
  if (p.construction) prevus[p.construction.batiment] = p.construction.niveau;
  for (const id of p.fileBatiments) crediter(garde, coutNiveau(BATIMENTS[id], ++prevus[id]));
  if (ctx.colonisateur?.planete === p) crediter(garde, ctx.colonisateur.cout);
  const attendus = new Set<IdBatiment>();
  if (projet) {
    crediter(garde, projet.cout);
    attendus.add(projet.batiment);
  }
  while ((p.construction ? 1 : 0) + p.fileBatiments.length < max) {
    const b = niveauxPrevus(p);
    const energie = productionHoraire({ ...p, batiments: b }, tech);
    let choix: { id: IdBatiment; cout: Res } | null = null;
    for (const [id] of classerBatiments(ctx, p, b, energie.energieProduite - energie.energieConsommee, false) ?? []) {
      if (attendus.has(id)) continue;
      const cout = coutNiveau(BATIMENTS[id], b[id] + 1);
      // Ce qui reste une fois mis de côté le nécessaire (au moins zéro : un hydrogène qui manque au laboratoire n'empêche pas une mine).
      // Les crédits : le trésor, moins ce que les planètes vues avant gardent pour leurs bâtiments.
      const stock = disponible(m, p);
      stock.credits -= ctx.creditsGardes;
      const dispo = res();
      for (const r of RESSOURCES) dispo[r] = Math.max(0, stock[r] - garde[r]);
      if (peutPayer(dispo, cout)) {
        choix = { id, cout };
        break;
      }
      if (!atteignable(ctx, p, cout)) continue;
      // Le bot compétent l'attend : il en garde le coût de côté et regarde la suite.
      if (ctx.traits.economie > IA.competencePatiente) {
        crediter(garde, cout);
        attendus.add(id);
      }
    }
    if (!choix) break;
    const avant = p.fileBatiments.length;
    if (!construireBatiment(m, j.id, p.id, choix.id).ok) break;
    // Démarré aussitôt (rien en cours), il est payé ; sinon il attend son tour.
    if (p.fileBatiments.length > avant) crediter(garde, choix.cout);
    m.stats.fileRemplie++;
  }
  ctx.creditsGardes += garde.credits;
  return total(garde) > 0 ? garde : null;
}

/**
 * Le bâtiment qui suivra celui en construction : le mieux classé que la planète
 * pourra payer, d'après les niveaux une fois la construction finie. Le surplus
 * d'énergie compte ce que consommera le bâtiment en cours.
 */
function projetApres(ctx: Ctx, p: Planete): IdBatiment | null {
  const c = p.construction;
  if (!c) return null;
  const b = niveauxPrevus(p);
  const bilan = p.energie.production - p.energie.consommation - energieEnPlus(c.batiment, p.batiments);
  for (const [id] of classerBatiments(ctx, p, b, bilan, false) ?? []) if (atteignable(ctx, p, coutNiveau(BATIMENTS[id], b[id] + 1))) return id;
  return null;
}

/**
 * Les bâtiments possibles de la planète, pour ces niveaux et ce surplus
 * d'énergie, classés par score (bruité selon la compétence). En déficit, avec
 * `urgence`, la centrale la plus efficace qu'on peut payer est construite tout
 * de suite : renvoie alors null.
 */
function classerBatiments(ctx: Ctx, p: Planete, b: Record<IdBatiment, number>, bilan: number, urgence: boolean): (readonly [IdBatiment, number])[] | null {
  const { j, bot, profil } = ctx;
  const options: [IdBatiment, number][] = [];

  // Producteurs : rentabilité = gain de production horaire / coût, tous deux
  // valorisés ; le gain vaut le prix de la bourse, pondéré par l'utilité pour le profil.
  let reference = 0;
  let besoinEnergie = 0;
  for (const id of IDS_PRODUCTEURS) {
    if (!gisementRequis(id, p)) continue;
    const r = PRODUCTEURS[id].ressource;
    const n = b[id];
    const gain = (prodProducteur(id, n + 1, p) - prodProducteur(id, n, p)) * prixDe(ctx.m, r) * utilite(ctx, r, p);
    // Une ressource dont il a assez (nourriture) : pas même en dernier recours, sinon il remplit sa file de fermes.
    if (gain <= 0) continue;
    const roi = gain / valeur(coutNiveau(BATIMENTS[id], n + 1));
    options.push([id, id === 'extracteurH' ? roi * profil.poidsHydrogene : id === 'comptoir' ? roi * (profil.corruption?.poidsComptoir ?? profil.negoce?.poidsComptoir ?? 1) : roi]);
    reference = Math.max(reference, roi);
    besoinEnergie = Math.max(besoinEnergie, consoEnergie(id, n + 1) - consoEnergie(id, n));
  }

  for (const [id, roi] of amenagements(ctx, p, b)) options.push([id, roi]);

  // Dômes et générateurs voulus : leur consommation compte dans le besoin d'énergie (sinon chacun creuse un déficit).
  const mines = Math.max(b.mineMetal, b.mineCristal);
  const missilesProches = [...j.rapports.values()].some((r) => {
    const q = ctx.m.planetes[r.planete];
    return (
      r.missiles &&
      nbUnites(r.missiles) > 0 &&
      ctx.m.t - r.t < 12 * HEURE &&
      q.coord.g === p.coord.g &&
      Math.abs(q.coord.s - p.coord.s) <= 3 * FRAPPES.porteeParNiveau
    );
  });
  const generateurs = mines >= 16 ? Math.floor((mines - 14) / (profil.partDefense >= 0.2 ? 1 : 3)) : 0;
  const generateursVoulus = missilesProches ? Math.max(generateurs, 1) + 2 : generateurs;
  const domesVoulus = mines >= 14 ? Math.floor((mines - 12) / (profil.partDefense >= 0.2 ? 2 : 5)) : 0;
  if (b.generateurBouclier < generateursVoulus) besoinEnergie = Math.max(besoinEnergie, FRAPPES.energieParGenerateur);
  if (b.domeBouclier < domesVoulus) besoinEnergie = Math.max(besoinEnergie, DOME.energieParDome);

  // Énergie : prioritaire dès que le bilan ne couvre plus la prochaine mine.
  // Solaire ou fusion : on compare l'énergie gagnée par unité de coût, la
  // fusion comptant en plus deux jours d'hydrogène brûlé.
  if (bilan < besoinEnergie) {
    const urgence = reference * (bilan < 0 ? 5 : 1.5);
    const tech = j.recherches.energie;
    const nS = b.centraleSolaire;
    const effS = (prodEnergie(nS + 1) - prodEnergie(nS)) / valeur(coutNiveau(BATIMENTS.centraleSolaire, nS + 1));
    const nF = b.centraleFusion;
    const carburant = (consoFusion(nF + 1) - consoFusion(nF)) * 48 * VALEUR.hydrogene;
    const effF = (prodFusion(nF + 1, tech) - prodFusion(nF, tech)) / (valeur(coutNiveau(BATIMENTS.centraleFusion, nF + 1)) + carburant);
    // Réacteur à fission : seulement sur une planète qui extrait de l'uranium (deux jours de combustible comptés).
    const nR = b.reacteurFission;
    const effR =
      richesse('uranium', { gisements: p.gisements, batiments: b }) > 0 ?
        (prodFission(nR + 1, tech) - prodFission(nR, tech)) /
        (valeur(coutNiveau(BATIMENTS.reacteurFission, nR + 1)) + (consoFission(nR + 1) - consoFission(nR)) * 48 * prixDe(ctx.m, 'uranium'))
      : 0;
    const max = Math.max(effS, effF, effR);
    const centrales: [IdBatiment, number][] = [
      ['centraleSolaire', effS],
      ['centraleFusion', effF],
    ];
    if (effR > 0) centrales.push(['reacteurFission', effR]);
    // En déficit, les mines tournent au ralenti : pas question d'attendre la meilleure centrale,
    // on construit tout de suite la plus efficace qu'on peut payer.
    if (bilan < 0 && urgence) {
      for (const [id] of centrales.sort((x, y) => y[1] - x[1])) {
        if (prerequisOk(j, p, BATIMENTS[id].prerequis) && peutPayer(disponible(ctx.m, p), coutNiveau(BATIMENTS[id], b[id] + 1))) {
          construireBatiment(ctx.m, j.id, p.id, id);
          return null;
        }
      }
    }
    for (const [id, eff] of centrales) options.push([id, (urgence * eff) / max]);
  }

  // Bâtiments de soutien : niveaux visés proportionnels aux mines, sans plafond
  // (sinon la fin de partie, fabrique moléculaire, plasma, léviathan, reste hors d'atteinte).
  const soutien = (id: IdBatiment, cible: number, poids: number): void => {
    if (b[id] < cible) options.push([id, reference * poids]);
  };
  soutien('usineRobotique', Math.floor(mines / 3), 1.3);
  // (La fabrique demande l'usine robotisée 10, que ce niveau pour trois de mines n'atteint qu'aux mines 30.)
  soutien('fabriqueMoleculaire', mines >= 22 ? 1 + Math.floor((mines - 22) / 4) : 0, 1.5);
  // Chantier : vite au début (jusqu'à la cible du profil), puis au rythme des mines (cible / 20 par niveau de mine).
  soutien('chantierSpatial', Math.max(Math.min(profil.chantierCible, Math.floor(mines / 2)), Math.floor((mines * profil.chantierCible) / 20)), 1.2);
  const rang = j.planetes.indexOf(p.id);
  if (rang === 0) soutien('laboratoire', Math.floor(mines / 2.2), 1.25);
  // Réseau de laboratoires : un laboratoire sur autant de colonies qu'il a de niveaux, les plus anciennes d'abord.
  else if (rang <= j.recherches.reseauLaboratoires && actif(ctx.m, j, 'reseauLaboratoires')) soutien('laboratoire', Math.floor(mines / IA.pasLaboratoireColonie), 1.1);
  // Sur une colonie du réseau, ce laboratoire débloque aussi centre d'espionnage et générateurs : seulement avec `annexesColonies`.
  const annexes = rang === 0 || rang > j.recherches.reseauLaboratoires || !actif(ctx.m, j, 'reseauLaboratoires') || actif(ctx.m, j, 'annexesColonies');
  const ateliers = new Set([...Object.keys(ctx.composition.garnison), ...Object.keys(ctx.composition.magie)].map((id) => VAISSEAUX[id as keyof typeof VAISSEAUX].atelier));
  if (ateliers.has('caserne')) soutien('caserne', Math.floor(mines / 3), 1.1);
  // Un atelier saturé (sa file approche de la limite) passe au niveau suivant en priorité.
  if (attente(p.chantier) > IA.attenteAtelierMax / 2) soutien('chantierSpatial', b.chantierSpatial + 1, 1.6);
  if (attente(p.caserne) > IA.attenteAtelierMax / 2) soutien('caserne', b.caserne + 1, 1.4);
  // La tour forme d'autant plus vite qu'elle est haute : les profils qui ont une défense magique la montent davantage.
  const arc = profil.arcanes;
  const tourMax = arc?.tourMax ?? (profil.partMagie > 0 ? 10 : 5);
  const tourPas = arc?.tourPas ?? (profil.partMagie > 0 ? 3 : 5);
  const tourDes = arc?.tourDes ?? 12;
  if (ateliers.has('tourArcanes')) soutien('tourArcanes', mines >= tourDes ? Math.min(tourMax, 1 + Math.floor((mines - tourDes) / tourPas)) : 0, arc ? 1.4 : 1.1);
  // L'arcaniste : la caserne que demandent la tour (2) et l'Entraînement mystique (3), même sans troupes.
  if (arc) soutien('caserne', mines >= tourDes - 2 ? 3 : 0, 1.4);
  // Tout le monde a des crédits à protéger.
  if (annexes) soutien('centreEspionnage', mines >= 8 ? Math.min(5, 1 + Math.floor((mines - 8) / 5)) : 0, 1.1);
  // Le corrupteur forme ses espions au centre d'espionnage : il le monte avec ses mines.
  const cor = profil.corruption;
  if (cor && annexes) soutien('centreEspionnage', mines >= cor.des - 2 ? Math.min(12, 2 + Math.floor((mines - cor.des + 2) / 2)) : 0, 1.3);
  // Missiles pour les profils offensifs ; générateurs anti-nucléaires pour tous, davantage chez les défensifs.
  if (profil.agressivite >= 0.3) soutien('siloMissiles', mines >= 15 ? Math.min(4, 1 + Math.floor((mines - 15) / 4)) : 0, 1);
  // Générateurs (deux de plus, en priorité, si un voisin à portée a des missiles) et dômes de bouclier
  // (quelques-uns pour tous, davantage chez les défensifs) : seulement si l'énergie suit, sinon la centrale d'abord.
  if (annexes && bilan >= FRAPPES.energieParGenerateur) soutien('generateurBouclier', generateursVoulus, missilesProches ? 1.5 : 1);
  if (bilan >= DOME.energieParDome) soutien('domeBouclier', domesVoulus, 1);
  // Portail : sur ses planètes développées, pour sauter de l'une à l'autre (voir portails.ts).
  soutien('portail', portailVise(ctx, mines), IA.portailPoids);

  // Classement des options, bruité selon la compétence. Ce que l'énergie ne couvre pas attend sa centrale.
  const bruit = (1 - ctx.traits.economie) * 0.6;
  return options
    .filter(([id]) => prerequisOk(j, { batiments: b }, BATIMENTS[id].prerequis) && energieSuffit(id, b, bilan))
    .map(([id, score]) => [id, score * (1 + bot.rng.entre(-bruit, bruit))] as const)
    .sort((x, y) => y[1] - x[1]);
}

/**
 * Terraformeur, forage et enrichissement, classés comme les producteurs : le gain de production horaire
 * (au prix de la bourse, pondéré par l'utilité pour le profil) sur le coût. Le forage se juge avec le puits
 * ou la mine qu'il rend possible, à `forageNiveauRelatif` des mines de la planète : ce qu'il reste à en
 * construire entre dans le coût.
 */
function amenagements(ctx: Ctx, p: Planete, b: Record<IdBatiment, number>): [IdBatiment, number][] {
  const { m, j } = ctx;
  const out: [IdBatiment, number][] = [];
  const production = (niveaux: Record<IdBatiment, number>, seul?: IdProducteur): number => {
    const lieu = { temperature: p.temperature, gisements: p.gisements, batiments: niveaux };
    let v = 0;
    for (const id of IDS_PRODUCTEURS) {
      if (seul && id !== seul) continue;
      const r = PRODUCTEURS[id].ressource;
      v += prodProducteur(id, niveaux[id], lieu) * prixDe(m, r) * utilite(ctx, r, p);
    }
    return v;
  };
  const possible = (id: IdBatiment): boolean => gisementRequis(id, { gisements: p.gisements, batiments: b }) && b[id] < niveauMaxBatiment(id, p);
  const proposer = (id: IdBatiment, gain: number, enPlus = 0): void => {
    if (gain > 0) out.push([id, gain / (valeur(coutNiveau(BATIMENTS[id], b[id] + 1)) + enPlus)]);
  };
  if (actif(m, j, 'terraformeur')) proposer('terraformeur', production({ ...b, terraformeur: b.terraformeur + 1 }) - production(b));
  if (actif(m, j, 'enrichissement')) proposer('enrichissement', production({ ...b, enrichissement: b.enrichissement + 1 }) - production(b));
  for (const r of RARES) {
    const forage = FORAGES[r];
    const producteur: IdProducteur = r === 'mana' ? 'puitsMana' : 'mineUranium';
    if (actif(m, j, 'forage') && ctx.rares.has(r) && possible(forage)) {
      const vise = Math.max(b[producteur], Math.floor(Math.max(b.mineMetal, b.mineCristal) * IA.forageNiveauRelatif));
      let reste = 0;
      for (let n = b[producteur] + 1; n <= vise; n++) reste += valeur(coutNiveau(BATIMENTS[producteur], n));
      const avec = { ...b, [producteur]: vise };
      proposer(forage, production({ ...avec, [forage]: b[forage] + 1 }, producteur) - production(avec, producteur), reste);
    }
  }
  return out;
}

/**
 * La planète pourra-t-elle payer ce coût ? Ce qu'elle produit, elle l'attend. Le mana et l'uranium qu'elle
 * ne produit pas (pas de gisement) peuvent venir d'ailleurs : le besoin est noté, une autre planète du bot
 * l'envoie ou la bourse le vend (voir `approvisionner`), et le bâtiment reste visé tant que la ressource
 * peut venir. Sans cela, la fabrique moléculaire et le générateur de bouclier, qui demandent de l'uranium,
 * n'étaient jamais construits hors des gisements : au bout de deux ans, 40 à 59 % des planètes développées
 * n'avaient pas de fabrique, et leurs bâtiments duraient des centaines d'heures.
 */
function atteignable(ctx: Ctx, p: Planete, cout: Res): boolean {
  let ok = true;
  for (const r of RESSOURCES) {
    // Les crédits viennent du trésor, que toutes les planètes alimentent : toujours atteignables.
    if (r === 'credits' || cout[r] <= p.stock[r] || p.prodParSec[r] > 0) continue;
    const rare = actif(ctx.m, ctx.j, 'rareBatiments') ? RARES.find((x) => x === r) : undefined;
    if (!rare) return false;
    noterBesoin(ctx, p, rare, cout[rare] - p.stock[rare]);
    if (!peutVenir(ctx, p, rare)) ok = false;
  }
  return ok;
}

/**
 * Avant une longue absence, chaque planète met en file le bâtiment qu'elle vise
 * (ou, s'il y a une construction en cours, celui qui la suivra) : il démarre seul
 * dès que la production le paie, au lieu de laisser ces ressources aux pillards.
 * Au réveil, ce qui n'a pas démarré quitte la file (voir `reprendreFile`).
 */
export function preparerAbsence(ctx: Ctx, projets: readonly (Projet | null)[]): void {
  const { m, j, bot } = ctx;
  if (ctx.traits.economie <= IA.competencePatiente) return;
  ctx.planetes.forEach((p, i) => {
    if (p.fileBatiments.length > 0) return;
    const id = p.construction ? projetApres(ctx, p) : (projets[i]?.batiment ?? null);
    if (!id || !construireBatiment(m, j.id, p.id, id).ok || p.fileBatiments[0] !== id) return;
    bot.fileAbsence.push({ planete: p.id, batiment: id });
    m.stats.fileAvantAbsence++;
  });
}

/** Au réveil : les bâtiments mis en file avant l'absence qui n'ont pas démarré la quittent (ils n'ont rien coûté). */
export function reprendreFile(m: Monde, j: Joueur, bot: EtatBot): void {
  for (const { planete, batiment } of bot.fileAbsence) {
    const p = m.planetes[planete];
    if (!p || p.detruite || p.proprietaire !== j.id) continue;
    if (p.fileBatiments[0] === batiment) annulerBatiment(m, j.id, p.id, batiment, 0);
    else m.stats.fileDemarree++;
  }
  bot.fileAbsence = [];
}
