// Pourquoi les meilleurs n'ont « que » ~160 k points : dépensé vs stocké vs perdu, planètes, production.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { classement } from '../moteur/src/classement.ts';
import { mettreAJour, sommeCouts, total } from '../moteur/src/economie.ts';
import { DEFENSES, RESSOURCES, VAISSEAUX } from '../moteur/src/contenu.ts';
import { maxPlanetes } from '../moteur/src/monde.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const q of m.planetes) mettreAJour(q, m.t);
const k = (n: number): string => `${(n / 1000).toFixed(0)} k`;
const lignes = classement(m).slice(0, 10);
console.log('rang profil   points | bâtim.+rech. | unités | stock non dépensé (dont cristal) | pertes | planètes/max | mines moy. | robot | labo | prod/jour (valeur brute)');
let i = 0;
for (const l of lignes) {
  const j = l.joueur;
  const ps = j.planetes.map((id) => m.planetes[id]);
  const stock = ps.reduce((a, q) => a + total(q.stock), 0);
  const cristal = ps.reduce((a, q) => a + q.stock.cristal, 0);
  const unites = ps.reduce((a, q) => a + total(sommeCouts(q.vaisseaux, VAISSEAUX)) + total(sommeCouts(q.defenses, DEFENSES)), 0);
  const prodJour = ps.reduce((a, q) => a + RESSOURCES.reduce((s, r) => s + Math.max(0, q.prodParSec[r]), 0) * 86400, 0);
  const mines = ps.reduce((a, q) => a + (q.batiments.mineMetal + q.batiments.mineCristal) / 2, 0) / ps.length;
  const robot = Math.max(...ps.map((q) => q.batiments.usineRobotique));
  const labo = Math.max(...ps.map((q) => q.batiments.laboratoire));
  console.log(
    `${++i}. ${j.bot?.profil ?? 'humain'} ${l.points.toFixed(0)} | ${k(j.pointsInvestis * 1000 / 1000)} pts | ${(unites / 1e6).toFixed(1)} M | ` +
      `${(stock / 1e6).toFixed(0)} M (${(cristal / 1e6).toFixed(1)} M) | ${(j.bilan.pertes / 1e6).toFixed(0)} M | ${ps.length}/${maxPlanetes(j)} | ` +
      `${mines.toFixed(1)} | ${robot} | ${labo} | ${(prodJour / 1e6).toFixed(1)} M`,
  );
}
const r = lignes[0].joueur.recherches;
console.log('Recherches du n°1 :', JSON.stringify(r));
const p0 = m.planetes[lignes[0].joueur.planetes[0]];
console.log('Planète mère du n°1 :', JSON.stringify(Object.fromEntries(Object.entries(p0.batiments).filter(([, n]) => n > 0))));
console.log('Production/h du n°1 (planète mère) :', RESSOURCES.map((x) => `${x} ${Math.round(p0.prodParSec[x] * 3600)}`).join(', '));
