/**
 * Contenu et équilibrage du jeu.
 *
 * Tout ce qui se règle vit ici : ressources, coûts, croissance, production,
 * unités, tir rapide, magie, vol, gisements, bourse. Le jeu reprend les fondations
 * du genre, avec ses propres noms, ses propres valeurs et ses propres idées
 * (troupes, magie, bourse). Le reste du moteur ne contient aucune constante
 * d'équilibrage : ajuste ce fichier, puis relance la simulation sans interface.
 */

// ── Rythme ──────────────────────────────────────────────────────────────────

/**
 * Rythme de l'univers à la vitesse ×1, pour l'économie et pour les flottes : les deux se règlent à part
 * (`vitesseEco` et `vitesseFlotte` de l'univers, qui multiplient ce rythme ; voir `rythmeEco` et `rythmeFlotte`).
 * - `eco` : productions et consommations horaires, soldes, recharge du bouclier anti-nucléaire, plafond de la
 *   protection des débutants (multipliés) ; durées de construction, de recherche et de formation, période des
 *   rafles (divisées).
 * - `flotte` : durées de vol, d'infiltration des espions et de vol des missiles, recharge du portail (divisées).
 * Les valeurs de ce fichier sont écrites pour un rythme de 1 : une mine de base 34 donne 34 × 8 par heure à ×1.
 */
export const RYTHME = { eco: 8, flotte: 4 } as const;

// ── Ressources ──────────────────────────────────────────────────────────────

export interface Res {
  metal: number;
  cristal: number;
  hydrogene: number;
  nourriture: number;
  credits: number;
  mana: number;
  uranium: number;
}

export const RESSOURCES = ['metal', 'cristal', 'hydrogene', 'nourriture', 'credits', 'mana', 'uranium'] as const;
export type IdRessource = (typeof RESSOURCES)[number];

/** Tout s'échange à la bourse contre des crédits (les crédits sont la monnaie). */
export const ECHANGEABLES = ['metal', 'cristal', 'hydrogene', 'nourriture', 'mana', 'uranium'] as const;
export type IdEchangeable = (typeof ECHANGEABLES)[number];

/** Ce qu'une attaque peut piller : tout sauf les crédits, qui se piratent (voir les hackers). */
export const PILLABLES = ['metal', 'cristal', 'hydrogene', 'nourriture', 'mana', 'uranium'] as const;

/** Métal, cristal, hydrogène, puis les autres ressources par leur nom. */
export function res(metal = 0, cristal = 0, hydrogene = 0, autres: Partial<Res> = {}): Res {
  return { metal, cristal, hydrogene, nourriture: 0, credits: 0, mana: 0, uranium: 0, ...autres };
}

/** Coût décrit par ressource : cout({ nourriture: 60, credits: 40 }). */
export function cout(r: Partial<Res>): Res {
  return res(0, 0, 0, r);
}

/**
 * Valeur relative d'une unité de chaque ressource, en crédits : sert à
 * comparer coûts, butins et rentabilités, et de prix de départ à la bourse.
 */
export const VALEUR: Readonly<Res> = res(1, 1.5, 3, { nourriture: 1, credits: 1, mana: 8, uranium: 6 });

/** Poids de chaque ressource dans les durées de construction. */
export const POIDS_DUREE: Readonly<Res> = res(1, 1, 0, { nourriture: 1, credits: 1, mana: 2, uranium: 2 });

// ── Identifiants ────────────────────────────────────────────────────────────

export type IdBatiment =
  | 'mineMetal'
  | 'mineCristal'
  | 'extracteurH'
  | 'fermeHydroponique'
  | 'comptoir'
  | 'puitsMana'
  | 'mineUranium'
  | 'centraleSolaire'
  | 'centraleFusion'
  | 'reacteurFission'
  | 'usineRobotique'
  | 'fabriqueMoleculaire'
  | 'chantierSpatial'
  | 'caserne'
  | 'tourArcanes'
  | 'centreEspionnage'
  | 'siloMissiles'
  | 'generateurBouclier'
  | 'domeBouclier'
  | 'portail'
  | 'laboratoire'
  | 'terraformeur'
  | 'forageMana'
  | 'forageUranium'
  | 'enrichissement';

export type IdRecherche =
  | 'energie'
  | 'informatique'
  | 'espionnage'
  | 'propulsion'
  | 'armement'
  | 'bouclier'
  | 'blindage'
  | 'astrophysique'
  | 'soutes'
  | 'arcanes'
  | 'divination'
  | 'entrainementMystique'
  | 'fissionControlee'
  | 'ogives'
  | 'reseauLaboratoires'
  | 'cryptographie'
  | 'postcombustion'
  | 'fortification';

/**
 * Unités mobiles : vaisseaux, mais aussi troupes au sol et unités magiques.
 * Ces dernières voyagent dans les soutes des vaisseaux et combattent avec eux.
 */
export type IdVaisseau =
  | 'sonde'
  | 'navette'
  | 'cargo'
  | 'chasseur'
  | 'fregate'
  | 'intercepteur'
  | 'croiseur'
  | 'cuirasse'
  | 'cuirasseNucleaire'
  | 'lancier'
  | 'pilonneur'
  | 'leviathan'
  | 'recycleur'
  | 'colonisateur'
  | 'infanterie'
  | 'specialiste'
  | 'ingenieur'
  | 'char'
  | 'charNucleaire'
  | 'maitreMagicien'
  | 'envouteur'
  | 'exorciste'
  | 'kamikaze'
  | 'technoPretre'
  | 'mageOffensif'
  | 'mageDefensif'
  | 'invocateur'
  | 'siphonneur'
  | 'illusionniste';

export type IdDefense = 'tourelle' | 'laser' | 'canonLourd' | 'plasma';

export type IdUnite = IdVaisseau | IdDefense;

export interface Prerequis {
  batiments?: Partial<Record<IdBatiment, number>>;
  recherches?: Partial<Record<IdRecherche, number>>;
}

/** Bâtiment ou recherche : coût du niveau N = coutBase × facteur^(N-1). */
export interface DefNiveau {
  nom: string;
  coutBase: Res;
  facteur: number;
  prerequis: Prerequis;
  /** À partir du niveau `des`, s'y ajoute `base × facteur^(N - des)` uranium. */
  uranium?: { des: number; base: number };
}

/** Bâtiment où une unité est produite (chaque niveau accélère la production). */
export type Atelier = 'chantierSpatial' | 'caserne' | 'tourArcanes' | 'centreEspionnage' | 'siloMissiles';

/**
 * Sorts joués avant le premier round :
 * - exorcisme : chaque exorciste annule le sort d'un mage kamikaze adverse
 *   (qui ne se sacrifie pas), à défaut celui d'un envoûteur ;
 * - envoûtement : chaque envoûteur fait passer dans son camp, pour de bon,
 *   une unité mobile adverse tirée au hasard ;
 * - kamikaze : chaque mage se sacrifie et détruit une unité adverse tirée au
 *   hasard (défenses comprises).
 * Pendant les rounds :
 * - martyre : chaque techno-prêtre tué au combat détruit, en tombant, une
 *   unité adverse tirée au hasard (défenses comprises).
 * Les unités magiques et les unités « immunisées » ne sont jamais visées.
 *
 * Sorts de combat, lancés à chaque round, que les exorcistes n'arrêtent pas :
 * - deflagration : `degatsMagiques` de dégâts par mage, répartis sur toutes
 *   les unités adverses comme des tirs, unités magiques et léviathan compris.
 *   Ils ignorent les boucliers des unités ; seuls les dômes et l'égide adverse
 *   les arrêtent ;
 * - egide : un dôme mobile. Chaque round, chaque mage vivant absorbe `egide`
 *   dégâts parmi les tirs et les sorts qui visent son camp, avant les unités
 *   (après les dômes de la planète), quelle que soit la taille des tirs ;
 * - invocation : l'attaque de chaque invocateur est multipliée par
 *   1 + `invocation` × log10(nombre d'invocateurs du camp), calculé à chaque
 *   round sur les vivants.
 * Hors des sorts lancés sur l'adversaire (les exorcistes n'y font rien, aucun tirage) :
 * - illusion : après les sorts d'avant combat, chaque illusionniste crée
 *   `leurres` leurres dans son camp. Un leurre compte comme une unité pour la
 *   répartition des tirs et des déflagrations, et disparaît au premier qu'il
 *   reçoit, quelle que soit sa taille. Il ne tire pas, ne laisse pas de débris,
 *   et aucun sort ne le vise. Les défenses ne le visent pas non plus. Un camp
 *   qui n'a plus que des leurres a perdu.
 *   Hors combat, les leurres des illusionnistes en position faussent les
 *   rapports d'espionnage (voir `rapportEspionnage` dans flottes.ts) ;
 * - siphon : après une victoire sur une planète, chaque siphonneur survivant
 *   envoie `siphon` de butin directement sur la planète de départ, sans soute
 *   (voir `piller` dans flottes.ts).
 * La Maîtrise des arcanes joue pour la déflagration le rôle de l'Armement
 * (avec l'Entraînement mystique, comme toute unité au sol), renforce l'égide
 * comme les Boucliers le bouclier, et grossit le bonus de l'invocation :
 * +`MAGIE.puissance` par niveau. L'attaque de base de l'invocateur suit
 * l'Armement, comme celle de l'infanterie. Elle multiplie de même le nombre de
 * leurres de l'illusionniste et le butin du siphonneur.
 */
export type Sort = 'exorcisme' | 'envoutement' | 'kamikaze' | 'martyre' | 'deflagration' | 'egide' | 'invocation' | 'illusion' | 'siphon';

/** Sorts qui tirent leurs effets au hasard : un combat qui en a se simule plusieurs fois. */
export const SORTS_ALEATOIRES: ReadonlySet<Sort> = new Set<Sort>(['exorcisme', 'envoutement', 'kamikaze', 'martyre']);

export interface DefUnite {
  nom: string;
  cout: Res;
  attaque: number;
  bouclier: number;
  /** Points de structure ; par défaut (métal + cristal) / 10. */
  coque?: number;
  prerequis: Prerequis;
  /** Bâtiment de production (chantier spatial par défaut). */
  atelier?: Atelier;
  /**
   * Tir rapide : contre une cible de ce type, chaque tir a une chance
   * (1 - 1/n) d'être suivi d'un autre tir dans le même round. En moyenne :
   * n tirs contre une flotte composée uniquement de cette cible.
   */
  tirRapide?: Partial<Record<IdUnite, number>>;
  sort?: Sort;
  /** Insensible aux sorts adverses. */
  immuniseMagie?: boolean;
  /** Déflagration : dégâts magiques par round (voir `Sort`). */
  degatsMagiques?: number;
  /** Déflagration : contre un vaisseau plus gros que `coqueReference`, dégâts × √(coque / référence), au plus × `rongeMax` (voir `Sort`). */
  coqueReference?: number;
  rongeMax?: number;
  /** Égide : dégâts absorbés par round pour tout son camp (voir `Sort`). */
  egide?: number;
  /** Invocation : gain d'attaque par décade d'invocateurs (voir `Sort`). */
  invocation?: number;
  /** Illusion : leurres créés par illusionniste au début du combat (voir `Sort`). */
  leurres?: number;
  /** Siphon : butin que chaque siphonneur envoie sur la planète de départ, sans soute (voir `Sort`). */
  siphon?: number;
  /** Maître : sa garde arcanique grossit son bouclier, et son aura les sorts de son camp (voir MAGIE). */
  aura?: boolean;
}

export interface DefVaisseau extends DefUnite {
  vitesse: number;
  cargo: number;
  /** Consommation d'hydrogène de référence. */
  conso: number;
  /** Troupe ou unité magique : ne vole pas seule, voyage dans les soutes. */
  terrestre?: boolean;
  /** Place occupée dans une soute. */
  encombrement?: number;
}

// ── Bâtiments ───────────────────────────────────────────────────────────────

export const BATIMENTS: Record<IdBatiment, DefNiveau> = {
  // Facteur 1,48 au lieu de 1,5 : on attendait toujours le métal. À 1,46, il finissait au prix plancher (A/B du 25/11/2026).
  mineMetal: { nom: 'Mine de métal', coutBase: res(70, 18), facteur: 1.48, prerequis: {} },
  mineCristal: { nom: 'Mine de cristal', coutBase: res(55, 30), facteur: 1.6, prerequis: {} },
  extracteurH: { nom: "Extracteur d'hydrogène", coutBase: res(240, 75), facteur: 1.5, prerequis: {} },
  fermeHydroponique: { nom: 'Ferme hydroponique', coutBase: res(120, 60), facteur: 1.5, prerequis: {} },
  // Les crédits financent recherches, vaisseaux et troupes : le comptoir est une mine comme une autre.
  comptoir: { nom: 'Comptoir commercial', coutBase: res(90, 45), facteur: 1.5, prerequis: {} },
  // Base ÷ 2 et facteur 1,5 (500/800 et 1,6 avant, A/B du 28/11/2026) : un niveau s'amortissait 9 à 13 fois
  // plus lentement que l'extracteur d'hydrogène. Le mana produit part dans la défense magique (0,86 × sa valeur au jour 180).
  puitsMana: {
    nom: 'Puits de mana',
    coutBase: res(250, 400),
    facteur: 1.5,
    prerequis: { recherches: { energie: 2 } },
  },
  mineUranium: {
    nom: "Mine d'uranium",
    coutBase: res(800, 400),
    facteur: 1.6,
    prerequis: { recherches: { energie: 3 } },
  },
  centraleSolaire: { nom: 'Centrale solaire', coutBase: res(85, 35), facteur: 1.5, prerequis: {} },
  // Facteur 1,5 comme le solaire (1,8 avant) : elle doit rester plus efficace que lui, l'hydrogène étant son prix.
  centraleFusion: {
    nom: 'Centrale à fusion',
    coutBase: res(950, 380, 190),
    facteur: 1.5,
    prerequis: { batiments: { extracteurH: 5 }, recherches: { energie: 3 } },
  },
  // Beaucoup d'énergie, mais il brûle de l'uranium en continu (voir PRODUCTION). Facteur 1,5 comme les
  // autres centrales (1,8 avant, A/B du 27/11/2026) : son intérêt ne s'érode plus aux niveaux élevés.
  reacteurFission: {
    nom: 'Réacteur à fission',
    coutBase: res(2500, 1500, 500, { uranium: 500 }),
    facteur: 1.5,
    prerequis: { recherches: { fissionControlee: 5 } },
  },
  usineRobotique: { nom: 'Usine robotisée', coutBase: res(420, 130, 180), facteur: 2, prerequis: {} },
  fabriqueMoleculaire: {
    nom: 'Fabrique moléculaire',
    coutBase: res(850_000, 420_000, 110_000, { uranium: 40_000 }),
    facteur: 2,
    prerequis: { batiments: { usineRobotique: 10 }, recherches: { informatique: 10 } },
  },
  chantierSpatial: {
    nom: 'Chantier spatial',
    coutBase: res(450, 220, 90),
    facteur: 2,
    prerequis: { batiments: { usineRobotique: 2 } },
  },
  caserne: {
    nom: 'Caserne',
    coutBase: res(400, 200, 0, { nourriture: 100 }),
    facteur: 2,
    prerequis: { batiments: { usineRobotique: 1 } },
  },
  // Sans laboratoire sur place : une colonie riche en mana peut former ses propres mages.
  tourArcanes: {
    nom: 'Tour des arcanes',
    coutBase: res(2000, 3000, 800),
    facteur: 2,
    prerequis: { batiments: { caserne: 2 }, recherches: { energie: 3 } },
  },
  centreEspionnage: {
    nom: "Centre d'espionnage",
    coutBase: res(600, 1000, 300),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 2 }, recherches: { informatique: 2 } },
  },
  // Stocke les missiles (voir MISSILES) ; chaque niveau ajoute des emplacements.
  siloMissiles: {
    nom: 'Silo à missiles',
    coutBase: res(12_000, 8000, 2000),
    facteur: 2,
    prerequis: { recherches: { ogives: 1 } },
  },
  // Chaque niveau est un générateur de plus, au même prix (facteur 1) : le
  // bouclier anti-nucléaire vaut 100 × √(niveau), et chaque générateur consomme de l'énergie.
  generateurBouclier: {
    nom: 'Générateur de bouclier anti-nucléaire',
    coutBase: res(5000, 8000, 2000, { uranium: 300 }),
    facteur: 1,
    prerequis: { batiments: { laboratoire: 5 }, recherches: { energie: 5, bouclier: 3 } },
  },
  // Même principe que le générateur : chaque niveau est un dôme de plus, au même prix.
  // Les dômes absorbent les tirs ennemis à chaque round de combat (voir DOME).
  domeBouclier: {
    nom: 'Dôme de bouclier',
    coutBase: res(15_000, 12_000, 4000),
    facteur: 1,
    prerequis: { batiments: { chantierSpatial: 4 }, recherches: { energie: 4, bouclier: 4 } },
  },
  // Saut instantané entre deux planètes du joueur (voir PORTAIL) : il arrive après les premières colonies.
  portail: {
    nom: 'Portail',
    coutBase: res(60_000, 90_000, 30_000, { credits: 40_000 }),
    facteur: 2,
    prerequis: { batiments: { chantierSpatial: 6 }, recherches: { propulsion: 7, energie: 6 } },
  },
  laboratoire: { nom: 'Laboratoire', coutBase: res(220, 420, 180), facteur: 2, prerequis: {} },

  // ── Aménagement de la planète (3 décembre 2026 ; voir TERRAFORMATION et GISEMENTS) ──
  // Chaque niveau relève tous les rendements de la planète. Il se paie surtout en métal et en uranium, et double
  // à chaque niveau : le premier vaut une mine de métal de niveau 32, et ne s'amortit que sur une planète développée
  // (une planète médiane du jour 360 produit 12,6 M par jour : 32 jours pour le premier niveau, 64 pour le deuxième).
  // Ni le terraformeur ni les forages ne coûtent de crédits (choix du joueur, 4 décembre 2026) : payés d'abord pour
  // moitié en crédits, ces bâtiments vidaient le trésor des bots, qui ne formaient plus de flotte, quand le métal
  // s'entassait. La part de crédits est passée en métal, à valeur égale.
  terraformeur: {
    nom: 'Terraformeur',
    coutBase: res(11_000_000, 2_000_000, 0, { uranium: 1_000_000 }),
    facteur: 2,
    // Fabrique moléculaire 2 (choix du joueur, 4 décembre 2026 ; d'abord usine robotisée 10).
    prerequis: { batiments: { fabriqueMoleculaire: 2 }, recherches: { energie: 8 } },
  },
  // Forage profond : crée un gisement de richesse `GISEMENTS.richesseForee` là où l'emplacement n'en a pas. Un seul
  // niveau (choix du joueur, 4 décembre 2026) : la suite passe par l'enrichissement. Sans mana ni uranium
  // dans son coût (celui qui fore n'en a pas). La recherche Prospection, qui l'ouvrait, a été retirée le même
  // jour : il ne demande plus que l'Énergie. Une colonie capturée garde son forage (voir occupation.ts).
  forageMana: {
    nom: 'Forage de mana',
    coutBase: res(5_500_000, 2_000_000, 500_000),
    facteur: 3,
    prerequis: { recherches: { energie: 8 } },
  },
  forageUranium: {
    nom: "Forage d'uranium",
    coutBase: res(3_600_000, 1_000_000, 300_000),
    facteur: 3,
    prerequis: { recherches: { energie: 8 } },
  },
  // Enrichissement : un seul bâtiment pour toutes les ressources sauf les crédits (choix du joueur, 4 décembre
  // 2026 ; il y en avait d'abord un par ressource rare, +0,25 par niveau, triplé à chaque fois). Chaque niveau
  // ajoute `ENRICHISSEMENT.parNiveau` à chaque richesse et coûte le double du précédent. Son coût est celui
  // que le joueur a fixé le 4 décembre 2026 : métal, cristal, hydrogène, 10 M de nourriture et 1 M de mana.
  // Il a d'abord compris 1 M d'uranium et 2 M de crédits, retirés le même jour (les crédits passés en métal à
  // valeur égale) : un bot paisible met de côté presque tout le coût de son prochain bâtiment, et ses unités,
  // qui coûtent toutes des crédits, n'en avaient plus (marchands et mineurs y perdaient 40 à 60 % de leur
  // flotte). Le mana, retiré lui aussi un moment, est revenu : sans ce débouché, son prix tombait au plancher.
  // Le premier vaut 47 M : sur une planète aux mines 33, il s'amortit en 35 jours, les suivants en 70, 139, 278.
  enrichissement: {
    nom: 'Enrichissement',
    coutBase: res(17_000_000, 4_000_000, 2_000_000, { nourriture: 10_000_000, mana: 1_000_000 }),
    facteur: 2,
    // Il vient après le terraformeur (choix du joueur, 4 décembre 2026 ; d'abord usine robotisée 10).
    prerequis: { batiments: { terraformeur: 1 }, recherches: { energie: 8 } },
  },
};

// ── Recherches ──────────────────────────────────────────────────────────────

// La recherche se finance aussi en crédits (environ un quart de son coût).
export const RECHERCHES: Record<IdRecherche, DefNiveau> = {
  energie: {
    nom: 'Énergie',
    coutBase: res(0, 850, 400, { credits: 300 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 1 } },
  },
  informatique: {
    nom: 'Informatique',
    coutBase: res(0, 420, 650, { credits: 250 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 1 } },
  },
  espionnage: {
    nom: 'Espionnage',
    coutBase: res(220, 1000, 220, { credits: 350 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 3 } },
  },
  propulsion: {
    nom: 'Propulsion',
    coutBase: res(450, 0, 650, { credits: 250 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 1 }, recherches: { energie: 1 } },
  },
  // Recherches militaires : de l'uranium au-delà du niveau 6.
  armement: {
    nom: 'Armement',
    coutBase: res(850, 220, 0, { credits: 250 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 4 } },
    uranium: { des: 6, base: 600 },
  },
  bouclier: {
    nom: 'Boucliers',
    coutBase: res(220, 650, 0, { credits: 200 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 6 }, recherches: { energie: 3 } },
    uranium: { des: 6, base: 500 },
  },
  blindage: {
    nom: 'Blindage',
    coutBase: res(1000, 0, 0, { credits: 250 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 2 } },
    uranium: { des: 6, base: 600 },
  },
  astrophysique: {
    nom: 'Astrophysique',
    coutBase: res(4200, 8500, 4200, { credits: 4000 }),
    facteur: 1.75,
    prerequis: { batiments: { laboratoire: 3 }, recherches: { espionnage: 4, propulsion: 3 } },
  },
  // +`REGLES.bonusSoutesParNiveau` de capacité de soute par niveau : butin, transports, troupes embarquées.
  soutes: {
    nom: 'Ingénierie des soutes',
    coutBase: res(1200, 2000, 600, { credits: 800 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 3 }, recherches: { propulsion: 3 } },
  },

  // ── Recherches mystiques : elles se paient surtout en mana (voir MAGIE). ──
  arcanes: {
    nom: 'Maîtrise des arcanes',
    coutBase: res(0, 2000, 0, { mana: 1500, credits: 1000 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 4, tourArcanes: 1 } },
  },
  divination: {
    nom: 'Divination',
    coutBase: res(0, 1500, 500, { mana: 800, credits: 500 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 3 }, recherches: { espionnage: 2 } },
  },
  entrainementMystique: {
    nom: 'Entraînement mystique',
    coutBase: res(1000, 500, 0, { nourriture: 1000, mana: 800, credits: 500 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 3, caserne: 3 } },
  },

  // ── Uranium ──
  fissionControlee: {
    nom: 'Fission contrôlée',
    coutBase: res(2000, 4000, 1000, { uranium: 1000, credits: 1500 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 6 }, recherches: { energie: 5 } },
  },
  ogives: {
    nom: 'Ogives nucléaires',
    coutBase: res(3000, 5000, 2000, { uranium: 1500, credits: 2000 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 6 }, recherches: { fissionControlee: 1, armement: 4 } },
  },

  // ── Technologies du 3 décembre 2026 (voir TECHNOS) ──
  // Chaque niveau ajoute au laboratoire qui mène la recherche le niveau d'un autre laboratoire du joueur.
  reseauLaboratoires: {
    nom: 'Réseau de laboratoires',
    coutBase: res(3000, 6000, 2000, { credits: 3000 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 6 }, recherches: { informatique: 6 } },
  },
  // Force des hackers, en attaque comme en défense : elle se paie surtout en crédits.
  cryptographie: {
    nom: 'Cryptographie',
    coutBase: res(0, 1500, 0, { credits: 2500 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 4 }, recherches: { informatique: 4, espionnage: 3 } },
  },
  // Vitesse des vaisseaux lents : elle se paie surtout en hydrogène (qui ne compte pas dans la durée).
  postcombustion: {
    nom: 'Postcombustion',
    coutBase: res(600, 0, 4000, { credits: 600 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 5 }, recherches: { propulsion: 5 } },
  },
  // Part des défenses détruites remise en état après un combat.
  fortification: {
    nom: 'Fortification',
    coutBase: res(2000, 1000, 0, { credits: 800 }),
    facteur: 2,
    prerequis: { batiments: { laboratoire: 4 }, recherches: { blindage: 3 } },
  },
};

/**
 * Réglages des technologies du 3 décembre 2026 :
 * - Réseau de laboratoires : chaque niveau ajoute au laboratoire qui mène une recherche le niveau d'un
 *   autre laboratoire du joueur, les plus hauts d'abord (voir `laboratoireEffectif`) ;
 * - Cryptographie : chaque niveau donne `bonusCryptographie` de force aux hackers, en attaque comme en
 *   défense ; au piratage, ce sont les forces qui se comparent (voir `forceHackers`) ;
 * - Postcombustion : chaque niveau donne `bonusPostcombustion` de vitesse aux vaisseaux lents, ceux dont
 *   la vitesse de base est sous `vitesseLente` (voir `vitesseFlotte`) ;
 * - Fortification : chaque niveau ajoute `bonusFortification` à la part des défenses détruites remise en
 *   état après un combat (`REGLES.reconstructionDefenses`), jusqu'à `reconstructionMax`.
 */
export const TECHNOS = {
  bonusCryptographie: 0.05,
  bonusPostcombustion: 0.05,
  vitesseLente: 11_000,
  bonusFortification: 0.02,
  reconstructionMax: 0.9,
} as const;

/**
 * Usages de l'uranium hors coûts :
 * - Fission contrôlée : +`bonusProductionFission` de production des bâtiments
 *   producteurs par niveau ;
 * - munitions à l'uranium (dès Armement `armementMunitions`) : +`bonusMunitions`
 *   d'attaque pour un combat, contre `uraniumParAttaque` uranium par point
 *   d'attaque de base engagé. L'attaquant les charge au départ de sa flotte
 *   (option) ; un défenseur les prend automatiquement dans le stock de sa
 *   planète, et le bonus est réduit s'il n'y en a pas assez.
 */
export const URANIUM = {
  bonusProductionFission: 0.03,
  armementMunitions: 6,
  bonusMunitions: 0.2,
  uraniumParAttaque: 0.01,
} as const;

/**
 * Effets des recherches mystiques :
 * - Maîtrise des arcanes : chaque sort du joueur porte sur `1 + puissance ×
 *   niveau` cibles en moyenne (envoûtements, kamikazes, exorcismes) ; les
 *   sorts de combat gagnent autant (dégâts de la déflagration, bouclier de
 *   l'égide, bonus de l'invocation), comme les leurres de l'illusionniste et
 *   le butin du siphonneur ;
 *   elle renforce aussi les maîtres magiciens, qui n'ont pas de sort :
 *   - garde arcanique : +`gardeParNiveau` de bouclier par niveau ;
 *   - aura : au combat, les sorts de leur camp gagnent `auraParNiveau` par
 *     niveau quand il y a un maître pour `lanceursParMaitre` lanceurs de
 *     sorts, et la part correspondante s'il y en a moins. Elle se mesure
 *     au début du combat, sur les unités engagées (un maître à l'abri ou
 *     resté à la tour n'y est pas), et vaut pour tout le combat. Le butin
 *     des siphonneurs, pris après la victoire, n'en profite pas ;
 * - Divination : `detailParNiveau` de détail en plus dans ses rapports
 *   d'espionnage ; à partir de `niveauFlottesHostiles`, la composition des
 *   flottes ennemies en approche est connue ;
 * - Entraînement mystique : comme l'armement et le blindage, mais pour les
 *   seules unités au sol (troupes et unités magiques).
 *
 * Les lanceurs de sorts, les mages de combat et les maîtres eux-mêmes sont
 * formés à la tour des arcanes, au rythme des maîtres magiciens en position
 * sur la planète (pas à l'abri, pas en vol). Un
 * maître seul forme au rythme d'un atelier de niveau 0 ; N maîtres, N ×
 * `formationParMaitre` fois plus vite, sans plafond. Sans maître, la tour forme
 * seule, au rythme `formationSansMaitre`.
 */
export const MAGIE = {
  puissance: 0.1,
  detailParNiveau: 1,
  niveauFlottesHostiles: 3,
  formationParMaitre: 1,
  formationSansMaitre: 0.25,
  gardeParNiveau: 0.1,
  auraParNiveau: 0.03,
  lanceursParMaitre: 10,
} as const;

// ── Unités mobiles ──────────────────────────────────────────────────────────
//
// Échelle des rôles : fourrage (chasseur) → ligne (frégate, croiseur, cuirassé)
// → spécialistes (intercepteur contre les légers, lancier contre les gros,
// pilonneur contre les défenses) → vaisseau amiral (léviathan). Le tir rapide
// organise les contres. Les armes de destruction massive coûtent de l'uranium.
//
// Les troupes au sol et les unités magiques voyagent dans les soutes et
// combattent avec la flotte ; sur leur planète, elles la défendent.
//
// Les vaisseaux coûtent des crédits (l'équipage, l'armement) à la place d'une
// partie du cristal. Leur coque est fixée explicitement : elle ne dépend pas
// de ce partage du coût.

/** Presque tout ce qui est armé balaie les sondes. */
const SONDES = { sonde: 4 } as const;

/** Champs communs aux troupes et unités magiques (elles ne volent pas seules). */
const AU_SOL = { vitesse: 0, cargo: 0, conso: 0, terrestre: true } as const;

export const VAISSEAUX: Record<IdVaisseau, DefVaisseau> = {
  sonde: {
    nom: 'Sonde',
    cout: res(0, 650, 0, { credits: 400 }),
    coque: 90,
    attaque: 0,
    bouclier: 0,
    vitesse: 900000,
    cargo: 0,
    conso: 1,
    prerequis: { batiments: { chantierSpatial: 3 }, recherches: { espionnage: 2, propulsion: 1 } },
  },
  navette: {
    nom: 'Navette',
    cout: res(1800, 1100, 0, { credits: 700 }),
    coque: 340,
    attaque: 4,
    bouclier: 8,
    vitesse: 7000,
    cargo: 4500,
    conso: 12,
    prerequis: { batiments: { chantierSpatial: 2 }, recherches: { propulsion: 2 } },
  },
  cargo: {
    nom: 'Cargo lourd',
    cout: res(5500, 3800, 0, { credits: 2500 }),
    coque: 1100,
    attaque: 4,
    bouclier: 20,
    vitesse: 6500,
    cargo: 22000,
    conso: 45,
    prerequis: { batiments: { chantierSpatial: 4 }, recherches: { propulsion: 6 } },
  },
  chasseur: {
    nom: 'Chasseur',
    cout: res(2500, 850, 0, { credits: 550 }),
    coque: 370,
    attaque: 45,
    bouclier: 12,
    vitesse: 13000,
    cargo: 60,
    conso: 18,
    prerequis: { batiments: { chantierSpatial: 1 }, recherches: { propulsion: 1 } },
    tirRapide: { ...SONDES },
  },
  fregate: {
    nom: 'Frégate',
    cout: res(7000, 2500, 0, { credits: 1600 }),
    coque: 1050,
    attaque: 140,
    bouclier: 30,
    vitesse: 11000,
    cargo: 120,
    conso: 60,
    prerequis: { batiments: { chantierSpatial: 3 }, recherches: { blindage: 2, propulsion: 4 } },
    tirRapide: { ...SONDES, navette: 3 },
  },
  intercepteur: {
    nom: 'Intercepteur',
    cout: res(4500, 1800, 600, { credits: 1200 }),
    coque: 710,
    attaque: 95,
    bouclier: 28,
    vitesse: 16000,
    cargo: 90,
    conso: 35,
    prerequis: { batiments: { chantierSpatial: 4 }, recherches: { propulsion: 5, armement: 2 } },
    tirRapide: { ...SONDES, chasseur: 4, fregate: 3, navette: 2, infanterie: 3, technoPretre: 3, invocateur: 3 },
  },
  croiseur: {
    nom: 'Croiseur',
    cout: res(18000, 5600, 2500, { credits: 3600 }),
    coque: 2600,
    attaque: 380,
    bouclier: 60,
    vitesse: 14000,
    cargo: 700,
    conso: 250,
    prerequis: { batiments: { chantierSpatial: 5 }, recherches: { propulsion: 6, armement: 3 } },
    tirRapide: { ...SONDES, chasseur: 5, tourelle: 4, infanterie: 3, technoPretre: 3, invocateur: 3 },
  },
  cuirasse: {
    nom: 'Cuirassé',
    cout: res(42000, 12500, 0, { credits: 8000 }),
    coque: 6000,
    attaque: 900,
    bouclier: 220,
    vitesse: 10500,
    cargo: 1400,
    conso: 450,
    prerequis: { batiments: { chantierSpatial: 7 }, recherches: { propulsion: 8, bouclier: 4 } },
    tirRapide: { ...SONDES, fregate: 3, intercepteur: 3 },
  },
  // Vaisseau de ligne lourd, entre le cuirassé et le léviathan (4 décembre 2026, choix du joueur : un débouché
  // pour l'uranium côté flottes). Il vaut treize cuirassés ; son bouclier arrête les tirs des unités légères.
  cuirasseNucleaire: {
    nom: 'Cuirassé nucléaire',
    cout: res(400_000, 120_000, 0, { credits: 80_000, uranium: 40_000 }),
    coque: 75_000,
    attaque: 11_000,
    bouclier: 3_000,
    vitesse: 6000,
    cargo: 15_000,
    conso: 4000,
    prerequis: { batiments: { chantierSpatial: 10 }, recherches: { propulsion: 10, armement: 8, bouclier: 8, fissionControlee: 3 } },
    tirRapide: { ...SONDES, fregate: 4, intercepteur: 4, croiseur: 2 },
  },
  lancier: {
    nom: 'Lancier',
    cout: res(32000, 25000, 12000, { credits: 16000, uranium: 2500 }),
    coque: 6800,
    attaque: 1400,
    bouclier: 450,
    vitesse: 9500,
    cargo: 1200,
    conso: 600,
    prerequis: { batiments: { chantierSpatial: 8 }, recherches: { propulsion: 9, armement: 6, bouclier: 6 } },
    tirRapide: { ...SONDES, croiseur: 3, cuirasse: 4, cuirasseNucleaire: 3, leviathan: 2 },
  },
  pilonneur: {
    nom: 'Pilonneur',
    cout: res(48000, 18000, 16000, { credits: 12000, uranium: 4000 }),
    coque: 7400,
    attaque: 1050,
    bouclier: 320,
    vitesse: 4500,
    cargo: 500,
    conso: 700,
    prerequis: { batiments: { chantierSpatial: 8 }, recherches: { propulsion: 8, armement: 5 } },
    // Le meilleur briseur de défenses, mais il doit engager un peu plus que la valeur de la défense qu'il perce.
    tirRapide: { ...SONDES, tourelle: 8, laser: 6, canonLourd: 3, plasma: 2 },
  },
  leviathan: {
    nom: 'Léviathan',
    cout: res(3_800_000, 2_300_000, 900_000, { credits: 1_500_000, uranium: 250_000 }),
    coque: 710_000,
    attaque: 160_000,
    bouclier: 42_000,
    vitesse: 150,
    cargo: 850_000,
    conso: 1,
    prerequis: { batiments: { chantierSpatial: 12 }, recherches: { propulsion: 14, armement: 12, bouclier: 12 } },
    immuniseMagie: true,
    tirRapide: {
      sonde: 100,
      navette: 50,
      cargo: 50,
      recycleur: 50,
      colonisateur: 50,
      chasseur: 40,
      fregate: 25,
      intercepteur: 20,
      croiseur: 12,
      cuirasse: 8,
      cuirasseNucleaire: 3,
      pilonneur: 8,
      lancier: 4,
      tourelle: 50,
      laser: 40,
      canonLourd: 15,
      plasma: 5,
      infanterie: 50,
      technoPretre: 50,
      invocateur: 50,
      char: 10,
      charNucleaire: 10,
    },
  },
  recycleur: {
    nom: 'Recycleur',
    cout: res(9000, 3500, 2000, { credits: 2250 }),
    coque: 1400,
    attaque: 1,
    bouclier: 8,
    vitesse: 2500,
    cargo: 18000,
    conso: 280,
    prerequis: { batiments: { chantierSpatial: 4 }, recherches: { propulsion: 4 } },
  },
  colonisateur: {
    nom: 'Colonisateur',
    cout: res(9000, 12500, 9000, { credits: 8000 }),
    coque: 2700,
    attaque: 0,
    bouclier: 80,
    vitesse: 2800,
    cargo: 6000,
    conso: 900,
    prerequis: { batiments: { chantierSpatial: 4 }, recherches: { propulsion: 3 } },
  },

  // ── Troupes au sol (caserne) ──
  // Calibrées par des combats à valeur égale : à peu près aussi rentables que
  // les défenses. Croiseur et intercepteur ont un tir rapide contre l'infanterie.
  // Nourriture ×3 le 28/11/2026, pour toutes les unités et les agents qui en coûtent :
  // elle s'accumulait (93 à 107 jours de production en stock au jour 180 à ×8).
  infanterie: {
    nom: 'Infanterie',
    cout: cout({ nourriture: 1080, credits: 240 }),
    attaque: 12,
    bouclier: 2,
    coque: 60,
    ...AU_SOL,
    encombrement: 5,
    atelier: 'caserne',
    prerequis: { batiments: { caserne: 1 } },
  },
  specialiste: {
    nom: 'Spécialiste',
    cout: cout({ nourriture: 2700, credits: 1320 }),
    attaque: 40,
    bouclier: 10,
    coque: 130,
    ...AU_SOL,
    encombrement: 8,
    atelier: 'caserne',
    prerequis: { batiments: { caserne: 3 } },
    tirRapide: { char: 3, charNucleaire: 2 },
  },
  ingenieur: {
    nom: 'Ingénieur de siège',
    // Comme le pilonneur, il doit engager un peu plus que la valeur des défenses qu'il perce
    // (×1,10 à ×1,21 selon les défenses). À 2 160 de coût avec un tir rapide de 6 contre les tourelles, il les rasait à ×0,87.
    cout: cout({ metal: 1050, nourriture: 1200, credits: 1050 }),
    attaque: 30,
    bouclier: 8,
    coque: 110,
    ...AU_SOL,
    encombrement: 10,
    atelier: 'caserne',
    prerequis: { batiments: { caserne: 4 }, recherches: { blindage: 3 } },
    tirRapide: { tourelle: 5, laser: 4, canonLourd: 2 },
  },
  char: {
    nom: 'Char',
    cout: cout({ metal: 10_000, nourriture: 2250, credits: 2000 }),
    attaque: 160,
    bouclier: 60,
    coque: 900,
    ...AU_SOL,
    encombrement: 40,
    atelier: 'caserne',
    prerequis: { batiments: { caserne: 5 }, recherches: { blindage: 4 } },
    tirRapide: { infanterie: 4, technoPretre: 4, invocateur: 4 },
  },
  charNucleaire: {
    nom: 'Char nucléaire',
    cout: cout({ metal: 10_000, nourriture: 1800, credits: 2000, uranium: 600 }),
    attaque: 380,
    bouclier: 30,
    coque: 600,
    ...AU_SOL,
    encombrement: 40,
    atelier: 'caserne',
    prerequis: { batiments: { caserne: 7 }, recherches: { armement: 6 } },
    tirRapide: { infanterie: 6, technoPretre: 6, invocateur: 6, specialiste: 2 },
  },

  // ── Unités magiques ──
  // Le maître magicien est formé à la tour des arcanes. Il combat (forte
  // attaque, gros bouclier, coque fragile) et forme à son tour les lanceurs de
  // sorts : avec N maîtres en position sur la planète, envoûteurs, exorcistes et
  // kamikazes sortent N fois plus vite ; sans maître, quatre fois moins vite
  // qu'avec un seul (voir MAGIE). Depuis le 28/11/2026, les maîtres se forment
  // dans la même file, de la même façon : chacun forme les suivants.
  maitreMagicien: {
    nom: 'Maître magicien',
    cout: cout({ nourriture: 1800, credits: 1500, mana: 1500 }),
    attaque: 320,
    bouclier: 200,
    coque: 250,
    ...AU_SOL,
    encombrement: 8,
    atelier: 'tourArcanes',
    immuniseMagie: true,
    aura: true,
    prerequis: { batiments: { tourArcanes: 1 } },
  },
  envouteur: {
    nom: 'Envoûteur',
    cout: cout({ nourriture: 600, credits: 400, mana: 300 }),
    attaque: 0,
    bouclier: 5,
    coque: 80,
    ...AU_SOL,
    encombrement: 5,
    atelier: 'tourArcanes',
    sort: 'envoutement',
    prerequis: { batiments: { tourArcanes: 1 } },
  },
  exorciste: {
    nom: 'Exorciste',
    cout: cout({ nourriture: 300, credits: 150, mana: 100 }),
    attaque: 0,
    bouclier: 5,
    coque: 60,
    ...AU_SOL,
    encombrement: 5,
    atelier: 'tourArcanes',
    sort: 'exorcisme',
    prerequis: { batiments: { tourArcanes: 1 } },
  },
  kamikaze: {
    nom: 'Mage kamikaze',
    cout: cout({ nourriture: 360, credits: 150, mana: 200 }),
    attaque: 0,
    bouclier: 2,
    coque: 50,
    ...AU_SOL,
    encombrement: 5,
    atelier: 'tourArcanes',
    sort: 'kamikaze',
    prerequis: { batiments: { tourArcanes: 2 } },
  },
  // Le corps d'un fantassin (mêmes statistiques, mêmes contres), et un sort de martyre.
  technoPretre: {
    nom: 'Techno-prêtre',
    cout: cout({ nourriture: 1080, credits: 240, mana: 200 }),
    attaque: 12,
    bouclier: 2,
    coque: 60,
    ...AU_SOL,
    encombrement: 5,
    atelier: 'tourArcanes',
    sort: 'martyre',
    prerequis: { batiments: { tourArcanes: 2 } },
  },
  // Sorts de combat (voir `Sort`) : les exorcistes ne les arrêtent pas. Calibrés par des
  // combats à valeur égale, sans recherche (`node outils/mages.ts`).
  // Sa déflagration ronge les grosses coques de vaisseaux (28/11/2026) : × √(coque / 1 500), au plus × 2, pas sur
  // les défenses. Rapport de force à valeur égale : chasseurs et frégates 0,9 à 1,0 ; croiseurs 1,14 ; cuirassés
  // 1,07 (0,76 avant) ; lanciers 1,58 ; léviathans 1,34 (0,89 avant) ; infanterie 1,45, maîtres 1,43. Les défenses
  // lui demandent ×1,15 (plasma) à ×2,16 (lasers) leur valeur. À 110 de dégâts et 150 de coque, il fondait.
  mageOffensif: {
    nom: 'Mage offensif',
    cout: cout({ nourriture: 1200, credits: 800, mana: 800 }),
    attaque: 0,
    degatsMagiques: 150,
    coqueReference: 1500,
    rongeMax: 2,
    bouclier: 30,
    coque: 300,
    ...AU_SOL,
    encombrement: 6,
    atelier: 'tourArcanes',
    sort: 'deflagration',
    prerequis: { batiments: { tourArcanes: 3 }, recherches: { arcanes: 3 } },
  },
  // Égide en dôme mobile depuis le 28/11/2026 (avant : 250 de bouclier partagés par unité, qui ne valaient rien
  // contre les gros tirs). À 350 par round, une part de 10 à 30 % de la valeur d'une flotte en mages défensifs
  // la rend 5 à 18 % plus forte (cuirassés : neutre, ils perdaient jusqu'à 12 % avant ; infanterie : 35 à 59 %),
  // sans retomber au-delà. Contre les défenses, il ne fait pas mieux que du fourrage ordinaire mêlé à la flotte.
  mageDefensif: {
    nom: 'Mage défensif',
    cout: cout({ nourriture: 900, credits: 500, mana: 500 }),
    attaque: 0,
    egide: 350,
    bouclier: 40,
    coque: 300,
    ...AU_SOL,
    encombrement: 6,
    atelier: 'tourArcanes',
    sort: 'egide',
    prerequis: { batiments: { tourArcanes: 2 }, recherches: { arcanes: 2 } },
  },
  // Le corps d'un fantassin (les contres de l'infanterie valent pour lui). Attaque ×2 à 10, ×4 à 1 000, ×6 à
  // 100 000 invocateurs, sans Maîtrise des arcanes (au niveau 10 : ×3, ×7, ×11). Rapport de force contre une
  // flotte de raideur, sans recherche : 0,8 à 100, 1,0 à 1 000, 1,2 à 100 000.
  invocateur: {
    nom: 'Invocateur',
    cout: cout({ nourriture: 450, credits: 250, mana: 150 }),
    attaque: 10,
    invocation: 1,
    bouclier: 4,
    coque: 85,
    ...AU_SOL,
    encombrement: 5,
    atelier: 'tourArcanes',
    sort: 'invocation',
    prerequis: { batiments: { tourArcanes: 4 }, recherches: { arcanes: 4 } },
  },
  // Siphonneur (3 décembre 2026) : il ne combat pas. Après une victoire, chaque siphonneur encore en vie envoie
  // `siphon` de butin sur la planète de départ, sans soute ni trajet : ce butin ne peut pas être perdu au retour.
  // À valeur égale et sans recherche, il emporte la moitié de ce qu'emporte un cargo lourd (0,79 contre 1,6 par
  // crédit), autant au niveau 10 de la Maîtrise des arcanes ; il lui faut un vaisseau pour voyager.
  // Dans une flotte, il reste à bord (choix du joueur, 4 décembre 2026 ; voir combat.ts) : rien ne le vise, et il
  // en reste la part des soutes que la flotte a gardées. Avant, visé comme un fantassin (bouclier 2, coque 60),
  // il mourait avant d'avoir siphonné : les tirs se répartissent par tête, et il faut 15 siphonneurs pour le butin
  // d'un cargo lourd. Aucun ne survivait à un raid sur une défense, même à six contre un en valeur.
  // Son bouclier et sa coque ne servent plus qu'en position sur une planète : 10 et 150, la solidité par crédit
  // d'un chasseur. Au-delà, il ferait un rempart meilleur marché que des chasseurs.
  siphonneur: {
    nom: 'Siphonneur',
    cout: cout({ nourriture: 450, credits: 250, mana: 150 }),
    attaque: 0,
    siphon: 1500,
    bouclier: 10,
    coque: 150,
    ...AU_SOL,
    encombrement: 5,
    atelier: 'tourArcanes',
    sort: 'siphon',
    prerequis: { batiments: { tourArcanes: 2 } },
  },
  // Illusionniste (3 décembre 2026) : son leurre prend un tir, gros ou petit. Calibré par des combats à valeur
  // égale, sans recherche (`node outils/mages.ts`). Avec 10 à 20 % de sa valeur en illusionnistes, une flotte de
  // ligne gagne 0 à 20 % de force contre des croiseurs ou des cuirassés, 40 à 100 % contre des lanciers (peu de
  // tirs, très gros), et en perd 1 à 14 % contre des chasseurs (beaucoup de petits tirs). Des défenses doublées
  // d'illusionnistes demandent 1,6 à 2 fois leur valeur en pilonneurs au lieu de 1,2 (croiseurs : 1,9 au lieu de
  // 1,86). À 4 leurres, les mêmes flottes devenaient 1,3 à 2,8 fois plus fortes. Les défenses ne visent pas les
  // leurres : contre elles, l'illusionniste ne vaut que du fourrage.
  illusionniste: {
    nom: 'Illusionniste',
    cout: cout({ nourriture: 600, credits: 400, mana: 300 }),
    attaque: 0,
    leurres: 1,
    bouclier: 5,
    coque: 80,
    ...AU_SOL,
    encombrement: 5,
    atelier: 'tourArcanes',
    sort: 'illusion',
    prerequis: { batiments: { tourArcanes: 3 }, recherches: { arcanes: 2 } },
  },
};

// ── Défenses ────────────────────────────────────────────────────────────────

export const DEFENSES: Record<IdDefense, DefUnite> = {
  tourelle: {
    nom: 'Tourelle',
    cout: res(1800, 300),
    attaque: 75,
    bouclier: 20,
    prerequis: { batiments: { chantierSpatial: 1 } },
  },
  laser: {
    nom: 'Batterie laser',
    cout: res(1600, 700),
    attaque: 110,
    bouclier: 30,
    prerequis: { batiments: { chantierSpatial: 2 }, recherches: { energie: 2 } },
  },
  canonLourd: {
    nom: 'Canon lourd',
    cout: res(7000, 3000, 1500, { uranium: 100 }),
    coque: 1000,
    attaque: 280,
    bouclier: 110,
    prerequis: { batiments: { chantierSpatial: 5 }, recherches: { energie: 4, armement: 3 } },
    // Particularité du jeu : les défenses lourdes punissent les essaims légers.
    tirRapide: { chasseur: 3, intercepteur: 2, infanterie: 3, technoPretre: 3, invocateur: 3 },
  },
  // Défense de fin de partie, contre les gros vaisseaux.
  plasma: {
    nom: 'Batterie à plasma',
    cout: res(40_000, 30_000, 15_000, { uranium: 2500, credits: 4000 }),
    coque: 7000,
    attaque: 2600,
    bouclier: 320,
    prerequis: { batiments: { chantierSpatial: 8 }, recherches: { energie: 8, armement: 7 } },
    // Contre l'infanterie et les spécialistes aussi : sans cela, ils la perçaient à ×0,76 et ×0,98 de sa valeur.
    tirRapide: { croiseur: 2, cuirasse: 2, cuirasseNucleaire: 2, infanterie: 3, technoPretre: 3, invocateur: 3, specialiste: 2 },
  },
};

// ── Agents (centre d'espionnage) ────────────────────────────────────────────
//
// Les agents ne quittent jamais leur planète et ne prennent pas part au combat.

export type IdAgent = 'hacker' | 'contreEspion' | 'espion';

export interface DefAgent {
  nom: string;
  cout: Res;
  prerequis: Prerequis;
  atelier: Atelier;
}

export const AGENTS: Record<IdAgent, DefAgent> = {
  /**
   * Piratage : à chaque attaque, même perdue, on compare les hackers de la
   * planète d'où part la flotte à ceux de la planète visée. S'ils sont plus
   * nombreux, `REGLES.tauxPiratage` des crédits de la cible sont virés sur la
   * planète de départ. Sinon, rien.
   */
  hacker: {
    nom: 'Hacker',
    cout: cout({ credits: 150 }),
    prerequis: { batiments: { centreEspionnage: 1 } },
    atelier: 'centreEspionnage',
  },
  /** Ne quitte jamais sa planète : il y fait les rafles contre les réseaux adverses (voir ESPIONS). */
  contreEspion: {
    nom: 'Contre-espion',
    // Trois fois moins cher que l'espion : la défense doit coûter moins que l'attaque qu'elle arrête.
    // De la nourriture comme les troupes, plutôt que du cristal (26/11/2026), triplée le 28/11/2026.
    cout: cout({ nourriture: 900, credits: 1500 }),
    prerequis: { batiments: { centreEspionnage: 1 }, recherches: { espionnage: 2 } },
    atelier: 'centreEspionnage',
  },
  /** Envoyé en réseau chez un adversaire, le corrompt ; chez lui, il ne protège pas (voir ESPIONS). */
  espion: {
    nom: 'Espion',
    // Cher : sans quoi il s'amortissait en quelques heures, cent fois plus vite qu'une mine.
    cout: cout({ nourriture: 1500, credits: 5000 }),
    prerequis: { batiments: { centreEspionnage: 2 }, recherches: { espionnage: 3 } },
    atelier: 'centreEspionnage',
  },
};

/** Agents qui touchent une solde. */
export const AGENTS_SALARIES = ['contreEspion', 'espion'] as const satisfies readonly IdAgent[];

/**
 * Espions et contre-espions. Ils ne combattent pas.
 * - Les contre-espions restent sur leur planète : toutes les `periode` (÷
 *   vitesse de l'économie), une rafle prend à chaque réseau infiltré la part
 *   `prise × C / (C + S)` de ses espions. C et S sont les contre-espions et les
 *   espions infiltrés, chacun pondéré par +10 % par niveau d'Espionnage de son camp.
 * - Les espions voyagent seuls (pas de créneau de flotte). Envoyés sur une
 *   planète adverse (un réseau par planète visée), ils détournent
 *   `tauxParEspion` (+10 % par niveau d'Espionnage) de sa production (crédits
 *   exceptés), au plus `plafondParPlanete` tous réseaux confondus. Le butin
 *   remonte à chaque rafle, contre des pots-de-vin : `potsDeVin` de sa valeur,
 *   en crédits. Faute de crédits, il ne remonte qu'en proportion. Chez eux, ils
 *   ne protègent pas.
 * - Les uns comme les autres touchent une solde (crédits par heure × vitesse),
 *   payée à chaque `periode` ; impayés, ils désertent.
 * - Réseaux simultanés : sans limite (un seul par planète visée).
 */
export const ESPIONS = {
  tauxParEspion: 0.001,
  bonusParNiveau: 0.1,
  plafondParPlanete: 0.1,
  potsDeVin: 0.5,
  solde: 5,
  prise: 0.5,
  periode: 6 * 3600,
  /** Vitesse de déplacement, comme celle d'un vaisseau. */
  vitesse: 20_000,
} as const;

// ── Missiles (silo) ─────────────────────────────────────────────────────────
//
// Une frappe ne déclenche pas de combat : le bouclier anti-nucléaire de la
// cible arrête les missiles un par un (les plus légers arrivent en premier),
// chacun lui coûtant sa `penetration` ; un missile plus fort que ce qui reste
// passe et vide le bouclier. Les missiles qui passent infligent leurs dégâts en
// une seule salve, comme un round de combat sans magie, aux défenses et aux
// unités en position (jamais à l'abri, jamais aux bâtiments). Rien ne riposte,
// et les défenses détruites ne sont pas remises en état.

export type IdMissile = 'missileLeger' | 'missileContreBatterie' | 'missileMoyen' | 'missileLourd';

export interface DefMissile {
  nom: string;
  cout: Res;
  degats: number;
  /**
   * Contre-batterie : au lieu de frapper défenses et unités, chaque missile qui
   * passe le bouclier détruit ce nombre d'emplacements de missiles stockés dans
   * le silo visé, les plus lourds d'abord.
   */
  destruction?: number;
  penetration: number;
  /** Emplacements occupés dans le silo. */
  places: number;
  /** Niveau d'Ogives nucléaires requis. */
  ogives: number;
}

export const MISSILES: Record<IdMissile, DefMissile> = {
  missileLeger: { nom: 'Missile léger', cout: res(2000, 1000, 300, { uranium: 150 }), degats: 500, penetration: 20, places: 1, ogives: 1 },
  missileContreBatterie: {
    nom: 'Missile de contre-batterie',
    cout: res(4000, 3000, 1000, { uranium: 500 }),
    degats: 0,
    destruction: 3,
    penetration: 30,
    places: 2,
    ogives: 2,
  },
  missileMoyen: { nom: 'Missile moyen', cout: res(7000, 3500, 1000, { uranium: 600 }), degats: 2000, penetration: 60, places: 2, ogives: 3 },
  missileLourd: { nom: 'Missile lourd', cout: res(28_000, 14_000, 4000, { uranium: 2500 }), degats: 9000, penetration: 200, places: 5, ogives: 5 },
};

export const FRAPPES = {
  /** Emplacements du silo par niveau. */
  placesParNiveau: 10,
  /** Les missiles se fabriquent lentement, dans la file propre au silo : durée d'une unité de même coût × ce facteur. */
  facteurDuree: 10,
  /** Portée en systèmes (même galaxie) par niveau d'Ogives nucléaires. */
  porteeParNiveau: 40,
  /** Durée de vol (s, vitesse 1) : base + par système traversé. */
  dureeBase: 60,
  dureeParSysteme: 30,
  /** Bouclier anti-nucléaire : base × √(générateurs), recharge par heure (part du maximum, × vitesse). */
  bouclierParGenerateur: 100,
  rechargeParHeure: 0.1,
  /** Énergie consommée par générateur. */
  energieParGenerateur: 60,
} as const;

/**
 * Dômes de bouclier : à chaque round, ils absorbent les tirs visant la planète
 * avant qu'ils n'atteignent ses unités et ses défenses, jusqu'à
 * `absorptionParDome` × √(dômes) (+10 % par niveau de Boucliers, réduit si
 * l'énergie manque). La racine rend chaque dôme moins utile que le précédent :
 * ils arrêtent les petits raids, pas une grosse flotte. Indestructibles ; chaque
 * dôme consomme de l'énergie en continu.
 */
export const DOME = {
  absorptionParDome: 2500,
  energieParDome: 80,
} as const;

// ── Portail ─────────────────────────────────────────────────────────────────

/**
 * Portail : un saut instantané entre deux planètes du même joueur qui en ont un. Vaisseaux, troupes,
 * unités magiques et ressources passent sans soute ni carburant. Le saut se paie en crédits : le
 * trésor est commun, donc toute planète peut sauter, gisement ou pas.
 * - capacité d'un saut, en valeur (coût des unités et ressources, pondérés par VALEUR) :
 *   `capaciteBase × croissance^(niveau − 1)`, celle du plus petit des deux portails ;
 * - coût : `tauxCredits` de la valeur déplacée ;
 * - après un saut, chacun des deux portails se recharge : `recharge − gainParNiveau × (niveau − 1)`,
 *   au moins `rechargeMin`, divisé par la vitesse des flottes ;
 * - aucun départ d'une planète qu'une attaque adverse vise (ses ressources n'échappent pas au
 *   pillage) ; les arrivées restent permises (renfort).
 */
/**
 * Interception : une flotte rejoint une flotte adverse qu'elle voit à son point d'arrivée (sa cible à l'aller,
 * sa planète de départ au retour), `avance` secondes avant qu'elle se pose. Combat de flotte à flotte, sans les
 * défenses ni les unités de la planète ; le vainqueur prend la cargaison que ses soutes peuvent emporter.
 */
export const INTERCEPTION = { avance: 1 } as const;

/**
 * Coalition (voir coalition.ts) : plusieurs joueurs attaquent ensemble une planète qui porte une relique.
 * - Un appel, public, vise une planète à relique ; chacun peut y promettre une flotte. Sans assaut, il se
 *   ferme au bout de `duree`.
 * - Le chef lance l'assaut : il fixe le rendez-vous, de `delaiMin` à `delaiMax` plus tard. Une flotte qui
 *   s'y joint part aussitôt et arrive à l'heure dite ; il faut pouvoir y être à pleine vitesse.
 *   `flottesMax` flottes au plus.
 * - Au rendez-vous, un seul combat : toutes les flottes dans le même camp, chacune avec les recherches de
 *   son joueur. Butin selon les soutes, piratage selon les hackers, reliques réparties une par membre dans
 *   l'ordre de la valeur engagée.
 * - Repoussé, l'assaut laisse l'appel ouvert s'il a détruit au moins `entame` de la valeur en position
 *   (défenses remises en état déduites) ; sinon l'appel se ferme, et aucun autre ne s'ouvre sur cette
 *   planète avant `repos`.
 * Durées en secondes réelles (non divisées par la vitesse : le temps de se réunir).
 */
export const COALITION = { duree: 15 * 86_400, delaiMin: 3600, delaiMax: 24 * 3600, flottesMax: 30, entame: 0.3, repos: 5 * 86_400 } as const;

/**
 * Capture d'une colonie (voir occupation.ts). Une invasion est une attaque : si elle gagne et que les troupes
 * au sol qui restent valent au moins `partForce` de la valeur des bâtiments, elles débarquent. L'occupation
 * dure `duree` secondes réelles (non divisées par la vitesse : le temps de réagir). Quiconque bat la garnison
 * la brise. À son terme, la colonie passe à l'occupant, chaque bâtiment perd `niveauxPerdus` niveaux, et le
 * vaincu ne peut plus perdre d'autre colonie pendant `immunite` secondes. Jamais la planète mère ni la
 * dernière planète ; il faut une place de planète libre (Astrophysique), réservée pendant l'occupation.
 */
export const CAPTURE = { partForce: 0.02, duree: 24 * 3600, niveauxPerdus: 2, immunite: 7 * 86_400 } as const;

export const PORTAIL = {
  capaciteBase: 1_000_000,
  croissance: 2,
  tauxCredits: 0.015,
  recharge: 4 * 3600,
  gainParNiveau: 600,
  rechargeMin: 2 * 3600,
} as const;

export const IDS_BATIMENTS = Object.keys(BATIMENTS) as IdBatiment[];
export const IDS_RECHERCHES = Object.keys(RECHERCHES) as IdRecherche[];
export const IDS_VAISSEAUX = Object.keys(VAISSEAUX) as IdVaisseau[];
export const IDS_DEFENSES = Object.keys(DEFENSES) as IdDefense[];
export const IDS_AGENTS = Object.keys(AGENTS) as IdAgent[];
/** Du plus léger au plus lourd : l'ordre d'arrivée sur le bouclier. */
export const IDS_MISSILES = Object.keys(MISSILES) as IdMissile[];

// ── Production ──────────────────────────────────────────────────────────────

export const PRODUCTION = {
  croissance: 1.1,
  /** 30 depuis la ferme et le comptoir : à 22, l'énergie absorbait plus de la moitié des investissements en bâtiments. */
  solaire: 30,
  /**
   * Centrale à fusion : énergie produite (+2 % par niveau d'Énergie) et hydrogène brûlé. 40 et 4 (26 et 11
   * avant, A/B du 26/11/2026) : elle coûtait plus cher que le solaire par unité d'énergie et brûlait en plus
   * 0,4 H/h par unité ; un bâtiment qui consomme doit être plus efficace que celui qui ne consomme rien.
   */
  fusion: 40,
  bonusFusionParNiveauEnergie: 0.02,
  consoFusion: 4,
  /**
   * Réacteur à fission : énergie produite (même bonus d'Énergie) et uranium
   * brûlé. Sans uranium en stock, il ne tourne qu'au rythme de ce qui arrive.
   */
  fission: 40,
  consoFission: 1.5,
} as const;

/**
 * Bâtiments producteurs : production horaire (vitesse 1) = base × niveau ×
 * croissance^niveau, multipliée par un facteur propre à la planète (température,
 * richesse du gisement). Ils consomment énergie × niveau × croissance^niveau.
 */
export const PRODUCTEURS = {
  mineMetal: { ressource: 'metal', base: 34, energie: 11 },
  // 26 au lieu de 21 (+24 %) : le cristal restait au plafond de la bourse, faute d'offre (+10 % n'avait pas suffi).
  mineCristal: { ressource: 'cristal', base: 26, energie: 11 },
  // Hydrogène, mana et uranium baissés (11 → 9,5, 6 → 4,5, 9 → 7) : ils s'accumulaient (12 à 16 jours
  // de production en stock au jour 90 à ×8) et restaient au prix plancher de la bourse, alors que les
  // coûts des unités les comptent à leur valeur de base (VALEUR).
  extracteurH: { ressource: 'hydrogene', base: 9.5, energie: 22 },
  // 24 au lieu de 40 (−40 %, 28/11/2026) : la nourriture s'accumulait (90 jours de production en stock au jour 180 à ×8).
  fermeHydroponique: { ressource: 'nourriture', base: 24, energie: 8 },
  comptoir: { ressource: 'credits', base: 20, energie: 6 },
  puitsMana: { ressource: 'mana', base: 4.5, energie: 15 },
  mineUranium: { ressource: 'uranium', base: 7, energie: 18 },
} as const satisfies Partial<Record<IdBatiment, { ressource: IdRessource; base: number; energie: number }>>;

export type IdProducteur = keyof typeof PRODUCTEURS;
export const IDS_PRODUCTEURS = Object.keys(PRODUCTEURS) as IdProducteur[];

// ── Planètes ────────────────────────────────────────────────────────────────
//
// Pas de stockage plafonné ni de cases : une planète accumule sans limite et
// accueille autant de bâtiments qu'on veut.

/**
 * Gisements rares : l'uranium se trouve surtout près de l'étoile, le mana aux
 * confins. Chance par tranche de positions ; richesse tirée entre min et max.
 * Les planètes mères n'en ont jamais : il faut coloniser, commercer ou forer.
 *
 * Deux bâtiments changent la richesse d'une planète (voir `richesse` dans economie.ts) :
 * - le forage profond, là où l'emplacement n'a pas de gisement : un seul niveau, un gisement de `richesseForee` ;
 * - l'enrichissement, qui ajoute `ENRICHISSEMENT.parNiveau` à la richesse de chaque ressource, gisements compris.
 */
export const GISEMENTS = {
  uranium: { chances: [0.3, 0.08, 0.03] as const, positions: [5, 10] as const },
  mana: { chances: [0.03, 0.08, 0.3] as const, positions: [5, 10] as const },
  richesseMin: 0.5,
  richesseMax: 2,
  richesseForee: 0.25,
} as const;

/** Le forage qui crée le gisement de chaque ressource rare. */
export const FORAGES = { mana: 'forageMana', uranium: 'forageUranium' } as const satisfies Record<'mana' | 'uranium', IdBatiment>;

/**
 * Enrichissement : chaque niveau ajoute `parNiveau` à la richesse de la planète pour chaque ressource, sauf
 * les crédits : 1 pour le métal et le cristal, le facteur de température pour l'hydrogène et la nourriture,
 * le gisement (naturel ou foré) pour le mana et l'uranium. Sans gisement, il n'y a rien à enrichir.
 *
 * Deux leviers (choix du joueur, 4 décembre 2026) : l'enrichissement ajoute à la richesse, le terraformeur
 * multiplie le rendement. Ils se multiplient l'un l'autre, et l'enrichissement pèse d'autant plus que la
 * richesse de départ est faible (+40 % sur un gisement foré, +10 % sur le métal).
 */
export const ENRICHISSEMENT = { parNiveau: 0.1 } as const;

/** Terraformeur : chaque niveau ajoute `bonusParNiveau` à tous les rendements de la planète (toutes les ressources). */
export const TERRAFORMATION = { bonusParNiveau: 0.05 } as const;

// ── Reliques ────────────────────────────────────────────────────────────────

/**
 * Une relique par ressource, unique dans l'univers : `bonus` de production de
 * sa ressource sur toutes les planètes de son détenteur, `bonusComplet` sur
 * chacune s'il les a toutes. Elles apparaissent au jour `apparition` (temps de
 * jeu, quelle que soit la vitesse) sur la planète principale de bots tirés au
 * hasard. Gagner un combat sur la planète qui en porte une la fait passer à
 * l'attaquant. Son détenteur perd la protection des débutants.
 */
export const RELIQUES = {
  apparition: 3 * 86_400,
  bonus: 0.25,
  bonusComplet: 0.5,
} as const;

// ── Bourse ──────────────────────────────────────────────────────────────────

export const BOURSE = {
  /** Prélevée sur ce que touche le vendeur : retire des crédits de la circulation. */
  commission: 0.05,
  /** Un ordre non exécuté expire (le séquestre est rendu). */
  dureeOrdre: 48 * 3600,
  /** Poids d'une transaction dans le prix de référence (moyenne glissante). */
  lissage: 0.1,
  /** Transactions gardées en mémoire, par ressource. */
  historique: 30,
} as const;

// ── Règles générales ────────────────────────────────────────────────────────

export const REGLES = {
  /** Production horaire sans aucun bâtiment. */
  // Métal et cristal ×3 (30 → 90, 15 → 45) : le début de partie était trop lent, on attendait toujours le métal.
  productionBase: res(90, 45, 0, { nourriture: 10, credits: 20 }),
  stockDepart: res(800, 500, 0, { nourriture: 300, credits: 300 }),
  /** Stock d'une colonie à sa fondation, en plus de la cargaison du convoi. */
  stockColonie: res(5000, 5000),
  /** Bonus par niveau d'armement / bouclier / blindage / propulsion. */
  bonusParNiveauTech: 0.1,
  /** Flottes en vol à la fois sans aucune recherche (1 avant le 2 décembre 2026) ; chaque niveau d'Informatique en ajoute une. */
  flottesDeBase: 5,
  /** Part de chaque ressource pillable emportée par un attaquant vainqueur (crédits exclus). */
  tauxPillage: 0.5,
  /** Part des crédits de la cible virée par des hackers plus nombreux (voir AGENTS.hacker). */
  tauxPiratage: 0.75,
  /**
   * Part du coût des unités mobiles détruites (vaisseaux, troupes, unités magiques) laissée en champ
   * de débris : toutes les ressources sauf les crédits (le métal et le cristal seuls avant le 28/11/2026).
   */
  tauxDebris: 0.3,
  /**
   * Détail minimal de chaque rubrique d'un rapport d'espionnage (les ressources dès 1). Détail =
   * sondes + 2 × (Espionnage de l'espion − celui de la cible) + Divination : une sonde de plus, un point de plus.
   */
  detailRapport: { flotte: 2, defenses: 3, batiments: 5, recherches: 7 },
  reconstructionDefenses: 0.7,
  rounds: 6,
  /**
   * Protection des débutants : on ne peut ni espionner, ni attaquer, ni frapper
   * un joueur qui a moins de `ratio` fois nos points, tant qu'il a moins de
   * `plafond` × vitesse de l'économie points. Les inactifs signalés ne sont pas protégés.
   */
  protectionDebutants: { ratio: 0.2, plafond: 500 },
  /**
   * Un joueur qui a cessé de jouer est signalé inactif au bout de 7 jours, puis
   * retiré de l'univers au bout de 30 : ses planètes disparaissent et leurs
   * emplacements redeviennent libres (temps réel de jeu, quelle que soit la vitesse).
   */
  delaiInactifVisible: 7 * 86_400,
  delaiSuppressionInactif: 30 * 86_400,
  /**
   * Durées : 3600 × poids du coût / (diviseur × (1 + niveau de l'atelier) ×
   * 2^fabrique moléculaire), le poids étant la somme pondérée par POIDS_DUREE.
   */
  // Divisé par 3 à la demande du joueur (9000 au lieu de 3000) : les bâtiments se construisent 3 fois plus vite.
  diviseurBatiment: 9000,
  /** Capacité de soute gagnée par niveau d'Ingénierie des soutes. */
  bonusSoutesParNiveau: 0.1,
  // Relevé avec l'ajout des crédits au coût des recherches, pour garder des durées comparables.
  diviseurRecherche: 1500,
  diviseurUnite: 3000,
  /**
   * Durée minimale d'une unité, en secondes. Une seconde jusqu'au 4 décembre 2026 ; un millième depuis, à la
   * demande du joueur : autant dire plus de plancher (il n'en reste que de quoi ne jamais diviser par zéro).
   * Les files se calculent par lots, sans événement par unité : la durée n'y coûte rien.
   */
  dureeMinUnite: 0.001,
} as const;

/** Vol : distance, durée et carburant. */
export const VOL = {
  galaxieBase: 4000,
  parGalaxie: 14000,
  systemeBase: 2200,
  parSysteme: 110,
  positionBase: 900,
  parPosition: 6,
  memePosition: 5,
  /**
   * Durée (s) = dureeFixe + dureeFacteur × √(distance / (vitesse × %vitesse)), le tout divisé par le rythme des flottes.
   * Part fixe : 10 s depuis le 2 décembre 2026 (30 avant), soit 2,5 s à la vitesse ×1.
   */
  dureeFixe: 10,
  dureeFacteur: 4000,
  diviseurConso: 35000,
} as const;
