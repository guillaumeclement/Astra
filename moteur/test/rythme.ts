import { RYTHME } from '../src/contenu.ts';

/**
 * Vitesses d'un univers au rythme de 1 : productions et durées telles que `contenu.ts` les écrit, quel que soit
 * `RYTHME`. Les scénarios des tests sont écrits pour ce rythme (une mine de base 34 donne 34 par heure).
 */
export const RYTHME_1 = { vitesseEco: 1 / RYTHME.eco, vitesseFlotte: 1 / RYTHME.flotte } as const;
