/**
 * Protocole entre le serveur et l'interface : uniquement des types, importés
 * des deux côtés. Toutes les dates sont en secondes de jeu (t), et
 * `origineMs + t × 1000` donne l'heure réelle correspondante.
 */
import type {
  ConfigMonde,
  Coord,
  Gisements,
  IdAgent,
  IdBatiment,
  IdMissile,
  Missiles,
  IdEchangeable,
  IdRecherche,
  IdRessource,
  IdUnite,
  Joueur,
  Message,
  Mission,
  Niveau,
  TypeClassement,
  Ordre,
  Planete,
  Res,
  Transaction,
  Vaisseaux,
} from '../../moteur/src/index.ts';

/** `debutant` : sous protection des débutants face au joueur (ni espionnage, ni attaque, ni frappe). */
export type StatutJoueur = 'moi' | 'actif' | 'inactif' | 'debutant';

export interface VueJoueurPublic {
  id: number;
  nom: string;
  points: number;
  rang: number;
  statut: StatutJoueur;
}

export interface VueFlotte {
  id: number;
  mission: Mission;
  origine: { planete: number; nom: string; coord: Coord };
  cible: { coord: Coord; nom: string | null; proprietaire: string | null };
  vaisseaux: Vaisseaux;
  /** Frappe : les missiles en vol. */
  missiles?: Missiles;
  cargaison: Res;
  depart: number;
  arrivee: number;
  retour: number;
  enRetour: boolean;
  /** Elle fait partie de l'assaut de cette coalition. */
  coalition?: number;
}

/** Flotte étrangère en route vers une de nos planètes. */
export interface VueMenace {
  id: number;
  mission: Mission;
  attaquant: string;
  origine: Coord;
  cible: { planete: number; nom: string; coord: Coord };
  depart: number;
  arrivee: number;
  nbVaisseaux: number;
  /** Composition de la flotte, révélée par la Divination (niveau suffisant). */
  vaisseaux?: Vaisseaux;
  /** Frappe : nombre de missiles en approche. */
  nbMissiles?: number;
  /** On peut envoyer une flotte l'intercepter (ni missiles ni sondes, ni joueur sous protection). */
  interceptable: boolean;
  /** Elle fait partie d'un assaut groupé : toutes ses flottes arrivent ensemble et livrent un seul combat. */
  coalition?: number;
}

/**
 * Flotte étrangère que le joueur voit sans qu'elle vise ses planètes : il la suit depuis qu'elle l'a
 * combattu (`suivie`), ou un de ses réseaux d'espions est installé sur la planète d'où elle part ou
 * vers laquelle elle va (`reseau`).
 */
export interface VueReperee {
  id: number;
  mission: Mission;
  proprietaire: string;
  par: 'suivie' | 'reseau';
  origine: { coord: Coord; nom: string };
  cible: Coord;
  enRetour: boolean;
  depart: number;
  /** Date à laquelle elle se pose, et où : le rendez-vous d'une interception. */
  echeance: number;
  lieu: Coord;
  nbVaisseaux: number;
  /** Composition : connue d'une flotte combattue, ou révélée par la Divination. */
  vaisseaux?: Vaisseaux;
  interceptable: boolean;
}

/** Réseau de corruption du joueur. `taux` : part de la production détournée en ce moment (0 s'il n'est pas installé). */
export interface VueReseau {
  id: number;
  origine: { planete: number; nom: string };
  cible: { planete: number; nom: string; coord: Coord; proprietaire: string };
  espions: number;
  depart: number;
  arrivee: number;
  retour: number | null;
  taux: number;
  butin: Res;
  potsDeVin: number;
  pertes: number;
}

/** Relique d'une ressource, information publique : la planète qui la porte et son détenteur (null : pas encore apparue). */
export interface VueRelique {
  ressource: IdRessource;
  planete: { id: number; nom: string; coord: Coord } | null;
  detenteur: { id: number; nom: string; statut: StatutJoueur } | null;
  /** Date à laquelle elle est arrivée sur cette planète. */
  depuis: number;
}

/**
 * Coalition contre le détenteur d'une relique : l'appel, les flottes promises et l'assaut en cours sont
 * publics ; le rapport partagé n'est montré qu'à ses membres.
 */
export interface VueCoalition {
  id: number;
  chef: { id: number; nom: string; statut: StatutJoueur };
  planete: { id: number; nom: string; coord: Coord };
  detenteur: { id: number; nom: string; statut: StatutJoueur };
  reliques: IdRessource[];
  /** Sans assaut d'ici là, l'appel se ferme. */
  expire: number;
  /** Flottes promises : leur nombre et leur valeur. */
  promesses: number;
  promis: number;
  /** La promesse du joueur : sa planète de départ et la valeur des unités promises. */
  maPromesse: { planete: number; valeur: number } | null;
  membre: boolean;
  /** Assaut en cours : date du combat, flottes en route et leur valeur. */
  rendezVous: number | null;
  enRoute: number;
  valeurEnRoute: number;
  /** Membres : date du dernier rapport partagé et valeur qu'il montre en position (unités et défenses). */
  rapport: { t: number; valeur: number } | null;
  /** Appel fermé : aucun autre sur cette planète avant cette date. */
  repos: number | null;
}

export interface VueEtat {
  version: number;
  t: number;
  /** En pause : celle qu'aurait la partie si elle reprenait maintenant. */
  origineMs: number;
  /** Jeu en pause : la date de jeu ne bouge plus. */
  pause: boolean;
  config: ConfigMonde;
  joueur: {
    id: number;
    nom: string;
    points: number;
    rang: number;
    nbJoueurs: number;
    /**
     * Trésor à la date `t` : les crédits sont communs aux planètes. Celles-ci
     * en produisent dans leur stock (vide à `t`), versé au trésor ; le client
     * l'ajoute (voir `tresorA`).
     */
    credits: number;
    recherches: Joueur['recherches'];
    recherche: Joueur['recherche'];
    fileRecherches: Joueur['fileRecherches'];
    flottesEnVol: number;
    flottesMax: number;
    planetesMax: number;
    /** Places de planète prises : ses planètes et les colonies qu'il occupe. */
    planetesPrises: number;
    messagesNonLus: number;
  };
  /** Les réseaux adverses (`infiltres`) ne sont pas transmis : seule la fuite est visible. */
  planetes: Planete[];
  flottes: VueFlotte[];
  menaces: VueMenace[];
  reperees: VueReperee[];
  /** Colonies d'autres joueurs que ses troupes occupent : à `fin`, elles lui reviennent. */
  occupations: { planete: number; nom: string; coord: Coord; proprietaire: string; fin: number; garnison: Vaisseaux }[];
  reseaux: VueReseau[];
  reliques: VueRelique[];
  coalitions: VueCoalition[];
}

/** Toute la galaxie en une fois (≈ 100 Ko pour 1000 joueurs) : pour la carte. */
export interface VueCarte {
  t: number;
  galaxies: number;
  systemes: number;
  positions: number;
  /** Indexé par id de joueur. */
  joueurs: VueJoueurPublic[];
  /** [id de planète, galaxie, système, position, id du propriétaire]. */
  planetes: [number, number, number, number, number][];
  /** Champs de débris : [galaxie, système, position, total]. */
  debris: [number, number, number, number][];
}

export interface VuePosition {
  p: number;
  /** `reliques` : celles que porte la planète. `mere` : planète mère (elle ne se capture pas). `occupant` : qui l'occupe. */
  planete: { id: number; nom: string; temperature: number; proprietaire: VueJoueurPublic; reliques?: IdRessource[]; mere?: true; occupant?: string } | null;
  debris: Res | null;
  /** Gisements rares de la position (connus même si elle est libre). */
  gisements: Gisements;
  /** Température (°C) de la planète, ou celle qu'aurait une colonie fondée ici. */
  temperature: number;
}

export interface VueBourse {
  commission: number;
  /** Prix de référence (moyenne glissante des transactions). */
  reference: Record<IdEchangeable, number>;
  carnets: Record<IdEchangeable, { ventes: Niveau[]; achats: Niveau[] }>;
  historique: Record<IdEchangeable, Transaction[]>;
  /** Ordres ouverts du joueur. */
  mesOrdres: Ordre[];
}

export interface VueSysteme {
  g: number;
  s: number;
  positions: VuePosition[];
}

export interface VueClassement {
  /** Points, points militaires ou économie (production horaire pondérée par la valeur des ressources). */
  type: TypeClassement;
  total: number;
  page: number;
  parPage: number;
  /** `coord` : la planète mère (la première du joueur). */
  lignes: (VueJoueurPublic & { planetes: number; coord: Coord })[];
}

/**
 * Records de l'univers, à l'instant présent. Valeurs : stocks et quantités ; flotte, défense, garnison,
 * butin, pertes et corruption en valeur (métal ×1, cristal ×1,5, hydrogène ×3, mana ×8, uranium ×6) ;
 * niveau pour la mine.
 */
export type IdRecord =
  | IdEchangeable
  /** Le plus gros trésor (les crédits sont au joueur, pas à une planète). */
  | 'credits'
  /** Vaisseaux de combat d'une planète, flottes parties d'elle comprises (pas les civils). */
  | 'flotte'
  | 'defense'
  /** Troupes de la caserne, en vol comprises. */
  | 'garnison'
  /** Unités de la tour des arcanes (maîtres et lanceurs de sorts), en vol comprises. */
  | 'mages'
  | 'missiles'
  | 'bouclierNucleaire'
  /** Les hackers ne quittent jamais leur planète : le piratage compare ceux des deux planètes. */
  | 'hackers'
  /** Bilans des joueurs depuis leur arrivée. */
  | 'pille'
  | 'pirate'
  | 'raids'
  | 'pertes'
  | 'corrompu'
  | 'planetes'
  /** La mine (métal, cristal, hydrogène, mana, uranium) au plus haut niveau. */
  | 'mine'
  /** Le plus gros champ de débris (métal + cristal…). */
  | 'debris';

/**
 * Qui détient un record : une planète (`planete` : son nom), un joueur (`coord` : sa planète mère,
 * sans `planete`) ou une position (champ de débris : la planète et son joueur s'il y en a une).
 */
export interface LigneRecord {
  coord: Coord;
  planete?: string;
  joueur?: { id: number; nom: string; statut: StatutJoueur };
  valeur: number;
  /** La mine la plus haute. */
  batiment?: IdBatiment;
  /** Autres détenteurs à égalité (le record va au premier trouvé). */
  exaequo?: number;
}

/** `null` : personne n'en a. */
export type VueStatistiques = Record<IdRecord, LigneRecord | null>;

export type Commande =
  | { action: 'batiment'; planete: number; id: IdBatiment }
  /** Sans `index` : la construction en cours ; avec : l'élément `index` de la file. */
  | { action: 'annulerBatiment'; planete: number; id: IdBatiment; index?: number }
  | { action: 'recherche'; planete: number; id: IdRecherche }
  /** Sans `index` : la recherche en cours, remboursée au laboratoire qui l'a payée ; avec : l'élément `index` de la file. */
  | { action: 'annulerRecherche'; id: IdRecherche; index?: number }
  | { action: 'unites'; planete: number; id: IdUnite | IdAgent | IdMissile; nb: number }
  | { action: 'abri'; planete: number; unites: Vaisseaux; versAbri: boolean }
  | { action: 'abriParDefaut'; planete: number; valeur: boolean }
  | { action: 'missiles'; planete: number; cible: Coord; missiles: Missiles }
  | { action: 'flotte'; planete: number; cible: Coord; mission: Mission; vaisseaux: Vaisseaux; cargaison: Res; vitesse: number; munitions?: boolean }
  | { action: 'rappel'; flotte: number }
  /** Saut de portail vers une autre planète du joueur : unités et ressources passent à l'instant, contre des crédits. */
  | { action: 'portail'; planete: number; destination: number; unites: Vaisseaux; ressources: Partial<Res> }
  | { action: 'interception'; planete: number; flotte: number; vaisseaux: Vaisseaux }
  /** Coalition : ouvrir un appel sur une planète à relique (`cible` : son identifiant). */
  | { action: 'appel'; cible: number }
  /** Promettre à une coalition des unités d'une de ses planètes, ou retirer sa promesse. */
  | { action: 'promesse'; coalition: number; planete: number; vaisseaux: Vaisseaux }
  | { action: 'retraitPromesse'; coalition: number }
  /** Envoyer une flotte à l'assaut : avec `delai` (secondes), le chef le lance ; sans, elle rejoint celui qui est en route. */
  | { action: 'assaut'; coalition: number; planete: number; vaisseaux: Vaisseaux; delai?: number; munitions?: boolean }
  | { action: 'sortie'; planete: number }
  | { action: 'corrompre'; planete: number; cible: Coord; nb: number }
  | { action: 'rappelReseau'; reseau: number }
  | { action: 'renommerPlanete'; planete: number; nom: string }
  /** Une colonie (pas la planète mère) disparaît avec tout ce qu'elle contient. */
  | { action: 'abandonnerPlanete'; planete: number }
  | { action: 'ordre'; planete: number; sens: Ordre['sens']; ressource: IdEchangeable; quantite: number; prix: number }
  | { action: 'annulerOrdre'; ordre: number };

export type ReponseCommande = { ok: true } | { ok: false; raison: string };

/** Signal poussé en continu (Server-Sent Events) : l'interface recharge l'état quand la version change. */
export interface Signal {
  version: number;
  t: number;
  alerte?: string;
  /** Avance rapide en cours : part du temps déjà rattrapée (0 à 1). */
  avance?: number;
}

export type { Message };
