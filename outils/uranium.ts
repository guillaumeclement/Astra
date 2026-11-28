// Usages de l'uranium dans une partie simulée.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { classement } from '../moteur/src/classement.ts';
import { debitActuel, mettreAJour } from '../moteur/src/economie.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const q of m.planetes) mettreAJour(q, m.t);
const reacteurs = m.planetes.filter((q) => q.batiments.reacteurFission > 0);
const auRalenti = reacteurs.filter((q) => debitActuel(q) !== q.prodParSec).length;
const niv = reacteurs.reduce((a, q) => a + q.batiments.reacteurFission, 0) / Math.max(1, reacteurs.length);
console.log(`Réacteurs : ${reacteurs.length} planètes (niveau moyen ${niv.toFixed(1)}), dont ${auRalenti} à court d'uranium`);
const somme = (f: (q: (typeof m.planetes)[number]) => number) => m.planetes.reduce((a, q) => a + f(q), 0);
console.log(`Défenses : canons lourds ${somme((q) => q.defenses.canonLourd ?? 0)}, batteries à plasma ${somme((q) => q.defenses.plasma ?? 0)}`);
const actifs = m.joueurs.filter((j) => j.bot && !j.bot.inactif);
const moy = (f: (j: (typeof actifs)[number]) => number) => (actifs.reduce((a, j) => a + f(j), 0) / actifs.length).toFixed(1);
console.log(`Recherches (bots actifs) : fission ${moy((j) => j.recherches.fissionControlee)} · armement ${moy((j) => j.recherches.armement)} · part armement ≥ 6 : ${(actifs.filter((j) => j.recherches.armement >= 6).length / actifs.length * 100).toFixed(0)} %`);
const combats = m.joueurs.flatMap((j) => j.messages).filter((x) => x.type === 'combat' && x.munitions).length;
console.log(`Uranium stocké : ${(somme((q) => q.stock.uranium) / 1e6).toFixed(1)} M · prix de référence uranium ${m.bourse.reference.uranium.toFixed(2)}, mana ${m.bourse.reference.mana.toFixed(2)}`);
console.log(`Dernières transactions d'uranium : ${m.bourse.historique.uranium.slice(0, 6).map((t) => `${t.quantite}@${t.prix}`).join(', ')}`);
console.log(`Combats avec munitions vus par le joueur : ${combats} · transactions ${m.stats.transactions}`);
const n1 = classement(m)[0];
console.log(`n°1 : ${n1.joueur.bot?.profil} ${Math.round(n1.points)} pts`);
