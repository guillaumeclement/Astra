// Univers de test pour les captures de l'espionnage (réseaux, fuite).
// Usage : node univers-espions.ts <sortie.json>
import { writeFileSync } from 'node:fs';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { corrompre } from '../moteur/src/commandes.ts';
import { mettreAJour, recalculer } from '../moteur/src/economie.ts';
import { periodeEspions } from '../moteur/src/espions.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { JOUR } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 100, graine: 5, avecJoueur: true, etalementArriveesJours: 1, vitesseEco: 0.5, vitesseFlotte: 1 });
avancerJusqua(m, 3 * JOUR);
const moi = m.joueurs.find((j) => !j.estBot)!;
const p = m.planetes[moi.planetes[0]];
mettreAJour(p, m.t);
Object.assign(p.batiments, { laboratoire: 4, centreEspionnage: 3, usineRobotique: 3, mineMetal: 12, mineCristal: 10, comptoir: 8, centraleSolaire: 14 });
Object.assign(moi.recherches, { espionnage: 5, informatique: 3 });
moi.pointsInvestis = 150;
recalculer(m, p);
Object.assign(p.stock, { metal: 80000, cristal: 50000, hydrogene: 20000, credits: 400000 });
p.agents.espion = 90;
p.agents.contreEspion = 25;
// Deux cibles proches : des bots établis.
const cibles = m.joueurs
  .filter((j) => j.bot && j.planetes.length > 0 && j.pointsInvestis > 40)
  .map((j) => m.planetes[j.planetes[0]])
  .sort((a, b) => Math.abs(a.coord.s - p.coord.s) - Math.abs(b.coord.s - p.coord.s))
  .slice(0, 2);
console.log(corrompre(m, moi.id, p.id, cibles[0].coord, 40));
console.log(corrompre(m, moi.id, p.id, cibles[1].coord, 25));
// Un bot corrompt la planète du joueur.
const b = m.joueurs[cibles[0].proprietaire];
const pb = m.planetes[b.planetes[0]];
b.recherches.espionnage = 4;
pb.agents.espion = 30;
pb.stock.credits += 200000;
console.log(corrompre(m, b.id, pb.id, p.coord, 30));
// Le premier réseau arrive et touche une remontée ; le second reste en route.
const premier = [...m.reseaux.values()][0];
avancerJusqua(m, premier.arrivee + periodeEspions(m) + 60);
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
console.log('réseaux', [...m.reseaux.values()].map((r) => ({ id: r.id, cible: r.cible, espions: r.espions, arrivee: r.arrivee - m.t })));
