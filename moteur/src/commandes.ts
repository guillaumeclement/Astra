/**
 * Commandes : la seule façon de modifier le monde.
 *
 * Le joueur (via l'interface) et les bots (via leur IA) passent par ces mêmes
 * fonctions. Elles vérifient toutes les règles. Les bots ne peuvent donc pas
 * tricher, et ils servent en permanence de banc d'essai au moteur.
 */
import {
  AGENTS,
  BATIMENTS,
  DEFENSES,
  FRAPPES,
  IDS_BATIMENTS,
  MISSILES,
  RECHERCHES,
  RESSOURCES,
  URANIUM,
  VAISSEAUX,
  res,
  type Atelier,
  type IdAgent,
  type IdBatiment,
  type IdMissile,
  type IdRecherche,
  type IdUnite,
  type Prerequis,
  type Res,
} from './contenu.ts';
import {
  ajouterUnites,
  atelierDe,
  capaciteCargo,
  capaciteLibre,
  capacitePortail,
  coutNiveau,
  coutSaut,
  crediter,
  debitActuel,
  debitTresor,
  disponible,
  dureeBatiment,
  dureeMissile,
  dureeRecherche,
  laboratoireDe,
  dureeUnite,
  encombrement,
  entrees,
  formeParMaitres,
  gisementRequis,
  niveauMaxBatiment,
  mettreAJour,
  multiplier,
  nbUnites,
  payer,
  peutPayer,
  placesOccupees,
  placesSilo,
  prerequisOk,
  rechargePortail,
  total,
  tresor,
  uraniumMunitions,
  valeurSaut,
} from './economie.ts';
import { protegeDe } from './classement.ts';
import { quitterAssaut } from './coalition.ts';
import { dureeInfiltration, programmerPaie, quitterCible } from './espions.ts';
import { consommation, distance, dureeVol, vitesseFlotte } from './galaxie.ts';
import { sortie } from './flottes.ts';
import { allurePour, interceptable, pointDArrivee, rendezVous, voitFlotte } from './interception.ts';
import { refusInvasion, troupesDe } from './occupation.ts';
import { cleCoord, coordValide, maxFlottes, planeteEn, planifier } from './monde.ts';
import { reliquesSur } from './reliques.ts';
import { detruirePlanete } from './suppression.ts';
import { HEURE, rythmeFlotte } from './temps.ts';
import type { Coord, Flotte, Joueur, Missiles, Mission, Monde, Planete, Reseau, Vaisseaux } from './types.ts';

export type Resultat = { ok: true; id?: number } | { ok: false; raison: string };

const OK: Resultat = { ok: true };

export const MISSIONS: readonly Mission[] = ['transport', 'stationnement', 'espionnage', 'attaque', 'colonisation', 'recyclage', 'invasion'];

function echec(raison: string): Resultat {
  return { ok: false, raison };
}

function planeteDe(m: Monde, joueurId: number, planeteId: number, memeOccupee = false): Planete | null {
  const p = m.planetes[planeteId];
  // Une planète disparue (abandonnée, ou joueur retiré) garde son propriétaire : elle ne compte plus.
  // Sur une planète occupée, son propriétaire ne donne plus d'ordres (voir occupation.ts), sauf ceux qui passent `memeOccupee`.
  return p && !p.detruite && p.proprietaire === joueurId && (memeOccupee || !p.occupation) ? p : null;
}

/** Constructions par planète, celle en cours comprise. */
export const MAX_FILE_BATIMENTS = 10;

/** Niveaux des bâtiments une fois la construction en cours et la file terminées. */
export function niveauxPrevus(p: Pick<Planete, 'batiments' | 'construction' | 'fileBatiments'>): Record<IdBatiment, number> {
  const n = { ...p.batiments };
  if (p.construction) n[p.construction.batiment] = p.construction.niveau;
  for (const id of p.fileBatiments) n[id]++;
  return n;
}

/**
 * Lance la construction du niveau suivant, ou l'ajoute à la file de la planète
 * (10 au plus, celle en cours comprise). Rien n'est payé à la mise en file :
 * chaque bâtiment est payé au moment où il démarre, avec les ressources
 * produites entre-temps. Faute de ressources, même sans rien en cours, il
 * attend en tête de file et démarre seul dès qu'elles suffisent. Les
 * prérequis tiennent compte de la file.
 */
export function construireBatiment(m: Monde, joueurId: number, planeteId: number, id: IdBatiment): Resultat {
  const p = planeteDe(m, joueurId, planeteId);
  if (!p) return echec('planète invalide');
  if (!Object.hasOwn(BATIMENTS, id)) return echec('bâtiment inconnu');
  const def = BATIMENTS[id];
  if ((p.construction ? 1 : 0) + p.fileBatiments.length >= MAX_FILE_BATIMENTS) return echec(`file de construction pleine (${MAX_FILE_BATIMENTS})`);
  const prevus = niveauxPrevus(p);
  if (!prerequisOk(m.joueurs[joueurId], { batiments: prevus }, def.prerequis)) return echec('prérequis manquants');
  // Le gisement compte la file : un puits peut suivre le forage qui le rend possible.
  if (!gisementRequis(id, { gisements: p.gisements, batiments: prevus })) return echec("il n'y a pas de gisement adapté sur cette planète");
  if (prevus[id] >= niveauMaxBatiment(id, p)) return echec('niveau maximal atteint');
  p.fileBatiments.push(id);
  demarrerSuivante(m, p); // démarre tout de suite si rien n'est en cours et que les ressources suffisent
  return OK;
}

/** Démarre une construction payée (la durée dépend des usines au moment du démarrage). */
function demarrerConstruction(m: Monde, p: Planete, id: IdBatiment, cout: Res): void {
  const fin = m.t + dureeBatiment(m, cout, p.batiments.usineRobotique, p.batiments.fabriqueMoleculaire);
  p.construction = { batiment: id, niveau: p.batiments[id] + 1, fin };
  p.repriseFile = null; // une éventuelle tentative programmée devient caduque
  planifier(m, { t: fin, type: 'finBatiment', planete: p.id });
}

/**
 * Tente de démarrer le premier bâtiment de la file, si aucune construction
 * n'est en cours. S'il manque des ressources, il attend en tête de file : une
 * nouvelle tentative est programmée quand la production devrait suffire (une
 * heure au plus tard). Un élément dont les prérequis ne sont plus réunis
 * (construction annulée entre-temps) est retiré.
 */
export function demarrerSuivante(m: Monde, p: Planete): void {
  if (p.construction || p.fileBatiments.length === 0) return;
  const j = m.joueurs[p.proprietaire];
  mettreAJour(p, m.t);
  while (p.fileBatiments.length > 0) {
    const id = p.fileBatiments[0];
    const def = BATIMENTS[id];
    if (!prerequisOk(j, p, def.prerequis) || !gisementRequis(id, p) || p.batiments[id] >= niveauMaxBatiment(id, p)) {
      p.fileBatiments.shift();
      continue;
    }
    const cout = coutNiveau(def, p.batiments[id] + 1);
    if (!peutPayer(disponible(m, p), cout)) return programmerReprise(m, p, cout);
    p.fileBatiments.shift();
    payer(m, p, cout);
    demarrerConstruction(m, p, id, cout);
    return;
  }
}

/** Programme la prochaine tentative : quand le débit actuel aura comblé le manque. */
/** Comme `programmerReprise`, pour la tête de la file des recherches (payée par son laboratoire `p`). */
function programmerRepriseRecherche(m: Monde, j: Joueur, p: Planete, cout: Res): void {
  const t = m.t + delaiAvantPaiement(m, j, p, cout);
  if (j.repriseRecherche !== null && j.repriseRecherche > m.t && j.repriseRecherche <= t) return; // déjà prévue plus tôt
  j.repriseRecherche = t;
  planifier(m, { t, type: 'repriseRecherche', joueur: j.id });
}

/** Délai avant de réessayer de payer ce coût sur cette planète : quand la production devrait suffire, au plus une heure. */
function delaiAvantPaiement(m: Monde, j: Joueur, p: Planete, cout: Res): number {
  const debit = { ...debitActuel(p), credits: debitTresor(m, j) };
  const stock = disponible(m, p);
  let dt = 0;
  for (const r of RESSOURCES) {
    const manque = cout[r] - stock[r];
    if (manque > 0) dt = Math.max(dt, debit[r] > 0 ? manque / debit[r] : HEURE);
  }
  return Math.min(HEURE, Math.max(1, Math.ceil(dt) + 1));
}

function programmerReprise(m: Monde, p: Planete, cout: Res): void {
  // Les crédits viennent du trésor, que toutes les planètes du joueur alimentent (et entament : on réessaie au plus tard dans l'heure).
  const j = m.joueurs[p.proprietaire];
  const debit = { ...debitActuel(p), credits: debitTresor(m, j) };
  const stock = disponible(m, p);
  let dt = 0;
  for (const r of RESSOURCES) {
    const manque = cout[r] - stock[r];
    if (manque > 0) dt = Math.max(dt, debit[r] > 0 ? manque / debit[r] : HEURE);
  }
  const t = m.t + Math.min(HEURE, Math.max(1, Math.ceil(dt) + 1));
  if (p.repriseFile !== null && p.repriseFile > m.t && p.repriseFile <= t) return; // déjà prévue plus tôt
  p.repriseFile = t;
  planifier(m, { t, type: 'repriseFile', planete: p.id });
}

/**
 * Annule une construction et rembourse ce qui a été payé. `index` absent :
 * celle en cours (la suivante démarre). Sinon : l'élément `index` de la file,
 * qui n'a encore rien coûté. `id` protège d'un décalage de la file entre le
 * clic et l'exécution.
 */
export function annulerBatiment(m: Monde, joueurId: number, planeteId: number, id: IdBatiment, index?: number): Resultat {
  const p = planeteDe(m, joueurId, planeteId, true);
  if (!p) return echec('planète invalide');
  if (index === undefined) {
    const c = p.construction;
    if (!c || c.batiment !== id) return echec('cette construction est terminée');
    mettreAJour(p, m.t);
    crediter(p.stock, coutNiveau(BATIMENTS[c.batiment], c.niveau));
    p.construction = null; // l'événement de fin devient caduc
    demarrerSuivante(m, p);
    return OK;
  }
  if (!Number.isSafeInteger(index) || p.fileBatiments[index] !== id) return echec('la file a changé');
  p.fileBatiments.splice(index, 1);
  demarrerSuivante(m, p); // la tête de file a peut-être changé
  return OK;
}

/** Recherches par joueur, celle en cours comprise. */
export const MAX_FILE_RECHERCHES = 10;

/** Niveaux de recherche une fois la recherche en cours et la file terminées. */
export function niveauxRecherchePrevus(j: Pick<Joueur, 'recherches' | 'recherche' | 'fileRecherches'>): Record<IdRecherche, number> {
  const n = { ...j.recherches };
  if (j.recherche) n[j.recherche.id] = j.recherche.niveau;
  for (const r of j.fileRecherches) n[r.id]++;
  return n;
}

/** Lance une recherche tout de suite, payée par ce laboratoire (les bots ; le joueur passe par la file). */
export function lancerRecherche(m: Monde, joueurId: number, planeteId: number, id: IdRecherche): Resultat {
  const p = planeteDe(m, joueurId, planeteId);
  if (!p) return echec('planète invalide');
  if (!Object.hasOwn(RECHERCHES, id)) return echec('recherche inconnue');
  const def = RECHERCHES[id];
  const j = m.joueurs[joueurId];
  if (j.recherche) return echec('recherche déjà en cours');
  if (j.fileRecherches.length > 0) return echec('des recherches attendent en file');
  if (!prerequisOk(j, p, def.prerequis)) return echec('prérequis manquants');
  mettreAJour(p, m.t);
  const cout = coutNiveau(def, j.recherches[id] + 1);
  if (!peutPayer(disponible(m, p), cout)) return echec('ressources insuffisantes');
  payer(m, p, cout);
  commencerRecherche(m, j, p, id, cout);
  return OK;
}

function commencerRecherche(m: Monde, j: Joueur, p: Planete, id: IdRecherche, cout: Res): void {
  const niveau = j.recherches[id] + 1;
  const fin = m.t + dureeRecherche(m, cout, laboratoireDe(m, j, p));
  j.recherche = { id, niveau, fin, planete: p.id };
  j.repriseRecherche = null; // une éventuelle tentative programmée devient caduque
  planifier(m, { t: fin, type: 'finRecherche', joueur: j.id });
}

/**
 * Met une recherche en file, payée au démarrage par le laboratoire de cette planète : elle démarre
 * tout de suite si rien n'est en cours et que les ressources suffisent. Comme pour les bâtiments,
 * on peut la mettre en file sans les ressources, et les prérequis comptent les niveaux en file
 * (recherches, et bâtiments de la planète).
 */
export function mettreRechercheEnFile(m: Monde, joueurId: number, planeteId: number, id: IdRecherche): Resultat {
  const p = planeteDe(m, joueurId, planeteId);
  if (!p) return echec('planète invalide');
  if (!Object.hasOwn(RECHERCHES, id)) return echec('recherche inconnue');
  const j = m.joueurs[joueurId];
  if ((j.recherche ? 1 : 0) + j.fileRecherches.length >= MAX_FILE_RECHERCHES) return echec(`file de recherche pleine (${MAX_FILE_RECHERCHES})`);
  if (!prerequisOk({ recherches: niveauxRecherchePrevus(j) }, { batiments: niveauxPrevus(p) }, RECHERCHES[id].prerequis)) return echec('prérequis manquants');
  j.fileRecherches.push({ id, planete: p.id });
  demarrerRechercheSuivante(m, j);
  return OK;
}

/**
 * Démarre la tête de la file des recherches si rien n'est en cours. Une recherche dont le
 * laboratoire a disparu ou dont les prérequis manquent quitte la file ; faute de ressources,
 * la tête attend et une nouvelle tentative est programmée.
 */
export function demarrerRechercheSuivante(m: Monde, j: Joueur): void {
  if (j.recherche) return;
  while (j.fileRecherches.length > 0) {
    const { id, planete } = j.fileRecherches[0];
    const p = planeteDe(m, j.id, planete);
    const def = RECHERCHES[id];
    if (!p || !prerequisOk(j, p, def.prerequis)) {
      j.fileRecherches.shift();
      continue;
    }
    mettreAJour(p, m.t);
    const cout = coutNiveau(def, j.recherches[id] + 1);
    if (!peutPayer(disponible(m, p), cout)) return programmerRepriseRecherche(m, j, p, cout);
    j.fileRecherches.shift();
    payer(m, p, cout);
    commencerRecherche(m, j, p, id, cout);
    return;
  }
}

/**
 * Annule la recherche en cours et rembourse tout son coût au laboratoire qui
 * l'a payée. `id` protège d'un clic arrivé après la fin. L'événement de fin
 * devient caduc (sa date ne correspond plus à aucune recherche).
 */
/** Sans `index` : la recherche en cours, remboursée au laboratoire qui l'a payée ; avec : l'élément `index` de la file. */
export function annulerRecherche(m: Monde, joueurId: number, id: IdRecherche, index?: number): Resultat {
  const j = m.joueurs[joueurId];
  if (!j) return echec('joueur inconnu');
  if (index !== undefined) {
    if (!Number.isSafeInteger(index) || j.fileRecherches[index]?.id !== id) return echec('la file a changé');
    j.fileRecherches.splice(index, 1);
    demarrerRechercheSuivante(m, j); // la tête de file a peut-être changé
    return OK;
  }
  const r = j.recherche;
  if (!r || r.id !== id) return echec('cette recherche est terminée');
  const p = planeteDe(m, joueurId, r.planete, true);
  if (p) {
    mettreAJour(p, m.t);
    crediter(p.stock, coutNiveau(RECHERCHES[r.id], r.niveau));
  }
  j.recherche = null; // l'événement de fin devient caduc
  demarrerRechercheSuivante(m, j);
  return OK;
}

/**
 * Abandonne une planète, la planète mère comprise : elle disparaît avec tout ce qu'elle contient
 * (ressources, unités, défenses, missiles, agents, construction en cours) et sa position redevient
 * libre. Ses bâtiments quittent les points du joueur ; ses crédits en attente sont d'abord versés
 * au trésor. Sans planète mère, la plus ancienne colonie en tient lieu (la première de la liste).
 * Refusé pour la dernière planète, et tant que quelque chose y est attaché : une de ses flottes qui
 * en part ou y va, un de ses réseaux d'espions parti d'elle, la recherche de son laboratoire, un
 * ordre de bourse, une relique.
 */
export function abandonnerPlanete(m: Monde, joueurId: number, planeteId: number): Resultat {
  const j = m.joueurs[joueurId];
  const p = planeteDe(m, joueurId, planeteId);
  if (!j || !p) return echec('planète inconnue');
  if (j.planetes.length <= 1) return echec("c'est votre dernière planète");
  const cle = cleCoord(p.coord);
  for (const f of m.flottes.values()) {
    if (f.proprietaire === joueurId && (f.origine === p.id || cleCoord(f.cible) === cle)) return echec('une de vos flottes part de cette planète ou y va');
  }
  if (j.reseaux.some((id) => m.reseaux.get(id)?.origine === p.id)) return echec('des espions sont partis de cette planète');
  if (j.recherche?.planete === p.id) return echec('une recherche est en cours dans son laboratoire');
  if (j.fileRecherches.some((r) => r.planete === p.id)) return echec('des recherches en file utilisent son laboratoire');
  if (m.bourse.ordres.some((o) => o.joueur === joueurId && o.planete === p.id)) return echec('elle a des ordres ouverts à la bourse');
  if (reliquesSur(m, p).length > 0) return echec('elle porte une relique');
  tresor(m, j);
  j.pointsInvestis = Math.max(0, j.pointsInvestis - pointsDesBatiments(p));
  detruirePlanete(m, p);
  j.planetes = j.planetes.filter((id) => id !== p.id);
  return OK;
}

/** Points des bâtiments d'une planète (coût de chaque niveau / 1000, comme à leur fin). */
function pointsDesBatiments(p: Planete): number {
  let s = 0;
  for (const id of IDS_BATIMENTS) for (let n = 1; n <= p.batiments[id]; n++) s += total(coutNiveau(BATIMENTS[id], n)) / 1000;
  return s;
}

/** Prérequis et atelier d'un missile : le silo, et le niveau d'Ogives nucléaires du type. */
export function defMissile(id: IdMissile): { cout: Res; prerequis: Prerequis; atelier: Atelier } {
  const d = MISSILES[id];
  return { cout: d.cout, prerequis: { batiments: { siloMissiles: 1 }, recherches: { ogives: d.ogives } }, atelier: 'siloMissiles' };
}

/**
 * Met `nb` unités en production, payées d'avance : vaisseaux et défenses au
 * chantier spatial, missiles au silo ; troupes dans la file de la caserne ;
 * maîtres magiciens et unités à sort dans la file des arcanes, formés par les
 * maîtres en position (lentement sans eux) ; agents dans la file du centre
 * d'espionnage.
 */
export function construireUnites(m: Monde, joueurId: number, planeteId: number, unite: IdUnite | IdAgent | IdMissile, nb: number): Resultat {
  const p = planeteDe(m, joueurId, planeteId);
  if (!p) return echec('planète invalide');
  if (!Number.isSafeInteger(nb) || nb <= 0) return echec('quantité invalide');
  const estDefense = Object.hasOwn(DEFENSES, unite);
  const estAgent = Object.hasOwn(AGENTS, unite);
  const estMissile = Object.hasOwn(MISSILES, unite);
  if (!estDefense && !estAgent && !estMissile && !Object.hasOwn(VAISSEAUX, unite)) return echec('unité inconnue');
  const def: { cout: Res; prerequis: Prerequis; atelier?: Atelier } =
    estDefense ? DEFENSES[unite as keyof typeof DEFENSES]
    : estAgent ? AGENTS[unite as IdAgent]
    : estMissile ? defMissile(unite as IdMissile)
    : VAISSEAUX[unite as keyof typeof VAISSEAUX];
  if (!prerequisOk(m.joueurs[joueurId], p, def.prerequis)) return echec('prérequis manquants');
  mettreAJour(p, m.t);
  const parMaitres = formeParMaitres(unite);
  if (estMissile && placesOccupees(p) + nb * MISSILES[unite as IdMissile].places > placesSilo(p)) return echec('plus assez de place dans le silo');
  const cout = multiplier(def.cout, nb);
  if (!peutPayer(disponible(m, p), cout)) return echec('ressources insuffisantes');
  payer(m, p, cout);
  if (parMaitres) {
    // Durée pour un seul maître : la file avance au rythme des maîtres présents, ou de la tour seule (voir economie.ts).
    p.fileArcanes.push({ unite, estDefense: false, restant: nb, dureeUnitaire: dureeUnite(m, def.cout, 0, p.batiments.fabriqueMoleculaire), debut: 0, progres: 0 });
    return OK;
  }
  const atelier = atelierDe(def);
  const file =
    atelier === 'chantierSpatial' ? p.chantier
    : atelier === 'siloMissiles' ? p.fileSilo
    : atelier === 'centreEspionnage' ? p.fileEspionnage
    : p.caserne;
  const dureeUnitaire = (estMissile ? dureeMissile : dureeUnite)(m, def.cout, p.batiments[atelier], p.batiments.fabriqueMoleculaire);
  file.push({
    unite,
    estDefense,
    ...(estAgent ? { estAgent: true } : {}),
    ...(estMissile ? { estMissile: true } : {}),
    restant: nb,
    dureeUnitaire,
    // Seul le premier lot a un début significatif ; les suivants démarrent à la fin du précédent.
    debut: file.length === 0 ? m.t : 0,
  });
  if (unite === 'espion' || unite === 'contreEspion') programmerPaie(m, m.joueurs[joueurId]);
  return OK;
}

/**
 * Envoie `nb` espions de la planète corrompre une planète adverse : ils
 * voyagent seuls (pas de créneau de flotte) et, une fois sur place, détournent
 * une part de sa production (voir ESPIONS). Un seul réseau par planète visée.
 */
export function corrompre(m: Monde, joueurId: number, origineId: number, cible: Coord, nb: number): Resultat {
  const p = planeteDe(m, joueurId, origineId);
  if (!p) return echec('planète invalide');
  const j = m.joueurs[joueurId];
  if (!Number.isSafeInteger(nb) || nb <= 0) return echec('quantité invalide');
  if (!coordValide(m, cible)) return echec('coordonnées invalides');
  const visee = planeteEn(m, cible);
  if (!visee || visee.proprietaire === joueurId) return echec('il faut viser une planète adverse');
  if (protegeDe(m, j, m.joueurs[visee.proprietaire])) return echec('ce joueur est sous protection des débutants');
  if (j.reseaux.some((id) => m.reseaux.get(id)!.cible === visee.id)) return echec('vous avez déjà un réseau sur cette planète');
  mettreAJour(p, m.t);
  if ((p.agents.espion ?? 0) < nb) return echec('espions indisponibles');
  p.agents.espion = (p.agents.espion ?? 0) - nb;
  const r: Reseau = {
    id: m.prochainIdReseau++,
    proprietaire: joueurId,
    origine: p.id,
    cible: visee.id,
    espions: nb,
    depart: m.t,
    arrivee: m.t + dureeInfiltration(m, p.coord, visee.coord),
    retour: null,
    derniereMaj: m.t,
    butin: res(),
    potsDeVin: 0,
    pertes: 0,
  };
  m.reseaux.set(r.id, r);
  j.reseaux.push(r.id);
  planifier(m, { t: r.arrivee, type: 'arriveeReseau', reseau: r.id });
  programmerPaie(m, j);
  return { ok: true, id: r.id };
}

/** Rappelle un réseau : ses espions rentrent (en route, ils font demi-tour). */
export function rappelerReseau(m: Monde, joueurId: number, reseauId: number): Resultat {
  const r = m.reseaux.get(reseauId);
  if (!r || r.proprietaire !== joueurId) return echec('réseau introuvable');
  if (r.retour !== null) return echec('le réseau est déjà sur le retour');
  if (m.t < r.arrivee) r.retour = m.t + (m.t - r.depart);
  else {
    quitterCible(m, r);
    r.retour = m.t + (r.arrivee - r.depart);
  }
  planifier(m, { t: r.retour, type: 'retourReseau', reseau: r.id });
  return OK;
}

/**
 * Envoie une flotte. Le carburant de l'aller-retour est payé au départ.
 * `vitessePct` : de 0,1 à 1 (voler lentement allonge le trajet et économise du carburant).
 * `munitions` : attaque avec munitions à l'uranium (dès Armement 6), payées au départ.
 */
export function envoyerFlotte(
  m: Monde,
  joueurId: number,
  origineId: number,
  cible: Coord,
  mission: Mission,
  vaisseaux: Vaisseaux,
  cargaison: Res = res(),
  vitessePct = 1,
  munitions = false,
): Resultat {
  const p = planeteDe(m, joueurId, origineId);
  if (!p) return echec('planète invalide');
  const j = m.joueurs[joueurId];
  if (!MISSIONS.includes(mission)) return echec('mission inconnue');
  if (!coordValide(m, cible)) return echec('coordonnées invalides');
  if (cleCoord(cible) === cleCoord(p.coord) && mission !== 'recyclage') return echec('la cible est la planète de départ');
  if (j.flottesEnVol >= maxFlottes(j)) return echec('aucun créneau de flotte libre');
  if (!(vitessePct >= 0.1 && vitessePct <= 1)) return echec('vitesse invalide');
  if (mission === 'attaque' || mission === 'espionnage' || mission === 'invasion') {
    const visee = planeteEn(m, cible);
    if (visee && visee.proprietaire !== joueurId && protegeDe(m, j, m.joueurs[visee.proprietaire])) return echec('ce joueur est sous protection des débutants');
    if (mission === 'invasion') {
      const refus = visee ? refusInvasion(m, j, visee) : 'cible invalide';
      if (refus) return echec(refus);
    }
  }

  mettreAJour(p, m.t);
  // Les unités partent de l'abri en priorité, puis de celles en position.
  const envoi: Vaisseaux = {};
  for (const [id, n] of entrees(vaisseaux)) {
    const dispo = (p.abri[id] ?? 0) + (p.vaisseaux[id] ?? 0);
    if (!Object.hasOwn(VAISSEAUX, id) || !Number.isSafeInteger(n) || dispo < n) return echec('vaisseaux indisponibles');
    envoi[id] = n;
  }
  if (Object.keys(envoi).length === 0) return echec('flotte vide');
  if (mission === 'espionnage' && !envoi.sonde) return echec('il faut des sondes');
  if (mission === 'colonisation' && !envoi.colonisateur) return echec('il faut un colonisateur');
  if (mission === 'recyclage' && !envoi.recycleur) return echec('il faut des recycleurs');
  if (mission === 'invasion' && nbUnites(troupesDe(envoi)) === 0) return echec('il faut des troupes au sol');
  // Les troupes et unités magiques ne volent pas seules : elles embarquent dans les soutes.
  if (entrees(envoi).every(([id]) => VAISSEAUX[id].terrestre)) return echec('les troupes doivent être transportées par des vaisseaux');
  if (encombrement(envoi) > capaciteCargo(envoi, j.recherches.soutes)) return echec('pas assez de place dans les soutes pour les troupes');

  const charge = res();
  for (const k of RESSOURCES) charge[k] = Math.floor(cargaison[k] ?? 0);
  if (!RESSOURCES.every((k) => Number.isFinite(charge[k]) && charge[k] >= 0)) return echec('cargaison invalide');
  if (charge.credits > 0) return echec('les crédits ne se transportent pas : ils sont communs à toutes vos planètes');
  if (total(charge) > capaciteLibre(envoi, j.recherches.soutes)) return echec('cargaison trop lourde');

  const dist = distance(p.coord, cible);
  const duree = dureeVol(dist, vitesseFlotte(envoi, j), vitessePct, rythmeFlotte(m.config));
  const carburant = consommation(envoi, dist, vitessePct);
  let uranium = 0;
  if (munitions) {
    if (mission !== 'attaque' && mission !== 'invasion') return echec('les munitions ne servent qu’en attaque');
    if (j.recherches.armement < URANIUM.armementMunitions) return echec(`les munitions à l'uranium demandent Armement ${URANIUM.armementMunitions}`);
    uranium = uraniumMunitions(envoi);
  }
  const aPayer = { ...charge, hydrogene: charge.hydrogene + carburant, uranium: charge.uranium + uranium };
  if (!peutPayer(disponible(m, p), aPayer)) return echec('ressources insuffisantes');

  for (const [id, n] of entrees(envoi)) {
    const depuisAbri = Math.min(n, p.abri[id] ?? 0);
    ajouterUnites(p.abri, { [id]: depuisAbri }, -1);
    ajouterUnites(p.vaisseaux, { [id]: n - depuisAbri }, -1);
  }
  payer(m, p, aPayer);
  const f: Flotte = {
    id: m.prochainIdFlotte++,
    proprietaire: j.id,
    mission,
    origine: p.id,
    cible: { ...cible },
    vaisseaux: envoi,
    cargaison: charge,
    ...(uranium > 0 ? { munitions: uranium } : {}),
    depart: m.t,
    arrivee: m.t + duree,
    retour: 0,
    enRetour: false,
  };
  m.flottes.set(f.id, f);
  j.flottesEnVol++;
  m.stats.flottes++;
  planifier(m, { t: f.arrivee, type: 'arriveeFlotte', flotte: f.id });
  return { ok: true, id: f.id };
}

/** Fait demi-tour à une flotte en route : elle met pour revenir le temps déjà parcouru. */
export function rappelerFlotte(m: Monde, joueurId: number, flotteId: number): Resultat {
  const f = m.flottes.get(flotteId);
  if (!f || f.proprietaire !== joueurId) return echec('flotte introuvable');
  if (f.mission === 'frappe') return echec('un missile ne se rappelle pas');
  if (f.enRetour) return echec('la flotte est déjà sur le retour');
  f.enRetour = true;
  // Une flotte qui patientait jusqu'à un rendez-vous (assaut) ne met pas plus que son vol à rentrer.
  f.retour = m.t + Math.min(m.t - f.depart, f.trajet ?? Infinity);
  // L'événement d'arrivée devient caduc : il sera ignoré.
  planifier(m, { t: f.retour, type: 'retourFlotte', flotte: f.id });
  if (f.coalition !== undefined) quitterAssaut(m, f);
  return OK;
}

/**
 * Envoie une flotte intercepter une flotte adverse que le joueur voit (voir interception.ts). Elle la
 * rejoint à son point d'arrivée, juste avant qu'elle se pose : il faut pouvoir y être à temps, à pleine
 * vitesse ; sinon l'ordre est refusé. Elle règle son allure sur le rendez-vous et paie le carburant de
 * cette allure. Pas de cargaison : les soutes servent à ce qu'elle prendra.
 */
export function intercepter(m: Monde, joueurId: number, origineId: number, flotteId: number, vaisseaux: Vaisseaux): Resultat {
  const p = planeteDe(m, joueurId, origineId);
  if (!p) return echec('planète invalide');
  const j = m.joueurs[joueurId];
  const proie = m.flottes.get(flotteId);
  // Une flotte qu'il ne voit pas n'existe pas pour lui.
  if (!proie || proie.proprietaire === joueurId || !voitFlotte(m, j, proie)) return echec('flotte introuvable');
  if (!interceptable(proie)) return echec("cette flotte ne s'intercepte pas");
  if (protegeDe(m, j, m.joueurs[proie.proprietaire])) return echec('ce joueur est sous protection des débutants');
  if (j.flottesEnVol >= maxFlottes(j)) return echec('aucun créneau de flotte libre');

  mettreAJour(p, m.t);
  const envoi: Vaisseaux = {};
  for (const [id, n] of entrees(vaisseaux)) {
    const dispo = (p.abri[id] ?? 0) + (p.vaisseaux[id] ?? 0);
    if (!Object.hasOwn(VAISSEAUX, id) || !Number.isSafeInteger(n) || n <= 0 || dispo < n) return echec('vaisseaux indisponibles');
    envoi[id] = n;
  }
  if (Object.keys(envoi).length === 0) return echec('flotte vide');
  if (entrees(envoi).every(([id]) => VAISSEAUX[id].terrestre)) return echec('les troupes doivent être transportées par des vaisseaux');
  if (encombrement(envoi) > capaciteCargo(envoi, j.recherches.soutes)) return echec('pas assez de place dans les soutes pour les troupes');

  const lieu = pointDArrivee(m, proie);
  const dist = distance(p.coord, lieu);
  const vitesse = vitesseFlotte(envoi, j);
  const duree = rendezVous(proie) - m.t;
  if (dureeVol(dist, vitesse, 1, rythmeFlotte(m.config)) > duree) return echec('trop loin pour arriver à temps');
  const carburant = consommation(envoi, dist, allurePour(dist, vitesse, duree, rythmeFlotte(m.config)));
  const aPayer = res(0, 0, carburant);
  if (!peutPayer(disponible(m, p), aPayer)) return echec('ressources insuffisantes');

  for (const [id, n] of entrees(envoi)) {
    const depuisAbri = Math.min(n, p.abri[id] ?? 0);
    ajouterUnites(p.abri, { [id]: depuisAbri }, -1);
    ajouterUnites(p.vaisseaux, { [id]: n - depuisAbri }, -1);
  }
  payer(m, p, aPayer);
  const f: Flotte = {
    id: m.prochainIdFlotte++,
    proprietaire: j.id,
    mission: 'interception',
    origine: p.id,
    cible: { ...lieu },
    vaisseaux: envoi,
    cargaison: res(),
    proie: proie.id,
    depart: m.t,
    arrivee: m.t + duree,
    retour: 0,
    enRetour: false,
  };
  m.flottes.set(f.id, f);
  j.flottesEnVol++;
  m.stats.flottes++;
  planifier(m, { t: f.arrivee, type: 'arriveeFlotte', flotte: f.id });
  return { ok: true, id: f.id };
}

/**
 * Sortie : sur une planète occupée, toutes les unités du joueur restées sur place attaquent la garnison de
 * l'occupant (voir occupation.ts). Victorieuse, elle brise l'occupation.
 */
export function sortir(m: Monde, joueurId: number, planeteId: number): Resultat {
  const p = planeteDe(m, joueurId, planeteId, true);
  if (!p) return echec('planète invalide');
  if (!p.occupation) return echec("cette planète n'est pas occupée");
  if (nbUnites(p.vaisseaux) + nbUnites(p.abri) === 0) return echec('aucune unité sur place');
  sortie(m, p);
  return OK;
}

/**
 * Met à l'abri (hangar, bunker) ou remet en position des unités d'une planète.
 * À l'abri, elles sont intouchables mais ne défendent pas.
 */
export function abriter(m: Monde, joueurId: number, planeteId: number, unites: Vaisseaux, versAbri: boolean): Resultat {
  const p = planeteDe(m, joueurId, planeteId, true);
  if (!p) return echec('planète invalide');
  mettreAJour(p, m.t);
  const source = versAbri ? p.vaisseaux : p.abri;
  const dest = versAbri ? p.abri : p.vaisseaux;
  const mouvement: Vaisseaux = {};
  for (const [id, n] of entrees(unites)) {
    if (!Object.hasOwn(VAISSEAUX, id) || !Number.isSafeInteger(n) || (source[id] ?? 0) < n) return echec('unités indisponibles');
    mouvement[id] = n;
  }
  ajouterUnites(source, mouvement, -1);
  ajouterUnites(dest, mouvement);
  return OK;
}

/** Où vont les unités qui arrivent sur la planète (production, retour de flotte) : à l'abri ou en position. */
export function definirAbriParDefaut(m: Monde, joueurId: number, planeteId: number, valeur: boolean): Resultat {
  const p = planeteDe(m, joueurId, planeteId, true);
  if (!p) return echec('planète invalide');
  mettreAJour(p, m.t); // les unités déjà sorties arrivent selon l'ancien réglage
  p.abriParDefaut = valeur === true;
  return OK;
}

/** Une attaque ou une invasion adverse est en route vers cette planète (les sondes et les missiles ne comptent pas). */
export function attaqueEnApproche(m: Monde, p: Planete): boolean {
  const cle = cleCoord(p.coord);
  for (const f of m.flottes.values()) {
    if ((f.mission === 'attaque' || f.mission === 'invasion') && !f.enRetour && f.proprietaire !== p.proprietaire && cleCoord(f.cible) === cle) return true;
  }
  return false;
}

/**
 * Saut de portail : des unités et des ressources passent à l'instant d'une planète du joueur à une
 * autre, toutes deux équipées d'un portail (voir PORTAIL). Ni soute ni carburant ni créneau de
 * flotte : le saut coûte des crédits, en proportion de la valeur déplacée, limitée par le plus
 * petit des deux portails. Les deux se rechargent ensuite. Refusé au départ d'une planète qu'une
 * attaque vise. Les unités partent de l'abri en priorité et arrivent selon le réglage de la
 * destination (à l'abri ou en position).
 */
export function sauterPortail(m: Monde, joueurId: number, origineId: number, destinationId: number, unites: Vaisseaux, ressources: Partial<Res> = {}): Resultat {
  const p = planeteDe(m, joueurId, origineId);
  const d = planeteDe(m, joueurId, destinationId);
  if (!p || !d) return echec('planète invalide');
  if (p === d) return echec('la destination est la planète de départ');
  if (p.batiments.portail < 1) return echec("cette planète n'a pas de portail");
  if (d.batiments.portail < 1) return echec("la destination n'a pas de portail");
  if (m.t < p.portailPret) return echec('le portail de départ se recharge');
  if (m.t < d.portailPret) return echec("le portail d'arrivée se recharge");
  if (attaqueEnApproche(m, p)) return echec('une attaque approche : aucun départ par le portail');

  mettreAJour(p, m.t);
  mettreAJour(d, m.t);
  const envoi: Vaisseaux = {};
  for (const [id, n] of entrees(unites)) {
    const dispo = (p.abri[id] ?? 0) + (p.vaisseaux[id] ?? 0);
    if (!Object.hasOwn(VAISSEAUX, id) || !Number.isSafeInteger(n) || dispo < n) return echec('unités indisponibles');
    envoi[id] = n;
  }
  const charge = res();
  for (const k of RESSOURCES) charge[k] = Math.floor(ressources[k] ?? 0);
  if (!RESSOURCES.every((k) => Number.isFinite(charge[k]) && charge[k] >= 0)) return echec('ressources invalides');
  if (charge.credits > 0) return echec('les crédits ne se transportent pas : ils sont communs à toutes vos planètes');
  const deplace = valeurSaut(envoi, charge);
  if (deplace <= 0) return echec('rien à envoyer');
  const capacite = capacitePortail(Math.min(p.batiments.portail, d.batiments.portail));
  if (deplace > capacite) return echec('la capacité du portail est dépassée');
  const aPayer = { ...charge, credits: coutSaut(deplace) };
  if (!peutPayer(disponible(m, p), aPayer)) return echec('ressources insuffisantes');

  for (const [id, n] of entrees(envoi)) {
    const depuisAbri = Math.min(n, p.abri[id] ?? 0);
    ajouterUnites(p.abri, { [id]: depuisAbri }, -1);
    ajouterUnites(p.vaisseaux, { [id]: n - depuisAbri }, -1);
  }
  payer(m, p, aPayer);
  ajouterUnites(d.abriParDefaut ? d.abri : d.vaisseaux, envoi);
  crediter(d.stock, charge);
  p.portailPret = m.t + rechargePortail(p.batiments.portail, rythmeFlotte(m.config));
  d.portailPret = m.t + rechargePortail(d.batiments.portail, rythmeFlotte(m.config));
  m.stats.sautsPortail++;
  m.stats.valeurPortail += deplace;
  return OK;
}

/** Portée des missiles d'un joueur, en systèmes (même galaxie). */
export function porteeMissiles(j: Pick<Joueur, 'recherches'>): number {
  return FRAPPES.porteeParNiveau * j.recherches.ogives;
}

/**
 * Lance une frappe de missiles sur une planète adverse à portée (même
 * galaxie). Les missiles quittent le silo et volent sans occuper de créneau
 * de flotte ; on ne peut pas les rappeler.
 */
export function lancerMissiles(m: Monde, joueurId: number, origineId: number, cible: Coord, missiles: Missiles): Resultat {
  const p = planeteDe(m, joueurId, origineId);
  if (!p) return echec('planète invalide');
  const j = m.joueurs[joueurId];
  if (j.recherches.ogives < 1) return echec('il faut la recherche Ogives nucléaires');
  if (!coordValide(m, cible)) return echec('coordonnées invalides');
  const visee = planeteEn(m, cible);
  if (!visee || visee.proprietaire === joueurId) return echec('il faut viser une planète adverse');
  if (protegeDe(m, j, m.joueurs[visee.proprietaire])) return echec('ce joueur est sous protection des débutants');
  const systemes = Math.abs(cible.s - p.coord.s);
  if (cible.g !== p.coord.g || systemes > porteeMissiles(j)) return echec(`cible hors de portée (${porteeMissiles(j)} systèmes)`);
  mettreAJour(p, m.t);
  const salve: Missiles = {};
  for (const [id, n] of entrees(missiles)) {
    if (!Object.hasOwn(MISSILES, id) || !Number.isSafeInteger(n) || (p.missiles[id] ?? 0) < n) return echec('missiles indisponibles');
    salve[id] = n;
  }
  if (Object.keys(salve).length === 0) return echec('aucun missile');
  ajouterUnites(p.missiles, salve, -1);
  const duree = (FRAPPES.dureeBase + FRAPPES.dureeParSysteme * systemes) / rythmeFlotte(m.config);
  const f: Flotte = {
    id: m.prochainIdFlotte++,
    proprietaire: j.id,
    mission: 'frappe',
    origine: p.id,
    cible: { ...cible },
    vaisseaux: {},
    cargaison: res(),
    missiles: salve,
    depart: m.t,
    arrivee: m.t + duree,
    retour: 0,
    enRetour: false,
  };
  m.flottes.set(f.id, f);
  planifier(m, { t: f.arrivee, type: 'arriveeFlotte', flotte: f.id });
  return { ok: true, id: f.id };
}
