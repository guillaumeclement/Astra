/**
 * Structures de données du monde.
 *
 * Tout est en objets simples (sérialisables, sauf les `Map` et les générateurs
 * aléatoires, qui auront leur propre format de sauvegarde). Les identifiants de
 * joueurs et de planètes sont leurs index dans `Monde.joueurs` / `Monde.planetes`.
 */
import type { Rng } from './aleatoire.ts';
import type { FileEvenements } from './fileEvenements.ts';
import type { IdAgent, IdBatiment, IdDefense, IdEchangeable, IdMissile, IdRecherche, IdRessource, IdUnite, IdVaisseau, Res } from './contenu.ts';
import type { IdProfil } from './bots/profils.ts';

export interface Coord {
  g: number;
  s: number;
  p: number;
}

export type Vaisseaux = Partial<Record<IdVaisseau, number>>;
export type Defenses = Partial<Record<IdDefense, number>>;
export type Agents = Partial<Record<IdAgent, number>>;
export type Missiles = Partial<Record<IdMissile, number>>;

/** Lot d'unités en production. Seul le `debut` du premier lot de la file compte. */
export interface LotChantier {
  unite: IdUnite | IdAgent | IdMissile;
  estDefense: boolean;
  estAgent?: boolean;
  estMissile?: boolean;
  restant: number;
  /** File des arcanes : durée avec un seul maître (N maîtres vont N fois plus vite). */
  dureeUnitaire: number;
  /** Date de début de l'unité en cours de fabrication (inutilisée dans la file des arcanes). */
  debut: number;
  /** File des arcanes : travail déjà fait sur l'unité en cours, en secondes × maîtres. */
  progres?: number;
}

/** Colonie tenue par les troupes d'un autre joueur : à `fin`, elle lui revient (voir occupation.ts). */
export interface Occupation {
  occupant: number;
  debut: number;
  fin: number;
}

export interface Planete {
  id: number;
  proprietaire: number;
  /** Occupation en cours : son propriétaire n'y donne plus d'ordres. */
  occupation: Occupation | null;
  /** Unités de l'occupant sur place : elles seules la défendent tant que dure l'occupation. */
  garnison: Vaisseaux;
  nom: string;
  coord: Coord;
  temperature: number;
  /** Stock à la date `derniereMaj` (calcul paresseux, voir economie.ts). */
  stock: Res;
  derniereMaj: number;
  /**
   * Cache : production par seconde (l'hydrogène peut être négatif si la
   * centrale à fusion en brûle plus qu'il n'en est extrait) et énergie.
   * Recalculés quand les bâtiments changent.
   */
  prodParSec: Res;
  /**
   * Débit quand le réacteur à fission a vidé le stock d'uranium : il tourne
   * alors au rythme de l'uranium extrait sur place. Absent si l'uranium ne
   * manque jamais (pas de réacteur, ou extraction suffisante).
   */
  prodSansUranium?: Res;
  energie: { production: number; consommation: number };
  /** Richesse des gisements rares (0 = aucun) : multiplie la production du puits ou de la mine. */
  gisements: Gisements;
  batiments: Record<IdBatiment, number>;
  /**
   * Vaisseaux, troupes et unités magiques en position : ils défendent la
   * planète, et peuvent être détruits, envoûtés ou frappés par des missiles.
   */
  vaisseaux: Vaisseaux;
  /** Les mêmes, à l'abri (hangar, bunker) : intouchables, mais ils ne défendent pas. */
  abri: Vaisseaux;
  /** Les unités qui arrivent (production, retour de flotte) vont à l'abri plutôt qu'en position. */
  abriParDefaut: boolean;
  defenses: Defenses;
  /** Missiles stockés dans le silo. */
  missiles: Missiles;
  /** Bouclier anti-nucléaire à la date `t` (il se recharge avec le temps, voir FRAPPES). */
  bouclierNucleaire: { valeur: number; t: number };
  /** Date à partir de laquelle le portail peut de nouveau servir, au départ comme à l'arrivée (0 : jamais utilisé). */
  portailPret: number;
  /** Agents (hackers) : ils restent sur la planète et ne combattent pas. */
  agents: Agents;
  construction: { batiment: IdBatiment; niveau: number; fin: number } | null;
  /**
   * Bâtiments à construire ensuite (10 au plus avec celui en cours). Chacun est
   * payé à son démarrage ; faute de ressources, la tête de file attend.
   */
  fileBatiments: IdBatiment[];
  /** Date de la prochaine tentative de démarrage de la file (tête en attente de ressources). */
  repriseFile: number | null;
  /** File du chantier spatial (vaisseaux, défenses). */
  chantier: LotChantier[];
  /** File de la caserne et de la tour des arcanes (troupes, maîtres magiciens). */
  caserne: LotChantier[];
  /**
   * Lanceurs de sorts formés par les maîtres magiciens en position : la file
   * avance au rythme du nombre de maîtres, et s'arrête s'il n'y en a plus.
   */
  fileArcanes: LotChantier[];
  /** File du centre d'espionnage (agents). */
  fileEspionnage: LotChantier[];
  /** File du silo (missiles), séparée du chantier : la fabrication est longue. */
  fileSilo: LotChantier[];
  /**
   * Planète disparue (son propriétaire, inactif, a été retiré de l'univers).
   * L'emplacement du tableau est vide en attendant d'être réutilisé par une
   * nouvelle planète (voir `planetesLibres`).
   */
  detruite?: boolean;
  /** Réseaux de corruption adverses installés sur la planète (ids). */
  infiltres: number[];
  /** Part de la production détournée par ces réseaux (affichée au propriétaire, sans leurs auteurs). */
  fuite: number;
  /** Date de la prochaine rafle du contre-espionnage (null s'il n'y a aucun réseau infiltré). */
  prochaineRafle: number | null;
}

/**
 * Réseau de corruption : des espions envoyés sur une planète adverse. En route
 * jusqu'à `arrivee`, puis actifs, jusqu'à leur rappel (`retour` fixé) ou leur
 * capture.
 */
export interface Reseau {
  id: number;
  proprietaire: number;
  /** Planète d'envoi : elle paie, reçoit le butin et accueille les espions au retour. */
  origine: number;
  cible: number;
  espions: number;
  depart: number;
  arrivee: number;
  /** Date de retour sur la planète d'origine, une fois rappelé (null sinon). */
  retour: number | null;
  /** Détournement compté jusqu'à cette date. */
  derniereMaj: number;
  /** Cumuls : ressources livrées, pots-de-vin payés, espions perdus. */
  butin: Res;
  potsDeVin: number;
  pertes: number;
}

export interface Gisements {
  mana: number;
  uranium: number;
}

/**
 * `frappe` : une salve de missiles (pas de vaisseaux, pas de retour, pas de créneau de flotte).
 * `interception` : rejoint une flotte adverse à son point d'arrivée, juste avant qu'elle se pose (voir interception.ts).
 * `invasion` : une attaque dont les troupes au sol, victorieuses, débarquent et occupent la colonie (voir occupation.ts).
 */
export type Mission = 'transport' | 'stationnement' | 'espionnage' | 'attaque' | 'colonisation' | 'recyclage' | 'frappe' | 'interception' | 'invasion';

export interface Flotte {
  id: number;
  proprietaire: number;
  mission: Mission;
  /** Planète de départ (et de retour). */
  origine: number;
  cible: Coord;
  vaisseaux: Vaisseaux;
  cargaison: Res;
  /** Uranium chargé en munitions (attaque) : consommé au combat, rendu au retour sinon. */
  munitions?: number;
  /** Missiles d'une frappe. */
  missiles?: Missiles;
  /** Interception : la flotte adverse visée. */
  proie?: number;
  /** Joueur que cette flotte a combattu (attaque, interception) : il la suit jusqu'à ce qu'elle se pose. */
  repereePar?: number;
  /** Assaut d'une coalition (voir coalition.ts) : elle arrive au rendez-vous et combat avec les autres flottes de l'assaut. */
  coalition?: number;
  /** Durée réelle de son vol quand elle patiente jusqu'à un rendez-vous (assaut) : son retour ne dure pas plus. */
  trajet?: number;
  depart: number;
  arrivee: number;
  retour: number;
  enRetour: boolean;
}

export interface Rapport {
  t: number;
  planete: number;
  proprietaire: number;
  /**
   * Niveau de détail : ressources ≥ 1, flotte ≥ 2, défenses, agents, missiles
   * et bouclier anti-nucléaire ≥ 3, bâtiments ≥ 5, recherches ≥ 7 (`REGLES.detailRapport`).
   */
  detail: number;
  ressources: Res;
  /** Reliques que porte la planète au moment du rapport, à tout niveau de détail (absent sans relique). */
  reliques?: IdRessource[];
  vaisseaux?: Vaisseaux;
  /** Unités à l'abri (même niveau de détail que la flotte). */
  abri?: Vaisseaux;
  defenses?: Defenses;
  agents?: Agents;
  /** Missiles en stock et bouclier anti-nucléaire au moment du rapport (même niveau de détail que les défenses). */
  missiles?: Missiles;
  bouclierNucleaire?: { valeur: number; max: number };
  /** Absorption par round des dômes de bouclier (même niveau de détail que les défenses), s'il y en a. */
  dome?: number;
  batiments?: Record<IdBatiment, number>;
  recherches?: Record<IdRecherche, number>;
  /** Rapport laissé par un combat : l'attaquant a vu ce qui reste (de quoi lancer une deuxième vague). */
  combat?: boolean;
  /** Déjà utilisé pour lancer une attaque. */
  exploite?: boolean;
  /**
   * Un bot a simulé le combat et y a renoncé : la force de sa flotte de combat à ce moment-là. Il
   * n'y revient pas avec ce rapport tant que sa flotte n'a pas grossi (voir bots/raids.ts).
   */
  ecarte?: number;
}

/** Flotte promise à une coalition : la planète d'où elle partirait, ses unités et leur valeur à la date `t`. */
export interface Promesse {
  joueur: number;
  planete: number;
  vaisseaux: Vaisseaux;
  valeur: number;
  t: number;
}

/**
 * Coalition contre le détenteur d'une relique (voir coalition.ts) : un appel public, les flottes promises,
 * puis un assaut groupé au rendez-vous.
 */
export interface Coalition {
  id: number;
  /** Celui qui a ouvert l'appel : lui seul lance l'assaut. */
  chef: number;
  /** Planète visée (elle porte une relique) et son propriétaire. */
  planete: number;
  detenteur: number;
  ouverte: number;
  /** Sans assaut en cours à cette date, l'appel se ferme. */
  expire: number;
  promesses: Promesse[];
  /** Dernier rapport d'un membre sur la planète (espionnage, ou fin d'un assaut) : tous les membres le lisent. */
  rapport: Rapport | null;
  /** Assaut en cours : date du combat (null sinon), et flottes parties pour lui (celles rappelées ou détruites y restent). */
  rendezVous: number | null;
  flottes: number[];
  /** Assauts livrés. */
  assauts: number;
  /** Appel fermé : aucun autre ne s'ouvre sur cette planète avant cette date (null tant qu'il est ouvert). */
  repos: number | null;
  /** Joueurs qui ont retiré leur promesse parce qu'ils n'y trouvaient pas leur compte : ils ne reviennent pas (bots). */
  refus: number[];
  /** Chef bot : dernière fois qu'il a simulé l'assaut, et dernière sonde qu'il a envoyée pour lui. */
  juge: number;
  sonde: number;
}

/** État propre à un bot : personnalité, emploi du temps, mémoire. */
export interface EtatBot {
  profil: IdProfil;
  /** 0 → joue mal et au hasard, 1 → joue de façon optimale et régulière. */
  competence: number;
  rng: Rng;
  /** Décalage horaire par rapport au joueur (s). */
  decalage: number;
  /** Heure locale du coucher (0–24) et durée du sommeil (h). */
  coucher: number;
  dureeSommeil: number;
  sessionsParJour: number;
  finSession: number;
  /** Date à laquelle le bot a arrêté de jouer (null tant qu'il joue). */
  abandon: number | null;
  inactif: boolean;
  /**
   * Pertes subies récemment (pillage, unités détruites), en valeur, à la date
   * `majPertes` : elles s'effacent de moitié tous les 3 jours. Un bot qui perd
   * gros par rapport à sa production se décourage (voir bots/cycle.ts).
   */
  pertesRecentes: number;
  majPertes: number;
  /** Dernière fois que le bot s'est demandé s'il continuait. */
  derniereEvaluation: number;
  derniereAttaqueSubie: number | null;
  /** Clés de coordonnées des champs de débris repérés. */
  debrisConnus: number[];
  /** Pas de nouvelle colonisation avant cette date (un colonisateur est en route). */
  colonisationJusqua: number;
  /** Plus grand nombre de hackers vu chez un attaquant (rapports de combat subis). */
  hackersHostiles: number;
  /** Ce qu'il lui restait de son quota de hackers (`IA.hackersParJour`) à sa dernière commande, à la date `t`. Absent : quota entier. */
  quotaHackers?: { t: number; reste: number };
  /** Ses meilleures cibles : pillées avec profit, il les sonde de nouveau une fois remplies (voir `espionner`). */
  fermes: Ferme[];
  /** Bâtiments mis en file avant une longue absence : ceux qui n'ont pas démarré sont retirés au réveil. */
  fileAbsence: { planete: number; batiment: IdBatiment }[];
  /** Espionnages subis récemment (la dernière sonde par planète) : une attaque peut suivre. */
  espionnagesSubis: { planete: number; espion: number; t: number }[];
  /**
   * Unités adverses vues dans ses rapports d'espionnage (vaisseaux en position et défenses) : part
   * en valeur de chaque type, en moyenne glissante. Sa flotte s'y adapte (voir bots/adaptation.ts).
   */
  adverses: Partial<Record<IdUnite, number>>;
  /** Unités des flottes qui l'ont attaqué, de la même façon : ses défenses s'y adaptent. */
  assaillants: Partial<Record<IdVaisseau, number>>;
  /** Ceux qui l'ont attaqué et lui ont coûté le plus : il les sonde et les pille plus volontiers (voir bots/memoire.ts). */
  rivaux: Rival[];
  /** Cible convoitée, encore trop forte pour sa flotte : il s'arme pour elle (voir bots/raids.ts). */
  objectif: Objectif | null;
}

/**
 * Un joueur qui a attaqué le bot : la planète d'où est partie sa dernière attaque, ce qu'il lui a
 * coûté (valeur, à la date `t` : elle s'efface avec le temps), la dernière sonde envoyée chez lui, et
 * la dernière fois qu'il a comparé leurs points militaires (`aPortee` : le rival ne le surclasse pas trop).
 */
export interface Rival {
  joueur: number;
  planete: number;
  subi: number;
  t: number;
  sonde: number | null;
  juge: number | null;
  aPortee: boolean;
}

/**
 * Cible qu'un bot garde en tête : la force qu'il lui faudrait (estimation rapide, à la dernière
 * vue), depuis quand il la vise, et la dernière sonde qu'il y a envoyée pour elle.
 */
export interface Objectif {
  planete: number;
  proprietaire: number;
  depuis: number;
  requis: number;
  sonde: number;
}

/**
 * Une cible pillée avec profit : date du dernier raid (ou de la dernière sonde), butin attendu,
 * production estimée (valeur par heure, 0 si inconnue), sondes envoyées depuis le dernier raid.
 */
export interface Ferme {
  planete: number;
  proprietaire: number;
  t: number;
  butin: number;
  production: number;
  vaines: number;
}

export interface Joueur {
  id: number;
  nom: string;
  estBot: boolean;
  arrivee: number;
  planetes: number[];
  /** Colonies d'autres joueurs que ses troupes occupent : chacune réserve une place de planète (Astrophysique). */
  occupations: number[];
  /** Après une colonie perdue, aucune autre ne peut être envahie avant cette date. */
  immuniteCapture: number;
  /**
   * Trésor : les crédits sont communs à toutes ses planètes. Chacune produit
   * les siens dans son stock, versés ici à chaque lecture (voir `tresor`).
   */
  credits: number;
  recherches: Record<IdRecherche, number>;
  recherche: { id: IdRecherche; niveau: number; fin: number; planete: number } | null;
  /**
   * Recherches en file (le joueur ; les bots n'en mettent pas) : chacune démarre à la fin de la
   * précédente, payée au démarrage par le laboratoire choisi.
   */
  fileRecherches: { id: IdRecherche; planete: number }[];
  /** Prochaine tentative de démarrer la tête de la file des recherches, faute de ressources (null sinon). */
  repriseRecherche: number | null;
  flottesEnVol: number;
  /** Ses réseaux de corruption (ids), en route, actifs ou sur le retour. */
  reseaux: number[];
  /** Date de la prochaine solde des espions (null s'il n'en a aucun). */
  prochainePaie: number | null;
  /** Points des bâtiments et recherches terminés (coût total / 1000). */
  pointsInvestis: number;
  /** Rapports d'espionnage, par planète cible. */
  rapports: Map<number, Rapport>;
  bilan: BilanJoueur;
  /** Messages reçus, du plus récent au plus ancien (joueur humain uniquement). */
  messages: Message[];
  bot: EtatBot | null;
  /** Retiré de l'univers (inactif depuis trop longtemps) : ses planètes ont disparu. */
  supprime?: boolean;
}

// ── Messages (joueur humain) ────────────────────────────────────────────────

export interface UnitesCombat {
  unite: IdUnite;
  avant: number;
  apres: number;
  /** Unités gagnées par envoûtement pendant ce combat. */
  converti?: boolean;
}

export type Camp = 'attaquant' | 'defenseur';

/** Ce qu'ont fait les sorts : avant le premier round, puis pendant les rounds (martyre, sorts de combat). */
export interface JournalMagie {
  /** Dégâts magiques infligés par les mages offensifs de chaque camp, tous rounds confondus (absent sans eux). */
  degatsMagiques?: Record<Camp, number>;
  /** Dégâts que l'égide de chaque camp peut absorber au premier round (absent sans mage défensif). */
  egide?: Record<Camp, number>;
  /** Dégâts arrêtés par l'égide de chaque camp, tous rounds confondus. */
  absorbeEgide?: Record<Camp, number>;
  /** Multiplicateur d'attaque des invocateurs de chaque camp au premier round (0 sans invocateur ; absent si aucun camp n'en a). */
  invocation?: Record<Camp, number>;
  /** Leurres créés par les illusionnistes de chaque camp, et ceux qu'un tir ou un sort a dissipés (absents sans illusionniste). */
  leurres?: Record<Camp, number>;
  leurresTouches?: Record<Camp, number>;
  /** Aura des maîtres de chaque camp : ce qu'elle ajoute à ses sorts (0,27 = +27 %). Absent si aucun camp n'en a. */
  aura?: Record<Camp, number>;
  /** Envoûtements annulés par les exorcistes de chaque camp. */
  exorcismes: Record<Camp, number>;
  /** Mages kamikazes de chaque camp bloqués par les exorcistes adverses (absent des anciens rapports). */
  kamikazesExorcises?: Record<Camp, number>;
  /** Unités passées dans le camp `vers`. */
  conversions: { unite: IdUnite; nb: number; vers: Camp }[];
  /** Unités détruites par les kamikazes du camp `par`. */
  kamikazes: { unite: IdUnite; nb: number; par: Camp }[];
  /** Unités emportées par les techno-prêtres du camp `par` en tombant, tous rounds confondus (absent sans techno-prêtre tué). */
  martyrs?: { unite: IdUnite; nb: number; par: Camp }[];
}

export interface MessageCombat {
  type: 'combat';
  role: Camp;
  coord: Coord;
  planete: string;
  attaquant: string;
  defenseur: string;
  vainqueur: Camp | 'nul';
  rounds: number;
  unitesAttaquant: UnitesCombat[];
  /** Effectifs à la fin du combat (avant la remise en état des défenses). */
  unitesDefenseur: UnitesCombat[];
  /** Défenses détruites puis remises en état après le combat. */
  reparees?: Partial<Record<IdDefense, number>>;
  butin: Res;
  /** Part du butin envoyée par les siphonneurs sur la planète de départ (comprise dans `butin`). */
  siphonne?: Res;
  debris: Res;
  magie?: JournalMagie;
  /** Présent dès qu'un des deux camps a des hackers. */
  piratage?: Piratage;
  /** Uranium brûlé en munitions par chaque camp, et bonus d'attaque obtenu. */
  munitions?: Record<Camp, { uranium: number; bonus: number }>;
  /** Dégâts arrêtés par les dômes de bouclier du défenseur, tous rounds confondus. */
  dome?: number;
  /** Reliques passées à l'attaquant (il a gagné sur une planète qui en portait). */
  reliques?: IdRessource[];
  /**
   * Assaut d'une coalition : les joueurs du camp attaquant. `unitesAttaquant` additionne leurs flottes ; pour un
   * attaquant, `butin`, `reliques` et les crédits du `piratage` sont sa part ; pour le défenseur, le total.
   */
  allies?: AllieCombat[];
  /** Combat entre deux flottes, au point d'arrivée de la flotte interceptée (`planete` : son nom, ou vide). */
  interception?: true;
  /** Combat contre la garnison d'une planète occupée (le défenseur est l'occupant) ; `sortie` : mené par les unités sur place. */
  garnison?: true;
  sortie?: true;
}

/** Un joueur d'un assaut groupé : valeur engagée, valeur perdue, valeur du butin emporté, reliques reçues. */
export interface AllieCombat {
  nom: string;
  engage: number;
  pertes: number;
  butin: number;
  reliques?: IdRessource[];
}

/** Duel de hackers d'une attaque : crédits virés de la cible vers la planète de départ. */
export interface Piratage {
  hackersAttaquant: number;
  hackersDefenseur: number;
  credits: number;
  /** Forces comparées (hackers bonifiés par la Cryptographie), quand elles diffèrent des nombres. */
  forceAttaquant?: number;
  forceDefenseur?: number;
}

export interface MessageEspionnage {
  type: 'espionnage';
  coord: Coord;
  planete: string;
  cible: string;
  /** null : sondes surclassées, aucun renseignement. */
  rapport: Rapport | null;
}

export interface MessageEspionnageSubi {
  type: 'espionnageSubi';
  coord: Coord;
  planete: string;
  espion: string;
  origine: Coord;
}

export interface MessageInfo {
  type: 'info';
  titre: string;
  texte: string;
}

export interface MessageFrappe {
  type: 'frappe';
  role: Camp;
  coord: Coord;
  planete: string;
  attaquant: string;
  defenseur: string;
  /** Missiles tirés et missiles arrêtés par le bouclier anti-nucléaire, par type. */
  tires: Missiles;
  arretes: Missiles;
  bouclierAvant: number;
  bouclierApres: number;
  /** Unités de la cible avant et après (défenses comprises). */
  unites: UnitesCombat[];
  /** Missiles de la cible détruits dans son silo (contre-batterie). */
  missilesDetruits?: Missiles;
}

/**
 * Une flotte a déposé sa cargaison sur une planète : au retour d'une mission (`retour`, sur sa planète de
 * départ), à l'arrivée d'un transport ou d'un stationnement. Envoyé au propriétaire de la flotte ; pour un
 * transport chez un autre joueur, celui-ci en reçoit un aussi, avec le nom de l'expéditeur.
 */
export interface MessageDepot {
  type: 'depot';
  motif: 'retour' | 'transport' | 'stationnement';
  /** Mission de la flotte (au retour : celle dont elle rentre). */
  mission: Mission;
  coord: Coord;
  planete: string;
  ressources: Res;
  /** Transport reçu d'un autre joueur. */
  expediteur?: string;
}

export type ContenuMessage = MessageCombat | MessageEspionnage | MessageEspionnageSubi | MessageInfo | MessageFrappe | MessageDepot;
export type Message = ContenuMessage & { id: number; t: number; lu: boolean };

/** Bilan militaire cumulé (valeurs pondérées par VALEUR). */
export interface BilanJoueur {
  raids: number;
  raidsSubis: number;
  pille: number;
  pillageSubi: number;
  /** Crédits gagnés et perdus par piratage. */
  pirate: number;
  pirateSubi: number;
  pertes: number;
  /** Valeur détournée par corruption, et subie. */
  corrompu: number;
  corruptionSubie: number;
}

export type Evenement =
  | { t: number; type: 'arriveeJoueur'; joueur: number }
  | { t: number; type: 'reveilBot'; joueur: number }
  | { t: number; type: 'finBatiment'; planete: number }
  | { t: number; type: 'repriseFile'; planete: number }
  | { t: number; type: 'repriseRecherche'; joueur: number }
  | { t: number; type: 'finRecherche'; joueur: number }
  | { t: number; type: 'arriveeFlotte'; flotte: number }
  | { t: number; type: 'retourFlotte'; flotte: number }
  | { t: number; type: 'arriveeReseau'; reseau: number }
  | { t: number; type: 'retourReseau'; reseau: number }
  | { t: number; type: 'rafle'; planete: number }
  | { t: number; type: 'paie'; joueur: number }
  | { t: number; type: 'suppressionJoueur'; joueur: number }
  | { t: number; type: 'finOccupation'; planete: number }
  /** Sans `reliques` : toutes celles qui ne sont pas encore apparues ; sinon celles-là (nouvel essai de placement). */
  | { t: number; type: 'apparitionReliques'; reliques?: IdRessource[] };

export interface ConfigMonde {
  graine: number;
  galaxies: number;
  systemes: number;
  positions: number;
  /** Vitesse de l'économie : production, durées de construction, de recherche et de formation (×1 : `RYTHME.eco`). */
  vitesseEco: number;
  /** Vitesse des flottes, réglée à part : durées de vol (×1 : `RYTHME.flotte`). */
  vitesseFlotte: number;
  nbBots: number;
  /** Les bots arrivent progressivement pendant ce nombre de jours. */
  etalementArriveesJours: number;
  avecJoueur: boolean;
  /**
   * Heure locale (0 à 24) à la création de l'univers : les bots dorment la nuit
   * de l'heure réelle. Absente (simulations), l'univers commence à minuit.
   */
  heureDepart?: number;
  /**
   * Essai en cours (simulations) : ce comportement des bots n'est donné qu'à ceux de numéro impair,
   * pour comparer les deux moitiés dans le même univers (voir `actif` dans bots/reglages.ts).
   */
  essai?: string;
}

export interface Stats {
  /** Capture : invasions arrivées, occupations commencées, occupations brisées (garnison battue), colonies passées à l'occupant. */
  invasions: number;
  occupations: number;
  liberations: number;
  captures: number;
  /** Interceptions : combats livrés, gagnés par l'intercepteur, manqués (proie rappelée ou disparue), et valeur de la cargaison prise. */
  interceptions: number;
  interceptionsGagnees: number;
  interceptionsManquees: number;
  butinInterception: number;
  /** Sauts de portail, et valeur déplacée (unités et ressources, pondérées par VALEUR). */
  sautsPortail: number;
  valeurPortail: number;
  evenements: number;
  pensees: number;
  batiments: number;
  recherches: number;
  flottes: number;
  espionnages: number;
  combats: number;
  colonisations: number;
  /** Valeur pillée (pondérée par VALEUR). */
  pillage: number;
  /** Crédits virés par piratage. */
  piratage: number;
  recyclage: number;
  transactions: number;
  conversions: number;
  /** Frappes de missiles. */
  frappes: number;
  /** Valeur détournée par corruption, pots-de-vin et soldes payés, espions pris par les rafles et déserteurs. */
  corruption: number;
  potsDeVin: number;
  soldes: number;
  espionsPris: number;
  deserteurs: number;
  /** Bots qui ont abandonné, et joueurs retirés de l'univers. */
  abandons: number;
  suppressions: number;
  /** Attaques dont la flotte emportait des troupes au sol (ni mages ni maîtres), et nombre de ces troupes. */
  raidsAvecTroupes: number;
  troupesEngagees: number;
  /** Unités emportées par les techno-prêtres en tombant. */
  martyrs: number;
  /** Colonies fondées sur une position à gisement (mana ou uranium). */
  colonisationsGisement: number;
  /**
   * Missiles tirés et leur valeur, missiles arrêtés par les boucliers anti-nucléaires,
   * valeur détruite par ceux qui passent (défenses, unités en position, missiles du silo).
   */
  missilesTires: number;
  valeurMissilesTires: number;
  missilesArretes: number;
  valeurDetruiteParMissiles: number;
  /**
   * Magie : combats où au moins un sort a été lancé, valeur des unités envoûtées (leur nombre : `conversions`),
   * unités tuées par les kamikazes, sorts annulés par les exorcistes (et, avant le 27/11/2026, repoussés par les Sceaux de protection).
   */
  combatsMagiques: number;
  valeurConvertie: number;
  tuesParKamikazes: number;
  sortsAnnules: number;
  /** Sorts de combat : dégâts des mages offensifs (après dômes et égide adverse), dégâts arrêtés par l'égide. */
  degatsMagiques: number;
  absorbeEgide: number;
  /** Butin envoyé par les siphonneurs (valeur, comprise dans `pillage`) ; tirs et sorts pris par les leurres des illusionnistes. */
  butinSiphonne: number;
  leurresTouches: number;
  /** Bourse, par ressource : quantités échangées, crédits payés, commissions retirées de la circulation. */
  echanges: Record<IdEchangeable, { quantite: number; credits: number }>;
  commissions: number;
  /**
   * Flottes des bots : rassemblées sur leur base des raids, envoyées en renfort d'une planète
   * attaquée, attaques rappelées pour la défendre, sondages en riposte (sur l'origine d'une
   * attaque reçue) et juste après une frappe de missiles, recycleurs partis derrière une
   * attaque, attaques dont les débris attendus valaient plus que le butin (chasse aux flottes).
   */
  rassemblements: number;
  renforts: number;
  rappels: number;
  ripostes: number;
  sondagesApresFrappe: number;
  recyclagesSuivis: number;
  chasses: number;
  /**
   * Raids des bots : deuxièmes vagues (d'après le rapport du combat précédent), raids avec une
   * partie de la flotte seulement, sondes vers une ferme connue, raids remis faute d'hydrogène ;
   * bâtiments mis en file avant une longue absence, et ceux qui ont démarré pendant ; planètes
   * dont la flotte reste à l'abri après un espionnage subi.
   */
  deuxiemesVagues: number;
  raidsPartages: number;
  fermesSondees: number;
  raidsSansCarburant: number;
  fileAvantAbsence: number;
  fileDemarree: number;
  alertesEspionnage: number;
  /** Bâtiments que les bots ont mis en file (ou lancés) au-delà du premier de leur réveil, payables d'avance. */
  fileRemplie: number;
  /** Reliques gagnées au combat ; reliques replacées chez un bot (apparition, ou détenteur retiré de l'univers) ; sondes des bots vers une relique. */
  reliquesVolees: number;
  reliquesPlacees: number;
  sondesReliques: number;
  /**
   * Jugement des bots : combats simulés avant un raid ou une défense ; raids auxquels la simulation
   * a fait renoncer ; raids lancés grâce à elle (la marge du profil les écartait) ; planètes tenues
   * en position face à une attaque ; sondes vers un rival ; objectifs retenus, et attaques lancées
   * sur un objectif.
   */
  simulations: number;
  raidsEcartes: number;
  raidsOses: number;
  defensesTenues: number;
  sondesRivaux: number;
  objectifs: number;
  objectifsAttaques: number;
  /**
   * Coalitions : appels ouverts, flottes promises (première promesse de chaque membre), assauts lancés,
   * flottes parties en assaut et celles rappelées avant le rendez-vous, assauts livrés et gagnés, valeur
   * engagée et perdue par les attaquants, valeur perdue par les défenseurs, appels fermés sans victoire.
   */
  appels: number;
  promesses: number;
  assautsLances: number;
  flottesEnAssaut: number;
  flottesRetirees: number;
  assauts: number;
  assautsGagnes: number;
  valeurEnAssaut: number;
  pertesEnAssaut: number;
  pertesSousAssaut: number;
  appelsFermes: number;
}

export interface Monde {
  config: ConfigMonde;
  /** Date courante de la simulation (s depuis la création de l'univers). */
  t: number;
  rng: Rng;
  file: FileEvenements<Evenement>;
  joueurs: Joueur[];
  /** Indexé par id de planète ; les planètes disparues y restent, marquées `detruite`. */
  planetes: Planete[];
  /** Ids de planètes disparues, réutilisés (dans l'ordre) par les prochaines planètes créées. */
  planetesLibres: number[];
  flottes: Map<number, Flotte>;
  reseaux: Map<number, Reseau>;
  prochainIdReseau: number;
  /** Clé de coordonnées → id de planète. */
  occupation: Map<number, number>;
  /** Clé de système → ids des planètes du système. */
  systemes: Map<number, number[]>;
  /** Clé de coordonnées → champ de débris. */
  debris: Map<number, Res>;
  prochainIdFlotte: number;
  prochainIdMessage: number;
  bourse: Bourse;
  /** Planète qui porte la relique de chaque ressource (null : pas encore apparue). */
  reliques: Record<IdRessource, number | null>;
  /** Date à laquelle chaque relique est arrivée sur la planète qui la porte (son détenteur la garde depuis). */
  reliquesDepuis: Record<IdRessource, number>;
  /** Coalitions ouvertes, ou fermées depuis peu (voir coalition.ts) : une au plus par planète. */
  coalitions: Coalition[];
  prochainIdCoalition: number;
  stats: Stats;
}

// ── Bourse ──────────────────────────────────────────────────────────────────

/**
 * Ordre à la bourse, avec séquestre : une vente a déjà retiré la marchandise de
 * sa planète, un achat a déjà retiré les crédits (quantité × prix maximal).
 */
export interface Ordre {
  id: number;
  joueur: number;
  /** Planète qui fournit le séquestre et reçoit le résultat. */
  planete: number;
  sens: 'vente' | 'achat';
  ressource: IdEchangeable;
  /** Quantité restant à exécuter. */
  quantite: number;
  /** Prix unitaire en crédits (minimum pour une vente, maximum pour un achat). */
  prix: number;
  t: number;
  expire: number;
}

export interface Transaction {
  t: number;
  quantite: number;
  prix: number;
}

export interface Bourse {
  ordres: Ordre[];
  prochainId: number;
  /** Prix de référence (moyenne glissante des transactions), par ressource. */
  reference: Record<IdEchangeable, number>;
  /** Dernières transactions, par ressource (les plus récentes d'abord). */
  historique: Record<IdEchangeable, Transaction[]>;
}
