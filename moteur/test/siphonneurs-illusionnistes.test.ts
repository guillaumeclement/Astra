/**
 * Unités magiques du 3 décembre 2026 : le siphonneur (butin envoyé sans soute) et l'illusionniste (leurres).
 */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VAISSEAUX, res } from '../src/contenu.ts';
import { combattre, groupesCombat } from '../src/combat.ts';
import { envoyerFlotte, type Resultat } from '../src/commandes.ts';
import { capaciteSiphon, leurresDe, total, zeroRecherches } from '../src/economie.ts';
import { creerJoueur, installerPlanetePrincipale } from '../src/monde.ts';
import { deserialiser, serialiser } from '../src/sauvegarde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { simulerCombat, type TechCombat } from '../src/simulateur.ts';
import { compositionDe } from '../src/bots/contexte.ts';
import { PROFILS, compositionDuBot } from '../src/bots/profils.ts';
import { embarquerMages, embarquerSiphonneurs } from '../src/bots/raids.ts';
import { IA } from '../src/bots/reglages.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Rapport, Vaisseaux } from '../src/types.ts';

function joueurSans(recherches: Partial<Joueur['recherches']> = {}): Joueur {
  return { recherches: { ...zeroRecherches(), ...recherches } } as Joueur;
}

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

const TECH: TechCombat = { armement: 0, bouclier: 0, blindage: 0, entrainementMystique: 0, arcanes: 0, soutes: 0, cryptographie: 0 };

// ── Illusionniste ────────────────────────────────────────────────────────────

test('illusionniste : chaque leurre prend un tir, et le résultat ne rend que les vraies unités', () => {
  // 10 cuirassés tirent sur 10 cuirassés, 10 illusionnistes et leurs 10 leurres : un tiers des tirs par groupe.
  const r = combattre(groupesCombat(joueurSans(), { cuirasse: 10 }), groupesCombat(joueurSans(), { cuirasse: 10, illusionniste: 10 }), 1);
  assert.deepEqual(r.magie.leurres, { attaquant: 0, defenseur: 10 });
  assert.deepEqual(r.magie.leurresTouches, { attaquant: 0, defenseur: 3 });
  assert.deepEqual(r.defenseur.map((g) => g.unite), ['cuirasse', 'illusionniste']);
  // Sans illusionniste, les mêmes tirs détruisent davantage.
  const nu = combattre(groupesCombat(joueurSans(), { cuirasse: 10 }), groupesCombat(joueurSans(), { cuirasse: 10 }), 6);
  const couvert = combattre(groupesCombat(joueurSans(), { cuirasse: 10 }), groupesCombat(joueurSans(), { cuirasse: 10, illusionniste: 10 }), 6);
  assert.ok(couvert.defenseur[0].nb > nu.defenseur[0].nb, `${couvert.defenseur[0].nb} cuirassés restent avec les leurres, ${nu.defenseur[0].nb} sans`);
});

test('illusionniste : la Maîtrise des arcanes ajoute 10 % de leurres par niveau', () => {
  const r = combattre(groupesCombat(joueurSans(), { cuirasse: 10 }), groupesCombat(joueurSans({ arcanes: 5 }), { cuirasse: 10, illusionniste: 10 }), 1);
  assert.equal(r.magie.leurres?.defenseur, 15);
  assert.equal(leurresDe({ illusionniste: 10 }, 5), 15);
});

test('illusionniste : les défenses ne visent pas les leurres', () => {
  const contreDefenses = combattre(groupesCombat(joueurSans(), { cuirasse: 10, illusionniste: 10 }), groupesCombat(joueurSans(), {}, { tourelle: 30 }), 1);
  assert.deepEqual(contreDefenses.magie.leurresTouches, { attaquant: 0, defenseur: 0 });
  const contreFlotte = combattre(groupesCombat(joueurSans(), { cuirasse: 10, illusionniste: 10 }), groupesCombat(joueurSans(), { chasseur: 30 }), 1);
  assert.equal(contreFlotte.magie.leurresTouches?.attaquant, 10);
});

test('illusionniste : un camp qui n’a plus que des leurres a perdu', () => {
  const r = combattre(groupesCombat(joueurSans(), { cuirasse: 100 }), groupesCombat(joueurSans(), { illusionniste: 1 }));
  assert.equal(r.vainqueur, 'attaquant');
  assert.equal(r.rounds, 1);
  assert.equal(r.defenseur[0].nb, 0);
});

test('illusionniste : ses leurres grossissent le rapport d’espionnage, sauf pour une Divination supérieure aux arcanes', () => {
  const rapport = (divination: number, arcanes: number): Rapport => {
    const m = mondeVide();
    const pa = m.planetes[0];
    const b = cible(m);
    const pb = installerPlanetePrincipale(m, b)!;
    m.joueurs[0].recherches.divination = divination;
    b.recherches.arcanes = arcanes;
    pa.vaisseaux = { sonde: 5 };
    pa.stock.hydrogene = 1e6;
    pb.vaisseaux = { cuirasse: 10, illusionniste: 20 };
    pb.defenses = { tourelle: 30 };
    const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'espionnage', { sonde: 5 })))!;
    avancerJusqua(m, f.arrivee);
    return m.joueurs[0].rapports.get(pb.id)!;
  };
  // 20 leurres pour 40 unités : chaque type grossit de moitié, et les illusionnistes ne se voient pas.
  const trompe = rapport(0, 0);
  assert.deepEqual(trompe.vaisseaux, { cuirasse: 15 });
  assert.deepEqual(trompe.defenses, { tourelle: 45 });
  const lucide = rapport(1, 0);
  assert.deepEqual(lucide.vaisseaux, { cuirasse: 10, illusionniste: 20 });
  assert.deepEqual(lucide.defenses, { tourelle: 30 });
  // La Divination 6 ne suffit pas contre des arcanes de niveau 6, qui donnent 32 leurres.
  assert.deepEqual(rapport(6, 6).vaisseaux, { cuirasse: 18 });
});

// ── Siphonneur ───────────────────────────────────────────────────────────────

test('siphonneur : après la victoire, sa part du butin arrive aussitôt sur la planète de départ', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const b = cible(m);
  const pb = installerPlanetePrincipale(m, b)!;
  pa.vaisseaux = { navette: 1, siphonneur: 100 };
  pa.stock.hydrogene = 1e6;
  pb.stock = res(1_000_000, 0, 0);
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { navette: 1, siphonneur: 100 })))!;
  avancerJusqua(m, f.arrivee - 1);
  const avant = pa.stock.metal;
  avancerJusqua(m, f.arrivee);
  const rapport = m.joueurs[0].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.vainqueur === 'attaquant' && rapport.siphonne);
  // 100 siphonneurs envoient 150 000 ; la navette emporte le reste dans la soute que les siphonneurs lui laissent (4 500 − 500).
  assert.ok(Math.abs(total(rapport.siphonne) - 150_000) <= 6, `envoyé : ${total(rapport.siphonne)}`);
  assert.ok(Math.abs(total(rapport.butin) - 154_000) <= 6, `butin : ${total(rapport.butin)}`);
  assert.ok(total(f.cargaison) <= 4_000 && total(f.cargaison) >= 3_990, `en soute : ${total(f.cargaison)}`);
  assert.ok(f.enRetour, 'la flotte est encore en vol');
  assert.ok(pa.stock.metal - avant >= rapport.siphonne.metal, 'le métal est déjà sur la planète de départ');
  assert.ok(m.stats.butinSiphonne > 0 && m.stats.butinSiphonne <= m.stats.pillage);
});

test('siphonneur : un siphonneur tué n’envoie rien, et la Maîtrise des arcanes ajoute 10 % par niveau', () => {
  assert.equal(capaciteSiphon({ siphonneur: 10 }), 10 * VAISSEAUX.siphonneur.siphon!);
  assert.equal(capaciteSiphon({ siphonneur: 10 }, 10), 20 * VAISSEAUX.siphonneur.siphon!);
  const s = simulerCombat({
    attaquant: { tech: TECH, vaisseaux: { navette: 1, siphonneur: 100 }, hackers: 0, munitions: false },
    defenseur: { tech: TECH, vaisseaux: {}, defenses: {}, dome: 0, ressources: res(1_000_000, 0, 0), hackers: 0 },
    simulations: 1,
  });
  assert.equal(s.siphon, 150_000);
  assert.equal(total(s.butin), 154_000);
  // Face à du plasma, des cuirassés tombent, et leurs soutes avec : il reste la même part de siphonneurs, qui seuls envoient du butin.
  const defendu = simulerCombat({
    attaquant: { tech: TECH, vaisseaux: { cuirasse: 50, siphonneur: 100 }, hackers: 0, munitions: false },
    defenseur: { tech: TECH, vaisseaux: {}, defenses: { plasma: 12 }, dome: 0, ressources: res(1_000_000, 0, 0), hackers: 0 },
    simulations: 1,
  });
  assert.equal(defendu.issues.attaquant, 1);
  const cuirasses = defendu.attaquant.find((l) => l.unite === 'cuirasse')!.apres;
  const restants = defendu.attaquant.find((l) => l.unite === 'siphonneur')!.apres;
  assert.ok(cuirasses < 50 && cuirasses > 0, `${cuirasses} cuirassés restent`);
  assert.equal(restants, Math.round((100 * cuirasses) / 50));
  assert.equal(defendu.siphon, capaciteSiphon({ siphonneur: restants }));
});

test('siphonneur : dans une flotte, il reste à bord ; aucun tir ne le vise, et il partage le sort des soutes', () => {
  const j = joueurSans();
  const defense = (): ReturnType<typeof groupesCombat> => groupesCombat(j, {}, { laser: 400 });
  const nb = (r: ReturnType<typeof combattre>, camp: 'attaquant' | 'defenseur', unite: string): number => r[camp].find((g) => g.unite === unite)?.nb ?? 0;
  // 1 000 siphonneurs de plus ne détournent aucun tir : les cargos tombent autant.
  const seuls = combattre(groupesCombat(j, { croiseur: 50, cargo: 100 }), defense(), 2);
  const avec = combattre(groupesCombat(j, { croiseur: 50, cargo: 100, siphonneur: 1000 }), defense(), 2);
  assert.equal(nb(avec, 'attaquant', 'cargo'), nb(seuls, 'attaquant', 'cargo'));
  assert.equal(nb(avec, 'attaquant', 'croiseur'), nb(seuls, 'attaquant', 'croiseur'));
  // Il en reste la part de la capacité de soute encore en vie.
  const soute = (r: ReturnType<typeof combattre>): number => nb(r, 'attaquant', 'cargo') * VAISSEAUX.cargo.cargo + nb(r, 'attaquant', 'croiseur') * VAISSEAUX.croiseur.cargo;
  const part = soute(avec) / (100 * VAISSEAUX.cargo.cargo + 50 * VAISSEAUX.croiseur.cargo);
  assert.ok(part > 0.2 && part < 0.95, `part des soutes : ${part}`);
  assert.equal(nb(avec, 'attaquant', 'siphonneur'), Math.round(1000 * part));
  // Ils ne tiennent pas le terrain : la flotte détruite, ils sont perdus avec elle.
  const ecrase = combattre(groupesCombat(j, { cargo: 2, siphonneur: 1000 }), groupesCombat(j, {}, { plasma: 50 }));
  assert.equal(ecrase.vainqueur, 'defenseur');
  assert.equal(nb(ecrase, 'attaquant', 'siphonneur'), 0);
  // Une flotte sans perte les garde tous.
  const intact = combattre(groupesCombat(j, { cuirasse: 100, siphonneur: 1000 }), groupesCombat(j, {}, { tourelle: 10 }));
  assert.equal(nb(intact, 'attaquant', 'siphonneur'), 1000);
});

test('siphonneur : en position sur une planète, il est visé comme les autres ; intercepté en vol, il reste à bord', () => {
  const j = joueurSans();
  const auSol = combattre(groupesCombat(j, { cuirasse: 100 }), groupesCombat(j, { siphonneur: 100 }));
  assert.equal(auSol.vainqueur, 'attaquant');
  assert.equal(auSol.defenseur[0].nb, 0);
  // Une flotte interceptée (`enVol`) : ses siphonneurs suivent ses cargos.
  const enVol = combattre(groupesCombat(j, { croiseur: 60 }), groupesCombat(j, { cargo: 100, siphonneur: 1000 }, {}, 0, true), 1);
  const cargos = enVol.defenseur.find((g) => g.unite === 'cargo')!.nb;
  assert.ok(cargos < 100 && cargos > 0, `${cargos} cargos restent`);
  assert.equal(enVol.defenseur.find((g) => g.unite === 'siphonneur')!.nb, Math.round((1000 * cargos) / 100));
});

// ── Bots ─────────────────────────────────────────────────────────────────────

test('bots : siphonneurs et illusionnistes entrent dans la composition, et pas une fois les interrupteurs coupés', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 4, graine: 5 });
  const j = m.joueurs[1];
  const avec = compositionDe(m, j, PROFILS.arcaniste);
  assert.ok((avec.garnison.siphonneur ?? 0) > 0 && (avec.garnison.illusionniste ?? 0) > 0);
  // Un profil à défense magique garde ses illusionnistes avec ses lanceurs de sorts.
  const tortue = compositionDe(m, j, PROFILS.tortue);
  assert.ok((tortue.magie.illusionniste ?? 0) > 0 && tortue.garnison.illusionniste === undefined);
  IA.comportements.siphonneurs = false;
  IA.comportements.illusionnistes = false;
  try {
    assert.deepEqual(compositionDe(m, j, PROFILS.arcaniste), compositionDuBot(PROFILS.arcaniste, m.config.graine, j.id));
    assert.deepEqual(compositionDe(m, j, PROFILS.tortue), compositionDuBot(PROFILS.tortue, m.config.graine, j.id));
  } finally {
    IA.comportements.siphonneurs = true;
    IA.comportements.illusionnistes = true;
  }
});

test('bots : des siphonneurs embarquent pour le butin que les soutes n’emportent pas', () => {
  const envoi: Vaisseaux = { cargo: 1 };
  embarquerSiphonneurs(envoi, { siphonneur: 1000 }, 100_000, 0, 0);
  // Il manque 78 000 ; chaque siphonneur en envoie 1 500 et prend 5 de soute.
  assert.equal(envoi.siphonneur, 53);
  const assez: Vaisseaux = { cargo: 5 };
  embarquerSiphonneurs(assez, { siphonneur: 1000 }, 100_000, 0, 0);
  assert.equal(assez.siphonneur, undefined);
});

test('bots : des illusionnistes embarquent contre une flotte en position, pas contre des défenses seules', () => {
  const rapport = (vaisseaux: Vaisseaux): Rapport => ({ t: 0, planete: 0, proprietaire: 0, detail: 5, ressources: res(), vaisseaux, defenses: { tourelle: 100 } });
  const dispo: Vaisseaux = { illusionniste: 1000 };
  const contreFlotte: Vaisseaux = { cuirasse: 100, cargo: 10 };
  embarquerMages(contreFlotte, dispo, rapport({ croiseur: 50 }), 0, 0, 0, true);
  assert.ok((contreFlotte.illusionniste ?? 0) > 0);
  const contreDefenses: Vaisseaux = { cuirasse: 100, cargo: 10 };
  embarquerMages(contreDefenses, dispo, rapport({}), 0, 0, 0, true);
  assert.equal(contreDefenses.illusionniste, undefined);
  const coupe: Vaisseaux = { cuirasse: 100, cargo: 10 };
  embarquerMages(coupe, dispo, rapport({ croiseur: 50 }), 0, 0, 0);
  assert.equal(coupe.illusionniste, undefined);
});

// ── Sauvegarde ───────────────────────────────────────────────────────────────

test('une sauvegarde de version 35 reçoit les compteurs des siphonneurs et des leurres à zéro', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 5, graine: 11 });
  const s = JSON.parse(serialiser(m, 0));
  s.version = 35;
  delete s.monde.stats.butinSiphonne;
  delete s.monde.stats.leurresTouches;
  const migre = deserialiser(JSON.stringify(s)).monde;
  assert.equal(migre.stats.butinSiphonne, 0);
  assert.equal(migre.stats.leurresTouches, 0);
});

test('une sauvegarde de version 36 voit ses passeurs renommés en siphonneurs (unités, compteur, rapports)', () => {
  const m = mondeVide();
  const pa = m.planetes[0];
  const pb = installerPlanetePrincipale(m, cible(m))!;
  pa.vaisseaux = { navette: 1, siphonneur: 120 };
  pa.stock.hydrogene = 1e6;
  pb.stock = res(1_000_000, 0, 0);
  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', { navette: 1, siphonneur: 100 })))!;
  avancerJusqua(m, f.arrivee);
  const v37 = serialiser(m, 0);
  // La même partie, telle que la version 36 l'écrivait.
  const v36 = v37.replace(/"version":[0-9]+/, '"version":36').replaceAll('"siphonneur"', '"passeur"').replaceAll('"butinSiphonne"', '"butinPasse"').replaceAll('"siphonne"', '"passe"');
  assert.ok(v36.includes('"passeur"') && v36.includes('"butinPasse"') && v36.includes('"passe"') && !v36.includes('iphonn'));
  const migre = deserialiser(v36).monde;
  assert.equal(migre.planetes[0].vaisseaux.siphonneur, 20);
  assert.equal(migre.flottes.get(f.id)!.vaisseaux.siphonneur, 100);
  assert.equal(migre.stats.butinSiphonne, m.stats.butinSiphonne);
  const rapport = migre.joueurs[0].messages.find((x) => x.type === 'combat');
  assert.ok(rapport?.type === 'combat' && rapport.siphonne && total(rapport.siphonne) > 0);
  assert.ok(rapport.unitesAttaquant.some((l) => l.unite === 'siphonneur'));
  const ecrit = serialiser(migre, 0);
  assert.ok(!ecrit.includes('"passeur"') && !ecrit.includes('"butinPasse"') && !ecrit.includes('"passe"'));
});
