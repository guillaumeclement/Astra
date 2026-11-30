/**
 * Espions : réseaux de corruption, contre-espionnage et solde (règles et
 * constantes : `ESPIONS` dans contenu.ts).
 *
 * Calcul paresseux, comme le reste : un réseau actif ne coûte rien entre deux
 * événements. Le détournement est compté à chaque changement (arrivée ou
 * départ d'un réseau, capture, désertion) et à chaque rafle, au débit de
 * production du moment ; il est alors prélevé dans le stock de la cible et
 * livré à la planète d'origine, contre pots-de-vin.
 */
import { rythmeEco, rythmeFlotte } from './temps.ts';
import { AGENTS_SALARIES, ESPIONS, PILLABLES, res } from './contenu.ts';
import { crediter, debitActuel, debiter, mettreAJour, tresor, valeur } from './economie.ts';
import { distance, dureeVol } from './galaxie.ts';
import { noterPertes } from './bots/cycle.ts';
import { envoyerMessage, planifier } from './monde.ts';
import type { Coord, Joueur, Monde, Planete, Reseau } from './types.ts';

/** Part de la production qu'un espion du joueur détourne. */
export function tauxParEspion(j: Pick<Joueur, 'recherches'>): number {
  return ESPIONS.tauxParEspion * (1 + ESPIONS.bonusParNiveau * j.recherches.espionnage);
}

/** Réseaux simultanés que les profils offensifs s'autorisent : leur niveau d'Espionnage (le jeu ne limite plus leur nombre). */
export function maxReseaux(j: Pick<Joueur, 'recherches'>): number {
  return j.recherches.espionnage;
}

/** Espions qu'il faut pour atteindre le plafond de détournement d'une planète. */
export function espionsPourPlafond(j: Pick<Joueur, 'recherches'>): number {
  return Math.ceil(ESPIONS.plafondParPlanete / tauxParEspion(j));
}

/** Durée du trajet d'un réseau (aller ou retour). Seule la vitesse de l'univers compte : l'interface peut l'appeler. */
export function dureeInfiltration(m: { config: { vitesseFlotte: number } }, a: Coord, b: Coord): number {
  return dureeVol(distance(a, b), ESPIONS.vitesse, 1, rythmeFlotte(m.config));
}

/** Intervalle entre deux rafles, et entre deux soldes (temps de jeu). */
export function periodeEspions(m: { config: { vitesseEco: number } }): number {
  return ESPIONS.periode / rythmeEco(m.config);
}

/** Solde d'un espion pour une période, en crédits (la vitesse s'annule : plus de production, mais des périodes plus courtes). */
export const SOLDE_PAR_PERIODE = (ESPIONS.solde * ESPIONS.periode) / 3600;

/** Le réseau est installé sur sa cible (arrivé, pas rappelé). */
export function estInstalle(m: Monde, r: Reseau): boolean {
  return r.retour === null && m.planetes[r.cible].infiltres.includes(r.id);
}

/** Part détournée par chaque réseau installé sur la planète, plafond appliqué. */
export function partsReseaux(m: Monde, p: Planete): { r: Reseau; taux: number }[] {
  const parts = p.infiltres.map((id) => {
    const r = m.reseaux.get(id)!;
    return { r, taux: r.espions * tauxParEspion(m.joueurs[r.proprietaire]) };
  });
  const total = parts.reduce((s, x) => s + x.taux, 0);
  if (total > ESPIONS.plafondParPlanete) for (const x of parts) x.taux *= ESPIONS.plafondParPlanete / total;
  return parts;
}

function majFuite(m: Monde, p: Planete): void {
  p.fuite = partsReseaux(m, p).reduce((s, x) => s + x.taux, 0);
}

/**
 * Compte le détournement de chaque réseau installé jusqu'à maintenant : la
 * part de la production depuis son dernier compte, prise dans le stock de la
 * cible (dans la limite de ce qu'il contient) et livrée à l'origine ; le
 * trésor du joueur paie les pots-de-vin. Faute de crédits, seule la part payée
 * est livrée.
 */
function comptabiliser(m: Monde, p: Planete): void {
  if (p.infiltres.length === 0) return;
  mettreAJour(p, m.t);
  const debit = debitActuel(p);
  const parts = partsReseaux(m, p);
  const demandes = parts.map(({ r, taux }) => {
    const dt = Math.max(0, m.t - r.derniereMaj);
    r.derniereMaj = m.t;
    const d = res();
    for (const k of PILLABLES) d[k] = Math.max(0, debit[k]) * dt * taux;
    return d;
  });
  for (const k of PILLABLES) {
    const voulu = demandes.reduce((s, d) => s + d[k], 0);
    // (voulu > 0 : un stock à -1e-13 après arrondi ne doit pas donner 0 / 0.)
    if (voulu > 0 && voulu > p.stock[k]) for (const d of demandes) d[k] *= Math.max(0, p.stock[k]) / voulu;
  }
  const jd = m.joueurs[p.proprietaire];
  parts.forEach(({ r }, i) => {
    const vol = demandes[i];
    const du = valeur(vol) * ESPIONS.potsDeVin;
    if (!(du > 0)) return;
    const o = m.planetes[r.origine];
    const ja = m.joueurs[r.proprietaire];
    mettreAJour(o, m.t);
    const paye = Math.min(du, Math.max(0, tresor(m, ja)));
    const part = paye / du;
    for (const k of PILLABLES) vol[k] *= part;
    ja.credits -= paye;
    debiter(p.stock, vol);
    crediter(o.stock, vol);
    crediter(r.butin, vol);
    r.potsDeVin += paye;
    const v = valeur(vol);
    ja.bilan.corrompu += v;
    jd.bilan.corruptionSubie += v;
    if (ja.bot) noterPertes(ja.bot, m.t, paye - v);
    if (jd.bot) noterPertes(jd.bot, m.t, v);
    m.stats.corruption += v;
    m.stats.potsDeVin += paye;
  });
}

function planifierRafle(m: Monde, p: Planete): void {
  if (p.infiltres.length === 0) {
    p.prochaineRafle = null;
    return;
  }
  p.prochaineRafle = m.t + periodeEspions(m);
  planifier(m, { t: p.prochaineRafle, type: 'rafle', planete: p.id });
}

/** La solde est due tant que le joueur a des espions (ou en forme). */
export function programmerPaie(m: Monde, j: Joueur): void {
  if (j.prochainePaie !== null) return;
  j.prochainePaie = m.t + periodeEspions(m);
  planifier(m, { t: j.prochainePaie, type: 'paie', joueur: j.id });
}

/** Retire le réseau de sa cible (après avoir compté son détournement). */
export function quitterCible(m: Monde, r: Reseau): void {
  const p = m.planetes[r.cible];
  if (!p.infiltres.includes(r.id)) return;
  comptabiliser(m, p);
  p.infiltres = p.infiltres.filter((id) => id !== r.id);
  majFuite(m, p);
  if (p.infiltres.length === 0) p.prochaineRafle = null;
}

/** Le réseau disparaît : rentré, tous ses espions perdus, ou son propriétaire retiré de l'univers. */
export function dissoudreReseau(m: Monde, r: Reseau): void {
  quitterCible(m, r);
  m.reseaux.delete(r.id);
  const j = m.joueurs[r.proprietaire];
  j.reseaux = j.reseaux.filter((id) => id !== r.id);
}

/** La planète va disparaître : les réseaux qui y sont installés rentrent, ceux en route font demi-tour. */
export function evacuerReseaux(m: Monde, p: Planete): void {
  for (const r of m.reseaux.values()) {
    if (r.cible !== p.id || r.retour !== null) continue;
    if (p.infiltres.includes(r.id)) {
      quitterCible(m, r);
      r.retour = m.t + (r.arrivee - r.depart);
    } else r.retour = m.t + (m.t - r.depart);
    planifier(m, { t: r.retour, type: 'retourReseau', reseau: r.id });
  }
}

/** Retire `n` espions d'un réseau (capture, désertion), en comptant d'abord ce qu'il a détourné. */
function perdreEspions(m: Monde, r: Reseau, n: number): void {
  if (n <= 0) return;
  const installe = estInstalle(m, r);
  if (installe) comptabiliser(m, m.planetes[r.cible]);
  r.espions -= n;
  r.pertes += n;
  if (r.espions <= 0) dissoudreReseau(m, r);
  else if (installe) majFuite(m, m.planetes[r.cible]);
}

/** 2,3 → 2, ou 3 avec 30 % de chances (générateur du monde : résultat reproductible). */
function arrondiAleatoire(x: number, m: Monde): number {
  const entier = Math.floor(x);
  return x - entier > 1e-9 && m.rng.reel() < x - entier ? entier + 1 : entier;
}

const lieu = (p: Planete): string => `${p.nom} [${p.coord.g}:${p.coord.s}:${p.coord.p}]`;
const espions = (n: number): string => `${n} espion${n > 1 ? 's' : ''}`;

// ── Événements ──────────────────────────────────────────────────────────────

export function arriveeReseau(m: Monde, r: Reseau): void {
  const p = m.planetes[r.cible];
  comptabiliser(m, p); // les réseaux déjà en place ont détourné jusqu'ici, à l'ancien partage
  r.derniereMaj = m.t;
  p.infiltres.push(r.id);
  majFuite(m, p);
  if (p.prochaineRafle === null) planifierRafle(m, p);
  envoyerMessage(m, m.joueurs[r.proprietaire], { type: 'info', titre: 'Réseau installé', texte: `${espions(r.espions)} infiltrés sur ${lieu(p)}.` });
}

export function retourReseau(m: Monde, r: Reseau): void {
  const o = m.planetes[r.origine];
  mettreAJour(o, m.t);
  o.agents.espion = (o.agents.espion ?? 0) + r.espions;
  dissoudreReseau(m, r);
}

/**
 * Rafle du contre-espionnage : le détournement est compté, puis chaque réseau
 * perd la part `prise × C / (C + S)` de ses espions (voir ESPIONS). La victime
 * apprend qui les a envoyés.
 */
export function rafle(m: Monde, p: Planete): void {
  comptabiliser(m, p);
  const jd = m.joueurs[p.proprietaire];
  const force = (n: number, j: Joueur): number => n * (1 + ESPIONS.bonusParNiveau * j.recherches.espionnage);
  const contre = force(p.agents.contreEspion ?? 0, jd);
  if (contre > 0) {
    const reseaux = p.infiltres.map((id) => m.reseaux.get(id)!);
    const infiltres = reseaux.reduce((s, r) => s + force(r.espions, m.joueurs[r.proprietaire]), 0);
    const part = (ESPIONS.prise * contre) / (contre + infiltres);
    for (const r of reseaux) {
      const pris = Math.min(r.espions, arrondiAleatoire(r.espions * part, m));
      if (pris === 0) continue;
      const ja = m.joueurs[r.proprietaire];
      m.stats.espionsPris += pris;
      envoyerMessage(m, jd, { type: 'info', titre: 'Rafle', texte: `${espions(pris)} de ${ja.nom} arrêtés sur ${lieu(p)}.` });
      const reste = r.espions - pris;
      envoyerMessage(m, ja, {
        type: 'info',
        titre: reste > 0 ? 'Espions arrêtés' : 'Réseau démantelé',
        texte: `${espions(pris)} arrêtés sur ${lieu(p)}${reste > 0 ? ` · ${reste} restants` : ''}.`,
      });
      perdreEspions(m, r, pris);
    }
  }
  majFuite(m, p);
  planifierRafle(m, p);
}

/** Espions et contre-espions présents sur la planète. */
function salariesChezEux(p: Planete): number {
  return AGENTS_SALARIES.reduce((s, id) => s + (p.agents[id] ?? 0), 0);
}

/**
 * Solde de la période, payée par le trésor : les espions et contre-espions de
 * toutes les planètes, et les espions des réseaux. Faute de crédits, la même
 * part impayée de chaque groupe (planète et réseaux qui en sont partis) déserte.
 */
export function paie(m: Monde, j: Joueur): void {
  j.prochainePaie = null;
  const parOrigine = new Map<number, Reseau[]>();
  for (const id of j.reseaux) {
    const r = m.reseaux.get(id)!;
    const liste = parOrigine.get(r.origine);
    if (liste) liste.push(r);
    else parOrigine.set(r.origine, [r]);
  }
  let encore = false;
  const groupes: { p: Planete; reseaux: Reseau[] }[] = [];
  let n = 0;
  for (const id of j.planetes) {
    const p = m.planetes[id];
    mettreAJour(p, m.t);
    const reseaux = parOrigine.get(id) ?? [];
    const k = salariesChezEux(p) + reseaux.reduce((s, r) => s + r.espions, 0);
    if (p.fileEspionnage.some((l) => (AGENTS_SALARIES as readonly string[]).includes(l.unite))) encore = true;
    if (k === 0) continue;
    groupes.push({ p, reseaux });
    n += k;
  }
  const du = n * SOLDE_PAR_PERIODE;
  const paye = Math.min(du, Math.max(0, tresor(m, j)));
  j.credits -= paye;
  m.stats.soldes += paye;
  if (n > 0 && paye >= du) encore = true;
  const impaye = n > 0 ? 1 - paye / du : 0;
  for (const { p, reseaux } of impaye > 0 ? groupes : []) {
    let partis = 0;
    for (const a of AGENTS_SALARIES) {
      const presents = p.agents[a] ?? 0;
      const k = Math.min(presents, arrondiAleatoire(presents * impaye, m));
      if (k > 0) {
        p.agents[a] = presents - k;
        partis += k;
      }
    }
    for (const r of reseaux) {
      const k = Math.min(r.espions, arrondiAleatoire(r.espions * impaye, m));
      perdreEspions(m, r, k);
      partis += k;
    }
    m.stats.deserteurs += partis;
    if (partis > 0) envoyerMessage(m, j, { type: 'info', titre: 'Solde impayée', texte: `${partis} agent${partis > 1 ? 's' : ''} de ${lieu(p)} ont déserté.` });
    if (salariesChezEux(p) > 0) encore = true;
  }
  if (encore || j.reseaux.length > 0) programmerPaie(m, j);
}
