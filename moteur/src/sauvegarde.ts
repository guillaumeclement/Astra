/**
 * Sauvegarde, chargement et reprise d'une partie.
 *
 * Le monde est converti en données JSON pures : les `Map` deviennent des
 * listes, et les générateurs aléatoires et la file d'événements exportent leur
 * état interne. Le rechargement est exact au bit près : la partie continue
 * exactement comme si elle n'avait jamais été interrompue.
 *
 * Ce module ne fait que produire et lire du texte, quelle que soit la
 * plateforme. Le choix du support (fichier, IndexedDB…) revient à l'interface.
 */
import { Rng } from './aleatoire.ts';
import { FileEvenements, type FileExportee } from './fileEvenements.ts';
import { IDS_BATIMENTS, IDS_RECHERCHES, REGLES, RESSOURCES, res, type IdRessource, type Res } from './contenu.ts';
import { crediter, recalculer, total } from './economie.ts';
import { bourseVide, cleCoord, cleSysteme, gisementsEn, planifier, reliquesAbsentes, reliquesJamaisPosees, statsV18, statsV19, statsV20, statsV21, statsV23, statsV26, statsV29, statsV30, statsV31, statsV32, statsV34, statsV36 } from './monde.ts';
import { planifierApparition } from './reliques.ts';
import { maintenirPopulation } from './bots/cycle.ts';
import { dort, heureLocaleDe } from './bots/emploiDuTemps.ts';
import { dateDeJeu, rattraper, type OptionsRattrapage } from './simulation.ts';
import { HEURE } from './temps.ts';
import type { Bourse, Coalition, ConfigMonde, EtatBot, Evenement, Flotte, Joueur, Monde, Planete, Rapport, Reseau, Stats } from './types.ts';

const FORMAT = 'sauvegarde-moteur';
/** À incrémenter à chaque changement de structure, avec une migration dans `deserialiser`. */
export const VERSION_SAUVEGARDE = 40;

type BotDonnees = Omit<EtatBot, 'rng'> & { rng: number[] };
type JoueurDonnees = Omit<Joueur, 'rapports' | 'bot'> & { rapports: Rapport[]; bot: BotDonnees | null };

export interface DonneesMonde {
  config: ConfigMonde;
  t: number;
  rng: number[];
  file: FileExportee<Evenement>;
  joueurs: JoueurDonnees[];
  planetes: Planete[];
  planetesLibres: number[];
  flottes: Flotte[];
  reseaux: Reseau[];
  prochainIdReseau: number;
  debris: [number, Res][];
  prochainIdFlotte: number;
  prochainIdMessage: number;
  bourse: Bourse;
  reliques: Record<IdRessource, number | null>;
  reliquesDepuis: Record<IdRessource, number>;
  coalitions: Coalition[];
  prochainIdCoalition: number;
  stats: Stats;
}

export interface Sauvegarde {
  format: typeof FORMAT;
  version: number;
  /** Heure réelle (ms) correspondant à t = 0 : sert à calculer le temps à rattraper. */
  origineMs: number;
  enregistreeMs: number;
  /** Partie en pause : heure réelle (ms) à laquelle l'horloge du jeu s'est arrêtée. Absente : le temps s'écoule. */
  pauseMs?: number;
  monde: DonneesMonde;
}

/** Données sérialisables du monde (elles partagent les objets du monde : à sérialiser aussitôt). */
export function versDonnees(m: Monde): DonneesMonde {
  return {
    config: m.config,
    t: m.t,
    rng: m.rng.exporter(),
    file: m.file.exporter(),
    joueurs: m.joueurs.map((j) => ({
      ...j,
      // L'ordre de la Map est conservé : il influence certains choix des bots.
      rapports: [...j.rapports.values()],
      bot: j.bot && { ...j.bot, rng: j.bot.rng.exporter() },
    })),
    planetes: m.planetes,
    planetesLibres: m.planetesLibres,
    flottes: [...m.flottes.values()],
    reseaux: [...m.reseaux.values()],
    prochainIdReseau: m.prochainIdReseau,
    debris: [...m.debris.entries()],
    prochainIdFlotte: m.prochainIdFlotte,
    prochainIdMessage: m.prochainIdMessage,
    bourse: m.bourse,
    reliques: m.reliques,
    reliquesDepuis: m.reliquesDepuis,
    coalitions: m.coalitions,
    prochainIdCoalition: m.prochainIdCoalition,
    stats: m.stats,
  };
}

/** Reconstruit le monde (prend possession des données reçues, sans les copier). */
export function depuisDonnees(d: DonneesMonde): Monde {
  const m: Monde = {
    config: d.config,
    t: d.t,
    rng: Rng.importer(d.rng),
    file: FileEvenements.importer(d.file),
    joueurs: d.joueurs.map((j) => ({
      ...j,
      rapports: new Map(j.rapports.map((r) => [r.planete, r])),
      bot: j.bot && { ...j.bot, rng: Rng.importer(j.bot.rng) },
    })),
    planetes: d.planetes,
    planetesLibres: d.planetesLibres,
    flottes: new Map(d.flottes.map((f) => [f.id, f])),
    reseaux: new Map(d.reseaux.map((r) => [r.id, r])),
    prochainIdReseau: d.prochainIdReseau,
    occupation: new Map(),
    systemes: new Map(),
    debris: new Map(d.debris),
    prochainIdFlotte: d.prochainIdFlotte,
    prochainIdMessage: d.prochainIdMessage,
    bourse: d.bourse,
    reliques: d.reliques,
    reliquesDepuis: d.reliquesDepuis,
    coalitions: d.coalitions,
    prochainIdCoalition: d.prochainIdCoalition,
    stats: d.stats,
  };
  // Index dérivés, reconstruits dans l'ordre de création des planètes (comme à l'origine).
  for (const p of m.planetes) {
    if (p.detruite) continue;
    m.occupation.set(cleCoord(p.coord), p.id);
    const cs = cleSysteme(p.coord.g, p.coord.s);
    const systeme = m.systemes.get(cs);
    if (systeme) systeme.push(p.id);
    else m.systemes.set(cs, [p.id]);
  }
  return m;
}

export function serialiser(m: Monde, origineMs: number, maintenantMs: number = Date.now(), pauseMs?: number): string {
  const s: Sauvegarde = { format: FORMAT, version: VERSION_SAUVEGARDE, origineMs, enregistreeMs: maintenantMs, ...(pauseMs !== undefined ? { pauseMs } : {}), monde: versDonnees(m) };
  return JSON.stringify(s);
}

export interface PartieChargee {
  monde: Monde;
  origineMs: number;
  enregistreeMs: number;
  /** Partie enregistrée en pause : heure réelle (ms) de l'arrêt de l'horloge. */
  pauseMs?: number;
}

export function deserialiser(texte: string): PartieChargee {
  const s = JSON.parse(texte) as Partial<Sauvegarde> | null;
  if (!s || s.format !== FORMAT || !s.monde) throw new Error("Ce fichier n'est pas une sauvegarde du moteur.");
  if (typeof s.version !== 'number' || s.version < 1 || s.version > VERSION_SAUVEGARDE) {
    throw new Error(`Sauvegarde en version ${s.version}, non prise en charge (version attendue : ${VERSION_SAUVEGARDE}).`);
  }
  const migree = s.version < VERSION_SAUVEGARDE;
  if (s.version < 2) migrerV1versV2(s.monde);
  if (s.version < 3) migrerV2versV3(s.monde);
  if (s.version < 4) migrerV3versV4(s.monde);
  if (s.version < 5) migrerV4versV5(s.monde);
  if (s.version < 6) migrerV5versV6(s.monde);
  if (s.version < 7) migrerV6versV7(s.monde);
  if (s.version < 8) migrerV7versV8(s.monde);
  if (s.version < 9) for (const p of s.monde.planetes as Ancien[]) p.fileSilo ??= []; // file propre au silo
  if (s.version < 10) {
    // File de construction des bâtiments.
    for (const p of s.monde.planetes as Ancien[]) {
      p.fileBatiments ??= [];
      p.repriseFile ??= null;
    }
  }
  // v11 : centrale solaire plus productive. Rien à transformer : le recalcul des caches ci-dessous suffit.
  if (s.version < 12) {
    // Ingénierie des soutes et dômes de bouclier.
    for (const j of s.monde.joueurs as Ancien[]) j.recherches.soutes ??= 0;
    for (const p of s.monde.planetes as Ancien[]) p.batiments.domeBouclier ??= 0;
  }
  // v13 : lanceurs de sorts formés par les maîtres magiciens. Ceux déjà dans la file de la caserne y finissent.
  if (s.version < 13) for (const p of s.monde.planetes as Ancien[]) p.fileArcanes ??= [];
  if (s.version < 14) migrerV13versV14(s.monde);
  if (s.version < 15) migrerV14versV15(s.monde);
  // v16 : mine de cristal +24 % en tout. Rien à transformer : le recalcul des caches ci-dessous suffit.
  // v17 : compteurs des troupes en raid, des techno-prêtres et des colonies sur gisement (à zéro : rien d'avant n'est compté).
  if (s.version < 17) for (const k of ['raidsAvecTroupes', 'troupesEngagees', 'martyrs', 'colonisationsGisement']) (s.monde.stats as Ancien)[k] ??= 0;
  // v18 : compteurs des missiles, de la magie et des volumes de la bourse (à zéro : rien d'avant n'est compté).
  if (s.version < 18) s.monde.stats = { ...statsV18(), ...s.monde.stats };
  // v19 : compteurs des flottes des bots (rassemblement, renforts, rappels, ripostes, chasse), à zéro.
  if (s.version < 19) s.monde.stats = { ...statsV19(), ...s.monde.stats };
  // v20 : fermes, file avant absence et espionnages subis des bots (vides), et leurs compteurs (à zéro).
  if (s.version < 20) {
    s.monde.stats = { ...statsV20(), ...s.monde.stats };
    for (const j of s.monde.joueurs as Ancien[]) {
      if (!j.bot) continue;
      j.bot.fermes ??= [];
      j.bot.fileAbsence ??= [];
      j.bot.espionnagesSubis ??= [];
    }
  }
  // v21 : les bots dorment la nuit de l'heure réelle (et non plus à partir de minuit au lancement de l'univers),
  // et un compteur des bâtiments qu'ils mettent en file d'avance (à zéro).
  if (s.version < 21) {
    s.monde.stats = { ...statsV21(), ...s.monde.stats };
    migrerV20versV21(s.monde, s.origineMs ?? 0);
  }
  // v22 : centrale à fusion revue (énergie 40 au lieu de 26, 4 d'hydrogène au lieu de 11). Rien à convertir :
  // la production et l'énergie des planètes sont recalculées ci-dessous, comme après toute migration.
  // v23 : mages offensifs, mages défensifs et invocateurs ; compteurs de leurs sorts (à zéro).
  if (s.version < 23) s.monde.stats = { ...statsV23(), ...s.monde.stats };
  // v24 : les crédits forment un trésor commun aux planètes du joueur (et ne se transportent plus).
  if (s.version < 24) migrerV23versV24(s.monde);
  if (s.version < 25) migrerV24versV25(s.monde);
  // v26 : reliques, pas encore apparues ; leur apparition est planifiée (aussitôt si le jour 3 est passé).
  if (s.version < 26) {
    s.monde.reliques = reliquesAbsentes();
    s.monde.stats = { ...statsV26(), ...s.monde.stats };
  }
  // v27 : fermes −40 % (28/11/2026). Rien à convertir : la production des planètes est recalculée ci-dessous.
  // v28 : file de recherches, vide.
  if (s.version < 28) {
    for (const j of s.monde.joueurs as Ancien[]) {
      j.fileRecherches ??= [];
      j.repriseRecherche ??= null;
    }
  }
  // v29 : mémoire des bots (unités adverses vues, assaillants, rivaux, objectif), vide, et compteurs de leur jugement (à zéro).
  if (s.version < 29) {
    s.monde.stats = { ...statsV29(), ...s.monde.stats };
    for (const j of s.monde.joueurs as Ancien[]) {
      if (!j.bot) continue;
      j.bot.adverses ??= {};
      j.bot.assaillants ??= {};
      j.bot.rivaux ??= [];
      j.bot.objectif ??= null;
    }
  }
  // v30 : portail (bâtiment au niveau 0, jamais utilisé) et ses compteurs (à zéro).
  if (s.version < 30) {
    s.monde.stats = { ...statsV30(), ...s.monde.stats };
    for (const p of s.monde.planetes as Ancien[]) {
      p.batiments.portail ??= 0;
      p.portailPret ??= 0;
    }
    for (const j of s.monde.joueurs as Ancien[]) for (const r of j.rapports as Ancien[]) if (r.batiments) r.batiments.portail ??= 0;
  }
  // v31 : interception (compteurs à zéro ; aucune flotte n'est encore suivie).
  if (s.version < 31) s.monde.stats = { ...statsV31(), ...s.monde.stats };
  // v32 : capture (aucune occupation en cours, personne n'est immunisé, compteurs à zéro).
  if (s.version < 32) {
    s.monde.stats = { ...statsV32(), ...s.monde.stats };
    for (const p of s.monde.planetes as Ancien[]) {
      p.occupation ??= null;
      p.garnison ??= {};
    }
    for (const j of s.monde.joueurs as Ancien[]) {
      j.occupations ??= [];
      j.immuniteCapture ??= 0;
    }
  }
  // v33 : les vitesses se comptent depuis le rythme de base (économie ×8, flottes ×4 : `RYTHME`) ; la partie garde son allure.
  if (s.version < 33) {
    s.monde.config.vitesseEco /= 8;
    s.monde.config.vitesseFlotte /= 4;
  }
  // v34 : coalitions (aucune en cours, compteurs à zéro) ; la date d'arrivée des reliques n'était pas notée
  // (zéro : leurs détenteurs sont censés les garder depuis toujours).
  if (s.version < 34) {
    s.monde.reliquesDepuis = reliquesJamaisPosees();
    s.monde.stats = { ...statsV34(), ...s.monde.stats };
    s.monde.coalitions = [];
    s.monde.prochainIdCoalition = 1;
  }
  // v35 : Réseau de laboratoires, Cryptographie, Postcombustion et Fortification, au niveau zéro.
  if (s.version < 35) for (const j of s.monde.joueurs as Ancien[]) for (const id of IDS_RECHERCHES) j.recherches[id] ??= 0;
  // v36 : siphonneurs et illusionnistes (compteurs à zéro ; personne n'en a).
  if (s.version < 36) s.monde.stats = { ...statsV36(), ...s.monde.stats };
  // v37 : le siphonneur s'appelait `passeur` (seule la version 36 en a connu).
  if (s.version === 36) migrerV36versV37(s.monde);
  // v38 : terraformeur, forages et enrichissements (niveau zéro, rapports d'espionnage compris).
  if (s.version < 38) {
    for (const p of s.monde.planetes as Ancien[]) migrerBatiments(p.batiments);
    for (const j of s.monde.joueurs as Ancien[]) {
      for (const id of IDS_RECHERCHES) j.recherches[id] ??= 0;
      for (const r of j.rapports as Ancien[]) migrerBatiments(r.batiments);
      for (const msg of j.messages as Ancien[]) if (msg.type === 'espionnage' && msg.rapport) migrerBatiments(msg.rapport.batiments);
    }
  }
  // v39 : la recherche Prospection est retirée (seule la version 38 l'a connue).
  if (s.version === 38) migrerV38versV39(s.monde);
  // v40 : un seul enrichissement, commun à toutes les ressources (les versions 38 et 39 en avaient deux).
  if (s.version === 38 || s.version === 39) migrerV39versV40(s.monde);
  const monde = depuisDonnees(s.monde);
  // Après migration, les caches (production, énergie) sont recalculés.
  if (migree) for (const p of monde.planetes) if (!p.detruite) recalculer(monde, p);
  if (s.version < 15) apresMigrationV15(monde);
  if (s.version < 26) planifierApparition(monde);
  return { monde, origineMs: s.origineMs ?? 0, enregistreeMs: s.enregistreeMs ?? 0, ...(typeof s.pauseMs === 'number' ? { pauseMs: s.pauseMs } : {}) };
}

// ── Migrations ──────────────────────────────────────────────────────────────

/** Les anciennes sauvegardes ont une forme connue mais non typée : on les manipule librement. */
type Ancien = Record<string, any>;

/**
 * Version 36 → 37 : le passeur devient le siphonneur. L'unité change de nom partout où elle est comptée
 * (planètes, flottes, files, rapports, mémoire des bots), comme le compteur `butinPasse` et le champ `passe`
 * des rapports de combat.
 */
function migrerV36versV37(d: Ancien): void {
  const renommer = (o: unknown): void => {
    if (o === null || typeof o !== 'object') return;
    if (Array.isArray(o)) {
      for (const x of o) renommer(x);
      return;
    }
    const a = o as Ancien;
    if ('passeur' in a) {
      a.siphonneur = a.passeur;
      delete a.passeur;
    }
    if (a.unite === 'passeur') a.unite = 'siphonneur';
    if (a.type === 'combat' && 'passe' in a) {
      a.siphonne = a.passe;
      delete a.passe;
    }
    for (const k in a) renommer(a[k]);
  };
  renommer(d);
  if ('butinPasse' in d.stats) {
    d.stats.butinSiphonne = d.stats.butinPasse;
    delete d.stats.butinPasse;
  }
}

/**
 * Version 23 → 24 : trésor du joueur. Les crédits de ses planètes et ceux des
 * cargaisons en vol y sont versés.
 */
function migrerV23versV24(d: Ancien): void {
  for (const j of d.joueurs as Ancien[]) {
    j.credits ??= 0;
    for (const id of j.planetes as number[]) {
      const p = d.planetes[id] as Ancien | null;
      if (!p?.stock) continue;
      j.credits += p.stock.credits ?? 0;
      p.stock.credits = 0;
    }
  }
  for (const f of d.flottes as Ancien[]) {
    const credits = f.cargaison?.credits ?? 0;
    if (credits <= 0) continue;
    d.joueurs[f.proprietaire].credits += credits;
    f.cargaison.credits = 0;
  }
}

/**
 * Version 24 → 25 : la recherche Sceaux de protection disparaît (27/11/2026). Tout ce qu'elle a coûté est
 * rendu, niveaux acquis et recherche en cours : le cristal et le mana à la planète principale (ou à celle
 * du laboratoire, pour la recherche en cours), les crédits au trésor. Ses points quittent le classement.
 */
function migrerV24versV25(d: Ancien): void {
  const cout = (niveau: number): Res => {
    const f = 2 ** (niveau - 1);
    return res(0, Math.floor(1500 * f), 0, { mana: Math.floor(1000 * f), credits: Math.floor(800 * f) });
  };
  const rendre = (j: Ancien, planete: number | undefined, c: Res): void => {
    const p = planete === undefined ? null : (d.planetes[planete] as Ancien | null);
    j.credits = (j.credits ?? 0) + c.credits;
    if (p?.stock && !p.detruite) crediter(p.stock, { ...c, credits: 0 });
  };
  for (const j of d.joueurs as Ancien[]) {
    const niveaux = j.recherches?.sceaux ?? 0;
    for (let n = 1; n <= niveaux; n++) {
      rendre(j, j.planetes[0], cout(n));
      j.pointsInvestis -= total(cout(n)) / 1000;
    }
    if (j.recherches) delete j.recherches.sceaux;
    j.pointsInvestis = Math.max(0, j.pointsInvestis ?? 0);
    const r = j.recherche;
    if (r?.id === 'sceaux') {
      rendre(j, r.planete, cout(r.niveau));
      j.recherche = null; // l'événement de fin de recherche devient caduc
    }
  }
}

/**
 * Version 20 → 21 : l'univers retient l'heure locale de sa création (déduite de
 * sa date d'origine). Les bots que la nouvelle horloge trouve éveillés, mais qui
 * dormaient d'après l'ancienne, se reconnectent dans l'heure (étalés, sans hasard).
 */
function migrerV20versV21(d: Ancien, origineMs: number): void {
  if (!origineMs) return;
  const heureDepart = heureLocaleDe(origineMs);
  d.config.heureDepart = heureDepart;
  const evenements = (d.file as FileExportee<Ancien & Evenement>).evenements;
  for (const [, ev] of evenements) {
    if (ev.type !== 'reveilBot') continue;
    const bot = (d.joueurs as Ancien[])[ev.joueur]?.bot as EtatBot | null | undefined;
    if (!bot || bot.inactif || dort(bot, d.t, heureDepart)) continue;
    ev.t = Math.min(ev.t, d.t + ((ev.joueur * 7919) % HEURE));
  }
  // Trié par date (puis par ordre d'insertion), le tableau reste un tas valide.
  evenements.sort(([sa, a], [sb, b]) => a.t - b.t || sa - sb);
}

/** Bâtiments manquants → 0 ; l'entrepôt de la version 1 disparaît (plus de stockage plafonné). */
/**
 * Version 38 → 39 : la recherche Prospection disparaît (le forage, à un seul niveau, ne demande plus que
 * l'Énergie). Son niveau est oublié ; celle qui était en cours est remboursée, comme à la perte d'un laboratoire.
 */
function migrerV38versV39(d: Ancien): void {
  for (const j of d.joueurs as Ancien[]) {
    delete j.recherches.prospection;
    if (j.recherche?.id === 'prospection') {
      const k = 2 ** (j.recherche.niveau - 1);
      const stock = d.planetes[j.recherche.planete]?.stock;
      if (stock) {
        stock.cristal += 600_000 * k;
        stock.hydrogene += 300_000 * k;
      }
      j.credits += 500_000 * k;
      j.recherche = null; // l'événement de fin devient caduc
    }
    if (j.fileRecherches) j.fileRecherches = j.fileRecherches.filter((r: Ancien) => r.id !== 'prospection');
  }
}

/**
 * Version 39 → 40 : l'enrichissement du mana et celui de l'uranium deviennent un seul bâtiment, commun à
 * toutes les ressources. Partout (planètes, rapports, chantiers, files), il prend le plus haut des deux niveaux.
 */
function migrerV39versV40(d: Ancien): void {
  const ANCIENS: unknown[] = ['enrichissementMana', 'enrichissementUranium'];
  const fondre = (o: unknown): void => {
    if (o === null || typeof o !== 'object') return;
    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) {
        if (ANCIENS.includes(o[i])) o[i] = 'enrichissement';
        else fondre(o[i]);
      }
      return;
    }
    const a = o as Ancien;
    if ('enrichissementMana' in a || 'enrichissementUranium' in a) {
      a.enrichissement = Math.max(a.enrichissementMana ?? 0, a.enrichissementUranium ?? 0);
      delete a.enrichissementMana;
      delete a.enrichissementUranium;
    }
    for (const k in a) {
      if (ANCIENS.includes(a[k])) a[k] = 'enrichissement';
      else fondre(a[k]);
    }
  };
  fondre(d);
}

function migrerBatiments(b: Ancien | undefined): void {
  if (!b) return;
  delete b.entrepot;
  for (const id of IDS_BATIMENTS) b[id] ??= 0;
}

/**
 * Version 14 → 15 : cycle de vie des bots. L'abandon n'est plus tiré d'avance :
 * la date prévue des bots encore actifs est oubliée. Planètes disparues
 * possibles (aucune pour l'instant).
 */
function migrerV14versV15(d: Ancien): void {
  d.planetesLibres ??= [];
  for (const j of d.joueurs as Ancien[]) {
    const b = j.bot;
    if (!b) continue;
    if (!b.inactif) b.abandon = null;
    b.pertesRecentes ??= 0;
    b.majPertes ??= d.t;
    b.derniereEvaluation ??= d.t;
  }
  for (const k of ['abandons', 'suppressions']) d.stats[k] ??= 0;
}

/**
 * Les inactifs d'une ancienne partie seront retirés comme les autres, 30 jours
 * après leur abandon (au plus tôt maintenant) ; des nouveaux venus les remplacent.
 */
function apresMigrationV15(m: Monde): void {
  for (const j of m.joueurs) {
    const b = j.bot;
    if (!b?.inactif) continue;
    const t = Math.max(m.t, (b.abandon ?? m.t) + REGLES.delaiSuppressionInactif);
    planifier(m, { t, type: 'suppressionJoueur', joueur: j.id });
  }
  maintenirPopulation(m);
}

/** Version 13 → 14 : espions (réseaux de corruption, contre-espionnage, solde). */
function migrerV13versV14(d: Ancien): void {
  d.reseaux ??= [];
  d.prochainIdReseau ??= 1;
  for (const p of d.planetes as Ancien[]) {
    p.infiltres ??= [];
    p.fuite ??= 0;
    p.prochaineRafle ??= null;
  }
  for (const j of d.joueurs as Ancien[]) {
    j.reseaux ??= [];
    j.prochainePaie ??= null;
    j.bilan.corrompu ??= 0;
    j.bilan.corruptionSubie ??= 0;
  }
  for (const k of ['corruption', 'potsDeVin', 'soldes', 'espionsPris', 'deserteurs']) d.stats[k] ??= 0;
}

/** Version 1 → 2 : bâtiments ajoutés, messages. (Silos et cases de la v2 n'existent plus depuis la v5.) */
function migrerV1versV2(d: Ancien): void {
  for (const p of d.planetes as Ancien[]) migrerBatiments(p.batiments);
  for (const j of d.joueurs as Ancien[]) {
    for (const r of j.rapports as Ancien[]) migrerBatiments(r.batiments);
    j.messages ??= [];
    for (const msg of j.messages as Ancien[]) if (msg.type === 'espionnage' && msg.rapport) migrerBatiments(msg.rapport.batiments);
  }
  d.prochainIdMessage ??= 1;
}

/**
 * Version 2 → 3 : quatre nouvelles ressources (ajoutées à zéro partout où il y
 * a des ressources : stocks, cargaisons, débris, rapports, messages…),
 * gisements, file de caserne, nouveaux bâtiments, bourse vide.
 */
function migrerV2versV3(d: Ancien): void {
  completerRessources(d);
  const meres = new Set<number>((d.joueurs as Ancien[]).map((j) => j.planetes[0]).filter((id) => id !== undefined));
  for (const p of d.planetes as Ancien[]) {
    migrerBatiments(p.batiments);
    p.gisements = meres.has(p.id) ? { mana: 0, uranium: 0 } : gisementsEn(d.config.graine, p.coord);
    p.caserne ??= [];
    // Comme une nouvelle partie : un peu de nourriture et de crédits pour démarrer.
    if (meres.has(p.id)) {
      p.stock.nourriture += REGLES.stockDepart.nourriture;
      p.stock.credits += REGLES.stockDepart.credits;
    }
  }
  d.bourse ??= bourseVide();
  d.stats.transactions ??= 0;
  d.stats.conversions ??= 0;
}

/** Version 3 → 4 : centre d'espionnage, hackers et leur file de formation, bilans de piratage. */
function migrerV3versV4(d: Ancien): void {
  for (const p of d.planetes as Ancien[]) {
    migrerBatiments(p.batiments);
    p.agents ??= {};
    p.fileEspionnage ??= [];
  }
  for (const j of d.joueurs as Ancien[]) {
    j.bilan.pirate ??= 0;
    j.bilan.pirateSubi ??= 0;
    if (j.bot) j.bot.hackersHostiles ??= 0;
    for (const r of j.rapports as Ancien[]) migrerBatiments(r.batiments);
  }
  d.stats.piratage ??= 0;
}

/** Bâtiments supprimés en version 5, avec leurs anciens coûts (remboursements et points). */
const SUPPRIMES_V5: Record<string, { coutBase: Res; facteur: number }> = {
  siloMetal: { coutBase: res(1000, 0), facteur: 2 },
  siloCristal: { coutBase: res(1000, 500), facteur: 2 },
  reservoirH: { coutBase: res(1000, 1000), facteur: 2 },
  entrepotLogistique: { coutBase: res(1200, 800), facteur: 2 },
  remodeleur: { coutBase: res(0, 48_000, 95_000), facteur: 2 },
};

function coutAncien(id: string, niveau: number): Res {
  const { coutBase, facteur } = SUPPRIMES_V5[id];
  const c = res();
  for (const k of RESSOURCES) c[k] = Math.floor(coutBase[k] * facteur ** (niveau - 1));
  return c;
}

/**
 * Version 4 → 5 : plus de stockage plafonné ni de cases. Silos, entrepôt
 * logistique et remodeleur disparaissent : une construction en cours est
 * remboursée, et leurs points sont retirés du classement.
 */
function migrerV4versV5(d: Ancien): void {
  const joueurs = d.joueurs as Ancien[];
  for (const p of d.planetes as Ancien[]) {
    delete p.capacite;
    delete p.cases;
    const j = joueurs[p.proprietaire];
    for (const id of Object.keys(SUPPRIMES_V5)) {
      for (let n = 1; n <= (p.batiments[id] ?? 0); n++) j.pointsInvestis -= total(coutAncien(id, n)) / 1000;
      delete p.batiments[id];
    }
    const c = p.construction;
    if (c && Object.hasOwn(SUPPRIMES_V5, c.batiment)) {
      crediter(p.stock, coutAncien(c.batiment, c.niveau));
      p.construction = null; // l'événement de fin de construction devient caduc
    }
  }
  for (const j of joueurs) {
    j.pointsInvestis = Math.max(0, j.pointsInvestis);
    for (const r of j.rapports as Ancien[]) if (r.batiments) for (const id of Object.keys(SUPPRIMES_V5)) delete r.batiments[id];
  }
}

/** Version 5 → 6 : recherches mystiques (arcanes, divination, entraînement ; les Sceaux, retirés depuis), à zéro. */
function migrerV5versV6(d: Ancien): void {
  for (const j of d.joueurs as Ancien[]) for (const id of IDS_RECHERCHES) j.recherches[id] ??= 0;
}

/** Version 6 → 7 : réacteur à fission et Fission contrôlée, à zéro. */
function migrerV6versV7(d: Ancien): void {
  for (const j of d.joueurs as Ancien[]) for (const id of IDS_RECHERCHES) j.recherches[id] ??= 0;
  for (const p of d.planetes as Ancien[]) migrerBatiments(p.batiments);
}

/** Version 7 → 8 : abri (hangar, bunker), missiles, silo, générateurs et bouclier anti-nucléaire. */
function migrerV7versV8(d: Ancien): void {
  for (const j of d.joueurs as Ancien[]) for (const id of IDS_RECHERCHES) j.recherches[id] ??= 0;
  for (const p of d.planetes as Ancien[]) {
    migrerBatiments(p.batiments);
    p.abri ??= {};
    p.abriParDefaut ??= false;
    p.missiles ??= {};
    p.bouclierNucleaire ??= { valeur: 0, t: d.t };
  }
  d.stats.frappes ??= 0;
}

/** Tout objet qui ressemble à des ressources (métal, cristal, hydrogène) reçoit les nouvelles, à zéro. */
function completerRessources(x: unknown): void {
  if (Array.isArray(x)) {
    for (const e of x) completerRessources(e);
  } else if (x && typeof x === 'object') {
    const o = x as Ancien;
    if ('metal' in o && 'cristal' in o && 'hydrogene' in o) for (const r of RESSOURCES) o[r] ??= 0;
    for (const v of Object.values(o)) completerRessources(v);
  }
}

/**
 * Ouvre une sauvegarde et rattrape le temps écoulé depuis : le monde a continué
 * de vivre pendant l'absence du joueur. `rattrape` : durée de jeu simulée (s).
 * Une partie enregistrée en pause n'a rien à rattraper au-delà de l'heure de sa pause.
 */
export async function reprendrePartie(
  texte: string,
  options: OptionsRattrapage & { maintenantMs?: number } = {},
): Promise<PartieChargee & { rattrape: number }> {
  const partie = deserialiser(texte);
  const avant = partie.monde.t;
  await rattraper(partie.monde, dateDeJeu(partie.origineMs, partie.pauseMs ?? options.maintenantMs ?? Date.now()), options);
  return { ...partie, rattrape: partie.monde.t - avant };
}
