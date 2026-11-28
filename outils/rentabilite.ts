// Rentabilité des défenses : quelle valeur de flotte faut-il pour percer une défense de valeur donnée ?
// Usage : node rentabilite.ts [tourelle.attaque=90,laser.cout=0.8,...]  (variantes : stat ou cout = multiplicateur)
import { Rng } from '../moteur/src/aleatoire.ts';
import { combattre, groupesCombat } from '../moteur/src/combat.ts';
import { DEFENSES, VAISSEAUX, type Res } from '../moteur/src/contenu.ts';
import { valeur, zeroRecherches } from '../moteur/src/economie.ts';

const defs = { ...VAISSEAUX, ...DEFENSES } as Record<string, { cout: Res; attaque: number; bouclier: number; coque?: number }>;
for (const a of (process.argv[2] ?? '').split(',').filter(Boolean)) {
  const [cle, v] = a.split('=');
  const [id, champ, sous] = cle.split('.');
  const d = defs[id] as Record<string, unknown>;
  if (champ === 'cout') {
    const c = d.cout as Res;
    d.cout = Object.fromEntries(Object.entries(c).map(([r, x]) => [r, x * Number(v)])) as unknown as Res;
  } else if (sous) d[champ] = { ...(d[champ] as object), [sous]: Number(v) };
  else d[champ] = Number(v);
  console.log(`variante : ${cle} = ${v}`);
}

const j = { recherches: zeroRecherches() } as Parameters<typeof groupesCombat>[0];
const B = 2_000_000;
type Mix = Record<string, number>;
const composer = (mix: Mix, budget: number): Record<string, number> => {
  const somme = Object.values(mix).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(mix).map(([id, p]) => [id, Math.max(1, Math.round((budget * p) / somme / valeur(defs[id].cout)))]));
};
const valeurDe = (u: Record<string, number>): number => Object.entries(u).reduce((s, [id, n]) => s + n * valeur(defs[id].cout), 0);

/** Multiple de la valeur défensive qu'il faut engager pour gagner, et pertes à ce point (attaquant, défenseur net après remise en état). */
function seuil(att: Mix, def: Mix): { k: number; pertesA: number; pertesD: number } {
  const defense = composer(def, B);
  const vd = valeurDe(defense);
  const essai = (k: number) => {
    const flotte = composer(att, vd * k);
    const r = combattre(groupesCombat(j, flotte), groupesCombat(j, {}, defense), undefined, new Rng(1)); // aléatoire : sorts (techno-prêtres)
    return { r, va: valeurDe(flotte) };
  };
  let lo = 0.05;
  let hi = 30;
  if (essai(hi).r.vainqueur !== 'attaquant') return { k: Infinity, pertesA: 0, pertesD: 0 };
  for (let i = 0; i < 30; i++) {
    const mid = Math.sqrt(lo * hi);
    if (essai(mid).r.vainqueur === 'attaquant') hi = mid;
    else lo = mid;
  }
  const { r } = essai(hi);
  const pertesA = r.attaquant.reduce((s, g) => s + (g.initial - g.nb) * valeur(defs[g.unite].cout), 0);
  const pertesD = r.defenseur.reduce((s, g) => s + (g.initial - g.nb) * valeur(defs[g.unite].cout), 0) * 0.3; // 70 % remis en état
  return { k: hi, pertesA: pertesA / vd, pertesD: pertesD / vd };
}

const attaques: Record<string, Mix> = {
  chasseurs: { chasseur: 1 },
  intercepteurs: { intercepteur: 1 },
  croiseurs: { croiseur: 1 },
  cuirasses: { cuirasse: 1 },
  pilonneurs: { pilonneur: 1 },
  'raideur (chasseur 2, frégate 1, intercepteur 1)': { chasseur: 2, fregate: 1, intercepteur: 1 },
  'fleeter (croiseur 3, cuirassé 2, lancier 1, intercepteur 1, pilonneur 0,5)': { croiseur: 3, cuirasse: 2, lancier: 1, intercepteur: 1, pilonneur: 0.5 },
  // Troupes au sol (les bots les embarquent en raid ; le transport n'est pas compté).
  infanterie: { infanterie: 1 },
  'spécialistes': { specialiste: 1 },
  'ingénieurs de siège': { ingenieur: 1 },
  chars: { char: 1 },
  'chars nucléaires': { charNucleaire: 1 },
  'techno-prêtres': { technoPretre: 1 },
};
const defenses: Record<string, Mix> = {
  tourelles: { tourelle: 1 },
  lasers: { laser: 1 },
  'canons lourds': { canonLourd: 1 },
  plasma: { plasma: 1 },
  'mix mineur (tourelle 3, laser 2, canon 1)': { tourelle: 3, laser: 2, canonLourd: 1 },
  'mix tortue (tourelle 2, laser 3, canon 2, plasma 1)': { tourelle: 2, laser: 3, canonLourd: 2, plasma: 1 },
};
console.log('Valeur de flotte nécessaire pour gagner, en multiple de la valeur des défenses (pertes à ce seuil : attaquant / défenseur après remise en état)\n');
for (const [nd, d] of Object.entries(defenses)) {
  console.log(nd);
  for (const [na, a] of Object.entries(attaques)) {
    const s = seuil(a, d);
    console.log(`  ${na.padEnd(75)} ×${s.k === Infinity ? '∞' : s.k.toFixed(2)}${s.k === Infinity ? '' : `  (pertes ${s.pertesA.toFixed(2)} / ${s.pertesD.toFixed(2)})`}`);
  }
}
