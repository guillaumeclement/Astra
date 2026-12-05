/**
 * État partagé de l'interface : la vue du serveur, l'horloge de jeu locale, la
 * navigation et les commandes.
 *
 * Le serveur pousse un signal à chaque changement qui concerne le joueur ; on
 * recharge alors l'état. Entre deux rechargements, l'horloge locale fait
 * avancer les ressources et les comptes à rebours.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cleCoord, debitActuel, stockApres, type Coord, type Mission, type Planete, type Rapport, type Res, type Vaisseaux } from '@moteur';
import type { Commande, VueCarte, VueEtat } from '@protocole';
import { api } from './api.ts';

export type Vue =
  | 'apercu'
  | 'batiments'
  | 'recherche'
  | 'chantier'
  | 'defense'
  | 'espionnage'
  | 'flottes'
  | 'envoi'
  | 'portail'
  | 'interception'
  | 'assaut'
  | 'simulateur'
  | 'bourse'
  | 'galaxie'
  | 'classement'
  | 'statistiques'
  | 'messages';

export interface PresetEnvoi {
  cible?: Coord;
  mission?: Mission;
  vaisseaux?: Vaisseaux;
}

/** Simulateur de combat ouvert depuis un rapport d'espionnage (ou vide). */
export interface PresetSimulation {
  cible?: Coord;
  /** « Toto:Planète mère », pour l'en-tête. */
  nom?: string;
  rapport?: Rapport;
}

export interface Toast {
  id: number;
  genre: 'succes' | 'erreur' | 'alerte' | 'info';
  texte: string;
}

interface Occupant {
  planete: number;
  proprietaire: number;
}

interface ContexteJeu {
  etat: VueEtat;
  carte: VueCarte | null;
  connecte: boolean;
  /** Date de jeu actuelle (s), interpolée localement. */
  tJeu: () => number;
  planete: Planete;
  choisirPlanete: (id: number) => void;
  vue: Vue;
  allerA: (v: Vue) => void;
  envoi: PresetEnvoi | null;
  ouvrirEnvoi: (p: PresetEnvoi) => void;
  /** Flotte adverse visée par le formulaire d'interception. */
  proie: number | null;
  ouvrirInterception: (flotte: number) => void;
  /** Coalition visée par le formulaire d'assaut (promesse, lancement, ralliement). */
  assaut: number | null;
  ouvrirAssaut: (coalition: number) => void;
  simulation: PresetSimulation | null;
  ouvrirSimulateur: (p: PresetSimulation) => void;
  /** Cible proposée au formulaire de corruption (depuis la galaxie). */
  cibleCorruption: Coord | null;
  preparerCorruption: (c: Coord) => void;
  systeme: { g: number; s: number } | null;
  voirSysteme: (g: number, s: number) => void;
  fermerSysteme: () => void;
  galaxieAffichee: number;
  afficherGalaxie: (g: number) => void;
  occupant: (c: Coord) => Occupant | null;
  debrisEn: (c: Coord) => number;
  commande: (c: Commande, succes?: string) => Promise<boolean>;
  /** Avance rapide en cours : part du temps déjà rattrapée (0 à 1), sinon null. */
  avance: number | null;
  avancerTemps: (heures: number) => Promise<void>;
  /** Met le jeu en pause, ou le relance. */
  mettreEnPause: (actif: boolean) => Promise<void>;
  recharger: () => void;
  rechargerCarte: () => void;
  toasts: Toast[];
  notifier: (genre: Toast['genre'], texte: string) => void;
}

const Contexte = createContext<ContexteJeu | null>(null);

export function useJeu(): ContexteJeu {
  const c = useContext(Contexte);
  if (!c) throw new Error('useJeu() hors du FournisseurJeu');
  return c;
}

/** Fait se redessiner le composant chaque seconde ; renvoie la date de jeu actuelle. */
export function useHorloge(): number {
  const { tJeu } = useJeu();
  const [, battre] = useState(0);
  useEffect(() => {
    const i = setInterval(() => battre((x) => x + 1), 1000);
    return () => clearInterval(i);
  }, []);
  return tJeu();
}

/**
 * Ressources d'une planète à la date t (le serveur envoie un stock daté et un débit) : le calcul même du moteur.
 * Les crédits sont ceux du trésor, communs à toutes les planètes.
 */
export function stockA(etat: VueEtat, p: Planete, t: number): Res {
  return { ...stockApres(p, t - p.derniereMaj), credits: tresorA(etat, t) };
}

/** Trésor à la date t : celui de la vue, plus les crédits que les planètes ont produits depuis. */
export function tresorA(etat: VueEtat, t: number): number {
  let s = etat.joueur.credits;
  for (const p of etat.planetes) s += stockApres(p, t - p.derniereMaj).credits;
  return s;
}

/** Débit d'une planète à la date t, avec celui du trésor pour les crédits (la somme des planètes). */
export function debitA(etat: VueEtat, p: Planete, t: number): Res {
  let credits = 0;
  for (const q of etat.planetes) credits += Math.max(0, debitActuel({ ...q, stock: stockApres(q, t - q.derniereMaj) }).credits);
  return { ...debitActuel({ ...p, stock: stockApres(p, t - p.derniereMaj) }), credits };
}

export function FournisseurJeu({ children }: { children: ReactNode }) {
  const [etat, setEtat] = useState<VueEtat | null>(null);
  const [carte, setCarte] = useState<VueCarte | null>(null);
  const [connecte, setConnecte] = useState(true);
  const [planeteId, setPlaneteId] = useState<number | null>(null);
  const [vue, setVue] = useState<Vue>('apercu');
  const [envoi, setEnvoi] = useState<PresetEnvoi | null>(null);
  const [proie, setProie] = useState<number | null>(null);
  const [assaut, setAssaut] = useState<number | null>(null);
  const [simulation, setSimulation] = useState<PresetSimulation | null>(null);
  const [cibleCorruption, setCibleCorruption] = useState<Coord | null>(null);
  const [systeme, setSysteme] = useState<{ g: number; s: number } | null>(null);
  const [galaxieAffichee, setGalaxieAffichee] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [avance, setAvance] = useState<number | null>(null);
  const etatRef = useRef<VueEtat | null>(null);
  const recuA = useRef(0);
  const chargement = useRef<{ enCours: boolean; aRefaire: boolean }>({ enCours: false, aRefaire: false });
  const idToast = useRef(0);

  const notifier = useCallback((genre: Toast['genre'], texte: string) => {
    const id = ++idToast.current;
    setToasts((ts) => [...ts.slice(-3), { id, genre, texte }]);
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), genre === 'alerte' ? 9000 : 4500);
  }, []);

  const recharger = useCallback(async () => {
    const c = chargement.current;
    if (c.enCours) {
      c.aRefaire = true;
      return;
    }
    c.enCours = true;
    try {
      do {
        c.aRefaire = false;
        const e = await api.etat();
        recuA.current = performance.now();
        etatRef.current = e;
        setEtat(e);
      } while (c.aRefaire);
    } catch {
      setConnecte(false);
    } finally {
      c.enCours = false;
    }
  }, []);

  const rechargerCarte = useCallback(() => {
    api.carte().then(setCarte, () => undefined);
  }, []);

  useEffect(() => {
    void recharger();
    rechargerCarte();
    const fin = api.flux(
      (s) => {
        setAvance(s.avance ?? null);
        if (s.version !== etatRef.current?.version) void recharger();
        if (s.alerte) {
          notifier('alerte', s.alerte);
          if ('Notification' in window && Notification.permission === 'granted') new Notification('Astra', { body: s.alerte });
        }
      },
      (ok) => {
        setConnecte(ok);
        if (ok) void recharger();
      },
    );
    const i = setInterval(() => void recharger(), 30_000);
    const j = setInterval(rechargerCarte, 60_000);
    return () => {
      fin();
      clearInterval(i);
      clearInterval(j);
    };
  }, [recharger, rechargerCarte, notifier]);

  const tJeu = useCallback(() => {
    const e = etatRef.current;
    // En pause, la date de jeu ne bouge plus.
    return e ? (e.pause ? e.t : e.t + (performance.now() - recuA.current) / 1000) : 0;
  }, []);

  const commande = useCallback(
    async (c: Commande, succes?: string) => {
      try {
        const r = await api.commande(c);
        if (r.ok) {
          if (succes) notifier('succes', succes);
          await recharger();
          return true;
        }
        notifier('erreur', `Impossible : ${r.raison}.`);
      } catch {
        notifier('erreur', 'Le serveur ne répond pas.');
      }
      return false;
    },
    [notifier, recharger],
  );

  const avancerTemps = useCallback(
    async (heures: number) => {
      setAvance(0);
      try {
        const r = await api.avancer(heures);
        if (r.ok) {
          notifier('succes', heures < 1 ? `+${Math.round(heures * 60)} min` : `+${heures.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} h`);
          await recharger();
          rechargerCarte();
        } else notifier('erreur', `Impossible : ${r.raison}.`);
      } catch {
        notifier('erreur', 'Le serveur ne répond pas.');
      } finally {
        setAvance(null);
      }
    },
    [notifier, recharger, rechargerCarte],
  );

  const mettreEnPause = useCallback(
    async (actif: boolean) => {
      try {
        const r = await api.pause(actif);
        if (r.ok) await recharger();
        else notifier('erreur', `Impossible : ${r.raison}.`);
      } catch {
        notifier('erreur', 'Le serveur ne répond pas.');
      }
    },
    [notifier, recharger],
  );

  // Index de la carte : qui occupe quelle position, et où sont les débris.
  const index = useMemo(() => {
    const occupants = new Map<number, Occupant>();
    const debris = new Map<number, number>();
    if (carte) {
      for (const [id, g, s, p, proprietaire] of carte.planetes) occupants.set(cleCoord({ g, s, p }), { planete: id, proprietaire });
      for (const [g, s, p, quantite] of carte.debris) debris.set(cleCoord({ g, s, p }), quantite);
    }
    return { occupants, debris };
  }, [carte]);

  const occupant = useCallback((c: Coord) => index.occupants.get(cleCoord(c)) ?? null, [index]);
  const debrisEn = useCallback((c: Coord) => index.debris.get(cleCoord(c)) ?? 0, [index]);

  const allerA = useCallback((v: Vue) => {
    setVue(v);
    if (v !== 'galaxie') setSysteme(null);
  }, []);

  const valeur = useMemo<ContexteJeu | null>(() => {
    if (!etat) return null;
    const planete = etat.planetes.find((p) => p.id === planeteId) ?? etat.planetes[0];
    return {
      etat,
      carte,
      connecte,
      tJeu,
      planete,
      choisirPlanete: setPlaneteId,
      vue,
      allerA,
      envoi,
      ouvrirEnvoi: (p) => {
        setEnvoi(p);
        setVue('envoi');
      },
      proie,
      ouvrirInterception: (flotte) => {
        setProie(flotte);
        setVue('interception');
      },
      assaut,
      ouvrirAssaut: (coalition) => {
        setAssaut(coalition);
        setVue('assaut');
      },
      simulation,
      ouvrirSimulateur: (p) => {
        setSimulation(p);
        setVue('simulateur');
      },
      cibleCorruption,
      preparerCorruption: (c) => {
        setCibleCorruption(c);
        setSysteme(null);
        setVue('espionnage');
      },
      systeme,
      voirSysteme: (g, s) => {
        setGalaxieAffichee(g);
        setSysteme({ g, s });
        setVue('galaxie');
      },
      fermerSysteme: () => setSysteme(null),
      galaxieAffichee: galaxieAffichee ?? planete.coord.g,
      afficherGalaxie: setGalaxieAffichee,
      occupant,
      debrisEn,
      commande,
      avance,
      avancerTemps,
      mettreEnPause,
      recharger: () => void recharger(),
      rechargerCarte,
      toasts,
      notifier,
    };
  }, [etat, carte, connecte, tJeu, planeteId, vue, allerA, envoi, proie, assaut, simulation, cibleCorruption, systeme, galaxieAffichee, occupant, debrisEn, commande, avance, avancerTemps, mettreEnPause, recharger, rechargerCarte, toasts, notifier]);

  if (!valeur) {
    return (
      <div className="chargement">
        <div className="chargement-astre" />
        <p>{connecte ? 'Connexion à l’univers…' : 'Serveur injoignable. Est-il lancé ?'}</p>
      </div>
    );
  }
  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}
