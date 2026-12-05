import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avancerJusqua } from '../src/simulation.ts';
import { deserialiser, reprendrePartie, serialiser, VERSION_SAUVEGARDE, versDonnees } from '../src/sauvegarde.ts';
import { creerUnivers } from '../src/univers.ts';
import { JOUR } from '../src/temps.ts';
import type { Monde } from '../src/types.ts';

const OPTIONS = { nbBots: 200, graine: 11, avecJoueur: true, etalementArriveesJours: 1, vitesseEco: 0.5, vitesseFlotte: 1 };

const etat = (m: Monde): string => JSON.stringify(versDonnees(m));

test('sauvegarder puis recharger ne change rien à la suite de la partie', () => {
  const continu = creerUnivers(OPTIONS);
  avancerJusqua(continu, 6 * JOUR);

  const interrompu = creerUnivers(OPTIONS);
  avancerJusqua(interrompu, 3 * JOUR);
  assert.ok(interrompu.flottes.size > 0 || interrompu.stats.combats > 0, 'la partie doit être en mouvement');
  const recharge = deserialiser(serialiser(interrompu, 0)).monde;
  avancerJusqua(recharge, 6 * JOUR);

  // Comparaison de l'état complet : générateurs, file d'événements, mémoires des bots…
  assert.equal(etat(recharge), etat(continu));
});

test('reprendre une partie rattrape le temps réel écoulé depuis la sauvegarde', async () => {
  const m = creerUnivers(OPTIONS);
  avancerJusqua(m, 1 * JOUR);
  const origineMs = 1_700_000_000_000;
  const texte = serialiser(m, origineMs, origineMs + 1 * JOUR * 1000);

  const partie = await reprendrePartie(texte, { maintenantMs: origineMs + 2.5 * JOUR * 1000 });
  assert.equal(partie.monde.t, 2.5 * JOUR);
  assert.equal(partie.rattrape, 1.5 * JOUR);
  assert.ok(partie.monde.stats.evenements > m.stats.evenements);
});

test('une partie enregistrée en pause ne rattrape rien au-delà de sa pause', async () => {
  const m = creerUnivers(OPTIONS);
  avancerJusqua(m, 1 * JOUR);
  const origineMs = 1_700_000_000_000;
  const pauseMs = origineMs + 1 * JOUR * 1000;
  const texte = serialiser(m, origineMs, pauseMs + 3600_000, pauseMs);

  const partie = await reprendrePartie(texte, { maintenantMs: origineMs + 2.5 * JOUR * 1000 });
  assert.equal(partie.pauseMs, pauseMs);
  assert.equal(partie.monde.t, 1 * JOUR);
  assert.equal(partie.rattrape, 0);
  // Sans pause, le champ n'existe pas dans le fichier.
  assert.equal(deserialiser(serialiser(m, origineMs)).pauseMs, undefined);
  assert.ok(!serialiser(m, origineMs).includes('pauseMs'));
});

test('un fichier étranger ou d’une autre version est refusé clairement', () => {
  assert.throws(() => deserialiser('{"bonjour": 1}'), /pas une sauvegarde/);
  assert.throws(() => deserialiser('null'), /pas une sauvegarde/);
  const texte = serialiser(creerUnivers({ ...OPTIONS, nbBots: 5 }), 0).replace(`"version":${VERSION_SAUVEGARDE}`, '"version":99');
  assert.throws(() => deserialiser(texte), /version 99/);
});

test('une sauvegarde de version 3 reçoit le centre d’espionnage et les hackers', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 3;
  delete s.monde.stats.piratage;
  for (const p of s.monde.planetes) {
    delete p.agents;
    delete p.fileEspionnage;
    delete p.batiments.centreEspionnage;
  }
  for (const j of s.monde.joueurs) {
    delete j.bilan.pirate;
    delete j.bilan.pirateSubi;
    if (j.bot) delete j.bot.hackersHostiles;
  }
  const migre = deserialiser(JSON.stringify(s)).monde;
  const p = migre.planetes[0];
  assert.deepEqual(p.agents, {});
  assert.deepEqual(p.fileEspionnage, []);
  assert.equal(p.batiments.centreEspionnage, 0);
  assert.equal(migre.joueurs[0].bilan.pirate, 0);
  assert.equal(migre.joueurs.find((j) => j.bot)?.bot?.hackersHostiles, 0);
  assert.equal(migre.stats.piratage, 0);
  avancerJusqua(migre, 4 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 2 (trois ressources) reçoit les nouveautés à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  // Reconstitue l'ancien format : pas de nourriture, crédits, mana, uranium ; ni gisements, caserne ou bourse.
  const retirer = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(retirer);
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>;
      if ('metal' in o) for (const k of ['nourriture', 'credits', 'mana', 'uranium']) delete o[k];
      Object.values(o).forEach(retirer);
    }
  };
  retirer(s.monde);
  s.version = 2;
  delete s.monde.bourse;
  for (const p of s.monde.planetes) {
    delete p.gisements;
    delete p.caserne;
    for (const id of ['fermeHydroponique', 'comptoir', 'puitsMana', 'mineUranium', 'caserne', 'tourArcanes']) delete p.batiments[id];
  }
  const migre = deserialiser(JSON.stringify(s)).monde;
  const p = migre.planetes[0];
  assert.equal(p.stock.credits >= 0 && p.stock.mana, 0);
  assert.equal(p.batiments.comptoir, 0);
  assert.deepEqual(p.caserne, []);
  assert.ok(p.gisements && typeof p.gisements.mana === 'number');
  assert.ok(migre.bourse.reference.mana > 0);
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
  assert.ok(Number.isFinite(migre.planetes[0].stock.nourriture));
});

test('une sauvegarde de version 5 reçoit les recherches mystiques à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 5;
  for (const j of s.monde.joueurs) for (const id of ['arcanes', 'divination', 'entrainementMystique']) delete j.recherches[id];
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.equal(migre.joueurs[0].recherches.divination, 0);
  assert.equal(migre.joueurs[3].recherches.entrainementMystique, 0);
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 6 reçoit le réacteur et la Fission contrôlée à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 6;
  for (const j of s.monde.joueurs) delete j.recherches.fissionControlee;
  for (const p of s.monde.planetes) delete p.batiments.reacteurFission;
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.equal(migre.joueurs[0].recherches.fissionControlee, 0);
  assert.equal(migre.planetes[0].batiments.reacteurFission, 0);
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 7 reçoit l’abri, les missiles et le bouclier anti-nucléaire', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 7;
  delete s.monde.stats.frappes;
  for (const j of s.monde.joueurs) delete j.recherches.ogives;
  for (const p of s.monde.planetes) {
    for (const k of ['abri', 'abriParDefaut', 'missiles', 'bouclierNucleaire']) delete p[k];
    delete p.batiments.siloMissiles;
    delete p.batiments.generateurBouclier;
  }
  const migre = deserialiser(JSON.stringify(s)).monde;
  const p = migre.planetes[0];
  assert.deepEqual([p.abri, p.abriParDefaut, p.missiles], [{}, false, {}]);
  assert.equal(p.bouclierNucleaire.valeur, 0);
  assert.equal(p.batiments.generateurBouclier, 0);
  assert.equal(migre.joueurs[0].recherches.ogives, 0);
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 9 reçoit une file de construction vide', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 9;
  for (const p of s.monde.planetes) {
    delete p.fileBatiments;
    delete p.repriseFile;
  }
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.ok(migre.planetes.every((p) => Array.isArray(p.fileBatiments) && p.fileBatiments.length === 0 && p.repriseFile === null));
  avancerJusqua(migre, 3 * JOUR);
});

test('une sauvegarde de version 11 reçoit l’Ingénierie des soutes et les dômes à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 11;
  for (const j of s.monde.joueurs) delete j.recherches.soutes;
  for (const p of s.monde.planetes) delete p.batiments.domeBouclier;
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.ok(migre.joueurs.every((j) => j.recherches.soutes === 0));
  assert.ok(migre.planetes.every((p) => p.batiments.domeBouclier === 0));
  avancerJusqua(migre, 3 * JOUR);
});

test('une sauvegarde de version 16 reçoit les nouveaux compteurs, à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 16;
  for (const k of ['raidsAvecTroupes', 'troupesEngagees', 'martyrs', 'colonisationsGisement']) delete s.monde.stats[k];
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.deepEqual(
    [migre.stats.raidsAvecTroupes, migre.stats.troupesEngagees, migre.stats.martyrs, migre.stats.colonisationsGisement],
    [0, 0, 0, 0],
  );
  avancerJusqua(migre, 2 * JOUR);
  assert.ok(Number.isFinite(migre.stats.colonisationsGisement));
});

test('une sauvegarde de version 17 reçoit les compteurs des missiles, de la magie et de la bourse, à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 17;
  const anciens = ['missilesTires', 'valeurMissilesTires', 'missilesArretes', 'valeurDetruiteParMissiles', 'combatsMagiques', 'valeurConvertie'];
  for (const k of [...anciens, 'tuesParKamikazes', 'sortsAnnules', 'echanges', 'commissions']) delete s.monde.stats[k];
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.deepEqual(
    anciens.map((k) => migre.stats[k as keyof typeof migre.stats]),
    anciens.map(() => 0),
  );
  assert.deepEqual(migre.stats.echanges.mana, { quantite: 0, credits: 0 });
  assert.equal(migre.stats.combats, m.stats.combats, 'les anciens compteurs sont gardés');
  avancerJusqua(migre, 3 * JOUR);
  assert.ok(Number.isFinite(migre.stats.commissions));
});

test('une sauvegarde de version 12 reçoit une file des arcanes vide', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 12;
  for (const p of s.monde.planetes) delete p.fileArcanes;
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.ok(migre.planetes.every((p) => Array.isArray(p.fileArcanes) && p.fileArcanes.length === 0));
  avancerJusqua(migre, 3 * JOUR);
});

test('une sauvegarde de version 14 : les inactifs seront retirés, des remplaçants arrivent, les abandons prévus sont oubliés', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 14;
  delete s.monde.planetesLibres;
  for (const k of ['abandons', 'suppressions']) delete s.monde.stats[k];
  const bots = s.monde.joueurs.filter((j: { bot: unknown }) => j.bot);
  // Ancien format : une date d'abandon prévue d'avance ; deux bots ont déjà arrêté.
  for (const [i, j] of bots.entries()) {
    delete j.bot.pertesRecentes;
    delete j.bot.majPertes;
    delete j.bot.derniereEvaluation;
    j.bot.abandon = i < 2 ? s.monde.t - JOUR : s.monde.t + 5 * JOUR;
    j.bot.inactif = i < 2;
  }
  const migre = deserialiser(JSON.stringify(s)).monde;
  const actifs = migre.joueurs.filter((j) => j.bot && !j.bot.inactif);
  assert.equal(actifs.length, 20, 'deux remplaçants sont en route');
  assert.ok(actifs.every((j) => j.bot!.abandon === null && j.bot!.pertesRecentes === 0));
  assert.deepEqual(migre.planetesLibres, []);
  avancerJusqua(migre, migre.t + 30 * JOUR);
  assert.ok(bots.slice(0, 2).every((j: { id: number }) => migre.joueurs[j.id].supprime), 'les anciens inactifs sont retirés');
});

test('une sauvegarde de version 13 reçoit les espions : aucun réseau, aucune fuite', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 13;
  delete s.monde.reseaux;
  delete s.monde.prochainIdReseau;
  for (const p of s.monde.planetes) {
    delete p.infiltres;
    delete p.fuite;
    delete p.prochaineRafle;
  }
  for (const j of s.monde.joueurs) {
    delete j.reseaux;
    delete j.prochainePaie;
    delete j.bilan.corrompu;
    delete j.bilan.corruptionSubie;
  }
  for (const k of ['corruption', 'potsDeVin', 'soldes', 'espionsPris', 'deserteurs']) delete s.monde.stats[k];
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.equal(migre.reseaux.size, 0);
  assert.ok(migre.planetes.every((p) => p.infiltres.length === 0 && p.fuite === 0 && p.prochaineRafle === null));
  assert.ok(migre.joueurs.every((j) => j.reseaux.length === 0 && j.prochainePaie === null && j.bilan.corrompu === 0));
  assert.equal(migre.stats.soldes, 0);
  avancerJusqua(migre, 3 * JOUR);
});

test('une sauvegarde de version 1 (entrepôt unique) est migrée jusqu’au bout', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  // Reconstitue l'ancien format : un entrepôt, une capacité unique, des bâtiments en moins.
  s.version = 1;
  for (const p of s.monde.planetes) {
    p.batiments.entrepot = 3;
    for (const id of ['centraleFusion', 'fabriqueMoleculaire']) delete p.batiments[id];
    p.capacite = 1234;
  }
  const migre = deserialiser(JSON.stringify(s)).monde;
  const p = migre.planetes[0];
  assert.ok(!('entrepot' in p.batiments));
  assert.equal(p.batiments.fabriqueMoleculaire, 0);
  assert.ok(!('capacite' in p));
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 4 perd silos, entrepôt, remodeleur et cases ; une construction en cours est remboursée', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 4;
  for (const p of s.monde.planetes) {
    Object.assign(p.batiments, { siloMetal: 0, siloCristal: 0, reservoirH: 0, entrepotLogistique: 0, remodeleur: 0 });
    p.capacite = { ...p.stock };
    p.cases = 160;
  }
  const p0 = s.monde.planetes[0];
  const j0 = s.monde.joueurs[p0.proprietaire];
  p0.batiments.siloMetal = 2; // 1 000 + 2 000 de métal : 3 points
  p0.construction = { batiment: 'siloMetal', niveau: 3, fin: s.monde.t + 3600 };
  const metalAvant = p0.stock.metal;
  const pointsAvant = j0.pointsInvestis;

  const migre = deserialiser(JSON.stringify(s)).monde;
  const p = migre.planetes[0];
  assert.ok(!('capacite' in p) && !('cases' in p));
  for (const id of ['siloMetal', 'siloCristal', 'reservoirH', 'entrepotLogistique', 'remodeleur']) assert.ok(!(id in p.batiments), id);
  assert.equal(p.construction, null);
  assert.equal(p.stock.metal, metalAvant + 4000, 'le niveau 3 du silo (4 000 métal) est remboursé');
  assert.ok(Math.abs(migre.joueurs[p.proprietaire].pointsInvestis - Math.max(0, pointsAvant - 3)) < 1e-9);
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 20 prend l’heure réelle de sa création, et les bots qu’elle trouve éveillés se reconnectent dans l’heure', async () => {
  const { dort, heureLocaleDe } = await import('../src/bots/emploiDuTemps.ts');
  const m = creerUnivers({ ...OPTIONS, nbBots: 60, etalementArriveesJours: 0 });
  avancerJusqua(m, 0.5 * JOUR);
  const origineMs = 1_700_000_000_000;
  const s = JSON.parse(serialiser(m, origineMs));
  s.version = 20;
  delete s.monde.config.heureDepart;
  delete s.monde.stats.fileRemplie;
  const charge = deserialiser(JSON.stringify(s)).monde;
  const heureDepart = heureLocaleDe(origineMs);
  assert.equal(charge.config.heureDepart, heureDepart);
  assert.equal(charge.stats.fileRemplie, 0);
  let eveilles = 0;
  // Les bots arrivés (un remplaçant peut attendre son arrivée), actifs, que la nouvelle horloge trouve éveillés.
  const eveille = (j: (typeof charge.joueurs)[number]) => j.bot && !j.bot.inactif && j.planetes.length > 0 && !dort(j.bot, charge.t, heureDepart);
  for (const j of charge.joueurs) if (eveille(j)) eveilles++;
  assert.ok(eveilles > 0);
  // La file reste un tas valide : les événements sortent dans l'ordre, et chaque bot éveillé joue dans l'heure.
  const vus = new Set<number>();
  let precedent = 0;
  while (charge.file.taille > 0) {
    const ev = charge.file.retirer()!;
    assert.ok(ev.t >= precedent);
    precedent = ev.t;
    if (ev.type === 'reveilBot' && ev.t <= charge.t + 3600) vus.add(ev.joueur);
  }
  for (const j of charge.joueurs) if (eveille(j)) assert.ok(vus.has(j.id));
});

test('une sauvegarde de version 22 reçoit les compteurs des sorts de combat, à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 22;
  delete s.monde.stats.degatsMagiques;
  delete s.monde.stats.absorbeEgide;
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.equal(migre.stats.degatsMagiques, 0);
  assert.equal(migre.stats.absorbeEgide, 0);
  assert.equal(migre.stats.combats, m.stats.combats, 'les anciens compteurs sont gardés');
  avancerJusqua(migre, 3 * JOUR);
  assert.ok(Number.isFinite(migre.stats.degatsMagiques));
});

test('une sauvegarde de version 24 perd les Sceaux de protection : niveaux et recherche en cours sont remboursés', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 24;
  const [humain, bot] = [s.monde.joueurs[0], s.monde.joueurs[3]];
  humain.recherches.sceaux = 3;
  humain.pointsInvestis = 100;
  bot.recherches.sceaux = 0;
  bot.recherche = { id: 'sceaux', niveau: 1, fin: s.monde.t + 3600, planete: bot.planetes[0] };
  const avant = { cristal: s.monde.planetes[humain.planetes[0]].stock.cristal, mana: s.monde.planetes[humain.planetes[0]].stock.mana, credits: humain.credits };
  const manaBot = s.monde.planetes[bot.planetes[0]].stock.mana;
  const migre = deserialiser(JSON.stringify(s)).monde;
  const h = migre.joueurs[0];
  assert.equal('sceaux' in h.recherches, false);
  // Niveaux 1 à 3 : 10 500 cristal, 7 000 mana, 5 600 crédits.
  assert.equal(migre.planetes[h.planetes[0]].stock.cristal, avant.cristal + 10_500);
  assert.equal(migre.planetes[h.planetes[0]].stock.mana, avant.mana + 7000);
  assert.equal(h.credits, avant.credits + 5600);
  assert.ok(Math.abs(h.pointsInvestis - (100 - 23.1)) < 1e-9);
  const b = migre.joueurs[3];
  assert.equal(b.recherche, null);
  assert.equal(migre.planetes[b.planetes[0]].stock.mana, manaBot + 1000);
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 28 reçoit la mémoire des bots (vide) et les compteurs de leur jugement, à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 28;
  for (const k of ['simulations', 'raidsEcartes', 'raidsOses', 'defensesTenues', 'sondesRivaux', 'objectifs', 'objectifsAttaques']) delete s.monde.stats[k];
  for (const j of s.monde.joueurs) if (j.bot) for (const k of ['adverses', 'assaillants', 'rivaux', 'objectif']) delete j.bot[k];
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.equal(migre.stats.simulations, 0);
  assert.equal(migre.stats.objectifsAttaques, 0);
  const bot = migre.joueurs.find((j) => j.bot)!.bot!;
  assert.deepEqual([bot.adverses, bot.assaillants, bot.rivaux, bot.objectif], [{}, {}, [], null]);
  // La partie reprend, et la mémoire se remplit.
  avancerJusqua(migre, 4 * JOUR);
  assert.ok(Number.isFinite(migre.stats.simulations));
  assert.ok(migre.joueurs.some((j) => j.bot && Object.keys(j.bot.adverses).length > 0), 'un bot a retenu des unités vues');
});

test('une sauvegarde de version 29 reçoit le portail au niveau 0, jamais utilisé, et ses compteurs à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 29;
  for (const k of ['sautsPortail', 'valeurPortail']) delete s.monde.stats[k];
  for (const p of s.monde.planetes) {
    delete p.batiments.portail;
    delete p.portailPret;
  }
  for (const j of s.monde.joueurs) for (const r of j.rapports) if (r.batiments) delete r.batiments.portail;
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.deepEqual([migre.stats.sautsPortail, migre.stats.valeurPortail], [0, 0]);
  assert.ok(migre.planetes.every((p) => p.batiments.portail === 0 && p.portailPret === 0));
  assert.ok(migre.joueurs.every((j) => [...j.rapports.values()].every((r) => !r.batiments || r.batiments.portail === 0)));
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 30 reçoit les compteurs de l’interception à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 30;
  for (const k of ['interceptions', 'interceptionsGagnees', 'interceptionsManquees', 'butinInterception']) delete s.monde.stats[k];
  for (const f of s.monde.flottes) delete f.repereePar;
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.deepEqual([migre.stats.interceptions, migre.stats.interceptionsGagnees, migre.stats.interceptionsManquees, migre.stats.butinInterception], [0, 0, 0, 0]);
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 31 reçoit la capture : aucune occupation, personne d’immunisé, compteurs à zéro', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 31;
  for (const k of ['invasions', 'occupations', 'liberations', 'captures']) delete s.monde.stats[k];
  for (const p of s.monde.planetes) {
    delete p.occupation;
    delete p.garnison;
  }
  for (const j of s.monde.joueurs) {
    delete j.occupations;
    delete j.immuniteCapture;
  }
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.deepEqual([migre.stats.invasions, migre.stats.occupations, migre.stats.liberations, migre.stats.captures], [0, 0, 0, 0]);
  assert.ok(migre.planetes.every((p) => p.occupation === null && Object.keys(p.garnison).length === 0));
  assert.ok(migre.joueurs.every((j) => j.occupations.length === 0 && j.immuniteCapture === 0));
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});

test('une sauvegarde de version 32 garde son allure : ses vitesses passent dans la nouvelle échelle (économie ÷ 8, flottes ÷ 4)', () => {
  const m = creerUnivers({ ...OPTIONS, nbBots: 20, vitesseEco: 1, vitesseFlotte: 2 });
  avancerJusqua(m, 2 * JOUR);
  const s = JSON.parse(serialiser(m, 0));
  s.version = 32;
  s.monde.config.vitesseEco = 8;
  s.monde.config.vitesseFlotte = 8;
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.deepEqual([migre.config.vitesseEco, migre.config.vitesseFlotte], [1, 2]);
  assert.deepEqual(
    migre.planetes.map((p) => p.prodParSec),
    m.planetes.map((p) => p.prodParSec),
    'la production ne change pas',
  );
  avancerJusqua(migre, 3 * JOUR); // la partie continue normalement
});
