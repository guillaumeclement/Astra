import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annulerOrdre, carnet, placerOrdre, purgerBourse } from '../src/bourse.ts';
import { BOURSE, res } from '../src/contenu.ts';
import { tresor } from '../src/economie.ts';
import { creerJoueur, installerPlanetePrincipale } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerUnivers } from '../src/univers.ts';
import { HEURE } from '../src/temps.ts';

function marche() {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 4 });
  const a = m.joueurs[0];
  const pa = m.planetes[0];
  const b = creerJoueur(m, 'Marchand', null, 0);
  const pb = installerPlanetePrincipale(m, b)!;
  for (const p of [pa, pb]) {
    p.batiments.comptoir = 1;
    p.stock = res(10000, 10000, 10000, { nourriture: 5000, mana: 2000, uranium: 1000 });
  }
  a.credits = 100000;
  b.credits = 100000;
  return { m, a, pa, b, pb };
}

test('une vente met la marchandise sous séquestre ; un achat compatible s’exécute au prix du carnet', () => {
  const { m, a, pa, b, pb } = marche();
  assert.ok(placerOrdre(m, b.id, pb.id, 'vente', 'mana', 500, 10).ok);
  assert.equal(pb.stock.mana, 1500);
  // L'acheteur propose 12 : il paie le prix affiché (10) et récupère la différence.
  assert.ok(placerOrdre(m, a.id, pa.id, 'achat', 'mana', 200, 12).ok);
  assert.equal(pa.stock.mana, 2200);
  assert.equal(tresor(m, a), 100000 - 200 * 10);
  assert.equal(tresor(m, b), 100000 + 200 * 10 * (1 - BOURSE.commission), 'au trésor du vendeur');
  assert.deepEqual(carnet(m, 'mana').ventes, [{ prix: 10, quantite: 300 }]);
  assert.equal(m.bourse.historique.mana[0].prix, 10);
  assert.ok(m.bourse.reference.mana > 8, 'le prix de référence suit les transactions');
  assert.deepEqual(m.stats.echanges.mana, { quantite: 200, credits: 2000 });
  assert.equal(m.stats.commissions, 2000 * BOURSE.commission);
});

test('un achat trop bas attend au carnet ; l’annuler rend les crédits', () => {
  const { m, a, pa, b, pb } = marche();
  placerOrdre(m, b.id, pb.id, 'vente', 'uranium', 100, 9);
  const r = placerOrdre(m, a.id, pa.id, 'achat', 'uranium', 100, 5);
  assert.ok(r.ok && r.id !== undefined);
  assert.equal(tresor(m, a), 100000 - 500);
  assert.equal(pa.stock.uranium, 1000, 'rien d’exécuté : 5 < 9');
  assert.ok(annulerOrdre(m, a.id, r.id!).ok);
  assert.equal(tresor(m, a), 100000);
  assert.equal(annulerOrdre(m, b.id, r.id!).ok, false, 'on n’annule pas l’ordre d’un autre');
});

test('on ne commerce pas avec soi-même, et il faut un comptoir', () => {
  const { m, a, pa } = marche();
  placerOrdre(m, a.id, pa.id, 'vente', 'metal', 1000, 1);
  placerOrdre(m, a.id, pa.id, 'achat', 'metal', 1000, 2);
  assert.equal(m.bourse.ordres.length, 2, 'les deux ordres restent ouverts');
  pa.batiments.comptoir = 0;
  const r = placerOrdre(m, a.id, pa.id, 'vente', 'metal', 10, 1);
  assert.ok(!r.ok && /comptoir/.test(r.raison));
});

test('un ordre expiré rend son séquestre', () => {
  const { m, b, pb } = marche();
  placerOrdre(m, b.id, pb.id, 'vente', 'mana', 800, 50);
  assert.equal(pb.stock.mana, 1200);
  avancerJusqua(m, 49 * HEURE);
  purgerBourse(m);
  assert.equal(m.bourse.ordres.length, 0);
  assert.equal(pb.stock.mana, 2000);
});
