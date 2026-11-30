// Univers de test pour les captures de la tour des arcanes (maîtres magiciens).
// Usage : node univers-maitres.ts <sortie.json>
import { writeFileSync } from 'node:fs';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { construireUnites } from '../moteur/src/commandes.ts';
import { mettreAJour, recalculer } from '../moteur/src/economie.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { JOUR } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 100, graine: 5, avecJoueur: true, etalementArriveesJours: 1, vitesseEco: 0.5, vitesseFlotte: 1 });
avancerJusqua(m, 2 * JOUR);
const moi = m.joueurs.find((j) => !j.estBot)!;
const p = m.planetes[moi.planetes[0]];
mettreAJour(p, m.t);
Object.assign(p.batiments, { laboratoire: 3, caserne: 3, tourArcanes: 2, usineRobotique: 2, mineMetal: 9, mineCristal: 7, centraleSolaire: 10 });
recalculer(m, p);
Object.assign(p.stock, { metal: 80000, cristal: 50000, hydrogene: 20000, credits: 60000, nourriture: 40000, mana: 12000 });
p.vaisseaux.maitreMagicien = 3;
p.abri.maitreMagicien = 1;
console.log(construireUnites(m, moi.id, p.id, 'maitreMagicien', 2));
console.log(construireUnites(m, moi.id, p.id, 'envouteur', 12));
console.log(construireUnites(m, moi.id, p.id, 'exorciste', 10));
avancerJusqua(m, m.t + 600);
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
