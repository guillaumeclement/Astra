// Univers de test : le joueur a assez de points pour que des voisins faibles soient sous protection des débutants.
import { writeFileSync } from 'node:fs';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { pointsApprox, protegeDe } from '../moteur/src/classement.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { JOUR } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 300, graine: 5, avecJoueur: true, etalementArriveesJours: 1, vitesseEco: 0.5, vitesseFlotte: 1 });
avancerJusqua(m, 1.5 * JOUR);
const moi = m.joueurs.find((j) => !j.estBot)!;
moi.pointsInvestis = 1500;
const p = m.planetes[moi.planetes[0]];
// Deux bots déplacés dans le système du joueur (les index sont reconstruits au chargement) : un faible, un établi.
const occupees = new Set(m.planetes.filter((q) => q.coord.g === p.coord.g && q.coord.s === p.coord.s).map((q) => q.coord.p));
const libres = Array.from({ length: 15 }, (_, i) => i + 1).filter((x) => !occupees.has(x));
const faible = m.planetes.find((q) => m.joueurs[q.proprietaire].estBot && protegeDe(m, moi, m.joueurs[q.proprietaire]))!;
const fort = m.planetes.find((q) => m.joueurs[q.proprietaire].estBot && q !== faible)!;
m.joueurs[fort.proprietaire].pointsInvestis += 800;
faible.coord = { g: p.coord.g, s: p.coord.s, p: libres[0] };
fort.coord = { g: p.coord.g, s: p.coord.s, p: libres[1] };
const voisins = m.planetes.filter((q) => q.coord.g === p.coord.g && q.coord.s === p.coord.s && q.proprietaire !== moi.id);
for (const q of voisins) {
  const j = m.joueurs[q.proprietaire];
  console.log(q.coord, j.nom, pointsApprox(m, j).toFixed(0), protegeDe(m, moi, j) ? 'protégé' : '');
}
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
