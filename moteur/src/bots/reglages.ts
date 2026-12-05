/**
 * Réglages de l'IA des bots, au même endroit : seuils, délais, parts et limites de leurs décisions.
 * (Les styles de jeu sont dans profils.ts, les règles du jeu dans contenu.ts.) L'objet se modifie : un
 * outil d'essai peut changer un réglage avant de lancer une simulation.
 */
import { HEURE, JOUR } from '../temps.ts';
import type { Joueur, Monde } from '../types.ts';

/** Comportements que l'on peut essayer sur la moitié des bots d'un même univers (voir `actif`). */
export type Comportement = 'simulation' | 'composition' | 'reperage' | 'rancune' | 'defense' | 'objectif' | 'traits' | 'prudence' | 'magieCorrupteur' | 'portail' | 'interception' | 'capture' | 'rareBatiments' | 'fileHackers' | 'recherchesCourtes' | 'coalition' | 'reseauLaboratoires' | 'cryptographie' | 'postcombustion' | 'fortification' | 'annexesColonies' | 'siphonneurs' | 'illusionnistes' | 'cuirasseNucleaire' | 'terraformeur' | 'forage' | 'enrichissement' | 'aura' | 'reliquesPartout';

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
   * - coalition : contre le détenteur d'une relique hors de sa portée, il ouvre un appel ou promet sa flotte à
   *   celui qui en a ouvert un, s'arme, puis part à l'assaut avec les autres quand le combat commun, simulé,
   *   est gagné et que ce qu'il en attend, plus la part qu'il accepte d'y laisser, couvre ses pertes (voir
   *   coalitions.ts). Mesuré le 02/12/2026 (400 bots, un an, deux graines) : reliques volées 296 / 327 fois au lieu
   *   de 85 / 91, pillage +43 / +33 %, +10 % de points à l'essai (de −0 à +20 %). Mis en service par le joueur (02/12/2026).
   * - reseauLaboratoires, cryptographie, postcombustion, fortification (03/12/2026) : il vise la recherche du même
   *   nom (voir `recherchesVisees`). Coupé, il ne la lance jamais, et l'univers est celui d'avant ces recherches.
   *   Avec le réseau, il bâtit aussi un laboratoire sur autant de colonies qu'il a de niveaux (voir batiments.ts).
   * - annexesColonies : sur une colonie dont le laboratoire vient du réseau, il bâtit aussi ce que ce laboratoire
   *   débloque, centre d'espionnage et générateurs anti-nucléaires. Coupé, il ne les bâtit que là où il les bâtissait
   *   avant le réseau. Mesuré le 03/12/2026 (400 bots, un an, deux graines, le réseau seul en service) : ces annexes
   *   doublent les hackers (+113 / +95 % en moyenne sur l'année), font prendre 20 à 26 fois plus d'espions
   *   (corruption −75 / −76 %) et arrêtent 3,7 à 3,8 fois plus de missiles (frappes −63 / −61 %). Coupé, les quatre
   *   recherches en service : corruption −4 / −2 %, frappes −4 / +8 %, hackers +12 / +16 %, et 22 % de recherches
   *   terminées en plus au lieu de 17 et 18 %. Coupé par le joueur (03/12/2026).
   * - siphonneurs, illusionnistes (03/12/2026) : il forme l'unité du même nom, au poids que lui donne son profil
   *   (voir `siphonneurs` et `illusionnistes` dans profils.ts), et s'en sert : des siphonneurs embarquent pour le butin
   *   que ses soutes n'emportent pas, des illusionnistes accompagnent sa flotte contre une cible qui a des unités
   *   en position et restent en position chez un profil à défense magique (voir raids.ts, defense.ts). Coupé, il
   *   n'en forme pas, et l'univers est celui d'avant ces unités. Sur un an (400 bots, graines 1 / 2), en service
   *   contre coupés : pillage +26 / +9 %, somme des points −3 / −15 %, 1,0 / 0,5 % du pillage siphonné,
   *   15 M de leurres touchés ; par profil, peu de choses tiennent sur les deux graines (voir moteur/README.md).
   *   À l'essai dans un même univers (un an, deux graines), ni l'un ni l'autre ne change les points des bots qui
   *   les forment : siphonneurs +4 % au jour 180 (de −31 à +84 %), illusionnistes +1 % (de −12 à +15 %).
   * - terraformeur, forage, enrichissement (03/12/2026) : il compte le bâtiment du même nom parmi ses projets,
   *   classé comme une mine, au gain de production sur le coût (voir `amenagements` dans batiments.ts). Le forage
   *   ne vaut que là où la planète n'a pas de gisement : il se juge avec le puits ou la mine qu'il faudra
   *   construire dessus (`forageNiveauRelatif`). Coupés, il ne les bâtit jamais, et l'univers est celui
   *   d'avant ces bâtiments. L'enrichissement demande un terraformeur : `terraformeur` coupé, il n'enrichit pas.
   *   Sur un an (400 bots, graines 1 / 2), en service contre coupés, avec les coûts d'abord pour moitié en
   *   crédits : production des bâtiments +22 / +27 %, somme des points +19 / +6 % ; mais le stock de crédits
   *   des bots tombait de 138 / 106 G à 27 / 20 G, ils lançaient presque deux fois moins de flottes, et les
   *   profils paisibles perdaient l'essentiel de leur flotte et de leurs troupes. Coûts passés en métal
   *   (04/12/2026) : production des bâtiments +34 / +37 %, uranium produit ×2,8 / ×3,2, mana ×1,9, somme des
   *   points +35 / +53 % ; stock de crédits 94 / 114 G, flottes lancées −11 / −7 %, et mineurs, tortues et
   *   marchands gardent leur flotte (voir moteur/README.md).
   * - cuirasseNucleaire (04/12/2026) : les profils à flotte de ligne (fleeter, conquérant, chasseur) comptent le
   *   cuirassé nucléaire dans leur composition (`Profil.cuirassesNucleaires`). Coupé, leur flotte est celle d'avant.
   * - aura (04/12/2026) : quand son envoi emporte des lanceurs de sorts, des maîtres embarquent avec eux, un pour
   *   `MAGIE.lanceursParMaitre`, `partMaitresEnRaid` de ceux de la planète au plus (voir `embarquerMaitres`).
   *   Coupé, ses maîtres restent tous à la tour, comme avant.
   * - reliquesPartout (04/12/2026, voulu par le joueur) : tous les profils voient les reliques dans toutes les
   *   galaxies, comme le chasseur ; ils sondent, convoitent et appellent à la coalition contre la plus proche en
   *   distance de vol. Coupé, seuls les chasseurs les voient hors de leur galaxie, les autres à `rayonRelique`
   *   systèmes de leur base des raids.
   */
  comportements: { simulation: true, composition: false, reperage: true, rancune: true, defense: false, objectif: false, traits: true, prudence: true, magieCorrupteur: true, portail: false, interception: false, capture: false, rareBatiments: true, fileHackers: true, recherchesCourtes: true, coalition: true, reseauLaboratoires: true, cryptographie: true, postcombustion: true, fortification: true, annexesColonies: false, siphonneurs: true, illusionnistes: true, cuirasseNucleaire: true, terraformeur: true, forage: true, enrichissement: true, aura: true, reliquesPartout: true } as Record<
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
  /**
   * Technologies du 3 décembre 2026 : un niveau visé tous les `pas…` niveaux de sa meilleure mine de métal.
   * - Réseau de laboratoires : au plus un niveau par colonie ; une colonie du réseau monte son laboratoire à
   *   un niveau pour `pasLaboratoireColonie` de mines.
   * - Cryptographie : `pasCryptoHackers` pour les profils qui mettent au moins `partHackersCrypto` de leur
   *   trésor en hackers, `pasCrypto` pour les autres.
   * - Postcombustion : `pasPostcombustionOffensif` pour les profils offensifs, `pasPostcombustion` pour les autres.
   * - Fortification : `pasFortificationDefensif` pour les profils qui mettent au moins `partDefenseFortification`
   *   de leur surplus en défenses, `pasFortification` pour ceux qui en ont moins, rien pour ceux qui n'en ont pas.
   */
  pasReseau: 5,
  pasLaboratoireColonie: 3,
  pasCryptoHackers: 3,
  pasCrypto: 6,
  partHackersCrypto: 0.15,
  pasPostcombustionOffensif: 4,
  pasPostcombustion: 8,
  pasFortificationDefensif: 3,
  pasFortification: 6,
  partDefenseFortification: 0.1,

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
  /**
   * Hackers qu'un bot commande au plus par jour de jeu, toutes planètes confondues (comportement `fileHackers`).
   * Tant qu'une unité prenait au moins une seconde, sa file d'un jour le bornait à 86 400 par centre ; ce plancher
   * retiré (4 décembre 2026), le joueur a fixé la moitié. Le quota se reconstitue en continu, sans dépasser un jour.
   */
  hackersParJour: 43_200,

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

  // ── Forage ─────────────────────────────────────────────────────────────

  /** Niveau du puits ou de la mine avec lequel un forage se juge, en part des mines de la planète (au moins son niveau actuel). */
  forageNiveauRelatif: 0.6,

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
  /** Une relique se vise à cette distance au plus de sa base des raids (en systèmes), quand `reliquesPartout` est coupé. */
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

  // ── Coalition ─────────────────────────────────────────────────────────────

  /**
   * Il n'ouvre un appel que contre un détenteur installé : sa planète garde une relique depuis ce délai au moins,
   * divisé par le nombre de reliques qu'il détient (dix jours pour une, cinq pour deux, un jour et demi pour les
   * sept : qui les accumule est visé plus vite). Sans délai (essai du 02/12/2026, 400 bots, deux graines), les
   * reliques changeaient de mains 600 fois le premier mois au lieu de 40 à 58 : tout détenteur du moment était visé.
   * Délai divisé, choisi par le joueur (02/12/2026) contre le même délai pour tous (`coalitionRegneParRelique` à
   * faux) ; sur un an : jamais les sept chez un même joueur (1 et 5 jours avant), 351 / 554 vols au lieu de 296 / 327.
   */
  coalitionRegne: 10 * JOUR,
  coalitionRegneParRelique: true,
  /** Flotte minimale (valeur) pour ouvrir un appel ou y promettre : en dessous, il n'apporterait rien. */
  coalitionFlotteMin: 50_000,
  /** Il refait sa promesse quand sa flotte a changé de cette part, ou qu'elle date de plus que `coalitionPromesseAge`. */
  coalitionEcartPromesse: 0.1,
  coalitionPromesseAge: JOUR,
  /** Le chef sonde la planète visée au plus à cet intervalle tant qu'aucun assaut n'est lancé, et à celui-ci pendant un assaut. */
  coalitionSondage: 12 * HEURE,
  coalitionResondage: 6 * HEURE,
  /** Part de chaque flotte promise sur laquelle on compte : toutes ne seront pas au rendez-vous. */
  coalitionPresence: 0.8,
  /** Sous ce rapport entre la valeur promise (ainsi réduite) et celle que le rapport montre sur la planète, le chef ne simule même pas. */
  coalitionRapportMin: 0.7,
  /** Rendez-vous fixé par le chef : le temps que chacun passe se connecter. */
  coalitionDelai: 18 * HEURE,
  /** Dans ce délai avant le rendez-vous, seules comptent les flottes déjà en route. */
  coalitionDernierDelai: 2 * HEURE,
  /**
   * Tirages d'un assaut simulé quand des sorts au hasard s'en mêlent : deux suffisent, les mages s'y comptent par
   * milliers et leurs tirages se compensent (six, comme pour un raid, prenaient un tiers du temps de calcul).
   */
  coalitionTirages: 2,
  /** En route, il fait demi-tour si l'assaut simulé n'est plus gagné au moins cette part des tirages. */
  coalitionRenoncement: 0.5,
  /**
   * Part de ce qu'il engage qu'il accepte de perdre pour faire tomber le détenteur, en plus de ce qu'il y gagne.
   * À zéro, il ne part que si l'assaut lui rapporte plus qu'il ne lui coûte : mesuré ainsi (02/12/2026), le chef
   * partait seul et faisait demi-tour, et un détenteur s'installait dès le jour 47 à 87 pour le reste de l'année.
   */
  coalitionSacrifice: 0.3,
  /** Part des débris du combat qu'il compte ramasser, en proportion de ce qu'il engage (les autres y viennent aussi). */
  coalitionDebris: 0.5,

  // ── Raids ─────────────────────────────────────────────────────────────────

  /** Gain minimal d'un raid, par niveau de sa meilleure mine de métal (+1) : en dessous, il ne vaut pas le déplacement. */
  seuilRaid: 400,
  /** Vitesse en dessous de laquelle un vaisseau reste à quai (le léviathan défend, il ne raide pas). */
  vitesseMinRaid: 1000,
  /** Puissance engagée contre une cible défendue : la marge du profil, et encore la moitié en plus contre les imprévus. */
  surplusRaid: 1.5,
  /** Part de chaque type de troupe qui peut partir en raid : le reste garde la planète. */
  partTroupesEnRaid: 0.5,
  /** Part des maîtres magiciens d'une planète qui peuvent partir en raid pour leur aura : les autres continuent de former. */
  partMaitresEnRaid: 0.5,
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
