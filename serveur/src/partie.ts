/**
 * La partie en cours : le monde, son horloge, sa sauvegarde, et les abonnés à
 * prévenir quand quelque chose concerne le joueur.
 *
 * Le temps de jeu suit le temps réel : t = (maintenant - origine) / 1000. Le
 * monde est rattrapé chaque seconde, et avant toute lecture ou commande.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  abandonnerPlanete,
  abriter,
  appeler,
  lancerAssaut,
  promettre,
  rejoindreAssaut,
  retirerPromesse,
  annulerOrdre,
  avancerJusqua,
  classement,
  placerOrdre,
  annulerBatiment,
  annulerRecherche,
  construireBatiment,
  construireUnites,
  corrompre,
  demarrerSuivante,
  creerUnivers,
  dateDeJeu,
  definirAbriParDefaut,
  envoyerFlotte,
  HEURE,
  heureLocaleDe,
  lancerMissiles,
  mettreRechercheEnFile,
  planeteEn,
  rappelerFlotte,
  rappelerReseau,
  rattraper,
  sauterPortail,
  flottesReperees,
  intercepter,
  sortir,
  reglerVitesses,
  reprendrePartie,
  serialiser,
  type ConfigMonde,
  type Evenement,
  type LigneClassement,
  type TypeClassement,
  type Monde,
  type Resultat,
} from '../../moteur/src/index.ts';
import type { Commande, ReponseCommande, Signal } from './protocole.ts';

export interface OptionsPartie {
  fichier: string;
  nouvelle: boolean;
  config: Partial<ConfigMonde>;
  /** Vitesses demandées au lancement : elles remplacent celles d'une partie reprise. */
  vitesses?: { vitesseEco?: number; vitesseFlotte?: number };
}

type Abonne = (s: Signal) => void;

/** Plafond d'une avance rapide : une semaine de jeu (à 2 000 bots et ×8, quelques minutes de calcul). */
export const AVANCE_MAX_HEURES = 168;

export class Partie {
  readonly monde: Monde;
  readonly joueurId: number;
  /** Avance rapide en cours : part du temps déjà rattrapée (0 à 1), sinon null. */
  avance: number | null = null;
  /** Pause : heure réelle (ms) à laquelle l'horloge du jeu s'est arrêtée, sinon null. */
  private pauseDepuis: number | null;
  private origine: number;
  version = 1;
  private readonly fichier: string;
  private readonly abonnes = new Set<Abonne>();
  private menacesConnues = new Set<number>();
  /** Flottes étrangères repérées (suivies, ou vues par un réseau) : leur liste, pour savoir quand elle change. */
  private repereesConnues = '';
  private dernierMessage = 0;
  private readonly cacheClassement = new Map<TypeClassement, { t: number; lignes: LigneClassement[]; rangs: Map<number, number> }>();

  private constructor(monde: Monde, origineMs: number, fichier: string, pauseMs: number | null = null) {
    this.monde = monde;
    this.origine = origineMs;
    this.pauseDepuis = pauseMs;
    this.fichier = fichier;
    const joueur = monde.joueurs.find((j) => !j.estBot);
    if (!joueur) throw new Error('Aucun joueur humain dans cette partie.');
    this.joueurId = joueur.id;
    this.menacesConnues = this.menaces();
    this.dernierMessage = joueur.messages[0]?.id ?? 0;
  }

  static async ouvrir(o: OptionsPartie): Promise<Partie> {
    if (!o.nouvelle && existsSync(o.fichier)) {
      console.log(`Chargement de ${o.fichier}…`);
      const debut = performance.now();
      const partie = await reprendrePartie(readFileSync(o.fichier, 'utf8'));
      console.log(
        `Partie reprise : ${(partie.rattrape / HEURE).toFixed(1)} h de jeu rattrapées ` +
          `en ${((performance.now() - debut) / 1000).toFixed(1)} s.`,
      );
      const { config } = partie.monde;
      const avant = `économie ×${config.vitesseEco}, flottes ×${config.vitesseFlotte}`;
      if (o.vitesses) reglerVitesses(partie.monde, o.vitesses);
      const vitesses = `économie ×${config.vitesseEco}, flottes ×${config.vitesseFlotte}`;
      console.log(vitesses === avant ? `Vitesses : ${vitesses}.` : `Vitesses changées : ${avant} → ${vitesses}.`);
      if (partie.pauseMs !== undefined) console.log('Partie en pause.');
      return new Partie(partie.monde, partie.origineMs, o.fichier, partie.pauseMs ?? null);
    }
    if (existsSync(o.fichier)) {
      // Une nouvelle partie n'écrase jamais l'ancienne : elle est mise de côté.
      const archive = o.fichier.replace(/\.json$/, `-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      renameSync(o.fichier, archive);
      console.log(`Ancienne partie archivée : ${archive}`);
    }
    // Les bots dorment la nuit de l'heure réelle : l'univers retient l'heure locale de sa création.
    const maintenant = Date.now();
    const monde = creerUnivers({ ...o.config, avecJoueur: true, heureDepart: heureLocaleDe(maintenant) });
    console.log(`Nouvel univers : ${monde.config.nbBots} bots, économie ×${monde.config.vitesseEco}, flottes ×${monde.config.vitesseFlotte}.`);
    const partie = new Partie(monde, maintenant, o.fichier);
    partie.sauver();
    return partie;
  }

  /** Fait vivre le monde en continu et le sauvegarde régulièrement. */
  demarrer(): void {
    setInterval(() => this.avancer(), 1000);
    setInterval(() => this.sauver(), 60_000);
  }

  /**
   * Heure réelle (ms) de la date de jeu 0 : `origineMs + t × 1000` donne l'heure réelle de la date t.
   * En pause, celle qu'elle aurait si le jeu reprenait maintenant.
   */
  get origineMs(): number {
    return this.origine + (this.pauseDepuis !== null ? Date.now() - this.pauseDepuis : 0);
  }

  get enPause(): boolean {
    return this.pauseDepuis !== null;
  }

  /** Heure réelle qui compte pour le jeu : figée pendant une pause. */
  private maintenant(): number {
    return this.pauseDepuis ?? Date.now();
  }

  /**
   * Pause : l'horloge du jeu s'arrête (rien ne se produit, ni chez le joueur ni chez les bots), les ordres
   * restent possibles et s'exécutent à la date figée ; une avance rapide fait vivre le monde d'autant, toujours
   * en pause. À la reprise, l'origine avance de la durée de la pause, et l'heure de départ de l'univers aussi :
   * les nuits des bots restent calées sur l'heure réelle. La pause est enregistrée : elle tient après un arrêt
   * du serveur.
   */
  mettreEnPause(actif: boolean): ReponseCommande {
    if (this.avance !== null) return { ok: false, raison: 'avance rapide en cours' };
    if (actif === this.enPause) return { ok: true };
    if (this.pauseDepuis === null) {
      this.pauseDepuis = Date.now();
      this.avancer();
    } else {
      const duree = Date.now() - this.pauseDepuis;
      this.origine += duree;
      const config = this.monde.config;
      if (config.heureDepart !== undefined) config.heureDepart = (((config.heureDepart + duree / (HEURE * 1000)) % 24) + 24) % 24;
      this.pauseDepuis = null;
      this.avancer();
    }
    this.sauver();
    this.signaler();
    return { ok: true };
  }

  /** Amène le monde à l'heure réelle (en pause, à celle de la pause) et prévient les abonnés si le joueur est concerné. */
  avancer(): void {
    // Pendant une avance rapide, c'est elle qui fait avancer le monde, par tranches.
    if (this.avance !== null) return;
    let concerne = false;
    avancerJusqua(this.monde, dateDeJeu(this.origine, this.maintenant()), (ev) => {
      if (!concerne && this.concerne(ev)) concerne = true;
    });
    // Un nouveau message (ordre exécuté en bourse, espionnage subi…) concerne toujours le joueur.
    const dernierMessage = this.monde.joueurs[this.joueurId].messages[0]?.id ?? 0;
    if (dernierMessage !== this.dernierMessage) {
      this.dernierMessage = dernierMessage;
      concerne = true;
    }
    const menaces = this.menaces();
    const nouvelles = [...menaces].filter((id) => !this.menacesConnues.has(id));
    const reperees = this.reperees();
    const changement = nouvelles.length > 0 || menaces.size !== this.menacesConnues.size || reperees !== this.repereesConnues;
    this.menacesConnues = menaces;
    this.repereesConnues = reperees;
    const mission = (id: number) => this.monde.flottes.get(id)?.mission;
    const alerte =
      nouvelles.some((id) => mission(id) === 'frappe') ? 'Missiles en approche !'
      : nouvelles.some((id) => mission(id) === 'attaque' || mission(id) === 'invasion' || mission(id) === 'interception') ? 'Flotte hostile en approche !'
      : undefined;
    if (concerne || changement) this.signaler(alerte);
  }

  /**
   * Avance rapide : le monde vit `heures` de plus d'un coup, comme si la partie
   * avait commencé plus tôt. L'origine recule d'autant, et l'heure de départ de
   * l'univers aussi : les nuits des bots restent calées sur l'heure réelle. Le
   * rattrapage se fait par tranches d'une heure de jeu, en rendant la main au
   * serveur entre deux ; les commandes sont refusées jusqu'à la fin.
   */
  async avancerDe(heures: number): Promise<ReponseCommande> {
    if (!Number.isFinite(heures) || heures <= 0 || heures > AVANCE_MAX_HEURES) return { ok: false, raison: `durée entre 0 et ${AVANCE_MAX_HEURES} h` };
    if (this.avance !== null) return { ok: false, raison: 'avance rapide déjà en cours' };
    this.avancer();
    this.origine -= heures * HEURE * 1000;
    const config = this.monde.config;
    if (config.heureDepart !== undefined) config.heureDepart = (((config.heureDepart - heures) % 24) + 24) % 24;
    this.avance = 0;
    this.signaler();
    let dernierSignal = performance.now();
    try {
      await rattraper(this.monde, dateDeJeu(this.origine, this.maintenant()), {
        tranche: HEURE,
        progression: (fait, aFaire) => {
          this.avance = fait / aFaire;
          if (performance.now() - dernierSignal > 500) {
            dernierSignal = performance.now();
            this.signaler();
          }
        },
      });
    } finally {
      this.avance = null;
    }
    this.cacheClassement.clear();
    this.avancer();
    this.sauver();
    this.signaler();
    return { ok: true };
  }

  commande(c: Commande): ReponseCommande {
    if (this.avance !== null) return { ok: false, raison: 'avance rapide en cours' };
    this.avancer();
    const r = this.executer(c);
    if (r.ok) {
      // Un achat au marché, un transport annulé… peut débloquer une file de construction en attente.
      for (const id of this.monde.joueurs[this.joueurId].planetes) demarrerSuivante(this.monde, this.monde.planetes[id]);
      this.signaler();
    }
    return r.ok ? { ok: true } : { ok: false, raison: r.raison };
  }

  marquerLus(ids: number[] | 'tous'): void {
    for (const msg of this.monde.joueurs[this.joueurId].messages) if (ids === 'tous' || ids.includes(msg.id)) msg.lu = true;
    this.signaler();
  }

  /** Classement mis en cache quelques secondes : le recalculer coûte quelques millisecondes. */
  classement(type: TypeClassement = 'points'): { lignes: LigneClassement[]; rangs: Map<number, number> } {
    let c = this.cacheClassement.get(type);
    if (!c || Math.abs(this.monde.t - c.t) > 10) {
      const lignes = classement(this.monde, type);
      c = { t: this.monde.t, lignes, rangs: new Map(lignes.map((l, i) => [l.joueur.id, i + 1])) };
      this.cacheClassement.set(type, c);
    }
    return c;
  }

  abonner(abonne: Abonne): () => void {
    this.abonnes.add(abonne);
    return () => this.abonnes.delete(abonne);
  }

  sauver(): void {
    const debut = performance.now();
    const texte = serialiser(this.monde, this.origine, Date.now(), this.pauseDepuis ?? undefined);
    mkdirSync(dirname(this.fichier), { recursive: true });
    // Écriture atomique : un arrêt brutal ne laisse jamais un fichier à moitié écrit.
    const temporaire = `${this.fichier}.tmp`;
    writeFileSync(temporaire, texte);
    renameSync(temporaire, this.fichier);
    const duree = performance.now() - debut;
    if (duree > 200) console.log(`Sauvegarde lente : ${duree.toFixed(0)} ms.`);
  }

  // ── Interne ───────────────────────────────────────────────────────────────

  private signaler(alerte?: string): void {
    this.version++;
    const s: Signal = { version: this.version, t: this.monde.t, ...(alerte ? { alerte } : {}), ...(this.avance !== null ? { avance: this.avance } : {}) };
    for (const abonne of this.abonnes) abonne(s);
  }

  /** L'événement touche-t-il le joueur (ses planètes, sa recherche, ses flottes, ou une flotte qui le vise) ? */
  private concerne(ev: Evenement): boolean {
    const m = this.monde;
    switch (ev.type) {
      case 'finBatiment':
      case 'repriseFile':
        return m.planetes[ev.planete]?.proprietaire === this.joueurId;
      case 'finRecherche':
      case 'repriseRecherche':
        return ev.joueur === this.joueurId;
      case 'arriveeFlotte':
      case 'retourFlotte': {
        const f = m.flottes.get(ev.flotte);
        return !!f && (f.proprietaire === this.joueurId || planeteEn(m, f.cible)?.proprietaire === this.joueurId);
      }
      case 'arriveeReseau':
      case 'retourReseau': {
        // Un réseau qui s'installe chez le joueur change la fuite affichée.
        const r = m.reseaux.get(ev.reseau);
        return !!r && (r.proprietaire === this.joueurId || m.planetes[r.cible].proprietaire === this.joueurId);
      }
      case 'rafle': {
        const p = m.planetes[ev.planete];
        return p.proprietaire === this.joueurId || p.infiltres.some((id) => m.reseaux.get(id)?.proprietaire === this.joueurId);
      }
      case 'paie':
        return ev.joueur === this.joueurId;
      case 'apparitionReliques':
        return true;
      case 'finOccupation': {
        const p = m.planetes[ev.planete];
        return p.proprietaire === this.joueurId || p.occupation?.occupant === this.joueurId;
      }
      default:
        return false;
    }
  }

  /** Flottes étrangères en route vers une planète du joueur. */
  private menaces(): Set<number> {
    const ids = new Set<number>();
    for (const f of this.monde.flottes.values()) {
      if (f.proprietaire === this.joueurId || f.enRetour) continue;
      if (planeteEn(this.monde, f.cible)?.proprietaire === this.joueurId) ids.add(f.id);
    }
    return ids;
  }

  private reperees(): string {
    return flottesReperees(this.monde, this.monde.joueurs[this.joueurId])
      .map((x) => `${x.flotte.id}${x.flotte.enRetour ? 'r' : 'a'}`)
      .join(',');
  }

  private executer(c: Commande): Resultat {
    const m = this.monde;
    const j = this.joueurId;
    if (!c || typeof c !== 'object') return { ok: false, raison: 'commande invalide' };
    switch (c.action) {
      case 'batiment':
        return entier(c.planete) ? construireBatiment(m, j, c.planete, c.id) : invalide();
      case 'annulerBatiment':
        if (!entier(c.planete) || (c.index !== undefined && !entier(c.index))) return invalide();
        return annulerBatiment(m, j, c.planete, c.id, c.index);
      case 'recherche':
        return entier(c.planete) ? mettreRechercheEnFile(m, j, c.planete, c.id) : invalide();
      case 'annulerRecherche':
        return c.index === undefined || entier(c.index) ? annulerRecherche(m, j, c.id, c.index) : invalide();
      case 'unites':
        return entier(c.planete) ? construireUnites(m, j, c.planete, c.id, c.nb) : invalide();
      case 'flotte':
        if (!entier(c.planete) || !objet(c.cible) || !objet(c.vaisseaux) || !objet(c.cargaison)) return invalide();
        return envoyerFlotte(m, j, c.planete, c.cible, c.mission, c.vaisseaux, c.cargaison, c.vitesse, c.munitions === true);
      case 'rappel':
        return entier(c.flotte) ? rappelerFlotte(m, j, c.flotte) : invalide();
      case 'sortie':
        return entier(c.planete) ? sortir(m, j, c.planete) : invalide();
      case 'interception':
        return entier(c.planete) && entier(c.flotte) && objet(c.vaisseaux) ? intercepter(m, j, c.planete, c.flotte, c.vaisseaux) : invalide();
      case 'appel':
        return entier(c.cible) ? appeler(m, j, c.cible) : invalide();
      case 'promesse':
        return entier(c.coalition) && entier(c.planete) && objet(c.vaisseaux) ? promettre(m, j, c.coalition, c.planete, c.vaisseaux) : invalide();
      case 'retraitPromesse':
        return entier(c.coalition) ? retirerPromesse(m, j, c.coalition) : invalide();
      case 'assaut':
        if (!entier(c.coalition) || !entier(c.planete) || !objet(c.vaisseaux) || (c.delai !== undefined && typeof c.delai !== 'number')) return invalide();
        return c.delai !== undefined ?
            lancerAssaut(m, j, c.coalition, c.planete, c.vaisseaux, c.delai, c.munitions === true)
          : rejoindreAssaut(m, j, c.coalition, c.planete, c.vaisseaux, c.munitions === true);
      case 'portail':
        if (!entier(c.planete) || !entier(c.destination) || !objet(c.unites) || !objet(c.ressources)) return invalide();
        return sauterPortail(m, j, c.planete, c.destination, c.unites, c.ressources);
      case 'corrompre':
        return entier(c.planete) && objet(c.cible) && entier(c.nb) ? corrompre(m, j, c.planete, c.cible, c.nb) : invalide();
      case 'rappelReseau':
        return entier(c.reseau) ? rappelerReseau(m, j, c.reseau) : invalide();
      case 'abri':
        return entier(c.planete) && objet(c.unites) ? abriter(m, j, c.planete, c.unites, c.versAbri === true) : invalide();
      case 'abriParDefaut':
        return entier(c.planete) ? definirAbriParDefaut(m, j, c.planete, c.valeur === true) : invalide();
      case 'missiles':
        return entier(c.planete) && objet(c.cible) && objet(c.missiles) ? lancerMissiles(m, j, c.planete, c.cible, c.missiles) : invalide();
      case 'ordre':
        if (!entier(c.planete) || !entier(c.quantite) || typeof c.prix !== 'number') return invalide();
        return placerOrdre(m, j, c.planete, c.sens, c.ressource, c.quantite, c.prix);
      case 'annulerOrdre':
        return entier(c.ordre) ? annulerOrdre(m, j, c.ordre) : invalide();
      case 'abandonnerPlanete':
        return entier(c.planete) ? abandonnerPlanete(m, j, c.planete) : invalide();
      case 'renommerPlanete': {
        const p = m.planetes[c.planete];
        if (!entier(c.planete) || !p || p.detruite || p.proprietaire !== j) return { ok: false, raison: 'planète invalide' };
        const nom = typeof c.nom === 'string' ? c.nom.trim().slice(0, 24) : '';
        if (!nom) return { ok: false, raison: 'nom vide' };
        p.nom = nom;
        return { ok: true };
      }
      default:
        return invalide();
    }
  }
}

function entier(x: unknown): x is number {
  return Number.isSafeInteger(x);
}

function objet(x: unknown): x is object {
  return typeof x === 'object' && x !== null;
}

function invalide(): Resultat {
  return { ok: false, raison: 'commande invalide' };
}
