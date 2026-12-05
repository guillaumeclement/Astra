/**
 * Coalitions : plusieurs joueurs attaquent ensemble la planète qui porte une relique (réglages :
 * `COALITION` dans contenu.ts).
 *
 * - Appel : n'importe quel joueur ouvre un appel sur une planète à relique qui n'est pas la sienne. Il
 *   en devient le chef. L'appel est public : tous le voient, son détenteur aussi. Un appel au plus par
 *   planète, une coalition au plus par joueur.
 * - Promesse : chacun peut y promettre une flotte (une planète de départ et des unités). Rien n'est
 *   bloqué : la promesse dit aux autres sur quelle force compter.
 * - Rapport : le dernier rapport d'un membre sur la planète est lu par tous les membres.
 * - Assaut : le chef fixe un rendez-vous et envoie sa flotte. Toute flotte qui s'y joint part aussitôt et
 *   règle son allure pour arriver à l'heure dite ; si le vol est plus court que l'attente, elle patiente en
 *   route (elle n'est plus sur sa planète), et son retour ne dure que le vol. Il faut pouvoir y être à
 *   pleine vitesse. Une flotte rappelée quitte l'assaut.
 * - Combat : au rendez-vous, toutes les flottes de l'assaut livrent un seul combat (voir `assaillir` dans
 *   flottes.ts). Victorieux, l'assaut disperse les reliques et la coalition se dissout. Repoussé, il
 *   laisse l'appel ouvert s'il a entamé la planète ; sinon l'appel se ferme, et la planète est tranquille
 *   quelque temps.
 */
import { COALITION, RESSOURCES, URANIUM, VAISSEAUX, res } from './contenu.ts';
import { protegeDe } from './classement.ts';
import {
  ajouterUnites,
  capaciteCargo,
  disponible,
  encombrement,
  entrees,
  mettreAJour,
  payer,
  peutPayer,
  sommeCouts,
  uraniumMunitions,
  valeur,
} from './economie.ts';
import { consommation, distance, dureeVol, vitesseFlotte } from './galaxie.ts';
import { allurePour } from './interception.ts';
import { envoyerMessage, maxFlottes, planifier } from './monde.ts';
import { reliquesSur } from './reliques.ts';
import { HEURE, rythmeFlotte } from './temps.ts';
import type { Resultat } from './commandes.ts';
import type { Camp, Coalition, Flotte, Joueur, Monde, Planete, Promesse, Rapport, Vaisseaux } from './types.ts';

const OK: Resultat = { ok: true };

function echec(raison: string): Resultat {
  return { ok: false, raison };
}

function lieu(p: Planete): string {
  return `${p.nom} [${p.coord.g}:${p.coord.s}:${p.coord.p}]`;
}

/** Ce joueur est-il encore là pour tenir sa place dans une coalition ? */
function present(j: Joueur | undefined): j is Joueur {
  return j !== undefined && !j.supprime && j.planetes.length > 0 && !j.bot?.inactif;
}

/** Ce joueur est-il dans cette coalition (son chef, ou une flotte promise) ? */
export function membreDe(c: Coalition, joueurId: number): boolean {
  return c.chef === joueurId || c.promesses.some((x) => x.joueur === joueurId);
}

/** La coalition ouverte dont ce joueur est membre. */
export function coalitionDe(m: Pick<Monde, 'coalitions'>, joueurId: number): Coalition | undefined {
  return m.coalitions.find((c) => c.repos === null && membreDe(c, joueurId));
}

/** La coalition qui vise cette planète, ouverte ou fermée depuis peu. */
export function coalitionSur(m: Pick<Monde, 'coalitions'>, planeteId: number): Coalition | undefined {
  return m.coalitions.find((c) => c.planete === planeteId);
}

/** Flottes de l'assaut en cours, encore en route. */
export function flottesDAssaut(m: Pick<Monde, 'flottes'>, c: Coalition): Flotte[] {
  const out: Flotte[] = [];
  if (c.rendezVous === null) return out;
  for (const id of c.flottes) {
    const f = m.flottes.get(id);
    if (f && f.coalition === c.id && !f.enRetour && f.arrivee === c.rendezVous) out.push(f);
  }
  return out;
}

function retirer(m: Monde, c: Coalition): void {
  m.coalitions = m.coalitions.filter((x) => x !== c);
}

/** Ferme l'appel sans victoire : la planète est tranquille pendant `COALITION.repos`. */
function fermer(m: Monde, c: Coalition): void {
  c.repos = m.t + COALITION.repos;
  c.promesses = [];
  c.rendezVous = null;
  m.stats.appelsFermes++;
}

/**
 * Met les coalitions à jour avant de les lire : celles dont la planète a disparu, changé de mains ou
 * perdu ses reliques sont dissoutes ; les membres partis sont retirés (le chef est remplacé par la plus
 * grosse promesse) ; un assaut dont toutes les flottes ont fait demi-tour est annulé ; un appel resté
 * sans assaut se ferme, puis s'efface à la fin de son repos.
 */
export function entretenir(m: Monde): void {
  if (m.coalitions.length === 0) return;
  for (const c of [...m.coalitions]) {
    const p = m.planetes[c.planete];
    if (!p || p.detruite || p.proprietaire !== c.detenteur || reliquesSur(m, p).length === 0) {
      if (c.repos === null) m.stats.appelsFermes++;
      retirer(m, c);
      continue;
    }
    if (c.repos !== null) {
      if (m.t >= c.repos) retirer(m, c);
      continue;
    }
    c.promesses = c.promesses.filter((x) => present(m.joueurs[x.joueur]) && m.planetes[x.planete]?.proprietaire === x.joueur && !m.planetes[x.planete].detruite);
    if (!present(m.joueurs[c.chef])) {
      const suivant = [...c.promesses].sort((a, b) => b.valeur - a.valeur || a.joueur - b.joueur)[0];
      if (!suivant) {
        fermer(m, c);
        continue;
      }
      c.chef = suivant.joueur;
    }
    if (c.rendezVous !== null && (c.rendezVous < m.t || flottesDAssaut(m, c).length === 0)) c.rendezVous = null;
    if (c.rendezVous === null && m.t >= c.expire) fermer(m, c);
  }
}

/** Ouvre un appel sur une planète à relique. Renvoie l'identifiant de la coalition. */
export function appeler(m: Monde, joueurId: number, planeteId: number): Resultat {
  entretenir(m);
  const j = m.joueurs[joueurId];
  if (!present(j)) return echec('joueur invalide');
  const p = m.planetes[planeteId];
  if (!p || p.detruite || reliquesSur(m, p).length === 0) return echec('cette planète ne porte aucune relique');
  if (p.proprietaire === joueurId) return echec('cette planète est à vous');
  if (coalitionDe(m, joueurId)) return echec('vous êtes déjà dans une coalition');
  const existante = coalitionSur(m, planeteId);
  if (existante) return echec(existante.repos !== null ? 'un appel vient de se fermer sur cette planète' : 'un appel est déjà ouvert sur cette planète');
  const c: Coalition = {
    id: m.prochainIdCoalition++,
    chef: joueurId,
    planete: planeteId,
    detenteur: p.proprietaire,
    ouverte: m.t,
    expire: m.t + COALITION.duree,
    promesses: [],
    rapport: null,
    rendezVous: null,
    flottes: [],
    assauts: 0,
    repos: null,
    refus: [],
    juge: 0,
    sonde: 0,
  };
  m.coalitions.push(c);
  m.stats.appels++;
  partagerSien(c, j);
  // L'appel est public : le joueur l'apprend par sa messagerie, qu'il en soit la cible ou non.
  const n = reliquesSur(m, p).length;
  const reliques = `${n} relique${n > 1 ? 's' : ''}`;
  const detenteur = m.joueurs[p.proprietaire];
  for (const x of m.joueurs) {
    if (x.bot || x.id === joueurId || x.supprime) continue;
    if (x.id === p.proprietaire) {
      envoyerMessage(m, x, { type: 'info', titre: 'Coalition contre vous', texte: `${j.nom} appelle à attaquer ${lieu(p)} (${reliques}). Une coalition se forme.` });
    } else {
      envoyerMessage(m, x, { type: 'info', titre: 'Coalition en formation', texte: `${j.nom} appelle à attaquer ${lieu(p)} de ${detenteur.nom} (${reliques}).` });
    }
  }
  return { ok: true, id: c.id };
}

/** Promet à la coalition une flotte prise sur une de ses planètes (remplace sa promesse précédente). Rien n'est bloqué. */
export function promettre(m: Monde, joueurId: number, coalitionId: number, origineId: number, vaisseaux: Vaisseaux): Resultat {
  entretenir(m);
  const c = m.coalitions.find((x) => x.id === coalitionId);
  if (!c || c.repos !== null) return echec('appel introuvable');
  const j = m.joueurs[joueurId];
  if (!present(j)) return echec('joueur invalide');
  if (joueurId === c.detenteur) return echec('cet appel vous vise');
  const autre = coalitionDe(m, joueurId);
  if (autre && autre !== c) return echec('vous êtes déjà dans une coalition');
  const p = m.planetes[origineId];
  if (!p || p.detruite || p.proprietaire !== joueurId || p.occupation) return echec('planète invalide');
  mettreAJour(p, m.t);
  const promis: Vaisseaux = {};
  for (const [id, n] of entrees(vaisseaux)) {
    const dispo = (p.abri[id] ?? 0) + (p.vaisseaux[id] ?? 0);
    if (!Object.hasOwn(VAISSEAUX, id) || !Number.isSafeInteger(n) || n <= 0 || dispo < n) return echec('vaisseaux indisponibles');
    promis[id] = n;
  }
  if (Object.keys(promis).length === 0) return echec('flotte vide');
  const promesse: Promesse = { joueur: joueurId, planete: p.id, vaisseaux: promis, valeur: valeur(sommeCouts(promis, VAISSEAUX)), t: m.t };
  const ancienne = c.promesses.findIndex((x) => x.joueur === joueurId);
  if (ancienne >= 0) c.promesses[ancienne] = promesse;
  else {
    c.promesses.push(promesse);
    m.stats.promesses++;
  }
  partagerSien(c, j);
  return OK;
}

/** Retire sa promesse. Le chef qui part laisse sa place à la plus grosse promesse ; seul, il dissout l'appel. */
export function retirerPromesse(m: Monde, joueurId: number, coalitionId: number): Resultat {
  entretenir(m);
  const c = m.coalitions.find((x) => x.id === coalitionId);
  if (!c || c.repos !== null || !membreDe(c, joueurId)) return echec('appel introuvable');
  c.promesses = c.promesses.filter((x) => x.joueur !== joueurId);
  if (c.chef !== joueurId) return OK;
  const suivant = [...c.promesses].sort((a, b) => b.valeur - a.valeur || a.joueur - b.joueur)[0];
  if (suivant) c.chef = suivant.joueur;
  else if (c.rendezVous === null) retirer(m, c);
  return OK;
}

/**
 * Le chef lance l'assaut : rendez-vous dans `delai` secondes (de `COALITION.delaiMin` à `delaiMax`), et sa
 * flotte part. Renvoie l'identifiant de la flotte.
 */
export function lancerAssaut(m: Monde, joueurId: number, coalitionId: number, origineId: number, vaisseaux: Vaisseaux, delai: number, munitions = false): Resultat {
  entretenir(m);
  const c = m.coalitions.find((x) => x.id === coalitionId);
  if (!c || c.repos !== null) return echec('appel introuvable');
  if (c.chef !== joueurId) return echec("seul le chef de la coalition lance l'assaut");
  if (c.rendezVous !== null) return echec('un assaut est déjà en route');
  if (!(delai >= COALITION.delaiMin && delai <= COALITION.delaiMax)) return echec('rendez-vous invalide');
  const rendezVous = m.t + Math.round(delai);
  c.flottes = [];
  const r = envoyerEnAssaut(m, joueurId, origineId, c, vaisseaux, rendezVous, munitions);
  if (!r.ok) return r;
  c.rendezVous = rendezVous;
  m.stats.assautsLances++;
  const cible = m.planetes[c.planete];
  const dans = `dans ${Math.round(delai / HEURE)} h`;
  const chef = m.joueurs[joueurId];
  for (const x of m.joueurs) {
    if (x.bot || x.id === joueurId || x.supprime) continue;
    if (x.id === c.detenteur) envoyerMessage(m, x, { type: 'info', titre: 'Assaut groupé contre vous', texte: `La coalition de ${chef.nom} attaque ${lieu(cible)} ${dans}.` });
    else if (membreDe(c, x.id)) envoyerMessage(m, x, { type: 'info', titre: 'Assaut lancé', texte: `${chef.nom} lance l'assaut sur ${lieu(cible)} : rendez-vous ${dans}.` });
  }
  return r;
}

/** Envoie une flotte dans l'assaut en cours : elle arrive au rendez-vous. Renvoie l'identifiant de la flotte. */
export function rejoindreAssaut(m: Monde, joueurId: number, coalitionId: number, origineId: number, vaisseaux: Vaisseaux, munitions = false): Resultat {
  entretenir(m);
  const c = m.coalitions.find((x) => x.id === coalitionId);
  if (!c || c.repos !== null) return echec('appel introuvable');
  if (c.rendezVous === null || c.rendezVous <= m.t) return echec("aucun assaut n'est en route");
  if (joueurId === c.detenteur) return echec('cet assaut vous vise');
  const autre = coalitionDe(m, joueurId);
  if (autre && autre !== c) return echec('vous êtes déjà dans une coalition');
  if (flottesDAssaut(m, c).length >= COALITION.flottesMax) return echec("l'assaut est complet");
  return envoyerEnAssaut(m, joueurId, origineId, c, vaisseaux, c.rendezVous, munitions);
}

/**
 * Fait partir une flotte pour le rendez-vous. Comme `envoyerFlotte` pour une attaque, sans cargaison ; elle
 * paie le carburant de l'allure qu'il lui faut (au moins la plus lente).
 */
function envoyerEnAssaut(m: Monde, joueurId: number, origineId: number, c: Coalition, vaisseaux: Vaisseaux, rendezVous: number, munitions: boolean): Resultat {
  const p = m.planetes[origineId];
  if (!p || p.detruite || p.proprietaire !== joueurId || p.occupation) return echec('planète invalide');
  const j = m.joueurs[joueurId];
  const cible = m.planetes[c.planete];
  if (protegeDe(m, j, m.joueurs[cible.proprietaire])) return echec('ce joueur est sous protection des débutants');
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

  const dist = distance(p.coord, cible.coord);
  const vitesse = vitesseFlotte(envoi, j);
  const rythme = rythmeFlotte(m.config);
  const duree = rendezVous - m.t;
  if (dureeVol(dist, vitesse, 1, rythme) > duree) return echec('trop loin pour arriver à temps');
  const allure = allurePour(dist, vitesse, duree, rythme);
  const trajet = Math.min(duree, dureeVol(dist, vitesse, allure, rythme));
  let uranium = 0;
  if (munitions) {
    if (j.recherches.armement < URANIUM.armementMunitions) return echec(`les munitions à l'uranium demandent Armement ${URANIUM.armementMunitions}`);
    uranium = uraniumMunitions(envoi);
  }
  const aPayer = res(0, 0, consommation(envoi, dist, allure));
  aPayer.uranium += uranium;
  if (!RESSOURCES.every((k) => Number.isFinite(aPayer[k])) || !peutPayer(disponible(m, p), aPayer)) return echec('ressources insuffisantes');

  for (const [id, n] of entrees(envoi)) {
    const depuisAbri = Math.min(n, p.abri[id] ?? 0);
    ajouterUnites(p.abri, { [id]: depuisAbri }, -1);
    ajouterUnites(p.vaisseaux, { [id]: n - depuisAbri }, -1);
  }
  payer(m, p, aPayer);
  const f: Flotte = {
    id: m.prochainIdFlotte++,
    proprietaire: j.id,
    mission: 'attaque',
    origine: p.id,
    cible: { ...cible.coord },
    vaisseaux: envoi,
    cargaison: res(),
    ...(uranium > 0 ? { munitions: uranium } : {}),
    coalition: c.id,
    ...(trajet < duree ? { trajet } : {}),
    depart: m.t,
    arrivee: rendezVous,
    retour: 0,
    enRetour: false,
  };
  m.flottes.set(f.id, f);
  j.flottesEnVol++;
  c.flottes.push(f.id);
  m.stats.flottes++;
  m.stats.flottesEnAssaut++;
  planifier(m, { t: f.arrivee, type: 'arriveeFlotte', flotte: f.id });
  return { ok: true, id: f.id };
}

/** Une flotte de l'assaut vient de faire demi-tour : sans aucune flotte en route, l'assaut est annulé. */
export function quitterAssaut(m: Monde, f: Flotte): void {
  m.stats.flottesRetirees++;
  const c = m.coalitions.find((x) => x.id === f.coalition);
  if (c && c.rendezVous !== null && flottesDAssaut(m, c).length === 0) c.rendezVous = null;
}

/** Celui qui entre dans la coalition y apporte son rapport sur la planète, s'il est plus récent que celui qu'elle a. */
function partagerSien(c: Coalition, j: Joueur): void {
  const r = j.rapports.get(c.planete);
  if (r && r.proprietaire === c.detenteur && (!c.rapport || r.t > c.rapport.t)) c.rapport = { ...r };
}

/** Un membre de la coalition reçoit un rapport sur la planète visée : tous les membres le liront. */
export function partagerRapport(m: Monde, joueurId: number, r: Rapport): void {
  for (const c of m.coalitions) if (c.planete === r.planete && c.repos === null && membreDe(c, joueurId)) c.rapport = { ...r };
}

/**
 * L'assaut a livré son combat. Victorieux : la coalition se dissout (les reliques sont réparties). Repoussé :
 * l'appel reste ouvert s'il a détruit au moins `COALITION.entame` de ce qui tenait la planète, sinon il se ferme.
 * `rapport` : ce que les attaquants ont vu de la planète en fin de combat.
 */
export function conclureAssaut(m: Monde, c: Coalition, vainqueur: Camp | 'nul', valeurAvant: number, pertesDefenseur: number, rapport: Rapport): void {
  c.rendezVous = null;
  c.assauts++;
  c.rapport = { ...rapport };
  if (vainqueur === 'attaquant') retirer(m, c);
  else if (pertesDefenseur < COALITION.entame * valeurAvant) fermer(m, c);
  // Entamée : les promesses datent d'avant le combat, chacun refera la sienne.
  else c.promesses = [];
}
