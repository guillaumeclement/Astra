// Stocks totaux de l'univers et les six planètes les plus riches, dans une sauvegarde.
// Usage : node stocks.ts <sauvegarde.json>
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { mettreAJour, total } from '../moteur/src/economie.ts';
import { RESSOURCES } from '../moteur/src/contenu.ts';
const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${(n / 1e3).toFixed(0)}k`);
for (const q of m.planetes) mettreAJour(q, m.t);
const somme = Object.fromEntries(RESSOURCES.map((r) => [r, 0])) as Record<string, number>;
for (const q of m.planetes) for (const r of RESSOURCES) somme[r] += q.stock[r];
console.log('Stocks totaux univers :', RESSOURCES.map((r) => `${r} ${k(somme[r])}`).join(', '));
const tri = [...m.planetes].sort((a, b) => total(b.stock) - total(a.stock)).slice(0, 6);
for (const q of tri) {
  const j = m.joueurs[q.proprietaire];
  console.log(`${j.bot?.profil}${j.bot?.inactif ? ' (inactif)' : ''} · ${RESSOURCES.map((r) => `${r} ${k(q.stock[r])}`).join(', ')} · mine ${q.batiments.mineMetal} fusion ${q.batiments.centraleFusion} ferme ${q.batiments.fermeHydroponique} comptoir ${q.batiments.comptoir}`);
}
