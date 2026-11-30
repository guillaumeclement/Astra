// Corruption, soldes et désertions au fil d'une partie (mêmes réglages que headless : graine 1, économie ×1 et flottes ×1, 2 galaxies).
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { JOUR } from '../moteur/src/temps.ts';

const bots = Number(process.argv[2] ?? 400);
const jours = Number(process.argv[3] ?? 60);
const m = creerUnivers({ nbBots: bots, graine: 1, vitesseEco: 1, vitesseFlotte: 1, galaxies: 2, systemes: 250, avecJoueur: false });
const k = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}G` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : n.toFixed(0));
let prec = { ...m.stats };
for (let jour = 5; jour <= jours; jour += 5) {
  avancerJusqua(m, jour * JOUR);
  const s = m.stats;
  const espions = m.planetes.reduce((a, p) => a + (p.agents.espion ?? 0), 0) + [...m.reseaux.values()].reduce((a, r) => a + r.espions, 0);
  console.log(
    `j${jour} · sur 5 j : corruption ${k(s.corruption - prec.corruption)} pillage ${k(s.pillage - prec.pillage)} · pots-de-vin ${k(s.potsDeVin - prec.potsDeVin)} soldes ${k(s.soldes - prec.soldes)} · pris ${k(s.espionsPris - prec.espionsPris)} déserteurs ${k(s.deserteurs - prec.deserteurs)} · espions ${k(espions)} · réseaux ${m.reseaux.size}`,
  );
  prec = { ...s };
}
