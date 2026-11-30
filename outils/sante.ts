// Bilan de santé d'une partie simulée : ce qui sert, ce qui ne sert pas, ce qui dort.
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { classement } from '../moteur/src/classement.ts';
import { mettreAJour, valeur } from '../moteur/src/economie.ts';
import {
  DEFENSES,
  ECHANGEABLES,
  IDS_BATIMENTS,
  IDS_DEFENSES,
  IDS_MISSILES,
  IDS_RECHERCHES,
  IDS_VAISSEAUX,
  RESSOURCES,
  VAISSEAUX,
} from '../moteur/src/contenu.ts';
import { JOUR } from '../moteur/src/temps.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const vitesse = Number(process.argv[2] ?? 1);
const jours = Number(process.argv[3] ?? 30);
const k = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} G` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} k` : n.toFixed(0));
const m = creerUnivers({ nbBots: 1000, graine: 1, avecJoueur: true, vitesseEco: vitesse, vitesseFlotte: vitesse });
for (let jour = 5; jour <= jours; jour += 5) {
  avancerJusqua(m, jour * JOUR);
  console.log(`jour ${jour} · prix : ` + ECHANGEABLES.map((r) => `${r} ${m.bourse.reference[r].toFixed(2)}`).join(' · '));
}
for (const p of m.planetes) mettreAJour(p, m.t);

const bots = m.joueurs.filter((j) => j.bot);
const actifs = bots.filter((j) => !j.bot!.inactif);
const planetesActives = actifs.flatMap((j) => j.planetes.map((id) => m.planetes[id]));
console.log(`${jours} jours à ×${vitesse} : ${actifs.length} bots actifs sur ${bots.length}, ${planetesActives.length} planètes actives`);

// Unités : stock total (en position, à l'abri, en vol) et nombre de bots qui en ont.
const total = new Map<string, number>();
const proprios = new Map<string, Set<number>>();
const ajouter = (id: string, n: number, j: number): void => {
  if (!n) return;
  total.set(id, (total.get(id) ?? 0) + n);
  if (!proprios.has(id)) proprios.set(id, new Set());
  proprios.get(id)!.add(j);
};
for (const p of m.planetes) {
  for (const [id, n] of Object.entries(p.vaisseaux)) ajouter(id, n ?? 0, p.proprietaire);
  for (const [id, n] of Object.entries(p.abri)) ajouter(id, n ?? 0, p.proprietaire);
  for (const [id, n] of Object.entries(p.defenses)) ajouter(id, n ?? 0, p.proprietaire);
  for (const [id, n] of Object.entries(p.missiles)) ajouter(id, n ?? 0, p.proprietaire);
  for (const [id, n] of Object.entries(p.agents)) ajouter(id, n ?? 0, p.proprietaire);
}
for (const f of m.flottes.values()) for (const [id, n] of Object.entries(f.vaisseaux)) ajouter(id, n ?? 0, f.proprietaire);
const unite = (id: string): string => `${id} ${k(total.get(id) ?? 0)} (${proprios.get(id)?.size ?? 0} joueurs)`;
console.log('\nVaisseaux et troupes : ' + IDS_VAISSEAUX.map(unite).join(' · '));
console.log('Défenses : ' + IDS_DEFENSES.map(unite).join(' · '));
console.log('Missiles et agents : ' + [...IDS_MISSILES, 'hacker'].map(unite).join(' · '));
const valeurFlotte = (id: string): number =>
  (total.get(id) ?? 0) * valeur(id in VAISSEAUX ? VAISSEAUX[id as keyof typeof VAISSEAUX].cout : DEFENSES[id as keyof typeof DEFENSES].cout);
const vf = IDS_VAISSEAUX.map((id) => [id, valeurFlotte(id)] as const).sort((a, b) => b[1] - a[1]);
const somme = vf.reduce((a, [, v]) => a + v, 0);
console.log('Part de la valeur des unités mobiles : ' + vf.map(([id, v]) => `${id} ${((v / somme) * 100).toFixed(1)} %`).join(' · '));

// Bâtiments et recherches des bots actifs.
console.log('\nBâtiments (planètes actives qui en ont · niveau moyen chez elles) :');
console.log(
  '  ' +
    IDS_BATIMENTS.map((id) => {
      const avec = planetesActives.filter((p) => p.batiments[id] > 0);
      return `${id} ${Math.round((avec.length / planetesActives.length) * 100)} % · ${(avec.reduce((a, p) => a + p.batiments[id], 0) / Math.max(1, avec.length)).toFixed(1)}`;
    }).join('\n  '),
);
console.log('Recherches (niveau moyen des bots actifs · part à 0) :');
console.log(
  '  ' +
    IDS_RECHERCHES.map((id) => {
      const n = actifs.map((j) => j.recherches[id]);
      return `${id} ${(n.reduce((a, b) => a + b, 0) / n.length).toFixed(1)} · ${Math.round((n.filter((x) => x === 0).length / n.length) * 100)} %`;
    }).join(' | '),
);

// Stocks dormants : stock des planètes actives rapporté à leur production d'une journée.
console.log('\nStocks des planètes actives (médiane, en jours de production) :');
for (const r of RESSOURCES) {
  const ratios = planetesActives
    .filter((p) => p.prodParSec[r] > 0)
    .map((p) => p.stock[r] / (p.prodParSec[r] * 86400))
    .sort((a, b) => a - b);
  const stocks = planetesActives.map((p) => p.stock[r]).sort((a, b) => a - b);
  console.log(`  ${r} : stock médian ${k(stocks[Math.floor(stocks.length / 2)])}, ${ratios.length ? ratios[Math.floor(ratios.length / 2)].toFixed(1) : '—'} jours de production`);
}

// Bourse.
console.log(`\nBourse : ${m.stats.transactions} transactions · ordres ouverts ${m.bourse.ordres.length}`);
console.log('  prix de référence : ' + ECHANGEABLES.map((r) => `${r} ${m.bourse.reference[r].toFixed(2)}`).join(' · '));

// Activité militaire.
const s = m.stats;
console.log(
  `\nCombats ${k(s.combats)} · espionnages ${k(s.espionnages)} · pillage ${k(s.pillage)} · piratage ${k(s.piratage)} crédits · frappes ${k(s.frappes)} · recyclage ${k(s.recyclage)} · colonisations ${s.colonisations} · conversions ${s.conversions}`,
);
const lignes = classement(m);
for (const profil of IDS_PROFILS) {
  const js = actifs.filter((j) => j.bot!.profil === profil);
  const pts = lignes.filter((l) => js.includes(l.joueur)).map((l) => l.points).sort((a, b) => a - b);
  const b = js.reduce(
    (a, j) => ({ raids: a.raids + j.bilan.raids, subis: a.subis + j.bilan.raidsSubis, pille: a.pille + j.bilan.pille, subi: a.subi + j.bilan.pillageSubi, pertes: a.pertes + j.bilan.pertes }),
    { raids: 0, subis: 0, pille: 0, subi: 0, pertes: 0 },
  );
  console.log(
    `  ${profil} (${js.length}) : points médians ${k(pts[Math.floor(pts.length / 2)] ?? 0)}, max ${k(pts.at(-1) ?? 0)} · raids ${b.raids} / subis ${b.subis} · pillé ${k(b.pille)} / subi ${k(b.subi)} · pertes ${k(b.pertes)}`,
  );
}

// Le joueur humain resté passif.
const moi = m.joueurs.find((j) => !j.estBot)!;
const rang = lignes.findIndex((l) => l.joueur === moi) + 1;
const combats = moi.messages.filter((x) => x.type === 'combat');
console.log(
  `\nJoueur passif : rang ${rang}/${lignes.length} · ${combats.length} attaques subies · pillé ${k(moi.bilan.pillageSubi)} · piraté ${k(moi.bilan.pirateSubi)} · espionné ${moi.messages.filter((x) => x.type === 'espionnageSubi').length} fois` +
    (combats.length ? ` · première attaque au jour ${(combats.at(-1)!.t / JOUR).toFixed(1)}` : ''),
);
const inactives = m.planetes.filter((p) => m.joueurs[p.proprietaire].bot?.inactif);
const vi = inactives.map((p) => valeur(p.stock)).sort((a, b) => a - b);
console.log(`Planètes inactives : ${inactives.length}, stock médian ${k(vi[Math.floor(vi.length / 2)] ?? 0)}, max ${k(vi.at(-1) ?? 0)}`);
