/**
 * Statistiques : les records de l'univers (plus gros stocks, plus grosses armées, bilans des
 * joueurs…), à l'instant présent, sans rien modifier (une vue ne touche pas à la partie) : les
 * planètes ne sont pas mises à jour ni leurs crédits versés au trésor, mais on compte ce que
 * `mettreAJour` et `tresor` y ajouteraient (production, unités sorties des files). Les unités en
 * formation dans la tour des arcanes ne comptent qu'une fois formées.
 */
import {
  bouclierNucleaireA,
  CIVILS,
  coordDeCle,
  DEFENSES,
  ECHANGEABLES,
  entrees,
  IDS_DEFENSES,
  IDS_VAISSEAUX,
  nbUnites,
  planeteEn,
  stockApres,
  total,
  VAISSEAUX,
  valeur,
  type IdBatiment,
  type IdDefense,
  type IdVaisseau,
  type Joueur,
  type LotChantier,
  type Planete,
  type Vaisseaux,
  rythmeEco,
} from '../../moteur/src/index.ts';
import type { Partie } from './partie.ts';
import type { IdRecord, LigneRecord, VueStatistiques } from './protocole.ts';
import { statut } from './vues.ts';

/** Mines comparées pour « la mine la plus haute ». */
const MINES: readonly IdBatiment[] = ['mineMetal', 'mineCristal', 'extracteurH', 'puitsMana', 'mineUranium'];

/** Où compte chaque vaisseau : troupes en garnison, unités de la tour en mages, vaisseaux civils nulle part. */
const CATEGORIE = Object.fromEntries(
  IDS_VAISSEAUX.map((id) => {
    const atelier = VAISSEAUX[id].atelier;
    return [id, atelier === 'caserne' ? 'garnison' : atelier === 'tourArcanes' ? 'mages' : CIVILS.has(id) ? null : 'flotte'];
  }),
) as Record<IdVaisseau, 'flotte' | 'garnison' | 'mages' | null>;

const VALEUR_VAISSEAU = Object.fromEntries(IDS_VAISSEAUX.map((id) => [id, valeur(VAISSEAUX[id].cout)])) as Record<IdVaisseau, number>;
const VALEUR_DEFENSE = Object.fromEntries(IDS_DEFENSES.map((id) => [id, valeur(DEFENSES[id].cout)])) as Record<IdDefense, number>;

/** Tous les records, vides : le type garantit qu'aucun n'est oublié. */
const AUCUN: VueStatistiques = {
  metal: null,
  cristal: null,
  hydrogene: null,
  nourriture: null,
  mana: null,
  uranium: null,
  credits: null,
  flotte: null,
  defense: null,
  garnison: null,
  mages: null,
  missiles: null,
  bouclierNucleaire: null,
  hackers: null,
  pille: null,
  pirate: null,
  raids: null,
  pertes: null,
  corrompu: null,
  planetes: null,
  mine: null,
  debris: null,
};

/** Détenteur d'un record : une planète, un joueur ou une position (clé de coordonnées). */
type Detenteur = { p: Planete; batiment?: IdBatiment } | { j: Joueur } | { cle: number };

export function vueStatistiques(partie: Partie): VueStatistiques {
  const m = partie.monde;
  const t = m.t;
  const tetes = new Map<IdRecord, { valeur: number; qui: Detenteur; egaux: number }>();
  // À égalité, le premier arrivé garde le record et les autres sont comptés ; rien à 0.
  const tenir = (id: IdRecord, v: number, qui: () => Detenteur): void => {
    if (!(v > 0)) return;
    const t = tetes.get(id);
    if (!t || v > t.valeur) tetes.set(id, { valeur: v, qui: qui(), egaux: 0 });
    else if (v === t.valeur) t.egaux++;
  };
  const planete = (id: IdRecord, v: number, p: Planete, batiment?: IdBatiment): void => tenir(id, v, () => ({ p, batiment }));
  const joueur = (id: IdRecord, v: number, j: Joueur): void => tenir(id, v, () => ({ j }));

  // Flottes en vol : comptées avec leur planète de départ, où elles reviennent.
  const enVol = new Map<number, Vaisseaux[]>();
  for (const f of m.flottes.values()) {
    const liste = enVol.get(f.origine);
    if (liste) liste.push(f.vaisseaux);
    else enVol.set(f.origine, [f.vaisseaux]);
  }
  // Crédits produits par les planètes et pas encore versés au trésor de leur joueur.
  const creditsEnCours = new Float64Array(m.joueurs.length);

  for (const p of m.planetes) {
    if (!p || p.detruite) continue;
    const stock = stockApres(p, t - p.derniereMaj);
    for (const r of ECHANGEABLES) planete(r, stock[r], p);
    creditsEnCours[p.proprietaire] += stock.credits;

    const armee = { flotte: 0, garnison: 0, mages: 0 };
    let defense = 0;
    const vaisseaux = (id: IdVaisseau, n: number): void => {
      const c = CATEGORIE[id];
      if (c) armee[c] += c === 'mages' ? n : n * VALEUR_VAISSEAU[id];
    };
    for (const v of [p.vaisseaux, p.abri, ...(enVol.get(p.id) ?? [])]) for (const [id, n] of entrees(v)) vaisseaux(id, n);
    for (const [id, n] of entrees(p.defenses)) defense += n * VALEUR_DEFENSE[id];
    sorties(p.chantier, t, (lot, n) => {
      if (lot.estDefense) defense += n * VALEUR_DEFENSE[lot.unite as IdDefense];
      else vaisseaux(lot.unite as IdVaisseau, n);
    });
    sorties(p.caserne, t, (lot, n) => vaisseaux(lot.unite as IdVaisseau, n));
    planete('flotte', armee.flotte, p);
    planete('garnison', armee.garnison, p);
    planete('mages', armee.mages, p);
    planete('defense', defense, p);

    let missiles = nbUnites(p.missiles);
    sorties(p.fileSilo, t, (_, n) => (missiles += n));
    planete('missiles', missiles, p);
    let hackers = p.agents.hacker ?? 0;
    sorties(p.fileEspionnage, t, (lot, n) => lot.unite === 'hacker' && (hackers += n));
    planete('hackers', hackers, p);
    if (p.bouclierNucleaire) planete('bouclierNucleaire', bouclierNucleaireA(p, t, rythmeEco(m.config)), p);

    let mine: IdBatiment = MINES[0];
    for (const b of MINES) if (p.batiments[b] > p.batiments[mine]) mine = b;
    planete('mine', p.batiments[mine], p, mine);
  }

  for (const j of m.joueurs) {
    if (j.planetes.length === 0) continue;
    joueur('credits', j.credits + creditsEnCours[j.id], j);
    joueur('pille', j.bilan.pille, j);
    joueur('pirate', j.bilan.pirate, j);
    joueur('raids', j.bilan.raids, j);
    joueur('pertes', j.bilan.pertes, j);
    joueur('corrompu', j.bilan.corrompu, j);
    joueur('planetes', j.planetes.length, j);
  }

  for (const [cle, champ] of m.debris) tenir('debris', total(champ), () => ({ cle }));

  const qui = (j: Joueur): LigneRecord['joueur'] => ({ id: j.id, nom: j.nom, statut: statut(partie, j) });
  const ligne = (valeurBrute: number, d: Detenteur): LigneRecord => {
    const v = Math.floor(valeurBrute);
    if ('p' in d) {
      return { coord: { ...d.p.coord }, planete: d.p.nom, joueur: qui(m.joueurs[d.p.proprietaire]), valeur: v, ...(d.batiment ? { batiment: d.batiment } : {}) };
    }
    if ('j' in d) return { coord: { ...m.planetes[d.j.planetes[0]].coord }, joueur: qui(d.j), valeur: v };
    const coord = coordDeCle(d.cle);
    const p = planeteEn(m, coord);
    return { coord, ...(p && !p.detruite ? { planete: p.nom, joueur: qui(m.joueurs[p.proprietaire]) } : {}), valeur: v };
  };
  const vue: VueStatistiques = { ...AUCUN };
  for (const [id, { valeur: v, qui: d, egaux }] of tetes) vue[id] = { ...ligne(v, d), ...(egaux > 0 ? { exaequo: egaux } : {}) };
  return vue;
}

/** Unités d'une file sorties avant la date `t` depuis la dernière mise à jour de la planète, lot par lot (comme `mettreAJour` les livrerait). */
function sorties(file: LotChantier[], t: number, recevoir: (lot: LotChantier, n: number) => void): void {
  let debut = file[0]?.debut ?? t;
  for (const lot of file) {
    const finis = Math.min(lot.restant, Math.max(0, Math.floor((t - debut) / lot.dureeUnitaire + 1e-9)));
    if (finis > 0) recevoir(lot, finis);
    if (finis < lot.restant) return;
    debut += lot.restant * lot.dureeUnitaire;
  }
}
