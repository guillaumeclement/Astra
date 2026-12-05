import { RYTHME_1 } from './rythme.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REGLES, res, type IdVaisseau } from '../src/contenu.ts';
import { envoyerFlotte, type Resultat } from '../src/commandes.ts';
import { stockApres } from '../src/economie.ts';
import { creerJoueur, installerPlanetePrincipale } from '../src/monde.ts';
import { avancerJusqua } from '../src/simulation.ts';
import { simulerCombat, type TechCombat } from '../src/simulateur.ts';
import { creerUnivers } from '../src/univers.ts';
import type { Message } from '../src/types.ts';

const idFlotte = (r: Resultat): number => {
  if (!r.ok || r.id === undefined) throw new Error(r.ok ? 'pas de flotte' : r.raison);
  return r.id;
};

const tech = (j: { recherches: TechCombat }): TechCombat => ({ ...j.recherches });

test('le simulateur retrouve exactement une vraie attaque sans magie : survivants, débris et butin', () => {
  const m = creerUnivers({ ...RYTHME_1, nbBots: 0, avecJoueur: true, graine: 7 });
  const ja = m.joueurs[0];
  const pa = m.planetes[0];
  const jd = creerJoueur(m, 'Cible', null, 0);
  jd.pointsInvestis = 10_000;
  const pb = installerPlanetePrincipale(m, jd)!;
  Object.assign(ja.recherches, { armement: 3, bouclier: 2, blindage: 4, soutes: 1 });
  Object.assign(jd.recherches, { armement: 2, bouclier: 1, blindage: 1 });
  const flotte = { chasseur: 120, croiseur: 15, navette: 30, infanterie: 40 };
  pa.vaisseaux = { ...flotte };
  pa.stock.hydrogene = 1e6;
  pb.stock = res(120_000, 60_000, 30_000, { nourriture: 5000, credits: 9000 });
  pb.vaisseaux = { chasseur: 20, fregate: 4 };
  pb.defenses = { tourelle: 25, canonLourd: 3 };

  const f = m.flottes.get(idFlotte(envoyerFlotte(m, 0, pa.id, pb.coord, 'attaque', flotte)))!;
  // La cible produit pendant le vol : on simule avec son stock à l'arrivée.
  const avant = { ressources: stockApres(pb, f.arrivee - m.t), vaisseaux: { ...pb.vaisseaux }, defenses: { ...pb.defenses } };
  const sim = simulerCombat({
    attaquant: { tech: tech(ja), vaisseaux: flotte, hackers: 0, munitions: false },
    defenseur: { tech: tech(jd), vaisseaux: avant.vaisseaux, defenses: avant.defenses, dome: 0, ressources: avant.ressources, hackers: 0 },
    simulations: 50,
  });
  assert.equal(sim.simulations, 1, 'sans magie, une seule simulation');

  avancerJusqua(m, f.arrivee);
  const rapport = ja.messages.find((x): x is Extract<Message, { type: 'combat' }> => x.type === 'combat')!;
  assert.ok(rapport, 'un combat a eu lieu');
  assert.equal(sim.issues[rapport.vainqueur], 1);
  for (const u of rapport.unitesAttaquant) {
    const l = sim.attaquant.find((x) => x.unite === u.unite)!;
    assert.equal(l.apres, u.apres, `attaquant : ${u.unite}`);
  }
  for (const u of rapport.unitesDefenseur) {
    const l = sim.defenseur.find((x) => x.unite === u.unite)!;
    // Rapport et simulateur montrent la fin du combat ; le rapport liste à part les défenses remises en état.
    assert.equal(l.apres, u.apres, `défenseur : ${u.unite}`);
    if (l.estDefense) {
      const remises = rapport.reparees?.[u.unite as keyof NonNullable<typeof rapport.reparees>] ?? 0;
      assert.ok(Math.abs(remises - (u.avant - u.apres) * REGLES.reconstructionDefenses) <= 1, `remises en état : ${u.unite}`);
    }
  }
  assert.ok(Math.abs(sim.debris.metal - rapport.debris.metal) < 1e-6 && Math.abs(sim.debris.cristal - rapport.debris.cristal) < 1e-6, 'débris');
  for (const k of ['metal', 'cristal', 'hydrogene', 'nourriture'] as const) assert.equal(sim.butin[k], rapport.butin[k], `butin : ${k}`);
});

test('le simulateur compte les hackers, les munitions du défenseur et le plafond de soute', () => {
  const zero: TechCombat = { armement: 0, bouclier: 0, blindage: 0, entrainementMystique: 0, arcanes: 0, soutes: 0, cryptographie: 0 };
  const flotte: Partial<Record<IdVaisseau, number>> = { chasseur: 500, navette: 1 };
  const sim = simulerCombat({
    attaquant: { tech: zero, vaisseaux: flotte, hackers: 5, munitions: false },
    defenseur: { tech: { ...zero, armement: 6 }, vaisseaux: {}, defenses: { tourelle: 1 }, dome: 0, ressources: res(1e6, 0, 0, { credits: 1000, uranium: 1e6 }), hackers: 2 },
    simulations: 1,
  });
  assert.equal(sim.issues.attaquant, 1);
  assert.equal(sim.munitions.defenseur, 0.2, 'le défenseur brûle ses munitions');
  assert.equal(sim.pirates, Math.floor(1000 * REGLES.tauxPiratage));
  assert.ok(sim.butin.metal + sim.butin.uranium <= sim.soute + 1, 'le butin tient dans la soute');
});

test('avec des unités magiques, le simulateur fait la moyenne de plusieurs tirages', () => {
  const zero: TechCombat = { armement: 0, bouclier: 0, blindage: 0, entrainementMystique: 0, arcanes: 0, soutes: 0, cryptographie: 0 };
  const sim = simulerCombat({
    attaquant: { tech: zero, vaisseaux: { chasseur: 50, envouteur: 10, navette: 5 }, hackers: 0, munitions: false },
    defenseur: { tech: zero, vaisseaux: { chasseur: 60 }, defenses: {}, dome: 0, ressources: res(), hackers: 0 },
    simulations: 20,
  });
  assert.equal(sim.simulations, 20);
  const total = sim.issues.attaquant + sim.issues.defenseur + sim.issues.nul;
  assert.ok(Math.abs(total - 1) < 1e-9);
});
