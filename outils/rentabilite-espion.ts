// Rentabilité d'un espion (amortissement) comparée à celle d'un niveau de mine, au jour de la sauvegarde.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { coutNiveau, debitActuel, mettreAJour, prodProducteur, valeur } from '../moteur/src/economie.ts';
import { AGENTS, BATIMENTS, ESPIONS, PILLABLES, VALEUR } from '../moteur/src/contenu.ts';
import { tauxParEspion, espionsPourPlafond } from '../moteur/src/espions.ts';
import { JOUR, rythmeEco } from '../moteur/src/temps.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const p of m.planetes) mettreAJour(p, m.t);
const v = rythmeEco(m.config);
const med = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)] ?? 0;
const volable = (p: (typeof m.planetes)[number]) => PILLABLES.reduce((s, r) => s + Math.max(0, debitActuel(p)[r]) * VALEUR[r], 0) * 3600;
const actives = m.planetes.filter((p) => m.joueurs[p.proprietaire].bot && !m.joueurs[p.proprietaire].bot!.inactif);
const inactives = m.planetes.filter((p) => m.joueurs[p.proprietaire].bot?.inactif);
const raideurs = m.joueurs.filter((j) => j.bot?.profil === 'raideur' && !j.bot.inactif);
const esp = med(raideurs.map((j) => j.recherches.espionnage));
const j = { recherches: { ...raideurs[0].recherches, espionnage: esp } };
const taux = tauxParEspion(j);
const coutEspion = valeur(AGENTS.espion.cout);
const solde = ESPIONS.solde * v;
console.log(`Jour ${(m.t / JOUR).toFixed(0)} · ×${v} · Espionnage médian des raideurs ${esp} → ${(taux * 100).toFixed(2)} % par espion, plafond à ${espionsPourPlafond(j)} espions`);
for (const [nom, ps] of [['active', actives], ['inactive', inactives]] as const) {
  const prod = med(ps.map(volable));
  const brut = prod * taux;
  const net = brut * (1 - ESPIONS.potsDeVin) - solde;
  console.log(
    `  cible ${nom} médiane : ${Math.round(prod)} /h volables · par espion : butin ${Math.round(brut)}/h, pots-de-vin ${Math.round(brut * ESPIONS.potsDeVin)}, solde ${solde} → net ${Math.round(net)}/h · amorti en ${(coutEspion / net).toFixed(1)} h de jeu`,
  );
  const plein = espionsPourPlafond(j);
  console.log(`    réseau au plafond (${plein} espions) : net ${Math.round(net * plein)}/h, pour ${Math.round(plein * coutEspion)} investis`);
}
// Mine de métal : niveau suivant de la planète active médiane.
const p = actives.sort((a, b) => a.batiments.mineMetal - b.batiments.mineMetal)[Math.floor(actives.length / 2)];
const n = p.batiments.mineMetal;
const gain = (prodProducteur('mineMetal', n + 1, p) - prodProducteur('mineMetal', n, p)) * v * VALEUR.metal;
const cout = valeur(coutNiveau(BATIMENTS.mineMetal, n + 1));
console.log(`Mine de métal ${n} → ${n + 1} : ${Math.round(cout)} investis pour +${Math.round(gain)}/h → amortie en ${(cout / gain).toFixed(0)} h de jeu`);
const prodJoueur = med(raideurs.map((r) => r.planetes.reduce((s, id) => s + volable(m.planetes[id]), 0)));
console.log(`Production volable totale d'un raideur médian : ${Math.round(prodJoueur)}/h`);
