import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTERCEPTION, res } from '../src/contenu.ts';
import { corrompre, envoyerFlotte, intercepter, rappelerFlotte, type Resultat } from '../src/commandes.ts';
import { total, valeur } from '../src/economie.ts';
import { distance, dureeVol } from '../src/galaxie.ts';
import { allurePour, echeance, flottesReperees, voitFlotte } from '../src/interception.ts';
import { cleCoord, creerJoueur, creerPlanete, installerPlanetePrincipale, maxFlottes } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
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
 * Le joueur (0) et un raideur établi, chacun sur sa planète ; le joueur garde des intercepteurs à l'abri
 * et un stock que le raideur vient piller avec des cargos lents.
 */
function scene(): { m: Monde; j: Joueur; p: Planete; b: Joueur; pb: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const j = m.joueurs[0];
  const p = m.planetes[0];
  j.pointsInvestis = 10_000;
  j.recherches.informatique = 3;
  p.abri = { intercepteur: 400 };
  p.stock = res(400_000, 200_000, 100_000);
  const b = creerJoueur(m, 'Raideur', null, 0);
  b.pointsInvestis = 10_000;
  b.recherches.informatique = 3;
  const pb = installerPlanetePrincipale(m, b)!;
  pb.stock.hydrogene = 1e6;
  pb.vaisseaux = { cargo: 20, croiseur: 4 };
  return { m, j, p, b, pb };
}

/** Le raideur attaque la planète du joueur et repart avec son butin. */
function raid(s: ReturnType<typeof scene>): Flotte {
  const f = flotte(s.m, envoyerFlotte(s.m, s.b.id, s.pb.id, s.p.coord, 'attaque', { cargo: 20, croiseur: 4 }));
  avancerJusqua(s.m, f.arrivee);
  assert.ok(f.enRetour && total(f.cargaison) > 0, 'le raid a réussi');
  return f;
}

test('interception : l’allure se règle sur le rendez-vous (inverse de la durée de vol)', () => {
  for (const pct of [0.1, 0.35, 0.8, 1]) {
    const duree = dureeVol(5000, 12_000, pct, 8);
    assert.ok(Math.abs(allurePour(5000, 12_000, duree, 8) - pct) < 0.02, `allure ${pct}`);
  }
  assert.equal(allurePour(5000, 12_000, 1e7, 8), 0.1, 'jamais moins de 10 %');
  assert.equal(allurePour(5000, 12_000, 1, 8), 1);
});

test('interception : une flotte qui vous a attaqué reste visible jusqu’à ce qu’elle se pose ; les autres ne le sont pas', () => {
  const s = scene();
  const { m, j, b, pb, p } = s;
  const transport = flotte(m, envoyerFlotte(m, b.id, pb.id, { ...pb.coord, p: pb.coord.p === 1 ? 2 : 1 }, 'transport', { cargo: 1 }));
  pb.vaisseaux.cargo = 21;
  assert.equal(voitFlotte(m, j, transport), null);
  assert.equal(raison(intercepter(m, 0, p.id, transport.id, { intercepteur: 10 })), 'flotte introuvable');
  const f = flotte(m, envoyerFlotte(m, b.id, pb.id, p.coord, 'attaque', { cargo: 20, croiseur: 4 }));
  assert.equal(voitFlotte(m, j, f), 'menace', 'à l’aller, elle vise sa planète');
  avancerJusqua(m, f.arrivee);
  assert.equal(voitFlotte(m, j, f), 'suivie');
  assert.deepEqual(flottesReperees(m, j).map((x) => [x.flotte.id, x.par]), [[f.id, 'suivie']]);
  avancerJusqua(m, f.retour);
  assert.equal(flottesReperees(m, j).length, 0, 'posée, elle n’existe plus');
});

test('interception : rejoint la flotte au retour, juste avant qu’elle se pose ; combat sans la planète, cargaison prise', () => {
  const s = scene();
  const { m, j, p, b, pb } = s;
  const f = raid(s);
  const butin = { ...f.cargaison };
  // Des défenses et une flotte chez le raideur : elles ne se mêlent pas du combat.
  pb.defenses = { tourelle: 500 };
  pb.vaisseaux = { cuirasse: 50 };
  const hAvant = p.stock.hydrogene;
  const i = flotte(m, intercepter(m, 0, p.id, f.id, { intercepteur: 400 }));
  assert.equal(i.mission, 'interception');
  assert.deepEqual(i.cible, pb.coord, 'au point où la flotte se pose');
  assert.equal(i.arrivee, f.retour - INTERCEPTION.avance);
  assert.equal(p.abri.intercepteur ?? 0, 0, 'les vaisseaux partent de l’abri');
  assert.ok(p.stock.hydrogene < hAvant, 'carburant payé');
  assert.equal(j.flottesEnVol, 1);
  assert.equal(voitFlotte(m, b, i), 'menace', 'le raideur la voit venir vers sa planète');

  avancerJusqua(m, i.arrivee);
  assert.equal(m.flottes.has(f.id), false, 'la flotte interceptée est anéantie');
  assert.equal(b.flottesEnVol, 0);
  assert.deepEqual(pb.defenses, { tourelle: 500 });
  assert.deepEqual(pb.vaisseaux, { cuirasse: 50 });
  assert.equal(m.stats.interceptions, 1);
  assert.equal(m.stats.interceptionsGagnees, 1);
  // Le butin est limité par les soutes des intercepteurs, au prorata.
  assert.ok(total(i.cargaison) > 0 && total(i.cargaison) <= total(butin));
  assert.equal(m.stats.butinInterception, valeur(i.cargaison));
  assert.ok(m.debris.has(cleCoord(pb.coord)), 'des débris sur place');
  const rapport = j.messages.find((x) => x.type === 'combat' && x.interception);
  assert.ok(rapport && rapport.type === 'combat' && rapport.role === 'attaquant' && rapport.vainqueur === 'attaquant');
  assert.ok(b.messages.some((x) => x.type === 'combat' && x.interception && x.role === 'defenseur'));
  assert.equal(voitFlotte(m, b, i), 'suivie', 'à son tour, le raideur suit l’intercepteur');

  const pris = { ...i.cargaison };
  const metalAvant = p.stock.metal;
  avancerJusqua(m, i.retour);
  assert.equal(m.flottes.size, 0);
  assert.ok(p.stock.metal >= metalAvant + pris.metal - 1, 'le butin repris est livré');
  assert.equal(pb.stock.metal < 1e6, true, 'le raideur n’a rien reçu de son raid');
});

test('interception : trop faible, l’intercepteur est détruit et la proie se pose avec ce que ses soutes contiennent encore', () => {
  const s = scene();
  const { m, p, pb } = s;
  const f = raid(s);
  const avant = total(f.cargaison);
  const i = flotte(m, intercepter(m, 0, p.id, f.id, { intercepteur: 2 }));
  avancerJusqua(m, i.arrivee);
  assert.equal(m.flottes.has(i.id), false, 'intercepteur anéanti');
  assert.equal(m.stats.interceptionsGagnees, 0);
  assert.ok(m.flottes.has(f.id));
  assert.ok(total(f.cargaison) <= avant);
  const metal = pb.stock.metal;
  avancerJusqua(m, f.retour);
  assert.ok(pb.stock.metal > metal, 'la proie livre son butin');
});

test('interception : refus hors de portée, sans créneau, sous protection, pour une sonde', () => {
  const s = scene();
  const { m, j, p, b, pb } = s;
  const f = raid(s);
  // Des cargos, plus lents que la flotte qui rentre de la même distance, n'arrivent pas à temps.
  p.abri.cargo = 5;
  assert.equal(raison(intercepter(m, 0, p.id, f.id, { cargo: 5 })), 'trop loin pour arriver à temps');
  assert.equal(raison(intercepter(m, 0, p.id, f.id, { intercepteur: 401 })), 'vaisseaux indisponibles');
  assert.equal(raison(intercepter(m, 0, p.id, f.id, {})), 'flotte vide');
  assert.equal(raison(intercepter(m, 0, p.id, 9999, { intercepteur: 5 })), 'flotte introuvable');
  j.recherches.informatique = 0;
  j.flottesEnVol = maxFlottes(j);
  assert.equal(raison(intercepter(m, 0, p.id, f.id, { intercepteur: 5 })), 'aucun créneau de flotte libre');
  j.flottesEnVol = 0;
  b.pointsInvestis = 1;
  assert.match(raison(intercepter(m, 0, p.id, f.id, { intercepteur: 5 })), /protection des débutants/);
  b.pointsInvestis = 10_000;
  pb.vaisseaux.sonde = 3;
  const sonde = flotte(m, envoyerFlotte(m, b.id, pb.id, p.coord, 'espionnage', { sonde: 3 }));
  assert.equal(raison(intercepter(m, 0, p.id, sonde.id, { intercepteur: 5 })), "cette flotte ne s'intercepte pas");
  assert.equal(p.abri.intercepteur, 400, 'rien n’est parti');
});

test('interception : une proie rappelée n’est plus au rendez-vous, l’intercepteur rentre', () => {
  const s = scene();
  const { m, j, p, b, pb } = s;
  // Une colonie du joueur, voisine du raideur, d'où l'on peut rejoindre sa cible avant lui.
  const voisine = { ...pb.coord, p: pb.coord.p === 1 ? 2 : 1 };
  const q = creerPlanete(m, j, voisine, 'Avant-poste');
  q.vaisseaux = { intercepteur: 30 };
  q.stock.hydrogene = 1e5;
  const f = flotte(m, envoyerFlotte(m, b.id, pb.id, p.coord, 'attaque', { cargo: 20, croiseur: 4 }));
  assert.ok(distance(q.coord, p.coord) > 0);
  const i = flotte(m, intercepter(m, 0, q.id, f.id, { intercepteur: 30 }));
  assert.deepEqual(i.cible, p.coord, 'à l’aller, le rendez-vous est à sa cible');
  avancerJusqua(m, m.t + 5);
  assert.ok(rappelerFlotte(m, b.id, f.id).ok);
  avancerJusqua(m, i.arrivee);
  assert.equal(m.stats.interceptions, 0);
  assert.equal(m.stats.interceptionsManquees, 1);
  assert.ok(i.enRetour);
  assert.ok(j.messages.some((x) => x.type === 'info' && x.titre === 'Interception manquée'));
  avancerJusqua(m, i.retour);
  assert.equal(q.vaisseaux.intercepteur, 30);
});

test('interception : un réseau d’espions installé montre les flottes qui partent de la planète infiltrée ou s’y rendent', () => {
  const s = scene();
  const { m, j, p, b, pb } = s;
  p.agents.espion = 20;
  j.credits = 1e7;
  j.recherches.espionnage = 4;
  const autre = { ...pb.coord, p: pb.coord.p === 1 ? 2 : 1 };
  const f = flotte(m, envoyerFlotte(m, b.id, pb.id, autre, 'transport', { cargo: 5 }));
  assert.equal(voitFlotte(m, j, f), null, 'sans réseau, rien');
  const r = corrompre(m, 0, p.id, pb.coord, 20);
  if (!r.ok || r.id === undefined) throw new Error(raison(r));
  const reseau = m.reseaux.get(r.id)!;
  assert.equal(voitFlotte(m, j, f), null, 'le réseau n’est pas encore installé');
  avancerJusqua(m, reseau.arrivee);
  const g = flotte(m, envoyerFlotte(m, b.id, pb.id, autre, 'transport', { cargo: 5 }));
  assert.equal(voitFlotte(m, j, g), 'reseau');
  assert.ok(echeance(g) > m.t);
  avancerJusqua(m, g.arrivee);
  assert.equal(voitFlotte(m, j, g), 'reseau', 'au retour aussi');
});
