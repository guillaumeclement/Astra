import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATIMENTS, PORTAIL, VAISSEAUX, res } from '../src/contenu.ts';
import { attaqueEnApproche, construireBatiment, envoyerFlotte, sauterPortail, type Resultat } from '../src/commandes.ts';
import { capacitePortail, coutSaut, mettreAJour, rechargePortail, tresor, valeur, valeurSaut } from '../src/economie.ts';
import { creerJoueur, creerPlanete, emplacementLibre, installerPlanetePrincipale } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { rythmeFlotte } from '../src/temps.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Planete } from '../src/types.ts';

function raison(r: Resultat): string {
  return r.ok ? '' : r.raison;
}

/** Le joueur, sa planète mère et une colonie, toutes deux avec un portail du niveau donné. */
function deuxPortails(niveauDepart = 1, niveauArrivee = 1): { m: Monde; j: Joueur; p: Planete; q: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const j = m.joueurs[0];
  const p = m.planetes[0];
  const q = creerPlanete(m, j, emplacementLibre(m, m.rng)!, 'Colonie');
  p.batiments.portail = niveauDepart;
  q.batiments.portail = niveauArrivee;
  j.credits = 1e9;
  return { m, j, p, q };
}

/** Un adversaire établi (hors protection des débutants), avec sa planète. */
function adversaire(m: Monde): { b: Joueur; pb: Planete } {
  const b = creerJoueur(m, 'Adversaire', null, 0);
  b.pointsInvestis = 10_000;
  const pb = installerPlanetePrincipale(m, b)!;
  pb.stock.hydrogene = 1e6;
  return { b, pb };
}

test('portail : capacité ×2 par niveau, recharge de 4 h moins 10 min par niveau (2 h au moins), coût de 1,5 % en crédits', () => {
  assert.equal(capacitePortail(0), 0);
  assert.deepEqual([1, 3, 5, 10].map(capacitePortail), [1e6, 4e6, 16e6, 512e6]);
  assert.deepEqual(
    [1, 3, 10, 13, 20].map((n) => rechargePortail(n, 1)),
    [4 * 3600, 4 * 3600 - 1200, 2.5 * 3600, 2 * 3600, 2 * 3600],
  );
  assert.equal(rechargePortail(1, 8), 1800, 'divisée par la vitesse des flottes');
  assert.equal(coutSaut(1e6), 15_000);
  // Un cuirassé vaut son coût pondéré : 42 000 + 12 500 × 1,5 + 8 000 crédits.
  assert.equal(valeurSaut({ cuirasse: 1 }, res()), 68_750);
  assert.equal(valeurSaut({}, res(1000, 1000, 1000)), 1000 + 1500 + 3000);
});

test('portail : le bâtiment demande Chantier spatial 6, Propulsion 7 et Énergie 6', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const j = m.joueurs[0];
  const p = m.planetes[0];
  p.stock = res(1e7, 1e7, 1e7);
  j.credits = 1e7;
  assert.match(raison(construireBatiment(m, 0, p.id, 'portail')), /prérequis/);
  p.batiments.chantierSpatial = 6;
  j.recherches.propulsion = 7;
  j.recherches.energie = 5;
  assert.match(raison(construireBatiment(m, 0, p.id, 'portail')), /prérequis/);
  j.recherches.energie = 6;
  assert.ok(construireBatiment(m, 0, p.id, 'portail').ok);
  avancerJusqua(m, p.construction!.fin);
  assert.equal(p.batiments.portail, 1);
  assert.deepEqual(BATIMENTS.portail.coutBase, res(60_000, 90_000, 30_000, { credits: 40_000 }));
});

test('portail : unités et ressources passent à l’instant, sans soute ; le saut coûte des crédits et recharge les deux portails', () => {
  const { m, j, p, q } = deuxPortails(1, 3);
  p.vaisseaux = { cuirasse: 4, infanterie: 100 };
  p.abri = { cuirasse: 2 };
  p.stock = res(50_000, 20_000, 5000, { mana: 300 });
  q.stock = res(10, 0, 0);
  const tresorAvant = tresor(m, j);
  const unites = { cuirasse: 3, infanterie: 100 };
  const ressources = res(40_000, 20_000, 0, { mana: 300 });
  const deplace = valeurSaut(unites, ressources);
  assert.equal(deplace, 3 * 68_750 + 100 * valeur(VAISSEAUX.infanterie.cout) + 40_000 + 30_000 + 2400);

  const r = sauterPortail(m, 0, p.id, q.id, unites, ressources);
  assert.ok(r.ok, raison(r));
  // Les unités partent de l'abri d'abord, et arrivent en position (réglage de la destination).
  assert.deepEqual([p.abri, p.vaisseaux], [{}, { cuirasse: 3 }]);
  assert.deepEqual([q.vaisseaux, q.abri], [{ cuirasse: 3, infanterie: 100 }, {}]);
  mettreAJour(p, m.t);
  mettreAJour(q, m.t);
  assert.deepEqual([p.stock.metal, p.stock.cristal, p.stock.mana], [10_000, 0, 0]);
  assert.deepEqual([q.stock.metal, q.stock.cristal, q.stock.mana], [40_010, 20_000, 300]);
  assert.ok(Math.abs(tresor(m, j) - (tresorAvant - Math.ceil(deplace * PORTAIL.tauxCredits))) < 1e-6);
  // Chaque portail se recharge selon son niveau.
  assert.equal(p.portailPret, m.t + rechargePortail(1, rythmeFlotte(m.config)));
  assert.equal(q.portailPret, m.t + rechargePortail(3, rythmeFlotte(m.config)));
  assert.deepEqual([m.stats.sautsPortail, m.stats.valeurPortail], [1, deplace]);

  // Pendant la recharge : ni départ ni arrivée, dans un sens comme dans l'autre.
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, { cuirasse: 1 })), /recharge/);
  assert.match(raison(sauterPortail(m, 0, q.id, p.id, { cuirasse: 1 })), /recharge/);
  avancerJusqua(m, q.portailPret);
  assert.match(raison(sauterPortail(m, 0, q.id, p.id, { cuirasse: 1 })), /recharge/, 'le portail de niveau 1 se recharge encore');
  avancerJusqua(m, p.portailPret);
  assert.ok(sauterPortail(m, 0, q.id, p.id, { cuirasse: 1 }).ok);
});

test('portail : à l’arrivée, les unités vont à l’abri si la destination le demande', () => {
  const { m, p, q } = deuxPortails();
  p.vaisseaux = { chasseur: 5 };
  q.abriParDefaut = true;
  assert.ok(sauterPortail(m, 0, p.id, q.id, { chasseur: 5 }).ok);
  assert.deepEqual([q.abri, q.vaisseaux], [{ chasseur: 5 }, {}]);
});

test('portail : refus sans portail, au-delà de la capacité du plus petit des deux, sans crédits, ou avec des crédits en cargaison', () => {
  const { m, j, p, q } = deuxPortails(5, 1);
  const b = adversaire(m);
  p.vaisseaux = { cuirasse: 100 };
  p.stock = res(5e6, 0, 0);
  assert.match(raison(sauterPortail(m, 0, p.id, p.id, { cuirasse: 1 })), /départ/);
  assert.match(raison(sauterPortail(m, 0, p.id, b.pb.id, { cuirasse: 1 })), /invalide/);
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, {})), /rien/);
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, { cuirasse: 101 })), /indisponibles/);
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, {}, { credits: 100 })), /crédits/);
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, {}, { metal: 6e6 })), /capacité|insuffisantes/);
  // Capacité : celle du portail d'arrivée, de niveau 1 (1 M) ; 15 cuirassés valent 1,03 M.
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, { cuirasse: 15 })), /capacité/);
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, {}, { metal: 1_000_001 })), /capacité/);
  j.credits = 14_999;
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, {}, { metal: 1_000_000 })), /insuffisantes/);
  j.credits = 15_000;
  assert.ok(sauterPortail(m, 0, p.id, q.id, {}, { metal: 1_000_000 }).ok);
  assert.equal(tresor(m, j) < 1, true);

  q.batiments.portail = 0;
  q.portailPret = 0;
  p.portailPret = 0;
  assert.match(raison(sauterPortail(m, 0, p.id, q.id, { cuirasse: 1 })), /destination/);
  assert.match(raison(sauterPortail(m, 0, q.id, p.id, { cuirasse: 1 })), /pas de portail/);
});

test('portail : une attaque en approche interdit le départ, pas l’arrivée ; une sonde n’interdit rien', () => {
  const { m, j, p, q } = deuxPortails();
  const { b, pb } = adversaire(m);
  j.pointsInvestis = 10_000; // hors protection des débutants
  b.recherches.informatique = 3; // deux flottes à la fois
  p.vaisseaux = { cuirasse: 2 };
  q.vaisseaux = { cuirasse: 2 };
  pb.vaisseaux = { chasseur: 1, sonde: 1 };

  const sonde = envoyerFlotte(m, b.id, pb.id, p.coord, 'espionnage', { sonde: 1 });
  assert.ok(sonde.ok, raison(sonde));
  assert.equal(attaqueEnApproche(m, p), false);
  const attaque = envoyerFlotte(m, b.id, pb.id, p.coord, 'attaque', { chasseur: 1 });
  assert.ok(attaque.ok, raison(attaque));
  assert.equal(attaqueEnApproche(m, p), true);
  assert.equal(attaqueEnApproche(m, q), false);

  assert.match(raison(sauterPortail(m, 0, p.id, q.id, { cuirasse: 1 })), /attaque/);
  // Le renfort arrive quand même.
  assert.ok(sauterPortail(m, 0, q.id, p.id, { cuirasse: 2 }).ok);
  assert.deepEqual(p.vaisseaux, { cuirasse: 4 });
});
