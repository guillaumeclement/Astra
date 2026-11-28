// Ordres de bourse ouverts par ressource et sens, et stocks de mana par profil.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const compte: Record<string, { n: number; q: number }> = {};
for (const o of m.bourse.ordres) {
  const k = `${o.sens} ${o.ressource}`;
  compte[k] ??= { n: 0, q: 0 };
  compte[k].n++;
  compte[k].q += o.quantite;
}
for (const [k, v] of Object.entries(compte).sort()) console.log(`${k.padEnd(18)} ${String(v.n).padStart(5)} ordres · ${Math.round(v.q).toLocaleString('fr-FR')}`);
const h = m.bourse.historique.mana ?? [];
console.log(`Historique mana : ${h.length} transactions récentes, ${h.slice(0, 5).map((t) => `${t.quantite}@${t.prix}`).join(', ')}`);
const parJoueur = new Map<number, number>();
for (const o of m.bourse.ordres) parJoueur.set(o.joueur, (parJoueur.get(o.joueur) ?? 0) + 1);
const raideurs = m.joueurs.filter((j) => j.bot?.profil === 'raideur' && !j.bot.inactif);
const pleins = raideurs.filter((j) => (parJoueur.get(j.id) ?? 0) >= 4).length;
const ventesMana = raideurs.filter((j) => m.bourse.ordres.some((o) => o.joueur === j.id && o.ressource === 'mana' && o.sens === 'vente')).length;
console.log(`Raideurs actifs ${raideurs.length} · avec 4 ordres ouverts ${pleins} · avec une vente de mana ouverte ${ventesMana}`);
