// Compositions personnelles des bots : part des bots de chaque profil qui veulent chaque unité, et sa part moyenne du budget.
// Usage : node outils/compositions.ts [tirages par profil] [graine]
import { compositionDuBot, IDS_PROFILS, PROFILS, type Composition } from '../moteur/src/bots/profils.ts';
import { DEFENSES, VAISSEAUX } from '../moteur/src/contenu.ts';

const nomUnite = (u: string): string => ((VAISSEAUX as Record<string, { nom: string }>)[u] ?? (DEFENSES as Record<string, { nom: string }>)[u]).nom;

const n = Number(process.argv[2] ?? 1000);
const graine = Number(process.argv[3] ?? 1);

for (const id of IDS_PROFILS) {
  const profil = PROFILS[id];
  console.log(`\n${profil.nom}`);
  for (const famille of ['flotte', 'defense', 'garnison'] as const) {
    const presence = new Map<string, number>();
    const part = new Map<string, number>();
    for (let k = 0; k < n; k++) {
      const c: Composition = compositionDuBot(profil, graine, k);
      const poids = Object.entries(c[famille]) as [string, number][];
      const somme = poids.reduce((s, [, p]) => s + p, 0);
      for (const [u, p] of poids) {
        presence.set(u, (presence.get(u) ?? 0) + 1);
        part.set(u, (part.get(u) ?? 0) + p / somme);
      }
    }
    const base = profil[famille] as Record<string, number>;
    const lignes = [...presence.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([u, nb]) => `${u in base ? '' : '+'}${nomUnite(u)} ${Math.round((nb / n) * 100)} % (${Math.round(((part.get(u) ?? 0) / nb) * 100)} %)`);
    console.log(`  ${famille.padEnd(8)} ${lignes.join(' · ') || '—'}`);
  }
}
console.log('\n+ : absente de la composition type du profil. Entre parenthèses : part moyenne du budget chez les bots qui la veulent.');
