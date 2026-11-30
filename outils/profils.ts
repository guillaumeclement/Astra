// Où en est chaque profil de bot d'une sauvegarde (médianes des bots actifs) : points, planètes, mana, recherches
// mystiques, unités, raids menés et subis, trésor, offres en bourse, reliques.
// node outils/profils.ts <sauvegarde>
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { classement } from '../moteur/src/classement.ts';
import { entrees, mettreAJour, reliquesDe, tresor } from '../moteur/src/economie.ts';
import { VAISSEAUX, VALEUR, type IdVaisseau } from '../moteur/src/contenu.ts';
import { IDS_PROFILS, PROFILS } from '../moteur/src/bots/profils.ts';
import { combattantAuSol } from '../moteur/src/bots/contexte.ts';
import { maxPlanetes, placesPrises } from '../moteur/src/monde.ts';
import type { Joueur } from '../moteur/src/types.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const p of m.planetes) if (!p.detruite) mettreAJour(p, m.t);
const points = new Map(classement(m).map((l) => [l.joueur.id, l.points]));
const med = (x: number[]): number => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)] ?? 0;
const k = (x: number): string => (x >= 1e9 ? `${(x / 1e9).toFixed(1)} G` : x >= 1e6 ? `${(x / 1e6).toFixed(1)} M` : x >= 1e3 ? `${(x / 1e3).toFixed(0)} k` : x.toFixed(0));

/** Unités du joueur, sur ses planètes (en position ou à l'abri) et en vol. */
function unites(j: Joueur): Partial<Record<IdVaisseau, number>> {
  const u: Partial<Record<IdVaisseau, number>> = {};
  const ajouter = (v: Partial<Record<IdVaisseau, number>>): void => {
    for (const [id, n] of entrees(v)) u[id] = (u[id] ?? 0) + n;
  };
  for (const id of j.planetes) {
    ajouter(m.planetes[id].vaisseaux);
    ajouter(m.planetes[id].abri);
  }
  for (const f of m.flottes.values()) if (f.proprietaire === j.id) ajouter(f.vaisseaux);
  return u;
}

console.log(
  `Jour ${(m.t / 86400).toFixed(0)} · prix (valeur de base) : ` +
    (['metal', 'cristal', 'hydrogene', 'mana', 'uranium'] as const).map((r) => `${r} ${m.bourse.reference[r].toFixed(2)} (${VALEUR[r]})`).join(', ') +
    ` · colonies prises ${m.stats.captures} sur ${m.stats.invasions} invasions · reliques volées ${m.stats.reliquesVolees}`,
);
for (const profil of IDS_PROFILS) {
  const js = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif && j.planetes.length > 0);
  if (js.length === 0) continue;
  const planetes = (j: Joueur) => j.planetes.map((id) => m.planetes[id]);
  const somme = (j: Joueur, f: (p: ReturnType<typeof planetes>[number]) => number): number => planetes(j).reduce((s, p) => s + f(p), 0);
  const compte = (j: Joueur, garde: (id: IdVaisseau) => boolean): number =>
    entrees(unites(j)).reduce((s, [id, n]) => s + (garde(id) ? n : 0), 0);
  const jours = (j: Joueur): number => Math.max(1, (m.t - j.arrivee) / 86400);
  const ligne = (nom: string, f: (j: Joueur) => number, format: (x: number) => string = k): string => `${nom} ${format(med(js.map(f)))}`;
  console.log(
    `\n${PROFILS[profil].nom} (${js.length})\n  ` +
      [
        ligne('points', (j) => points.get(j.id) ?? 0),
        ligne('planètes', (j) => j.planetes.length, String),
        ligne('sur gisement de mana', (j) => planetes(j).filter((p) => p.gisements.mana > 0).length, String),
        ligne('mana/h', (j) => somme(j, (p) => p.prodParSec.mana * 3600)),
        ligne('mana en stock', (j) => somme(j, (p) => p.stock.mana)),
        ligne('tour', (j) => Math.max(...planetes(j).map((p) => p.batiments.tourArcanes)), String),
        ligne('arcanes', (j) => j.recherches.arcanes, String),
        ligne('entraînement', (j) => j.recherches.entrainementMystique, String),
        ligne('divination', (j) => j.recherches.divination, String),
      ].join(' · ') +
      '\n  ' +
      [
        ligne('maîtres', (j) => compte(j, (id) => id === 'maitreMagicien')),
        ligne('mages de combat', (j) => compte(j, (id) => combattantAuSol(id) && VAISSEAUX[id].sort !== undefined)),
        ligne('mages défensifs', (j) => compte(j, (id) => id === 'mageDefensif')),
        ligne('lanceurs de sorts', (j) => compte(j, (id) => ['envouteur', 'kamikaze', 'exorciste', 'technoPretre'].includes(id))),
        ligne('transporteurs', (j) => compte(j, (id) => id === 'cargo' || id === 'navette')),
        ligne('vaisseaux de combat', (j) => compte(j, (id) => !VAISSEAUX[id].terrestre && VAISSEAUX[id].attaque >= 20)),
      ].join(' · ') +
      '\n  ' +
      [
        ligne('raids/jour', (j) => j.bilan.raids / jours(j), (x) => x.toFixed(1)),
        `sans raid ${js.filter((j) => j.bilan.raids === 0).length}`,
        ligne('pillé', (j) => j.bilan.pille),
        ligne('subis/jour', (j) => j.bilan.raidsSubis / jours(j), (x) => x.toFixed(1)),
        ligne('perdu au pillage', (j) => j.bilan.pillageSubi),
        ligne('pertes', (j) => j.bilan.pertes),
      ].join(' · ') +
      '\n  ' +
      [
        ligne('trésor', (j) => tresor(m, j)),
        ligne('piraté subi', (j) => j.bilan.pirateSubi),
        ligne('offres en bourse', (j) => m.bourse.ordres.filter((o) => o.joueur === j.id).length, String),
        `reliques ${js.reduce((s, j) => s + reliquesDe(m, j).length, 0)}`,
        `places de planète libres ${js.filter((j) => maxPlanetes(j) > placesPrises(j)).length} bots`,
      ].join(' · '),
  );
}
