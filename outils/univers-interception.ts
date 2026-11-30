// Univers de test pour les captures de l'interception : un raideur vient de piller la planète mère du joueur
// et rentre chez lui, suivi ; le joueur a des intercepteurs à l'abri, et un réseau d'espions chez le raideur
// qui montre un de ses transports.
// Usage : node outils/univers-interception.ts <sortie.json>   (étapes : captures/interception.json)
import { writeFileSync } from 'node:fs';
import { res } from '../moteur/src/contenu.ts';
import { corrompre, envoyerFlotte } from '../moteur/src/commandes.ts';
import { distance } from '../moteur/src/galaxie.ts';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { JOUR } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 100, galaxies: 1, graine: 5, avecJoueur: true, vitesseEco: 1, vitesseFlotte: 2 });
avancerJusqua(m, JOUR);
const moi = m.joueurs.find((j) => !j.estBot)!;
const mere = m.planetes[moi.planetes[0]];
// Le raideur : le bot le plus éloigné dans la galaxie (son retour laisse le temps de réagir).
const raideur = m.joueurs
  .filter((j) => j.bot && !j.supprime && j.planetes.length > 0)
  .sort((a, b) => distance(m.planetes[b.planetes[0]].coord, mere.coord) - distance(m.planetes[a.planetes[0]].coord, mere.coord))[0];
const base = m.planetes[raideur.planetes[0]];
for (const j of [moi, raideur]) {
  j.pointsInvestis = Math.max(j.pointsInvestis, 100_000);
  Object.assign(j.recherches, { informatique: 6, propulsion: 4, espionnage: 4 });
}
moi.credits = 500_000;
mere.agents.espion = 20;
mere.abri = { intercepteur: 400, cargo: 30 };
mere.vaisseaux = {};
mere.defenses = {};
mere.stock = res(900_000, 400_000, 300_000, { nourriture: 50_000 });
base.stock.hydrogene += 2_000_000;
base.vaisseaux = { cargo: 40, croiseur: 6 };
base.abri = {};

const reseau = corrompre(m, moi.id, mere.id, base.coord, 20);
if (!reseau.ok || reseau.id === undefined) throw new Error('réseau : ' + (reseau.ok ? '' : reseau.raison));
avancerJusqua(m, m.reseaux.get(reseau.id)!.arrivee);
base.vaisseaux = { cargo: 40, croiseur: 6 };
const raid = envoyerFlotte(m, raideur.id, base.id, mere.coord, 'attaque', { cargo: 30, croiseur: 6 });
if (!raid.ok || raid.id === undefined) throw new Error('raid : ' + (raid.ok ? '' : raid.raison));
const f = m.flottes.get(raid.id)!;
avancerJusqua(m, f.arrivee);
const voisine = { ...base.coord, p: base.coord.p === 1 ? 2 : 1 };
const transport = envoyerFlotte(m, raideur.id, base.id, voisine, 'transport', { cargo: 10 }, res(), 0.1);
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
console.log(`raid de ${raideur.nom} : butin ${Math.round(f.cargaison.metal + f.cargaison.cristal + f.cargaison.hydrogene)}, retour dans ${Math.round(f.retour - m.t)} s · transport ${transport.ok ? 'parti' : transport.raison}`);
