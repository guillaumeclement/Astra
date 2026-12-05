import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPTURE, res } from '../src/contenu.ts';
import { abriter, construireBatiment, envoyerFlotte, lancerRecherche, sortir, type Resultat } from '../src/commandes.ts';
import { recalculer, richesse } from '../src/economie.ts';
import { creerJoueur, creerPlanete, emplacementLibre, installerPlanetePrincipale, maxPlanetes, placesPrises, planifier } from '../src/monde.ts';
import { forceRequise, pointsDesBatiments, valeurBatiments } from '../src/occupation.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { supprimerJoueur } from '../src/suppression.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Flotte, Joueur, Monde, Planete } from '../src/types.ts';

function raison(r: Resultat): string {
  return r.ok ? '' : r.raison;
}

function flotte(m: Monde, r: Resultat): Flotte {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return m.flottes.get(r.id)!;
}

/**
 * Le joueur (0), une place de planète libre, une flotte et des troupes ; un adversaire établi avec sa planète
 * mère et une colonie développée, sans défense.
 */
function scene(): { m: Monde; j: Joueur; p: Planete; b: Joueur; pb: Planete; colonie: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const j = m.joueurs[0];
  const p = m.planetes[0];
  j.pointsInvestis = 10_000;
  Object.assign(j.recherches, { informatique: 4, astrophysique: 1 });
  p.stock.hydrogene = 1e6;
  p.vaisseaux = { cargo: 40, croiseur: 20, infanterie: 2000 };
  const b = creerJoueur(m, 'Adversaire', null, 0);
  b.pointsInvestis = 10_000;
  b.recherches.informatique = 4;
  const pb = installerPlanetePrincipale(m, b)!;
  pb.stock.hydrogene = 1e6;
  const colonie = creerPlanete(m, b, emplacementLibre(m, m.rng, { g: p.coord.g, sMin: p.coord.s, sMax: p.coord.s })!, 'Colonie');
  Object.assign(colonie.batiments, { mineMetal: 16, mineCristal: 14, centraleSolaire: 18, usineRobotique: 3, laboratoire: 1 });
  recalculer(m, colonie);
  colonie.stock = res(300_000, 200_000, 50_000);
  b.pointsInvestis += pointsDesBatiments(colonie);
  return { m, j, p, b, pb, colonie };
}

/** Le joueur envahit la colonie avec toute sa flotte ; renvoie la flotte, arrivée. */
function envahir(s: ReturnType<typeof scene>, troupes = 2000): Flotte {
  const f = flotte(s.m, envoyerFlotte(s.m, 0, s.p.id, s.colonie.coord, 'invasion', { cargo: 40, croiseur: 20, infanterie: troupes }));
  avancerJusqua(s.m, f.arrivee);
  return f;
}

test('capture : la force à débarquer vaut 2 % de la valeur des bâtiments', () => {
  const { colonie } = scene();
  assert.ok(valeurBatiments(colonie) > 0);
  assert.equal(forceRequise(colonie), CAPTURE.partForce * valeurBatiments(colonie));
});

test('capture : une invasion victorieuse débarque les troupes ; la colonie est occupée, son propriétaire n’y donne plus d’ordres', () => {
  const s = scene();
  const { m, j, b, colonie } = s;
  colonie.abri = { chasseur: 5 };
  const f = envahir(s);
  assert.ok(colonie.occupation, 'occupée');
  assert.equal(colonie.occupation.occupant, j.id);
  assert.equal(colonie.occupation.fin, m.t + CAPTURE.duree);
  assert.equal(colonie.garnison.infanterie, 2000);
  assert.equal(f.vaisseaux.infanterie ?? 0, 0, 'les troupes sont restées');
  assert.ok(f.enRetour && f.cargaison.metal > 0, 'les vaisseaux rentrent avec le butin');
  assert.equal(colonie.proprietaire, b.id, 'elle n’a pas encore changé de mains');
  assert.deepEqual(j.occupations, [colonie.id]);
  assert.equal(placesPrises(j), maxPlanetes(j), 'la place de planète est réservée');
  assert.equal(m.stats.invasions, 1);
  assert.equal(m.stats.occupations, 1);
  // Le propriétaire ne construit plus, ne lance plus rien de là ; il peut encore sortir ses unités de l'abri.
  assert.equal(raison(construireBatiment(m, b.id, colonie.id, 'mineMetal')), 'planète invalide');
  assert.equal(raison(lancerRecherche(m, b.id, colonie.id, 'energie')), 'planète invalide');
  assert.equal(raison(envoyerFlotte(m, b.id, colonie.id, s.pb.coord, 'transport', { chasseur: 1 })), 'planète invalide');
  assert.ok(abriter(m, b.id, colonie.id, { chasseur: 5 }, false).ok);
  assert.ok(b.messages.some((x) => x.type === 'info' && x.titre === 'Colonie occupée'));
});

test('capture : au bout de 24 h, la colonie change de propriétaire, chaque bâtiment perd 2 niveaux, les unités du vaincu rentrent', () => {
  const s = scene();
  const { m, j, b, pb, colonie } = s;
  colonie.abri = { chasseur: 5 };
  colonie.agents.hacker = 3;
  const pointsVaincu = b.pointsInvestis;
  const pointsColonie = pointsDesBatiments(colonie);
  envahir(s);
  const fin = colonie.occupation!.fin;
  avancerJusqua(m, fin);
  assert.equal(colonie.proprietaire, j.id);
  assert.equal(colonie.occupation, null);
  assert.deepEqual(j.planetes, [0, colonie.id]);
  assert.deepEqual(b.planetes, [pb.id]);
  assert.deepEqual(j.occupations, []);
  assert.deepEqual(
    [colonie.batiments.mineMetal, colonie.batiments.mineCristal, colonie.batiments.centraleSolaire, colonie.batiments.usineRobotique, colonie.batiments.laboratoire],
    [14, 12, 16, 1, 0],
  );
  assert.equal(colonie.vaisseaux.infanterie, 2000, 'la garnison s’installe');
  assert.deepEqual(colonie.garnison, {});
  assert.equal(pb.vaisseaux.chasseur, 5, 'les unités du vaincu sont rentrées sur sa planète mère');
  assert.equal(pb.agents.hacker, 3);
  assert.ok(Math.abs(b.pointsInvestis - (pointsVaincu - pointsColonie)) < 1e-6);
  assert.equal(b.immuniteCapture, fin + CAPTURE.immunite);
  assert.equal(m.stats.captures, 1);
  assert.ok(colonie.prodParSec.metal > 0, 'elle produit pour son nouveau propriétaire');
  // Le nouveau propriétaire y donne ses ordres.
  colonie.stock = res(1e6, 1e6, 1e6);
  assert.ok(construireBatiment(m, j.id, colonie.id, 'mineMetal').ok);
});

test('capture : refus pour une planète mère, une dernière planète, sans place libre, sans troupes, ou un joueur qui vient de perdre une colonie', () => {
  const s = scene();
  const { m, j, p, b, pb, colonie } = s;
  const envoi = { cargo: 40, croiseur: 20, infanterie: 2000 };
  assert.equal(raison(envoyerFlotte(m, 0, p.id, pb.coord, 'invasion', envoi)), 'une planète mère ne se capture pas');
  assert.equal(raison(envoyerFlotte(m, 0, p.id, colonie.coord, 'invasion', { cargo: 40, croiseur: 20 })), 'il faut des troupes au sol');
  j.recherches.astrophysique = 0;
  assert.match(raison(envoyerFlotte(m, 0, p.id, colonie.coord, 'invasion', envoi)), /astrophysique/);
  j.recherches.astrophysique = 1;
  b.immuniteCapture = m.t + 10;
  assert.equal(raison(envoyerFlotte(m, 0, p.id, colonie.coord, 'invasion', envoi)), 'ce joueur vient de perdre une colonie');
  b.immuniteCapture = 0;
  b.pointsInvestis = 1;
  assert.match(raison(envoyerFlotte(m, 0, p.id, colonie.coord, 'invasion', envoi)), /protection des débutants/);
  b.pointsInvestis = 10_000;
  assert.equal(raison(envoyerFlotte(m, 0, p.id, { ...colonie.coord, p: colonie.coord.p === 1 ? 2 : 1 }, 'invasion', envoi)), 'cible invalide');
  assert.ok(envoyerFlotte(m, 0, p.id, colonie.coord, 'invasion', envoi).ok);
});

test('capture : des troupes trop peu nombreuses gagnent le combat mais ne débarquent pas', () => {
  const s = scene();
  const { m, j, colonie } = s;
  assert.ok(forceRequise(colonie) > 3 * 1320, 'trois fantassins ne suffisent pas');
  const f = envahir(s, 3);
  assert.equal(colonie.occupation, null);
  assert.equal(f.vaisseaux.infanterie, 3, 'elles rentrent avec la flotte');
  assert.deepEqual(j.occupations, []);
  assert.ok(j.messages.some((x) => x.type === 'info' && x.titre === 'Débarquement impossible'));
  assert.equal(m.stats.occupations, 0);
});

test('capture : le propriétaire brise l’occupation en battant la garnison, par une attaque venue d’une autre planète', () => {
  const s = scene();
  const { m, j, b, pb, colonie } = s;
  envahir(s, 500);
  const fin = colonie.occupation!.fin;
  // Des défenses laissées sur la colonie : elles ne se mêlent pas du combat.
  colonie.defenses = { tourelle: 50 };
  pb.vaisseaux = { croiseur: 60 };
  const secours = flotte(m, envoyerFlotte(m, b.id, pb.id, colonie.coord, 'attaque', { croiseur: 60 }));
  avancerJusqua(m, secours.arrivee);
  assert.equal(colonie.occupation, null, 'libérée');
  assert.deepEqual(colonie.garnison, {});
  assert.deepEqual(j.occupations, []);
  assert.equal(colonie.proprietaire, b.id);
  assert.equal(m.stats.liberations, 1);
  assert.deepEqual(colonie.defenses, { tourelle: 50 });
  assert.ok(secours.enRetour && secours.cargaison.metal === 0, 'pas de pillage chez soi');
  assert.ok(j.messages.some((x) => x.type === 'info' && x.titre === 'Occupation brisée'));
  assert.ok(b.messages.some((x) => x.type === 'combat' && x.garnison && x.role === 'attaquant' && x.vainqueur === 'attaquant'));
  avancerJusqua(m, fin + 1);
  assert.equal(colonie.proprietaire, b.id, 'le terme de l’occupation brisée est sans effet');
  assert.notEqual(raison(construireBatiment(m, b.id, colonie.id, 'mineMetal')), 'planète invalide', 'il y donne de nouveau ses ordres');
});

test('capture : une sortie des unités restées sur place bat la garnison ; refusée sans unité ou sans occupation', () => {
  const s = scene();
  const { m, b, colonie } = s;
  assert.equal(raison(sortir(m, b.id, colonie.id)), "cette planète n'est pas occupée");
  colonie.abri = { croiseur: 60 };
  envahir(s, 500);
  assert.ok(colonie.occupation);
  assert.ok(sortir(m, b.id, colonie.id).ok);
  assert.equal(colonie.occupation, null);
  assert.ok((colonie.vaisseaux.croiseur ?? 0) > 0, 'les survivants restent en position');
  assert.deepEqual(colonie.abri, {});
  assert.ok(b.messages.some((x) => x.type === 'combat' && x.sortie));

  const t = scene();
  envahir(t, 500);
  assert.equal(raison(sortir(t.m, t.b.id, t.colonie.id)), 'aucune unité sur place');
});

test('capture : l’occupant renforce sa garnison par un stationnement ; une sortie trop faible échoue', () => {
  const s = scene();
  const { m, j, p, b, colonie } = s;
  colonie.abri = { chasseur: 3 };
  envahir(s, 500);
  p.vaisseaux.cuirasse = 30;
  const renfort = flotte(m, envoyerFlotte(m, 0, p.id, colonie.coord, 'stationnement', { cuirasse: 30 }));
  avancerJusqua(m, renfort.arrivee);
  assert.equal(colonie.garnison.cuirasse, 30);
  assert.equal(m.flottes.has(renfort.id), false);
  assert.ok(sortir(m, b.id, colonie.id).ok);
  assert.ok(colonie.occupation, 'la garnison tient');
  assert.equal(colonie.occupation.occupant, j.id);
});

test('capture : la flotte du vaincu partie de la colonie rentre sur sa planète mère ; sa recherche dans ce laboratoire est remboursée', () => {
  const s = scene();
  const { m, b, pb, colonie } = s;
  colonie.vaisseaux = {};
  colonie.abri = { cargo: 4 };
  colonie.stock.hydrogene = 1e5;
  const loin = flotte(m, envoyerFlotte(m, b.id, colonie.id, pb.coord, 'transport', { cargo: 4 }, res(1000), 0.1));
  // Un vol de trois jours : il sera encore en route quand la colonie changera de mains.
  loin.arrivee = m.t + 3 * 86_400;
  planifier(m, { t: loin.arrivee, type: 'arriveeFlotte', flotte: loin.id });
  colonie.stock = res(1e6, 1e6, 1e6);
  assert.ok(lancerRecherche(m, b.id, colonie.id, 'energie').ok);
  const metalMere = pb.stock.metal;
  envahir(s);
  avancerJusqua(m, colonie.occupation!.fin);
  assert.equal(colonie.proprietaire, 0);
  assert.equal(b.recherche, null);
  assert.ok(pb.stock.metal > metalMere, 'recherche remboursée sur la planète mère');
  assert.equal(loin.origine, pb.id);
  avancerJusqua(m, loin.arrivee + 7 * 86_400);
  assert.equal((pb.vaisseaux.cargo ?? 0) + (pb.abri.cargo ?? 0), 4);
  assert.equal(colonie.vaisseaux.cargo ?? 0, 0);
});

test('capture : l’invasion d’un tiers qui bat la garnison occupe à son tour ; l’ancien occupant perd sa place réservée', () => {
  const s = scene();
  const { m, j, b, colonie } = s;
  envahir(s, 500);
  const c = creerJoueur(m, 'Tiers', null, 0);
  c.pointsInvestis = 10_000;
  Object.assign(c.recherches, { informatique: 4, astrophysique: 1 });
  const pc = installerPlanetePrincipale(m, c)!;
  pc.stock.hydrogene = 1e6;
  pc.vaisseaux = { cargo: 40, croiseur: 80, infanterie: 2000 };
  const f = flotte(m, envoyerFlotte(m, c.id, pc.id, colonie.coord, 'invasion', { cargo: 40, croiseur: 80, infanterie: 2000 }));
  avancerJusqua(m, f.arrivee);
  assert.equal(colonie.occupation?.occupant, c.id);
  assert.equal(colonie.occupation?.fin, m.t + CAPTURE.duree, 'le délai repart');
  assert.deepEqual(j.occupations, []);
  assert.deepEqual(c.occupations, [colonie.id]);
  assert.equal(colonie.proprietaire, b.id);
  assert.equal(f.cargaison.metal, 0, 'pas de pillage en battant une garnison');
  assert.equal(m.stats.liberations, 1);
  assert.equal(m.stats.occupations, 2);
});

test('capture : si l’occupant ou le propriétaire disparaît, l’occupation est levée', () => {
  const s = scene();
  envahir(s, 500);
  supprimerJoueur(s.m, s.j);
  assert.equal(s.colonie.occupation, null);
  assert.deepEqual(s.colonie.garnison, {});

  const t = scene();
  envahir(t, 500);
  const troupesAvant = t.p.vaisseaux.infanterie ?? 0;
  supprimerJoueur(t.m, t.b);
  assert.deepEqual(t.j.occupations, []);
  assert.equal((t.p.vaisseaux.infanterie ?? 0) - troupesAvant, 500, 'la garnison rentre sur la planète mère de l’occupant');
  assert.equal(t.colonie.detruite, true);
});

test('capture : la colonie garde son forage, son enrichissement perd 2 niveaux comme un autre bâtiment', () => {
  const s = scene();
  const { m, j, colonie } = s;
  envahir(s);
  // Bâtis pendant l'occupation : la force à débarquer se compte à l'arrivée.
  colonie.gisements = { mana: 0, uranium: 0 };
  Object.assign(colonie.batiments, { forageMana: 1, puitsMana: 16, enrichissement: 3 });
  recalculer(m, colonie);
  assert.ok(Math.abs(richesse('mana', colonie) - 0.55) < 1e-9);
  avancerJusqua(m, colonie.occupation!.fin);
  assert.equal(colonie.proprietaire, j.id);
  assert.deepEqual([colonie.batiments.forageMana, colonie.batiments.puitsMana, colonie.batiments.enrichissement], [1, 14, 1]);
  assert.ok(Math.abs(richesse('mana', colonie) - 0.35) < 1e-9);
  assert.ok(colonie.prodParSec.mana > 0, 'le puits produit encore');
});
