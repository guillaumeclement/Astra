/**
 * Maîtres magiciens et Maîtrise des arcanes (4 décembre 2026) : la garde arcanique (bouclier du maître) et
 * l'aura (les maîtres engagés amplifient les sorts de leur camp).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/aleatoire.ts';
import { MAGIE, VAISSEAUX, res } from '../src/contenu.ts';
import { combattre, groupesCombat } from '../src/combat.ts';
import { zeroRecherches } from '../src/economie.ts';
import { simulerCombat, type TechCombat } from '../src/simulateur.ts';
import { embarquerMaitres } from '../src/bots/raids.ts';
import type { Joueur, Vaisseaux } from '../src/types.ts';

function joueurSans(recherches: Partial<Joueur['recherches']> = {}): Joueur {
  return { recherches: { ...zeroRecherches(), ...recherches } } as Joueur;
}

const proche = (a: number | undefined, b: number, quoi: string): void => assert.ok(a !== undefined && Math.abs(a - b) < 1e-9, `${quoi} : ${a}, attendu ${b}`);

test('garde arcanique : le bouclier du maître gagne 10 % par niveau de Maîtrise des arcanes, pas celui des autres', () => {
  const sans = groupesCombat(joueurSans(), { maitreMagicien: 1, envouteur: 1, cuirasse: 1 });
  const avec = groupesCombat(joueurSans({ arcanes: 5 }), { maitreMagicien: 1, envouteur: 1, cuirasse: 1 });
  proche(avec[0].bouclier, VAISSEAUX.maitreMagicien.bouclier * (1 + MAGIE.gardeParNiveau * 5), 'bouclier du maître');
  assert.equal(sans[0].bouclier, VAISSEAUX.maitreMagicien.bouclier);
  assert.equal(avec[1].bouclier, sans[1].bouclier);
  assert.equal(avec[2].bouclier, sans[2].bouclier);
});

test('aura : avec un maître pour dix lanceurs, les sorts du camp gagnent 3 % par niveau', () => {
  const attaquant = groupesCombat(joueurSans(), { cuirasse: 10 });
  const j = joueurSans({ arcanes: 5 });
  // 10 illusionnistes au niveau 5 : 15 leurres ; avec un maître, ×1,15 : 17.
  const sans = combattre(attaquant, groupesCombat(j, { cuirasse: 10, illusionniste: 10 }), 1, undefined, { defenseur: { arcanes: 5 } });
  assert.equal(sans.magie.leurres?.defenseur, 15);
  assert.equal(sans.magie.aura, undefined);
  const avec = combattre(attaquant, groupesCombat(j, { cuirasse: 10, illusionniste: 10, maitreMagicien: 1 }), 1, undefined, { defenseur: { arcanes: 5 } });
  assert.equal(avec.magie.leurres?.defenseur, 17);
  assert.equal(avec.magie.aura?.attaquant, 0);
  proche(avec.magie.aura?.defenseur, MAGIE.auraParNiveau * 5, 'aura du défenseur');
});

test('aura : avec moins de maîtres, la part correspondante ; sans lanceur ou sans arcanes, rien', () => {
  const attaquant = groupesCombat(joueurSans(), { cuirasse: 10 });
  const j = joueurSans({ arcanes: 10 });
  const moitie = combattre(attaquant, groupesCombat(j, { illusionniste: 20, maitreMagicien: 1 }), 1, undefined, { defenseur: { arcanes: 10 } });
  proche(moitie.magie.aura?.defenseur, (MAGIE.auraParNiveau * 10) / 2, 'un maître pour vingt');
  const comble = combattre(attaquant, groupesCombat(j, { illusionniste: 20, maitreMagicien: 50 }), 1, undefined, { defenseur: { arcanes: 10 } });
  proche(comble.magie.aura?.defenseur, MAGIE.auraParNiveau * 10, 'des maîtres en trop');
  const seuls = combattre(attaquant, groupesCombat(j, { cuirasse: 10, maitreMagicien: 5 }), 1, undefined, { defenseur: { arcanes: 10 } });
  assert.equal(seuls.magie.aura, undefined, 'des maîtres sans lanceur');
  const novice = combattre(attaquant, groupesCombat(joueurSans(), { illusionniste: 10, maitreMagicien: 1 }), 1);
  assert.equal(novice.magie.aura, undefined, 'sans Maîtrise des arcanes');
});

test('aura : elle amplifie l’égide et les sorts d’avant combat', () => {
  const j = joueurSans({ arcanes: 10 });
  const niveaux = { attaquant: { arcanes: 10 } };
  const cible = groupesCombat(joueurSans(), { chasseur: 5000 });
  // Égide : 350 par mage, ×2 au niveau 10, ×1,3 avec l'aura.
  const egide = combattre(groupesCombat(j, { cuirasse: 10, mageDefensif: 10, maitreMagicien: 1 }), cible, 1, undefined, niveaux);
  proche(egide.magie.egide?.attaquant, 10 * VAISSEAUX.mageDefensif.egide! * 2 * 1.3, 'égide');
  // 100 envoûteurs au niveau 10 : 200 unités retournées ; avec dix maîtres, 260.
  const voles = (v: Vaisseaux): number => combattre(groupesCombat(j, v), cible, 1, new Rng(7), niveaux).magie.conversions.reduce((s, c) => s + c.nb, 0);
  assert.equal(voles({ cargo: 100, envouteur: 100 }), 200);
  assert.equal(voles({ cargo: 100, envouteur: 100, maitreMagicien: 10 }), 260);
});

test('aura : le simulateur la compte', () => {
  const tech = (arcanes: number): TechCombat => ({ armement: 0, bouclier: 0, blindage: 0, entrainementMystique: 0, arcanes, soutes: 0, cryptographie: 0 });
  const r = simulerCombat({
    attaquant: { tech: tech(10), vaisseaux: { cargo: 100, envouteur: 100, maitreMagicien: 10 }, hackers: 0, munitions: false },
    defenseur: { tech: tech(0), vaisseaux: { chasseur: 5000 }, defenses: {}, dome: 0, ressources: res(), hackers: 0 },
    simulations: 1,
  });
  proche(r.deroules[0]?.magie.aura?.attaquant, MAGIE.auraParNiveau * 10, 'aura du déroulé');
});

test('bots : des maîtres embarquent pour les lanceurs de l’envoi, la moitié de ceux de la planète au plus', () => {
  // 30 lanceurs : trois maîtres ; il en reste sept sur dix à la tour.
  const envoi: Vaisseaux = { cargo: 50, mageOffensif: 20, envouteur: 10 };
  embarquerMaitres(envoi, { cargo: 50, mageOffensif: 20, envouteur: 10, maitreMagicien: 10 }, 0, 0, 10);
  assert.equal(envoi.maitreMagicien, 3);
  // Peu de maîtres : la moitié au plus.
  const court: Vaisseaux = { cargo: 50, mageOffensif: 200 };
  embarquerMaitres(court, { cargo: 50, mageOffensif: 200, maitreMagicien: 6 }, 0, 0, 10);
  assert.equal(court.maitreMagicien, 3);
  // Sans lanceur dans l'envoi, sans Maîtrise des arcanes, ou quand le butin prend toute la soute : aucun.
  const sansLanceur: Vaisseaux = { cargo: 50, infanterie: 100 };
  embarquerMaitres(sansLanceur, { cargo: 50, maitreMagicien: 10 }, 0, 0, 10);
  assert.equal(sansLanceur.maitreMagicien, undefined);
  const novice: Vaisseaux = { cargo: 50, envouteur: 10 };
  embarquerMaitres(novice, { cargo: 50, envouteur: 10, maitreMagicien: 10 }, 0, 0, 0);
  assert.equal(novice.maitreMagicien, undefined);
  const plein: Vaisseaux = { chasseur: 50, envouteur: 10 };
  embarquerMaitres(plein, { chasseur: 50, envouteur: 10, maitreMagicien: 10 }, 1e9, 0, 10);
  assert.equal(plein.maitreMagicien, undefined);
});
