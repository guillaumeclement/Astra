import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COALITION, REGLES, VAISSEAUX, res } from '../src/contenu.ts';
import { envoyerFlotte, rappelerFlotte, type Resultat } from '../src/commandes.ts';
import { appeler, coalitionDe, coalitionSur, entretenir, flottesDAssaut, lancerAssaut, promettre, rejoindreAssaut, retirerPromesse } from '../src/coalition.ts';
import { combattre, groupesCombat } from '../src/combat.ts';
import { mettreAJour, recalculer, reliquesDe, sommeCouts, total, valeur } from '../src/economie.ts';
import { distance, dureeVol, vitesseFlotte } from '../src/galaxie.ts';
import { creerJoueur, creerPlanete, planeteEn } from '../src/monde.ts';
import { regneSur } from '../src/reliques.ts';
import { deserialiser, serialiser } from '../src/sauvegarde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerUnivers } from '../src/univers.ts';
import { HEURE, JOUR } from '../src/temps.ts';
import type { Flotte, Joueur, MessageCombat, Monde, Planete, Vaisseaux } from '../src/types.ts';

function raison(r: Resultat): string {
  return r.ok ? '' : r.raison;
}

function idDe(r: Resultat): number {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas d’identifiant' : r.raison);
  return r.id;
}

function flotte(m: Monde, r: Resultat): Flotte {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return m.flottes.get(r.id)!;
}

interface Camp {
  j: Joueur;
  p: Planete;
}

/** Un joueur établi (hors protection des débutants), sur une planète du système à `ecart` de celui du joueur. */
function voisin(m: Monde, nom: string, ecart: number): Camp {
  const j = creerJoueur(m, nom, null, 0);
  j.pointsInvestis = 10_000;
  j.recherches.informatique = 4;
  const base = m.planetes[0].coord;
  for (let pos = 1; pos <= 15; pos++) {
    const coord = { g: base.g, s: base.s < 200 ? base.s + ecart : base.s - ecart, p: pos };
    if (planeteEn(m, coord)) continue;
    const p = creerPlanete(m, j, coord, `Mère de ${nom}`);
    p.stock = res(0, 0, 1e7);
    return { j, p };
  }
  throw new Error('système plein');
}

const DEFENSE: Vaisseaux = { fregate: 300 };
const FLOTTES = { alpha: { croiseur: 130, cargo: 30 }, beta: { croiseur: 90, cargo: 10 }, moi: { croiseur: 50 } } as const satisfies Record<string, Vaisseaux>;

/**
 * Le joueur (0), deux alliés possibles (Alpha, Bêta) et un détenteur qui porte deux reliques, défendu par une
 * flotte qu'aucun des trois ne bat seul.
 */
function scene(): { m: Monde; moi: Camp; alpha: Camp; beta: Camp; detenteur: Camp } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, galaxies: 1, avecJoueur: true, graine: 3 });
  const moi: Camp = { j: m.joueurs[0], p: m.planetes[0] };
  moi.j.pointsInvestis = 10_000;
  moi.j.recherches.informatique = 4;
  moi.p.stock = res(0, 0, 1e7);
  moi.p.vaisseaux = { ...FLOTTES.moi };
  const detenteur = voisin(m, 'Détenteur', 1);
  const alpha = voisin(m, 'Alpha', 2);
  const beta = voisin(m, 'Bêta', 3);
  alpha.p.vaisseaux = { ...FLOTTES.alpha };
  beta.p.vaisseaux = { ...FLOTTES.beta };
  detenteur.p.vaisseaux = { ...DEFENSE };
  detenteur.p.stock = res(600_000, 300_000, 100_000);
  m.reliques.metal = detenteur.p.id;
  m.reliques.cristal = detenteur.p.id;
  for (const x of [moi, alpha, beta, detenteur]) recalculer(m, x.p);
  return { m, moi, alpha, beta, detenteur };
}

/** Appel d'Alpha, promesses des trois, assaut lancé dans 6 h et rejoint par les deux autres. */
function assaut(s: ReturnType<typeof scene>): { id: number; flottes: Record<'alpha' | 'beta' | 'moi', Flotte>; rendezVous: number } {
  const { m, moi, alpha, beta, detenteur } = s;
  const appel = appeler(m, alpha.j.id, detenteur.p.id);
  assert.ok(appel.ok, raison(appel));
  const id = appel.id!;
  const fa = flotte(m, lancerAssaut(m, alpha.j.id, id, alpha.p.id, FLOTTES.alpha, 6 * HEURE));
  const fb = flotte(m, rejoindreAssaut(m, beta.j.id, id, beta.p.id, FLOTTES.beta));
  const fm = flotte(m, rejoindreAssaut(m, moi.j.id, id, moi.p.id, FLOTTES.moi));
  return { id, flottes: { alpha: fa, beta: fb, moi: fm }, rendezVous: m.t + 6 * HEURE };
}

test('coalition : aucun des trois ne bat seul le détenteur, les trois ensemble le battent', () => {
  const s = scene();
  const defense = (): ReturnType<typeof groupesCombat> => groupesCombat(s.detenteur.j, DEFENSE);
  for (const [nom, camp] of [['alpha', s.alpha], ['beta', s.beta], ['moi', s.moi]] as const) {
    const r = combattre(groupesCombat(camp.j, FLOTTES[nom]), defense(), REGLES.rounds);
    assert.notEqual(r.vainqueur, 'attaquant', `${nom} seul`);
  }
  const ensemble = [s.alpha, s.beta, s.moi].flatMap((x, i) => groupesCombat(x.j, Object.values(FLOTTES)[i]));
  assert.equal(combattre(ensemble, defense(), REGLES.rounds).vainqueur, 'attaquant');
});

test('coalition : un appel ne vise qu’une planète à relique, un seul par planète, une coalition par joueur ; il est annoncé dans la messagerie', () => {
  const { m, moi, alpha, beta, detenteur } = scene();
  assert.equal(raison(appeler(m, alpha.j.id, beta.p.id)), 'cette planète ne porte aucune relique');
  assert.equal(raison(appeler(m, detenteur.j.id, detenteur.p.id)), 'cette planète est à vous');
  const r = appeler(m, alpha.j.id, detenteur.p.id);
  assert.ok(r.ok && r.id !== undefined);
  assert.equal(m.stats.appels, 1);
  assert.equal(raison(appeler(m, beta.j.id, detenteur.p.id)), 'un appel est déjà ouvert sur cette planète');
  const c = coalitionSur(m, detenteur.p.id)!;
  assert.equal(c.chef, alpha.j.id);
  assert.equal(c.expire, m.t + COALITION.duree);
  assert.equal(coalitionDe(m, alpha.j.id), c);
  assert.equal(coalitionDe(m, beta.j.id), undefined);

  // Le joueur l'apprend ; le détenteur apprend qu'elle le vise ; celui qui appelle ne reçoit rien.
  const [message] = moi.j.messages;
  assert.ok(message.type === 'info' && message.titre === 'Coalition en formation');
  assert.match(message.type === 'info' ? message.texte : '', /Alpha appelle à attaquer .* de Détenteur \(2 reliques\)/);
  const [alerte] = detenteur.j.messages;
  assert.ok(alerte.type === 'info' && alerte.titre === 'Coalition contre vous');
  assert.equal(alpha.j.messages.length, 0);

  // Une autre relique, ailleurs : Alpha, déjà dans une coalition, ne peut pas en ouvrir une seconde.
  m.reliques.hydrogene = beta.p.id;
  assert.equal(raison(appeler(m, alpha.j.id, beta.p.id)), 'vous êtes déjà dans une coalition');
  assert.ok(appeler(m, moi.j.id, beta.p.id).ok);
});

test('coalition : promesse d’une flotte présente, remplacée par la suivante ; le détenteur ne promet pas ; le chef qui part passe la main', () => {
  const { m, moi, alpha, beta, detenteur } = scene();
  const id = idDe(appeler(m, alpha.j.id, detenteur.p.id));
  const c = coalitionSur(m, detenteur.p.id)!;
  assert.equal(raison(promettre(m, detenteur.j.id, id, detenteur.p.id, { fregate: 10 })), 'cet appel vous vise');
  assert.equal(raison(promettre(m, beta.j.id, id, beta.p.id, { croiseur: 91 })), 'vaisseaux indisponibles');
  assert.equal(raison(promettre(m, beta.j.id, id, alpha.p.id, { croiseur: 10 })), 'planète invalide');
  assert.equal(raison(promettre(m, beta.j.id, id, beta.p.id, {})), 'flotte vide');
  assert.ok(promettre(m, beta.j.id, id, beta.p.id, { croiseur: 40 }).ok);
  assert.ok(promettre(m, beta.j.id, id, beta.p.id, { croiseur: 90 }).ok);
  assert.ok(promettre(m, moi.j.id, id, moi.p.id, { croiseur: 50 }).ok);
  assert.deepEqual(c.promesses.map((x) => [x.joueur, x.vaisseaux.croiseur]), [[beta.j.id, 90], [moi.j.id, 50]]);
  assert.equal(c.promesses[0].valeur, valeur(sommeCouts({ croiseur: 90 }, VAISSEAUX)));
  assert.equal(m.stats.promesses, 2);
  assert.equal(beta.p.vaisseaux.croiseur, 90, 'rien n’est bloqué');
  assert.equal(coalitionDe(m, moi.j.id), c);

  assert.ok(retirerPromesse(m, moi.j.id, id).ok);
  assert.equal(coalitionDe(m, moi.j.id), undefined);
  assert.ok(retirerPromesse(m, alpha.j.id, id).ok);
  assert.equal(c.chef, beta.j.id, 'la plus grosse promesse prend la tête');
  assert.ok(retirerPromesse(m, beta.j.id, id).ok);
  assert.equal(coalitionSur(m, detenteur.p.id), undefined, 'plus personne : l’appel disparaît');
});

test('coalition : seul le chef lance l’assaut ; les flottes partent aussitôt et arrivent toutes au rendez-vous', () => {
  const s = scene();
  const { m, moi, alpha, beta, detenteur } = s;
  const id = idDe(appeler(m, alpha.j.id, detenteur.p.id));
  assert.equal(raison(rejoindreAssaut(m, beta.j.id, id, beta.p.id, FLOTTES.beta)), "aucun assaut n'est en route");
  assert.equal(raison(lancerAssaut(m, beta.j.id, id, beta.p.id, FLOTTES.beta, 6 * HEURE)), "seul le chef de la coalition lance l'assaut");
  assert.equal(raison(lancerAssaut(m, alpha.j.id, id, alpha.p.id, FLOTTES.alpha, COALITION.delaiMin - 1)), 'rendez-vous invalide');
  assert.equal(raison(lancerAssaut(m, alpha.j.id, id, alpha.p.id, FLOTTES.alpha, COALITION.delaiMax + 1)), 'rendez-vous invalide');
  const fa = flotte(m, lancerAssaut(m, alpha.j.id, id, alpha.p.id, FLOTTES.alpha, 6 * HEURE));
  const c = coalitionSur(m, detenteur.p.id)!;
  assert.equal(c.rendezVous, 6 * HEURE);
  assert.equal(fa.arrivee, c.rendezVous);
  assert.equal(fa.mission, 'attaque');
  assert.equal(fa.coalition, id);
  assert.equal(alpha.p.vaisseaux.croiseur ?? 0, 0, 'la flotte a quitté sa planète');
  // Le vol dure moins que l'attente, même à l'allure la plus lente : la flotte patiente en route.
  const lent = dureeVol(distance(alpha.p.coord, detenteur.p.coord), vitesseFlotte(FLOTTES.alpha, alpha.j), 0.1, 1);
  assert.ok(lent < 6 * HEURE);
  assert.equal(fa.trajet, lent);
  assert.equal(raison(lancerAssaut(m, alpha.j.id, id, alpha.p.id, { cargo: 1 }, 6 * HEURE)), 'un assaut est déjà en route');
  assert.equal(raison(rejoindreAssaut(m, detenteur.j.id, id, detenteur.p.id, { fregate: 1 })), 'cet assaut vous vise');

  avancerJusqua(m, 2 * HEURE);
  const fb = flotte(m, rejoindreAssaut(m, beta.j.id, id, beta.p.id, FLOTTES.beta));
  assert.equal(fb.arrivee, c.rendezVous);
  assert.deepEqual(flottesDAssaut(m, c).map((f) => f.id), [fa.id, fb.id]);
  assert.equal(m.stats.flottesEnAssaut, 2);
  // Trop tard pour y être à pleine vitesse : refusé.
  avancerJusqua(m, c.rendezVous! - 60);
  assert.equal(raison(rejoindreAssaut(m, moi.j.id, id, moi.p.id, FLOTTES.moi)), 'trop loin pour arriver à temps');
  // Le détenteur a été prévenu de l'assaut, le joueur aussi s'il a promis une flotte (ici non).
  assert.ok(detenteur.j.messages.some((x) => x.type === 'info' && x.titre === 'Assaut groupé contre vous'));
  assert.ok(!moi.j.messages.some((x) => x.type === 'info' && x.titre === 'Assaut lancé'));
});

test('coalition : au rendez-vous, un seul combat ; survivants chez eux, butin selon les soutes, une relique par membre', () => {
  const s = scene();
  const { m, moi, alpha, beta, detenteur } = s;
  const a = assaut(s);
  // Le stock de la planète juste avant le combat (elle produit pendant l'attente).
  avancerJusqua(m, a.rendezVous - 1);
  mettreAJour(detenteur.p, m.t);
  const horsCredits = (): number => total(detenteur.p.stock) - detenteur.p.stock.credits;
  const stock = horsCredits();
  avancerJusqua(m, a.rendezVous);
  assert.equal(m.stats.combats, 1, 'un seul combat');
  assert.equal(m.stats.assauts, 1);
  assert.equal(m.stats.assautsGagnes, 1);
  assert.equal(detenteur.p.vaisseaux.fregate ?? 0, 0);
  assert.equal(coalitionSur(m, detenteur.p.id), undefined, 'victorieuse, la coalition se dissout');

  // Chaque flotte rentre avec ses survivants : personne ne récupère les vaisseaux d'un autre.
  for (const nom of ['alpha', 'beta', 'moi'] as const) {
    const f = a.flottes[nom];
    assert.ok(f.enRetour, nom);
    assert.ok((f.vaisseaux.croiseur ?? 0) > 0 && (f.vaisseaux.croiseur ?? 0) < FLOTTES[nom].croiseur, `${nom} a perdu des croiseurs, pas tous`);
    assert.equal(f.retour, a.rendezVous + f.trajet!, 'le retour ne dure que le vol');
  }
  assert.ok((a.flottes.alpha.vaisseaux.cargo ?? 0) > (a.flottes.beta.vaisseaux.cargo ?? 0), 'les cargos ne changent pas de flotte');
  assert.equal(a.flottes.moi.vaisseaux.cargo, undefined);

  // Butin : la part pillable, selon la soute de chacun (les cargos d'Alpha en prennent le plus).
  const butins = (['alpha', 'beta', 'moi'] as const).map((nom) => total(a.flottes[nom].cargaison));
  assert.ok(butins[0] > butins[1] && butins[1] > butins[2] && butins[2] > 0, butins.join(' / '));
  assert.ok(Math.abs(butins[0] + butins[1] + butins[2] + horsCredits() - stock) < 10, `rien ne se perd : ${butins.join(' + ')} + ${horsCredits()} / ${stock}`);
  assert.ok(butins[0] + butins[1] + butins[2] <= stock * REGLES.tauxPillage);

  // Reliques : une par membre, les plus engagés d'abord (Alpha, puis Bêta).
  assert.deepEqual(reliquesDe(m, alpha.j), ['metal']);
  assert.deepEqual(reliquesDe(m, beta.j), ['cristal']);
  assert.equal(m.reliquesDepuis.metal, a.rendezVous, 'un nouveau règne commence');
  assert.equal(regneSur(m, alpha.p), 0);
  assert.deepEqual(reliquesDe(m, moi.j), []);
  assert.equal(m.reliques.metal, alpha.p.id);
  assert.equal(m.stats.reliquesVolees, 2);

  // Rapport de combat : les alliés et la part de chacun ; pour le défenseur, le total.
  const rapport = moi.j.messages.find((x): x is typeof x & MessageCombat => x.type === 'combat')!;
  assert.equal(rapport.role, 'attaquant');
  assert.equal(rapport.attaquant, 'Alpha', 'le chef');
  assert.deepEqual(rapport.allies!.map((x) => x.nom), ['Alpha', 'Bêta', moi.j.nom]);
  assert.equal(total(rapport.butin), butins[2], 'sa part du butin');
  assert.equal(rapport.reliques, undefined);
  assert.equal(rapport.unitesAttaquant.find((u) => u.unite === 'croiseur')!.avant, 270, 'les flottes additionnées');
  const subi = detenteur.j.messages.find((x): x is typeof x & MessageCombat => x.type === 'combat')!;
  assert.equal(total(subi.butin), butins[0] + butins[1] + butins[2]);
  assert.deepEqual(subi.reliques, ['metal', 'cristal']);
  assert.deepEqual(rapport.allies![0].reliques, ['metal']);
  const pertes = rapport.allies!.reduce((x, y) => x + y.pertes, 0);
  assert.equal(m.stats.pertesEnAssaut, pertes);
  assert.equal(alpha.j.bilan.raids + beta.j.bilan.raids + moi.j.bilan.raids, 3);
  assert.equal(detenteur.j.bilan.raidsSubis, 1);

  // Chacun retrouve sa flotte et son butin.
  avancerJusqua(m, a.rendezVous + 6 * HEURE);
  assert.equal(m.flottes.size, 0);
  assert.ok((moi.p.vaisseaux.croiseur ?? 0) > 0 && moi.p.stock.metal > 0);
});

test('coalition : les hackers des alliés s’additionnent et se partagent les crédits', () => {
  const s = scene();
  const { m, moi, alpha, beta, detenteur } = s;
  detenteur.p.agents = { hacker: 50 };
  alpha.p.agents = { hacker: 40 };
  beta.p.agents = { hacker: 20 };
  detenteur.j.credits = 1_000_000;
  const a = assaut(s);
  avancerJusqua(m, a.rendezVous);
  // Le trésor du détenteur a un peu grossi depuis (sa production) : 75 % de ce qu'il vaut au combat.
  const pris = m.stats.piratage;
  assert.ok(pris >= 1_000_000 * REGLES.tauxPiratage - 1 && pris < 1_010_000 * REGLES.tauxPiratage, String(pris));
  assert.ok(Math.abs(alpha.j.bilan.pirate - 2 * beta.j.bilan.pirate) <= 2, 'deux fois plus de hackers, deux fois plus de crédits');
  assert.equal(alpha.j.bilan.pirate + beta.j.bilan.pirate, pris);
  assert.equal(moi.j.bilan.pirate, 0, 'sans hacker, pas de part');
  assert.equal(detenteur.j.bilan.pirateSubi, pris);
  const rapport = alpha.j.messages.find((x): x is typeof x & MessageCombat => x.type === 'combat')!;
  assert.deepEqual(rapport.piratage, { hackersAttaquant: 60, hackersDefenseur: 50, credits: alpha.j.bilan.pirate });
});

test('coalition : une flotte rappelée quitte l’assaut et rentre en un vol au plus ; sans flotte, l’assaut est annulé', () => {
  const s = scene();
  const { m, alpha, beta, moi, detenteur } = s;
  const a = assaut(s);
  const c = coalitionSur(m, detenteur.p.id)!;
  avancerJusqua(m, 5 * HEURE);
  assert.ok(rappelerFlotte(m, moi.j.id, a.flottes.moi.id).ok);
  assert.equal(a.flottes.moi.retour, m.t + a.flottes.moi.trajet!, 'pas cinq heures de retour');
  assert.ok(rappelerFlotte(m, beta.j.id, a.flottes.beta.id).ok);
  assert.equal(flottesDAssaut(m, c).length, 1);
  assert.equal(c.rendezVous, a.rendezVous);
  // Seul, Alpha est repoussé ; la planète est entamée, l'appel reste ouvert et les promesses sont à refaire.
  avancerJusqua(m, a.rendezVous);
  assert.equal(m.stats.assauts, 1);
  assert.equal(m.stats.assautsGagnes, 0);
  assert.equal(coalitionSur(m, detenteur.p.id), c);
  assert.equal(c.repos, null);
  assert.equal(c.rendezVous, null);
  assert.equal(c.assauts, 1);
  assert.ok(c.rapport?.combat && (c.rapport.vaisseaux?.fregate ?? 0) < 300, 'la coalition a vu ce qui reste');
  assert.deepEqual(reliquesDe(m, detenteur.j), ['metal', 'cristal']);

  // Un second assaut, où tout le monde fait demi-tour : annulé.
  avancerJusqua(m, a.rendezVous + 6 * HEURE);
  const f = flotte(m, lancerAssaut(m, alpha.j.id, a.id, alpha.p.id, { croiseur: 1 }, 2 * HEURE));
  assert.ok(rappelerFlotte(m, alpha.j.id, f.id).ok);
  assert.equal(c.rendezVous, null);
  assert.equal(m.stats.flottesRetirees, 3);
  assert.equal(raison(rejoindreAssaut(m, beta.j.id, a.id, beta.p.id, { croiseur: 1 })), "aucun assaut n'est en route");
});

test('coalition : repoussé sans entamer la planète, l’appel se ferme et la planète est tranquille quelque temps ; un appel sans assaut expire', () => {
  const s = scene();
  const { m, alpha, beta, detenteur } = s;
  detenteur.p.vaisseaux = { fregate: 3000 };
  const id = idDe(appeler(m, alpha.j.id, detenteur.p.id));
  flotte(m, lancerAssaut(m, alpha.j.id, id, alpha.p.id, { croiseur: 20 }, HEURE));
  avancerJusqua(m, HEURE);
  const c = coalitionSur(m, detenteur.p.id)!;
  assert.equal(c.repos, m.t + COALITION.repos);
  assert.equal(m.stats.appelsFermes, 1);
  assert.equal(coalitionDe(m, alpha.j.id), undefined, 'fermée, elle ne retient plus personne');
  assert.equal(raison(appeler(m, beta.j.id, detenteur.p.id)), 'un appel vient de se fermer sur cette planète');
  avancerJusqua(m, HEURE + COALITION.repos);
  const suivant = appeler(m, beta.j.id, detenteur.p.id);
  assert.ok(suivant.ok, raison(suivant));

  // Sans assaut, l'appel se ferme à son terme.
  avancerJusqua(m, m.t + COALITION.duree);
  entretenir(m);
  assert.ok(coalitionSur(m, detenteur.p.id)!.repos !== null);
  assert.equal(m.stats.appelsFermes, 2);
  avancerJusqua(m, m.t + COALITION.repos);
  entretenir(m);
  assert.equal(m.coalitions.length, 0);
});

test('coalition : la relique partie ailleurs, l’appel disparaît ; les flottes déjà en route combattent quand même ensemble', () => {
  const s = scene();
  const { m, alpha, detenteur } = s;
  const a = assaut(s);
  m.reliques.metal = null;
  m.reliques.cristal = null;
  entretenir(m);
  assert.equal(m.coalitions.length, 0);
  avancerJusqua(m, a.rendezVous);
  assert.equal(m.stats.combats, 1);
  assert.equal(m.stats.assautsGagnes, 1);
  assert.deepEqual(reliquesDe(m, alpha.j), []);
  assert.equal(detenteur.p.vaisseaux.fregate ?? 0, 0);
});

test('coalition : une attaque ordinaire ne change pas (une flotte, toutes les reliques au vainqueur)', () => {
  const { m, alpha, detenteur } = scene();
  detenteur.p.vaisseaux = { fregate: 10 };
  const f = flotte(m, envoyerFlotte(m, alpha.j.id, alpha.p.id, detenteur.p.coord, 'attaque', { croiseur: 130 }));
  assert.equal(f.coalition, undefined);
  assert.equal(f.trajet, undefined);
  avancerJusqua(m, f.arrivee);
  assert.deepEqual(reliquesDe(m, alpha.j), ['metal', 'cristal']);
  assert.equal(m.stats.assauts, 0);
  assert.equal(f.retour, f.arrivee + (f.arrivee - f.depart));
});

test('coalition : la sauvegarde garde l’appel, les promesses et l’assaut en route ; la partie reprend à l’identique', () => {
  const s = scene();
  const { m, moi, detenteur } = s;
  const id = idDe(appeler(m, s.alpha.j.id, detenteur.p.id));
  assert.ok(promettre(m, moi.j.id, id, moi.p.id, { croiseur: 50 }).ok);
  flotte(m, lancerAssaut(m, s.alpha.j.id, id, s.alpha.p.id, FLOTTES.alpha, 6 * HEURE));
  flotte(m, rejoindreAssaut(m, s.beta.j.id, id, s.beta.p.id, FLOTTES.beta));
  flotte(m, rejoindreAssaut(m, moi.j.id, id, moi.p.id, FLOTTES.moi));
  avancerJusqua(m, 3 * HEURE);
  const copie = deserialiser(serialiser(m, 0, 0)).monde;
  assert.deepEqual(copie.coalitions, m.coalitions);
  assert.equal(copie.prochainIdCoalition, 2);
  avancerJusqua(m, JOUR);
  avancerJusqua(copie, JOUR);
  assert.equal(serialiser(copie, 0, 0), serialiser(m, 0, 0));
  assert.equal(copie.stats.assautsGagnes, 1);
});
