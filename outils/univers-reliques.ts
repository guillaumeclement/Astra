// Univers de test pour les captures des reliques : au jour 3, le joueur prend une relique d'une attaque.
// Usage : node outils/univers-reliques.ts <sortie.json>   (étapes : captures/reliques.json)
import { writeFileSync } from 'node:fs';
import { RELIQUES, RESSOURCES } from '../moteur/src/contenu.ts';
import { envoyerFlotte } from '../moteur/src/commandes.ts';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';

const m = creerUnivers({ nbBots: 200, galaxies: 1, graine: 5, avecJoueur: true, vitesseEco: 0.5, vitesseFlotte: 1 });
avancerJusqua(m, RELIQUES.apparition);
const moi = m.joueurs.find((j) => !j.estBot)!;
const mere = m.planetes[moi.planetes[0]];
// La relique la plus proche : une flotte écrasante va la prendre.
const visee = RESSOURCES.map((r) => m.planetes[m.reliques[r]!]).sort((a, b) => Math.abs(a.coord.s - mere.coord.s) - Math.abs(b.coord.s - mere.coord.s))[0];
mere.vaisseaux = { cuirasse: 400, cargo: 50 };
mere.stock.hydrogene = 1e7;
moi.recherches.informatique = 4;
const r = envoyerFlotte(m, moi.id, mere.id, visee.coord, 'attaque', { cuirasse: 400, cargo: 50 });
if (!r.ok) throw new Error(r.raison);
avancerJusqua(m, m.flottes.get(r.id!)!.arrivee);
console.log('reliques du joueur :', RESSOURCES.filter((x) => m.reliques[x] !== null && m.planetes[m.reliques[x]!].proprietaire === moi.id));
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
