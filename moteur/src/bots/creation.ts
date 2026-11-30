/**
 * Naissance d'un bot : profil, compétence, emploi du temps et date d'arrivée.
 * Son éventuel abandon n'est pas tiré d'avance : il dépend de ce qu'il vit
 * (voir cycle.ts).
 */
import { borner, type Rng } from '../aleatoire.ts';
import { creerJoueur } from '../monde.ts';
import { JOUR } from '../temps.ts';
import { creerEmploiDuTemps } from './emploiDuTemps.ts';
import { tirerProfil } from './profils.ts';
import type { EtatBot, Joueur, Monde } from '../types.ts';

const SYLLABES = [
  'ka', 'ro', 'vel', 'tan', 'mi', 'dra', 'zu', 'sel', 'nor', 'tha', 'li', 'gar', 've', 'os', 'ul',
  'phe', 'quin', 'rex', 'sto', 'ny', 'bel', 'cor', 'ash', 'ki', 'mor', 'ri', 'ten', 'ix', 'al', 'yo',
];

function nomAleatoire(rng: Rng): string {
  const n = rng.entier(2, 3);
  let s = '';
  for (let i = 0; i < n; i++) s += rng.choisir(SYLLABES);
  return s[0].toUpperCase() + s.slice(1);
}

function nomUnique(rng: Rng, pris: Set<string>): string {
  let nom = nomAleatoire(rng);
  if (pris.has(nom)) {
    let i = 2;
    while (pris.has(`${nom}${i}`)) i++;
    nom = `${nom}${i}`;
  }
  pris.add(nom);
  return nom;
}

/**
 * `arrivee` : date d'arrivée imposée (un nouveau venu qui remplace un bot parti) ;
 * sinon, tirée dans l'étalement des arrivées de l'univers.
 */
export function creerBot(m: Monde, noms: Set<string>, arrivee?: number): Joueur {
  const rng = m.rng.deriver(m.joueurs.length);
  const profil = tirerProfil(rng);
  const competence = borner(rng.normal(0.55, 0.2), 0.1, 1);
  // Beaucoup d'arrivées au début, puis de moins en moins.
  const date = arrivee ?? rng.reel() ** 2 * m.config.etalementArriveesJours * JOUR;
  const bot: EtatBot = {
    profil,
    competence,
    rng,
    ...creerEmploiDuTemps(rng, competence),
    finSession: 0,
    abandon: null,
    inactif: false,
    pertesRecentes: 0,
    majPertes: date,
    derniereEvaluation: date,
    derniereAttaqueSubie: null,
    debrisConnus: [],
    colonisationJusqua: 0,
    hackersHostiles: 0,
    fermes: [],
    fileAbsence: [],
    espionnagesSubis: [],
    adverses: {},
    assaillants: {},
    rivaux: [],
    objectif: null,
  };
  return creerJoueur(m, nomUnique(rng, noms), bot, date);
}
