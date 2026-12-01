/**
 * Réglages de l'IA des bots, au même endroit : seuils, délais, parts et limites de leurs décisions.
 * (Les styles de jeu sont dans profils.ts, les règles du jeu dans contenu.ts.) L'objet se modifie : un
 * outil d'essai peut changer un réglage avant de lancer une simulation.
 */
import { HEURE, JOUR } from '../temps.ts';
import type { Joueur, Monde } from '../types.ts';

/** Comportements que l'on peut essayer sur la moitié des bots d'un même univers (voir `actif`). */
export type Comportement = 'simulation' | 'composition' | 'reperage' | 'rancune' | 'defense' | 'objectif' | 'traits' | 'prudence' | 'magieCorrupteur' | 'portail' | 'interception' | 'capture' | 'rareBatiments' | 'fileHackers' | 'recherchesCourtes';

export const IA = {
  // ── Comportements ─────────────────────────────────────────────────────────

  /**
   * Comportements en service (tous les bots). Un essai (`config.essai`) en réserve un aux bots de
   * numéro impair, quel que soit son réglage ici : voir `actif`.
   * - simulation : avant un raid sur une cible défendue, il simule le combat (voir raids.ts) ;
   * - composition : sa flotte et ses défenses s'adaptent à ce qu'il voit et à ce qui l'attaque. Coupé : à
   *   l'essai (29/11/2026, 400 bots, 180 jours à ×8, deux graines), les bots qui l'avaient finissaient avec
   *   9 % de points en moins que leurs voisins (de −15 à −2 %), en retard dès le jour 30 ;
   * - reperage : il regarde tout un système, pas une planète tirée au hasard ;
   * - rancune : il retient qui l'a attaqué, le sonde et le pille plus volontiers ;
   * - defense : il vise Divination 3 et décide de tenir sa planète d'après une simulation. Coupé (choix du
   *   joueur, 30/11/2026) : à l'essai, −6 % de points (de −14 à +3 %), négatif à chaque relevé ;
   * - objectif : il garde en tête une cible encore trop forte et arme sa flotte pour elle. Coupé (même
   *   choix) : −3 % (de −12 à +6 %), et −27 % chez les corrupteurs ;
   * - traits : sa compétence se décline en trois traits (économie, militaire, vigilance) ;
   * - prudence : un profil paisible (agressivité sous 0,3) qui simule n'ose pas de cible sous la marge de
   *   son profil ; la simulation ne lui sert qu'à renoncer. À l'essai (30/11/2026) : corrupteurs +34 % sur
   *   leurs voisins (de +5 à +72 %), les autres profils dans le hasard ; mis en service par le joueur ;
   * - magieCorrupteur : les corrupteurs ont la défense magique des mineurs (voir profils.ts). Un interrupteur
   *   le temps de l'essai : coupé, ils gardent leur profil d'avant (`CORRUPTEUR_SANS_MAGIE`) ;
   * - portail : il construit des portails sur ses planètes développées et saute au lieu de voler entre elles
   *   (ressources regroupées ou envoyées, flotte rassemblée, renfort d'une planète attaquée : voir portails.ts).
   *   Coupé (choix du joueur, 30/11/2026) : à l'essai (30/11/2026, 400 bots, 180 jours à ×8, deux graines),
   *   aucun avantage mesurable (+0 % de points, de −8 à +10 %) ; univers entiers : points moyens −12 et −10 %.
   * - interception : il rattrape une flotte adverse qu'il voit, là où elle se pose, s'il la bat presque à coup
   *   sûr : celle qui vient de le piller, ou celle que montre un de ses réseaux d'espions (voir interceptions.ts).
   *   Coupé tant qu'il n'est pas mesuré.
   * - capture : avec une place de planète libre, il envahit une colonie développée qu'un rapport lui montre
   *   plutôt que d'en fonder une (voir occupations.ts). Coupé tant qu'il n'est pas mesuré. Libérer ses
   *   propres colonies occupées n'en dépend pas : il le fait toujours.
   * Trois corrections tirées des parties de deux ans (01/12/2026 : 400 bots, trois graines) :
   * - rareBatiments : l'uranium (ou le mana) que demande un bâtiment et que la planète ne produit pas, il le
   *   fait venir d'une autre planète ou de la bourse (voir `atteignable` dans batiments.ts). Avant, 40 à 59 %
   *   des planètes développées des profils paisibles n'avaient pas de fabrique moléculaire au bout de deux ans ;
   * - fileHackers : il ne commande pas plus de hackers que `attenteAtelierMax` de formation, comme pour les
   *   autres ateliers. Avant, 23 à 31 bots sur 400 avaient plus d'un jour de hackers en file (jusqu'à 641
   *   jours), et 15 G de crédits y dormaient ;
   * - recherchesCourtes : une recherche de plus de `rechercheLongue` passe après celles, visées elles aussi,
   *   qui durent `rechercheCourteFacteur` fois moins (voir recherches.ts). Avant, le laboratoire d'un vieux
   *   bot restait pris 14 à 70 jours (232 pour le pire) par la recherche la plus en retard sur son objectif,
   *   et celui des corrupteurs par l'Espionnage : leur Informatique restait sous 10.
   */
  comportements: { simulation: true, composition: false, reperage: true, rancune: true, defense: false, objectif: false, traits: true, prudence: true, magieCorrupteur: true, portail: false, interception: false, capture: false, rareBatiments: true, fileHackers: true, recherchesCourtes: true } as Record<
    Comportement,
    boolean
  >,

  // ── Personnalité ──────────────────────────────────────────────────────────

  /** Chaque trait s'écarte d'autant, au plus, de la compétence du bot (voir `traitsDuBot`). */
  ecartTraits: 0.3,
  /** Au-dessus de ce niveau (trait économie), un bot attend son meilleur bâtiment (et regroupe ses ressources pour lui). */
  competencePatiente: 0.35,
  /** En dessous (trait vigilance), le bot ne réagit pas aux attaques qu'il voit venir. */
  competenceVigilante: 0.35,
  /** En dessous (trait vigilance), il ne met rien à l'abri avant une longue absence. */
  competenceAbri: 0.5,
  /** Au-dessus (trait militaire), il simule ses combats avant de les engager. */
  competenceSimulation: 0.4,

  // ── Colonies ──────────────────────────────────────────────────────────────

  /** Une planète de plus quand la plus faible atteint cette part de la planète médiane, en production valorisée… */
  colonieDeveloppement: 0.6,
  /** … et que la planète suivante (ses niveaux d'Astrophysique et le colonisateur) coûte au plus ces jours de production totale. */
  colonieJoursMax: 5,
  /** Emplacements libres examinés avant de coloniser. */
  candidatsColonie: 12,

  // ── Recherches ────────────────────────────────────────────────────────────

  /** Une recherche plus longue que cela attend que soient faites celles qui durent `rechercheCourteFacteur` fois moins. */
  rechercheLongue: JOUR,
  rechercheCourteFacteur: 10,

  // ── Unités ────────────────────────────────────────────────────────────────

  /**
   * La nourriture des unités a triplé le 28/11/2026 : le plafond de garnison et les proportions des
   * compositions la comptent à son ancien prix (un tiers). Sans cela, l'infanterie, chère en
   * nourriture, tombait de 40 % : sa part en valeur restait la même pour une unité 2,2 fois plus chère.
   */
  nourritureAncienPrix: 1 / 3,
  /** Espions gardés en réserve par réseau que le bot peut encore lancer. */
  espionsParReseau: 30,
  /** Unités dont une planète fait venir le mana ou l'uranium d'un coup, pour sa garnison (pour sa flotte et ses défenses : 3). */
  lotGarnison: 10,
  /**
   * Production en attente que le bot accepte dans la file d'un atelier (temps de
   * jeu). Au-delà, il garde ses ressources, et l'atelier saturé passe en priorité
   * dans ses constructions : il n'achète pas des unités qu'il recevrait dans des mois.
   */
  attenteAtelierMax: JOUR,

  // ── Composition adaptative ────────────────────────────────────────────────

  /** Poids de chaque nouveau rapport (ou de chaque attaque subie) dans la mémoire des unités adverses : les 10 derniers comptent. */
  oubliAdverses: 0.1,
  /** Le poids d'une unité, dans sa composition, varie au plus de ce facteur (dans les deux sens) selon son avantage face aux adversaires retenus. */
  adaptationMax: 2,
  /** Une unité absente de sa composition est adoptée si son avantage vaut ce multiple de l'avantage moyen des siennes… */
  adoptionSeuil: 1.3,
  /** … avec cette part du poids moyen de ses unités de combat. */
  adoptionPoids: 0.5,

  // ── Transports entre ses planètes ─────────────────────────────────────────

  /**
   * Envoi minimal entre deux planètes du bot, en valeur (2 000 uranium, 1 500 mana, 12 000 métal) :
   * en dessous, le trajet ne vaut pas le créneau de flotte, sauf s'il apporte tout le mana ou
   * l'uranium qui manque.
   */
  envoiMinValeur: 12_000,
  /** Envois au plus par réveil : les créneaux de flotte servent d'abord aux raids. */
  envoisMax: 2,
  /** Cargaison minimale d'un transport de regroupement : en dessous, le trajet ne vaut pas le créneau de flotte. */
  envoiRegroupementMin: 20_000,

  // ── Capture ───────────────────────────────────────────────────────────────

  /** Part de la valeur des bâtiments d'une colonie qu'il compte gagner en la prenant (chaque bâtiment y perd deux niveaux). */
  captureValeurGardee: 0.4,
  /** Il part avec ce multiple des troupes qu'il faut débarquer : le combat en tue. */
  captureMargeTroupes: 1.5,

  // ── Interception ──────────────────────────────────────────────────────────

  /** Part de la valeur détruite chez qui vient de l'attaquer qu'il compte comme un gain (il sera moins pillé). */
  interceptionDestruction: 0.25,

  // ── Portail ───────────────────────────────────────────────────────────────

  /** Mine (métal ou cristal) à partir de laquelle une planète veut un portail, si une autre en a un ou en veut un aussi. */
  portailDes: 20,
  /** Niveaux de portail visés en plus par niveau de mine : son prix (×2 par niveau) suit alors celui des mines, à deux mines environ. */
  portailParMine: 0.55,
  /** Poids du portail dans le classement des bâtiments, par rapport au meilleur producteur. */
  portailPoids: 1,

  // ── Repérage ──────────────────────────────────────────────────────────────

  /** Systèmes regardés à chaque repérage, tirés au hasard dans son rayon. */
  systemesObserves: 12,
  /** Durée pendant laquelle un rapport sert à lancer un raid (ou une frappe). */
  rapportFrais: 3 * HEURE,
  /** Écart minimal entre deux arrivées qui doivent se suivre (l'impact puis les sondes, l'attaque puis les recycleurs). */
  margeArrivee: 60,
  /** Cibles retenues au plus (les plus rentables à refaire). */
  fermesMax: 10,
  /** Pas de nouvelle sonde sur une ferme moins de 2 h après le dernier raid (ou la dernière sonde). */
  fermeDelai: 2 * HEURE,
  /** Sans production connue (bâtiments hors du rapport), le butin du dernier raid est censé revenir en 12 h. */
  fermeRemplissage: 12 * HEURE,
  /** Une ferme est sondée de nouveau quand elle devrait rapporter ce multiple du seuil de raid. */
  fermeMur: 3,
  /** Sondes envoyées sans raid derrière au-delà desquelles une ferme est oubliée. */
  fermeVainesMax: 2,

  // ── Reliques ──────────────────────────────────────────────────────────────

  /** Jours de surcroît de production qu'un bot prête à une relique : il les convoite fort. */
  attraitRelique: 3,
  /** Même sans production de sa ressource, une relique vaut au moins ce multiple de son seuil de raid. */
  reliqueMin: 10,
  /** Une relique se vise à cette distance au plus de sa base des raids (en systèmes). */
  rayonRelique: 50,
  /** Pas de nouvelles sondes tant que le dernier rapport sert encore pour un raid (voir `piller`). */
  reliqueResondage: 3 * HEURE,
  /** Une relique trop défendue pour sa flotte, à la dernière vue, n'est sondée à nouveau qu'après ce délai. */
  reliqueHorsDePortee: 24 * HEURE,
  /** Sur une planète qui porte une relique, défenses et défense magique comme sous une menace triple. */
  menaceRelique: 3,
  /**
   * Il ne sonde pas une relique dont le détenteur a plus que ce multiple de ses points militaires :
   * hors de sa portée, elle ne lui coûterait que des sondes (et des alertes au détenteur).
   */
  ecartMilitaireRelique: 2,

  // ── Raids ─────────────────────────────────────────────────────────────────

  /** Gain minimal d'un raid, par niveau de sa meilleure mine de métal (+1) : en dessous, il ne vaut pas le déplacement. */
  seuilRaid: 400,
  /** Vitesse en dessous de laquelle un vaisseau reste à quai (le léviathan défend, il ne raide pas). */
  vitesseMinRaid: 1000,
  /** Puissance engagée contre une cible défendue : la marge du profil, et encore la moitié en plus contre les imprévus. */
  surplusRaid: 1.5,
  /** Part de chaque type de troupe qui peut partir en raid : le reste garde la planète. */
  partTroupesEnRaid: 0.5,
  /** Champs de débris visés au plus par réveil (en plus des recycleurs qui suivent les attaques). */
  recyclagesMax: 3,
  /** En dessous, un champ ne vaut pas le trajet. */
  champMin: 3000,
  /** En dessous de cette part de la flotte de la base (et de cette valeur), une flotte ne vaut pas le voyage. */
  rassemblementPartMin: 0.02,
  rassemblementMinValeur: 20_000,
  /** Le carburant du voyage doit valoir moins de 1/50 de la flotte rassemblée. */
  rassemblementCarburantMax: 1 / 50,

  // ── Simulation des combats ────────────────────────────────────────────────

  /** Combats simulés au plus par réveil : au-delà, il s'en tient à l'estimation rapide. */
  simulationsParReveil: 4,
  /** Tirages par simulation quand des sorts aléatoires s'en mêlent (un seul sinon : le combat est déterministe). */
  tiragesSimulation: 6,
  /** Part des tirages qu'il doit gagner pour attaquer (ou, en défense, que l'attaquant doit perdre). */
  victoireMin: 0.9,
  /**
   * Rapport de force (estimation rapide) à partir duquel il prend la peine de simuler une cible que la
   * marge de son profil lui ferait écarter : la simulation tranche, tir rapide et magie compris.
   */
  margeAvantSimulation: 1.1,
  /**
   * Marge de profil pour laquelle une perte simulée pèse sa valeur dans le gain d'un raid : un profil
   * plus prudent (marge 6) la compte d'autant plus (×3).
   */
  margeNeutre: 2,

  // ── Objectif ──────────────────────────────────────────────────────────────

  /** Une cible encore trop forte devient son objectif si elle rapporterait ce multiple de son seuil de raid… */
  objectifGain: 5,
  /** … et s'il lui manque au plus ce facteur de force. */
  objectifEcart: 3,
  /** Il y renonce au bout de ce délai. */
  objectifDuree: 3 * JOUR,
  /** Tant qu'il a un objectif, la part de son surplus qui va à la flotte est multipliée d'autant (0,8 au plus). */
  objectifEffort: 1.5,
  /** Il la sonde de nouveau quand sa flotte atteint la force voulue, et au plus tard après ce délai. */
  objectifResondage: 12 * HEURE,

  // ── Rancune ───────────────────────────────────────────────────────────────

  /** Rivaux retenus au plus : ceux qui lui ont coûté le plus. */
  rivauxMax: 5,
  /** Ce qu'un rival lui a coûté s'efface de moitié en ce temps. */
  demiVieRancune: 3 * JOUR,
  /** Un rival est oublié quand ce qu'il lui a coûté, ainsi effacé, passe sous ce multiple de son seuil de raid. */
  rancuneOubli: 1,
  /** Il ne sonde pas un rival plus souvent que cela. */
  rancuneResondage: 4 * HEURE,
  /** Il laisse tranquille un rival qui a plus que ce multiple de ses points militaires. */
  ecartMilitaireRival: 2,
  /** Il ne relit le classement militaire d'un rival qu'à cet intervalle. */
  rancuneJugement: HEURE,
  /** Un rival se sonde à cette distance au plus de sa base des raids (en systèmes). */
  rayonRancune: 30,
  /** Avec un rival à sa portée, même un profil paisible part en repérage avec cette probabilité (à chaque réveil). */
  rancuneSondage: 0.5,
  /** Le butin pris à un rival compte d'autant en plus : la revanche a son prix. */
  rancuneBonus: 0.5,

  // ── Défense ───────────────────────────────────────────────────────────────

  /** Planètes sondées au plus par réveil pour riposter. */
  ripostesMax: 2,
  /** Il faut être nettement plus fort que l'attaquant pour l'attendre de pied ferme (estimation rapide). */
  surclassement: 1.5,
  /** Mine de métal à partir de laquelle tout profil vise Divination 3 : voir la composition des flottes qui l'attaquent. */
  divinationDes: 12,
  /**
   * Durée pendant laquelle un espionnage subi fait craindre une attaque : celle
   * où le rapport de l'espion reste exploitable pour un raid (voir `piller`).
   */
  alerteEspionnage: 3 * HEURE,

  // ── Bourse ────────────────────────────────────────────────────────────────

  /** Ordres de bourse ouverts au plus par un bot, à l'achat et à la vente : peu à la fois, comme un joueur. */
  achatsMax: 4,
  ventesMax: 2,
  /** Ordres d'achat de mana ou d'uranium ouverts au plus par un bot (en plus de ceux de `acheterManques`). */
  achatsRaresMax: 4,
  /** Décote minimale (sous la valeur de base) pour acheter, et décote à laquelle le budget est plein (le plancher). */
  decoteMin: 0.1,
  decotePleine: 0.7,
  /** Part de l'excédent de crédits engagée dans une bonne affaire, au plancher. */
  partSoldes: 0.5,
};

/**
 * Ce comportement est-il en service pour ce bot ? Hors essai : le réglage `IA.comportements`. Pendant
 * un essai (`config.essai`), le comportement essayé n'est donné qu'aux bots de numéro impair : les deux
 * moitiés vivent dans le même univers, face aux mêmes voisins, et se comparent directement (voir
 * outils/essai.ts). Deux univers de graines différentes s'écartent bien plus qu'un comportement ne les
 * sépare : les A/B entre univers changeaient souvent de signe d'une graine à l'autre.
 */
export function actif(m: Monde, j: Joueur, comportement: Comportement): boolean {
  return m.config.essai === comportement ? j.id % 2 === 1 : IA.comportements[comportement];
}
