# Moteur

Moteur de simulation d'un jeu de stratégie spatiale solo : le joueur évolue dans un univers peuplé de bots qui jouent selon les mêmes règles que lui.

TypeScript exécuté directement par Node (≥ 23.6), sans étape de compilation et sans dépendance à l'exécution.

```sh
npm install          # TypeScript, pour la vérification des types uniquement
npm test             # tests (node:test)
npm run verifier     # vérification des types
npm run simuler -- --bots 1000 --jours 30 --graine 1 --sauver partie.json   # économie ×1 et flottes ×1 par défaut
npm run simuler -- --charger partie.json --rattraper     # rattrape le temps réel écoulé depuis
npm run simuler -- --charger partie.json --jours 10      # continue 10 jours de plus
```

Options de `simuler` :
- `--bots`, `--jours`, `--graine`, `--galaxies`, `--systemes` : réglages de l'univers simulé ;
- `--vitesse-eco`, `--vitesse-flottes` : vitesse de l'économie et vitesse des flottes, réglées à part (1 et 1 par défaut ; voir « Vitesses ») ;
- `--pas` : fréquence d'affichage, en jours ;
- `--joueur` : ajoute un joueur humain passif ;
- `--sans <comportements>` : coupe des comportements des bots (`simulation`, `composition`, `reperage`, `rancune`, `defense`, `objectif`, `traits`, `prudence`, ou `tout`), et `--avec <comportements>` en met en service, pour comparer deux univers ;
- `--essai <comportement>` : ne le donne qu'aux bots de numéro impair (voir « Jugement des bots ») ;
- `--sauver`, `--charger`, `--rattraper` : sauvegarde, rechargement et rattrapage du temps réel.

Pour chaque profil, la simulation affiche :
- les points (moyenne et médiane), le niveau de mine et la flotte ;
- les raids, le butin pillé et subi, et les pertes ;
- les crédits piratés et subis, et les hackers.

Pour tout l'univers, elle donne aussi :
- l'activité : bâtiments, recherches, flottes, espionnages, combats, colonisations ;
- pillage, piratage, recyclage et corruption ;
- les abandons et les inactifs ;
- les combats avec troupes, les troupes engagées, les unités emportées par les techno-prêtres et les colonies fondées sur un gisement ;
- les flottes des bots : rassemblements, renforts, rappels, ripostes, sondages après une frappe, recyclages derrière une attaque et chasses aux flottes ;
- les raids des bots : deuxièmes vagues, raids avec une part de la flotte, fermes sondées, raids remis faute d'hydrogène, bâtiments mis en file avant une absence (et démarrés pendant), flottes mises à l'abri après un espionnage ;
- le jugement des bots : combats simulés, raids écartés ou osés d'après la simulation, planètes tenues face à une attaque, sondes vers un rival, objectifs retenus et attaqués.

## Principes

- **Pas de tick.** Tout ce qui doit arriver est un événement daté dans une file triée ([fileEvenements.ts](src/fileEvenements.ts)). La simulation saute d'un événement au suivant ([simulation.ts](src/simulation.ts)).
- **Calcul paresseux.** Une planète garde un stock daté et un débit. Le temps écoulé n'est rattrapé qu'au moment où l'on a besoin d'elle ([economie.ts](src/economie.ts)). Le chantier fonctionne de la même manière, sans aucun événement.
- **Vitesses** (30 novembre 2026) : l'économie et les flottes ont chacune la leur (`vitesseEco`, `vitesseFlotte` de l'univers ; `--vitesse-eco`, `--vitesse-flottes` au lancement). Elles multiplient un rythme de base, `RYTHME` dans [contenu.ts](src/contenu.ts) : 8 pour l'économie, 4 pour les flottes (`rythmeEco`, `rythmeFlotte` dans [temps.ts](src/temps.ts)).
  - Économie : productions et consommations horaires, soldes, recharge du bouclier anti-nucléaire, plafond de la protection des débutants ; durées de construction, de recherche et de formation, période des rafles.
  - Flottes : durées de vol, d'infiltration des espions et de vol des missiles, recharge du portail.
  - Ni l'une ni l'autre : les délais comptés en temps de jeu (occupation de 24 h, immunité, inactivité, apparition des reliques, expiration des ordres de bourse, réveils et nuits des bots).
  - Les valeurs de `contenu.ts` sont écrites pour un rythme de 1 : une mine de base 34 donne 272 par heure à ×1.
  - Avant le 30 novembre 2026, une seule vitesse réglait les deux, comptée depuis un rythme de 1. L'ancien ×8 vaut économie ×1 et flottes ×2 ; l'ancien ×4, économie ×0,5 et flottes ×1. **Toutes les mesures de ce document notées « ×8 » sont à cette ancienne échelle** (flottes deux fois plus rapides que le ×1 d'aujourd'hui). La sauvegarde v33 convertit les vitesses d'une partie en cours, qui garde son allure ; `reglerVitesses` ([univers.ts](src/univers.ts)) les change en cours de partie : ce qui est déjà lancé garde sa date de fin.
  - Effet des flottes deux fois plus lentes (400 bots, 2 galaxies, 90 jours, graines 1 et 2 ; flottes ×2, l'ancienne allure, puis ×1) : flottes envoyées −11 / −11 %, combats −11 / −18 %, pillage −12 / −10 % (820 → 725 G, 737 → 665 G), piratage +8 / +16 %. Les défenseurs ont le temps de réagir : planètes tenues ×2,0 / ×1,6 (4 053 → 8 166, 4 132 → 6 626), ripostes +60 / +40 %. Points moyens par profil : tortues +12 / +23 %, fleeters −5 / −11 % ; les autres changent de signe d'une graine à l'autre (mineurs +9 / −1 %, raideurs −7 / +4 %, corrupteurs +7 / −13 %). Abandons 251 → 228 et 227 → 243. Deux univers par réglage : des écarts de 10 à 20 % entre univers relèvent du hasard.
- **Sauvegarde et rattrapage au chargement.** Le monde continue de vivre quand le joueur est absent. `serialiser(monde, origineMs)` produit un JSON d'environ 43 Mo pour 2 000 bots après 90 jours à ×8 (7,7 Mo compressé), et 57 Mo après un an (10 Mo compressé, écrit en 0,9 s). `reprendrePartie(texte)` le recharge, puis rattrape le temps réel écoulé par tranches en signalant sa progression ([sauvegarde.ts](src/sauvegarde.ts)). Une partie sauvegardée puis rechargée est identique au bit près à une partie jamais interrompue, et le rattrapage par tranches à une simulation continue (vérifié par des tests).
- **Une seule API pour tous.** Le joueur et les bots modifient le monde uniquement via [commandes.ts](src/commandes.ts), qui vérifie toutes les règles. Les bots ne trichent pas.
- **Déterminisme.** Tout l'aléatoire passe par un générateur à graine ([aleatoire.ts](src/aleatoire.ts)). Même graine, même univers : les parties sont rejouables et les bugs reproductibles.
- **Combat agrégé par type d'unité** ([combat.ts](src/combat.ts)). Son coût ne dépend pas du nombre de vaisseaux. Le tir rapide y est calculé en moyenne : un tireur tire 1 / Σ (p_i / r_i) fois par round, où p_i est la part des cibles de type i et r_i son tir rapide contre elles. Les boucliers n'absorbent que pour les unités réellement touchées (au plus une par tir) : une nuée de petits boucliers ne peut pas tout encaisser.

## Contenu

Le jeu reprend les fondations du genre, avec ses propres noms et chiffres ([contenu.ts](src/contenu.ts)) :
- **13 vaisseaux** organisés en rôles. Fourrage et ligne : chasseur, frégate, croiseur, cuirassé. Spécialistes : l'intercepteur contre les légers, le lancier contre les gros, le pilonneur contre les défenses. Vaisseau amiral : le léviathan. S'y ajoutent les vaisseaux civils. Le **tir rapide** organise les contres.
- **20 bâtiments**, en deux familles (l'interface les présente dans deux onglets) :
  - production : trois mines, la ferme hydroponique, le comptoir commercial, le puits de mana, la mine d'uranium, la centrale solaire, la centrale à fusion (qui brûle de l'hydrogène) et le réacteur à fission (qui brûle de l'uranium) ;
  - support : l'usine robotisée, la fabrique moléculaire (qui divise les durées), le chantier, la caserne, la tour des arcanes, le centre d'espionnage, le silo à missiles, le générateur de bouclier (anti-nucléaire), le dôme de bouclier et le laboratoire.
- **Centrale à fusion** (revue le 26 novembre 2026) : un bâtiment qui consomme une ressource doit être plus efficace que celui qui n'en consomme pas. Elle coûte 1,5 fois plus à chaque niveau, comme le solaire (1,8 avant). Un niveau produit 40 × niveau × 1,1^niveau d'énergie (+2 % par niveau d'Énergie), contre 30 pour le solaire, et brûle 4 × niveau × 1,1^niveau d'hydrogène par heure (26 et 11 avant). Avant, son énergie coûtait plus cher que celle du solaire, et chaque unité brûlait 0,4 H/h en plus. Elle devient rentable quand le solaire dépasse le niveau 15 environ. Le réacteur à fission est passé au même facteur 1,5 le 27 novembre (A/B sans effet notable sur l'économie : son intérêt ne s'érode plus aux niveaux élevés). A/B à ×8 (400 bots, deux graines) : +13 à +33 % de points au jour 180, surtout chez les mineurs, tortues et fleeters (raideurs inchangés), et la fusion des bots passe du niveau 14 au niveau 23 en médiane.
- **Ni stockage plafonné ni cases** : les ressources s'accumulent sans limite, et une planète accueille autant de niveaux de bâtiments qu'on veut.
- **File de construction** ([commandes.ts](src/commandes.ts)) : jusqu'à 10 bâtiments par planète, celui en cours compris.
  - Chaque bâtiment est payé au moment où il démarre, avec les ressources produites pendant les constructions précédentes. Les prérequis tiennent compte des niveaux déjà en file.
  - On peut mettre en file sans avoir les ressources, même quand rien n'est en construction. S'il en manque, la tête de file attend. Une nouvelle tentative est programmée quand la production devrait suffire, une heure au plus tard (événement `repriseFile`). Une livraison de flotte ou une commande du joueur relance aussi la file.
  - Annuler la construction en cours la rembourse entièrement et lance la suivante. Retirer un élément de la file ne coûte rien, puisqu'il n'a pas encore été payé. Un élément dont les prérequis ont disparu (après une annulation) est retiré à son tour.
  - Une recherche en cours s'annule aussi (`annulerRecherche`) : tout son coût revient au laboratoire qui l'a payée, et ses crédits au trésor.
- **Portail** (30 novembre 2026, `sauterPortail` dans [commandes.ts](src/commandes.ts), réglages `PORTAIL` dans [contenu.ts](src/contenu.ts)) : un bâtiment (Chantier spatial 6, Propulsion 7, Énergie 6 ; 60 000 métal, 90 000 cristal, 30 000 hydrogène et 40 000 crédits, ×2 par niveau) qui fait passer à l'instant des vaisseaux, des troupes, des mages et des ressources vers une autre planète du joueur qui en a un. Ni soute, ni carburant, ni créneau de flotte.
  - Capacité d'un saut, en valeur (coût des unités et ressources, pondérés par `VALEUR`) : 1 M au niveau 1, ×2 par niveau, celle du plus petit des deux portails.
  - Coût : 1,5 % de la valeur déplacée, en crédits. Le trésor est commun, donc une planète sans gisement saute comme les autres (un coût en mana l'en aurait privée).
  - Après un saut, chacun des deux portails se recharge : 1 h au niveau 1, 2 min 30 de moins par niveau, 30 min au moins, à la vitesse des flottes ×1 (`PORTAIL` les écrit pour un rythme de 1 : 4 h, 10 min, 2 h). Pendant ce temps, il ne sert ni au départ ni à l'arrivée : on n'enchaîne pas les sauts de planète en planète.
  - Aucun départ d'une planète qu'une attaque adverse vise (`attaqueEnApproche` : les sondes et les missiles ne comptent pas), pour que ses ressources n'échappent pas au pillage. Les arrivées restent permises : c'est un renfort instantané. Un adversaire peut donc verrouiller un portail avec une attaque symbolique.
  - Les unités partent de l'abri en priorité et arrivent selon le réglage de la destination. Le léviathan passe (il vaut environ 13 M : niveau 5).
  - Les bots savent en construire et s'en servir, derrière l'interrupteur `portail`, coupé (voir « Jugement des bots ») : coupé, un univers de 400 bots donne au bit près le même monde qu'avant (30 jours, graine 1). La sauvegarde v30 ajoute le bâtiment au niveau 0, la date de recharge et deux compteurs (`sautsPortail`, `valeurPortail`).
- **Interception** (30 novembre 2026, `intercepter` dans [commandes.ts](src/commandes.ts), règles dans [interception.ts](src/interception.ts)) : une flotte en rejoint une autre, adverse, que le joueur voit. Le modèle n'a pas de position en vol : le rendez-vous est le point où la flotte visée se pose (sa cible à l'aller, sa planète de départ au retour), une seconde avant (`INTERCEPTION.avance`).
  - Il faut pouvoir y être à temps à pleine vitesse, sinon l'ordre est refusé ; la flotte règle son allure sur le rendez-vous et paie le carburant de cette allure. Un créneau de flotte, pas de cargaison. Protection des débutants comme pour une attaque. Ni missiles ni sondes.
  - Combat de flotte à flotte : ni défenses, ni dôme, ni unités de la planète. Vainqueur, l'intercepteur prend la cargaison que ses soutes emportent (le reste est perdu avec la flotte) ; une proie qui survit garde ce que ses soutes restantes contiennent et poursuit sa route. Débris sur place. Pas de piratage.
  - Une proie rappelée n'est plus au rendez-vous : l'intercepteur rentre (« Interception manquée »). Au retour, pas de parade : il faut des vaisseaux plus rapides qu'elle, ou partir de plus près.
  - Ce qu'un joueur voit (`voitFlotte`, `flottesReperees`) : les flottes qui vont vers ses planètes ; celles qui l'ont combattu, jusqu'à ce qu'elles se posent (`Flotte.repereePar`) ; celles qui partent d'une planète où il a un réseau d'espions installé, ou qui s'y rendent. D'une flotte combattue, il connaît la composition ; d'une flotte vue par un réseau, seulement avec Divination 3.
  - Les bots savent intercepter, derrière l'interrupteur `interception`, coupé (voir « Jugement des bots »). La sauvegarde v31 ajoute quatre compteurs.
- **Capture d'une colonie** (30 novembre 2026, règles dans [occupation.ts](src/occupation.ts), réglages `CAPTURE`) : la mission « invasion » est une attaque avec des troupes au sol. Si elle gagne et que les troupes qui restent valent au moins 2 % de la valeur des bâtiments, elles débarquent ; les vaisseaux rentrent avec le butin.
  - Jamais la planète mère (la première du joueur) ni sa dernière planète. Il faut une place de planète libre (Astrophysique), réservée pendant l'occupation (`placesPrises`). Un joueur qui vient de perdre une colonie est immunisé 7 jours.
  - L'occupation dure 24 h réelles, non divisées par la vitesse. Le propriétaire n'y donne plus d'ordres (construire, former, rechercher, envoyer, portail, bourse) ; ses files déjà lancées continuent. Ses défenses et ses unités sur place ne se battent plus : seule la garnison de l'occupant tient la planète.
  - Quiconque bat la garnison brise l'occupation : une attaque (celle du propriétaire aussi, sans pillage), ou une « sortie » des unités du propriétaire restées sur place (`sortir`). L'occupant renforce sa garnison par un stationnement. L'invasion d'un tiers qui bat la garnison occupe à son tour.
  - Au terme, la colonie change de propriétaire : chaque bâtiment perd 2 niveaux, le stock et les défenses restent, la garnison s'installe. Le vaincu garde ses unités et ses agents (ils rentrent sur sa planète mère), ses flottes et réseaux partis de là y reviendront ; sa recherche dans ce laboratoire est remboursée, ses files et ses missiles sont perdus.
  - Les bots libèrent toujours leurs colonies occupées s'ils le peuvent (sortie, sinon attaque de la flotte de leur base) ; envahir est derrière l'interrupteur `capture`, coupé. La sauvegarde v32 ajoute l'occupation, la garnison, les colonies occupées, l'immunité et quatre compteurs.
- **File de recherche** (29 novembre 2026, `mettreRechercheEnFile` dans [commandes.ts](src/commandes.ts)) : comme les bâtiments, jusqu'à 10 recherches, celle en cours comprise, chacune payée au démarrage par le laboratoire de la planète d'où elle a été mise en file. On peut mettre en file sans les ressources ; la tête attend et réessaie quand la production devrait suffire (au plus tard dans l'heure), ou à l'arrivée d'une livraison. Les niveaux et les prérequis comptent ce qui est en file, recherches et bâtiments de la planète. Un élément de la file se retire sans frais ; annuler la recherche en cours lance la suivante. Une recherche dont le laboratoire a disparu ou dont les prérequis manquent quitte la file. Les bots n'en ont pas : `lancerRecherche` démarre tout de suite ou refuse. La sauvegarde v28 ajoute la file, vide.
  - Les bots ne s'en servent que pour regrouper leurs ressources (voir plus bas).
- **7 ressources** :
  - métal, cristal et hydrogène ;
  - nourriture, pour les troupes et la magie ;
  - crédits, la monnaie de la bourse : ils financent aussi les recherches (environ un quart de leur coût), les vaisseaux (à la place d'une partie du cristal), les troupes et les hackers. Ils forment un **trésor** commun à toutes les planètes du joueur (depuis le 27 novembre 2026, sauvegarde v24) ;
  - mana et uranium, qu'on ne trouve que sur les planètes à **gisement**. L'uranium est surtout près de l'étoile, le mana aux confins, et les planètes mères n'en ont pas.
- **Trésor** (`tresor` dans [economie.ts](src/economie.ts)) : chaque planète produit ses crédits dans son stock, comme le reste, mais ce n'est qu'un en-cours. Il est versé au trésor du joueur (`Joueur.credits`) à chaque lecture, après mise à jour de ses planètes. Toute dépense passe par `disponible` et `payer` : les crédits sur le trésor, le reste sur la planète. Les crédits ne se transportent plus, et la file d'une planète attend le trésor, que toutes les planètes alimentent (`debitTresor`). Les achats en bourse, les pots-de-vin et les soldes se paient aussi sur le trésor, et les ventes y sont versées. La migration v24 y a versé les crédits des planètes et des cargaisons en vol. Les règles n'ont pas changé : le piratage prend toujours 75 %, mais du trésor.
- **Rendement d'un emplacement** (`facteurEmplacement` dans [economie.ts](src/economie.ts)) : la température joue sur l'hydrogène (×0,5 près de l'étoile à ×1,9 aux confins) et sur la nourriture (meilleure vers 20 °C), les gisements sur le mana et l'uranium. Métal, cristal et crédits rendent partout autant. La température d'une position est fixée par la graine de l'univers, comme ses gisements (`temperatureEn`) : la galaxie montre le rendement d'une position libre avant qu'on la colonise, et l'aperçu celui de chaque planète.
- **Troupes au sol** (caserne) : infanterie, spécialiste, ingénieur de siège, char et char nucléaire. Elles défendent leur planète. Pour attaquer, elles embarquent dans les soutes, où elles prennent la place du butin. Leurs coûts sont calibrés par des combats à valeur égale contre les vaisseaux : elles sont à peu près aussi rentables que les défenses. Le croiseur et l'intercepteur ont un tir rapide contre l'infanterie.
- **Nourriture ×3** (28 novembre 2026) : la nourriture des troupes, des unités magiques, des espions et des contre-espions a triplé, sans rien baisser d'autre (infanterie 1 080 au lieu de 360). Elle s'accumulait : 93 à 107 jours de production en stock chez les bots actifs au jour 180 à ×8. Ces unités valent donc plus, en points comme au combat à valeur égale, où le calibrage les comptait à l'ancien prix. Le plafond de garnison des bots et les proportions de leurs compositions comptent la nourriture à l'ancien prix (`IA.nourritureAncienPrix` dans [reglages.ts](src/bots/reglages.ts)) : avec le plafond seul, l'infanterie tombait de 40 %, sa part en valeur restant la même pour une unité 2,2 fois plus chère. Le plafond lui-même a doublé (2 000 × (1 + mine)² × (1 + 10 × part de garnison) au lieu de 1 000 ×) : au jour 180 à ×8, 53 à 73 % des planètes avec caserne l'atteignaient, avec 4 à 8 M de nourriture en stock.
- **Fermes −40 %** (28 novembre 2026, production de base 40 → 24) : le triplement seul ne baissait le stock de nourriture que de 7 à 9 %, car les unités n'en consomment que quelques pour cent. Les bots montaient en plus leurs fermes au niveau 20 en médiane : l'utilité de la nourriture ne descendait pas sous 5 %, et la ferme, bon marché, restait rentable face aux mines chères ; en remplissant leur file, ils prenaient tout ce qui était payable. Désormais, comme pour l'hydrogène, la nourriture ne leur sert plus au-delà de deux jours de production en stock (au moins 12 000 × (1 + mine), `utilite` dans [marche.ts](src/bots/marche.ts)), sans plancher, et un producteur sans utilité n'entre plus dans leur classement. La sauvegarde v27 recalcule la production des planètes.
- **Maître magicien** (tour des arcanes) : forte attaque (320), gros bouclier pour une unité au sol (200), coque fragile (250). Il coûte cher en mana (1 500). Il combat comme une troupe et forme les lanceurs de sorts. La tour demande une caserne de niveau 2 et Énergie 3, sans laboratoire sur place : une colonie à mana peut former ses propres mages.
- **Mages en raid** (`embarquerMages` dans [raids.ts](src/bots/raids.ts)) : contre une cible défendue, les bots emmènent leurs mages dans les soutes :
  - d'abord des exorcistes, si la cible a des envoûteurs ou des kamikazes : juste assez pour tous les bloquer, Maîtrise des arcanes comprise (chacun en bloque 1 + 0,1 × niveau). Ils passent avant le butin, car sans eux les envoûteurs adverses volent la flotte : des transporteurs de plus les emportent si la planète en a, sinon ils prennent la place du butin (27 novembre 2026 ; avant, ils passaient après les kamikazes, dans la place que le butin laissait, et ne partaient presque jamais) ;
  - puis, dans la place que le butin laisse : des kamikazes, au plus un par unité adverse ; des envoûteurs, s'il y a des vaisseaux à voler ; des techno-prêtres, au plus un par cible que les kamikazes laissent ; des mages défensifs (voir « Sorts de combat »).

  Les mages offensifs et les invocateurs partent avec les troupes. Les maîtres restent à la maison. Les raideurs ont des mages dans leur garnison, exorcistes compris depuis le 27 novembre 2026 (contre la défense magique des mineurs et des tortues ; avant, ils n'en avaient que par le tirage de leur composition, environ 85 par bot au jour 180).
- **Troupes en raid** (`embarquerTroupes` dans [raids.ts](src/bots/raids.ts)) : contre une cible défendue, les bots emmènent aussi des troupes, qui comptent dans la force de l'assaut.
  - Au plus la moitié de chaque type part ; le reste garde la planète. Les maîtres magiciens ne partent jamais.
  - Les plus utiles contre la cible embarquent d'abord : dégâts par round, tir rapide compris, rapportés à la place en soute. Contre des tourelles, ce sont les ingénieurs de siège.
  - Si la flotte suffit seule, les troupes ne partent que contre des défenses ou des troupes, et seulement dans la soute que le butin laisse libre.
  - Sinon, elles partent pour atteindre la marge exigée, quitte à prendre la place du butin. Des cargos supplémentaires les emportent si la planète en a.
- **Lanceurs de sorts**, actifs avant le premier round ([combat.ts](src/combat.ts)) :
  - les exorcistes bloquent d'abord les mages kamikazes adverses (qui ne se sacrifient pas), puis les envoûteurs ;
  - les envoûteurs volent pour de bon des unités mobiles adverses ;
  - les mages kamikazes détruisent des unités au hasard, en proportion des effectifs. Ils se sacrifient par vagues, juste assez pour qu'il ne reste plus de cible (Maîtrise des arcanes comptée en moyenne) : ceux qui restent sans cible survivent (27 novembre 2026 ; avant, tous se sacrifiaient).

  Les unités magiques (maîtres compris) et le léviathan ne sont jamais visés.
- **Techno-prêtre** (tour des arcanes, niveau 2 ; formé par les maîtres comme les lanceurs de sorts) : le corps d'un fantassin (attaque 12, bouclier 2, coque 60, place en soute 5), et les mêmes contres (tout tir rapide contre l'infanterie vaut aussi contre lui). Il coûte 1 080 nourriture, 240 crédits et 200 mana.
  - **Martyre** : à la fin de chaque round, chaque techno-prêtre tué emporte une unité adverse tirée au hasard, défenses comprises. Les unités magiques et le léviathan n'en sont jamais victimes. La Maîtrise des arcanes joue comme pour les autres sorts.
  - Calibrage : face aux vaisseaux, à valeur égale, il vaut à peu près l'infanterie (mieux contre croiseurs et cuirassés). Contre des défenses, il faut engager ×1,19 (tourelles) à ×1,92 (plasma) leur valeur.
  - Les tortues et les mineurs en ont dans leur défense magique (voir « Défense magique » plus bas), les raideurs un peu dans leur garnison.
- **Sorts de combat** (27 novembre 2026 ; [combat.ts](src/combat.ts)) : trois unités magiques de la tour des arcanes, formées par les maîtres comme les lanceurs de sorts, agissent à chaque round. Les exorcistes ne les arrêtent pas, et aucun tirage n'intervient : un combat qui n'a que ces sorts reste déterministe, et le simulateur n'en fait qu'une simulation.
  - **Mage offensif** (tour 3, Maîtrise des arcanes 3 ; 1 200 nourriture, 800 crédits, 800 mana) : chaque round, une déflagration de 150 dégâts, répartie comme des tirs sur toutes les unités adverses, léviathan, maîtres et mages compris. Elle ignore les boucliers des unités, et ni le tir rapide ni le ricochet n'y jouent. Seuls les dômes du défenseur et l'égide adverse l'arrêtent. Elle ronge les grosses coques (28 novembre 2026) : contre un vaisseau de plus de 1 500 de coque, × √(coque / 1 500), au plus × 2 (`coqueReference`, `rongeMax`) ; pas contre les défenses, que percer doit toujours coûter plus que leur valeur. La Maîtrise des arcanes y tient le rôle de l'Armement (+10 % par niveau), avec l'Entraînement mystique ; les munitions n'y font rien. Bouclier 30, coque 300.
    - Avant, il valait à peu près son prix contre les petits vaisseaux, mais pas contre les gros (cuirassés 0,76, léviathans 0,89 en rapport de force à valeur égale), et ne pesait presque rien en jeu : 1,2 à 1,5 G de dégâts sur 180 jours à ×8 (400 bots), quand les pertes atteignaient 800 G. Désormais : croiseurs 1,14, cuirassés 1,07, lanciers 1,58, léviathans 1,34 ; chasseurs et frégates inchangés (0,9 à 1,0), défenses inchangées (×1,15 à ×2,16). Sans plafond, une référence de 1 500 le rendait 4,5 fois plus rentable que les léviathans.
  - **Mage défensif** (tour 2, Maîtrise des arcanes 2 ; 900 nourriture, 500 crédits, 500 mana) : son égide est un dôme mobile (depuis le 28 novembre 2026). À chaque round, chaque mage vivant absorbe 350 dégâts parmi les tirs et les déflagrations qui visent son camp, avant les unités et après les dômes de la planète, au prorata des dégâts que chaque cible devait subir (`absorber`, comme les dômes). La taille des tirs ne compte pas, ni le nombre d'unités du camp. +10 % par niveau de Maîtrise des arcanes. Bouclier 40, coque 300.
    - Avant, son égide ajoutait 250 de bouclier partagés entre les unités du camp (au plus 250 par unité) : énorme contre les petits tirs, rien contre les gros. À valeur égale (`node outils/mages.ts`), 10 à 30 % de la valeur d'une flotte en mages rapportaient 0 à 9 % avec des vaisseaux, et coûtaient jusqu'à 12 % aux cuirassés.
    - Dôme de 350 par round : 5 à 18 % avec des vaisseaux (chasseurs 1,11 à 1,18, croiseurs 1,08 à 1,14), cuirassés neutres (1,01), infanterie 1,35 à 1,59, et le gain ne retombe plus au-delà de 30 %. À 150 (les dégâts d'un mage offensif), il ne rapportait rien ; à 450 et plus, les défenses devenaient trop faciles à percer avec beaucoup de mages.
  - **Invocateur** (tour 4, Maîtrise des arcanes 4 ; 450 nourriture, 250 crédits, 150 mana) : attaque 10, multipliée par 1 + log₁₀(invocateurs vivants du camp) à chaque round : ×2 à 10, ×3 à 100, ×4 à 1 000, ×6 à 100 000. Ce bonus grandit de 10 % par niveau de Maîtrise des arcanes (au niveau 10 : ×3 à 10, ×7 à 1 000). Le corps d'un fantassin (bouclier 4, coque 85), avec les mêmes contres : tout tir rapide contre l'infanterie vaut aussi contre lui. Son attaque de base suit l'Armement et l'Entraînement mystique comme celle de l'infanterie. Aucun contre magique : les exorcistes n'y font rien.
  - Calibrage (`node outils/mages.ts`, combats à valeur égale sans recherche). Le seuil, multiple de sa valeur qu'un camp doit engager pour tout détruire en 6 rounds, dépasse 1 même à forces égales. D'où le rapport de force r = √(seuil adverse / seuil propre), qui vaut 1 à rentabilité égale :
    - mage offensif : r = 1,0 à 1,13 contre chasseurs, frégates, croiseurs et flottes de raideur ou de fleeter ; 1,24 contre les lanciers, 1,46 contre les maîtres magiciens, 1,06 contre les léviathans ; 0,83 contre les cuirassés et 0,73 contre l'infanterie. Contre les défenses, il faut ×1,04 (plasma) à ×1,95 (lasers) leur valeur. À 110 de dégâts et 150 de coque, il fondait (r = 0,5 à 0,9) : le combat agrégé ne perd aucun dégât en surplus, et un tir de léviathan en abattait mille ;
    - mage défensif : 10 à 30 % de la valeur d'une flotte en mages la rendent 3 à 18 % plus forte (r = 1,03 à 1,18), surtout les essaims (chasseurs, infanterie). L'avantage retombe au-delà, et les flottes de cuirassés n'y gagnent rien (r = 0,73 à 1,02). Contre les mages offensifs, 30 % de mages défensifs dans une flotte de croiseurs donnent r = 1,09. Contre les défenses, il ne fait pas mieux que du fourrage ordinaire mêlé à la flotte. Ce fourrage enfreint d'ailleurs déjà la règle des défenses : avec 5 % de leur valeur en chasseurs ou en infanterie, des pilonneurs percent les tourelles à ×0,74 à ×0,84 ;
    - invocateur, contre une flotte de raideur : r = 0,8 à 100 invocateurs, 1,0 à 1 000, 1,1 à 10 000, 1,2 à 100 000 (chasseurs : 1,0 → 1,45 ; croiseurs, qui ont un tir rapide contre lui : 0,6 → 0,95). Contre les défenses, il faut toujours plus que leur valeur : ×1,14 (plasma) à ×1,48 (lasers) à 100 000.
  - Les bots les achètent pour leur garnison : défensifs chez les mineurs (0,5), les tortues (1) et les fleeters (0,5) ; offensifs chez les raideurs et les fleeters (0,5) ; invocateurs chez les raideurs (0,5) et les tortues (1). Les autres profils peuvent en adopter, comme toute unité de la même famille. Les mages offensifs et les invocateurs embarquent en raid comme des troupes, et comptent dans la force de l'assaut. Les mages défensifs partent avec les autres mages, sans prendre la place du butin : la moitié de ceux de la planète au plus, jusqu'à un quart de la valeur de l'envoi.
  - A/B sur 180 jours à ×8 avec 400 bots (graines 1 et 2), contre le même moteur sans ces mages dans les compositions des bots. Au jour 180 :
    - effectifs : 27 000 à 38 000 mages offensifs, 78 000 à 82 000 mages défensifs et 154 000 à 183 000 invocateurs ;
    - activité : les combats avec magie augmentent de 39 à 57 %. Les mages offensifs infligent 0,76 à 1,37 G de dégâts, et l'égide en arrête 0,47 à 0,56 G, pour 3,2 à 3,8 T de pillage ;
    - points : la moyenne de tous les profils bouge de −2 et +1 %. Les écarts par profil changent de sens d'une graine à l'autre (raideurs +4 et +24 %, tortues −14 et +5 %, mineurs −5 et +6 %, corrupteurs +12 et −14 %). Seuls les fleeters baissent sur les deux graines (−8 et −14 %), mais un premier essai sans la Maîtrise des arcanes sur l'invocation leur donnait +15 et −15 % ;
    - le pillage varie de −16 et +32 %, et le calcul prend 6 à 12 % de temps en moins.
- **Formation par les maîtres** ([economie.ts](src/economie.ts), `formerJusqua`) : les unités à sort (lanceurs de sorts et mages de combat) et, depuis le 28 novembre 2026, les maîtres eux-mêmes ont leur propre file, la file des arcanes. Le niveau de la tour n'y joue pas, seule la fabrique moléculaire divise les durées. Elle avance au rythme des maîtres magiciens **en position** sur la planète (pas à l'abri, pas en vol) :
  - un maître seul forme au rythme d'un atelier de niveau 0 ; N maîtres vont N fois plus vite (`MAGIE.formationParMaitre`) ;
  - sans maître, la tour forme seule, 4 fois moins vite qu'avec un maître (`MAGIE.formationSansMaitre` = 0,25). Un maître mis à l'abri ralentit la file sans rien faire perdre ;
  - un maître qui sort de la tour se met au travail à sa sortie exacte, même si personne ne regarde la planète : une commande de maîtres accélère à chaque sortie (avec un maître au départ, le deuxième sort en d, le troisième d/2 plus tard, le quatrième d/3, d valant 12 min 45 s à ×8). Le mana (1 500 par maître) limite cette croissance. Avant, les maîtres se formaient dans la file de la caserne, à la vitesse de la tour (6 min 22 s au niveau 1, 2 min 08 s au niveau 5) : ceux déjà commandés y finissent.

  Le calcul reste paresseux : le nombre de maîtres ne change qu'à des moments où la planète est mise à jour (combat, départ ou retour de flotte, abri), sauf à la sortie d'un nouveau maître, que `mettreAJour` traite étape par étape.
- **Recherches mystiques**, payées surtout en mana ([contenu.ts](src/contenu.ts), `MAGIE`) :
  - Maîtrise des arcanes : +10 % d'effets par niveau pour chaque sort ;
  - Divination : +1 de détail par niveau dans les rapports d'espionnage, et la composition des flottes hostiles en approche à partir du niveau 3 ;
  - Entraînement mystique : +10 % d'attaque et de coque par niveau pour les unités au sol.

  Les **Sceaux de protection** (5 % par niveau des sorts adverses repoussés, au plus 50 %) ont été retirés le 27 novembre 2026 (sauvegarde v25, qui rembourse les niveaux acquis et la recherche en cours). Ils annulaient la Maîtrise des arcanes (niveau 10 contre niveau 10 : ×2 × 0,5 = ×1), plafonnaient au niveau 10, ne se voyaient pas, et ne touchaient pas les sorts de combat. Contre la magie, il reste les exorcistes : les profils défensifs des bots ont désormais une défense magique.
- **Uranium** ([contenu.ts](src/contenu.ts), `URANIUM`) :
  - réacteur à fission (Fission contrôlée 5) : beaucoup d'énergie contre de l'uranium brûlé en continu ; quand le stock est vide, il ne tourne plus qu'au rythme de l'uranium extrait sur place, et la planète bascule à cet instant précis sur un second débit ([economie.ts](src/economie.ts), `stockApres`) ;
  - munitions à l'uranium, dès Armement 6 : +20 % d'attaque pour un combat, contre 1 uranium par tranche de 100 points d'attaque. L'attaquant les charge au départ (option), et elles lui sont rendues s'il ne combat pas. Le défenseur puise automatiquement dans son stock, avec un bonus réduit s'il n'en a pas assez ;
  - Fission contrôlée : +3 % de production par niveau ;
  - de l'uranium dans le coût du canon lourd, de la batterie à plasma, de la fabrique moléculaire, et des recherches Armement, Boucliers et Blindage à partir du niveau 6.
- **Abri (hangar, bunker)** : sur chaque planète, vaisseaux et troupes sont soit en position, soit à l'abri ([commandes.ts](src/commandes.ts), `abriter`).
  - En position, ils défendent, et peuvent être détruits, envoûtés ou frappés.
  - À l'abri, ils sont intouchables mais ne défendent pas, et les ressources restent pillables.
  - Les flottes partent indifféremment des deux.
  - Un réglage par planète envoie à l'abri les unités qui arrivent.
  - La capacité n'est pas limitée pour l'instant. Les bots mettent leurs vaisseaux et leur garnison à l'abri avant de dormir : c'est ce qui remplace le fleetsave.
- **Missiles** (recherche Ogives nucléaires, silo à missiles) : trois types (léger, moyen, lourd), avec chacun des dégâts et une pénétration.
  - Une frappe ne déclenche pas de combat. Le bouclier anti-nucléaire de la cible arrête les missiles un par un, des plus légers aux plus lourds, chacun lui coûtant sa pénétration.
  - Les missiles qui passent frappent en une salve les défenses et les unités en position. Rien ne riposte, et rien n'est remis en état.
  - Le bouclier vaut 100 × √(générateurs). Il se recharge de 80 % par heure à la vitesse de l'économie ×1 (10 % × rythme), et chaque générateur consomme de l'énergie en continu.
  - Le missile de contre-batterie ne frappe ni défenses ni unités. Chaque missile qui passe le bouclier détruit 3 emplacements de missiles dans le silo visé, les plus lourds d'abord.
  - Les missiles se fabriquent dans une file propre au silo, 10 fois plus lentement qu'une unité de même coût. La portée est de 40 systèmes par niveau d'Ogives nucléaires.
  - Les rapports d'espionnage (détail 3 ou plus) montrent les missiles en stock et le bouclier anti-nucléaire.
  - Un bot qui frappe envoie aussitôt des sondes, réglées pour arriver juste après l'impact, et pille si la voie est ouverte (voir « Ses flottes », dans les bots).
- **Crédits et hackers** : les crédits ne se pillent pas, ils se piratent ([flottes.ts](src/flottes.ts)).
  - Les hackers sont formés au centre d'espionnage. Ils ne quittent jamais leur planète et ne combattent pas, mais travaillent en réseau : ceux de toutes les planètes d'un joueur comptent ensemble (`hackersDe`).
  - À chaque attaque, même perdue, on compare tous les hackers de l'attaquant à tous ceux du défenseur. S'ils sont plus nombreux, 75 % du trésor du défenseur sont virés sur celui de l'attaquant. Sinon, rien : c'est tout ou rien.
  - Les rapports d'espionnage (détail ≥ 3) et de combat montrent tous les hackers du défenseur, et le trésor à la place des crédits de la planète.
- **Espions et contre-espions** ([espions.ts](src/espions.ts), `ESPIONS`) : deux agents distincts du centre d'espionnage. Ils ne combattent pas.
  - Le **contre-espion** (1 500 crédits et 900 nourriture ; centre niveau 1, Espionnage 2) ne quitte jamais sa planète. Toutes les 45 min à la vitesse de l'économie ×1 (6 h ÷ rythme), une rafle prend à chaque réseau infiltré la part 50 % × C / (C + S) de ses espions. C compte les contre-espions, S les espions infiltrés, chacun pondéré par +10 % par niveau d'Espionnage. La victime apprend qui les a envoyés.
  - L'**espion** (5 000 crédits et 1 500 nourriture ; centre niveau 2, Espionnage 3) voyage seul, sans créneau de flotte. Envoyé en **réseau** sur une planète adverse, chacun détourne 0,1 % de sa production (+10 % par niveau d'Espionnage), crédits exceptés. Le plafond est de 10 % par planète, tous réseaux confondus. Le butin remonte à chaque rafle sur la planète d'où le réseau est parti, contre des **pots-de-vin** : 50 % de sa valeur, payés par le trésor. Faute de crédits, il ne remonte qu'en proportion. Chez lui, il ne protège pas.
  - Les deux prix sont séparés pour que la défense coûte moins que l'attaque qu'elle arrête. Un espion à 1 000 crédits s'amortissait en 5 à 13 h de jeu, contre 130 à 540 h pour une mine. Mais avec une unité unique, renchérir l'attaque renchérissait aussi la défense : les victimes gardaient 25 % de contre-espions en moins.
  - **Solde** : 40 crédits/h à la vitesse de l'économie ×1 (5 × rythme) par espion ou contre-espion, chez lui comme en mission. Elle est payée par le trésor ; s'il n'y suffit pas, la même part impayée de chaque planète et de ses réseaux déserte.
  - Le nombre de réseaux n'est pas limité (jusqu'au 25 novembre 2026 : le niveau d'Espionnage), mais il n'y en a qu'un par planète visée, et la protection des débutants s'applique. Il peut rappeler un réseau, qui fait demi-tour s'il est encore en route.
  - La victime voit la fuite (−X % de production), mais pas qui en est l'auteur.
  - Le calcul reste paresseux : le détournement est compté à chaque changement (arrivée, départ, capture, désertion) et à chaque rafle, au débit de production du moment.
  - Sur 90 jours à ×8 avec 400 bots : 7,8 G détournés, contre 338 G pillés. Les pots-de-vin (3,9 G) et les soldes (2,1 G) retirent 6 G de crédits. Les réseaux visent surtout les inactifs (336 des 608 planètes qui fuient).
- **Dômes de bouclier** (`DOME`) : chaque niveau est un dôme de plus, au même prix. À chaque round de combat, les dômes arrêtent les tirs ennemis avant les unités et les défenses.
  - Capacité par round : 2 500 × √(dômes), +10 % par niveau de Boucliers, réduite si l'énergie manque.
  - Ils sont indestructibles, et chaque dôme consomme 80 d'énergie.
  - La racine en fait une protection contre les petits raids, pas contre une grosse flotte. Les rapports d'espionnage (détail 3 ou plus) et les rapports de combat les montrent.
- **Ingénierie des soutes** : +10 % de capacité de soute par niveau, pour le pillage, les transports, le recyclage et les troupes embarquées.
- **Champs de débris** (`REGLES.tauxDebris`, `ajouterDebrisDe` dans [economie.ts](src/economie.ts)) : 30 % du coût des unités mobiles détruites (vaisseaux, troupes, unités magiques), dans toutes les ressources sauf les crédits ; métal et cristal seulement jusqu'au 28 novembre 2026. Ni les défenses ni les unités envoûtées n'en laissent. Les recycleurs ramassent chaque ressource du champ dans la même proportion, autant que leur soute en prend. Les bots comptent ces débris à leur valeur dans le gain d'un raid (chasse aux flottes).
- **Durées** : les bâtiments se construisent 3 fois plus vite qu'à l'origine (`REGLES.diviseurBatiment` = 9 000).
- **Colonies** : une colonie est fondée avec 5 000 métal et 5 000 cristal (`REGLES.stockColonie`), en plus de la cargaison du convoi.
- **Protection des débutants** ([classement.ts](src/classement.ts), `protegeDe`) : on ne peut ni espionner, ni attaquer, ni frapper un joueur qui a moins de 20 % de nos points, tant qu'il a moins de 4 000 points à la vitesse de l'économie ×1 (500 × rythme). Les inactifs signalés ne sont pas protégés, ni ceux qui détiennent une relique. L'interface marque ces joueurs « Débutant ».
- **Reliques** (28 novembre 2026, [reliques.ts](src/reliques.ts), `RELIQUES`) : une par ressource, sept en tout, uniques dans l'univers.
  - Chacune donne +25 % de production de sa ressource à toutes les planètes de son détenteur ; les sept ensemble, +50 % sur chacune. Le bonus porte sur la production brute, avant ce que brûlent les centrales (`productionHoraire`).
  - Elles apparaissent au jour 3 sur la planète principale de bots actifs tirés au hasard, un par relique. Une partie d'avant les reliques (sauvegarde v25) les reçoit à son chargement.
  - Gagner un combat sur la planète qui en porte (le défenseur n'a plus rien en position) les fait passer aussitôt à l'attaquant, sur la planète d'où partait l'attaque : une planète vide la perd au premier vaisseau. Le rapport de combat les nomme.
  - Leur détenteur perd la protection des débutants. Celles d'un joueur retiré de l'univers réapparaissent chez d'autres bots ; un bot n'en reçoit qu'une à la fois.
  - Leur position est publique : l'onglet « Reliques » du classement, et la planète dans la galaxie.
- **Simulateur de combat** ([simulateur.ts](src/simulateur.ts), `simulerCombat`) : rejoue une attaque sans toucher au monde, avec les mêmes règles que `attaquer` : technologies, munitions (celles du défenseur selon son uranium), dômes, magie, débris, butin limité par la soute des survivants, piratage. Sans unité magique, le combat est déterministe et une simulation suffit ; avec, il fait la moyenne de plusieurs tirages. Les défenses sont données à la fin du combat, sans leur remise en état (70 % des détruites), qui faisait croire à un combat perdu ; les vrais rapports de combat font de même, avec en dessous une ligne « Défense réparée » (`reparees`). Le simulateur garde aussi le déroulé des 50 premières simulations : `combattre` reçoit alors un tableau `deroule` qu'il remplit des effectifs après chaque étape (flotte initiale, envoûtements, kamikazes, chaque round, techno-prêtres tombés, flotte finale). Un test vérifie qu'il retrouve exactement une vraie attaque (survivants, débris, butin).
- **Classements** ([classement.ts](src/classement.ts)) : trois classements, flottes en vol comprises.
  - Points : 1 point pour 1 000 ressources investies en bâtiments, recherches et unités.
  - Militaire : la même mesure, réduite aux vaisseaux de combat, troupes, unités magiques, défenses et missiles. Les sondes, navettes, cargos, recycleurs et colonisateurs ne comptent pas, ni les agents.
  - Économie : production horaire de toutes les planètes, chaque ressource pondérée par sa valeur (`VALEUR` : cristal ×1,5, hydrogène ×3, mana ×8, uranium ×6).
  - La protection des débutants et le rang affiché en haut de l'interface suivent les points.
  - Chaque ligne montre les coordonnées de la planète mère du joueur (sa première planète, qui ne change jamais) ; un clic ouvre son système.
- **Défenses rentables** : à valeur égale, toute flotte doit engager plus que la valeur des défenses pour les percer, troupes comprises. Il faut entre ×1,06 (pilonneurs, le meilleur briseur de défenses) et ×2,8 (essaims légers contre lasers). Les tirs rapides du pilonneur et du croiseur contre les défenses ont été réglés pour respecter cette règle (`node outils/rentabilite.ts`).
  - Troupes : l'ingénieur de siège, l'équivalent au sol du pilonneur, demande ×1,10 à ×1,21 ; il coûte 15 % de plus, et son tir rapide contre les tourelles est passé de 6 à 5. Avant, il rasait les tourelles à ×0,87.
  - La batterie à plasma a un tir rapide contre l'infanterie (×3) et les spécialistes (×2). Avant, ils la perçaient à ×0,76 et ×0,98. Le plus juste est désormais le char nucléaire, à ×1,02.
- **Bourse galactique** ([bourse.ts](src/bourse.ts)) : un carnet d'ordres par ressource, en crédits. Les crédits d'un achat sont réservés sur le trésor, ceux d'une vente y sont versés ; la marchandise part de la planète qui passe l'ordre (il lui faut un comptoir) ou y arrive.
  - Les ordres sont mis sous séquestre et appariés au meilleur prix.
  - Le vendeur paie une commission de 5 %, et les ordres expirent au bout de 48 h.
  - Le prix de référence suit les transactions.
  - Les bots y vendent leurs surplus, et d'autant plus que le prix monte. À chaque passage, ils vendent le surplus qui vaut le plus cher. Pour le mana et l'uranium, ils gardent de quoi couvrir leurs besoins. Ils y achètent le mana et l'uranium qui manquent à une planète, sur cette planète (voir `approvisionner` plus bas), ce qui manque au bâtiment qu'ils visent (souvent du cristal), et convertissent leurs crédits en trop.
  - Un bot a au plus 4 achats de mana et d'uranium ouverts. Il ne place ses autres achats que s'il en a moins de 4 en tout. Il a au plus 2 ventes ouvertes : des achats en attente ne l'empêchent pas de vendre. Avant cette séparation, les bots ne vendaient jamais de mana. Les raideurs en accumulaient 27 M chacun par le pillage, et le prix restait bloqué au plafond de 40. Il évolue maintenant entre 2 et 9 sur 90 jours à ×8.
  - Un bot ne met en vente que ce qui trouve preneur : un ordre d'achat ouvert, ou un échange dans les deux derniers jours. Sinon, des ventes de nourriture que personne n'achetait occupaient ses places de vente, et le cristal, très demandé, ne trouvait plus de vendeurs.
  - Ses ventes restent au carnet à un prix centré sur la référence. Vendre directement au prix du meilleur acheteur ferait passer chaque échange au-dessus de la référence, et tous les prix monteraient jusqu'aux plafonds : c'est ce qu'a montré un essai.
  - Leurs prix sont tirés autour de la référence, dans une fourchette symétrique (sinon chaque échange la ferait monter).
  - Leurs achats n'ont pas de prix maximal. Avec un plafond (2 fois la valeur de base, 5 fois pour le mana et l'uranium), le carnet de la ressource la plus demandée se figeait : ses ventes restaient juste au-dessus du plafond, par exemple 47 G de métal à 2,01 face à des achats à 2,00 après un an à ×8. Les crédits des mineurs ne servaient plus à rien. Sans plafond, sur 240 jours à ×8 avec 400 bots, aucun prix ne dépasse 2,1 fois sa valeur de base. Les échanges sont 2,7 fois plus nombreux, les crédits stockés diminuent de moitié, et les mineurs gagnent environ 30 % de points à âge égal.
  - **Retour vers la valeur de base** (24 et 25 novembre 2026). Les bots fixent leurs prix autour de la référence, jamais autour de la valeur de base. Avant, le moindre surplus durable faisait glisser le prix jusqu'au plancher (0,3 × la valeur de base), la moindre pénurie le faisait flamber (jusqu'à 4,3 × pour le cristal, 8,6 × pour le mana), et rien ne le ramenait. Trois freins :
    - **les acheteurs profitent des soldes** (`acheterSoldes`) : sous 0,9 × sa valeur de base, un bot qui a des crédits en trop achète la ressource la plus bradée. Il y met une part de son excédent qui croît avec la décote, jusqu'à la moitié au plancher. Seulement ce qui lui sert : le métal et le cristal sans limite, l'hydrogène, le mana et l'uranium jusqu'à un stock confortable ;
    - **les vendeurs ne bradent plus** : sous la valeur de base, la réserve qu'un bot garde avant de vendre grossit, 2 fois à 0,7 ×, 11 fois au plancher. Au-dessus, elle fondait déjà ;
    - **les acheteurs patientent quand c'est cher** (`retenue`) : au-dessus de sa valeur de base, un bot n'achète qu'une part de ce qui lui manque, (valeur de base / prix)² : la moitié à 1,4 ×, un quart à 2 ×, un neuvième à 3 ×. Il attend sa propre production pour le reste. Cela vaut pour ce qui manque au bâtiment visé, pour la conversion des crédits en trop, et pour le mana et l'uranium qui manquent à une planète.

    Sur 240 jours à ×8 avec 400 bots (graines 1 et 2, un relevé tous les 30 jours : 16 relevés par ressource) :

    | Écart moyen à la valeur de base (facteur) | Avant | Soldes et vendeurs | Avec la retenue |
    |---|---|---|---|
    | Métal | 1,75 | 1,54 | 1,55 |
    | Cristal | 2,56 | 1,84 | 1,45 |
    | Hydrogène | 2,41 | 1,86 | 1,57 |
    | Mana | 3,53 | 1,62 | 1,34 |
    | Uranium | 1,82 | 1,27 | 1,21 |
    | Relevés sous 0,5 ×, sur 80 | 40 | 8 | 5 |
    | Relevés au-dessus de 2 ×, sur 80 | 8 | 11 | 8 |

    - Le mana ne flambe plus en début de partie : 2,4 à 3,3 × au jour 30, contre 4,9 à 8,6 × avant. Au jour 240, il ne reste plus de mana en vente au plancher (1,7 jour de production avant), et il s'en échange 3 fois plus. Le cristal ne dépasse plus 2,7 × (4,3 avant).
    - Le métal reste souvent au-dessus de sa valeur de base, autour de 1,5 à 2 × et jusqu'à 2,7 × : il manque vraiment, même quand les bots en achètent moins. Sa valeur de base le sous-estime peut-être.
    - Les bots actifs gardent moins de crédits : 5 à 6 jours de production au jour 240, contre 7 à 10. Les échanges augmentent de 45 à 66 %.
    - Au jour 240, par rapport à avant les trois freins : médiane des mineurs +23 et +57 %, des tortues +9 et +29 %, des fleeters +56 et +46 %. Les raideurs restent stables en moyenne (médiane +6 et −17 %). Le pillage varie de −5 et +1 %.

## Les bots

- [profils.ts](src/bots/profils.ts) définit dix styles de jeu paramétrés : mineur (26,5 %), raideur (16,6 %), tortue (13,3 %), fleeter (9,9 %), corrupteur (11,7 %), arcaniste offensif (5 %), arcaniste défensif (5 %), marchand (5 %), conquérant (4 %) et chasseur de reliques (3 %). Ajouter un style revient à ajouter une entrée.
- Chaque bot a sa propre **composition** (flotte, défenses, garnison, défense magique), tirée de celle de son profil (`compositionDuBot`, réglages `VARIETE`) :
  - chaque poids varie entre la moitié et le double ;
  - chaque unité du profil est délaissée dans 15 % des cas, sauf la navette et le cargo, dont dépendent les raids et le regroupement ;
  - chaque unité de la même famille absente du profil est adoptée dans 20 % des cas, avec un petit poids.

  Le tirage dépend seulement de la graine de l'univers et du numéro du joueur. Il n'est pas sauvegardé, et un changement de réglage s'applique aussitôt à tous les bots. La garnison et la défense magique décident aussi de ses bâtiments et de ses recherches : sans mage, pas de tour des arcanes. `node outils/compositions.ts` montre la diversité obtenue.
- **Arcanistes** (30 novembre 2026, `arcanes` dans [profils.ts](src/bots/profils.ts)) : deux profils qui vivent du mana, un bot sur dix à eux deux. Les cinq autres profils gardent leurs proportions (×0,9) ; à part nulle, l'univers est celui d'avant au bit près.
  - Tous deux : la tour des arcanes dès la mine 6, au niveau 4 (il ouvre toutes les unités ; la formation dépend des maîtres, pas de la tour), et la caserne qu'elle demande ; Maîtrise des arcanes à un niveau pour deux niveaux de mine, Entraînement mystique et Divination ensuite ; les gisements de mana comptent triple dans le choix d'une colonie, et ils en cherchent 24 de plus aux confins, à ± 30 systèmes : s'ils en trouvent un, ils n'iront pas ailleurs ; le puits de mana compte triple et leur réserve de mana aussi, le surplus se vend en bourse (ils y passent à 30 % de leurs réveils). Ils ne délaissent jamais maîtres, mages offensifs, mages défensifs ni invocateurs dans leur composition. Leur armée échappe à l'épargne des bâtiments comme la flotte d'un raideur (`partArmee`).
  - **Offensif** : pas de vaisseaux de guerre. Sa garnison (40 % du surplus) est faite de mages offensifs, d'invocateurs, de mages défensifs et de lanceurs de sorts ; elle part en raid dans des transporteurs, quatre mages de combat sur cinq à chaque fois (`partEnRaid`). 20 % du surplus va à sa flotte, des transporteurs surtout : c'est la soute de son butin. Ses mages comptent pour le choix de sa base des raids et pour la force qu'il se connaît, et il les rassemble sur sa base avec les transporteurs de ses colonies. Sans transporteur, pas de raid. Agressivité 0,35, portée 15 systèmes, marge 2,5.
  - **Défensif** : ni flotte ni raids recherchés. Mages défensifs, invocateurs et mages offensifs en garnison (30 %), défense magique de lanceurs de sorts (20 %) à la place des tourelles.
  - Mesure (400 bots, 2 galaxies, 90 jours, graines 1 et 2, contre les mêmes univers sans arcanistes ; médianes au jour 90, 21 à 32 bots par variante). Offensif : 2,4 / 2,6 M de points, contre 2,1 / 2,4 M pour les raideurs, 2,3 / 2,1 M pour les fleeters et 1,9 / 2,2 M pour les mineurs ; 18 000 / 41 000 mages de combat, 390 / 760 transporteurs, 9 / 14 raids par jour (raideurs 9 / 11), 490 / 709 M pillés (raideurs 365 / 604 M, fleeters 2,1 / 2,0 G) ; il subit 5,5 / 6,2 raids par jour et y perd 0,7 / 1,3 G, comme un raideur ; 7,5 / 10,5 M de mana en stock. Défensif : 2,3 / 2,0 M de points, 1,7 à 2,2 raids subis par jour, 6 / 10 M perdus au pillage. Univers entier : dégâts magiques ×31 / ×24 (21,7 et 13,0 G contre 0,7 et 0,5 G), combats −11 / −12 %, pillage +7 / −5 %, abandons 234 contre 228 et 225 contre 243, prix du mana 8,1 / 7,7 (valeur de base 8). Fleeters : points moyens −15 / +1 %, sans tendance. Bilan par profil : `node outils/profils.ts <sauvegarde>`.
  - Premier réglage : avec 12 % du surplus en flotte au lieu de 20 %, l'offensif n'avait que 200 à 280 transporteurs, menait 6 raids par jour et ne pillait que 95 / 124 M, pour 2,0 / 1,9 M de points. Le défensif, inchangé entre les deux mesures, y faisait 1,4 / 3,2 M : d'un univers à l'autre, sa médiane varie de cet ordre.
- **Conquérant, marchand, chasseur de reliques** (1er décembre 2026, `conquete`, `negoce` et `reliques` dans [profils.ts](src/bots/profils.ts)) : trois profils de plus, 12 % des bots à eux trois. Les cinq premiers profils gardent leurs proportions ; les arcanistes restent à 5 % chacun. À part nulle, l'univers est celui d'avant au bit près.
  - **Conquérant** (4 %) : flotte de ligne et troupes au sol (15 % du surplus). Il fonde ses deux premières colonies, puis garde sa place de planète libre pour une colonie développée qu'il envahit (`envahir` dans [occupations.ts](src/bots/occupations.ts), en service pour lui sans l'interrupteur `capture`). Faute de cible, il fonde quand même une colonie, avec une probabilité de 0,4 % par réveil. Il garde 30 sondes et en envoie 4 de plus par cible, pour voir les bâtiments. Entre deux conquêtes, il pille comme un raideur.
  - **Marchand** (5 %) : économie de mineur, comptoir compté 1,6 fois, défenses (15 %), défense magique (10 %) et hackers (20 %). À 60 % de ses réveils, sur sa planète au plus grand comptoir, il tient une offre d'achat et une offre de vente par ressource (métal, cristal, hydrogène, mana, uranium), à 6 % du prix de référence de part et d'autre (`negocier` dans [marche.ts](src/bots/marche.ts)). Achats : la moitié de son trésor libre, répartie entre les ressources ; rien au-dessus de 1,5 fois la valeur de base, ni d'une ressource dont il a déjà pour plus que son trésor. Ventes : la moitié de ce que la planète a en plus de ce que garde son bâtiment ; rien sous 0,7 fois la valeur de base ; une ressource chère (au-dessus de 1,5 fois sa valeur de base) part au prix de référence, sans marge : il freine la hausse au lieu de la suivre. Une offre de plus de 6 h que le prix a laissée à plus de 12 % est retirée. Ces offres remplacent pour lui les achats et les ventes des autres profils ; ses autres planètes sont servies par le regroupement.
  - **Chasseur de reliques** (3 %) : flotte de fleeter. Il vise les reliques dans toutes les galaxies (les autres : la leur, à 50 systèmes), leur prête cinq fois leur valeur, sonde un détenteur qui a jusqu'à 5 fois ses points militaires (2 pour les autres), et garde pour objectif, 15 jours au plus, une relique qu'il ne peut pas encore prendre s'il lui manque au plus un facteur 10 de force : il arme alors sa flotte plus vite (l'objectif est toujours en service pour lui). Il défend ses reliques : 35 % du surplus de la planète qui les porte va à ses défenses (batterie à plasma comprise), servies avant la flotte, et la moitié de sa flotte de combat reste sur sa base quand elle en porte une.
  - Mesure (400 bots, 2 galaxies, 90 jours, graines 1 et 2, contre les mêmes univers à sept profils ; médianes au jour 90). Conquérant (22 / 19 bots) : 2,1 / 1,9 M de points (raideurs 2,0 / 2,0 M, mineurs 2,1 / 2,0 M), 8,8 / 7,8 raids par jour ; dans l'univers, 78 / 73 invasions, 52 / 47 colonies prises, 18 / 22 occupations brisées, contre 3 329 / 3 361 colonisations. Marchand (25 / 15 bots) : 2,5 / 2,4 M de points, le meilleur profil en médiane avec les fleeters (2,5 / 2,2 M), 3,4 / 7,5 M de trésor ; cristal à 4,48 / 5,58 (4,58 / 4,68 sans marchands, valeur de base 1,5) et 856 / 1 147 ordres ouverts (1 031 / 1 088) : il ne tire plus nettement le prix vers le haut, mais ne le ramène pas non plus. Chasseur (6 / 8 bots) : 2,1 / 2,3 M de points ; des chasseurs détiennent les sept reliques du jour 30 (graine 1) ou 40 (graine 2) au jour 90 — un seul dans la graine 1 (7e au classement, 10,3 M de points), trois dans la graine 2 (dont le premier du classement, 16,2 M, avec trois reliques). Les reliques ne changent plus de mains que 33 / 29 fois (30 / 64 à sept profils). Univers entier : abandons 226 contre 234 et 238 contre 225, pillage +2 / −5 %, combats −1 / +5 %.
  - Première mesure, avant ces deux réglages (le marchand achetait jusqu’à 3 fois la valeur de base et vendait toujours avec sa marge ; le chasseur ne défendait pas ses reliques) (400 bots, 2 galaxies, 90 jours, graines 1 et 2, contre les mêmes univers à sept profils ; médianes au jour 90). Conquérant (22 / 11 bots) : 1,8 / 1,6 M de points (raideurs 1,6 / 2,2 M, mineurs 2,3 / 2,4 M), 6 / 7 planètes, 12,8 / 12,0 raids par jour, 1,1 G / 637 M pillés, 1,3 / 1,9 G perdus au pillage ; dans l'univers, 91 / 51 invasions, 87 / 50 occupations, 28 / 18 brisées, 58 / 30 colonies prises, contre 3 238 / 3 332 colonisations. Marchand (17 / 26 bots) : 2,3 / 2,2 M de points, au niveau des mineurs, 11,3 / 11,0 M de trésor (mineurs 3,4 / 3,0 M), 5 / 6 offres ouvertes ; le marché n'en est pas plus fourni (1 006 / 1 089 ordres ouverts contre 1 031 / 1 088, transactions −3 %) et le cristal monte encore (5,56 / 5,46 contre 4,58 / 4,68, pour une valeur de base de 1,5). Chasseur (8 / 7 bots) : 1,7 / 2,3 M de points ; des chasseurs détiennent les sept reliques au jour 20 dans la graine 1 et aux jours 10 et 20 dans la graine 2, puis les perdent : au jour 90, un arcaniste en a six (graine 1), un raideur les sept (graine 2). Les reliques changent de mains 61 / 255 fois, contre 30 / 64. Le chasseur est le profil le plus pillé (14,3 / 13,1 raids subis par jour, 2,2 / 5,0 G perdus). Univers entier : abandons 203 contre 234 et 215 contre 225, pillage +3 / +17 %, combats +7 / +2 %.
- **Défense magique** (27 novembre 2026, `magie` et `partMagie` dans [profils.ts](src/bots/profils.ts)) : les mineurs et les tortues achètent des lanceurs de sorts comme des défenses, avec 7 % (mineurs) et 15 % (tortues) de leur surplus, davantage après des attaques (comme les défenses, au plus 30 %). Kamikazes 2, envoûteurs 1, techno-prêtres 1 (1,5 chez les tortues), exorcistes 1. Ces lanceurs ne comptent pas dans le plafond de la garnison, qui ne garde que les troupes, les maîtres et les mages de combat. Depuis le 30 novembre 2026, les corrupteurs ont la défense magique des mineurs (voir « Jugement des bots »).
  - Ils agissent avant le premier round (le techno-prêtre, en tombant) : quand le reste de la garnison se met à l'abri (avant une absence, face à une attaque, après un espionnage), ils **restent en position** (`aAbriter` dans [defense.ts](src/bots/defense.ts)). Même face à une attaque écrasante, chacun emporte une unité adverse ou plus. Ceux qui sortent de la tour pendant l'absence vont à l'abri jusqu'au réveil, comme tout ce qui arrive.
  - Ces profils montent leur tour des arcanes plus haut (jusqu'au niveau 10, un niveau toutes les 3 mines au-delà de 12, contre 5 et un toutes les 5 sinon) : elle forme d'autant plus vite. Ils visent la Maîtrise des arcanes comme les profils qui ont des mages.
  - Le mana suit la demande : la garnison, plafonnée, se sert d'abord, puis la défense magique prend tout le mana qui reste. Le laboratoire garde celui de la recherche qu'il attend (`manaPourRecherche`) : sans cette réserve, la Maîtrise des arcanes des mineurs tombait de 7 à 4, et les maîtres de 99 à 26 par bot. Un stock qui baisse rend le puits de mana plus rentable à leurs yeux.
  - A/B sur 180 jours à ×8 avec 400 bots (graines 1 et 2), contre le moteur d'avant (Sceaux compris), avec les exorcistes des raideurs (voir « Mages en raid ») :
    - pillage subi : mineurs −27 et −24 %, tortues −38 et −21 % ; pillage total −25 % ;
    - mana : production +53 à +55 %, prix 1,3 à 1,4 × (0,47 × avant), stock 24 à 25 jours de production (54 à 72) ; tour médiane 8, puits 17 à 18 ;
    - garnison magique des mineurs : 0,6 G → 17 à 18 G ; envoûtements ×1,7 et ×3,9, techno-prêtres ×7 ;
    - points moyens : mineurs +16 et +23 %, tortues +60 et +61 %, raideurs −13 et +1 %, fleeters −10 et −5 %. Les médianes varient trop d'une graine à l'autre pour conclure ;
    - effet inattendu : les envoûteurs des mineurs volent les vaisseaux des attaquants, et les mineurs se mettent à piller (flotte de 5 à 6 G → 35 à 39 G, raids ×20 à ×38) ;
    - retirer les Sceaux seuls ne changeait rien de net, bien qu'ils repoussaient 6 à 7 M sorts, plus que les exorcistes.
- **Reliques** (28 novembre 2026, `viserReliques` et `valeurReliques` dans [reperage.ts](src/bots/reperage.ts)) : tous les bots les convoitent, quel que soit leur profil.
  - À chaque réveil, il sonde la plus proche des planètes à relique à 50 systèmes au plus de sa base des raids (leur position est publique) : pas tant que son dernier rapport sert encore pour un raid (3 h), ni, s'il la montrait hors de portée de sa flotte, avant 24 h. Il ne reste pas connecté pour lire le rapport (il enchaînait sinon les sondes d'une relique à l'autre : 45 000 sondes par jour pour 400 bots). Il laisse celles dont le détenteur a plus du double de ses points militaires (hors flottes en vol, des deux côtés) : sans ce filtre, 2 000 à 2 600 sondes par jour partaient vers des reliques hors de portée. Il garde des sondes pour cela, même pacifique.
  - Dans le choix des raids, une relique vaut le surcroît de production qu'elle lui donnerait pendant 3 jours (`IA.attraitRelique`, bonus complet compris), et au moins 10 fois son gain minimal de raid. Contre une planète vide, un seul vaisseau part.
  - Celui qui en porte une ne met pas la flotte de cette planète à l'abri avant une absence ni après un espionnage : à l'abri, rien ne la défendrait. Face à une attaque qu'il voit venir, il s'abrite comme ailleurs, sauf s'il peut la repousser. Il y achète défenses et défense magique comme sous une menace triple.
- [emploiDuTemps.ts](src/bots/emploiDuTemps.ts) fait jouer chaque bot par sessions de quelques minutes, plusieurs fois par jour, avec un fuseau horaire et des nuits de sommeil.
  - La nuit est celle de l'heure réelle : l'univers retient l'heure locale de sa création (`heureDepart`). Avant le 25 novembre 2026, la création comptait pour minuit : dans un univers lancé à 17 h 23, 87 % des bots dormaient à 19 h et 21 h, puis jouaient la nuit. Les simulations, sans heure de départ, commencent toujours à minuit.
  - Pendant les 6 premières heures d'un univers (`EVEIL_DEPART`), aucun bot ne dort.
- [creation.ts](src/bots/creation.ts) fixe le profil, la compétence et l'arrivée de chaque bot. Un univers commence par défaut avec 2 000 bots, tous présents dès le départ, sur 8 galaxies.
- [cycle.ts](src/bots/cycle.ts) gère la vie et le départ des bots. Personne n'est condamné d'avance :
  - à chaque réveil, un bot se demande s'il continue. Sans déboires, il joue en moyenne 60 jours, plus 300 jours × sa compétence ;
  - le découragement accélère son départ, jusqu'à 2 fois. Il mesure les pertes nettes récentes, effacées de moitié en 3 jours, au regard de deux jours de production. Les pertes comptent le pillage, les unités détruites et la corruption subie ; les gains (butin, piratage, corruption) s'en déduisent. Un raideur qui perd des vaisseaux mais rapporte gros n'est donc pas découragé ;
  - sur 90 jours à ×8 avec 400 bots : environ 260 abandons, et 19 % des joueurs présents sont inactifs. Avec des durées deux fois plus courtes (30 jours + 150 jours × compétence), il y avait environ 465 abandons et 30 % d'inactifs. Les médianes de points étaient de 30 à 100 % plus basses, et chaque mineur subissait un tiers de pillage en moins, absorbé par les inactifs. Sans aucun abandon (essai), le pillage subi par les mineurs triplait. Avec un découragement plus fort (jusqu'à ×4, mesuré sur un jour de production), il y avait 735 abandons et 40 % d'inactifs : les remplaçants, repartis de zéro, faisaient baisser toutes les médianes ;
  - un bot qui abandonne est aussitôt remplacé par un nouveau venu, qui arrive dans les 12 heures, protégé comme débutant : le nombre de bots en jeu reste constant ;
  - l'abandonné reste dans l'univers, figé : c'est une cible. Il est signalé inactif au bout de 7 jours, puis retiré au bout de 30 ([suppression.ts](src/suppression.ts)). Ses planètes disparaissent et leurs positions redeviennent colonisables. Les réseaux adverses qui y étaient installés rentrent, les rapports d'espionnage sur elles sont oubliés. Les numéros de planètes libérés sont réutilisés : la sauvegarde ne grossit pas indéfiniment.
- L'IA est découpée par domaine (29 novembre 2026 ; avant, un seul fichier de 2 800 lignes) :
  - [ia.ts](src/bots/ia.ts) déroule une réflexion (`penser`), et [contexte.ts](src/bots/contexte.ts) rassemble ce que le bot sait à son réveil ;
  - [batiments.ts](src/bots/batiments.ts), [recherches.ts](src/bots/recherches.ts), [unites.ts](src/bots/unites.ts), [corruption.ts](src/bots/corruption.ts), [colonies.ts](src/bots/colonies.ts), [logistique.ts](src/bots/logistique.ts) (transports entre ses planètes) et [marche.ts](src/bots/marche.ts) (bourse) pour l'économie ;
  - [reperage.ts](src/bots/reperage.ts) (sondes, fermes, reliques, rivaux), [raids.ts](src/bots/raids.ts) et [defense.ts](src/bots/defense.ts) pour le militaire ;
  - [memoire.ts](src/bots/memoire.ts) pour ce qu'il retient d'un réveil à l'autre, et [adaptation.ts](src/bots/adaptation.ts) pour sa composition adaptée ;
  - [reglages.ts](src/bots/reglages.ts) réunit tous ses seuils, délais et parts dans un seul objet, `IA`, qu'un outil peut modifier avant une simulation.
- Elle attribue un score d'utilité à chaque action possible :
  - bâtiments selon leur rentabilité. L'énergie passe en priorité quand le bilan ne couvre plus le prochain bâtiment, dômes et générateurs compris (qui ne se construisent que si l'énergie suit). En déficit, le bot construit tout de suite la centrale la plus efficace qu'il peut payer, au lieu d'attendre la meilleure. Avant cette règle, il attendait souvent une centrale solaire faute de cristal : 28 % des planètes étaient en déficit, avec des mines à 71 % en médiane. Après : 17 %, à 88 % ;
  - **l'énergie d'abord** : un bâtiment qui consomme de l'énergie (producteur, dôme, générateur) n'est retenu que si le surplus le couvre déjà. Sinon la centrale passe avant, même chez un bot peu compétent qui prend ce qu'il peut payer. Au jour 90 à ×8 (deux graines), plus aucune planète ne tourne sous 90 % de son énergie. Avant cette règle, c'était le cas de 55 à 98 % des planètes des bots peu compétents (compétence ≤ 0,35), et de 11 à 18 % de celles des mineurs et tortues compétents, que le regroupement privait de leur centrale. Les bots peu compétents produisent 7 à 15 % de plus ;
  - recherches selon les objectifs du profil. Si la meilleure manque de ressources ordinaires (souvent d'hydrogène), le bot en garde le coût de côté, fait venir ce qui manque de ses autres planètes, et lance en attendant une autre recherche payable avec le reste, à condition qu'elle soit finie avant (26 novembre 2026 ; avant, il attendait sans rien lancer). Dans une partie réelle, à 12 h de jeu, les meilleurs bots produisaient autant que le joueur, mais avaient 0 à 4 niveaux de recherche contre 7. Sur 400 bots à ×8, la médiane des niveaux de recherche passe de 4 à 7 au jour 1, de 17 à 24 au jour 3, et de 32 à 37 au jour 7, sans perte de points jusqu'au jour 120 (2 à 9 % de moins au jour 180, selon la graine). Un bonus à l'extracteur d'hydrogène quand une recherche ou un bâtiment en manque a aussi été essayé, puis retiré : presque aucun gain au début (5 recherches au jour 1), et 4 à 11 % de points en moins au jour 180 ;
  - **prérequis et file de recherche** (29 novembre 2026) : une recherche visée mais pas encore possible transmet sa priorité, et au besoin son niveau, à ses prérequis de recherche manquants, de proche en proche (`recherchesVisees`). Après la recherche lancée, il met en file celles qu'il peut déjà payer, jusqu'à 1 + 4 × sa compétence (`remplirRecherches`) ; au réveil, une file dont la tête attend ses ressources est vidée et il choisit à nouveau. Dans la partie du joueur, au jour 4,8 à ×8, la moitié des bots n'avaient qu'une planète : l'Astrophysique demande Espionnage 4, que leur classement des recherches ne visait jamais assez, et seuls 4 % des bots avaient une recherche en cours, une recherche ne durant que quelques minutes ;
  - **colonisateur prioritaire** (29 novembre 2026, `preparerColonisateur`) : avec une place de planète libre (ni colonisateur prêt ou en construction, ni colonisation en vol), il le construit dès son réveil, avant ses bâtiments, sur la planète qui le peut et a le plus de ressources. Sinon il en garde le coût sur cette planète (bâtiments et unités n'y touchent pas) et ses autres planètes envoient le reste. Avant, un tirage à chaque réveil (20 à 50 % selon le profil) le décidait, et seulement s'il était déjà payable ;
  - **Une colonie de plus quand ses planètes la valent** (29 novembre 2026, `objectifAstrophysique`) : il vise le niveau d'Astrophysique qui autorise une planète de plus quand sa planète la plus faible atteint 60 % de sa planète médiane en production valorisée (`IA.colonieDeveloppement`), et que la planète suivante (ses niveaux d'Astrophysique et le colonisateur) coûte au plus 5 jours de sa production totale (`IA.colonieJoursMax`). L'Astrophysique passe alors en tête de ses recherches, et ses prérequis avec elle ; sinon il ne la vise pas. Une colonie fraîche étant toujours la plus faible, il la laisse grandir avant la suivante, et la règle s'arrête d'elle-même quand chaque planète coûte trois fois la précédente. Avant, l'objectif suivait la mine de métal (mine / 2 × (0,5 + 0,5 × goût pour la colonisation)) : les bots installés plafonnaient à 6 (corrupteurs) à 9 planètes au jour 180 à ×8, les tortues s'arrêtant d'elles-mêmes à 7. Relever cet objectif (0,75 + 0,5 ×) donnait 8 à 9 planètes à tous, mais 11 à 13 % de recherches en moins. A/B sur 180 jours (400 bots, ×8, graines 1 et 2), contre cet objectif relevé : tous les profils à 9 planètes, recherches +14 et +24 %, points moyens +6 et +2 %, pillage +11 et +23 % (au niveau d'avant) ; mineurs +38 et +39 %, fleeters +38 et +1 %, corrupteurs −27 et −38 % (toujours +46 à +59 % au-dessus de l'ancienne formule) ; départ plus lent (jour 10 : 3,5 à 4 planètes au lieu de 4,4 à 4,8, points −20 %).
  - **file remplie** (`remplirFile`, 25 novembre 2026) : à chaque réveil, après le bâtiment lancé, le bot met en file les suivants, d'après les niveaux prévus, tant que son stock les paie déjà et que l'énergie les couvre. Sa file va de 2 à 10 bâtiments selon sa compétence. Un bâtiment mieux classé mais pas encore payable (souvent le laboratoire ou le chantier, faute d'hydrogène) : le bot compétent en garde le coût de côté et dépense le reste. Avant, il ne lançait qu'un bâtiment par planète et par réveil, et ses réveils limitaient sa croissance, pas ses ressources : à ×8 (400 bots), il gardait en métal 50 à 100 fois le prix de sa prochaine mine pendant les trois premiers jours. Désormais 1 à 3 fois. Points médians au jour 1 : 171 au lieu de 8 ; jour 3 : 1 255 au lieu de 55 ; jour 14 : 35 400 au lieu de 6 700 ;
  - unités : le bot achète le type le plus en retard sur la composition voulue. S'il manque du mana ou de l'uranium à la planète, il le fait venir et l'attend (voir plus bas). Si rien ne peut venir, il achète l'unité payable suivante.

  Elle repère ses cibles en privilégiant les inactifs signalés publiquement, puis reste connectée jusqu'à l'arrivée de ses rapports. Elle pille selon le gain, le risque et la distance, et met sa flotte et sa garnison à l'abri avant la nuit (compétence 0,5 et plus). Avant une longue absence, elle met aussi en file le prochain bâtiment de chaque planète (voir « Ses raids et ses absences »).

  Réveillée, si elle voit une attaque ou une frappe arriver, elle met les vaisseaux et la garnison de la planète visée à l'abri. Ses défenses restent, et ses ressources restent pillables : les raids continuent. Si elle connaît la flotte adverse (Divination 3) et qu'elle peut être nettement plus forte qu'elle sur place (×1,5), elle la laisse venir (voir « Défense active » plus bas). Une planète espionnée depuis moins de 3 h met de même sa flotte à l'abri quand le bot part.

  **Ses flottes** (25 novembre 2026). Avant, les raids partaient toujours de la planète qui avait le plus de vaisseaux à cet instant, aucun bot n'envoyait de flotte d'une planète à l'autre ni n'en rappelait, et les débris ne comptaient pas dans le gain d'un raid. Désormais :
  - **base des raids** (`baseDesRaids`) : la planète qui a la plus grosse flotte de combat, en comptant celle qui est à l'abri et celle qui est en vol et y reviendra. Pendant un raid, la base ne change donc pas ;
  - **flotte rassemblée** (`rassemblerFlotte`) : les profils offensifs (compétence au-dessus de 0,35) envoient en stationnement sur leur base la flotte de combat et les recycleurs de leurs autres planètes, jusqu'à 2 envois par réveil, en gardant un créneau libre pour les raids. Une flotte doit valoir au moins 20 000 et 2 % de celle de la base, et le carburant moins de 1/50 de sa valeur. Les transporteurs restent, pour les envois entre planètes, et une planète menacée garde sa flotte. Avant, 19 à 26 % de la flotte de combat des raideurs et 24 à 44 % de celle des fleeters dormaient sur des planètes qui ne raidaient jamais (400 bots, 90 jours à ×8) ;
  - **chasse aux flottes** : le gain d'un raid compte les débris de la flotte adverse en position, autant que les recycleurs de la base en emportent. Les recycleurs partent juste après l'attaque, assez lentement pour arriver une minute après le combat. Une cible qui n'a pas de butin mais une flotte à abattre devient donc intéressante. Le recyclage ordinaire (champs des combats où le bot était) traite jusqu'à 3 champs par réveil au lieu d'un, et saute ceux vers lesquels ses recycleurs sont déjà en route ;
  - **frappe puis raid** : après une frappe de missiles, des sondes partent aussitôt, réglées pour arriver une minute après l'impact, et le bot reste connecté pour lire leur rapport. Si la voie est ouverte, il pille. Avant, le rapport de la cible était marqué exploité par la frappe, et le bot refusait de sonder à nouveau une cible vue depuis moins de 12 h : la frappe n'était jamais suivie d'un raid voulu, et la cible avait le temps de rebâtir ;
  - **riposte** (`riposter`) : quand une attaque ou une frappe arrive, les profils qui gardent des sondes (offensifs et corrupteur) sondent la planète d'où elle vient, au plus 2 par réveil. Pendant que sa flotte est en route, elle est souvent dégarnie : s'il y a de quoi piller, le raid part, à condition d'arriver avant le retour de cette flotte. Cette condition vaut pour tout raid sur une planète d'où est partie une attaque reçue ;
  - **défense active** (`defendre`) : face à une attaque dont elle connaît la flotte (Divination 3, compétence 0,35 et plus), la planète visée se défend si elle peut être nettement plus forte que l'attaquant (×1,5), défenses, garnison, unités à l'abri et renforts déjà en route compris. Au besoin, le bot y envoie en stationnement la flotte de combat de sa base, ou rappelle les attaques parties de cette planète, s'ils arrivent avant l'ennemi. Ses unités restent alors en position, et une base qui ne tiendrait pas sans ses unités en position ne raide pas. Avant une longue absence, il met quand même tout à l'abri : d'autres attaques, qu'il ne verrait pas, peuvent suivre. Contre une frappe de missiles, qui touche les unités en position, il met toujours à l'abri.

  Sur 180 jours à ×8 avec 400 bots (graines 1 et 2, au jour 180, contre le moteur d'avant) :
  - la flotte de combat hors de la base passe de 13 % à 5 et 6 % de la valeur chez les raideurs, de 25 % à 4 et 6 % chez les fleeters (médiane par bot : de 33 % à 5 %, de 44 à 50 % à 5 et 6 %). Il y a 1 200 à 1 400 rassemblements par jour ;
  - les fleeters en profitent le plus : moyenne +29 et +115 %, flotte de combat ×1,8 et ×2,2, pillage +102 et +75 %. Les corrupteurs aussi : moyenne +57 et +43 %. 2 à 3 % des attaques sont des chasses (débris attendus plus gros que le butin) ;
  - les raideurs reculent : moyenne −24 et −27 %, flotte de combat −65 et −62 %, pillage subi +51 et +35 %, alors que leur propre pillage monte de 10 et 9 % et que leurs pertes ne bougent pas (+3 et −6 %). Ils restent en tête en moyenne, pas toujours en médiane (graine 2 : 1,65 M, contre 1,69 M aux corrupteurs). Lequel des quatre changements produit ce recul n'a pas été isolé ;
  - mineurs et tortues : moyennes −18 et +2 %, +28 et −1 % ; les médianes varient fortement d'une graine à l'autre ;
  - pillage total +17 % sur les deux graines, recyclage +11 et 0 %, débris laissés au sol ×5 et ×2,3 ;
  - 13 000 à 15 000 ripostes et environ 116 000 sondages après une frappe ; les frappes augmentent de 16 et 4 %. La défense active reste rare : 65 renforts et 3 rappels en 180 jours, car un attaquant ne vient qu'avec deux fois la force qu'il a vue ;
  - 9 % de vols en plus, sans calcul plus long.

  **Ses raids et ses absences** (25 novembre 2026, suite). Mesuré avant sur 90 jours à ×8 avec 400 bots (graines 1 et 2) :
  - 60 % des combats gagnés laissaient au moins le gain minimal d'un raid sur une planète sans défense ni flotte, soit 116 et 122 G (23 % du pillage). Le rapport du combat était marqué exploité, et une cible sondée depuis moins de 12 h n'était pas sondée à nouveau : personne ne revenait le chercher ;
  - contre une cible défendue, la flotte de combat entière partait : 3,1 et 2,6 fois la force voulue en médiane, 16 à 18 fois au quart supérieur. Dans 21 et 23 % de ces réveils, une deuxième cible défendue aurait pu être prise avec le reste ;
  - 0,5 % des raids choisis échouaient faute d'hydrogène, mais les plus gros (11 et 13 G de gain attendu, 6 M en moyenne contre 1,5 M de butin moyen). Le rapport était perdu, et le bot arrêtait de piller pour ce réveil ;
  - 73 % des planètes n'avaient aucune construction en cours au départ pour une longue absence, et 68 % ni construction ni file.

  Désormais :
  - **deuxième vague** : le rapport laissé par un combat montre à l'attaquant ce qui reste (ressources, flotte, défenses), et il n'est plus marqué exploité. Le bot y revient avec ce qu'il a sur sa base, si le gain vaut le déplacement, comme pour un rapport de sonde ;
  - **flotte partagée** : contre une cible défendue, un bot compétent (au-dessus de 0,35) n'engage que la force voulue par son profil, plus la moitié (`IA.surplusRaid`). Le reste peut viser une autre cible dans le même réveil. Un bot moins compétent engage toujours tout ;
  - **fermes** (`noterFerme`) : il retient ses 10 cibles les plus rentables, d'après leur production (si un rapport a montré leurs mines) ou leur dernier butin, censé revenir en 12 h. Il les sonde de nouveau avant toute autre cible quand elles devraient rapporter 3 fois le gain minimal d'un raid, au plus tôt 2 h après le dernier passage. Il oublie une ferme qui change de mains, ou sondée deux fois sans raid derrière ;
  - **carburant** : un raid n'est choisi que si la base a l'hydrogène du trajet. Sinon il attend, le rapport reste exploitable, et la base demande deux fois ce carburant aux autres planètes (voir `approvisionner` plus bas). Une cible passée sous la protection des débutants depuis le rapport est écartée avant l'envoi ;
  - **file avant l'absence** (`preparerAbsence`) : avant une absence de plus de 4 h, chaque planète d'un bot compétent met en file le bâtiment qu'elle vise, ou celui qui suivra la construction en cours (l'énergie qu'elle consommera comptée). Il démarre seul dès que la production le paie, au lieu de laisser ces ressources aux pillards. Au réveil, ce qui n'a pas démarré quitte la file : il n'avait rien coûté, et le bot choisit de nouveau ;
  - **alerte d'espionnage** : une planète sondée depuis moins de 3 h (le temps qu'un rapport reste bon pour un raid) par un joueur qui peut l'attaquer met sa flotte et sa garnison à l'abri quand le bot part (compétence 0,35 et plus), et ce qui y rentre. Au réveil suivant, tout ressort pour les raids, puis y retourne tant que dure l'alerte.

  Sur 180 jours à ×8 avec 400 bots (graines 1 et 2, au jour 180, contre le moteur d'avant ces six points) :
  - le pillage total monte de 70 et 101 %, les combats doublent (+102 et +111 %). Environ 970 000 deuxièmes vagues (et suivantes) : 63 % des attaques. Les premiers raids baissent de 22 à 24 % ;
  - pillage subi : raideurs +120 et +159 %, fleeters +125 et +341 %, corrupteurs +47 et +16 %, mineurs +8 et 0 %, tortues +13 et +18 %. Les pertes baissent pour presque tous (−9 à −37 %) ;
  - points : raideurs médiane −22 et −7 %, moyenne +2 et +35 % ; fleeters médiane +189 et +14 %, moyenne +102 et −11 % ; corrupteurs médiane −35 et −41 %, moyenne −15 et −35 % ; mineurs médiane +45 et −18 %, moyenne −35 et −49 % ; tortues médiane +8 et −9 %, moyenne −23 et −42 %. Sur la graine 2, la médiane des fleeters (1,57 M) passe devant celle des raideurs (1,54 M) ;
  - stock médian des planètes (en heures de production) : −6 à −53 % selon le profil ;
  - environ 470 000 raids avec une part de la flotte, 420 000 sondes vers des fermes, 1 000 réveils où le meilleur raid attendait son hydrogène ;
  - 880 000 bâtiments mis en file avant une absence, dont 16 % ont démarré pendant ; 1,35 à 1,49 million de mises à l'abri après un espionnage ;
  - espionnages −20 et −14 %, frappes −23 et −3 %, débris laissés au sol −38 et −71 % ; calcul +17 et +26 %.
  La part de chaque point dans ces écarts n'a pas été isolée.

  **Garnison à l'abri** (24 novembre 2026). Avant, troupes et mages restaient toujours en position. Sur 180 jours à ×8 avec 400 bots (graines 1 et 2) :
  - la garnison était présente dans 73 à 85 % des combats subis, et anéantie dans 68 à 79 % d'entre eux. Les flottes qui attaquaient valaient en moyenne 300 à 500 fois la garnison ; chez les mineurs et les tortues, 45 fois toute la défense de la planète ;
  - les mineurs et les tortues perdaient ainsi 96 % de ce qu'ils mettaient dans leur garnison, environ un tiers de toutes leurs pertes en défense ;
  - la garnison ne bloquait pas sur son plafond : 9 à 35 % seulement des planètes l'atteignaient.

  Depuis, elle suit la flotte : à l'abri avant une absence de plus de 4 h et face à une attaque, de retour en position au réveil. La garnison à l'abri compte dans le plafond, pour que le bot ne rachète pas ce qu'il a mis de côté. Mêmes réglages, avant → après :
  - médiane des mineurs : 497 k → 564 k et 494 k → 556 k (+13 % sur les deux graines). Les autres profils varient dans un sens ou dans l'autre selon la graine ;
  - la garnison n'est plus en position que dans 45 à 55 % des combats : entre deux sessions rapprochées, et chez les bots peu compétents. Là, elle reste anéantie. Les pertes de garnison baissent de 14 à 50 % selon le profil et la graine, les achats de 13 à 34 % ;
  - le pillage total augmente de 8 % (graine 1) et de 1 % (graine 2) ;
  - le mana perd son principal débouché : son prix tombe au plancher (0,3 ×) dès le jour 60 à 90, contre 0,4 à 0,8 × au jour 180 auparavant, et son stock passe de 12 à 14 jours de production à 17 à 24. La garnison absorbait l'équivalent de presque toute la production de mana.

  Une variante avec un plafond plus haut (24 h de production de la planète) gardait le mana rare (2 à 4,5 × au jour 180), mais les garnisons, plus grosses, mouraient quand même : médiane des mineurs −14 à −15 % sur les deux graines.

  Les colonies sont son premier levier de croissance : elle vise Astrophysique ≈ mine de métal / 2. Elle a ainsi 4,6 à 5,4 planètes au jour 30 à ×8, contre 2 à 4,4 auparavant.

  Pour choisir où coloniser (`valeurEmplacement`), elle examine 12 positions libres à ±15 systèmes, de 1 à 15. Elle les note sur ce qu'elles produiraient à niveau de bâtiment égal : hydrogène et nourriture selon la température, mana et uranium selon les gisements, au prix de la bourse et selon l'intérêt de son profil. Avant, elle ne regardait que 6 positions, de 4 à 13, et seulement leurs gisements : les positions 1 à 3 et 14 à 15, qui portent 41 % des gisements, restaient vides, et 39 % seulement de ses colonies avaient un gisement.

  Elle n'achète pas plus d'un jour de production en attente au chantier spatial ou à la caserne. Un atelier dont la file dépasse la moitié de cette limite passe en priorité dans ses constructions. Ses bâtiments de soutien (usine, chantier, caserne, laboratoire) suivent ses mines sans plafond, ce qui lui ouvre la fin de partie. Sur 6 mois à ×8 avec 2000 bots, au jour 180 :
  - 97 joueurs ont des léviathans ;
  - 7 % des planètes actives ont une fabrique moléculaire ;
  - les files restent sous 1,5 jour, alors que sans ce plafond, elles atteignaient des années et 92 Mo de sauvegarde.

  Les profils pacifiques (mineur, tortue) servent leurs défenses avant leur flotte dans la file du chantier. Leur part de défense croît avec les raids subis par jour de jeu, au plus 60 % du budget. Pour acheter avec ses crédits en trop, un bot pondère l'avance de chaque ressource par son prix rapporté à sa valeur de base : il achète ce qui est bradé plutôt que ce qui flambe.

  Avec le trésor, les bâtiments et la recherche d'un bot se paient sur le trésor entier : les planètes vues d'abord passent avant, et ce qu'elles gardent pour leurs bâtiments, les suivantes ne le dépensent pas (`creditsGardes`). Les unités de chaque planète reçoivent ensuite une part du trésor restant, à proportion de sa production de crédits (`repartirCredits`). À la bourse, la réserve et l'excédent de crédits sont ceux de ses planètes qui ont un comptoir, comme quand chacune gardait ses crédits.

  A/B du trésor (27 novembre 2026, 400 bots, ×8, 180 jours, deux graines, règles inchangées) : le piratage, qui prend maintenant 75 % du trésor entier, est multiplié par 3 à 4 (1,5 T contre 0,43 à 0,49 T au jour 180), et les crédits en circulation diminuent de moitié. Les bots ont 1,6 à 2 fois plus de hackers, 70 % de désertions en moins et 40 à 50 % de corruption en plus. Il y a 40 % d'échanges en moins à la bourse, mais plus gros : leur volume en crédits augmente de 25 à 40 %. La production de métal baisse de 8 à 15 %, les points des raideurs et des corrupteurs aussi ; les autres profils varient d'une graine à l'autre. Ne compter que les planètes à comptoir dans la réserve des bots n'a rien changé de mesurable. Le taux de piratage reste à 75 % pour l'instant (choix du joueur).

  Les profils pacifiques **regroupent leurs ressources** (`regrouper`). Sans cela, chaque planète épargnait seule pour son prochain bâtiment, et le pillage vidait ses réserves. Passé une centaine de jours, la prochaine mine coûtait environ 150 h de production, quand une planète pillée n'en gardait qu'environ 54 h : 92 % de leurs planètes ne construisaient plus rien.
  - Un seul projet à la fois : le plus rentable, d'après le score du classement des bâtiments (gain horaire rapporté au coût, urgence de l'énergie), parmi ceux à qui il manque de quoi remplir un transport (20 000). Jusqu'au 24 novembre, c'était la planète à qui il manquait le moins.
  - Il met ce bâtiment en file : il démarre de lui-même à l'arrivée des ressources, qui ne restent pas exposées.
  - Ses autres planètes lui envoient ce qui manque, avec leurs cargos. Les ressources en vol ne se pillent pas.
  - Une planète qui épargne pour sa centrale garde de quoi la payer : elle ne cède que le reste.

  Sur 240 jours à ×8 avec 400 bots (deux graines) :
  - les mineurs gagnent 25 à 75 % de points à âge égal, les tortues environ 40 % en moyenne ;
  - un projet en file attend en médiane 3 à 4 h de production ;
  - les raideurs ne changent pas ;
  - les fleeters, qui pillent davantage les mineurs, perdent 30 à 55 % de flotte de combat ;
  - les défenses des mineurs et des tortues baissent de moitié, parce que les unités s'achètent sur le stock des planètes. Leurs pertes baissent pourtant d'un tiers.

  Les profils offensifs ne regroupent pas : chez eux, expédier le stock faisait fondre la flotte de combat d'environ 30 %.

  Tous les profils **font venir ce qui manque** là où il manque (`approvisionner`), toutes ressources confondues depuis le 25 novembre 2026 (avant : le mana et l'uranium seulement). Chaque planète paie ses unités sur son propre stock, et le laboratoire paie seul les recherches. Ce qui manque est noté par planète : au laboratoire pour la meilleure recherche, et ailleurs pour l'unité prioritaire de la flotte, des défenses ou de la garnison, quand le stock ne suffit pas à en payer 10 (garnison) ou 3 (flotte et défenses).
  - D'abord depuis ses autres planètes, la plus fournie en premier, en un seul transport par planète, au plus 2 envois par réveil, après les raids. Chacune garde le coût de son prochain bâtiment et le carburant du trajet, puis cède la moitié du reste, sauf de ce qui lui manque à elle-même. Les crédits ne voyagent pas : ils sont au trésor. Un envoi doit valoir au moins 12 000 (12 000 de métal, 1 500 de mana), sauf s'il apporte tout le mana ou l'uranium qui manque.
  - Le mana et l'uranium qui manquent encore s'achètent en bourse, autour du prix de référence, sur la planète même. Sans comptoir, elle achète sur la planète du bot qui a le plus grand comptoir. Les autres ressources se produisent partout : la planète les attend.
  - Si le mana ou l'uranium ne peut pas venir (aucune planète qui puisse en céder, aucun vendeur), la planète achète l'unité payable suivante, même en avance sur sa part.

  Toutes ressources, sur 180 jours à ×8 avec 400 bots (graines 1 et 2, au jour 180, contre le seul mana et uranium) :
  - les mineurs en profitent le plus : médiane +74 et +67 %, moyenne +57 et +47 %, niveaux de recherche +40 et +35 %, colonies +21 et +12 % ;
  - raideurs : médiane +66 et +21 %, moyenne +32 et +9 %, pillage +30 et +19 %. Tortues : moyenne +7 et +60 % (médiane −17 et +169 %, une seule graine nette). Fleeters : moyenne −1 et −14 %. Le corrupteur recule : médiane −21 et −30 %, son pillage −39 % sur les deux graines ;
  - pillage total +4 et +18 %, déserteurs +34 et +17 %. Métal 1,40 → 1,13 et 1,54 → 1,22 × sa valeur de base ; l'hydrogène baisse (0,73 → 0,59, et au plancher sur la graine 2) ;
  - 25 % de vols en plus et un calcul 35 % plus long. Les transports entre planètes d'un même bot doublent (38 et 42 en vol au jour 180, contre 22 et 17), valent 57 à 76 k en médiane et ne se croisent presque jamais.

  Avant, le bot achetait le mana en bourse une fois tous les 7 réveils environ (`commercer`), pour l'ensemble de ses planètes, et pas forcément là où il manquait. Une unité prioritaire sans mana bloquait toute la composition : au jour 365 à ×8 avec 2 000 bots, 33 à 61 % des planètes avec caserne ne formaient plus rien faute de mana. Leur infanterie, payée en nourriture et en crédits, restait pourtant abordable. Le mana se vendait au prix plancher.

  Sur 180 jours à ×8 avec 2 000 bots (graine 1, même graine avant et après) :
  - au jour 180, 10 à 25 % des planètes avec caserne attendent encore leur mana, selon le profil ;
  - prix du mana : 1,2 à 1,7 × sa valeur de base du jour 60 au jour 180, alors qu'il restait au plancher (0,3 ×) dès le jour 75. Il s'en échange 7,5 G au lieu de 3,3 G, et le stock tombe de 16,6 à 7,9 jours de production ;
  - garnisons au jour 180, en valeur (troupes / mages) : mineurs 1,9 / 1,3 G, raideurs 2,8 / 4,1 G, tortues 1,0 / 0,6 G, fleeters 0,3 / 0,6 G. La flotte et la garnison des mineurs passent de 5,5 à 8,7 G ;
  - les combats avec de la magie passent de 0,97 à 1,4 M (+45 %), et les unités tuées par kamikazes augmentent de 28 % ;
  - les raideurs reculent : −27 % de médiane au jour 180 (2,6 M → 1,9 M), −11 % de flotte et −6 % de pillage. Les garnisons des cibles combattent avec la planète, et chaque raid coûte plus cher : leurs pertes passent de 31 à 36 % de leur butin à 42 à 44 %. Les fleeters reculent d'environ 10 %. Les mineurs et les tortues varient de −11 à +8 % selon le jour, sans tendance nette ;
  - les crédits immobilisés dans les achats de mana et d'uranium restent faibles (11 à 22 M par profil), et ces achats ne saturent pas plus souvent les ordres des bots qu'avant ;
  - la nourriture s'accumule autant (environ 100 jours de production en stock), car les garnisons restent petites ;
  - le calcul prend 21 % de temps en plus (86 min au lieu de 71), surtout à cause des envois : il y a 31 % de vols en plus.

  Ce n'est qu'une graine : l'ampleur du recul des raideurs reste à confirmer.

  Pour les hackers, elle raisonne comme un joueur :
  - elle garde une petite part de son trésor en hackers, comptés sur toutes ses planètes (la première qui a un centre d'espionnage les forme) ;
  - après un piratage subi, elle vise un hacker de plus que le pirate, si les crédits à protéger valent la dépense ;
  - pour attaquer, elle vise un hacker de plus que ses cibles riches.

  Pour les espions :
  - elle garde un contre-espion par tranche de 25 000 de production horaire ;
  - si une fuite apparaît, elle en vise 1,5 fois le nombre d'espions que la fuite trahit ;
  - elle n'en garde jamais plus que la planète ne peut en payer, la solde (contre-espions, espions et réseaux) restant sous le quart de ses crédits produits. Les contre-espions passent avant les espions.

  Les profils offensifs lancent des réseaux à partir de la mine 12, depuis leur planète de raid, et pas plus que leur niveau d'Espionnage. Ils choisissent, parmi leurs rapports récents qui montrent les bâtiments, la cible au meilleur gain net (butin moins pots-de-vin et solde, réduit par les contre-espions vus). Il leur faut un jour de pots-de-vin d'avance. Ils rappellent un réseau tombé sous 5 espions. Le rapport qu'une attaque laisse à l'attaquant garde les bâtiments et les recherches du rapport d'espionnage précédent : une planète pillée reste une cible de réseau sans être sondée à nouveau.

  Le **corrupteur** (`corruption` dans son profil) a l'économie d'un mineur et vit des réseaux :
  - dès la mine 8, il garde sur chacune de ses planètes de quoi lancer deux réseaux au plafond ; leur solde peut prendre 60 % des crédits produits ;
  - il lance jusqu'à 3 réseaux par réveil, chacun depuis sa planète qui a le plus d'espions, sans autre limite que ses espions, ses crédits et ses rapports ;
  - il sonde 7 réveils sur 10, avec 4 sondes de plus par cible pour voir les bâtiments, et en garde 30 ; il vise jusqu'à 3 fois ses points ;
  - il pousse l'Espionnage (mine ÷ 1,5), la Divination et le centre d'espionnage, passe à la bourse un réveil sur deux pour vendre son butin, et préfère le comptoir (×1,5).

  Mesuré sur un an à 2 000 bots (×8, graine 1, avant la correction du rapport d'attaque), contre le moteur d'avant (quatre profils, limite au niveau d'Espionnage) :
  - le corrupteur finit 2e : médiane 1,46 M (jours 300 à 365), contre 2,75 M aux raideurs et 0,81 M aux mineurs. Il a environ 8 réseaux, atteints dès le jour 30 ;
  - mais il vit surtout du pillage : ses sondages lui donnent des cibles faciles (1,6 M de raids, 1,9 T pillés, 460 G piratés), contre 295 G détournés, dont la moitié repart en pots-de-vin ;
  - ce qui l'arrête : moins de 10 espions sur sa meilleure planète (41 % des corrupteurs au jour 365), pas 24 h de pots-de-vin d'avance (29 %), aucun rapport utilisable (26 %). Les raideurs n'avaient déjà en médiane que 6 réseaux pour Espionnage 12 ;
  - la corruption totale passe de 607 à 784 G sur l'année, environ 3 % de la production quotidienne. Les déserteurs passent de 2,0 à 6,6 M, les espions arrêtés de 0,9 à 1,9 M. Les moyennes des autres profils bougent de ±4 %, le pillage de −2 %, les prix pas.

  Quand une cible est trop défendue pour un raid, mais pas pour un piratage, le bot envoie une seule unité bon marché, sacrifiée, pour porter le piratage.

## Jugement des bots (29 novembre 2026)

Douze comportements, chacun derrière un interrupteur (`IA.comportements` dans [reglages.ts](src/bots/reglages.ts)). (Trois autres, du 1er décembre 2026, corrigent des blocages de longue durée, `rareBatiments`, `fileHackers` et `recherchesCourtes` : voir « Deux ans à 400 bots ».) Coupés tous les douze, le moteur redonne au bit près le monde d'avant. Six sont en service : `prudence` et `magieCorrupteur` (30 novembre 2026, pour les corrupteurs : voir plus bas), `simulation` et `traits` (un gain net à l'essai), `reperage` et `rancune` (sans effet mesurable sur les points ; la rancune est gardée pour un voisinage plus vivant). `composition` a été coupée d'après son essai, `defense` et `objectif` par choix du joueur (30 novembre 2026). `portail` est coupé par choix du joueur (30 novembre 2026), après son essai : voir plus bas. `interception` et `capture` (30 novembre 2026) sont coupés en attendant le choix du joueur : voir leurs essais plus bas.

| Comportement | Ce que fait le bot | Réglage |
|---|---|---|
| `simulation` | Avant un raid sur une cible défendue, il simule le combat (`verifierRaid` dans [raids.ts](src/bots/raids.ts)) avec ce que le rapport montre, technologies adverses comprises quand elles y sont. Il renonce si la simulation lui donne tort, ose des cibles que la marge de son profil écartait (dès un rapport de force de 1,1), et engage toute sa flotte si la part prévue ne suffit pas. Au plus 4 simulations par réveil, pour les bots dont le trait militaire dépasse 0,4 | en service |
| `traits` | Sa compétence se décline en trois traits, économie, militaire et vigilance, chacun à ± 0,3 (`traitsDuBot` dans [profils.ts](src/bots/profils.ts)) : un bot peut soigner ses mines et négliger sa flotte | en service |
| `reperage` | Il regarde des systèmes entiers, comme la vue de la galaxie, au lieu d'une planète tirée au hasard par système : il ne manque plus les inactifs du même système | en service |
| `rancune` | Il retient qui l'a attaqué et ce que cela lui a coûté ([memoire.ts](src/bots/memoire.ts) ; la rancune s'efface de moitié en 3 jours). Ses rivaux à sa portée (30 systèmes, au plus 2 fois ses points militaires), il les sonde toutes les 4 h au plus, quel que soit son profil, et leur butin compte moitié plus | en service |
| `defense` | Tous les profils visent Divination 3 (dès la mine 12) pour connaître les flottes qui les attaquent, et décident de tenir leur planète d'après une simulation, au lieu d'exiger une force 1,5 fois supérieure | **coupé** |
| `objectif` | La meilleure cible encore trop forte reste en tête d'un réveil à l'autre (3 jours au plus) : sa flotte reçoit 1,5 fois sa part du surplus, et il retourne la sonder quand il a la force voulue | **coupé** |
| `prudence` | Un profil paisible (agressivité sous 0,3) qui simule n'ose pas de cible sous la marge de son profil : la simulation ne lui sert qu'à renoncer | en service |
| `magieCorrupteur` | Les corrupteurs ont la défense magique des mineurs (kamikazes 2, envoûteurs 1, techno-prêtres 1, exorcistes 1 ; 7 % de leur surplus). Un interrupteur le temps de l'essai : coupé, ils gardent leur profil d'avant | en service |
| `composition` | Sa flotte penche vers ce qui a le tir rapide contre les unités vues dans ses rapports, et ses défenses contre les flottes qui l'ont attaqué ([adaptation.ts](src/bots/adaptation.ts)) | **coupé** |

**Exemples où l'estimation rapide se trompait** (√(feu × endurance), sans tir rapide ni magie) : 12 croiseurs, donnés 2,2 fois plus forts que 200 techno-prêtres, y laissent toute la flotte ; 12 pilonneurs, donnés à peine 1,2 fois plus forts que 200 tourelles, gagnent en perdant 8 % des leurs.

**Essais dans un même univers** (`node outils/essai.ts <comportement>`). Le comportement n'est donné qu'aux bots de numéro impair ; variante et témoin ont les mêmes voisins et la même histoire. 400 bots, 180 jours à ×8, graines 1 et 2 réunies, bots présents dès le premier jour et encore actifs, écart des points avec son intervalle à 90 % :

| Comportement | Tous profils | Par profil, quand l'écart sort du hasard |
|---|---|---|
| `simulation` | +12 % (+2 à +24 %) | raideurs +45 %, fleeters +226 % ; leur butin double |
| `traits` | +14 % (+5 à +23 %) | tortues +13 %, fleeters +77 % |
| `reperage` | −1 % (−9 à +8 %) | raideurs +56 %, corrupteurs +21 %, mineurs −15 % |
| `rancune` | −2 % (−10 à +7 %) | aucun |
| `objectif` | −3 % (−12 à +6 %) | corrupteurs −27 % : coupé |
| `defense` | −6 % (−14 à +3 %) | aucun ; négatif à chaque relevé depuis le jour 30 : coupé |
| `composition` | −9 % (−15 à −2 %) | mineurs −13 % ; en retard dès le jour 30 : coupé |

L'essai mesure l'avantage d'un bot sur ses voisins, pas l'effet sur tout l'univers.
| `portail` | Il construit des portails sur ses planètes développées (dès la mine 20, si une autre planète en a un ou en veut un ; un niveau de plus toutes les deux mines environ, pour un prix voisin de deux mines) et saute au lieu de voler entre elles, quand les deux portails sont prêts et que ses crédits libres paient le saut ([portails.ts](src/bots/portails.ts)) : ressources regroupées ou envoyées, flotte de combat rassemblée sur sa base (ce que la capacité laisse passer, les plus gros vaisseaux d'abord), renfort d'une planète attaquée. Il ne s'en sert pas pour rapprocher sa flotte d'une cible | **coupé** |
| `interception` | Il rattrape, là où elle se pose, une flotte adverse qu'il voit et dont il connaît la composition : celle qui vient de le piller, ou celle que montre un de ses réseaux d'espions s'il a Divination 3 ([interceptions.ts](src/bots/interceptions.ts)). Il part avec les vaisseaux de combat qui arrivent à temps, s'il gagne presque à coup sûr à la simulation et si la cargaison reprise et un quart de la valeur détruite dépassent ses pertes | **coupé** |
| `capture` | Avec une place de planète libre, il envahit la colonie la plus développée qu'un rapport récent lui montre en détail, plutôt que d'en fonder une ([occupations.ts](src/bots/occupations.ts)) : il part s'il gagne presque à coup sûr, s'il lui reste de quoi débarquer une fois et demie la force requise, et si 40 % de la valeur des bâtiments dépassent ses pertes. Libérer ses propres colonies occupées n'en dépend pas : tous les bots le font | **coupé** |

**Portail des bots** (30 novembre 2026 ; 400 bots, ×8, jour 180, graines 1 et 2). Ils s'en servent beaucoup : environ 3 150 planètes équipées, 287 000 et 308 000 sauts, 355 et 382 G de valeur déplacée. Essai dans un même univers, un bot sur deux : aucun avantage mesurable, +0 % de points (−8 à +10 %), et de même à chaque relevé depuis le jour 30 ; par profil, tout reste dans le hasard (tortues +15 %, de −1 à +33 % ; mineurs −7 %, raideurs −6 %, fleeters −15 %, corrupteurs 0 %). Univers entiers contre le même réglage sans portail (graines 1 / 2) : points moyens −12 / −10 %, mineurs −13 / −26 %, corrupteurs −16 / −38 %, pillage +7 / +4 %, abandons 484 contre 474 et 517 contre 457, calcul +13 / +21 % ; les autres profils changent de signe d'une graine à l'autre. Deux univers s'écartent facilement d'autant sans rien changer : la baisse des points est une indication, pas une mesure. Coupé, le moteur redonne le monde d'avant au bit près.

**Interception des bots** (30 novembre 2026 ; 400 bots, ×8, graines 1 et 2). Essai dans un même univers, un bot sur deux, au jour 180 : aucun avantage mesurable, −5 % de points (−14 à +4 %), négatif à chaque relevé depuis le jour 30. Par profil : tortues −16 % (−26 à −4 %, hors du hasard), raideurs −17 % (−42 à +18 %), fleeters +41 % (−9 à +120 %), mineurs +9 %, corrupteurs +2 %. Univers entier où tous l'ont (graine 1, 90 jours) : 808 interceptions sur 442 000 combats (0,2 %), 793 gagnées, environ 1 G de cargaison reprise. Coupé, le moteur redonne le monde d'avant au bit près.

**Capture par les bots** (30 novembre 2026 ; 400 bots, ×8, graines 1 et 2). Essai dans un même univers, un bot sur deux, au jour 180 : +8 % de points (−2 à +18 %), dans le hasard, et nul ou négatif jusqu'au jour 150. Par profil : fleeters +190 % (+102 à +314 %, hors du hasard : médiane 25,4 M contre 6,5 M), raideurs −18 % (−46 à +26 %), mineurs +1 %, tortues +2 %, corrupteurs 0 %. Univers entier où tous l'ont (graine 1, 90 jours) : 279 invasions, 261 occupations, 88 brisées (34 %), 172 colonies prises, pour 3 273 colonisations ; l'effet sur tout l'univers (abandons, points moyens) n'est pas mesuré. Coupé, le moteur redonne le monde d'avant au bit près.

**Corrupteurs** (30 novembre 2026). Ils perdent un tiers de leurs points dans les univers au réglage actuel. Leurs raids osés n'y sont pour rien directement : au jour 90 (graine 1), 1 910 raids osés gagnés à 97 %, pour 0,6 G de pertes. Ce sont leurs pertes en défense qui triplent (4,6 → 15,2 G), comme celles des raideurs (11,4 → 34,6 G), quand celles des mineurs (−15 %) et des tortues (−25 %) baissent : des attaquants qui jugent bien un combat percent les planètes moyennement défendues, sans défense magique. Essai de `prudence` (mêmes conditions que ci-dessus) : corrupteurs +34 % (+5 à +72 %) sur leurs voisins, 31 % encore actifs contre 20 % ; tous profils +1 % (−8 à +11 %), aucun autre profil hors du hasard. Dans les univers entiers, elle ne les ramène pas au niveau d'avant : −46 / −22 % contre l'univers sans aucun comportement (−33 / −35 % sans elle), et −20 / +20 % contre le même réglage sans elle. Mise en service par le joueur.

**Défense magique des corrupteurs** (30 novembre 2026, à la demande du joueur ; `magieCorrupteur`). Essai dans un même univers, un corrupteur sur deux : +30 % de points (−3 à +74 %), à la limite du hasard ; leur flotte est multipliée par 25, car leurs envoûteurs gardent les vaisseaux de ceux qui les attaquent. Univers entiers, avec la prudence, contre le même réglage sans défense magique (graines 1 / 2, jour 180) : corrupteurs +85 / +116 % en moyenne (médiane +18 / +104 %), leur butin ×3,4 / ×2,3 ; raideurs −24 / −21 % en moyenne (médiane −3 / +5 %) ; pillage total −13 / −21 %. Contre l'univers sans aucun comportement : corrupteurs 0 / +68 %, mineurs +18 / +21 %, raideurs −19 / −11 %, pillage +16 / +13 %, abandons 474 contre 467 et 457 contre 508. C'est le réglage actuel.

**Univers entiers**, tous comportements en service contre aucun (mêmes réglages, graines 1 / 2, jour 180) :
- pillage total +65 / +42 %, combats +25 / +26 % ; abandons 495 contre 467 et 469 contre 508 ;
- points moyens des bots actifs −13 / −2 % ; par profil, les moyennes changent de signe d'une graine à l'autre, sauf les mineurs (+7 / +16 %), les tortues (+2 / +31 %) et les corrupteurs (−42 / −30 %, pertes ×4,2 / ×2,3) ;
- en 180 jours : 250 000 à 265 000 combats simulés, 37 000 à 45 000 raids écartés, 5 000 à 7 000 raids osés, 190 000 sondes vers un rival, 16 000 objectifs dont 92 % attaqués.

Sans la composition adaptative, graine 1 seule : pillage +58 %, combats +25 %, points moyens −9 % par rapport à l'univers sans aucun comportement. En retirant un seul comportement de l'univers complet (graine 1, à lire avec prudence), le pillage baisse de 35 % sans `simulation`, 27 % sans `objectif`, 22 % sans `traits`, 18 % sans `rancune`, 14 % sans `defense`.

**Le réglage du 30 novembre au matin** (`simulation`, `traits`, `reperage`, `rancune` ; sans `prudence` ni défense magique des corrupteurs) contre aucun comportement, graines 1 / 2, jour 180 :
- pillage total +31 / +47 %, combats +9 / +9 % ; abandons 511 contre 467 et 447 contre 508 ;
- points moyens des bots actifs −5 / +10 % ; raideurs +23 / +9 %, tortues +7 / +16 %, corrupteurs −33 / −35 % (pertes ×2,9 / ×2,4) ; mineurs (−7 / +21 %) et fleeters (−19 / +50 %) changent de signe ;
- en 180 jours : 165 000 à 177 000 combats simulés, 25 000 raids écartés, 4 700 à 6 100 raids osés, 188 000 à 210 000 sondes vers un rival.

**Calcul.** Deux caches sans effet sur le résultat : les points d'un joueur se lisent sans rien allouer ([classement.ts](src/classement.ts)), et un bot ne relit le carnet d'ordres qu'une fois par réveil (`mesOrdres`). 400 bots, 30 jours à ×8, graine 1, mesurés à la suite : 130 s avant, 80 s tous comportements coupés (−38 %), 77 s avec le réglage actuel (−41 % ; d'une mesure à l'autre, le temps varie de quelques pour cent).

## Équilibrage

Toutes les constantes de jeu sont dans [contenu.ts](src/contenu.ts) : coûts, production, unités, vol et combat. Les noms et les valeurs sont propres au projet. Le comportement des bots se règle dans [profils.ts](src/bots/profils.ts) (styles de jeu), [reglages.ts](src/bots/reglages.ts) (seuils, délais et parts de l'IA), [creation.ts](src/bots/creation.ts) (compétence) et [cycle.ts](src/bots/cycle.ts) (durée de jeu, découragement). La boucle de réglage : modifier un fichier, lancer `npm run simuler`, comparer. Pour un comportement des bots, `node outils/essai.ts` compare dans un même univers les bots qui l'ont et ceux qui ne l'ont pas (voir « Jugement des bots »).

## Performances mesurées

Économie ×1 et flottes ×2 (l'ancien ×8) :

| Univers | Durée simulée | Calcul | Par jour de jeu | Mémoire | Sauvegarde (compressée) |
|---|---|---|---|---|---|
| 400 bots, 2 galaxies | 90 jours | 3 min 40 s | 2,5 s | 118 Mo | 9,6 Mo (1,8 Mo) |
| 2 000 bots, 8 galaxies | 90 jours | ~19 min | 12,6 s | | 43 Mo (7,7 Mo) |
| 2 000 bots, 8 galaxies | 365 jours | 156 min | 26 s (28 s au 2e semestre) | 350 Mo au plus | 56 Mo (10 Mo) |

Le coût par jour grandit avec l'âge de l'univers (plus de planètes, de flottes et de combats). Avec 2 000 bots, une absence de 8 heures se rattrape en 4 à 7 s.

## Une année à 2 000 bots (graine 1, ×8, 8 galaxies)

Mesuré le 24 novembre 2026 avec `node outils/suivi.ts` (un relevé tous les 5 jours ; tableaux : `node outils/suivi-rapport.ts`), avec l'énergie d'abord et le regroupement par rentabilité.

- **Population** : 5 467 abandons dans l'année (15 par jour), 18 % d'inactifs à la fin, âge médian des actifs 87 jours. 14 900 planètes (50 % des positions).
- **Points médians au jour 365** : raideur 2,42 M, fleeter 941 k, mineur 908 k, tortue 688 k. Les dix premiers sont des raideurs (84 à 151 M).
- **Par âge** (`outils/progression.ts`) :

  | Profil | 60–120 j | 120–200 j | 200–300 j | 300 j et plus |
  |---|---|---|---|---|
  | Raideur | 1,83 M | 5,14 M | 13,5 M | 35,7 M |
  | Fleeter | 1,05 M | 1,80 M | 2,39 M | 3,74 M |
  | Mineur | 1,02 M | 2,10 M | 2,49 M | 3,49 M |
  | Tortue | 808 k | 1,48 M | 2,10 M | 2,41 M |

  Les nouveaux venus progressent comme les bots du départ au même âge : ils ne sont pas écrasés à leur arrivée.
- **Énergie** : aucune planète en déficit de toute l'année (22 % lors de l'année simulée juste avant l'énergie d'abord).
- **Pillage** : 27,6 T dans l'année, l'équivalent de toute la production pillable des bots actifs. Les mineurs en subissent 8,6 T et les raideurs 11 T, car ils se pillent entre eux.
- **Missiles** : 3,3 M frappes, 14,2 M missiles tirés pour 217 G de valeur. Les boucliers anti-nucléaires n'en arrêtent que 4 %. Les frappes détruisent 121 G, soit 0,56 de ce qu'elles coûtent, et moins de 1 % de toutes les pertes. Seuls les raideurs et les fleeters ont des silos ; les mineurs n'ont presque aucun générateur de bouclier (11 dans tout l'univers).
- **Magie** : un combat sur quatre lance des sorts.
  - 122,6 M unités envoûtées, pour 926 G : 7 % de toutes les pertes.
  - Les kamikazes tuent 124,7 M unités et les techno-prêtres en emportent 18,5 M.
  - Les exorcistes et les Sceaux (retirés depuis) annulent 130 M sorts, autant qu'il en réussit.
  - Les raideurs détiennent 1,4 M des 1,5 M envoûteurs, jusqu'à 143 000 par bot.
- **Bourse** : 25,5 M transactions, environ 100 G de crédits échangés par jour, 1,39 T de commissions.
  - Il s'échange plus de métal et de cristal qu'il ne s'en produit.
  - Les prix oscillent d'un extrême à l'autre : le cristal entre 0,3 et 3,7 fois sa valeur de base, le métal de 3,8 au jour 30 à 0,3 au jour 365.
  - Le mana reste au plancher (0,3 ×) du jour 75 à la fin.
  - L'essentiel des ventes au plancher vient du butin des raideurs : 73 des 79 G de métal en vente et 730 des 735 M de mana.
  - La nourriture ne s'échange jamais (164 jours de production en stock).
- **Crédits** : 221 G en circulation au jour 365, et toujours en hausse. Les raideurs en gardent 27 jours de leur production, les mineurs 9.
- **Espionnage** : environ 5 800 réseaux, 2,2 G détournés par jour. Les hackers plafonnent vers 410 M depuis le jour 240.

## Deux ans à 400 bots (1er décembre 2026)

Trois univers de 730 jours (400 bots, 2 galaxies, graines 1, 2 et 3, économie ×1 et flottes ×1, dix profils), suivis avec `node outils/suivi.ts` (un relevé tous les 10 jours) et relus avec `node outils/longue-duree.ts <sauvegarde>`. Un univers à 2 000 bots (8 galaxies, graine 1) a tourné avec les mêmes réglages (50 s de calcul par jour de jeu en moyenne sur les 300 premiers jours, la machine étant chargée) : au jour 300, mêmes constats (hydrogène au plancher, cristal à 2,97 × sa valeur de base).

- **Ce qui tient** : aucune valeur non finie ; calcul linéaire (71 à 83 min pour deux ans), mémoire stable (70 à 150 Mo) ; 1 884 à 1 931 abandons (2,6 par jour : chaque place change de main près de cinq fois), âge médian des actifs 94 à 102 jours, environ 3 400 planètes, aucune planète en déficit d'énergie.
- **Classement** : le premier finit à 311 à 385 M de points (un chasseur de reliques deux fois, un fleeter une fois), pour des médianes de 3 à 6 M par profil ; au-delà d'un an d'âge, les médianes vont de 26 à 33 M (mineurs) à plus de 180 M (fleeters, sur trois ou quatre bots).
- **Ce qui s'entasse** (constaté, rien de changé) :
  - l'hydrogène est au prix plancher (0,30 × sa valeur de base) à partir des jours 130 à 240 et n'en sort plus ; son stock passe de 20 jours de production (jour 90) à 70 à 86 (jour 730) ;
  - le cristal reste entre 2,5 et 3,7 × sa valeur de base pendant les deux ans ;
  - nourriture 161 à 254 jours de production en stock, uranium 78 à 91, mana 19 à 31 ;
  - les pillards gardent leur butin : un raideur détient 87 jours de sa production d'hydrogène, 652 de nourriture.
- **Reliques** : volées 82, 73 et 67 fois en deux ans. Dans la graine 1, un chasseur de reliques détient les sept du jour 270 au jour 730 (aucun vol en 460 jours) ; dans les deux autres, de longues périodes sans vol (150 jours à la fin de la graine 3) et 21 et 18 réapparitions après le départ d'un détenteur.
- **Trois blocages des bots**, présents dans les trois graines, corrigés chacun derrière un interrupteur de `IA.comportements` (les trois coupés, l'univers est identique bit à bit à celui d'avant : 400 bots, 60 jours) :
  - `rareBatiments` — la fabrique moléculaire coûte de l'uranium, et un bot écartait tout bâtiment dont la planète n'a ni le stock ni la production d'une ressource (`atteignable` dans [batiments.ts](src/bots/batiments.ts)) : rien ne faisait venir cet uranium. Au jour 730, 40 à 59 % des planètes développées (mines 26 et plus) des profils paisibles n'avaient pas de fabrique (10 à 31 % chez les fleeters et les raideurs, servis par leur butin) ; leur mine de métal suivante durait 16 à 63 h en médiane, 187 à 381 h au 9e décile, et des constructions en cours avaient encore plus de 1 000 h devant elles. Désormais le besoin est noté, une autre planète du bot envoie l'uranium (ou le mana) ou la bourse le vend (`approvisionner`), et le bâtiment reste visé tant que la ressource peut venir ;
  - `fileHackers` — les hackers s'achetaient sans regarder la file du centre d'espionnage, alors que les autres ateliers s'arrêtent à `IA.attenteAtelierMax` (24 h). 23 à 31 bots sur 400 avaient plus d'un jour de formation en file, 10 ou 11 plus d'un mois, le pire 641 jours ; environ 15 G de crédits y étaient payés d'avance, pour 30 à 49 G dans les trésors, et les espions attendaient derrière. Désormais la même limite (les espions et contre-espions, peu nombreux, ne sont pas limités) ;
  - `recherchesCourtes` — le laboratoire ne mène qu'une recherche et chaque niveau dure deux fois plus : celle d'un bot de 120 jours et plus durait 14 à 70 jours en médiane selon le profil, 232 jours pour la pire. Il prenait la plus en retard sur son objectif, même quand d'autres, visées elles aussi, auraient duré dix fois moins : c'était le cas de tous les corrupteurs (leur objectif d'Espionnage, mine / 1,5, monopolisait le laboratoire, et leur Informatique restait sous 10, ce qui leur fermait aussi la fabrique moléculaire) et de 68 à 91 % des fleeters. Désormais une recherche de plus de `IA.rechercheLongue` (un jour) passe après celles qui durent `IA.rechercheCourteFacteur` (dix) fois moins (`courtesDabord` dans [recherches.ts](src/bots/recherches.ts)) ; tant qu'aucune ne dépasse un jour, rien ne change.
- **Les mêmes univers avec les trois corrections** (jour 730, graines 1 / 2 / 3) :
  - les blocages ont disparu : planètes développées sans fabrique 0 à 16 % chez presque tous les profils (26 % au plus) ; mine de métal suivante 6 à 12 h en médiane, 11 à 27 h au 9e décile ; aucune file de hackers au-delà de 24 h (0,14 à 0,22 G de crédits en file) ; 0 à 20 % des recherches en cours passent devant une courte, chez presque tous les profils ;
  - mais l'univers change. Défenses +95 / +97 / +308 % (1,15 / 0,75 / 1,25 T, autant que les flottes), dont l'essentiel chez les corrupteurs : leur chantier, qui débitait une file de 24 h sans fabrique, produit maintenant 32 à 128 fois plus vite (fabrique 5 à 7) et transforme leur stock en tourelles. Hackers −18 / −25 / −14 % ; piratage par jour −20 / +184 / +15 % ; crédits en circulation +200 / +11 / −20 % ; points moyens −12 / +0 / +21 % ; premier du classement 288 / 411 / 401 M ; reliques volées 100 / 96 / 78 fois ;
  - calcul : à charge égale, cinq jours de plus à partir du jour 730 coûtent 8,1 et 11,5 s par jour contre 6,5 et 7,7 (graines 1 et 3), soit +25 et +49 %.
- **Chaque correction seule** (360 jours, graines 1 / 2, contre les univers d'avant) : `rareBatiments` : défenses +3 / −18 %, points moyens −6 / +2 % ; `fileHackers` : hackers −26 / −46 %, piratage cumulé +20 / +14 %, points moyens −11 / +2 % ; `recherchesCourtes` : défenses +76 / +45 % (celles des corrupteurs × 13 / × 3,5), flottes −33 / −14 %, points moyens −7 / −6 %. Le bond des défenses vient donc surtout des recherches : l'Informatique 10 ouvre la fabrique aux corrupteurs.
- **Essais sur la moitié des bots** (`node outils/essai.ts`, 360 jours, deux graines ; points des bots du premier jour encore actifs, avec le comportement contre sans, intervalle à 90 %) : `fileHackers` +56 % (de +16 à +109 %), `recherchesCourtes` +42 % (de +6 à +90 %), hors du hasard dès le jour 240 pour le second. `rareBatiments` : +5 % au jour 60 et +9 % au jour 120 (hors du hasard), puis dans le hasard (+27 % au jour 360, de −5 à +70 %). Au jour 360, il ne reste que 7 à 10 % des bots du premier jour : les intervalles sont larges.
- Une première version montait aussi l'usine robotisée au niveau 10 dès que la fabrique est visée (mines 22 ; à un niveau pour trois de mines, l'usine n'y arrive qu'aux mines 30). Retirée : au jour 90, les points moyens baissaient de 5, 5 et 8 % dans les trois graines (+1, −3 et −2 % sans elle).

## État de l'équilibrage (400 bots, 2 galaxies, 90 jours, vitesse ×8, graine 1)

Mesuré le 24 novembre 2026, avec le regroupement des ressources (par rentabilité), l'énergie d'abord, sans plafond d'achat à la bourse, les compositions personnelles, les troupes en raid, le recalibrage de l'ingénieur et du plasma, les techno-prêtres, le nouveau choix des colonies, des abandons deux fois moins fréquents, et moins d'hydrogène, de mana et d'uranium. Moyennes par bot encore présent, inactifs compris ; pillage en valeur pondérée :

| Profil | Points moyens | Médiane | Raids | Pillé | Subi | Planètes |
|---|---|---|---|---|---|---|
| Raideur | 1,62 M | 1,02 M | 1 855 | 2,7 G | 1,06 G | 6,2 |
| Fleeter | 626 k | 447 k | 592 | 0,81 G | 0,85 G | 5,6 |
| Mineur | 483 k | 487 k | 1,3 | 0 | 0,71 G | 5,5 |
| Tortue | 426 k | 380 k | 0,2 | 0 | 0,68 G | 4,7 |

Les raideurs occupent tout le haut du classement (les 15 premiers), avec une forte variance : c'est un style à risque. Mineurs et tortues sont les fermes. 260 bots ont abandonné en 90 jours ; 19 % des joueurs présents sont inactifs. 41 % des combats engagent des troupes, et 63 % des colonies sont fondées sur un gisement.

Médianes juste avant l'énergie d'abord et le regroupement par rentabilité, puis après :

| Profil | Graine 1 | Graine 2 |
|---|---|---|
| Raideur | 875 k → 1,02 M | 1,46 M → 1,39 M |
| Fleeter | 439 k → 447 k | 524 k → 453 k |
| Mineur | 361 k → 487 k | 544 k → 453 k |
| Tortue | 465 k → 380 k | 459 k → 440 k |

Les écarts changent de sens d'une graine à l'autre, sauf chez les tortues, en baisse sur les deux (moyenne −8 à −10 %, production −4 %). Le pillage total monte de 7 à 10 % : en attendant leur centrale, les pacifiques gardent plus de stock, et les fleeters pillent 17 à 25 % de plus.

Juste avant la baisse de l'hydrogène, du mana et de l'uranium, sur la même graine : médianes raideur 1,57 M, mineur 436 k, fleeter 416 k, tortue 390 k. Le pillage des raideurs baisse d'un quart, en valeur : il y a moins de ces ressources chères à prendre. Leur moyenne ne baisse que de 6 %, donc la chute de leur médiane tient en partie au hasard d'une seule graine.

Avec les abandons d'avant (deux fois plus fréquents) : médianes raideur 877 k, fleeter 342 k, mineur 284 k, tortue 254 k ; 474 abandons et 30 % d'inactifs.

Les bots emmènent des troupes et des techno-prêtres en raid. Les techno-prêtres avaient fait monter le mana à 6,75 crédits (3,2 avant eux).

Choix des colonies (`node outils/gisements.ts`), avant → après l'ouverture des positions 1 à 15 :
- colonies sur un gisement : 39 % → 58 % (mana 22 % → 32 %, uranium 17 % → 28 %) ;
- gisements occupés en positions 1 à 3 : 0 → 56 % ; en 14 et 15 : 0 → 82 %. Sans gisement, ces positions restent vides ;
- prix de référence au jour 90 : mana 6,75 → 2,40, uranium 8,25 → 2,86, métal 1,91 → 1,08, mais cristal 1,14 → 3,42.

Médianes, avec la composition du profil pour tous puis avec les compositions personnelles :

| Profil | Graine 1 | Graine 2 |
|---|---|---|
| Raideur | 903 k → 974 k | 808 k → 1,24 M |
| Fleeter | 494 k → 287 k | 413 k → 511 k |
| Mineur | 270 k → 314 k | 322 k → 323 k |
| Tortue | 376 k → 319 k | 329 k → 495 k |

Aucun profil n'y perd de façon systématique : les écarts changent de sens d'une graine à l'autre.

Puis avec les troupes en raid :

| Profil | Graine 1 | Graine 2 |
|---|---|---|
| Raideur | 974 k → 734 k | 1,24 M → 972 k |
| Fleeter | 287 k → 266 k | 511 k → 603 k |
| Mineur | 314 k → 288 k | 323 k → 429 k |
| Tortue | 319 k → 259 k | 495 k → 370 k |

La médiane des raideurs baisse d'environ un quart sur les deux graines, sans qu'ils perdent leur place en tête. Les tortues baissent aussi sur les deux, alors qu'elles sont moins pillées et perdent moins d'unités : c'est sans doute du bruit (leur nombre change d'une partie à l'autre avec les remplaçants).

Sans plafond de stockage, une planète inactive accumule sans fin : le pillage rapporte environ 30 % de plus qu'avec les silos (30 jours à ×4), surtout aux raideurs.

Énergie : avec la ferme et le comptoir, les producteurs consomment 58 unités d'énergie par unité de niveau, pour 22 produites par la centrale solaire. À 22, l'énergie absorbait 58 % des investissements en bâtiments des bots au jour 30 (×8). La centrale solaire est passée à 30 : 42 % au jour 30, 16 % de planètes légèrement en déficit au lieu de 26 %, et environ +30 % de points moyens.

Hydrogène, mana et uranium (24 novembre 2026) : ils s'accumulaient. Au jour 90 à ×8, les bots actifs en avaient 12 à 16 jours de production en stock, contre 2 à 3 pour le métal et le cristal, et leur prix restait au plancher de la bourse (0,3 × la valeur de base). Or les coûts des unités les comptent à leur valeur de base : 3, 8 et 6 fois le métal. Deux corrections :
- l'intérêt de l'hydrogène baisse quand le stock dépasse deux jours de production de la planète, comme celui des autres ressources : les bots cessent d'empiler les extracteurs. Sa production au jour 90 baisse de 44 % ;
- la production de base passe de 11 à 9,5 pour l'extracteur d'hydrogène, de 6 à 4,5 pour le puits de mana, et de 9 à 7 pour la mine d'uranium.

Début de partie (25 novembre 2026) : on attendait toujours le métal. Sur le parcours d'un joueur qui monte ses mines (centrales solaires au besoin), la file de bâtiments restait vide 86 % du temps, et c'était le métal qui manquait à chaque fois. La production sans bâtiment passe de 30 à 90 pour le métal et de 15 à 45 pour le cristal, sur chaque planète. À ×8, la mine de métal 10 arrive en 3,1 h au lieu de 3,5 h, la 14 en 8,3 h au lieu de 8,9 h, et le premier colonisateur en 15,9 h au lieu de 16,4 h. Plus tard, l'écart devient négligeable, environ 1 % de la production d'une planète développée.

Le coût de la mine de métal croît aussi moins vite : facteur 1,48 au lieu de 1,5 par niveau. Au début, le gain est modeste : la mine 10 arrive en 2,9 h au lieu de 3,1 h, la 14 en 7,6 h au lieu de 8,3 h. L'écart se cumule ensuite : le niveau 20 coûte 23 % de moins, le niveau 30 32 % de moins.

A/B sur 180 jours (400 bots, ×8, graines 1 et 2, avec les bots qui remplissent leur file), prix du métal rapporté à sa valeur de base aux jours 30, 90 et 180 :

| Facteur | Jour 30 | Jour 90 | Jour 180 | Stock de métal au jour 180 |
|---|---|---|---|---|
| 1,46 | 1,25 – 1,49 | 0,78 – 0,91 | 0,30 – 0,33 (plancher) | 16 jours de production |
| 1,48 (retenu) | 1,80 – 2,10 | 1,09 – 1,35 | 0,74 – 0,94 | 7 à 8 jours |
| 1,5 | 2,18 – 2,50 | 1,30 – 1,46 | 0,93 – 1,66 | 5 jours |

À 1,5, les médianes des mineurs et des tortues au jour 180 sont 15 à 50 % plus basses qu'à 1,48. À 1,48, le cristal devient la ressource la plus chère (1,7 à 2,1 × au jour 180).

Au jour 90 (deux graines), les stocks tombent à 7 à 8 jours pour l'hydrogène, 7 à 10 pour le mana, 8 à 10 pour l'uranium. Le mana est plus tendu en début de partie (1,8 à 3,6 × sa valeur au jour 30). Les prix de fin de partie restent bas (0,3 à 0,7 ×), à cause du fonctionnement de la bourse : le moindre surplus durable fait glisser le prix jusqu'au plancher, la moindre pénurie le fait flamber, et rien ne le ramenait vers la valeur de base. Trois freins y remédient depuis (« Retour vers la valeur de base », dans la bourse). Le métal et le cristal font de même : le cristal passe de 3,6 à 0,45 entre les jours 50 et 90 d'une même partie. Le stock en jours de production mesure mieux la rareté que le prix.

Puits de mana (28 novembre 2026) : un niveau s'amortissait 9 à 13 fois plus lentement qu'un niveau d'extracteur d'hydrogène (niveau 15 : 448 h contre 48 h à ×8, gisement ×1). Son coût de base passe de 500 métal + 800 cristal à 250 + 400, et son facteur de 1,6 à 1,5 : 91 h au niveau 15. A/B sur 180 jours (400 bots, ×8, graines 1 et 2), avec la mine d'uranium changée de même :
- puits médian des bots 17 → 21 ; production de mana ×1,85 ; prix 1,30 à 1,44 → 0,86 à 0,87 × sa valeur, stock inchangé (19 à 24 jours) : la défense magique le dépense ;
- garnison magique ×2,3, envoûtements +63 et +102 % ; points moyens −4 et −6 % ; fleeters −28 et −22 % (leurs vaisseaux sont envoûtés), mineurs +20 et +4 % ;
- l'uranium tombait au plancher dès le jour 90 à 120 (il était déjà à 0,36 à 0,47 ×) : la mine d'uranium garde son coût.

## Joueur humain

Le joueur passe par les mêmes commandes que les bots, plus quelques-unes dont les bots n'ont pas l'usage : `rappelerFlotte`, `annulerBatiment`, `annulerOrdre` et `abandonnerPlanete`.

**Abandonner une planète** (`abandonnerPlanete`, 28 novembre 2026), la planète mère comprise : elle disparaît avec tout ce qu'elle contient (ressources, unités, défenses, missiles, agents, construction en cours), sa position redevient libre et ses bâtiments quittent les points ; ses crédits en attente sont d'abord versés au trésor. Sans planète mère, la plus ancienne colonie en tient lieu (dans le classement, par exemple). C'est refusé pour la dernière planète, et tant que quelque chose y est attaché : une flotte du joueur qui en part ou y va (retour compris), un réseau d'espions parti d'elle, la recherche de son laboratoire, un ordre de bourse, une relique. Les flottes adverses en route trouvent une position vide et font demi-tour. Il reçoit aussi des messages, que les bots ne reçoivent pas pour ne pas alourdir la sauvegarde :
- rapports de combat (unités avant et après, magie, piratage, munitions, dômes, butin, débris) ;
- rapports de frappe de missiles, subie ou lancée ;
- rapports d'espionnage, et alertes quand il est espionné ;
- résultats de colonisation ;
- bourse : ordres exécutés ou expirés ;
- réseaux de corruption : installation, rafles, désertions faute de solde.

L'interface ([client/](../client/)) passe par le serveur ([serveur/](../serveur/)), qui fait avancer ce moteur en temps réel.

## Pas encore fait

- Lunes, alliances, détection des sondes.
- Interception et capture : chez les bots, les interrupteurs `interception` et `capture` sont coupés (voir leurs essais). La Divination ne montre pas encore les flottes au loin ; un occupant ne voit pas venir les attaques contre sa garnison ; une garnison ne se retire pas.
- Portail : chez les bots, l'interrupteur `portail` est coupé (aucun avantage mesuré à l'essai), et ils ne s'en servent pas pour rapprocher leur flotte d'une cible.
- Reliques : les déplacer d'une planète à l'autre.
- Authentification, avant d'ouvrir le serveur au réseau.
