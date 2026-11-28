// Calibrage des troupes : combats à valeur égale entre vaisseaux et troupes au sol (sans recherche).
// Usage : node calibrage.ts [infanterie=3,char=2,...]   (multiplicateurs de prix à tester)
import { Rng } from '../moteur/src/aleatoire.ts';
import { combattre, groupesCombat } from '../moteur/src/combat.ts';
import { DEFENSES, VAISSEAUX } from '../moteur/src/contenu.ts';
import { valeur, zeroRecherches } from '../moteur/src/economie.ts';
// Variante testée : tir rapide anti-infanterie, coûts des troupes multipliés.
(VAISSEAUX.intercepteur.tirRapide as any).infanterie = 3;
(VAISSEAUX.croiseur.tirRapide as any).infanterie = 3;
const k: Record<string, number> = Object.fromEntries((process.argv[2] ?? '').split(',').filter(Boolean).map((x) => { const [a, b] = x.split('='); return [a, Number(b)]; }));
const j = { recherches: zeroRecherches() } as any;
const B = 3_750_000;
const prix = (id: string) => valeur(((VAISSEAUX as any)[id] ?? (DEFENSES as any)[id]).cout) * (k[id] ?? 1);
const nb = (id: string) => Math.round(B / prix(id));
const camp = (id: string) => (id in DEFENSES ? [{}, { [id]: nb(id) }] : [{ [id]: nb(id) }, {}]);
const ligne: string[] = [];
for (const v of ['chasseur', 'intercepteur', 'croiseur', 'cuirasse']) {
  const cases: string[] = [];
  for (const sol of ['infanterie', 'technoPretre', 'specialiste', 'ingenieur', 'char', 'charNucleaire', 'tourelle']) {
    const [vd, dd] = camp(sol);
    const r = combattre(groupesCombat(j, { [v]: nb(v) }), groupesCombat(j, vd as any, dd as any), undefined, new Rng(1));
    const p = (gs: any[]) => Math.round((gs.reduce((s, g) => s + (g.initial - g.nb) / g.initial, 0) / gs.length) * 100);
    cases.push(`${sol.slice(0, 6)} ${r.vainqueur === 'attaquant' ? 'V' : r.vainqueur === 'nul' ? '=' : 'D'} ${p(r.attaquant)}/${p(r.defenseur)}`);
  }
  console.log(`${v.padEnd(12)} ${cases.join(' | ')}`);
}

