/**
 * Cerveau des bots : une IA à score d'utilité.
 *
 * À chaque réveil, un bot :
 *   1. met ses planètes à jour (calcul paresseux) ;
 *   2. note les bâtiments possibles (rentabilité des mines, énergie,
 *      soutien) et lance le meilleur, ou met de côté pour lui ;
 *   3. lance une recherche selon les objectifs de son profil ;
 *   4. dépense une part du surplus en vaisseaux, défenses, troupes et hackers ;
 *   5. face à une attaque qu'il connaît et peut battre, défend la planète
 *      visée (renfort, rappel) ;
 *   6. tient sa place dans une coalition contre un détenteur de relique (appel, promesse, assaut commun) ;
 *      pille (et pirate) des cibles rentables déjà espionnées, butin et débris
 *      compris, frappe des défenses au missile puis sonde la cible, sonde
 *      l'origine des attaques reçues, et selon son agressivité espionne de
 *      nouvelles cibles ;
 *   7. recycle, colonise, rassemble sa flotte de combat sur sa base des raids,
 *      et met sa flotte à l'abri avant une longue absence ou une attaque.
 *
 * Il agit uniquement via `commandes.ts`, comme le joueur : mêmes règles, pas de
 * triche. Sa compétence ajoute du bruit à ses choix : les bots sont imparfaits
 * et différents les uns des autres.
 */
import { abriter, definirAbriParDefaut } from '../commandes.ts';
import { mettreAJour, nbUnites } from '../economie.ts';
import { cleCoord } from '../monde.ts';
import { HEURE } from '../temps.ts';
import { CORRUPTEUR_SANS_MAGIE, PROFILS, ressourcesRaresUtiles } from './profils.ts';
import { IA, actif } from './reglages.ts';
import { type Ctx, baseDesRaids, compositionDe, flottesEnVue, traitsDe } from './contexte.ts';
import { choisirBatiment, preparerAbsence, remplirFile, reprendreFile } from './batiments.ts';
import { choisirRecherche, recherchesVisees, reprendreRecherches } from './recherches.ts';
import { acheterUnites, repartirCredits } from './unites.ts';
import { lancerReseaux } from './corruption.ts';
import { approvisionner, regrouper } from './logistique.ts';
import { coloniser, preparerColonisateur } from './colonies.ts';
import { espionner, objectifEnCours, rivauxAPortee, viserReliques } from './reperage.ts';
import { frapperDefenses, piller, rassemblerFlotte, recycler } from './raids.ts';
import { abriterApresEspionnage, abriterFaceAuxAttaques, defendre, mettreALAbri, planetesEspionnees, riposter } from './defense.ts';
import { acheterManques, acheterSoldes, commercer, negocier } from './marche.ts';
import { intercepterFlottes } from './interceptions.ts';
import { envahir, libererColonies } from './occupations.ts';
import { coaliser, enCoalition } from './coalitions.ts';
import type { Joueur, Monde } from '../types.ts';

/**
 * Une réflexion du bot. Renvoie la date d'arrivée de ses sondes s'il vient d'en
 * envoyer : comme un joueur, il reste alors connecté pour lire ses rapports.
 */
export function penser(m: Monde, j: Joueur, avantLongueAbsence: boolean): number | null {
  const bot = j.bot;
  if (!bot || j.planetes.length === 0) return null;
  // Sur une colonie occupée, il ne donne plus d'ordres : elle sort de ses comptes jusqu'à ce qu'il la libère.
  const toutes = j.planetes.map((id) => m.planetes[id]);
  const occupees = toutes.filter((p) => p.occupation);
  const planetes = occupees.length > 0 ? toutes.filter((p) => !p.occupation) : toutes;
  const { menaces, retoursHostiles, miennes } = flottesEnVue(m, j);
  let progression = 0;
  for (const p of planetes) {
    mettreAJour(p, m.t);
    progression = Math.max(progression, p.batiments.mineMetal);
    // Réveillé, le bot sort sa flotte et sa garnison de l'abri : elles défendent et restent disponibles. Sauf si une attaque arrive.
    if (menaces.has(p.id)) continue;
    if (nbUnites(p.abri) > 0) abriter(m, j.id, p.id, { ...p.abri }, false);
    if (p.abriParDefaut) definirAbriParDefaut(m, j.id, p.id, false);
  }
  reprendreFile(m, j, bot);
  const espionnees = planetesEspionnees(m, j, bot, menaces);
  // Le corrupteur sans sa défense magique, si ce comportement n'est pas en service pour lui (essai).
  const profil = bot.profil === 'corrupteur' && !actif(m, j, 'magieCorrupteur') ? CORRUPTEUR_SANS_MAGIE : PROFILS[bot.profil];
  const { base, rattachee } = baseDesRaids(m, j, planetes, miennes, profil.arcanes !== undefined);
  const ctx: Ctx = {
    m,
    j,
    bot,
    profil,
    composition: compositionDe(m, j, profil),
    planetes,
    progression,
    rares: ressourcesRaresUtiles(profil),
    besoins: new Map(),
    reserves: new Map(),
    creditsGardes: 0,
    enRoute: null,
    origineRaids: base,
    flotteRattachee: rattachee,
    menaces,
    retoursHostiles,
    miennes,
    recyclagesVises: new Set(miennes.filter((f) => f.mission === 'recyclage' && !f.enRetour).map((f) => cleCoord(f.cible))),
    seuilRaid: IA.seuilRaid * (1 + progression),
    sondees: new Set(),
    recherches: null,
    colonisateur: null,
    rivaux: null,
    points: new Map(),
    ordres: null,
    traits: traitsDe(m, j, bot),
    partMilitaire: profil.partMilitaire,
    simulations: 0,
  };
  m.stats.pensees++;
  // Tant qu'il vise un objectif, ou qu'il est d'une coalition, sa flotte passe avant : une plus grande part de son surplus y va.
  if (objectifEnCours(ctx) || enCoalition(ctx)) ctx.partMilitaire = Math.max(profil.partMilitaire, Math.min(0.8, profil.partMilitaire * IA.objectifEffort));

  // Une place de planète libre : le colonisateur passe avant les bâtiments.
  ctx.colonisateur = preparerColonisateur(ctx);
  reprendreRecherches(ctx);
  if (!j.recherche) ctx.recherches = recherchesVisees(ctx);
  const projets = planetes.map((p) => choisirBatiment(ctx, p));
  // Il met en file ce qu'il peut déjà payer, et garde de côté son projet et ce qui n'a pas démarré.
  const reserves = projets.map((x, i) => remplirFile(ctx, planetes[i], x));
  planetes.forEach((p, i) => {
    if (reserves[i]) ctx.reserves.set(p, reserves[i]);
  });
  choisirRecherche(ctx);
  const creditsUnites = repartirCredits(ctx, reserves);
  planetes.forEach((p, i) => acheterUnites(ctx, p, reserves[i], creditsUnites[i]));
  // À la bourse, seul le projet compte : sans projet (construction en cours), les crédits en trop sont convertis.
  if (profil.negoce) {
    // Le marchand tient ses offres des deux côtés du carnet : elles remplacent les achats et les ventes des autres profils.
    if (bot.rng.chance(profil.negoce.commerce)) negocier(ctx);
  } else {
    acheterManques(
      ctx,
      projets.map((x) => x?.cout ?? null),
    );
    acheterSoldes(ctx);
    if (bot.rng.chance(profil.corruption?.commerce ?? profil.arcanes?.commerce ?? 0.15)) commercer(ctx);
  }

  // Une attaque arrive : s'il la connaît et peut la battre, il défend (renfort, rappel), et garde la flotte qu'il y faut.
  // Avant une longue absence, il met tout à l'abri : d'autres attaques, qu'il ne verra pas, peuvent suivre.
  const { defendues, retenues } = menaces.size > 0 && !avantLongueAbsence ? defendre(ctx) : { defendues: new Set<number>(), retenues: new Set<number>() };
  // Une colonie occupée : il bat la garnison s'il le peut.
  libererColonies(ctx, occupees);
  // Une flotte adverse qu'il voit et peut battre là où elle se pose : il la rattrape (avant les raids : le temps presse).
  intercepterFlottes(ctx, retenues);
  // Coalition contre un détenteur de relique : l'assaut commun passe avant ses raids.
  const sondesCoalition = coaliser(ctx, retenues);
  // Un rapport frais est toujours exploité ; l'agressivité décide seulement d'aller chercher de nouvelles cibles.
  // (Sauf réglage du corrupteur, dont les sondes servent d'abord à ses réseaux : voir `Corruption.raids`.)
  if (profil.corruption?.raids === undefined || bot.rng.chance(profil.corruption.raids)) piller(ctx, retenues);
  // Après les raids (ils passent avant pour les créneaux de flotte) : ce qui manque à la recherche et aux unités.
  approvisionner(ctx);
  lancerReseaux(ctx);
  // Sondes après une frappe de missiles, sur l'origine des attaques reçues, puis sur de nouvelles cibles.
  const sondesFrappes = frapperDefenses(ctx);
  const sondesRiposte = riposter(ctx);
  viserReliques(ctx);
  // Un rival à sa portée, ou un objectif : même un profil paisible va les voir (eux seulement).
  const envie = bot.rng.reel();
  const motif = rivauxAPortee(ctx).length > 0 || bot.objectif !== null ? IA.rancuneSondage : 0;
  const reperage = envie < (profil.corruption?.sondage ?? profil.agressivite);
  const sondesCibles = reperage || envie < motif ? espionner(ctx, reperage) : null;
  recycler(ctx);
  // Une place de planète libre : prendre une colonie développée, sinon en fonder une.
  if (!envahir(ctx, retenues)) coloniser(ctx);
  rassemblerFlotte(ctx);
  regrouper(ctx, projets);
  if (avantLongueAbsence) {
    preparerAbsence(ctx, projets);
    mettreALAbri(ctx);
  } else {
    if (menaces.size > 0) abriterFaceAuxAttaques(ctx, defendues);
    if (espionnees.size > 0) abriterApresEspionnage(ctx, espionnees);
  }
  if (j.rapports.size > 10) oublierVieuxRapports(j, m.t);
  const attendus = [sondesFrappes, sondesRiposte, sondesCibles, sondesCoalition].filter((t): t is number => t !== null);
  return attendus.length > 0 ? Math.max(...attendus) : null;
}

/** Au-delà de 12 h, un rapport ne sert plus à rien (voir `espionner` et `piller`). */
function oublierVieuxRapports(j: Joueur, t: number): void {
  for (const [id, r] of j.rapports) if (t - r.t > 12 * HEURE) j.rapports.delete(id);
}
