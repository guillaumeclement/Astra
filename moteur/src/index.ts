/** API publique du moteur (ce qu'utilisera l'interface du jeu). */
export * from './contenu.ts';
export type * from './types.ts';
export { CONFIG_DEFAUT, creerUnivers, reglerVitesses } from './univers.ts';
export { avancerJusqua, dateDeJeu, rattraper, type OptionsRattrapage } from './simulation.ts';
export {
  abandonnerPlanete,
  abriter,
  annulerBatiment,
  annulerRecherche,
  attaqueEnApproche,
  construireBatiment,
  demarrerSuivante,
  construireUnites,
  corrompre,
  defMissile,
  definirAbriParDefaut,
  envoyerFlotte,
  intercepter,
  lancerMissiles,
  lancerRecherche,
  MAX_FILE_BATIMENTS,
  MAX_FILE_RECHERCHES,
  mettreRechercheEnFile,
  MISSIONS,
  niveauxPrevus,
  niveauxRecherchePrevus,
  porteeMissiles,
  rappelerFlotte,
  rappelerReseau,
  sauterPortail,
  sortir,
  type Resultat,
} from './commandes.ts';
export { dureeInfiltration, espionsPourPlafond, estInstalle, maxReseaux, partsReseaux, periodeEspions, SOLDE_PAR_PERIODE, tauxParEspion } from './espions.ts';
export { cleCoord, coordDeCle, gisementsEn, maxFlottes, maxPlanetes, placesPrises, planeteEn, temperatureEn } from './monde.ts';
export { annulerOrdre, carnet, meilleurPrix, placerOrdre, purgerBourse, type Niveau } from './bourse.ts';
export { simulerCombat, TECHS_COMBAT, type DerouleSimule, type EntreeSimulation, type LigneSimulee, type ResultatSimulation, type TechCombat } from './simulateur.ts';
export type { EffectifCombat, EtapeCombat } from './combat.ts';
export { CIVILS, classement, inactifVisible, pointsApprox, protegeDe, scoreEconomie, type LigneClassement, type TypeClassement } from './classement.ts';
export { detientRelique, regneSur, reliquesSur } from './reliques.ts';
export { appeler, coalitionDe, coalitionSur, flottesDAssaut, lancerAssaut, membreDe, promettre, rejoindreAssaut, retirerPromesse } from './coalition.ts';
export { estPlaneteMere, forceRequise, refusInvasion, troupesDe, valeurBatiments, valeurUnites } from './occupation.ts';
export { allurePour, echeance, flottesReperees, interceptable, pointDArrivee, rendezVous, voitFlotte, type Reperage } from './interception.ts';
export { deserialiser, reprendrePartie, serialiser, VERSION_SAUVEGARDE, type PartieChargee } from './sauvegarde.ts';
export * from './economie.ts';
export { consommation, distance, dureeVol, vitesseFlotte } from './galaxie.ts';
export { Rng } from './aleatoire.ts';
export { HEURE, JOUR, MINUTE, rythmeEco, rythmeFlotte } from './temps.ts';
export { heureLocaleDe } from './bots/emploiDuTemps.ts';
