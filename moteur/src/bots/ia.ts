/**
 * Cerveau des bots : une IA à score d'utilité.
 *
 * À chaque réveil, un bot :
 *   1. met ses planètes à jour (calcul paresseux) ;
 *   2. note les bâtiments possibles (rentabilité des mines, énergie,
 *      soutien) et lance le meilleur, ou met de côté pour lui ;
 *   3. lance une recherche selon les objectifs de son profil ;
 *   4. dépense une part du surplus en vaisseaux, défenses, troupes et hackers ;
 *   5. face à une attaque qu'il connaît et peut battre, défend la planète
 *      visée (renfort, rappel) ;
 *   6. pille (et pirate) des cibles rentables déjà espionnées, butin et débris
 *      compris, frappe des défenses au missile puis sonde la cible, sonde
 *      l'origine des attaques reçues, et selon son agressivité espionne de
 *      nouvelles cibles ;
 *   7. recycle, colonise, rassemble sa flotte de combat sur sa base des raids,
 *      et met sa flotte à l'abri avant une longue absence ou une attaque.
 *
 * Il agit uniquement via `commandes.ts`, comme le joueur : mêmes règles, pas de
 * triche. Sa compétence ajoute du bruit à ses choix : les bots sont imparfaits
 * et différents les uns des autres.
 */
import {
  AGENTS,
  BATIMENTS,
  DEFENSES,
  DOME,
  ECHANGEABLES,
  ESPIONS,
  FRAPPES,
  IDS_MISSILES,
  IDS_PRODUCTEURS,
  IDS_RECHERCHES,
  MAGIE,
  MISSILES,
  PILLABLES,
  PRODUCTEURS,
  RECHERCHES,
  REGLES,
  RESSOURCES,
  URANIUM,
  VAISSEAUX,
  VALEUR,
  res,
  type DefUnite,
  type IdAgent,
  type IdBatiment,
  type IdEchangeable,
  type IdMissile,
  type IdProducteur,
  type IdRecherche,
  type IdRessource,
  type IdUnite,
  type IdVaisseau,
  type Res,
} from '../contenu.ts';
import { placerOrdre, purgerBourse } from '../bourse.ts';
import {
  abriter,
  annulerBatiment,
  annulerRecherche,
  construireBatiment,
  construireUnites,
  corrompre,
  definirAbriParDefaut,
  envoyerFlotte,
  lancerMissiles,
  lancerRecherche,
  mettreRechercheEnFile,
  MAX_FILE_BATIMENTS,
  niveauxPrevus,
  porteeMissiles,
  rappelerFlotte,
  rappelerReseau,
} from '../commandes.ts';
import { espionsPourPlafond, maxReseaux, tauxParEspion } from '../espions.ts';
import { puissance } from '../combat.ts';
import { inactifVisible, pointsApprox, pointsMilitaires, protegeDe } from '../classement.ts';
import {
  absorberMissiles,
  ajouterDebrisDe,
  atelierDe,
  attenteArcanes,
  bonusDeReliques,
  capaciteCargo,
  capaciteLibre,
  consoEnergie,
  consoFission,
  consoFusion,
  coutNiveau,
  crediter,
  debitActuel,
  debiter,
  debitTresor,
  disponible,
  dureeRecherche,
  dureeUnite,
  encombrement,
  entrees,
  facteurEmplacement,
  formeParMaitres,
  gisementRequis,
  hackersDe,
  mettreAJour,
  multiplier,
  nbUnites,
  peutPayer,
  pillable,
  placesOccupees,
  placesSilo,
  prerequisOk,
  prodEnergie,
  prodFission,
  prodFusion,
  prodProducteur,
  productionHoraire,
  reliquesDe,
  RESSOURCES_LOCALES,
  rythmeArcanes,
  sommeCouts,
  total,
  tresor,
  uraniumMunitions,
  valeur,
} from '../economie.ts';
import { consommation, distance, dureeVol, vitesseFlotte } from '../galaxie.ts';
import { cleCoord, cleSysteme, coordDeCle, emplacementLibre, gisementsEn, maxFlottes, maxPlanetes, planeteEn, temperatureEn } from '../monde.ts';
import { HEURE, JOUR } from '../temps.ts';
import { reliquesSur } from '../reliques.ts';
import { compositionDuBot, lanceurDeSorts, PROFILS, ressourcesRaresUtiles, type Composition, type Profil } from './profils.ts';
import type { Coord, EtatBot, Ferme, Flotte, Joueur, LotChantier, Missiles, Monde, Planete, Rapport, Vaisseaux } from '../types.ts';

const TRANSPORTEURS = ['cargo', 'navette'] as const;
/** Au-dessus de cette compétence, un bot attend son meilleur bâtiment (et regroupe ses ressources pour lui). */
const COMPETENCE_PATIENTE = 0.35;

type Rare = 'mana' | 'uranium';

interface Ctx {
  m: Monde;
  j: Joueur;
  bot: EtatBot;
  profil: Profil;
  /** Sa composition personnelle (flotte, défenses, garnison), tirée de celle du profil. */
  composition: Composition;
  planetes: Planete[];
  /** Niveau de la meilleure mine de métal : sert d'échelle à tous les objectifs. */
  progression: number;
  /** Ressources rares dont le profil se sert. */
  rares: Set<Rare>;
  /**
   * Ressources qui manquent à chaque planète, pour sa recherche (au laboratoire) ou son unité
   * prioritaire : envoyées depuis les autres planètes du bot ; le mana et l'uranium, sinon,
   * achetés sur place (voir `approvisionner`).
   */
  besoins: Map<Planete, Partial<Record<IdRessource, number>>>;
  /** Ce que chaque planète met de côté pour son prochain bâtiment : elle ne le donne pas. */
  reserves: Map<Planete, Res>;
  /** Crédits du trésor déjà mis de côté par les bâtiments des planètes vues avant (voir `remplirFile`). */
  creditsGardes: number;
  /** Ressources en route vers chaque planète du bot (calculées à la demande, une fois par réveil). */
  enRoute: Map<number, Res> | null;
  /**
   * Base des raids : la planète qui a la plus grosse flotte de combat, en comptant celle qui est
   * en vol et y reviendra (voir `baseDesRaids`). C'est d'elle que partent les raids et qu'on pirate.
   */
  origineRaids: Planete;
  /** Valeur de la flotte de combat rattachée à chaque planète : en position, à l'abri, ou en vol vers elle. */
  flotteRattachee: Map<number, number>;
  /** Attaques et frappes adverses en approche, par planète visée. */
  menaces: Map<number, Flotte[]>;
  /**
   * Planètes d'où sont parties les attaques reçues (en approche ou déjà sur le retour), et date du
   * retour de leur flotte : un raid sur elles doit arriver avant (voir `piller`).
   */
  retoursHostiles: Map<number, number>;
  /** Flottes du bot en vol. */
  miennes: Flotte[];
  /** Champs de débris vers lesquels ses recycleurs sont en route. */
  recyclagesVises: Set<number>;
  /** Gain minimal d'un raid (butin, débris, piratage, moins le carburant) : en dessous, il ne vaut pas le déplacement. */
  seuilRaid: number;
  /** Planètes vers lesquelles il a envoyé des sondes pendant ce réveil (frappe, riposte) : `espionner` ne les vise pas. */
  sondees: Set<number>;
  /** Recherches qu'il vise, la meilleure d'abord, et le laboratoire qui les mènera (null s'il en mène déjà une, ou sans laboratoire). */
  recherches: { labo: Planete; candidats: { id: IdRecherche; cout: Res }[] } | null;
  /** Colonisateur voulu mais pas encore payable : son coût est gardé sur cette planète (voir `preparerColonisateur`). */
  colonisateur: { planete: Planete; cout: Res } | null;
}

/** Compositions déjà tirées (elles ne changent pas : voir `compositionDuBot`). */
const compositions = new WeakMap<Joueur, { profil: Profil; graine: number; composition: Composition }>();

function compositionDe(m: Monde, j: Joueur, profil: Profil): Composition {
  const connue = compositions.get(j);
  if (connue && connue.profil === profil && connue.graine === m.config.graine) return connue.composition;
  const composition = compositionDuBot(profil, m.config.graine, j.id);
  compositions.set(j, { profil, graine: m.config.graine, composition });
  return composition;
}

/** Bâtiment qu'une planète attend de pouvoir payer. */
interface Projet {
  batiment: IdBatiment;
  cout: Res;
  /** Son score au classement des bâtiments (rentabilité, urgence de l'énergie) : Infinity s'il est déjà en file. */
  score: number;
}

/**
 * Une réflexion du bot. Renvoie la date d'arrivée de ses sondes s'il vient d'en
 * envoyer : comme un joueur, il reste alors connecté pour lire ses rapports.
 */
export function penser(m: Monde, j: Joueur, avantLongueAbsence: boolean): number | null {
  const bot = j.bot;
  if (!bot || j.planetes.length === 0) return null;
  const planetes = j.planetes.map((id) => m.planetes[id]);
  const { menaces, retoursHostiles, miennes } = flottesEnVue(m, j);
  let progression = 0;
  for (const p of planetes) {
    mettreAJour(p, m.t);
    progression = Math.max(progression, p.batiments.mineMetal);
    // Réveillé, le bot sort sa flotte et sa garnison de l'abri : elles défendent et restent disponibles. Sauf si une attaque arrive.
    if (menaces.has(p.id)) continue;
    if (nbUnites(p.abri) > 0) abriter(m, j.id, p.id, { ...p.abri }, false);
    if (p.abriParDefaut) definirAbriParDefaut(m, j.id, p.id, false);
  }
  reprendreFile(m, j, bot);
  const espionnees = planetesEspionnees(m, j, bot, menaces);
  const profil = PROFILS[bot.profil];
  const { base, rattachee } = baseDesRaids(m, j, planetes, miennes);
  const ctx: Ctx = {
    m,
    j,
    bot,
    profil,
    composition: compositionDe(m, j, profil),
    planetes,
    progression,
    rares: ressourcesRaresUtiles(profil),
    besoins: new Map(),
    reserves: new Map(),
    creditsGardes: 0,
    enRoute: null,
    origineRaids: base,
    flotteRattachee: rattachee,
    menaces,
    retoursHostiles,
    miennes,
    recyclagesVises: new Set(miennes.filter((f) => f.mission === 'recyclage' && !f.enRetour).map((f) => cleCoord(f.cible))),
    seuilRaid: 400 * (1 + progression),
    sondees: new Set(),
    recherches: null,
    colonisateur: null,
  };
  m.stats.pensees++;

  // Une place de planète libre : le colonisateur passe avant les bâtiments.
  ctx.colonisateur = preparerColonisateur(ctx);
  reprendreRecherches(ctx);
  if (!j.recherche) ctx.recherches = recherchesVisees(ctx);
  const projets = planetes.map((p) => choisirBatiment(ctx, p));
  // Il met en file ce qu'il peut déjà payer, et garde de côté son projet et ce qui n'a pas démarré.
  const reserves = projets.map((x, i) => remplirFile(ctx, planetes[i], x));
  planetes.forEach((p, i) => {
    if (reserves[i]) ctx.reserves.set(p, reserves[i]);
  });
  choisirRecherche(ctx);
  const creditsUnites = repartirCredits(ctx, reserves);
  planetes.forEach((p, i) => acheterUnites(ctx, p, reserves[i], creditsUnites[i]));
  // À la bourse, seul le projet compte : sans projet (construction en cours), les crédits en trop sont convertis.
  acheterManques(
    ctx,
    projets.map((x) => x?.cout ?? null),
  );
  acheterSoldes(ctx);
  if (bot.rng.chance(profil.corruption?.commerce ?? 0.15)) commercer(ctx);

  // Une attaque arrive : s'il la connaît et peut la battre, il défend (renfort, rappel), et garde la flotte qu'il y faut.
  // Avant une longue absence, il met tout à l'abri : d'autres attaques, qu'il ne verra pas, peuvent suivre.
  const { defendues, retenues } = menaces.size > 0 && !avantLongueAbsence ? defendre(ctx) : { defendues: new Set<number>(), retenues: new Set<number>() };
  // Un rapport frais est toujours exploité ; l'agressivité décide seulement d'aller chercher de nouvelles cibles.
  piller(ctx, retenues);
  // Après les raids (ils passent avant pour les créneaux de flotte) : ce qui manque à la recherche et aux unités.
  approvisionner(ctx);
  lancerReseaux(ctx);
  // Sondes après une frappe de missiles, sur l'origine des attaques reçues, puis sur de nouvelles cibles.
  const sondesFrappes = frapperDefenses(ctx);
  const sondesRiposte = riposter(ctx);
  viserReliques(ctx);
  const sondesCibles = bot.rng.chance(profil.corruption?.sondage ?? profil.agressivite) ? espionner(ctx) : null;
  recycler(ctx);
  coloniser(ctx);
  rassemblerFlotte(ctx);
  regrouper(ctx, projets);
  if (avantLongueAbsence) {
    preparerAbsence(ctx, projets);
    mettreALAbri(ctx);
  } else {
    if (menaces.size > 0) abriterFaceAuxAttaques(ctx, defendues);
    if (espionnees.size > 0) abriterApresEspionnage(ctx, espionnees);
  }
  if (j.rapports.size > 10) oublierVieuxRapports(j, m.t);
  const attendus = [sondesFrappes, sondesRiposte, sondesCibles].filter((t): t is number => t !== null);
  return attendus.length > 0 ? Math.max(...attendus) : null;
}

/** Flotte vue au réveil : attaques en approche, retours des attaquants, et ses propres flottes en vol. */
function flottesEnVue(m: Monde, j: Joueur): Pick<Ctx, 'menaces' | 'retoursHostiles' | 'miennes'> {
  const menaces = new Map<number, Flotte[]>();
  const retoursHostiles = new Map<number, number>();
  const miennes: Flotte[] = [];
  for (const f of m.flottes.values()) {
    if (f.proprietaire === j.id) {
      miennes.push(f);
      continue;
    }
    if (f.mission !== 'attaque' && f.mission !== 'frappe') continue;
    const cible = planeteEn(m, f.cible);
    if (!cible || cible.proprietaire !== j.id) continue;
    if (f.mission === 'attaque') {
      // Une flotte met autant de temps à rentrer qu'à venir.
      const retour = f.enRetour ? f.retour : f.arrivee + (f.arrivee - f.depart);
      retoursHostiles.set(f.origine, Math.min(retoursHostiles.get(f.origine) ?? Infinity, retour));
    }
    if (f.enRetour) continue;
    const liste = menaces.get(cible.id);
    if (liste) liste.push(f);
    else menaces.set(cible.id, [f]);
  }
  return { menaces, retoursHostiles, miennes };
}

/** Valeur des vaisseaux de combat d'un ensemble d'unités (voir `flotteDeCombat`). */
function valeurCombat(v: Vaisseaux): number {
  return valeur(sommeCouts(flotteDeCombat(v), VAISSEAUX));
}

/**
 * Base des raids : la planète qui a la plus grosse flotte de combat, en comptant celle qui est à
 * l'abri et celle qui est en vol et y reviendra (ou la rejoint, en stationnement). Sinon, pendant
 * un raid, la base passerait à une autre planète, et le rassemblement renverrait la flotte de l'une
 * à l'autre. Sans flotte de combat : la planète qui a le plus de vaisseaux.
 */
function baseDesRaids(m: Monde, j: Joueur, planetes: Planete[], miennes: readonly Flotte[]): { base: Planete; rattachee: Map<number, number> } {
  const rattachee = new Map<number, number>();
  const ajouter = (id: number, v: Vaisseaux): void => {
    const x = valeurCombat(v);
    if (x > 0) rattachee.set(id, (rattachee.get(id) ?? 0) + x);
  };
  for (const p of planetes) {
    ajouter(p.id, p.vaisseaux);
    ajouter(p.id, p.abri);
  }
  for (const f of miennes) {
    if (f.mission === 'frappe') continue;
    const q = f.mission === 'stationnement' && !f.enRetour ? planeteEn(m, f.cible) : m.planetes[f.origine];
    if (q && q.proprietaire === j.id) ajouter(q.id, f.vaisseaux);
  }
  const base =
    rattachee.size > 0 ?
      meilleurePlanete(planetes, (p) => rattachee.get(p.id) ?? 0)
    : meilleurePlanete(planetes, (p) => valeur(sommeCouts(p.vaisseaux, VAISSEAUX)));
  return { base, rattachee };
}

// ── Économie ────────────────────────────────────────────────────────────────

/** Centrales : une planète qui épargne pour l'une d'elles ne cède pas ses ressources (voir `regrouper`). */
const CENTRALES: ReadonlySet<IdBatiment> = new Set<IdBatiment>(['centraleSolaire', 'centraleFusion', 'reacteurFission']);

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
function choisirBatiment(ctx: Ctx, p: Planete): Projet | null {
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
    if (!atteignable(p, cout)) continue;
    // Un bot compétent patiente pour la meilleure option ; un bot faible prend ce qu'il peut payer.
    if (ctx.bot.competence > COMPETENCE_PATIENTE) return { batiment: id, cout, score };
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
function remplirFile(ctx: Ctx, p: Planete, projet: Projet | null): Res | null {
  const { m, j, bot } = ctx;
  if (!p.construction && p.fileBatiments.length > 0) {
    ctx.creditsGardes += projet?.cout.credits ?? 0;
    return projet?.cout ?? null;
  }
  const max = Math.min(MAX_FILE_BATIMENTS, 1 + Math.round(9 * bot.competence));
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
      if (!atteignable(p, cout)) continue;
      // Le bot compétent l'attend : il en garde le coût de côté et regarde la suite.
      if (bot.competence > COMPETENCE_PATIENTE) {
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
  for (const [id] of classerBatiments(ctx, p, b, bilan, false) ?? []) if (atteignable(p, coutNiveau(BATIMENTS[id], b[id] + 1))) return id;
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
    options.push([id, id === 'extracteurH' ? roi * profil.poidsHydrogene : id === 'comptoir' ? roi * (profil.corruption?.poidsComptoir ?? 1) : roi]);
    reference = Math.max(reference, roi);
    besoinEnergie = Math.max(besoinEnergie, consoEnergie(id, n + 1) - consoEnergie(id, n));
  }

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
      p.gisements.uranium > 0 ?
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
  soutien('fabriqueMoleculaire', mines >= 22 ? 1 + Math.floor((mines - 22) / 4) : 0, 1.5);
  // Chantier : vite au début (jusqu'à la cible du profil), puis au rythme des mines (cible / 20 par niveau de mine).
  soutien('chantierSpatial', Math.max(Math.min(profil.chantierCible, Math.floor(mines / 2)), Math.floor((mines * profil.chantierCible) / 20)), 1.2);
  if (p.id === j.planetes[0]) soutien('laboratoire', Math.floor(mines / 2.2), 1.25);
  const ateliers = new Set([...Object.keys(ctx.composition.garnison), ...Object.keys(ctx.composition.magie)].map((id) => VAISSEAUX[id as keyof typeof VAISSEAUX].atelier));
  if (ateliers.has('caserne')) soutien('caserne', Math.floor(mines / 3), 1.1);
  // Un atelier saturé (sa file approche de la limite) passe au niveau suivant en priorité.
  if (attente(p.chantier) > FILE_MAX / 2) soutien('chantierSpatial', b.chantierSpatial + 1, 1.6);
  if (attente(p.caserne) > FILE_MAX / 2) soutien('caserne', b.caserne + 1, 1.4);
  // La tour forme d'autant plus vite qu'elle est haute : les profils qui ont une défense magique la montent davantage.
  const tourMax = profil.partMagie > 0 ? 10 : 5;
  const tourPas = profil.partMagie > 0 ? 3 : 5;
  if (ateliers.has('tourArcanes')) soutien('tourArcanes', mines >= 12 ? Math.min(tourMax, 1 + Math.floor((mines - 12) / tourPas)) : 0, 1.1);
  // Tout le monde a des crédits à protéger.
  soutien('centreEspionnage', mines >= 8 ? Math.min(5, 1 + Math.floor((mines - 8) / 5)) : 0, 1.1);
  // Le corrupteur forme ses espions au centre d'espionnage : il le monte avec ses mines.
  const cor = profil.corruption;
  if (cor) soutien('centreEspionnage', mines >= cor.des - 2 ? Math.min(12, 2 + Math.floor((mines - cor.des + 2) / 2)) : 0, 1.3);
  // Missiles pour les profils offensifs ; générateurs anti-nucléaires pour tous, davantage chez les défensifs.
  if (profil.agressivite >= 0.3) soutien('siloMissiles', mines >= 15 ? Math.min(4, 1 + Math.floor((mines - 15) / 4)) : 0, 1);
  // Générateurs (deux de plus, en priorité, si un voisin à portée a des missiles) et dômes de bouclier
  // (quelques-uns pour tous, davantage chez les défensifs) : seulement si l'énergie suit, sinon la centrale d'abord.
  if (bilan >= FRAPPES.energieParGenerateur) soutien('generateurBouclier', generateursVoulus, missilesProches ? 1.5 : 1);
  if (bilan >= DOME.energieParDome) soutien('domeBouclier', domesVoulus, 1);

  // Classement des options, bruité selon la compétence. Ce que l'énergie ne couvre pas attend sa centrale.
  const bruit = (1 - bot.competence) * 0.6;
  return options
    .filter(([id]) => prerequisOk(j, { batiments: b }, BATIMENTS[id].prerequis) && energieSuffit(id, b, bilan))
    .map(([id, score]) => [id, score * (1 + bot.rng.entre(-bruit, bruit))] as const)
    .sort((x, y) => y[1] - x[1]);
}

function atteignable(p: Planete, cout: Res): boolean {
  // Les crédits viennent du trésor, que toutes les planètes alimentent : toujours atteignables.
  for (const r of RESSOURCES) if (r !== 'credits' && cout[r] > p.stock[r] && p.prodParSec[r] <= 0) return false;
  return true;
}

/** Les recherches que le bot vise, de la plus en retard sur ses objectifs à la moins, et son meilleur laboratoire. */
/** Une planète de plus quand la plus faible atteint cette part de la planète médiane, en production valorisée… */
const COLONIE_DEVELOPPEMENT = 0.6;
/** … et que la planète suivante (ses niveaux d'Astrophysique et le colonisateur) coûte au plus ces jours de production totale. */
const COLONIE_JOURS_MAX = 5;

/** Production horaire d'une planète, valorisée (métal ×1, cristal ×1,5, hydrogène ×3…). */
function productionValorisee(p: Planete): number {
  let v = 0;
  for (const r of RESSOURCES) v += Math.max(0, p.prodParSec[r]) * VALEUR[r];
  return v * 3600;
}

/**
 * Niveau d'Astrophysique visé (29/11/2026) : celui qui autorise une planète de plus, quand ses planètes
 * le valent. La plus faible doit atteindre COLONIE_DEVELOPPEMENT de la médiane : une colonie fraîche est
 * toujours la plus faible, il la laisse grandir avant la suivante. Et la planète suivante doit coûter au
 * plus COLONIE_JOURS_MAX jours de sa production : chaque planète coûte environ trois fois la précédente,
 * il s'arrête de lui-même. Sinon, il ne vise pas plus que ce qu'il a. Avant, l'objectif suivait la mine
 * de métal (mine / 2 × (0,5 + 0,5 × goût pour la colonisation)) : les bots installés plafonnaient à 6
 * (corrupteurs) à 9 planètes au jour 180 à ×8, les tortues s'arrêtant d'elles-mêmes à 7.
 */
function objectifAstrophysique(ctx: Ctx): number {
  const { j, planetes } = ctx;
  const actuel = j.recherches.astrophysique;
  const prods = planetes.map(productionValorisee).sort((a, b) => a - b);
  if (prods.length > 1 && prods[0] < COLONIE_DEVELOPPEMENT * prods[Math.floor(prods.length / 2)]) return actuel;
  // maxPlanetes = 1 + ⌊(Astrophysique + 1) / 2⌋ : une planète de plus demande le niveau 2 × planètes − 1.
  const voulu = 2 * planetes.length - 1;
  if (voulu <= actuel) return actuel;
  let cout = valeur(VAISSEAUX.colonisateur.cout);
  for (let a = actuel + 1; a <= voulu; a++) cout += valeur(coutNiveau(RECHERCHES.astrophysique, a));
  const parJour = prods.reduce((s, x) => s + x, 0) * 24;
  return cout <= COLONIE_JOURS_MAX * parJour ? voulu : actuel;
}

function recherchesVisees(ctx: Ctx): Ctx['recherches'] {
  const { j, bot, profil, progression: n } = ctx;
  const labo = meilleurePlanete(ctx.planetes, (p) => p.batiments.laboratoire);
  if (labo.batiments.laboratoire === 0) return null;
  const offensif = profil.agressivite >= 0.3;
  // Le corrupteur : Espionnage pour voir les bâtiments et détourner davantage, Divination pour des rapports plus fins.
  const corrupteur = profil.corruption !== undefined;
  const mil = profil.rechercheMilitaire;
  const garnison = Object.keys(ctx.composition.garnison).map((id) => VAISSEAUX[id as keyof typeof VAISSEAUX]);
  const mages = garnison.some((d) => d.sort) || Object.keys(ctx.composition.magie).length > 0;
  const troupes = garnison.some((d) => !d.sort);
  const objectifs: Record<IdRecherche, number> = {
    energie: Math.floor(n / 3) + 1,
    // Informatique 10 ouvre la fabrique moléculaire : tous les profils y viennent.
    informatique: Math.floor(n / 3) + 1,
    espionnage: corrupteur ? Math.max(6, Math.floor(n / 1.5)) : Math.max(4, Math.floor(n / (offensif ? 2.5 : 4))),
    propulsion: Math.floor(n / 2.2) + 1,
    armement: Math.floor((n / 2.5) * mil),
    bouclier: Math.floor((n / 3) * mil),
    blindage: Math.floor((n / 2.5) * mil),
    // Les colonies : une planète de plus quand ses planètes la valent (voir `objectifAstrophysique`).
    astrophysique: objectifAstrophysique(ctx),
    // Les pillards ont besoin de soute ; les autres s'en servent pour leurs transports.
    soutes: Math.floor(n / (offensif ? 3 : 6)),
    arcanes: mages ? Math.floor(n / 4) : 0,
    divination: offensif || corrupteur ? Math.floor(n / 5) : 0,
    entrainementMystique: troupes ? Math.floor(n / (profil.partGarnison >= 0.1 ? 3 : 5)) : 0,
    fissionControlee: Math.floor(n / 5),
    ogives: offensif ? Math.floor(n / 5) : 0,
  };
  // Une recherche visée mais pas encore possible transmet sa priorité (et au besoin son niveau) à ses prérequis
  // de recherche manquants, de proche en proche. Sans cela, l'Astrophysique, qui demande Espionnage 4, n'entrait
  // jamais dans la liste et l'Espionnage, peu visé, ne montait pas : la moitié des bots n'avaient qu'une planète au
  // jour 5 à ×8.
  const priorite = Object.fromEntries(IDS_RECHERCHES.map((id) => [id, objectifs[id] - j.recherches[id]])) as Record<IdRecherche, number>;
  // Une colonie voulue passe en tête : son objectif n'est qu'à un ou deux niveaux, et la condition de coût
  // (`objectifAstrophysique`) l'empêche d'accaparer longtemps le laboratoire.
  if (priorite.astrophysique > 0) priorite.astrophysique = Math.max(...IDS_RECHERCHES.map((id) => priorite[id])) + 1;
  for (let tour = 0; tour < 4; tour++) {
    for (const id of IDS_RECHERCHES) {
      if (priorite[id] <= 0) continue;
      for (const [pid, n] of entrees(RECHERCHES[id].prerequis.recherches ?? {})) {
        if (j.recherches[pid] >= n) continue;
        objectifs[pid] = Math.max(objectifs[pid], n);
        priorite[pid] = Math.max(priorite[pid], priorite[id], n - j.recherches[pid]);
      }
    }
  }
  const candidats: { id: IdRecherche; score: number }[] = [];
  for (const id of IDS_RECHERCHES) {
    const ecart = objectifs[id] - j.recherches[id];
    if (ecart <= 0 || !prerequisOk(j, labo, RECHERCHES[id].prerequis)) continue;
    candidats.push({ id, score: Math.max(ecart, priorite[id]) + bot.rng.reel() });
  }
  candidats.sort((a, b) => b.score - a.score);
  return { labo, candidats: candidats.map(({ id }) => ({ id, cout: coutNiveau(RECHERCHES[id], j.recherches[id] + 1) })) };
}

/**
 * Lance la meilleure recherche payable. S'il manque du mana ou de l'uranium, il
 * le fait venir au laboratoire et passe à la suivante. S'il manque autre chose
 * (souvent de l'hydrogène), il garde de côté le coût de la meilleure, fait
 * venir ce qui manque, et lance en attendant une autre recherche payable avec le
 * reste, à condition qu'elle soit finie avant que la meilleure soit payable.
 * Avant, il attendait sans rien lancer.
 */
function choisirRecherche(ctx: Ctx): void {
  const { m, j } = ctx;
  if (!ctx.recherches || j.recherche) return;
  const { labo, candidats } = ctx.recherches;
  // Le laboratoire paie avec son stock, et les crédits avec le trésor (que toutes les planètes alimentent).
  const stock = disponible(m, labo);
  const debit = { ...labo.prodParSec, credits: debitTresor(m, j) };
  const garde = res();
  let attente = Infinity;
  let attendue = false;
  for (const { id, cout } of candidats) {
    const dispo = res();
    for (const r of RESSOURCES) dispo[r] = Math.max(0, stock[r] - garde[r]);
    if (peutPayer(dispo, cout)) {
      if (attendue && dureeRecherche(m, cout, labo.batiments.laboratoire) > attente) continue;
      if (!lancerRecherche(m, j.id, labo.id, id).ok) return;
      remplirRecherches(ctx, labo, stock, garde, cout, id);
      return;
    }
    const rareManquant = RARES.some((r) => cout[r] > stock[r]);
    if (rareManquant) {
      for (const r of RARES) if (cout[r] > stock[r]) noterBesoin(ctx, labo, r, cout[r] - stock[r]);
      continue;
    }
    if (attendue) continue;
    // La meilleure recherche qui ne manque que de ressources ordinaires : il l'attend, ses autres planètes envoient le reste.
    for (const r of RESSOURCES) if (cout[r] > stock[r]) noterBesoin(ctx, labo, r, cout[r] - stock[r]);
    crediter(garde, cout);
    attendue = true;
    attente = 0;
    for (const r of RESSOURCES) {
      const manque = cout[r] - stock[r];
      if (manque > 0) attente = Math.max(attente, debit[r] > 0 ? manque / debit[r] : Infinity);
    }
  }
}

/**
 * Crédits que chaque planète consacre à ses unités : le trésor, moins ce que
 * gardent les bâtiments (à proportion de la part économique du profil, comme
 * les autres ressources), partagé selon la production de crédits de chacune.
 */
/**
 * Après la recherche lancée, il met en file les suivantes qu'il peut déjà payer (sans toucher à ce
 * qu'il garde pour la meilleure, qu'il attend), jusqu'à 1 + 4 × sa compétence en tout : son
 * laboratoire ne reste plus vide entre deux réveils (seuls 4 % des bots avaient une recherche en
 * cours, une recherche ne durant que quelques minutes à ×8). Chacune est payée à son démarrage.
 */
function remplirRecherches(ctx: Ctx, labo: Planete, stock: Res, garde: Res, coutLancee: Res, lancee: IdRecherche): void {
  const { m, j, bot } = ctx;
  if (!ctx.recherches) return;
  const max = 1 + Math.round(4 * bot.competence);
  const pris = res();
  crediter(pris, garde);
  crediter(pris, coutLancee);
  for (const { id, cout } of ctx.recherches.candidats) {
    if (1 + j.fileRecherches.length >= max) return;
    if (id === lancee) continue;
    const dispo = res();
    for (const r of RESSOURCES) dispo[r] = Math.max(0, stock[r] - pris[r]);
    if (!peutPayer(dispo, cout)) continue;
    if (!mettreRechercheEnFile(m, j.id, labo.id, id).ok) continue;
    crediter(pris, cout);
  }
}

/** Au réveil, une file de recherches dont la tête attend ses ressources est vidée : il choisit à nouveau. */
function reprendreRecherches(ctx: Ctx): void {
  const { m, j } = ctx;
  while (!j.recherche && j.fileRecherches.length > 0) {
    const i = j.fileRecherches.length - 1;
    annulerRecherche(m, j.id, j.fileRecherches[i].id, i);
  }
}

function repartirCredits(ctx: Ctx, reserves: readonly (Res | null)[]): number[] {
  const k = 1 - ctx.profil.partMilitaire;
  const garde = reserves.reduce((s, r) => s + (r?.credits ?? 0), 0);
  const libre = Math.max(0, tresor(ctx.m, ctx.j) - k * garde);
  const debits = ctx.planetes.map((p) => Math.max(0, debitActuel(p).credits));
  const somme = debits.reduce((s, d) => s + d, 0);
  return debits.map((d) => (somme > 0 ? (libre * d) / somme : libre / debits.length));
}

/**
 * Mana que le laboratoire garde pour la recherche qu'il attend (aucune en cours) : celui de la première des
 * trois meilleures qui en coûte. Les autres planètes n'en gardent pas : elles en envoient au laboratoire.
 */
function manaPourRecherche(ctx: Ctx, p: Planete): number {
  if (ctx.j.recherche || !ctx.recherches || ctx.recherches.labo !== p) return 0;
  return ctx.recherches.candidats.slice(0, 3).find((c) => c.cout.mana > 0)?.cout.mana ?? 0;
}

function acheterUnites(ctx: Ctx, p: Planete, reserve: Res | null, credits: number): void {
  const { m, j, bot, profil } = ctx;
  // On ne met de côté pour le prochain bâtiment qu'à proportion de la part
  // économique du profil : un raideur arme sa flotte même en période d'épargne.
  const k = 1 - profil.partMilitaire;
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
  const menace = (recent ? 2 : 1) * (1 + pression) * (reliquesSur(m, p).length > 0 ? MENACE_RELIQUE : 1);

  if (p.batiments.centreEspionnage > 0) acheterHackers(ctx, p, budget, recent ? 3 : 1);
  if (p.batiments.centreEspionnage > 0) acheterEspions(ctx, p, budget);
  if (p.batiments.siloMissiles > 0) acheterMissiles(ctx, p, multiplier(budget, profil.partMilitaire));

  // Garnison (caserne, tour des arcanes) : elle reste sur la planète et la défend,
  // dans une limite proportionnelle au développement (sinon, nourriture et crédits
  // abondants donneraient des armées démesurées). Celle qui est à l'abri compte
  // aussi : le bot ne rachète pas des unités qu'il a mises de côté. La défense
  // magique n'y compte pas, et passe après : plafonnée, la garnison ne lui prend
  // pas tout le mana, alors que l'inverse privait la planète de ses maîtres.
  const avecMagie = profil.partMagie > 0;
  if (p.batiments.caserne > 0) {
    const garnison: Vaisseaux = {};
    const compte = (id: IdVaisseau): boolean => VAISSEAUX[id].terrestre === true && !(avecMagie && lanceurDeSorts(id));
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
      acheterSelon(ctx, p, ctx.composition.garnison, VAISSEAUX, garnison, budgetGarnison, LOT_GARNISON);
    }
  }

  // Défense magique (profils défensifs) : des lanceurs de sorts achetés comme des défenses, sans plafond,
  // et davantage après des attaques. Ils restent en position quand le reste se met à l'abri.
  if (avecMagie && p.batiments.tourArcanes > 0) {
    const lanceurs: Vaisseaux = {};
    for (const src of [p.vaisseaux, p.abri]) for (const [id, n] of entrees(src)) if (lanceurDeSorts(id)) lanceurs[id] = (lanceurs[id] ?? 0) + n;
    // Tout le mana que la garnison a laissé (hors celui de la recherche).
    const budgetMagie = multiplier(budget, Math.min(0.3, profil.partMagie * menace));
    budgetMagie.mana = Math.max(0, Math.min(budget.mana, p.stock.mana - manaPourRecherche(ctx, p)));
    acheterSelon(ctx, p, ctx.composition.magie, VAISSEAUX, lanceurs, budgetMagie, LOT_GARNISON);
  }
  if (p.batiments.chantierSpatial === 0) return;

  // Les profils offensifs gardent quelques sondes sur leur planète principale ; le corrupteur, beaucoup.
  // Les autres aussi, dès qu'une relique est en vue dans leur galaxie.
  if ((profil.agressivite >= 0.3 || profil.corruption || reliquesEnVue(ctx).length > 0) && p.id === j.planetes[0]) {
    const manque = (profil.corruption?.sondesGardees ?? 6) - (p.vaisseaux.sonde ?? 0) - enProduction(p, 'sonde');
    if (manque > 0 && prerequisOk(j, p, VAISSEAUX.sonde.prerequis)) {
      const nb = Math.min(manque, nbAchetable(VAISSEAUX.sonde.cout, budget, 1));
      if (nb > 0 && construireUnites(m, j.id, p.id, 'sonde', nb).ok) debiter(budget, multiplier(VAISSEAUX.sonde.cout, nb));
    }
  }

  // Au plus 60 % du budget (flotte comprise) : au-delà, la défense étoufferait l'économie qu'elle protège.
  const partDefense = Math.min(0.6 - profil.partMilitaire, profil.partDefense * menace);
  // Flotte et défenses partagent la file du chantier : les profils pacifiques servent d'abord leurs défenses.
  const defenseDabord = profil.agressivite < 0.3;
  if (defenseDabord) acheterSelon(ctx, p, ctx.composition.defense, DEFENSES, p.defenses, multiplier(budget, partDefense));
  acheterSelon(ctx, p, ctx.composition.flotte, VAISSEAUX, p.vaisseaux, multiplier(budget, profil.partMilitaire));
  if (!defenseDabord) acheterSelon(ctx, p, ctx.composition.defense, DEFENSES, p.defenses, multiplier(budget, partDefense));
}

/**
 * La nourriture des unités a triplé le 28/11/2026 : le plafond de garnison et les proportions des
 * compositions la comptent à son ancien prix (un tiers). Sans cela, l'infanterie, chère en
 * nourriture, tombait de 40 % : sa part en valeur restait la même pour une unité 2,2 fois plus chère.
 */
const NOURRITURE_ANCIEN_PRIX = 1 / 3;

/** Valeur d'un coût, la nourriture comptée à son ancien prix (NOURRITURE_ANCIEN_PRIX). */
function valeurAncienne(cout: Res): number {
  return valeur(cout) - (1 - NOURRITURE_ANCIEN_PRIX) * cout.nourriture * VALEUR.nourriture;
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
  const hostiles = ctx.bot.hackersHostiles + 1;
  if (hostiles > voulu && (hostiles - presents) * prix < enJeu) voulu = hostiles;
  voulu = Math.max(voulu, hackersPourPirater(ctx));
  const nb = Math.min(voulu - presents, nbAchetable(def.cout, budget, 1));
  if (nb > 0 && construireUnites(ctx.m, ctx.j.id, p.id, 'hacker', nb).ok) budget.credits -= nb * prix;
}

/** Espions gardés en réserve par réseau que le bot peut encore lancer. */
const ESPIONS_PAR_RESEAU = 30;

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
function acheterEspions(ctx: Ctx, p: Planete, budget: Res): void {
  const { m, j } = ctx;
  let enMission = 0;
  for (const id of j.reseaux) {
    const r = m.reseaux.get(id)!;
    if (r.origine === p.id) enMission += r.espions;
  }
  const cor = ctx.profil.corruption;
  let places = Math.floor(((cor?.partSolde ?? 0.25) * p.prodParSec.credits * 3600) / (ESPIONS.solde * m.config.vitesseEco)) - enMission;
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
    acheter('espion', ESPIONS_PAR_RESEAU * Math.max(0, maxReseaux(j) - j.reseaux.length));
  }
}

/** Production horaire (valeur) d'une cible d'après les bâtiments d'un rapport : seules les mines, sans l'énergie. */
function productionEstimee(m: Monde, batiments: Record<IdBatiment, number>, cible: Planete): number {
  let v = 0;
  for (const id of IDS_PRODUCTEURS) {
    const r = PRODUCTEURS[id].ressource;
    if (r === 'credits' || batiments[id] === 0) continue;
    v += prodProducteur(id, batiments[id], cible) * VALEUR[r];
  }
  return v * m.config.vitesseEco;
}

/**
 * Corruption, chez les profils offensifs (un réseau de plus, jusqu'à leur
 * niveau d'Espionnage) et le corrupteur (plusieurs par réveil, sans limite) :
 * vers la cible la plus rentable parmi les rapports récents assez détaillés (bâtiments connus).
 * Gain net horaire = butin × (1 - pots-de-vin) - solde, réduit selon les
 * contre-espions vus dans le rapport. Les réseaux décimés sont rappelés.
 */
function lancerReseaux(ctx: Ctx): void {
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
    if (cible.proprietaire !== r.proprietaire || protegeDe(m, j, m.joueurs[cible.proprietaire])) continue;
    const butin = productionEstimee(m, r.batiments, cible) * n * taux;
    const net = butin * (1 - ESPIONS.potsDeVin) - n * ESPIONS.solde * m.config.vitesseEco;
    const score = net / (1 + (r.agents?.contreEspion ?? 0) / n);
    if (net > 0 && (!choix || score > choix.score)) choix = { cible, score, potsDeVin: butin * ESPIONS.potsDeVin };
  }
  // Le trésor paie : il lui faut un jour de pots-de-vin d'avance, sinon la solde ne suivrait plus.
  if (!choix || tresor(m, j) < 24 * choix.potsDeVin) return false;
  if (!corrompre(m, j.id, o.id, choix.cible.coord, n).ok) return false;
  visees.add(choix.cible.id);
  return true;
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
function siloAPortee(ctx: Ctx, p: Planete): Rapport | null {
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
    if (r.exploite || !r.agents || ctx.m.t - r.t > 3 * HEURE) continue;
    const n = (r.agents.hacker ?? 0) + 1;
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
    // Les parts se comptent en valeur, la nourriture à son ancien prix (voir NOURRITURE_ANCIEN_PRIX).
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

const RARES = ['mana', 'uranium'] as const;

/** Unités dont une planète fait venir le mana ou l'uranium d'un coup, pour sa garnison (pour sa flotte et ses défenses : 3). */
const LOT_GARNISON = 10;

/** Note ce qui manque d'une ressource à une planète (le plus grand besoin du réveil). */
function noterBesoin(ctx: Ctx, p: Planete, r: IdRessource, quantite: number): void {
  if (r === 'credits') return; // le trésor est commun à toutes les planètes : rien à faire venir
  const b = ctx.besoins.get(p) ?? {};
  b[r] = Math.max(b[r] ?? 0, Math.ceil(quantite));
  ctx.besoins.set(p, b);
}

function enRouteVers(ctx: Ctx, p: Planete): Res | undefined {
  ctx.enRoute ??= ressourcesEnRoute(ctx.m, ctx.j);
  return ctx.enRoute.get(p.id);
}

/** Quantité de cette ressource que la planète attend de ses ordres d'achat ouverts. */
function enCommande(m: Monde, j: Joueur, p: Planete, r: IdRessource): number {
  let q = 0;
  for (const o of m.bourse.ordres) if (o.joueur === j.id && o.planete === p.id && o.ressource === r && o.sens === 'achat') q += o.quantite;
  return q;
}

/**
 * Envoi minimal entre deux planètes du bot, en valeur (2 000 uranium, 1 500 mana, 12 000 métal) :
 * en dessous, le trajet ne vaut pas le créneau de flotte, sauf s'il apporte tout le mana ou
 * l'uranium qui manque.
 */
const ENVOI_MIN_VALEUR = 12_000;
/** Envois au plus par réveil : les créneaux de flotte servent d'abord aux raids. */
const ENVOIS_MAX = 2;
/** Ordres d'achat de mana ou d'uranium ouverts au plus par un bot (en plus de ceux de `acheterManques`). */
const ACHATS_RARES_MAX = 4;

function transporteursDe(p: Planete): Vaisseaux {
  const dispo: Vaisseaux = {};
  for (const id of TRANSPORTEURS) {
    const n = (p.vaisseaux[id] ?? 0) + (p.abri[id] ?? 0);
    if (n > 0) dispo[id] = n;
  }
  return dispo;
}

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
function peutVenir(ctx: Ctx, p: Planete, r: Rare): boolean {
  const { m, j } = ctx;
  if ((enRouteVers(ctx, p)?.[r] ?? 0) > 0 || enCommande(m, j, p, r) > 0) return true;
  for (const d of ctx.planetes) {
    if (d !== p && donnable(ctx, d, r) * VALEUR[r] >= ENVOI_MIN_VALEUR && capaciteCargo(transporteursDe(d), j.recherches.soutes) > 0) return true;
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
function approvisionner(ctx: Ctx): void {
  const { m, j, bot } = ctx;
  if (ctx.besoins.size === 0) return;
  ctx.enRoute ??= ressourcesEnRoute(m, j);
  let envois = 0;
  let achats = m.bourse.ordres.filter((o) => o.joueur === j.id && o.sens === 'achat' && (o.ressource === 'mana' || o.ressource === 'uranium')).length;
  const ref = m.bourse.reference;
  for (const [p, besoin] of ctx.besoins) {
    const manque = res();
    for (const r of RESSOURCES) manque[r] = Math.max(0, (besoin[r] ?? 0) - (ctx.enRoute.get(p.id)?.[r] ?? 0) - enCommande(m, j, p, r));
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
      if (valeur(manque) <= 0 || envois >= ENVOIS_MAX || j.flottesEnVol >= maxFlottes(j)) break;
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
      if (valeur(charge) < ENVOI_MIN_VALEUR && !toutLeRare) continue;
      if (!envoyerFlotte(m, j.id, d.id, p.coord, 'transport', transporteursPour(dispo, total(charge), j.recherches.soutes), charge).ok) continue;
      envois++;
      for (const r of RESSOURCES) manque[r] = Math.max(0, manque[r] - charge[r]);
    }

    for (const r of RARES) {
      if (manque[r] <= 0 || achats >= ACHATS_RARES_MAX) continue;

      // En bourse, sur la planète (sans comptoir : sur celle qui a le plus grand).
      const acheteuse =
        p.batiments.comptoir > 0 ? p : ctx.planetes.filter((q) => q.batiments.comptoir > 0).sort((a, b) => b.batiments.comptoir - a.batiments.comptoir)[0];
      if (!acheteuse || (acheteuse !== p && enCommande(m, j, acheteuse, r) > 0)) continue;
      // Fourchette centrée sur la référence (comme pour les ventes) : sinon chaque échange la ferait monter.
      const prix = Math.round(ref[r] * bot.rng.entre(0.95, 1.15) * 100) / 100;
      // Cher : la planète n'en commande qu'une part et attend le reste (voir `retenue`).
      const quantite = Math.min(Math.ceil(manque[r] * retenue(m, r)), Math.floor((tresor(m, j) * 0.8) / prix));
      if (quantite > 0 && placerOrdre(m, j.id, acheteuse.id, 'achat', r, quantite, prix).ok) achats++;
    }
  }
}

/** Mana ou uranium qui manque à l'ensemble des planètes du bot. */
function besoinTotal(ctx: Ctx, r: Rare): number {
  let s = 0;
  for (const b of ctx.besoins.values()) s += b[r] ?? 0;
  return s;
}

/**
 * Production en attente que le bot accepte dans la file d'un atelier (temps de
 * jeu). Au-delà, il garde ses ressources, et l'atelier saturé passe en priorité
 * dans ses constructions : il n'achète pas des unités qu'il recevrait dans des mois.
 */
const FILE_MAX = JOUR;

/** Durée de production restante d'une file (le premier lot est compté entier). */
function attente(file: readonly LotChantier[]): number {
  let s = 0;
  for (const lot of file) s += lot.restant * lot.dureeUnitaire;
  return s;
}

/** Nombre d'unités de ce type qui tiennent encore dans la file de leur atelier. */
function placesEnFile(ctx: Ctx, p: Planete, id: IdUnite, def: DefUnite): number {
  if (formeParMaitres(id)) {
    // File des arcanes : elle avance au rythme des maîtres en position (ou de la tour seule, sans maître).
    const libre = FILE_MAX - attenteArcanes(p);
    if (libre <= 0) return 0;
    return Math.max(1, Math.floor((libre * rythmeArcanes(p)) / dureeUnite(ctx.m, def.cout, 0, p.batiments.fabriqueMoleculaire)));
  }
  const atelier = atelierDe(def);
  const file = atelier === 'chantierSpatial' ? p.chantier : p.caserne;
  const libre = FILE_MAX - attente(file);
  if (libre <= 0) return 0;
  return Math.max(1, Math.floor(libre / dureeUnite(ctx.m, def.cout, p.batiments[atelier], p.batiments.fabriqueMoleculaire)));
}

function nbAchetable(cout: Res, budget: Res, part: number): number {
  let n = Infinity;
  for (const r of RESSOURCES) if (cout[r] > 0) n = Math.min(n, (budget[r] * part) / cout[r]);
  return n === Infinity ? 0 : Math.floor(n);
}

function enProduction(p: Planete, unite: IdUnite | IdAgent): number {
  let n = 0;
  for (const file of [p.chantier, p.caserne, p.fileArcanes, p.fileEspionnage]) for (const lot of file) if (lot.unite === unite) n += lot.restant;
  return n;
}

// ── Militaire ───────────────────────────────────────────────────────────────

/** Vitesse en dessous de laquelle un vaisseau reste à quai (le léviathan défend, il ne raide pas). */
const VITESSE_MIN_RAID = 1000;

/** Vaisseaux réellement armés et assez rapides pour un raid (cargos et sondes exclus). */
function flotteDeCombat(v: Vaisseaux): Vaisseaux {
  const out: Vaisseaux = {};
  for (const [id, n] of entrees(v)) if (VAISSEAUX[id].attaque >= 20 && VAISSEAUX[id].vitesse >= VITESSE_MIN_RAID) out[id] = n;
  return out;
}

/** Sondes envoyées sur chaque cible : plus il est compétent, plus il veut de détail. */
function sondesParCible(ctx: Ctx): number {
  return 2 + Math.round(ctx.bot.competence * 3) + (ctx.profil.corruption?.sondesEnPlus ?? 0);
}

/** Écart minimal entre deux arrivées qui doivent se suivre (l'impact puis les sondes, l'attaque puis les recycleurs). */
const MARGE_ARRIVEE = 60;

/**
 * Vitesse (de 1 à 0,1) la plus haute à laquelle cette flotte arrive au plus tôt à `pasAvant` :
 * les recycleurs derrière une attaque, les sondes derrière des missiles. Null si même la plus
 * lente arrive trop tôt.
 */
function vitessePourArriverApres(ctx: Ctx, origine: Planete, cible: Coord, envoi: Vaisseaux, pasAvant: number): number | null {
  const dist = distance(origine.coord, cible);
  const v = vitesseFlotte(envoi, ctx.j);
  for (let k = 10; k >= 1; k--) {
    if (ctx.m.t + dureeVol(dist, v, k / 10, ctx.m.config.vitesseFlotte) >= pasAvant) return k / 10;
  }
  return null;
}

/**
 * Sonde une planète précise (après une frappe, ou pour riposter), sans arriver avant `pasAvant`
 * ni après `pasApres`. Renvoie l'arrivée des sondes, ou null.
 */
function sonder(ctx: Ctx, cible: Planete, pasAvant: number, pasApres = Infinity): number | null {
  const { m, j } = ctx;
  if (j.flottesEnVol >= maxFlottes(j)) return null;
  const n = sondesParCible(ctx);
  const origine = meilleurePlanete(ctx.planetes, (p) => (p.vaisseaux.sonde ?? 0) + (p.abri.sonde ?? 0));
  if ((origine.vaisseaux.sonde ?? 0) + (origine.abri.sonde ?? 0) < n) return null;
  const pct = vitessePourArriverApres(ctx, origine, cible.coord, { sonde: n }, pasAvant);
  if (pct === null) return null;
  if (m.t + dureeVol(distance(origine.coord, cible.coord), vitesseFlotte({ sonde: n }, j), pct, m.config.vitesseFlotte) > pasApres) return null;
  const r = envoyerFlotte(m, j.id, origine.id, cible.coord, 'espionnage', { sonde: n }, res(), pct);
  if (r.ok) ctx.sondees.add(cible.id);
  return r.ok && r.id !== undefined ? (m.flottes.get(r.id)?.arrivee ?? null) : null;
}

/** Envoie des sondes sur les cibles les plus prometteuses. Renvoie l'arrivée de la dernière, ou null. */
function espionner(ctx: Ctx): number | null {
  const { m, j, bot, profil } = ctx;
  // Les sondes n'occupent que la moitié des créneaux : le reste sert aux raids qui suivront.
  let libres = Math.min(maxFlottes(j) - j.flottesEnVol - 1, Math.ceil(maxFlottes(j) / 2));
  if (libres <= 0) return null;
  const origine = meilleurePlanete(ctx.planetes, (p) => p.vaisseaux.sonde ?? 0);
  const parCible = sondesParCible(ctx);
  let sondes = origine.vaisseaux.sonde ?? 0;
  if (sondes < parCible) return null;
  const mesPoints = pointsApprox(m, j);
  const { g, s } = origine.coord;

  const vues = new Set<number>(ctx.sondees);
  const candidats: { cible: Planete; score: number; ferme?: Ferme }[] = [];
  // Ses fermes d'abord : celles qui ont eu le temps de se remplir. Il oublie celles qui ont changé
  // de mains, et celles qu'il a sondées plusieurs fois sans raid derrière.
  bot.fermes = bot.fermes.filter((f) => {
    const cible = m.planetes[f.planete];
    return cible && !cible.detruite && cible.proprietaire === f.proprietaire && f.vaines < FERME_VAINES_MAX;
  });
  for (const f of bot.fermes) {
    const cible = m.planetes[f.planete];
    const connu = j.rapports.get(cible.id);
    if (vues.has(cible.id) || (connu && m.t - connu.t < 3 * HEURE) || protegeDe(m, j, m.joueurs[cible.proprietaire])) continue;
    const attendu = attenduDeFerme(m, f);
    if (attendu < FERME_MUR * ctx.seuilRaid) continue;
    vues.add(cible.id);
    candidats.push({ cible, score: 10 + attendu / ctx.seuilRaid, ferme: f });
  }

  // Repérage : des planètes tirées au hasard dans le rayon, puis notées. Les
  // inactifs signalés publiquement sont les cibles préférées, comme pour un humain.
  for (let essai = 0; essai < 12; essai++) {
    const sys = s + bot.rng.entier(-profil.rayon, profil.rayon);
    const ids = m.systemes.get(cleSysteme(g, sys));
    if (!ids) continue;
    const cible = m.planetes[bot.rng.choisir(ids)];
    if (cible.proprietaire === j.id || vues.has(cible.id)) continue;
    vues.add(cible.id);
    const connu = j.rapports.get(cible.id);
    if (connu && m.t - connu.t < 12 * HEURE) continue;
    const proprietaire = m.joueurs[cible.proprietaire];
    const inactif = inactifVisible(m, proprietaire);
    if (!inactif && pointsApprox(m, proprietaire) > mesPoints * profil.cibleMax) continue;
    if (protegeDe(m, j, proprietaire)) continue;
    const score = ((inactif ? 3 : 1) * bot.rng.entre(0.5, 1.5)) / (1 + Math.abs(sys - s) / 10);
    candidats.push({ cible, score });
  }
  candidats.sort((a, b) => b.score - a.score);

  let derniereArrivee: number | null = null;
  for (const { cible, ferme } of candidats) {
    if (libres <= 0 || sondes < parCible) break;
    const r = envoyerFlotte(m, j.id, origine.id, cible.coord, 'espionnage', { sonde: parCible });
    if (!r.ok || r.id === undefined) break;
    if (ferme) {
      // Le compte repart de cette sonde ; un raid derrière remet les sondes vaines à zéro (voir `noterFerme`).
      ferme.t = m.t;
      ferme.vaines++;
      m.stats.fermesSondees++;
    }
    derniereArrivee = Math.max(derniereArrivee ?? 0, m.flottes.get(r.id)?.arrivee ?? m.t);
    sondes -= parCible;
    libres--;
  }
  return derniereArrivee;
}

// ── Reliques ────────────────────────────────────────────────────────────────

/** Jours de surcroît de production qu'un bot prête à une relique : il les convoite fort. */
const ATTRAIT_RELIQUE = 3;
/** Même sans production de sa ressource, une relique vaut au moins ce multiple de son seuil de raid. */
const RELIQUE_MIN = 10;
/** Une relique se vise à cette distance au plus de sa base des raids (en systèmes). */
const RAYON_RELIQUE = 50;
/** Pas de nouvelles sondes tant que le dernier rapport sert encore pour un raid (voir `piller`). */
const RELIQUE_RESONDAGE = 3 * HEURE;
/** Une relique trop défendue pour sa flotte, à la dernière vue, n'est sondée à nouveau qu'après ce délai. */
const RELIQUE_HORS_DE_PORTEE = 24 * HEURE;
/** Sur une planète qui porte une relique, défenses et défense magique comme sous une menace triple. */
const MENACE_RELIQUE = 3;
/**
 * Il ne sonde pas une relique dont le détenteur a plus que ce multiple de ses points militaires :
 * hors de sa portée, elle ne lui coûterait que des sondes (et des alertes au détenteur).
 */
const ECART_MILITAIRE_RELIQUE = 2;

/** Planètes qui portent une relique qu'il n'a pas, à portée de sa base des raids (leur position est publique). */
function reliquesEnVue(ctx: Ctx): Planete[] {
  const { m, j } = ctx;
  const { g, s } = ctx.origineRaids.coord;
  const vues = new Set<Planete>();
  for (const r of RESSOURCES) {
    const id = m.reliques[r];
    if (id === null) continue;
    const p = m.planetes[id];
    if (!p.detruite && p.proprietaire !== j.id && p.coord.g === g && Math.abs(p.coord.s - s) <= RAYON_RELIQUE) vues.add(p);
  }
  return [...vues];
}

/**
 * Ce que vaudraient pour lui les reliques de cette planète : le surcroît de production qu'elles
 * lui donneraient (bonus complet compris, s'il les avait alors toutes), sur ATTRAIT_RELIQUE jours.
 */
function valeurReliques(ctx: Ctx, cible: Planete): number {
  const { m, j } = ctx;
  const sur = reliquesSur(m, cible);
  if (sur.length === 0) return 0;
  const miennes = reliquesDe(m, j);
  const avant = bonusDeReliques(miennes);
  const apres = bonusDeReliques([...miennes, ...sur]);
  let v = 0;
  for (const r of RESSOURCES) {
    const ajout = (apres[r] ?? 0) - (avant[r] ?? 0);
    if (ajout <= 0) continue;
    let debit = 0;
    for (const p of ctx.planetes) debit += Math.max(0, p.prodParSec[r]);
    // Production sans les reliques qu'il a déjà, puis le surcroît.
    v += (ajout * debit * JOUR * VALEUR[r]) / (1 + (avant[r] ?? 0));
  }
  return Math.max(RELIQUE_MIN * ctx.seuilRaid * sur.length, v * ATTRAIT_RELIQUE);
}

/**
 * Sonde la plus proche des planètes à relique à sa portée (RAYON_RELIQUE) : tous les bots les
 * convoitent, quel que soit leur profil. Pas celles dont le détenteur le surclasse au classement
 * militaire (ECART_MILITAIRE_RELIQUE). Une par réveil, et pas tant que son dernier rapport sert
 * encore pour un raid, ni, s'il la montrait hors de portée de sa flotte, avant RELIQUE_HORS_DE_PORTEE.
 * Le raid suit à un réveil où le rapport est encore frais (voir `piller`) : il ne reste pas connecté
 * pour l'attendre, sinon il enchaînerait les sondes d'une relique à l'autre.
 */
function viserReliques(ctx: Ctx): void {
  const { m, j } = ctx;
  const cibles = reliquesEnVue(ctx);
  if (cibles.length === 0) return;
  const base = ctx.origineRaids;
  const force = puissance(j, flotteDeCombat(base.vaisseaux));
  const mesPoints = pointsMilitaires(m, j);
  let choix: Planete | null = null;
  for (const cible of cibles) {
    if (ctx.sondees.has(cible.id)) continue;
    // Le classement militaire est public : il compte ses flottes en vol, que l'on ne compte ici d'aucun côté.
    if (pointsMilitaires(m, m.joueurs[cible.proprietaire]) > ECART_MILITAIRE_RELIQUE * mesPoints) continue;
    const connu = j.rapports.get(cible.id);
    if (connu && connu.proprietaire === cible.proprietaire) {
      const age = m.t - connu.t;
      if (age < RELIQUE_RESONDAGE) continue;
      const horsDePortee =
        connu.vaisseaux !== undefined && connu.defenses !== undefined && ctx.profil.marge * puissance(j, connu.vaisseaux, connu.defenses, connu.dome ?? 0) > force;
      if (horsDePortee && age < RELIQUE_HORS_DE_PORTEE) continue;
    }
    const cle = cleCoord(cible.coord);
    if (ctx.miennes.some((f) => !f.enRetour && cleCoord(f.cible) === cle)) continue; // sondes ou attaque déjà en route
    if (!choix || Math.abs(cible.coord.s - base.coord.s) < Math.abs(choix.coord.s - base.coord.s)) choix = cible;
  }
  if (choix && sonder(ctx, choix, m.t) !== null) m.stats.sondesReliques++;
}

/** Débris que laisseraient ces unités mobiles détruites (les défenses n'en laissent pas). */
function debrisDe(v: Vaisseaux): Res {
  const d = res();
  for (const [id, n] of entrees(v)) ajouterDebrisDe(d, VAISSEAUX[id].cout, n);
  return d;
}

/**
 * Attaque les cibles espionnées récemment dont le gain vaut le déplacement et
 * le risque : le butin, les débris de la flotte adverse en position (si des
 * recycleurs peuvent suivre l'attaque pour les ramasser), et le piratage quand
 * nos hackers sont plus nombreux. Le piratage a lieu même si l'attaque échoue,
 * donc une cible trop défendue peut quand même être piratée avec une seule
 * unité sacrifiée. Pas de raid depuis une base qui a besoin de sa flotte pour
 * repousser une attaque (voir `defendre`), ni sur une planète dont la flotte,
 * partie nous attaquer, rentrerait avant le raid.
 */
function piller(ctx: Ctx, retenues: ReadonlySet<number>): void {
  const { m, j, profil } = ctx;
  let libres = maxFlottes(j) - j.flottesEnVol;
  if (libres <= 0 || j.rapports.size === 0) return;
  const origine = ctx.origineRaids;
  if (retenues.has(origine.id)) return;
  const hackers = hackersDe(m, j);
  const seuil = ctx.seuilRaid;
  const soutes = j.recherches.soutes;
  // Un bot compétent n'engage contre une cible défendue que la force qu'il lui faut : le reste peut en viser une autre.
  const partage = ctx.bot.competence > COMPETENCE_PATIENTE;
  // Le plus gros raid remis faute d'hydrogène : la base en fait venir (voir `approvisionner`).
  let carburantVoulu = 0;

  // Munitions à l'uranium : +20 % d'attaque, soit environ +10 % de puissance estimée.
  const munissable = j.recherches.armement >= URANIUM.armementMunitions;
  for (let raid = 0; raid < 3 && libres > 0; raid++) {
    const combat = flotteDeCombat(origine.vaisseaux);
    const force = puissance(j, combat);
    // Recycleurs prêts à suivre l'attaque, s'il reste un créneau pour eux.
    const recycleurs = libres >= 2 ? (origine.vaisseaux.recycleur ?? 0) : 0;
    const capaciteRecycleurs = capaciteCargo({ recycleur: recycleurs }, soutes);
    let choix: {
      rapport: Rapport;
      cible: Planete;
      envoi: Vaisseaux;
      munitions: boolean;
      score: number;
      debris: Res | null;
      chasse: boolean;
      butin: number;
      partiel: boolean;
    } | null = null;
    let sansCarburant: { score: number; carburant: number } | null = null;

    for (const r of j.rapports.values()) {
      if (r.exploite || !r.vaisseaux || !r.defenses || m.t - r.t > 3 * HEURE) continue;
      const cible = m.planetes[r.planete];
      if (cible.proprietaire !== r.proprietaire) continue;
      // Passée sous la protection des débutants depuis le rapport : l'envoi serait refusé.
      if (protegeDe(m, j, m.joueurs[cible.proprietaire])) continue;
      const dist = distance(origine.coord, cible.coord);
      const pirate = hackers > (r.agents?.hacker ?? 0) ? r.ressources.credits * REGLES.tauxPiratage * VALEUR.credits : 0;
      // Les technologies adverses sont inconnues : on les estime égales aux siennes.
      const risque = puissance(j, r.vaisseaux, r.defenses, r.dome ?? 0);
      const requis = profil.marge * risque;
      const butin = pillable(r.ressources);
      // Ses reliques passent au vainqueur : il les convoite (voir `valeurReliques`).
      const relique = valeurReliques(ctx, cible);
      // La part de la flotte de combat engagée (la puissance est proportionnelle au nombre d'unités).
      const part = partage && risque > 0 ? Math.min(1, (SURPLUS_RAID * requis) / Math.max(1, force)) : 1;
      const engagee = part < 1 ? fraction(combat, part) : combat;
      const forceEngagee = part < 1 ? puissance(j, engagee) : force;
      const forceMunie = forceEngagee * Math.sqrt(1 + URANIUM.bonusMunitions);
      // Contre une cible défendue, des troupes embarquent si elles servent (voir `embarquerTroupes`) : elles comptent dans la force.
      const troupes =
        risque > 0 ? embarquerTroupes(origine.vaisseaux, engagee, r, total(butin), (munissable ? forceMunie : forceEngagee) >= requis, j.recherches.soutes) : {};
      const assaut = nbUnites(troupes) > 0 ? { ...engagee, ...troupes } : engagee;
      const forceAssaut = assaut === engagee ? forceEngagee : puissance(j, assaut);
      let envoi: Vaisseaux | null = null;
      let munitions = false;
      let gain = -Infinity;
      let pille = 0;
      let partiel = false;
      let debris: Res | null = null;
      let chasse = false;
      if (risque === 0 || (munissable ? forceAssaut * Math.sqrt(1 + URANIUM.bonusMunitions) : forceAssaut) >= requis) {
        envoi = composerRaid(origine.vaisseaux, assaut, total(butin), risque > 0, soutes);
        // Rien à emporter ni personne en position : un seul vaisseau suffit à prendre la relique.
        if (!envoi && relique > 0 && risque === 0) envoi = porteur(origine.vaisseaux);
        partiel = part < 1;
        if (envoi && risque > 0) embarquerMages(envoi, origine.vaisseaux, r, total(butin), soutes, j.recherches.arcanes);
        if (envoi) {
          // Contre une cible défendue, munitions si l'uranium ne manque pas (indispensables si la marge est juste).
          const uranium = uraniumMunitions(envoi);
          munitions = munissable && risque > 0 && origine.stock.uranium >= 2 * uranium;
          if (risque > 0 && forceAssaut < requis && !munitions) envoi = null;
          else {
            const emporte = Math.min(1, capaciteLibre(envoi, soutes) / Math.max(1, total(butin)));
            // La flotte adverse en position est détruite : ses débris, autant que les recycleurs en emportent.
            const d = capaciteRecycleurs > 0 ? debrisDe(r.vaisseaux) : res();
            const recycle = valeur(d) * Math.min(1, capaciteRecycleurs / Math.max(1, total(d)));
            if (recycle > 0) debris = d;
            chasse = recycle > valeur(butin) * emporte;
            pille = valeur(butin) * emporte;
            gain =
              pille +
              recycle +
              pirate +
              relique -
              consommation(envoi, dist, 1) * VALEUR.hydrogene -
              (munitions ? uranium * prixDe(m, 'uranium') : 0);
          }
        }
      }
      if (!envoi && pirate > 0) {
        envoi = porteur(origine.vaisseaux);
        munitions = false;
        pille = 0;
        partiel = false;
        if (envoi) gain = pirate - valeur(sommeCouts(envoi, VAISSEAUX)) - consommation(envoi, dist, 1) * VALEUR.hydrogene;
      }
      if (!envoi || gain < seuil) continue;
      // Sa flotte, partie nous attaquer, serait rentrée avant le raid.
      const retour = ctx.retoursHostiles.get(cible.id);
      if (retour !== undefined && m.t + dureeVol(dist, vitesseFlotte(envoi, j), 1, m.config.vitesseFlotte) >= retour - MARGE_ARRIVEE) continue;
      const score = gain / Math.sqrt(dist);
      // Pas assez d'hydrogène pour le trajet : le raid attend qu'il en arrive.
      const carburant = consommation(envoi, dist, 1);
      if (carburant > origine.stock.hydrogene) {
        if (!sansCarburant || score > sansCarburant.score) sansCarburant = { score, carburant };
        continue;
      }
      if (!choix || score > choix.score) choix = { rapport: r, cible, envoi, munitions, score, debris, chasse, butin: pille, partiel };
    }

    if (sansCarburant && (!choix || sansCarburant.score > choix.score)) carburantVoulu = Math.max(carburantVoulu, sansCarburant.carburant);
    if (!choix) break;
    choix.rapport.exploite = true;
    const attaque = envoyerFlotte(m, j.id, origine.id, choix.cible.coord, 'attaque', choix.envoi, res(), 1, choix.munitions);
    if (!attaque.ok || attaque.id === undefined) break;
    libres--;
    const arrivee = m.flottes.get(attaque.id)!.arrivee;
    if (choix.chasse) m.stats.chasses++;
    if (choix.rapport.combat) m.stats.deuxiemesVagues++;
    if (choix.partiel) m.stats.raidsPartages++;
    noterFerme(ctx, choix.cible, choix.rapport, choix.butin, arrivee);
    if (choix.debris && suivreAvecRecycleurs(ctx, origine, choix.cible.coord, choix.debris, arrivee)) libres--;
  }
  // Le meilleur raid attend son hydrogène : de quoi le faire deux fois, envoyé par les autres planètes.
  if (carburantVoulu > 0) {
    m.stats.raidsSansCarburant++;
    noterBesoin(ctx, origine, 'hydrogene', 2 * carburantVoulu - origine.stock.hydrogene);
  }
}

/** Ces unités, chaque type réduit à cette part (arrondie au-dessus). */
function fraction(v: Vaisseaux, part: number): Vaisseaux {
  const out: Vaisseaux = {};
  for (const [id, n] of entrees(v)) out[id] = Math.min(n, Math.ceil(n * part));
  return out;
}

/** Puissance engagée contre une cible défendue : la marge du profil, et encore la moitié en plus contre les imprévus. */
const SURPLUS_RAID = 1.5;

/** Cibles retenues au plus (les plus rentables à refaire). */
const FERMES_MAX = 10;
/** Pas de nouvelle sonde sur une ferme moins de 2 h après le dernier raid (ou la dernière sonde). */
const FERME_DELAI = 2 * HEURE;
/** Sans production connue (bâtiments hors du rapport), le butin du dernier raid est censé revenir en 12 h. */
const FERME_REMPLISSAGE = 12 * HEURE;
/** Une ferme est sondée de nouveau quand elle devrait rapporter ce multiple du seuil de raid. */
const FERME_MUR = 3;
/** Sondes envoyées sans raid derrière au-delà desquelles une ferme est oubliée. */
const FERME_VAINES_MAX = 2;

/**
 * Retient une cible pillée avec profit (ou met à jour une ferme connue) : la date
 * de l'attaque, le butin attendu, et sa production si le rapport montre ses mines.
 * Il garde les plus intéressantes.
 */
function noterFerme(ctx: Ctx, cible: Planete, r: Rapport, butin: number, t: number): void {
  const { m, bot } = ctx;
  const ancienne = bot.fermes.find((f) => f.planete === cible.id);
  if (!ancienne && butin < ctx.seuilRaid) return;
  const ferme: Ferme = {
    planete: cible.id,
    proprietaire: cible.proprietaire,
    t,
    butin: Math.max(butin, ancienne?.butin ?? 0),
    production: r.batiments ? productionEstimee(m, r.batiments, cible) : (ancienne?.production ?? 0),
    vaines: 0,
  };
  bot.fermes = [...bot.fermes.filter((f) => f !== ancienne), ferme].sort((a, b) => rendementFerme(b) - rendementFerme(a)).slice(0, FERMES_MAX);
}

/** Ce qu'une ferme rapporte par heure : sa production pillable, sinon son butin sur le temps qu'il met à revenir. */
function rendementFerme(f: Ferme): number {
  return f.production > 0 ? f.production * REGLES.tauxPillage : f.butin / (FERME_REMPLISSAGE / HEURE);
}

/** Butin qu'une ferme devrait offrir maintenant (0 si le dernier passage est trop récent). */
function attenduDeFerme(m: Monde, f: Ferme): number {
  const dt = m.t - f.t;
  if (dt < FERME_DELAI) return 0;
  return f.production > 0 ? rendementFerme(f) * (dt / HEURE) : f.butin * Math.min(1, dt / FERME_REMPLISSAGE);
}

/**
 * Les recycleurs suivent l'attaque : ils partent aussitôt, assez lentement pour arriver
 * juste après le combat, et ramassent les débris avant que d'autres ne les prennent.
 */
function suivreAvecRecycleurs(ctx: Ctx, origine: Planete, cible: Coord, debris: Res, arriveeAttaque: number): boolean {
  const { m, j } = ctx;
  const parRecycleur = capaciteCargo({ recycleur: 1 }, j.recherches.soutes);
  const nb = Math.min(origine.vaisseaux.recycleur ?? 0, Math.ceil(total(debris) / parRecycleur));
  if (nb <= 0) return false;
  const envoi: Vaisseaux = { recycleur: nb };
  const pct = vitessePourArriverApres(ctx, origine, cible, envoi, arriveeAttaque + MARGE_ARRIVEE);
  if (pct === null || !envoyerFlotte(m, j.id, origine.id, cible, 'recyclage', envoi, res(), pct).ok) return false;
  ctx.recyclagesVises.add(cleCoord(cible));
  m.stats.recyclagesSuivis++;
  return true;
}

/**
 * Cible défendue : toute la flotte de combat part, avec les troupes choisies.
 * Dans tous les cas, on ajoute assez de soute pour le butin, en plus de la place prise par les troupes.
 */
function composerRaid(dispo: Vaisseaux, combat: Vaisseaux, butin: number, defendue: boolean, soutes: number): Vaisseaux | null {
  const envoi: Vaisseaux = defendue ? { ...combat } : {};
  let soute = capaciteLibre(envoi, soutes);
  for (const id of TRANSPORTEURS) {
    const n = dispo[id] ?? 0;
    if (n === 0 || soute >= butin) continue;
    const parUnite = capaciteCargo({ [id]: 1 }, soutes);
    const k = Math.min(n, Math.ceil((butin - soute) / parUnite));
    envoi[id] = k;
    soute += k * parUnite;
  }
  // Ni défense ni transporteur : les vaisseaux de combat emportent ce qu'ils peuvent.
  if (soute === 0 && !defendue) Object.assign(envoi, combat);
  return nbUnites(envoi) > 0 ? envoi : null;
}

/** Part de chaque type de troupe qui peut partir en raid : le reste garde la planète. */
const PART_TROUPES_EN_RAID = 0.5;

/** Unités au sol qui combattent avec la flotte : troupes, mages offensifs et invocateurs (pas les maîtres, qui forment les mages). */
function combattantAuSol(id: IdVaisseau): boolean {
  const d = VAISSEAUX[id];
  return d.terrestre === true && id !== 'maitreMagicien' && (!d.sort || d.sort === 'deflagration' || d.sort === 'invocation');
}

/**
 * Troupes au sol qui embarquent contre une cible défendue, mages offensifs et
 * invocateurs compris (ni lanceurs de sorts d'avant combat, ni maîtres).
 * Les plus utiles contre elle d'abord : attaque, tir rapide moyen contre ses
 * unités et ses défenses, rapportés à la place en soute.
 * - Si la flotte suffit seule, elles ne partent que contre des défenses ou des
 *   troupes (face à des vaisseaux, elles ne valent pas leur place), et
 *   seulement dans la soute que le butin laisse libre.
 * - Sinon, elles partent pour atteindre la marge, quitte à prendre la place du
 *   butin. La soute disponible est celle de la flotte de combat et de tous les
 *   transporteurs de la planète.
 */
function embarquerTroupes(dispo: Vaisseaux, combat: Vaisseaux, r: Rapport, butin: number, flotteSuffit: boolean, soutes: number): Vaisseaux {
  const adverses: Partial<Record<IdUnite, number>> = { ...r.vaisseaux, ...r.defenses };
  const auSol = nbUnites(r.defenses ?? {}) > 0 || entrees(r.vaisseaux ?? {}).some(([id]) => VAISSEAUX[id].terrestre);
  if (flotteSuffit && !auSol) return {};
  const transport: Vaisseaux = { ...combat };
  for (const id of TRANSPORTEURS) transport[id] = (transport[id] ?? 0) + (dispo[id] ?? 0);
  let place = capaciteCargo(transport, soutes) - (flotteSuffit ? butin : 0);
  const candidats = entrees(dispo)
    .filter(([id]) => combattantAuSol(id))
    .map(([id, n]) => ({ id, n: Math.floor(n * PART_TROUPES_EN_RAID), utilite: utiliteContre(id, adverses, Math.floor(n * PART_TROUPES_EN_RAID)) }))
    .sort((a, b) => b.utilite - a.utilite);
  const troupes: Vaisseaux = {};
  for (const { id, n } of candidats) {
    const parUnite = VAISSEAUX[id].encombrement ?? 1;
    const k = Math.min(n, Math.floor(place / parUnite));
    if (k <= 0) continue;
    troupes[id] = k;
    place -= k * parUnite;
  }
  return troupes;
}

/**
 * Dégâts par round d'une unité contre ces adversaires (tir rapide compris, comme au combat), par place en soute.
 * Mage offensif : ses dégâts magiques ; invocateur : son attaque au nombre `engages` qui partirait.
 */
function utiliteContre(id: IdVaisseau, adverses: Partial<Record<IdUnite, number>>, engages = 1): number {
  const def = VAISSEAUX[id];
  let n = 0;
  let inverse = 0;
  for (const [u, k] of entrees(adverses)) {
    n += k;
    inverse += k / (def.tirRapide?.[u] ?? 1);
  }
  const tirs = n > 0 ? n / inverse : 1;
  const attaque = def.attaque * (1 + (def.invocation ?? 0) * Math.log10(Math.max(1, engages)));
  return (attaque * tirs + (def.degatsMagiques ?? 0)) / (def.encombrement ?? 1);
}

/**
 * Contre une cible défendue, les mages en position embarquent. D'abord des
 * exorcistes si la cible aligne des envoûteurs ou des kamikazes : juste assez
 * pour tous les bloquer, Maîtrise des arcanes comprise (chacun en bloque 1 +
 * 0,1 × niveau). Ils passent avant le butin : sans eux, les envoûteurs
 * adverses volent la flotte. Des transporteurs de plus les emportent si la
 * planète en a, sinon ils prennent la place du butin. Les autres mages ne
 * prennent que la place que le butin laisse : des kamikazes (un par unité
 * adverse au plus : chacun se sacrifie pour en
 * détruire une), des envoûteurs s'il y a des vaisseaux à voler, et des
 * techno-prêtres (un par cible que les kamikazes laissent : chacun en emporte
 * une en tombant). Puis des mages défensifs, la moitié de ceux de la planète
 * au plus, jusqu'à un quart de la valeur de l'envoi : au-delà, leur égide
 * rapporte de moins en moins par mage (voir `outils/mages.ts`). Les maîtres
 * restent : ils forment les suivants.
 */
function embarquerMages(envoi: Vaisseaux, dispo: Vaisseaux, r: Rapport, butin: number, soutes: number, arcanes: number): void {
  const adverses = r.vaisseaux ?? {};
  const magesAdverses = (adverses.envouteur ?? 0) + (adverses.kamikaze ?? 0);
  // Cibles possibles des sorts qui détruisent : ni unités magiques ni léviathan.
  let cibles = nbUnites(r.defenses ?? {});
  for (const [id, n] of entrees(adverses)) if (!VAISSEAUX[id].sort && !VAISSEAUX[id].immuniseMagie) cibles += n;
  let place = capaciteCargo(envoi, soutes) - encombrement(envoi) - butin;
  const exorcistes = Math.min(dispo.exorciste ?? 0, Math.ceil(magesAdverses / (1 + MAGIE.puissance * arcanes)));
  if (exorcistes > 0) {
    const parExorciste = VAISSEAUX.exorciste.encombrement ?? 0;
    let manque = exorcistes * parExorciste - Math.max(0, place);
    for (const id of TRANSPORTEURS) {
      const libres = (dispo[id] ?? 0) - (envoi[id] ?? 0);
      if (manque <= 0 || libres <= 0) continue;
      const parUnite = capaciteCargo({ [id]: 1 }, soutes);
      const k = Math.min(libres, Math.ceil(manque / parUnite));
      envoi[id] = (envoi[id] ?? 0) + k;
      manque -= k * parUnite;
      place += k * parUnite;
    }
    const n = Math.min(exorcistes, Math.floor((capaciteCargo(envoi, soutes) - encombrement(envoi)) / parExorciste));
    if (n > 0) {
      envoi.exorciste = n;
      place -= n * parExorciste;
    }
  }
  const voulus: [IdVaisseau, () => number][] = [
    ['kamikaze', () => cibles],
    ['envouteur', () => nbUnites(flotteDeCombat(adverses))],
    ['technoPretre', () => cibles - (envoi.kamikaze ?? 0)],
    [
      'mageDefensif',
      () =>
        Math.min(
          Math.floor((dispo.mageDefensif ?? 0) * PART_TROUPES_EN_RAID),
          Math.floor(valeur(sommeCouts(envoi, VAISSEAUX)) / 3 / valeur(VAISSEAUX.mageDefensif.cout)),
        ),
    ],
  ];
  for (const [id, voulu] of voulus) {
    const parUnite = VAISSEAUX[id].encombrement ?? 0;
    const n = Math.min(dispo[id] ?? 0, voulu(), parUnite > 0 ? Math.floor(place / parUnite) : 0);
    if (n <= 0) continue;
    envoi[id] = n;
    place -= n * parUnite;
  }
}

/** L'unité la moins chère capable de voler seule : elle porte un piratage, quitte à ne pas revenir. */
function porteur(dispo: Vaisseaux): Vaisseaux | null {
  let choix: IdVaisseau | null = null;
  for (const [id] of entrees(dispo)) {
    const def = VAISSEAUX[id];
    if (def.terrestre || id === 'colonisateur' || def.vitesse < VITESSE_MIN_RAID) continue;
    if (!choix || valeur(def.cout) < valeur(VAISSEAUX[choix].cout)) choix = id;
  }
  return choix ? { [choix]: 1 } : null;
}

/** Champs de débris visés au plus par réveil (en plus des recycleurs qui suivent les attaques). */
const RECYCLAGES_MAX = 3;
/** En dessous, un champ ne vaut pas le trajet. */
const CHAMP_MIN = 3000;

/**
 * Ramasse les champs de débris des combats où il était (attaquant ou défenseur), les plus
 * récents d'abord, sauf ceux vers lesquels ses recycleurs sont déjà en route.
 */
function recycler(ctx: Ctx): void {
  const { m, j, bot } = ctx;
  const connus = bot.debrisConnus;
  if (connus.length === 0) return;
  if (connus.length > 10) connus.splice(0, connus.length - 10);
  const origine = meilleurePlanete(ctx.planetes, (p) => p.vaisseaux.recycleur ?? 0);
  let dispo = origine.vaisseaux.recycleur ?? 0;
  if (dispo === 0) return;
  const parRecycleur = capaciteCargo({ recycleur: 1 }, j.recherches.soutes);
  // Ceux qu'il ne peut pas encore ramasser restent en mémoire, dans l'ordre.
  const gardes: number[] = [];
  let envois = 0;
  while (connus.length > 0) {
    const cle = connus.pop()!;
    const champ = m.debris.get(cle);
    if (!champ || total(champ) < CHAMP_MIN || ctx.recyclagesVises.has(cle)) continue;
    if (envois >= RECYCLAGES_MAX || dispo === 0 || j.flottesEnVol >= maxFlottes(j)) {
      gardes.unshift(cle);
      continue;
    }
    const nb = Math.min(dispo, Math.ceil(total(champ) / parRecycleur));
    if (!envoyerFlotte(m, j.id, origine.id, coordDeCle(cle), 'recyclage', { recycleur: nb }).ok) continue;
    envois++;
    dispo -= nb;
    ctx.recyclagesVises.add(cle);
  }
  connus.push(...gardes);
}

// ── Rassemblement, riposte et défense ───────────────────────────────────────

/** En dessous de cette part de la flotte de la base (et de cette valeur), une flotte ne vaut pas le voyage. */
const RASSEMBLEMENT_PART_MIN = 0.02;
const RASSEMBLEMENT_MIN_VALEUR = 20_000;
/** Le carburant du voyage doit valoir moins de 1/50 de la flotte rassemblée. */
const RASSEMBLEMENT_CARBURANT_MAX = 1 / 50;

/**
 * Les profils offensifs rassemblent leur flotte de combat (et leurs recycleurs) sur leur base
 * des raids, comme un joueur : sinon les vaisseaux achetés sur les colonies n'en partaient jamais,
 * et 19 à 44 % de leur flotte de combat dormait sur des planètes qui ne raident pas. Les
 * transporteurs restent : ils servent aux envois entre planètes. Un bot peu compétent laisse sa
 * flotte où elle est, et une planète menacée garde la sienne.
 */
function rassemblerFlotte(ctx: Ctx): void {
  const { m, j, bot, profil, planetes } = ctx;
  if (profil.agressivite < 0.3 || bot.competence <= COMPETENCE_PATIENTE || planetes.length < 2) return;
  const base = ctx.origineRaids;
  const seuil = Math.max(RASSEMBLEMENT_MIN_VALEUR, RASSEMBLEMENT_PART_MIN * (ctx.flotteRattachee.get(base.id) ?? 0));
  let envois = 0;
  for (const p of planetes) {
    // Un créneau reste libre pour les raids du prochain réveil.
    if (envois >= ENVOIS_MAX || maxFlottes(j) - j.flottesEnVol <= 1) return;
    if (p === base || ctx.menaces.has(p.id)) continue;
    const envoi = flotteDeCombat(p.vaisseaux);
    if (p.vaisseaux.recycleur) envoi.recycleur = p.vaisseaux.recycleur;
    const v = valeur(sommeCouts(envoi, VAISSEAUX));
    if (v < seuil || consommation(envoi, distance(p.coord, base.coord), 1) * VALEUR.hydrogene > v * RASSEMBLEMENT_CARBURANT_MAX) continue;
    if (!envoyerFlotte(m, j.id, p.id, base.coord, 'stationnement', envoi).ok) continue;
    envois++;
    m.stats.rassemblements++;
  }
}

/** Planètes sondées au plus par réveil pour riposter. */
const RIPOSTES_MAX = 2;

/**
 * Riposte : le bot qui voit une attaque (ou une frappe) arriver sonde la planète d'où elle
 * est partie. Pendant que la flotte adverse est en route, cette planète est souvent
 * dégarnie : si le rapport le montre, il la pille (voir `piller`), à condition d'arriver avant
 * le retour de cette flotte. Seuls les profils qui gardent des sondes ripostent (offensifs et
 * corrupteur). Renvoie l'arrivée des sondes, ou null.
 */
function riposter(ctx: Ctx): number | null {
  const { m, j, bot, profil } = ctx;
  if (ctx.menaces.size === 0 || (profil.agressivite < 0.3 && !profil.corruption) || bot.competence < COMPETENCE_VIGILANTE) return null;
  let arrivee: number | null = null;
  let ripostes = 0;
  const vues = new Set<number>();
  for (const flottes of ctx.menaces.values()) {
    for (const f of flottes) {
      if (ripostes >= RIPOSTES_MAX) return arrivee;
      const o = m.planetes[f.origine];
      if (!o || o.detruite || o.proprietaire !== f.proprietaire || vues.has(o.id)) continue;
      vues.add(o.id);
      const connu = j.rapports.get(o.id);
      if (connu && m.t - connu.t < HEURE) continue;
      if (protegeDe(m, j, m.joueurs[o.proprietaire])) continue;
      // Une flotte qui attaque rentre au bout du même temps : le rapport doit arriver avant.
      const retour = f.mission === 'attaque' ? f.arrivee + (f.arrivee - f.depart) : Infinity;
      const t = sonder(ctx, o, 0, retour - MARGE_ARRIVEE);
      if (t === null) continue;
      ripostes++;
      m.stats.ripostes++;
      arrivee = Math.max(arrivee ?? 0, t);
    }
  }
  return arrivee;
}

/** Il faut être nettement plus fort que l'attaquant pour l'attendre de pied ferme. */
const SURCLASSEMENT = 1.5;
/** En dessous, le bot ne réagit pas aux attaques qu'il voit venir. */
const COMPETENCE_VIGILANTE = 0.35;

/** Unités de plusieurs ensembles, additionnées. */
function somme(...ensembles: Vaisseaux[]): Vaisseaux {
  const out: Vaisseaux = {};
  for (const v of ensembles) for (const [id, n] of entrees(v)) out[id] = (out[id] ?? 0) + n;
  return out;
}

/** Ses unités qui arriveront sur cette planète avant cette date : renforts en stationnement, flottes qui rentrent. */
function arriventAvant(ctx: Ctx, p: Planete, t: number): Vaisseaux[] {
  const out: Vaisseaux[] = [];
  for (const f of ctx.miennes) {
    if (f.mission === 'frappe') continue;
    if (f.enRetour ? f.origine === p.id && f.retour <= t : f.mission === 'stationnement' && cleCoord(f.cible) === cleCoord(p.coord) && f.arrivee <= t) {
      out.push(f.vaisseaux);
    }
  }
  return out;
}

/**
 * Face à une attaque dont il connaît la flotte (Divination 3), le bot défend sa planète s'il
 * peut y être nettement plus fort que l'attaquant (×1,5), défenses, garnison et unités à l'abri
 * comprises. Au besoin, il y envoie la flotte de combat de sa base, ou rappelle les attaques
 * parties de cette planète, si elles arrivent avant l'ennemi. Sinon, il met à l'abri comme
 * avant. Il ne se défend pas contre des missiles, qui frappent les unités en position.
 * Renvoie les planètes qu'il défend (leurs unités restent en position) et, parmi elles,
 * celles qui ne tiendraient pas sans les unités en position : elles ne raident pas.
 */
function defendre(ctx: Ctx): { defendues: Set<number>; retenues: Set<number> } {
  const { m, j, bot } = ctx;
  const defendues = new Set<number>();
  const retenues = new Set<number>();
  if (bot.competence < COMPETENCE_VIGILANTE || j.recherches.divination < MAGIE.niveauFlottesHostiles) return { defendues, retenues };
  const base = ctx.origineRaids;
  for (const [id, flottes] of ctx.menaces) {
    if (flottes.some((f) => f.mission === 'frappe')) continue;
    const p = m.planetes[id];
    const adverse = flottes.reduce((s, f) => s + puissance(m.joueurs[f.proprietaire], f.vaisseaux), 0);
    if (adverse <= 0) continue;
    const requis = SURCLASSEMENT * adverse;
    const avant = Math.min(...flottes.map((f) => f.arrivee)) - MARGE_ARRIVEE;
    const arrivent = arriventAvant(ctx, p, avant);
    const defendue = (renfort: Vaisseaux[]): void => {
      defendues.add(id);
      // Sans ce qui est en position (et qu'un raid pourrait emmener), tiendrait-elle ?
      if (puissance(j, somme(p.abri, ...arrivent, ...renfort), p.defenses) < requis) retenues.add(id);
    };
    const surPlace = somme(p.vaisseaux, p.abri, ...arrivent);
    if (puissance(j, surPlace, p.defenses) >= requis) {
      defendue([]);
      continue;
    }
    // Renfort : la flotte de combat de la base, si elle arrive à temps (et si la base elle-même n'est pas menacée).
    const flotteBase = base !== p && !ctx.menaces.has(base.id) ? flotteDeCombat(base.vaisseaux) : {};
    const renfort =
      nbUnites(flotteBase) > 0 && m.t + dureeVol(distance(base.coord, p.coord), vitesseFlotte(flotteBase, j), 1, m.config.vitesseFlotte) <= avant ?
        flotteBase
      : null;
    // Rappel : les attaques parties de cette planète, si elles rentrent à temps.
    const rappels = ctx.miennes.filter((f) => f.origine === p.id && f.mission === 'attaque' && !f.enRetour && m.t + (m.t - f.depart) <= avant);
    const options: { renfort: Vaisseaux | null; rappels: Flotte[] }[] = [];
    if (renfort) options.push({ renfort, rappels: [] });
    if (rappels.length > 0) options.push({ renfort: null, rappels });
    if (renfort && rappels.length > 0) options.push({ renfort, rappels });
    for (const o of options) {
      if (puissance(j, somme(surPlace, o.renfort ?? {}, ...o.rappels.map((f) => f.vaisseaux)), p.defenses) < requis) continue;
      if (o.renfort) {
        if (!envoyerFlotte(m, j.id, base.id, p.coord, 'stationnement', o.renfort).ok) continue;
        m.stats.renforts++;
      }
      for (const f of o.rappels) if (rappelerFlotte(m, j.id, f.id).ok) m.stats.rappels++;
      defendue([...(o.renfort ? [o.renfort] : []), ...o.rappels.map((f) => f.vaisseaux)]);
      break;
    }
  }
  return { defendues, retenues };
}

// ── Regroupement des ressources ────────────────────────────────────────────

/** Cargaison minimale d'un transport : en dessous, le trajet ne vaut pas le créneau de flotte. */
const ENVOI_MIN = 20_000;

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
function regrouper(ctx: Ctx, projets: readonly (Projet | null)[]): void {
  const { m, j, bot, profil, planetes } = ctx;
  if (profil.agressivite >= 0.3 || bot.competence <= COMPETENCE_PATIENTE || planetes.length < 2) return;
  const creneauLibre = (): boolean => j.flottesEnVol < maxFlottes(j);
  if (!creneauLibre()) return;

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
    if (total(manque) >= ENVOI_MIN && (!choix || projet.score > choix.score)) choix = { i, manque, score: projet.score };
  }
  if (!choix || valeur(choix.manque) <= 0) return;
  const receveur = planetes[choix.i];
  const projet = projets[choix.i]!;
  const manque = choix.manque;

  let envoye = false;
  for (let i = 0; i < planetes.length; i++) {
    const d = planetes[i];
    if (d === receveur) continue;
    if (!creneauLibre()) break;
    // Une donneuse qui épargne pour sa centrale la garde : l'énergie d'abord.
    const sienne = projets[i];
    const reserve = sienne && CENTRALES.has(sienne.batiment) ? sienne.cout : res();
    const dispo: Vaisseaux = {};
    for (const id of TRANSPORTEURS) {
      const n = (d.vaisseaux[id] ?? 0) + (d.abri[id] ?? 0);
      if (n > 0) dispo[id] = n;
    }
    const capacite = capaciteCargo(dispo, j.recherches.soutes);
    if (capacite < ENVOI_MIN) continue;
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
    if (total(charge) < ENVOI_MIN) continue;
    const envoi = transporteursPour(dispo, total(charge), j.recherches.soutes);
    if (!envoyerFlotte(m, j.id, d.id, receveur.coord, 'transport', envoi, charge).ok) continue;
    envoye = true;
    for (const r of RESSOURCES) manque[r] = Math.max(0, manque[r] - charge[r]);
    if (valeur(manque) <= 0) break;
  }
  if (envoye && receveur.fileBatiments.length === 0) construireBatiment(m, j.id, receveur.id, projet.batiment);
}

/** Ressources que le joueur a en route vers chacune de ses planètes (transports à l'aller). */
function ressourcesEnRoute(m: Monde, j: Joueur): Map<number, Res> {
  const out = new Map<number, Res>();
  for (const f of m.flottes.values()) {
    if (f.proprietaire !== j.id || f.mission !== 'transport' || f.enRetour) continue;
    const q = planeteEn(m, f.cible);
    if (!q || q.proprietaire !== j.id) continue;
    const r = out.get(q.id) ?? res();
    crediter(r, f.cargaison);
    out.set(q.id, r);
  }
  return out;
}

/** Les plus gros transporteurs d'abord, juste assez pour la cargaison. */
function transporteursPour(dispo: Vaisseaux, cargaison: number, soutes: number): Vaisseaux {
  const envoi: Vaisseaux = {};
  let reste = cargaison;
  for (const id of TRANSPORTEURS) {
    const n = dispo[id] ?? 0;
    if (n === 0 || reste <= 0) continue;
    const parUnite = capaciteCargo({ [id]: 1 }, soutes);
    const k = Math.min(n, Math.ceil(reste / parUnite));
    envoi[id] = k;
    reste -= k * parUnite;
  }
  return envoi;
}

// ── Expansion et prudence ───────────────────────────────────────────────────

/**
 * Une place de planète libre (Astrophysique) que rien n'occupe encore : ni colonisateur prêt ou en
 * construction, ni colonisation en vol.
 */
function placeDeColonie(ctx: Ctx): boolean {
  const { j, planetes } = ctx;
  let occupees = j.planetes.length;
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
function preparerColonisateur(ctx: Ctx): Ctx['colonisateur'] {
  const { m, j, planetes } = ctx;
  if (!placeDeColonie(ctx)) return null;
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
function horsColonisateur(ctx: Ctx, p: Planete): Res {
  const d = disponible(ctx.m, p);
  if (ctx.colonisateur?.planete !== p) return d;
  for (const r of RESSOURCES) d[r] = Math.max(0, d[r] - ctx.colonisateur.cout[r]);
  return d;
}

/** Emplacements libres examinés avant de coloniser. */
const CANDIDATS_COLONIE = 12;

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
    mana: ctx.rares.has('mana') ? 1 : 0.5,
    uranium: ctx.rares.has('uranium') ? 1 : 0.5,
  };
  let v = 0;
  for (const id of IDS_PRODUCTEURS) {
    const r = PRODUCTEURS[id].ressource;
    if ((RESSOURCES_LOCALES as readonly string[]).includes(r)) v += PRODUCTEURS[id].base * prixDe(ctx.m, r) * interet[r as keyof typeof interet] * facteurEmplacement(r, e);
  }
  return v;
}

function coloniser(ctx: Ctx): void {
  const { m, j, bot, planetes } = ctx;
  if (m.t < bot.colonisationJusqua || j.planetes.length >= maxPlanetes(j)) return;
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
  for (let essai = 0; essai < CANDIDATS_COLONIE; essai++) {
    const coord = emplacementLibre(m, bot.rng, { g, sMin: s - 15, sMax: s + 15 }, 10);
    if (!coord) continue;
    const score = valeurEmplacement(ctx, { temperature: temperatureEn(m.config.graine, coord), gisements: gisementsEn(m.config.graine, coord) }) * bot.rng.entre(1, 1.1);
    if (!choix || score > choix.score) choix = { coord, score };
  }
  if (!choix) return;
  const r = envoyerFlotte(m, j.id, avec.id, choix.coord, 'colonisation', { colonisateur: 1 });
  if (r.ok && r.id !== undefined) bot.colonisationJusqua = m.flottes.get(r.id)?.arrivee ?? m.t;
}

// ── Bourse ──────────────────────────────────────────────────────────────────

/**
 * Le bot achète les ressources rares qui lui manquent, et vend ce qui déborde
 * de ses stocks (ou les ressources rares dont il n'a pas l'usage), autour du
 * prix de référence. Peu d'ordres à la fois, comme un joueur.
 */
function commercer(ctx: Ctx): void {
  const { m, j, bot } = ctx;
  const comptoirs = ctx.planetes.filter((p) => p.batiments.comptoir > 0);
  if (comptoirs.length === 0) return;
  purgerBourse(m);
  const mesOrdres = m.bourse.ordres.filter((o) => o.joueur === j.id);
  // Achats et ventes ont chacun leurs places : des achats en attente n'empêchent pas de vendre.
  // (Le mana et l'uranium qui manquent s'achètent à chaque réveil, sur la planète qui en a besoin : voir `approvisionner`.)
  const ventes = mesOrdres.filter((o) => o.sens === 'vente').length;
  const ref = m.bourse.reference;
  const arrondi = (x: number): number => Math.round(x * 100) / 100;

  // Une vente par réflexion : le surplus qui vaut le plus cher, parmi les ressources qui trouvent
  // preneur (un ordre d'achat ouvert, ou un échange depuis deux jours). Mettre en vente ce que personne
  // n'achète (nourriture, hydrogène en surabondance) occupait les places de vente sans rien rapporter,
  // et le cristal, très demandé, n'en trouvait plus. L'ordre reste au carnet si aucun acheteur ne
  // le prend aussitôt : les acheteurs viennent alors le prendre à son prix, centré sur la référence.
  if (ventes >= VENTES_MAX) return;
  const demandees = new Set<IdEchangeable>();
  for (const o of m.bourse.ordres) if (o.sens === 'achat' && o.joueur !== j.id) demandees.add(o.ressource);
  let choix: { r: IdEchangeable; p: Planete; quantite: number; prix: number; valeur: number } | null = null;
  for (const r of ECHANGEABLES) {
    const echangee = (m.bourse.historique[r][0]?.t ?? -Infinity) > m.t - 2 * JOUR;
    if ((!demandees.has(r) && !echangee) || mesOrdres.some((o) => o.ressource === r && o.sens === 'vente')) continue;
    const p = meilleurePlanete(comptoirs, (q) => q.stock[r]);
    const rare = r === 'mana' || r === 'uranium';
    const rareInutile = rare && !ctx.rares.has(r);
    // Surplus : ce qui dépasse une réserve de confort (un jour de production, au moins 30 000).
    // Quand le prix monte, la réserve fond : le bot vend plus volontiers ce qui se paie cher.
    // Mana et uranium : il garde en plus de quoi couvrir ses besoins (recherches, unités).
    const cherte = Math.max(1, ref[r] / VALEUR[r]);
    let reserve = Math.max(30_000 / cherte, (24 * 3600 * p.prodParSec[r]) / cherte ** 2);
    if (rare) reserve = Math.max(reserve, stockUtileRare(ctx) + 3 * besoinTotal(ctx, r as Rare));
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
  if (choix) placerOrdre(m, j.id, choix.p.id, 'vente', choix.r, choix.quantite, arrondi(choix.prix));
}

/** Ordres de bourse ouverts au plus par un bot, à l'achat et à la vente : peu à la fois, comme un joueur. */
const ACHATS_MAX = 4;
const VENTES_MAX = 2;

/** Stock de mana ou d'uranium au-delà duquel une réserve ne sert plus au bot (voir `utilite`). */
function stockUtileRare(ctx: Ctx): number {
  return 20_000 * (1 + ctx.progression / 5);
}

/** Ressources de base que les bots achètent avec leurs crédits. */
const BASE = ['metal', 'cristal', 'hydrogene'] as const;
// Pas de prix maximal : plafonnés (2 × la valeur de base, 5 × pour le mana et l'uranium), les achats
// des bots figeaient le carnet de la ressource la plus demandée. Ses ventes, tirées autour de la
// référence, restaient juste au-dessus du plafond, et les crédits des mineurs ne trouvaient plus
// preneur. Sans plafond, sur 240 jours à ×8, aucun prix ne dépasse 2,1 × sa valeur de base.

/**
 * Les crédits servent à débloquer la suite. Sur chaque planète qui vise un
 * bâtiment trop cher pour l'instant, le bot achète en bourse ce qui lui manque
 * (souvent du cristal). Sinon, s'il a des crédits en trop (au-delà d'un jour
 * de production), il en convertit une partie dans la ressource de base dont il
 * a le moins d'avance. Une réserve reste pour la recherche, les unités et les
 * hackers.
 */
function acheterManques(ctx: Ctx, reserves: (Res | null)[]): void {
  const { m, j, bot } = ctx;
  let ouverts = m.bourse.ordres.filter((o) => o.joueur === j.id && o.sens === 'achat').length;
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
    if (p.batiments.comptoir === 0 || ouverts >= ACHATS_MAX || libre <= 0) return;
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
      if (ouverts >= ACHATS_MAX || budget <= 0) return;
      if (m.bourse.ordres.some((o) => o.joueur === j.id && o.planete === p.id && o.ressource === r && o.sens === 'achat')) continue;
      const prix = Math.round(ref[r] * bot.rng.entre(0.95, 1.15) * 100) / 100;
      // Cher : il n'en prend qu'une part et attend sa propre production pour le reste (voir `retenue`).
      const quantite = Math.min(Math.ceil(manque * retenue(m, r)), Math.floor(budget / prix));
      if (quantite < 100) continue;
      if (placerOrdre(m, j.id, p.id, 'achat', r, quantite, prix).ok) {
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
function retenue(m: Monde, r: IdEchangeable): number {
  return Math.min(1, VALEUR[r] / m.bourse.reference[r]) ** 2;
}

/** Ressources que les bots achètent quand elles sont bradées (la nourriture ne s'échange pas). */
const SOLDES = ['metal', 'cristal', 'hydrogene', 'mana', 'uranium'] as const;
/** Décote minimale (sous la valeur de base) pour acheter, et décote à laquelle le budget est plein (le plancher). */
const DECOTE_MIN = 0.1;
const DECOTE_PLEINE = 0.7;
/** Part de l'excédent de crédits engagée dans une bonne affaire, au plancher. */
const PART_SOLDES = 0.5;

/**
 * Bonnes affaires : quand une ressource se vend sous sa valeur de base, un bot
 * qui a des crédits en trop en achète, d'autant plus qu'elle est bradée (rien à
 * 0,9 × la valeur de base, la moitié de son excédent au plancher). Seulement ce
 * qui lui sert : le métal et le cristal (les bâtiments les absorbent), et
 * l'hydrogène, le mana et l'uranium jusqu'à un stock confortable. Pas de
 * spéculation. Avec les vendeurs qui gardent leur stock quand le prix est bas
 * (voir `commercer`), c'est ce qui ramène les prix vers la valeur de base.
 */
function acheterSoldes(ctx: Ctx): void {
  const { m, j, bot } = ctx;
  if (m.bourse.ordres.filter((o) => o.joueur === j.id && o.sens === 'achat').length >= ACHATS_MAX) return;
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
    if (decote < DECOTE_MIN || (choix && decote <= choix.decote)) continue;
    if (m.bourse.ordres.some((o) => o.joueur === j.id && o.planete === p.id && o.ressource === r && o.sens === 'achat')) continue;
    const place = stockConfortable(ctx, r, p) - p.stock[r];
    if (place > 0) choix = { r, decote, place };
  }
  if (!choix) return;
  const budget = enTrop * PART_SOLDES * Math.min(1, choix.decote / DECOTE_PLEINE);
  // Fourchette centrée sur la référence, comme les autres ordres des bots.
  const prix = Math.round(ref[choix.r] * bot.rng.entre(0.95, 1.15) * 100) / 100;
  const quantite = Math.min(Math.floor(choix.place), Math.floor(budget / prix));
  if (quantite >= 100) placerOrdre(m, j.id, p.id, 'achat', choix.r, quantite, prix);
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
      return stockUtileRare(ctx) + 3 * besoinTotal(ctx, r);
    default:
      return Infinity;
  }
}

/** Prix d'une ressource en crédits, d'après la bourse. */
function prixDe(m: Monde, r: IdRessource): number {
  return r === 'credits' ? 1 : m.bourse.reference[r];
}

/**
 * Intérêt d'une ressource pour le profil. Nourriture, crédits et ressources
 * rares servent surtout aux troupes, aux unités spéciales et aux achats : leur
 * intérêt fond quand les stocks s'accumulent (ils ne sont pas plafonnés), sinon
 * les bots couvriraient leurs planètes de fermes, de comptoirs et de puits.
 */
function utilite(ctx: Ctx, r: IdRessource, p: Planete): number {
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
      return (ctx.rares.has(r) ? 1 : 0.7) * saturation(stockUtileRare(ctx));
    default:
      return 1;
  }
}

/**
 * Avant une longue absence (nuit…), un bot sérieux met à l'abri ses vaisseaux et
 * sa garnison (troupes et unités magiques), ainsi que ce qui rentrera ou sortira
 * de ses ateliers pendant son sommeil. Seules ses défenses restent.
 * Laissée en position, la garnison était anéantie dans 70 à 79 % des combats où
 * elle se trouvait (attaques de 300 à 500 fois sa valeur) : les mineurs et les
 * tortues perdaient 96 % de ce qu'ils y mettaient.
 */
function mettreALAbri(ctx: Ctx): void {
  const { m, j, bot, planetes } = ctx;
  if (bot.competence < 0.5) return;
  for (const p of planetes) {
    // À l'abri, rien ne défendrait sa relique : n'importe quel vaisseau la prendrait.
    if (reliquesSur(m, p).length > 0) continue;
    const vaisseaux = aAbriter(ctx, p);
    if (nbUnites(vaisseaux) > 0) abriter(m, j.id, p.id, vaisseaux, true);
    definirAbriParDefaut(m, j.id, p.id, true);
  }
}

/**
 * Ce qu'une planète met à l'abri : tout ce qui est en position, sauf la défense
 * magique des profils qui en ont une. Ses lanceurs de sorts agissent avant le
 * premier round (le techno-prêtre, en tombant) : à l'abri, ils ne serviraient à
 * rien ; en position, chacun emporte une unité adverse ou plus, même face à une
 * attaque écrasante. Les nouveaux, formés pendant l'absence, vont à l'abri
 * jusqu'au réveil (comme tout ce qui arrive).
 */
function aAbriter(ctx: Ctx, p: Planete): Vaisseaux {
  const vaisseaux: Vaisseaux = { ...p.vaisseaux };
  if (ctx.profil.partMagie > 0) for (const id of Object.keys(vaisseaux) as IdVaisseau[]) if (lanceurDeSorts(id)) delete vaisseaux[id];
  return vaisseaux;
}

/** Tout en position, renforts compris : la planète attend l'attaque de pied ferme. */
function combattreEnPosition(ctx: Ctx, p: Planete): void {
  if (nbUnites(p.abri) > 0) abriter(ctx.m, ctx.j.id, p.id, { ...p.abri }, false);
  if (p.abriParDefaut) definirAbriParDefaut(ctx.m, ctx.j.id, p.id, false);
}

/**
 * Comme un joueur connecté qui voit une attaque arriver : le bot met à l'abri
 * les vaisseaux et la garnison de la planète visée, ainsi que ce qui rentrerait
 * avant. Ses défenses restent, et ses ressources restent pillables. Une planète
 * qu'il défend (voir `defendre`) garde tout en position.
 */
function abriterFaceAuxAttaques(ctx: Ctx, defendues: ReadonlySet<number>): void {
  const { m, j, bot } = ctx;
  if (bot.competence < COMPETENCE_VIGILANTE) return;
  for (const id of ctx.menaces.keys()) {
    const p = m.planetes[id];
    if (defendues.has(id)) {
      combattreEnPosition(ctx, p);
      continue;
    }
    const vaisseaux = aAbriter(ctx, p);
    if (nbUnites(vaisseaux) > 0) abriter(m, j.id, p.id, vaisseaux, true);
    definirAbriParDefaut(m, j.id, p.id, true);
  }
}

/**
 * Durée pendant laquelle un espionnage subi fait craindre une attaque : celle
 * où le rapport de l'espion reste exploitable pour un raid (voir `piller`).
 */
const ALERTE_ESPIONNAGE = 3 * HEURE;

/**
 * Ses planètes espionnées récemment par un joueur qui peut l'attaquer, sans
 * attaque en vue : une attaque peut suivre. Oublie les espionnages plus anciens.
 */
function planetesEspionnees(m: Monde, j: Joueur, bot: EtatBot, menaces: ReadonlyMap<number, Flotte[]>): Set<number> {
  bot.espionnagesSubis = bot.espionnagesSubis.filter((e) => m.t - e.t < ALERTE_ESPIONNAGE);
  const out = new Set<number>();
  for (const e of bot.espionnagesSubis) {
    const p = m.planetes[e.planete];
    const espion = m.joueurs[e.espion];
    if (!p || p.detruite || p.proprietaire !== j.id || menaces.has(p.id) || !espion || espion.supprime || protegeDe(m, espion, j)) continue;
    out.add(p.id);
  }
  return out;
}

/**
 * Comme un joueur qui voit passer une sonde : en partant, le bot met à l'abri la
 * flotte et la garnison des planètes espionnées, et ce qui y rentre. Les
 * défenses restent, et les ressources restent pillables. Au réveil suivant,
 * tout ressort (raids compris), puis rentre à l'abri tant que dure l'alerte.
 */
function abriterApresEspionnage(ctx: Ctx, espionnees: ReadonlySet<number>): void {
  const { m, j, bot } = ctx;
  if (bot.competence < COMPETENCE_VIGILANTE) return;
  for (const id of espionnees) {
    const p = m.planetes[id];
    if (reliquesSur(m, p).length > 0) continue; // sa relique a besoin de sa flotte
    const vaisseaux = aAbriter(ctx, p);
    if (nbUnites(vaisseaux) > 0) {
      abriter(m, j.id, p.id, vaisseaux, true);
      m.stats.alertesEspionnage++;
    }
    definirAbriParDefaut(m, j.id, p.id, true);
  }
}

/**
 * Avant une longue absence, chaque planète met en file le bâtiment qu'elle vise
 * (ou, s'il y a une construction en cours, celui qui la suivra) : il démarre seul
 * dès que la production le paie, au lieu de laisser ces ressources aux pillards.
 * Au réveil, ce qui n'a pas démarré quitte la file (voir `reprendreFile`).
 */
function preparerAbsence(ctx: Ctx, projets: readonly (Projet | null)[]): void {
  const { m, j, bot } = ctx;
  if (bot.competence <= COMPETENCE_PATIENTE) return;
  ctx.planetes.forEach((p, i) => {
    if (p.fileBatiments.length > 0) return;
    const id = p.construction ? projetApres(ctx, p) : (projets[i]?.batiment ?? null);
    if (!id || !construireBatiment(m, j.id, p.id, id).ok || p.fileBatiments[0] !== id) return;
    bot.fileAbsence.push({ planete: p.id, batiment: id });
    m.stats.fileAvantAbsence++;
  });
}

/** Au réveil : les bâtiments mis en file avant l'absence qui n'ont pas démarré la quittent (ils n'ont rien coûté). */
function reprendreFile(m: Monde, j: Joueur, bot: EtatBot): void {
  for (const { planete, batiment } of bot.fileAbsence) {
    const p = m.planetes[planete];
    if (!p || p.detruite || p.proprietaire !== j.id) continue;
    if (p.fileBatiments[0] === batiment) annulerBatiment(m, j.id, p.id, batiment, 0);
    else m.stats.fileDemarree++;
  }
  bot.fileAbsence = [];
}

/**
 * Frappe de missiles sur la cible fraîchement espionnée la mieux défendue à
 * portée, si ses défenses valent plus que les missiles tirés et si son
 * bouclier anti-nucléaire (estimé d'après le rapport, recharge comprise)
 * laisse passer au moins la moitié des dégâts : de quoi ouvrir la voie à un
 * raid. Des sondes partent aussitôt, pour arriver juste après l'impact : si le
 * rapport montre la voie ouverte, le raid suit (voir `piller`). Renvoie
 * l'arrivée de ces sondes, ou null.
 */
function frapperDefenses(ctx: Ctx): number | null {
  const { m, j } = ctx;
  if (j.recherches.ogives < 1) return null;
  let sondes: number | null = null;
  const portee = porteeMissiles(j);
  // Bouclier de la cible à l'instant présent, estimé d'après le rapport (recharge comprise).
  const bouclierEstime = (r: Rapport): number => {
    const b = r.bouclierNucleaire ?? { valeur: 0, max: 0 };
    return Math.min(b.max, b.valeur + (b.max * FRAPPES.rechargeParHeure * m.config.vitesseEco * (m.t - r.t)) / 3600);
  };
  // Effet d'une salve (dégâts ou emplacements détruits), avant ou après le bouclier.
  const effet = (ms: Missiles): number => entrees(ms).reduce((s, [id, n]) => s + n * (MISSILES[id].degats + (MISSILES[id].destruction ?? 0)), 0);
  const assezPasse = (ms: Missiles, r: Rapport): boolean => effet(absorberMissiles(ms, bouclierEstime(r)).passants) >= 0.5 * effet(ms);

  for (const p of ctx.planetes) {
    const frappe: Missiles = {};
    const contre: Missiles = {};
    for (const [id, n] of entrees(p.missiles)) (MISSILES[id].destruction ? contre : frappe)[id] = n;

    // Contre-batterie : vider le silo adverse le mieux garni avant qu'il ne serve.
    const silo = nbUnites(contre) > 0 ? siloAPortee(ctx, p) : null;
    if (silo && assezPasse(contre, silo)) lancerMissiles(m, j.id, p.id, m.planetes[silo.planete].coord, contre);

    if (nbUnites(frappe) === 0) continue;
    let choix: Rapport | null = null;
    let meilleur = valeur(sommeCouts(frappe, MISSILES));
    for (const r of j.rapports.values()) {
      if (r.exploite || !r.defenses || m.t - r.t > 3 * HEURE) continue;
      const cible = m.planetes[r.planete];
      if (cible.proprietaire !== r.proprietaire || cible.coord.g !== p.coord.g || Math.abs(cible.coord.s - p.coord.s) > portee) continue;
      if (!assezPasse(frappe, r)) continue;
      const defenses = valeur(sommeCouts(r.defenses, DEFENSES));
      if (defenses > meilleur) {
        meilleur = defenses;
        choix = r;
      }
    }
    if (!choix) continue;
    const cible = m.planetes[choix.planete];
    const r = lancerMissiles(m, j.id, p.id, cible.coord, frappe);
    if (!r.ok || r.id === undefined) continue;
    choix.exploite = true;
    const impact = m.flottes.get(r.id)?.arrivee ?? m.t;
    const arrivee = sonder(ctx, cible, impact + MARGE_ARRIVEE);
    if (arrivee === null) continue;
    m.stats.sondagesApresFrappe++;
    sondes = Math.max(sondes ?? 0, arrivee);
  }
  return sondes;
}

// ── Utilitaires ─────────────────────────────────────────────────────────────

function meilleurePlanete(planetes: readonly Planete[], score: (p: Planete) => number): Planete {
  let meilleure = planetes[0];
  let max = -Infinity;
  for (const p of planetes) {
    const s = score(p);
    if (s > max) {
      max = s;
      meilleure = p;
    }
  }
  return meilleure;
}

/** Au-delà de 12 h, un rapport ne sert plus à rien (voir `espionner` et `piller`). */
function oublierVieuxRapports(j: Joueur, t: number): void {
  for (const [id, r] of j.rapports) if (t - r.t > 12 * HEURE) j.rapports.delete(id);
}
