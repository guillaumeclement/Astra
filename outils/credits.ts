// Crédits produits (intégration horaire du débit) face aux crédits piratés et investis en hackers.
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { AGENTS } from '../moteur/src/contenu.ts';
import { HEURE, JOUR } from '../moteur/src/temps.ts';

const k = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} G` : `${(n / 1e6).toFixed(0)} M`);
const m = creerUnivers({ nbBots: 1000, graine: 1, avecJoueur: true, vitesseEco: 8, vitesseFlotte: 8 });
let produits = 0;
for (let h = 1; h <= 30 * 24; h++) {
  avancerJusqua(m, h * HEURE);
  for (const p of m.planetes) produits += Math.max(0, p.prodParSec.credits) * HEURE;
  if (h % (10 * 24) === 0) {
    let hackers = 0;
    for (const p of m.planetes) hackers += p.agents.hacker ?? 0;
    console.log(
      `jour ${h / 24} : crédits produits ${k(produits)} · piratés ${k(m.stats.piratage)} (${((m.stats.piratage / produits) * 100).toFixed(0)} % de la production) · hackers en vie ${(hackers / 1e6).toFixed(1)} M (${k(hackers * AGENTS.hacker.cout.credits)} crédits)`,
    );
  }
}
void JOUR;
