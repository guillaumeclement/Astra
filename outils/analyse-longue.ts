// Analyse d'une longue partie sauvegardée : usage du contenu, économie, colonies, occupation, fin de partie.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { classement, pointsApprox } from '../moteur/src/classement.ts';
import { coutNiveau, mettreAJour, productionHoraire, valeur } from '../moteur/src/economie.ts';
import { maxPlanetes } from '../moteur/src/monde.ts';
import {
  BATIMENTS,
  ECHANGEABLES,
  IDS_BATIMENTS,
  IDS_DEFENSES,
  IDS_MISSILES,
  IDS_RECHERCHES,
  IDS_VAISSEAUX,
  RESSOURCES,
  type IdBatiment,
} from '../moteur/src/contenu.ts';
import { JOUR } from '../moteur/src/temps.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const p of m.planetes) mettreAJour(p, m.t);
const k = (n: number): string => (n >= 1e12 ? `${(n / 1e12).toFixed(1)} T` : n >= 1e9 ? `${(n / 1e9).toFixed(1)} G` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} k` : n.toFixed(0));
const med = (x: number[]): number => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)] ?? 0;

const bots = m.joueurs.filter((j) => j.bot);
const actifs = bots.filter((j) => !j.bot!.inactif && j.planetes.length > 0);
const pa = actifs.flatMap((j) => j.planetes.map((id) => m.planetes[id]));
const positions = m.config.galaxies * m.config.systemes * m.config.positions;
console.log(`Jour ${(m.t / JOUR).toFixed(0)} · ×${m.config.vitesseEco} · ${actifs.length} bots actifs sur ${bots.length} · ${m.planetes.length} planètes (${((m.planetes.length / positions) * 100).toFixed(0)} % des ${positions} positions)`);

// Colonies.
console.log('\nColonies par profil (actifs) :');
for (const profil of IDS_PROFILS) {
  const js = actifs.filter((j) => j.bot!.profil === profil);
  const n = js.map((j) => j.planetes.length);
  console.log(
    `  ${profil.padEnd(8)} ${(n.reduce((a, b) => a + b, 0) / js.length).toFixed(1)} planètes (autorisées ${(js.reduce((a, j) => a + maxPlanetes(j), 0) / js.length).toFixed(1)}) · astrophysique ${(js.reduce((a, j) => a + j.recherches.astrophysique, 0) / js.length).toFixed(1)}`,
  );
}

// Unités.
const total = new Map<string, number>();
const proprios = new Map<string, Set<number>>();
const ajouter = (id: string, n: number, j: number): void => {
  if (!n) return;
  total.set(id, (total.get(id) ?? 0) + n);
  if (!proprios.has(id)) proprios.set(id, new Set());
  proprios.get(id)!.add(j);
};
for (const p of m.planetes) for (const src of [p.vaisseaux, p.abri, p.defenses, p.missiles, p.agents]) for (const [id, n] of Object.entries(src)) ajouter(id, n ?? 0, p.proprietaire);
for (const f of m.flottes.values()) for (const [id, n] of Object.entries(f.vaisseaux)) ajouter(id, n ?? 0, f.proprietaire);
const unite = (id: string): string => `${id} ${k(total.get(id) ?? 0)} (${proprios.get(id)?.size ?? 0})`;
console.log('\nUnités (nombre, joueurs qui en ont) :');
console.log('  ' + IDS_VAISSEAUX.map(unite).join(' · '));
console.log('  ' + [...IDS_DEFENSES, ...IDS_MISSILES, 'hacker'].map(unite).join(' · '));

// Bâtiments et recherches.
console.log('\nBâtiments (planètes actives qui en ont · niveau moyen · max) :');
console.log(
  '  ' +
    IDS_BATIMENTS.map((id) => {
      const avec = pa.filter((p) => p.batiments[id] > 0);
      return `${id} ${Math.round((avec.length / pa.length) * 100)} % · ${(avec.reduce((a, p) => a + p.batiments[id], 0) / Math.max(1, avec.length)).toFixed(1)} · ${Math.max(0, ...pa.map((p) => p.batiments[id]))}`;
    }).join('\n  '),
);
console.log('Recherches (moyenne des bots actifs · max) :');
console.log('  ' + IDS_RECHERCHES.map((id) => `${id} ${(actifs.reduce((a, j) => a + j.recherches[id], 0) / actifs.length).toFixed(1)} · ${Math.max(...actifs.map((j) => j.recherches[id]))}`).join(' | '));

// Files des ateliers (temps de jeu restant).
for (const [nom, file] of [
  ['chantier', (p: (typeof m.planetes)[number]) => p.chantier],
  ['caserne', (p: (typeof m.planetes)[number]) => p.caserne],
] as const) {
  const j = m.planetes.map((p) => file(p).reduce((a, l) => a + l.restant * l.dureeUnitaire, 0) / JOUR).filter((x) => x > 0).sort((a, b) => a - b);
  const lots = m.planetes.map((p) => file(p).length);
  console.log(
    `File ${nom} : ${j.length} planètes occupées · attente médiane ${(j[Math.floor(j.length / 2)] ?? 0).toFixed(2)} j, 90e centile ${(j[Math.floor(j.length * 0.9)] ?? 0).toFixed(2)} j, max ${(j.at(-1) ?? 0).toFixed(1)} j · lots max ${Math.max(...lots)}`,
  );
}

// Énergie.
const ENERGIE: IdBatiment[] = ['centraleSolaire', 'centraleFusion', 'reacteurFission'];
let partE = 0;
let deficit = 0;
for (const p of pa) {
  const j = m.joueurs[p.proprietaire];
  const b = productionHoraire(p, { energie: j.recherches.energie, fissionControlee: j.recherches.fissionControlee });
  if (b.facteur < 0.999) deficit++;
  let tout = 0;
  let e = 0;
  for (const id of IDS_BATIMENTS) {
    let c = 0;
    for (let i = 1; i <= p.batiments[id]; i++) c += valeur(coutNiveau(BATIMENTS[id], i));
    tout += c;
    if (ENERGIE.includes(id)) e += c;
  }
  partE += tout > 0 ? e / tout : 0;
}
console.log(`\nÉnergie : ${((partE / pa.length) * 100).toFixed(0)} % de l'investissement en bâtiments · ${((deficit / pa.length) * 100).toFixed(0)} % des planètes en déficit`);

// Stocks et bourse.
console.log('\nStocks des planètes actives (médiane · en heures de production) :');
for (const r of RESSOURCES) {
  const h = pa.filter((p) => p.prodParSec[r] > 0).map((p) => p.stock[r] / (p.prodParSec[r] * 3600));
  console.log(`  ${r} ${k(med(pa.map((p) => p.stock[r])))} · ${h.length ? med(h).toFixed(0) : '—'} h`);
}
console.log(`Bourse : ${m.stats.transactions} transactions · ${m.bourse.ordres.length} ordres ouverts · prix ` + ECHANGEABLES.map((r) => `${r} ${m.bourse.reference[r].toFixed(2)}`).join(' · '));

// Militaire et profils.
const s = m.stats;
console.log(`\nCombats ${k(s.combats)} · espionnages ${k(s.espionnages)} · pillage ${k(s.pillage)} · piratage ${k(s.piratage)} · frappes ${k(s.frappes)} · recyclage ${k(s.recyclage)} · colonisations ${k(s.colonisations)} · conversions ${k(s.conversions)}`);
const lignes = classement(m);
for (const profil of IDS_PROFILS) {
  const js = actifs.filter((j) => j.bot!.profil === profil);
  const pts = lignes.filter((l) => js.includes(l.joueur)).map((l) => l.points);
  const b = js.reduce((a, j) => ({ raids: a.raids + j.bilan.raids, subis: a.subis + j.bilan.raidsSubis, pille: a.pille + j.bilan.pille, subi: a.subi + j.bilan.pillageSubi, pertes: a.pertes + j.bilan.pertes }), {
    raids: 0,
    subis: 0,
    pille: 0,
    subi: 0,
    pertes: 0,
  });
  console.log(
    `  ${profil.padEnd(8)} (${js.length}) points médians ${k(med(pts))}, max ${k(Math.max(...pts))} · raids ${k(b.raids)} / subis ${k(b.subis)} · pillé ${k(b.pille)} / subi ${k(b.subi)} · pertes ${k(b.pertes)}`,
  );
}
console.log('\nTop 10 :');
for (const [i, l] of lignes.slice(0, 10).entries()) {
  const j = l.joueur;
  console.log(`  ${i + 1}. ${j.nom} (${j.bot?.profil ?? 'humain'}${j.bot?.inactif ? ', inactif' : ''}) ${k(l.points)} pts · ${j.planetes.length} planètes · mine ${Math.max(...j.planetes.map((id) => m.planetes[id].batiments.mineMetal))}`);
}
const moi = m.joueurs.find((j) => !j.estBot);
if (moi) console.log(`Joueur passif : rang ${lignes.findIndex((l) => l.joueur === moi) + 1}/${lignes.length}, ${pointsApprox(m, moi).toFixed(0)} pts, ${moi.messages.filter((x) => x.type === 'combat').length} attaques subies`);
const inactives = m.planetes.filter((p) => m.joueurs[p.proprietaire].bot?.inactif);
const vi = inactives.map((p) => valeur(p.stock));
console.log(`Planètes inactives : ${inactives.length}, stock médian ${k(med(vi))}, max ${k(Math.max(0, ...vi))}`);
const nonFinis = m.planetes.some((p) => RESSOURCES.some((r) => !Number.isFinite(p.stock[r])));
console.log(`Valeurs non finies : ${nonFinis ? 'OUI' : 'aucune'}`);
