// Trajectoire des prix rares et des stocks de mana au fil d'une partie (mêmes réglages que headless).
// Usage : node trajectoire.ts [bots] [jours]
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { mettreAJour } from '../moteur/src/economie.ts';
import { JOUR } from '../moteur/src/temps.ts';

const bots = Number(process.argv[2] ?? 400);
const jours = Number(process.argv[3] ?? 90);
const m = creerUnivers({ nbBots: bots, graine: 1, vitesseEco: 8, vitesseFlotte: 8, galaxies: 2, systemes: 250, avecJoueur: false });
const k = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}G` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : n.toFixed(0));
let ventesMana = 0;
let dernier = 0;
for (let jour = 1; jour <= jours; jour++) {
  avancerJusqua(m, jour * JOUR);
  for (const t of m.bourse.historique.mana) if (t.t > dernier) ventesMana += t.quantite;
  dernier = m.t;
  if (jour % 10 !== 0) continue;
  for (const p of m.planetes) mettreAJour(p, m.t);
  const stock = (profil: string, r: 'mana' | 'uranium') =>
    m.planetes.filter((p) => m.joueurs[p.proprietaire].bot?.profil === profil).reduce((s, p) => s + p.stock[r], 0);
  const maitres = m.planetes.reduce((s, p) => s + (p.vaisseaux.maitreMagicien ?? 0) + (p.abri.maitreMagicien ?? 0), 0);
  const ref = m.bourse.reference;
  console.log(
    `j${jour} · mana ${ref.mana.toFixed(2)} uranium ${ref.uranium.toFixed(2)} cristal ${ref.cristal.toFixed(2)} · mana échangé (≈) ${k(ventesMana)} · stocks mana raideur ${k(stock('raideur', 'mana'))} mineur ${k(stock('mineur', 'mana'))} fleeter ${k(stock('fleeter', 'mana'))} · uranium raideur ${k(stock('raideur', 'uranium'))} · maîtres ${maitres}`,
  );
}
