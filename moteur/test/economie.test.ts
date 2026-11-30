import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECHERCHES, REGLES } from '../src/contenu.ts';
import {
  consoFission,
  coutNiveau,
  debitActuel,
  facteurEmplacement,
  mettreAJour,
  prodProducteur,
  productionHoraire,
  recalculer,
  uraniumMunitions,
  zeroBatiments,
} from '../src/economie.ts';
import { creerPlanete, emplacementLibre, temperatureEn } from '../src/monde.ts';
import { creerUnivers } from '../src/univers.ts';
import { HEURE, rythmeEco } from '../src/temps.ts';

function planeteDeTest() {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 5 });
  return { m, p: m.planetes[0] };
}

test('la production est calculée à la demande, au débit des mines', () => {
  const { m, p } = planeteDeTest();
  p.batiments.mineMetal = 10;
  p.batiments.centraleSolaire = 20; // énergie largement suffisante
  recalculer(m, p);
  const avant = p.stock.metal;
  mettreAJour(p, HEURE);
  const attendu = REGLES.productionBase.metal + prodProducteur('mineMetal', 10, p);
  assert.ok(Math.abs(p.stock.metal - avant - attendu) < 1e-6);
});

test("un manque d'énergie réduit la production des mines", () => {
  const { m, p } = planeteDeTest();
  p.batiments.mineMetal = 10;
  recalculer(m, p); // aucune centrale : les mines sont à l'arrêt
  const avant = p.stock.metal;
  mettreAJour(p, HEURE);
  assert.ok(Math.abs(p.stock.metal - avant - REGLES.productionBase.metal) < 1e-6);
});

test('le stockage n’est pas plafonné : la production continue indéfiniment', () => {
  const { m, p } = planeteDeTest();
  p.batiments.mineMetal = 10;
  p.batiments.centraleSolaire = 20;
  recalculer(m, p);
  p.stock.metal = 5e6;
  mettreAJour(p, 1000 * HEURE);
  assert.ok(Math.abs(p.stock.metal - 5e6 - 1000 * (REGLES.productionBase.metal + prodProducteur('mineMetal', 10, p))) < 1e-3);
});

test("la centrale à fusion produit de l'énergie et brûle de l'hydrogène, sans descendre sous zéro", () => {
  const { m, p } = planeteDeTest();
  p.batiments.centraleFusion = 5;
  recalculer(m, p);
  assert.ok(p.energie.production > 0);
  assert.ok(p.prodParSec.hydrogene < 0, 'sans extracteur, le débit net est négatif');
  p.stock.hydrogene = 100;
  mettreAJour(p, 1000 * HEURE);
  assert.equal(p.stock.hydrogene, 0);
});

test("la recherche Énergie améliore la fusion", () => {
  const planete = { batiments: { ...zeroBatiments(), centraleFusion: 8 }, temperature: 0, gisements: { mana: 0, uranium: 0 } };
  const sans = productionHoraire(planete, { energie: 0 });
  const avec = productionHoraire(planete, { energie: 10 });
  assert.ok(avec.energieProduite > sans.energieProduite * 1.15);
});

test('le puits de mana produit selon la richesse du gisement, et rien sans gisement', () => {
  const batiments = { ...zeroBatiments(), puitsMana: 5, centraleSolaire: 20 };
  const sans = productionHoraire({ batiments, temperature: 0, gisements: { mana: 0, uranium: 0 } });
  const riche = productionHoraire({ batiments, temperature: 0, gisements: { mana: 2, uranium: 0 } });
  const pauvre = productionHoraire({ batiments, temperature: 0, gisements: { mana: 1, uranium: 0 } });
  assert.equal(sans.horaire.mana, REGLES.productionBase.mana);
  assert.ok(Math.abs(riche.horaire.mana - 2 * pauvre.horaire.mana) < 1e-9);
});

// ── Uranium ──

test('le réacteur à fission brûle de l’uranium, puis tourne au ralenti quand le stock est vide', () => {
  const { m, p } = planeteDeTest();
  p.batiments.mineMetal = 10;
  p.batiments.reacteurFission = 8;
  recalculer(m, p);
  const consoParSec = consoFission(8) * rythmeEco(m.config) / 3600;
  assert.ok(p.prodParSec.uranium < 0, 'sans mine d’uranium, le débit net est négatif');
  assert.ok(p.prodSansUranium, 'régime de secours calculé');
  assert.equal(p.prodSansUranium!.uranium, 0);
  assert.ok(p.prodSansUranium!.metal < p.prodParSec.metal, 'sans uranium, moins d’énergie, donc moins de métal');

  p.stock.uranium = consoParSec * 3600; // une heure de combustible
  const metal0 = p.stock.metal;
  mettreAJour(p, 3 * HEURE);
  assert.equal(p.stock.uranium, 0);
  const attendu = metal0 + p.prodParSec.metal * HEURE + p.prodSansUranium!.metal * 2 * HEURE;
  assert.ok(Math.abs(p.stock.metal - attendu) < 1e-6, 'bascule exactement quand l’uranium est épuisé');
  assert.equal(debitActuel(p), p.prodSansUranium);

  p.stock.uranium = 1000; // un transport arrive : le réacteur repart
  assert.equal(debitActuel(p), p.prodParSec);
});

test('la Fission contrôlée augmente la production des mines de 3 % par niveau', () => {
  const planete = { batiments: { ...zeroBatiments(), mineMetal: 10, centraleSolaire: 20 }, temperature: 0, gisements: { mana: 0, uranium: 0 } };
  const sans = productionHoraire(planete).horaire.metal - REGLES.productionBase.metal;
  const avec = productionHoraire(planete, { fissionControlee: 5 }).horaire.metal - REGLES.productionBase.metal;
  assert.ok(Math.abs(avec / sans - 1.15) < 1e-9);
});

test('les recherches militaires coûtent de l’uranium à partir du niveau 6', () => {
  assert.equal(coutNiveau(RECHERCHES.armement, 5).uranium, 0);
  assert.equal(coutNiveau(RECHERCHES.armement, 6).uranium, 600);
  assert.equal(coutNiveau(RECHERCHES.armement, 8).uranium, 2400);
});

test('les munitions coûtent 1 uranium par tranche de 100 points d’attaque', () => {
  assert.equal(uraniumMunitions({ croiseur: 100 }), 380);
  assert.equal(uraniumMunitions({}, { tourelle: 4 }), 3);
});

test('la température d’un emplacement est fixée par la graine : connue avant de coloniser, reprise par la colonie', () => {
  const { m } = planeteDeTest();
  for (let p = 1; p <= 15; p++) {
    const c = { g: 1, s: 7, p };
    const t = temperatureEn(m.config.graine, c);
    assert.equal(t, temperatureEn(m.config.graine, c));
    assert.ok(Math.abs(t - (230 - 24 * p)) <= 25);
  }
  const c = emplacementLibre(m, m.rng)!;
  const colonie = creerPlanete(m, m.joueurs[0], c, 'Colonie');
  assert.equal(colonie.temperature, temperatureEn(m.config.graine, c));
});

test('le rendement d’un emplacement : température pour l’hydrogène et la nourriture, gisements pour le mana et l’uranium', () => {
  const chaud = { temperature: 200, gisements: { mana: 0, uranium: 1.5 } };
  const froid = { temperature: -120, gisements: { mana: 2, uranium: 0 } };
  assert.ok(facteurEmplacement('hydrogene', froid) > 1 && facteurEmplacement('hydrogene', chaud) < 1);
  assert.equal(facteurEmplacement('uranium', chaud), 1.5);
  assert.equal(facteurEmplacement('mana', chaud), 0);
  for (const r of ['metal', 'cristal', 'credits'] as const) assert.equal(facteurEmplacement(r, chaud), 1);
  assert.ok(prodProducteur('extracteurH', 10, froid) > prodProducteur('extracteurH', 10, chaud));
});
