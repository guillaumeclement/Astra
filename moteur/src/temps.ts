import { RYTHME } from './contenu.ts';

/** Unités de temps du moteur : tout est exprimé en secondes de jeu. */
export const MINUTE = 60;
export const HEURE = 3600;
export const JOUR = 86400;

/** Rythme de l'économie de cet univers : celui de la vitesse ×1 (`RYTHME.eco`) fois sa vitesse. */
export function rythmeEco(config: { vitesseEco: number }): number {
  return RYTHME.eco * config.vitesseEco;
}

/** Rythme des flottes de cet univers : celui de la vitesse ×1 (`RYTHME.flotte`) fois sa vitesse. */
export function rythmeFlotte(config: { vitesseFlotte: number }): number {
  return RYTHME.flotte * config.vitesseFlotte;
}
