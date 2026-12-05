/**
 * Cuirassé nucléaire (4 décembre 2026) : vaisseau de ligne lourd payé en partie en uranium.
 */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFENSES, VAISSEAUX } from '../src/contenu.ts';
import { combattre, groupesCombat } from '../src/combat.ts';
import { construireUnites } from '../src/commandes.ts';
import { valeur, zeroRecherches } from '../src/economie.ts';
import { compositionDe } from '../src/bots/contexte.ts';
import { PROFILS, compositionDuBot } from '../src/bots/profils.ts';
import { IA } from '../src/bots/reglages.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Vaisseaux } from '../src/types.ts';

const sansRecherche = { recherches: zeroRecherches() } as Joueur;

/** Nombre d'unités de ce vaisseau pour une valeur donnée. */
function pour(id: keyof typeof VAISSEAUX, budget: number): Vaisseaux {
  return { [id]: Math.round(budget / valeur(VAISSEAUX[id].cout)) };
}

/** Part de la valeur perdue par chaque camp dans un combat à valeur égale. */
function duel(attaquant: keyof typeof VAISSEAUX, defenseur: keyof typeof VAISSEAUX): { vainqueur: string; pertesA: number; pertesD: number } {
  const budget = 90_000_000;
  const r = combattre(groupesCombat(sansRecherche, pour(attaquant, budget)), groupesCombat(sansRecherche, pour(defenseur, budget)));
  const perte = (gs: typeof r.attaquant): number => 1 - gs.reduce((s, g) => s + g.nb, 0) / gs.reduce((s, g) => s + g.initial, 0);
  return { vainqueur: r.vainqueur, pertesA: perte(r.attaquant), pertesD: perte(r.defenseur) };
}

test('cuirassé nucléaire : il se paie en uranium et demande la Fission contrôlée', () => {
  const def = VAISSEAUX.cuirasseNucleaire;
  assert.equal(def.cout.uranium, 40_000);
  // Treize cuirassés en valeur, entre le cuirassé et le léviathan.
  assert.ok(valeur(def.cout) > 10 * valeur(VAISSEAUX.cuirasse.cout));
  assert.ok(valeur(def.cout) < valeur(VAISSEAUX.leviathan.cout) / 10);
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const j = m.joueurs[0];
  const p = m.planetes[j.planetes[0]];
  p.stock = { metal: 1e9, cristal: 1e9, hydrogene: 1e9, nourriture: 1e9, credits: 0, mana: 0, uranium: 1e9 };
  j.credits = 1e9;
  p.batiments.chantierSpatial = 10;
  Object.assign(j.recherches, { propulsion: 10, armement: 8, bouclier: 8 });
  const refus = construireUnites(m, 0, p.id, 'cuirasseNucleaire', 1);
  assert.ok(!refus.ok && refus.raison === 'prérequis manquants');
  j.recherches.fissionControlee = 3;
  const uranium = p.stock.uranium;
  assert.ok(construireUnites(m, 0, p.id, 'cuirasseNucleaire', 2).ok);
  assert.equal(uranium - p.stock.uranium, 80_000);
});

test('cuirassé nucléaire : il bat les vaisseaux de ligne à valeur égale, et cède aux lanciers et au léviathan', () => {
  const croiseurs = duel('cuirasseNucleaire', 'croiseur');
  assert.equal(croiseurs.vainqueur, 'attaquant');
  assert.ok(croiseurs.pertesA < 0.25);
  // Face aux cuirassés, un avantage, pas un écrasement.
  const cuirasses = duel('cuirasseNucleaire', 'cuirasse');
  assert.ok(cuirasses.pertesA < cuirasses.pertesD);
  assert.ok(cuirasses.pertesA > 0.3);
  // Ses contres.
  assert.equal(duel('cuirasseNucleaire', 'lancier').vainqueur, 'defenseur');
  assert.equal(duel('lancier', 'cuirasseNucleaire').vainqueur, 'attaquant');
  assert.equal(duel('cuirasseNucleaire', 'leviathan').vainqueur, 'defenseur');
  assert.ok((VAISSEAUX.lancier.tirRapide?.cuirasseNucleaire ?? 0) > 1);
  assert.ok((VAISSEAUX.leviathan.tirRapide?.cuirasseNucleaire ?? 0) > 1);
});

test('cuirassé nucléaire : percer une batterie à plasma lui coûte plus que la valeur de la défense', () => {
  assert.ok((DEFENSES.plasma.tirRapide?.cuirasseNucleaire ?? 0) > 1);
  const budget = 90_000_000;
  const plasma = { plasma: Math.round(budget / valeur(DEFENSES.plasma.cout)) };
  const r = combattre(groupesCombat(sansRecherche, pour('cuirasseNucleaire', budget)), groupesCombat(sansRecherche, {}, plasma));
  assert.equal(r.vainqueur, 'defenseur');
});

test('bots : le cuirassé nucléaire entre dans la flotte des profils de ligne, et pas une fois l’interrupteur coupé', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 4, graine: 5 });
  const j = m.joueurs[1];
  for (const profil of [PROFILS.fleeter, PROFILS.conquerant, PROFILS.chasseur]) {
    assert.ok((compositionDe(m, j, profil).flotte.cuirasseNucleaire ?? 0) > 0);
  }
  // Les profils sans flotte de ligne n'en veulent pas, et aucun bot ne l'adopte au hasard.
  assert.equal(compositionDe(m, j, PROFILS.mineur).flotte.cuirasseNucleaire, undefined);
  for (const b of m.joueurs.slice(1)) assert.equal(compositionDuBot(PROFILS.raideur, m.config.graine, b.id).flotte.cuirasseNucleaire, undefined);
  IA.comportements.cuirasseNucleaire = false;
  try {
    const sans = compositionDe(m, j, PROFILS.fleeter);
    assert.equal(sans.flotte.cuirasseNucleaire, undefined);
    assert.deepEqual(sans.flotte, compositionDuBot(PROFILS.fleeter, m.config.graine, j.id).flotte);
  } finally {
    IA.comportements.cuirasseNucleaire = true;
  }
});
