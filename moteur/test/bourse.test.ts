import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annulerOrdre, carnet, meilleurPrix, offreDesAutres, ordresDe, placerOrdre, purgerBourse } from '../src/bourse.ts';
import { BOURSE, ECHANGEABLES, res } from '../src/contenu.ts';
import { tresor } from '../src/economie.ts';
import { creerJoueur, installerPlanetePrincipale } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerUnivers } from '../src/univers.ts';
import { HEURE } from '../src/temps.ts';
import type { Monde, Ordre } from '../src/types.ts';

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
  // Le vendeur est prévenu ; l'acheteur, dont la marchandise est déjà sur la planète, ne reçoit pas de message.
  assert.equal(a.messages.length, 0);
  assert.ok(b.messages.some((x) => x.type === 'info' && x.titre === 'Vente exécutée'));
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

/** L'index du carnet (par joueur, par côté) dit la même chose qu'une relecture de tout le carnet. */
function verifierIndex(m: Monde): void {
  const ordres = m.bourse.ordres;
  for (let i = 1; i < ordres.length; i++) assert.ok(ordres[i - 1].id < ordres[i].id, 'le carnet reste rangé par ancienneté');
  assert.ok(ordres.every((o) => o.quantite > 0));
  for (const j of m.joueurs) assert.deepEqual(ordresDe(m, j.id), ordres.filter((o) => o.joueur === j.id));
  for (const r of ECHANGEABLES) {
    for (const sens of ['vente', 'achat'] as const) {
      const cote = ordres.filter((o) => o.ressource === r && o.sens === sens);
      const prix = cote.map((o) => o.prix);
      assert.equal(meilleurPrix(m, r, sens), prix.length === 0 ? null : sens === 'vente' ? Math.min(...prix) : Math.max(...prix));
      for (const j of m.joueurs) assert.equal(offreDesAutres(m, r, sens, j.id), cote.some((o) => o.joueur !== j.id));
      const parPrix = new Map<number, number>();
      for (const o of cote) parPrix.set(o.prix, (parPrix.get(o.prix) ?? 0) + o.quantite);
      const niveaux = [...parPrix].map(([p, quantite]) => ({ prix: p, quantite })).sort((a, b) => (sens === 'vente' ? a.prix - b.prix : b.prix - a.prix));
      assert.deepEqual(carnet(m, r, 3)[sens === 'vente' ? 'ventes' : 'achats'], niveaux.slice(0, 3));
    }
  }
}

test('l’index du carnet suit les ordres passés, exécutés, annulés, expirés ou retirés d’ailleurs', () => {
  const { m, a, pa, b, pb } = marche();
  const c = creerJoueur(m, 'Troisième', null, 0);
  const pc = installerPlanetePrincipale(m, c)!;
  pc.batiments.comptoir = 1;
  for (const [j, p] of [[a, pa], [b, pb], [c, pc]] as const) {
    j.credits = 1e9;
    p.stock = res(1e7, 1e7, 1e7, { nourriture: 1e7, mana: 1e7, uranium: 1e7 });
  }
  const joueurs = [[a, pa], [b, pb], [c, pc]] as const;
  // Tirage reproductible, sans toucher à celui de l'univers.
  let graine = 12345;
  const hasard = (n: number): number => {
    graine = (Math.imul(graine, 1664525) + 1013904223) >>> 0;
    return Math.floor((graine / 4294967296) * n);
  };
  let executes = 0;
  for (let tour = 0; tour < 1500; tour++) {
    const [j, p] = joueurs[hasard(3)];
    const coup = hasard(10);
    if (coup < 7) {
      const avant = m.stats.transactions;
      placerOrdre(m, j.id, p.id, hasard(2) ? 'vente' : 'achat', ECHANGEABLES[hasard(3)], 1 + hasard(400), (80 + hasard(40)) / 10);
      executes += m.stats.transactions - avant;
    } else if (coup < 8) {
      const siens: readonly Ordre[] = ordresDe(m, j.id);
      if (siens.length > 0) assert.ok(annulerOrdre(m, j.id, siens[hasard(siens.length)].id).ok);
    } else if (coup < 9) {
      // Le temps passe : les plus anciens expirent.
      avancerJusqua(m, m.t + BOURSE.dureeOrdre / 40);
      purgerBourse(m);
    } else if (hasard(4) === 0) {
      // Le carnet remplacé ailleurs (joueur supprimé, planète prise) : l'index se refait.
      m.bourse.ordres = m.bourse.ordres.filter((o) => o.joueur !== j.id || o.id % 2 === 0);
    }
    verifierIndex(m);
  }
  assert.ok(executes > 100, `des ordres se sont croisés (${executes})`);
  assert.ok(m.bourse.ordres.length > 10, 'd’autres attendent au carnet');
  assert.ok(annulerOrdre(m, a.id, ordresDe(m, b.id)[0].id).ok === false, 'on n’annule pas l’ordre d’un autre');
});
