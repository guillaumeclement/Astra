/** Défense des bots : riposte, renforts et rappels face à une attaque, mise à l'abri (absence, attaque, espionnage). */
import { MAGIE, URANIUM, type IdVaisseau } from '../contenu.ts';
import { abriter, definirAbriParDefaut, envoyerFlotte, rappelerFlotte, sauterPortail } from '../commandes.ts';
import { puissance } from '../combat.ts';
import { simulerCombat } from '../simulateur.ts';
import { protegeDe } from '../classement.ts';
import { absorptionDome, nbUnites, pillable, valeur } from '../economie.ts';
import { distance, dureeVol, vitesseFlotte } from '../galaxie.ts';
import { cleCoord } from '../monde.ts';
import { HEURE, rythmeFlotte } from '../temps.ts';
import { reliquesSur } from '../reliques.ts';
import { gardeMagique } from './profils.ts';
import { IA, actif } from './reglages.ts';
import { type Ctx, flotteDeCombat, protege, somme } from './contexte.ts';
import { sonder } from './reperage.ts';
import { graineSimulation } from './raids.ts';
import { limiteSaut, unitesSousValeur } from './portails.ts';
import type { EtatBot, Flotte, Joueur, Monde, Planete, Vaisseaux } from '../types.ts';

/**
 * Riposte : le bot qui voit une attaque (ou une frappe) arriver sonde la planète d'où elle
 * est partie. Pendant que la flotte adverse est en route, cette planète est souvent
 * dégarnie : si le rapport le montre, il la pille (voir `piller`), à condition d'arriver avant
 * le retour de cette flotte. Seuls les profils qui gardent des sondes ripostent (offensifs et
 * corrupteur). Renvoie l'arrivée des sondes, ou null.
 */
export function riposter(ctx: Ctx): number | null {
  const { m, j, profil } = ctx;
  if (ctx.menaces.size === 0 || (profil.agressivite < 0.3 && !profil.corruption) || ctx.traits.vigilance < IA.competenceVigilante) return null;
  let arrivee: number | null = null;
  let ripostes = 0;
  const vues = new Set<number>();
  for (const flottes of ctx.menaces.values()) {
    for (const f of flottes) {
      if (ripostes >= IA.ripostesMax) return arrivee;
      const o = m.planetes[f.origine];
      if (!o || o.detruite || o.proprietaire !== f.proprietaire || vues.has(o.id)) continue;
      vues.add(o.id);
      const connu = j.rapports.get(o.id);
      if (connu && m.t - connu.t < HEURE) continue;
      if (protege(ctx, m.joueurs[o.proprietaire])) continue;
      // Une flotte qui attaque rentre au bout du même temps : le rapport doit arriver avant.
      const retour = f.mission === 'attaque' || f.mission === 'invasion' ? f.arrivee + (f.trajet ?? f.arrivee - f.depart) : Infinity;
      const t = sonder(ctx, o, 0, retour - IA.margeArrivee);
      if (t === null) continue;
      ripostes++;
      m.stats.ripostes++;
      arrivee = Math.max(arrivee ?? 0, t);
    }
  }
  return arrivee;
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
 * Face à une attaque dont il connaît la flotte (Divination 3, que tous les profils visent), le bot
 * défend sa planète s'il peut la tenir, défenses, garnison et unités à l'abri comprises : il le
 * vérifie en simulant le combat (voir `tient`). Au besoin, il y envoie la flotte de combat de sa base, ou rappelle les attaques
 * parties de cette planète, si elles arrivent avant l'ennemi. Sinon, il met à l'abri comme
 * avant. Il ne se défend pas contre des missiles, qui frappent les unités en position.
 * Renvoie les planètes qu'il défend (leurs unités restent en position) et, parmi elles,
 * celles qui ne tiendraient pas sans les unités en position : elles ne raident pas.
 */
export function defendre(ctx: Ctx): { defendues: Set<number>; retenues: Set<number> } {
  const { m, j } = ctx;
  const defendues = new Set<number>();
  const retenues = new Set<number>();
  if (ctx.traits.vigilance < IA.competenceVigilante || j.recherches.divination < MAGIE.niveauFlottesHostiles) return { defendues, retenues };
  const base = ctx.origineRaids;
  const simule = actif(m, j, 'defense');
  for (const [id, flottes] of ctx.menaces) {
    if (flottes.some((f) => f.mission === 'frappe')) continue;
    const p = m.planetes[id];
    const adverse = flottes.reduce((s, f) => s + puissance(m.joueurs[f.proprietaire], f.vaisseaux), 0);
    if (adverse <= 0) continue;
    const requis = IA.surclassement * adverse;
    const avant = Math.min(...flottes.map((f) => f.arrivee)) - IA.margeArrivee;
    const arrivent = arriventAvant(ctx, p, avant);
    const defendue = (renfort: Vaisseaux[]): void => {
      defendues.add(id);
      m.stats.defensesTenues++;
      // Sans ce qui est en position (et qu'un raid pourrait emmener), tiendrait-elle ?
      if (puissance(j, somme(p.abri, ...arrivent, ...renfort), p.defenses) < requis) retenues.add(id);
    };
    const assaillants = somme(...flottes.map((f) => f.vaisseaux));
    /**
     * La planète tiendrait-elle avec ces unités ? Il simule le combat, comme un joueur : il tient si
     * l'attaquant ne gagne presque jamais, et si rester en position lui coûte moins que ce qu'il sauve
     * (son stock pillable) et ce qu'il détruit. Les technologies de l'attaquant lui sont inconnues : il
     * les suppose égales aux siennes. Sans ce comportement (ou son compte de simulations épuisé),
     * l'estimation rapide : être nettement plus fort (`IA.surclassement`).
     */
    const tient = (unites: Vaisseaux): boolean => {
      if (!simule || ctx.simulations >= IA.simulationsParReveil) return puissance(j, unites, p.defenses) >= requis;
      ctx.simulations++;
      m.stats.simulations++;
      const s = simulerCombat({
        attaquant: { tech: j.recherches, vaisseaux: assaillants, hackers: 0, munitions: j.recherches.armement >= URANIUM.armementMunitions },
        defenseur: {
          tech: j.recherches,
          vaisseaux: unites,
          defenses: p.defenses,
          dome: Math.floor(absorptionDome(p, j.recherches.bouclier)),
          ressources: p.stock,
          hackers: 0,
        },
        simulations: IA.tiragesSimulation,
        graine: graineSimulation(m.t, j.id, p.id),
      });
      return s.issues.attaquant <= 1 - IA.victoireMin && s.pertes.defenseur <= valeur(pillable(p.stock)) + s.pertes.attaquant;
    };
    const surPlace = somme(p.vaisseaux, p.abri, ...arrivent);
    if (tient(surPlace)) {
      defendue([]);
      continue;
    }
    // Renfort : la flotte de combat de la base, si elle arrive à temps (et si la base elle-même n'est pas menacée).
    const flotteBase = base !== p && !ctx.menaces.has(base.id) ? flotteDeCombat(base.vaisseaux) : {};
    // Par le portail, le renfort est sur place à l'instant : ce que sa capacité laisse passer.
    const limite = nbUnites(flotteBase) > 0 ? limiteSaut(ctx, base, p) : 0;
    const parPortail = limite > 0 ? unitesSousValeur(flotteBase, limite) : {};
    const saute = nbUnites(parPortail) > 0;
    const renfort =
      saute ? parPortail
      : nbUnites(flotteBase) > 0 && m.t + dureeVol(distance(base.coord, p.coord), vitesseFlotte(flotteBase, j), 1, rythmeFlotte(m.config)) <= avant ? flotteBase
      : null;
    // Rappel : les attaques parties de cette planète, si elles rentrent à temps.
    const rappels = ctx.miennes.filter((f) => f.origine === p.id && f.mission === 'attaque' && !f.enRetour && m.t + (m.t - f.depart) <= avant);
    const options: { renfort: Vaisseaux | null; rappels: Flotte[] }[] = [];
    if (renfort) options.push({ renfort, rappels: [] });
    if (rappels.length > 0) options.push({ renfort: null, rappels });
    if (renfort && rappels.length > 0) options.push({ renfort, rappels });
    for (const o of options) {
      if (!tient(somme(surPlace, o.renfort ?? {}, ...o.rappels.map((f) => f.vaisseaux)))) continue;
      if (o.renfort) {
        if (!(saute ? sauterPortail(m, j.id, base.id, p.id, o.renfort) : envoyerFlotte(m, j.id, base.id, p.coord, 'stationnement', o.renfort)).ok) continue;
        m.stats.renforts++;
      }
      for (const f of o.rappels) if (rappelerFlotte(m, j.id, f.id).ok) m.stats.rappels++;
      defendue([...(o.renfort ? [o.renfort] : []), ...o.rappels.map((f) => f.vaisseaux)]);
      break;
    }
  }
  return { defendues, retenues };
}

/**
 * Avant une longue absence (nuit…), un bot sérieux met à l'abri ses vaisseaux et
 * sa garnison (troupes et unités magiques), ainsi que ce qui rentrera ou sortira
 * de ses ateliers pendant son sommeil. Seules ses défenses restent.
 * Laissée en position, la garnison était anéantie dans 70 à 79 % des combats où
 * elle se trouvait (attaques de 300 à 500 fois sa valeur) : les mineurs et les
 * tortues perdaient 96 % de ce qu'ils y mettaient.
 */
export function mettreALAbri(ctx: Ctx): void {
  const { m, j, planetes } = ctx;
  if (ctx.traits.vigilance < IA.competenceAbri) return;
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
  if (ctx.profil.partMagie > 0) for (const id of Object.keys(vaisseaux) as IdVaisseau[]) if (gardeMagique(id)) delete vaisseaux[id];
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
export function abriterFaceAuxAttaques(ctx: Ctx, defendues: ReadonlySet<number>): void {
  const { m, j } = ctx;
  if (ctx.traits.vigilance < IA.competenceVigilante) return;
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
 * Ses planètes espionnées récemment par un joueur qui peut l'attaquer, sans
 * attaque en vue : une attaque peut suivre. Oublie les espionnages plus anciens.
 */
export function planetesEspionnees(m: Monde, j: Joueur, bot: EtatBot, menaces: ReadonlyMap<number, Flotte[]>): Set<number> {
  bot.espionnagesSubis = bot.espionnagesSubis.filter((e) => m.t - e.t < IA.alerteEspionnage);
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
export function abriterApresEspionnage(ctx: Ctx, espionnees: ReadonlySet<number>): void {
  const { m, j } = ctx;
  if (ctx.traits.vigilance < IA.competenceVigilante) return;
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
