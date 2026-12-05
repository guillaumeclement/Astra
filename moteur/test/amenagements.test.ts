/**
 * Aménagements du 3 décembre 2026 : terraformeur (rendements de la planète), forage profond (gisements de mana
 * et d'uranium) et enrichissement (richesse de chaque ressource).
 */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATIMENTS, ENRICHISSEMENT, FORAGES, GISEMENTS, IDS_PRODUCTEURS, IDS_RECHERCHES, PRODUCTEURS, PRODUCTION, REGLES, TERRAFORMATION, res, type IdBatiment } from '../src/contenu.ts';
import { annulerBatiment, construireBatiment } from '../src/commandes.ts';
import { facteurEmplacement, gisementRequis, niveauMaxBatiment, prodProducteur, productionHoraire, recalculer, richesse } from '../src/economie.ts';
import { creerPlanete, emplacementLibre } from '../src/monde.ts';
import { deserialiser, serialiser } from '../src/sauvegarde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { IA, type Comportement } from '../src/bots/reglages.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Planete } from '../src/types.ts';

const NOUVEAUX: IdBatiment[] = ['terraformeur', 'forageMana', 'forageUranium', 'enrichissement'];

/** Un joueur riche sur sa planète mère (sans gisement), usines hautes pour des chantiers courts. */
function mondeRiche(): { m: Monde; j: Joueur; p: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const j = m.joueurs[0];
  const p = m.planetes[0];
  Object.assign(p.batiments, { usineRobotique: 10, fabriqueMoleculaire: 8, centraleSolaire: 40 });
  recalculer(m, p);
  p.stock = res(1e13, 1e13, 1e13, { nourriture: 1e13, mana: 1e13, uranium: 1e13 });
  j.credits = 1e13;
  j.recherches.energie = 10;
  return { m, j, p };
}

/** Laisse finir la construction en cours et celles qui la suivent dans la file. */
function finirFile(m: Monde, p: Planete): void {
  for (let i = 0; i < 20 && p.construction; i++) avancerJusqua(m, p.construction.fin);
}

// ── Terraformeur ─────────────────────────────────────────────────────────────

test('terraformeur : chaque niveau relève de 5 % tous les rendements de la planète', () => {
  const { m, p } = mondeRiche();
  Object.assign(p.batiments, { mineMetal: 20, mineCristal: 18, extracteurH: 15, fermeHydroponique: 10, comptoir: 12 });
  const avant = productionHoraire(p).horaire;
  p.batiments.terraformeur = 2;
  const apres = productionHoraire(p).horaire;
  const k = 1 + 2 * TERRAFORMATION.bonusParNiveau;
  for (const id of IDS_PRODUCTEURS) {
    const r = PRODUCTEURS[id].ressource;
    if (p.batiments[id] === 0) continue;
    // La production de base de la planète ne vient pas d'un bâtiment : elle ne change pas.
    const base = REGLES.productionBase[r];
    assert.ok(Math.abs((apres[r] - base) / (avant[r] - base) - k) < 1e-9, `${r} : ×${(apres[r] - base) / (avant[r] - base)}`);
  }
  assert.equal(facteurEmplacement('metal', p), k);
  // Un emplacement nu (galaxie, colonie envisagée) garde son rendement naturel.
  assert.equal(facteurEmplacement('metal', { temperature: p.temperature, gisements: p.gisements }), 1);
  recalculer(m, p);
  assert.ok(p.prodParSec.metal > 0);
});

test('terraformeur : il demande la fabrique moléculaire 2 et se paie le double à chaque niveau', () => {
  const { m, p } = mondeRiche();
  p.batiments.fabriqueMoleculaire = 1;
  const refus = construireBatiment(m, 0, p.id, 'terraformeur');
  assert.ok(!refus.ok && refus.raison === 'prérequis manquants');
  p.batiments.fabriqueMoleculaire = 2;
  const [metal, credits] = [p.stock.metal, m.joueurs[0].credits];
  assert.ok(construireBatiment(m, 0, p.id, 'terraformeur').ok);
  // (La planète produit entre-temps : à 1 % près.)
  const cout = BATIMENTS.terraformeur.coutBase.metal;
  const paye = (): number => metal - p.stock.metal;
  assert.ok(Math.abs(paye() - cout) < cout / 100, `payé : ${paye()}`);
  finirFile(m, p);
  assert.equal(p.batiments.terraformeur, 1);
  assert.ok(construireBatiment(m, 0, p.id, 'terraformeur').ok);
  assert.ok(Math.abs(paye() - 3 * cout) < cout / 100, `payé : ${paye()}`);
  // Ni lui ni les forages ne coûtent de crédits (choix du joueur, 4 décembre 2026).
  assert.ok(m.joueurs[0].credits >= credits);
  for (const id of ['terraformeur', 'forageMana', 'forageUranium'] as const) assert.equal(BATIMENTS[id].coutBase.credits, 0, id);
});

// ── Forage profond ───────────────────────────────────────────────────────────

test('forage : il attend l’Énergie 8, n’a qu’un niveau, et le puits peut le suivre dans la file', () => {
  const { m, j, p } = mondeRiche();
  assert.equal(p.gisements.mana, 0);
  const sansGisement = construireBatiment(m, 0, p.id, 'puitsMana');
  assert.ok(!sansGisement.ok && sansGisement.raison.includes('gisement'));
  j.recherches.energie = 7;
  const sansRecherche = construireBatiment(m, 0, p.id, 'forageMana');
  assert.ok(!sansRecherche.ok && sansRecherche.raison === 'prérequis manquants');
  j.recherches.energie = 8;
  assert.ok(construireBatiment(m, 0, p.id, 'forageMana').ok);
  const plafond = construireBatiment(m, 0, p.id, 'forageMana');
  assert.ok(!plafond.ok && plafond.raison === 'niveau maximal atteint');
  assert.ok(construireBatiment(m, 0, p.id, 'puitsMana').ok, 'le puits suit le forage dans la file');
  finirFile(m, p);
  assert.equal(p.batiments.forageMana, 1);
  assert.equal(p.batiments.puitsMana, 1);
  assert.equal(p.gisements.mana, 0, 'la richesse naturelle ne change pas');
  assert.equal(richesse('mana', p), GISEMENTS.richesseForee);
  assert.equal(prodProducteur('puitsMana', 1, p), PRODUCTEURS.puitsMana.base * PRODUCTION.croissance * GISEMENTS.richesseForee);
  assert.ok(p.prodParSec.mana > 0);
  // Pas de deuxième niveau.
  const second = construireBatiment(m, 0, p.id, 'forageMana');
  assert.ok(!second.ok && second.raison === 'niveau maximal atteint');
});

test('forage : un seul niveau, un gisement de 0,25', () => {
  const { p } = mondeRiche();
  assert.equal(niveauMaxBatiment('forageUranium', p), 1);
  p.batiments.forageUranium = 1;
  assert.equal(richesse('uranium', p), GISEMENTS.richesseForee);
  assert.ok(gisementRequis('mineUranium', p));
  // Un niveau en trop (ancienne sauvegarde) ne donne rien de plus.
  p.batiments.forageUranium = 8;
  assert.equal(richesse('uranium', p), GISEMENTS.richesseForee);
});

test('forage : annulé, le puits qui l’attendait quitte la file', () => {
  const { m, p } = mondeRiche();
  assert.ok(construireBatiment(m, 0, p.id, 'forageMana').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'puitsMana').ok);
  assert.ok(annulerBatiment(m, 0, p.id, 'forageMana').ok);
  finirFile(m, p);
  avancerJusqua(m, m.t + 3600);
  assert.equal(p.batiments.forageMana, 0);
  assert.equal(p.batiments.puitsMana, 0);
  assert.equal(p.construction, null);
  assert.deepEqual(p.fileBatiments, []);
});

// ── Enrichissement ───────────────────────────────────────────────────────────

test('enrichissement : chaque niveau ajoute 0,1 à la richesse de chaque ressource, sauf les crédits', () => {
  const { m, p } = mondeRiche();
  p.gisements = { mana: 1.5, uranium: 0 };
  Object.assign(p.batiments, { mineMetal: 20, mineCristal: 18, extracteurH: 15, fermeHydroponique: 10, comptoir: 12, puitsMana: 10 });
  const nu = { temperature: p.temperature, gisements: p.gisements };
  const avant = productionHoraire(p).horaire;
  p.batiments.enrichissement = 3;
  const apres = productionHoraire(p).horaire;
  const plus = 3 * ENRICHISSEMENT.parNiveau;
  for (const r of ['metal', 'cristal', 'hydrogene', 'nourriture', 'mana'] as const) {
    const richesseNue = facteurEmplacement(r, nu);
    assert.ok(Math.abs(facteurEmplacement(r, p) - (richesseNue + plus)) < 1e-9, `${r} : ${facteurEmplacement(r, p)}`);
    // La production des bâtiments suit la richesse ; la production de base de la planète ne change pas.
    const base = REGLES.productionBase[r];
    assert.ok(Math.abs((apres[r] - base) / (avant[r] - base) - (richesseNue + plus) / richesseNue) < 1e-9, `${r} : production`);
  }
  assert.equal(richesse('mana', p), 1.5 + plus);
  assert.equal(facteurEmplacement('credits', p), 1);
  assert.equal(apres.credits, avant.credits);
  // Sans gisement, rien à enrichir.
  assert.equal(richesse('uranium', p), 0);
  assert.ok(!gisementRequis('mineUranium', p));
  // Les deux leviers se multiplient : le terraformeur relève le rendement, crédits compris.
  p.batiments.terraformeur = 2;
  const k = 1 + 2 * TERRAFORMATION.bonusParNiveau;
  assert.ok(Math.abs(facteurEmplacement('metal', p) - (1 + plus) * k) < 1e-9);
  assert.ok(Math.abs(facteurEmplacement('credits', p) - k) < 1e-9);
  recalculer(m, p);
  assert.ok(p.prodParSec.mana > 0);
});

test('enrichissement : il demande le terraformeur 1, se paie en partie en nourriture et double à chaque niveau, sans plafond', () => {
  const { m, p } = mondeRiche();
  const refus = construireBatiment(m, 0, p.id, 'enrichissement');
  assert.ok(!refus.ok && refus.raison === 'prérequis manquants');
  // Il peut suivre le terraformeur dans la file.
  assert.ok(construireBatiment(m, 0, p.id, 'terraformeur').ok);
  const nourriture = p.stock.nourriture;
  const cout = BATIMENTS.enrichissement.coutBase.nourriture;
  // À 1 % près : la planète produit un peu de nourriture pendant le chantier.
  const paye = (n: number): boolean => Math.abs(nourriture - p.stock.nourriture - n * cout) < 0.01 * cout;
  assert.ok(construireBatiment(m, 0, p.id, 'enrichissement').ok);
  finirFile(m, p);
  assert.equal(p.batiments.terraformeur, 1);
  assert.equal(p.batiments.enrichissement, 1);
  assert.ok(paye(1));
  assert.ok(construireBatiment(m, 0, p.id, 'enrichissement').ok);
  assert.ok(paye(3));
  assert.equal(niveauMaxBatiment('enrichissement', p), Infinity);
  // Coût fixé par le joueur (4 décembre 2026) : sans uranium, puis sans crédits.
  assert.deepEqual(BATIMENTS.enrichissement.coutBase, res(17e6, 4e6, 2e6, { nourriture: 10e6, mana: 1e6 }));
});

test('enrichissement : il pousse aussi un gisement foré, et peut suivre le forage dans la file', () => {
  const { m, p } = mondeRiche();
  p.batiments.terraformeur = 1;
  assert.ok(construireBatiment(m, 0, p.id, 'forageMana').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'enrichissement').ok);
  finirFile(m, p);
  assert.equal(p.batiments.forageMana, 1);
  assert.equal(p.batiments.enrichissement, 1);
  assert.ok(Math.abs(richesse('mana', p) - (GISEMENTS.richesseForee + ENRICHISSEMENT.parNiveau)) < 1e-9);
  // Sans le forage, il ne reste rien à enrichir.
  p.batiments.forageMana = 0;
  assert.equal(richesse('mana', p), 0);
});

// ── Sauvegarde ───────────────────────────────────────────────────────────────

test('une sauvegarde de version 37 reçoit les quatre bâtiments à zéro', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 5, graine: 11 });
  const s = JSON.parse(serialiser(m, 0));
  s.version = 37;
  for (const p of s.monde.planetes) if (p?.batiments) for (const id of NOUVEAUX) delete p.batiments[id];
  const migre = deserialiser(JSON.stringify(s)).monde;
  for (const p of migre.planetes) if (!p.detruite) for (const id of NOUVEAUX) assert.equal(p.batiments[id], 0);
});

test('une sauvegarde de version 38 perd la Prospection ; celle qui était en cours est remboursée', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 5, graine: 11 });
  const s = JSON.parse(serialiser(m, 0));
  s.version = 38;
  for (const j of s.monde.joueurs) j.recherches.prospection = 1;
  const j0 = s.monde.joueurs[0];
  const mere = s.monde.planetes[j0.planetes[0]];
  j0.recherche = { id: 'prospection', niveau: 2, fin: s.monde.t + 3600, planete: mere.id };
  j0.fileRecherches = [{ id: 'prospection', planete: mere.id }, { id: 'energie', planete: mere.id }];
  const [cristal, credits] = [mere.stock.cristal, j0.credits];
  const migre = deserialiser(JSON.stringify(s)).monde;
  for (const j of migre.joueurs) assert.ok(!('prospection' in j.recherches));
  assert.equal(migre.joueurs[0].recherche, null);
  assert.deepEqual(migre.joueurs[0].fileRecherches.map((r) => r.id), ['energie']);
  assert.equal(migre.planetes[mere.id].stock.cristal, cristal + 1_200_000);
  assert.equal(migre.joueurs[0].credits, credits + 1_000_000);
});

test('une sauvegarde de version 39 voit ses deux enrichissements fondus en un seul', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 5, graine: 11 });
  const s = JSON.parse(serialiser(m, 0));
  s.version = 39;
  const p0 = s.monde.planetes[0];
  for (const p of s.monde.planetes) {
    if (!p?.batiments) continue;
    delete p.batiments.enrichissement;
    Object.assign(p.batiments, { enrichissementMana: 0, enrichissementUranium: 0 });
  }
  Object.assign(p0.batiments, { enrichissementMana: 2, enrichissementUranium: 3 });
  p0.fileBatiments = ['enrichissementMana', 'mineMetal'];
  const migre = deserialiser(JSON.stringify(s)).monde;
  for (const p of migre.planetes) {
    if (p.detruite) continue;
    assert.ok(!('enrichissementMana' in p.batiments) && !('enrichissementUranium' in p.batiments));
    assert.equal(p.batiments.enrichissement, p.id === 0 ? 3 : 0);
  }
  assert.deepEqual(migre.planetes[0].fileBatiments, ['enrichissement', 'mineMetal']);
});

// ── Bots ─────────────────────────────────────────────────────────────────────

function sans<T>(comportements: readonly Comportement[], f: () => T): T {
  const avant = comportements.map((c) => IA.comportements[c]);
  for (const c of comportements) IA.comportements[c] = false;
  try {
    return f();
  } finally {
    comportements.forEach((c, i) => (IA.comportements[c] = avant[i]));
  }
}

/** Un bot très développé (mines 38) sur une planète sans gisement, ses bâtiments de soutien et ses recherches faits : il ne lui reste que des producteurs à monter. */
function botDeveloppe(): { m: Monde; bot: Joueur; base: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const pa = m.planetes[0];
  const bot = creerBot(m, new Set());
  bot.bot!.profil = 'tortue';
  bot.bot!.competence = 0.9;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const base = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Base');
  base.gisements = { mana: 0, uranium: 0 };
  Object.assign(base.batiments, { mineMetal: 38, mineCristal: 36, extracteurH: 32, fermeHydroponique: 32, comptoir: 34, centraleSolaire: 70 });
  Object.assign(base.batiments, { usineRobotique: 20, fabriqueMoleculaire: 10, chantierSpatial: 40, caserne: 20, tourArcanes: 12, centreEspionnage: 12, siloMissiles: 6, generateurBouclier: 30, domeBouclier: 30, portail: 30, laboratoire: 20 });
  recalculer(m, base);
  base.stock = res(1e11, 1e11, 1e11, { nourriture: 1e11, uranium: 1e11 });
  for (const id of IDS_RECHERCHES) bot.recherches[id] = 30;
  bot.credits = 1e11;
  return { m, bot, base };
}

/** Ce que la planète bâtit ou a mis en file, au fil de quelques réveils du bot. */
function chantiers(m: Monde, bot: Joueur, base: Planete, reveils = 6): Set<IdBatiment> {
  const vus = new Set<IdBatiment>();
  for (let i = 0; i < reveils; i++) {
    penser(m, bot, false);
    if (base.construction) vus.add(base.construction.batiment);
    for (const id of base.fileBatiments) vus.add(id);
    avancerJusqua(m, m.t + 3600);
  }
  return vus;
}

test('bots : une planète développée bâtit son terraformeur, et pas une fois l’interrupteur coupé', () => {
  const { m, bot, base } = botDeveloppe();
  const vus = sans(['forage'], () => chantiers(m, bot, base));
  assert.ok(vus.has('terraformeur'), `chantiers : ${[...vus].join(', ')}`);
  const coupe = sans(['terraformeur', 'forage', 'enrichissement'], () => {
    const s = botDeveloppe();
    return chantiers(s.m, s.bot, s.base);
  });
  assert.ok(!NOUVEAUX.some((id) => coupe.has(id)), `interrupteurs coupés : ${[...coupe].join(', ')}`);
});

test('bots : sans gisement, il fore, et pas une fois l’interrupteur coupé', () => {
  // Le terraformeur coupé, pour ne voir que le forage.
  const fore = botDeveloppe();
  const vus = sans(['terraformeur'], () => chantiers(fore.m, fore.bot, fore.base, 10));
  assert.ok(vus.has(FORAGES.mana) || vus.has(FORAGES.uranium), `chantiers : ${[...vus].join(', ')}`);
  const coupe = sans(['terraformeur', 'forage'], () => {
    const s = botDeveloppe();
    return chantiers(s.m, s.bot, s.base, 10);
  });
  assert.ok(!coupe.has(FORAGES.mana) && !coupe.has(FORAGES.uranium), `interrupteur coupé : ${[...coupe].join(', ')}`);
});

test('bots : il enrichit sa planète, et pas une fois l’interrupteur coupé', () => {
  // Un terraformeur déjà bâti (l'enrichissement le demande), son interrupteur coupé pour ne voir que l'enrichissement.
  const { m, bot, base } = botDeveloppe();
  base.stock.mana = 1e11;
  base.batiments.terraformeur = 1;
  const vus = sans(['terraformeur', 'forage'], () => chantiers(m, bot, base, 10));
  assert.ok(vus.has('enrichissement'), `chantiers : ${[...vus].join(', ')}`);
  const coupe = sans(['terraformeur', 'forage', 'enrichissement'], () => {
    const s = botDeveloppe();
    s.base.stock.mana = 1e11;
    s.base.batiments.terraformeur = 1;
    return chantiers(s.m, s.bot, s.base, 10);
  });
  assert.ok(!coupe.has('enrichissement'), `interrupteur coupé : ${[...coupe].join(', ')}`);
});
