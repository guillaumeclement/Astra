// Colonies des bots : combien, combien autorisées, développement et dates.
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { maxPlanetes } from '../moteur/src/monde.ts';
import { JOUR } from '../moteur/src/temps.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const m = creerUnivers({ nbBots: 1000, graine: 1, avecJoueur: true, vitesseEco: 8, vitesseFlotte: 8 });
for (const jour of [10, 20, 30]) {
  avancerJusqua(m, jour * JOUR);
  console.log(`\nJour ${jour} (×8)`);
  for (const profil of IDS_PROFILS) {
    const js = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif && j.planetes.length > 0);
    const n = js.map((j) => j.planetes.length);
    const max = js.map((j) => maxPlanetes(j));
    const auMax = js.filter((j) => j.planetes.length >= maxPlanetes(j)).length;
    let mere = 0;
    let colo = 0;
    let nbColo = 0;
    for (const j of js) {
      mere += m.planetes[j.planetes[0]].batiments.mineMetal;
      for (const id of j.planetes.slice(1)) {
        colo += m.planetes[id].batiments.mineMetal;
        nbColo++;
      }
    }
    const moy = (x: number[]) => (x.reduce((a, b) => a + b, 0) / x.length).toFixed(1);
    console.log(
      `  ${profil.padEnd(8)} planètes ${moy(n)} (autorisées ${moy(max)}, ${Math.round((auMax / js.length) * 100)} % au maximum) · astrophysique ${moy(js.map((j) => j.recherches.astrophysique))}` +
        ` · mine de métal : mère ${(mere / js.length).toFixed(1)}, colonies ${(colo / Math.max(1, nbColo)).toFixed(1)}`,
    );
  }
}
