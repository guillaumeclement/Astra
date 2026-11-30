/** Arcanistes : parts des profils, raids de mages portés par des transporteurs, mana, tour et recherches mystiques. */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/aleatoire.ts';
import { res } from '../src/contenu.ts';
import { capaciteCargo, encombrement } from '../src/economie.ts';
import { installerPlanetePrincipale } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { creerBot } from '../src/bots/creation.ts';
import { penser } from '../src/bots/ia.ts';
import { IDS_PROFILS, PROFILS, tirerProfil, type IdProfil } from '../src/bots/profils.ts';
import { IA } from '../src/bots/reglages.ts';
import { JOUR } from '../src/temps.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Defenses, Vaisseaux } from '../src/types.ts';

// La compétence réglée dans ces tests vaut pour les trois traits, sans écart personnel.
IA.comportements.traits = false;

test('arcanistes : un bot sur dix, moitié offensifs, moitié défensifs ; les parts des profils font 1', () => {
  const somme = IDS_PROFILS.reduce((s, id) => s + PROFILS[id].part, 0);
  assert.ok(Math.abs(somme - 1) < 1e-9, `somme des parts : ${somme}`);
  const rng = new Rng(7);
  const tires: Partial<Record<IdProfil, number>> = {};
  for (let k = 0; k < 20_000; k++) {
    const id = tirerProfil(rng);
    tires[id] = (tires[id] ?? 0) + 1;
  }
  for (const id of ['arcaniste', 'arcanisteDefensif'] as const) {
    const part = (tires[id] ?? 0) / 20_000;
    assert.ok(part > 0.04 && part < 0.06, `${id} : ${(part * 100).toFixed(1)} %`);
  }
});

/** Un bot de ce profil (planète `pb`) qui vient d'espionner la planète `pa` du joueur, riche et défendue. */
function raidEnVue(profil: IdProfil, defenses: Defenses, vaisseauxBot: Vaisseaux) {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3 });
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 1000;
  pa.stock = res(1e6, 5e5, 1e5);
  pa.defenses = defenses;
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = profil;
  bot.bot!.competence = 0.9;
  const pb = installerPlanetePrincipale(m, bot)!;
  pb.vaisseaux = vaisseauxBot;
  pb.stock = res(0, 0, 1e7);
  bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: { ...pa.stock }, vaisseaux: {}, defenses: { ...defenses }, agents: {} });
  penser(m, bot, false);
  const attaques = [...m.flottes.values()].filter((f) => f.proprietaire === bot.id && f.mission === 'attaque');
  return { m, bot, pb, attaque: attaques[0] };
}

const MAGES: Vaisseaux = { cargo: 60, mageOffensif: 400, invocateur: 600, mageDefensif: 100, maitreMagicien: 10 };

test('arcaniste : sans vaisseau de combat, ses mages partent en raid dans des transporteurs, quatre sur cinq', () => {
  const { pb, attaque } = raidEnVue('arcaniste', { tourelle: 60 }, MAGES);
  assert.ok(attaque, 'le raid part');
  assert.equal(attaque.vaisseaux.mageOffensif, 320);
  assert.equal(attaque.vaisseaux.invocateur, 480);
  assert.equal(attaque.vaisseaux.maitreMagicien, undefined, 'les maîtres restent former les mages');
  assert.ok((attaque.vaisseaux.cargo ?? 0) > 0, 'des cargos les portent');
  assert.ok(encombrement(attaque.vaisseaux) <= capaciteCargo(attaque.vaisseaux), 'ils tiennent dans les soutes');
  assert.ok(capaciteCargo(attaque.vaisseaux) - encombrement(attaque.vaisseaux) > 0, 'il reste de la soute pour le butin');
  assert.equal(pb.vaisseaux.mageOffensif, 80, 'un sur cinq garde la planète');
});

test('arcaniste : le raid gagne et rapporte du butin', () => {
  const { m, bot, attaque } = raidEnVue('arcaniste', { tourelle: 60 }, MAGES);
  avancerJusqua(m, attaque.arrivee);
  assert.equal(bot.bilan.raids, 1);
  assert.ok(bot.bilan.pille > 0, 'il a pillé');
});

test('arcaniste : sans transporteur, ses mages ne partent pas', () => {
  const { attaque } = raidEnVue('arcaniste', { tourelle: 60 }, { mageOffensif: 400, invocateur: 600 });
  assert.equal(attaque, undefined);
});

test('arcanistes en jeu : la tour des arcanes tôt, la Maîtrise des arcanes en tête, des colonies sur le mana, des maîtres', () => {
  const m = creerUnivers({ nbBots: 60, graine: 6, avecJoueur: false, galaxies: 1, systemes: 80 });
  // Un bot sur trois arcaniste, les deux variantes en alternance : rien n'a encore été joué.
  m.joueurs.forEach((j, i) => {
    if (j.bot && i % 3 === 0) j.bot.profil = i % 2 === 0 ? 'arcaniste' : 'arcanisteDefensif';
  });
  avancerJusqua(m, 14 * JOUR);
  const bots = m.joueurs.filter((j) => j.bot?.profil.startsWith('arcaniste') && !j.bot.inactif && j.planetes.length > 0);
  assert.ok(bots.length >= 15, `${bots.length} arcanistes`);
  const part = (f: (j: (typeof bots)[number]) => boolean): number => bots.filter(f).length / bots.length;
  const planetes = (j: (typeof bots)[number]) => j.planetes.map((id) => m.planetes[id]);
  const tour = part((j) => planetes(j).some((p) => p.batiments.tourArcanes >= 3));
  const arcanes = part((j) => j.recherches.arcanes >= 3);
  const gisement = part((j) => planetes(j).some((p) => p.gisements.mana > 0 && p.batiments.puitsMana > 0));
  const maitres = part((j) => planetes(j).some((p) => (p.vaisseaux.maitreMagicien ?? 0) + (p.abri.maitreMagicien ?? 0) > 0));
  const pct = (x: number): string => `${(x * 100).toFixed(0)} %`;
  assert.ok(tour > 0.8, `tour des arcanes 3 : ${pct(tour)}`);
  assert.ok(arcanes > 0.5, `Maîtrise des arcanes 3 : ${pct(arcanes)}`);
  assert.ok(gisement > 0.8, `un puits sur un gisement de mana : ${pct(gisement)}`);
  assert.ok(maitres > 0.8, `un maître magicien : ${pct(maitres)}`);
});
