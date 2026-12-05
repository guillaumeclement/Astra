/**
 * Bourse galactique : un carnet d'ordres par ressource, en crédits.
 *
 * - Vendre : la marchandise quitte la planète dès que l'ordre est posé
 *   (séquestre) ; le vendeur fixe un prix minimal.
 * - Acheter : les crédits (quantité × prix maximal) quittent le trésor dès que
 *   l'ordre est posé ; l'acheteur fixe un prix maximal.
 * - Un nouvel ordre est aussitôt apparié aux meilleurs ordres opposés
 *   compatibles, au prix de l'ordre déjà présent au carnet (puis du plus
 *   ancien au plus récent). Livraison immédiate sur les planètes des ordres,
 *   et au trésor pour les crédits.
 * - Le vendeur reverse une commission : elle retire des crédits de la
 *   circulation et freine l'inflation.
 * - Un ordre non exécuté expire ; son séquestre est rendu.
 *
 * Bots et joueur passent par les mêmes fonctions. Il faut un comptoir
 * commercial sur la planète qui passe l'ordre.
 */
import { BOURSE, ECHANGEABLES, type IdEchangeable } from './contenu.ts';
import type { Resultat } from './commandes.ts';
import { mettreAJour, tresor } from './economie.ts';
import { envoyerMessage } from './monde.ts';
import type { Monde, Ordre } from './types.ts';

/** Ordres ouverts au maximum par joueur. */
const ORDRES_MAX = 20;
const PRIX_MAX = 1_000_000;

export function placerOrdre(
  m: Monde,
  joueurId: number,
  planeteId: number,
  sens: Ordre['sens'],
  ressource: IdEchangeable,
  quantite: number,
  prix: number,
): Resultat {
  purgerBourse(m);
  const p = m.planetes[planeteId];
  if (!p || p.proprietaire !== joueurId || p.occupation) return { ok: false, raison: 'planète invalide' };
  if (p.batiments.comptoir < 1) return { ok: false, raison: 'il faut un comptoir commercial sur cette planète' };
  if (sens !== 'vente' && sens !== 'achat') return { ok: false, raison: 'sens invalide' };
  if (!(ECHANGEABLES as readonly string[]).includes(ressource)) return { ok: false, raison: 'ressource non échangeable' };
  if (!Number.isSafeInteger(quantite) || quantite <= 0) return { ok: false, raison: 'quantité invalide' };
  const prixArrondi = Math.round(prix * 100) / 100;
  if (!(prixArrondi >= 0.01 && prixArrondi <= PRIX_MAX)) return { ok: false, raison: 'prix invalide' };
  const idx = indexDe(m);
  if ((idx.parJoueur.get(joueurId)?.length ?? 0) >= ORDRES_MAX) {
    return { ok: false, raison: `${ORDRES_MAX} ordres ouverts au maximum` };
  }

  mettreAJour(p, m.t);
  if (sens === 'vente') {
    if (p.stock[ressource] < quantite) return { ok: false, raison: 'stock insuffisant' };
    p.stock[ressource] -= quantite;
  } else {
    const montant = quantite * prixArrondi;
    const j = m.joueurs[joueurId];
    if (tresor(m, j) < montant) return { ok: false, raison: 'crédits insuffisants' };
    j.credits -= montant;
  }
  const ordre: Ordre = {
    id: m.bourse.prochainId++,
    joueur: joueurId,
    planete: p.id,
    sens,
    ressource,
    quantite,
    prix: prixArrondi,
    t: m.t,
    expire: m.t + BOURSE.dureeOrdre,
  };
  apparier(m, idx, ordre);
  // Ce qui n'a pas trouvé preneur reste au carnet.
  if (ordre.quantite > 0) inscrire(idx, ordre);
  return { ok: true, id: ordre.id };
}

export function annulerOrdre(m: Monde, joueurId: number, ordreId: number): Resultat {
  purgerBourse(m);
  const idx = indexDe(m);
  const o = idx.parJoueur.get(joueurId)?.find((x) => x.id === ordreId);
  if (!o) return { ok: false, raison: 'ordre introuvable' };
  rendre(m, o);
  rayer(idx, o);
  return { ok: true };
}

/** Rend le séquestre des ordres expirés. */
export function purgerBourse(m: Monde): void {
  // Les ordres sont rangés par ancienneté et ont tous la même durée : le premier expire le premier.
  const premier = m.bourse.ordres[0];
  if (!premier || premier.expire > m.t) return;
  const idx = indexDe(m);
  // Rangés par échéance, les expirés sont en tête du carnet ; sinon (jamais vu), tout le carnet est relu.
  let n = 0;
  if (idx.parEcheance) while (n < idx.source.length && idx.source[n].expire <= m.t) n++;
  const expires = idx.parEcheance ? idx.source.slice(0, n) : idx.source.filter((o) => o.expire <= m.t);
  for (const o of expires) {
    rendre(m, o);
    const j = m.joueurs[o.joueur];
    envoyerMessage(m, j, {
      type: 'info',
      titre: 'Ordre expiré',
      texte: `Votre ordre ${o.sens === 'vente' ? 'de vente' : "d'achat"} de ${o.quantite} ${o.ressource} a expiré ; le séquestre vous a été rendu.`,
    });
  }
  if (!idx.parEcheance) {
    m.bourse.ordres = idx.source.filter((o) => o.expire > m.t); // l'index sera refait
    return;
  }
  for (const o of expires) rayer(idx, o, false);
  idx.source.splice(0, n);
  idx.taille -= n;
}

/** Meilleur prix disponible : la vente la moins chère, ou l'achat le plus offrant. */
export function meilleurPrix(m: Monde, ressource: IdEchangeable, sens: Ordre['sens']): number | null {
  return indexDe(m).cotes[ressource][sens][0]?.prix ?? null;
}

/** Carnet agrégé par prix : les meilleures offres de chaque côté. */
export function carnet(m: Monde, ressource: IdEchangeable, profondeur = 8): { ventes: Niveau[]; achats: Niveau[] } {
  const agreger = (sens: Ordre['sens']): Niveau[] => {
    // Les ordres de ce côté sont déjà rangés du meilleur prix au moins bon.
    const niveaux: Niveau[] = [];
    for (const o of indexDe(m).cotes[ressource][sens]) {
      const dernier = niveaux[niveaux.length - 1];
      if (dernier && dernier.prix === o.prix) dernier.quantite += o.quantite;
      else if (niveaux.length >= profondeur) break;
      else niveaux.push({ prix: o.prix, quantite: o.quantite });
    }
    return niveaux;
  };
  return { ventes: agreger('vente'), achats: agreger('achat') };
}

export interface Niveau {
  prix: number;
  quantite: number;
}

/** Ordres ouverts d'un joueur, du plus ancien au plus récent. Le tableau est celui de l'index : à copier pour le garder. */
export function ordresDe(m: Monde, joueurId: number): readonly Ordre[] {
  return indexDe(m).parJoueur.get(joueurId) ?? AUCUN;
}

/** Un autre joueur que celui-ci a-t-il un ordre ouvert de ce sens sur cette ressource ? */
export function offreDesAutres(m: Monde, ressource: IdEchangeable, sens: Ordre['sens'], joueurId: number): boolean {
  for (const o of indexDe(m).cotes[ressource][sens]) if (o.joueur !== joueurId) return true;
  return false;
}

// ── Index du carnet ─────────────────────────────────────────────────────────
//
// `m.bourse.ordres` reste le carnet : tous les ordres ouverts, du plus ancien au plus récent (c'est lui
// qui est sauvegardé). À 5 000 bots il en compte 15 000, et le relire en entier à chaque ordre passé et à
// chaque réveil de bot prenait 38 % du temps de calcul. L'index le range aussi par joueur et par côté
// (ressource, sens). Il n'est pas sauvegardé : il est tiré du carnet à la première lecture, tenu à jour par
// ce module, et refait si le carnet a été remplacé ailleurs (`m.bourse.ordres = …filter(…)`, partie chargée).

interface Index {
  /** Le carnet dont l'index est tiré, et sa longueur d'alors : s'ils ont changé, l'index est refait. */
  source: Ordre[];
  taille: number;
  /** Ordres de chaque joueur, du plus ancien au plus récent. */
  parJoueur: Map<number, Ordre[]>;
  /** Ordres de chaque côté, du meilleur prix au moins bon (vente : le moins cher ; achat : le plus offrant), puis du plus ancien au plus récent. */
  cotes: Record<IdEchangeable, Record<Ordre['sens'], Ordre[]>>;
  /** Le carnet est rangé par numéro d'ordre et par échéance (toujours, sauf carnet modifié à la main). */
  parNumero: boolean;
  parEcheance: boolean;
}

const INDEX = new WeakMap<Monde, Index>();
const AUCUN: readonly Ordre[] = [];

function indexDe(m: Monde): Index {
  const ordres = m.bourse.ordres;
  let idx = INDEX.get(m);
  if (!idx || idx.source !== ordres || idx.taille !== ordres.length) {
    idx = indexer(ordres);
    INDEX.set(m, idx);
  }
  return idx;
}

function indexer(ordres: Ordre[]): Index {
  const cotes = {} as Index['cotes'];
  for (const r of ECHANGEABLES) cotes[r] = { vente: [], achat: [] };
  const idx: Index = { source: ordres, taille: ordres.length, parJoueur: new Map(), cotes, parNumero: true, parEcheance: true };
  let avant: Ordre | undefined;
  for (const o of ordres) {
    if (avant && avant.id >= o.id) idx.parNumero = false;
    if (avant && avant.expire > o.expire) idx.parEcheance = false;
    avant = o;
    const siens = idx.parJoueur.get(o.joueur);
    if (siens) siens.push(o);
    else idx.parJoueur.set(o.joueur, [o]);
    cotes[o.ressource][o.sens].push(o);
  }
  for (const r of ECHANGEABLES) {
    cotes[r].vente.sort(avantAuCarnet);
    cotes[r].achat.sort(avantAuCarnet);
  }
  return idx;
}

/** Ordre des ordres d'un même côté : le meilleur prix d'abord, puis le plus ancien (négatif si `a` passe avant `b`). */
function avantAuCarnet(a: Ordre, b: Ordre): number {
  return (a.sens === 'vente' ? a.prix - b.prix : b.prix - a.prix) || a.id - b.id;
}

/** Place de `o` dans `liste`, rangée selon `compare` : la sienne s'il y est, sinon celle où l'insérer. */
function place(liste: readonly Ordre[], o: Ordre, compare: (a: Ordre, b: Ordre) => number): number {
  let bas = 0;
  let haut = liste.length;
  while (bas < haut) {
    const milieu = (bas + haut) >> 1;
    if (compare(liste[milieu], o) < 0) bas = milieu + 1;
    else haut = milieu;
  }
  return bas;
}

const parNumero = (a: Ordre, b: Ordre): number => a.id - b.id;

/** Ajoute au carnet et à l'index un ordre qui vient d'être passé (le plus récent de tous). */
function inscrire(idx: Index, o: Ordre): void {
  const dernier = idx.source[idx.source.length - 1];
  if (dernier && dernier.id >= o.id) idx.parNumero = false;
  if (dernier && dernier.expire > o.expire) idx.parEcheance = false;
  idx.source.push(o);
  idx.taille++;
  const siens = idx.parJoueur.get(o.joueur);
  if (siens) siens.push(o);
  else idx.parJoueur.set(o.joueur, [o]);
  const cote = idx.cotes[o.ressource][o.sens];
  cote.splice(place(cote, o, avantAuCarnet), 0, o);
}

/** Retire un ordre de l'index et, sauf si l'appelant s'en charge (`duCarnet` faux), du carnet. */
function rayer(idx: Index, o: Ordre, duCarnet = true): void {
  const siens = idx.parJoueur.get(o.joueur) ?? [];
  const cote = idx.cotes[o.ressource][o.sens];
  const i = place(cote, o, avantAuCarnet);
  const sain = oter(siens, siens.indexOf(o)) && oter(cote, cote[i] === o ? i : cote.indexOf(o));
  if (siens.length === 0) idx.parJoueur.delete(o.joueur);
  if (duCarnet) {
    const k = idx.parNumero ? place(idx.source, o, parNumero) : -1;
    if (oter(idx.source, idx.source[k] === o ? k : idx.source.indexOf(o))) idx.taille--;
  }
  // Un ordre absent de l'index ne devrait pas arriver : l'index sera refait à la prochaine lecture.
  if (!sain) idx.taille = -1;
}

function oter(liste: Ordre[], i: number): boolean {
  if (i < 0) return false;
  liste.splice(i, 1);
  return true;
}

// ── Interne ─────────────────────────────────────────────────────────────────

function apparier(m: Monde, idx: Index, entrant: Ordre): void {
  const vend = entrant.sens === 'vente';
  // Les ordres d'en face, du meilleur prix au moins bon puis du plus ancien au plus récent : dès qu'un prix ne convient plus, aucun des suivants ne convient.
  const face = idx.cotes[entrant.ressource][vend ? 'achat' : 'vente'];
  const epuises: Ordre[] = [];
  for (const o of face) {
    if (entrant.quantite <= 0 || (vend ? o.prix < entrant.prix : o.prix > entrant.prix)) break;
    if (o.joueur === entrant.joueur) continue;
    const q = Math.min(entrant.quantite, o.quantite);
    executer(m, vend ? o : entrant, vend ? entrant : o, q, o.prix);
    entrant.quantite -= q;
    o.quantite -= q;
    if (o.quantite <= 0) epuises.push(o);
  }
  for (const o of epuises) rayer(idx, o);
}

function executer(m: Monde, achat: Ordre, vente: Ordre, q: number, prix: number): void {
  const r = achat.ressource;
  const pA = m.planetes[achat.planete];
  const pV = m.planetes[vente.planete];
  mettreAJour(pA, m.t);
  mettreAJour(pV, m.t);
  // L'acheteur reçoit la marchandise ; il avait réservé q × son prix maximal.
  pA.stock[r] += q;
  m.joueurs[achat.joueur].credits += q * (achat.prix - prix);
  // Le vendeur touche le prix, moins la commission.
  m.joueurs[vente.joueur].credits += q * prix * (1 - BOURSE.commission);

  const b = m.bourse;
  b.reference[r] = b.reference[r] * (1 - BOURSE.lissage) + prix * BOURSE.lissage;
  b.historique[r].unshift({ t: m.t, quantite: q, prix });
  if (b.historique[r].length > BOURSE.historique) b.historique[r].length = BOURSE.historique;
  m.stats.transactions++;
  m.stats.echanges[r].quantite += q;
  m.stats.echanges[r].credits += q * prix;
  m.stats.commissions += q * prix * BOURSE.commission;

  // L'acheteur ne reçoit pas de message (choix du joueur, 4 décembre 2026) : la marchandise est déjà sur sa planète.
  const total = Math.round(q * prix);
  envoyerMessage(m, m.joueurs[vente.joueur], {
    type: 'info',
    titre: 'Vente exécutée',
    texte: `Vous avez vendu ${q} ${r} de ${pV.nom} à ${prix} crédits l'unité ; ${Math.round(total * (1 - BOURSE.commission))} crédits encaissés (commission déduite).`,
  });
}

function rendre(m: Monde, o: Ordre): void {
  const p = m.planetes[o.planete];
  mettreAJour(p, m.t);
  if (o.sens === 'vente') p.stock[o.ressource] += o.quantite;
  else m.joueurs[o.joueur].credits += o.quantite * o.prix;
}
