// Abri, missiles et boucliers anti-nucléaires dans une partie simulée.
import { rythmeEco } from '../moteur/src/temps.ts';
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { VAISSEAUX } from '../moteur/src/contenu.ts';
import { bouclierNucleaireA, mettreAJour, nbUnites, sommeCouts, valeur } from '../moteur/src/economie.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const q of m.planetes) mettreAJour(q, m.t);
const somme = (f: (q: (typeof m.planetes)[number]) => number) => m.planetes.reduce((a, q) => a + f(q), 0);
const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} k` : n.toFixed(0));
console.log(`Frappes : ${m.stats.frappes} · combats ${m.stats.combats}`);
console.log(
  `Missiles en stock : légers ${somme((q) => q.missiles.missileLeger ?? 0)}, moyens ${somme((q) => q.missiles.missileMoyen ?? 0)}, lourds ${somme((q) => q.missiles.missileLourd ?? 0)} · silos ${somme((q) => (q.batiments.siloMissiles > 0 ? 1 : 0))} planètes`,
);
const gen = m.planetes.filter((q) => q.batiments.generateurBouclier > 0);
const b = gen.map((q) => bouclierNucleaireA(q, m.t, rythmeEco(m.config)));
console.log(
  `Générateurs : ${gen.length} planètes, ${somme((q) => q.batiments.generateurBouclier)} générateurs · bouclier moyen ${(b.reduce((a, x) => a + x, 0) / Math.max(1, b.length)).toFixed(0)}`,
);
const abri = somme((q) => valeur(sommeCouts(q.abri, VAISSEAUX)));
const position = somme((q) => valeur(sommeCouts(q.vaisseaux, VAISSEAUX)));
console.log(`Unités à l'abri : ${k(abri)} (valeur) contre ${k(position)} en position · planètes avec abri : ${m.planetes.filter((q) => nbUnites(q.abri) > 0).length}`);
const ogives = m.joueurs.filter((j) => j.bot && !j.bot.inactif && j.recherches.ogives > 0).length;
console.log(`Bots actifs avec Ogives nucléaires : ${ogives}`);
