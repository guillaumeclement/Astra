/**
 * Contexte d'une réflexion de bot : ce qu'il sait à son réveil (planètes, flottes en vue, base des raids,
 * ordres en bourse), et les petits outils que tous les domaines de l'IA partagent.
 */
import {
  RESSOURCES,
  VAISSEAUX,
  res,
  type IdAgent,
  type IdBatiment,
  type IdEchangeable,
  type IdRecherche,
  type IdRessource,
  type IdUnite,
  type IdVaisseau,
  type Res,
} from '../contenu.ts';
import { ordresDe, placerOrdre } from '../bourse.ts';
import { pointsApprox, protegeDe } from '../classement.ts';
import { capaciteCargo, crediter, entrees, facteurCryptographie, sommeCouts, valeur } from '../economie.ts';
import { planeteEn } from '../monde.ts';
import { compositionAdaptee } from './adaptation.ts';
import { versionMemoire } from './memoire.ts';
import { Rng } from '../aleatoire.ts';
import { VARIETE, compositionDuBot, traitsDuBot, type Composition, type Profil, type Traits } from './profils.ts';
import { IA, actif } from './reglages.ts';
import type { EtatBot, Flotte, Joueur, Monde, Ordre, Planete, Rapport, Rival, Vaisseaux } from '../types.ts';

export const TRANSPORTEURS = ['cargo', 'navette'] as const;

export type Rare = 'mana' | 'uranium';

export interface Ctx {
  m: Monde;
  j: Joueur;
  bot: EtatBot;
  profil: Profil;
  /** Sa composition personnelle (flotte, défenses, garnison), tirée de celle du profil, puis adaptée à ses adversaires. */
  composition: Composition;
  /** Ses traits : sa compétence en économie, en raids et en vigilance (voir `traitsDuBot`). */
  traits: Traits;
  /** Part du surplus qui va à sa flotte : celle du profil, davantage tant qu'il vise un objectif (voir `objectifEnCours`). */
  partMilitaire: number;
  /** Combats simulés pendant ce réveil (voir `IA.simulationsParReveil`). */
  simulations: number;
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
  /** Points des autres joueurs déjà lus pendant ce réveil (voir `pointsDe`). */
  points: Map<number, number>;
  /** Ses rivaux à sa portée (voir `rivauxAPortee`) : null tant qu'ils n'ont pas été cherchés. */
  rivaux: Rival[] | null;
  /** Ses ordres ouverts en bourse (voir `mesOrdres`) : null tant qu'ils n'ont pas été lus, ou après un ordre passé. */
  ordres: Ordre[] | null;
}

/** Compositions déjà tirées (elles ne changent pas : voir `compositionDuBot`), et leur adaptation tant que la mémoire du bot n'a pas changé. */
const compositions = new WeakMap<Joueur, { profil: Profil; graine: number; nouvelles: string; composition: Composition; adaptee?: { version: number; composition: Composition } }>();

/** Composition du bot : la sienne, adaptée à ce qu'il a vu et subi si ce comportement est en service (voir adaptation.ts). */
export function compositionDe(m: Monde, j: Joueur, profil: Profil): Composition {
  let connue = compositions.get(j);
  const siphonneurs = actif(m, j, 'siphonneurs') ? (profil.siphonneurs ?? 0) : 0;
  const illusionnistes = actif(m, j, 'illusionnistes') ? (profil.illusionnistes ?? 0) : 0;
  const nucleaires = actif(m, j, 'cuirasseNucleaire') ? (profil.cuirassesNucleaires ?? 0) : 0;
  const nouvelles = `${siphonneurs}/${illusionnistes}/${nucleaires}`;
  if (!connue || connue.profil !== profil || connue.graine !== m.config.graine || connue.nouvelles !== nouvelles) {
    const composition = avecUnitesNouvelles(compositionDuBot(profil, m.config.graine, j.id), profil, siphonneurs, illusionnistes, nucleaires, m.config.graine, j.id);
    connue = { profil, graine: m.config.graine, nouvelles, composition };
    compositions.set(j, connue);
  }
  if (!j.bot || !actif(m, j, 'composition')) return connue.composition;
  const version = versionMemoire(j.bot);
  if (connue.adaptee?.version !== version) connue.adaptee = { version, composition: compositionAdaptee(connue.composition, j.bot) };
  return connue.adaptee.composition;
}

/**
 * Ajoute à la composition du bot ses siphonneurs (garnison) et ses illusionnistes (défense magique du profil,
 * sinon garnison), au poids du profil multiplié par un facteur propre au bot, comme les autres unités
 * (`VARIETE.ecart`). Un tirage à part : sans eux, la composition est exactement celle d'avant. Le cuirassé
 * nucléaire entre de même dans sa flotte (tiré après eux : leurs facteurs ne changent pas).
 */
function avecUnitesNouvelles(c: Composition, profil: Profil, siphonneurs: number, illusionnistes: number, nucleaires: number, graine: number, joueur: number): Composition {
  if (siphonneurs === 0 && illusionnistes === 0 && nucleaires === 0) return c;
  const rng = new Rng(Math.imul(graine | 0, 0x6d2b79f5) ^ Math.imul(joueur + 1, 0x27d4eb2f) ^ 0x3c6e);
  const ln = Math.log(VARIETE.ecart);
  const facteur = (): number => Math.exp(rng.entre(-ln, ln));
  const fp = facteur();
  const fi = facteur();
  const fn = facteur();
  const garnison = { ...c.garnison };
  const magie = { ...c.magie };
  if (siphonneurs > 0) garnison.siphonneur = siphonneurs * fp;
  if (illusionnistes > 0) (Object.keys(profil.magie).length > 0 ? magie : garnison).illusionniste = illusionnistes * fi;
  const flotte = nucleaires > 0 ? { ...c.flotte, cuirasseNucleaire: nucleaires * fn } : c.flotte;
  return { ...c, flotte, garnison, magie };
}

/** Traits déjà tirés (ils ne changent pas : voir `traitsDuBot`). */
const traits = new WeakMap<Joueur, { competence: number; ecart: number; graine: number; traits: Traits }>();

/** Traits du bot : tous égaux à sa compétence si ce comportement n'est pas en service. */
export function traitsDe(m: Monde, j: Joueur, bot: EtatBot): Traits {
  const ecart = actif(m, j, 'traits') ? IA.ecartTraits : 0;
  const connus = traits.get(j);
  if (connus && connus.competence === bot.competence && connus.ecart === ecart && connus.graine === m.config.graine) return connus.traits;
  const t = traitsDuBot(bot.competence, ecart, m.config.graine, j.id);
  traits.set(j, { competence: bot.competence, ecart, graine: m.config.graine, traits: t });
  return t;
}

/**
 * Points d'un joueur. Ceux des autres ne sont calculés qu'une fois par réveil : ils ne bougent pas
 * pendant qu'il réfléchit (un classement, pour un joueur, est une photo). Les siens sont relus à
 * chaque fois : ses flottes en vol n'y comptent pas, et il en envoie.
 */
export function pointsDe(ctx: Ctx, joueur: Joueur): number {
  if (joueur === ctx.j) return pointsApprox(ctx.m, joueur);
  let x = ctx.points.get(joueur.id);
  if (x === undefined) {
    x = pointsApprox(ctx.m, joueur);
    ctx.points.set(joueur.id, x);
  }
  return x;
}

/** Ce joueur est-il protégé contre lui (protection des débutants : voir `protegeDe`) ? */
export function protege(ctx: Ctx, cible: Joueur): boolean {
  return protegeDe(ctx.m, ctx.j, cible, (_m, x) => pointsDe(ctx, x));
}

/** Bâtiment qu'une planète attend de pouvoir payer. */
export interface Projet {
  batiment: IdBatiment;
  cout: Res;
  /** Son score au classement des bâtiments (rentabilité, urgence de l'énergie) : Infinity s'il est déjà en file. */
  score: number;
}

/** Flotte vue au réveil : attaques en approche, retours des attaquants, et ses propres flottes en vol. */
export function flottesEnVue(m: Monde, j: Joueur): Pick<Ctx, 'menaces' | 'retoursHostiles' | 'miennes'> {
  const menaces = new Map<number, Flotte[]>();
  const retoursHostiles = new Map<number, number>();
  const miennes: Flotte[] = [];
  for (const f of m.flottes.values()) {
    if (f.proprietaire === j.id) {
      miennes.push(f);
      continue;
    }
    if (f.mission !== 'attaque' && f.mission !== 'invasion' && f.mission !== 'frappe') continue;
    const cible = planeteEn(m, f.cible);
    if (!cible || cible.proprietaire !== j.id) continue;
    if (f.mission !== 'frappe') {
      // Une flotte met autant de temps à rentrer qu'à venir.
      const retour = f.enRetour ? f.retour : f.arrivee + (f.trajet ?? f.arrivee - f.depart);
      retoursHostiles.set(f.origine, Math.min(retoursHostiles.get(f.origine) ?? Infinity, retour));
    }
    if (f.enRetour) continue;
    const liste = menaces.get(cible.id);
    if (liste) liste.push(f);
    else menaces.set(cible.id, [f]);
  }
  return { menaces, retoursHostiles, miennes };
}

/** Valeur des vaisseaux de combat d'un ensemble d'unités (voir `flotteDeCombat`) ; `auSol` : et de ses combattants au sol. */
function valeurCombat(v: Vaisseaux, auSol: boolean): number {
  return valeur(sommeCouts(auSol ? forceDeRaid(v, true) : flotteDeCombat(v), VAISSEAUX));
}

/**
 * Base des raids : la planète qui a la plus grosse flotte de combat, en comptant celle qui est à
 * l'abri et celle qui est en vol et y reviendra (ou la rejoint, en stationnement). Sinon, pendant
 * un raid, la base passerait à une autre planète, et le rassemblement renverrait la flotte de l'une
 * à l'autre. Sans flotte de combat : la planète qui a le plus de vaisseaux. `auSol` (arcanistes) : ses
 * combattants au sol comptent comme sa flotte, puisque ce sont eux qui partent en raid.
 */
export function baseDesRaids(
  m: Monde,
  j: Joueur,
  planetes: Planete[],
  miennes: readonly Flotte[],
  auSol = false,
): { base: Planete; rattachee: Map<number, number> } {
  const rattachee = new Map<number, number>();
  const ajouter = (id: number, v: Vaisseaux): void => {
    const x = valeurCombat(v, auSol);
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

export const RARES = ['mana', 'uranium'] as const;

/** Note ce qui manque d'une ressource à une planète (le plus grand besoin du réveil). */
export function noterBesoin(ctx: Ctx, p: Planete, r: IdRessource, quantite: number): void {
  if (r === 'credits') return; // le trésor est commun à toutes les planètes : rien à faire venir
  const b = ctx.besoins.get(p) ?? {};
  b[r] = Math.max(b[r] ?? 0, Math.ceil(quantite));
  ctx.besoins.set(p, b);
}

export function enRouteVers(ctx: Ctx, p: Planete): Res | undefined {
  ctx.enRoute ??= ressourcesEnRoute(ctx.m, ctx.j);
  return ctx.enRoute.get(p.id);
}

/**
 * Ses ordres ouverts en bourse, dans l'ordre du carnet, tels qu'ils étaient à la lecture : relus une fois
 * par réveil, puis après chaque ordre qu'il passe (`ordonner`). Ils viennent de l'index du carnet (voir
 * bourse.ts) : relire le carnet de tout l'univers prenait 11 % du temps de calcul à 5 000 bots.
 */
export function mesOrdres(ctx: Ctx): readonly Ordre[] {
  ctx.ordres ??= [...ordresDe(ctx.m, ctx.j.id)];
  return ctx.ordres;
}

/** Passe un ordre en bourse (voir `placerOrdre`) : ses ordres ouverts seront relus. */
export function ordonner(ctx: Ctx, p: Planete, sens: Ordre['sens'], r: IdEchangeable, quantite: number, prix: number): boolean {
  ctx.ordres = null;
  return placerOrdre(ctx.m, ctx.j.id, p.id, sens, r, quantite, prix).ok;
}

/** Quantité de cette ressource que la planète attend de ses ordres d'achat ouverts. */
export function enCommande(ctx: Ctx, p: Planete, r: IdRessource): number {
  let q = 0;
  for (const o of mesOrdres(ctx)) if (o.planete === p.id && o.ressource === r && o.sens === 'achat') q += o.quantite;
  return q;
}

export function transporteursDe(p: Planete): Vaisseaux {
  const dispo: Vaisseaux = {};
  for (const id of TRANSPORTEURS) {
    const n = (p.vaisseaux[id] ?? 0) + (p.abri[id] ?? 0);
    if (n > 0) dispo[id] = n;
  }
  return dispo;
}

/**
 * Hackers qu'il lui faut pour surclasser ceux d'un rapport. La Cryptographie adverse est celle du rapport
 * s'il montre les recherches ; sinon il la suppose égale à la sienne.
 */
export function hackersPourSurclasser(j: Joueur, r: Rapport): number {
  const n = r.agents?.hacker ?? 0;
  const adverse = r.recherches?.cryptographie;
  if (adverse === undefined || adverse === j.recherches.cryptographie) return n + 1;
  return Math.floor((n * facteurCryptographie(adverse)) / facteurCryptographie(j.recherches.cryptographie)) + 1;
}

export function nbAchetable(cout: Res, budget: Res, part: number): number {
  let n = Infinity;
  for (const r of RESSOURCES) if (cout[r] > 0) n = Math.min(n, (budget[r] * part) / cout[r]);
  return n === Infinity ? 0 : Math.floor(n);
}

export function enProduction(p: Planete, unite: IdUnite | IdAgent): number {
  let n = 0;
  for (const file of [p.chantier, p.caserne, p.fileArcanes, p.fileEspionnage]) for (const lot of file) if (lot.unite === unite) n += lot.restant;
  return n;
}

/** Vaisseaux réellement armés et assez rapides pour un raid (cargos et sondes exclus). */
export function flotteDeCombat(v: Vaisseaux): Vaisseaux {
  const out: Vaisseaux = {};
  for (const [id, n] of entrees(v)) if (VAISSEAUX[id].attaque >= 20 && VAISSEAUX[id].vitesse >= IA.vitesseMinRaid) out[id] = n;
  return out;
}

/** Unités au sol qui combattent avec la flotte : troupes, mages offensifs et invocateurs (pas les maîtres, qui forment les mages). */
export function combattantAuSol(id: IdVaisseau): boolean {
  const d = VAISSEAUX[id];
  return d.terrestre === true && id !== 'maitreMagicien' && (!d.sort || d.sort === 'deflagration' || d.sort === 'invocation');
}

/** Siphonneurs et illusionnistes : ils ne combattent pas, mais suivent la flotte d'un arcaniste sur sa base des raids. */
export function suitLaFlotte(id: IdVaisseau): boolean {
  const sort = VAISSEAUX[id].sort;
  return sort === 'siphon' || sort === 'illusion';
}

/** Ce qui fait la force d'un raid : les vaisseaux de combat et, pour un arcaniste (`auSol`), ses combattants au sol. */
export function forceDeRaid(v: Vaisseaux, auSol: boolean): Vaisseaux {
  const out = flotteDeCombat(v);
  if (auSol) for (const [id, n] of entrees(v)) if (combattantAuSol(id)) out[id] = n;
  return out;
}

/** Unités de plusieurs ensembles, additionnées. */
export function somme(...ensembles: Vaisseaux[]): Vaisseaux {
  const out: Vaisseaux = {};
  for (const v of ensembles) for (const [id, n] of entrees(v)) out[id] = (out[id] ?? 0) + n;
  return out;
}

/** Ressources que le joueur a en route vers chacune de ses planètes (transports à l'aller). */
export function ressourcesEnRoute(m: Monde, j: Joueur): Map<number, Res> {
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
export function transporteursPour(dispo: Vaisseaux, cargaison: number, soutes: number): Vaisseaux {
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

export function meilleurePlanete(planetes: readonly Planete[], score: (p: Planete) => number): Planete {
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
