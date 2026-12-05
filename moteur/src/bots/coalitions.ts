/**
 * Coalitions des bots (règles : coalition.ts). Contre le détenteur d'une relique qu'aucun ne bat seul, ils
 * réunissent leurs flottes :
 *
 * - Appel : un bot qui a un motif et voit une relique hors de sa portée (détenteur qui le surclasse au
 *   classement militaire, ou rapport qui montre la planète trop forte pour sa flotte) ouvre un appel, si
 *   le détenteur est installé (il garde la relique depuis `IA.coalitionRegne`, divisé par le nombre de
 *   reliques qu'il détient).
 * - Ralliement : à leur réveil, ceux qui ont un motif y promettent leur flotte. Motifs : chasser les
 *   reliques (chasseur), être d'un profil offensif, ou garder une rancune contre le détenteur (seul motif
 *   d'un profil paisible).
 * - Armement : membre d'une coalition, il met une plus grande part de son surplus dans sa flotte (voir
 *   `enCoalition`, lu par ia.ts).
 * - Assaut : le chef sonde la planète, simule le combat commun avec les flottes promises (réduites de
 *   `IA.coalitionPresence` : toutes ne viendront pas), et lance l'assaut s'il est gagné. Chaque membre le
 *   rejoint à son réveil si la simulation, avec les flottes déjà en route, le donne gagnant et s'il y gagne
 *   plus qu'il n'y perd ; en route, il vérifie encore et fait demi-tour si l'affaire tourne mal.
 * - Suite : repoussé mais la planète entamée, l'appel reste ouvert et chacun refait sa promesse.
 *
 * Tout passe par les commandes du joueur (`appeler`, `promettre`, `lancerAssaut`, `rejoindreAssaut`).
 */
import { Rng } from '../aleatoire.ts';
import { COALITION, DEFENSES, REGLES, SORTS_ALEATOIRES, URANIUM, VAISSEAUX, res, type IdDefense, type IdVaisseau, type Res } from '../contenu.ts';
import { appeler, coalitionDe, coalitionSur, entretenir, flottesDAssaut, lancerAssaut, promettre, rejoindreAssaut, retirerPromesse } from '../coalition.ts';
import { rappelerFlotte } from '../commandes.ts';
import { combattre, groupesCombat, puissance, type GroupeCombat } from '../combat.ts';
import { pointsMilitaires } from '../classement.ts';
import { ajouterDebrisDe, capaciteCargo, capaciteLibre, encombrement, entrees, nbUnites, pillable, reliquesDe, sommeCouts, total, uraniumMunitions, valeur } from '../economie.ts';
import { distance, dureeVol, vitesseFlotte } from '../galaxie.ts';
import { cleCoord, maxFlottes } from '../monde.ts';
import { regneSur, reliquesSur } from '../reliques.ts';
import { rythmeFlotte } from '../temps.ts';
import { rancune } from './memoire.ts';
import { IA, actif } from './reglages.ts';
import { type Ctx, TRANSPORTEURS, flotteDeCombat, forceDeRaid, protege } from './contexte.ts';
import { embarquerMages, embarquerMaitres, embarquerTroupes, fraction, graineSimulation } from './raids.ts';
import { reliquesEnVue, reliquesPartout, sonder, valeurReliques } from './reperage.ts';
import type { Coalition, Joueur, Planete, Rapport, Vaisseaux } from '../types.ts';

/** Est-il membre d'une coalition ouverte ? Il s'arme alors comme pour un objectif (voir ia.ts). */
export function enCoalition(ctx: Ctx): boolean {
  const { m, j } = ctx;
  return m.coalitions.length > 0 && actif(m, j, 'coalition') && coalitionDe(m, j.id) !== undefined;
}

/**
 * Sa part dans les coalitions, à chaque réveil (avant ses raids : l'assaut passe d'abord). Renvoie
 * l'arrivée des sondes qu'il vient d'envoyer comme chef, ou null.
 */
export function coaliser(ctx: Ctx, retenues: ReadonlySet<number>): number | null {
  const { m, j } = ctx;
  if (!actif(m, j, 'coalition')) return null;
  entretenir(m);
  rappelerOrphelines(ctx);
  const c = coalitionDe(m, j.id) ?? rallier(ctx, retenues) ?? appelerAuxArmes(ctx, retenues);
  if (!c) return null;
  if (c.rendezVous !== null) {
    suivreAssaut(ctx, c, retenues);
    return c.chef === j.id ? resonder(ctx, c) : null;
  }
  tenirPromesse(ctx, c, retenues);
  // Il a pu se retirer à l'instant (plus de flotte à promettre).
  return c.chef === j.id && coalitionDe(m, j.id) === c ? mener(ctx, c, retenues) : null;
}

/** Ses flottes parties pour un assaut qui n'existe plus (appel dissous, assaut annulé) : elles rentrent. */
function rappelerOrphelines(ctx: Ctx): void {
  const { m, j } = ctx;
  for (const f of ctx.miennes) {
    if (f.coalition === undefined || f.enRetour) continue;
    const c = m.coalitions.find((x) => x.id === f.coalition);
    if (!c || c.repos !== null || c.rendezVous !== f.arrivee) rappelerFlotte(m, j.id, f.id);
  }
}

/** A-t-il une raison d'attaquer ce détenteur avec d'autres ? */
function motif(ctx: Ctx, detenteur: number): boolean {
  if (ctx.profil.reliques || ctx.profil.agressivite >= 0.3) return true;
  const r = ctx.bot.rivaux.find((x) => x.joueur === detenteur);
  return r !== undefined && rancune(r, ctx.m.t) >= IA.rancuneOubli * ctx.seuilRaid;
}

/** Rapport sans rien : pour choisir des troupes quand la planète n'a pas encore été vue. */
const INCONNU = { vaisseaux: {}, defenses: {} } as unknown as Rapport;
/** Une coalition dont on ne lit que le rapport, absent : pour composer sa flotte avant d'en choisir une. */
const SANS_RAPPORT = { rapport: null } as Coalition;

/**
 * Sa flotte, de cette valeur, serait-elle de l'assaut ? Il ne prend que `COALITION.flottesMax` flottes : les
 * plus grosses promesses passent d'abord.
 */
function compterait(c: Coalition, joueurId: number, v: number): boolean {
  let devant = 0;
  for (const x of c.promesses) if (x.joueur !== joueurId && x.valeur > v) devant++;
  return devant < COALITION.flottesMax;
}

/**
 * La flotte qu'il engagerait dans l'assaut, depuis sa base des raids : sa flotte de combat (moins la garde
 * de sa propre relique), ses troupes et mages utiles, et les transporteurs qu'il leur faut. Null si sa base
 * doit garder sa flotte (attaque en vue) ou s'il n'a pas de quoi peser (`IA.coalitionFlotteMin`).
 */
function flotteDAssaut(ctx: Ctx, c: Coalition, retenues: ReadonlySet<number>): { origine: Planete; envoi: Vaisseaux; munitions: boolean } | null {
  const { m, j, profil } = ctx;
  const origine = ctx.origineRaids;
  if (retenues.has(origine.id) || ctx.menaces.has(origine.id)) return null;
  const soutes = j.recherches.soutes;
  // Une base qui porte une relique garde une part de sa flotte (celle du chasseur ; la moitié pour les autres).
  const partMax = reliquesSur(m, origine).length > 0 ? 1 - (profil.reliques?.gardeRelique ?? 0.5) : 1;
  const combat = flotteDeCombat(origine.vaisseaux);
  const engagee = partMax < 1 ? fraction(combat, partMax) : combat;
  const r = c.rapport?.vaisseaux && c.rapport.defenses ? c.rapport : null;
  const troupes = embarquerTroupes(origine.vaisseaux, engagee, r ?? INCONNU, 0, false, soutes, profil.arcanes?.partEnRaid ?? IA.partTroupesEnRaid);
  let envoi: Vaisseaux = { ...engagee, ...troupes };
  // Les transporteurs qu'il faut à ses troupes ; s'il en manque, elles restent.
  let manque = encombrement(envoi) - capaciteCargo(envoi, soutes);
  for (const id of TRANSPORTEURS) {
    const libres = origine.vaisseaux[id] ?? 0;
    if (manque <= 0 || libres <= 0) continue;
    const parUnite = capaciteCargo({ [id]: 1 }, soutes);
    const k = Math.min(libres, Math.ceil(manque / parUnite));
    envoi[id] = k;
    manque -= k * parUnite;
  }
  if (manque > 0) envoi = { ...engagee };
  if (nbUnites(envoi) === 0 || entrees(envoi).every(([id]) => VAISSEAUX[id].terrestre)) return null;
  if (r) embarquerMages(envoi, origine.vaisseaux, r, 0, soutes, j.recherches.arcanes);
  if (actif(m, j, 'aura')) embarquerMaitres(envoi, origine.vaisseaux, 0, soutes, j.recherches.arcanes);
  if (valeur(sommeCouts(envoi, VAISSEAUX)) < IA.coalitionFlotteMin) return null;
  const munitions = j.recherches.armement >= URANIUM.armementMunitions && origine.stock.uranium >= 2 * uraniumMunitions(envoi);
  return { origine, envoi, munitions };
}

/** Promet sa flotte à l'appel ouvert qui l'attire le plus : celui de son rival, puis la relique qui lui vaudrait le plus. */
function rallier(ctx: Ctx, retenues: ReadonlySet<number>): Coalition | undefined {
  const { m, j, bot } = ctx;
  if (!m.coalitions.some((c) => c.repos === null && c.detenteur !== j.id)) return undefined;
  const mienne = flotteDAssaut(ctx, SANS_RAPPORT, retenues);
  if (!mienne) return undefined;
  const v = valeur(sommeCouts(mienne.envoi, VAISSEAUX));
  let choix: Coalition | undefined;
  let meilleur = -Infinity;
  for (const c of m.coalitions) {
    if (c.repos !== null || c.detenteur === j.id || c.refus.includes(j.id) || !compterait(c, j.id, v)) continue;
    if (!motif(ctx, c.detenteur) || protege(ctx, m.joueurs[c.detenteur])) continue;
    const rival = bot.rivaux.find((x) => x.joueur === c.detenteur);
    const score = (rival ? rancune(rival, m.t) : 0) + valeurReliques(ctx, m.planetes[c.planete]) / (1 + c.promesses.length);
    if (score > meilleur) {
      meilleur = score;
      choix = c;
    }
  }
  if (!choix) return undefined;
  const f = flotteDAssaut(ctx, choix, retenues);
  return f && promettre(m, j.id, choix.id, f.origine.id, f.envoi).ok ? choix : undefined;
}

/**
 * Ouvre un appel sur la relique la plus proche, gardée depuis longtemps, qu'il ne peut pas prendre seul : son détenteur le surclasse
 * au classement militaire (il ne la sonderait même pas : voir `viserReliques`), ou son dernier rapport la
 * montre trop forte pour sa flotte. Il y promet aussitôt sa flotte.
 */
function appelerAuxArmes(ctx: Ctx, retenues: ReadonlySet<number>): Coalition | undefined {
  const { m, j } = ctx;
  const cibles = reliquesEnVue(ctx);
  if (cibles.length === 0) return undefined;
  const base = ctx.origineRaids;
  const chasse = ctx.profil.reliques;
  const force = puissance(j, forceDeRaid(base.vaisseaux, ctx.profil.arcanes !== undefined));
  const mesPoints = pointsMilitaires(m, j);
  const partout = reliquesPartout(ctx);
  const eloignement = (p: Planete): number => (partout ? distance(base.coord, p.coord) : Math.abs(p.coord.s - base.coord.s));
  let choix: Planete | null = null;
  for (const cible of cibles) {
    const detenteur = m.joueurs[cible.proprietaire];
    // Plus il en détient, moins on lui laisse de temps : dix jours pour une relique, un jour et demi pour les sept.
    if (coalitionSur(m, cible.id) || regneSur(m, cible) < IA.coalitionRegne / (IA.coalitionRegneParRelique ? Math.max(1, reliquesDe(m, detenteur).length) : 1)) continue;
    if (!motif(ctx, detenteur.id) || protege(ctx, detenteur)) continue;
    const connu = j.rapports.get(cible.id);
    const tropForte =
      connu !== undefined &&
      connu.proprietaire === cible.proprietaire &&
      m.t - connu.t < IA.reliqueHorsDePortee &&
      connu.vaisseaux !== undefined &&
      connu.defenses !== undefined &&
      ctx.profil.marge * puissance(j, connu.vaisseaux, connu.defenses, connu.dome ?? 0) > force;
    if (!tropForte && pointsMilitaires(m, detenteur) <= (chasse?.ecartMilitaire ?? IA.ecartMilitaireRelique) * mesPoints) continue;
    if (!choix || eloignement(cible) < eloignement(choix)) choix = cible;
  }
  if (!choix) return undefined;
  // Sans flotte à promettre, il n'appelle pas.
  const f = flotteDAssaut(ctx, { rapport: j.rapports.get(choix.id) ?? null } as Coalition, retenues);
  if (!f) return undefined;
  const r = appeler(m, j.id, choix.id);
  if (!r.ok) return undefined;
  const c = coalitionSur(m, choix.id)!;
  promettre(m, j.id, c.id, f.origine.id, f.envoi);
  return c;
}

/**
 * Tient sa promesse à jour : la flotte qu'il engagerait maintenant, quand elle a changé ou que la promesse
 * date. Tant qu'un raid est en cours (sa flotte est sortie), celle d'avant tient. Sans flotte à engager, sa
 * promesse tombe au bout de `IA.coalitionPromesseAge` ; un chef qui n'a rien promis passe la main. Si trop de
 * promesses plus grosses que la sienne la laissent hors de l'assaut, il se retire : un autre appel le prendra.
 */
function tenirPromesse(ctx: Ctx, c: Coalition, retenues: ReadonlySet<number>): void {
  const { m, j } = ctx;
  const mienne = c.promesses.find((x) => x.joueur === j.id);
  if (mienne && ctx.miennes.some((f) => f.mission === 'attaque' || f.mission === 'invasion' || f.mission === 'interception')) return;
  const f = flotteDAssaut(ctx, c, retenues);
  if (!f) {
    if (!mienne || m.t - mienne.t > IA.coalitionPromesseAge) retirerPromesse(m, j.id, c.id);
    return;
  }
  const v = valeur(sommeCouts(f.envoi, VAISSEAUX));
  if (c.chef !== j.id && !compterait(c, j.id, v)) {
    retirerPromesse(m, j.id, c.id);
    return;
  }
  if (!mienne || Math.abs(v - mienne.valeur) > IA.coalitionEcartPromesse * mienne.valeur || m.t - mienne.t > IA.coalitionPromesseAge) {
    promettre(m, j.id, c.id, f.origine.id, f.envoi);
  }
}

/** Valeur de ce que le rapport montre en position sur la planète. */
function enjeu(r: Rapport): number {
  return valeur(sommeCouts(r.vaisseaux ?? {}, VAISSEAUX)) + valeur(sommeCouts(r.defenses ?? {}, DEFENSES));
}

/** Les sondes du chef, déjà en route vers la planète visée. */
function sondesEnRoute(ctx: Ctx, cible: Planete): number | null {
  const cle = cleCoord(cible.coord);
  const f = ctx.miennes.find((x) => x.mission === 'espionnage' && !x.enRetour && cleCoord(x.cible) === cle);
  return f ? f.arrivee : null;
}

/**
 * Le chef, tant qu'aucun assaut n'est lancé. Sans rapport frais, il sonde la planète quand les promesses
 * pourraient suffire (et de loin en loin sinon). Avec un rapport frais, il simule l'assaut avec les flottes
 * promises, réduites de `IA.coalitionPresence` ; gagné, il fixe le rendez-vous et part. S'il n'y trouve pas
 * son compte lui-même, il passe la main.
 */
function mener(ctx: Ctx, c: Coalition, retenues: ReadonlySet<number>): number | null {
  const { m, j } = ctx;
  const cible = m.planetes[c.planete];
  const r = c.rapport;
  const promis = c.promesses.reduce((s, x) => s + x.valeur, 0) * IA.coalitionPresence;
  if (!r || !r.vaisseaux || !r.defenses || m.t - r.t >= IA.rapportFrais) {
    const attendues = sondesEnRoute(ctx, cible);
    if (attendues !== null) return attendues;
    const peutSuffire = !r || !r.vaisseaux || !r.defenses || promis >= IA.coalitionRapportMin * enjeu(r);
    // La première sonde part aussitôt (`sonde` vaut 0 tant qu'il n'en a envoyé aucune).
    if (c.sonde > 0 && m.t - c.sonde < (peutSuffire ? IA.coalitionSondage : 4 * IA.coalitionSondage)) return null;
    const t = sonder(ctx, cible, m.t);
    if (t !== null) {
      c.sonde = m.t;
      m.stats.sondesReliques++;
    }
    return t;
  }
  // Déjà jugé avec ce rapport et ces promesses.
  if (c.juge >= r.t && !c.promesses.some((x) => x.t > c.juge)) return null;
  if (promis < IA.coalitionRapportMin * enjeu(r) || ctx.simulations >= IA.simulationsParReveil) return null;
  const f = flotteDAssaut(ctx, c, retenues);
  if (!f || j.flottesEnVol >= maxFlottes(j)) return null;
  c.juge = m.t;
  const autres = c.promesses
    .filter((x) => x.joueur !== j.id)
    .sort((a, b) => b.valeur - a.valeur || a.joueur - b.joueur)
    .slice(0, COALITION.flottesMax - 1);
  const engages: Engage[] = [{ j, vaisseaux: f.envoi, munitions: f.munitions }, ...autres.map((x) => attendu(m.joueurs[x.joueur], x.vaisseaux))];
  const s = simuler(ctx, c, r, engages);
  if (s.victoires < IA.victoireMin) return null;
  if (!rentable(ctx, c, r, s, engages, 0)) {
    renoncer(ctx, c);
    return null;
  }
  lancerAssaut(m, j.id, c.id, f.origine.id, f.envoi, IA.coalitionDelai, f.munitions);
  return null;
}

/** Pendant un assaut, le chef retourne voir la planète de temps en temps : les membres jugent sur son rapport. */
function resonder(ctx: Ctx, c: Coalition): number | null {
  const { m } = ctx;
  const cible = m.planetes[c.planete];
  if (c.rapport && m.t - c.rapport.t < IA.coalitionResondage) return null;
  const attendues = sondesEnRoute(ctx, cible);
  if (attendues !== null) return attendues;
  if (m.t - c.sonde < IA.rapportFrais) return null;
  const t = sonder(ctx, cible, m.t, c.rendezVous ?? Infinity);
  if (t !== null) c.sonde = m.t;
  return t;
}

/**
 * Un assaut est en route. S'il n'y est pas : il le rejoint s'il peut y être à temps, si la simulation le
 * donne gagnant avec sa flotte et s'il y trouve son compte. S'il y est : il vérifie encore, et fait
 * demi-tour si l'assaut est devenu trop incertain (`IA.coalitionRenoncement`). Les flottes promises qui ne
 * sont pas encore parties comptent (réduites) jusqu'à `IA.coalitionDernierDelai` avant le rendez-vous ;
 * ensuite, seules celles en route.
 */
function suivreAssaut(ctx: Ctx, c: Coalition, retenues: ReadonlySet<number>): void {
  const { m, j } = ctx;
  const r = c.rapport;
  if (c.rendezVous === null || !r || !r.vaisseaux || !r.defenses || ctx.simulations >= IA.simulationsParReveil) return;
  const reste = c.rendezVous - m.t;
  const enRoute = flottesDAssaut(m, c);
  const partis = new Set(enRoute.map((f) => f.proprietaire));
  const engages: Engage[] = enRoute.map((f) => ({ j: m.joueurs[f.proprietaire], vaisseaux: f.vaisseaux, munitions: (f.munitions ?? 0) > 0 }));
  if (reste > IA.coalitionDernierDelai) {
    const places = COALITION.flottesMax - enRoute.length - (partis.has(j.id) ? 0 : 1);
    const promises = c.promesses
      .filter((x) => !partis.has(x.joueur) && x.joueur !== j.id)
      .sort((a, b) => b.valeur - a.valeur || a.joueur - b.joueur)
      .slice(0, Math.max(0, places));
    for (const x of promises) engages.push(attendu(m.joueurs[x.joueur], x.vaisseaux));
  }
  const miennes = enRoute.filter((f) => f.proprietaire === j.id);
  if (miennes.length > 0) {
    // En route, il ne revient pas sur ce qu'il y gagne : seule compte encore l'issue (une simulation déjà faite se relit).
    if (simuler(ctx, c, r, engages).victoires < IA.coalitionRenoncement) for (const f of miennes) rappelerFlotte(m, j.id, f.id);
    return;
  }
  if (enRoute.length >= COALITION.flottesMax || j.flottesEnVol >= maxFlottes(j)) return;
  const f = flotteDAssaut(ctx, c, retenues);
  if (!f || (c.chef !== j.id && !compterait(c, j.id, valeur(sommeCouts(f.envoi, VAISSEAUX))))) return;
  const cible = m.planetes[c.planete];
  if (dureeVol(distance(f.origine.coord, cible.coord), vitesseFlotte(f.envoi, j), 1, rythmeFlotte(m.config)) > reste) return;
  engages.push({ j, vaisseaux: f.envoi, munitions: f.munitions });
  const s = simuler(ctx, c, r, engages);
  // Pas encore gagné : d'autres peuvent venir, il verra à son prochain réveil.
  if (s.victoires < IA.victoireMin) return;
  if (rentable(ctx, c, r, s, engages, engages.length - 1)) rejoindreAssaut(m, j.id, c.id, f.origine.id, f.envoi, f.munitions);
  else renoncer(ctx, c);
}

/** Il n'y trouve pas son compte : il retire sa promesse (un chef passe la main) et ne reviendra pas à cet appel. */
function renoncer(ctx: Ctx, c: Coalition): void {
  if (!c.refus.includes(ctx.j.id)) c.refus.push(ctx.j.id);
  retirerPromesse(ctx.m, ctx.j.id, c.id);
}

/** Une flotte engagée dans la simulation : son joueur (ses recherches comptent), ses unités, ses munitions. */
interface Engage {
  j: Joueur;
  vaisseaux: Vaisseaux;
  munitions: boolean;
}

/** Une flotte promise, pas encore partie : chaque type réduit à la part sur laquelle on compte. */
function attendu(j: Joueur, vaisseaux: Vaisseaux): Engage {
  const reduits: Vaisseaux = {};
  for (const [id, n] of entrees(vaisseaux)) {
    const k = Math.floor(n * IA.coalitionPresence);
    if (k > 0) reduits[id] = k;
  }
  return { j, vaisseaux: reduits, munitions: false };
}

/**
 * Assauts déjà simulés pour chaque coalition (rien n'est sauvegardé : une simulation ne dépend que du rapport
 * et des flottes engagées, elle se refait à l'identique).
 */
const issues = new WeakMap<Coalition, Map<string, Issue>>();

/** Caractéristiques d'un groupe de combat dont la simulation fait la moyenne entre les flottes. */
const MOYENNES = ['attaque', 'bouclier', 'coque', 'degatsMagiques', 'egide', 'invocation'] as const;

/** Issue moyenne d'un assaut simulé : part des tirages gagnés, pertes de chaque flotte engagée et du défenseur, débris. */
interface Issue {
  victoires: number;
  pertes: number[];
  pertesDefenseur: number;
  debris: Res;
}

/**
 * Simule l'assaut avec ce que le rapport montre (unités en position, défenses, dômes, uranium, et recherches
 * si elles y sont : sinon les siennes), comme `assaillir` le jouera : chaque flotte avec les recherches de son
 * joueur, toutes dans le même camp. Plusieurs tirages si des sorts au hasard s'en mêlent.
 */
function simuler(ctx: Ctx, c: Coalition, r: Rapport, engages: readonly Engage[]): Issue {
  const { m, j } = ctx;
  ctx.simulations++;
  m.stats.simulations++;
  const techD = r.recherches ?? j.recherches;
  // Le même assaut, vu avec le même rapport, donne la même issue : les membres le relisent à chaque réveil.
  const techs = (x: Joueur['recherches']): number[] => [x.armement, x.bouclier, x.blindage, x.entrainementMystique, x.arcanes];
  const cle = JSON.stringify([r.t, r.recherches ? 0 : techs(techD), engages.map((e) => [e.j.id, e.vaisseaux, e.munitions, techs(e.j.recherches)])]);
  let connues = issues.get(c);
  if (!connues || connues.size > 300) {
    connues = new Map();
    issues.set(c, connues);
  }
  const connue = connues.get(cle);
  if (connue) return connue;
  const defenseur = { recherches: techD } as unknown as Joueur;
  let bonusD = 0;
  if (techD.armement >= URANIUM.armementMunitions) {
    const besoin = uraniumMunitions(r.vaisseaux ?? {}, r.defenses ?? {});
    bonusD = besoin > 0 ? URANIUM.bonusMunitions * Math.min(1, r.ressources.uranium / besoin) : 0;
  }
  const gD = groupesCombat(defenseur, r.vaisseaux ?? {}, r.defenses ?? {}, bonusD);
  // Un groupe par type d'unité, toutes flottes confondues : effectifs additionnés, caractéristiques moyennes. Le
  // vrai combat garde un groupe par flotte ; à trente flottes, le simuler ainsi coûtait douze fois plus, pour la
  // même issue à très peu près (les tirs se répartissent selon les effectifs).
  const gA: GroupeCombat[] = [];
  const parts: number[][] = [];
  const rangs = new Map<string, number>();
  let arcanes = 0;
  engages.forEach((e, i) => {
    const g = groupesCombat(e.j, e.vaisseaux, {}, e.munitions && e.j.recherches.armement >= URANIUM.armementMunitions ? URANIUM.bonusMunitions : 0);
    for (const x of g) {
      const k = rangs.get(x.unite);
      if (k === undefined) {
        rangs.set(x.unite, gA.length);
        gA.push({ ...x });
        parts.push(engages.map((_, n) => (n === i ? x.nb : 0)));
        continue;
      }
      const f = gA[k];
      const n = f.nb + x.nb;
      for (const c of MOYENNES) if (f[c] !== undefined && x[c] !== undefined) f[c] = (f[c] * f.nb + x[c] * x.nb) / n;
      f.nb = n;
      parts[k][i] += x.nb;
    }
    if (g.some((x) => x.sort)) arcanes = Math.max(arcanes, e.j.recherches.arcanes);
  });
  const hasard = [...gA, ...gD].some((g) => g.sort && SORTS_ALEATOIRES.has(g.sort));
  const n = hasard ? IA.coalitionTirages : 1;
  // Mêmes tirages pour tous tant que le rapport ne change pas : le même assaut donne la même issue d'un réveil à l'autre.
  const rng = new Rng(graineSimulation(r.t, c.id, c.planete));
  const issue: Issue = { victoires: 0, pertes: engages.map(() => 0), pertesDefenseur: 0, debris: res() };
  for (let i = 0; i < n; i++) {
    const x = combattre(gA, gD, REGLES.rounds, rng, { attaquant: { arcanes }, defenseur: { arcanes: techD.arcanes } }, r.dome ?? 0);
    if (x.vainqueur === 'attaquant') issue.victoires++;
    x.attaquant.forEach((g, k) => {
      const cout = VAISSEAUX[g.unite as IdVaisseau].cout;
      // Les pertes d'un type d'unité se répartissent entre les flottes selon ce que chacune en alignait.
      if (!g.converti && parts[k] && g.initial > 0) {
        const perdue = ((g.initial - g.nb) * valeur(cout)) / g.initial;
        parts[k].forEach((nb, e) => {
          issue.pertes[e] += perdue * nb;
        });
      }
      ajouterDebrisDe(issue.debris, cout, Math.max(0, g.initial - g.nb - g.perduesParMagie));
    });
    for (const g of x.defenseur) {
      if (g.estDefense) issue.pertesDefenseur += (g.initial - g.nb) * (1 - REGLES.reconstructionDefenses) * valeur(DEFENSES[g.unite as IdDefense].cout);
      else {
        const cout = VAISSEAUX[g.unite as IdVaisseau].cout;
        if (!g.converti) issue.pertesDefenseur += (g.initial - g.nb) * valeur(cout);
        ajouterDebrisDe(issue.debris, cout, Math.max(0, g.initial - g.nb - g.perduesParMagie));
      }
    }
  }
  issue.victoires /= n;
  issue.pertesDefenseur /= n;
  issue.pertes = issue.pertes.map((x) => x / n);
  for (const k of Object.keys(issue.debris) as (keyof Res)[]) issue.debris[k] /= n;
  connues.set(cle, issue);
  return issue;
}

/**
 * Y trouve-t-il son compte ? Ce qu'il en attend (sa part des reliques, du butin et des débris, et la
 * revanche sur un rival) doit valoir ce qu'il y perd, compté comme dans ses raids (une perte pèse d'autant
 * plus que son profil est prudent). Les reliques vont une par joueur aux plus engagés ; le butin selon les
 * soutes ; les débris, à qui les ramasse : il en compte une part à la mesure de ce qu'il engage, s'il a des
 * recycleurs.
 */
function rentable(ctx: Ctx, c: Coalition, r: Rapport, s: Issue, engages: readonly Engage[], moi: number): boolean {
  const { m, j, bot } = ctx;
  const cible = m.planetes[c.planete];
  // Valeur engagée par joueur, et son rang.
  const parJoueur = new Map<number, number>();
  let engageTotal = 0;
  for (const e of engages) {
    const v = valeur(sommeCouts(e.vaisseaux, VAISSEAUX));
    parJoueur.set(e.j.id, (parJoueur.get(e.j.id) ?? 0) + v);
    engageTotal += v;
  }
  const mien = parJoueur.get(j.id) ?? 0;
  if (mien <= 0 || engageTotal <= 0) return false;
  const part = mien / engageTotal;
  const rang = [...parJoueur.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).findIndex(([id]) => id === j.id);
  const n = reliquesSur(m, cible).length;
  let recues = 0;
  for (let k = 0; k < n; k++) if (k % parJoueur.size === rang) recues++;
  const reliques = n > 0 ? (valeurReliques(ctx, cible) * recues * s.victoires) / n : 0;
  // Butin : la part pillable, selon sa soute parmi celles de tous.
  let soute = 0;
  let soutes = 0;
  engages.forEach((e, i) => {
    const place = capaciteLibre(e.vaisseaux, e.j.recherches.soutes);
    soutes += place;
    if (i === moi) soute = place;
  });
  const stock = pillable(r.ressources);
  const butin = soutes > 0 ? valeur(stock) * Math.min(1, soutes / Math.max(1, total(stock))) * (soute / soutes) * s.victoires : 0;
  const recycleurs = ctx.planetes.some((p) => (p.vaisseaux.recycleur ?? 0) + (p.abri.recycleur ?? 0) > 0);
  const debris = recycleurs ? valeur(s.debris) * part * IA.coalitionDebris : 0;
  const rival = bot.rivaux.find((x) => x.joueur === c.detenteur);
  const revanche = rival ? IA.rancuneBonus * s.pertesDefenseur * part : 0;
  return reliques + butin + debris + revanche + IA.coalitionSacrifice * mien >= (ctx.profil.marge / IA.margeNeutre) * s.pertes[moi];
}
