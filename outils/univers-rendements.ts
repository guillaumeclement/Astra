// Univers de test pour les captures des rendements d'emplacement (aperçu, galaxie) : le joueur a une colonie sur un gisement.
// Usage : node outils/univers-rendements.ts <sortie.json>
import { writeFileSync } from 'node:fs';
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { creerPlanete, gisementsEn, planeteEn } from '../moteur/src/monde.ts';
import { recalculer } from '../moteur/src/economie.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';

const m = creerUnivers({ nbBots: 200, graine: 5, avecJoueur: true, vitesseEco: 0.5, vitesseFlotte: 1 });
avancerJusqua(m, 3600);
const moi = m.joueurs.find((j) => !j.estBot)!;
const mere = m.planetes[moi.planetes[0]];
// Une colonie sur la position libre la plus riche en mana du système de la planète mère (ou d'un système voisin).
let colonie = null;
for (let ds = 0; ds < 30 && !colonie; ds++) {
  const s = mere.coord.s + ds;
  for (let p = 1; p <= 15; p++) {
    const c = { g: mere.coord.g, s, p };
    if (!planeteEn(m, c) && gisementsEn(m.config.graine, c).mana > 0) {
      colonie = creerPlanete(m, moi, c, 'Colonie');
      break;
    }
  }
}
if (colonie) {
  Object.assign(colonie.batiments, { mineMetal: 6, mineCristal: 5, extracteurH: 4, fermeHydroponique: 3, puitsMana: 3, centraleSolaire: 8 });
  recalculer(m, colonie);
  console.log('colonie', colonie.coord, colonie.temperature, colonie.gisements);
}
writeFileSync(process.argv[2], serialiser(m, Date.now() - m.t * 1000));
