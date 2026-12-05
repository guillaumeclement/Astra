import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATIMENTS, DEFENSES, DOME, IDS_RECHERCHES, MAGIE, MISSILES, RECHERCHES, REGLES, VAISSEAUX, VALEUR, res, type IdVaisseau } from '../src/contenu.ts';
import { classement } from '../src/classement.ts';
import { groupesCombat, puissance } from '../src/combat.ts';
import {
  abandonnerPlanete,
  abriter,
  annulerBatiment,
  annulerRecherche,
  construireBatiment,
  construireUnites,
  definirAbriParDefaut,
  envoyerFlotte,
  lancerMissiles,
  lancerRecherche,
  mettreRechercheEnFile,
  niveauxRecherchePrevus,
  niveauxPrevus,
  rappelerFlotte,
  type Resultat,
} from '../src/commandes.ts';
import {
  absorptionDome,
  bouclierNucleaireA,
  bouclierNucleaireMax,
  capaciteCargo,
  encombrement,
  coutNiveau,
  dureeMissile,
  dureeUnite,
  mettreAJour,
  nbUnites,
  recalculer,
  stockApres,
  total,
  tresor,
  valeur,
  zeroRecherches,
} from '../src/economie.ts';
import { HEURE, rythmeEco } from '../src/temps.ts';
import { cleCoord, creerJoueur, creerPlanete, emplacementLibre, installerPlanetePrincipale, planeteEn } from '../src/monde.ts';
import { avancerJusqua, rattraper } from '../src/simulation.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { compositionDuBot, PROFILS } from '../src/bots/profils.ts';
import { IA } from '../src/bots/reglages.ts';
import { placerOrdre } from '../src/bourse.ts';
import { creerUnivers } from '../src/univers.ts';
import { JOUR } from '../src/temps.ts';
import type { Defenses, Joueur, Monde, Planete, Vaisseaux } from '../src/types.ts';

// Ces tests règlent la compétence d'un bot pour choisir ce qu'il fait : ses trois traits la suivent, sans écart
// personnel (les traits ont leurs propres tests, dans bots.test.ts).
IA.comportements.traits = false;

function mondeVide(): Monde {
  return creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
}

/** Un joueur cible déjà établi : hors de la protection des débutants. */
function cible(m: Monde): Joueur {
  const b = creerJoueur(m, 'Cible', null, 0);
  b.pointsInvestis = 10_000;
  return b;
}

function raison(r: Resultat): string {
  return r.ok ? '' : r.raison;
}

function idFlotte(r: Resultat): number {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return r.id;
}

test('un bâtiment se termine exactement à la date prévue', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  const metal = p.stock.metal;
  assert.ok(construireBatiment(m, 0, p.id, 'mineMetal').ok);
  assert.ok(p.stock.metal < metal);
  const fin = p.construction!.fin;
  avancerJusqua(m, fin - 1);
  assert.equal(p.batiments.mineMetal, 0);
  avancerJusqua(m, fin);
  assert.equal(p.batiments.mineMetal, 1);
  assert.equal(p.construction, null);
});

test('file de construction : payée au démarrage, dans l’ordre, avec les niveaux qui s’enchaînent', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  p.stock = res(1e6, 1e6, 1e6, { credits: 1e6 });
  assert.ok(construireBatiment(m, 0, p.id, 'mineMetal').ok);
  mettreAJour(p, m.t);
  const apresPremier = { ...p.stock };
  assert.ok(construireBatiment(m, 0, p.id, 'mineMetal').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'mineCristal').ok);
  assert.deepEqual(p.fileBatiments, ['mineMetal', 'mineCristal']);
  assert.deepEqual(p.stock, apresPremier, 'rien n’est payé à la mise en file');
  assert.equal(niveauxPrevus(p).mineMetal, 2);

  const fin1 = p.construction!.fin;
  const stockAFin1 = stockApres(p, fin1 - m.t);
  avancerJusqua(m, fin1);
  assert.equal(p.batiments.mineMetal, 1);
  assert.deepEqual(p.construction && [p.construction.batiment, p.construction.niveau], ['mineMetal', 2]);
  // Le niveau 2 est payé à son démarrage, sur le stock produit pendant le niveau 1.
  const cout2 = coutNiveau(BATIMENTS.mineMetal, 2);
  assert.ok(Math.abs(p.stock.metal - (stockAFin1.metal - cout2.metal)) < 1e-6);
  assert.ok(Math.abs(p.stock.cristal - (stockAFin1.cristal - cout2.cristal)) < 1e-6);
  avancerJusqua(m, p.construction!.fin);
  assert.deepEqual(p.construction && [p.construction.batiment, p.construction.niveau], ['mineCristal', 1]);
  avancerJusqua(m, p.construction!.fin);
  assert.equal(p.construction, null);
  assert.deepEqual([p.batiments.mineMetal, p.batiments.mineCristal, p.fileBatiments.length], [2, 1, 0]);
});

test('file de construction : 10 au plus, et les prérequis comptent les niveaux en file', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  p.stock = res(1e6, 1e6, 1e6, { credits: 1e6 });
  assert.equal(construireBatiment(m, 0, p.id, 'chantierSpatial').ok, false, 'il faut l’usine robotisée 2');
  assert.ok(construireBatiment(m, 0, p.id, 'usineRobotique').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'usineRobotique').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'chantierSpatial').ok, 'usine 2 en file : le chantier peut suivre');
  for (let i = 0; i < 7; i++) assert.ok(construireBatiment(m, 0, p.id, 'mineMetal').ok);
  const r = construireBatiment(m, 0, p.id, 'mineCristal');
  assert.ok(!r.ok && /pleine/.test(r.raison));
  avancerJusqua(m, m.t + 30 * JOUR);
  assert.deepEqual([p.batiments.usineRobotique, p.batiments.chantierSpatial, p.batiments.mineMetal], [2, 1, 7]);
});

test('file de construction : la tête attend ses ressources puis démarre seule', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  assert.ok(construireBatiment(m, 0, p.id, 'mineMetal').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'mineCristal').ok);
  mettreAJour(p, m.t);
  p.stock = res(); // plus rien : la mine de cristal ne pourra pas être payée à son tour
  // Lu via une fonction : la simulation change `construction` dans le dos de TypeScript.
  const enCours = (): [string, number] | null => (p.construction ? [p.construction.batiment, p.construction.niveau] : null);
  const fin = p.construction!.fin;
  avancerJusqua(m, fin);
  assert.equal(enCours(), null);
  assert.deepEqual(p.fileBatiments, ['mineCristal']);
  assert.ok(p.repriseFile !== null && p.repriseFile > fin && p.repriseFile <= fin + HEURE + 1);
  // Les tentatives se succèdent (une heure au plus entre deux) jusqu'à ce que la production suffise.
  const cout = coutNiveau(BATIMENTS.mineCristal, 1);
  let tentatives = 0;
  while (!enCours() && p.repriseFile !== null && tentatives++ < 100) avancerJusqua(m, p.repriseFile);
  assert.deepEqual(enCours(), ['mineCristal', 1]);
  assert.equal(p.fileBatiments.length, 0);
  assert.ok(Object.values(p.stock).every((x) => x >= 0));
  // Démarrée au plus une heure après le moment où le stock a suffi.
  const debut = m.t;
  mettreAJour(p, debut);
  const stockAvantPaiement = { metal: p.stock.metal + cout.metal, cristal: p.stock.cristal + cout.cristal };
  const marge = Math.min(stockAvantPaiement.metal - cout.metal, stockAvantPaiement.cristal - cout.cristal);
  assert.ok(marge >= 0);
  assert.ok(marge <= Math.max(p.prodParSec.metal, p.prodParSec.cristal) * (HEURE + 2), 'pas de retard au-delà d’une tentative');
});

test('sans rien en cours ni les ressources, un bâtiment se met en file et démarre dès qu’il est payable', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  mettreAJour(p, m.t);
  p.stock = res();
  const stockAvant = { ...p.stock };
  assert.ok(construireBatiment(m, 0, p.id, 'mineCristal').ok);
  assert.equal(p.construction, null);
  assert.deepEqual(p.fileBatiments, ['mineCristal']);
  assert.deepEqual(p.stock, stockAvant, 'rien n’est payé');
  assert.ok(p.repriseFile !== null);
  let tentatives = 0;
  while (p.fileBatiments.length > 0 && p.repriseFile !== null && tentatives++ < 100) avancerJusqua(m, p.repriseFile);
  assert.equal(p.fileBatiments.length, 0);
  assert.ok(p.construction !== null || p.batiments.mineCristal === 1);
});

test('annuler rembourse la construction en cours et lance la suivante ; un élément de la file se retire', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  p.stock = res(1e6, 1e6, 1e6, { credits: 1e6 });
  mettreAJour(p, m.t);
  const avant = { ...p.stock };
  assert.ok(construireBatiment(m, 0, p.id, 'usineRobotique').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'usineRobotique').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'chantierSpatial').ok);
  assert.ok(construireBatiment(m, 0, p.id, 'mineMetal').ok);
  assert.equal(annulerBatiment(m, 0, p.id, 'mineMetal', 0).ok, false, 'mauvais bâtiment à cette position');
  assert.ok(annulerBatiment(m, 0, p.id, 'mineMetal', 2).ok);
  assert.deepEqual(p.fileBatiments, ['usineRobotique', 'chantierSpatial']);

  // Annuler l'usine en cours : remboursée ; l'usine suivante redevient niveau 1, le chantier perd son prérequis.
  assert.ok(annulerBatiment(m, 0, p.id, 'usineRobotique').ok);
  assert.deepEqual(p.construction && [p.construction.batiment, p.construction.niveau], ['usineRobotique', 1]);
  assert.equal(p.stock.metal, avant.metal - coutNiveau(BATIMENTS.usineRobotique, 1).metal, 'une seule usine payée');
  avancerJusqua(m, m.t + 30 * JOUR);
  assert.deepEqual([p.batiments.usineRobotique, p.batiments.chantierSpatial, p.fileBatiments.length], [1, 0, 0]);
  assert.equal(annulerBatiment(m, 0, p.id, 'usineRobotique').ok, false, 'plus rien en cours');
});

test('le chantier livre les unités une à une, sans événement', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  p.batiments.chantierSpatial = 1;
  m.joueurs[0].recherches.propulsion = 1;
  p.stock = res(1e6, 1e6, 1e6, { credits: 1e6 });
  assert.ok(construireUnites(m, 0, p.id, 'chasseur', 3).ok);
  const d = p.chantier[0].dureeUnitaire;
  avancerJusqua(m, d * 1.5);
  mettreAJour(p, m.t);
  assert.equal(p.vaisseaux.chasseur, 1);
  avancerJusqua(m, d * 3);
  mettreAJour(p, m.t);
  assert.equal(p.vaisseaux.chasseur, 3);
  assert.equal(p.chantier.length, 0);
});

/** Planète avec une tour des arcanes et de quoi tout payer. */
function tourDesArcanes(m: Monde) {
  const p = m.planetes[0];
  p.batiments.tourArcanes = 2;
  p.stock = res(1e6, 1e6, 1e6, { credits: 1e6, nourriture: 1e6, mana: 1e6 });
  return p;
}

test('les lanceurs de sorts sont formés par les maîtres en position, d’autant plus vite qu’ils sont nombreux', () => {
  const m = mondeVide();
  const p = tourDesArcanes(m);
  p.vaisseaux.maitreMagicien = 2;
  assert.ok(construireUnites(m, 0, p.id, 'envouteur', 4).ok);
  assert.equal(p.caserne.length, 0, 'ils ne passent pas par la file de la caserne');
  const d = dureeUnite(m, VAISSEAUX.envouteur.cout, 0); // avec un seul maître
  const t0 = m.t;
  mettreAJour(p, t0 + 1.9 * d); // deux maîtres : 3,8 unités
  assert.equal(p.vaisseaux.envouteur, 3);
  mettreAJour(p, t0 + 2 * d);
  assert.equal(p.vaisseaux.envouteur, 4);
  assert.equal(p.fileArcanes.length, 0);
});

test('sans maître en position, la tour forme seule, plus lentement', () => {
  const m = mondeVide();
  const p = tourDesArcanes(m);
  const lent = MAGIE.formationSansMaitre;
  assert.ok(lent > 0 && lent < MAGIE.formationParMaitre);
  assert.ok(construireUnites(m, 0, p.id, 'exorciste', 3).ok, 'sans maître, la commande est acceptée');
  const d = dureeUnite(m, VAISSEAUX.exorciste.cout, 0); // avec un seul maître
  const t0 = m.t;
  mettreAJour(p, t0 + (0.99 * d) / lent);
  assert.equal(p.vaisseaux.exorciste ?? 0, 0);
  mettreAJour(p, t0 + d / lent);
  assert.equal(p.vaisseaux.exorciste, 1);
});

test('un maître mis à l’abri ne forme plus : la tour seule prend le relais, sans rien perdre', () => {
  const m = mondeVide();
  const p = tourDesArcanes(m);
  p.vaisseaux.maitreMagicien = 1;
  assert.ok(construireUnites(m, 0, p.id, 'exorciste', 2).ok);
  const d = dureeUnite(m, VAISSEAUX.exorciste.cout, 0);
  const lent = MAGIE.formationSansMaitre;
  avancerJusqua(m, m.t + 0.5 * d);
  assert.ok(abriter(m, 0, p.id, { maitreMagicien: 1 }, true).ok, 'à l’abri, il ne forme plus personne');
  avancerJusqua(m, m.t + (0.25 * d) / lent); // la tour seule fait un quart d'unité
  mettreAJour(p, m.t);
  assert.equal(p.vaisseaux.exorciste ?? 0, 0);
  assert.ok(abriter(m, 0, p.id, { maitreMagicien: 1 }, false).ok);
  mettreAJour(p, m.t + 0.25 * d);
  assert.equal(p.vaisseaux.exorciste, 1, 'le travail fait avant et pendant l’abri est gardé');
});

test('les maîtres se forment dans la file des arcanes, et chacun forme aussitôt les suivants', () => {
  const m = mondeVide();
  const p = tourDesArcanes(m);
  p.vaisseaux.maitreMagicien = 1;
  assert.ok(construireUnites(m, 0, p.id, 'maitreMagicien', 3).ok);
  assert.equal(p.caserne.length, 0, 'ils ne passent plus par la file de la caserne');
  assert.equal(p.fileArcanes.length, 1);
  const d = dureeUnite(m, VAISSEAUX.maitreMagicien.cout, 0); // avec un seul maître, quel que soit le niveau de la tour
  const t0 = m.t;
  // Le premier sort à d, le deuxième d/2 plus tard (deux maîtres), le troisième d/3 après.
  mettreAJour(p, t0 + 1.49 * d);
  assert.equal(p.vaisseaux.maitreMagicien, 2);
  mettreAJour(p, t0 + 1.51 * d);
  assert.equal(p.vaisseaux.maitreMagicien, 3);
  const fin = t0 + d * (1 + 1 / 2 + 1 / 3);
  mettreAJour(p, fin - 0.01 * d);
  assert.equal(p.vaisseaux.maitreMagicien, 3);
  assert.ok(construireUnites(m, 0, p.id, 'exorciste', 1000).ok);
  const e = dureeUnite(m, VAISSEAUX.exorciste.cout, 0);
  // Une seule mise à jour : le dernier maître sort à `fin`, puis les quatre forment 10 e chacun.
  mettreAJour(p, fin + 10 * e);
  assert.equal(p.vaisseaux.maitreMagicien, 4);
  assert.equal(p.vaisseaux.exorciste, 40);
});

test('un maître encore dans la file de la caserne (sauvegarde d’avant) se met aussitôt à former en sortant', () => {
  const m = mondeVide();
  const p = tourDesArcanes(m);
  p.vaisseaux.maitreMagicien = 1;
  const duree = dureeUnite(m, VAISSEAUX.maitreMagicien.cout, p.batiments.tourArcanes);
  p.caserne.push({ unite: 'maitreMagicien', estDefense: false, restant: 1, dureeUnitaire: duree, debut: m.t });
  const sortie = m.t + duree;
  assert.ok(construireUnites(m, 0, p.id, 'exorciste', 1000).ok);
  const d = dureeUnite(m, VAISSEAUX.exorciste.cout, 0);
  const t0 = m.t;
  const fin = sortie + 5 * d;
  mettreAJour(p, fin); // une seule mise à jour pour tout l'intervalle
  assert.equal(p.vaisseaux.maitreMagicien, 2);
  assert.equal(p.vaisseaux.exorciste, Math.floor((sortie - t0 + 2 * (fin - sortie)) / d + 1e-9));
});

test('un transport livre sa cargaison, puis la flotte rentre', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const p = m.planetes[0];
  const q = creerPlanete(m, j, emplacementLibre(m, m.rng)!, 'Colonie');
  p.vaisseaux.navette = 2;
  p.stock = res(10000, 5000, 5000);
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, p.id, q.coord, 'transport', { navette: 2 }, res(6000, 2000))))!;
  assert.equal(p.vaisseaux.navette, undefined);
  avancerJusqua(m, f.arrivee);
  mettreAJour(q, m.t);
  assert.ok(q.stock.metal >= 6000);
  // Un message dit ce qui a été livré ; le retour à vide n'en envoie pas.
  const [livraison] = j.messages;
  assert.ok(livraison.type === 'depot' && livraison.motif === 'transport' && livraison.planete === 'Colonie');
  assert.deepEqual(livraison.type === 'depot' && livraison.ressources, res(6000, 2000));
  avancerJusqua(m, f.retour);
  assert.equal(p.vaisseaux.navette, 2);
  assert.equal(m.flottes.size, 0);
  assert.equal(j.flottesEnVol, 0);
  assert.equal(j.messages.length, 1);
});

test('un stationnement et un retour d’attaque sans butin annoncent ce qu’ils déposent', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const p = m.planetes[0];
  const q = creerPlanete(m, j, emplacementLibre(m, m.rng)!, 'Colonie');
  p.vaisseaux = { navette: 2, chasseur: 50 };
  p.stock = res(10000, 5000, 1e5);
  j.recherches.informatique = 1;
  const s = m.flottes.get(idFlotte(envoyerFlotte(m, 0, p.id, q.coord, 'stationnement', { navette: 2 }, res(3000, 0, 500))))!;
  avancerJusqua(m, s.arrivee);
  const [depot] = j.messages;
  assert.ok(depot.type === 'depot' && depot.motif === 'stationnement' && depot.planete === 'Colonie');
  assert.deepEqual(depot.type === 'depot' && depot.ressources, res(3000, 0, 500));
  // Une attaque qui ne rapporte rien : le retour de la flotte est annoncé quand même.
  const pb = installerPlanetePrincipale(m, cible(m))!;
  pb.stock = res();
  const a = m.flottes.get(idFlotte(envoyerFlotte(m, 0, p.id, pb.coord, 'attaque', { chasseur: 50 })))!;
  avancerJusqua(m, a.arrivee);
  avancerJusqua(m, a.retour);
  const [retour] = j.messages;
  assert.ok(retour.type === 'depot' && retour.motif === 'retour' && retour.mission === 'attaque' && retour.planete === p.nom);
});

test('abandonner une planète la fait disparaître, avec ses points ; jamais la dernière, ni une planète où quelque chose est attaché', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const mere = m.planetes[0];
  assert.match(raison(abandonnerPlanete(m, 0, mere.id)), /dernière planète/);
  const coord = { ...mere.coord, p: mere.coord.p === 15 ? 14 : mere.coord.p + 1 };
  const colonie = creerPlanete(m, j, coord, 'Colonie');
  colonie.batiments.mineMetal = 3;
  colonie.vaisseaux = { chasseur: 10 };
  j.pointsInvestis = 100;
  const pointsMines = [1, 2, 3].reduce((s, n) => s + total(coutNiveau(BATIMENTS.mineMetal, n)) / 1000, 0);

  // Une flotte vers elle bloque l'abandon, tant qu'elle n'est pas rentrée.
  mere.vaisseaux = { navette: 1 };
  mere.stock.hydrogene = 1e5;
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, mere.id, coord, 'transport', { navette: 1 })))!;
  assert.match(raison(abandonnerPlanete(m, 0, colonie.id)), /flottes/);
  avancerJusqua(m, f.arrivee);
  assert.match(raison(abandonnerPlanete(m, 0, colonie.id)), /flottes/, 'sur le retour, elle part encore de là-bas');
  avancerJusqua(m, f.retour);
  assert.equal(m.flottes.has(f.id), false);
  m.reliques.mana = colonie.id;
  assert.match(raison(abandonnerPlanete(m, 0, colonie.id)), /relique/);
  m.reliques.mana = null;

  colonie.stock.credits = 5000;
  const tresorAvant = j.credits; // sans y verser les crédits en attente
  assert.ok(abandonnerPlanete(m, 0, colonie.id).ok);
  assert.equal(colonie.detruite, true);
  assert.equal(planeteEn(m, coord), undefined, 'position libre');
  assert.deepEqual(j.planetes, [mere.id]);
  assert.ok(Math.abs(j.pointsInvestis - (100 - pointsMines)) < 1e-9);
  assert.ok(j.credits >= tresorAvant + 5000, 'ses crédits en attente sont versés au trésor');
  // Une commande en retard sur la planète disparue est refusée.
  assert.ok(!construireBatiment(m, 0, colonie.id, 'mineMetal').ok);

  // La planète mère aussi peut être abandonnée : la colonie suivante en tient lieu.
  const autre = creerPlanete(m, j, { ...coord, s: coord.s === 1 ? 2 : coord.s - 1 }, 'Autre');
  assert.ok(abandonnerPlanete(m, 0, mere.id).ok);
  assert.deepEqual(j.planetes, [autre.id]);
  assert.match(raison(abandonnerPlanete(m, 0, autre.id)), /dernière planète/);
});

test('une colonie est fondée avec son stock de départ, en plus de la cargaison du convoi', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const p = m.planetes[0];
  j.recherches.astrophysique = 1;
  p.vaisseaux = { colonisateur: 1, navette: 1 };
  p.stock = res(10_000, 10_000, 10_000);
  const cible = emplacementLibre(m, m.rng, { pMin: 4, pMax: 12 })!;
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, p.id, cible, 'colonisation', { colonisateur: 1, navette: 1 }, res(1000, 0, 500))))!;
  avancerJusqua(m, f.arrivee);
  const colonie = planeteEn(m, cible)!;
  assert.equal(colonie.proprietaire, j.id);
  assert.equal(colonie.stock.metal, REGLES.stockColonie.metal + 1000);
  assert.equal(colonie.stock.cristal, REGLES.stockColonie.cristal);
  assert.equal(colonie.stock.hydrogene, 500);
  assert.equal(REGLES.stockColonie.metal, 5000);
});

test('une attaque victorieuse pille la cible et laisse un champ de débris', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { chasseur: 200, navette: 20 };
  pa.stock.hydrogene = 1e5;
  pb.stock = res(100000, 50000, 20000);
  pb.vaisseaux = { chasseur: 3 };
  pb.defenses = { tourelle: 5 };
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 200, navette: 20 })))!;
  avancerJusqua(m, f.arrivee);
  assert.equal(m.stats.combats, 1);
  assert.equal(pb.vaisseaux.chasseur, undefined);
  assert.ok((pb.defenses.tourelle ?? 0) <= 5);
  assert.ok(total(f.cargaison) > 80000);
  assert.equal(m.debris.size, 1);
  const metalAvant = pa.stock.metal;
  const butin = { ...f.cargaison };
  avancerJusqua(m, f.retour);
  assert.ok(pa.stock.metal > metalAvant + 40000);
  // Le retour de la flotte annonce le butin déposé.
  const [retour] = m.joueurs[0].messages;
  assert.ok(retour.type === 'depot' && retour.motif === 'retour' && retour.mission === 'attaque' && retour.planete === pa.nom);
  assert.deepEqual(retour.type === 'depot' && retour.ressources, butin);
});

test('un champ de débris garde toutes les ressources des unités détruites, sauf les crédits, et le recyclage les ramasse toutes', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { cuirasse: 300, recycleur: 20 };
  pa.stock.hydrogene = 1e6;
  m.joueurs[0].recherches.informatique = 1; // deux créneaux : l'attaque, puis les recycleurs
  // Le maître coûte nourriture, crédits et mana ; le recycleur, métal, cristal, hydrogène et crédits.
  pb.vaisseaux = { maitreMagicien: 3, recycleur: 2 };
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { cuirasse: 300 })))!;
  avancerJusqua(m, f.arrivee);
  assert.equal(f.vaisseaux.cuirasse, 300, 'aucune perte chez l’attaquant');
  const champ = m.debris.get(cleCoord(pb.coord))!;
  const taux = REGLES.tauxDebris;
  const maitre = VAISSEAUX.maitreMagicien.cout;
  const recycleur = VAISSEAUX.recycleur.cout;
  assert.ok(Math.abs(champ.mana - 3 * maitre.mana * taux) < 1e-6);
  assert.ok(Math.abs(champ.nourriture - 3 * maitre.nourriture * taux) < 1e-6);
  assert.ok(Math.abs(champ.hydrogene - 2 * recycleur.hydrogene * taux) < 1e-6);
  assert.ok(Math.abs(champ.metal - 2 * recycleur.metal * taux) < 1e-6);
  assert.equal(champ.credits, 0, 'pas de crédits dans les débris');
  const attendu = { ...champ };

  const r = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'recyclage', { recycleur: 20 })))!;
  avancerJusqua(m, r.arrivee);
  assert.equal(m.debris.has(cleCoord(pb.coord)), false, 'champ vidé');
  for (const k of ['metal', 'cristal', 'hydrogene', 'nourriture', 'mana', 'uranium'] as const) assert.ok(Math.abs(r.cargaison[k] - attendu[k]) < 1e-6, k);
});

test('le rapport laissé par une attaque garde les bâtiments et recherches du rapport d’espionnage précédent', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  const j = m.joueurs[0];
  pa.vaisseaux = { chasseur: 200, navette: 20 };
  pa.stock.hydrogene = 1e5;
  pb.stock = res(100000, 50000, 20000);
  const batiments = { ...pb.batiments, mineMetal: 17 };
  const recherches = { ...b.recherches, espionnage: 3 };
  j.rapports.set(pb.id, { t: m.t, planete: pb.id, proprietaire: b.id, detail: 8, ressources: { ...pb.stock }, batiments, recherches });
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 200, navette: 20 })))!;
  avancerJusqua(m, f.arrivee);
  const r = j.rapports.get(pb.id)!;
  assert.equal(r.combat, true, 'rapport du combat, exploitable pour une deuxième vague');
  assert.ok(!r.exploite);
  assert.equal(r.t, m.t, 'rapport du combat');
  assert.deepEqual(r.batiments, batiments);
  assert.deepEqual(r.recherches, recherches);
  assert.ok(r.vaisseaux && r.defenses, 'flotte et défenses vues au combat');

  // Planète passée à un autre propriétaire depuis le rapport : rien n'est repris.
  const pb2 = installerPlanetePrincipale(m, cible(m))!;
  pb2.stock = res(100000, 50000, 20000);
  j.rapports.set(pb2.id, { t: m.t, planete: pb2.id, proprietaire: b.id, detail: 8, ressources: res(), batiments });
  avancerJusqua(m, f.retour);
  const f2 = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb2.coord, 'attaque', { chasseur: 100, navette: 10 })))!;
  avancerJusqua(m, f2.arrivee);
  assert.equal(j.rapports.get(pb2.id)!.batiments, undefined);
});

test('protection des débutants : ni attaque, ni espionnage, ni frappe contre un joueur cinq fois plus petit', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 300; // sous le plafond (500 à vitesse 1), mais 5 fois plus que la cible
  const b = creerJoueur(m, 'Débutant', null, 0);
  const pb = installerPlanetePrincipale(m, b)!;
  b.pointsInvestis = 40;
  m.joueurs[0].recherches.informatique = 5; // plusieurs créneaux de flotte
  pa.vaisseaux = { chasseur: 10, sonde: 2 };
  pa.stock.hydrogene = 1e5;
  for (const [mission, envoi] of [
    ['attaque', { chasseur: 10 }],
    ['espionnage', { sonde: 1 }],
  ] as const) {
    const r = envoyerFlotte(m, 0, pa.id, pb.coord, mission, envoi);
    assert.ok(!r.ok && /protection des débutants/.test(r.raison), mission);
  }
  m.joueurs[0].recherches.ogives = 1;
  pa.missiles = { missileLeger: 1 };
  const frappe = lancerMissiles(m, 0, pa.id, pb.coord, { missileLeger: 1 });
  assert.ok(!frappe.ok && /protection/.test(frappe.raison));
  // Un transport reste possible, et la protection tombe dès que l'écart se réduit.
  assert.ok(envoyerFlotte(m, 0, pa.id, pb.coord, 'transport', { chasseur: 1 }).ok);
  b.pointsInvestis = 70;
  assert.ok(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 1 }).ok);
  // Au-delà du plafond, plus personne n'est protégé, quel que soit l'écart.
  m.joueurs[0].pointsInvestis = 1e6;
  b.pointsInvestis = 600;
  assert.ok(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 5 }).ok);
});

test('un bot réveillé qui voit une attaque arriver met ses vaisseaux et sa garnison à l’abri, pas ses défenses', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 1000;
  const bot = creerBot(m, new Set());
  const pb = installerPlanetePrincipale(m, bot)!;
  bot.pointsInvestis = 1000;
  bot.bot!.competence = 0.9;
  pb.vaisseaux = { chasseur: 20, infanterie: 30, maitreMagicien: 2 };
  pb.defenses = { tourelle: 10 };
  pa.vaisseaux = { chasseur: 50 };
  pa.stock.hydrogene = 1e5;
  idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 50 }));
  penser(m, bot, false);
  assert.deepEqual([pb.abri.chasseur, pb.abri.infanterie, pb.abri.maitreMagicien], [20, 30, 2]);
  assert.equal(nbUnites(pb.vaisseaux), 0);
  assert.equal(pb.defenses.tourelle, 10, 'les défenses restent');
  assert.equal(pb.abriParDefaut, true);
  // Réveillé à nouveau avant l'arrivée : il ne ressort ni sa flotte ni sa garnison.
  penser(m, bot, false);
  assert.deepEqual([pb.abri.chasseur, pb.abri.infanterie], [20, 30]);
});

test('avant une longue absence, un bot sérieux met sa garnison à l’abri avec sa flotte, et l’en sort au réveil', () => {
  const m = mondeVide();
  const bot = creerBot(m, new Set());
  const pb = installerPlanetePrincipale(m, bot)!;
  bot.bot!.competence = 0.9;
  bot.bot!.profil = 'raideur'; // sans défense magique
  pb.vaisseaux = { cargo: 2, infanterie: 30, exorciste: 5 };
  penser(m, bot, true);
  assert.deepEqual([pb.abri.cargo, pb.abri.infanterie, pb.abri.exorciste], [2, 30, 5]);
  assert.equal(nbUnites(pb.vaisseaux), 0);
  assert.equal(pb.abriParDefaut, true);
  penser(m, bot, false);
  assert.deepEqual([pb.vaisseaux.cargo, pb.vaisseaux.infanterie, pb.vaisseaux.exorciste], [2, 30, 5]);
  assert.equal(nbUnites(pb.abri), 0);
  assert.equal(pb.abriParDefaut, false);
});

test('la défense magique d’un mineur ou d’une tortue reste en position quand le reste se met à l’abri', () => {
  for (const profil of ['mineur', 'tortue'] as const) {
    const m = mondeVide();
    const pa = m.planetes[0];
    m.joueurs[0].pointsInvestis = 1000;
    const bot = creerBot(m, new Set());
    const pb = installerPlanetePrincipale(m, bot)!;
    bot.pointsInvestis = 1000;
    bot.bot!.competence = 0.9;
    bot.bot!.profil = profil;
    const lanceurs = { envouteur: 4, exorciste: 5, kamikaze: 6, technoPretre: 7 };
    pb.vaisseaux = { cargo: 2, infanterie: 30, maitreMagicien: 2, mageDefensif: 3, ...lanceurs };
    // Avant une longue absence…
    penser(m, bot, true);
    assert.deepEqual(pb.vaisseaux, lanceurs, profil);
    assert.deepEqual([pb.abri.cargo, pb.abri.infanterie, pb.abri.maitreMagicien, pb.abri.mageDefensif], [2, 30, 2, 3]);
    // … comme face à une attaque.
    penser(m, bot, false);
    pa.vaisseaux = { chasseur: 50 };
    pa.stock.hydrogene = 1e5;
    idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 50 }));
    penser(m, bot, false);
    assert.deepEqual(pb.vaisseaux, lanceurs, profil);
  }
});

test('la garnison à l’abri compte dans le plafond : le bot ne rachète pas ce qu’il a mis de côté', () => {
  // Une planète menacée, caserne prête, nourriture et crédits abondants (voir `garnisonSansMana`) :
  // troupes commandées selon ce qu'elle a déjà à l'abri.
  const troupesCommandees = (abri: Vaisseaux): number => {
    const m = mondeVide();
    const { bot, pa: pb } = garnisonSansMana(m);
    pb.vaisseaux = {};
    pb.abri = { ...abri };
    const pa = m.planetes[0];
    m.joueurs[0].pointsInvestis = 1000;
    pa.vaisseaux = { chasseur: 50 };
    pa.stock.hydrogene = 1e5;
    // L'attaque en approche garde la garnison à l'abri pendant la réflexion.
    idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 50 }));
    penser(m, bot, false);
    return pb.caserne.reduce((s, lot) => s + lot.restant, 0);
  };
  assert.ok(troupesCommandees({}) > 0, 'sans garnison, elle en forme');
  // 4 000 fantassins (2,4 M, leur nourriture à l'ancien prix) : au-delà du plafond d'un raideur à la mine 20 (1,23 M).
  assert.equal(troupesCommandees({ infanterie: 4000 }), 0, 'sa garnison à l’abri suffit');
});

/** Un raideur (planète `pb`) qui vient d'espionner la planète `pa` du joueur, riche et défendue. */
function raidEnVue(defenses: Defenses, vaisseauxCible: Vaisseaux, vaisseauxBot: Vaisseaux, arcanes = 0) {
  const m = mondeVide();
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 1000;
  pa.stock = res(1e6, 5e5, 1e5);
  pa.defenses = defenses;
  pa.vaisseaux = vaisseauxCible;
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = 'raideur';
  bot.bot!.competence = 0.9;
  bot.recherches.arcanes = arcanes;
  const pb = installerPlanetePrincipale(m, bot)!;
  pb.vaisseaux = vaisseauxBot;
  pb.stock = res(0, 0, 1e7);
  bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: { ...pa.stock }, vaisseaux: { ...vaisseauxCible }, defenses: { ...defenses }, agents: {} });
  penser(m, bot, false);
  const attaques = [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'attaque');
  return { m, bot, pb, attaque: attaques[0] };
}

test('contre des défenses que sa flotte seule ne perce pas, un bot embarque ses troupes, les plus utiles d’abord', () => {
  const defenses = { tourelle: 60 };
  const bot = { chasseur: 10, cargo: 20, ingenieur: 3000, infanterie: 3000, maitreMagicien: 4 };
  const j = { recherches: zeroRecherches() } as Joueur;
  assert.ok(puissance(j, { chasseur: 10 }) < 2 * puissance(j, {}, defenses), 'la flotte seule ne suffit pas');
  const { pb, attaque } = raidEnVue(defenses, {}, bot);
  assert.ok(attaque, 'le raid part');
  assert.equal(attaque.vaisseaux.ingenieur, 1500, 'la moitié des ingénieurs, les plus utiles contre des tourelles');
  assert.ok((attaque.vaisseaux.infanterie ?? 0) <= 1500, 'au plus la moitié de chaque troupe');
  assert.equal(attaque.vaisseaux.maitreMagicien, undefined, 'les maîtres restent former les mages');
  assert.equal(pb.vaisseaux.ingenieur, 1500, 'l’autre moitié garde la planète');
  assert.ok(encombrement(attaque.vaisseaux) <= capaciteCargo(attaque.vaisseaux));
});

test('contre une défense magique, un bot embarque d’abord de quoi bloquer tous ses kamikazes et envoûteurs, Maîtrise des arcanes comprise', () => {
  const cible = { kamikaze: 30, envouteur: 20 };
  const bot = { chasseur: 10, cargo: 200, ingenieur: 3000, infanterie: 3000, exorciste: 200, kamikaze: 500 };
  const sans = raidEnVue({ tourelle: 60 }, cible, bot).attaque;
  assert.ok(sans, 'le raid part');
  assert.equal(sans.vaisseaux.exorciste, 50, 'un par mage adverse');
  // Arcanes 10 : chaque exorciste en bloque deux.
  assert.equal(raidEnVue({ tourelle: 60 }, cible, bot, 10).attaque.vaisseaux.exorciste, 25);
});

test('les statistiques comptent les combats avec troupes et les troupes engagées', () => {
  const { m, attaque } = raidEnVue({ tourelle: 60 }, {}, { chasseur: 10, cargo: 20, ingenieur: 3000, infanterie: 3000 });
  const troupes = (attaque.vaisseaux.ingenieur ?? 0) + (attaque.vaisseaux.infanterie ?? 0);
  avancerJusqua(m, attaque.arrivee);
  assert.equal(m.stats.raidsAvecTroupes, 1);
  assert.equal(m.stats.troupesEngagees, troupes);
});

test('contre une cible sans défense ni troupe, la flotte part seule', () => {
  const { attaque } = raidEnVue({}, { chasseur: 2 }, { chasseur: 400, cargo: 20, infanterie: 1000, ingenieur: 1000 });
  assert.ok(attaque, 'le raid part');
  assert.equal(attaque.vaisseaux.infanterie, undefined);
  assert.equal(attaque.vaisseaux.ingenieur, undefined);
});

test('un bot regroupe ses ressources sur la planète qui attend son bâtiment, qui démarre à leur arrivée', () => {
  const m = mondeVide();
  const bot = creerBot(m, new Set());
  bot.bot!.profil = 'mineur';
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 5;
  const pa = installerPlanetePrincipale(m, bot)!;
  const pb = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: pa.coord.s, sMax: pa.coord.s })!, 'Colonie');
  // Producteurs développés, soutien à jour : le prochain bâtiment coûte cher.
  for (const p of [pa, pb]) {
    Object.assign(p.batiments, {
      mineMetal: 20,
      mineCristal: 18,
      extracteurH: 14,
      fermeHydroponique: 14,
      comptoir: 14,
      centraleSolaire: 26,
      usineRobotique: 10,
      chantierSpatial: 20,
      caserne: 10,
      laboratoire: 10,
      centreEspionnage: 5,
      generateurBouclier: 5,
      domeBouclier: 5,
      tourArcanes: 5,
    });
    recalculer(m, p);
  }
  // La planète mère n'a rien : elle attend son bâtiment. La colonie est riche et a des cargos.
  pa.stock = res();
  pb.stock = res(1e9, 1e9, 1e9, { nourriture: 1e9, credits: 1e9, mana: 1e9, uranium: 1e9 });
  pb.vaisseaux = { cargo: 5000 };
  penser(m, bot, false);

  // Le regroupement, et l'approvisionnement de la recherche et des unités de la planète mère vide.
  const transports = [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'transport');
  assert.ok(transports.length >= 1);
  for (const t of transports) {
    assert.equal(t.origine, pb.id);
    assert.deepEqual(t.cible, pa.coord);
  }
  const f = transports.reduce((a, b) => (b.arrivee > a.arrivee ? b : a));
  assert.ok(transports.some((t) => total(t.cargaison) >= 20_000));
  assert.equal(pa.fileBatiments.length, 1, 'le bâtiment attendu est mis en file');
  const id = pa.fileBatiments[0];
  const niveau = pa.batiments[id] + 1;
  assert.equal(pa.construction, null);
  // Il démarre dès l'arrivée du transport, sans attendre le réveil suivant du bot.
  avancerJusqua(m, f.arrivee);
  const apres = m.planetes[pa.id].construction;
  assert.equal(apres?.batiment, id);
  assert.equal(apres?.niveau, niveau);
});

test('une planète qui épargne pour sa centrale ne cède pas ce qu’il lui faut pour la payer', () => {
  const m = mondeVide();
  const bot = creerBot(m, new Set());
  bot.bot!.profil = 'mineur';
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 5;
  const pa = installerPlanetePrincipale(m, bot)!;
  const pb = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: pa.coord.s, sMax: pa.coord.s })!, 'Colonie');
  for (const p of [pa, pb]) {
    Object.assign(p.batiments, {
      mineMetal: 20,
      mineCristal: 18,
      extracteurH: 14,
      fermeHydroponique: 14,
      comptoir: 14,
      centraleSolaire: 26,
      usineRobotique: 10,
      chantierSpatial: 20,
      caserne: 10,
      laboratoire: 10,
      centreEspionnage: 5,
      generateurBouclier: 5,
      domeBouclier: 5,
      tourArcanes: 5,
    });
  }
  // La colonie manque d'énergie : sa centrale solaire passe avant tout, mais le cristal lui manque.
  pb.batiments.centraleSolaire = 20;
  for (const p of [pa, pb]) recalculer(m, p);
  assert.ok(pb.energie.production < pb.energie.consommation);
  const centrale = coutNiveau(BATIMENTS.centraleSolaire, 21);
  assert.ok(centrale.cristal > 50_000);
  // La planète mère attend son usine, qui ne consomme pas d'énergie.
  pa.stock = res();
  pa.fileBatiments = ['usineRobotique'];
  pb.stock = res(5e6, 50_000, 1e6);
  pb.vaisseaux = { cargo: 5000 };
  penser(m, bot, false);

  const transports = [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'transport');
  assert.equal(transports.length, 1);
  const f = transports[0];
  assert.equal(f.origine, pb.id);
  assert.ok(f.cargaison.metal > 0, 'le métal en trop part');
  assert.equal(f.cargaison.cristal, 0, 'le cristal de la centrale reste');
  assert.ok(pb.stock.cristal >= 50_000);
});

test('l’énergie d’abord : aucune planète de bot ne tombe en déficit par ses propres constructions, même chez les bots peu compétents', () => {
  const m = creerUnivers({ nbBots: 50, graine: 5, avecJoueur: false, etalementArriveesJours: 1, vitesseEco: 1, vitesseFlotte: 2 });
  // Un bot sur deux est peu compétent : il prend ce qu'il peut payer au lieu d'épargner.
  m.joueurs.forEach((j, i) => {
    if (j.bot && i % 2 === 0) j.bot.competence = 0.15;
  });
  avancerJusqua(m, 10 * JOUR);
  assert.ok(m.stats.batiments > 1000, 'les bots doivent construire');
  const planetes = m.joueurs.filter((j) => j.bot).flatMap((j) => j.planetes.map((id) => m.planetes[id]));
  const enDeficit = planetes.filter((p) => p.energie.production < p.energie.consommation);
  assert.deepEqual(enDeficit.map((p) => p.nom), []);
});

test('Ingénierie des soutes : +10 % de soute par niveau, pour le chargement comme pour le pillage', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const j = m.joueurs[0];
  assert.equal(capaciteCargo({ cargo: 10 }, 3), capaciteCargo({ cargo: 10 }) * 1.3);
  pa.vaisseaux = { cargo: 1 };
  pa.stock = res(1e6, 1e6, 1e6);
  const plein = VAISSEAUX.cargo.cargo;
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  assert.equal(envoyerFlotte(m, 0, pa.id, pb.coord, 'transport', { cargo: 1 }, res(plein + 100)).ok, false);
  j.recherches.soutes = 1;
  assert.ok(envoyerFlotte(m, 0, pa.id, pb.coord, 'transport', { cargo: 1 }, res(plein + 100)).ok);
});

test('le réacteur à fission ne demande plus que la Fission contrôlée 5', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  p.stock = res(1e6, 1e6, 1e6, { uranium: 1e5 });
  m.joueurs[0].recherches.fissionControlee = 4;
  assert.equal(construireBatiment(m, 0, p.id, 'reacteurFission').ok, false);
  m.joueurs[0].recherches.fissionControlee = 5;
  assert.equal(p.batiments.centraleFusion, 0);
  assert.ok(construireBatiment(m, 0, p.id, 'reacteurFission').ok);
});

test('dômes de bouclier : absorption en √(dômes), énergie consommée, et un raid trop faible échoue', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pb.batiments.centraleSolaire = 20;
  recalculer(m, pb);
  const avant = pb.energie.consommation;
  pb.batiments.domeBouclier = 4;
  recalculer(m, pb);
  assert.equal(pb.energie.consommation - avant, 4 * DOME.energieParDome);
  assert.equal(absorptionDome(pb, 0), 2 * DOME.absorptionParDome);
  assert.equal(absorptionDome(pb, 2), 2 * DOME.absorptionParDome * 1.2);
  // 20 chasseurs contre 5 tourelles abritées sous 4 dômes : aucune perte pour le défenseur.
  pa.vaisseaux = { chasseur: 20 };
  pa.stock.hydrogene = 1e5;
  pb.defenses = { tourelle: 5 };
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 20 })))!;
  avancerJusqua(m, f.arrivee);
  assert.equal(pb.defenses.tourelle, 5);
  const rapport = m.joueurs[0].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && (rapport.dome ?? 0) > 0);
});

test("le détail d'un rapport d'espionnage dépend du nombre de sondes", () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { sonde: 5 };
  pa.stock.hydrogene = 1000;
  pb.defenses = { tourelle: 2 };

  const f1 = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 1 })))!;
  avancerJusqua(m, f1.arrivee);
  avancerJusqua(m, f1.retour); // la date de retour n'est connue qu'à l'arrivée
  const r1 = m.joueurs[0].rapports.get(pb.id)!;
  assert.ok(r1.ressources && !r1.defenses);

  const f2 = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 4 })))!;
  avancerJusqua(m, f2.arrivee);
  assert.deepEqual(m.joueurs[0].rapports.get(pb.id)!.defenses, { tourelle: 2 });
});

test('une flotte rappelée revient sans livrer, en mettant le temps déjà parcouru', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  const q = creerPlanete(m, m.joueurs[0], emplacementLibre(m, m.rng)!, 'Colonie');
  p.vaisseaux.navette = 1;
  p.stock = res(10000, 0, 1000);
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, p.id, q.coord, 'transport', { navette: 1 }, res(4000))))!;
  const mi = (f.depart + f.arrivee) / 2;
  avancerJusqua(m, mi);
  assert.ok(rappelerFlotte(m, 0, f.id).ok);
  assert.equal(rappelerFlotte(m, 0, f.id).ok, false);
  assert.equal(f.retour, mi + (mi - f.depart));
  avancerJusqua(m, f.arrivee);
  mettreAJour(q, m.t);
  assert.ok(q.stock.metal < 4000, 'rien ne doit être livré');
  avancerJusqua(m, f.retour);
  assert.equal(p.vaisseaux.navette, 1);
  assert.ok(p.stock.metal >= 4000);
});

test('les joueurs humains reçoivent rapports de combat et alertes d’espionnage', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { chasseur: 50, sonde: 3 };
  pa.stock.hydrogene = 1e5;
  m.joueurs[0].recherches.informatique = 1;
  const espion = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 3 })))!;
  const raid = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 50 })))!;
  avancerJusqua(m, Math.max(espion.arrivee, raid.arrivee));

  const types = (j: number) => m.joueurs[j].messages.map((x) => x.type).sort();
  assert.deepEqual(types(0), ['combat', 'espionnage']);
  assert.deepEqual(types(b.id), ['combat', 'espionnageSubi']);
  const combat = m.joueurs[b.id].messages.find((x) => x.type === 'combat');
  assert.ok(combat?.type === 'combat' && combat.role === 'defenseur' && combat.vainqueur === 'attaquant');
});

test('les troupes voyagent dans les soutes : il faut des vaisseaux et de la place', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.stock.hydrogene = 1e5;
  pa.vaisseaux = { navette: 1, infanterie: 2000 };
  const seules = envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { infanterie: 10 });
  assert.ok(!seules.ok && /transportées/.test(seules.raison));
  const tropNombreuses = envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { navette: 1, infanterie: 2000 });
  assert.ok(!tropNombreuses.ok && /place/.test(tropNombreuses.raison));
  const ok = envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { navette: 1, infanterie: 800 });
  assert.ok(ok.ok, 'navette : 4 500 de soute ; 800 fantassins : 4 000');
});

test('un envoûteur vole un vaisseau adverse et le ramène chez lui', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.stock.hydrogene = 1e5;
  pa.vaisseaux = { navette: 1, envouteur: 1 };
  pb.vaisseaux = { cuirasse: 1 };
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { navette: 1, envouteur: 1 })))!;
  avancerJusqua(m, f.arrivee);
  assert.equal(pb.vaisseaux.cuirasse, undefined, 'la cible a perdu son cuirassé');
  assert.equal(f.vaisseaux.cuirasse, 1, 'il rentre avec la flotte');
  const rapport = m.joueurs[0].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.magie?.conversions[0].unite === 'cuirasse');
  assert.equal(m.stats.combatsMagiques, 1);
  assert.equal(m.stats.conversions, 1);
  assert.equal(m.stats.valeurConvertie, valeur(VAISSEAUX.cuirasse.cout));
  avancerJusqua(m, f.retour);
  assert.equal(pa.vaisseaux.cuirasse, 1);
});

test('le puits de mana exige un gisement', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  p.stock = res(1e6, 1e6, 1e6);
  m.joueurs[0].recherches.energie = 5;
  assert.equal(p.gisements.mana, 0, 'pas de gisement sur une planète mère');
  const r = construireBatiment(m, 0, p.id, 'puitsMana');
  assert.ok(!r.ok && /gisement/.test(r.raison));
  p.gisements.mana = 1.5;
  assert.ok(construireBatiment(m, 0, p.id, 'puitsMana').ok);
});

test('les crédits ne se pillent pas', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { chasseur: 50, navette: 20 };
  pa.stock.hydrogene = 1e5;
  pb.stock = res(10000, 10000, 0);
  b.credits = 80000;
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 50, navette: 20 })))!;
  avancerJusqua(m, f.arrivee);
  assert.ok(f.cargaison.metal > 4000, 'le reste est pillé');
  assert.equal(f.cargaison.credits, 0);
  assert.ok(tresor(m, b) >= 80000);
  const rapport = m.joueurs[0].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.piratage === undefined, 'pas de hackers, pas de duel');
});

test('des hackers plus nombreux virent 75 % du trésor, même si l’attaque échoue', () => {
  const m = mondeVide();
  const ja = m.joueurs[0];
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { sonde: 1 };
  pa.stock.hydrogene = 1e4;
  // Les hackers de toutes les planètes comptent ensemble : 6 + 4 contre 9.
  pa.agents = { hacker: 6 };
  const colonie = creerPlanete(m, ja, emplacementLibre(m, m.rng)!, 'Colonie');
  colonie.agents = { hacker: 4 };
  pb.agents = { hacker: 9 };
  pb.defenses = { tourelle: 50 };
  b.credits = 40000;
  const creditsAvant = tresor(m, ja);
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { sonde: 1 })))!;
  avancerJusqua(m, f.arrivee);
  assert.equal(m.flottes.size, 0, 'la sonde est détruite');
  const rapport = m.joueurs[0].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.vainqueur === 'defenseur');
  const p = rapport.piratage!;
  assert.deepEqual([p.hackersAttaquant, p.hackersDefenseur], [10, 9]);
  assert.ok(p.credits >= 30000);
  assert.ok(Math.abs(tresor(m, b) - p.credits / 3) < 2, 'il reste un quart des crédits (à l’arrondi près)');
  assert.ok(tresor(m, ja) >= creditsAvant + p.credits, 'virés sur le trésor de l’attaquant');
  assert.equal(m.joueurs[0].bilan.pirate, p.credits);
  assert.equal(b.bilan.pirateSubi, p.credits);
});

test('à égalité de hackers, rien n’est volé', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { sonde: 1 };
  pa.stock.hydrogene = 1e4;
  pa.agents = { hacker: 5 };
  pb.agents = { hacker: 5 };
  b.credits = 40000;
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { sonde: 1 })))!;
  avancerJusqua(m, f.arrivee);
  const rapport = m.joueurs[b.id].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.piratage?.credits === 0);
  assert.ok(tresor(m, b) >= 40000);
});

test('les hackers se forment au centre d’espionnage et restent sur leur planète', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  const q = creerPlanete(m, m.joueurs[0], emplacementLibre(m, m.rng)!, 'Colonie');
  m.joueurs[0].credits = 10000;
  const sansCentre = construireUnites(m, 0, p.id, 'hacker', 3);
  assert.ok(!sansCentre.ok && /prérequis/.test(sansCentre.raison));
  p.batiments.centreEspionnage = 1;
  assert.ok(construireUnites(m, 0, p.id, 'hacker', 3).ok);
  assert.equal(p.fileEspionnage.length, 1);
  assert.equal(tresor(m, m.joueurs[0]), 10000 - 450, 'payés par le trésor');
  avancerJusqua(m, 3 * p.fileEspionnage[0].dureeUnitaire + 1);
  mettreAJour(p, m.t);
  assert.equal(p.agents.hacker, 3);
  p.vaisseaux.navette = 1;
  p.stock.hydrogene = 1e4;
  const avecHacker: Record<string, number> = { navette: 1, hacker: 1 };
  const r = envoyerFlotte(m, 0, p.id, q.coord, 'transport', avecHacker);
  assert.ok(!r.ok, 'un hacker ne monte pas dans une flotte');
});

test('l’Entraînement mystique renforce les troupes, pas les vaisseaux', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const avant = groupesCombat(j, { infanterie: 1, chasseur: 1 });
  j.recherches.entrainementMystique = 5;
  const apres = groupesCombat(j, { infanterie: 1, chasseur: 1 });
  const g = (gs: typeof avant, id: string) => gs.find((x) => x.unite === id)!;
  assert.ok(Math.abs(g(apres, 'infanterie').attaque - g(avant, 'infanterie').attaque * 1.5) < 1e-9);
  assert.ok(Math.abs(g(apres, 'infanterie').coque - g(avant, 'infanterie').coque * 1.5) < 1e-9);
  assert.equal(g(apres, 'chasseur').attaque, g(avant, 'chasseur').attaque);
});

test('la Divination ajoute du détail aux rapports d’espionnage', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { sonde: 1 };
  pa.stock.hydrogene = 1000;
  pb.defenses = { tourelle: 2 };
  m.joueurs[0].recherches.divination = 2; // 1 sonde + 2 = détail 3 : défenses visibles
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 1 })))!;
  avancerJusqua(m, f.arrivee);
  assert.deepEqual(m.joueurs[0].rapports.get(pb.id)!.defenses, { tourelle: 2 });
});

test('munitions à l’uranium : payées au départ, brûlées au combat, rendues si la flotte est rappelée', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { croiseur: 100 };
  pa.stock.hydrogene = 1e6;
  pa.stock.uranium = 1000;
  const refus = envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { croiseur: 10 }, res(), 1, true);
  assert.ok(!refus.ok && /Armement/.test(refus.raison));
  m.joueurs[0].recherches.armement = 6;

  const rappel = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { croiseur: 10 }, res(), 1, true)))!;
  assert.equal(rappel.munitions, 38);
  assert.equal(pa.stock.uranium, 1000 - 38);
  rappelerFlotte(m, 0, rappel.id);
  avancerJusqua(m, rappel.retour);
  assert.ok(pa.stock.uranium >= 1000, 'munitions rendues');

  // Le défenseur, Armement 6 lui aussi, puise dans son stock : il n'en a que la moitié.
  b.recherches.armement = 6;
  pb.defenses = { tourelle: 40 }; // 3 000 d'attaque : 30 uranium
  pb.stock.uranium = 15;
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { croiseur: 90 }, res(), 1, true)))!;
  avancerJusqua(m, f.arrivee);
  const rapport = m.joueurs[0].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.munitions);
  assert.deepEqual(rapport.munitions.attaquant, { uranium: 342, bonus: 0.2 });
  assert.equal(rapport.munitions.defenseur.uranium, 15);
  assert.ok(Math.abs(rapport.munitions.defenseur.bonus - 0.1) < 1e-9, 'bonus réduit de moitié');
  assert.equal(pb.stock.uranium, 0);
});

// ── Abri et missiles ──

test('les unités à l’abri ne combattent pas, partent en flotte et y reviennent si demandé', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { chasseur: 200 };
  pa.stock.hydrogene = 1e6;
  pb.vaisseaux = { cuirasse: 5, chasseur: 10 };
  assert.ok(abriter(m, b.id, pb.id, { cuirasse: 5 }, true).ok);
  assert.ok(!abriter(m, b.id, pb.id, { cuirasse: 1 }, true).ok, 'plus aucun cuirassé en position');
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 200 })))!;
  avancerJusqua(m, f.arrivee);
  assert.equal(pb.vaisseaux.chasseur, undefined, 'les chasseurs en position sont détruits');
  assert.equal(pb.abri.cuirasse, 5, 'les cuirassés à l’abri sont intacts');

  // Une flotte part de l'abri, et y revient si le réglage le demande.
  pb.stock.hydrogene = 1e6;
  assert.ok(definirAbriParDefaut(m, b.id, pb.id, true).ok);
  const g = m.flottes.get(idFlotte(envoyerFlotte(m, b.id, pb.id, pa.coord, 'transport', { cuirasse: 5 })))!;
  assert.equal(pb.abri.cuirasse, undefined);
  avancerJusqua(m, g.arrivee);
  avancerJusqua(m, g.retour);
  assert.equal(pb.abri.cuirasse, 5);
  assert.equal(pb.vaisseaux.cuirasse, undefined);
});

test('frappe : le bouclier arrête les premiers missiles, les autres frappent sans remise en état', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const j = m.joueurs[0];
  const b = cible(m);
  const pb = creerPlanete(m, b, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: pa.coord.s, sMax: pa.coord.s }, 50)!, 'Cible');
  j.recherches.ogives = 1;
  pa.batiments.siloMissiles = 1;
  pa.stock = res(1e6, 1e6, 1e6, { uranium: 1e6 });
  assert.ok(construireUnites(m, 0, pa.id, 'missileLeger', 10).ok);
  const plein = construireUnites(m, 0, pa.id, 'missileLeger', 1);
  assert.ok(!plein.ok && /silo/.test(plein.raison), '10 emplacements au niveau 1');
  assert.equal(pa.chantier.length, 0, 'les missiles ont leur propre file : le chantier reste libre');
  avancerJusqua(m, m.t + 10 * pa.fileSilo[0].dureeUnitaire + 1);
  mettreAJour(pa, m.t);
  assert.equal(pa.missiles.missileLeger, 10);

  // Cible : 100 de bouclier (1 générateur, énergie suffisante), 50 tourelles.
  pb.batiments.generateurBouclier = 1;
  pb.batiments.centraleSolaire = 5;
  recalculer(m, pb);
  pb.bouclierNucleaire = { valeur: 100, t: m.t };
  pb.defenses = { tourelle: 50 };
  const f = m.flottes.get(idFlotte(lancerMissiles(m, 0, pa.id, pb.coord, { missileLeger: 10 })))!;
  assert.equal(j.flottesEnVol, 0, 'une frappe n’occupe pas de créneau de flotte');
  assert.ok(!rappelerFlotte(m, 0, f.id).ok);
  avancerJusqua(m, f.arrivee);
  assert.equal(m.flottes.size, 0);
  const rapport = j.messages.find((x) => x.type === 'frappe');
  assert.ok(rapport?.type === 'frappe');
  assert.deepEqual(rapport.arretes, { missileLeger: 5 }, '5 × 20 de pénétration = 100 de bouclier');
  assert.equal(rapport.bouclierApres, 0);
  // 5 missiles passent : 2 500 dégâts, 5 tourelles touchées absorbent 100 → 2 400 / 210 = 11 tourelles.
  assert.equal(pb.defenses.tourelle, 39, 'pas de remise en état après une frappe');
  assert.equal(m.stats.missilesTires, 10);
  assert.equal(m.stats.valeurMissilesTires, 10 * valeur(MISSILES.missileLeger.cout));
  assert.equal(m.stats.missilesArretes, 5);
  assert.equal(m.stats.valeurDetruiteParMissiles, 11 * valeur(DEFENSES.tourelle.cout));
});

test('contre-batterie : les missiles qui passent détruisent ceux du silo visé, les plus lourds d’abord', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const j = m.joueurs[0];
  const b = cible(m);
  const pb = creerPlanete(m, b, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: pa.coord.s, sMax: pa.coord.s }, 50)!, 'Cible');
  j.recherches.ogives = 2;
  pa.missiles = { missileContreBatterie: 3 };
  pb.missiles = { missileLourd: 1, missileMoyen: 2, missileLeger: 5 };
  pb.defenses = { tourelle: 10 };
  // Pas de bouclier : 3 missiles × 3 emplacements = 9 → le lourd (5), puis les deux moyens (2 × 2).
  const f = m.flottes.get(idFlotte(lancerMissiles(m, 0, pa.id, pb.coord, { missileContreBatterie: 3 })))!;
  avancerJusqua(m, f.arrivee);
  assert.deepEqual(pb.missiles, { missileLeger: 5 });
  assert.equal(pb.defenses.tourelle, 10, 'la contre-batterie ne touche pas aux défenses');
  const rapport = j.messages.find((x) => x.type === 'frappe');
  assert.ok(rapport?.type === 'frappe');
  assert.deepEqual(rapport.missilesDetruits, { missileLourd: 1, missileMoyen: 2 });
});

test('un missile se fabrique dix fois plus lentement qu’une unité de même coût', () => {
  const m = mondeVide();
  const cout = MISSILES.missileLeger.cout;
  assert.equal(dureeMissile(m, cout, 2), 10 * dureeUnite(m, cout, 2));
});

test('un rapport détaillé montre les missiles en stock et le bouclier anti-nucléaire', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { sonde: 5 };
  pa.stock.hydrogene = 1e4;
  pb.missiles = { missileLeger: 7, missileMoyen: 2 };
  pb.batiments.generateurBouclier = 9;
  pb.batiments.centraleSolaire = 12;
  recalculer(m, pb);
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 4 })))!;
  avancerJusqua(m, f.arrivee);
  const r = m.joueurs[0].rapports.get(pb.id)!;
  assert.deepEqual(r.missiles, { missileLeger: 7, missileMoyen: 2 });
  assert.equal(r.bouclierNucleaire?.max, 300, '100 × √9');
  assert.ok(r.bouclierNucleaire!.valeur > 0 && r.bouclierNucleaire!.valeur <= 300, 'en recharge depuis la création de la planète');
});

test('le bouclier anti-nucléaire vaut 100 × √(générateurs) et se recharge de 10 % par heure', () => {
  const m = mondeVide();
  const p = m.planetes[0];
  p.batiments.generateurBouclier = 4;
  p.batiments.centraleSolaire = 10;
  recalculer(m, p);
  assert.equal(bouclierNucleaireMax(p), 200);
  p.bouclierNucleaire = { valeur: 0, t: 0 };
  const v = rythmeEco(m.config);
  assert.ok(Math.abs(bouclierNucleaireA(p, (5 * HEURE) / v, v) - 100) < 1e-9);
  assert.equal(bouclierNucleaireA(p, (50 * HEURE) / v, v), 200, 'plafonné au maximum');
  p.batiments.centraleSolaire = 0; // plus assez d'énergie : le bouclier s'effondre avec elle
  recalculer(m, p);
  assert.equal(bouclierNucleaireMax(p), 0);
});

function empreinte(m: Monde): string {
  return JSON.stringify({
    t: m.t,
    stats: m.stats,
    top: classement(m)
      .slice(0, 25)
      .map((l) => [l.joueur.nom, Math.round(l.points * 1000)]),
  });
}

test('même graine → même univers ; autre graine → autre univers', () => {
  const simuler = (graine: number): string => {
    const m = creerUnivers({ nbBots: 150, graine, avecJoueur: false, etalementArriveesJours: 1, vitesseEco: 0.5, vitesseFlotte: 1 });
    avancerJusqua(m, 4 * JOUR);
    assert.ok(m.stats.batiments > 1000, 'les bots doivent construire');
    return empreinte(m);
  };
  assert.equal(simuler(42), simuler(42));
  assert.notEqual(simuler(42), simuler(43));
});

test("le rattrapage par tranches donne exactement le même monde qu'une avance d'un bloc", async () => {
  const options = { nbBots: 100, graine: 9, avecJoueur: true, etalementArriveesJours: 1, vitesseEco: 0.5, vitesseFlotte: 1 };
  const direct = creerUnivers(options);
  avancerJusqua(direct, 3 * JOUR);

  const parTranches = creerUnivers(options);
  const progression: number[] = [];
  await rattraper(parTranches, 3 * JOUR, { progression: (fait, aFaire) => progression.push(fait / aFaire) });

  assert.equal(empreinte(parTranches), empreinte(direct));
  assert.equal(progression.at(-1), 1);
  assert.ok(progression.length > 1);
});

/**
 * Un raideur dont la planète a une garnison d'infanterie, une caserne 1 (seule l'infanterie y est
 * débloquée), une tour des arcanes 2, de la nourriture et des crédits, mais pas de mana.
 */
/** Des unités magiques en formation : maîtres à la caserne, lanceurs de sorts et mages dans la file des arcanes. */
function magesEnFormation(p: Planete): boolean {
  return [...p.caserne, ...p.fileArcanes].some((l) => Object.hasOwn(VAISSEAUX, l.unite) && VAISSEAUX[l.unite as IdVaisseau].cout.mana > 0);
}

function garnisonSansMana(m: Monde) {
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = 'raideur';
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 4;
  const pa = installerPlanetePrincipale(m, bot)!;
  Object.assign(pa.batiments, { mineMetal: 20, comptoir: 5, caserne: 1, tourArcanes: 2 });
  recalculer(m, pa);
  pa.stock = res(0, 0, 0, { nourriture: 1e7, credits: 1e7 });
  pa.vaisseaux = { infanterie: 200 };
  const garnison = compositionDuBot(PROFILS.raideur, m.config.graine, bot.id).garnison;
  assert.ok(garnison.infanterie, 'sa garnison compte de l’infanterie');
  assert.ok(Object.keys(garnison).some((id) => VAISSEAUX[id as IdVaisseau].cout.mana > 0), 'et des unités magiques');
  return { bot, pa };
}

test('une garnison qui attend du mana le reçoit d’une autre planète du bot, puis forme ses mages', () => {
  const m = mondeVide();
  const { bot, pa } = garnisonSansMana(m);
  const pb = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: pa.coord.s, sMax: pa.coord.s })!, 'Colonie');
  pb.stock = res(0, 0, 1e6, { mana: 1e6 });
  pb.vaisseaux = { cargo: 10 };
  penser(m, bot, false);
  assert.equal(pa.caserne.length, 0, 'pas d’infanterie : le mana arrive');
  const transports = [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'transport');
  assert.equal(transports.length, 1);
  const f = transports[0];
  assert.equal(f.origine, pb.id);
  assert.deepEqual(f.cible, pa.coord);
  assert.ok(f.cargaison.mana > 0 && total(f.cargaison) === f.cargaison.mana, 'du mana seulement');
  avancerJusqua(m, f.arrivee);
  penser(m, bot, false);
  assert.ok(magesEnFormation(pa), 'les mages sont en formation');
});

test('quand le mana est en vente, la planète qui en manque l’achète elle-même, puis forme ses mages', () => {
  const m = mondeVide();
  const { bot, pa } = garnisonSansMana(m);
  const vendeuse = m.planetes[0];
  vendeuse.batiments.comptoir = 1;
  vendeuse.stock.mana = 1e6;
  assert.ok(placerOrdre(m, 0, vendeuse.id, 'vente', 'mana', 1e6, m.bourse.reference.mana * 0.9).ok);
  penser(m, bot, false);
  assert.ok(pa.stock.mana > 0, 'le mana acheté arrive sur la planète');
  assert.equal(pa.caserne.length, 0, 'elle l’attendait sans acheter d’infanterie');
  penser(m, bot, false);
  assert.ok(magesEnFormation(pa), 'les mages sont en formation');
});

test('une recherche qui manque de métal et de cristal les reçoit d’une autre planète du bot, puis démarre', () => {
  const m = mondeVide();
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = 'raideur';
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 4;
  const pa = installerPlanetePrincipale(m, bot)!;
  // Recherches avancées : la suivante coûte trop cher pour une seule planète. L'Astrophysique est hors jeu (déjà
  // au-delà de son objectif) : elle demande aussi de l'hydrogène, et passerait en tête.
  for (const id of IDS_RECHERCHES) bot.recherches[id] = 7;
  bot.recherches.astrophysique = 20;
  Object.assign(pa.batiments, { mineMetal: 24, laboratoire: 12 });
  recalculer(m, pa);
  pa.stock = res(0, 0, 0, { credits: 1e6 });
  const pb = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: pa.coord.s, sMax: pa.coord.s })!, 'Colonie');
  pb.stock = res(1e7, 1e7, 1e7, { credits: 1e7 });
  pb.vaisseaux = { cargo: 200 };
  penser(m, bot, false);
  assert.equal(bot.recherche, null, 'le laboratoire attend');
  const transports = [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'transport');
  assert.equal(transports.length, 1);
  const f = transports[0];
  assert.equal(f.origine, pb.id);
  assert.deepEqual(f.cible, pa.coord);
  assert.ok(f.cargaison.metal + f.cargaison.cristal > 0 && f.cargaison.mana === 0, 'des ressources de base');
  avancerJusqua(m, f.arrivee);
  penser(m, bot, false);
  assert.notEqual(bot.recherche, null, 'la recherche est lancée');
});

test('si le mana ne peut pas venir (aucune autre planète, rien en vente), la garnison prend l’unité payable suivante', () => {
  const m = mondeVide();
  const { bot, pa } = garnisonSansMana(m);
  penser(m, bot, false);
  assert.ok(pa.caserne.some((l) => l.unite === 'infanterie'), 'de l’infanterie, même en avance sur sa part');
  assert.equal(pa.fileArcanes.length, 0);
});

// ── Bourse : retour des prix vers la valeur de base ──

/** Un bot établi (mine 10) avec un comptoir, sans laboratoire ni caserne : il n'a besoin ni de mana ni d'uranium. */
function marchand(m: Monde) {
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.competence = 0.9;
  const p = installerPlanetePrincipale(m, bot)!;
  Object.assign(p.batiments, { mineMetal: 10, comptoir: 1, laboratoire: 0, caserne: 0 });
  recalculer(m, p);
  return { bot, p };
}

test('un bot qui a des crédits en trop achète ce qui est bradé, jusqu’à un stock confortable', () => {
  const achatsDeMana = (prix: number) => {
    const m = mondeVide();
    const { bot, p } = marchand(m);
    p.stock = res(0, 0, 0, { credits: 1e7 });
    m.bourse.reference.mana = prix;
    penser(m, bot, false);
    return m.bourse.ordres.filter((o) => o.joueur === bot.id && o.sens === 'achat' && o.ressource === 'mana');
  };
  assert.equal(achatsDeMana(VALEUR.mana).length, 0, 'à sa valeur de base : rien');
  const auPlancher = achatsDeMana(0.3 * VALEUR.mana);
  assert.equal(auPlancher.length, 1, 'au plancher : il en achète');
  // Pas de spéculation : au plus 20 000 × (1 + 10 / 5) de mana, alors que ses crédits en paieraient des millions.
  assert.ok(auPlancher[0].quantite >= 100 && auPlancher[0].quantite <= 60_000, `${auPlancher[0].quantite}`);
});

test('sous sa valeur de base, un bot garde son stock au lieu de le brader', () => {
  const metalEnVente = (prix: number): boolean => {
    const m = mondeVide();
    const { bot, p } = marchand(m);
    p.stock = res(200_000);
    m.bourse.reference.metal = prix;
    // Un acheteur au carnet, à un prix qu'aucune vente n'atteint : le métal trouve preneur.
    const pa = m.planetes[0];
    pa.batiments.comptoir = 1;
    pa.stock.credits = 1e6;
    assert.ok(placerOrdre(m, 0, pa.id, 'achat', 'metal', 1000, 0.01).ok);
    // Le bot ne passe à la bourse qu'à certains réveils.
    for (let i = 0; i < 60; i++) penser(m, bot, false);
    return m.bourse.ordres.some((o) => o.joueur === bot.id && o.sens === 'vente' && o.ressource === 'metal');
  };
  assert.ok(metalEnVente(VALEUR.metal), 'à sa valeur de base, il vend son surplus');
  // Au plancher, sa réserve est 11 fois plus grosse : 330 000 au lieu de 30 000.
  assert.ok(!metalEnVente(0.3 * VALEUR.metal), 'au plancher, il le garde');
});

test('quand c’est cher, un bot ne convertit qu’une part de ses crédits en trop', () => {
  const metalCommande = (facteur: number): number => {
    const m = mondeVide();
    const { bot, p } = marchand(m);
    p.stock = res(0, 0, 0, { credits: 1e7 });
    // Un chantier en cours : aucun bâtiment visé, le bot convertit ses crédits en trop (en métal, faute de stock).
    p.construction = { batiment: 'mineMetal', niveau: 11, fin: m.t + JOUR };
    for (const r of ['metal', 'cristal', 'hydrogene'] as const) m.bourse.reference[r] = facteur * VALEUR[r];
    penser(m, bot, false);
    return m.bourse.ordres.filter((o) => o.joueur === bot.id && o.sens === 'achat' && o.ressource === 'metal').reduce((s, o) => s + o.quantite, 0);
  };
  const normal = metalCommande(1);
  const cher = metalCommande(2);
  assert.ok(normal > 0);
  // Deux fois plus cher : deux fois moins par crédit, et un quart seulement de ce qu'il voulait.
  assert.ok(cher > 0 && cher <= 0.15 * normal, `${cher} contre ${normal}`);
});

test('quand le mana est cher, la planète qui en manque n’en commande qu’une part', () => {
  const manaCommande = (facteur: number): number => {
    const m = mondeVide();
    const { bot } = garnisonSansMana(m);
    m.bourse.reference.mana = facteur * VALEUR.mana;
    penser(m, bot, false);
    return m.bourse.ordres.filter((o) => o.joueur === bot.id && o.sens === 'achat' && o.ressource === 'mana').reduce((s, o) => s + o.quantite, 0);
  };
  const normal = manaCommande(1);
  const cher = manaCommande(3);
  assert.ok(normal > 0);
  // Trois fois sa valeur : un neuvième du besoin.
  assert.ok(cher > 0 && cher <= Math.ceil(normal / 9) + 1, `${cher} contre ${normal}`);
});

test('le corrupteur lance plusieurs réseaux par réveil, au-delà de son niveau d’Espionnage ; un raideur s’en tient à ce niveau', () => {
  for (const profil of ['corrupteur', 'raideur'] as const) {
    const m = mondeVide();
    const bot = creerBot(m, new Set());
    bot.pointsInvestis = 1000;
    bot.bot!.profil = profil;
    bot.bot!.competence = 0.9;
    bot.recherches.espionnage = 1;
    const pa = installerPlanetePrincipale(m, bot)!;
    Object.assign(pa.batiments, { mineMetal: 20, comptoir: 5, centreEspionnage: 2 });
    recalculer(m, pa);
    pa.stock = res(0, 0, 0, { credits: 1e9 });
    pa.agents.espion = 400;
    // Quatre cibles riches, établies, dont le bot a vu les bâtiments.
    for (let k = 0; k < 4; k++) {
      const b = cible(m);
      b.pointsInvestis = 1e6;
      const q = creerPlanete(m, b, emplacementLibre(m, m.rng)!, `Cible ${k}`);
      Object.assign(q.batiments, { mineMetal: 28, mineCristal: 26, extracteurH: 20, centraleSolaire: 34 });
      recalculer(m, q);
      bot.rapports.set(q.id, { t: m.t, planete: q.id, proprietaire: b.id, detail: 6, ressources: res(), batiments: { ...q.batiments } });
    }
    penser(m, bot, false);
    if (profil === 'corrupteur') assert.equal(bot.reseaux.length, PROFILS.corrupteur.corruption!.parReveil, 'trois réseaux en un réveil');
    else assert.equal(bot.reseaux.length, 1, 'Espionnage 1 : un seul réseau');
  }
});

// ── Flottes des bots : rassemblement, chasse aux flottes, frappe puis raid, riposte, défense ──

/** Un raideur sérieux (compétence 0,9, Informatique 6), riche en hydrogène, dont la base est à 5 systèmes de la planète `pa` du joueur. */
function raideurPres(m: Monde) {
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 1000;
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = 'raideur';
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 6;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const pb = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: s, sMax: s })!, 'Base');
  pb.stock = res(0, 0, 1e7);
  return { pa, bot, pb };
}

function colonieDe(m: Monde, bot: Joueur, p: Planete): Planete {
  const q = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: p.coord.g, sMin: p.coord.s + 1, sMax: p.coord.s + 3 })!, 'Colonie');
  q.stock = res(0, 0, 1e7);
  return q;
}

function flottesDe(m: Monde, j: Joueur, mission: string) {
  return [...m.flottes.values()].filter((f) => f.proprietaire === j.id && f.mission === mission);
}

test('un raideur rassemble sur sa base la flotte de combat de ses colonies, même quand elle est partie en raid', () => {
  const m = mondeVide();
  const { pa, bot, pb } = raideurPres(m);
  pb.vaisseaux = { croiseur: 500 };
  const colonie = colonieDe(m, bot, pb);
  colonie.vaisseaux = { croiseur: 60, recycleur: 4, cargo: 10 };
  // La flotte de la base est en raid : elle y reviendra, la base ne change pas.
  idFlotte(envoyerFlotte(m, bot.id, pb.id, pa.coord, 'attaque', { croiseur: 500 }));
  penser(m, bot, false);
  const rassemblees = flottesDe(m, bot, 'stationnement');
  assert.equal(rassemblees.length, 1);
  assert.equal(rassemblees[0].origine, colonie.id);
  assert.deepEqual(rassemblees[0].cible, pb.coord);
  assert.deepEqual(rassemblees[0].vaisseaux, { croiseur: 60, recycleur: 4 }, 'les cargos restent pour les envois entre planètes');
  assert.equal(m.stats.rassemblements, 1);
  avancerJusqua(m, rassemblees[0].arrivee);
  assert.ok((pb.vaisseaux.croiseur ?? 0) + (pb.abri.croiseur ?? 0) >= 60);
});

test('les débris comptent dans le gain : avec des recycleurs, un bot attaque une flotte sans butin, et ses recycleurs suivent l’attaque', () => {
  const chasse = (recycleurs: number) => {
    const m = mondeVide();
    const { pa, bot, pb } = raideurPres(m);
    pa.stock = res();
    pa.vaisseaux = { croiseur: 40 };
    pb.vaisseaux = { croiseur: 400, recycleur: recycleurs };
    bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: res(), vaisseaux: { croiseur: 40 }, defenses: {}, agents: {} });
    penser(m, bot, false);
    return { m, attaque: flottesDe(m, bot, 'attaque')[0], recyclage: flottesDe(m, bot, 'recyclage')[0] };
  };
  assert.equal(chasse(0).attaque, undefined, 'sans recycleurs, rien à gagner');
  const { m, attaque, recyclage } = chasse(30);
  assert.ok(attaque && recyclage);
  assert.equal(m.stats.chasses, 1);
  assert.equal(m.stats.recyclagesSuivis, 1);
  assert.ok(recyclage.arrivee >= attaque.arrivee + 60, 'les recycleurs arrivent juste après le combat');
  avancerJusqua(m, recyclage.arrivee);
  assert.ok(m.stats.recyclage > 0, 'ils ramassent les débris');
});

test('après une frappe de missiles, le bot sonde la cible juste après l’impact et la pille si la voie est ouverte', () => {
  const m = mondeVide();
  const { pa, bot, pb } = raideurPres(m);
  pa.stock = res(1e6, 5e5);
  pa.defenses = { tourelle: 300 };
  bot.recherches.ogives = 1;
  pb.vaisseaux = { chasseur: 30, cargo: 60, sonde: 10 };
  pb.missiles = { missileLeger: 40 };
  bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: { ...pa.stock }, vaisseaux: {}, defenses: { tourelle: 300 }, agents: {} });
  const attendu = penser(m, bot, false);
  assert.equal(flottesDe(m, bot, 'attaque').length, 0, 'les tourelles arrêtent le raid');
  const frappe = flottesDe(m, bot, 'frappe')[0];
  const sondes = flottesDe(m, bot, 'espionnage')[0];
  assert.ok(frappe && sondes);
  assert.deepEqual(sondes.cible, pa.coord);
  assert.ok(sondes.arrivee >= frappe.arrivee + 60, 'les sondes arrivent après l’impact');
  assert.equal(attendu, sondes.arrivee, 'il reste connecté pour lire le rapport');
  assert.equal(m.stats.sondagesApresFrappe, 1);

  avancerJusqua(m, sondes.arrivee);
  const rapport = bot.rapports.get(pa.id)!;
  assert.ok(!rapport.exploite && rapport.t >= frappe.arrivee);
  const restantes = rapport.defenses?.tourelle ?? 0;
  assert.ok(restantes < 300, 'le rapport montre les tourelles détruites');
  // Une flotte qui perce ce qui reste, mais pas les 300 tourelles d'avant la frappe.
  const j = { recherches: zeroRecherches() } as Joueur;
  let n = 1;
  while (puissance(j, { chasseur: n }) < 2.05 * puissance(j, {}, { tourelle: restantes })) n++;
  assert.ok(puissance(j, { chasseur: n }) < 2 * puissance(j, {}, { tourelle: 300 }));
  pb.vaisseaux.chasseur = n;
  penser(m, bot, false);
  assert.equal(flottesDe(m, bot, 'attaque').length, 1, 'le raid suit la frappe');
});

test('riposte : un bot attaqué sonde la planète d’où vient l’attaque, et la pille seulement s’il arrive avant le retour de sa flotte', () => {
  const m = mondeVide();
  const { pa, bot, pb } = raideurPres(m);
  pa.vaisseaux = { chasseur: 50 };
  pa.stock.hydrogene = 1e6;
  pb.vaisseaux = { croiseur: 100, cargo: 50, sonde: 10 };
  idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 50 }));
  penser(m, bot, false);
  const sondes = flottesDe(m, bot, 'espionnage');
  assert.equal(sondes.length, 1);
  assert.deepEqual(sondes[0].cible, pa.coord);
  assert.equal(m.stats.ripostes, 1);

  // Le rapport montre la planète dégarnie : le raid part tant qu'il arrive avant le retour des chasseurs.
  const raidSurLAgresseur = (avance: number): boolean => {
    const m = mondeVide();
    const { pa, bot, pb } = raideurPres(m);
    pa.vaisseaux = { chasseur: 50 };
    pa.stock = res(1e6, 5e5, 1e6);
    const hostile = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 50 })))!;
    avancerJusqua(m, m.t + avance * (hostile.arrivee - hostile.depart));
    pb.vaisseaux = { croiseur: 100, cargo: 50 };
    bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: { ...pa.stock }, vaisseaux: {}, defenses: {}, agents: {} });
    penser(m, bot, false);
    return flottesDe(m, bot, 'attaque').length > 0;
  };
  assert.ok(raidSurLAgresseur(0), 'aussitôt : il arrive bien avant le retour');
  assert.ok(!raidSurLAgresseur(0.9), 'trop tard : les chasseurs seraient rentrés');
});

test('face à une attaque qu’il voit venir (Divination 3), un bot envoie la flotte de sa base défendre sa colonie', () => {
  const defense = (divination: number) => {
    const m = mondeVide();
    const { pa, bot, pb } = raideurPres(m);
    bot.recherches.divination = divination;
    pa.vaisseaux = { chasseur: 100 };
    pa.stock.hydrogene = 1e6;
    pb.vaisseaux = { croiseur: 300 };
    const colonie = colonieDe(m, bot, pb);
    const hostile = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, colonie.coord, 'attaque', { chasseur: 100 })))!;
    penser(m, bot, false);
    return { m, colonie, hostile, renforts: flottesDe(m, bot, 'stationnement') };
  };
  assert.equal(defense(0).renforts.length, 0, 'sans Divination, il ne connaît pas la flotte adverse');
  const { m, colonie, hostile, renforts } = defense(3);
  assert.equal(renforts.length, 1);
  assert.deepEqual(renforts[0].cible, colonie.coord);
  assert.ok(renforts[0].arrivee < hostile.arrivee, 'le renfort arrive avant l’ennemi');
  assert.equal(m.stats.renforts, 1);
  assert.equal(colonie.abriParDefaut, false, 'le renfort arrivera en position');
  avancerJusqua(m, hostile.arrivee);
  assert.ok((colonie.vaisseaux.croiseur ?? 0) > 250, 'la colonie a repoussé l’attaque');
  assert.equal(m.stats.pillage, 0);
});

test('il rappelle une attaque partie de la planète menacée si elle rentre à temps pour la défendre', () => {
  const m = mondeVide();
  const { pa, bot, pb } = raideurPres(m);
  bot.recherches.divination = 3;
  pb.vaisseaux = { croiseur: 300 };
  const raid = m.flottes.get(idFlotte(envoyerFlotte(m, bot.id, pb.id, pa.coord, 'attaque', { croiseur: 300 })))!;
  avancerJusqua(m, m.t + 100);
  pa.vaisseaux = { chasseur: 100 };
  pa.stock.hydrogene = 1e6;
  const hostile = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { chasseur: 100 })))!;
  penser(m, bot, false);
  assert.equal(m.stats.rappels, 1);
  assert.ok(raid.enRetour && raid.retour < hostile.arrivee, 'le raid rentre avant l’ennemi');
  avancerJusqua(m, hostile.arrivee);
  assert.ok((pb.vaisseaux.croiseur ?? 0) > 250, 'la base a repoussé l’attaque');
});

// ── Raids des bots : deuxième vague, flotte partagée, fermes, carburant ; file avant l'absence, alerte d'espionnage ──

test('deuxième vague : le rapport du combat montre ce qui reste, et le bot revient le chercher', () => {
  const m = mondeVide();
  const { pa, bot, pb } = raideurPres(m);
  pa.stock = res(1e8, 5e7);
  pb.vaisseaux = { cargo: 40 };
  bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: { ...pa.stock }, vaisseaux: {}, defenses: {}, agents: {} });
  penser(m, bot, false);
  const premiere = flottesDe(m, bot, 'attaque')[0];
  assert.ok(premiere, 'premier raid');
  avancerJusqua(m, premiere.arrivee);
  const r = bot.rapports.get(pa.id)!;
  assert.ok(r.combat && !r.exploite, 'le rapport du combat reste exploitable');
  pb.vaisseaux.cargo = 40;
  penser(m, bot, false);
  const vagues = flottesDe(m, bot, 'attaque').filter((f) => !f.enRetour);
  assert.equal(vagues.length, 1);
  assert.deepEqual(vagues[0].cible, pa.coord);
  assert.equal(m.stats.deuxiemesVagues, 1);
});

test('contre deux cibles défendues, un bot compétent partage sa flotte ; un bot faible engage tout sur la première', () => {
  const raids = (competence: number) => {
    const m = mondeVide();
    const { pa, bot, pb } = raideurPres(m);
    bot.bot!.competence = competence;
    const b = cible(m);
    const pc = installerPlanetePrincipale(m, b)!;
    pb.vaisseaux = { croiseur: 2000, cargo: 200 };
    for (const p of [pa, pc]) {
      p.stock = res(2e6, 1e6);
      p.defenses = { tourelle: 20 };
      bot.rapports.set(p.id, { t: m.t, planete: p.id, proprietaire: p.proprietaire, detail: 5, ressources: { ...p.stock }, vaisseaux: {}, defenses: { tourelle: 20 }, agents: {} });
    }
    penser(m, bot, false);
    return { m, attaques: flottesDe(m, bot, 'attaque') };
  };
  const { m, attaques } = raids(0.9);
  assert.equal(attaques.length, 2, 'les deux cibles en un réveil');
  for (const f of attaques) assert.ok((f.vaisseaux.croiseur ?? 0) > 0 && (f.vaisseaux.croiseur ?? 0) < 1000, 'une part de la flotte chacune');
  assert.equal(m.stats.raidsPartages, 2);
  const faible = raids(0.3).attaques;
  assert.equal(faible.length, 1);
  assert.equal(faible[0].vaisseaux.croiseur, 2000, 'toute la flotte sur une seule cible');
});

test('fermes : une cible pillée avec profit est sondée de nouveau une fois remplie, sans attendre le hasard', () => {
  const m = mondeVide();
  const { pa, bot, pb } = raideurPres(m);
  pa.stock = res(1e8, 5e7);
  pb.vaisseaux = { cargo: 40, sonde: 30 };
  bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: { ...pa.stock }, vaisseaux: {}, defenses: {}, agents: {} });
  penser(m, bot, false);
  const raid = flottesDe(m, bot, 'attaque')[0];
  assert.equal(bot.bot!.fermes.length, 1);
  assert.equal(bot.bot!.fermes[0].planete, pa.id);
  // Trop tôt : pas de sonde vers la ferme.
  avancerJusqua(m, raid.retour);
  for (let i = 0; i < 20 && m.stats.fermesSondees === 0; i++) penser(m, bot, false);
  assert.equal(m.stats.fermesSondees, 0, 'le dernier raid est trop récent');
  avancerJusqua(m, raid.arrivee + 4 * HEURE);
  for (let i = 0; i < 20 && m.stats.fermesSondees === 0; i++) penser(m, bot, false);
  assert.equal(m.stats.fermesSondees, 1);
  assert.ok(flottesDe(m, bot, 'espionnage').some((f) => f.cible.s === pa.coord.s && f.cible.p === pa.coord.p));
});

test('sans hydrogène pour le trajet, le raid attend : le rapport reste, et une autre planète envoie le carburant', () => {
  const m = mondeVide();
  const { pa, bot, pb } = raideurPres(m);
  pa.stock = res(1e9, 5e8);
  pb.stock = res();
  pb.vaisseaux = { cargo: 3000 };
  const colonie = colonieDe(m, bot, pb);
  colonie.vaisseaux = { cargo: 200 };
  bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: { ...pa.stock }, vaisseaux: {}, defenses: {}, agents: {} });
  penser(m, bot, false);
  assert.equal(flottesDe(m, bot, 'attaque').length, 0);
  assert.ok(!bot.rapports.get(pa.id)!.exploite, 'le rapport resservira');
  assert.equal(m.stats.raidsSansCarburant, 1);
  const transport = flottesDe(m, bot, 'transport')[0];
  assert.ok(transport && transport.cargaison.hydrogene > 0, 'la colonie envoie de l’hydrogène');
  avancerJusqua(m, transport.arrivee);
  bot.rapports.get(pa.id)!.t = m.t;
  penser(m, bot, false);
  assert.equal(flottesDe(m, bot, 'attaque').length, 1, 'le raid part une fois le carburant arrivé');
});

test('avant une longue absence, chaque planète met en file le bâtiment qu’elle vise ; au réveil, ce qui n’a pas démarré quitte la file', () => {
  const absence = (paye: boolean) => {
    const m = mondeVide();
    const { bot, pb } = raideurPres(m);
    penser(m, bot, true);
    const id = pb.fileBatiments[0];
    assert.ok(id, 'un bâtiment en file');
    assert.equal(m.stats.fileAvantAbsence, 1);
    const niveau = pb.batiments[id];
    const cout = coutNiveau(BATIMENTS[id], niveau + 1);
    if (paye) pb.stock = { ...pb.stock, ...cout, hydrogene: 1e7 };
    // Sans paiement, on revient avant que la production de base n'ait de quoi le payer.
    const pourPayer = Math.max(0, ...(['metal', 'cristal'] as const).map((k) => (cout[k] - pb.stock[k]) / pb.prodParSec[k]));
    avancerJusqua(m, m.t + (paye ? 2 * HEURE : Math.min(2 * HEURE, pourPayer / 2)));
    const demarre = pb.construction?.batiment === id || pb.batiments[id] > niveau;
    penser(m, bot, false);
    return { m, pb, demarre };
  };
  const paye = absence(true);
  assert.ok(paye.demarre, 'il démarre seul, dès que les ressources suffisent');
  assert.equal(paye.m.stats.fileDemarree, 1);
  const attente = absence(false);
  assert.ok(!attente.demarre);
  assert.equal(attente.pb.fileBatiments.length, 0, 'retiré au réveil : il n’avait rien coûté');
  assert.equal(attente.m.stats.fileDemarree, 0);
});

test('après un espionnage subi, le bot met la flotte de la planète sondée à l’abri en partant, tant que dure l’alerte', () => {
  const m = mondeVide();
  const { pa, bot, pb } = raideurPres(m);
  pa.vaisseaux = { sonde: 5 };
  pa.stock.hydrogene = 1e6;
  pb.vaisseaux = { croiseur: 50 };
  const sonde = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 5 })))!;
  avancerJusqua(m, sonde.arrivee);
  assert.equal(bot.bot!.espionnagesSubis.length, 1);
  penser(m, bot, false);
  assert.equal(pb.abri.croiseur, 50);
  assert.ok(pb.abriParDefaut, 'ce qui rentre va à l’abri');
  assert.equal(m.stats.alertesEspionnage, 1);
  avancerJusqua(m, sonde.arrivee + 3 * HEURE);
  penser(m, bot, false);
  assert.equal(pb.vaisseaux.croiseur, 50, 'l’alerte passée, la flotte reste en position');
  assert.equal(bot.bot!.espionnagesSubis.length, 0);
});

test('à son réveil, un bot met en file ce que son stock paie déjà, d’autant plus qu’il est compétent, sans manquer d’énergie', () => {
  const essai = (competence: number, stock = res(60_000, 40_000, 5000, { nourriture: 5000, credits: 5000 })) => {
    const m = mondeVide();
    const bot = creerBot(m, new Set());
    bot.bot!.profil = 'mineur';
    bot.bot!.competence = competence;
    const p = creerPlanete(m, bot, emplacementLibre(m, m.rng, { pMin: 4, pMax: 12 })!, 'Mère');
    Object.assign(p.batiments, { mineMetal: 3, mineCristal: 2, centraleSolaire: 3 });
    recalculer(m, p);
    p.stock = stock;
    penser(m, bot, false);
    const lances = (p.construction ? 1 : 0) + p.fileBatiments.length;
    const enFile = [...p.fileBatiments];
    // Personne ne le réveille : la file se déroule seule, payée par le stock.
    avancerJusqua(m, m.t + 2 * JOUR);
    return { m, p, lances, enFile };
  };
  const fort = essai(0.9);
  assert.ok(fort.lances >= 5, `file remplie (${fort.lances})`);
  assert.equal(fort.lances, 1 + fort.enFile.length);
  assert.equal(fort.p.fileBatiments.length, 0, 'tout a démarré : le stock le payait');
  assert.ok(fort.p.energie.production >= fort.p.energie.consommation, 'l’énergie suit la file');
  assert.ok(fort.m.stats.fileRemplie >= 4);
  const faible = essai(0.1);
  assert.ok(faible.lances <= 2, `file courte (${faible.lances})`);
  // Sans hydrogène (laboratoire, usine hors de portée), il garde de quoi les payer et dépense le reste en mines.
  const sansH = essai(0.9, res(60_000, 40_000, 0, { nourriture: 5000, credits: 5000 }));
  assert.ok(sansH.lances >= 4, `file remplie sans hydrogène (${sansH.lances})`);
});

test('quand la meilleure recherche manque d’hydrogène, le bot en garde le coût et lance une autre recherche qui sera finie avant', () => {
  const m = mondeVide();
  const bot = creerBot(m, new Set());
  bot.bot!.profil = 'raideur';
  bot.bot!.competence = 1;
  const p = creerPlanete(m, bot, emplacementLibre(m, m.rng, { pMin: 4, pMax: 12 })!, 'Mère');
  Object.assign(p.batiments, { mineMetal: 12, mineCristal: 10, extracteurH: 1, centraleSolaire: 16, laboratoire: 4, usineRobotique: 4 });
  recalculer(m, p);
  // Assez de tout, sauf d'hydrogène : toutes les recherches du début en demandent, pas Armement ni Blindage.
  p.stock = res(50_000, 50_000, 0, { nourriture: 50_000, credits: 50_000 });
  penser(m, bot, false);
  const r = bot.recherche;
  assert.ok(r, 'une recherche est lancée');
  assert.equal(RECHERCHES[r.id].coutBase.hydrogene, 0, `${r.id} ne demande pas d’hydrogène`);
});

test('classements militaire et économie : unités de combat seules, puis production horaire pondérée par la valeur', () => {
  const m = mondeVide();
  const guerrier = creerJoueur(m, 'Guerrier', null, 0);
  const mineur = creerJoueur(m, 'Mineur', null, 0);
  const pg = creerPlanete(m, guerrier, emplacementLibre(m, m.rng, { pMin: 4, pMax: 12 })!, 'Forteresse');
  const pm = creerPlanete(m, mineur, emplacementLibre(m, m.rng, { pMin: 4, pMax: 12 })!, 'Usine');
  pg.vaisseaux = { croiseur: 10, cargo: 50, infanterie: 100 };
  pg.defenses = { tourelle: 20 };
  pm.vaisseaux = { cargo: 500, sonde: 30 };
  Object.assign(pm.batiments, { mineMetal: 20, mineCristal: 18, extracteurH: 15, centraleSolaire: 25 });
  recalculer(m, pm);

  const militaire = classement(m, 'militaire');
  const score = (lignes: typeof militaire, j: Joueur) => lignes.find((l) => l.joueur === j)!.points;
  const attendu = (10 * total(VAISSEAUX.croiseur.cout) + 100 * total(VAISSEAUX.infanterie.cout) + 20 * total(DEFENSES.tourelle.cout)) / 1000;
  assert.ok(Math.abs(score(militaire, guerrier) - attendu) < 1e-6, 'les cargos ne comptent pas');
  assert.equal(score(militaire, mineur), 0, 'cargos et sondes sont civils');
  assert.equal(militaire[0].joueur, guerrier);

  const economie = classement(m, 'economie');
  const p = pm.prodParSec;
  const horaire = 3600 * (p.metal * VALEUR.metal + p.cristal * VALEUR.cristal + p.hydrogene * VALEUR.hydrogene + p.nourriture * VALEUR.nourriture + p.credits * VALEUR.credits);
  assert.ok(Math.abs(score(economie, mineur) - horaire) < 1e-6);
  assert.ok(score(economie, mineur) > 2 * score(economie, guerrier));
});

test('les crédits forment un trésor commun à toutes les planètes et ne se transportent pas', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const p = m.planetes[0];
  const q = creerPlanete(m, j, emplacementLibre(m, m.rng)!, 'Colonie');
  j.credits = 1000;
  const debit = p.prodParSec.credits + q.prodParSec.credits;
  assert.ok(p.prodParSec.credits > 0 && q.prodParSec.credits > 0, 'chaque planète produit ses crédits');
  avancerJusqua(m, HEURE);
  assert.ok(Math.abs(tresor(m, j) - (1000 + debit * HEURE)) < 1e-6, 'versés au trésor');
  assert.equal(p.stock.credits + q.stock.credits, 0, 'rien ne reste sur les planètes');
  // La colonie paie ses crédits avec le trésor.
  q.batiments.laboratoire = 1;
  q.stock = res(10_000, 10_000, 10_000);
  const avant = tresor(m, j);
  assert.ok(lancerRecherche(m, 0, q.id, 'energie').ok);
  assert.ok(Math.abs(tresor(m, j) - (avant - RECHERCHES.energie.coutBase.credits)) < 1e-6);
  // Pas de crédits dans les soutes.
  p.vaisseaux.navette = 1;
  p.stock.hydrogene = 1e4;
  const r = envoyerFlotte(m, 0, p.id, q.coord, 'transport', { navette: 1 }, res(0, 0, 0, { credits: 100 }));
  assert.ok(!r.ok && /crédits/.test(r.raison));
});

test('une recherche annulée est remboursée au laboratoire et ne se termine pas', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const p = m.planetes[0];
  p.batiments.laboratoire = 1;
  p.stock = res(10_000, 10_000, 10_000);
  j.credits = 10_000;
  const avant = { ...p.stock, credits: tresor(m, j) };
  assert.ok(lancerRecherche(m, 0, p.id, 'energie').ok);
  const fin = j.recherche!.fin;
  assert.ok(p.stock.cristal < avant.cristal, 'payée au lancement');
  assert.equal(annulerRecherche(m, 0, 'armement').ok, false, 'pas celle-là');
  assert.ok(annulerRecherche(m, 0, 'energie').ok);
  assert.equal(j.recherche, null);
  const apres = { ...p.stock, credits: tresor(m, j) };
  for (const r of ['metal', 'cristal', 'hydrogene', 'credits'] as const) assert.ok(Math.abs(apres[r] - avant[r]) < 1e-6, `${r} rendu`);
  avancerJusqua(m, fin + 1);
  assert.equal(j.recherches.energie, 0, 'l’ancienne fin ne compte plus');
  assert.ok(lancerRecherche(m, 0, p.id, 'energie').ok, 'on peut la relancer');
});

test('file de recherche : en file même sans ressources, payée au démarrage, les niveaux et prérequis comptent la file', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const p = m.planetes[0];
  p.batiments.laboratoire = 1;
  p.stock = res(0, 10_000, 10_000);
  j.credits = 10_000;
  // Énergie 1 démarre aussitôt ; Énergie 2 attend son tour (son coût n'est pas encore pris).
  assert.ok(mettreRechercheEnFile(m, 0, p.id, 'energie').ok);
  assert.equal(j.recherche?.niveau, 1);
  const cristal = p.stock.cristal;
  assert.ok(mettreRechercheEnFile(m, 0, p.id, 'energie').ok);
  assert.equal(p.stock.cristal, cristal, 'pas payée en file');
  assert.deepEqual(j.fileRecherches, [{ id: 'energie', planete: p.id }]);
  assert.equal(niveauxRecherchePrevus(j).energie, 2);
  // Une autre recherche s'ajoute derrière ; une recherche dont les prérequis manquent, non.
  assert.ok(mettreRechercheEnFile(m, 0, p.id, 'informatique').ok);
  assert.ok(!mettreRechercheEnFile(m, 0, p.id, 'fissionControlee').ok);
  // Les bots lancent sans file : refusé tant que la file du joueur n'est pas vide.
  assert.ok(!lancerRecherche(m, 0, p.id, 'armement').ok);

  // Énergie 1 finie : Énergie 2 démarre, payée à ce moment-là.
  const fin1 = j.recherche!.fin;
  avancerJusqua(m, fin1);
  assert.equal(j.recherches.energie, 1);
  assert.equal(j.recherche?.id, 'energie');
  assert.equal(j.recherche?.niveau, 2);
  assert.ok(p.stock.cristal < cristal);
  // Retirer un élément de la file ; annuler la recherche en cours lance la suivante.
  assert.ok(!annulerRecherche(m, 0, 'energie', 0).ok, "l'élément 0 est l'Informatique");
  assert.ok(annulerRecherche(m, 0, 'energie').ok);
  assert.equal(j.recherche?.id, 'informatique');
  assert.deepEqual(j.fileRecherches, []);
});

test('file de recherche : la tête attend ses ressources et démarre seule à leur arrivée', () => {
  const m = mondeVide();
  const j = m.joueurs[0];
  const p = m.planetes[0];
  p.batiments.laboratoire = 1;
  p.stock = res(0, 0, 0);
  j.credits = 0;
  assert.ok(mettreRechercheEnFile(m, 0, p.id, 'energie').ok);
  assert.ok(j.recherche === null, 'elle attend ses ressources');
  assert.ok(j.repriseRecherche !== null, 'une nouvelle tentative est programmée');
  p.stock = res(0, 10_000, 10_000);
  j.credits = 10_000;
  avancerJusqua(m, j.repriseRecherche!);
  const enCours = (x: Joueur): Joueur['recherche'] => x.recherche; // relu après l'événement
  assert.equal(enCours(j)?.id, 'energie');
  assert.deepEqual(j.fileRecherches, []);
  // Le laboratoire d'une recherche en file ne peut pas être abandonné.
  const colonie = creerPlanete(m, j, { ...p.coord, p: p.coord.p === 15 ? 14 : p.coord.p + 1 }, 'Colonie');
  colonie.batiments.laboratoire = 1;
  assert.ok(mettreRechercheEnFile(m, 0, colonie.id, 'informatique').ok);
  assert.ok(!abandonnerPlanete(m, 0, colonie.id).ok);
});
