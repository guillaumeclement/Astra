// Progression des bots selon leur âge : points médians par profil et par tranche d'âge, et, pour les bots pacifiques
// les plus anciens, ce qui freine leur croissance (planètes à l'arrêt, stock face au prix de la prochaine mine, pillage).
// Usage : node outils/progression.ts <sauvegarde.json> [âge minimal des anciens, en jours (120)]
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { classement } from '../moteur/src/classement.ts';
import { coutNiveau, debitActuel, mettreAJour } from '../moteur/src/economie.ts';
import { BATIMENTS, PILLABLES, VALEUR } from '../moteur/src/contenu.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';
import { JOUR } from '../moteur/src/temps.ts';
import type { Joueur } from '../moteur/src/types.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const ancien = Number(process.argv[3] ?? 120);
for (const p of m.planetes) if (!p.detruite) mettreAJour(p, m.t);
const points = new Map(classement(m).map((l) => [l.joueur.id, l.points]));
const med = (x: number[]): number => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)] ?? 0;
const k = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : `${Math.round(n / 1e3)} k`);
const age = (j: Joueur): number => (m.t - j.arrivee) / JOUR;
const actifs = m.joueurs.filter((j) => j.bot && !j.bot.inactif && !j.supprime && j.planetes.length > 0 && age(j) >= 0);

// ── Points médians par tranche d'âge ──
const tranches: [string, number, number][] = [['0-30', 0, 30], ['30-60', 30, 60], ['60-120', 60, 120], ['120-200', 120, 200], ['200-300', 200, 300], ['300+', 300, Infinity]];
console.log(`Jour ${(m.t / JOUR).toFixed(0)} · ${actifs.length} bots actifs\n`);
console.log(`Points médians par âge (jours de jeu) — effectif entre parenthèses`);
console.log(`${'profil'.padEnd(9)}${tranches.map(([n]) => n.padStart(16)).join('')}`);
for (const profil of IDS_PROFILS) {
  const cases = tranches.map(([, a, b]) => {
    const pts = actifs.filter((j) => j.bot!.profil === profil && age(j) >= a && age(j) < b).map((j) => points.get(j.id) ?? 0);
    return pts.length ? `${k(med(pts))} (${pts.length})` : '—';
  });
  console.log(`${profil.padEnd(9)}${cases.map((c) => c.padStart(16)).join('')}`);
}

// ── Freins des bots pacifiques anciens ──
// Avec le regroupement, un bot pacifique ne mène qu'un chantier de bâtiment à la fois : ses autres planètes l'approvisionnent.
// Une forte part de planètes « sans chantier » est donc normale ; le plafonnement se lit surtout dans les points selon l'âge.
console.log(`\nBots pacifiques de ${ancien} jours et plus`);
for (const profil of ['mineur', 'tortue'] as const) {
  const anciens = actifs.filter((j) => j.bot!.profil === profil && age(j) >= ancien);
  if (anciens.length === 0) continue;
  const planetes = anciens.flatMap((j) => j.planetes.map((id) => m.planetes[id]));
  const arret = planetes.filter((p) => !p.construction && p.fileBatiments.length === 0).length;
  // Stock de métal et prix de la prochaine mine de métal, en heures de production de métal de la planète.
  const heures = (x: number, p: (typeof planetes)[number]): number => x / Math.max(1e-9, debitActuel(p).metal * 3600);
  const stockH = planetes.map((p) => heures(p.stock.metal, p));
  const mineH = planetes.map((p) => heures(coutNiveau(BATIMENTS.mineMetal, p.batiments.mineMetal + 1).metal, p));
  // Pillage subi par jour de jeu, rapporté à la production pillable du moment (valeur pondérée).
  const parts = anciens.map((j) => {
    let prod = 0;
    for (const id of j.planetes) {
      const d = debitActuel(m.planetes[id]);
      for (const r of PILLABLES) prod += Math.max(0, d[r]) * VALEUR[r] * JOUR;
    }
    return prod > 0 ? j.bilan.pillageSubi / age(j) / prod : 0;
  });
  console.log(
    `  ${profil.padEnd(7)} ${anciens.length} bots, ${planetes.length} planètes · sans chantier ${Math.round((100 * arret) / planetes.length)} % · ` +
      `stock de métal ${med(stockH).toFixed(0)} h · prochaine mine ${med(mineH).toFixed(0)} h · ` +
      `pillage subi ${Math.round(100 * med(parts))} % de la production (médiane)`,
  );
}
