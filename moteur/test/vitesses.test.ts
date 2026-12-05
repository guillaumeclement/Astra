import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS, BATIMENTS, REGLES, RYTHME, VAISSEAUX } from '../src/contenu.ts';
import { bouclierNucleaireA, coutNiveau, dureeBatiment, dureeRecherche, dureeUnite, mettreAJour, recalculer, rechargePortail } from '../src/economie.ts';
import { construireUnites } from '../src/commandes.ts';
import { dureeInfiltration } from '../src/espions.ts';
import { distance, dureeVol } from '../src/galaxie.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { HEURE, rythmeEco, rythmeFlotte } from '../src/temps.ts';
import { creerUnivers, reglerVitesses } from '../src/univers.ts';
import type { Monde, Planete } from '../src/types.ts';
import { RYTHME_1 } from './rythme.ts';

function univers(vitesses: { vitesseEco?: number; vitesseFlotte?: number } = {}): { m: Monde; p: Planete } {
  const m = creerUnivers({ nbBots: 0, avecJoueur: true, graine: 3, ...vitesses });
  const p = m.planetes[0];
  p.batiments.mineMetal = 10;
  p.batiments.centraleSolaire = 12;
  recalculer(m, p);
  return { m, p };
}

const COUT = coutNiveau(BATIMENTS.mineMetal, 12);
const A = { g: 1, s: 10, p: 4 };
const B = { g: 1, s: 60, p: 9 };
const vol = (m: Monde): number => dureeVol(distance(A, B), 10_000, 1, rythmeFlotte(m.config));

test('à ×1, l’économie va au rythme de base (×8) et les flottes au leur (×4)', () => {
  const lent = univers(RYTHME_1);
  const base = univers();
  assert.deepEqual([RYTHME.eco, RYTHME.flotte], [8, 4]);
  assert.deepEqual([base.m.config.vitesseEco, base.m.config.vitesseFlotte], [1, 1], 'vitesses par défaut');
  assert.equal(base.p.prodParSec.metal, 8 * lent.p.prodParSec.metal);
  assert.equal(dureeBatiment(base.m, COUT, 2), Math.round(dureeBatiment(lent.m, COUT, 2) / 8));
  assert.equal(dureeRecherche(base.m, COUT, 2), Math.round(dureeRecherche(lent.m, COUT, 2) / 8));
  assert.equal(dureeUnite(base.m, COUT, 2), dureeUnite(lent.m, COUT, 2) / 8);
  assert.ok(Math.abs(vol(base.m) - vol(lent.m) / 4) <= 1, 'vol quatre fois plus court');
  assert.ok(Math.abs(dureeInfiltration(base.m, A, B) - dureeInfiltration(lent.m, A, B) / 4) <= 1);
  assert.equal(rechargePortail(1, rythmeFlotte(base.m.config)), rechargePortail(1, rythmeFlotte(lent.m.config)) / 4);
});

test('les deux vitesses se règlent à part : l’une ne touche pas à ce que règle l’autre', () => {
  const base = univers();
  const eco = univers({ vitesseEco: 3 });
  const flottes = univers({ vitesseFlotte: 3 });
  // Économie ×3 : production et chantiers, pas les vols.
  assert.ok(Math.abs(eco.p.prodParSec.metal - 3 * base.p.prodParSec.metal) < 1e-9);
  assert.equal(dureeBatiment(eco.m, COUT, 2), Math.round(dureeBatiment(base.m, COUT, 2) / 3));
  assert.equal(vol(eco.m), vol(base.m));
  assert.equal(dureeInfiltration(eco.m, A, B), dureeInfiltration(base.m, A, B));
  // Flottes ×3 : les vols, pas la production ni les chantiers.
  assert.ok(Math.abs(vol(flottes.m) - vol(base.m) / 3) <= 1);
  assert.equal(flottes.p.prodParSec.metal, base.p.prodParSec.metal);
  assert.equal(dureeBatiment(flottes.m, COUT, 2), dureeBatiment(base.m, COUT, 2));
  assert.equal(dureeRecherche(flottes.m, COUT, 2), dureeRecherche(base.m, COUT, 2));
});

test('changer les vitesses d’un univers en cours : le stock acquis reste, la production et les vols suivent la nouvelle vitesse', () => {
  const { m, p } = univers();
  p.batiments.generateurBouclier = 4;
  recalculer(m, p);
  p.bouclierNucleaire = { valeur: 0, t: 0 };
  avancerJusqua(m, HEURE);
  mettreAJour(p, m.t);
  const stock = p.stock.metal;
  const debit = p.prodParSec.metal;
  const bouclier = bouclierNucleaireA(p, m.t, rythmeEco(m.config));
  const volAvant = vol(m);

  reglerVitesses(m, { vitesseEco: 2, vitesseFlotte: 0.5 });
  assert.deepEqual([m.config.vitesseEco, m.config.vitesseFlotte], [2, 0.5]);
  assert.equal(p.stock.metal, stock, 'rien n’est produit ni perdu au changement');
  assert.ok(Math.abs(bouclierNucleaireA(p, m.t, rythmeEco(m.config)) - bouclier) < 1e-9, 'le bouclier garde sa charge');
  assert.ok(Math.abs(p.prodParSec.metal - 2 * debit) < 1e-9);
  assert.ok(Math.abs(vol(m) - 2 * volAvant) <= 1);

  // Une seule des deux : l'autre ne bouge pas.
  reglerVitesses(m, { vitesseFlotte: 1 });
  assert.deepEqual([m.config.vitesseEco, m.config.vitesseFlotte], [2, 1]);
  avancerJusqua(m, 2 * HEURE);
  mettreAJour(p, m.t);
  assert.ok(Math.abs(p.stock.metal - (stock + 2 * debit * HEURE)) < 1e-3, 'une heure au double du débit');
});

test('une unité peut sortir en moins d’une seconde : le plancher n’est plus qu’à un millième', () => {
  const { m, p } = univers();
  // Un atelier haut et une fabrique moléculaire : la sonde passe sous la seconde, et sa file en livre plusieurs par seconde.
  const d = dureeUnite(m, VAISSEAUX.sonde.cout, 20, 6);
  assert.ok(d < 1 && d >= REGLES.dureeMinUnite, `durée d'une sonde : ${d} s`);
  assert.equal(dureeUnite(m, VAISSEAUX.sonde.cout, 1e9, 60), REGLES.dureeMinUnite);
  p.chantier = [{ unite: 'sonde', estDefense: false, restant: 1000, dureeUnitaire: d, debut: m.t }];
  const avant = p.vaisseaux.sonde ?? 0;
  mettreAJour(p, m.t + 2);
  assert.equal((p.vaisseaux.sonde ?? 0) - avant, Math.min(1000, Math.floor(2 / d + 1e-9)));
});

test('un hacker n’a pas de plancher à lui : un millième de seconde, comme les autres unités', () => {
  const { m, p } = univers();
  assert.equal(dureeUnite(m, AGENTS.hacker.cout, 1e9, 60), REGLES.dureeMinUnite);
  p.batiments.centreEspionnage = 40;
  p.batiments.fabriqueMoleculaire = 30;
  m.joueurs[0].credits = 1e9;
  assert.ok(construireUnites(m, 0, p.id, 'hacker', 100).ok);
  assert.equal(p.fileEspionnage[0].dureeUnitaire, REGLES.dureeMinUnite);
});
