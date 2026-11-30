// Univers de test pour les captures de la file de construction.
// Usage : node univers-file.ts <sortie.json> [attente]  — « attente » : la tête de file manque de ressources.
import { writeFileSync } from 'node:fs';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { construireBatiment } from '../moteur/src/commandes.ts';
import { mettreAJour, recalculer } from '../moteur/src/economie.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { JOUR } from '../moteur/src/temps.ts';

const attente = process.argv[3] === 'attente';
const m = creerUnivers({ nbBots: 100, graine: 5, avecJoueur: true, etalementArriveesJours: 1, vitesseEco: 0.5, vitesseFlotte: 1 });
avancerJusqua(m, 2 * JOUR);
const moi = m.joueurs.find((j) => !j.estBot)!;
const p = m.planetes[moi.planetes[0]];
mettreAJour(p, m.t);
Object.assign(p.batiments, { laboratoire: 3, chantierSpatial: 2, usineRobotique: 2, mineMetal: 9, mineCristal: 7, extracteurH: 5, comptoir: 4, centraleSolaire: 10 });
Object.assign(moi.recherches, { informatique: 2, energie: 3 });
recalculer(m, p);
p.construction = null;
p.fileBatiments = [];
Object.assign(p.stock, { metal: 80000, cristal: 50000, hydrogene: 20000, credits: 20000 });
const ordre = ['mineMetal', 'mineMetal', 'usineRobotique', 'mineCristal', 'centraleFusion', 'laboratoire', 'mineMetal'] as const;
for (const id of ordre) console.log(id, construireBatiment(m, moi.id, p.id, id));
if (attente) {
  // La construction en cours se termine, et la suivante ne peut pas être payée.
  avancerJusqua(m, p.construction!.fin - 1);
  mettreAJour(p, m.t);
  Object.assign(p.stock, { metal: 200, cristal: 100, hydrogene: 50 });
  avancerJusqua(m, m.t + 1);
  console.log('construction', p.construction, 'file', p.fileBatiments, 'reprise', p.repriseFile && p.repriseFile - m.t);
}
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
