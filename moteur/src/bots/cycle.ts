/**
 * Cycle de vie des bots : découragement, abandon, remplacement.
 *
 * Personne n'est condamné d'avance. À chaque réveil, un bot se demande s'il
 * continue : sa probabilité d'abandonner dépend de sa compétence (un bon joueur
 * tient plus longtemps) et de son découragement, c'est-à-dire des pertes
 * nettes qu'il vient de subir au regard de sa production (jusqu'à 2 fois plus
 * vite). Un bot qui abandonne est
 * aussitôt remplacé par un nouveau venu, pour garder `nbBots` bots en jeu ;
 * lui reste dans l'univers, inactif, jusqu'à son retrait (voir REGLES).
 */
import { PILLABLES, REGLES, VALEUR } from '../contenu.ts';
import { debitActuel } from '../economie.ts';
import { planifier } from '../monde.ts';
import { HEURE, JOUR } from '../temps.ts';
import { creerBot } from './creation.ts';
import type { EtatBot, Joueur, Monde } from '../types.ts';

/**
 * Durée de jeu moyenne d'un bot sans déboires : 60 jours, plus 300 jours × sa
 * compétence. Avec 30 + 150 jours, 30 % des joueurs présents étaient inactifs
 * au bout de 90 jours à ×8 ; on en compte environ 19 % désormais.
 */
const VIE_MIN = 60 * JOUR;
const VIE_PAR_COMPETENCE = 300 * JOUR;
/** Les pertes s'effacent de moitié en 3 jours. */
const DEMI_VIE_PERTES = 3 * JOUR;
/**
 * Découragé au maximum (pertes nettes égales à JOURS_REFERENCE jours de
 * production), un bot abandonne 1 + DECOURAGEMENT fois plus vite. Plus fort
 * (1 jour, ×4), les bots pillés tournaient trop vite : chaque place changeait
 * de main 1,8 fois en 90 jours.
 */
const JOURS_REFERENCE = 2;
const DECOURAGEMENT = 1;
/** Un remplaçant arrive dans l'heure qui suit, au plus tard une demi-journée après. */
const DELAI_REMPLACANT: readonly [number, number] = [1 * HEURE, 12 * HEURE];

function pertesA(bot: EtatBot, t: number): number {
  return bot.pertesRecentes * 2 ** (-(t - bot.majPertes) / DEMI_VIE_PERTES);
}

/**
 * Bilan récent du bot : `v` positif pour ce qu'il perd (valeur pillée, unités
 * détruites), négatif pour ce qu'il gagne (butin, crédits piratés). Un raideur
 * qui perd des vaisseaux mais rapporte un gros butin n'est pas découragé.
 */
export function noterPertes(bot: EtatBot, t: number, v: number): void {
  bot.pertesRecentes = pertesA(bot, t) + v;
  bot.majPertes = t;
}

/** Découragement, de 0 à 1 : pertes nettes récentes rapportées à `JOURS_REFERENCE` jours de production. */
export function decouragement(m: Monde, j: Joueur): number {
  if (!j.bot) return 0;
  let reference = 0;
  for (const id of j.planetes) {
    const d = debitActuel(m.planetes[id]);
    for (const r of PILLABLES) reference += Math.max(0, d[r]) * VALEUR[r];
  }
  reference *= JOURS_REFERENCE * JOUR;
  return reference > 0 ? Math.min(1, Math.max(0, pertesA(j.bot, m.t)) / reference) : 0;
}

/** Tirage au réveil, selon le temps écoulé depuis le précédent : le bot arrête-t-il de jouer ? */
export function veutAbandonner(m: Monde, j: Joueur): boolean {
  const bot = j.bot!;
  const dt = m.t - bot.derniereEvaluation;
  bot.derniereEvaluation = m.t;
  if (dt <= 0) return false;
  const taux = (1 + DECOURAGEMENT * decouragement(m, j)) / (VIE_MIN + VIE_PAR_COMPETENCE * bot.competence);
  return bot.rng.reel() < 1 - Math.exp(-taux * dt);
}

/**
 * Le bot arrête de jouer : signalé inactif au bout de `delaiInactifVisible`,
 * retiré au bout de `delaiSuppressionInactif`. Un nouveau venu le remplace.
 */
export function abandonner(m: Monde, j: Joueur): void {
  j.bot!.inactif = true;
  j.bot!.abandon = m.t;
  m.stats.abandons++;
  planifier(m, { t: m.t + REGLES.delaiSuppressionInactif, type: 'suppressionJoueur', joueur: j.id });
  maintenirPopulation(m);
}

/** Garde `nbBots` bots en jeu (arrivés ou en route) : il en arrive de nouveaux dans les heures qui suivent. */
export function maintenirPopulation(m: Monde): void {
  let enJeu = 0;
  for (const j of m.joueurs) if (j.bot && !j.bot.inactif) enJeu++;
  if (enJeu >= m.config.nbBots) return;
  const noms = new Set(m.joueurs.map((j) => j.nom));
  for (let i = enJeu; i < m.config.nbBots; i++) {
    const arrivee = m.t + DELAI_REMPLACANT[0] + m.rng.reel() * (DELAI_REMPLACANT[1] - DELAI_REMPLACANT[0]);
    const bot = creerBot(m, noms, arrivee);
    planifier(m, { t: arrivee, type: 'arriveeJoueur', joueur: bot.id });
  }
}
