/** Coalitions des bots (comportement `coalition`) : appel, ralliement, assaut commun. */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { res } from '../src/contenu.ts';
import { appeler, coalitionDe, coalitionSur } from '../src/coalition.ts';
import { recalculer, reliquesDe } from '../src/economie.ts';
import { creerJoueur, creerPlanete, planeteEn } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { IA } from '../src/bots/reglages.ts';
import type { IdProfil } from '../src/bots/profils.ts';
import { creerUnivers } from '../src/univers.ts';
import { HEURE, JOUR, MINUTE } from '../src/temps.ts';
import type { Joueur, Monde, Planete, Vaisseaux } from '../src/types.ts';

// La compétence réglée dans ces tests vaut pour les trois traits, sans écart personnel.
IA.comportements.traits = false;
/** Le réglage en service : chaque test règle l'interrupteur pour lui, puis le rend. */
const service = IA.comportements.coalition;

function planeteVoisine(m: Monde, j: Joueur, ecart: number, nom: string): Planete {
  const base = m.planetes[0].coord;
  for (let pos = 1; pos <= 15; pos++) {
    const coord = { g: base.g, s: base.s < 200 ? base.s + ecart : base.s - ecart, p: pos };
    if (!planeteEn(m, coord)) return creerPlanete(m, j, coord, nom);
  }
  throw new Error('système plein');
}

/** Un bot établi et compétent, avec sa flotte en position sur sa planète, à `ecart` systèmes du joueur. */
function botArme(m: Monde, profil: IdProfil, ecart: number, flotte: Vaisseaux): { bot: Joueur; p: Planete } {
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 10_000;
  bot.bot!.profil = profil;
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 6;
  bot.recherches.espionnage = 6;
  const p = planeteVoisine(m, bot, ecart, 'Base');
  p.stock = res(0, 0, 5e6);
  // Une économie développée (une relique y vaut quelque chose) et des recycleurs (les débris aussi).
  p.batiments.mineMetal = 30;
  p.batiments.mineCristal = 28;
  p.batiments.centraleSolaire = 34;
  p.vaisseaux = { ...flotte, recycleur: 20 };
  recalculer(m, p);
  return { bot, p };
}

/**
 * Un détenteur (il ne joue pas) qui porte deux reliques, défendu par 300 frégates, et sur une colonie une
 * flotte à l'abri qui le place loin devant au classement militaire. Trois raideurs autour de lui, dont
 * aucun ne le bat seul ; un seul a des sondes.
 */
function scene(): { m: Monde; detenteur: Joueur; cible: Planete; bots: { bot: Joueur; p: Planete }[] } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, galaxies: 1, avecJoueur: true, graine: 3 });
  const detenteur = creerJoueur(m, 'Détenteur', null, 0);
  detenteur.pointsInvestis = 10_000;
  const cible = planeteVoisine(m, detenteur, 1, 'Forteresse');
  cible.vaisseaux = { fregate: 300 };
  cible.stock = res(600_000, 300_000, 100_000);
  planeteVoisine(m, detenteur, 1, 'Réserve').abri = { cuirasse: 600 };
  m.reliques.metal = cible.id;
  m.reliques.cristal = cible.id;
  // Il les garde depuis onze jours : un détenteur installé.
  m.reliquesDepuis.metal = -11 * JOUR;
  m.reliquesDepuis.cristal = -3 * JOUR;
  recalculer(m, cible);
  const bots = [
    botArme(m, 'raideur', 2, { croiseur: 150, sonde: 20 }),
    botArme(m, 'raideur', 3, { croiseur: 110 }),
    botArme(m, 'raideur', 4, { croiseur: 80 }),
  ];
  return { m, detenteur, cible, bots };
}

/** Les bots se réveillent chacun leur tour, toutes les vingt minutes, pendant `heures`. */
function jouer(m: Monde, bots: readonly { bot: Joueur }[], heures: number): void {
  const fin = m.t + heures * HEURE;
  while (m.t < fin) {
    for (const { bot } of bots) if (bot.planetes.length > 0) penser(m, bot, false);
    avancerJusqua(m, m.t + 20 * MINUTE);
  }
}

test('coalition des bots : un appel, des promesses, un assaut commun gagné et les reliques réparties', () => {
  IA.comportements.coalition = true;
  try {
    const { m, detenteur, cible, bots } = scene();
    // Premier réveil : le détenteur les surclasse, le premier ouvre un appel et les deux autres y promettent leur flotte.
    for (const { bot } of bots) penser(m, bot, false);
    const c = coalitionSur(m, cible.id)!;
    assert.ok(c, 'un appel est ouvert');
    assert.equal(c.chef, bots[0].bot.id);
    assert.deepEqual(c.promesses.map((x) => x.joueur), bots.map((x) => x.bot.id));
    assert.equal(c.promesses[0].vaisseaux.croiseur, 150);
    assert.equal(coalitionDe(m, bots[2].bot.id), c);
    assert.equal(m.stats.appels, 1);

    // Le chef sonde, simule, puis lance l'assaut ; les autres le rejoignent.
    jouer(m, bots, 4);
    assert.ok(c.rapport?.vaisseaux?.fregate === 300, 'le rapport du chef est partagé');
    assert.equal(m.stats.assautsLances, 1);
    assert.ok(c.rendezVous !== null);
    assert.equal(c.rendezVous! - c.rapport!.t <= IA.coalitionDelai + IA.rapportFrais, true);
    assert.equal(m.stats.flottesEnAssaut, 3, 'les trois flottes sont en route');
    for (const { p } of bots) assert.equal(p.vaisseaux.croiseur ?? 0, 0);

    // Au rendez-vous : un combat, gagné ; les reliques vont aux deux plus engagés.
    jouer(m, bots, (c.rendezVous! - m.t) / HEURE + 1);
    assert.equal(m.stats.assauts, 1);
    assert.equal(m.stats.assautsGagnes, 1);
    assert.equal(m.stats.flottesRetirees, 0, 'personne n’a fait demi-tour');
    assert.deepEqual(reliquesDe(m, detenteur), []);
    assert.deepEqual(reliquesDe(m, bots[0].bot), ['metal']);
    assert.deepEqual(reliquesDe(m, bots[1].bot), ['cristal']);
    assert.equal(m.coalitions.length, 0);
  } finally {
    IA.comportements.coalition = service;
  }
});

test('coalition des bots : sans le comportement, personne n’appelle ni ne promet', () => {
  IA.comportements.coalition = false;
  try {
    const { m, detenteur, bots } = scene();
    jouer(m, bots, 30);
    assert.equal(m.stats.appels, 0);
    assert.equal(m.coalitions.length, 0);
    assert.deepEqual(reliquesDe(m, detenteur), ['metal', 'cristal']);
    // Un appel ouvert par un joueur les laisse indifférents.
    const { m: m2, cible, bots: bots2 } = scene();
    assert.ok(appeler(m2, 0, cible.id).ok);
    jouer(m2, bots2, 2);
    assert.equal(coalitionSur(m2, cible.id)!.promesses.length, 0);
  } finally {
    IA.comportements.coalition = service;
  }
});

test('coalition des bots : ils répondent à l’appel d’un joueur ; un profil paisible n’y vient que par rancune', () => {
  IA.comportements.coalition = true;
  try {
    const { m, detenteur, cible, bots } = scene();
    const mineur = botArme(m, 'mineur', 5, { croiseur: 40 });
    const rancunier = botArme(m, 'mineur', 6, { croiseur: 40 });
    rancunier.bot.bot!.rivaux = [{ joueur: detenteur.id, planete: cible.id, subi: 5e6, t: 0, sonde: null, juge: null, aPortee: false }];
    assert.ok(appeler(m, 0, cible.id).ok);
    for (const { bot } of [...bots, mineur, rancunier]) penser(m, bot, false);
    const c = coalitionSur(m, cible.id)!;
    assert.equal(c.chef, 0, 'le joueur reste le chef');
    const promis = new Set(c.promesses.map((x) => x.joueur));
    for (const { bot } of bots) assert.ok(promis.has(bot.id), 'les raideurs promettent');
    assert.ok(!promis.has(mineur.bot.id), 'le mineur sans grief reste chez lui');
    assert.ok(promis.has(rancunier.bot.id), 'celui que le détenteur a attaqué vient');
  } finally {
    IA.comportements.coalition = service;
  }
});

test('coalition des bots : pas d’appel contre un détenteur qui vient de recevoir sa relique', () => {
  IA.comportements.coalition = true;
  try {
    const { m, cible, bots } = scene();
    // Deux reliques : le délai est de cinq jours (dix pour une seule).
    m.reliquesDepuis.metal = -2 * JOUR;
    m.reliquesDepuis.cristal = -2 * JOUR;
    jouer(m, bots, 6);
    assert.equal(m.stats.appels, 0);
    avancerJusqua(m, 2.9 * JOUR);
    for (const { bot } of bots) penser(m, bot, false);
    assert.equal(m.stats.appels, 0, 'un peu moins de cinq jours');
    avancerJusqua(m, 3.1 * JOUR);
    for (const { bot } of bots) penser(m, bot, false);
    assert.ok(coalitionSur(m, cible.id), 'cinq jours : il est installé');

    // Avec une seule relique, il faut dix jours.
    const seule = scene();
    seule.m.reliques.cristal = null;
    seule.m.reliquesDepuis.metal = -6 * JOUR;
    jouer(seule.m, seule.bots, 6);
    assert.equal(seule.m.stats.appels, 0);
    avancerJusqua(seule.m, 4.1 * JOUR);
    for (const { bot } of seule.bots) penser(seule.m, bot, false);
    assert.ok(coalitionSur(seule.m, seule.cible.id));
  } finally {
    IA.comportements.coalition = service;
  }
});

test('coalition des bots : trop faibles même réunis, ils promettent mais ne partent pas', () => {
  IA.comportements.coalition = true;
  try {
    const { m, detenteur, cible, bots } = scene();
    cible.vaisseaux = { fregate: 3000 };
    jouer(m, bots, 8);
    const c = coalitionSur(m, cible.id)!;
    assert.equal(c.promesses.length, 3);
    assert.ok(c.rapport?.vaisseaux?.fregate === 3000);
    assert.equal(m.stats.assautsLances, 0);
    assert.deepEqual(reliquesDe(m, detenteur), ['metal', 'cristal']);
    for (const { p } of bots) assert.ok((p.vaisseaux.croiseur ?? 0) > 0, 'les flottes restent');
  } finally {
    IA.comportements.coalition = service;
  }
});
