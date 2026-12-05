/** Jugement des bots : essais par moitié, traits, mémoire, composition adaptative, combats simulés, rivaux, objectif. */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS, DEFENSES, MISSILES, VAISSEAUX, res, type IdVaisseau } from '../src/contenu.ts';
import { pointsApprox } from '../src/classement.ts';
import { puissance } from '../src/combat.ts';
import { envoyerFlotte, type Resultat } from '../src/commandes.ts';
import { sommeCouts, total } from '../src/economie.ts';
import { creerJoueur, creerPlanete, emplacementLibre, installerPlanetePrincipale } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { adapter, avantage } from '../src/bots/adaptation.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { noterAdverses, noterRival, rancune } from '../src/bots/memoire.ts';
import { CORRUPTEUR_SANS_MAGIE, PROFILS, traitsDuBot, type IdProfil } from '../src/bots/profils.ts';
import { IA, actif, type Comportement } from '../src/bots/reglages.ts';
import { HEURE, JOUR } from '../src/temps.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Planete, Vaisseaux } from '../src/types.ts';

// Ces tests portent sur chaque comportement, qu'il soit ou non en service dans le jeu : ils les mettent tous en service.
for (const c of Object.keys(IA.comportements) as Comportement[]) IA.comportements[c] = true;

function mondeVide(): Monde {
  return creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
}

/** Un bot installé à cinq systèmes de la planète du joueur (n° 0), tous deux hors de la protection des débutants. */
function botPres(m: Monde, profil: IdProfil = 'raideur'): { pa: Planete; bot: Joueur; pb: Planete } {
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 1000;
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = profil;
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 6;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const pb = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Base');
  pb.stock = res(0, 0, 1e7);
  return { pa, bot, pb };
}

function idFlotte(r: Resultat): number {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return r.id;
}

function flottesDe(m: Monde, j: Joueur, mission: string) {
  return [...m.flottes.values()].filter((f) => f.proprietaire === j.id && f.mission === mission);
}

/** Le bot a espionné cette planète à l'instant : il en voit tout. */
function rapporter(m: Monde, bot: Joueur, p: Planete): void {
  bot.rapports.set(p.id, {
    t: m.t,
    planete: p.id,
    proprietaire: p.proprietaire,
    detail: 5,
    ressources: { ...p.stock },
    vaisseaux: { ...p.vaisseaux },
    defenses: { ...p.defenses },
    agents: {},
  });
}

/** Le plus petit nombre de ces vaisseaux dont la force estimée vaut ce multiple de celle de l'adversaire. */
function forceDe(j: Joueur, id: keyof typeof VAISSEAUX, facteur: number, adverses: Vaisseaux, defenses = {}): number {
  return Math.ceil((facteur * puissance(j, adverses, defenses)) / puissance(j, { [id]: 1 }));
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

test('les points se calculent sans rien allouer, et valent exactement la somme des coûts des unités', () => {
  const m = creerUnivers({ nbBots: 30, graine: 5, avecJoueur: false, vitesseEco: 1, vitesseFlotte: 2 });
  avancerJusqua(m, 5 * JOUR);
  let unites = 0;
  for (const j of m.joueurs) {
    let attendu = 0;
    for (const id of j.planetes) {
      const p = m.planetes[id];
      attendu +=
        total(sommeCouts(p.vaisseaux, VAISSEAUX)) +
        total(sommeCouts(p.abri, VAISSEAUX)) +
        total(sommeCouts(p.defenses, DEFENSES)) +
        total(sommeCouts(p.agents, AGENTS)) +
        total(sommeCouts(p.missiles, MISSILES));
    }
    unites += attendu;
    assert.equal(pointsApprox(m, j), j.pointsInvestis + attendu / 1000);
  }
  assert.ok(unites > 0, 'des unités ont été construites');
});

test('essai : le comportement essayé n’est donné qu’aux bots de numéro impair, quel que soit son réglage', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 4, graine: 5, avecJoueur: false, essai: 'simulation' });
  assert.deepEqual(
    m.joueurs.map((j) => actif(m, j, 'simulation')),
    [false, true, false, true],
  );
  sans('simulation', () => assert.equal(actif(m, m.joueurs[1], 'simulation'), true, 'l’essai passe avant le réglage'));
  // Les autres comportements suivent leur réglage, pour tous.
  assert.ok(m.joueurs.every((j) => actif(m, j, 'rancune')));
  sans('rancune', () => assert.ok(m.joueurs.every((j) => !actif(m, j, 'rancune'))));
});

test('traits : trois déclinaisons de la compétence, propres à chaque bot, stables d’un chargement à l’autre', () => {
  const t = traitsDuBot(0.6, 0.3, 42, 7);
  assert.deepEqual(traitsDuBot(0.6, 0.3, 42, 7), t, 'même tirage pour la même graine et le même joueur');
  assert.notDeepEqual(traitsDuBot(0.6, 0.3, 42, 8), t);
  assert.ok(new Set([t.economie, t.militaire, t.vigilance]).size === 3, 'les trois traits diffèrent');
  let somme = 0;
  for (let j = 0; j < 2000; j++) {
    const x = traitsDuBot(0.6, 0.3, 42, j);
    for (const v of [x.economie, x.militaire, x.vigilance]) {
      assert.ok(v >= 0.3 - 1e-9 && v <= 0.9 + 1e-9);
      somme += v;
    }
  }
  assert.ok(Math.abs(somme / 6000 - 0.6) < 0.01, 'en moyenne, la compétence');
  assert.deepEqual(traitsDuBot(0.95, 0.3, 42, 3).economie <= 1, true, 'bornés à 1');
  assert.deepEqual(traitsDuBot(0.6, 0, 42, 7), { economie: 0.6, militaire: 0.6, vigilance: 0.6 }, 'sans écart : sa compétence');
});

test('mémoire des unités adverses : une moyenne glissante des parts en valeur, une grosse planète ne compte pas plus qu’une petite', () => {
  const m = mondeVide();
  const bot = creerBot(m, new Set()).bot!;
  noterAdverses(bot, {}, { tourelle: 10 });
  assert.ok(Math.abs(bot.adverses.tourelle! - IA.oubliAdverses) < 1e-12);
  noterAdverses(bot, {}, { tourelle: 100_000 });
  const apresDeux = bot.adverses.tourelle!;
  assert.ok(Math.abs(apresDeux - (IA.oubliAdverses * (1 - IA.oubliAdverses) + IA.oubliAdverses)) < 1e-12, 'même poids, quelle que soit la taille');
  noterAdverses(bot, {}, {});
  assert.equal(bot.adverses.tourelle, apresDeux, 'une planète sans rien n’apprend rien');
  for (let i = 0; i < 200; i++) noterAdverses(bot, { croiseur: 5 }, {});
  assert.equal(bot.adverses.tourelle, undefined, 'ce qu’il ne voit plus s’oublie');
  assert.ok(Math.abs(bot.adverses.croiseur! - 1) < 1e-6, 'les parts tendent vers 1 en tout');
});

test('rivaux : il retient qui l’a attaqué et ce que cela lui a coûté ; la rancune s’efface, et seuls les pires restent', () => {
  const m = mondeVide();
  const bot = creerBot(m, new Set()).bot!;
  noterRival(bot, 0, 5, 50, 1000);
  noterRival(bot, 0, 6, 60, 3000);
  noterRival(bot, IA.demiVieRancune, 5, 51, 1000);
  assert.deepEqual(
    bot.rivaux.map((r) => [r.joueur, r.planete]),
    [
      [6, 60],
      [5, 51],
    ],
    'la planète de la dernière attaque',
  );
  const r5 = bot.rivaux.find((r) => r.joueur === 5)!;
  assert.equal(r5.subi, 1500, 'la première attaque ne pèse plus que la moitié');
  assert.equal(rancune(r5, 2 * IA.demiVieRancune), 750);
  noterRival(bot, 0, 9, 90, 0);
  assert.equal(bot.rivaux.length, 2, 'une attaque qui ne coûte rien ne fait pas un rival');
  for (let k = 0; k < 10; k++) noterRival(bot, 2 * IA.demiVieRancune, 20 + k, 0, 100 + k);
  assert.equal(bot.rivaux.length, IA.rivauxMax);
  assert.ok(bot.rivaux.some((r) => r.joueur === 5), 'les plus coûteux restent');
});

test('composition adaptative : face à des tourelles, le pilonneur prend du poids ; les transporteurs gardent le leur', () => {
  const tourelles = { tourelle: 1 };
  assert.equal(avantage('chasseur', tourelles), 1, 'sans tir rapide d’aucun côté');
  assert.ok(avantage('pilonneur', tourelles) > 1.3 * avantage('croiseur', tourelles), 'le tir rapide du pilonneur compte');
  const base: Vaisseaux = { croiseur: 2, pilonneur: 2, cargo: 3 };
  const adaptee = adapter<IdVaisseau>(base, tourelles, []);
  assert.ok(adaptee.pilonneur! > adaptee.croiseur!);
  assert.equal(adaptee.cargo, 3);
  assert.ok(Math.abs(adaptee.croiseur! + adaptee.pilonneur! - 4) < 1e-9, 'la part des unités de combat ne change pas');
  assert.ok(adaptee.pilonneur! / adaptee.croiseur! <= IA.adaptationMax ** 2 + 1e-9, 'chaque poids varie au plus du facteur prévu');
  // Une mémoire mince (un seul rapport) adapte à peine.
  const mince = adapter<IdVaisseau>(base, { tourelle: IA.oubliAdverses }, []);
  assert.ok(mince.pilonneur! > 2 && mince.pilonneur! < adaptee.pilonneur!);
  assert.deepEqual(adapter<IdVaisseau>(base, {}, []), base, 'sans rien avoir vu : sa composition');
  // Il adopte la meilleure réponse, absente de sa composition, si elle surclasse nettement ses unités.
  const adopte = adapter<IdVaisseau>({ chasseur: 2, cargo: 3 }, tourelles, ['pilonneur', 'fregate']);
  assert.ok(adopte.pilonneur! > 0 && adopte.fregate === undefined);
});

test('simulation : il renonce à une cible que l’estimation rapide lui donnait (des techno-prêtres emportent chacun un vaisseau)', () => {
  const essai = () => {
    const m = mondeVide();
    const { pa, bot, pb } = botPres(m);
    pa.stock = res(5e7, 2e7);
    pa.vaisseaux = { technoPretre: 200 };
    // Peu de cargos : nombreux, ils serviraient de chair à canon aux techno-prêtres, et les croiseurs passeraient.
    pb.vaisseaux = { croiseur: forceDe(bot, 'croiseur', 2.2, pa.vaisseaux), cargo: 20 };
    rapporter(m, bot, pa);
    penser(m, bot, false);
    return { m, bot, pa, attaques: flottesDe(m, bot, 'attaque') };
  };
  const avec = essai();
  assert.equal(avec.attaques.length, 0, 'la simulation lui montre sa flotte anéantie');
  assert.equal(avec.m.stats.raidsEcartes, 1);
  assert.ok(avec.m.stats.simulations >= 1);
  const rapport = avec.bot.rapports.get(avec.pa.id)!;
  assert.ok(rapport.ecarte !== undefined && !rapport.exploite, 'le rapport est écarté, pas consommé');
  // Il n'y revient pas avec ce rapport tant que sa flotte n'a pas grossi.
  const avant = avec.m.stats.simulations;
  penser(avec.m, avec.bot, false);
  assert.equal(avec.m.stats.simulations, avant);
  // Sans simulation : la marge de son profil suffit, et la flotte part se faire détruire.
  assert.equal(sans('simulation', essai).attaques.length, 1);
});

test('simulation : il ose une cible que la marge de son profil écartait (des pilonneurs contre des tourelles)', () => {
  const essai = () => {
    const m = mondeVide();
    const { pa, bot, pb } = botPres(m);
    pa.stock = res(5e7, 2e7);
    pa.defenses = { tourelle: 200 };
    pb.vaisseaux = { pilonneur: forceDe(bot, 'pilonneur', 1.3, {}, pa.defenses), cargo: 500 };
    rapporter(m, bot, pa);
    penser(m, bot, false);
    return { m, attaques: flottesDe(m, bot, 'attaque') };
  };
  const avec = essai();
  assert.equal(avec.attaques.length, 1);
  assert.equal(avec.m.stats.raidsOses, 1);
  avancerJusqua(avec.m, avec.attaques[0].arrivee);
  assert.ok(avec.m.stats.pillage > 0, 'le raid réussit');
  assert.equal(sans('simulation', essai).attaques.length, 0, 'sans simulation : force 1,3 pour une marge de 2, il n’y va pas');
});

test('objectif : une cible trop forte reste en tête, il s’arme pour elle, y retourne quand il fait le poids, puis l’attaque', () => {
  const m = mondeVide();
  const { pa, bot, pb } = botPres(m);
  pa.stock = res(5e7, 2e7);
  pa.defenses = { canonLourd: 200 };
  const assez = forceDe(bot, 'croiseur', 1, {}, pa.defenses);
  pb.vaisseaux = { croiseur: Math.ceil(assez / 2), cargo: 500, sonde: 30 };
  rapporter(m, bot, pa);
  penser(m, bot, false);
  assert.equal(flottesDe(m, bot, 'attaque').length, 0);
  assert.equal(bot.bot!.objectif?.planete, pa.id);
  assert.equal(m.stats.objectifs, 1);
  const requis = bot.bot!.objectif!.requis;
  assert.ok(requis > puissance(bot, { croiseur: pb.vaisseaux.croiseur }), 'il lui manque de la force');

  // Sa flotte a grossi, le rapport a vieilli : il retourne voir, puis attaque.
  pb.vaisseaux.croiseur = 4 * assez;
  avancerJusqua(m, m.t + IA.rapportFrais + 60);
  for (let i = 0; i < 30 && flottesDe(m, bot, 'espionnage').length === 0; i++) penser(m, bot, false);
  const sondes = flottesDe(m, bot, 'espionnage').filter((f) => f.cible.s === pa.coord.s && f.cible.p === pa.coord.p);
  assert.equal(sondes.length, 1, 'une sonde vers son objectif');
  avancerJusqua(m, sondes[0].arrivee);
  penser(m, bot, false);
  assert.equal(flottesDe(m, bot, 'attaque').length, 1);
  assert.equal(bot.bot!.objectif, null, 'l’attaque lancée, il passe à autre chose');
  assert.equal(m.stats.objectifsAttaques, 1);
});

test('objectif : il y renonce au bout de quelques jours, ou si le comportement est coupé', () => {
  const m = mondeVide();
  const { pa, bot } = botPres(m);
  bot.bot!.objectif = { planete: pa.id, proprietaire: 0, depuis: m.t, requis: 1e9, sonde: m.t };
  penser(m, bot, false);
  assert.ok(bot.bot!.objectif);
  avancerJusqua(m, m.t + IA.objectifDuree + 1);
  penser(m, bot, false);
  assert.equal(bot.bot!.objectif, null);
  bot.bot!.objectif = { planete: pa.id, proprietaire: 0, depuis: m.t, requis: 1e9, sonde: m.t };
  sans('objectif', () => penser(m, bot, false));
  assert.equal(bot.bot!.objectif, null);
});

test('rancune : un mineur pillé retient son agresseur, garde des sondes et va le voir, lui seulement', () => {
  const essai = () => {
    const m = mondeVide();
    const { pa, bot, pb } = botPres(m, 'mineur');
    // D'autres planètes à sa portée : un mineur rancunier ne part pas pour autant en repérage général.
    const autre = creerJoueur(m, 'Autre', null, 0);
    autre.pointsInvestis = 1500;
    installerPlanetePrincipale(m, autre);
    pb.stock = res(5e6, 5e6, 1e7);
    pb.batiments.chantierSpatial = 2;
    pa.vaisseaux = { croiseur: 50, cargo: 100 };
    pa.stock.hydrogene = 1e7;
    const raid = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { croiseur: 50, cargo: 100 })))!;
    avancerJusqua(m, raid.arrivee);
    pb.vaisseaux.sonde = 20;
    for (let i = 0; i < 30; i++) penser(m, bot, false);
    return { m, bot, pa, sondes: flottesDe(m, bot, 'espionnage') };
  };
  const { m, bot, pa, sondes } = essai();
  assert.equal(bot.bot!.rivaux[0].joueur, 0);
  assert.equal(bot.bot!.rivaux[0].planete, pa.id);
  assert.ok(bot.bot!.rivaux[0].subi > 0);
  assert.ok(sondes.length >= 1, 'il sonde son rival');
  assert.ok(sondes.every((f) => f.cible.s === pa.coord.s && f.cible.p === pa.coord.p), 'et personne d’autre');
  assert.equal(m.stats.sondesRivaux, sondes.length);
  assert.equal(sans('rancune', essai).sondes.length, 0, 'sans rancune, un mineur ne sonde pas');
});

test('repérage : il regarde tout un système, et y trouve en un réveil plusieurs planètes à sonder', () => {
  const essai = () => {
    const m = mondeVide();
    const { bot, pb } = botPres(m);
    pb.vaisseaux = { sonde: 60 };
    const voisin = creerJoueur(m, 'Voisin', null, 0);
    voisin.pointsInvestis = 1500;
    const s = pb.coord.s + 2;
    for (let k = 0; k < 6; k++) creerPlanete(m, voisin, emplacementLibre(m, m.rng, { g: pb.coord.g, sMin: s, sMax: s })!, `V${k}`);
    // Jusqu'au réveil où ce système sort au tirage.
    let vers: number[] = [];
    for (let i = 0; i < 60 && vers.length === 0; i++) {
      const avant = new Set(m.flottes.keys());
      penser(m, bot, false);
      vers = [...m.flottes.values()].filter((f) => !avant.has(f.id) && f.mission === 'espionnage' && f.cible.s === s).map((f) => f.cible.p);
    }
    return vers.length;
  };
  assert.ok(essai() >= 3, 'plusieurs planètes du même système en un réveil');
  assert.ok(sans('reperage', essai) <= 2, 'avant : une planète tirée au hasard par système');
});

test('défense : il tient sa planète quand la simulation lui donne l’attaquant battu, même si l’estimation rapide dit le contraire', () => {
  const essai = () => {
    const m = mondeVide();
    const { pa, bot, pb } = botPres(m);
    bot.recherches.divination = 3;
    pb.vaisseaux = { technoPretre: 200 };
    pa.vaisseaux = { croiseur: forceDe(bot, 'croiseur', 2.2, pb.vaisseaux) };
    pa.stock.hydrogene = 1e7;
    const hostile = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { ...pa.vaisseaux })))!;
    penser(m, bot, false);
    const tenue = (pb.vaisseaux.technoPretre ?? 0) === 200;
    avancerJusqua(m, hostile.arrivee);
    return { m, tenue };
  };
  const avec = essai();
  assert.ok(avec.tenue, 'les techno-prêtres restent en position');
  assert.equal(avec.m.stats.defensesTenues, 1);
  assert.equal(avec.m.stats.pillage, 0, 'l’attaque est repoussée');
  const avant = sans('defense', essai);
  assert.ok(!avant.tenue, 'sans simulation : deux fois moins fort sur le papier, il met tout à l’abri');
  assert.equal(avant.m.stats.defensesTenues, 0);
});

test('un univers entier tourne avec tous les comportements, puis sans aucun', () => {
  const reglageDeDepart = { ...IA.comportements };
  for (const c of Object.keys(IA.comportements) as Comportement[]) IA.comportements[c] = true;
  const partie = () => {
    const m = creerUnivers({ nbBots: 60, graine: 9, avecJoueur: false, vitesseEco: 1, vitesseFlotte: 2, galaxies: 1, systemes: 60 });
    avancerJusqua(m, 12 * JOUR);
    return m;
  };
  const avec = partie().stats;
  Object.assign(IA.comportements, reglageDeDepart);
  assert.ok(avec.combats > 0 && avec.simulations > 0);
  const comportements = Object.keys(IA.comportements) as Comportement[];
  const reglage = { ...IA.comportements };
  for (const c of comportements) IA.comportements[c] = false;
  // Sans conquérants : leurs invasions (et les libérations qu'elles provoquent) simulent des combats, et c'est
  // leur profil, pas un comportement. Avec cinq créneaux de flotte dès le départ, ils envahissent avant le jour 12.
  const partConquerant = PROFILS.conquerant.part;
  PROFILS.conquerant.part = 0;
  try {
    const monde = partie();
    const sansRien = monde.stats;
    assert.deepEqual(
      [sansRien.simulations, sansRien.raidsEcartes, sansRien.raidsOses, sansRien.sondesRivaux],
      [0, 0, 0, 0],
      'coupés, les nouveaux comportements ne laissent aucune trace',
    );
    // L'objectif reste en service pour les chasseurs de reliques : c'est leur profil, pas un comportement.
    assert.ok(monde.joueurs.every((j) => !j.bot?.objectif || j.bot.profil === 'chasseur'), 'seuls les chasseurs de reliques gardent un objectif');
  } finally {
    Object.assign(IA.comportements, reglage);
    PROFILS.conquerant.part = partConquerant;
  }
  assert.ok(HEURE > 0);
});

test('prudence : un profil paisible n’ose pas sous la marge de son profil ; sans elle, la simulation l’y autorise', () => {
  const essai = () => {
    const m = mondeVide();
    const { pa, bot, pb } = botPres(m, 'corrupteur');
    pa.stock = res(5e7, 2e7);
    pa.defenses = { tourelle: 200 };
    pb.vaisseaux = { pilonneur: forceDe(bot, 'pilonneur', 1.3, {}, pa.defenses), cargo: 500 };
    rapporter(m, bot, pa);
    penser(m, bot, false);
    return { m, attaques: flottesDe(m, bot, 'attaque') };
  };
  const prudent = essai();
  assert.equal(prudent.attaques.length, 0, 'force 1,3 pour une marge de 6 : il n’y va pas');
  assert.equal(prudent.m.stats.raidsOses, 0);
  const audacieux = sans('prudence', essai);
  assert.equal(audacieux.attaques.length, 1);
  assert.equal(audacieux.m.stats.raidsOses, 1);
});

test('corrupteurs : leur défense magique reste en position quand le reste se met à l’abri ; sans elle, tout part à l’abri', () => {
  const essai = () => {
    const m = mondeVide();
    const { bot, pb } = botPres(m, 'corrupteur');
    const lanceurs = { envouteur: 4, exorciste: 5, kamikaze: 6, technoPretre: 7 };
    pb.vaisseaux = { cargo: 2, infanterie: 30, maitreMagicien: 2, ...lanceurs };
    // Avant une longue absence.
    penser(m, bot, true);
    return { enPosition: { ...pb.vaisseaux }, lanceurs };
  };
  const avec = essai();
  assert.deepEqual(avec.enPosition, avec.lanceurs);
  assert.deepEqual(sans('magieCorrupteur', essai).enPosition, {}, 'le corrupteur d’avant met ses lanceurs de sorts à l’abri avec le reste');
  assert.ok(PROFILS.corrupteur.partMagie > 0 && CORRUPTEUR_SANS_MAGIE.partMagie === 0);
  // Ses lanceurs de sorts sont passés de sa garnison à sa défense magique.
  for (const id of Object.keys(PROFILS.corrupteur.magie)) assert.ok(!(id in PROFILS.corrupteur.garnison), id);
});
