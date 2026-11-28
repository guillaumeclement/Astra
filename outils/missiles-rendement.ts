// Rendement des missiles : valeur détruite par valeur de missiles tirés, contre chaque type de cible.
import { groupesCombat, salve } from '../moteur/src/combat.ts';
import { DEFENSES, MISSILES, VAISSEAUX } from '../moteur/src/contenu.ts';
import { valeur, zeroRecherches } from '../moteur/src/economie.ts';
const j = { recherches: zeroRecherches() } as any;
const cibles = ['tourelle', 'laser', 'canonLourd', 'plasma', 'infanterie', 'char', 'croiseur', 'cuirasse'];
console.log('rendement = valeur détruite / valeur des missiles (100 missiles, cible nombreuse, sans bouclier)');
console.log('missile'.padEnd(14) + cibles.map((c) => c.padStart(11)).join(''));
for (const [id, d] of Object.entries(MISSILES)) {
  const n = 100;
  const cout = n * valeur(d.cout);
  const ligne = cibles.map((c) => {
    const def = (DEFENSES as any)[c] ?? (VAISSEAUX as any)[c];
    const nb = 100_000;
    const g = c in DEFENSES ? groupesCombat(j, {}, { [c]: nb }) : groupesCombat(j, { [c]: nb });
    const [apres] = salve([{ nb: n, attaque: d.degats }], g);
    return ((nb - apres.nb) * valeur(def.cout) / cout).toFixed(2).padStart(11);
  });
  console.log(id.padEnd(14) + ligne.join(''));
}
