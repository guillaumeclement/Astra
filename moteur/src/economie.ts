/**
 * Économie : production, coûts et durées. Le stockage n'est pas plafonné.
 *
 * Principe clé : le calcul paresseux. Une planète ne stocke pas ses ressources
 * « en temps réel ». Elle garde un stock daté (`derniereMaj`) et un débit, et
 * `mettreAJour` rattrape le temps écoulé au moment où l'on a besoin d'elle. Le
 * débit ne change qu'à un événement (fin de bâtiment…), qui met la planète à
 * jour avant de le modifier : le calcul est exact, et une planète que personne
 * ne regarde ne coûte rien. Le chantier et la caserne fonctionnent de même.
 */
import { rythmeEco } from './temps.ts';
import {
  ENRICHISSEMENT,
  FORAGES,
  DEFENSES,
  DOME,
  FRAPPES,
  GISEMENTS,
  IDS_BATIMENTS,
  IDS_MISSILES,
  IDS_PRODUCTEURS,
  IDS_RECHERCHES,
  MAGIE,
  MISSILES,
  URANIUM,
  PILLABLES,
  POIDS_DUREE,
  PORTAIL,
  PRODUCTEURS,
  PRODUCTION,
  REGLES,
  RELIQUES,
  RESSOURCES,
  TECHNOS,
  TERRAFORMATION,
  VAISSEAUX,
  VALEUR,
  res,
  type Atelier,
  type DefNiveau,
  type DefUnite,
  type IdAgent,
  type IdBatiment,
  type IdDefense,
  type IdMissile,
  type IdProducteur,
  type IdRessource,
  type IdRecherche,
  type IdVaisseau,
  type Prerequis,
  type Res,
} from './contenu.ts';
import type { Joueur, LotChantier, Missiles, Monde, Planete, Vaisseaux } from './types.ts';

// ── Ressources ──────────────────────────────────────────────────────────────

export function total(r: Res): number {
  let s = 0;
  for (const k of RESSOURCES) s += r[k];
  return s;
}

export function valeur(r: Res): number {
  let s = 0;
  for (const k of RESSOURCES) s += r[k] * VALEUR[k];
  return s;
}

export function multiplier(r: Res, facteur: number): Res {
  const out = res();
  for (const k of RESSOURCES) out[k] = r[k] * facteur;
  return out;
}

export function peutPayer(stock: Res, cout: Res): boolean {
  for (const k of RESSOURCES) if (stock[k] < cout[k]) return false;
  return true;
}

export function debiter(stock: Res, cout: Res): void {
  for (const k of RESSOURCES) stock[k] -= cout[k];
}

export function crediter(stock: Res, apport: Res): void {
  for (const k of RESSOURCES) stock[k] += apport[k];
}

// ── Trésor ──────────────────────────────────────────────────────────────────
//
// Les crédits sont communs à toutes les planètes d'un joueur. Chaque planète
// produit (ou reçoit) les siens dans son stock, comme le reste : ce n'est qu'un
// en-cours, versé au trésor du joueur à chaque lecture. Toute lecture ou
// dépense de crédits passe donc par `tresor`, jamais par `p.stock.credits`.

/** Trésor du joueur maintenant : ses planètes sont mises à jour et leurs crédits versés. */
export function tresor(m: Monde, j: Joueur): number {
  for (const id of j.planetes) {
    const p = m.planetes[id];
    mettreAJour(p, m.t);
    if (p.stock.credits !== 0) {
      j.credits += p.stock.credits;
      p.stock.credits = 0;
    }
  }
  return j.credits;
}

/** Ce qu'une planète peut dépenser : son stock, et le trésor de son propriétaire pour les crédits. */
export function disponible(m: Monde, p: Planete): Res {
  const credits = tresor(m, m.joueurs[p.proprietaire]);
  return { ...p.stock, credits };
}

/** Paie un coût depuis une planète : les crédits sur le trésor, le reste sur son stock. */
export function payer(m: Monde, p: Planete, cout: Res): void {
  const j = m.joueurs[p.proprietaire];
  tresor(m, j);
  j.credits -= cout.credits;
  for (const k of RESSOURCES) if (k !== 'credits') p.stock[k] -= cout[k];
}

/** Débit de crédits du trésor : la somme de celui de ses planètes. */
export function debitTresor(m: Monde, j: Joueur): number {
  let s = 0;
  for (const id of j.planetes) s += Math.max(0, debitActuel(m.planetes[id]).credits);
  return s;
}

/** Ce que la Cryptographie fait de chaque hacker : 1 sans la recherche, `bonusCryptographie` de plus par niveau. */
export function facteurCryptographie(niveau: number | undefined): number {
  return 1 + TECHNOS.bonusCryptographie * (niveau ?? 0);
}

/** Force des hackers du joueur au piratage : leur nombre, bonifié par sa Cryptographie. */
export function forceHackers(m: Monde, j: Joueur): number {
  return hackersDe(m, j) * facteurCryptographie(j.recherches.cryptographie);
}

/** Part des défenses détruites que ce joueur remet en état après un combat (Fortification). */
export function reconstructionDefenses(j: Pick<Joueur, 'recherches'>): number {
  return Math.min(Math.max(TECHNOS.reconstructionMax, REGLES.reconstructionDefenses), REGLES.reconstructionDefenses + TECHNOS.bonusFortification * (j.recherches.fortification ?? 0));
}

/**
 * Niveau de laboratoire qui compte pour une recherche menée sur la planète `planeteId` : le sien, plus ceux
 * des `reseau` meilleurs autres laboratoires du joueur (un par niveau du Réseau de laboratoires).
 */
export function laboratoireEffectif(planetes: readonly { id: number; batiments: { laboratoire: number } }[], planeteId: number, reseau: number): number {
  let niveau = 0;
  const autres: number[] = [];
  for (const p of planetes) {
    if (p.id === planeteId) niveau = p.batiments.laboratoire;
    else if (p.batiments.laboratoire > 0) autres.push(p.batiments.laboratoire);
  }
  if (reseau <= 0 || autres.length === 0) return niveau;
  autres.sort((a, b) => b - a);
  for (let i = 0; i < Math.min(reseau, autres.length); i++) niveau += autres[i];
  return niveau;
}

/** Le laboratoire effectif d'une planète de ce joueur (voir `laboratoireEffectif`). */
export function laboratoireDe(m: Pick<Monde, 'planetes'>, j: Pick<Joueur, 'planetes' | 'recherches'>, p: Planete): number {
  const reseau = j.recherches.reseauLaboratoires ?? 0;
  if (reseau <= 0) return p.batiments.laboratoire;
  return laboratoireEffectif(j.planetes.map((id) => m.planetes[id]), p.id, reseau);
}

/** Hackers du joueur : ils travaillent en réseau, ceux de toutes ses planètes comptent ensemble. */
export function hackersDe(m: Monde, j: Joueur): number {
  let n = 0;
  for (const id of j.planetes) {
    const p = m.planetes[id];
    mettreAJour(p, m.t);
    n += p.agents.hacker ?? 0;
  }
  return n;
}

/** Ce qu'un pillage peut emporter d'un stock (soute illimitée) : les crédits n'en font pas partie. */
export function pillable(stock: Res): Res {
  const out = res();
  for (const k of PILLABLES) out[k] = stock[k] * REGLES.tauxPillage;
  return out;
}

// ── Unités ──────────────────────────────────────────────────────────────────

/** Paires [id, quantité] d'un ensemble d'unités, quantités nulles exclues. */
export function entrees<K extends string>(o: Partial<Record<K, number>>): [K, number][] {
  const out: [K, number][] = [];
  for (const k in o) {
    const n = o[k];
    if (n !== undefined && n > 0) out.push([k, n]);
  }
  return out;
}

export function nbUnites(o: Partial<Record<string, number>>): number {
  let n = 0;
  for (const k in o) n += o[k] ?? 0;
  return n;
}

/** Ajoute (signe 1) ou retire (signe -1) des unités ; les quantités nulles sont supprimées. */
export function ajouterUnites<K extends string>(
  dest: Partial<Record<K, number>>,
  src: Partial<Record<K, number>>,
  signe = 1,
): void {
  for (const [id, n] of entrees(src)) {
    const v = (dest[id] ?? 0) + signe * n;
    if (v > 0) dest[id] = v;
    else delete dest[id];
  }
}

export function sommeCouts<K extends string>(unites: Partial<Record<K, number>>, defs: Record<K, { cout: Res }>): Res {
  const s = res();
  for (const [id, n] of entrees(unites)) {
    const c = defs[id].cout;
    for (const k of RESSOURCES) s[k] += c[k] * n;
  }
  return s;
}

/** Capacité des soutes, Ingénierie des soutes comprise (`soutes` : niveau du propriétaire). */
export function capaciteCargo(v: Vaisseaux, soutes = 0): number {
  let c = 0;
  for (const [id, n] of entrees(v)) c += VAISSEAUX[id].cargo * n;
  return c * (1 + REGLES.bonusSoutesParNiveau * soutes);
}

/** Place occupée dans les soutes par les troupes et unités magiques. */
export function encombrement(v: Vaisseaux): number {
  let e = 0;
  for (const [id, n] of entrees(v)) e += (VAISSEAUX[id].encombrement ?? 0) * n;
  return e;
}

/** Soute disponible pour des ressources, une fois les troupes embarquées. */
export function capaciteLibre(v: Vaisseaux, soutes = 0): number {
  return Math.max(0, capaciteCargo(v, soutes) - encombrement(v));
}

/** Butin que les siphonneurs de ces unités envoient sans soute, Maîtrise des arcanes comprise (`arcanes` : niveau du propriétaire). */
export function capaciteSiphon(v: Vaisseaux, arcanes = 0): number {
  let c = 0;
  for (const [id, n] of entrees(v)) c += (VAISSEAUX[id].siphon ?? 0) * n;
  return Math.floor(c * (1 + MAGIE.puissance * arcanes));
}

/** Leurres que créent les illusionnistes de ces unités, Maîtrise des arcanes comprise. */
export function leurresDe(v: Vaisseaux, arcanes = 0): number {
  let n = 0;
  for (const [id, k] of entrees(v)) n += (VAISSEAUX[id].leurres ?? 0) * k;
  return Math.floor(n * (1 + MAGIE.puissance * arcanes));
}

export function coqueUnite(def: DefUnite): number {
  return def.coque ?? (def.cout.metal + def.cout.cristal) / 10;
}

export function atelierDe(def: Pick<DefUnite, 'atelier'>): Atelier {
  return def.atelier ?? 'chantierSpatial';
}

// ── Bâtiments et recherches ─────────────────────────────────────────────────

export function zeroBatiments(): Record<IdBatiment, number> {
  return Object.fromEntries(IDS_BATIMENTS.map((id) => [id, 0])) as Record<IdBatiment, number>;
}

export function zeroRecherches(): Record<IdRecherche, number> {
  return Object.fromEntries(IDS_RECHERCHES.map((id) => [id, 0])) as Record<IdRecherche, number>;
}

/** Coût pour atteindre le niveau `niveau` (≥ 1), uranium des niveaux avancés compris. */
export function coutNiveau(def: DefNiveau, niveau: number): Res {
  const f = def.facteur ** (niveau - 1);
  const c = res();
  for (const k of RESSOURCES) c[k] = Math.floor(def.coutBase[k] * f);
  if (def.uranium && niveau >= def.uranium.des) c.uranium += Math.floor(def.uranium.base * def.facteur ** (niveau - def.uranium.des));
  return c;
}

/** Uranium nécessaire pour équiper de munitions ces unités, le temps d'un combat. */
export function uraniumMunitions(vaisseaux: Vaisseaux, defenses: Partial<Record<IdDefense, number>> = {}): number {
  let attaque = 0;
  for (const [id, n] of entrees(vaisseaux)) attaque += VAISSEAUX[id].attaque * n;
  for (const [id, n] of entrees(defenses)) attaque += DEFENSES[id].attaque * n;
  return Math.ceil(attaque * URANIUM.uraniumParAttaque);
}

export function prerequisOk(j: Pick<Joueur, 'recherches'>, p: Pick<Planete, 'batiments'>, pr: Prerequis): boolean {
  if (pr.batiments) for (const [id, n] of entrees(pr.batiments)) if (p.batiments[id] < n) return false;
  if (pr.recherches) for (const [id, n] of entrees(pr.recherches)) if (j.recherches[id] < n) return false;
  return true;
}

/**
 * Un emplacement : sa température et ses gisements naturels (`gisements`). Avec ses bâtiments, le forage,
 * l'enrichissement et le terraformeur de la planète comptent ; sans eux, c'est l'emplacement nu.
 */
export type Lieu = Pick<Planete, 'temperature' | 'gisements'> & Partial<Pick<Planete, 'batiments'>>;

/** Ce que l'enrichissement de la planète ajoute à chaque richesse. */
function enrichissement(p: Pick<Lieu, 'batiments'>): number {
  return ENRICHISSEMENT.parNiveau * (p.batiments?.enrichissement ?? 0);
}

/**
 * Richesse du gisement de la planète, forage et enrichissement compris (`p.gisements` garde la richesse
 * naturelle de l'emplacement) : le forage crée un gisement de `GISEMENTS.richesseForee` là où il n'y a rien,
 * l'enrichissement ajoute au gisement, naturel ou foré. Sans gisement, zéro.
 */
export function richesse(r: 'mana' | 'uranium', p: Pick<Lieu, 'gisements' | 'batiments'>): number {
  const naturelle = p.gisements[r];
  const gisement = naturelle > 0 ? naturelle : (p.batiments?.[FORAGES[r]] ?? 0) > 0 ? GISEMENTS.richesseForee : 0;
  return gisement <= 0 ? 0 : gisement + enrichissement(p);
}

/**
 * Ce bâtiment a-t-il sa place sur la planète ? Puits de mana et mine d'uranium exigent un gisement (foré ou
 * naturel), le forage un emplacement qui n'en a pas.
 */
export function gisementRequis(id: IdBatiment, p: Pick<Lieu, 'gisements' | 'batiments'>): boolean {
  if (id === 'puitsMana') return richesse('mana', p) > 0;
  if (id === 'mineUranium') return richesse('uranium', p) > 0;
  for (const r of ['mana', 'uranium'] as const) if (id === FORAGES[r]) return p.gisements[r] <= 0;
  return true;
}

/** Niveau que ce bâtiment ne dépasse pas sur cette planète (infini pour la plupart) : le forage n'a qu'un niveau. */
export function niveauMaxBatiment(id: IdBatiment, p: Pick<Planete, 'gisements'>): number {
  for (const r of ['mana', 'uranium'] as const) if (id === FORAGES[r]) return p.gisements[r] > 0 ? 0 : 1;
  return Infinity;
}

// ── Production ──────────────────────────────────────────────────────────────

function courbe(niveau: number): number {
  return niveau <= 0 ? 0 : niveau * PRODUCTION.croissance ** niveau;
}

/** Les planètes froides produisent plus d'hydrogène. */
export function facteurTemperature(temperature: number): number {
  return Math.max(0.2, 1.36 - 0.004 * temperature);
}

/** Les fermes préfèrent les planètes tempérées. */
export function facteurFerme(temperature: number): number {
  return Math.min(1.25, Math.max(0.5, 1.25 - Math.abs(temperature - 20) / 200));
}

type PlaneteProduction = Pick<Planete, 'batiments' | 'temperature' | 'gisements'>;

/** Production horaire brute d'un bâtiment producteur (vitesse 1, hors facteur d'énergie). */
/**
 * Rendement de l'emplacement pour une ressource : sa richesse, que chaque niveau de terraformeur relève de
 * `TERRAFORMATION.bonusParNiveau` (les deux leviers se multiplient).
 */
export function facteurEmplacement(r: IdRessource, p: Lieu): number {
  return richesseRessource(r, p) * (1 + TERRAFORMATION.bonusParNiveau * (p.batiments?.terraformeur ?? 0));
}

/**
 * Richesse de l'emplacement pour une ressource : la température joue sur l'hydrogène et la nourriture, les
 * gisements sur le mana et l'uranium (0 sans gisement) ; métal, cristal et crédits valent 1 partout. Sur une
 * planète (`batiments`), l'enrichissement s'y ajoute, sauf pour les crédits.
 */
function richesseRessource(r: IdRessource, p: Lieu): number {
  switch (r) {
    case 'hydrogene':
      return facteurTemperature(p.temperature) + enrichissement(p);
    case 'nourriture':
      return facteurFerme(p.temperature) + enrichissement(p);
    case 'mana':
    case 'uranium':
      return richesse(r, p);
    case 'credits':
      return 1;
    default:
      return 1 + enrichissement(p);
  }
}

/** Ressources dont la production dépend de l'emplacement. */
export const RESSOURCES_LOCALES = ['hydrogene', 'nourriture', 'mana', 'uranium'] as const satisfies readonly IdRessource[];

export function prodProducteur(id: IdProducteur, niveau: number, p: Lieu): number {
  return PRODUCTEURS[id].base * courbe(niveau) * facteurEmplacement(PRODUCTEURS[id].ressource, p);
}

export function consoEnergie(id: IdProducteur, niveau: number): number {
  return PRODUCTEURS[id].energie * courbe(niveau);
}

export function prodEnergie(niveauSolaire: number): number {
  return PRODUCTION.solaire * courbe(niveauSolaire);
}

/** Énergie de la centrale à fusion ; la recherche Énergie améliore son rendement. */
export function prodFusion(niveau: number, techEnergie: number): number {
  return PRODUCTION.fusion * courbe(niveau) * (1 + PRODUCTION.bonusFusionParNiveauEnergie * techEnergie);
}

/** Hydrogène brûlé par heure par la centrale à fusion (vitesse 1). */
export function consoFusion(niveau: number): number {
  return PRODUCTION.consoFusion * courbe(niveau);
}

/** Énergie du réacteur à fission (même bonus d'Énergie que la fusion). */
export function prodFission(niveau: number, techEnergie: number): number {
  return PRODUCTION.fission * courbe(niveau) * (1 + PRODUCTION.bonusFusionParNiveauEnergie * techEnergie);
}

/** Uranium brûlé par heure par le réacteur à plein régime (vitesse 1). */
export function consoFission(niveau: number): number {
  return PRODUCTION.consoFission * courbe(niveau);
}

export interface BilanProduction {
  horaire: Res;
  energieProduite: number;
  energieConsommee: number;
  /** Part de la production effectivement assurée (manque d'énergie → < 1). */
  facteur: number;
}

/** Recherches et reliques qui influent sur la production. */
export interface TechProduction {
  energie?: number;
  fissionControlee?: number;
  /** Bonus des reliques détenues, par ressource (0,25 pour +25 %). */
  reliques?: Partial<Record<IdRessource, number>>;
}

/** Débris laissés par `n` unités mobiles détruites de ce coût : `tauxDebris` de chaque ressource, crédits exceptés. */
export function ajouterDebrisDe(debris: Res, cout: Res, n: number): void {
  for (const r of PILLABLES) debris[r] += n * cout[r] * REGLES.tauxDebris;
}

/** Reliques que détient ce joueur. */
export function reliquesDe(m: Pick<Monde, 'reliques' | 'planetes'>, j: Pick<Joueur, 'id'>): IdRessource[] {
  return RESSOURCES.filter((r) => {
    const id = m.reliques[r];
    return id !== null && !m.planetes[id].detruite && m.planetes[id].proprietaire === j.id;
  });
}

/** Bonus de production que donnent ces reliques : chacune sur sa ressource, davantage sur toutes s'il les a toutes. */
export function bonusDeReliques(reliques: readonly IdRessource[]): Partial<Record<IdRessource, number>> {
  const bonus = reliques.length === RESSOURCES.length ? RELIQUES.bonusComplet : RELIQUES.bonus;
  return Object.fromEntries(reliques.map((r) => [r, bonus]));
}

/**
 * Production horaire (vitesse 1). `regimeReacteur` : part du réacteur à fission
 * en marche (1 à plein régime ; moins quand l'uranium manque).
 */
export function productionHoraire(p: PlaneteProduction, tech: TechProduction = {}, regimeReacteur = 1): BilanProduction {
  const b = p.batiments;
  const techEnergie = tech.energie ?? 0;
  const energieProduite =
    prodEnergie(b.centraleSolaire) + prodFusion(b.centraleFusion, techEnergie) + regimeReacteur * prodFission(b.reacteurFission, techEnergie);
  let energieConsommee = FRAPPES.energieParGenerateur * b.generateurBouclier + DOME.energieParDome * b.domeBouclier;
  for (const id of IDS_PRODUCTEURS) energieConsommee += consoEnergie(id, b[id]);
  const facteur = energieConsommee <= 0 ? 1 : Math.min(1, energieProduite / energieConsommee);
  const bonus = 1 + URANIUM.bonusProductionFission * (tech.fissionControlee ?? 0);
  const horaire = res();
  for (const k of RESSOURCES) horaire[k] = REGLES.productionBase[k];
  for (const id of IDS_PRODUCTEURS) horaire[PRODUCTEURS[id].ressource] += facteur * bonus * prodProducteur(id, b[id], p);
  // Les reliques augmentent la production brute, avant ce que brûlent les centrales.
  if (tech.reliques) for (const [k, x] of entrees(tech.reliques)) horaire[k] *= 1 + x;
  horaire.hydrogene -= consoFusion(b.centraleFusion);
  horaire.uranium -= regimeReacteur * consoFission(b.reacteurFission);
  return { horaire, energieProduite, energieConsommee, facteur };
}

/**
 * Recalcule le cache de production après un changement de bâtiment (ou d'une
 * recherche Énergie ou Fission). Si le réacteur brûle plus d'uranium qu'il
 * n'en arrive, on calcule aussi le régime « stock vide » : il tourne alors au
 * rythme de l'uranium produit sur place, et l'énergie baisse en conséquence.
 */
export function recalculer(m: Monde, p: Planete): void {
  const j = m.joueurs[p.proprietaire];
  const tech: TechProduction = {
    energie: j?.recherches.energie ?? 0,
    fissionControlee: j?.recherches.fissionControlee ?? 0,
    ...(j ? { reliques: bonusDeReliques(reliquesDe(m, j)) } : {}),
  };
  const echelle = rythmeEco(m.config) / 3600;
  const bilan = productionHoraire(p, tech);
  // L'énergie va changer, donc le maximum du bouclier anti-nucléaire : on fige d'abord sa recharge.
  if (p.bouclierNucleaire) p.bouclierNucleaire = { valeur: bouclierNucleaireA(p, m.t, rythmeEco(m.config)), t: m.t };
  p.prodParSec = multiplier(bilan.horaire, echelle);
  p.energie = { production: bilan.energieProduite, consommation: bilan.energieConsommee };
  delete p.prodSansUranium;
  const conso = consoFission(p.batiments.reacteurFission);
  if (conso > 0 && bilan.horaire.uranium < 0) {
    // Le régime dépend de l'uranium extrait, qui dépend de l'énergie, donc du régime : quelques itérations suffisent.
    let regime = 1;
    let vide = bilan;
    for (let i = 0; i < 4; i++) {
      const arrivee = vide.horaire.uranium + regime * conso;
      regime = Math.max(0, Math.min(1, arrivee / conso));
      vide = productionHoraire(p, tech, regime);
    }
    const debit = multiplier(vide.horaire, echelle);
    debit.uranium = 0; // tout ce qui arrive est brûlé
    p.prodSansUranium = debit;
  }
}

// ── Bouclier anti-nucléaire et silo ─────────────────────────────────────────

/** Part de l'énergie demandée réellement fournie (1 si rien ne manque). */
export function facteurEnergie(p: Pick<Planete, 'energie'>): number {
  return p.energie.consommation <= 0 ? 1 : Math.min(1, p.energie.production / p.energie.consommation);
}

/**
 * Tirs absorbés par les dômes de bouclier à chaque round de combat :
 * `absorptionParDome` × √(dômes), +10 % par niveau de Boucliers, réduit si l'énergie manque.
 */
export function absorptionDome(p: Pick<Planete, 'batiments' | 'energie'>, techBouclier: number): number {
  return DOME.absorptionParDome * Math.sqrt(p.batiments.domeBouclier) * (1 + REGLES.bonusParNiveauTech * techBouclier) * facteurEnergie(p);
}

/** Bouclier anti-nucléaire maximal : 100 × √(générateurs), réduit si l'énergie manque. */
export function bouclierNucleaireMax(p: Pick<Planete, 'batiments' | 'energie'>): number {
  return FRAPPES.bouclierParGenerateur * Math.sqrt(p.batiments.generateurBouclier) * facteurEnergie(p);
}

/** Bouclier anti-nucléaire à la date `t` : il se recharge en continu, jusqu'au maximum. */
export function bouclierNucleaireA(p: Pick<Planete, 'batiments' | 'energie' | 'bouclierNucleaire'>, t: number, vitesseEco: number): number {
  const max = bouclierNucleaireMax(p);
  const b = p.bouclierNucleaire;
  return Math.min(max, b.valeur + (max * FRAPPES.rechargeParHeure * vitesseEco * Math.max(0, t - b.t)) / 3600);
}

/**
 * Ce que le bouclier anti-nucléaire arrête d'une salve : les missiles un par
 * un, des plus légers aux plus lourds, chacun lui coûtant sa pénétration ; un
 * missile plus fort que ce qui reste passe et vide le bouclier.
 */
export function absorberMissiles(salve: Missiles, bouclier: number): { arretes: Missiles; passants: Missiles; reste: number } {
  const arretes: Missiles = {};
  const passants: Missiles = {};
  let reste = bouclier;
  for (const id of IDS_MISSILES) {
    const n = salve[id] ?? 0;
    if (n === 0) continue;
    const stoppes = Math.min(n, Math.floor((reste + 1e-9) / MISSILES[id].penetration));
    reste -= stoppes * MISSILES[id].penetration;
    if (stoppes > 0) arretes[id] = stoppes;
    if (n > stoppes) {
      passants[id] = n - stoppes;
      reste = 0;
    }
  }
  return { arretes, passants, reste };
}

export function placesSilo(p: Pick<Planete, 'batiments'>): number {
  return FRAPPES.placesParNiveau * p.batiments.siloMissiles;
}

/** Emplacements pris par les missiles stockés et en fabrication. */
export function placesOccupees(p: Pick<Planete, 'missiles' | 'chantier' | 'fileSilo'>): number {
  let n = 0;
  for (const [id, q] of entrees(p.missiles)) n += MISSILES[id].places * q;
  // (Avant la version 9, les missiles se fabriquaient au chantier : on compte les deux files.)
  for (const lot of [...p.fileSilo, ...p.chantier]) if (lot.estMissile) n += MISSILES[lot.unite as IdMissile].places * lot.restant;
  return n;
}

/**
 * Détruit jusqu'à `places` emplacements de missiles stockés, les plus lourds
 * d'abord (un missile n'est détruit que s'il reste assez de capacité pour lui).
 */
export function detruireMissiles(stock: Missiles, places: number): Missiles {
  const detruits: Missiles = {};
  let reste = places;
  for (const id of [...IDS_MISSILES].reverse()) {
    const n = Math.min(stock[id] ?? 0, Math.floor(reste / MISSILES[id].places));
    if (n <= 0) continue;
    detruits[id] = n;
    reste -= n * MISSILES[id].places;
  }
  ajouterUnites(stock, detruits, -1);
  return detruits;
}

/** Unités d'une planète, en position et à l'abri : tout ce qui peut partir en flotte. */
export function unitesDisponibles(p: Pick<Planete, 'vaisseaux' | 'abri'>): Vaisseaux {
  const out: Vaisseaux = { ...p.vaisseaux };
  ajouterUnites(out, p.abri);
  return out;
}

// ── Portail (voir PORTAIL) ──────────────────────────────────────────────────

/** Valeur qu'un portail de ce niveau fait passer en un saut (0 sans portail). */
export function capacitePortail(niveau: number): number {
  return niveau <= 0 ? 0 : PORTAIL.capaciteBase * PORTAIL.croissance ** (niveau - 1);
}

/** Temps de recharge d'un portail de ce niveau après un saut (s). */
export function rechargePortail(niveau: number, vitesseFlotte: number): number {
  return Math.max(PORTAIL.rechargeMin, PORTAIL.recharge - PORTAIL.gainParNiveau * (niveau - 1)) / vitesseFlotte;
}

/** Valeur de ce qui passe le portail : le coût des unités et les ressources, pondérés par VALEUR. */
export function valeurSaut(unites: Vaisseaux, ressources: Res): number {
  return valeur(sommeCouts(unites, VAISSEAUX)) + valeur(ressources);
}

/** Crédits que coûte un saut de cette valeur. */
export function coutSaut(valeurDeplacee: number): number {
  return Math.ceil(valeurDeplacee * PORTAIL.tauxCredits);
}

/** Débit en cours : le régime « stock vide » si le réacteur manque d'uranium. */
export function debitActuel(p: Pick<Planete, 'stock' | 'prodParSec' | 'prodSansUranium'>): Res {
  return p.prodSansUranium && p.stock.uranium <= 0 ? p.prodSansUranium : p.prodParSec;
}

/**
 * Stock après `dt` secondes de production, sans modifier la planète. Si le
 * réacteur vide le stock d'uranium en cours de route, on bascule au régime
 * « stock vide » à cet instant précis. (La centrale à fusion, elle, continue
 * de tourner une fois l'hydrogène épuisé : simplification assumée.)
 */
export function stockApres(p: Pick<Planete, 'stock' | 'prodParSec' | 'prodSansUranium'>, dt: number): Res {
  const out = { ...p.stock };
  if (dt <= 0) return out;
  let debit = p.prodParSec;
  if (p.prodSansUranium) {
    const avantVide = out.uranium > 0 ? out.uranium / -debit.uranium : 0;
    if (avantVide < dt) {
      for (const r of RESSOURCES) out[r] = Math.max(0, out[r] + debit[r] * avantVide);
      out.uranium = 0;
      dt -= avantVide;
      debit = p.prodSansUranium;
    }
  }
  for (const r of RESSOURCES) out[r] = Math.max(0, out[r] + debit[r] * dt);
  return out;
}

/**
 * Rattrape la planète jusqu'à la date `t` : production (sans plafond de
 * stockage) et unités sorties du chantier, de la caserne et du centre
 * d'espionnage. À appeler avant toute lecture ou modification de la planète.
 */
export function mettreAJour(p: Planete, t: number): void {
  const depuis = p.derniereMaj;
  const dt = t - depuis;
  if (dt > 0) {
    Object.assign(p.stock, stockApres(p, dt));
    p.derniereMaj = t;
  }
  if (p.fileArcanes.length > 0 && dt > 0) formerJusqua(p, depuis, t);
  if (p.chantier.length > 0) livrer(p, p.chantier, t);
  if (p.caserne.length > 0) livrer(p, p.caserne, t);
  if (p.fileEspionnage.length > 0) livrer(p, p.fileEspionnage, t);
  if (p.fileSilo.length > 0) livrer(p, p.fileSilo, t);
}

/** Tolérance d'arrondi : une unité dont la fin tombe pile sur `t` est livrée. */
const EPSILON = 1e-9;

function livrer(p: Planete, file: LotChantier[], t: number): void {
  while (file.length > 0) {
    const lot = file[0];
    const finis = Math.min(lot.restant, Math.floor((t - lot.debut) / lot.dureeUnitaire + EPSILON));
    if (finis > 0) {
      recevoir(p, lot, finis);
      lot.restant -= finis;
      lot.debut += finis * lot.dureeUnitaire;
    }
    if (lot.restant > 0) return;
    file.shift();
    if (file.length > 0) file[0].debut = lot.debut;
  }
}

function recevoir(p: Planete, lot: LotChantier, n: number): void {
  if (lot.estAgent) {
    const id = lot.unite as IdAgent;
    p.agents[id] = (p.agents[id] ?? 0) + n;
  } else if (lot.estMissile) {
    const id = lot.unite as IdMissile;
    p.missiles[id] = (p.missiles[id] ?? 0) + n;
  } else if (lot.estDefense) {
    const id = lot.unite as IdDefense;
    p.defenses[id] = (p.defenses[id] ?? 0) + n;
  } else {
    const id = lot.unite as IdVaisseau;
    const dest = p.abriParDefaut ? p.abri : p.vaisseaux;
    dest[id] = (dest[id] ?? 0) + n;
  }
}

// ── Formation par les maîtres magiciens ─────────────────────────────────────

/**
 * Unités formées par les maîtres magiciens, dans la file des arcanes : les unités à sort (lanceurs
 * de sorts et mages de combat) et, depuis le 28/11/2026, les maîtres eux-mêmes.
 */
export function formeParMaitres(unite: string): boolean {
  return unite === 'maitreMagicien' || (Object.hasOwn(VAISSEAUX, unite) && VAISSEAUX[unite as IdVaisseau].sort !== undefined);
}

/** Maîtres magiciens en position : ceux à l'abri ou en vol ne forment personne. */
export function maitresEnPosition(p: Pick<Planete, 'vaisseaux'>): number {
  return p.vaisseaux.maitreMagicien ?? 0;
}

/** Rythme de la file des arcanes : 1 = un maître (`dureeUnitaire` par unité). Sans maître, la tour forme seule, plus lentement. */
export function rythmeArcanes(p: Pick<Planete, 'vaisseaux'>): number {
  const n = maitresEnPosition(p);
  return n > 0 ? n * MAGIE.formationParMaitre : MAGIE.formationSansMaitre;
}

/** Au-delà, les maîtres sortis de la tour pendant l'intervalle sont comptés en bloc (à la fin). */
const ETAPES_MAX = 200;

/**
 * Avance la file des arcanes de `depuis` à `t`. Le nombre de maîtres ne change
 * qu'aux mises à jour (combat, départ ou retour de flotte, abri : tous mettent
 * la planète à jour d'abord), sauf quand il en sort de nouveaux : de la file
 * des arcanes elle-même (voir `former`), ou de la caserne, où les maîtres se
 * formaient avant le 28/11/2026 (les lots déjà commandés y finissent). On
 * avance alors de sortie en sortie, chaque maître se mettant au travail dès
 * qu'il est formé.
 */
function formerJusqua(p: Planete, depuis: number, t: number): void {
  let t0 = depuis;
  for (let k = 0; k < ETAPES_MAX && p.fileArcanes.length > 0; k++) {
    const sortie = prochaineSortie(p.caserne, 'maitreMagicien');
    // À l'abri, le nouveau maître ne changerait rien ; une sortie qui n'avance plus (arrondi) arrête aussi.
    if (sortie > t || p.abriParDefaut || (k > 0 && sortie <= t0)) break;
    former(p, sortie - t0);
    livrer(p, p.caserne, sortie);
    t0 = sortie;
  }
  former(p, t - t0);
}

/** Date de sortie de la prochaine unité de ce type dans une file (Infinity si aucune). */
export function prochaineSortie(file: readonly LotChantier[], unite: LotChantier['unite']): number {
  let fin = 0;
  for (let i = 0; i < file.length; i++) {
    const lot = file[i];
    const debut = i === 0 ? lot.debut : fin;
    if (lot.unite === unite) return debut + lot.dureeUnitaire;
    fin = debut + lot.restant * lot.dureeUnitaire;
  }
  return Infinity;
}

/**
 * `dt` secondes de travail des maîtres en position sur la file des arcanes. Un
 * maître qui en sort en position se met aussitôt au travail : la file en forme
 * alors un à la fois, au rythme qui grandit à chaque sortie.
 */
function former(p: Planete, dt: number): void {
  let reste = Math.max(0, dt);
  const file = p.fileArcanes;
  while (reste > 0 && file.length > 0) {
    const rythme = rythmeArcanes(p);
    const lot = file[0];
    const progres = lot.progres ?? 0;
    const fait = progres + rythme * reste;
    const finis = Math.min(lot.restant, Math.floor(fait / lot.dureeUnitaire + EPSILON));
    if (finis > 0 && lot.unite === 'maitreMagicien' && !p.abriParDefaut) {
      recevoir(p, lot, 1);
      lot.restant--;
      lot.progres = 0;
      reste = Math.max(0, reste - (lot.dureeUnitaire - progres) / rythme);
      if (lot.restant === 0) file.shift();
      continue;
    }
    if (finis > 0) recevoir(p, lot, finis);
    lot.restant -= finis;
    const surplus = Math.max(0, fait - finis * lot.dureeUnitaire);
    if (lot.restant > 0) {
      lot.progres = surplus;
      return;
    }
    file.shift();
    reste = surplus / rythme;
  }
}

/** Temps restant de la file des arcanes au rythme actuel, à la date `derniereMaj` de la planète. */
export function attenteArcanes(p: Pick<Planete, 'vaisseaux' | 'fileArcanes'>): number {
  let travail = 0;
  for (const lot of p.fileArcanes) travail += lot.restant * lot.dureeUnitaire - (lot.progres ?? 0);
  if (travail <= 0) return 0;
  const r = rythmeArcanes(p);
  return r > 0 ? travail / r : Infinity;
}

// ── Durées (secondes) ───────────────────────────────────────────────────────

/** Seule la vitesse de l'univers compte : l'interface peut appeler ces fonctions avec la config reçue. */
type AvecVitesse = { config: { vitesseEco: number } };

function poids(c: Res): number {
  let s = 0;
  for (const k of RESSOURCES) s += c[k] * POIDS_DUREE[k];
  return s;
}

function duree(m: AvecVitesse, cout: Res, diviseur: number, niveau: number, fabrique = 0): number {
  return (3600 * poids(cout)) / (diviseur * (1 + niveau) * 2 ** fabrique * rythmeEco(m.config));
}

/** Chaque niveau de fabrique moléculaire divise par deux la durée des bâtiments et des unités. */
export function dureeBatiment(m: AvecVitesse, cout: Res, robotique: number, fabrique = 0): number {
  return Math.max(1, Math.round(duree(m, cout, REGLES.diviseurBatiment, robotique, fabrique)));
}

export function dureeRecherche(m: AvecVitesse, cout: Res, laboratoire: number): number {
  return Math.max(1, Math.round(duree(m, cout, REGLES.diviseurRecherche, laboratoire)));
}

/** `niveauAtelier` : chantier spatial, caserne, tour des arcanes ou centre d'espionnage selon l'unité. */
export function dureeUnite(m: AvecVitesse, cout: Res, niveauAtelier: number, fabrique = 0): number {
  return Math.max(REGLES.dureeMinUnite, duree(m, cout, REGLES.diviseurUnite, niveauAtelier, fabrique));
}

/** Les missiles se fabriquent `FRAPPES.facteurDuree` fois plus lentement qu'une unité de même coût. */
export function dureeMissile(m: AvecVitesse, cout: Res, niveauSilo: number, fabrique = 0): number {
  return dureeUnite(m, cout, niveauSilo, fabrique) * FRAPPES.facteurDuree;
}
