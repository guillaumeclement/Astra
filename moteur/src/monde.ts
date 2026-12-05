/** Création et accès de bas niveau au monde : joueurs, planètes, coordonnées, planification. */
import { hachage, Rng } from './aleatoire.ts';
import { FileEvenements } from './fileEvenements.ts';
import { ECHANGEABLES, GISEMENTS, REGLES, RESSOURCES, res, VALEUR, type IdRessource } from './contenu.ts';
import { crediter, recalculer, tresor, zeroBatiments, zeroRecherches } from './economie.ts';
import type { Bourse, ConfigMonde, ContenuMessage, Coord, EtatBot, Evenement, Gisements, Joueur, Monde, Planete, Stats } from './types.ts';

export function nouveauMonde(config: ConfigMonde): Monde {
  return {
    config,
    t: 0,
    rng: new Rng(config.graine),
    file: new FileEvenements<Evenement>(),
    joueurs: [],
    planetes: [],
    planetesLibres: [],
    flottes: new Map(),
    reseaux: new Map(),
    prochainIdReseau: 1,
    occupation: new Map(),
    systemes: new Map(),
    debris: new Map(),
    prochainIdFlotte: 1,
    prochainIdMessage: 1,
    bourse: bourseVide(),
    reliques: reliquesAbsentes(),
    reliquesDepuis: reliquesJamaisPosees(),
    coalitions: [],
    prochainIdCoalition: 1,
    stats: statsVides(),
  };
}

/** Dates d'arrivée des reliques, toutes à zéro (aucune n'est encore apparue, ou la date n'est pas connue). */
export function reliquesJamaisPosees(): Record<IdRessource, number> {
  return Object.fromEntries(RESSOURCES.map((r) => [r, 0])) as Record<IdRessource, number>;
}

/** Aucune relique encore apparue. */
export function reliquesAbsentes(): Record<IdRessource, number | null> {
  return Object.fromEntries(RESSOURCES.map((r) => [r, null])) as Record<IdRessource, number | null>;
}

export function bourseVide(): Bourse {
  const reference = {} as Bourse['reference'];
  const historique = {} as Bourse['historique'];
  for (const r of ECHANGEABLES) {
    reference[r] = VALEUR[r];
    historique[r] = [];
  }
  return { ordres: [], prochainId: 1, reference, historique };
}

/**
 * Gisements rares d'une position, fixés par la graine de l'univers : ils sont
 * connus avant même la colonisation (on les voit dans la galaxie).
 */
export function gisementsEn(graine: number, c: Coord): Gisements {
  const tranche = (positions: readonly [number, number]): number => (c.p <= positions[0] ? 0 : c.p <= positions[1] ? 1 : 2);
  const h = (sel: number): number => hachage(Math.imul(graine | 0, 0x2c1b3c6d) ^ Math.imul(cleCoord(c), 31) ^ sel);
  const richesse = (sel: number): number =>
    Math.round((GISEMENTS.richesseMin + h(sel) * (GISEMENTS.richesseMax - GISEMENTS.richesseMin)) * 100) / 100;
  return {
    uranium: h(11) < GISEMENTS.uranium.chances[tranche(GISEMENTS.uranium.positions)] ? richesse(12) : 0,
    mana: h(21) < GISEMENTS.mana.chances[tranche(GISEMENTS.mana.positions)] ? richesse(22) : 0,
  };
}

/**
 * Température d'une position : chaud près de l'étoile, froid loin, à ±25 °C
 * près. Fixée par la graine de l'univers, comme les gisements : on la connaît
 * avant de coloniser.
 */
export function temperatureEn(graine: number, c: Coord): number {
  const h = hachage(Math.imul(graine | 0, 0x5bd1e995) ^ Math.imul(cleCoord(c), 0x27d4eb2f) ^ 0x7e3a);
  return 230 - 24 * c.p + Math.floor(h * 51) - 25;
}

const MESSAGES_MAX = 300;

/** Envoie un message au joueur humain (les bots n'en reçoivent pas). */
export function envoyerMessage(m: Monde, j: Joueur, contenu: ContenuMessage): void {
  if (j.bot) return;
  j.messages.unshift({ ...contenu, id: m.prochainIdMessage++, t: m.t, lu: false });
  if (j.messages.length > MESSAGES_MAX) j.messages.length = MESSAGES_MAX;
}

export function statsVides(): Stats {
  return {
    evenements: 0,
    pensees: 0,
    batiments: 0,
    recherches: 0,
    flottes: 0,
    espionnages: 0,
    combats: 0,
    colonisations: 0,
    pillage: 0,
    piratage: 0,
    frappes: 0,
    recyclage: 0,
    transactions: 0,
    conversions: 0,
    corruption: 0,
    potsDeVin: 0,
    soldes: 0,
    espionsPris: 0,
    deserteurs: 0,
    abandons: 0,
    suppressions: 0,
    raidsAvecTroupes: 0,
    troupesEngagees: 0,
    martyrs: 0,
    colonisationsGisement: 0,
    ...statsV18(),
    ...statsV19(),
    ...statsV20(),
    ...statsV21(),
    ...statsV23(),
    ...statsV26(),
    ...statsV29(),
    ...statsV30(),
    ...statsV31(),
    ...statsV32(),
    ...statsV34(),
    ...statsV36(),
  };
}

/** Compteurs apparus en version 36 de la sauvegarde (siphonneurs, illusionnistes), à zéro. */
export function statsV36(): Pick<Stats, 'butinSiphonne' | 'leurresTouches'> {
  return { butinSiphonne: 0, leurresTouches: 0 };
}

/** Compteurs apparus en version 34 de la sauvegarde (coalitions), à zéro. */
export function statsV34(): Pick<
  Stats,
  | 'appels'
  | 'promesses'
  | 'assautsLances'
  | 'flottesEnAssaut'
  | 'flottesRetirees'
  | 'assauts'
  | 'assautsGagnes'
  | 'valeurEnAssaut'
  | 'pertesEnAssaut'
  | 'pertesSousAssaut'
  | 'appelsFermes'
> {
  return {
    appels: 0,
    promesses: 0,
    assautsLances: 0,
    flottesEnAssaut: 0,
    flottesRetirees: 0,
    assauts: 0,
    assautsGagnes: 0,
    valeurEnAssaut: 0,
    pertesEnAssaut: 0,
    pertesSousAssaut: 0,
    appelsFermes: 0,
  };
}

/** Compteurs apparus en version 32 de la sauvegarde (capture), à zéro. */
export function statsV32(): Pick<Stats, 'invasions' | 'occupations' | 'liberations' | 'captures'> {
  return { invasions: 0, occupations: 0, liberations: 0, captures: 0 };
}

/** Compteurs apparus en version 31 de la sauvegarde (interception), à zéro. */
export function statsV31(): Pick<Stats, 'interceptions' | 'interceptionsGagnees' | 'interceptionsManquees' | 'butinInterception'> {
  return { interceptions: 0, interceptionsGagnees: 0, interceptionsManquees: 0, butinInterception: 0 };
}

/** Compteurs apparus en version 30 de la sauvegarde (portail), à zéro. */
export function statsV30(): Pick<Stats, 'sautsPortail' | 'valeurPortail'> {
  return { sautsPortail: 0, valeurPortail: 0 };
}

/** Compteurs apparus en version 29 de la sauvegarde (jugement des bots : simulations, défense, rivaux, objectifs), à zéro. */
export function statsV29(): Pick<
  Stats,
  'simulations' | 'raidsEcartes' | 'raidsOses' | 'defensesTenues' | 'sondesRivaux' | 'objectifs' | 'objectifsAttaques'
> {
  return { simulations: 0, raidsEcartes: 0, raidsOses: 0, defensesTenues: 0, sondesRivaux: 0, objectifs: 0, objectifsAttaques: 0 };
}

/** Compteurs apparus en version 26 de la sauvegarde (reliques), à zéro. */
export function statsV26(): Pick<Stats, 'reliquesVolees' | 'reliquesPlacees' | 'sondesReliques'> {
  return { reliquesVolees: 0, reliquesPlacees: 0, sondesReliques: 0 };
}

/** Compteurs apparus en version 23 de la sauvegarde (sorts de combat : déflagration et égide), à zéro. */
export function statsV23(): Pick<Stats, 'degatsMagiques' | 'absorbeEgide'> {
  return { degatsMagiques: 0, absorbeEgide: 0 };
}

/** Compteur apparu en version 21 de la sauvegarde (bâtiments mis en file d'avance par les bots), à zéro. */
export function statsV21(): Pick<Stats, 'fileRemplie'> {
  return { fileRemplie: 0 };
}

/** Compteurs apparus en version 20 de la sauvegarde (vagues, raids partagés, fermes, carburant, file avant absence, alertes), à zéro. */
export function statsV20(): Pick<
  Stats,
  'deuxiemesVagues' | 'raidsPartages' | 'fermesSondees' | 'raidsSansCarburant' | 'fileAvantAbsence' | 'fileDemarree' | 'alertesEspionnage'
> {
  return { deuxiemesVagues: 0, raidsPartages: 0, fermesSondees: 0, raidsSansCarburant: 0, fileAvantAbsence: 0, fileDemarree: 0, alertesEspionnage: 0 };
}

/** Compteurs apparus en version 19 de la sauvegarde (flottes des bots : rassemblement, défense, riposte, chasse), à zéro. */
export function statsV19(): Pick<
  Stats,
  'rassemblements' | 'renforts' | 'rappels' | 'ripostes' | 'sondagesApresFrappe' | 'recyclagesSuivis' | 'chasses'
> {
  return { rassemblements: 0, renforts: 0, rappels: 0, ripostes: 0, sondagesApresFrappe: 0, recyclagesSuivis: 0, chasses: 0 };
}

/** Compteurs apparus en version 18 de la sauvegarde (missiles, magie, volumes de la bourse), à zéro. */
export function statsV18(): Pick<
  Stats,
  | 'missilesTires'
  | 'valeurMissilesTires'
  | 'missilesArretes'
  | 'valeurDetruiteParMissiles'
  | 'combatsMagiques'
  | 'valeurConvertie'
  | 'tuesParKamikazes'
  | 'sortsAnnules'
  | 'echanges'
  | 'commissions'
> {
  const echanges = {} as Stats['echanges'];
  for (const r of ECHANGEABLES) echanges[r] = { quantite: 0, credits: 0 };
  return {
    missilesTires: 0,
    valeurMissilesTires: 0,
    missilesArretes: 0,
    valeurDetruiteParMissiles: 0,
    combatsMagiques: 0,
    valeurConvertie: 0,
    tuesParKamikazes: 0,
    sortsAnnules: 0,
    echanges,
    commissions: 0,
  };
}

export function planifier(m: Monde, ev: Evenement): void {
  if (ev.t < m.t) throw new Error(`Événement « ${ev.type} » planifié dans le passé (${ev.t} < ${m.t})`);
  m.file.ajouter(ev);
}

// ── Coordonnées ─────────────────────────────────────────────────────────────

export function cleSysteme(g: number, s: number): number {
  return g * 10000 + s;
}

export function cleCoord(c: Coord): number {
  return cleSysteme(c.g, c.s) * 100 + c.p;
}

export function coordDeCle(cle: number): Coord {
  const p = cle % 100;
  const sys = Math.floor(cle / 100);
  return { g: Math.floor(sys / 10000), s: sys % 10000, p };
}

export function coordValide(m: Monde, c: Coord): boolean {
  const k = m.config;
  return (
    Number.isInteger(c.g) && Number.isInteger(c.s) && Number.isInteger(c.p) &&
    c.g >= 1 && c.g <= k.galaxies && c.s >= 1 && c.s <= k.systemes && c.p >= 1 && c.p <= k.positions
  );
}

export function planeteEn(m: Monde, c: Coord): Planete | undefined {
  const id = m.occupation.get(cleCoord(c));
  return id === undefined ? undefined : m.planetes[id];
}

export interface Zone {
  g?: number;
  sMin?: number;
  sMax?: number;
  pMin?: number;
  pMax?: number;
}

/** Emplacement libre tiré au hasard dans une zone (null si aucun trouvé). */
export function emplacementLibre(m: Monde, rng: Rng, zone: Zone = {}, essais = 50): Coord | null {
  const k = m.config;
  const sMin = Math.max(1, zone.sMin ?? 1);
  const sMax = Math.min(k.systemes, zone.sMax ?? k.systemes);
  const pMin = Math.max(1, zone.pMin ?? 1);
  const pMax = Math.min(k.positions, zone.pMax ?? k.positions);
  for (let i = 0; i < essais; i++) {
    const c = { g: zone.g ?? rng.entier(1, k.galaxies), s: rng.entier(sMin, sMax), p: rng.entier(pMin, pMax) };
    if (!m.occupation.has(cleCoord(c))) return c;
  }
  return null;
}

// ── Joueurs et planètes ─────────────────────────────────────────────────────

export function creerJoueur(m: Monde, nom: string, bot: EtatBot | null, arrivee: number): Joueur {
  const j: Joueur = {
    id: m.joueurs.length,
    nom,
    estBot: bot !== null,
    arrivee,
    planetes: [],
    occupations: [],
    immuniteCapture: 0,
    credits: 0,
    recherches: zeroRecherches(),
    recherche: null,
    fileRecherches: [],
    repriseRecherche: null,
    flottesEnVol: 0,
    reseaux: [],
    prochainePaie: null,
    pointsInvestis: 0,
    rapports: new Map(),
    bilan: { raids: 0, raidsSubis: 0, pille: 0, pillageSubi: 0, pirate: 0, pirateSubi: 0, pertes: 0, corrompu: 0, corruptionSubie: 0 },
    messages: [],
    bot,
  };
  m.joueurs.push(j);
  return j;
}

export function creerPlanete(m: Monde, j: Joueur, coord: Coord, nom: string): Planete {
  // L'emplacement d'une planète disparue est réutilisé : le tableau ne grossit pas indéfiniment.
  const id = m.planetesLibres.shift() ?? m.planetes.length;
  const p: Planete = {
    id,
    proprietaire: j.id,
    nom,
    coord: { ...coord },
    temperature: temperatureEn(m.config.graine, coord),
    stock: res(),
    derniereMaj: m.t,
    prodParSec: res(),
    energie: { production: 0, consommation: 0 },
    gisements: gisementsEn(m.config.graine, coord),
    batiments: zeroBatiments(),
    vaisseaux: {},
    abri: {},
    abriParDefaut: false,
    defenses: {},
    missiles: {},
    bouclierNucleaire: { valeur: 0, t: m.t },
    portailPret: 0,
    agents: {},
    construction: null,
    fileBatiments: [],
    repriseFile: null,
    chantier: [],
    caserne: [],
    fileEspionnage: [],
    fileSilo: [],
    fileArcanes: [],
    occupation: null,
    garnison: {},
    infiltres: [],
    fuite: 0,
    prochaineRafle: null,
  };
  m.planetes[id] = p;
  m.occupation.set(cleCoord(coord), p.id);
  const cs = cleSysteme(coord.g, coord.s);
  const systeme = m.systemes.get(cs);
  if (systeme) systeme.push(p.id);
  else m.systemes.set(cs, [p.id]);
  j.planetes.push(p.id);
  recalculer(m, p);
  return p;
}

/** Planète mère d'un nouveau joueur, sur une position tempérée (4 à 12). */
export function installerPlanetePrincipale(m: Monde, j: Joueur): Planete | null {
  const coord = emplacementLibre(m, m.rng, { pMin: 4, pMax: 12 }, 500);
  if (!coord) return null;
  const p = creerPlanete(m, j, coord, 'Planète mère');
  // Pas de gisement rare chez soi : tout le monde part à égalité.
  p.gisements = { mana: 0, uranium: 0 };
  crediter(p.stock, REGLES.stockDepart);
  recalculer(m, p);
  tresor(m, j); // les crédits de départ vont au trésor
  return p;
}

/** Places de planète prises : ses planètes, et les colonies qu'il occupe (elles lui reviendront). */
export function placesPrises(j: Pick<Joueur, 'planetes' | 'occupations'>): number {
  return j.planetes.length + j.occupations.length;
}

export function maxPlanetes(j: Joueur): number {
  return 1 + Math.floor((j.recherches.astrophysique + 1) / 2);
}

/** Flottes que le joueur peut avoir en vol à la fois. */
export function maxFlottes(j: Joueur): number {
  return REGLES.flottesDeBase + j.recherches.informatique;
}
