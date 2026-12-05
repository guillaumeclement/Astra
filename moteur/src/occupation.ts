/**
 * Capture d'une colonie : invasion, occupation, libération, transfert (réglages : `CAPTURE`).
 *
 * Une invasion est une attaque avec des troupes au sol. Si elle gagne et que les troupes qui restent
 * suffisent, elles débarquent (les vaisseaux rentrent avec le butin) : la colonie est occupée. Son
 * propriétaire n'y donne plus d'ordres ; ses défenses et ses unités sur place ne se battent plus. Seule la
 * garnison de l'occupant la tient : quiconque la bat (une attaque, ou une sortie des unités restées sur
 * place) brise l'occupation. L'occupant peut la renforcer par un stationnement. Au terme, la colonie change
 * de propriétaire. Les combats sont dans flottes.ts ; ici, les règles et les changements d'état.
 */
import { BATIMENTS, CAPTURE, FORAGES, IDS_BATIMENTS, RECHERCHES, VAISSEAUX, type IdBatiment } from './contenu.ts';
import { demarrerRechercheSuivante } from './commandes.ts';
import { ajouterUnites, coutNiveau, crediter, entrees, mettreAJour, nbUnites, recalculer, sommeCouts, total, tresor, valeur } from './economie.ts';
import { noterPertes } from './bots/cycle.ts';
import { evacuerReseaux } from './espions.ts';
import { envoyerMessage, maxPlanetes, placesPrises, planifier } from './monde.ts';
import type { Joueur, Monde, Planete, Vaisseaux } from './types.ts';

/** Valeur des bâtiments d'une planète (coût de chaque niveau, pondéré par `VALEUR`). */
export function valeurBatiments(p: Pick<Planete, 'batiments'>): number {
  let s = 0;
  for (const id of IDS_BATIMENTS) for (let n = 1; n <= p.batiments[id]; n++) s += valeur(coutNiveau(BATIMENTS[id], n));
  return s;
}

/** Points des bâtiments d'une planète (coût de chaque niveau / 1000, comme à leur fin). */
export function pointsDesBatiments(p: Pick<Planete, 'batiments'>): number {
  let s = 0;
  for (const id of IDS_BATIMENTS) for (let n = 1; n <= p.batiments[id]; n++) s += total(coutNiveau(BATIMENTS[id], n)) / 1000;
  return s;
}

/** Valeur des troupes qu'il faut débarquer pour occuper cette planète. */
export function forceRequise(p: Pick<Planete, 'batiments'>): number {
  return CAPTURE.partForce * valeurBatiments(p);
}

/** Les troupes au sol d'un ensemble d'unités : elles seules débarquent (ni mages ni maîtres). */
export function troupesDe(v: Vaisseaux): Vaisseaux {
  const out: Vaisseaux = {};
  for (const [id, n] of entrees(v)) if (VAISSEAUX[id].terrestre && !VAISSEAUX[id].sort && id !== 'maitreMagicien') out[id] = n;
  return out;
}

export function valeurUnites(v: Vaisseaux): number {
  return valeur(sommeCouts(v, VAISSEAUX));
}

/** La planète mère d'un joueur : la première de sa liste. Elle ne se capture pas. */
export function estPlaneteMere(m: Monde, p: Planete): boolean {
  return m.joueurs[p.proprietaire].planetes[0] === p.id;
}

/** Pourquoi ce joueur ne peut pas envahir cette planète (null : il le peut). */
export function refusInvasion(m: Monde, j: Joueur, p: Planete): string | null {
  const proprietaire = m.joueurs[p.proprietaire];
  if (p.detruite || proprietaire.id === j.id) return 'cible invalide';
  if (estPlaneteMere(m, p)) return 'une planète mère ne se capture pas';
  if (proprietaire.planetes.length <= 1) return "c'est sa dernière planète";
  if (p.occupation?.occupant === j.id) return 'vous occupez déjà cette planète';
  if (m.t < proprietaire.immuniteCapture) return 'ce joueur vient de perdre une colonie';
  if (placesPrises(j) >= maxPlanetes(j)) return "l'astrophysique ne permet pas une planète de plus";
  return null;
}

/**
 * Après une invasion victorieuse : les troupes au sol débarquent si la planète peut être prise et si elles
 * valent assez. Renvoie vrai si l'occupation commence. Les vaisseaux, eux, repartent.
 */
export function debarquer(m: Monde, j: Joueur, flotte: { vaisseaux: Vaisseaux }, p: Planete): boolean {
  const proprietaire = m.joueurs[p.proprietaire];
  const lieu = `${p.nom} [${p.coord.g}:${p.coord.s}:${p.coord.p}]`;
  const troupes = troupesDe(flotte.vaisseaux);
  const force = valeurUnites(troupes);
  const requise = forceRequise(p);
  const refus = refusInvasion(m, j, p) ?? (force < requise || force <= 0 ? `troupes insuffisantes (${Math.round(force)} sur ${Math.round(requise)})` : null);
  if (refus) {
    envoyerMessage(m, j, { type: 'info', titre: 'Débarquement impossible', texte: `${lieu} : ${refus}.` });
    return false;
  }
  ajouterUnites(flotte.vaisseaux, troupes, -1);
  p.garnison = troupes;
  p.occupation = { occupant: j.id, debut: m.t, fin: m.t + CAPTURE.duree };
  j.occupations.push(p.id);
  planifier(m, { t: p.occupation.fin, type: 'finOccupation', planete: p.id });
  m.stats.occupations++;
  envoyerMessage(m, j, { type: 'info', titre: 'Occupation commencée', texte: `Vos troupes tiennent ${lieu}. La colonie vous revient dans 24 h si la garnison tient.` });
  envoyerMessage(m, proprietaire, { type: 'info', titre: 'Colonie occupée', texte: `${j.nom} occupe ${lieu}. Battez sa garnison avant 24 h, ou la colonie est perdue.` });
  return true;
}

/** Fin d'une occupation sans transfert. `rendre` : la garnison qui reste rentre sur la planète mère de l'occupant. */
export function leverOccupation(m: Monde, p: Planete, rendre: boolean): void {
  const o = p.occupation;
  if (!o) return;
  const occupant = m.joueurs[o.occupant];
  occupant.occupations = occupant.occupations.filter((id) => id !== p.id);
  const mere = occupant.planetes.length > 0 ? m.planetes[occupant.planetes[0]] : null;
  if (rendre && mere && nbUnites(p.garnison) > 0) ajouterUnites(mere.abriParDefaut ? mere.abri : mere.vaisseaux, p.garnison);
  p.garnison = {};
  p.occupation = null;
}

/** Terme de l'occupation : la colonie passe à l'occupant, s'il a toujours la place et si elle reste capturable. */
export function conclureOccupation(m: Monde, p: Planete): void {
  const o = p.occupation;
  if (!o) return;
  const occupant = m.joueurs[o.occupant];
  const vaincu = m.joueurs[p.proprietaire];
  const lieu = `${p.nom} [${p.coord.g}:${p.coord.s}:${p.coord.p}]`;
  // La place réservée compte déjà dans `placesPrises` : il faut qu'elle tienne dans la limite.
  if (occupant.supprime || occupant.planetes.length === 0 || placesPrises(occupant) > maxPlanetes(occupant) || vaincu.planetes.length <= 1 || estPlaneteMere(m, p)) {
    leverOccupation(m, p, true);
    envoyerMessage(m, occupant, { type: 'info', titre: 'Occupation levée', texte: `${lieu} ne peut pas être prise : vos troupes rentrent.` });
    return;
  }
  transferer(m, p, occupant);
  m.stats.captures++;
  envoyerMessage(m, occupant, { type: 'info', titre: 'Colonie capturée', texte: `${lieu} est à vous. Chaque bâtiment a perdu ${CAPTURE.niveauxPerdus} niveaux.` });
  envoyerMessage(m, vaincu, { type: 'info', titre: 'Colonie perdue', texte: `${occupant.nom} a pris ${lieu}. Vos unités sur place sont rentrées sur votre planète mère.` });
}

/** Bâtiments qu'une colonie capturée garde entiers. */
const GARDES: ReadonlySet<IdBatiment> = new Set(Object.values(FORAGES));

/**
 * La planète change de propriétaire. Le vaincu garde ses unités, ses agents et ses crédits (ils rentrent sur
 * sa planète mère), ses flottes et ses réseaux partis de là y reviendront ; ses files, sa recherche en cours
 * dans ce laboratoire (remboursée) et ses ordres de bourse sont annulés. Le vainqueur reçoit la planète avec
 * son stock et ses défenses, chaque bâtiment diminué de `CAPTURE.niveauxPerdus` niveaux ; sa garnison s'y installe.
 * Le forage reste : il n'a qu'un niveau, et sans lui le gisement et son puits ne vaudraient plus rien.
 * L'enrichissement perd ses niveaux comme les autres.
 */
function transferer(m: Monde, p: Planete, vainqueur: Joueur): void {
  const vaincu = m.joueurs[p.proprietaire];
  mettreAJour(p, m.t);
  tresor(m, vaincu); // les crédits produits jusqu'ici restent au vaincu
  vaincu.planetes = vaincu.planetes.filter((id) => id !== p.id);
  const mere = m.planetes[vaincu.planetes[0]];
  mettreAJour(mere, m.t);

  // Ce qui suit le vaincu.
  const arrivee = mere.abriParDefaut ? mere.abri : mere.vaisseaux;
  ajouterUnites(arrivee, p.vaisseaux);
  ajouterUnites(arrivee, p.abri);
  for (const [k, n] of Object.entries(p.agents) as [keyof Planete['agents'], number][]) mere.agents[k] = (mere.agents[k] ?? 0) + n;
  for (const f of m.flottes.values()) if (f.proprietaire === vaincu.id && f.origine === p.id) f.origine = mere.id;
  for (const id of vaincu.reseaux) {
    const r = m.reseaux.get(id);
    if (r && r.origine === p.id) r.origine = mere.id;
  }
  if (vaincu.recherche?.planete === p.id) {
    crediter(mere.stock, coutNiveau(RECHERCHES[vaincu.recherche.id], vaincu.recherche.niveau));
    vaincu.recherche = null; // l'événement de fin devient caduc
  }
  vaincu.fileRecherches = vaincu.fileRecherches.filter((r) => r.planete !== p.id);
  for (const o of m.bourse.ordres) {
    if (o.joueur !== vaincu.id || o.planete !== p.id) continue;
    if (o.sens === 'vente') p.stock[o.ressource] += o.quantite; // la marchandise reste sur la planète
    else vaincu.credits += o.quantite * o.prix;
  }
  m.bourse.ordres = m.bourse.ordres.filter((o) => !(o.joueur === vaincu.id && o.planete === p.id));
  vaincu.pointsInvestis = Math.max(0, vaincu.pointsInvestis - pointsDesBatiments(p));
  vaincu.immuniteCapture = m.t + CAPTURE.immunite;
  if (vaincu.bot) {
    // Une colonie perdue décourage comme une perte de cette valeur (voir bots/cycle.ts).
    noterPertes(vaincu.bot, m.t, valeurBatiments(p));
    vaincu.bot.fileAbsence = vaincu.bot.fileAbsence.filter((x) => x.planete !== p.id);
    vaincu.bot.espionnagesSubis = vaincu.bot.espionnagesSubis.filter((x) => x.planete !== p.id);
  }

  // Ce qui disparaît : réseaux installés, rapports des autres, files, missiles.
  evacuerReseaux(m, p);
  for (const autre of m.joueurs) autre.rapports.delete(p.id);
  for (const id of IDS_BATIMENTS) if (!GARDES.has(id)) p.batiments[id] = Math.max(0, p.batiments[id] - CAPTURE.niveauxPerdus);
  const garnison = p.garnison;
  Object.assign(p, {
    proprietaire: vainqueur.id,
    vaisseaux: garnison,
    abri: {},
    garnison: {},
    occupation: null,
    abriParDefaut: false,
    missiles: {},
    agents: {},
    construction: null,
    fileBatiments: [],
    repriseFile: null,
    chantier: [],
    caserne: [],
    fileEspionnage: [],
    fileSilo: [],
    fileArcanes: [],
    infiltres: [],
    fuite: 0,
    prochaineRafle: null,
  });
  p.stock.credits = 0;
  vainqueur.occupations = vainqueur.occupations.filter((id) => id !== p.id);
  vainqueur.planetes.push(p.id);
  vainqueur.pointsInvestis += pointsDesBatiments(p);
  if (vainqueur.bot) noterPertes(vainqueur.bot, m.t, -valeurBatiments(p)); // et la prendre rassure
  recalculer(m, p);
  demarrerRechercheSuivante(m, vaincu);
}

/** Le joueur disparaît (retiré de l'univers) : les occupations qu'il menait sont levées, ses garnisons perdues. */
export function leverOccupationsDe(m: Monde, j: Joueur): void {
  for (const id of [...j.occupations]) leverOccupation(m, m.planetes[id], false);
}
