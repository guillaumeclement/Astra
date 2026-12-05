// Bilan d'une longue partie sauvegardée (un an et plus) : ce qui s'enraye avec le temps chez les bots.
// Reliques, premiers du classement, points par âge, niveaux atteints, fabrique moléculaire et durées de
// construction, files des ateliers, recherches en cours, stocks qui s'entassent.
// Usage : node outils/longue-duree.ts <sauvegarde.json> [âge minimal des « vieux » bots, en jours : 120]
import { readFileSync } from 'node:fs';
import { AGENTS, BATIMENTS, DEFENSES, IDS_BATIMENTS, IDS_RECHERCHES, RECHERCHES, RESSOURCES, VAISSEAUX, type IdRecherche, type IdRessource } from '../moteur/src/contenu.ts';
import { pointsApprox } from '../moteur/src/classement.ts';
import { coutNiveau, dureeBatiment, dureeRecherche, entrees, laboratoireEffectif, mettreAJour, sommeCouts, valeur } from '../moteur/src/economie.ts';
import { regneSur } from '../moteur/src/reliques.ts';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';
import { IA } from '../moteur/src/bots/reglages.ts';
import { attente } from '../moteur/src/bots/unites.ts';
import { JOUR } from '../moteur/src/temps.ts';
import type { Joueur, LotChantier, Planete, Vaisseaux } from '../moteur/src/types.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const ageVieux = Number(process.argv[3] ?? 120);
for (const p of m.planetes) if (!p.detruite) mettreAJour(p, m.t);

const k = (n: number): string =>
  !Number.isFinite(n) ? '—'
  : Math.abs(n) >= 1e12 ? `${(n / 1e12).toFixed(1)} T`
  : Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(1)} G`
  : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)} M`
  : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(0)} k`
  : n.toFixed(0);
const q = (x: readonly number[], f: number): number => [...x].sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(x.length * f))] ?? 0;
const med = (x: readonly number[]): number => q(x, 0.5);
const som = (x: readonly number[]): number => x.reduce((a, b) => a + b, 0);
const pct = (a: number, b: number): string => `${b > 0 ? ((a / b) * 100).toFixed(0) : 0} %`;
const h = (s: number): string => `${(s / 3600).toFixed(0)} h`;

const bots = m.joueurs.filter((j) => j.bot && !j.supprime);
const actifs = bots.filter((j) => !j.bot!.inactif && j.planetes.length > 0);
const planetes = (j: Joueur): Planete[] => j.planetes.map((id) => m.planetes[id]);
const age = (j: Joueur): number => (m.t - j.arrivee) / JOUR;
const points = new Map(bots.map((j) => [j.id, pointsApprox(m, j)]));
const rang = (j: Joueur): number => [...points.values()].filter((x) => x > (points.get(j.id) ?? 0)).length + 1;
const valeurFlotte = (v: Vaisseaux): number => valeur(sommeCouts(v, VAISSEAUX));
const vieux = actifs.filter((j) => age(j) >= ageVieux);

console.log(`Jour ${(m.t / JOUR).toFixed(0)} · ${actifs.length} bots actifs, ${bots.length - actifs.length} inactifs · ${m.joueurs.length - bots.length} retirés depuis le début · ${vieux.length} actifs de ${ageVieux} jours et plus`);

// ── Reliques ──
console.log(`\nReliques (volées ${m.stats.reliquesVolees} fois, replacées ${m.stats.reliquesPlacees - RESSOURCES.length} fois)`);
const porteuses = new Map<number, IdRessource[]>();
for (const r of RESSOURCES) {
  const id = m.reliques[r];
  if (id !== null) porteuses.set(id, [...(porteuses.get(id) ?? []), r]);
}
for (const [id, rs] of porteuses) {
  const p = m.planetes[id];
  const j = m.joueurs[p.proprietaire];
  console.log(
    `  ${rs.length} (${rs.join(', ')}) · ${j.bot?.profil ?? 'joueur'}${j.bot?.inactif ? ' inactif' : ''} n°${rang(j)}, ${k(points.get(j.id) ?? 0)} points, ${age(j).toFixed(0)} j · gardées depuis ${(regneSur(m, p) / JOUR).toFixed(0)} j · sur la planète : flotte ${k(valeurFlotte(p.vaisseaux))}, défenses ${k(valeur(sommeCouts(p.defenses, DEFENSES)))}`,
  );
}
// Coalitions : appels, assauts lancés, livrés et gagnés, ce qu'ils ont coûté aux deux camps.
if (m.stats.appels > 0) {
  const s = m.stats;
  console.log(
    `  Coalitions : ${s.appels} appels (${s.appelsFermes} fermés sans victoire), ${s.assautsLances} assauts lancés, ${s.flottesEnAssaut} flottes parties (${s.flottesRetirees} rappelées), ${s.assauts} livrés, ${s.assautsGagnes} gagnés · engagé ${k(s.valeurEnAssaut)}, pertes ${k(s.pertesEnAssaut)} (attaquants) et ${k(s.pertesSousAssaut)} (défenseurs)`,
  );
}

// ── Les dix premiers ──
console.log('\nLes dix premiers (actifs)');
for (const j of [...actifs].sort((a, b) => (points.get(b.id) ?? 0) - (points.get(a.id) ?? 0)).slice(0, 10)) {
  const u: Record<string, number> = {};
  for (const p of planetes(j)) for (const src of [p.vaisseaux, p.abri]) for (const [id, n] of entrees(src)) u[id] = (u[id] ?? 0) + n;
  for (const f of m.flottes.values()) if (f.proprietaire === j.id) for (const [id, n] of entrees(f.vaisseaux)) u[id] = (u[id] ?? 0) + n;
  const gros = Object.entries(u)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id, n]) => `${id} ${k(n)}`)
    .join(', ');
  console.log(
    `  ${j.bot!.profil.padEnd(17)} ${k(points.get(j.id) ?? 0).padStart(8)} · ${age(j).toFixed(0).padStart(3)} j · compétence ${j.bot!.competence.toFixed(2)} · bâtiments et recherches ${k(j.pointsInvestis).padStart(8)} · trésor ${k(j.credits).padStart(8)} · ${gros}`,
  );
}

// ── Points par âge ──
const tranches: [number, number][] = [[0, 30], [30, 90], [90, 180], [180, 365], [365, Infinity]];
console.log('\nPoints médians par âge (nombre de bots)');
console.log('  ' + 'profil'.padEnd(18) + tranches.map(([a, b]) => (b === Infinity ? `${a} j et plus` : `${a}–${b} j`).padStart(17)).join(''));
for (const profil of IDS_PROFILS) {
  const js = actifs.filter((j) => j.bot!.profil === profil);
  console.log(
    '  ' +
      profil.padEnd(18) +
      tranches
        .map(([a, b]) => {
          const g = js.filter((j) => age(j) >= a && age(j) < b);
          return `${k(med(g.map((j) => points.get(j.id) ?? 0)))} (${g.length})`.padStart(17);
        })
        .join(''),
  );
}

// ── Niveaux ──
const pv = vieux.flatMap(planetes);
console.log(`\nNiveaux des bots de ${ageVieux} jours et plus : médiane / 9e décile / maximum`);
console.log('  ' + IDS_BATIMENTS.map((b) => `${b} ${med(pv.map((p) => p.batiments[b]))}/${q(pv.map((p) => p.batiments[b]), 0.9)}/${Math.max(0, ...pv.map((p) => p.batiments[b]))}`).join(' · '));
console.log('  ' + IDS_RECHERCHES.map((r) => `${r} ${med(vieux.map((j) => j.recherches[r]))}/${q(vieux.map((j) => j.recherches[r]), 0.9)}/${Math.max(0, ...vieux.map((j) => j.recherches[r]))}`).join(' · '));

// ── Fabrique moléculaire, durées de construction, recherches ──
console.log(`\nConstruction et recherche, par profil (bots de ${ageVieux} jours et plus)`);
console.log('  planètes développées (mines 26 et plus) sans fabrique moléculaire (dont sans uranium, ni stock ni production) · construction en cours : temps restant médian / 9e décile · prochaine mine de métal : durée médiane / 9e décile · recherche en cours : durée médiane / 9e décile, et part de ces bots dont une recherche générale sous son objectif durerait 10 fois moins');
for (const profil of IDS_PROFILS) {
  const js = vieux.filter((j) => j.bot!.profil === profil);
  const ps = js.flatMap(planetes);
  const grandes = ps.filter((p) => Math.max(p.batiments.mineMetal, p.batiments.mineCristal) >= 26);
  const sans = grandes.filter((p) => p.batiments.fabriqueMoleculaire === 0);
  const sansUranium = sans.filter((p) => p.stock.uranium < BATIMENTS.fabriqueMoleculaire.coutBase.uranium && p.prodParSec.uranium <= 0);
  const reste = ps.filter((p) => p.construction).map((p) => p.construction!.fin - m.t);
  const mine = ps.map((p) => dureeBatiment(m, coutNiveau(BATIMENTS.mineMetal, p.batiments.mineMetal + 1), p.batiments.usineRobotique, p.batiments.fabriqueMoleculaire));
  const durees: number[] = [];
  let bloques = 0;
  for (const j of js) {
    if (!j.recherche) continue;
    const pl = planetes(j);
    const n = Math.max(...pl.map((p) => p.batiments.mineMetal));
    // Le laboratoire qui mène la recherche, avec ceux que le Réseau de laboratoires lui ajoute.
    const labo = laboratoireEffectif(pl, j.recherche.planete, j.recherches.reseauLaboratoires);
    const d = dureeRecherche(m, coutNiveau(RECHERCHES[j.recherche.id], j.recherche.niveau), labo);
    durees.push(d);
    // Objectifs communs à tous les profils (voir `recherchesVisees`).
    const objectifs: Partial<Record<IdRecherche, number>> = { energie: Math.floor(n / 3) + 1, informatique: Math.floor(n / 3) + 1, propulsion: Math.floor(n / 2.2) + 1, fissionControlee: Math.floor(n / 5) };
    const courte = entrees(objectifs).some(([id, o]) => id !== j.recherche!.id && j.recherches[id] < o && dureeRecherche(m, coutNiveau(RECHERCHES[id], j.recherches[id] + 1), labo) < d / 10);
    if (d > IA.rechercheLongue && courte) bloques++;
  }
  console.log(
    `  ${profil.padEnd(18)} ${String(js.length).padStart(3)} bots · sans fabrique ${pct(sans.length, grandes.length).padStart(5)} (${sansUranium.length} sans uranium) sur ${String(grandes.length).padStart(3)} · reste ${h(med(reste))} / ${h(q(reste, 0.9))} · mine ${h(med(mine))} / ${h(q(mine, 0.9))} · recherche ${h(med(durees))} / ${h(q(durees, 0.9))}, ${pct(bloques, durees.length)} devant une courte`,
  );
}

// ── Files des ateliers ──
console.log(`\nFiles des ateliers (bots actifs ; limite visée par les bots : ${h(IA.attenteAtelierMax)})`);
const files: [string, (p: Planete) => readonly LotChantier[]][] = [
  ['chantier spatial', (p) => p.chantier],
  ['caserne', (p) => p.caserne],
  ['arcanes', (p) => p.fileArcanes],
  ['centre d’espionnage', (p) => p.fileEspionnage],
  ['silo', (p) => p.fileSilo],
];
for (const [nom, f] of files) {
  const a = actifs
    .flatMap(planetes)
    .filter((p) => f(p).length > 0)
    .map((p) => attente(f(p)));
  console.log(`  ${nom.padEnd(20)} ${String(a.length).padStart(4)} planètes · attente médiane ${h(med(a))} · 9e décile ${h(q(a, 0.9))} · maximum ${h(Math.max(0, ...a))} · au-delà de la limite : ${a.filter((x) => x > IA.attenteAtelierMax * 1.05).length}`);
}
let hackers = 0;
let enFile = 0;
for (const p of actifs.flatMap(planetes)) {
  hackers += p.agents.hacker ?? 0;
  for (const lot of p.fileEspionnage) if (lot.unite === 'hacker') enFile += lot.restant;
}
const prix = AGENTS.hacker.cout.credits;
console.log(`  hackers : ${k(hackers)} formés (${k(hackers * prix)} crédits), ${k(enFile)} en file (${k(enFile * prix)} crédits) · trésors des bots actifs : ${k(som(actifs.map((j) => j.credits)))}`);

// ── Stocks ──
const SUIVIES: IdRessource[] = ['metal', 'cristal', 'hydrogene', 'nourriture', 'mana', 'uranium'];
console.log('\nStocks par profil, en jours de sa propre production (part du stock des bots actifs)');
const totaux = Object.fromEntries(SUIVIES.map((r) => [r, som(actifs.flatMap(planetes).map((p) => p.stock[r]))]));
for (const profil of IDS_PROFILS) {
  const ps = actifs.filter((j) => j.bot!.profil === profil).flatMap(planetes);
  console.log(
    `  ${profil.padEnd(18)}` +
      SUIVIES.map((r) => {
        const s = som(ps.map((p) => p.stock[r]));
        const prod = som(ps.map((p) => p.prodParSec[r])) * JOUR;
        return `${r} ${(s / Math.max(1, prod)).toFixed(0)} j (${pct(s, totaux[r])})`.padStart(26);
      }).join(''),
  );
}
console.log('Les cinq bots actifs les plus riches (stock hors nourriture, et trésor)');
const richesse = (j: Joueur): number => som(planetes(j).map((p) => valeur({ ...p.stock, credits: 0, nourriture: 0 }))) + j.credits;
for (const j of [...actifs].sort((a, b) => richesse(b) - richesse(a)).slice(0, 5)) {
  const s = (r: IdRessource): number => som(planetes(j).map((p) => p.stock[r]));
  const prod = som(planetes(j).map((p) => valeur({ ...p.prodParSec, credits: 0, nourriture: 0 }))) * JOUR;
  console.log(
    `  ${j.bot!.profil.padEnd(17)} ${age(j).toFixed(0).padStart(3)} j · n°${rang(j)} · trésor ${k(j.credits)} · métal ${k(s('metal'))} · cristal ${k(s('cristal'))} · hydrogène ${k(s('hydrogene'))} · mana ${k(s('mana'))} · uranium ${k(s('uranium'))} · soit ${(richesse(j) / Math.max(1, prod)).toFixed(0)} jours de sa production`,
  );
}
