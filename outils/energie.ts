// Bilan énergétique : théorie (planète type) et état réel des planètes de bots au fil d'une partie.
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { coutNiveau, productionHoraire, total, valeur } from '../moteur/src/economie.ts';
import { BATIMENTS, IDS_BATIMENTS, PRODUCTION, type IdBatiment } from '../moteur/src/contenu.ts';
import { classement } from '../moteur/src/classement.ts';
import { JOUR } from '../moteur/src/temps.ts';

const vitesse = Number(process.argv[2] ?? 1);
// Variante à tester : node energie.ts 8 solaire=28
for (const a of process.argv.slice(3)) {
  const [k, v] = a.split('=');
  (PRODUCTION as Record<string, number>)[k] = Number(v);
  console.log(`PRODUCTION.${k} = ${v}`);
}
const ENERGIE: IdBatiment[] = ['centraleSolaire', 'centraleFusion', 'reacteurFission'];
const cumul = (id: IdBatiment, n: number): number => {
  let s = 0;
  for (let i = 1; i <= n; i++) s += valeur(coutNiveau(BATIMENTS[id], i));
  return s;
};

const m = creerUnivers({ nbBots: 1000, graine: 1, avecJoueur: true, vitesseEco: vitesse, vitesseFlotte: vitesse });
for (const jour of [3, 7, 15, 30]) {
  avancerJusqua(m, jour * JOUR);
  const planetes = m.planetes.filter((p) => {
    const j = m.joueurs[p.proprietaire];
    return j.bot && !j.bot.inactif;
  });
  const facteurs: number[] = [];
  let enDeficit = 0;
  let partEnergie = 0;
  let partGenerateurs = 0;
  const niv: Record<string, number> = {};
  const consoPar: Record<string, number> = {};
  for (const p of planetes) {
    const j = m.joueurs[p.proprietaire];
    const b = productionHoraire(p, { energie: j.recherches.energie, fissionControlee: j.recherches.fissionControlee });
    facteurs.push(b.facteur);
    if (b.facteur < 0.999) enDeficit++;
    let tout = 0;
    let energie = 0;
    for (const id of IDS_BATIMENTS) {
      const c = cumul(id, p.batiments[id]);
      tout += c;
      if (ENERGIE.includes(id)) energie += c;
    }
    partEnergie += tout > 0 ? energie / tout : 0;
    partGenerateurs += b.energieConsommee > 0 ? (60 * p.batiments.generateurBouclier) / b.energieConsommee : 0;
    for (const id of ['mineMetal', 'mineCristal', 'extracteurH', 'fermeHydroponique', 'comptoir', 'centraleSolaire', 'centraleFusion', 'reacteurFission', 'generateurBouclier'] as const) {
      niv[id] = (niv[id] ?? 0) + p.batiments[id] / planetes.length;
    }
    for (const id of ['mineMetal', 'mineCristal', 'extracteurH', 'fermeHydroponique', 'comptoir', 'puitsMana', 'mineUranium'] as const) {
      consoPar[id] = (consoPar[id] ?? 0) + 0; // rempli plus bas
    }
  }
  facteurs.sort((a, b) => a - b);
  const moy = facteurs.reduce((a, b) => a + b, 0) / facteurs.length;
  console.log(`\nJour ${jour} (×${vitesse}) · ${planetes.length} planètes de bots actifs`);
  console.log(
    `  facteur de production : moyen ${(moy * 100).toFixed(1)} %, 10e centile ${(facteurs[Math.floor(facteurs.length * 0.1)] * 100).toFixed(0)} %, en déficit ${((enDeficit / planetes.length) * 100).toFixed(0)} %`,
  );
  console.log(
    `  part des bâtiments investie dans l'énergie : ${((partEnergie / planetes.length) * 100).toFixed(0)} % · part de la conso due aux générateurs : ${((partGenerateurs / planetes.length) * 100).toFixed(1)} %`,
  );
  console.log('  niveaux moyens : ' + Object.entries(niv).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', '));
  const pts = classement(m).filter((l) => l.joueur.bot && !l.joueur.bot.inactif).map((l) => l.points);
  console.log(`  points des bots actifs : moyenne ${Math.round(pts.reduce((a, b) => a + b, 0) / pts.length)}, premier ${Math.round(Math.max(...pts))}`);
}

// Planète type : quel niveau de centrale solaire faut-il pour alimenter des mines de niveau n ?
console.log('\nPlanète type (mines n, cristal n−2, hydrogène n−4, ferme n−5, comptoir n−3) :');
const courbe = (n: number): number => (n <= 0 ? 0 : n * 1.1 ** n);
for (const n of [5, 10, 15, 20, 25]) {
  const conso = 11 * courbe(n) + 11 * courbe(n - 2) + 22 * courbe(n - 4) + 8 * courbe(n - 5) + 6 * courbe(n - 3);
  let s = 0;
  while (PRODUCTION.solaire * courbe(s) < conso) s++;
  const coutMines = cumul('mineMetal', n) + cumul('mineCristal', n - 2) + cumul('extracteurH', n - 4) + cumul('fermeHydroponique', n - 5) + cumul('comptoir', n - 3);
  const coutSolaire = cumul('centraleSolaire', s);
  console.log(
    `  mines ${n} : ${conso.toFixed(0)} énergie → solaire ${s} · coût solaire / coût des producteurs = ${((coutSolaire / coutMines) * 100).toFixed(0)} %`,
  );
}
void total;
