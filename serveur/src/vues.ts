/**
 * Vues : ce que le joueur a le droit de voir, mis en forme pour l'interface.
 * Ses planètes et ses flottes en détail ; pour le reste de l'univers, les
 * informations publiques (classement, carte, inactivité visible) et les flottes
 * qui le visent.
 */
import {
  BOURSE,
  carnet,
  cleCoord,
  coordDeCle,
  ECHANGEABLES,
  echeance,
  estInstalle,
  estPlaneteMere,
  flottesDAssaut,
  membreDe,
  DEFENSES,
  VAISSEAUX,
  sommeCouts,
  valeur,
  flottesReperees,
  interceptable,
  gisementsEn,
  richesse,
  temperatureEn,
  inactifVisible,
  MAGIE,
  partsReseaux,
  purgerBourse,
  maxFlottes,
  maxPlanetes,
  mettreAJour,
  nbUnites,
  placesPrises,
  planeteEn,
  pointDArrivee,
  protegeDe,
  reliquesSur,
  RESSOURCES,
  total,
  tresor,
  type Joueur,
  type Res,
  type TypeClassement,
} from '../../moteur/src/index.ts';
import type { Partie } from './partie.ts';
import type {
  StatutJoueur,
  VueBourse,
  VueCarte,
  VueClassement,
  VueCoalition,
  VueEtat,
  VueJoueurPublic,
  VueReperee,
  VueReseau,
  VueSysteme,
} from './protocole.ts';

export function vueEtat(partie: Partie): VueEtat {
  const m = partie.monde;
  const j = m.joueurs[partie.joueurId];
  const { lignes, rangs } = partie.classement();
  const planetes = j.planetes.map((id) => m.planetes[id]);
  for (const p of planetes) mettreAJour(p, m.t);
  // Verse au trésor les crédits produits par les planètes : leur stock n'en garde aucun.
  const credits = tresor(m, j);

  const flottes: VueEtat['flottes'] = [];
  const menaces: VueEtat['menaces'] = [];
  for (const f of m.flottes.values()) {
    const cible = planeteEn(m, f.cible);
    if (f.proprietaire === j.id) {
      const origine = m.planetes[f.origine];
      flottes.push({
        id: f.id,
        mission: f.mission,
        origine: { planete: origine.id, nom: origine.nom, coord: origine.coord },
        cible: { coord: f.cible, nom: cible?.nom ?? null, proprietaire: cible ? m.joueurs[cible.proprietaire].nom : null },
        vaisseaux: f.vaisseaux,
        ...(f.missiles ? { missiles: f.missiles } : {}),
        cargaison: f.cargaison,
        depart: f.depart,
        arrivee: f.arrivee,
        retour: f.retour,
        enRetour: f.enRetour,
        ...(f.coalition !== undefined ? { coalition: f.coalition } : {}),
      });
    } else if (!f.enRetour && cible?.proprietaire === j.id) {
      menaces.push({
        id: f.id,
        mission: f.mission,
        attaquant: m.joueurs[f.proprietaire].nom,
        origine: m.planetes[f.origine].coord,
        cible: { planete: cible.id, nom: cible.nom, coord: cible.coord },
        depart: f.depart,
        arrivee: f.arrivee,
        nbVaisseaux: nbUnites(f.vaisseaux),
        ...(f.missiles ? { nbMissiles: nbUnites(f.missiles) } : {}),
        ...(j.recherches.divination >= MAGIE.niveauFlottesHostiles && !f.missiles ? { vaisseaux: { ...f.vaisseaux } } : {}),
        interceptable: interceptable(f) && !protegeDe(m, j, m.joueurs[f.proprietaire]),
        ...(f.coalition !== undefined ? { coalition: f.coalition } : {}),
      });
    }
  }
  const reperees: VueReperee[] = flottesReperees(m, j).map(({ flotte: f, par }) => ({
    id: f.id,
    mission: f.mission,
    proprietaire: m.joueurs[f.proprietaire].nom,
    par,
    origine: { coord: m.planetes[f.origine].coord, nom: m.planetes[f.origine].nom },
    cible: f.cible,
    enRetour: f.enRetour,
    depart: f.enRetour ? f.retour - (f.trajet ?? f.arrivee - f.depart) : f.depart,
    echeance: echeance(f),
    lieu: pointDArrivee(m, f),
    nbVaisseaux: nbUnites(f.vaisseaux),
    ...((par === 'suivie' || j.recherches.divination >= MAGIE.niveauFlottesHostiles) && !f.missiles ? { vaisseaux: { ...f.vaisseaux } } : {}),
    interceptable: interceptable(f) && !protegeDe(m, j, m.joueurs[f.proprietaire]),
  }));
  reperees.sort((a, b) => a.echeance - b.echeance);
  flottes.sort((a, b) => prochaineEcheance(a) - prochaineEcheance(b));
  menaces.sort((a, b) => a.arrivee - b.arrivee);

  const reseaux: VueReseau[] = j.reseaux.map((id) => {
    const r = m.reseaux.get(id)!;
    const cible = m.planetes[r.cible];
    const origine = m.planetes[r.origine];
    return {
      id: r.id,
      origine: { planete: origine.id, nom: origine.nom },
      cible: { planete: cible.id, nom: cible.nom, coord: cible.coord, proprietaire: m.joueurs[cible.proprietaire].nom },
      espions: r.espions,
      depart: r.depart,
      arrivee: r.arrivee,
      retour: r.retour,
      taux: estInstalle(m, r) ? (partsReseaux(m, cible).find((x) => x.r === r)?.taux ?? 0) : 0,
      butin: arrondir(r.butin),
      potsDeVin: Math.round(r.potsDeVin),
      pertes: r.pertes,
    };
  });

  return {
    version: partie.version,
    t: m.t,
    origineMs: partie.origineMs,
    pause: partie.enPause,
    config: m.config,
    joueur: {
      id: j.id,
      nom: j.nom,
      points: lignes[(rangs.get(j.id) ?? 1) - 1]?.points ?? 0,
      rang: rangs.get(j.id) ?? 0,
      nbJoueurs: lignes.length,
      credits,
      recherches: j.recherches,
      recherche: j.recherche,
      fileRecherches: j.fileRecherches,
      flottesEnVol: j.flottesEnVol,
      flottesMax: maxFlottes(j),
      planetesMax: maxPlanetes(j),
      planetesPrises: placesPrises(j),
      messagesNonLus: j.messages.filter((x) => !x.lu).length,
    },
    planetes: planetes.map((p) => ({ ...p, infiltres: [] })),
    flottes,
    menaces,
    reperees,
    occupations: j.occupations.map((id) => {
      const p = m.planetes[id];
      return { planete: p.id, nom: p.nom, coord: p.coord, proprietaire: m.joueurs[p.proprietaire].nom, fin: p.occupation?.fin ?? m.t, garnison: p.garnison };
    }),
    reseaux,
    reliques: RESSOURCES.map((r) => {
      const id = m.reliques[r];
      const p = id === null ? null : m.planetes[id];
      if (!p) return { ressource: r, planete: null, detenteur: null, depuis: m.t };
      const d = m.joueurs[p.proprietaire];
      return { ressource: r, planete: { id: p.id, nom: p.nom, coord: { ...p.coord } }, detenteur: { id: d.id, nom: d.nom, statut: statut(partie, d) }, depuis: m.reliquesDepuis[r] };
    }),
    coalitions: vueCoalitions(partie),
  };
}

/**
 * Les coalitions telles que tous les voient. La vue ne modifie rien : celles que le moteur n'a pas encore
 * retirées (relique partie, repos fini) sont simplement laissées de côté.
 */
function vueCoalitions(partie: Partie): VueCoalition[] {
  const m = partie.monde;
  const moi = partie.joueurId;
  const public_ = (id: number): VueCoalition['chef'] => ({ id, nom: m.joueurs[id].nom, statut: statut(partie, m.joueurs[id]) });
  const vues: VueCoalition[] = [];
  for (const c of m.coalitions) {
    const p = m.planetes[c.planete];
    const reliques = p && !p.detruite && p.proprietaire === c.detenteur ? reliquesSur(m, p) : [];
    if (reliques.length === 0 || (c.repos !== null && m.t >= c.repos)) continue;
    const enRoute = c.rendezVous !== null && c.rendezVous > m.t ? flottesDAssaut(m, c) : [];
    const mienne = c.promesses.find((x) => x.joueur === moi);
    const membre = membreDe(c, moi);
    vues.push({
      id: c.id,
      chef: public_(c.chef),
      planete: { id: p.id, nom: p.nom, coord: { ...p.coord } },
      detenteur: public_(c.detenteur),
      reliques,
      expire: c.expire,
      promesses: c.promesses.length,
      promis: c.promesses.reduce((s, x) => s + x.valeur, 0),
      maPromesse: mienne ? { planete: mienne.planete, valeur: mienne.valeur } : null,
      membre,
      rendezVous: enRoute.length > 0 ? c.rendezVous : null,
      enRoute: enRoute.length,
      valeurEnRoute: enRoute.reduce((s, f) => s + valeur(sommeCouts(f.vaisseaux, VAISSEAUX)), 0),
      rapport:
        membre && c.repos === null && c.rapport?.vaisseaux && c.rapport.defenses ?
          { t: c.rapport.t, valeur: valeur(sommeCouts(c.rapport.vaisseaux, VAISSEAUX)) + valeur(sommeCouts(c.rapport.defenses, DEFENSES)) }
        : null,
      repos: c.repos,
    });
  }
  return vues;
}

function prochaineEcheance(f: { enRetour: boolean; arrivee: number; retour: number }): number {
  return f.enRetour ? f.retour : f.arrivee;
}

export function statut(partie: Partie, j: Joueur): StatutJoueur {
  if (j.id === partie.joueurId) return 'moi';
  if (inactifVisible(partie.monde, j)) return 'inactif';
  return protegeDe(partie.monde, partie.monde.joueurs[partie.joueurId], j) ? 'debutant' : 'actif';
}

function vuePublique(partie: Partie, j: Joueur): VueJoueurPublic {
  const { lignes, rangs } = partie.classement();
  const rang = rangs.get(j.id) ?? 0;
  return { id: j.id, nom: j.nom, points: Math.round(lignes[rang - 1]?.points ?? 0), rang, statut: statut(partie, j) };
}

export function vueCarte(partie: Partie): VueCarte {
  const m = partie.monde;
  const debris: VueCarte['debris'] = [];
  for (const [cle, champ] of m.debris) {
    const c = coordDeCle(cle);
    debris.push([c.g, c.s, c.p, Math.round(total(champ))]);
  }
  return {
    t: m.t,
    galaxies: m.config.galaxies,
    systemes: m.config.systemes,
    positions: m.config.positions,
    joueurs: m.joueurs.map((j) => vuePublique(partie, j)),
    planetes: m.planetes.filter((p) => !p.detruite).map((p) => [p.id, p.coord.g, p.coord.s, p.coord.p, p.proprietaire]),
    debris,
  };
}

export function vueSysteme(partie: Partie, g: number, s: number): VueSysteme | null {
  const m = partie.monde;
  if (!(g >= 1 && g <= m.config.galaxies && s >= 1 && s <= m.config.systemes)) return null;
  const positions: VueSysteme['positions'] = [];
  for (let p = 1; p <= m.config.positions; p++) {
    const coord = { g, s, p };
    const planete = planeteEn(m, coord);
    const champ = m.debris.get(cleCoord(coord));
    positions.push({
      p,
      planete: planete
        ? {
            id: planete.id,
            nom: planete.nom,
            temperature: planete.temperature,
            proprietaire: vuePublique(partie, m.joueurs[planete.proprietaire]),
            ...(reliquesSur(m, planete).length > 0 ? { reliques: reliquesSur(m, planete) } : {}),
            ...(estPlaneteMere(m, planete) ? { mere: true as const } : {}),
            ...(planete.occupation ? { occupant: m.joueurs[planete.occupation.occupant].nom } : {}),
          }
        : null,
      debris: champ ? arrondir(champ) : null,
      // Forage et enrichissement compris : un gisement foré se voit comme un autre.
      gisements: planete ? { mana: richesse('mana', planete), uranium: richesse('uranium', planete) } : gisementsEn(m.config.graine, coord),
      temperature: planete ? planete.temperature : temperatureEn(m.config.graine, coord),
    });
  }
  return { g, s, positions };
}

export function vueBourse(partie: Partie): VueBourse {
  const m = partie.monde;
  purgerBourse(m);
  const carnets = {} as VueBourse['carnets'];
  const historique = {} as VueBourse['historique'];
  for (const r of ECHANGEABLES) {
    carnets[r] = carnet(m, r);
    historique[r] = m.bourse.historique[r].slice(0, 12);
  }
  return {
    commission: BOURSE.commission,
    reference: m.bourse.reference,
    carnets,
    historique,
    mesOrdres: m.bourse.ordres.filter((o) => o.joueur === partie.joueurId),
  };
}

export function vueClassement(partie: Partie, type: TypeClassement, page: number, parPage = 50): VueClassement {
  const { lignes } = partie.classement(type);
  const debut = (page - 1) * parPage;
  return {
    type,
    total: lignes.length,
    page,
    parPage,
    lignes: lignes.slice(debut, debut + parPage).map((l, i) => ({
      id: l.joueur.id,
      nom: l.joueur.nom,
      points: Math.round(l.points),
      rang: debut + i + 1,
      statut: statut(partie, l.joueur),
      planetes: l.joueur.planetes.length,
      coord: { ...partie.monde.planetes[l.joueur.planetes[0]].coord },
    })),
  };
}

/** Page du classement où figure le joueur. */
export function pageDuJoueur(partie: Partie, type: TypeClassement, parPage = 50): number {
  const rang = partie.classement(type).rangs.get(partie.joueurId) ?? 1;
  return Math.ceil(rang / parPage);
}

function arrondir(r: Res): Res {
  const out = { ...r };
  for (const k of RESSOURCES) out[k] = Math.round(r[k]);
  return out;
}
