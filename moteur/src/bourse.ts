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
  if (m.bourse.ordres.filter((o) => o.joueur === joueurId).length >= ORDRES_MAX) {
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
  m.bourse.ordres.push(ordre);
  apparier(m, ordre);
  m.bourse.ordres = m.bourse.ordres.filter((o) => o.quantite > 0);
  return { ok: true, id: ordre.id };
}

export function annulerOrdre(m: Monde, joueurId: number, ordreId: number): Resultat {
  purgerBourse(m);
  const o = m.bourse.ordres.find((x) => x.id === ordreId);
  if (!o || o.joueur !== joueurId) return { ok: false, raison: 'ordre introuvable' };
  rendre(m, o);
  m.bourse.ordres = m.bourse.ordres.filter((x) => x !== o);
  return { ok: true };
}

/** Rend le séquestre des ordres expirés. */
export function purgerBourse(m: Monde): void {
  // Les ordres sont rangés par ancienneté et ont tous la même durée : le premier expire le premier.
  const premier = m.bourse.ordres[0];
  if (!premier || premier.expire > m.t) return;
  const expires = m.bourse.ordres.filter((o) => o.expire <= m.t);
  for (const o of expires) {
    rendre(m, o);
    const j = m.joueurs[o.joueur];
    envoyerMessage(m, j, {
      type: 'info',
      titre: 'Ordre expiré',
      texte: `Votre ordre ${o.sens === 'vente' ? 'de vente' : "d'achat"} de ${o.quantite} ${o.ressource} a expiré ; le séquestre vous a été rendu.`,
    });
  }
  m.bourse.ordres = m.bourse.ordres.filter((o) => o.expire > m.t);
}

/** Meilleur prix disponible : la vente la moins chère, ou l'achat le plus offrant. */
export function meilleurPrix(m: Monde, ressource: IdEchangeable, sens: Ordre['sens']): number | null {
  let meilleur: number | null = null;
  for (const o of m.bourse.ordres) {
    if (o.ressource !== ressource || o.sens !== sens) continue;
    if (meilleur === null || (sens === 'vente' ? o.prix < meilleur : o.prix > meilleur)) meilleur = o.prix;
  }
  return meilleur;
}

/** Carnet agrégé par prix : les meilleures offres de chaque côté. */
export function carnet(m: Monde, ressource: IdEchangeable, profondeur = 8): { ventes: Niveau[]; achats: Niveau[] } {
  const agreger = (sens: Ordre['sens']): Niveau[] => {
    const parPrix = new Map<number, number>();
    for (const o of m.bourse.ordres) if (o.ressource === ressource && o.sens === sens) parPrix.set(o.prix, (parPrix.get(o.prix) ?? 0) + o.quantite);
    return [...parPrix.entries()]
      .map(([prix, quantite]) => ({ prix, quantite }))
      .sort((a, b) => (sens === 'vente' ? a.prix - b.prix : b.prix - a.prix))
      .slice(0, profondeur);
  };
  return { ventes: agreger('vente'), achats: agreger('achat') };
}

export interface Niveau {
  prix: number;
  quantite: number;
}

// ── Interne ─────────────────────────────────────────────────────────────────

function apparier(m: Monde, entrant: Ordre): void {
  const vend = entrant.sens === 'vente';
  const candidats = m.bourse.ordres
    .filter(
      (o) =>
        o.ressource === entrant.ressource &&
        o.sens !== entrant.sens &&
        o.joueur !== entrant.joueur &&
        o.quantite > 0 &&
        (vend ? o.prix >= entrant.prix : o.prix <= entrant.prix),
    )
    .sort((a, b) => (vend ? b.prix - a.prix : a.prix - b.prix) || a.id - b.id);
  for (const o of candidats) {
    if (entrant.quantite <= 0) break;
    const q = Math.min(entrant.quantite, o.quantite);
    executer(m, vend ? o : entrant, vend ? entrant : o, q, o.prix);
    entrant.quantite -= q;
    o.quantite -= q;
  }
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

  const total = Math.round(q * prix);
  envoyerMessage(m, m.joueurs[achat.joueur], {
    type: 'info',
    titre: 'Achat exécuté',
    texte: `Vous avez acheté ${q} ${r} à ${prix} crédits l'unité (${total} crédits), livrés sur ${pA.nom}.`,
  });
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
