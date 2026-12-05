import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RELIQUES, RESSOURCES, res } from '../src/contenu.ts';
import { envoyerFlotte, type Resultat } from '../src/commandes.ts';
import { productionHoraire, recalculer, reliquesDe } from '../src/economie.ts';
import { creerJoueur, creerPlanete, installerPlanetePrincipale, planeteEn } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { deserialiser, serialiser } from '../src/sauvegarde.ts';
import { supprimerJoueur } from '../src/suppression.ts';
import { protegeDe } from '../src/classement.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { creerUnivers } from '../src/univers.ts';
import { JOUR } from '../src/temps.ts';
import type { Joueur, Monde, Planete } from '../src/types.ts';

function mondeVide(): Monde {
  return creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
}

function idFlotte(r: Resultat): number {
  assert.ok(r.ok, r.ok ? '' : r.raison);
  return r.id!;
}

/** Un bot établi (hors protection des débutants), avec sa planète principale dans le système voisin de `pres`. */
function botVoisin(m: Monde, pres: Planete): { bot: Joueur; p: Planete } {
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 10_000;
  for (let p = 1; p <= 15; p++) {
    const coord = { g: pres.coord.g, s: pres.coord.s < 250 ? pres.coord.s + 1 : pres.coord.s - 1, p };
    if (!planeteEn(m, coord)) return { bot, p: creerPlanete(m, bot, coord, 'Planète mère') };
  }
  throw new Error('système plein');
}

/** Donne à la main une relique à la planète `p`, et recalcule sa production. */
function donner(m: Monde, r: (typeof RESSOURCES)[number], p: Planete): void {
  m.reliques[r] = p.id;
  recalculer(m, p);
}

test('les reliques apparaissent au jour 3, une par bot, sur leur planète principale', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 12, galaxies: 1, avecJoueur: true, graine: 5 });
  avancerJusqua(m, RELIQUES.apparition - 1);
  assert.ok(RESSOURCES.every((r) => m.reliques[r] === null));
  avancerJusqua(m, RELIQUES.apparition);
  const porteuses = RESSOURCES.map((r) => m.reliques[r]!);
  assert.equal(new Set(porteuses).size, RESSOURCES.length, 'sept planètes différentes');
  for (const id of porteuses) {
    const j = m.joueurs[m.planetes[id].proprietaire];
    assert.ok(j.bot, 'chez un bot');
    assert.equal(j.planetes[0], id, 'sa planète principale');
  }
  assert.equal(m.stats.reliquesPlacees, RESSOURCES.length);
});

test('à leur apparition, le joueur reçoit un message qui dit ce que font les reliques et comment les prendre, une seule fois', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 12, galaxies: 1, avecJoueur: true, graine: 5 });
  const annonces = (): number => m.joueurs[0].messages.filter((x) => x.type === 'info' && x.titre === 'Les reliques sont apparues').length;
  avancerJusqua(m, RELIQUES.apparition - 1);
  assert.equal(annonces(), 0);
  avancerJusqua(m, RELIQUES.apparition);
  assert.equal(annonces(), 1);
  const message = m.joueurs[0].messages.find((x) => x.type === 'info' && x.titre === 'Les reliques sont apparues');
  assert.ok(message?.type === 'info' && message.texte.includes('+25 %') && message.texte.includes('+50 %') && message.texte.includes('gagnez un combat'));
  // Une relique qui réapparaît chez un autre bot (son détenteur a quitté l'univers) n'est pas annoncée de nouveau.
  supprimerJoueur(m, m.joueurs[m.planetes[m.reliques.metal!].proprietaire]);
  avancerJusqua(m, m.t + 2 * JOUR);
  assert.ok(m.reliques.metal !== null);
  assert.equal(annonces(), 1);
});

test('une relique donne +25 % de production de sa ressource à toutes les planètes du détenteur, +50 % sur tout avec les sept', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const pa = m.planetes[0];
  pa.batiments.mineMetal = 10;
  pa.batiments.centraleSolaire = 12;
  const colonie = creerPlanete(m, j, { ...pa.coord, p: pa.coord.p === 15 ? 14 : pa.coord.p + 1 }, 'Colonie');
  colonie.batiments.mineMetal = 8;
  for (const p of [pa, colonie]) recalculer(m, p);
  const avant = [pa.prodParSec.metal, colonie.prodParSec.metal];
  const cristal = pa.prodParSec.cristal;

  // La relique est sur la colonie : la planète principale en profite aussi.
  donner(m, 'metal', colonie);
  recalculer(m, pa);
  assert.ok(Math.abs(pa.prodParSec.metal / avant[0] - 1.25) < 1e-9);
  assert.ok(Math.abs(colonie.prodParSec.metal / avant[1] - 1.25) < 1e-9);
  assert.equal(pa.prodParSec.cristal, cristal, 'les autres ressources ne changent pas');

  for (const r of RESSOURCES) m.reliques[r] = pa.id;
  recalculer(m, pa);
  assert.ok(Math.abs(pa.prodParSec.metal / avant[0] - 1.5) < 1e-9);
  assert.ok(Math.abs(pa.prodParSec.cristal / cristal - 1.5) < 1e-9);
  // Le bonus porte sur la production brute : ce que brûle une centrale à fusion ne change pas.
  const tech = { energie: 0, fissionControlee: 0 };
  const b = { ...pa, batiments: { ...pa.batiments, centraleFusion: 3, extracteurH: 5 } };
  const sans = productionHoraire(b, tech).horaire.hydrogene;
  const avec = productionHoraire(b, { ...tech, reliques: { hydrogene: 0.25 } }).horaire.hydrogene;
  const brut = productionHoraire({ ...b, batiments: { ...b.batiments, centraleFusion: 0 } }, tech).horaire.hydrogene;
  assert.ok(Math.abs(avec - sans - 0.25 * brut) < 1e-9);
});

test('gagner un combat sur la planète qui porte une relique la fait passer à l’attaquant, sur sa planète de départ', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const { bot, p: pb } = botVoisin(m, pa);
  donner(m, 'cristal', pb);
  const prodBot = pb.prodParSec.cristal;
  const prodJoueur = pa.prodParSec.cristal;
  pa.vaisseaux = { chasseur: 200, navette: 5 };
  pa.stock.hydrogene = 1e5;
  pb.vaisseaux = { chasseur: 3 };
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 200, navette: 5 })))!;
  avancerJusqua(m, f.arrivee);
  assert.equal(m.reliques.cristal, pa.id, 'aussitôt, sans attendre le retour de la flotte');
  assert.deepEqual(reliquesDe(m, bot), []);
  assert.ok(Math.abs(pa.prodParSec.cristal / prodJoueur - 1.25) < 1e-9);
  assert.ok(Math.abs(pb.prodParSec.cristal / prodBot - 1 / 1.25) < 1e-9);
  assert.equal(m.stats.reliquesVolees, 1);
  const rapport = m.joueurs[0].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.vainqueur === 'attaquant');
  assert.deepEqual(rapport.reliques, ['cristal']);
});

test('une planète vide perd sa relique au premier vaisseau ; un combat perdu ne la fait pas changer de mains', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const { p: pb } = botVoisin(m, pa);
  donner(m, 'mana', pb);
  pa.vaisseaux = { chasseur: 1 };
  pa.stock.hydrogene = 1e5;
  pb.defenses = { tourelle: 50 };
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 1 })))!;
  avancerJusqua(m, f.arrivee);
  assert.equal(m.reliques.mana, pb.id, 'attaque repoussée');

  pb.defenses = {};
  pa.vaisseaux = { sonde: 1 };
  const f2 = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { sonde: 1 })))!;
  avancerJusqua(m, f2.arrivee);
  assert.equal(m.reliques.mana, pa.id, 'rien en position : une sonde suffit');
});

test('un rapport d’espionnage montre les reliques que porte la planète', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const { p: pb } = botVoisin(m, pa);
  const { p: pc } = botVoisin(m, pa);
  donner(m, 'cristal', pb);
  donner(m, 'mana', pb);
  pa.vaisseaux = { sonde: 10 };
  pa.stock.hydrogene = 1e6;
  const versB = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 5 })))!;
  const versC = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pc.coord, 'espionnage', { sonde: 5 })))!;
  avancerJusqua(m, Math.max(versB.arrivee, versC.arrivee));
  assert.deepEqual(m.joueurs[0].rapports.get(pb.id)?.reliques, ['cristal', 'mana']);
  const message = m.joueurs[0].messages.find((x) => x.type === 'espionnage' && x.planete === pb.nom && x.coord.p === pb.coord.p);
  assert.ok(message?.type === 'espionnage' && message.rapport);
  assert.deepEqual(message.rapport.reliques, ['cristal', 'mana']);
  // Sans relique, le rapport n'en dit rien.
  const sans = m.joueurs[0].rapports.get(pc.id);
  assert.ok(sans && !('reliques' in sans));
});

test('détenir une relique retire la protection des débutants', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 300;
  const b = creerJoueur(m, 'Débutant', null, 0);
  const pb = installerPlanetePrincipale(m, b)!;
  b.pointsInvestis = 40;
  assert.ok(protegeDe(m, m.joueurs[0], b));
  donner(m, 'uranium', pb);
  assert.ok(!protegeDe(m, m.joueurs[0], b));
  pa.vaisseaux = { chasseur: 10 };
  pa.stock.hydrogene = 1e5;
  assert.ok(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 10 }).ok);
});

test('les reliques d’un joueur retiré de l’univers réapparaissent chez un autre bot', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const { bot: b1, p: p1 } = botVoisin(m, pa);
  const { bot: b2, p: p2 } = botVoisin(m, pa);
  donner(m, 'nourriture', p1);
  donner(m, 'credits', p1);
  supprimerJoueur(m, b1);
  assert.equal(m.reliques.nourriture, p2.id);
  // Un bot ne reçoit qu'une relique à la fois : la seconde attend un autre bot.
  assert.equal(m.reliques.credits, null);
  assert.deepEqual(reliquesDe(m, b2), ['nourriture']);
  const b3 = creerBot(m, new Set());
  const p3 = installerPlanetePrincipale(m, b3)!;
  avancerJusqua(m, m.t + JOUR);
  assert.equal(m.reliques.credits, p3.id);
});

test('sauvegarde : les reliques sont gardées, et une partie d’avant les reliques les reçoit à son chargement', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 10, galaxies: 1, avecJoueur: true, graine: 7 });
  avancerJusqua(m, RELIQUES.apparition + JOUR);
  const texte = serialiser(m, 0, 0);
  const { monde } = deserialiser(texte);
  assert.deepEqual(monde.reliques, m.reliques);

  // Version 25 : pas de reliques. Elles apparaissent dès la reprise (le jour 3 est passé).
  const s = JSON.parse(texte);
  s.version = 25;
  delete s.monde.reliques;
  for (const k of ['reliquesVolees', 'reliquesPlacees', 'sondesReliques']) delete s.monde.stats[k];
  const { monde: ancien } = deserialiser(JSON.stringify(s));
  assert.ok(RESSOURCES.every((r) => ancien.reliques[r] === null));
  avancerJusqua(ancien, ancien.t);
  assert.ok(RESSOURCES.every((r) => ancien.reliques[r] !== null));
});

test('un bot sonde une relique de sa galaxie, puis l’attaque même sans rien à piller', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const j = m.joueurs[0];
  j.pointsInvestis = 1000;
  pa.stock = res();
  donner(m, 'metal', pa);
  const { bot, p: pb } = botVoisin(m, pa);
  bot.bot!.profil = 'mineur'; // même un profil pacifique
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 3;
  pb.vaisseaux = { chasseur: 30, sonde: 10 };
  pb.stock = res(0, 0, 1e6);

  penser(m, bot, false);
  const sondes = [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'espionnage');
  assert.equal(sondes.length, 1);
  assert.deepEqual(sondes[0].cible, pa.coord);
  assert.equal(m.stats.sondesReliques, 1);

  // Un détenteur qui le surclasse au classement militaire (plus du double) ne vaut pas ses sondes.
  avancerJusqua(m, sondes[0].arrivee);
  bot.rapports.delete(pa.id);
  pa.defenses = { canonLourd: 100 };
  penser(m, bot, false);
  assert.equal(m.stats.sondesReliques, 1);
  pa.defenses = {};

  // À sa portée, il la sonde de nouveau ; rapport lu (planète vide, sans ressources), il attaque :
  // sans la relique, le raid ne vaudrait pas le carburant.
  penser(m, bot, false);
  assert.equal(m.stats.sondesReliques, 2);
  avancerJusqua(m, Math.max(...[...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'espionnage').map((f) => f.arrivee), m.t));
  penser(m, bot, false);
  const attaques = [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'attaque');
  assert.equal(attaques.length, 1);
  avancerJusqua(m, attaques[0].arrivee);
  assert.equal(m.reliques.metal, pb.id);
});

test('un bot qui porte une relique ne met pas la flotte de cette planète à l’abri avant une longue absence', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const { bot, p: pb } = botVoisin(m, pa);
  bot.bot!.profil = 'raideur';
  bot.bot!.competence = 0.9;
  pb.vaisseaux = { chasseur: 20, infanterie: 10 };
  const colonie = creerPlanete(m, bot, { ...pb.coord, p: pb.coord.p === 15 ? 14 : pb.coord.p + 1 }, 'Colonie');
  colonie.vaisseaux = { chasseur: 5 };
  donner(m, 'metal', pb);
  penser(m, bot, true);
  assert.equal(pb.vaisseaux.chasseur, 20);
  assert.equal(pb.vaisseaux.infanterie, 10);
  assert.equal(colonie.abri.chasseur, 5, 'ses autres planètes, si');
});
