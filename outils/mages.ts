// Calibrage des sorts de combat (mage offensif, mage défensif, invocateur) et des leurres de l'illusionniste par des combats à valeur égale, sans recherche.
// Usage : node outils/mages.ts [mageOffensif.degatsMagiques=120,mageDefensif.egide=200,invocateur.cout=0.9,...]
// Seuil : multiple de sa valeur qu'un camp doit engager pour battre l'autre. Même à forces égales, il dépasse 1 :
// il faut une nette supériorité pour tout détruire en 6 rounds. D'où le rapport de force r = √(seuil adverse / seuil
// propre) : 1 à rentabilité égale, au-dessus de 1 quand l'unité vaut mieux que son prix face à l'adversaire.
import { Rng } from '../moteur/src/aleatoire.ts';
import { combattre, groupesCombat } from '../moteur/src/combat.ts';
import { DEFENSES, VAISSEAUX, type Res } from '../moteur/src/contenu.ts';
import { valeur, zeroRecherches } from '../moteur/src/economie.ts';

const defs = { ...VAISSEAUX, ...DEFENSES } as unknown as Record<string, Record<string, unknown> & { cout: Res }>;
for (const a of (process.argv[2] ?? '').split(',').filter(Boolean)) {
  const [cle, v] = a.split('=');
  const [id, champ] = cle.split('.');
  if (champ === 'cout') defs[id].cout = Object.fromEntries(Object.entries(defs[id].cout).map(([r, x]) => [r, x * Number(v)])) as unknown as Res;
  else defs[id][champ] = Number(v);
  console.log(`variante : ${cle} = ${v}`);
}

const j = { recherches: zeroRecherches() } as Parameters<typeof groupesCombat>[0];
type Mix = Record<string, number>;
const prix = (id: string): number => valeur(defs[id].cout);
const composer = (mix: Mix, budget: number): Record<string, number> => {
  const somme = Object.values(mix).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(mix).map(([id, p]) => [id, Math.max(1, Math.round((budget * p) / somme / prix(id)))]));
};
const valeurDe = (u: Record<string, number>): number => Object.entries(u).reduce((s, [id, n]) => s + n * prix(id), 0);
const separer = (u: Record<string, number>): [Record<string, number>, Record<string, number>] => {
  const v: Record<string, number> = {};
  const d: Record<string, number> = {};
  for (const [id, n] of Object.entries(u)) (id in DEFENSES ? d : v)[id] = n;
  return [v, d];
};

/** Plus petit multiple k de la valeur de `b` que `a` doit engager pour gagner (a attaque, b défend). */
function seuil(a: Mix, b: Mix, budget: number): number {
  const cible = composer(b, budget);
  const vb = valeurDe(cible);
  const [vv, vd] = separer(cible);
  const gagne = (k: number): boolean => {
    const r = combattre(groupesCombat(j, composer(a, vb * k)), groupesCombat(j, vv, vd), undefined, new Rng(1));
    return r.vainqueur === 'attaquant';
  };
  let lo = 0.02;
  let hi = 50;
  if (!gagne(hi)) return Infinity;
  for (let i = 0; i < 28; i++) {
    const mid = Math.sqrt(lo * hi);
    if (gagne(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
const f = (k: number): string => (k === Infinity ? '  ∞ ' : k.toFixed(2));
const rapport = (a: Mix, b: Mix, budget: number): string => {
  const ab = seuil(a, b, budget);
  const ba = seuil(b, a, budget);
  return `${f(ab)} | ${f(ba)}  r ${f(Math.sqrt(ba / ab))}`;
};
const B = 3_750_000;

const ADVERSES: Record<string, Mix> = {
  chasseurs: { chasseur: 1 },
  frégates: { fregate: 1 },
  croiseurs: { croiseur: 1 },
  cuirassés: { cuirasse: 1 },
  lanciers: { lancier: 1 },
  'raideur (ch 2, fr 1, int 1)': { chasseur: 2, fregate: 1, intercepteur: 1 },
  'fleeter (cr 3, cu 2, la 1, int 1)': { croiseur: 3, cuirasse: 2, lancier: 1, intercepteur: 1 },
  infanterie: { infanterie: 1 },
  chars: { char: 1 },
  'maîtres magiciens': { maitreMagicien: 1 },
};
const DEFENSES_TYPES: Record<string, Mix> = {
  tourelles: { tourelle: 1 },
  lasers: { laser: 1 },
  'canons lourds': { canonLourd: 1 },
  plasma: { plasma: 1 },
  'mix tortue': { tourelle: 2, laser: 3, canonLourd: 2, plasma: 1 },
};

console.log(`\nValeurs : mage offensif ${prix('mageOffensif')}, mage défensif ${prix('mageDefensif')}, invocateur ${prix('invocateur')}, léviathan ${prix('leviathan')}\n`);

// 1. Mage offensif : seuil pour battre, et seuil de l'adversaire pour le battre.
console.log('Mage offensif — seuil mages → adversaire | adversaire → mages, rapport de force');
for (const [nom, mix] of Object.entries({ ...ADVERSES, léviathans: { leviathan: 1 } })) {
  const budget = nom === 'léviathans' ? prix('leviathan') * 4 : B;
  console.log(`  ${nom.padEnd(36)} ${rapport({ mageOffensif: 1 }, mix, budget)}`);
}
console.log('  contre défenses (doit dépasser 1)');
for (const [nom, mix] of Object.entries(DEFENSES_TYPES)) console.log(`    ${nom.padEnd(34)} ${f(seuil({ mageOffensif: 1 }, mix, B))}`);

// 2. Mage défensif : une part de la valeur de la flotte en mages, le reste en vaisseaux, contre la même valeur sans mage.
console.log("\nMage défensif — rapport de force d'une flotte dont une part de la valeur est en mages défensifs, contre la même flotte sans mage");
const parts = [0.05, 0.1, 0.2, 0.3, 0.5];
const melee = (mix: Mix, p: number, mage = 'mageDefensif'): Mix => {
  const somme = Object.values(mix).reduce((a, b) => a + b, 0);
  const avec: Mix = Object.fromEntries(Object.entries(mix).map(([id, x]) => [id, (x / somme) * (1 - p)]));
  avec[mage] = p;
  return avec;
};
console.log(`  ${''.padEnd(36)} ${parts.map((p) => `${Math.round(p * 100)} %`.padStart(5)).join(' ')}`);
const FLOTTES: Record<string, Mix> = {
  chasseurs: { chasseur: 1 },
  croiseurs: { croiseur: 1 },
  cuirassés: { cuirasse: 1 },
  fleeter: ADVERSES['fleeter (cr 3, cu 2, la 1, int 1)'],
  infanterie: { infanterie: 1 },
};
for (const [nom, mix] of Object.entries(FLOTTES)) {
  const ks = parts.map((p) => f(Math.sqrt(seuil(mix, melee(mix, p), B) / seuil(melee(mix, p), mix, B))).padStart(5));
  console.log(`  ${nom.padEnd(36)} ${ks.join(' ')}`);
}
console.log('  seuil contre défenses (doit dépasser 1), selon la part de mages défensifs');
for (const [nf, mix] of Object.entries<Mix>({ croiseurs: { croiseur: 1 }, chasseurs: { chasseur: 1 }, pilonneurs: { pilonneur: 1 } })) {
  for (const [nom, d] of Object.entries(DEFENSES_TYPES)) {
    const ks = [0, ...parts].map((p) => f(seuil(melee(mix, p), d, B)).padStart(5));
    console.log(`    ${`${nf} → ${nom}`.padEnd(34)} ${ks.join(' ')}`);
  }
}
console.log('  croiseurs mêlés de mages défensifs contre des mages offensifs (rapport de force)');
console.log(`    ${''.padEnd(34)} ${parts.map((p) => f(Math.sqrt(seuil({ mageOffensif: 1 }, melee({ croiseur: 1 }, p), B) / seuil(melee({ croiseur: 1 }, p), { mageOffensif: 1 }, B))).padStart(5)).join(' ')}`);

// 3. Invocateur : rapport de force selon le nombre d'invocateurs engagés (le budget fixe ce nombre).
console.log("\nInvocateur — rapport de force selon le nombre d'invocateurs engagés, à valeur égale");
const nombres = [10, 100, 1000, 10_000, 100_000];
console.log(`  ${''.padEnd(36)} ${nombres.map((n) => String(n).padStart(7)).join(' ')}`);
for (const [nom, mix] of Object.entries(ADVERSES)) {
  const ks = nombres.map((n) => {
    const budget = n * prix('invocateur');
    return f(Math.sqrt(seuil(mix, { invocateur: 1 }, budget) / seuil({ invocateur: 1 }, mix, budget))).padStart(7);
  });
  console.log(`  ${nom.padEnd(36)} ${ks.join(' ')}`);
}
console.log('  seuil contre défenses (doit dépasser 1)');
for (const [nom, mix] of Object.entries(DEFENSES_TYPES)) {
  const ks = nombres.map((n) => f(seuil({ invocateur: 1 }, mix, n * prix('invocateur'))).padStart(7));
  console.log(`    ${nom.padEnd(34)} ${ks.join(' ')}`);
}

// 4. Illusionniste : une part de la valeur de la flotte en illusionnistes, contre un adversaire de même valeur.
//    Gain de rapport de force par rapport à la même flotte sans illusionniste (1 : rien gagné).
console.log("\nIllusionniste — gain de rapport de force d'une flotte dont une part de la valeur est en illusionnistes, selon l'adversaire");
const gain = (mix: Mix, adverse: Mix, p: number): number => {
  const r = (a: Mix): number => Math.sqrt(seuil(adverse, a, B) / seuil(a, adverse, B));
  return r(melee(mix, p, 'illusionniste')) / r(mix);
};
const PROTEGEES: Record<string, Mix> = {
  chasseurs: { chasseur: 1 },
  croiseurs: { croiseur: 1 },
  cuirassés: { cuirasse: 1 },
  fleeter: ADVERSES['fleeter (cr 3, cu 2, la 1, int 1)'],
  raideur: ADVERSES['raideur (ch 2, fr 1, int 1)'],
  'mages offensifs': { mageOffensif: 1 },
};
const TIREURS: Record<string, Mix> = {
  chasseurs: { chasseur: 1 },
  croiseurs: { croiseur: 1 },
  cuirassés: { cuirasse: 1 },
  lanciers: { lancier: 1 },
  raideur: ADVERSES['raideur (ch 2, fr 1, int 1)'],
  fleeter: ADVERSES['fleeter (cr 3, cu 2, la 1, int 1)'],
};
for (const [nf, mix] of Object.entries(PROTEGEES)) {
  console.log(`  ${nf}`.padEnd(38) + parts.map((p) => `${Math.round(p * 100)} %`.padStart(5)).join(' '));
  for (const [na, adverse] of Object.entries(TIREURS)) console.log(`    contre ${na}`.padEnd(38) + parts.map((p) => f(gain(mix, adverse, p)).padStart(5)).join(' '));
}
console.log("  seuil contre défenses (doit dépasser 1), selon la part d'illusionnistes");
for (const [nf, mix] of Object.entries<Mix>({ croiseurs: { croiseur: 1 }, cuirassés: { cuirasse: 1 }, pilonneurs: { pilonneur: 1 } })) {
  for (const [nom, d] of Object.entries(DEFENSES_TYPES)) {
    const ks = [0, ...parts].map((p) => f(seuil(p > 0 ? melee(mix, p, 'illusionniste') : mix, d, B)).padStart(5));
    console.log(`    ${`${nf} → ${nom}`.padEnd(34)} ${ks.join(' ')}`);
  }
}
console.log("  seuil pour battre des défenses doublées d'illusionnistes (part de la valeur du défenseur)");
for (const [nf, mix] of Object.entries<Mix>({ croiseurs: { croiseur: 1 }, cuirassés: { cuirasse: 1 }, pilonneurs: { pilonneur: 1 }, chasseurs: { chasseur: 1 } })) {
  for (const [nom, d] of Object.entries(DEFENSES_TYPES)) {
    const ks = [0, ...parts].map((p) => f(seuil(mix, p > 0 ? melee(d, p, 'illusionniste') : d, B)).padStart(5));
    console.log(`    ${`${nf} → ${nom}`.padEnd(34)} ${ks.join(' ')}`);
  }
}
