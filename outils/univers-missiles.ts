// Univers de test pour les captures : hackers, piratage subi et réussi, rapport d'espionnage avec agents.
import { writeFileSync } from 'node:fs';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { envoyerFlotte } from '../moteur/src/commandes.ts';
import { mettreAJour, recalculer } from '../moteur/src/economie.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { JOUR } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 300, graine: 5, avecJoueur: true, etalementArriveesJours: 1, vitesseEco: 0.5, vitesseFlotte: 1 });
avancerJusqua(m, 6 * JOUR);
const moi = m.joueurs.find((j) => !j.estBot)!;
const p = m.planetes[moi.planetes[0]];
mettreAJour(p, m.t);
Object.assign(p.batiments, { laboratoire: 3, centreEspionnage: 2, chantierSpatial: 3, usineRobotique: 2, mineMetal: 8, mineCristal: 6, comptoir: 5, centraleSolaire: 8 });
Object.assign(moi.recherches, { informatique: 3, espionnage: 3, propulsion: 2, energie: 2 });
recalculer(m, p);
p.stock.metal = 60000;
p.stock.cristal = 40000;
p.stock.hydrogene = 20000;
p.stock.credits = 30000;
p.agents = { hacker: 50 };
p.vaisseaux = { sonde: 8, chasseur: 1 };
moi.recherches.ogives = 3; p.batiments.siloMissiles = 2; p.batiments.generateurBouclier = 4; p.batiments.centraleSolaire = 14; recalculer(m, p);
p.missiles = { missileLeger: 8, missileMoyen: 4 }; p.abri = { cuirasse: 6, croiseur: 12 }; p.bouclierNucleaire = { valeur: 120, t: m.t }; p.stock.uranium = 20000;

// Une cible bot proche : espionnée, puis piratée par une sonde sacrifiée.
const cible = m.planetes.find((q) => q.proprietaire !== moi.id && q.coord.g === p.coord.g && Math.abs(q.coord.s - p.coord.s) < 15)!;
mettreAJour(cible, m.t);
cible.stock.credits = 120000;
cible.agents = { hacker: 12 };
const espion = envoyerFlotte(m, moi.id, p.id, cible.coord, 'espionnage', { sonde: 6 });
const attaque = envoyerFlotte(m, moi.id, p.id, cible.coord, 'attaque', { sonde: 1 });
console.log('espion', espion, 'attaque', attaque);

// Un pirate bot avec plus de hackers attaque notre planète avec un chasseur.
const pirate = m.planetes.find((q) => q.proprietaire !== moi.id && q !== cible && q.coord.g === p.coord.g)!;
mettreAJour(pirate, m.t);
pirate.agents = { hacker: 80 };
pirate.vaisseaux.chasseur = (pirate.vaisseaux.chasseur ?? 0) + 1;
pirate.stock.hydrogene += 5000;
m.joueurs[pirate.proprietaire].recherches.propulsion = Math.max(1, m.joueurs[pirate.proprietaire].recherches.propulsion);
const raid = envoyerFlotte(m, pirate.proprietaire, pirate.id, p.coord, 'attaque', { chasseur: 1 });
console.log('raid pirate', raid);

const fin = Math.max(...[...m.flottes.values()].filter((f) => f.proprietaire === moi.id || f.cible.p === p.coord.p).map((f) => f.arrivee));
avancerJusqua(m, fin + 60);
mettreAJour(p, m.t);
console.log('messages', moi.messages.map((x) => x.type + (x.type === 'combat' ? JSON.stringify(x.piratage) : '')));
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));

