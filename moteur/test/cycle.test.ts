import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REGLES, res } from '../src/contenu.ts';
import { classement, inactifVisible } from '../src/classement.ts';
import { corrompre, envoyerFlotte } from '../src/commandes.ts';
import { mettreAJour, recalculer } from '../src/economie.ts';
import { abandonner, decouragement, noterPertes } from '../src/bots/cycle.ts';
import { cleCoord, creerPlanete } from '../src/monde.ts';
import { deserialiser, serialiser } from '../src/sauvegarde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerUnivers } from '../src/univers.ts';
import { JOUR } from '../src/temps.ts';
import type { Joueur, Monde } from '../src/types.ts';

/** Petit univers : le joueur et quelques bots, tous arrivés. */
function univers(nbBots = 6): Monde {
  const m = creerUnivers({ nbBots, graine: 4, avecJoueur: true, galaxies: 1, systemes: 20, vitesseEco: 0.5, vitesseFlotte: 1 });
  avancerJusqua(m, 1);
  return m;
}

const bots = (m: Monde) => m.joueurs.filter((j) => j.bot);
const enJeu = (m: Monde) => bots(m).filter((j) => !j.bot!.inactif).length;

test('le découragement : les pertes nettes rapportées à deux jours de production, effacées de moitié en 3 jours', () => {
  const m = univers(1);
  const b = bots(m)[0];
  // Il ne joue pas pendant le test, et ce qu'il avait lancé est oublié : sa production, la référence, ne change pas.
  b.bot!.inactif = true;
  const p = m.planetes[b.planetes[0]];
  p.construction = null;
  p.fileBatiments = [];
  Object.assign(p.batiments, { mineMetal: 10, mineCristal: 8, centraleSolaire: 12 });
  recalculer(m, p);
  assert.equal(decouragement(m, b), 0);
  const parJour = (p.prodParSec.metal + p.prodParSec.cristal * 1.5) * JOUR;
  noterPertes(b.bot!, m.t, parJour); // une journée de production sur deux : moitié du maximum
  assert.ok(Math.abs(decouragement(m, b) - 0.5) < 0.01);
  avancerJusqua(m, m.t + 3 * JOUR);
  mettreAJour(p, m.t);
  assert.ok(Math.abs(decouragement(m, b) - 0.25) < 0.02, 'moitié moins au bout de 3 jours');
  noterPertes(b.bot!, m.t, 10 * parJour);
  assert.equal(decouragement(m, b), 1, 'plafonné à 1');
  noterPertes(b.bot!, m.t, -20 * parJour);
  assert.equal(decouragement(m, b), 0, 'un gros butin efface les pertes : le bilan net compte');
});

test('un bot qui abandonne est remplacé ; signalé inactif au bout de 7 jours, retiré au bout de 30', () => {
  const m = univers(6);
  const humain = m.joueurs[0];
  const parti = bots(m)[0];
  const ids = [...parti.planetes];
  const coord = m.planetes[ids[0]].coord;
  // Le joueur a un rapport sur sa planète et un réseau qui y détourne de la production.
  humain.rapports.set(ids[0], { t: m.t, planete: ids[0], proprietaire: parti.id, detail: 1, ressources: res() });
  humain.recherches.espionnage = 4;
  const pj = m.planetes[humain.planetes[0]];
  pj.agents.espion = 30;
  pj.stock.credits = 1e7; // la solde des espions, pendant 30 jours
  parti.pointsInvestis = 10_000;
  const reseau = corrompre(m, humain.id, pj.id, coord, 30);
  assert.ok(reseau.ok);

  const avant = m.joueurs.length;
  abandonner(m, parti);
  assert.equal(m.joueurs.length, avant + 1, 'un nouveau venu est créé aussitôt');
  avancerJusqua(m, m.t + JOUR);
  assert.equal(enJeu(m), 6, 'toujours six bots en jeu');
  assert.ok(m.joueurs[avant].planetes.length === 1, 'le remplaçant est arrivé');

  avancerJusqua(m, parti.bot!.abandon! + REGLES.delaiInactifVisible);
  assert.ok(inactifVisible(m, parti));
  assert.ok(m.planetes[ids[0]].infiltres.length === 1, 'le réseau du joueur y est installé');

  avancerJusqua(m, parti.bot!.abandon! + REGLES.delaiSuppressionInactif);
  assert.equal(parti.supprime, true);
  assert.deepEqual(parti.planetes, []);
  assert.ok(ids.every((id) => m.planetes[id].detruite));
  assert.equal(m.occupation.has(cleCoord(coord)), false, 'la position est libre');
  assert.ok(!classement(m).some((l) => l.joueur === parti), 'hors du classement');
  assert.equal(humain.rapports.has(ids[0]), false, 'le rapport sur la planète disparue est oublié');
  const r = [...m.reseaux.values()][0];
  assert.ok(r && r.retour !== null, 'le réseau rentre');
  avancerJusqua(m, r.retour!);
  mettreAJour(pj, m.t);
  assert.equal(pj.agents.espion, 30, 'les espions sont revenus');
});

test('les flottes du joueur retiré disparaissent ; celles qui le visaient trouvent une position vide', () => {
  const m = univers(4);
  const humain = m.joueurs[0];
  const [parti] = bots(m);
  const pp = m.planetes[parti.planetes[0]];
  const pj = m.planetes[humain.planetes[0]];
  parti.pointsInvestis = 10_000;
  pp.vaisseaux.chasseur = 5;
  pj.vaisseaux.chasseur = 5;
  pj.stock.hydrogene = 1e6;
  pp.stock.hydrogene = 1e6;
  abandonner(m, parti);
  const fBot = envoyerFlotte(m, parti.id, pp.id, pj.coord, 'transport', { chasseur: 5 });
  assert.ok(fBot.ok);
  avancerJusqua(m, parti.bot!.abandon! + REGLES.delaiSuppressionInactif - 60);
  const fJoueur = envoyerFlotte(m, humain.id, pj.id, pp.coord, 'attaque', { chasseur: 5 });
  assert.ok(fJoueur.ok);
  avancerJusqua(m, parti.bot!.abandon! + REGLES.delaiSuppressionInactif);
  assert.ok(![...m.flottes.values()].some((f) => f.proprietaire === parti.id), 'ses flottes ont disparu');
  avancerJusqua(m, m.t + 2 * JOUR);
  mettreAJour(pj, m.t);
  assert.equal(pj.vaisseaux.chasseur, 5, 'la flotte du joueur est revenue sans combattre');
  // (Les autres bots, eux, continuent de lancer leurs flottes.)
  assert.ok(![...m.flottes.values()].some((f) => f.proprietaire === humain.id || f.proprietaire === parti.id));
});

test('les emplacements des planètes disparues sont réutilisés, et la sauvegarde les conserve', () => {
  const m = univers(3);
  const [parti] = bots(m);
  const id = parti.planetes[0];
  abandonner(m, parti);
  avancerJusqua(m, parti.bot!.abandon! + REGLES.delaiSuppressionInactif);
  assert.ok(m.planetesLibres.includes(id));

  const copie = deserialiser(serialiser(m, 0)).monde;
  assert.deepEqual(copie.planetesLibres, m.planetesLibres);
  assert.ok(![...copie.occupation.values()].includes(id), 'une planète disparue ne revient pas au chargement');

  const nouvelle = creerPlanete(m, m.joueurs[0], { g: 1, s: 20, p: 15 }, 'Colonie');
  assert.equal(nouvelle.id, id, "l'emplacement libre est réutilisé");
  assert.equal(m.planetes[id], nouvelle);
  assert.ok(!nouvelle.detruite);
});

test('une partie avec des retraits et des remplaçants reprend à l’identique après sauvegarde', () => {
  const m = creerUnivers({ nbBots: 60, graine: 8, avecJoueur: true, galaxies: 1, systemes: 60, vitesseEco: 1, vitesseFlotte: 2 });
  avancerJusqua(m, 2 * JOUR);
  for (const j of bots(m).slice(0, 10)) abandonner(m, j as Joueur);
  avancerJusqua(m, 20 * JOUR);
  const copie = deserialiser(serialiser(m, 0)).monde;
  avancerJusqua(m, 40 * JOUR);
  avancerJusqua(copie, 40 * JOUR);
  assert.ok(m.stats.suppressions >= 10);
  assert.equal(serialiser(copie, 0, 0), serialiser(m, 0, 0));
});

test('les bots dorment la nuit de l’heure réelle, mais pas pendant les premières heures de l’univers', async () => {
  const { dort, EVEIL_DEPART } = await import('../src/bots/emploiDuTemps.ts');
  const bot = { ...bots(univers(1))[0].bot!, decalage: 0, coucher: 23, dureeSommeil: 8 };
  const h = (x: number) => x * 3600;
  // Univers créé à 17 h : 4 h du matin arrive 11 h plus tard.
  assert.ok(dort(bot, h(11), 17));
  assert.ok(!dort(bot, h(11), 0), 'avec l’ancienne horloge (minuit au départ), il serait 11 h');
  assert.ok(dort(bot, h(28), 0));
  // Créé à 2 h du matin : pas de sommeil avant EVEIL_DEPART.
  assert.ok(!dort(bot, h(1), 2));
  assert.ok(!dort(bot, EVEIL_DEPART - 1, 2));
  assert.ok(dort(bot, h(25), 2), "3 h du matin le lendemain");
});
