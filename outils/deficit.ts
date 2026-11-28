// Planètes en déficit d'énergie : ampleur, part des dômes et générateurs, centrale en cours ?
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { coutNiveau, mettreAJour, peutPayer } from '../moteur/src/economie.ts';
import { BATIMENTS, DOME, FRAPPES } from '../moteur/src/contenu.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const p of m.planetes) mettreAJour(p, m.t);
const actives = m.planetes.filter((p) => m.joueurs[p.proprietaire].bot && !m.joueurs[p.proprietaire].bot!.inactif);
const deficit = actives.filter((p) => p.energie.production < p.energie.consommation);
const centrales = new Set(['centraleSolaire', 'centraleFusion', 'reacteurFission']);
let enCours = 0;
let enFile = 0;
let avecBouclier = 0;
let causeBouclier = 0;
const ratios: number[] = [];
for (const p of deficit) {
  const b = p.batiments;
  const bouclier = DOME.energieParDome * b.domeBouclier + FRAPPES.energieParGenerateur * b.generateurBouclier;
  const manque = p.energie.consommation - p.energie.production;
  ratios.push(p.energie.production / p.energie.consommation);
  if (bouclier > 0) avecBouclier++;
  if (bouclier >= manque) causeBouclier++;
  if (p.construction && centrales.has(p.construction.batiment)) enCours++;
  if (p.fileBatiments.some((id) => centrales.has(id))) enFile++;
}
ratios.sort((a, b) => a - b);
console.log(`Planètes actives ${actives.length} · en déficit ${deficit.length} (${((deficit.length / actives.length) * 100).toFixed(0)} %)`);
console.log(`  facteur de production médian ${ratios[Math.floor(ratios.length / 2)]?.toFixed(2)} · 10e centile ${ratios[Math.floor(ratios.length / 10)]?.toFixed(2)}`);
console.log(`  avec dômes/générateurs ${avecBouclier} · dont le déficit tient tout entier à eux ${causeBouclier}`);
console.log(`  centrale en construction ${enCours} · centrale en file ${enFile}`);
const enConstruction: Record<string, number> = {};
let rien = 0;
let solairePayable = 0;
let fusionPayable = 0;
const manques: Record<string, number> = {};
for (const p of deficit) {
  if (p.construction) enConstruction[p.construction.batiment] = (enConstruction[p.construction.batiment] ?? 0) + 1;
  else rien++;
  const s = coutNiveau(BATIMENTS.centraleSolaire, p.batiments.centraleSolaire + 1);
  const f = coutNiveau(BATIMENTS.centraleFusion, p.batiments.centraleFusion + 1);
  if (peutPayer(p.stock, s)) solairePayable++;
  if (peutPayer(p.stock, f)) fusionPayable++;
  for (const r of ['metal', 'cristal', 'hydrogene'] as const) if (s[r] > p.stock[r]) manques[`solaire:${r}`] = (manques[`solaire:${r}`] ?? 0) + 1;
  for (const r of ['metal', 'cristal', 'hydrogene'] as const) if (f[r] > p.stock[r]) manques[`fusion:${r}`] = (manques[`fusion:${r}`] ?? 0) + 1;
}
console.log('  en construction :', enConstruction, '· rien en cours', rien);
console.log(`  centrale solaire payable ${solairePayable} · fusion payable ${fusionPayable} · ressources qui manquent :`, manques);
const inactives = m.planetes.filter((p) => m.joueurs[p.proprietaire].bot?.inactif);
console.log(`Planètes inactives en déficit : ${inactives.filter((p) => p.energie.production < p.energie.consommation).length} / ${inactives.length}`);
