/** Portail des bots (comportement `portail`) : construction, rassemblement, renfort, envois de ressources. */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDS_RECHERCHES, res } from '../src/contenu.ts';
import { envoyerFlotte, niveauxPrevus, type Resultat } from '../src/commandes.ts';
import { recalculer } from '../src/economie.ts';
import { creerPlanete, emplacementLibre } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import type { IdProfil } from '../src/bots/profils.ts';
import { IA } from '../src/bots/reglages.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Planete } from '../src/types.ts';

// La compétence réglée dans ces tests vaut pour les trois traits, sans écart personnel.
IA.comportements.traits = false;
IA.comportements.portail = true;

function sansPortail<T>(f: () => T): T {
  IA.comportements.portail = false;
  try {
    return f();
  } finally {
    IA.comportements.portail = true;
  }
}

/** Un bot compétent, sa base à cinq systèmes de la planète du joueur (n° 0) et une colonie dans le système de sa base. */
function botEtColonie(m: Monde, profil: IdProfil = 'raideur'): { pa: Planete; bot: Joueur; base: Planete; colonie: Planete } {
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 1000;
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = profil;
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 6;
  bot.credits = 1e7;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const base = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Base');
  const colonie = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Colonie');
  base.stock = res(0, 0, 1e7);
  return { pa, bot, base, colonie };
}

function flottesDe(m: Monde, j: Joueur, mission: string) {
  return [...m.flottes.values()].filter((f) => f.proprietaire === j.id && f.mission === mission);
}

function idFlotte(r: Resultat): number {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return r.id;
}

test('portail : un raideur fait sauter sur sa base la flotte de combat de sa colonie, sans vol ; sans portail prêt, elle vole', () => {
  const essai = (niveau: number) => {
    const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
    const { bot, base, colonie } = botEtColonie(m);
    base.vaisseaux = { croiseur: 500 };
    colonie.vaisseaux = { croiseur: 60, recycleur: 4, cargo: 10 };
    colonie.stock = res(0, 0, 1e6);
    base.batiments.portail = niveau;
    colonie.batiments.portail = niveau;
    penser(m, bot, false);
    return { m, base, colonie, vols: flottesDe(m, bot, 'stationnement') };
  };
  // Niveau 4 : 8 M de capacité, la flotte de la colonie (2,3 M) passe entière.
  const { m, base, colonie, vols } = essai(4);
  assert.equal(vols.length, 0);
  assert.equal((base.vaisseaux.croiseur ?? 0) + (base.abri.croiseur ?? 0), 560);
  assert.equal(base.vaisseaux.recycleur, 4);
  assert.deepEqual(colonie.vaisseaux, { cargo: 10 }, 'les cargos restent pour les envois entre planètes');
  assert.deepEqual([m.stats.sautsPortail, m.stats.rassemblements], [1, 1]);
  assert.ok(colonie.portailPret > m.t && base.portailPret > m.t, 'les deux portails se rechargent');

  // Niveau 1 : 1 M de capacité, les plus gros vaisseaux d'abord ; le reste attend le prochain réveil.
  const petit = essai(1);
  assert.equal(petit.vols.length, 0);
  assert.deepEqual(petit.colonie.vaisseaux, { croiseur: 34, recycleur: 3, cargo: 10 });
  assert.equal(petit.m.stats.sautsPortail, 1);

  const sans = sansPortail(() => essai(4));
  assert.equal(sans.vols.length, 1);
  assert.equal(sans.m.stats.sautsPortail, 0);
});

test('portail : face à une attaque sur sa colonie, la flotte de la base y saute à l’instant et repousse l’attaque', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const { pa, bot, base, colonie } = botEtColonie(m);
  bot.recherches.divination = 3;
  pa.vaisseaux = { chasseur: 100 };
  pa.stock.hydrogene = 1e6;
  base.vaisseaux = { croiseur: 300 };
  // 300 croiseurs valent 11,25 M : niveau 5 (16 M).
  base.batiments.portail = 5;
  colonie.batiments.portail = 5;
  const hostile = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, colonie.coord, 'attaque', { chasseur: 100 })))!;
  penser(m, bot, false);
  assert.equal(flottesDe(m, bot, 'stationnement').length, 0, 'aucun vol : le renfort est déjà sur place');
  assert.equal(colonie.vaisseaux.croiseur, 300, 'en position sur la colonie');
  assert.deepEqual([m.stats.renforts, m.stats.sautsPortail], [1, 1]);
  avancerJusqua(m, hostile.arrivee);
  assert.ok((colonie.vaisseaux.croiseur ?? 0) > 250, 'la colonie a repoussé l’attaque');
  assert.equal(m.stats.pillage, 0);
});

test('portail : ce qui manque à une recherche arrive par le portail, sans cargo, et la recherche démarre au réveil suivant', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const { bot, base, colonie } = botEtColonie(m);
  for (const id of IDS_RECHERCHES) bot.recherches[id] = 7;
  bot.recherches.astrophysique = 20;
  Object.assign(base.batiments, { mineMetal: 24, laboratoire: 12, portail: 6 });
  recalculer(m, base);
  base.stock = res();
  colonie.batiments.portail = 6;
  colonie.stock = res(1e7, 1e7, 1e7);
  penser(m, bot, false);
  assert.equal(flottesDe(m, bot, 'transport').length, 0, 'aucun transport');
  assert.equal(m.stats.sautsPortail, 1);
  assert.ok(base.stock.metal + base.stock.cristal > 0, 'les ressources sont arrivées');
  penser(m, bot, false);
  assert.notEqual(bot.recherche, null, 'la recherche est lancée');
});

test('portail : un bot qui a deux planètes développées y met un portail en chantier ; avec une seule, non', () => {
  const essai = (minesColonie: number) => {
    const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
    const { bot, base, colonie } = botEtColonie(m, 'mineur');
    Object.assign(bot.recherches, { propulsion: 7, energie: 6 });
    for (const [p, mines] of [
      [base, 22],
      [colonie, minesColonie],
    ] as const) {
      // Tout le reste est à niveau : il ne reste que les mines et le portail à monter.
      Object.assign(p.batiments, {
        mineMetal: mines,
        mineCristal: mines,
        extracteurH: mines,
        fermeHydroponique: mines,
        comptoir: mines,
        centraleSolaire: 40,
        usineRobotique: 10,
        chantierSpatial: 8,
        laboratoire: 10,
        caserne: 8,
        tourArcanes: 10,
        centreEspionnage: 5,
        generateurBouclier: 3,
        domeBouclier: 3,
      });
      recalculer(m, p);
      p.stock = res(1e9, 1e9, 1e9);
    }
    bot.credits = 1e9;
    penser(m, bot, false);
    return [niveauxPrevus(base).portail, niveauxPrevus(colonie).portail];
  };
  const [surBase, surColonie] = essai(22);
  assert.ok(surBase >= 2 && surColonie >= 2, `mines 22 : niveau 2 visé sur chacune (${surBase}, ${surColonie})`);
  assert.deepEqual(essai(12), [0, 0], 'un portail seul ne sert à rien');
  assert.deepEqual(
    sansPortail(() => essai(22)),
    [0, 0],
  );
});
