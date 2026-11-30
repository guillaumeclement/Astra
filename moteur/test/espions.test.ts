import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ESPIONS, PILLABLES, res } from '../src/contenu.ts';
import { construireUnites, corrompre, rappelerReseau, type Resultat } from '../src/commandes.ts';
import { mettreAJour, recalculer, valeur } from '../src/economie.ts';
import { periodeEspions, SOLDE_PAR_PERIODE } from '../src/espions.ts';
import { creerJoueur, creerPlanete, emplacementLibre } from '../src/monde.ts';
import { deserialiser, serialiser } from '../src/sauvegarde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Monde, Planete } from '../src/types.ts';

/** Le joueur (espions, Espionnage 4) et une cible établie qui produit. */
function scene(espions = 20): { m: Monde; p: Planete; q: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const j = m.joueurs[0];
  j.recherches.espionnage = 4;
  const p = m.planetes[0];
  p.batiments.centreEspionnage = 2;
  p.agents.espion = espions;
  p.stock.credits = 1e7;
  const b = creerJoueur(m, 'Cible', null, 0);
  b.pointsInvestis = 10_000;
  const q = creerPlanete(m, b, emplacementLibre(m, m.rng)!, 'Cible');
  Object.assign(q.batiments, { mineMetal: 20, mineCristal: 18, extracteurH: 12, centraleSolaire: 26 });
  recalculer(m, q);
  q.stock = res(1e8, 1e8, 1e8);
  return { m, p, q };
}

function id(r: Resultat): number {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de réseau' : r.raison);
  return r.id;
}

const proche = (a: number, b: number, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);

test('un réseau détourne sa part de la production, livrée à l’origine contre 50 % de pots-de-vin', () => {
  const { m, p, q } = scene(20);
  const r = m.reseaux.get(id(corrompre(m, 0, p.id, q.coord, 20)))!;
  assert.equal(p.agents.espion, 0, 'les espions sont partis');
  assert.equal(m.joueurs[0].flottesEnVol, 0, 'sans créneau de flotte');
  avancerJusqua(m, r.arrivee);
  const taux = 20 * ESPIONS.tauxParEspion * (1 + ESPIONS.bonusParNiveau * 4);
  proche(q.fuite, taux);
  const debit = { ...q.prodParSec };
  avancerJusqua(m, q.prochaineRafle!); // première rafle : le butin remonte
  for (const k of PILLABLES) proche(r.butin[k], Math.max(0, debit[k]) * periodeEspions(m) * taux);
  assert.ok(r.butin.metal > 0);
  proche(r.potsDeVin, valeur(r.butin) * ESPIONS.potsDeVin);
  mettreAJour(p, m.t);
  assert.ok(m.joueurs[0].bilan.corrompu > 0 && m.joueurs[1].bilan.corruptionSubie === m.joueurs[0].bilan.corrompu);
});

test('un stock à -1e-13 (arrondi) et rien à compter ne produisent pas de NaN', () => {
  const { m, p, q } = scene(20);
  const r = m.reseaux.get(id(corrompre(m, 0, p.id, q.coord, 20)))!;
  avancerJusqua(m, r.arrivee);
  q.stock.metal = -1e-13;
  assert.ok(rappelerReseau(m, 0, r.id).ok); // compte aussitôt : rien d'écoulé depuis l'arrivée
  assert.ok(Number.isFinite(m.stats.corruption) && Number.isFinite(m.stats.potsDeVin));
  assert.ok(Object.values(r.butin).every(Number.isFinite));
});

test('le détournement est plafonné à 10 % par planète, tous réseaux confondus', () => {
  const { m, p, q } = scene(500);
  const r = m.reseaux.get(id(corrompre(m, 0, p.id, q.coord, 500)))!;
  avancerJusqua(m, r.arrivee);
  proche(q.fuite, ESPIONS.plafondParPlanete);
});

test('sans crédits pour les pots-de-vin, rien ne remonte', () => {
  const { m, p, q } = scene(20);
  const r = m.reseaux.get(id(corrompre(m, 0, p.id, q.coord, 20)))!;
  avancerJusqua(m, r.arrivee);
  mettreAJour(p, m.t);
  p.stock.credits = 0;
  p.prodParSec.credits = 0;
  avancerJusqua(m, q.prochaineRafle!);
  assert.equal(valeur(r.butin), 0);
});

test('les rafles du contre-espionnage prennent des espions en proportion des forces ; sans contre-espions, aucune', () => {
  const sans = scene(20);
  const r1 = sans.m.reseaux.get(id(corrompre(sans.m, 0, sans.p.id, sans.q.coord, 20)))!;
  avancerJusqua(sans.m, r1.arrivee + 10 * periodeEspions(sans.m));
  assert.equal(r1.espions, 20);

  const { m, p, q } = scene(20);
  q.agents.contreEspion = 100;
  m.joueurs[1].recherches.espionnage = 4;
  const r = m.reseaux.get(id(corrompre(m, 0, p.id, q.coord, 20)))!;
  avancerJusqua(m, r.arrivee);
  avancerJusqua(m, q.prochaineRafle!);
  // Part prise : 0,5 × 100 / (100 + 20) ≈ 41,7 % de 20 → 8 ou 9.
  assert.ok(r.espions === 11 || r.espions === 12, `${r.espions} restants`);
  assert.equal(m.stats.espionsPris, 20 - r.espions);
  assert.ok(m.joueurs[0].messages.some((x) => x.type === 'info' && x.titre === 'Espions arrêtés'));
  avancerJusqua(m, m.t + 20 * periodeEspions(m));
  assert.equal(m.reseaux.size, 0, 'le réseau finit démantelé');
  assert.equal(q.fuite, 0);
  assert.equal(q.prochaineRafle, null);
  assert.deepEqual(m.joueurs[0].reseaux, []);
});

test('seuls les contre-espions font les rafles : des espions restés chez eux ne protègent pas', () => {
  const { m, p, q } = scene(20);
  q.agents.espion = 500;
  m.joueurs[1].recherches.espionnage = 10;
  const r = m.reseaux.get(id(corrompre(m, 0, p.id, q.coord, 20)))!;
  avancerJusqua(m, r.arrivee + 10 * periodeEspions(m));
  assert.equal(r.espions, 20);
  assert.equal(m.stats.espionsPris, 0);
});

test('un réseau rappelé rentre avec ses espions ; en route, il fait demi-tour', () => {
  const { m, p, q } = scene(30);
  const r = m.reseaux.get(id(corrompre(m, 0, p.id, q.coord, 20)))!;
  avancerJusqua(m, r.arrivee + periodeEspions(m) / 2);
  assert.ok(rappelerReseau(m, 0, r.id).ok);
  assert.equal(q.fuite, 0);
  assert.ok(valeur(r.butin) > 0, 'le détournement jusqu’au rappel est compté');
  avancerJusqua(m, r.retour!);
  mettreAJour(p, m.t);
  assert.equal(p.agents.espion, 30);
  assert.equal(m.reseaux.size, 0);

  const r2 = m.reseaux.get(id(corrompre(m, 0, p.id, q.coord, 10)))!;
  const mi = (r2.arrivee - r2.depart) / 2;
  avancerJusqua(m, r2.depart + mi);
  assert.ok(rappelerReseau(m, 0, r2.id).ok);
  avancerJusqua(m, r2.arrivee);
  assert.equal(q.infiltres.length, 0, 'rappelé en route, il n’arrive jamais');
  avancerJusqua(m, r2.retour!);
  mettreAJour(p, m.t);
  assert.equal(p.agents.espion, 30);
});

test('espions et contre-espions touchent leur solde ; impayés, ils désertent', () => {
  const { m, p } = scene(0);
  p.batiments.centreEspionnage = 2;
  p.stock = res(1e6, 1e6, 1e6, { nourriture: 1e6, credits: 1e6 });
  assert.ok(construireUnites(m, 0, p.id, 'espion', 10).ok);
  assert.ok(construireUnites(m, 0, p.id, 'contreEspion', 5).ok);
  const j = m.joueurs[0];
  assert.notEqual(j.prochainePaie, null, 'la solde est programmée dès la commande');
  avancerJusqua(m, m.t + 4 * periodeEspions(m));
  mettreAJour(p, m.t);
  assert.deepEqual([p.agents.espion, p.agents.contreEspion], [10, 5]);
  const avant = m.stats.soldes;
  avancerJusqua(m, j.prochainePaie!);
  assert.equal(m.stats.soldes - avant, 15 * SOLDE_PAR_PERIODE, 'une solde complète pour les quinze');

  j.credits = 0;
  p.stock.credits = 0;
  p.prodParSec.credits = 0;
  avancerJusqua(m, j.prochainePaie!);
  mettreAJour(p, m.t);
  assert.deepEqual([p.agents.espion ?? 0, p.agents.contreEspion ?? 0], [0, 0], 'sans un crédit, tous désertent');
  assert.equal(m.stats.deserteurs, 15);
  assert.equal(j.prochainePaie, null, 'plus personne à payer');
});

test('limites : un seul réseau par cible, protection des débutants ; leur nombre est libre', () => {
  const { m, p, q } = scene(100);
  const j = m.joueurs[0];
  j.recherches.espionnage = 1;
  assert.ok(corrompre(m, 0, p.id, q.coord, 10).ok);
  const b = m.joueurs[1];
  const q2 = creerPlanete(m, b, emplacementLibre(m, m.rng)!, 'Autre');
  assert.ok(corrompre(m, 0, p.id, q2.coord, 10).ok, 'Espionnage 1 : deux réseaux');
  assert.equal(corrompre(m, 0, p.id, q.coord, 10).ok, false, 'déjà un réseau sur cette planète');
  const q4 = creerPlanete(m, b, emplacementLibre(m, m.rng)!, 'Troisième');
  assert.equal(corrompre(m, 0, p.id, q4.coord, 1000).ok, false, 'pas assez d’espions');
  const novice = creerJoueur(m, 'Novice', null, 0);
  const q3 = creerPlanete(m, novice, emplacementLibre(m, m.rng)!, 'Novice');
  j.pointsInvestis = 1000;
  assert.equal(corrompre(m, 0, p.id, q3.coord, 10).ok, false, 'débutant protégé');
});

test('une partie sauvegardée avec des réseaux actifs reprend à l’identique', () => {
  const { m, p, q } = scene(60);
  q.agents.contreEspion = 30;
  corrompre(m, 0, p.id, q.coord, 40);
  avancerJusqua(m, m.t + 3 * periodeEspions(m));
  const copie = deserialiser(serialiser(m, 0)).monde;
  avancerJusqua(m, m.t + 10 * periodeEspions(m));
  avancerJusqua(copie, copie.t + 10 * periodeEspions(copie));
  assert.equal(serialiser(copie, 0, 0), serialiser(m, 0, 0));
});
