/**
 * Emploi du temps des bots : ils jouent comme des humains, par sessions.
 *
 * Un bot se connecte quelques fois par jour, joue quelques minutes (plusieurs
 * réveils rapprochés), puis s'absente. Il dort la nuit, selon son fuseau.
 * Effets : la charge de calcul est étalée, et le monde devient crédible. On
 * peut surprendre un joueur endormi, et les plus sérieux mettent leur flotte à
 * l'abri avant de se coucher.
 *
 * La nuit est celle de l'heure réelle : `heureDepart` est l'heure locale à la
 * création de l'univers (0, minuit, pour les simulations). Pendant les
 * `EVEIL_DEPART` premières heures de l'univers, personne ne dort.
 */
import { borner, type Rng } from '../aleatoire.ts';
import { HEURE, MINUTE } from '../temps.ts';
import type { EtatBot } from '../types.ts';

export interface EmploiDuTemps {
  decalage: number;
  coucher: number;
  dureeSommeil: number;
  sessionsParJour: number;
}

export function creerEmploiDuTemps(rng: Rng, competence: number): EmploiDuTemps {
  const memeFuseau = rng.chance(0.85);
  return {
    decalage: Math.round((memeFuseau ? rng.normal(0, 0.7) : rng.entre(-12, 12)) * HEURE),
    coucher: borner(rng.normal(23.5, 1.2), 20.5, 27) % 24,
    dureeSommeil: borner(rng.normal(7.5, 1), 5, 10),
    // Les bons joueurs se connectent plus souvent.
    sessionsParJour: borner(Math.round((2 + competence * 10) * rng.entre(0.6, 1.3)), 2, 16),
  };
}

/** Au lancement d'un univers, les bots ne dorment pas : ils jouent ses premières heures. */
export const EVEIL_DEPART = 6 * HEURE;

/** Heure locale de la machine (0 à 24) à cette date, en millisecondes depuis l'époque Unix. */
export function heureLocaleDe(ms: number): number {
  const d = new Date(ms);
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

function heureLocale(bot: EtatBot, t: number, heureDepart: number): number {
  return ((((t + bot.decalage) / HEURE + heureDepart) % 24) + 24) % 24;
}

/** Heures écoulées depuis le coucher (modulo 24). */
function depuisCoucher(bot: EtatBot, t: number, heureDepart: number): number {
  return (heureLocale(bot, t, heureDepart) - bot.coucher + 24) % 24;
}

export function dort(bot: EtatBot, t: number, heureDepart = 0): boolean {
  if (t < EVEIL_DEPART) return false;
  return depuisCoucher(bot, t, heureDepart) < bot.dureeSommeil;
}

/**
 * Date du prochain réveil du bot. Pendant une session : dans quelques minutes.
 * Sinon : une nouvelle session, tirée au hasard et repoussée après le sommeil
 * si elle tombe la nuit.
 */
export function prochainReveil(bot: EtatBot, t: number, heureDepart = 0): number {
  const rng = bot.rng;
  if (t < bot.finSession) {
    const suivant = t + rng.entre(4, 14) * MINUTE;
    if (suivant < bot.finSession) return suivant;
  }
  const heuresEveillees = 24 - bot.dureeSommeil;
  let debut = t + Math.max(10 * MINUTE, rng.exponentielle((heuresEveillees * HEURE) / bot.sessionsParJour));
  if (dort(bot, debut, heureDepart)) {
    debut += (bot.dureeSommeil - depuisCoucher(bot, debut, heureDepart)) * HEURE + rng.entre(0, 90) * MINUTE;
  }
  bot.finSession = debut + rng.entre(5, 35) * MINUTE;
  return debut;
}
