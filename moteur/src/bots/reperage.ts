/** Repérage des bots : sondes, choix des cibles à espionner, fermes (cibles à refaire) et reliques convoitées. */
import { REGLES, RESSOURCES, VALEUR, res } from '../contenu.ts';
import { envoyerFlotte } from '../commandes.ts';
import { puissance } from '../combat.ts';
import { inactifVisible, pointsApprox, pointsMilitaires } from '../classement.ts';
import { bonusDeReliques, reliquesDe } from '../economie.ts';
import { distance, dureeVol, vitesseFlotte } from '../galaxie.ts';
import { cleCoord, cleSysteme, maxFlottes } from '../monde.ts';
import { HEURE, JOUR, rythmeFlotte } from '../temps.ts';
import { reliquesSur } from '../reliques.ts';
import { rancune } from './memoire.ts';
import { IA, actif } from './reglages.ts';
import { type Ctx, forceDeRaid, meilleurePlanete, pointsDe, protege } from './contexte.ts';
import { productionEstimee } from './corruption.ts';
import type { Coord, Ferme, Joueur, Monde, Planete, Rapport, Rival, Vaisseaux } from '../types.ts';

/** Sondes envoyées sur chaque cible : plus il est compétent, plus il veut de détail. */
function sondesParCible(ctx: Ctx): number {
  return 2 + Math.round(ctx.traits.militaire * 3) + (ctx.profil.corruption?.sondesEnPlus ?? ctx.profil.conquete?.sondesEnPlus ?? 0);
}

/**
 * Vitesse (de 1 à 0,1) la plus haute à laquelle cette flotte arrive au plus tôt à `pasAvant` :
 * les recycleurs derrière une attaque, les sondes derrière des missiles. Null si même la plus
 * lente arrive trop tôt.
 */
export function vitessePourArriverApres(ctx: Ctx, origine: Planete, cible: Coord, envoi: Vaisseaux, pasAvant: number): number | null {
  const dist = distance(origine.coord, cible);
  const v = vitesseFlotte(envoi, ctx.j);
  for (let k = 10; k >= 1; k--) {
    if (ctx.m.t + dureeVol(dist, v, k / 10, rythmeFlotte(ctx.m.config)) >= pasAvant) return k / 10;
  }
  return null;
}

/**
 * Sonde une planète précise (après une frappe, ou pour riposter), sans arriver avant `pasAvant`
 * ni après `pasApres`. Renvoie l'arrivée des sondes, ou null.
 */
export function sonder(ctx: Ctx, cible: Planete, pasAvant: number, pasApres = Infinity): number | null {
  const { m, j } = ctx;
  if (j.flottesEnVol >= maxFlottes(j)) return null;
  const n = sondesParCible(ctx);
  const origine = meilleurePlanete(ctx.planetes, (p) => (p.vaisseaux.sonde ?? 0) + (p.abri.sonde ?? 0));
  if ((origine.vaisseaux.sonde ?? 0) + (origine.abri.sonde ?? 0) < n) return null;
  const pct = vitessePourArriverApres(ctx, origine, cible.coord, { sonde: n }, pasAvant);
  if (pct === null) return null;
  if (m.t + dureeVol(distance(origine.coord, cible.coord), vitesseFlotte({ sonde: n }, j), pct, rythmeFlotte(m.config)) > pasApres) return null;
  const r = envoyerFlotte(m, j.id, origine.id, cible.coord, 'espionnage', { sonde: n }, res(), pct);
  if (r.ok) ctx.sondees.add(cible.id);
  return r.ok && r.id !== undefined ? (m.flottes.get(r.id)?.arrivee ?? null) : null;
}

/**
 * Ses rivaux à sa portée : ceux qui l'ont attaqué (voir bots/memoire.ts), encore là, à `IA.rayonRancune`
 * systèmes au plus de sa base des raids, et qui ne le surclassent pas trop au classement militaire
 * (public). Ceux-là, il va les voir, quel que soit son profil.
 */
export function rivauxAPortee(ctx: Ctx): Rival[] {
  if (ctx.rivaux) return ctx.rivaux;
  const { m, j, bot } = ctx;
  ctx.rivaux = [];
  if (bot.rivaux.length === 0 || !actif(m, j, 'rancune')) return ctx.rivaux;
  // La rancune passe : un rival qui ne lui a plus coûté grand-chose depuis longtemps est oublié.
  bot.rivaux = bot.rivaux.filter((r) => rancune(r, m.t) >= IA.rancuneOubli * ctx.seuilRaid);
  const { g, s } = ctx.origineRaids.coord;
  let mesPoints: number | null = null;
  for (const r of bot.rivaux) {
    const rival = m.joueurs[r.joueur];
    const p = m.planetes[r.planete];
    if (!rival || rival.supprime || !p || p.detruite || p.proprietaire !== r.joueur) continue;
    if (p.coord.g !== g || Math.abs(p.coord.s - s) > IA.rayonRancune) continue;
    // Le classement militaire ne se relit que de temps en temps : il bouge lentement.
    if (r.juge === null || m.t - r.juge >= IA.rancuneJugement) {
      mesPoints ??= pointsMilitaires(m, j);
      r.juge = m.t;
      r.aPortee = pointsMilitaires(m, rival) <= IA.ecartMilitaireRival * mesPoints;
    }
    if (r.aPortee) ctx.rivaux.push(r);
  }
  return ctx.rivaux;
}

/**
 * Son objectif, s'il tient toujours : la cible existe, n'a pas changé de mains, reste attaquable, et il
 * ne la vise pas depuis trop longtemps. Sinon il l'oublie.
 */
export function objectifEnCours(ctx: Ctx): Planete | null {
  const { m, j, bot } = ctx;
  const o = bot.objectif;
  if (!o) return null;
  const cible = m.planetes[o.planete];
  // Le chasseur de reliques garde toujours en tête la relique qu'il ne peut pas encore prendre.
  const enService = actif(m, j, 'objectif') || (ctx.profil.reliques !== undefined && cible !== undefined && reliquesSur(m, cible).length > 0);
  const tient =
    enService &&
    cible !== undefined &&
    !cible.detruite &&
    cible.proprietaire === o.proprietaire &&
    m.t - o.depuis < (ctx.profil.reliques && cible !== undefined && reliquesSur(m, cible).length > 0 ? ctx.profil.reliques.dureeObjectif : IA.objectifDuree) &&
    !protege(ctx, m.joueurs[cible.proprietaire]);
  if (!tient) bot.objectif = null;
  return tient ? cible : null;
}

/**
 * Envoie des sondes sur les cibles les plus prometteuses. Renvoie l'arrivée de la dernière, ou null.
 *
 * Dans l'ordre : son objectif, quand sa flotte fait enfin le poids (ou de loin en loin) ; ses fermes
 * et ses rivaux ; puis du repérage. Comme un joueur devant la vue de la galaxie, il regarde des
 * systèmes entiers : avant, il n'y tirait qu'une planète au hasard, et passait à côté des inactifs
 * (publics) du même système.
 *
 * Sans `reperage` (un profil paisible qui n'a pas tiré l'envie de chercher des cibles) : seulement son
 * objectif et ses rivaux.
 */
export function espionner(ctx: Ctx, reperage = true): number | null {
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
  const candidats: { cible: Planete; score: number; ferme?: Ferme; rival?: Rival; objectif?: boolean }[] = [];
  const frais = (cible: Planete): boolean => {
    const connu = j.rapports.get(cible.id);
    return connu !== undefined && m.t - connu.t < IA.rapportFrais;
  };
  // Son objectif : dès que sa flotte atteint la force voulue, il retourne voir ; sinon de loin en loin.
  const objectif = objectifEnCours(ctx);
  if (objectif && bot.objectif && !vues.has(objectif.id) && !frais(objectif)) {
    const force = puissance(j, forceDeRaid(ctx.origineRaids.vaisseaux, ctx.profil.arcanes !== undefined));
    if (m.t - bot.objectif.sonde >= (force >= bot.objectif.requis ? IA.rapportFrais : IA.objectifResondage)) {
      vues.add(objectif.id);
      candidats.push({ cible: objectif, score: Infinity, objectif: true });
    }
  }
  // Ses fermes d'abord : celles qui ont eu le temps de se remplir. Il oublie celles qui ont changé
  // de mains, et celles qu'il a sondées plusieurs fois sans raid derrière.
  bot.fermes = bot.fermes.filter((f) => {
    const cible = m.planetes[f.planete];
    return cible && !cible.detruite && cible.proprietaire === f.proprietaire && f.vaines < IA.fermeVainesMax;
  });
  for (const f of reperage ? bot.fermes : []) {
    const cible = m.planetes[f.planete];
    const connu = j.rapports.get(cible.id);
    if (vues.has(cible.id) || (connu && m.t - connu.t < IA.rapportFrais) || protege(ctx, m.joueurs[cible.proprietaire])) continue;
    const attendu = attenduDeFerme(m, f);
    if (attendu < IA.fermeMur * ctx.seuilRaid) continue;
    vues.add(cible.id);
    candidats.push({ cible, score: 10 + attendu / ctx.seuilRaid, ferme: f });
  }

  // Ses rivaux : il retourne voir d'où sont parties leurs attaques, pas trop souvent.
  for (const r of rivauxAPortee(ctx)) {
    const cible = m.planetes[r.planete];
    if (vues.has(cible.id) || frais(cible) || (r.sonde !== null && m.t - r.sonde < IA.rancuneResondage) || protege(ctx, m.joueurs[r.joueur])) continue;
    vues.add(cible.id);
    candidats.push({ cible, score: 10 + rancune(r, m.t) / ctx.seuilRaid, rival: r });
  }

  // Repérage : des systèmes tirés au hasard dans le rayon, dont il note les planètes. Les
  // inactifs signalés publiquement sont les cibles préférées, comme pour un humain.
  const systemeEntier = actif(m, j, 'reperage');
  // Intérêt d'un joueur comme cible : 3 s'il est signalé inactif, 0 s'il est trop gros pour lui ou protégé, 1 sinon.
  const interets = new Map<number, number>();
  const interet = (proprietaire: Joueur): number => {
    let x = interets.get(proprietaire.id);
    if (x === undefined) {
      const inactif = inactifVisible(m, proprietaire);
      x = (!inactif && pointsDe(ctx, proprietaire) > mesPoints * profil.cibleMax) || protege(ctx, proprietaire) ? 0 : inactif ? 3 : 1;
      interets.set(proprietaire.id, x);
    }
    return x;
  };
  for (let essai = 0; reperage && essai < IA.systemesObserves; essai++) {
    const sys = s + bot.rng.entier(-profil.rayon, profil.rayon);
    const ids = m.systemes.get(cleSysteme(g, sys));
    if (!ids) continue;
    for (const id of systemeEntier ? ids : [bot.rng.choisir(ids)]) {
      const cible = m.planetes[id];
      if (cible.proprietaire === j.id || vues.has(cible.id)) continue;
      vues.add(cible.id);
      const connu = j.rapports.get(cible.id);
      if (connu && m.t - connu.t < 12 * HEURE) continue;
      const x = interet(m.joueurs[cible.proprietaire]);
      if (x === 0) continue;
      candidats.push({ cible, score: (x * bot.rng.entre(0.5, 1.5)) / (1 + Math.abs(sys - s) / 10) });
    }
  }
  candidats.sort((a, b) => b.score - a.score);

  let derniereArrivee: number | null = null;
  for (const { cible, ferme, rival, objectif: vise } of candidats) {
    if (libres <= 0 || sondes < parCible) break;
    const r = envoyerFlotte(m, j.id, origine.id, cible.coord, 'espionnage', { sonde: parCible });
    if (!r.ok || r.id === undefined) break;
    if (vise && bot.objectif) bot.objectif.sonde = m.t;
    if (rival) {
      rival.sonde = m.t;
      m.stats.sondesRivaux++;
    }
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

/** Les voit-il dans toutes les galaxies ? Le chasseur toujours, les autres avec `reliquesPartout`. */
export function reliquesPartout(ctx: Ctx): boolean {
  return ctx.profil.reliques?.toutesGalaxies === true || actif(ctx.m, ctx.j, 'reliquesPartout');
}

/** Planètes qui portent une relique qu'il n'a pas, à sa portée (leur position est publique) : voir `reliquesPartout`. */
export function reliquesEnVue(ctx: Ctx): Planete[] {
  const { m, j } = ctx;
  const { g, s } = ctx.origineRaids.coord;
  const partout = reliquesPartout(ctx);
  const vues = new Set<Planete>();
  for (const r of RESSOURCES) {
    const id = m.reliques[r];
    if (id === null) continue;
    const p = m.planetes[id];
    const aPortee = partout || (p.coord.g === g && Math.abs(p.coord.s - s) <= IA.rayonRelique);
    if (!p.detruite && p.proprietaire !== j.id && aPortee) vues.add(p);
  }
  return [...vues];
}

/**
 * Ce que vaudraient pour lui les reliques de cette planète : le surcroît de production qu'elles
 * lui donneraient (bonus complet compris, s'il les avait alors toutes), sur IA.attraitRelique jours.
 */
export function valeurReliques(ctx: Ctx, cible: Planete): number {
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
  return Math.max(IA.reliqueMin * ctx.seuilRaid * sur.length, v * IA.attraitRelique) * (ctx.profil.reliques?.attrait ?? 1);
}

/**
 * Sonde la plus proche des planètes à relique à sa portée (voir `reliquesEnVue`) : tous les bots les
 * convoitent, quel que soit leur profil. Pas celles dont le détenteur le surclasse au classement
 * militaire (IA.ecartMilitaireRelique). Une par réveil, et pas tant que son dernier rapport sert
 * encore pour un raid, ni, s'il la montrait hors de portée de sa flotte, avant IA.reliqueHorsDePortee.
 * Le raid suit à un réveil où le rapport est encore frais (voir `piller`) : il ne reste pas connecté
 * pour l'attendre, sinon il enchaînerait les sondes d'une relique à l'autre.
 */
export function viserReliques(ctx: Ctx): void {
  const { m, j } = ctx;
  const cibles = reliquesEnVue(ctx);
  if (cibles.length === 0) return;
  const base = ctx.origineRaids;
  const force = puissance(j, forceDeRaid(base.vaisseaux, ctx.profil.arcanes !== undefined));
  const mesPoints = pointsMilitaires(m, j);
  const chasse = ctx.profil.reliques;
  // La plus proche : en systèmes dans sa galaxie ; pour qui va partout, en distance de vol.
  const partout = reliquesPartout(ctx);
  const eloignement = (p: Planete): number => (partout ? distance(base.coord, p.coord) : Math.abs(p.coord.s - base.coord.s));
  let choix: Planete | null = null;
  for (const cible of cibles) {
    if (ctx.sondees.has(cible.id)) continue;
    // Le classement militaire est public : il compte ses flottes en vol, que l'on ne compte ici d'aucun côté.
    if (pointsMilitaires(m, m.joueurs[cible.proprietaire]) > (chasse?.ecartMilitaire ?? IA.ecartMilitaireRelique) * mesPoints) continue;
    const connu = j.rapports.get(cible.id);
    if (connu && connu.proprietaire === cible.proprietaire) {
      const age = m.t - connu.t;
      if (age < IA.reliqueResondage) continue;
      const horsDePortee =
        connu.vaisseaux !== undefined && connu.defenses !== undefined && ctx.profil.marge * puissance(j, connu.vaisseaux, connu.defenses, connu.dome ?? 0) > force;
      if (horsDePortee && age < IA.reliqueHorsDePortee) continue;
    }
    const cle = cleCoord(cible.coord);
    if (ctx.miennes.some((f) => !f.enRetour && cleCoord(f.cible) === cle)) continue; // sondes ou attaque déjà en route
    if (!choix || eloignement(cible) < eloignement(choix)) choix = cible;
  }
  if (choix && sonder(ctx, choix, m.t) !== null) m.stats.sondesReliques++;
}

/**
 * Retient une cible pillée avec profit (ou met à jour une ferme connue) : la date
 * de l'attaque, le butin attendu, et sa production si le rapport montre ses mines.
 * Il garde les plus intéressantes.
 */
export function noterFerme(ctx: Ctx, cible: Planete, r: Rapport, butin: number, t: number): void {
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
  bot.fermes = [...bot.fermes.filter((f) => f !== ancienne), ferme].sort((a, b) => rendementFerme(b) - rendementFerme(a)).slice(0, IA.fermesMax);
}

/** Ce qu'une ferme rapporte par heure : sa production pillable, sinon son butin sur le temps qu'il met à revenir. */
function rendementFerme(f: Ferme): number {
  return f.production > 0 ? f.production * REGLES.tauxPillage : f.butin / (IA.fermeRemplissage / HEURE);
}

/** Butin qu'une ferme devrait offrir maintenant (0 si le dernier passage est trop récent). */
function attenduDeFerme(m: Monde, f: Ferme): number {
  const dt = m.t - f.t;
  if (dt < IA.fermeDelai) return 0;
  return f.production > 0 ? rendementFerme(f) * (dt / HEURE) : f.butin * Math.min(1, dt / IA.fermeRemplissage);
}
