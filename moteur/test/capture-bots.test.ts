/** Capture chez les bots : libérer une colonie occupée (toujours), envahir (comportement `capture`). */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { res } from '../src/contenu.ts';
import { envoyerFlotte, type Resultat } from '../src/commandes.ts';
import { recalculer } from '../src/economie.ts';
import { creerPlanete, emplacementLibre } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { IA } from '../src/bots/reglages.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Flotte, Joueur, Monde, Planete } from '../src/types.ts';

// La compétence réglée dans ces tests vaut pour les trois traits, sans écart personnel.
IA.comportements.traits = false;

function flotte(m: Monde, r: Resultat): Flotte {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return m.flottes.get(r.id)!;
}

/** Le joueur (n° 0, une place de planète libre) et un bot compétent : sa base et une colonie développée, à cinq systèmes. */
function scene(): { m: Monde; pa: Planete; bot: Joueur; base: Planete; colonie: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const pa = m.planetes[0];
  const j = m.joueurs[0];
  j.pointsInvestis = 1000;
  Object.assign(j.recherches, { informatique: 4, astrophysique: 1 });
  pa.stock.hydrogene = 1e6;
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = 'raideur';
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 6;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const base = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Base');
  const colonie = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Colonie');
  Object.assign(colonie.batiments, { mineMetal: 16, mineCristal: 14, centraleSolaire: 18 });
  recalculer(m, colonie);
  base.stock = res(0, 0, 1e6);
  return { m, pa, bot, base, colonie };
}

/** Le joueur occupe la colonie du bot avec 500 fantassins. */
function occuper(s: ReturnType<typeof scene>): void {
  s.pa.vaisseaux = { cargo: 40, croiseur: 20, infanterie: 500 };
  const f = flotte(s.m, envoyerFlotte(s.m, 0, s.pa.id, s.colonie.coord, 'invasion', { cargo: 40, croiseur: 20, infanterie: 500 }));
  avancerJusqua(s.m, f.arrivee);
  assert.ok(s.colonie.occupation, 'la colonie est occupée');
}

test('capture : un bot libère sa colonie occupée par une sortie des unités restées à l’abri', () => {
  const s = scene();
  s.colonie.abri = { croiseur: 80 };
  occuper(s);
  penser(s.m, s.bot, false);
  assert.equal(s.colonie.occupation, null);
  assert.equal(s.m.stats.liberations, 1);
});

test('capture : sans unité sur place, il envoie la flotte de combat de sa base battre la garnison', () => {
  const s = scene();
  const { m, bot, base, colonie } = s;
  occuper(s);
  base.vaisseaux = { croiseur: 80 };
  penser(m, bot, false);
  const secours = [...m.flottes.values()].find((f) => f.proprietaire === bot.id && f.mission === 'attaque');
  assert.ok(secours, 'une attaque part vers sa colonie');
  assert.deepEqual(secours.cible, colonie.coord);
  // Réveillé de nouveau avant l'arrivée, il n'en envoie pas une deuxième.
  base.vaisseaux = { croiseur: 80 };
  penser(m, bot, false);
  assert.equal([...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'attaque').length, 1);
  avancerJusqua(m, secours.arrivee);
  assert.equal(colonie.occupation, null);
  assert.equal(colonie.proprietaire, bot.id);
});

test('capture : trop faible, il ne tente rien, et ne donne aucun ordre sur la colonie occupée', () => {
  const s = scene();
  const { m, bot, base, colonie } = s;
  colonie.stock = res(1e7, 1e7, 1e7);
  occuper(s);
  base.vaisseaux = { chasseur: 2 };
  penser(m, bot, false);
  assert.ok(colonie.occupation);
  assert.equal(colonie.construction, null);
  assert.equal(colonie.fileBatiments.length, 0);
  assert.equal([...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'attaque').length, 0);
});

test('capture : avec le comportement et une place libre, un bot envahit une colonie développée qu’un rapport lui montre', () => {
  const essai = (avec: boolean): Flotte[] => {
    IA.comportements.capture = avec;
    try {
      const { m, pa, bot, base } = scene();
      const j = m.joueurs[0];
      // La colonie du joueur, dans le système du bot ; le bot a une place libre (Astrophysique 5 : quatre planètes).
      const cible = creerPlanete(m, j, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: base.coord.s, sMax: base.coord.s })!, 'Colonie du joueur');
      Object.assign(cible.batiments, { mineMetal: 18, mineCristal: 16, centraleSolaire: 20 });
      recalculer(m, cible);
      bot.recherches.astrophysique = 5;
      base.vaisseaux = { croiseur: 200, cargo: 60, infanterie: 3000 };
      bot.rapports.set(cible.id, { t: m.t, planete: cible.id, proprietaire: j.id, detail: 99, ressources: { ...cible.stock }, vaisseaux: {}, defenses: {}, batiments: { ...cible.batiments } });
      penser(m, bot, false);
      return [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'invasion');
    } finally {
      IA.comportements.capture = false;
    }
  };
  assert.equal(essai(false).length, 0, 'coupé : il ne tente rien');
  const [f] = essai(true);
  assert.ok(f, 'il envahit');
  assert.ok((f.vaisseaux.infanterie ?? 0) > 0 && (f.vaisseaux.croiseur ?? 0) > 0);
});
