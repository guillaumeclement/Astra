// Où part le cristal (et le métal) ? Investissement cumulé par poste, production, et écart entre profils.
// Usage : node cristal.ts [jours] [variante k=v,...]   (variantes : mineCristal.base=25, chasseur.cout.cristal=0.8…)
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { classement } from '../moteur/src/classement.ts';
import { coutNiveau, mettreAJour } from '../moteur/src/economie.ts';
import {
  BATIMENTS,
  DEFENSES,
  ECHANGEABLES,
  IDS_BATIMENTS,
  IDS_RECHERCHES,
  PRODUCTEURS,
  RECHERCHES,
  VAISSEAUX,
  type Res,
} from '../moteur/src/contenu.ts';
import { JOUR } from '../moteur/src/temps.ts';

const jours = Number(process.argv[2] ?? 90);
for (const a of (process.argv[3] ?? '').split(',').filter(Boolean)) {
  const [cle, v] = a.split('=');
  const [id, champ, sous] = cle.split('.');
  const d = ((PRODUCTEURS as Record<string, unknown>)[id] ?? (BATIMENTS as Record<string, unknown>)[id] ?? (VAISSEAUX as Record<string, unknown>)[id] ?? (DEFENSES as Record<string, unknown>)[id]) as Record<string, unknown>;
  if (sous) (d[champ] as Record<string, number>)[sous] *= Number(v);
  else d[champ] = Number(v);
  console.log(`variante : ${cle} = ${v}`);
}
const k = (n: number): string => (n >= 1e12 ? `${(n / 1e12).toFixed(2)} T` : n >= 1e9 ? `${(n / 1e9).toFixed(1)} G` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : `${(n / 1e3).toFixed(0)} k`);
const m = creerUnivers({ nbBots: 1000, graine: 1, avecJoueur: false, vitesseEco: 1, vitesseFlotte: 1 });
for (let j = 15; j <= jours; j += 15) {
  avancerJusqua(m, j * JOUR);
  const lignes = classement(m);
  const med = (profil: string): number => {
    const pts = lignes.filter((l) => l.joueur.bot?.profil === profil && !l.joueur.bot.inactif).map((l) => l.points).sort((a, b) => a - b);
    return pts[Math.floor(pts.length / 2)] ?? 0;
  };
  const top = lignes.find((l) => !l.joueur.bot?.inactif);
  console.log(
    `jour ${j} · médianes mineur ${k(med('mineur') * 1000)} raideur ${k(med('raideur') * 1000)} tortue ${k(med('tortue') * 1000)} fleeter ${k(med('fleeter') * 1000)} · n°1 ${top?.joueur.bot?.profil} ${k((top?.points ?? 0) * 1000)} · pillage ${k(m.stats.pillage)} · prix ` +
      ECHANGEABLES.slice(0, 3).map((r) => `${r} ${m.bourse.reference[r].toFixed(2)}`).join(' '),
  );
}
for (const p of m.planetes) mettreAJour(p, m.t);

// Investissement cumulé encore en place (bâtiments, recherches, unités vivantes).
const postes = new Map<string, { metal: number; cristal: number }>();
const ajouter = (poste: string, c: Res, n = 1): void => {
  const e = postes.get(poste) ?? { metal: 0, cristal: 0 };
  e.metal += c.metal * n;
  e.cristal += c.cristal * n;
  postes.set(poste, e);
};
for (const p of m.planetes) {
  for (const id of IDS_BATIMENTS) for (let i = 1; i <= p.batiments[id]; i++) ajouter(`bât. ${id}`, coutNiveau(BATIMENTS[id], i));
  for (const src of [p.vaisseaux, p.abri]) for (const [id, n] of Object.entries(src)) ajouter(`unité ${VAISSEAUX[id as keyof typeof VAISSEAUX].terrestre ? 'troupes' : id}`, VAISSEAUX[id as keyof typeof VAISSEAUX].cout, n ?? 0);
  for (const [id, n] of Object.entries(p.defenses)) ajouter(`défense ${id}`, DEFENSES[id as keyof typeof DEFENSES].cout, n ?? 0);
}
for (const f of m.flottes.values()) for (const [id, n] of Object.entries(f.vaisseaux)) ajouter(`unité ${VAISSEAUX[id as keyof typeof VAISSEAUX].terrestre ? 'troupes' : id}`, VAISSEAUX[id as keyof typeof VAISSEAUX].cout, n ?? 0);
for (const j of m.joueurs) for (const id of IDS_RECHERCHES) for (let i = 1; i <= j.recherches[id]; i++) ajouter('recherches', coutNiveau(RECHERCHES[id], i));
const tot = [...postes.values()].reduce((a, e) => ({ metal: a.metal + e.metal, cristal: a.cristal + e.cristal }), { metal: 0, cristal: 0 });
console.log(`\nInvesti en place : métal ${k(tot.metal)}, cristal ${k(tot.cristal)} (cristal / métal ${(tot.cristal / tot.metal).toFixed(2)})`);
console.log('Postes (part du cristal investi · rapport cristal / métal du poste) :');
for (const [poste, e] of [...postes.entries()].sort((a, b) => b[1].cristal - a[1].cristal).slice(0, 14)) {
  console.log(`  ${poste.padEnd(28)} ${((e.cristal / tot.cristal) * 100).toFixed(1).padStart(5)} % · ${(e.cristal / Math.max(1, e.metal)).toFixed(2)}`);
}
let pm = 0;
let pc = 0;
for (const p of m.planetes) {
  pm += p.prodParSec.metal;
  pc += p.prodParSec.cristal;
}
console.log(`Production actuelle : cristal / métal ${(pc / pm).toFixed(2)}`);
