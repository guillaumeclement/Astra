// Combats à valeur égale entre vaisseaux, troupes et défenses (sans recherche).
import { combattre, groupesCombat } from '../moteur/src/combat.ts';
import { DEFENSES, VAISSEAUX } from '../moteur/src/contenu.ts';
import { valeur, zeroRecherches } from '../moteur/src/economie.ts';

const j = { recherches: zeroRecherches() } as Parameters<typeof groupesCombat>[0];
const BUDGET = 3_750_000;
const combien = (id: string): number => {
  const d = (VAISSEAUX as Record<string, { cout: any }>)[id] ?? (DEFENSES as Record<string, { cout: any }>)[id];
  return Math.round(BUDGET / valeur(d.cout));
};
const camp = (id: string) => (id in DEFENSES ? [{}, { [id]: combien(id) }] : [{ [id]: combien(id) }, {}]) as [any, any];

function duel(a: string, d: string): void {
  const [va] = camp(a);
  const [vd, dd] = camp(d);
  const r = combattre(groupesCombat(j, va), groupesCombat(j, vd, dd));
  const perte = (gs: typeof r.attaquant) => gs.reduce((s, g) => s + (g.initial - g.nb) / g.initial, 0) / gs.length;
  console.log(
    `${String(combien(a)).padStart(6)} ${a.padEnd(13)} contre ${String(combien(d)).padStart(6)} ${d.padEnd(13)} → ${r.vainqueur.padEnd(10)} ` +
      `${r.rounds} rounds · pertes attaquant ${(perte(r.attaquant) * 100).toFixed(0)} % · défenseur ${(perte(r.defenseur) * 100).toFixed(0)} %`,
  );
}

for (const vaisseau of ['chasseur', 'intercepteur', 'croiseur', 'cuirasse']) {
  for (const sol of ['infanterie', 'specialiste', 'char', 'charNucleaire', 'tourelle', 'canonLourd']) duel(vaisseau, sol);
}
duel('chasseur', 'croiseur');
duel('croiseur', 'cuirasse');
