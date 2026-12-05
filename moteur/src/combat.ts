/**
 * Combat agrégé par type d'unité, précédé d'une phase de magie.
 *
 * Magie (avant le premier round), dans cet ordre :
 *   1. chaque exorciste annule le sort d'un mage kamikaze adverse, à défaut
 *      celui d'un envoûteur (un kamikaze bloqué ne se sacrifie pas) ;
 *   2. chaque envoûteur restant fait passer dans son camp une unité mobile
 *      adverse tirée au hasard (en proportion des effectifs) ; elle combat
 *      alors pour lui et lui reste acquise ;
 *   3. chaque mage kamikaze se sacrifie et détruit une unité adverse tirée au
 *      hasard, défenses comprises. Ils se sacrifient par vagues, juste assez
 *      pour qu'il ne reste plus de cible : les autres restent en vie.
 * Les unités magiques et les unités immunisées (léviathan) ne sont jamais
 * visées. Les deux camps lancent leurs sorts simultanément.
 *
 * Martyre (à la fin de chaque round) : chaque techno-prêtre tué pendant le
 * round détruit une unité adverse tirée au hasard, défenses comprises (jamais
 * une unité magique ni une unité immunisée). Les deux camps en même temps.
 *
 * La Maîtrise des arcanes multiplie le nombre d'effets de chaque sort (voir
 * MAGIE dans contenu.ts). Les fractions sont tirées au sort : 1,3 effet = 1,
 * plus 1 avec 30 % de chances.
 *
 * Sorts de combat (à chaque round, sans tirage ni exorcistes), voir
 * `Sort` dans contenu.ts :
 *   - égide : les mages défensifs vivants en début de round ajoutent leur
 *     bouclier, partagé entre toutes les unités de leur camp ;
 *   - invocation : l'attaque des invocateurs croît avec leur nombre en début
 *     de round ;
 *   - déflagration : les dégâts des mages offensifs sont répartis comme des
 *     tirs sur toutes les unités adverses, unités magiques et léviathan
 *     compris. Ils ignorent les boucliers ; les dômes du défenseur et l'égide
 *     adverse les arrêtent.
 *
 * Illusion (après les sorts d'avant combat) : chaque illusionniste crée ses
 * leurres. Ils comptent comme des unités dans la répartition des tirs et des
 * déflagrations, et disparaissent au premier reçu. Ils ne tirent pas, aucun
 * sort ne les vise, et ils ne comptent pas pour tenir le terrain. Les défenses
 * ne s'y trompent pas : leurs tirs ne visent que de vraies unités (percer une
 * défense doit coûter plus que sa valeur).
 *
 * Aura des maîtres (4 décembre 2026) : au début du combat, les maîtres magiciens de chaque camp amplifient
 * tous ses sorts, ceux d'avant combat comme ceux des rounds, selon sa Maîtrise des arcanes et le nombre de
 * maîtres par lanceur de sorts (voir `aura` et MAGIE dans contenu.ts). Le facteur vaut pour tout le combat,
 * même si les maîtres tombent.
 *
 * À bord (4 décembre 2026) : les siphonneurs d'une flotte restent dans les soutes. Ni tir ni sort ne les vise,
 * ils ne tiennent pas le terrain, et il en reste à la fin la part des soutes que leur flotte a gardée (sans
 * soute au départ : la part de ses autres unités). L'attaquant est toujours une flotte ; le défenseur ne l'est
 * que dans une interception (`enVol` de `groupesCombat`). En position sur une planète, ils sont visés comme
 * les autres.
 *
 * Rounds : les tirs d'un groupe sont répartis sur les groupes adverses au
 * prorata de leur effectif (l'espérance d'un ciblage aléatoire), avec le tir
 * rapide. Les boucliers absorbent jusqu'à `bouclier` par unité touchée et par
 * round (au plus une unité par tir) ; le reste s'accumule en dégâts de coque
 * et détruit des unités entières.
 * Coût : O(groupes²) par round, quel que soit le nombre d'unités.
 */
import type { Rng } from './aleatoire.ts';
import { DEFENSES, MAGIE, REGLES, VAISSEAUX, type IdUnite, type Sort } from './contenu.ts';
import { coqueUnite, entrees } from './economie.ts';
import type { Camp, Defenses, JournalMagie, Joueur, Vaisseaux } from './types.ts';

/** Niveaux des recherches mystiques d'un camp qui comptent pendant la phase de magie. */
export interface NiveauxMagie {
  arcanes: number;
  /** Aura des maîtres du camp, multiplicateur de ses sorts : posée par `combattre` au début du combat. */
  aura?: number;
}

export function niveauxMagie(j: Joueur): NiveauxMagie {
  return { arcanes: j.recherches.arcanes };
}

export interface GroupeCombat {
  unite: IdUnite;
  estDefense: boolean;
  nb: number;
  attaque: number;
  bouclier: number;
  coque: number;
  tirRapide?: Partial<Record<IdUnite, number>>;
  sort?: Sort;
  immuniseMagie?: boolean;
  /** Soute de l'unité : elle porte les siphonneurs restés à bord. */
  soute?: number;
  /** Resté à bord (siphonneur d'une flotte) : hors du combat, perdu avec les soutes de son camp. */
  aBord?: boolean;
  /** Déflagration : dégâts magiques par mage et par round, technologies comprises. */
  degatsMagiques?: number;
  /** Déflagration : contre un vaisseau plus gros que `coqueReference`, dégâts × √(coque / référence), au plus × `rongeMax`. */
  coqueReference?: number;
  rongeMax?: number;
  /** Égide : dégâts absorbés par mage et par round pour son camp, Maîtrise des arcanes comprise. */
  egide?: number;
  /** Invocation : gain d'attaque par décade d'invocateurs, Maîtrise des arcanes comprise. */
  invocation?: number;
  /** Illusion : leurres créés par illusionniste, Maîtrise des arcanes comprise. */
  leurres?: number;
  /** Maître magicien : son aura amplifie les sorts de son camp. */
  aura?: true;
}

export interface GroupeApresCombat extends GroupeCombat {
  initial: number;
  /** Unités passées à l'adversaire par envoûtement. */
  perduesParMagie: number;
  /** Groupe gagné par envoûtement (unités venues de l'autre camp). */
  converti: boolean;
}

export interface ResultatCombat {
  vainqueur: Camp | 'nul';
  rounds: number;
  attaquant: GroupeApresCombat[];
  defenseur: GroupeApresCombat[];
  magie: JournalMagie;
  /** Dégâts absorbés par les dômes de bouclier du défenseur, tous rounds confondus. */
  absorbeDome: number;
}

interface EtatGroupe extends GroupeApresCombat {
  degats: number;
  /** Les leurres d'un camp : un groupe à part, retiré du résultat. `degats` y compte les tirs reçus. */
  leurre?: true;
}

/** Effectif d'un groupe à une étape du combat. */
export interface EffectifCombat {
  unite: IdUnite;
  nb: number;
  estDefense: boolean;
  /** Unités gagnées par envoûtement. */
  converti: boolean;
}

/** Une étape du déroulé d'un combat (simulateur) : les effectifs des deux camps juste après. */
export interface EtapeCombat {
  etape: 'initial' | 'envoutements' | 'kamikazes' | 'leurres' | 'round' | 'martyrs' | 'final';
  round?: number;
  attaquant: EffectifCombat[];
  defenseur: EffectifCombat[];
  /** Dégâts arrêtés par les dômes du défenseur pendant ce round. */
  dome?: number;
  /** Leurres qui restent à chaque camp (absent sans illusionniste). */
  leurres?: Record<Camp, number>;
}

function photo(etape: EtapeCombat['etape'], A: readonly EtatGroupe[], D: readonly EtatGroupe[], extra: Partial<EtapeCombat> = {}): EtapeCombat {
  const effectifs = (gs: readonly EtatGroupe[]): EffectifCombat[] =>
    gs.filter((g) => !g.leurre).map((g) => ({ unite: g.unite, nb: g.nb, estDefense: g.estDefense, converti: g.converti }));
  const leurres = { attaquant: leurresRestants(A), defenseur: leurresRestants(D) };
  return { etape, attaquant: effectifs(A), defenseur: effectifs(D), ...(leurres.attaquant + leurres.defenseur > 0 ? { leurres } : {}), ...extra };
}

function leurresRestants(gs: readonly EtatGroupe[]): number {
  let n = 0;
  for (const g of gs) if (g.leurre) n += g.nb;
  return n;
}

/**
 * Groupes de combat d'un joueur, technologies comprises. L'Entraînement
 * mystique s'ajoute à l'armement et au blindage des unités au sol.
 * `bonusAttaque` : munitions à l'uranium (+20 % par exemple), pour ce combat.
 * Déflagration : la Maîtrise des arcanes y tient le rôle de l'Armement, avec
 * l'Entraînement mystique comme pour toute unité au sol (les munitions n'y
 * font rien). Égide : la Maîtrise des arcanes, comme les Boucliers pour le
 * bouclier. L'invocateur attaque comme un fantassin, Armement compris, et la
 * Maîtrise des arcanes grossit son bonus de nombre. Garde arcanique : elle
 * grossit aussi le bouclier du maître magicien (`MAGIE.gardeParNiveau`).
 */
export function groupesCombat(j: Joueur, vaisseaux: Vaisseaux, defenses: Defenses = {}, bonusAttaque = 0, enVol = false): GroupeCombat[] {
  const b = REGLES.bonusParNiveauTech;
  const r = j.recherches;
  const kB = 1 + b * r.bouclier;
  const kArcanes = 1 + MAGIE.puissance * r.arcanes;
  const out: GroupeCombat[] = [];
  const ajouter = (id: IdUnite, nb: number, estDefense: boolean): void => {
    const d = estDefense ? DEFENSES[id as keyof typeof DEFENSES] : VAISSEAUX[id as keyof typeof VAISSEAUX];
    const mystique = !estDefense && VAISSEAUX[id as keyof typeof VAISSEAUX].terrestre ? r.entrainementMystique : 0;
    const g: GroupeCombat = {
      unite: id,
      estDefense,
      nb,
      attaque: d.attaque * (1 + b * (r.armement + mystique)) * (1 + bonusAttaque),
      bouclier: d.bouclier * kB,
      coque: coqueUnite(d) * (1 + b * (r.blindage + mystique)),
      tirRapide: d.tirRapide,
      sort: d.sort,
      immuniseMagie: d.immuniseMagie,
    };
    if (d.degatsMagiques) g.degatsMagiques = d.degatsMagiques * (1 + b * (r.arcanes + mystique));
    if (d.coqueReference) g.coqueReference = d.coqueReference;
    if (d.rongeMax) g.rongeMax = d.rongeMax;
    if (d.egide) g.egide = d.egide * kArcanes;
    if (d.invocation) g.invocation = d.invocation * kArcanes;
    if (d.leurres) g.leurres = d.leurres * kArcanes;
    if (d.aura) {
      g.aura = true;
      g.bouclier *= 1 + MAGIE.gardeParNiveau * r.arcanes;
    }
    const soute = estDefense ? 0 : VAISSEAUX[id as keyof typeof VAISSEAUX].cargo;
    if (soute > 0) g.soute = soute;
    if (enVol && d.sort === 'siphon') g.aBord = true;
    out.push(g);
  };
  for (const [id, nb] of entrees(vaisseaux)) ajouter(id, nb, false);
  for (const [id, nb] of entrees(defenses)) ajouter(id, nb, true);
  return out;
}

/**
 * Estimation rapide de la force d'un camp : √(puissance de feu × endurance).
 * `dome` : absorption par round des dômes de bouclier (elle s'ajoute à l'endurance, à chaque round).
 * Sorts de combat : la déflagration compte comme de l'attaque, l'invocation
 * au nombre d'invocateurs engagés, et l'égide pour la moitié de ce qu'elle
 * peut arrêter en tous les rounds (elle ne protège que les unités touchées).
 * Les leurres n'y comptent pas : ce qu'ils arrêtent dépend de la taille des
 * tirs adverses, que seule une simulation connaît.
 */
export function puissance(j: Joueur, vaisseaux: Vaisseaux, defenses: Defenses = {}, dome = 0): number {
  const groupes = groupesCombat(j, vaisseaux, defenses);
  const decades = decadesInvocateurs(groupes);
  let feu = 0;
  let endurance = dome * REGLES.rounds;
  for (const g of groupes) {
    feu += g.nb * (g.attaque * (1 + (g.invocation ?? 0) * decades) + (g.degatsMagiques ?? 0));
    endurance += g.nb * (g.coque + g.bouclier + ((g.egide ?? 0) * REGLES.rounds) / 2);
  }
  return Math.sqrt(feu * endurance);
}

/** log10 du nombre d'invocateurs d'un camp (0 sans invocateur). */
function decadesInvocateurs(groupes: readonly GroupeCombat[]): number {
  let n = 0;
  for (const g of groupes) if (g.invocation) n += g.nb;
  return n > 0 ? Math.log10(n) : 0;
}

const SANS_MAGIE: NiveauxMagie = { arcanes: 0 };

function preparer(g: GroupeCombat): EtatGroupe {
  return { ...g, initial: g.nb, perduesParMagie: 0, converti: false, degats: 0 };
}

/**
 * Une seule salve sans riposte ni magie (frappe de missiles) : `tireurs`
 * donne, par type de projectile, leur nombre et leurs dégâts. Mêmes règles
 * qu'un round de combat : répartition selon les effectifs, boucliers des
 * unités touchées, dégâts cumulés par groupe.
 */
export function salve(tireurs: readonly { nb: number; attaque: number }[], cibles: readonly GroupeCombat[]): GroupeApresCombat[] {
  const C = cibles.map(preparer);
  encaisser(C, tirsSur(tireurs, C));
  return C;
}

/**
 * `rng` n'est nécessaire que si un camp aligne des unités magiques (tirages au
 * hasard des cibles) ; sans magie, le combat est entièrement déterministe.
 * `niveaux` : recherches mystiques de chaque camp (aucune par défaut).
 * `dome` : absorption par round des dômes de bouclier du défenseur (voir DOME).
 * `deroule` : s'il est fourni, reçoit les effectifs après chaque étape (simulateur).
 */
export function combattre(
  attaquant: readonly GroupeCombat[],
  defenseur: readonly GroupeCombat[],
  rounds: number = REGLES.rounds,
  rng?: Rng,
  niveaux: Partial<Record<Camp, NiveauxMagie>> = {},
  dome = 0,
  deroule?: EtapeCombat[],
): ResultatCombat {
  // L'attaquant est une flotte : ses siphonneurs restent à bord.
  const A: EtatGroupe[] = attaquant.map((g) => preparer(g.sort === 'siphon' ? { ...g, aBord: true } : g));
  const D: EtatGroupe[] = defenseur.map(preparer);
  // Aura des maîtres : fixée ici, sur les effectifs engagés, pour tous les sorts du combat.
  const auraA = aura(A, niveaux.attaquant ?? SANS_MAGIE);
  const auraD = aura(D, niveaux.defenseur ?? SANS_MAGIE);
  const nA: NiveauxMagie = { ...(niveaux.attaquant ?? SANS_MAGIE), aura: auraA };
  const nD: NiveauxMagie = { ...(niveaux.defenseur ?? SANS_MAGIE), aura: auraD };
  amplifier(A, auraA);
  amplifier(D, auraD);
  deroule?.push(photo('initial', A, D));
  const magie = phaseMagique(A, D, rng, nA, nD, deroule);
  if (auraA > 1 || auraD > 1) magie.aura = { attaquant: auraA - 1, defenseur: auraD - 1 };
  // Illusion : les leurres de chaque camp, créés par les illusionnistes encore là (aucun sort ne les vise).
  const leurres = { attaquant: creerLeurres(A), defenseur: creerLeurres(D) };
  if (leurres.attaquant + leurres.defenseur > 0) {
    magie.leurres = leurres;
    deroule?.push(photo('leurres', A, D));
  }
  const martyrs = compter(A, 'martyre') + compter(D, 'martyre') > 0;
  if (martyrs && !rng) throw new Error('Un combat avec des techno-prêtres nécessite un générateur aléatoire.');

  // Sorts de combat : déterministes, recalculés à chaque round sur les effectifs du moment.
  const tous = [...A, ...D];
  const egides = tous.some((g) => g.egide);
  const invocations = tous.some((g) => g.invocation);
  const deflagrations = tous.some((g) => g.degatsMagiques);

  let n = 0;
  let absorbeDome = 0;
  while (n < rounds && vivants(A) > 0 && vivants(D) > 0) {
    // Tirs simultanés : les deux camps tirent avec leurs effectifs de début de round.
    const egideA = egides ? capaciteEgide(A) : 0;
    const egideD = egides ? capaciteEgide(D) : 0;
    const tireursA = invocations ? avecInvocation(A) : A;
    const tireursD = invocations ? avecInvocation(D) : D;
    if (n === 0) noterSortsDeCombat(magie, A, D, egideA, egideD, tireursA, tireursD);
    const surD = tirsSur(tireursA, D);
    const surA = tirsSur(tireursD, A);
    const sortsSurD = deflagrations ? deflagration(A, D) : null;
    const sortsSurA = deflagrations ? deflagration(D, A) : null;
    const arrete = dome > 0 ? absorber(dome, surD, sortsSurD) : 0;
    absorbeDome += arrete;
    // L'égide, après les dômes : un dôme mobile, que chaque mage défensif vivant alimente.
    const parEgideD = egideD > 0 ? absorber(egideD, surD, sortsSurD) : 0;
    const parEgideA = egideA > 0 ? absorber(egideA, surA, sortsSurA) : 0;
    const pretresA = martyrs ? compter(A, 'martyre') : 0;
    const pretresD = martyrs ? compter(D, 'martyre') : 0;
    const magiquesSurD = encaisser(D, surD, sortsSurD);
    const magiquesSurA = encaisser(A, surA, sortsSurA);
    if (magie.degatsMagiques) {
      magie.degatsMagiques.attaquant += magiquesSurD;
      magie.degatsMagiques.defenseur += magiquesSurA;
    }
    if (magie.absorbeEgide) {
      magie.absorbeEgide.attaquant += parEgideA;
      magie.absorbeEgide.defenseur += parEgideD;
    }
    n++;
    deroule?.push(photo('round', A, D, { round: n, ...(arrete > 0 ? { dome: arrete } : {}) }));
    if (martyrs) {
      const tombesA = pretresA - compter(A, 'martyre');
      const tombesD = pretresD - compter(D, 'martyre');
      martyre(A, D, tombesA, tombesD, rng!, nA, nD, magie);
      if (tombesA + tombesD > 0) deroule?.push(photo('martyrs', A, D, { round: n }));
    }
  }
  const a = vivants(A);
  const d = vivants(D);
  rapatrier(A, d);
  rapatrier(D, a);
  deroule?.push(photo('final', A, D));
  const vainqueur = a > 0 && d === 0 ? 'attaquant' : a === 0 && d > 0 ? 'defenseur' : 'nul';
  if (magie.leurres) magie.leurresTouches = { attaquant: leurres.attaquant - leurresRestants(A), defenseur: leurres.defenseur - leurresRestants(D) };
  // Les leurres ne sont pas des unités : le résultat ne rend que les groupes réels, dans leur ordre.
  return { vainqueur, rounds: n, attaquant: A.filter((g) => !g.leurre), defenseur: D.filter((g) => !g.leurre), magie, absorbeDome };
}

/**
 * Aura des maîtres d'un camp : multiplicateur de ses sorts. `MAGIE.auraParNiveau` par niveau de Maîtrise des
 * arcanes avec un maître pour `MAGIE.lanceursParMaitre` lanceurs de sorts, la part correspondante avec moins.
 * Les siphonneurs restés à bord ne comptent pas parmi les lanceurs.
 */
function aura(gs: readonly EtatGroupe[], niv: NiveauxMagie): number {
  let maitres = 0;
  let lanceurs = 0;
  for (const g of gs) {
    if (g.aBord) continue;
    if (g.aura) maitres += g.nb;
    else if (g.sort) lanceurs += g.nb;
  }
  if (maitres === 0 || lanceurs === 0) return 1;
  return 1 + MAGIE.auraParNiveau * niv.arcanes * Math.min(1, (maitres * MAGIE.lanceursParMaitre) / lanceurs);
}

/** Applique l'aura d'un camp à ses sorts de combat (ceux d'avant combat la reçoivent dans `effets`). */
function amplifier(gs: EtatGroupe[], k: number): void {
  if (k === 1) return;
  for (const g of gs) {
    if (g.degatsMagiques) g.degatsMagiques *= k;
    if (g.egide) g.egide *= k;
    if (g.invocation) g.invocation *= k;
    if (g.leurres) g.leurres *= k;
  }
}

/**
 * Le dôme se recharge à chaque round et arrête les tirs jusqu'à sa capacité,
 * répartis sur toutes les cibles au prorata des dégâts qu'elles devaient subir.
 * Les sorts de déflagration (seconde salve, s'il y en a) partagent la même capacité.
 * Renvoie les dégâts absorbés.
 */
function absorber(capacite: number, salve: Salve, sorts: Salve | null = null): number {
  let total = 0;
  for (const s of [salve, sorts]) if (s) for (const x of s.degats) total += x;
  if (total <= 0) return 0;
  const absorbe = Math.min(total, capacite);
  const reste = 1 - absorbe / total;
  for (const s of [salve, sorts]) {
    if (!s) continue;
    for (let i = 0; i < s.degats.length; i++) {
      s.degats[i] *= reste;
      s.tirs[i] *= reste;
    }
  }
  return absorbe;
}

// ── Sorts de combat ─────────────────────────────────────────────────────────

/**
 * Égide d'un camp ce round : ce qu'elle peut absorber des tirs et des sorts qui le visent, comme un
 * dôme. Chaque mage défensif vivant en début de round y apporte son égide.
 */
function capaciteEgide(gs: readonly EtatGroupe[]): number {
  let capacite = 0;
  for (const g of gs) if (g.egide) capacite += g.nb * g.egide;
  return capacite;
}

/**
 * Ajoute au camp le groupe de ses leurres : autant que ses illusionnistes en créent. Ni attaque ni
 * bouclier ; chacun disparaît au premier tir ou sort reçu (voir `encaisser`). Renvoie leur nombre.
 */
function creerLeurres(gs: EtatGroupe[]): number {
  let n = 0;
  for (const g of gs) if (g.leurres) n += g.nb * g.leurres;
  n = Math.floor(n);
  if (n <= 0) return 0;
  gs.push({ unite: 'illusionniste', estDefense: false, nb: n, attaque: 0, bouclier: 0, coque: 1, immuniseMagie: true, initial: n, perduesParMagie: 0, converti: false, degats: 0, leurre: true });
  return n;
}

/** Unités réelles d'un camp : ni ses leurres ni ses siphonneurs restés à bord ne tiennent le terrain. */
function vivants(groupes: readonly EtatGroupe[]): number {
  let n = 0;
  for (const g of groupes) if (!g.leurre && !g.aBord) n += g.nb;
  return n;
}

/**
 * Les siphonneurs restés à bord partagent le sort des soutes de leur camp : il en reste la part de la capacité
 * de soute encore en vie. Un camp sans soute au départ les perd comme ses autres unités ; seuls, ils sont
 * perdus dès qu'il reste un adversaire (`adversaires`).
 */
function rapatrier(gs: EtatGroupe[], adversaires: number): void {
  if (!gs.some((g) => g.aBord && g.nb > 0)) return;
  let soutesAvant = 0;
  let soutesApres = 0;
  let tetesAvant = 0;
  let tetesApres = 0;
  for (const g of gs) {
    if (g.aBord || g.leurre) continue;
    soutesAvant += g.initial * (g.soute ?? 0);
    soutesApres += g.nb * (g.soute ?? 0);
    tetesAvant += g.initial;
    tetesApres += g.nb;
  }
  const part = soutesAvant > 0 ? soutesApres / soutesAvant : tetesAvant > 0 ? tetesApres / tetesAvant : adversaires > 0 ? 0 : 1;
  for (const g of gs) if (g.aBord) g.nb = Math.round(g.nb * Math.min(1, part));
}

type Tireur = Pick<GroupeCombat, 'nb' | 'attaque' | 'tirRapide'> & { estDefense?: boolean };

/** Les tireurs d'un camp, l'attaque des invocateurs multipliée selon leur nombre en début de round. */
function avecInvocation(gs: readonly EtatGroupe[]): readonly Tireur[] {
  const decades = decadesInvocateurs(gs);
  if (decades === 0) return gs;
  return gs.map((g) => (g.invocation ? { nb: g.nb, attaque: g.attaque * (1 + g.invocation * decades), tirRapide: g.tirRapide, estDefense: g.estDefense } : g));
}

/**
 * Dégâts des mages offensifs du camp `lanceurs` : un sort par mage, réparti
 * sur toutes les unités adverses au prorata de leur effectif, sans exception.
 * Contre un vaisseau dont la coque dépasse la coque de référence du mage, le
 * sort fait × √(coque / référence), plafonné (voir `ronge`).
 */
/**
 * Multiplicateur de la déflagration contre cette cible : elle ronge les grosses coques, × √(coque /
 * référence) entre 1 et `rongeMax`. Pas les défenses : percer une défense doit coûter plus que sa valeur.
 */
function ronge(lanceur: Pick<GroupeCombat, 'coqueReference' | 'rongeMax'>, cible: EtatGroupe): number {
  if (!lanceur.coqueReference || cible.estDefense) return 1;
  return Math.min(lanceur.rongeMax ?? Infinity, Math.max(1, Math.sqrt(cible.coque / lanceur.coqueReference)));
}

function deflagration(lanceurs: readonly EtatGroupe[], cibles: readonly EtatGroupe[]): Salve | null {
  const total = effectif(cibles);
  if (total === 0) return null;
  const degats = cibles.map(() => 0);
  const tirs = cibles.map(() => 0);
  let sorts = 0;
  for (const g of lanceurs) {
    if (!g.degatsMagiques || g.nb === 0) continue;
    sorts += g.nb;
    for (let i = 0; i < cibles.length; i++) {
      const c = cibles[i];
      if (c.nb === 0 || c.aBord) continue;
      // Les sorts tombent au prorata du nombre de cibles ; plus la cible est grosse, plus le sort la ronge.
      const recus = (g.nb * c.nb) / total;
      tirs[i] += recus;
      degats[i] += recus * g.degatsMagiques * ronge(g, c);
    }
  }
  return sorts === 0 ? null : { degats, tirs };
}

/** Au premier round : absorption de l'égide par round et multiplicateur d'attaque des invocateurs, pour le rapport. */
function noterSortsDeCombat(
  journal: JournalMagie,
  A: readonly EtatGroupe[],
  D: readonly EtatGroupe[],
  egideA: number,
  egideD: number,
  tireursA: readonly Tireur[],
  tireursD: readonly Tireur[],
): void {
  if (egideA + egideD > 0) {
    journal.egide = { attaquant: egideA, defenseur: egideD };
    journal.absorbeEgide = { attaquant: 0, defenseur: 0 };
  }
  if ([...A, ...D].some((g) => g.degatsMagiques)) journal.degatsMagiques = { attaquant: 0, defenseur: 0 };
  const multiplicateur = (gs: readonly EtatGroupe[], ts: readonly Tireur[]): number => {
    const i = gs.findIndex((g) => g.invocation && g.nb > 0);
    return i < 0 || gs[i].attaque === 0 ? 0 : ts[i].attaque / gs[i].attaque;
  };
  const invA = multiplicateur(A, tireursA);
  const invD = multiplicateur(D, tireursD);
  if (invA + invD > 0) journal.invocation = { attaquant: invA, defenseur: invD };
}

// ── Magie ───────────────────────────────────────────────────────────────────

function compter(gs: readonly EtatGroupe[], sort: Sort): number {
  let n = 0;
  for (const g of gs) if (g.sort === sort) n += g.nb;
  return n;
}

/** Ni les unités magiques ni les unités immunisées (léviathan) ne sont visées par les kamikazes et les techno-prêtres. */
const vulnerable = (g: EtatGroupe): boolean => !g.sort && !g.immuniseMagie;

/** Nombre d'effets d'un sort lancé par `n` unités, Maîtrise des arcanes et aura des maîtres comprises. */
function effets(n: number, niv: NiveauxMagie, rng: Rng): number {
  return arrondiAleatoire(n * (1 + MAGIE.puissance * niv.arcanes) * (niv.aura ?? 1), rng);
}

/** Les techno-prêtres tombés pendant le round emportent chacun une unité adverse, dans les deux camps à la fois. */
function martyre(A: EtatGroupe[], D: EtatGroupe[], tombesA: number, tombesD: number, rng: Rng, nA: NiveauxMagie, nD: NiveauxMagie, journal: JournalMagie): void {
  if (tombesA + tombesD === 0) return;
  const tuesParA = tirer(D, effets(tombesA, nA, rng), vulnerable, rng);
  const tuesParD = tirer(A, effets(tombesD, nD, rng), vulnerable, rng);
  journal.martyrs ??= [];
  for (const [cibles, tires, par] of [[D, tuesParA, 'attaquant'], [A, tuesParD, 'defenseur']] as const) {
    tires.forEach((n, i) => {
      if (n === 0) return;
      const g = cibles[i];
      g.nb -= n;
      if (g.nb === 0) g.degats = 0;
      const deja = journal.martyrs!.find((x) => x.unite === g.unite && x.par === par);
      if (deja) deja.nb += n;
      else journal.martyrs!.push({ unite: g.unite, nb: n, par });
    });
  }
}

function phaseMagique(A: EtatGroupe[], D: EtatGroupe[], rng: Rng | undefined, nA: NiveauxMagie, nD: NiveauxMagie, deroule?: EtapeCombat[]): JournalMagie {
  const journal: JournalMagie = {
    exorcismes: { attaquant: 0, defenseur: 0 },
    conversions: [],
    kamikazes: [],
  };
  const envA = compter(A, 'envoutement');
  const envD = compter(D, 'envoutement');
  const kamA = compter(A, 'kamikaze');
  const kamD = compter(D, 'kamikaze');
  if (envA + envD + kamA + kamD === 0) return journal;
  if (!rng) throw new Error('Un combat avec des unités magiques nécessite un générateur aléatoire.');
  const puissance = (n: number, niv: NiveauxMagie): number => effets(n, niv, rng);

  // 1. Exorcismes : chacun annule d'abord un mage kamikaze adverse, puis un envoûteur.
  const exoA = puissance(compter(A, 'exorcisme'), nA);
  const exoD = puissance(compter(D, 'exorcisme'), nD);
  const kamikazesBloques = { attaquant: Math.min(exoD, kamA), defenseur: Math.min(exoA, kamD) };
  journal.kamikazesExorcises = kamikazesBloques;
  journal.exorcismes.attaquant = Math.min(exoA - kamikazesBloques.defenseur, envD);
  journal.exorcismes.defenseur = Math.min(exoD - kamikazesBloques.attaquant, envA);
  const actifsA = envA - journal.exorcismes.defenseur;
  const actifsD = envD - journal.exorcismes.attaquant;

  // 2. Envoûtements, simultanés : les deux tirages se font avant tout transfert.
  const convertible = (g: EtatGroupe): boolean => !g.estDefense && !g.sort && !g.immuniseMagie && !g.converti;
  const volesParA = tirer(D, puissance(actifsA, nA), convertible, rng);
  const volesParD = tirer(A, puissance(actifsD, nD), convertible, rng);
  transferer(D, A, volesParA, 'attaquant', journal);
  transferer(A, D, volesParD, 'defenseur', journal);
  if (envA + envD > 0) deroule?.push(photo('envoutements', A, D));

  // 3. Kamikazes : après les conversions, contre tout ce qui n'est ni magique ni immunisé. Les deux camps
  //    sont indépendants (chacun ne vise que les unités non magiques de l'autre) : l'ordre ne change rien.
  const sacrifiesA = sacrifier(D, kamA - kamikazesBloques.attaquant, nA, 'attaquant', rng, journal);
  const sacrifiesD = sacrifier(A, kamD - kamikazesBloques.defenseur, nD, 'defenseur', rng, journal);
  // Les kamikazes ne survivent pas à leur sort ; ceux qu'un exorciste a bloqués, ou restés sans cible, ne se sont pas sacrifiés.
  survivants(A, kamA - sacrifiesA);
  survivants(D, kamD - sacrifiesD);
  if (kamA + kamD > 0) deroule?.push(photo('kamikazes', A, D));
  return journal;
}

/**
 * Les kamikazes d'un camp se sacrifient par vagues, chacune juste assez nombreuse pour les cibles restantes
 * (Maîtrise des arcanes comptée en moyenne) ; ils s'arrêtent quand il n'y a plus de cible.
 * Renvoie le nombre de sacrifiés.
 */
function sacrifier(cibles: EtatGroupe[], actifs: number, lanceur: NiveauxMagie, par: Camp, rng: Rng, journal: JournalMagie): number {
  const parMage = (1 + MAGIE.puissance * lanceur.arcanes) * (lanceur.aura ?? 1);
  let sacrifies = 0;
  while (sacrifies < actifs) {
    let restantes = 0;
    for (const g of cibles) if (vulnerable(g)) restantes += g.nb;
    if (restantes === 0) break;
    const vague = Math.min(actifs - sacrifies, Math.max(1, Math.ceil(restantes / parMage)));
    sacrifies += vague;
    detruire(cibles, tirer(cibles, effets(vague, lanceur, rng), vulnerable, rng), par, journal);
  }
  return sacrifies;
}

/** Ne laisse en vie, parmi les mages kamikazes d'un camp, que `n` d'entre eux. */
function survivants(groupes: EtatGroupe[], n: number): void {
  let reste = n;
  for (const g of groupes) {
    if (g.sort !== 'kamikaze') continue;
    g.nb = Math.min(g.nb, reste);
    reste -= g.nb;
  }
}

/** x = 2,3 → 2, ou 3 avec 30 % de chances. Sans partie fractionnaire, aucun tirage (déterminisme préservé). */
function arrondiAleatoire(x: number, rng: Rng): number {
  const entier = Math.floor(x);
  const reste = x - entier;
  return reste > 1e-9 && rng.reel() < reste ? entier + 1 : entier;
}

/** Tire `n` unités au hasard parmi les groupes éligibles, en proportion des effectifs. */
function tirer(groupes: EtatGroupe[], n: number, eligible: (g: EtatGroupe) => boolean, rng: Rng): number[] {
  const restants = groupes.map((g) => (eligible(g) ? g.nb : 0));
  const tires = groupes.map(() => 0);
  let totalRestant = restants.reduce((s, x) => s + x, 0);
  for (let k = 0; k < n && totalRestant > 0; k++) {
    let x = rng.reel() * totalRestant;
    let i = 0;
    while (x >= restants[i]) x -= restants[i++];
    restants[i]--;
    tires[i]++;
    totalRestant--;
  }
  return tires;
}

function transferer(source: EtatGroupe[], dest: EtatGroupe[], tires: number[], vers: Camp, journal: JournalMagie): void {
  tires.forEach((n, i) => {
    if (n === 0) return;
    const g = source[i];
    g.nb -= n;
    g.perduesParMagie += n;
    dest.push({ ...g, nb: n, initial: n, perduesParMagie: 0, converti: true, degats: 0 });
    journal.conversions.push({ unite: g.unite, nb: n, vers });
  });
}

function detruire(cibles: EtatGroupe[], tires: number[], par: Camp, journal: JournalMagie): void {
  tires.forEach((n, i) => {
    if (n === 0) return;
    cibles[i].nb -= n;
    const deja = journal.kamikazes.find((x) => x.unite === cibles[i].unite && x.par === par);
    if (deja) deja.nb += n;
    else journal.kamikazes.push({ unite: cibles[i].unite, nb: n, par });
  });
}

// ── Rounds ──────────────────────────────────────────────────────────────────

/** Unités d'un camp que des tirs peuvent viser, leurres compris : pas ses siphonneurs restés à bord. */
function effectif(groupes: readonly GroupeCombat[]): number {
  let n = 0;
  for (const g of groupes) if (!g.aBord) n += g.nb;
  return n;
}

/** Dégâts bruts et nombre de tirs reçus par chaque groupe cible pendant un round. */
interface Salve {
  degats: number[];
  tirs: number[];
}

function tirsSur(tireurs: readonly Tireur[], cibles: readonly EtatGroupe[]): Salve {
  const degats = new Array<number>(cibles.length).fill(0);
  const tirsRecus = new Array<number>(cibles.length).fill(0);
  const tout = effectif(cibles);
  if (tout === 0) return { degats, tirs: tirsRecus };
  const reelles = vivants(cibles);
  for (const t of tireurs) {
    if (t.nb === 0 || t.attaque <= 0) continue;
    // Les défenses ne visent pas les leurres.
    const sansLeurres = t.estDefense === true;
    const total = sansLeurres ? reelles : tout;
    if (total === 0) continue;
    // Tir rapide : chaque tir sur une cible de type i (part p_i des unités
    // adverses) est suivi d'un autre avec la probabilité 1 - 1/r_i. Nombre
    // moyen de tirs par unité et par round : 1 / Σ p_i / r_i. Les leurres n'en attirent aucun.
    let inverse = 0;
    for (const c of cibles) if (c.nb > 0 && !c.aBord && !(sansLeurres && c.leurre)) inverse += c.nb / total / (c.leurre ? 1 : (t.tirRapide?.[c.unite] ?? 1));
    const tirs = t.nb / inverse;
    for (let i = 0; i < cibles.length; i++) {
      const c = cibles[i];
      if (c.nb === 0 || c.aBord || (sansLeurres && c.leurre)) continue;
      // Un tir inférieur à 1 % du bouclier ricoche sans effet.
      if (t.attaque < c.bouclier * 0.01) continue;
      const recus = (tirs * c.nb) / total;
      tirsRecus[i] += recus;
      degats[i] += recus * t.attaque;
    }
  }
  return { degats, tirs: tirsRecus };
}

/**
 * Les boucliers se rechargent à chaque round : chaque unité touchée absorbe
 * jusqu'à son bouclier. Seules les unités atteintes comptent — au plus une par
 * tir — sinon une nuée de petits boucliers absorberait tout. Les sorts de
 * déflagration (`sorts`) passent les boucliers : seuls les dômes et l'égide les
 * arrêtent, avant (voir `absorber`). Renvoie les dégâts magiques reçus.
 * Un leurre disparaît à chaque tir ou sort reçu, quelle que soit sa taille.
 */
function encaisser(cibles: EtatGroupe[], salve: Salve, sorts: Salve | null = null): number {
  let magiques = 0;
  for (let i = 0; i < cibles.length; i++) {
    const c = cibles[i];
    if (c.nb === 0) continue;
    const bruts = salve.degats[i];
    const brutsSorts = sorts ? sorts.degats[i] : 0;
    if (c.leurre) {
      c.degats += salve.tirs[i] + (sorts ? sorts.tirs[i] : 0);
      const dissipes = Math.min(c.nb, Math.floor(c.degats + 1e-9));
      c.nb -= dissipes;
      c.degats = c.nb === 0 ? 0 : c.degats - dissipes;
      continue;
    }
    if (bruts === 0 && brutsSorts === 0) continue;
    if (bruts > 0) c.degats += bruts - Math.min(bruts, Math.min(c.nb, salve.tirs[i]) * c.bouclier);
    magiques += brutsSorts;
    c.degats += brutsSorts;
    const detruits = Math.min(c.nb, Math.floor(c.degats / c.coque));
    c.nb -= detruits;
    c.degats = c.nb === 0 ? 0 : c.degats - detruits * c.coque;
  }
  return magiques;
}
