/**
 * Boucle de simulation : on dépile les événements dans l'ordre chronologique.
 *
 * Il n'y a pas de « tick » : entre deux événements, rien n'est calculé. Avancer
 * d'une heure ou d'un mois coûte la même chose par événement. C'est ce qui rend
 * le rattrapage au chargement quasi instantané.
 */
import { demarrerRechercheSuivante, demarrerSuivante } from './commandes.ts';
import { BATIMENTS, RECHERCHES } from './contenu.ts';
import { coutNiveau, mettreAJour, recalculer, total } from './economie.ts';
import { arriveeReseau, paie, rafle, retourReseau } from './espions.ts';
import { traiterArrivee, traiterRetour } from './flottes.ts';
import { installerPlanetePrincipale, planeteEn, planifier } from './monde.ts';
import { penser } from './bots/ia.ts';
import { abandonner, veutAbandonner } from './bots/cycle.ts';
import { supprimerJoueur } from './suppression.ts';
import { conclureOccupation } from './occupation.ts';
import { apparitionReliques } from './reliques.ts';
import { prochainReveil } from './bots/emploiDuTemps.ts';
import { HEURE, MINUTE } from './temps.ts';
import type { Evenement, Monde } from './types.ts';

/**
 * Traite tous les événements jusqu'à `tFin` inclus. Renvoie le nombre d'événements traités.
 * `observer` est appelé juste avant chaque événement (le serveur s'en sert pour savoir ce qui concerne le joueur).
 */
export function avancerJusqua(m: Monde, tFin: number, observer?: (ev: Evenement) => void): number {
  let n = 0;
  for (;;) {
    const ev = m.file.prochain();
    if (ev === undefined || ev.t > tFin) break;
    m.file.retirer();
    m.t = ev.t;
    observer?.(ev);
    traiter(m, ev);
    n++;
  }
  m.stats.evenements += n;
  if (tFin > m.t) m.t = tFin;
  return n;
}

export interface OptionsRattrapage {
  /** Durée de jeu traitée entre deux pauses (s). */
  tranche?: number;
  /** Appelée après chaque tranche : temps rattrapé / temps à rattraper. */
  progression?: (fait: number, aFaire: number) => void;
}

/**
 * Rattrapage du temps écoulé hors ligne, par tranches. Entre deux tranches, on
 * rend la main (écran de chargement, interface réactive). Le résultat est
 * identique à un `avancerJusqua` d'un seul bloc.
 */
export async function rattraper(m: Monde, tCible: number, options: OptionsRattrapage = {}): Promise<void> {
  const depart = m.t;
  const tranche = options.tranche ?? 6 * HEURE;
  while (m.t < tCible) {
    avancerJusqua(m, Math.min(tCible, m.t + tranche));
    options.progression?.(m.t - depart, tCible - depart);
    await new Promise<void>((fin) => setTimeout(fin, 0));
  }
}

/** Date de jeu correspondant à l'heure réelle, pour un univers créé à `origineMs`. */
export function dateDeJeu(origineMs: number, maintenantMs: number = Date.now()): number {
  return Math.max(0, (maintenantMs - origineMs) / 1000);
}

function traiter(m: Monde, ev: Evenement): void {
  switch (ev.type) {
    case 'finBatiment': {
      const p = m.planetes[ev.planete];
      const c = p.construction;
      if (!c || c.fin !== ev.t) return; // événement caduc
      mettreAJour(p, ev.t); // produire au débit actuel jusqu'ici, avant de le changer
      p.batiments[c.batiment] = c.niveau;
      p.construction = null;
      m.joueurs[p.proprietaire].pointsInvestis += total(coutNiveau(BATIMENTS[c.batiment], c.niveau)) / 1000;
      recalculer(m, p);
      m.stats.batiments++;
      demarrerSuivante(m, p); // la file de construction continue
      return;
    }

    case 'repriseFile': {
      const p = m.planetes[ev.planete];
      if (p.repriseFile !== ev.t) return; // tentative caduque
      p.repriseFile = null;
      demarrerSuivante(m, p);
      return;
    }

    case 'finRecherche': {
      const j = m.joueurs[ev.joueur];
      const r = j.recherche;
      if (!r || r.fin !== ev.t) return;
      if (r.id === 'energie') {
        // Le rendement des centrales à fusion change : on solde la production d'avant, puis on recalcule.
        for (const id of j.planetes) mettreAJour(m.planetes[id], ev.t);
      }
      j.recherches[r.id] = r.niveau;
      j.recherche = null;
      j.pointsInvestis += total(coutNiveau(RECHERCHES[r.id], r.niveau)) / 1000;
      if (r.id === 'energie' || r.id === 'fissionControlee') {
        for (const id of j.planetes) {
          mettreAJour(m.planetes[id], ev.t); // produire à l'ancien débit jusqu'ici
          recalculer(m, m.planetes[id]);
        }
      }
      m.stats.recherches++;
      demarrerRechercheSuivante(m, j); // la file de recherche continue
      return;
    }

    case 'repriseRecherche': {
      const j = m.joueurs[ev.joueur];
      if (j.repriseRecherche !== ev.t) return; // tentative caduque
      j.repriseRecherche = null;
      demarrerRechercheSuivante(m, j);
      return;
    }

    case 'arriveeFlotte': {
      const f = m.flottes.get(ev.flotte);
      if (!f || f.enRetour || f.arrivee !== ev.t) return;
      traiterArrivee(m, f);
      // Une livraison peut débloquer une file de construction ou de recherche en attente de ressources.
      const cible = planeteEn(m, f.cible);
      if (cible) {
        demarrerSuivante(m, cible);
        demarrerRechercheSuivante(m, m.joueurs[cible.proprietaire]);
      }
      return;
    }

    case 'retourFlotte': {
      const f = m.flottes.get(ev.flotte);
      if (!f || !f.enRetour || f.retour !== ev.t) return;
      traiterRetour(m, f);
      demarrerSuivante(m, m.planetes[f.origine]);
      return;
    }

    case 'arriveeReseau': {
      const r = m.reseaux.get(ev.reseau);
      if (!r || r.retour !== null || r.arrivee !== ev.t) return; // rappelé en route, ou démantelé
      arriveeReseau(m, r);
      return;
    }

    case 'retourReseau': {
      const r = m.reseaux.get(ev.reseau);
      if (!r || r.retour !== ev.t) return;
      retourReseau(m, r);
      return;
    }

    case 'rafle': {
      const p = m.planetes[ev.planete];
      if (p.prochaineRafle !== ev.t) return;
      rafle(m, p);
      return;
    }

    case 'paie': {
      const j = m.joueurs[ev.joueur];
      if (j.prochainePaie !== ev.t) return;
      paie(m, j);
      return;
    }

    case 'arriveeJoueur': {
      const j = m.joueurs[ev.joueur];
      if (!installerPlanetePrincipale(m, j)) return; // univers plein
      if (j.bot) {
        j.bot.derniereEvaluation = m.t;
        j.bot.finSession = m.t + j.bot.rng.entre(15, 45) * MINUTE;
        planifier(m, { t: m.t, type: 'reveilBot', joueur: j.id });
      }
      return;
    }

    case 'suppressionJoueur':
      supprimerJoueur(m, m.joueurs[ev.joueur]);
      return;

    case 'finOccupation': {
      const p = m.planetes[ev.planete];
      if (!p.occupation || p.occupation.fin !== ev.t) return; // occupation brisée entre-temps
      conclureOccupation(m, p);
      return;
    }

    case 'apparitionReliques':
      apparitionReliques(m, ev.reliques);
      return;

    case 'reveilBot': {
      const j = m.joueurs[ev.joueur];
      const bot = j.bot;
      if (!bot || bot.inactif) return;
      if (veutAbandonner(m, j)) {
        // Le bot arrête de jouer : ses planètes restent, figées, et deviennent des cibles, jusqu'à son retrait.
        abandonner(m, j);
        return;
      }
      let prochain = prochainReveil(bot, m.t, m.config.heureDepart ?? 0);
      const rapportsAttendus = penser(m, j, prochain - m.t > 4 * HEURE);
      if (rapportsAttendus !== null && prochain > rapportsAttendus + 10 * MINUTE) {
        // Il reste connecté le temps que ses sondes arrivent, puis lit ses rapports.
        prochain = rapportsAttendus + bot.rng.entre(1, 6) * MINUTE;
        bot.finSession = prochain + 5 * MINUTE;
      }
      planifier(m, { t: prochain, type: 'reveilBot', joueur: j.id });
      return;
    }
  }
}
