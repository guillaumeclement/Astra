import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/aleatoire.ts';
import { combattre, groupesCombat, type GroupeCombat } from '../src/combat.ts';
import { zeroRecherches } from '../src/economie.ts';
import { VAISSEAUX } from '../src/contenu.ts';
import type { Joueur } from '../src/types.ts';

const chasseurs = (nb: number): GroupeCombat => ({ unite: 'chasseur', estDefense: false, nb, attaque: 45, bouclier: 12, coque: 370 });
const cuirasses = (nb: number): GroupeCombat => ({ unite: 'cuirasse', estDefense: false, nb, attaque: 900, bouclier: 220, coque: 6000 });

test('une flotte très supérieure gagne et perd peu', () => {
  const r = combattre([chasseurs(1000)], [chasseurs(20)]);
  assert.equal(r.vainqueur, 'attaquant');
  assert.equal(r.defenseur[0].nb, 0);
  assert.ok(r.attaquant[0].nb > 980);
});

test('un dôme arrête les petits raids, pas une grosse flotte', () => {
  // 20 chasseurs tirent 900 par round : un dôme de 2500 arrête tout.
  const petit = combattre([chasseurs(20)], [chasseurs(5)], 6, undefined, {}, 2500);
  assert.equal(petit.defenseur[0].nb, 5);
  assert.equal(petit.vainqueur, 'nul');
  // Tout ce qui est tiré est absorbé (un peu moins que 20 × 45 × 6 : la riposte abat quelques chasseurs).
  assert.ok(petit.absorbeDome > 0.9 * 20 * 45 * 6 && petit.absorbeDome <= 20 * 45 * 6);
  // 1000 chasseurs (45 000 par round) : le même dôme ne retient qu'une petite part.
  const gros = combattre([chasseurs(1000)], [chasseurs(200)], 6, undefined, {}, 2500);
  assert.equal(gros.vainqueur, 'attaquant');
  assert.ok(gros.absorbeDome > 0 && gros.absorbeDome <= 2500 * gros.rounds);
  // Sans dôme, rien n'est absorbé.
  assert.equal(combattre([chasseurs(20)], [chasseurs(5)]).absorbeDome, 0);
});

test('aucun défenseur : victoire immédiate, sans round', () => {
  const r = combattre([chasseurs(5)], []);
  assert.equal(r.vainqueur, 'attaquant');
  assert.equal(r.rounds, 0);
});

test('des tirs trop faibles ricochent sur un bouclier massif', () => {
  const faible: GroupeCombat = { unite: 'navette', estDefense: false, nb: 50, attaque: 1, bouclier: 8, coque: 340 };
  const r = combattre([faible], [cuirasses(1)]);
  assert.equal(r.defenseur[0].nb, 1);
});

test('match nul si les deux camps survivent aux 6 rounds', () => {
  const r = combattre([cuirasses(10)], [cuirasses(10)]);
  assert.equal(r.vainqueur, 'nul');
  assert.equal(r.rounds, 6);
});

test('le tir rapide multiplie les tirs contre les cibles visées', () => {
  const sondes = (nb: number): GroupeCombat => ({ unite: 'sonde', estDefense: false, nb, attaque: 0, bouclier: 0, coque: 90 });
  const sansTR = combattre([chasseurs(10)], [sondes(1000)], 1);
  const avecTR = combattre([{ ...chasseurs(10), tirRapide: { sonde: 4 } }], [sondes(1000)], 1);
  // 10 chasseurs (45 dégâts) contre des sondes de 90 de coque : 450 dégâts → 5 sondes par round,
  // quatre fois plus avec un tir rapide de 4.
  const pertes = (r: ReturnType<typeof combattre>) => r.defenseur[0].initial - r.defenseur[0].nb;
  assert.equal(pertes(sansTR), 5);
  assert.equal(pertes(avecTR), 20);
});

test('contre une flotte mixte, le tir rapide se dilue', () => {
  // Moitié de cibles visées (×4), moitié non : 1 / (0,5/4 + 0,5/1) = 1,6 tir par chasseur,
  // répartis à parts égales. 100 chasseurs → 160 tirs → 80 destructions de chaque côté.
  const cible = (unite: 'sonde' | 'navette'): GroupeCombat => ({ unite, estDefense: false, nb: 500, attaque: 0, bouclier: 0, coque: 1 });
  const r = combattre([{ ...chasseurs(100), attaque: 1, tirRapide: { sonde: 4 } }], [cible('sonde'), cible('navette')], 1);
  assert.deepEqual(
    r.defenseur.map((g) => g.initial - g.nb),
    [80, 80],
  );
});

// ── Magie ──

const mage = (unite: 'envouteur' | 'exorciste' | 'kamikaze', nb: number): GroupeCombat => ({
  unite,
  estDefense: false,
  nb,
  attaque: 0,
  bouclier: 5,
  coque: 80,
  sort: unite === 'envouteur' ? 'envoutement' : unite === 'exorciste' ? 'exorcisme' : 'kamikaze',
});
const leviathan = (nb: number): GroupeCombat => ({ ...cuirasses(nb), unite: 'leviathan', immuniseMagie: true });
const tourelles = (nb: number): GroupeCombat => ({ unite: 'tourelle', estDefense: true, nb, attaque: 75, bouclier: 20, coque: 210 });

test('chaque envoûteur fait passer une unité mobile adverse dans son camp', () => {
  const r = combattre([mage('envouteur', 3), chasseurs(10)], [cuirasses(2), tourelles(5)], 0, new Rng(1));
  assert.equal(r.magie.conversions.reduce((s, c) => s + c.nb, 0), 2, 'seuls les 2 cuirassés sont convertibles (pas les défenses)');
  assert.equal(r.defenseur.find((g) => g.unite === 'cuirasse')!.nb, 0);
  const gagnes = r.attaquant.filter((g) => g.converti);
  assert.deepEqual(gagnes.map((g) => [g.unite, g.nb]), [['cuirasse', 2]]);
});

test('les exorcistes annulent autant d’envoûteurs adverses', () => {
  const r = combattre([mage('envouteur', 3)], [mage('exorciste', 2), chasseurs(10)], 0, new Rng(1));
  assert.deepEqual(r.magie.exorcismes, { attaquant: 0, defenseur: 2 });
  assert.equal(r.magie.conversions.reduce((s, c) => s + c.nb, 0), 1);
});

test('les exorcistes bloquent d’abord les mages kamikazes, puis les envoûteurs', () => {
  const r = combattre([mage('kamikaze', 3), mage('envouteur', 4)], [mage('exorciste', 5), chasseurs(50)], 0, new Rng(1));
  assert.deepEqual(r.magie.kamikazesExorcises, { attaquant: 3, defenseur: 0 });
  assert.equal(r.magie.exorcismes.defenseur, 2, 'les 2 exorcistes restants annulent 2 envoûteurs');
  assert.equal(r.magie.kamikazes.length, 0, 'aucun kamikaze n’a frappé');
  assert.equal(r.magie.conversions.reduce((s, c) => s + c.nb, 0), 2);
  assert.equal(r.attaquant.find((g) => g.unite === 'kamikaze')!.nb, 3, 'bloqués, ils ne se sont pas sacrifiés');
});

test('les kamikazes détruisent des unités au hasard, jamais le léviathan ni les unités magiques, et seuls ceux qui frappent disparaissent', () => {
  const r = combattre([mage('kamikaze', 50)], [leviathan(1), mage('exorciste', 5), tourelles(10)], 0, new Rng(3));
  assert.equal(r.defenseur.find((g) => g.unite === 'leviathan')!.nb, 1);
  assert.equal(r.defenseur.find((g) => g.unite === 'exorciste')!.nb, 5);
  assert.equal(r.defenseur.find((g) => g.unite === 'tourelle')!.nb, 0, 'les défenses peuvent être détruites');
  // 5 bloqués par les exorcistes, 10 sacrifiés pour les 10 tourelles, 35 sans cible : 40 survivent.
  assert.equal(r.attaquant[0].nb, 40);
  assert.deepEqual(r.magie.kamikazes, [{ unite: 'tourelle', nb: 10, par: 'attaquant' }]);
});

test('avec la Maîtrise des arcanes, il faut moins de kamikazes pour vider la cible', () => {
  // Arcanes 10 : deux effets par kamikaze ; 8 suffisent pour 16 tourelles.
  const r = combattre([mage('kamikaze', 20)], [tourelles(16)], 0, new Rng(5), { attaquant: { arcanes: 10 } });
  assert.equal(r.defenseur[0].nb, 0);
  assert.equal(r.attaquant[0].nb, 12);
});

const pretres = (nb: number): GroupeCombat => ({ unite: 'technoPretre', estDefense: false, nb, attaque: 12, bouclier: 2, coque: 60, sort: 'martyre' });
const maitres = (nb: number): GroupeCombat => ({ unite: 'maitreMagicien', estDefense: false, nb, attaque: 320, bouclier: 200, coque: 250, immuniseMagie: true });

test('chaque techno-prêtre tué emporte une unité adverse, jamais une unité magique ni le léviathan', () => {
  // Au premier round, 21 tirs lourds tuent les 20 techno-prêtres : 20 cibles à emporter, et seuls les cuirassés sont vulnérables.
  const r = combattre([pretres(20)], [cuirasses(20), leviathan(1), mage('exorciste', 5), maitres(3)], 6, new Rng(2));
  assert.equal(r.attaquant[0].nb, 0);
  assert.equal(r.defenseur.find((g) => g.unite === 'cuirasse')!.nb, 0);
  assert.equal(r.defenseur.find((g) => g.unite === 'leviathan')!.nb, 1);
  assert.equal(r.defenseur.find((g) => g.unite === 'exorciste')!.nb, 5);
  assert.equal(r.defenseur.find((g) => g.unite === 'maitreMagicien')!.nb, 3);
  assert.deepEqual(r.magie.martyrs, [{ unite: 'cuirasse', nb: 20, par: 'attaquant' }]);
});

test('en défense aussi : une unité adverse par techno-prêtre tombé', () => {
  const r = combattre([cuirasses(10)], [pretres(10), tourelles(10)], 1, new Rng(1));
  const emportes = (r.magie.martyrs ?? []).reduce((s, x) => s + x.nb, 0);
  const tombes = 10 - r.defenseur.find((g) => g.unite === 'technoPretre')!.nb;
  assert.ok(tombes > 0);
  assert.equal(emportes, tombes, 'un par techno-prêtre tombé');
  assert.ok((r.magie.martyrs ?? []).every((x) => x.par === 'defenseur'));
});

test('un combat avec des techno-prêtres demande un générateur aléatoire', () => {
  assert.throws(() => combattre([pretres(5)], [chasseurs(5)]));
});

test('le léviathan ne peut pas être envoûté', () => {
  const r = combattre([mage('envouteur', 5)], [leviathan(1)], 0, new Rng(1));
  assert.equal(r.magie.conversions.length, 0);
});

test('les sorts tirent au hasard en proportion des effectifs : le menu fretin protège les gros', () => {
  let cuirassesVoles = 0;
  for (let graine = 1; graine <= 200; graine++) {
    const r = combattre([mage('envouteur', 1)], [cuirasses(1), chasseurs(99)], 0, new Rng(graine));
    cuirassesVoles += r.magie.conversions.filter((c) => c.unite === 'cuirasse').length;
  }
  assert.ok(cuirassesVoles < 10, `un cuirassé noyé parmi 99 chasseurs est rarement volé (${cuirassesVoles}/200)`);
});

// ── Recherches mystiques ──

const niv = (arcanes: number) => ({ arcanes });
const convertis = (r: ReturnType<typeof combattre>): number => r.magie.conversions.reduce((s, c) => s + c.nb, 0);

test('la Maîtrise des arcanes multiplie les effets des sorts', () => {
  const sans = combattre([mage('envouteur', 10)], [chasseurs(100)], 0, new Rng(1));
  const avec = combattre([mage('envouteur', 10)], [chasseurs(100)], 0, new Rng(1), { attaquant: niv(10) });
  assert.equal(convertis(sans), 10);
  assert.equal(convertis(avec), 20, 'niveau 10 : +100 %');
  const kamikazes = combattre([mage('kamikaze', 10)], [chasseurs(100)], 0, new Rng(1), { attaquant: niv(5) });
  assert.equal(kamikazes.magie.kamikazes.reduce((s, k) => s + k.nb, 0), 15);
  const exorcistes = combattre([mage('envouteur', 10)], [mage('exorciste', 2), chasseurs(100)], 0, new Rng(1), { defenseur: niv(10) });
  assert.equal(exorcistes.magie.exorcismes.defenseur, 4, 'chaque exorciste annule deux envoûteurs');
});

test('des effets fractionnaires sont tirés au sort, en moyenne justes', () => {
  let total = 0;
  for (let graine = 1; graine <= 400; graine++) {
    total += convertis(combattre([mage('envouteur', 1)], [chasseurs(100)], 0, new Rng(graine), { attaquant: niv(3) }));
  }
  assert.ok(Math.abs(total / 400 - 1.3) < 0.08, `1,3 conversion en moyenne (${total / 400})`);
});

test('une nuée de petits boucliers n’absorbe que pour les unités réellement touchées', () => {
  const nuee: GroupeCombat = { unite: 'infanterie', estDefense: false, nb: 10_000, attaque: 0, bouclier: 2, coque: 60 };
  const croiseurs: GroupeCombat = { unite: 'croiseur', estDefense: false, nb: 10, attaque: 380, bouclier: 60, coque: 2600 };
  const r = combattre([croiseurs], [nuee], 1);
  // 10 tirs touchent 10 fantassins : 20 absorbés sur 3 800, soit 63 fantassins détruits.
  assert.equal(10_000 - r.defenseur[0].nb, 63);
});

test('le coût ne dépend pas du nombre de vaisseaux', () => {
  const debut = performance.now();
  combattre([chasseurs(5_000_000), cuirasses(200_000)], [chasseurs(3_000_000), cuirasses(400_000)]);
  assert.ok(performance.now() - debut < 50);
});

// ── Sorts de combat : mage offensif, mage défensif, invocateur ──

const joueurSans = (recherches: Partial<Record<string, number>> = {}) => ({ recherches: { ...zeroRecherches(), ...recherches } }) as unknown as Joueur;

test('la déflagration passe les boucliers, touche le léviathan et les unités magiques, et suit la Maîtrise des arcanes', () => {
  // Un tir ordinaire de 150 ricocherait sur le bouclier du léviathan (42 000) : le sort porte en entier, et
  // ronge sa coque énorme au maximum (× 2).
  const r = combattre(groupesCombat(joueurSans(), { mageOffensif: 10 }), groupesCombat(joueurSans(), { leviathan: 1 }), 1);
  assert.deepEqual(r.magie.degatsMagiques, { attaquant: 3000, defenseur: 0 });
  // Maîtrise des arcanes 5 : +50 % de dégâts.
  const fort = combattre(groupesCombat(joueurSans({ arcanes: 5 }), { mageOffensif: 10 }), groupesCombat(joueurSans(), { leviathan: 1 }), 1);
  assert.equal(fort.magie.degatsMagiques?.attaquant, 4500);
  // Un cuirassé (coque 6 000) : × √(6 000 / 1 500) = × 2 ; une batterie plasma (7 000), comme toute défense : × 1.
  const cuirasse = combattre(groupesCombat(joueurSans(), { mageOffensif: 10 }), groupesCombat(joueurSans(), { cuirasse: 1 }), 1);
  assert.equal(cuirasse.magie.degatsMagiques?.attaquant, 3000);
  const plasma = combattre(groupesCombat(joueurSans(), { mageOffensif: 10 }), groupesCombat(joueurSans(), {}, { plasma: 1 }), 1);
  assert.equal(plasma.magie.degatsMagiques?.attaquant, 1500);
  // Les exorcistes n'y font rien, et les maîtres magiciens (insensibles aux autres sorts) sont touchés.
  const protege = combattre(
    groupesCombat(joueurSans(), { mageOffensif: 10 }),
    groupesCombat(joueurSans(), { maitreMagicien: 20, exorciste: 20 }),
    1,
    new Rng(1),
  );
  assert.equal(protege.magie.degatsMagiques?.attaquant, 1500);
  assert.ok(protege.defenseur.find((g) => g.unite === 'maitreMagicien')!.nb < 20 || protege.defenseur.find((g) => g.unite === 'exorciste')!.nb < 20);
});

test("l'égide est un dôme mobile : chaque mage défensif absorbe sa part des tirs visant son camp, gros ou petits", () => {
  const egide = VAISSEAUX.mageDefensif.egide!;
  // Un cuirassé tire 900 par coup : six mages arrêtent tout, alors qu'un bouclier par unité n'y pouvait rien.
  const avec = combattre(groupesCombat(joueurSans(), { cuirasse: 1 }), groupesCombat(joueurSans(), { chasseur: 10, mageDefensif: 6 }), 1);
  assert.equal(avec.magie.egide?.defenseur, 6 * egide);
  assert.equal(avec.magie.absorbeEgide?.defenseur, 900);
  assert.equal(avec.defenseur.find((g) => g.unite === 'chasseur')!.nb, 10);
  const sans = combattre(groupesCombat(joueurSans(), { cuirasse: 1 }), groupesCombat(joueurSans(), { chasseur: 10 }), 1);
  assert.ok(sans.defenseur[0].nb < 10);
  // Au-delà de sa capacité, le reste passe ; la Maîtrise des arcanes la renforce (+10 % par niveau).
  const juste = combattre(groupesCombat(joueurSans(), { cuirasse: 10 }), groupesCombat(joueurSans({ arcanes: 4 }), { chasseur: 100, mageDefensif: 10 }), 1);
  assert.ok(Math.abs(juste.magie.egide!.defenseur - 10 * egide * 1.4) < 1e-9);
  assert.ok(Math.abs(juste.magie.absorbeEgide!.defenseur - 10 * egide * 1.4) < 1e-9);
});

test("seule l'égide arrête la déflagration", () => {
  // 4 sorts de 150 (600) contre l'égide de 10 mages défensifs (3 500 par round) : tout est arrêté.
  const r = combattre(groupesCombat(joueurSans(), { mageOffensif: 4 }), groupesCombat(joueurSans(), { mageDefensif: 10 }), 1);
  assert.equal(r.magie.degatsMagiques?.attaquant, 0);
  assert.equal(r.magie.absorbeEgide?.defenseur, 600);
  assert.equal(r.defenseur[0].nb, 10);
});

test("l'attaque des invocateurs croît avec leur nombre", () => {
  const multiplicateur = (n: number): number =>
    combattre(groupesCombat(joueurSans(), { invocateur: n }), groupesCombat(joueurSans(), { cuirasse: 1 }), 1).magie.invocation!.attaquant;
  assert.equal(multiplicateur(1), 1);
  assert.equal(multiplicateur(10), 2);
  assert.ok(Math.abs(multiplicateur(1000) - 4) < 1e-9);
  // La Maîtrise des arcanes grossit le bonus de nombre : +50 % au niveau 5.
  const arcanes5 = combattre(groupesCombat(joueurSans({ arcanes: 5 }), { invocateur: 10 }), groupesCombat(joueurSans(), { cuirasse: 1 }), 1);
  assert.equal(arcanes5.magie.invocation?.attaquant, 2.5);
  // 1 000 invocateurs (10 d'attaque, ×4) tirent 40 000 par round sur un cuirassé : il absorbe 220 au plus, et tombe.
  const r = combattre(groupesCombat(joueurSans(), { invocateur: 1000 }), groupesCombat(joueurSans(), { cuirasse: 6 }), 1);
  assert.equal(r.defenseur[0].nb, 6 - Math.floor((40_000 - 6 * 220) / 6000));
});

test('les sorts de combat sont déterministes : le simulateur ne les tire pas au sort', () => {
  const a = combattre(groupesCombat(joueurSans(), { mageOffensif: 50, invocateur: 300 }), groupesCombat(joueurSans(), { croiseur: 20, mageDefensif: 30 }));
  const b = combattre(groupesCombat(joueurSans(), { mageOffensif: 50, invocateur: 300 }), groupesCombat(joueurSans(), { croiseur: 20, mageDefensif: 30 }));
  assert.deepEqual(a, b);
});
