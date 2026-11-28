// Diagnostic : les nouveautés sont-elles utilisées par les bots ?
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { ECHANGEABLES, IDS_BATIMENTS, IDS_VAISSEAUX, VAISSEAUX } from '../moteur/src/contenu.ts';
import { JOUR } from '../moteur/src/temps.ts';

const vitesse = Number(process.argv[2] ?? 1);
const jours = Number(process.argv[3] ?? 30);
const m = creerUnivers({ nbBots: 1000, graine: 1, avecJoueur: false, vitesseEco: vitesse, vitesseFlotte: vitesse });
const debut = performance.now();
let maxOrdres = 0;
for (let h = 1; h <= jours * 24; h++) {
  avancerJusqua(m, h * 3600);
  maxOrdres = Math.max(maxOrdres, m.bourse.ordres.length);
}
console.log(`${jours} jours à vitesse x${vitesse} — ${m.planetes.length} planètes — ${((performance.now() - debut) / 1000).toFixed(1)} s`);
const planetes = m.planetes;
const ligne: string[] = [];
for (const id of IDS_BATIMENTS) {
  const avec = planetes.filter((p) => p.batiments[id] > 0).length;
  const max = Math.max(...planetes.map((p) => p.batiments[id]));
  ligne.push(`${id} ${avec} (max ${max})`);
}
console.log('Bâtiments :', ligne.join(' · '));
const compte = Object.fromEntries(IDS_VAISSEAUX.map((id) => [id, 0]));
for (const p of planetes) for (const id of IDS_VAISSEAUX) compte[id] += p.vaisseaux[id] ?? 0;
console.log('Unités    :', IDS_VAISSEAUX.filter((id) => compte[id] > 0).map((id) => `${VAISSEAUX[id].nom} ${compte[id]}`).join(' · '));
const gis = planetes.filter((p) => p.gisements.mana > 0 || p.gisements.uranium > 0).length;
console.log(`Gisements : ${gis} planètes en ont (mana ${planetes.filter((p) => p.gisements.mana > 0).length}, uranium ${planetes.filter((p) => p.gisements.uranium > 0).length})`);
console.log(`Bourse    : ${m.stats.transactions} transactions · ordres ouverts ${m.bourse.ordres.length} (max ${maxOrdres})`);
console.log('Prix réf. :', ECHANGEABLES.map((r) => `${r} ${m.bourse.reference[r].toFixed(2)}`).join(' · '));
console.log(`Magie     : ${m.stats.conversions} unités converties · combats ${m.stats.combats}`);
const stocks = { nourriture: 0, credits: 0, mana: 0, uranium: 0 };
for (const p of planetes) for (const k of Object.keys(stocks) as (keyof typeof stocks)[]) stocks[k] += p.stock[k];
console.log('Stocks    :', Object.entries(stocks).map(([k, v]) => `${k} ${Math.round(v / 1000)}k`).join(' · '));
