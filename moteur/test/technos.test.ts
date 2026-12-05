/**
 * Technologies du 3 décembre 2026 : Réseau de laboratoires, Cryptographie, Postcombustion et Fortification.
 */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDS_RECHERCHES, RECHERCHES, REGLES, TECHNOS, VAISSEAUX, res, type IdRecherche } from '../src/contenu.ts';
import { envoyerFlotte, lancerRecherche, type Resultat } from '../src/commandes.ts';
import { coutNiveau, dureeRecherche, forceHackers, laboratoireEffectif, reconstructionDefenses, recalculer, tresor } from '../src/economie.ts';
import { vitesseFlotte } from '../src/galaxie.ts';
import { creerJoueur, creerPlanete, emplacementLibre, installerPlanetePrincipale } from '../src/monde.ts';
import { deserialiser, serialiser } from '../src/sauvegarde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { simulerCombat, type TechCombat } from '../src/simulateur.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { IA, type Comportement } from '../src/bots/reglages.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Planete } from '../src/types.ts';

IA.comportements.traits = false;

const NOUVELLES: IdRecherche[] = ['reseauLaboratoires', 'cryptographie', 'postcombustion', 'fortification'];

function mondeVide(): Monde {
  return creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
}

function cible(m: Monde): Joueur {
  const b = creerJoueur(m, 'Cible', null, 0);
  b.pointsInvestis = 10_000;
  return b;
}

function idFlotte(r: Resultat): number {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return r.id;
}

// ── Réseau de laboratoires ───────────────────────────────────────────────────

test('réseau de laboratoires : chaque niveau ajoute le meilleur des autres laboratoires', () => {
  const planetes = [
    { id: 1, batiments: { laboratoire: 10 } },
    { id: 2, batiments: { laboratoire: 4 } },
    { id: 3, batiments: { laboratoire: 6 } },
    { id: 4, batiments: { laboratoire: 0 } },
  ];
  assert.equal(laboratoireEffectif(planetes, 1, 0), 10, 'sans la recherche : le sien seul');
  assert.equal(laboratoireEffectif(planetes, 1, 1), 16, 'niveau 1 : le meilleur des autres');
  assert.equal(laboratoireEffectif(planetes, 1, 2), 20);
  assert.equal(laboratoireEffectif(planetes, 1, 5), 20, 'pas plus que de laboratoires');
  assert.equal(laboratoireEffectif(planetes, 2, 1), 14, 'depuis une colonie : le sien, plus le meilleur des autres');
});

test('réseau de laboratoires : la recherche lancée dure moins', () => {
  const duree = (reseau: number): number => {
    const m = mondeVide();
    const j = m.joueurs[0];
    const p = m.planetes[0];
    p.batiments.laboratoire = 8;
    const colonie = creerPlanete(m, j, emplacementLibre(m, m.rng)!, 'Colonie');
    colonie.batiments.laboratoire = 4;
    j.recherches.reseauLaboratoires = reseau;
    p.stock = res(1e6, 1e6, 1e6);
    j.credits = 1e6;
    assert.ok(lancerRecherche(m, 0, p.id, 'energie').ok);
    return j.recherche!.fin - m.t;
  };
  const m = mondeVide();
  const cout = coutNiveau(RECHERCHES.energie, 1);
  assert.equal(duree(0), dureeRecherche(m, cout, 8));
  assert.equal(duree(1), dureeRecherche(m, cout, 12));
  assert.ok(duree(1) < duree(0));
});

// ── Cryptographie ────────────────────────────────────────────────────────────

/** Une sonde attaque la cible : seul le duel de hackers compte. */
function duel(hackersA: number, cryptoA: number, hackersD: number, cryptoD: number): { m: Monde; ja: Joueur; b: Joueur } {
  const m = mondeVide();
  const ja = m.joueurs[0];
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { sonde: 1 };
  pa.stock.hydrogene = 1e4;
  pa.agents = { hacker: hackersA };
  pb.agents = { hacker: hackersD };
  ja.recherches.cryptographie = cryptoA;
  b.recherches.cryptographie = cryptoD;
  b.credits = 40_000;
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { sonde: 1 })))!;
  avancerJusqua(m, f.arrivee);
  return { m, ja, b };
}

test('cryptographie : moins nombreux mais plus forts, les hackers piratent', () => {
  // 10 × 1,20 = 12 contre 11.
  const { m, ja, b } = duel(10, 4, 11, 0);
  const rapport = ja.messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat');
  const p = rapport.piratage!;
  assert.deepEqual([p.hackersAttaquant, p.hackersDefenseur], [10, 11], 'le rapport garde les nombres');
  assert.ok(Math.abs(p.forceAttaquant! - 12) < 1e-9 && p.forceDefenseur === 11, 'et donne les forces');
  assert.ok(p.credits >= 30_000, 'les crédits sont virés');
  assert.ok(tresor(m, b) < 15_000);
  assert.ok(Math.abs(forceHackers(m, ja) - 12) < 1e-9);
});

test('cryptographie : elle défend aussi', () => {
  // 12 contre 10 × 1,25 = 12,5.
  const { m, b } = duel(12, 0, 10, 5);
  const rapport = b.messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.piratage?.credits === 0);
  assert.ok(tresor(m, b) >= 40_000);
});

test('cryptographie : sans elle, le rapport ne porte que les nombres', () => {
  const { ja } = duel(10, 0, 9, 0);
  const rapport = ja.messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.piratage);
  assert.equal(rapport.piratage.forceAttaquant, undefined);
  assert.ok(rapport.piratage.credits > 0);
});

test('cryptographie : le simulateur compare les forces', () => {
  const zero: TechCombat = { armement: 0, bouclier: 0, blindage: 0, entrainementMystique: 0, arcanes: 0, soutes: 0, cryptographie: 0 };
  const simuler = (cryptoA: number, cryptoD: number): number =>
    simulerCombat({
      attaquant: { tech: { ...zero, cryptographie: cryptoA }, vaisseaux: { chasseur: 10 }, hackers: 10, munitions: false },
      defenseur: { tech: { ...zero, cryptographie: cryptoD }, vaisseaux: {}, defenses: {}, dome: 0, ressources: res(0, 0, 0, { credits: 1000 }), hackers: 11 },
      simulations: 1,
    }).pirates;
  assert.equal(simuler(0, 0), 0);
  assert.equal(simuler(4, 0), Math.floor(1000 * REGLES.tauxPiratage));
  assert.equal(simuler(4, 4), 0);
});

// ── Postcombustion ───────────────────────────────────────────────────────────

test('postcombustion : elle accélère les vaisseaux lents, pas les autres', () => {
  const j = (postcombustion: number, propulsion = 0) => ({ recherches: { ...mondeVide().joueurs[0].recherches, postcombustion, propulsion } });
  assert.ok(VAISSEAUX.cargo.vitesse < TECHNOS.vitesseLente && VAISSEAUX.chasseur.vitesse >= TECHNOS.vitesseLente);
  assert.equal(vitesseFlotte({ cargo: 1 }, j(0)), VAISSEAUX.cargo.vitesse);
  assert.ok(Math.abs(vitesseFlotte({ cargo: 1 }, j(2)) - VAISSEAUX.cargo.vitesse * 1.1) < 1e-6, '+5 % par niveau');
  assert.equal(vitesseFlotte({ chasseur: 1 }, j(10)), VAISSEAUX.chasseur.vitesse, 'un vaisseau rapide ne change pas');
  // Une flotte va au pas de son vaisseau le plus lent une fois la Postcombustion comptée.
  assert.ok(Math.abs(vitesseFlotte({ cargo: 1, chasseur: 5 }, j(4)) - VAISSEAUX.cargo.vitesse * 1.2) < 1e-6);
  assert.equal(vitesseFlotte({ lancier: 1, fregate: 1 }, j(10)), VAISSEAUX.fregate.vitesse, 'le lancier, accéléré, dépasse la frégate : elle fait la vitesse');
  // Elle se cumule avec la Propulsion.
  assert.ok(Math.abs(vitesseFlotte({ cargo: 1 }, j(2, 3)) - VAISSEAUX.cargo.vitesse * 1.1 * (1 + 3 * REGLES.bonusParNiveauTech)) < 1e-6);
});

// ── Fortification ────────────────────────────────────────────────────────────

test('fortification : la part remise en état monte de 2 points par niveau, jusqu’à 90 %', () => {
  const j = (fortification: number) => ({ recherches: { ...mondeVide().joueurs[0].recherches, fortification } });
  assert.equal(reconstructionDefenses(j(0)), REGLES.reconstructionDefenses);
  assert.ok(Math.abs(reconstructionDefenses(j(5)) - (REGLES.reconstructionDefenses + 5 * TECHNOS.bonusFortification)) < 1e-9);
  assert.equal(reconstructionDefenses(j(40)), TECHNOS.reconstructionMax);
});

test('fortification : après un combat perdu, davantage de défenses sont remises en état', () => {
  const remises = (fortification: number): number => {
    const m = mondeVide();
    const pa = m.planetes[0];
    const b = cible(m);
    const pb = installerPlanetePrincipale(m, b)!;
    b.recherches.fortification = fortification;
    pa.vaisseaux = { croiseur: 400 };
    pa.stock.hydrogene = 1e7;
    pb.defenses = { tourelle: 1000 };
    const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { croiseur: 400 })))!;
    avancerJusqua(m, f.arrivee);
    const rapport = m.joueurs[0].messages.find((x) => x.type === 'combat');
    assert.ok(rapport?.type === 'combat' && rapport.vainqueur === 'attaquant', 'les défenses sont rasées');
    return pb.defenses.tourelle ?? 0;
  };
  const sans = remises(0);
  const avec = remises(10);
  assert.ok(Math.abs(sans - 1000 * REGLES.reconstructionDefenses) <= 1, `sans : ${sans}`);
  assert.ok(Math.abs(avec - 900) <= 1, `avec Fortification 10 : ${avec}`);
});

// ── Sauvegarde ───────────────────────────────────────────────────────────────

test('une sauvegarde de version 34 reçoit les quatre recherches à zéro', () => {
  const m = creerUnivers({ nbBots: 20, graine: 11, avecJoueur: true, vitesseEco: 0.5, vitesseFlotte: 1 });
  const s = JSON.parse(serialiser(m, 0));
  s.version = 34;
  for (const j of s.monde.joueurs) for (const id of NOUVELLES) delete j.recherches[id];
  const migre = deserialiser(JSON.stringify(s)).monde;
  for (const id of NOUVELLES) assert.equal(migre.joueurs[3].recherches[id], 0, id);
});

// ── Bots ─────────────────────────────────────────────────────────────────────

/** Coupe des comportements le temps d'un test. */
function sans<T>(comportements: readonly Comportement[], f: () => T): T {
  const avant = comportements.map((c) => IA.comportements[c]);
  for (const c of comportements) IA.comportements[c] = false;
  try {
    return f();
  } finally {
    comportements.forEach((c, i) => (IA.comportements[c] = avant[i]));
  }
}

/** Un bot installé (mines 30, une colonie) dont toutes les recherches d'avant sont faites : il ne lui reste que les nouvelles. */
function botInstalle(): { m: Monde; bot: Joueur; base: Planete; colonie: Planete } {
  const m = mondeVide();
  const pa = m.planetes[0];
  const bot = creerBot(m, new Set());
  bot.bot!.profil = 'tortue';
  bot.bot!.competence = 0.9;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const base = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Base');
  const colonie = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: base.coord.g, sMin: base.coord.s + 1, sMax: base.coord.s + 2 })!, 'Colonie');
  for (const p of [base, colonie]) {
    Object.assign(p.batiments, { mineMetal: 30, mineCristal: 28, centraleSolaire: 38, usineRobotique: 10 });
    recalculer(m, p);
    p.stock = res(1e10, 1e10, 1e10);
  }
  base.batiments.laboratoire = 14;
  for (const id of IDS_RECHERCHES) bot.recherches[id] = NOUVELLES.includes(id) ? 0 : 30;
  bot.credits = 1e10;
  return { m, bot, base, colonie };
}

test('bots : ils visent les quatre recherches, et aucune une fois les interrupteurs coupés', () => {
  const { m, bot } = botInstalle();
  penser(m, bot, false);
  const visees = [bot.recherche?.id, ...bot.fileRecherches.map((r) => r.id)].filter((id): id is IdRecherche => id !== undefined);
  assert.ok(visees.length > 0 && visees.every((id) => NOUVELLES.includes(id)), `recherches lancées : ${visees.join(', ')}`);
  const coupees = sans(NOUVELLES as Comportement[], () => {
    const s = botInstalle();
    penser(s.m, s.bot, false);
    return [s.bot.recherche?.id, ...s.bot.fileRecherches.map((r) => r.id)].filter((id) => id !== undefined);
  });
  assert.deepEqual(coupees, [], 'interrupteurs coupés : rien à chercher');
});

test('bots : avec le réseau, une colonie bâtit son laboratoire', () => {
  const vise = (p: Planete): boolean => p.construction?.batiment === 'laboratoire' || p.fileBatiments.some((b) => b === 'laboratoire');
  const sansReseau = botInstalle();
  penser(sansReseau.m, sansReseau.bot, false);
  assert.ok(!vise(sansReseau.colonie), 'sans le réseau : pas de laboratoire sur la colonie');
  const { m, bot, colonie } = botInstalle();
  bot.recherches.reseauLaboratoires = 1;
  // Rien d'autre à bâtir que le laboratoire sur cette colonie déjà équipée.
  Object.assign(colonie.batiments, { fabriqueMoleculaire: 3, chantierSpatial: 12, comptoir: 30, extracteurH: 26, fermeHydroponique: 26, centraleFusion: 26 });
  recalculer(m, colonie);
  for (let i = 0; i < 8 && !vise(colonie) && colonie.batiments.laboratoire === 0; i++) {
    penser(m, bot, false);
    avancerJusqua(m, m.t + 3600);
  }
  assert.ok(vise(colonie) || colonie.batiments.laboratoire > 0, `construction : ${colonie.construction?.batiment}, file : ${colonie.fileBatiments.join(', ')}`);
});

test('bots : sans `annexesColonies`, le laboratoire d’une colonie du réseau n’y amène ni centre d’espionnage ni générateur', () => {
  const batis = (): Set<string> => {
    const { m, bot, colonie } = botInstalle();
    bot.recherches.reseauLaboratoires = 1;
    Object.assign(colonie.batiments, { laboratoire: 10, fabriqueMoleculaire: 3, chantierSpatial: 12, comptoir: 30, extracteurH: 26, fermeHydroponique: 26, centraleFusion: 26 });
    recalculer(m, colonie);
    const vus = new Set<string>();
    for (let i = 0; i < 12; i++) {
      penser(m, bot, false);
      if (colonie.construction) vus.add(colonie.construction.batiment);
      for (const b of colonie.fileBatiments) vus.add(b);
      avancerJusqua(m, m.t + 3600);
    }
    return vus;
  };
  const coupe = sans(['annexesColonies'], batis);
  const reglage = IA.comportements.annexesColonies;
  IA.comportements.annexesColonies = true;
  let avec: Set<string>;
  try {
    avec = batis();
  } finally {
    IA.comportements.annexesColonies = reglage;
  }
  assert.ok(avec.has('centreEspionnage'), `avec les annexes : ${[...avec].join(', ')}`);
  assert.ok(!coupe.has('centreEspionnage') && !coupe.has('generateurBouclier'), `annexes coupées : ${[...coupe].join(', ')}`);
});

test('bots : pas plus de `IA.hackersParJour` hackers commandés par jour, quel que soit leur trésor', () => {
  const hackers = (p: Planete): number => (p.agents.hacker ?? 0) + p.fileEspionnage.filter((l) => l.unite === 'hacker').reduce((n, l) => n + l.restant, 0);
  // Un centre et une fabrique moléculaire assez hauts pour que la file d'un jour ne soit pas la limite.
  const { m, bot, base } = botInstalle();
  Object.assign(base.batiments, { centreEspionnage: 5, fabriqueMoleculaire: 12 });
  recalculer(m, base);
  penser(m, bot, false);
  assert.equal(hackers(base), IA.hackersParJour, 'premier jour : le quota entier');
  assert.equal(bot.bot!.quotaHackers?.reste, 0);
  // Une demi-journée plus tard, la moitié du quota s'est reconstituée.
  avancerJusqua(m, m.t + 43_200);
  penser(m, bot, false);
  assert.equal(hackers(base), 1.5 * IA.hackersParJour, 'une demi-journée après');
  // Interrupteur coupé : plus de quota.
  const libre = sans(['fileHackers'], () => {
    const s = botInstalle();
    Object.assign(s.base.batiments, { centreEspionnage: 5, fabriqueMoleculaire: 12 });
    recalculer(s.m, s.base);
    penser(s.m, s.bot, false);
    return hackers(s.base);
  });
  assert.ok(libre > IA.hackersParJour, `sans le quota : ${libre}`);
});
