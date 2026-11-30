import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { res } from '../src/contenu.ts';
import { recalculer } from '../src/economie.ts';
import { creerPlanete, installerPlanetePrincipale } from '../src/monde.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Planete } from '../src/types.ts';

/** Un mineur sérieux, mine de métal 20, laboratoire 10, de quoi tout payer. */
function mineur(): { m: Monde; bot: Joueur; p: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 9 });
  const bot = creerBot(m, new Set());
  const p = installerPlanetePrincipale(m, bot)!;
  bot.bot!.profil = 'mineur';
  bot.bot!.competence = 1;
  Object.assign(p.batiments, { mineMetal: 20, mineCristal: 18, laboratoire: 10, centraleSolaire: 25, chantierSpatial: 2 });
  recalculer(m, p);
  p.stock = res(1e8, 1e8, 1e8, { nourriture: 1e6, mana: 1e5, uranium: 1e5 });
  bot.credits = 1e8;
  return { m, bot, p };
}

test("un bot vise les prérequis de ce qu'il vise : l'Astrophysique tire l'Espionnage", () => {
  const { m, bot } = mineur();
  // Tout est déjà à son objectif sauf l'Énergie (écart 7) ; l'Astrophysique (une colonie, voulue en tête) demande Espionnage 4.
  Object.assign(bot.recherches, { informatique: 7, propulsion: 10, espionnage: 2, soutes: 3, fissionControlee: 4 });
  penser(m, bot, false);
  assert.equal(bot.recherche?.id, 'espionnage', "l'Espionnage passe devant l'Énergie");
});

test('un bot met en file les recherches suivantes qu’il peut déjà payer', () => {
  const { m, bot } = mineur();
  Object.assign(bot.recherches, { propulsion: 3, espionnage: 4 });
  penser(m, bot, false);
  assert.ok(bot.recherche, 'une recherche lancée');
  assert.ok(bot.fileRecherches.length >= 1, 'et d’autres en file');
  assert.ok(1 + bot.fileRecherches.length <= 5, 'au plus 1 + 4 × sa compétence');
  // Les recherches en file sont toutes différentes de celle en cours.
  assert.ok(bot.fileRecherches.every((r) => r.id !== bot.recherche!.id));
});

test('avec une place de planète libre, un bot construit son colonisateur dès son réveil, sans tirage', () => {
  const { m, bot, p } = mineur();
  Object.assign(bot.recherches, { propulsion: 3, astrophysique: 1 }); // 2 planètes
  p.batiments.chantierSpatial = 4;
  penser(m, bot, false);
  assert.equal(p.chantier.filter((l) => l.unite === 'colonisateur').length, 1);
  // Sans place libre (Astrophysique 0), rien.
  const autre = mineur();
  autre.p.batiments.chantierSpatial = 4;
  autre.bot.recherches.propulsion = 3;
  penser(autre.m, autre.bot, false);
  assert.equal(autre.p.chantier.filter((l) => l.unite === 'colonisateur').length, 0);
});

test("une planète de plus quand la plus faible a rattrapé les autres, et que la suivante ne coûte pas trop", () => {
  const astrophysiqueVisee = (niveauColonie: number): boolean => {
    const { m, bot, p } = mineur();
    Object.assign(bot.recherches, { propulsion: 10, espionnage: 4, astrophysique: 1, energie: 7, informatique: 7 });
    const c = creerPlanete(m, bot, { ...p.coord, p: p.coord.p === 15 ? 14 : p.coord.p + 1 }, 'Colonie');
    Object.assign(c.batiments, { mineMetal: niveauColonie, mineCristal: niveauColonie, centraleSolaire: niveauColonie + 4 });
    recalculer(m, c);
    penser(m, bot, false);
    return bot.recherche?.id === 'astrophysique' || bot.fileRecherches.some((r) => r.id === 'astrophysique');
  };
  assert.equal(astrophysiqueVisee(2), false, 'colonie trop faible : il la développe d’abord');
  assert.equal(astrophysiqueVisee(19), true, 'colonie développée : une planète de plus, en tête');
});
