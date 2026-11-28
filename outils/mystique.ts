// Adoption des recherches mystiques par profil, et marché du mana.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { classement } from '../moteur/src/classement.ts';
import { mettreAJour } from '../moteur/src/economie.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const q of m.planetes) mettreAJour(q, m.t);
for (const profil of IDS_PROFILS) {
  const js = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif);
  const moy = (id: 'arcanes' | 'divination' | 'entrainementMystique') => (js.reduce((a, j) => a + j.recherches[id], 0) / js.length).toFixed(1);
  console.log(`${profil.padEnd(8)} arcanes ${moy('arcanes')} · divination ${moy('divination')} · entraînement ${moy('entrainementMystique')}`);
}
const n1 = classement(m)[0];
console.log(`n°1 : ${n1.joueur.bot?.profil} ${Math.round(n1.points)} pts`);
const mana = m.planetes.reduce((a, q) => a + q.stock.mana, 0);
console.log(`Mana stocké dans l'univers : ${(mana / 1e6).toFixed(1)} M · prix de référence mana ${m.bourse.reference.mana.toFixed(2)}, uranium ${m.bourse.reference.uranium.toFixed(2)}`);
const h = m.bourse.historique.mana;
console.log(`Dernières transactions de mana : ${h.slice(0, 8).map((t) => `${t.quantite}@${t.prix}`).join(', ')}`);
console.log(`Transactions ${m.stats.transactions} · conversions ${m.stats.conversions}`);
