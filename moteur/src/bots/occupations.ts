/**
 * Capture chez les bots (voir occupation.ts).
 * - Libérer : un bot dont une colonie est occupée bat la garnison s'il le peut, par une sortie des unités
 *   restées sur place, sinon par une attaque de sa flotte de combat. Toujours en service : sans occupation,
 *   rien ne change.
 * - Envahir (comportement `capture`, et toujours pour le profil conquérant) : avec une place de planète libre, il prend une colonie développée
 *   qu'un rapport lui montre, plutôt que d'en fonder une.
 */
import { envoyerFlotte, sortir } from '../commandes.ts';
import { CAPTURE, VAISSEAUX, res } from '../contenu.ts';
import { capaciteCargo, encombrement, entrees, nbUnites, valeur } from '../economie.ts';
import { cleCoord, maxFlottes, maxPlanetes, placesPrises } from '../monde.ts';
import { refusInvasion, troupesDe, valeurBatiments, valeurUnites } from '../occupation.ts';
import { simulerCombat } from '../simulateur.ts';
import { HEURE } from '../temps.ts';
import type { Planete, Vaisseaux } from '../types.ts';
import { type Ctx, flotteDeCombat, protege, somme, transporteursDe } from './contexte.ts';
import { graineSimulation } from './raids.ts';
import { IA, actif } from './reglages.ts';

/** Ces unités battraient-elles presque à coup sûr cette garnison ? (Il la voit : elle est chez lui.) */
function batLaGarnison(ctx: Ctx, p: Planete, unites: Vaisseaux): boolean {
  const { m, j } = ctx;
  ctx.simulations++;
  m.stats.simulations++;
  const s = simulerCombat({
    attaquant: { tech: j.recherches, vaisseaux: unites, hackers: 0, munitions: false },
    defenseur: { tech: j.recherches, vaisseaux: p.garnison, defenses: {}, dome: 0, ressources: res(), hackers: 0 },
    simulations: IA.tiragesSimulation,
    graine: graineSimulation(m.t, j.id, p.id),
  });
  return s.issues.attaquant >= IA.victoireMin;
}

/** Bat la garnison de ses colonies occupées, s'il le peut : par une sortie, sinon par une attaque venue de sa base. */
export function libererColonies(ctx: Ctx, occupees: readonly Planete[]): void {
  const { m, j } = ctx;
  if (occupees.length === 0 || ctx.traits.vigilance < IA.competenceVigilante) return;
  const base = ctx.origineRaids;
  for (const p of occupees) {
    const surPlace = somme(p.vaisseaux, p.abri);
    if (nbUnites(surPlace) > 0 && batLaGarnison(ctx, p, surPlace)) {
      sortir(m, j.id, p.id);
      continue;
    }
    const cle = cleCoord(p.coord);
    if (ctx.miennes.some((f) => f.mission === 'attaque' && !f.enRetour && cleCoord(f.cible) === cle)) continue;
    if (j.flottesEnVol >= maxFlottes(j) || ctx.menaces.has(base.id)) continue;
    const secours = flotteDeCombat(base.vaisseaux);
    if (nbUnites(secours) > 0 && batLaGarnison(ctx, p, secours)) envoyerFlotte(m, j.id, base.id, p.coord, 'attaque', secours);
  }
}

/** Les troupes de la planète qui tiennent dans ces soutes, les plus chères par place d'abord. */
function troupesEmbarquees(dispo: Vaisseaux, place: number): Vaisseaux {
  const out: Vaisseaux = {};
  const parPlace = (id: keyof Vaisseaux): number => valeur(VAISSEAUX[id].cout) / Math.max(1, VAISSEAUX[id].encombrement ?? 1);
  for (const [id, n] of entrees(troupesDe(dispo)).sort((a, b) => parPlace(b[0]) - parPlace(a[0]))) {
    const nb = Math.min(n, Math.floor(place / Math.max(1, VAISSEAUX[id].encombrement ?? 1)));
    if (nb <= 0) continue;
    out[id] = nb;
    place -= nb * (VAISSEAUX[id].encombrement ?? 1);
  }
  return out;
}

/**
 * Avec une place de planète libre, il envahit la colonie la plus développée parmi celles qu'un rapport
 * récent lui montre en détail (bâtiments compris), s'il gagne le combat presque à coup sûr et s'il lui
 * reste de quoi débarquer. Il compte ce que vaudra la colonie une fois prise (`IA.captureValeurGardee` de
 * ses bâtiments), moins ses pertes, pesées selon la prudence de son profil. Renvoie vrai s'il est parti.
 */
export function envahir(ctx: Ctx, retenues: ReadonlySet<number>): boolean {
  const { m, j } = ctx;
  if (!(actif(m, j, 'capture') || ctx.profil.conquete) || ctx.traits.militaire < IA.competenceSimulation) return false;
  if (placesPrises(j) >= maxPlanetes(j) || j.flottesEnVol >= maxFlottes(j)) return false;
  const base = ctx.origineRaids;
  if (retenues.has(base.id) || ctx.menaces.has(base.id)) return false;
  const combat = flotteDeCombat(base.vaisseaux);
  if (nbUnites(combat) === 0) return false;
  const porteurs = transporteursDe(base);
  const troupes = troupesEmbarquees(base.vaisseaux, capaciteCargo(somme(combat, porteurs), j.recherches.soutes));
  const force = valeurUnites(troupes);
  if (force <= 0) return false;
  const envoi = somme(combat, porteurs, troupes);
  if (encombrement(envoi) > capaciteCargo(envoi, j.recherches.soutes)) return false;

  let meilleur: { cible: Planete; gain: number } | null = null;
  for (const [id, r] of j.rapports) {
    if (ctx.simulations >= IA.simulationsParReveil) break;
    if (!r.batiments || m.t - r.t > 12 * HEURE) continue;
    const cible = m.planetes[id];
    if (cible.detruite || cible.proprietaire !== r.proprietaire || cible.occupation) continue;
    const proprietaire = m.joueurs[cible.proprietaire];
    if (protege(ctx, proprietaire) || refusInvasion(m, j, cible) !== null) continue;
    const batiments = valeurBatiments({ batiments: r.batiments });
    const requise = CAPTURE.partForce * batiments;
    if (force < requise * IA.captureMargeTroupes) continue;
    ctx.simulations++;
    m.stats.simulations++;
    const s = simulerCombat({
      attaquant: { tech: j.recherches, vaisseaux: envoi, hackers: 0, munitions: false },
      defenseur: { tech: r.recherches ?? j.recherches, vaisseaux: r.vaisseaux ?? {}, defenses: r.defenses ?? {}, dome: r.dome ?? 0, ressources: r.ressources, hackers: 0 },
      simulations: IA.tiragesSimulation,
      graine: graineSimulation(m.t, j.id, cible.id),
    });
    // Au pire, toutes ses pertes sont des troupes : il doit en rester assez pour débarquer.
    if (s.issues.attaquant < IA.victoireMin || force - s.pertes.attaquant < requise) continue;
    const gain = IA.captureValeurGardee * batiments + valeur(s.butin) - (ctx.profil.marge / IA.margeNeutre) * s.pertes.attaquant;
    if (gain >= ctx.seuilRaid && (!meilleur || gain > meilleur.gain)) meilleur = { cible, gain };
  }
  return meilleur !== null && envoyerFlotte(m, j.id, base.id, meilleur.cible.coord, 'invasion', envoi).ok;
}
