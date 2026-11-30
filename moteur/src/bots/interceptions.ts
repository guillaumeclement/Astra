/**
 * Interception par les bots (comportement `interception`) : rattraper une flotte adverse qu'il voit, là où
 * elle se pose. Il ne vise que les flottes dont il connaît la composition : celles qui viennent de le
 * combattre (il les suit), et celles que montre un de ses réseaux d'espions s'il a la Divination qu'il faut.
 */
import { rythmeFlotte } from '../temps.ts';
import { intercepter } from '../commandes.ts';
import { MAGIE, VAISSEAUX } from '../contenu.ts';
import { entrees, nbUnites, sommeCouts, valeur } from '../economie.ts';
import { distance, dureeVol, vitesseFlotte } from '../galaxie.ts';
import { flottesReperees, interceptable, pointDArrivee, rendezVous } from '../interception.ts';
import { simulerCombat } from '../simulateur.ts';
import type { Flotte, Planete, Vaisseaux } from '../types.ts';
import { type Ctx, flotteDeCombat, protege } from './contexte.ts';
import { graineSimulation } from './raids.ts';
import { IA, actif } from './reglages.ts';

/** Les vaisseaux de combat de la planète qui arrivent à temps au rendez-vous : les plus lents restent, s'il le faut. */
function quiArriventATemps(ctx: Ctx, p: Planete, proie: Flotte): Vaisseaux | null {
  const { m, j } = ctx;
  const dist = distance(p.coord, pointDArrivee(m, proie));
  const reste = rendezVous(proie) - m.t;
  const envoi = flotteDeCombat(p.vaisseaux);
  for (;;) {
    if (nbUnites(envoi) === 0) return null;
    if (dureeVol(dist, vitesseFlotte(envoi, j), 1, rythmeFlotte(m.config)) <= reste) return envoi;
    let lent: keyof Vaisseaux | null = null;
    for (const [id] of entrees(envoi)) if (lent === null || VAISSEAUX[id].vitesse < VAISSEAUX[lent].vitesse) lent = id;
    delete envoi[lent!];
  }
}

/**
 * Lance au plus une interception par réveil : la flotte repérée qui rapporte le plus, parmi celles qu'il
 * bat presque à coup sûr (il simule, comme pour un raid). Le gain : la cargaison qu'il reprend (connue
 * d'une flotte qui vient de le piller), une part de ce qu'il détruit chez qui l'a attaqué, moins ses
 * pertes, pesées selon la prudence de son profil. Pas depuis une planète qui garde sa flotte pour se défendre.
 */
export function intercepterFlottes(ctx: Ctx, retenues: ReadonlySet<number>): void {
  const { m, j } = ctx;
  if (!actif(m, j, 'interception')) return;
  if (ctx.traits.vigilance < IA.competenceVigilante || ctx.traits.militaire < IA.competenceSimulation) return;
  const dejaVisees = new Set(ctx.miennes.filter((f) => f.mission === 'interception' && !f.enRetour).map((f) => f.proie));
  const bases = [ctx.origineRaids, ...ctx.planetes.filter((p) => p !== ctx.origineRaids)].filter((p) => !retenues.has(p.id) && !ctx.menaces.has(p.id));
  let meilleur: { proie: Flotte; origine: Planete; envoi: Vaisseaux; gain: number } | null = null;
  for (const { flotte: proie, par } of flottesReperees(m, j)) {
    if (!interceptable(proie) || dejaVisees.has(proie.id)) continue;
    if (par === 'reseau' && j.recherches.divination < MAGIE.niveauFlottesHostiles) continue;
    if (protege(ctx, m.joueurs[proie.proprietaire])) continue;
    for (const p of bases) {
      if (ctx.simulations >= IA.simulationsParReveil) break;
      const envoi = quiArriventATemps(ctx, p, proie);
      if (!envoi) continue;
      ctx.simulations++;
      m.stats.simulations++;
      // Les technologies adverses lui sont inconnues : il les suppose égales aux siennes.
      const s = simulerCombat({
        attaquant: { tech: j.recherches, vaisseaux: envoi, hackers: 0, munitions: false },
        defenseur: { tech: j.recherches, vaisseaux: proie.vaisseaux, defenses: {}, dome: 0, ressources: proie.cargaison, hackers: 0 },
        simulations: IA.tiragesSimulation,
        graine: graineSimulation(m.t, j.id, proie.id),
      });
      if (s.issues.attaquant < IA.victoireMin) continue;
      // Il sait ce qu'emporte la flotte qui vient de le piller ; d'une autre, il ne compte rien.
      const repris = par === 'suivie' ? valeur(proie.cargaison) : 0;
      const detruit = par === 'suivie' ? IA.interceptionDestruction * valeur(sommeCouts(proie.vaisseaux, VAISSEAUX)) : 0;
      const gain = repris + detruit - (ctx.profil.marge / IA.margeNeutre) * s.pertes.attaquant;
      if (gain >= ctx.seuilRaid && (!meilleur || gain > meilleur.gain)) meilleur = { proie, origine: p, envoi, gain };
      break; // la première planète qui arrive à temps suffit pour juger cette flotte
    }
  }
  if (meilleur) intercepter(m, j.id, meilleur.origine.id, meilleur.proie.id, meilleur.envoi);
}
