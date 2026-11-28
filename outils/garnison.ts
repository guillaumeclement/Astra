// Garnison des bots d'un profil : composition, valeur et plafond.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { mettreAJour, sommeCouts, valeur, entrees, prerequisOk, tresor } from '../moteur/src/economie.ts';
import { VAISSEAUX } from '../moteur/src/contenu.ts';
import { PROFILS } from '../moteur/src/bots/profils.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const profil = (process.argv[3] ?? 'mineur') as keyof typeof PROFILS;
for (const q of m.planetes) mettreAJour(q, m.t);
const js = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif).slice(0, 6);
for (const j of js) {
  const progression = Math.max(...j.planetes.map((id) => m.planetes[id].batiments.mineMetal));
  const plafond = 1000 * (1 + progression) ** 2 * (1 + PROFILS[profil].partGarnison * 10);
  for (const id of j.planetes.slice(0, 2)) {
    const p = m.planetes[id];
    const g: Record<string, number> = {};
    // En position et à l'abri : les bots y mettent leur garnison avant de dormir ou face à une attaque.
    for (const [u, n] of entrees(p.vaisseaux)) if (VAISSEAUX[u].terrestre) g[u] = n;
    for (const [u, n] of entrees(p.abri)) if (VAISSEAUX[u].terrestre) g[u] = (g[u] ?? 0) + n;
    const v = valeur(sommeCouts(g, VAISSEAUX));
    const okMaitre = prerequisOk(j, p, VAISSEAUX.maitreMagicien.prerequis);
    console.log(
      `${j.nom} planète ${p.id} tour ${p.batiments.tourArcanes} caserne ${p.batiments.caserne} · garnison ${Math.round(v / 1000)}k / plafond ${Math.round(plafond / 1000)}k · maître ok ${okMaitre} · mana ${Math.round(p.stock.mana)} · nourriture ${Math.round(p.stock.nourriture)} · trésor ${Math.round(tresor(m, j))} · ${JSON.stringify(g)} · file caserne ${p.caserne.length}`,
    );
  }
}
