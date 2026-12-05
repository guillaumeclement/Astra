/** Mise en forme : nombres, durées, dates, coordonnées. */
import { AGENTS, DEFENSES, MISSILES, VAISSEAUX, type Coord, type IdAgent, type IdMissile, type IdUnite, type Mission } from '@moteur';

const formatNombre = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export function nombre(n: number): string {
  return formatNombre.format(Math.floor(n));
}

/** Multiplicateur : 2 → « ×2 », 0,25 → « ×0,25 ». */
export function facteur(x: number): string {
  return `×${x.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`;
}

/** 1 234 → « 1,2 k », 3 400 000 → « 3,4 M ». */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a < 10_000) return nombre(n);
  if (a < 1_000_000) return `${(n / 1000).toLocaleString('fr-FR', { maximumFractionDigits: a < 100_000 ? 1 : 0 })} k`;
  return `${(n / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
}

/** Débit horaire signé : « +1 234/h » ou « −56/h ». */
export function debit(parHeure: number): string {
  return `${parHeure < 0 ? '−' : '+'}${compact(Math.abs(parHeure))}/h`;
}

export function duree(secondes: number): string {
  const s = Math.max(0, Math.ceil(secondes));
  const j = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (j > 0) return `${j} j ${h} h`;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min ${String(sec).padStart(2, '0')} s`;
  return `${sec} s`;
}

/** Durée d'une unité : sous la seconde, en fraction de seconde (« 0,25 s », « 0,004 s ») ; sinon comme `duree`. */
export function dureeUnitaire(secondes: number): string {
  if (secondes >= 1 || secondes <= 0) return duree(secondes);
  return `${secondes.toLocaleString('fr-FR', { maximumSignificantDigits: 2 })} s`;
}

const debutDuJour = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Jour d'une date par rapport à aujourd'hui : rien, « demain », « hier », sinon « jeudi 26 » (en entier : « jeu. » se lisait « jeu »). */
function jourDe(d: Date): string {
  // Arrondi : un jour de changement d'heure dure 23 ou 25 heures.
  const ecart = Math.round((debutDuJour(d) - debutDuJour(new Date())) / 86_400_000);
  if (ecart === 0) return '';
  if (ecart === 1) return 'demain';
  if (ecart === -1) return 'hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' });
}

function heureSeule(d: Date): string {
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Heure réelle d'une date de jeu, précédée du jour si ce n'est pas aujourd'hui : « 23:10:00 », « demain 00:03:06 ». */
export function heure(origineMs: number, t: number): string {
  const d = new Date(origineMs + t * 1000);
  const jour = jourDe(d);
  return jour ? `${jour} ${heureSeule(d)}` : heureSeule(d);
}

/** La même, à placer après un mot : « à 23:10:00 », « demain à 00:03:06 », « jeudi 27 à 08:00:00 ». */
export function aHeure(origineMs: number, t: number): string {
  const d = new Date(origineMs + t * 1000);
  const jour = jourDe(d);
  return jour ? `${jour} à ${heureSeule(d)}` : `à ${heureSeule(d)}`;
}

/** Planète d'un autre joueur, précédée de son nom (« Toto:Planète mère ») : elles s'appellent presque toutes « Planète mère ». */
export function nomPlanete(nom: string, proprietaire: string | null | undefined, moi?: string): string {
  return proprietaire && proprietaire !== moi ? `${proprietaire}:${nom}` : nom;
}

export function coord(c: Coord): string {
  return `[${c.g}:${c.s}:${c.p}]`;
}

export function nomUnite(id: IdUnite | IdAgent | IdMissile): string {
  if (Object.hasOwn(VAISSEAUX, id)) return VAISSEAUX[id as keyof typeof VAISSEAUX].nom;
  if (Object.hasOwn(AGENTS, id)) return AGENTS[id as IdAgent].nom;
  if (Object.hasOwn(MISSILES, id)) return MISSILES[id as IdMissile].nom;
  return DEFENSES[id as keyof typeof DEFENSES].nom;
}

export const NOMS_MISSIONS: Record<Mission, string> = {
  transport: 'Transport',
  stationnement: 'Stationnement',
  espionnage: 'Espionnage',
  attaque: 'Attaque',
  colonisation: 'Colonisation',
  recyclage: 'Recyclage',
  frappe: 'Frappe de missiles',
  interception: 'Interception',
  invasion: 'Invasion',
};
