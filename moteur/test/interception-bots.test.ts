/** Interception par les bots (comportement `interception`) : rattraper la flotte qui vient de les piller. */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { res } from '../src/contenu.ts';
import { envoyerFlotte, type Resultat } from '../src/commandes.ts';
import { total } from '../src/economie.ts';
import { creerPlanete, emplacementLibre } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { IA } from '../src/bots/reglages.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Flotte, Joueur, Monde, Planete } from '../src/types.ts';

// La compétence réglée dans ces tests vaut pour les trois traits, sans écart personnel.
IA.comportements.traits = false;
IA.comportements.interception = true;

function flotte(m: Monde, r: Resultat): Flotte {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return m.flottes.get(r.id)!;
}

/**
 * Le joueur (n° 0) pille avec des cargos lents la base d'un bot compétent, à cinq systèmes de là ; le bot
 * garde sa flotte à l'abri pendant l'attaque, puis se réveille.
 */
function pillage(flotteDuBot: Planete['vaisseaux']): { m: Monde; bot: Joueur; base: Planete; raid: Flotte } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 1000;
  m.joueurs[0].recherches.informatique = 4;
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = 'raideur';
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 6;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const base = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Base');
  base.stock = res(2e6, 1e6, 5e5);
  base.abri = flotteDuBot;
  pa.stock.hydrogene = 1e6;
  pa.vaisseaux = { cargo: 40, croiseur: 5 };
  const raid = flotte(m, envoyerFlotte(m, 0, pa.id, base.coord, 'attaque', { cargo: 40, croiseur: 5 }));
  avancerJusqua(m, raid.arrivee);
  assert.ok(raid.enRetour && total(raid.cargaison) > 0, 'le pillage a réussi');
  return { m, bot, base, raid };
}

function interceptionsDe(m: Monde, j: Joueur): Flotte[] {
  return [...m.flottes.values()].filter((f) => f.proprietaire === j.id && f.mission === 'interception');
}

test('interception : un bot rattrape la flotte qui vient de le piller, s’il la bat et arrive à temps', () => {
  const { m, bot, raid } = pillage({ intercepteur: 600 });
  penser(m, bot, false);
  const [i] = interceptionsDe(m, bot);
  assert.ok(i, 'il lance une interception');
  assert.equal(i.proie, raid.id);
  assert.ok((i.vaisseaux.intercepteur ?? 0) > 0);
  avancerJusqua(m, i.arrivee);
  assert.equal(m.stats.interceptionsGagnees, 1);
  assert.equal(m.flottes.has(raid.id), false);
  assert.ok(total(i.cargaison) > 0, 'il reprend ce que ses soutes emportent');
});

test('interception : il ne part pas s’il ne gagnerait pas, ni sans le comportement', () => {
  const faible = pillage({ intercepteur: 3 });
  penser(faible.m, faible.bot, false);
  assert.equal(interceptionsDe(faible.m, faible.bot).length, 0, 'trop faible : il reste');

  IA.comportements.interception = false;
  try {
    const sans = pillage({ intercepteur: 600 });
    penser(sans.m, sans.bot, false);
    assert.equal(interceptionsDe(sans.m, sans.bot).length, 0);
  } finally {
    IA.comportements.interception = true;
  }
});

test('interception : la flotte envoyée arrive au rendez-vous, une seconde avant que la proie se pose', () => {
  const { m, bot, raid } = pillage({ intercepteur: 600, lancier: 50 });
  penser(m, bot, false);
  const [i] = interceptionsDe(m, bot);
  assert.ok(i);
  assert.equal(i.vaisseaux.intercepteur, 600);
  assert.equal(i.arrivee, raid.retour - 1);
  // Réveillé de nouveau, il n'en lance pas une deuxième sur la même flotte.
  penser(m, bot, false);
  assert.equal(interceptionsDe(m, bot).length, 1);
});
