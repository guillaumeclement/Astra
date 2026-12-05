/** Conquérant, marchand et chasseur de reliques : ce que chacun fait que les autres profils ne font pas. */
import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFENSES, VALEUR, res } from '../src/contenu.ts';
import { recalculer } from '../src/economie.ts';
import { creerPlanete, emplacementLibre, installerPlanetePrincipale } from '../src/monde.ts';
import { creerBot } from '../src/bots/creation.ts';
import { enProduction } from '../src/bots/contexte.ts';
import { penser } from '../src/bots/ia.ts';
import { IDS_PROFILS, PROFILS, type IdProfil } from '../src/bots/profils.ts';
import { IA } from '../src/bots/reglages.ts';
import { HEURE } from '../src/temps.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Joueur, Monde, Planete } from '../src/types.ts';

// La compétence réglée dans ces tests vaut pour les trois traits, sans écart personnel.
IA.comportements.traits = false;

/** Le joueur (n° 0) et un bot compétent de ce profil, installé à cinq systèmes de lui. */
function scene(profil: IdProfil, galaxies = 1): { m: Monde; pa: Planete; bot: Joueur; base: Planete } {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 3, galaxies });
  const pa = m.planetes[0];
  m.joueurs[0].pointsInvestis = 1000;
  const bot = creerBot(m, new Set());
  bot.pointsInvestis = 1000;
  bot.bot!.profil = profil;
  bot.bot!.competence = 0.9;
  bot.recherches.informatique = 6;
  const s = pa.coord.s <= 240 ? pa.coord.s + 5 : pa.coord.s - 5;
  const g = galaxies > 1 ? (pa.coord.g % galaxies) + 1 : pa.coord.g;
  const base = creerPlanete(m, bot, emplacementLibre(m, m.rng, { g, sMin: s, sMax: s })!, 'Base');
  base.stock = res(0, 0, 1e6);
  return { m, pa, bot, base };
}

const flottesDe = (m: Monde, j: Joueur, mission: string) => [...m.flottes.values()].filter((f) => f.proprietaire === j.id && f.mission === mission);

test('les parts des dix profils font 1', () => {
  const somme = IDS_PROFILS.reduce((s, id) => s + PROFILS[id].part, 0);
  assert.ok(Math.abs(somme - 1) < 1e-9, `somme des parts : ${somme}`);
  assert.equal(IDS_PROFILS.length, 10);
});

/** Une colonie développée du joueur dans le système du bot, que le bot vient d'espionner en détail. */
function colonieEnVue(s: ReturnType<typeof scene>): Planete {
  const { m, pa, bot, base } = s;
  const cible = creerPlanete(m, m.joueurs[0], emplacementLibre(m, m.rng, { g: pa.coord.g, sMin: base.coord.s, sMax: base.coord.s })!, 'Colonie du joueur');
  Object.assign(cible.batiments, { mineMetal: 18, mineCristal: 16, centraleSolaire: 20 });
  recalculer(m, cible);
  bot.rapports.set(cible.id, { t: m.t, planete: cible.id, proprietaire: 0, detail: 99, ressources: { ...cible.stock }, vaisseaux: {}, defenses: {}, batiments: { ...cible.batiments } });
  return cible;
}

test('conquérant : avec une place libre, il envahit une colonie développée sans attendre l’interrupteur `capture`', () => {
  assert.equal(IA.comportements.capture, false);
  const essai = (profil: IdProfil): number => {
    const s = scene(profil);
    colonieEnVue(s);
    s.bot.recherches.astrophysique = 5;
    s.base.vaisseaux = { croiseur: 200, cargo: 60, infanterie: 3000 };
    penser(s.m, s.bot, false);
    return flottesDe(s.m, s.bot, 'invasion').length;
  };
  assert.equal(essai('raideur'), 0, 'un raideur ne tente rien');
  assert.equal(essai('conquerant'), 1, 'le conquérant envahit');
});

test('conquérant : il fonde ses deux premières colonies, puis garde sa place libre pour une conquête', () => {
  const impatience = PROFILS.conquerant.conquete!.impatience;
  PROFILS.conquerant.conquete!.impatience = 0;
  try {
    const colonisateurs = (colonies: number): number => {
      const { m, bot, base } = scene('conquerant');
      for (let k = 0; k < colonies; k++) creerPlanete(m, bot, emplacementLibre(m, m.rng, { g: base.coord.g, sMin: base.coord.s + 1, sMax: base.coord.s + 3 })!, `Colonie ${k + 1}`);
      // Une place de planète de plus que ce qu'il a, et de quoi payer le colonisateur.
      bot.recherches.astrophysique = 2 * (1 + colonies) - 1;
      bot.recherches.propulsion = 3;
      base.batiments.chantierSpatial = 4;
      base.stock = res(1e6, 1e6, 1e6);
      bot.credits = 1e6;
      penser(m, bot, false);
      return (base.vaisseaux.colonisateur ?? 0) + enProduction(base, 'colonisateur');
    };
    assert.equal(colonisateurs(1), 1, 'deux planètes : il fonde la troisième');
    assert.equal(colonisateurs(2), 0, 'trois planètes : sa place libre attend une colonie à prendre');
  } finally {
    PROFILS.conquerant.conquete!.impatience = impatience;
  }
});

test('marchand : une offre d’achat et une offre de vente par ressource, de part et d’autre du prix de référence', () => {
  const neg = PROFILS.marchand.negoce!;
  const commerce = neg.commerce;
  neg.commerce = 1;
  try {
    const { m, bot, base } = scene('marchand');
    base.batiments.comptoir = 5;
    base.stock = res(4e5, 3e5, 2e5, { mana: 3e5, uranium: 3e5, nourriture: 5e5 });
    bot.credits = 5e6;
    penser(m, bot, false);
    const miens = m.bourse.ordres.filter((o) => o.joueur === bot.id);
    for (const r of ['metal', 'cristal', 'hydrogene', 'mana', 'uranium'] as const) {
      const achat = miens.find((o) => o.ressource === r && o.sens === 'achat');
      const vente = miens.find((o) => o.ressource === r && o.sens === 'vente');
      assert.ok(achat && vente, `${r} : les deux offres`);
      const ref = m.bourse.reference[r];
      assert.ok(Math.abs(achat.prix / ref - (1 - neg.marge)) < 0.02, `${r} : achat à ${achat.prix} pour une référence de ${ref}`);
      assert.ok(Math.abs(vente.prix / ref - (1 + neg.marge)) < 0.02, `${r} : vente à ${vente.prix} pour une référence de ${ref}`);
    }
    assert.ok(!miens.some((o) => o.ressource === 'nourriture'), 'pas de nourriture');
    assert.equal(miens.length, 10);

    // Le métal a pris 40 % : son offre d'achat, loin derrière, ne sera plus servie. Passé le délai, il la retire et en pose une autre.
    const ancienne = miens.find((o) => o.ressource === 'metal' && o.sens === 'achat')!;
    m.bourse.reference.metal = 1.4 * VALEUR.metal;
    penser(m, bot, false);
    assert.ok(m.bourse.ordres.some((o) => o.id === ancienne.id), 'trop récente : elle reste');
    ancienne.t -= neg.perime + HEURE;
    penser(m, bot, false);
    assert.ok(!m.bourse.ordres.some((o) => o.id === ancienne.id), 'périmée : retirée');
    const nouvelle = m.bourse.ordres.find((o) => o.joueur === bot.id && o.ressource === 'metal' && o.sens === 'achat');
    assert.ok(nouvelle && Math.abs(nouvelle.prix / m.bourse.reference.metal - (1 - neg.marge)) < 0.02, 'une nouvelle offre au prix du jour');
  } finally {
    neg.commerce = commerce;
  }
});

test('marchand : une ressource chère, il n’en achète plus et vend la sienne au prix de référence, sans marge', () => {
  const neg = PROFILS.marchand.negoce!;
  const commerce = neg.commerce;
  neg.commerce = 1;
  try {
    const { m, bot, base } = scene('marchand');
    base.batiments.comptoir = 5;
    base.stock = res(4e5, 3e5, 2e5);
    bot.credits = 5e6;
    m.bourse.reference.cristal = 3 * VALEUR.cristal;
    penser(m, bot, false);
    const miens = m.bourse.ordres.filter((o) => o.joueur === bot.id && o.ressource === 'cristal');
    assert.ok(!miens.some((o) => o.sens === 'achat'), 'pas d’achat au-dessus de 1,5 fois la valeur de base');
    const vente = miens.find((o) => o.sens === 'vente');
    assert.ok(vente && Math.abs(vente.prix / m.bourse.reference.cristal - 1) < 0.02, `vente à ${vente?.prix} pour une référence de ${m.bourse.reference.cristal}`);
  } finally {
    neg.commerce = commerce;
  }
});

test('marchand : sans comptoir, pas d’offre ; un mineur n’en tient pas des deux côtés', () => {
  const neg = PROFILS.marchand.negoce!;
  const commerce = neg.commerce;
  neg.commerce = 1;
  try {
    const sans = scene('marchand');
    sans.base.stock = res(4e5, 3e5, 2e5);
    sans.bot.credits = 5e6;
    penser(sans.m, sans.bot, false);
    assert.equal(sans.m.bourse.ordres.filter((o) => o.joueur === sans.bot.id).length, 0);

    const mineur = scene('mineur');
    mineur.base.batiments.comptoir = 5;
    mineur.base.stock = res(4e5, 3e5, 2e5, { mana: 3e5, uranium: 3e5 });
    mineur.bot.credits = 5e6;
    penser(mineur.m, mineur.bot, false);
    assert.ok(mineur.m.bourse.ordres.filter((o) => o.joueur === mineur.bot.id).length < 10);
  } finally {
    neg.commerce = commerce;
  }
});

test('chasseur de reliques : il sonde une relique d’une autre galaxie ; un raideur seulement avec `reliquesPartout`', () => {
  const essai = (profil: IdProfil, partout = false): number => {
    IA.comportements.reliquesPartout = partout;
    const { m, pa, bot, base } = scene(profil, 2);
    assert.notEqual(base.coord.g, pa.coord.g);
    m.reliques.metal = pa.id;
    base.vaisseaux = { croiseur: 30, sonde: 10 };
    penser(m, bot, false);
    const sondes = flottesDe(m, bot, 'espionnage').filter((f) => f.cible.g === pa.coord.g);
    assert.equal(sondes.length, m.stats.sondesReliques);
    return sondes.length;
  };
  const reglage = IA.comportements.reliquesPartout;
  try {
    assert.equal(essai('raideur'), 0);
    assert.equal(essai('chasseur'), 1);
    assert.equal(essai('raideur', true), 1);
  } finally {
    IA.comportements.reliquesPartout = reglage;
  }
});

test('chasseur de reliques : la planète qui porte sa relique reçoit des défenses, bien plus qu’une autre', () => {
  const defenses = (avecRelique: boolean): number => {
    const { m, bot, base } = scene('chasseur');
    // De quoi bâtir toutes les défenses de sa composition, batterie à plasma comprise.
    base.batiments.chantierSpatial = 8;
    Object.assign(bot.recherches, { energie: 8, armement: 7 });
    base.stock = res(2e6, 2e6, 1e6);
    bot.credits = 2e6;
    if (avecRelique) m.reliques.metal = base.id;
    penser(m, bot, false);
    return base.chantier.filter((lot) => lot.unite in DEFENSES).reduce((n, lot) => n + lot.restant, 0);
  };
  const sans = defenses(false);
  const avec = defenses(true);
  assert.ok(avec > 0 && avec > 3 * sans, `${avec} défenses commandées avec la relique, ${sans} sans`);
});

test('chasseur de reliques : quand sa base porte une relique, la moitié de sa flotte y reste pendant ses raids', () => {
  const croiseursPartis = (avecRelique: boolean): number => {
    const { m, pa, bot, base } = scene('chasseur');
    pa.stock = res(1e6, 5e5, 1e5);
    pa.defenses = { tourelle: 60 };
    base.vaisseaux = { croiseur: 400, cargo: 40 };
    if (avecRelique) m.reliques.metal = base.id;
    bot.rapports.set(pa.id, { t: m.t, planete: pa.id, proprietaire: 0, detail: 5, ressources: { ...pa.stock }, vaisseaux: {}, defenses: { ...pa.defenses }, agents: {} });
    penser(m, bot, false);
    const [attaque] = flottesDe(m, bot, 'attaque');
    assert.ok(attaque, 'le raid part');
    return attaque.vaisseaux.croiseur ?? 0;
  };
  assert.ok(croiseursPartis(true) <= 200, 'la garde reste');
  assert.ok(croiseursPartis(true) > 0);
});
