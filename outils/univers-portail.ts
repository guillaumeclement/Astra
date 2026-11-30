// Univers de test pour les captures du portail : le joueur a trois planètes à portail (niveaux 3, 2 et 1),
// une flotte et des ressources sur sa planète mère.
// Usage : node outils/univers-portail.ts <sortie.json>   (étapes : captures/portail.json)
import { writeFileSync } from 'node:fs';
import { res } from '../moteur/src/contenu.ts';
import { recalculer } from '../moteur/src/economie.ts';
import { creerPlanete, emplacementLibre } from '../moteur/src/monde.ts';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { JOUR } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 100, galaxies: 1, graine: 5, avecJoueur: true, vitesseEco: 1, vitesseFlotte: 2 });
avancerJusqua(m, JOUR);
const moi = m.joueurs.find((j) => !j.estBot)!;
const mere = m.planetes[moi.planetes[0]];
const avantPoste = creerPlanete(m, moi, emplacementLibre(m, m.rng)!, 'Avant-poste');
const mine = creerPlanete(m, moi, emplacementLibre(m, m.rng)!, 'Mine');
Object.assign(moi.recherches, { propulsion: 7, energie: 6, astrophysique: 4, informatique: 4 });
Object.assign(mere.batiments, { usineRobotique: 8, chantierSpatial: 6, centraleSolaire: 14, mineMetal: 14, mineCristal: 12, comptoir: 10, portail: 3 });
Object.assign(avantPoste.batiments, { usineRobotique: 4, chantierSpatial: 6, centraleSolaire: 8, portail: 2 });
Object.assign(mine.batiments, { usineRobotique: 4, chantierSpatial: 6, centraleSolaire: 8, portail: 1 });
for (const p of [mere, avantPoste, mine]) recalculer(m, p);
mere.vaisseaux = { cuirasse: 20, chasseur: 50, infanterie: 200 };
mere.stock = res(900_000, 400_000, 120_000, { nourriture: 50_000, mana: 4000 });
moi.credits = 250_000;
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
console.log('planètes du joueur :', moi.planetes.map((id) => `${m.planetes[id].nom} (portail ${m.planetes[id].batiments.portail})`).join(', '));
