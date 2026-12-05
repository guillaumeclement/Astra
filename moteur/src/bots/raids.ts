/**
 * Raids des bots : choix de la cible et de la flotte engagée, troupes et mages embarqués, recycleurs,
 * rassemblement de la flotte sur la base des raids, frappes de missiles.
 */
import { rythmeEco, rythmeFlotte } from '../temps.ts';
import { DEFENSES, FRAPPES, MAGIE, MISSILES, REGLES, URANIUM, VAISSEAUX, VALEUR, res, type IdUnite, type IdVaisseau, type Res } from '../contenu.ts';
import { envoyerFlotte, lancerMissiles, porteeMissiles, sauterPortail } from '../commandes.ts';
import { puissance } from '../combat.ts';
import { simulerCombat } from '../simulateur.ts';
import { reliquesSur } from '../reliques.ts';
import {
  absorberMissiles,
  ajouterDebrisDe,
  capaciteCargo,
  capaciteLibre,
  capaciteSiphon,
  encombrement,
  entrees,
  hackersDe,
  nbUnites,
  pillable,
  sommeCouts,
  total,
  uraniumMunitions,
  valeur,
} from '../economie.ts';
import { consommation, distance, dureeVol, vitesseFlotte } from '../galaxie.ts';
import { cleCoord, coordDeCle, maxFlottes } from '../monde.ts';
import { IA, actif } from './reglages.ts';
import { type Ctx, TRANSPORTEURS, combattantAuSol, flotteDeCombat, forceDeRaid, hackersPourSurclasser, meilleurePlanete, noterBesoin, protege, suitLaFlotte, transporteursPour } from './contexte.ts';
import { siloAPortee } from './unites.ts';
import { noterFerme, rivauxAPortee, sonder, valeurReliques, vitessePourArriverApres } from './reperage.ts';
import { prixDe } from './marche.ts';
import { limiteSaut, unitesSousValeur } from './portails.ts';
import type { Coord, Joueur, Missiles, Planete, Rapport, Vaisseaux } from '../types.ts';

/** Débris que laisseraient ces unités mobiles détruites (les défenses n'en laissent pas). */
function debrisDe(v: Vaisseaux): Res {
  const d = res();
  for (const [id, n] of entrees(v)) ajouterDebrisDe(d, VAISSEAUX[id].cout, n);
  return d;
}

/** Un raid envisagé sur une cible espionnée. */
interface Raid {
  rapport: Rapport;
  cible: Planete;
  envoi: Vaisseaux;
  munitions: boolean;
  /** Gain attendu rapporté à la distance : les raids se classent ainsi. */
  score: number;
  debris: Res | null;
  chasse: boolean;
  /** Butin attendu (valeur). */
  butin: number;
  partiel: boolean;
  /** Cible défendue : un bot qui simule vérifie le combat avant de partir. */
  defendue: boolean;
  /** La marge de son profil l'écartait : seule une simulation favorable le lance. */
  ose: boolean;
  /** Hydrogène du trajet. */
  carburant: number;
  /** Ce que le raid rapporte ou coûte quel que soit le combat : le piratage, moins le trajet et les munitions. */
  fixe: number;
  relique: number;
  /** Le butin pris à un rival compte davantage (1 sinon). */
  revanche: number;
}

/** Un adversaire dont on ne connaît que les recherches (lues dans un rapport) : le combat ne lit qu'elles. */
function adversaireDe(recherches: Joueur['recherches']): Joueur {
  return { recherches } as unknown as Joueur;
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
 *
 * Un bot soigneux (trait militaire) simule le combat avant d'attaquer une cible
 * défendue, comme un joueur avec le simulateur (voir `verifierRaid`). L'estimation
 * rapide, √(feu × endurance), ne voit ni le tir rapide ni la magie : elle envoyait
 * des flottes se faire envoûter, et en retenait d'autres qui auraient gagné.
 * - Il lit les technologies adverses dans le rapport quand elles y sont.
 * - Il envisage aussi les cibles que la marge de son profil écartait, dès que
 *   le rapport de force atteint `IA.margeAvantSimulation`.
 * - Si la part de flotte prévue ne suffit pas, il simule avec toute sa flotte.
 * - Si la simulation dit non, il laisse ce rapport tant que sa flotte n'a pas grossi.
 *
 * La meilleure cible qui reste hors de sa portée devient son objectif (voir `convoiter`).
 */
export function piller(ctx: Ctx, retenues: ReadonlySet<number>): void {
  const { m, j, bot, profil } = ctx;
  let libres = maxFlottes(j) - j.flottesEnVol;
  if (libres <= 0 || j.rapports.size === 0) return;
  const origine = ctx.origineRaids;
  if (retenues.has(origine.id)) return;
  const hackers = hackersDe(m, j);
  const seuil = ctx.seuilRaid;
  const soutes = j.recherches.soutes;
  // Un bot compétent n'engage contre une cible défendue que la force qu'il lui faut : le reste peut en viser une autre.
  const partage = ctx.traits.militaire > IA.competencePatiente;
  const simule = actif(m, j, 'simulation') && ctx.traits.militaire > IA.competenceSimulation;
  // Un profil paisible prudent s'en tient à la marge de son profil : la simulation ne lui sert qu'à renoncer.
  const audacieux = profil.agressivite >= 0.3 || !actif(m, j, 'prudence');
  const rivaux = new Set(rivauxAPortee(ctx).map((r) => r.joueur));
  // Le plus gros raid remis faute d'hydrogène : la base en fait venir (voir `approvisionner`).
  let carburantVoulu = 0;
  // La meilleure cible encore trop forte pour sa flotte : elle peut devenir son objectif.
  let convoitee: { cible: Planete; besoin: number; attrait: number } | null = null;

  // Munitions à l'uranium : +20 % d'attaque, soit environ +10 % de puissance estimée.
  const munissable = j.recherches.armement >= URANIUM.armementMunitions;
  // L'arcaniste engage la plus grande part de ses mages : ils sont sa flotte.
  const partEnRaid = profil.arcanes?.partEnRaid ?? IA.partTroupesEnRaid;
  const auSol = profil.arcanes !== undefined;
  // Le chasseur de reliques laisse une garde sur sa base quand elle porte une relique.
  const partMax = profil.reliques && reliquesSur(m, origine).length > 0 ? 1 - profil.reliques.gardeRelique : 1;
  for (let raid = 0; raid < 3 && libres > 0; raid++) {
    const combat = flotteDeCombat(origine.vaisseaux);
    // La force qu'il se connaît : pour un arcaniste, ses combattants au sol en font partie (ils embarquent : voir `embarquerTroupes`).
    const force = auSol ? puissance(j, forceDeRaid(origine.vaisseaux, true)) : puissance(j, combat);
    // Recycleurs prêts à suivre l'attaque, s'il reste un créneau pour eux.
    const recycleurs = libres >= 2 ? (origine.vaisseaux.recycleur ?? 0) : 0;
    const capaciteRecycleurs = capaciteCargo({ recycleur: recycleurs }, soutes);

    /** Le raid que ce rapport permet (avec toute la flotte de combat si `entier`), ou null. */
    const evaluer = (r: Rapport, entier: boolean): Raid | null => {
      if (r.exploite || !r.vaisseaux || !r.defenses || m.t - r.t > IA.rapportFrais) return null;
      const cible = m.planetes[r.planete];
      if (cible.proprietaire !== r.proprietaire) return null;
      // Passée sous la protection des débutants depuis le rapport : l'envoi serait refusé.
      if (protege(ctx, m.joueurs[cible.proprietaire])) return null;
      const dist = distance(origine.coord, cible.coord);
      const pirate = profil.corruption?.pirate !== false && hackers >= hackersPourSurclasser(j, r) ? r.ressources.credits * REGLES.tauxPiratage * VALEUR.credits : 0;
      // Les technologies adverses : celles du rapport pour qui simule, sinon estimées égales aux siennes.
      const risque = puissance(simule && r.recherches ? adversaireDe(r.recherches) : j, r.vaisseaux, r.defenses, r.dome ?? 0);
      const requis = profil.marge * risque;
      // Une simulation a déjà dit non à ce rapport, et sa flotte n'a pas grossi depuis : pas de combat.
      const refuse = r.ecarte !== undefined && force <= 1.1 * r.ecarte;
      // Avec une simulation pour trancher, un rapport de force plus serré suffit à envisager le raid.
      const besoin = simule && audacieux ? Math.min(requis, IA.margeAvantSimulation * risque) : requis;
      const butin = pillable(r.ressources);
      // Ses reliques passent au vainqueur : il les convoite (voir `valeurReliques`).
      const relique = valeurReliques(ctx, cible);
      // La part de la flotte de combat engagée (la puissance est proportionnelle au nombre d'unités).
      const part = !entier && partage && risque > 0 ? Math.min(partMax, (IA.surplusRaid * requis) / Math.max(1, force)) : partMax;
      const engagee = part < 1 ? fraction(combat, part) : combat;
      const forceEngagee = part < 1 || auSol ? puissance(j, engagee) : force;
      const forceMunie = forceEngagee * Math.sqrt(1 + URANIUM.bonusMunitions);
      // Contre une cible défendue, des troupes embarquent si elles servent (voir `embarquerTroupes`) : elles comptent dans la force.
      const troupes =
        risque > 0 ?
          embarquerTroupes(origine.vaisseaux, engagee, r, total(butin), (munissable ? forceMunie : forceEngagee) >= requis, j.recherches.soutes, partEnRaid)
        : {};
      const assaut = nbUnites(troupes) > 0 ? { ...engagee, ...troupes } : engagee;
      const forceAssaut = assaut === engagee ? forceEngagee : puissance(j, assaut);
      const forceUtile = munissable ? forceAssaut * Math.sqrt(1 + URANIUM.bonusMunitions) : forceAssaut;
      const revanche = rivaux.has(cible.proprietaire) ? 1 + IA.rancuneBonus : 1;
      let envoi: Vaisseaux | null = null;
      let munitions = false;
      let gain = -Infinity;
      let pille = 0;
      let partiel = false;
      let debris: Res | null = null;
      let chasse = false;
      let defendue = false;
      let fixe = 0;
      if (risque === 0 || (!refuse && forceUtile >= besoin)) {
        envoi = composerRaid(origine.vaisseaux, assaut, total(butin), risque > 0, soutes, auSol);
        // Rien à emporter ni personne en position : un seul vaisseau suffit à prendre la relique.
        if (!envoi && relique > 0 && risque === 0) envoi = porteur(origine.vaisseaux);
        partiel = part < 1;
        if (envoi && risque > 0) embarquerMages(envoi, origine.vaisseaux, r, total(butin), soutes, j.recherches.arcanes, actif(m, j, 'illusionnistes'));
        // Le butin que les soutes n'emportent pas : des siphonneurs l'envoient.
        if (envoi && actif(m, j, 'siphonneurs')) embarquerSiphonneurs(envoi, origine.vaisseaux, total(butin), soutes, j.recherches.arcanes);
        // Des maîtres pour l'aura, dans la place qui reste.
        if (envoi && actif(m, j, 'aura')) embarquerMaitres(envoi, origine.vaisseaux, total(butin), soutes, j.recherches.arcanes);
        if (envoi) {
          // Contre une cible défendue, munitions si l'uranium ne manque pas (indispensables si la marge est juste).
          const uranium = uraniumMunitions(envoi);
          munitions = munissable && risque > 0 && origine.stock.uranium >= 2 * uranium;
          if (risque > 0 && forceAssaut < besoin && !munitions) envoi = null;
          else {
            const emporte = Math.min(1, (capaciteLibre(envoi, soutes) + capaciteSiphon(envoi, j.recherches.arcanes)) / Math.max(1, total(butin)));
            // La flotte adverse en position est détruite : ses débris, autant que les recycleurs en emportent.
            const d = capaciteRecycleurs > 0 ? debrisDe(r.vaisseaux) : res();
            const recycle = valeur(d) * Math.min(1, capaciteRecycleurs / Math.max(1, total(d)));
            if (recycle > 0) debris = d;
            chasse = recycle > valeur(butin) * emporte;
            pille = valeur(butin) * emporte;
            defendue = risque > 0;
            fixe = pirate - consommation(envoi, dist, 1) * VALEUR.hydrogene - (munitions ? uranium * prixDe(m, 'uranium') : 0);
            gain = pille * revanche + recycle + relique + fixe;
          }
        }
      }
      // Trop forte pour sa flotte, mais elle vaudrait le coup : il s'en souviendra (voir `convoiter`).
      if (!envoi && risque > 0) convoiter(cible, refuse ? Math.max(besoin, 1.5 * (r.ecarte ?? 0)) : besoin, force, valeur(butin) * revanche + relique + pirate, dist);
      if (!envoi && pirate > 0) {
        envoi = porteur(origine.vaisseaux);
        munitions = false;
        pille = 0;
        partiel = false;
        if (envoi) gain = pirate - valeur(sommeCouts(envoi, VAISSEAUX)) - consommation(envoi, dist, 1) * VALEUR.hydrogene;
      }
      if (!envoi || gain < seuil) return null;
      // Sa flotte, partie nous attaquer, serait rentrée avant le raid.
      const retour = ctx.retoursHostiles.get(cible.id);
      if (retour !== undefined && m.t + dureeVol(dist, vitesseFlotte(envoi, j), 1, rythmeFlotte(m.config)) >= retour - IA.margeArrivee) return null;
      return {
        rapport: r,
        cible,
        envoi,
        munitions,
        score: gain / Math.sqrt(dist),
        debris,
        chasse,
        butin: pille,
        partiel,
        defendue,
        ose: defendue && forceUtile < requis,
        carburant: consommation(envoi, dist, 1),
        fixe,
        relique,
        revanche,
      };
    };

    /**
     * Retient la cible la plus attirante parmi celles que sa flotte ne peut pas encore battre, s'il ne
     * lui manque pas trop de force. Seuls les profils offensifs s'arment pour une cible ; tous, pour une relique.
     */
    function convoiter(cible: Planete, besoin: number, force: number, gain: number, dist: number): void {
      if (profil.agressivite < 0.3 && reliquesSur(m, cible).length === 0) return;
      // Le chasseur de reliques vise plus haut : il s'armera le temps qu'il faut.
      const ecart = profil.reliques && reliquesSur(m, cible).length > 0 ? profil.reliques.ecartObjectif : IA.objectifEcart;
      if (gain < IA.objectifGain * seuil || besoin > ecart * Math.max(1, force)) return;
      const attrait = gain / Math.sqrt(dist);
      if (!convoitee || attrait > convoitee.attrait) convoitee = { cible, besoin, attrait };
    }

    const candidats: Raid[] = [];
    let sansCarburant: Raid | null = null;
    for (const r of j.rapports.values()) {
      const c = evaluer(r, false);
      if (!c) continue;
      // Pas assez d'hydrogène pour le trajet : le raid attend qu'il en arrive.
      if (c.carburant > origine.stock.hydrogene) {
        if (!sansCarburant || c.score > sansCarburant.score) sansCarburant = c;
      } else candidats.push(c);
    }
    // Le meilleur d'abord (à égalité, le premier rapport reçu).
    candidats.sort((a, b) => b.score - a.score);

    let choix: Raid | null = null;
    for (const c of candidats) {
      if (!simule || !c.defendue) {
        choix = c;
        break;
      }
      // Son compte de simulations est épuisé : il s'en tient à l'estimation rapide et à la marge de son profil.
      if (ctx.simulations >= IA.simulationsParReveil) {
        if (c.ose) continue;
        choix = c;
        break;
      }
      if (verifierRaid(ctx, c, capaciteRecycleurs)) {
        choix = c;
        break;
      }
      // La part de flotte prévue ne suffit pas : avec toute la flotte ?
      if (c.partiel && ctx.simulations < IA.simulationsParReveil) {
        const entier = evaluer(c.rapport, true);
        if (entier && entier.carburant <= origine.stock.hydrogene && verifierRaid(ctx, entier, capaciteRecycleurs)) {
          choix = entier;
          break;
        }
      }
      c.rapport.ecarte = force;
      m.stats.raidsEcartes++;
      convoiter(c.cible, 1.5 * force, force, c.butin * c.revanche + c.relique, distance(origine.coord, c.cible.coord));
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
    if (choix.ose) m.stats.raidsOses++;
    if (bot.objectif?.planete === choix.cible.id) {
      bot.objectif = null;
      m.stats.objectifsAttaques++;
    }
    noterFerme(ctx, choix.cible, choix.rapport, choix.butin, arrivee);
    if (choix.debris && suivreAvecRecycleurs(ctx, origine, choix.cible.coord, choix.debris, arrivee)) libres--;
  }
  // Le meilleur raid attend son hydrogène : de quoi le faire deux fois, envoyé par les autres planètes.
  if (carburantVoulu > 0) {
    m.stats.raidsSansCarburant++;
    noterBesoin(ctx, origine, 'hydrogene', 2 * carburantVoulu - origine.stock.hydrogene);
  }
  viser(ctx, convoitee);
}

/**
 * Objectif : la cible la plus attirante que sa flotte ne peut pas encore battre. Il la garde en tête
 * d'un réveil à l'autre (`bot.objectif`), arme sa flotte plus vite pour elle (`IA.objectifEffort`),
 * et retourne la voir quand il a la force voulue (voir `espionner`). Il y renonce après
 * `IA.objectifDuree`, ou si elle change de mains ; l'attaque lancée, il passe à autre chose. Avant,
 * chaque réveil repartait de zéro : une cible trop forte était simplement oubliée.
 */
function viser(ctx: Ctx, convoitee: { cible: Planete; besoin: number } | null): void {
  const { m, j, bot } = ctx;
  if (!convoitee) return;
  // Le chasseur de reliques garde toujours en tête la relique qu'il ne peut pas encore prendre.
  if (!actif(m, j, 'objectif') && !(ctx.profil.reliques && reliquesSur(m, convoitee.cible).length > 0)) return;
  const { cible, besoin } = convoitee;
  // Il a déjà un objectif : il s'y tient, et met seulement à jour la force qu'il lui faut.
  if (bot.objectif) {
    if (bot.objectif.planete === cible.id) bot.objectif.requis = besoin;
    return;
  }
  bot.objectif = { planete: cible.id, proprietaire: cible.proprietaire, depuis: m.t, requis: besoin, sonde: m.t };
  m.stats.objectifs++;
}

/**
 * Simule le raid avec ce que le rapport montre (vaisseaux en position, défenses, dômes, stock, et
 * recherches si elles y sont : sinon les siennes), comme un joueur avec le simulateur. Il part s'il
 * gagne presque à coup sûr (`IA.victoireMin`) et si le gain, pertes déduites, vaut encore le
 * déplacement. Une perte pèse d'autant plus que son profil est prudent : sa valeur chez un raideur
 * (marge 2), le triple chez une tortue (marge 6). Le raid retenu prend le butin et les débris simulés.
 */
function verifierRaid(ctx: Ctx, c: Raid, capaciteRecycleurs: number): boolean {
  const { m, j } = ctx;
  const r = c.rapport;
  ctx.simulations++;
  m.stats.simulations++;
  const s = simulerCombat({
    attaquant: { tech: j.recherches, vaisseaux: c.envoi, hackers: 0, munitions: c.munitions },
    defenseur: { tech: r.recherches ?? j.recherches, vaisseaux: r.vaisseaux ?? {}, defenses: r.defenses ?? {}, dome: r.dome ?? 0, ressources: r.ressources, hackers: 0 },
    simulations: IA.tiragesSimulation,
    graine: graineSimulation(m.t, j.id, c.cible.id),
  });
  if (s.issues.attaquant < IA.victoireMin) return false;
  const butin = valeur(s.butin);
  const recycle = capaciteRecycleurs > 0 ? valeur(s.debris) * Math.min(1, capaciteRecycleurs / Math.max(1, total(s.debris))) : 0;
  const gain = butin * c.revanche + recycle + c.relique * s.issues.attaquant + c.fixe - (ctx.profil.marge / IA.margeNeutre) * s.pertes.attaquant;
  if (gain < ctx.seuilRaid) return false;
  c.butin = butin;
  c.debris = recycle > 0 ? s.debris : null;
  c.chasse = recycle > butin;
  return true;
}

/** Graine des tirages d'une simulation : elle ne dépend que de la date et des deux camps, pas des dés du monde. */
export function graineSimulation(t: number, joueur: number, planete: number): number {
  return (Math.floor(t) ^ Math.imul(joueur + 1, 0x9e3779b1) ^ Math.imul(planete + 1, 0x85ebca6b)) >>> 0;
}

/** Ces unités, chaque type réduit à cette part (arrondie au-dessus). */
export function fraction(v: Vaisseaux, part: number): Vaisseaux {
  const out: Vaisseaux = {};
  for (const [id, n] of entrees(v)) out[id] = Math.min(n, Math.ceil(n * part));
  return out;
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
  const pct = vitessePourArriverApres(ctx, origine, cible, envoi, arriveeAttaque + IA.margeArrivee);
  if (pct === null || !envoyerFlotte(m, j.id, origine.id, cible, 'recyclage', envoi, res(), pct).ok) return false;
  ctx.recyclagesVises.add(cleCoord(cible));
  m.stats.recyclagesSuivis++;
  return true;
}

/**
 * Cible défendue : toute la flotte de combat part, avec les troupes choisies.
 * Dans tous les cas, on ajoute assez de soute pour le butin, en plus de la place prise par les troupes.
 * `auSol` (arcanistes) : ses mages n'ont pas de vaisseaux de combat pour les porter ; les transporteurs
 * ajoutés les emportent d'abord, puis le butin.
 */
export function composerRaid(dispo: Vaisseaux, combat: Vaisseaux, butin: number, defendue: boolean, soutes: number, auSol = false): Vaisseaux | null {
  const envoi: Vaisseaux = defendue ? { ...combat } : {};
  let soute = auSol ? capaciteCargo(envoi, soutes) - encombrement(envoi) : capaciteLibre(envoi, soutes);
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
  // Pas assez de transporteurs pour ses mages : pas de raid.
  if (auSol && soute < 0) return null;
  return nbUnites(envoi) > 0 ? envoi : null;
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
export function embarquerTroupes(dispo: Vaisseaux, combat: Vaisseaux, r: Rapport, butin: number, flotteSuffit: boolean, soutes: number, part: number): Vaisseaux {
  const adverses: Partial<Record<IdUnite, number>> = { ...r.vaisseaux, ...r.defenses };
  const auSol = nbUnites(r.defenses ?? {}) > 0 || entrees(r.vaisseaux ?? {}).some(([id]) => VAISSEAUX[id].terrestre);
  if (flotteSuffit && !auSol) return {};
  const transport: Vaisseaux = { ...combat };
  for (const id of TRANSPORTEURS) transport[id] = (transport[id] ?? 0) + (dispo[id] ?? 0);
  let place = capaciteCargo(transport, soutes) - (flotteSuffit ? butin : 0);
  const candidats = entrees(dispo)
    .filter(([id]) => combattantAuSol(id))
    .map(([id, n]) => ({ id, n: Math.floor(n * part), utilite: utiliteContre(id, adverses, Math.floor(n * part)) }))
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
 * rapporte de moins en moins par mage (voir `outils/mages.ts`). Enfin, si
 * `illusionnistes`, des illusionnistes contre une cible qui a des unités
 * armées en position (les défenses ne visent pas leurs leurres) : la moitié
 * de ceux de la planète au plus, jusqu'à un sixième de la valeur de l'envoi.
 * Les maîtres restent : ils forment les suivants (sauf ceux de l'aura : voir `embarquerMaitres`).
 */
export function embarquerMages(envoi: Vaisseaux, dispo: Vaisseaux, r: Rapport, butin: number, soutes: number, arcanes: number, illusionnistes = false): void {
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
          Math.floor((dispo.mageDefensif ?? 0) * IA.partTroupesEnRaid),
          Math.floor(valeur(sommeCouts(envoi, VAISSEAUX)) / 3 / valeur(VAISSEAUX.mageDefensif.cout)),
        ),
    ],
    [
      'illusionniste',
      () =>
        illusionnistes && entrees(adverses).some(([id]) => VAISSEAUX[id].attaque > 0 || VAISSEAUX[id].degatsMagiques) ?
          Math.min(Math.floor((dispo.illusionniste ?? 0) * IA.partTroupesEnRaid), Math.floor(valeur(sommeCouts(envoi, VAISSEAUX)) / 6 / valeur(VAISSEAUX.illusionniste.cout)))
        : 0,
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

/**
 * Des siphonneurs embarquent pour le butin que les soutes de l'envoi n'emportent pas : juste assez pour ce qui
 * manque (chacun prend sa place en soute), autant que l'envoi peut en porter. Ils envoient leur part sur la
 * planète de départ après la victoire (voir `piller` dans flottes.ts).
 */
export function embarquerSiphonneurs(envoi: Vaisseaux, dispo: Vaisseaux, butin: number, soutes: number, arcanes: number): void {
  const presents = dispo.siphonneur ?? 0;
  if (presents === 0) return;
  const parSiphonneur = capaciteSiphon({ siphonneur: 1 }, arcanes);
  const place = VAISSEAUX.siphonneur.encombrement ?? 0;
  const manque = butin - capaciteLibre(envoi, soutes);
  if (manque <= 0 || parSiphonneur <= place) return;
  const libre = capaciteCargo(envoi, soutes) - encombrement(envoi);
  const n = Math.min(presents, Math.ceil(manque / (parSiphonneur - place)), place > 0 ? Math.floor(libre / place) : presents);
  if (n > 0) envoi.siphonneur = n;
}

/**
 * Aura : des maîtres embarquent pour les lanceurs de sorts de l'envoi, un pour `MAGIE.lanceursParMaitre`,
 * `IA.partMaitresEnRaid` de ceux de la planète au plus (les autres continuent de former), dans la place que le
 * butin laisse. Les siphonneurs, qui restent à bord, ne comptent pas. Sans Maîtrise des arcanes, l'aura est nulle.
 */
export function embarquerMaitres(envoi: Vaisseaux, dispo: Vaisseaux, butin: number, soutes: number, arcanes: number): void {
  if (arcanes <= 0) return;
  let lanceurs = 0;
  for (const [id, n] of entrees(envoi)) if (VAISSEAUX[id].sort && VAISSEAUX[id].sort !== 'siphon') lanceurs += n;
  if (lanceurs === 0) return;
  const parMaitre = VAISSEAUX.maitreMagicien.encombrement ?? 0;
  const place = capaciteCargo(envoi, soutes) - encombrement(envoi) - butin;
  const n = Math.min(Math.floor((dispo.maitreMagicien ?? 0) * IA.partMaitresEnRaid), Math.ceil(lanceurs / MAGIE.lanceursParMaitre), parMaitre > 0 ? Math.floor(place / parMaitre) : 0);
  if (n > 0) envoi.maitreMagicien = n;
}

/** L'unité la moins chère capable de voler seule : elle porte un piratage, quitte à ne pas revenir. */
function porteur(dispo: Vaisseaux): Vaisseaux | null {
  let choix: IdVaisseau | null = null;
  for (const [id] of entrees(dispo)) {
    const def = VAISSEAUX[id];
    if (def.terrestre || id === 'colonisateur' || def.vitesse < IA.vitesseMinRaid) continue;
    if (!choix || valeur(def.cout) < valeur(VAISSEAUX[choix].cout)) choix = id;
  }
  return choix ? { [choix]: 1 } : null;
}

/**
 * Ramasse les champs de débris des combats où il était (attaquant ou défenseur), les plus
 * récents d'abord, sauf ceux vers lesquels ses recycleurs sont déjà en route.
 */
export function recycler(ctx: Ctx): void {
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
    if (!champ || total(champ) < IA.champMin || ctx.recyclagesVises.has(cle)) continue;
    if (envois >= IA.recyclagesMax || dispo === 0 || j.flottesEnVol >= maxFlottes(j)) {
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

/**
 * Les profils offensifs rassemblent leur flotte de combat (et leurs recycleurs) sur leur base
 * des raids, comme un joueur : sinon les vaisseaux achetés sur les colonies n'en partaient jamais,
 * et 19 à 44 % de leur flotte de combat dormait sur des planètes qui ne raident pas. Les
 * transporteurs restent : ils servent aux envois entre planètes. Un bot peu compétent laisse sa
 * flotte où elle est, et une planète menacée garde la sienne.
 */
export function rassemblerFlotte(ctx: Ctx): void {
  const { m, j, profil, planetes } = ctx;
  if (profil.agressivite < 0.3 || ctx.traits.militaire <= IA.competencePatiente || planetes.length < 2) return;
  const base = ctx.origineRaids;
  const seuil = Math.max(IA.rassemblementMinValeur, IA.rassemblementPartMin * (ctx.flotteRattachee.get(base.id) ?? 0));
  let envois = 0;
  // Un saut de portail ne prend pas de créneau de flotte.
  const portails = actif(m, j, 'portail');
  for (const p of planetes) {
    // Un créneau reste libre pour les raids du prochain réveil.
    const plein = envois >= IA.envoisMax || maxFlottes(j) - j.flottesEnVol <= 1;
    if (plein && !portails) return;
    if (p === base || ctx.menaces.has(p.id)) continue;
    const envoi = flotteDeCombat(p.vaisseaux);
    if (p.vaisseaux.recycleur) envoi.recycleur = p.vaisseaux.recycleur;
    // L'arcaniste réunit aussi ses mages de combat : les transporteurs de la planète en emportent ce qu'ils peuvent,
    // et restent à la base, où les raids en ont besoin.
    if (profil.arcanes) {
      const soutes = j.recherches.soutes;
      const mages: Vaisseaux = {};
      for (const [id, n] of entrees(p.vaisseaux)) if (combattantAuSol(id) || suitLaFlotte(id)) mages[id] = n;
      const porteurs = transporteursPour(p.vaisseaux, encombrement(mages) - capaciteCargo(envoi, soutes), soutes);
      let place = capaciteCargo(envoi, soutes) + capaciteCargo(porteurs, soutes);
      for (const [id, n] of entrees(mages)) {
        const parUnite = VAISSEAUX[id].encombrement ?? 1;
        const k = Math.min(n, Math.floor(place / parUnite));
        if (k <= 0) continue;
        envoi[id] = k;
        place -= k * parUnite;
      }
      if (nbUnites(porteurs) > 0 && entrees(envoi).some(([id]) => combattantAuSol(id) || suitLaFlotte(id))) Object.assign(envoi, porteurs);
    }
    const v = valeur(sommeCouts(envoi, VAISSEAUX));
    if (v < seuil) continue;
    // Par le portail, s'il est prêt : ce que sa capacité laisse passer, les plus gros vaisseaux d'abord.
    const limite = limiteSaut(ctx, p, base);
    if (limite > 0) {
      const saut = limite >= v ? envoi : unitesSousValeur(envoi, limite);
      if (valeur(sommeCouts(saut, VAISSEAUX)) >= seuil && sauterPortail(m, j.id, p.id, base.id, saut).ok) {
        m.stats.rassemblements++;
        continue;
      }
    }
    if (plein) continue;
    if (consommation(envoi, distance(p.coord, base.coord), 1) * VALEUR.hydrogene > v * IA.rassemblementCarburantMax) continue;
    if (!envoyerFlotte(m, j.id, p.id, base.coord, 'stationnement', envoi).ok) continue;
    envois++;
    m.stats.rassemblements++;
  }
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
export function frapperDefenses(ctx: Ctx): number | null {
  const { m, j } = ctx;
  if (j.recherches.ogives < 1) return null;
  let sondes: number | null = null;
  const portee = porteeMissiles(j);
  // Bouclier de la cible à l'instant présent, estimé d'après le rapport (recharge comprise).
  const bouclierEstime = (r: Rapport): number => {
    const b = r.bouclierNucleaire ?? { valeur: 0, max: 0 };
    return Math.min(b.max, b.valeur + (b.max * FRAPPES.rechargeParHeure * rythmeEco(m.config) * (m.t - r.t)) / 3600);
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
      if (r.exploite || !r.defenses || m.t - r.t > IA.rapportFrais) continue;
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
    const arrivee = sonder(ctx, cible, impact + IA.margeArrivee);
    if (arrivee === null) continue;
    m.stats.sondagesApresFrappe++;
    sondes = Math.max(sondes ?? 0, arrivee);
  }
  return sondes;
}
