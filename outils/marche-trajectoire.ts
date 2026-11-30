// Marché au fil du temps : prix de référence, stock de l'univers, production par jour, carnet d'ordres, par ressource.
// Usage : node outils/marche-trajectoire.ts [bots] [jours] [graine]
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { mettreAJour, debitActuel } from '../moteur/src/economie.ts';
import { ECHANGEABLES, VALEUR } from '../moteur/src/contenu.ts';
const bots = Number(process.argv[2] ?? 400), jours = Number(process.argv[3] ?? 90), graine = Number(process.argv[4] ?? 1);
const m = creerUnivers({ nbBots: bots, galaxies: Math.max(1, Math.ceil(bots / 200)), graine, vitesseEco: 1, vitesseFlotte: 1, avecJoueur: false, etalementArriveesJours: 0 });
const G = (x: number) => (Math.abs(x) >= 1e9 ? `${(x / 1e9).toFixed(1)}G` : Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(0)}M` : `${(x / 1e3).toFixed(0)}k`);
let transactionsAvant = 0;
for (let jour = 10; jour <= jours; jour += 10) {
  avancerJusqua(m, jour * 86400);
  const stock: Record<string, number> = {}, prod: Record<string, number> = {}, stockActifs: Record<string, number> = {};
  for (const r of ECHANGEABLES) { stock[r] = 0; prod[r] = 0; stockActifs[r] = 0; }
  for (const p of m.planetes) {
    if (p.detruite) continue;
    mettreAJour(p, m.t);
    const actif = !m.joueurs[p.proprietaire].bot?.inactif;
    const d = debitActuel(p);
    for (const r of ECHANGEABLES) { stock[r] += p.stock[r]; if (actif) { stockActifs[r] += p.stock[r]; prod[r] += Math.max(0, d[r]) * 86400; } }
  }
  const ventes: Record<string, number> = {}, achats: Record<string, number> = {};
  for (const o of m.bourse.ordres) (o.sens === 'vente' ? ventes : achats)[o.ressource] = ((o.sens === 'vente' ? ventes : achats)[o.ressource] ?? 0) + o.quantite;
  console.log(`\njour ${jour} · transactions ${m.stats.transactions - transactionsAvant}`);
  transactionsAvant = m.stats.transactions;
  for (const r of ECHANGEABLES) {
    const prix = m.bourse.reference[r];
    console.log(`  ${r.padEnd(10)} prix ${prix.toFixed(2).padStart(5)} (${(prix / VALEUR[r]).toFixed(2)}× base) · prod/j ${G(prod[r]).padStart(6)} · stock actifs ${G(stockActifs[r]).padStart(6)} = ${(stockActifs[r] / Math.max(1, prod[r])).toFixed(1).padStart(5)} j · stock total ${G(stock[r]).padStart(6)} · en vente ${G(ventes[r] ?? 0).padStart(5)} · demandé ${G(achats[r] ?? 0).padStart(5)}`);
  }
}
