/**
 * Ce que les parties de deux ans ont montré : l'uranium des bâtiments (fabrique moléculaire) qu'un bot
 * fait venir sur une planète sans gisement, la file des hackers,
 * et les recherches courtes qui passent avant les longues.
 */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDS_RECHERCHES, res } from '../src/contenu.ts';
import { placerOrdre } from '../src/bourse.ts';
import { recalculer } from '../src/economie.ts';
import { creerPlanete, emplacementLibre } from '../src/monde.ts';
import { creerBot } from '../src/bots/creation.ts';
import { enProduction } from '../src/bots/contexte.ts';
import { penser } from '../src/bots/ia.ts';
import { IA, type Comportement } from '../src/bots/reglages.ts';
import { attente } from '../src/bots/unites.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Planete } from '../src/types.ts';

// La compétence réglée dans ces tests vaut pour les trois traits, sans écart personnel.
IA.comportements.traits = false;

/** Un mineur compétent sur une planète développée, sans gisement d'uranium, qui peut tout payer sauf l'uranium. */
function scene(mines = 30): { m: Monde; pa: Planete; bot: Joueur; base: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const pa = m.planetes[0];
  const bot = creerBot(m, new Set());
  bot.bot!.profil = 'mineur';
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 10;
  bot.recherches.energie = 10;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const base = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Base');
  base.gisements.uranium = 0;
  Object.assign(base.batiments, { mineMetal: mines, mineCristal: mines - 2, centraleSolaire: mines + 8, usineRobotique: 10 });
  recalculer(m, base);
  base.stock = res(5e7, 3e7, 1e7);
  return { m, pa, bot, base };
}

/** Coupe un comportement le temps d'un test. */
function sans<T>(comportement: Comportement, f: () => T): T {
  const avant = IA.comportements[comportement];
  IA.comportements[comportement] = false;
  try {
    return f();
  } finally {
    IA.comportements[comportement] = avant;
  }
}

const transports = (m: Monde, j: Joueur) => [...m.flottes.values()].filter((f) => f.proprietaire === j.id && f.mission === 'transport');
const vise = (p: Planete, id: string): boolean => p.construction?.batiment === id || p.fileBatiments.some((b) => b === id);

test('fabrique moléculaire : sans uranium sur place, une autre planète du bot lui en envoie', () => {
  const { m, bot, base } = scene();
  assert.ok(base.energie.production > base.energie.consommation, 'la planète a de l’énergie en trop');
  const colonie = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: base.coord.g, sMin: base.coord.s + 1, sMax: base.coord.s + 2 })!, 'Colonie');
  colonie.stock = res(0, 0, 1e6, { uranium: 500_000 });
  colonie.vaisseaux = { cargo: 20 };
  penser(m, bot, false);
  const envois = transports(m, bot).filter((f) => f.origine === colonie.id && f.cargaison.uranium >= 40_000);
  assert.equal(envois.length, 1, 'un transport d’uranium part de la colonie');
  assert.equal(base.batiments.fabriqueMoleculaire, 0);
  assert.ok(!vise(base, 'fabriqueMoleculaire'), 'elle attend son uranium');
});

test('fabrique moléculaire : l’uranium arrivé, elle est construite', () => {
  const { m, bot, base } = scene();
  base.stock.uranium = 40_000;
  penser(m, bot, false);
  assert.ok(vise(base, 'fabriqueMoleculaire'), `construction : ${base.construction?.batiment}, file : ${base.fileBatiments.join(', ')}`);
});

test('fabrique moléculaire : sans autre planète, le bot achète l’uranium en bourse', () => {
  const { m, pa, bot, base } = scene();
  base.batiments.comptoir = 5;
  recalculer(m, base);
  bot.credits = 5e7;
  pa.batiments.comptoir = 1;
  pa.stock.uranium = 1e6;
  assert.ok(placerOrdre(m, 0, pa.id, 'vente', 'uranium', 500_000, m.bourse.reference.uranium).ok);
  penser(m, bot, false);
  const achats = m.bourse.ordres.filter((o) => o.joueur === bot.id && o.sens === 'achat' && o.ressource === 'uranium');
  // L'ordre a pu être servi aussitôt par la vente du joueur.
  assert.ok(achats.length === 1 || base.stock.uranium > 0 || vise(base, 'fabriqueMoleculaire'), 'il en achète');
});

test('fabrique moléculaire : si l’uranium ne peut pas venir, le bot construit autre chose', () => {
  const { m, bot, base } = scene();
  penser(m, bot, false);
  assert.ok(base.construction, 'un bâtiment démarre');
  assert.ok(!vise(base, 'fabriqueMoleculaire'));
});

test('hackers : un bot riche n’en commande pas plus qu’un jour de formation', () => {
  const { m, bot, base } = scene();
  bot.bot!.profil = 'marchand';
  base.batiments.centreEspionnage = 5;
  recalculer(m, base);
  bot.credits = 1e9;
  penser(m, bot, false);
  const commandes = enProduction(base, 'hacker');
  assert.ok(commandes > 0, 'il en commande');
  assert.ok(attente(base.fileEspionnage) <= IA.attenteAtelierMax + 60, `file : ${(attente(base.fileEspionnage) / 3600).toFixed(1)} h`);
});

test('interrupteurs : coupées, les trois corrections laissent le bot comme avant', () => {
  const uranium = sans('rareBatiments', () => {
    const { m, bot, base } = scene();
    const colonie = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: base.coord.g, sMin: base.coord.s + 1, sMax: base.coord.s + 2 })!, 'Colonie');
    colonie.stock = res(0, 0, 1e6, { uranium: 500_000 });
    colonie.vaisseaux = { cargo: 20 };
    penser(m, bot, false);
    return transports(m, bot).filter((f) => f.cargaison.uranium > 0).length;
  });
  assert.equal(uranium, 0, 'sans rareBatiments : pas d’uranium envoyé pour la fabrique');
  const file = sans('fileHackers', () => {
    const { m, bot, base } = scene();
    bot.bot!.profil = 'marchand';
    base.batiments.centreEspionnage = 5;
    recalculer(m, base);
    bot.credits = 1e9;
    penser(m, bot, false);
    return attente(base.fileEspionnage);
  });
  assert.ok(file > 10 * IA.attenteAtelierMax, `sans fileHackers : ${(file / 3600).toFixed(0)} h de hackers en file`);
});

/** Un corrupteur dont l'Espionnage est la recherche la plus en retard (et la plus longue), l'Informatique venant ensuite. */
function laboratoire(): { m: Monde; bot: Joueur } {
  const { m, bot, base } = scene(40);
  bot.bot!.profil = 'corrupteur';
  for (const id of IDS_RECHERCHES) bot.recherches[id] = 30;
  bot.recherches.espionnage = 18;
  bot.recherches.informatique = 10;
  base.batiments.laboratoire = 18;
  recalculer(m, base);
  base.stock = res(1e13, 1e13, 1e13);
  bot.credits = 1e13;
  return { m, bot };
}

test('recherches : une recherche de plusieurs jours passe après une recherche visée dix fois plus courte', () => {
  const { m, bot } = laboratoire();
  penser(m, bot, false);
  assert.equal(bot.recherche?.id, 'informatique', 'la courte d’abord');
  assert.ok(bot.fileRecherches.some((f) => f.id === 'espionnage'), 'la longue suit, dans la file');
  const avant = sans('recherchesCourtes', () => {
    const s = laboratoire();
    penser(s.m, s.bot, false);
    return s.bot.recherche?.id;
  });
  assert.equal(avant, 'espionnage', 'sans recherchesCourtes : la plus en retard d’abord');
});

test('recherches : tant qu’aucune ne dépasse un jour, l’ordre du classement ne change pas', () => {
  const { m, bot } = laboratoire();
  bot.recherches.espionnage = 6;
  bot.recherches.informatique = 2;
  penser(m, bot, false);
  assert.equal(bot.recherche?.id, 'espionnage', 'la plus en retard d’abord');
});
