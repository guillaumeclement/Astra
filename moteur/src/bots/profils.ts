/**
 * Profils de bots : des styles de jeu paramétrés, pas du code spécifique.
 * Ajouter un profil = ajouter une entrée ici.
 */
import { Rng } from '../aleatoire.ts';
import { IDS_DEFENSES, IDS_VAISSEAUX, SORTS_ALEATOIRES, VAISSEAUX, type IdDefense, type IdVaisseau } from '../contenu.ts';

export type IdProfil = 'mineur' | 'raideur' | 'tortue' | 'fleeter' | 'corrupteur' | 'arcaniste' | 'arcanisteDefensif' | 'conquerant' | 'marchand' | 'chasseur';

export interface Profil {
  nom: string;
  /** Proportion de ce profil dans l'univers (somme = 1). */
  part: number;
  /** Part du surplus investie à chaque réveil en vaisseaux / en défenses. */
  partMilitaire: number;
  partDefense: number;
  /**
   * Composition type (poids en part du budget). Chaque bot en tire sa propre
   * variante (voir `compositionDuBot`).
   */
  flotte: Partial<Record<IdVaisseau, number>>;
  defense: Partial<Record<IdDefense, number>>;
  /** Troupes et unités magiques gardées sur les planètes. */
  garnison: Partial<Record<IdVaisseau, number>>;
  /** Part du surplus qui revient à la garnison. */
  partGarnison: number;
  /**
   * Défense magique : lanceurs de sorts (envoûteurs, exorcistes, kamikazes,
   * techno-prêtres) achetés comme des défenses, avec `partMagie` du surplus,
   * hors du plafond de la garnison. Ils agissent avant le premier round (le
   * martyre, en tombant) : ils restent en position quand le reste de la
   * garnison se met à l'abri (voir `mettreALAbri` dans ia.ts).
   */
  magie: Partial<Record<IdVaisseau, number>>;
  partMagie: number;
  /**
   * Hackers de dissuasion : part de la richesse en crédits de chaque planète.
   * La défense contre les pirates déjà subis et l'attaque viennent en plus
   * (voir `acheterHackers` dans ia.ts).
   */
  partHackers: number;
  /** Probabilité, à chaque réveil, de chercher des cibles. */
  agressivite: number;
  /** Portée des raids, en systèmes. */
  rayon: number;
  /** Rapport de force exigé avant d'attaquer une cible défendue. */
  marge: number;
  /** N'espionne que les joueurs ayant au plus ce multiple de ses propres points. */
  cibleMax: number;
  /** Multiplicateur des objectifs de recherche militaire. */
  rechercheMilitaire: number;
  /** Intérêt pour l'extracteur d'hydrogène (carburant des grosses flottes). */
  poidsHydrogene: number;
  /** Niveau de chantier visé en début de partie ; ensuite, cible / 20 par niveau de mine (voir ia.ts). */
  chantierCible: number;
  /** Envie de coloniser (0 à 1). */
  colonisation: number;
  /**
   * Corruption intensive (profil corrupteur). Sans elle, seuls les profils
   * offensifs lancent des réseaux, depuis leur planète de raid et à partir de
   * la mine 12, autant que leur niveau d'Espionnage.
   */
  corruption?: Corruption;
  /**
   * Vie par la magie (profils arcanistes) : le mana d'abord, la tour des arcanes tôt, une armée de
   * mages. Sans elle, les réglages communs s'appliquent (rappelés entre parenthèses).
   */
  arcanes?: Arcanes;
  /** Croissance par la conquête (profil conquérant) : il prend des colonies au lieu d'en fonder. */
  conquete?: Conquete;
  /** Vie de la bourse (profil marchand) : il y tient des offres d'achat et de vente en permanence. */
  negoce?: Negoce;
  /** Chasse aux reliques (profil chasseur) : elles passent avant toute autre cible. */
  reliques?: ChasseReliques;
  /**
   * Poids des siphonneurs dans sa garnison, et des illusionnistes dans sa défense magique (ou, sans elle, dans sa
   * garnison), quand ces comportements sont en service (voir `avecUnitesNouvelles` dans contexte.ts). Ils ne
   * sont pas tirés avec le reste de la composition : coupés, chaque bot garde exactement celle d'avant.
   */
  siphonneurs?: number;
  illusionnistes?: number;
  /** Poids du cuirassé nucléaire dans sa flotte, quand ce comportement est en service ; ajouté à part, comme les siphonneurs. */
  cuirassesNucleaires?: number;
}

export interface Conquete {
  /** Colonies qu'il fonde lui-même ; ensuite, sa place de planète libre attend une colonie à prendre. */
  coloniesFondees: number;
  /** Probabilité, à chaque réveil, de fonder quand même une colonie sur sa place libre : sans cible, il ne reste pas bloqué. */
  impatience: number;
  /** Sondes de plus par cible : il faut voir les bâtiments pour choisir une colonie. */
  sondesEnPlus: number;
  /** Sondes gardées sur sa planète principale (6 sinon) : à 6, il n'en avait pas assez pour une seule cible et ne raidait jamais. */
  sondesGardees: number;
}

export interface Negoce {
  /** Probabilité, à chaque réveil, de passer à la bourse (0,15 sinon). */
  commerce: number;
  /** Intérêt du comptoir : il vit de ses crédits. */
  poidsComptoir: number;
  /** Écart de ses offres au prix de référence : il achète à (1 − marge) fois ce prix et vend à (1 + marge). */
  marge: number;
  /** Part de son trésor libre engagée dans ses offres d'achat. */
  partAchats: number;
  /**
   * Une ressource est chère au-dessus de ce multiple de sa valeur de base : il n'en achète plus, et vend la
   * sienne au prix de référence, sans marge. Il freine ainsi les hausses au lieu de les suivre (à 3, avec la
   * marge, le cristal passait de 4,6 à 5,5 pour une valeur de base de 1,5). Il ne vend pas sous `plancherVente`.
   */
  plafondAchat: number;
  plancherVente: number;
  /** Une offre plus vieille que ce délai (s), et trop loin du prix du jour (deux marges), est retirée. */
  perime: number;
  /** Valeur minimale d'une offre, en crédits. */
  offreMin: number;
}

export interface ChasseReliques {
  /** Il les vise dans toutes les galaxies (les autres : dans la leur, à IA.rayonRelique systèmes). */
  toutesGalaxies: boolean;
  /** Ce qu'une relique vaut à ses yeux, en multiple de ce qu'elle vaut pour les autres. */
  attrait: number;
  /** Il sonde un détenteur qui a jusqu'à ce multiple de ses points militaires (IA.ecartMilitaireRelique sinon). */
  ecartMilitaire: number;
  /** Une relique devient son objectif tant qu'il lui manque au plus ce facteur de force (IA.objectifEcart sinon)… */
  ecartObjectif: number;
  /** … et il la garde en tête ce temps-là (IA.objectifDuree sinon). */
  dureeObjectif: number;
  /** Part du surplus d'une planète qui porte une relique mise dans ses défenses (sa part de défense, plafonnée, sinon). */
  defenseRelique: number;
  /** Part de sa flotte de combat qui reste sur sa base quand elle porte une relique : ses raids n'engagent que le reste. */
  gardeRelique: number;
}

export interface Arcanes {
  /** Mine de métal à partir de laquelle il bâtit la tour des arcanes (12). */
  tourDes: number;
  /** Niveaux de mine par niveau de tour (3 ou 5). */
  tourPas: number;
  /** Niveau de tour visé au plus (10 ou 5). Le niveau 4 ouvre toutes les unités ; la formation, elle, dépend des maîtres. */
  tourMax: number;
  /** Niveaux de mine par niveau de Maîtrise des arcanes (4), d'Entraînement mystique (3 ou 5) et de Divination (5). */
  pasArcanes: number;
  pasEntrainement: number;
  pasDivination: number;
  /** Intérêt du mana : gisements dans le choix d'une colonie, puits parmi ses bâtiments (1). */
  poidsMana: number;
  /** Stock de mana qu'il juge utile, en multiple de celui des autres profils : au-delà, il ne creuse plus et vend le surplus. */
  reserveMana: number;
  /** Part de ses mages de combat et de ses troupes qui embarque en raid (IA.partTroupesEnRaid). */
  partEnRaid: number;
  /** Probabilité, à chaque réveil, de passer à la bourse (0,15) : il y vend son surplus de mana. */
  commerce: number;
  /**
   * Part de son surplus qui échappe à l'épargne pour ses bâtiments (la part militaire, pour les autres) : ses
   * mages sont sa flotte. Sans elle, il épargnait 88 % de son stock et n'achetait ni sondes ni transporteurs.
   */
  partArmee: number;
  /** Emplacements à gisement de mana qu'il cherche en plus, aux confins, à chaque colonie (les autres : aucun). */
  candidatsMana: number;
}

export interface Corruption {
  /** Mine de métal à partir de laquelle le bot achète des espions et lance des réseaux. */
  des: number;
  /** Part des crédits produits par une planète que peut prendre la solde de ses agents (0,25 sinon). */
  partSolde: number;
  /** Réseaux lancés au plus par réveil. */
  parReveil: number;
  /** Probabilité, à chaque réveil, d'envoyer des sondes (l'agressivité sinon). */
  sondage: number;
  /** Sondes de plus par cible : il faut voir les bâtiments pour choisir un réseau. */
  sondesEnPlus: number;
  /** Sondes gardées sur la planète principale (6 sinon). */
  sondesGardees: number;
  /** Probabilité, à chaque réveil, de passer à la bourse (0,15 sinon) : vendre le butin paie les pots-de-vin. */
  commerce: number;
  /** Intérêt du comptoir : les pots-de-vin se paient en crédits. */
  poidsComptoir: number;
  /**
   * Probabilité, à chaque réveil, d'exploiter ses rapports par un raid (voir `piller`). Absente : à chaque
   * réveil, comme tous les profils. Ses ripostes, ses interceptions et les reliques n'en dépendent pas.
   */
  raids?: number;
  /**
   * Faux : pas de hackers d'attaque ni de vaisseau envoyé seul pour pirater ; il garde ses hackers de
   * dissuasion et de défense (et pirate encore, s'ils suffisent, quand il pille). Absent : il pirate.
   */
  pirate?: boolean;
}

export const PROFILS: Record<IdProfil, Profil> = {
  mineur: {
    nom: 'Mineur',
    part: 0.2652,
    partMilitaire: 0.08,
    partDefense: 0.07,
    flotte: { navette: 3, cargo: 3 },
    defense: { tourelle: 3, laser: 2, canonLourd: 1 },
    garnison: { infanterie: 3, specialiste: 1, maitreMagicien: 1, mageDefensif: 0.5 },
    partGarnison: 0.05,
    magie: { kamikaze: 2, envouteur: 1, technoPretre: 1, exorciste: 1 },
    partMagie: 0.07,
    illusionnistes: 0.5,
    partHackers: 0.05,
    agressivite: 0.05,
    rayon: 3,
    marge: 4,
    cibleMax: 0.8,
    rechercheMilitaire: 0.4,
    poidsHydrogene: 1,
    // Ses défenses passent par le chantier : il le monte assez pour ne pas les rationner.
    chantierCible: 6,
    colonisation: 1,
  },
  raideur: {
    nom: 'Raideur',
    part: 0.16575,
    partMilitaire: 0.45,
    partDefense: 0.03,
    flotte: { navette: 2, cargo: 3, chasseur: 2, fregate: 1, intercepteur: 1, recycleur: 0.3 },
    defense: { tourelle: 1 },
    // Ses mages partent en raid : les envoûteurs volent des vaisseaux, les kamikazes ouvrent les défenses,
    // les mages offensifs et les invocateurs combattent avec la flotte, les exorcistes bloquent la défense
    // magique des mineurs et des tortues.
    garnison: { infanterie: 2, char: 1, maitreMagicien: 1, envouteur: 1, kamikaze: 1, exorciste: 1, technoPretre: 0.5, mageOffensif: 0.5, invocateur: 0.5 },
    partGarnison: 0.04,
    magie: {},
    partMagie: 0,
    siphonneurs: 0.5,
    partHackers: 0.05,
    agressivite: 0.8,
    rayon: 20,
    marge: 2,
    cibleMax: 2,
    rechercheMilitaire: 1,
    poidsHydrogene: 1.2,
    chantierCible: 6,
    colonisation: 0.6,
  },
  tortue: {
    nom: 'Tortue',
    part: 0.1326,
    partMilitaire: 0.03,
    partDefense: 0.35,
    flotte: { cargo: 1 },
    defense: { tourelle: 2, laser: 3, canonLourd: 2, plasma: 1 },
    garnison: { infanterie: 2, specialiste: 1, char: 2, charNucleaire: 1, maitreMagicien: 2, mageDefensif: 1, invocateur: 1 },
    partGarnison: 0.15,
    magie: { kamikaze: 2, envouteur: 1, technoPretre: 1.5, exorciste: 1 },
    partMagie: 0.15,
    illusionnistes: 1,
    partHackers: 0.1,
    agressivite: 0.02,
    rayon: 2,
    marge: 6,
    cibleMax: 0.5,
    rechercheMilitaire: 0.8,
    poidsHydrogene: 0.8,
    // Le chantier est son atelier principal (défenses, batterie à plasma au niveau 8).
    chantierCible: 8,
    colonisation: 0.4,
  },
  fleeter: {
    nom: 'Fleeter',
    part: 0.09945,
    partMilitaire: 0.6,
    partDefense: 0.02,
    flotte: {
      croiseur: 3,
      cuirasse: 2,
      lancier: 1,
      intercepteur: 1,
      pilonneur: 0.5,
      leviathan: 1,
      fregate: 1,
      navette: 1,
      cargo: 2,
      recycleur: 0.5,
    },
    cuirassesNucleaires: 1.5,
    defense: {},
    // Mages offensifs contre les léviathans et les maîtres adverses, mages défensifs pour sa flotte.
    garnison: { maitreMagicien: 1, envouteur: 1, exorciste: 1, infanterie: 1, mageOffensif: 0.5, mageDefensif: 0.5 },
    partGarnison: 0.05,
    magie: {},
    partMagie: 0,
    illusionnistes: 0.5,
    partHackers: 0.05,
    agressivite: 0.4,
    rayon: 25,
    marge: 2,
    cibleMax: 4,
    rechercheMilitaire: 1.3,
    poidsHydrogene: 1.4,
    chantierCible: 8,
    colonisation: 0.7,
  },
  // Économie de mineur, sans raids : il vit des réseaux de corruption qu'il installe partout où il le peut.
  corrupteur: {
    nom: 'Corrupteur',
    part: 0.067,
    partMilitaire: 0.05,
    partDefense: 0.12,
    flotte: { navette: 2, cargo: 2 },
    defense: { tourelle: 2, laser: 2, canonLourd: 1 },
    // Défense magique (30 novembre 2026), celle des mineurs : avec des attaquants qui simulent leurs combats, ses
    // planètes moyennement défendues étaient les plus percées (pertes en défense ×3). Ses lanceurs de sorts quittent
    // sa garnison pour la défense magique : ils restent en position quand le reste se met à l'abri.
    garnison: { infanterie: 2, specialiste: 1, maitreMagicien: 1 },
    partGarnison: 0.06,
    magie: { kamikaze: 2, envouteur: 1, technoPretre: 1, exorciste: 1 },
    partMagie: 0.07,
    illusionnistes: 0.5,
    partHackers: 0.08,
    agressivite: 0.1,
    rayon: 15,
    marge: 6,
    // Les riches produisent le plus : il les vise même plus gros que lui (la protection des débutants reste).
    cibleMax: 3,
    rechercheMilitaire: 0.5,
    poidsHydrogene: 0.9,
    chantierCible: 6,
    colonisation: 0.9,
    corruption: { des: 8, partSolde: 0.6, parReveil: 3, sondage: 0.7, sondesEnPlus: 4, sondesGardees: 30, commerce: 0.5, poidsComptoir: 1.5 },
  },
  // Arcanistes (30 novembre 2026) : ils vivent du mana. Sans gisement sur leur planète mère, ils colonisent les
  // confins, montent vite la tour des arcanes et les trois recherches mystiques, forment beaucoup de maîtres
  // (la formation va au rythme des maîtres) et vendent leur surplus de mana. Deux variantes, tirées à la création.
  //
  // L'offensif : son armée est faite de mages, que des transporteurs emportent en raid. Mages offensifs et
  // invocateurs combattent, envoûteurs et kamikazes ouvrent la voie, mages défensifs couvrent le tout. Fort
  // contre les grosses coques (la déflagration les ronge), faible contre les exorcistes, les dômes et le tir
  // anti-infanterie.
  arcaniste: {
    nom: 'Arcaniste',
    part: 0.05,
    // 0,2 au lieu de 0,12 (30 novembre 2026) : avec 200 à 280 transporteurs contre un millier pour un raideur, il
    // n'emportait qu'une part de son butin. 0,45 (celle du raideur) le 2 décembre 2026, tout en transporteurs : à 0,2
    // il avait 900 cargos au jour 360 contre 3 700 à 5 200 pour un raideur et n'emportait que 9 à 14 % du butin
    // présent ; à 0,45, 2 100 à 23 000 cargos et 50 à 53 % (0,35 : 42 % sur une graine, 13 % sur l'autre).
    partMilitaire: 0.45,
    partDefense: 0.03,
    flotte: { navette: 2, cargo: 4, recycleur: 0.3 },
    defense: { tourelle: 1 },
    garnison: { maitreMagicien: 1.5, mageOffensif: 3, invocateur: 2, mageDefensif: 1, envouteur: 1.5, kamikaze: 1, exorciste: 1, technoPretre: 0.5 },
    partGarnison: 0.4,
    magie: {},
    partMagie: 0,
    // Siphonneurs : ses transporteurs n'emportent que la moitié de ce qu'il pille (voir `partMilitaire`).
    siphonneurs: 2,
    illusionnistes: 1,
    partHackers: 0.05,
    // Celle du raideur (0,35 avant le 2 décembre 2026) : 25 à 36 raids par jour au lieu de 12 à 15.
    agressivite: 0.8,
    rayon: 15,
    marge: 2.5,
    cibleMax: 2,
    rechercheMilitaire: 0.6,
    poidsHydrogene: 1,
    chantierCible: 6,
    colonisation: 1,
    arcanes: { tourDes: 6, tourPas: 2, tourMax: 4, pasArcanes: 2, pasEntrainement: 3, pasDivination: 4, poidsMana: 3, reserveMana: 3, partEnRaid: 0.8, commerce: 0.3, partArmee: 0.45, candidatsMana: 24 },
  },
  // Le défensif : ni flotte ni raids. Ses planètes sont tenues par des mages (l'égide des mages défensifs est un
  // dôme mobile, les invocateurs et les mages offensifs ripostent) et par une défense magique de lanceurs de
  // sorts, comme celle des tortues, à la place des tourelles.
  arcanisteDefensif: {
    nom: 'Arcan. déf.',
    part: 0.05,
    partMilitaire: 0.04,
    partDefense: 0.08,
    flotte: { navette: 2, cargo: 3 },
    defense: { tourelle: 2, laser: 1 },
    garnison: { maitreMagicien: 2, mageDefensif: 2.5, invocateur: 2, mageOffensif: 1.5, infanterie: 1 },
    partGarnison: 0.3,
    magie: { kamikaze: 2, envouteur: 2, technoPretre: 1.5, exorciste: 1 },
    partMagie: 0.2,
    illusionnistes: 1.5,
    partHackers: 0.08,
    agressivite: 0.03,
    rayon: 3,
    marge: 5,
    cibleMax: 0.6,
    rechercheMilitaire: 0.5,
    poidsHydrogene: 0.9,
    chantierCible: 6,
    colonisation: 1,
    arcanes: { tourDes: 6, tourPas: 2, tourMax: 4, pasArcanes: 2, pasEntrainement: 3, pasDivination: 5, poidsMana: 3, reserveMana: 3, partEnRaid: 0.5, commerce: 0.3, partArmee: 0.3, candidatsMana: 24 },
  },
  // Conquérant (1er décembre 2026) : une flotte de ligne et des troupes au sol. Il fonde ses deux premières
  // colonies, puis garde sa place de planète libre pour une colonie développée qu'il envahit (voir `envahir`),
  // sans attendre l'interrupteur `capture`. Il pille comme un raideur entre deux conquêtes.
  conquerant: {
    nom: 'Conquérant',
    part: 0.04,
    partMilitaire: 0.5,
    partDefense: 0.02,
    flotte: { croiseur: 3, cuirasse: 2, fregate: 1, chasseur: 1, pilonneur: 0.5, cargo: 3, navette: 1, recycleur: 0.3 },
    cuirassesNucleaires: 1.5,
    defense: { tourelle: 1 },
    garnison: { infanterie: 3, char: 2, charNucleaire: 1, specialiste: 1, maitreMagicien: 1, exorciste: 1 },
    partGarnison: 0.15,
    magie: {},
    partMagie: 0,
    partHackers: 0.05,
    agressivite: 0.6,
    rayon: 20,
    marge: 2,
    cibleMax: 3,
    rechercheMilitaire: 1.2,
    poidsHydrogene: 1.3,
    chantierCible: 8,
    colonisation: 0.6,
    conquete: { coloniesFondees: 2, impatience: 0.004, sondesEnPlus: 4, sondesGardees: 30 },
  },
  // Marchand : économie de mineur tournée vers le comptoir. Sur sa planète au plus grand comptoir, il tient en
  // permanence une offre d'achat et une offre de vente par ressource, de part et d'autre du prix de référence
  // (voir `negocier`) : il vit de l'écart. Ses offres sont à l'abri des pillards et des pirates (séquestre) ;
  // le reste, il le défend : défenses, défense magique et hackers.
  marchand: {
    nom: 'Marchand',
    part: 0.1,
    partMilitaire: 0.06,
    partDefense: 0.15,
    flotte: { navette: 2, cargo: 5 },
    defense: { tourelle: 3, laser: 2, canonLourd: 2, plasma: 0.5 },
    garnison: { infanterie: 3, specialiste: 1, maitreMagicien: 1, mageDefensif: 0.5 },
    partGarnison: 0.06,
    magie: { kamikaze: 2, envouteur: 1, technoPretre: 1, exorciste: 1 },
    partMagie: 0.1,
    illusionnistes: 0.5,
    partHackers: 0.2,
    agressivite: 0.03,
    rayon: 3,
    marge: 5,
    cibleMax: 0.6,
    rechercheMilitaire: 0.5,
    poidsHydrogene: 0.9,
    chantierCible: 7,
    colonisation: 1,
    negoce: { commerce: 0.6, poidsComptoir: 1.6, marge: 0.06, partAchats: 0.5, plafondAchat: 1.5, plancherVente: 0.7, perime: 6 * 3600, offreMin: 5000 },
  },
  // Chasseur de reliques : une flotte de fleeter gardée pour les reliques. Il les vise dans toutes les galaxies,
  // leur prête cinq fois la valeur que les autres leur donnent, ose sonder plus fort que lui, et garde en tête
  // celle qu'il ne peut pas encore prendre : il s'arme pour elle (l'objectif, toujours en service pour lui).
  // Ses reliques, il les défend : un tiers du surplus de la planète qui les porte va à ses défenses, et la
  // moitié de sa flotte y reste quand il part en raid.
  chasseur: {
    nom: 'Chasseur',
    part: 0.03,
    partMilitaire: 0.55,
    partDefense: 0.04,
    flotte: { croiseur: 3, cuirasse: 2, lancier: 1, intercepteur: 1, fregate: 1, navette: 1, cargo: 2, recycleur: 0.4 },
    cuirassesNucleaires: 1.5,
    defense: { tourelle: 1, laser: 1, canonLourd: 1.5, plasma: 1 },
    garnison: { maitreMagicien: 1, envouteur: 1, exorciste: 1, infanterie: 1, mageDefensif: 0.5 },
    partGarnison: 0.05,
    magie: {},
    partMagie: 0,
    illusionnistes: 0.5,
    partHackers: 0.05,
    agressivite: 0.4,
    rayon: 25,
    marge: 2,
    cibleMax: 4,
    rechercheMilitaire: 1.3,
    poidsHydrogene: 1.4,
    chantierCible: 8,
    colonisation: 0.7,
    reliques: { toutesGalaxies: true, attrait: 5, ecartMilitaire: 5, ecartObjectif: 10, dureeObjectif: 15 * 86_400, defenseRelique: 0.35, gardeRelique: 0.5 },
  },
};

/**
 * Le corrupteur d'avant sa défense magique : c'est le profil des corrupteurs chez qui le comportement
 * `magieCorrupteur` n'est pas en service (essai dans un même univers, voir bots/reglages.ts).
 */
export const CORRUPTEUR_SANS_MAGIE: Profil = {
  ...PROFILS.corrupteur,
  garnison: { infanterie: 2, specialiste: 1, maitreMagicien: 1, exorciste: 1, kamikaze: 0.5 },
  magie: {},
  partMagie: 0,
};

export const IDS_PROFILS = Object.keys(PROFILS) as IdProfil[];

/**
 * Ressources rares (mana, uranium) dont le profil a besoin. Elles servent
 * désormais à tous : le mana par les recherches mystiques, l'uranium par les
 * recherches militaires avancées, la Fission contrôlée et les munitions. Le
 * profil reste en paramètre pour pouvoir, plus tard, distinguer les styles.
 */
export function ressourcesRaresUtiles(_profil: Profil): Set<'mana' | 'uranium'> {
  return new Set(['mana', 'uranium']);
}

export function tirerProfil(rng: Rng): IdProfil {
  let x = rng.reel();
  for (const id of IDS_PROFILS) {
    x -= PROFILS[id].part;
    if (x < 0) return id;
  }
  return IDS_PROFILS[IDS_PROFILS.length - 1];
}

// ── Compositions personnelles ───────────────────────────────────────────────

/**
 * Chaque bot a sa propre composition, tirée de celle de son profil :
 * - chaque poids est multiplié par un facteur entre 1/`ecart` et `ecart` ;
 * - une unité du profil est délaissée avec la probabilité `abandon` (jamais les
 *   transporteurs : raids et regroupement en dépendent) ;
 * - une unité de la même famille, absente du profil, est adoptée avec la
 *   probabilité `ajout`, avec un poids de `poidsAjout` × le poids moyen.
 */
export const VARIETE = {
  ecart: 2,
  abandon: 0.15,
  ajout: 0.2,
  poidsAjout: [0.2, 0.8],
} as const;

export interface Composition {
  flotte: Partial<Record<IdVaisseau, number>>;
  defense: Partial<Record<IdDefense, number>>;
  garnison: Partial<Record<IdVaisseau, number>>;
  magie: Partial<Record<IdVaisseau, number>>;
}

/** Siphonneur, illusionniste et cuirassé nucléaire : ajoutés à part (voir `Profil.siphonneurs`), jamais adoptés au hasard. */
function horsTirage(id: IdVaisseau): boolean {
  const sort = VAISSEAUX[id].sort;
  return sort === 'siphon' || sort === 'illusion' || id === 'cuirasseNucleaire';
}

/** Unités de la défense magique : les lanceurs de sorts et l'illusionniste. Elles restent en position quand le reste se met à l'abri. */
export function gardeMagique(id: IdVaisseau): boolean {
  return lanceurDeSorts(id) || VAISSEAUX[id].sort === 'illusion';
}

/** Lanceurs de sorts (envoûteur, exorciste, kamikaze, techno-prêtre) : ils agissent avant les rounds, ou en tombant. */
export function lanceurDeSorts(id: IdVaisseau): boolean {
  const sort = VAISSEAUX[id].sort;
  return sort !== undefined && SORTS_ALEATOIRES.has(sort);
}

/**
 * Unités que chaque composition peut adopter. Sondes et colonisateurs sont achetés à part. Un profil qui a
 * une défense magique y garde ses lanceurs de sorts : sa garnison n'en adopte pas.
 */
export const FAMILLES = {
  flotte: IDS_VAISSEAUX.filter((id) => !VAISSEAUX[id].terrestre && id !== 'sonde' && id !== 'colonisateur' && !horsTirage(id)),
  defense: IDS_DEFENSES,
  garnison: IDS_VAISSEAUX.filter((id) => VAISSEAUX[id].terrestre && !horsTirage(id)),
  garnisonSansLanceurs: IDS_VAISSEAUX.filter((id) => VAISSEAUX[id].terrestre && !lanceurDeSorts(id) && !horsTirage(id)),
  magie: IDS_VAISSEAUX.filter(lanceurDeSorts),
};
const INDISPENSABLES: ReadonlySet<string> = new Set<IdVaisseau>(['navette', 'cargo']);
/** Un arcaniste ne délaisse ni ses maîtres ni ses mages de combat : sans eux, il n'a plus d'armée. */
const INDISPENSABLES_ARCANISTE: ReadonlySet<string> = new Set<IdVaisseau>(['navette', 'cargo', 'maitreMagicien', 'mageOffensif', 'mageDefensif', 'invocateur']);

/**
 * Composition d'un bot. Le tirage ne dépend que de la graine de l'univers, du
 * numéro du joueur et des réglages : rien n'est sauvegardé, la composition est
 * la même d'un chargement à l'autre, et un changement de réglage s'applique
 * aussitôt à tous les bots.
 */
export function compositionDuBot(profil: Profil, graine: number, joueur: number): Composition {
  const rng = new Rng(Math.imul(graine | 0, 0x2c1b3c6d) ^ Math.imul(joueur + 1, 0x9e3779b1) ^ 0x51ed);
  const avecMagie = Object.keys(profil.magie).length > 0;
  const gardes = profil.arcanes ? INDISPENSABLES_ARCANISTE : INDISPENSABLES;
  return {
    flotte: varier(profil.flotte, FAMILLES.flotte, rng),
    defense: varier(profil.defense, FAMILLES.defense, rng),
    garnison: varier(profil.garnison, avecMagie ? FAMILLES.garnisonSansLanceurs : FAMILLES.garnison, rng, gardes),
    // Tirée en dernier : les autres familles des profils sans magie restent celles d'avant.
    magie: avecMagie ? varier(profil.magie, FAMILLES.magie, rng) : {},
  };
}

// ── Traits personnels ───────────────────────────────────────────────────────

/**
 * La compétence d'un bot se décline en trois traits, chacun de 0 à 1 :
 * - économie : justesse de ses choix de bâtiments, patience, longueur de ses files ;
 * - militaire : soin de ses raids (sondes, flotte dosée, combats simulés, flotte rassemblée) ;
 * - vigilance : mise à l'abri, réaction aux attaques et aux espionnages, riposte.
 * Un bot peut ainsi soigner ses mines et négliger sa flotte, ou l'inverse. Sa compétence reste sa
 * moyenne, et règle toujours sa durée de jeu et son assiduité (cycle.ts, emploiDuTemps.ts).
 */
export interface Traits {
  economie: number;
  militaire: number;
  vigilance: number;
}

/**
 * Traits d'un bot : sa compétence, plus ou moins `ecart` pour chacun (bornés de 0,05 à 1). Comme sa
 * composition, le tirage ne dépend que de la graine de l'univers et du numéro du joueur : rien n'est
 * sauvegardé. Avec un écart nul, les trois traits valent sa compétence.
 */
export function traitsDuBot(competence: number, ecart: number, graine: number, joueur: number): Traits {
  if (ecart <= 0) return { economie: competence, militaire: competence, vigilance: competence };
  const rng = new Rng(Math.imul(graine | 0, 0x1f83d9ab) ^ Math.imul(joueur + 1, 0x5be0cd19) ^ 0x7a17);
  const trait = (): number => Math.min(1, Math.max(0.05, competence + rng.entre(-ecart, ecart)));
  return { economie: trait(), militaire: trait(), vigilance: trait() };
}

function varier<K extends string>(
  base: Partial<Record<K, number>>,
  famille: readonly K[],
  rng: Rng,
  gardes: ReadonlySet<string> = INDISPENSABLES,
): Partial<Record<K, number>> {
  const poids = Object.values<number | undefined>(base).filter((p): p is number => p !== undefined);
  const moyen = poids.length > 0 ? poids.reduce((a, b) => a + b, 0) / poids.length : 1;
  const lnEcart = Math.log(VARIETE.ecart);
  const out: Partial<Record<K, number>> = {};
  for (const id of famille) {
    const p = base[id];
    if (p !== undefined) {
      if (!gardes.has(id) && rng.chance(VARIETE.abandon)) continue;
      out[id] = p * Math.exp(rng.entre(-lnEcart, lnEcart));
    } else if (rng.chance(VARIETE.ajout)) {
      out[id] = moyen * rng.entre(VARIETE.poidsAjout[0], VARIETE.poidsAjout[1]);
    }
  }
  // Tout délaissé : le bot garde au moins l'unité préférée de son profil.
  if (Object.keys(out).length === 0 && poids.length > 0) {
    const [id, p] = (Object.entries(base) as [K, number][]).reduce((a, b) => (b[1] > a[1] ? b : a));
    out[id] = p;
  }
  return out;
}
