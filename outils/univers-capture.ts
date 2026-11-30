// Univers de test pour les captures de la capture d'une colonie : le joueur a une place de planète libre, une
// flotte et des troupes ; un bot voisin a une colonie développée et sans défense, que le joueur peut envahir ;
// une colonie du joueur est occupée par un autre bot (bandeau de l'aperçu, sortie).
// Usage : node outils/univers-capture.ts <sortie.json>   (étapes : captures/capture.json)
import { writeFileSync } from 'node:fs';
import { CAPTURE, res } from '../moteur/src/contenu.ts';
import { recalculer } from '../moteur/src/economie.ts';
import { distance } from '../moteur/src/galaxie.ts';
import { creerPlanete, emplacementLibre, planifier } from '../moteur/src/monde.ts';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { JOUR } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 100, galaxies: 1, graine: 5, avecJoueur: true, vitesseEco: 1, vitesseFlotte: 2 });
avancerJusqua(m, JOUR);
const moi = m.joueurs.find((j) => !j.estBot)!;
const mere = m.planetes[moi.planetes[0]];
const voisins = m.joueurs
  .filter((j) => j.bot && !j.supprime && j.planetes.length > 0)
  .sort((a, b) => distance(m.planetes[a.planetes[0]].coord, mere.coord) - distance(m.planetes[b.planetes[0]].coord, mere.coord));
const [victime, occupant] = voisins;
for (const j of [moi, victime, occupant]) j.pointsInvestis = Math.max(j.pointsInvestis, 100_000);
Object.assign(moi.recherches, { informatique: 6, astrophysique: 5, propulsion: 4 });
mere.vaisseaux = { croiseur: 60, cargo: 40, infanterie: 3000 };
mere.stock = res(900_000, 400_000, 300_000, { nourriture: 50_000 });

// La colonie du bot, dans le système du joueur : développée, sans défense.
const cible = creerPlanete(m, victime, emplacementLibre(m, m.rng, { g: mere.coord.g, sMin: mere.coord.s, sMax: mere.coord.s })!, 'Colonie minière');
Object.assign(cible.batiments, { mineMetal: 18, mineCristal: 16, extracteurH: 12, centraleSolaire: 20, usineRobotique: 5 });
recalculer(m, cible);
cible.stock = res(250_000, 120_000, 40_000);

// Une colonie du joueur, occupée par un autre bot depuis deux heures.
const perdue = creerPlanete(m, moi, emplacementLibre(m, m.rng, { g: mere.coord.g, sMin: mere.coord.s, sMax: mere.coord.s })!, 'Avant-poste');
Object.assign(perdue.batiments, { mineMetal: 14, mineCristal: 12, centraleSolaire: 16 });
recalculer(m, perdue);
perdue.abri = { croiseur: 30 };
perdue.garnison = { infanterie: 800 };
perdue.occupation = { occupant: occupant.id, debut: m.t - 2 * 3600, fin: m.t - 2 * 3600 + CAPTURE.duree };
occupant.occupations.push(perdue.id);
planifier(m, { t: perdue.occupation.fin, type: 'finOccupation', planete: perdue.id });

writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
console.log(`cible : ${cible.nom} de ${victime.nom} [${cible.coord.g}:${cible.coord.s}:${cible.coord.p}] · occupée : ${perdue.nom} par ${occupant.nom}`);
