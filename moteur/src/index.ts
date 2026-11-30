/** API publique du moteur (ce qu'utilisera l'interface du jeu). */
export * from './contenu.ts';
export type * from './types.ts';
export { CONFIG_DEFAUT, creerUnivers } from './univers.ts';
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
  type Resultat,
} from './commandes.ts';
export { dureeInfiltration, espionsPourPlafond, estInstalle, maxReseaux, partsReseaux, periodeEspions, SOLDE_PAR_PERIODE, tauxParEspion } from './espions.ts';
export { cleCoord, coordDeCle, gisementsEn, maxFlottes, maxPlanetes, planeteEn, temperatureEn } from './monde.ts';
export { annulerOrdre, carnet, meilleurPrix, placerOrdre, purgerBourse, type Niveau } from './bourse.ts';
export { simulerCombat, TECHS_COMBAT, type DerouleSimule, type EntreeSimulation, type LigneSimulee, type ResultatSimulation, type TechCombat } from './simulateur.ts';
export type { EffectifCombat, EtapeCombat } from './combat.ts';
export { CIVILS, classement, inactifVisible, pointsApprox, protegeDe, scoreEconomie, type LigneClassement, type TypeClassement } from './classement.ts';
export { detientRelique, reliquesSur } from './reliques.ts';
export { deserialiser, reprendrePartie, serialiser, VERSION_SAUVEGARDE, type PartieChargee } from './sauvegarde.ts';
export * from './economie.ts';
export { consommation, distance, dureeVol, vitesseFlotte } from './galaxie.ts';
export { Rng } from './aleatoire.ts';
export { HEURE, JOUR, MINUTE } from './temps.ts';
export { heureLocaleDe } from './bots/emploiDuTemps.ts';
