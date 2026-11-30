/** Résolution des missions à l'arrivée des flottes, et retours. */
import { rythmeEco } from './temps.ts';
import { DEFENSES, INTERCEPTION, MAGIE, MISSILES, PILLABLES, REGLES, RESSOURCES, URANIUM, VAISSEAUX, res, type IdDefense, type IdUnite, type IdVaisseau, type Res } from './contenu.ts';
import { combattre, groupesCombat, niveauxMagie, salve, type GroupeApresCombat } from './combat.ts';
import { debarquer, leverOccupation } from './occupation.ts';
import {
  absorberMissiles,
  absorptionDome,
  ajouterDebrisDe,
  ajouterUnites,
  bouclierNucleaireA,
  bouclierNucleaireMax,
  capaciteCargo,
  capaciteLibre,
  crediter,
  debiter,
  detruireMissiles,
  entrees,
  hackersDe,
  mettreAJour,
  multiplier,
  nbUnites,
  pillable,
  total,
  tresor,
  uraniumMunitions,
  valeur,
} from './economie.ts';
import { cleCoord, creerPlanete, envoyerMessage, maxPlanetes, placesPrises, planeteEn, planifier } from './monde.ts';
import { noterPertes } from './bots/cycle.ts';
import { noterAdverses, noterAssaillants, noterRival } from './bots/memoire.ts';
import { echeance, pointDArrivee } from './interception.ts';
import { prendreReliques } from './reliques.ts';
import type { Agents, Coord, Flotte, Joueur, JournalMagie, Missiles, Monde, Piratage, Planete, Rapport, UnitesCombat, Vaisseaux } from './types.ts';

export function traiterArrivee(m: Monde, f: Flotte): void {
  const cible = planeteEn(m, f.cible);
  switch (f.mission) {
    case 'transport':
      if (cible) {
        mettreAJour(cible, m.t);
        crediter(cible.stock, f.cargaison);
        f.cargaison = res();
      }
      return renvoyer(m, f);

    case 'stationnement':
      // L'occupant renforce sa garnison.
      if (cible && cible.occupation?.occupant === f.proprietaire) {
        mettreAJour(cible, m.t);
        ajouterUnites(cible.garnison, f.vaisseaux);
        crediter(cible.stock, f.cargaison);
        return dissoudre(m, f);
      }
      if (cible && cible.proprietaire === f.proprietaire) {
        mettreAJour(cible, m.t);
        ajouterUnites(cible.abriParDefaut ? cible.abri : cible.vaisseaux, f.vaisseaux);
        crediter(cible.stock, f.cargaison);
        return dissoudre(m, f);
      }
      return renvoyer(m, f);

    case 'espionnage':
      if (cible && cible.proprietaire !== f.proprietaire) {
        mettreAJour(cible, m.t);
        rapportEspionnage(m, m.joueurs[f.proprietaire], cible, f.vaisseaux.sonde ?? 0, m.planetes[f.origine].coord);
      }
      return renvoyer(m, f);

    case 'attaque':
    case 'invasion':
      // Une planète occupée n'est tenue que par la garnison : son propriétaire aussi peut l'attaquer, pour la libérer.
      if (cible?.occupation) return cible.occupation.occupant === f.proprietaire ? renvoyer(m, f) : attaquerGarnison(m, f, cible);
      if (cible && cible.proprietaire !== f.proprietaire) return attaquer(m, f, cible);
      return renvoyer(m, f);

    case 'colonisation':
      return coloniser(m, f, cible);

    case 'recyclage':
      recycler(m, f);
      return renvoyer(m, f);

    case 'frappe':
      return frapper(m, f, cible);

    case 'interception':
      return rejoindre(m, f);
  }
}

export function traiterRetour(m: Monde, f: Flotte): void {
  const p = m.planetes[f.origine];
  mettreAJour(p, m.t);
  ajouterUnites(p.abriParDefaut ? p.abri : p.vaisseaux, f.vaisseaux);
  crediter(p.stock, f.cargaison);
  // Munitions inutilisées (flotte rappelée, cible disparue) : rendues.
  p.stock.uranium += f.munitions ?? 0;
  dissoudre(m, f);
}

function renvoyer(m: Monde, f: Flotte): void {
  f.enRetour = true;
  f.retour = m.t + (f.arrivee - f.depart);
  planifier(m, { t: f.retour, type: 'retourFlotte', flotte: f.id });
}

function dissoudre(m: Monde, f: Flotte): void {
  m.flottes.delete(f.id);
  m.joueurs[f.proprietaire].flottesEnVol--;
}

// ── Espionnage ──────────────────────────────────────────────────────────────

function rapportEspionnage(m: Monde, espion: Joueur, cible: Planete, nbSondes: number, origine: Coord): void {
  const defenseur = m.joueurs[cible.proprietaire];
  const detail =
    nbSondes + 2 * (espion.recherches.espionnage - defenseur.recherches.espionnage) + MAGIE.detailParNiveau * espion.recherches.divination;
  m.stats.espionnages++;
  const lieu = { coord: { ...cible.coord }, planete: cible.nom };
  envoyerMessage(m, defenseur, { type: 'espionnageSubi', ...lieu, espion: espion.nom, origine: { ...origine } });
  // Un bot retient la dernière sonde reçue par planète : une attaque peut suivre (voir bots/ia.ts).
  if (defenseur.bot) {
    const subis = defenseur.bot.espionnagesSubis.filter((e) => e.planete !== cible.id);
    subis.push({ planete: cible.id, espion: espion.id, t: m.t });
    defenseur.bot.espionnagesSubis = subis;
  }
  if (detail < 1) {
    // Sondes surclassées : aucun renseignement.
    envoyerMessage(m, espion, { type: 'espionnage', ...lieu, cible: defenseur.nom, rapport: null });
    return;
  }
  const r: Rapport = { t: m.t, planete: cible.id, proprietaire: defenseur.id, detail, ressources: ressourcesVues(m, cible) };
  const seuil = REGLES.detailRapport;
  if (detail >= seuil.flotte) {
    r.vaisseaux = { ...cible.vaisseaux };
    r.abri = { ...cible.abri };
  }
  if (detail >= seuil.defenses) {
    r.defenses = { ...cible.defenses };
    r.agents = agentsVus(m, cible);
    Object.assign(r, arsenal(m, cible));
  }
  if (detail >= seuil.batiments) r.batiments = { ...cible.batiments };
  if (detail >= seuil.recherches) r.recherches = { ...defenseur.recherches };
  // Un bot retient les unités qu'il voit chez les autres : sa flotte s'y adapte (voir bots/adaptation.ts).
  if (espion.bot) noterAdverses(espion.bot, r.vaisseaux, r.defenses);
  espion.rapports.set(cible.id, r);
  envoyerMessage(m, espion, { type: 'espionnage', ...lieu, cible: defenseur.nom, rapport: r });
}

/** Valeur d'une unité de combat (vaisseau, troupe ou défense). */
function valeurUnite(id: IdUnite): number {
  return valeur((Object.hasOwn(VAISSEAUX, id) ? VAISSEAUX[id as IdVaisseau] : DEFENSES[id as IdDefense]).cout);
}

/** Missiles en stock, bouclier anti-nucléaire et dômes d'une planète, tels qu'un rapport les montre. */
function arsenal(m: Monde, p: Planete): Pick<Rapport, 'missiles' | 'bouclierNucleaire' | 'dome'> {
  const dome = Math.floor(absorptionDome(p, m.joueurs[p.proprietaire].recherches.bouclier));
  return {
    missiles: { ...p.missiles },
    bouclierNucleaire: { valeur: Math.floor(bouclierNucleaireA(p, m.t, rythmeEco(m.config))), max: Math.floor(bouclierNucleaireMax(p)) },
    ...(dome > 0 ? { dome } : {}),
  };
}

// ── Attaque ─────────────────────────────────────────────────────────────────

function attaquer(m: Monde, f: Flotte, cible: Planete): void {
  const ja = m.joueurs[f.proprietaire];
  const jd = m.joueurs[cible.proprietaire];
  mettreAJour(cible, m.t);
  // Le piratage ne dépend pas de l'issue du combat : il a lieu à chaque attaque.
  const piratage = pirater(m, f, cible);
  const munitions = brulerMunitions(f, cible, jd);
  // Le rapport de combat montre au défenseur la flotte venue l'attaquer : un bot la retient, ses défenses s'y adaptent.
  if (jd.bot) noterAssaillants(jd.bot, f.vaisseaux);
  // Il la suit ensuite jusqu'à ce qu'elle se pose : il peut l'intercepter au retour.
  f.repereePar = jd.id;
  let troupes = 0;
  for (const [id, n] of entrees(f.vaisseaux)) if (VAISSEAUX[id].terrestre && !VAISSEAUX[id].sort && id !== 'maitreMagicien') troupes += n;
  if (troupes > 0) {
    m.stats.raidsAvecTroupes++;
    m.stats.troupesEngagees += troupes;
  }
  const r = combattre(
    groupesCombat(ja, f.vaisseaux, {}, munitions.attaquant.bonus),
    groupesCombat(jd, cible.vaisseaux, cible.defenses, munitions.defenseur.bonus),
    REGLES.rounds,
    m.rng,
    { attaquant: niveauxMagie(ja), defenseur: niveauxMagie(jd) },
    absorptionDome(cible, jd.recherches.bouclier),
  );
  m.stats.combats++;

  ja.bilan.raids++;
  jd.bilan.raidsSubis++;

  const debris = res();
  const unitesAttaquant: UnitesCombat[] = [];
  const unitesDefenseur: UnitesCombat[] = [];
  const reparees: Partial<Record<IdDefense, number>> = {};

  // Les unités mobiles survivantes, y compris celles gagnées par envoûtement,
  // reviennent à leur camp de fin de combat : la flotte, ou la planète.
  let pertesA = 0;
  let pertesD = 0;
  f.vaisseaux = {};
  for (const g of r.attaquant) {
    ajouterUnites(f.vaisseaux, { [g.unite as IdVaisseau]: g.nb });
    if (!g.converti) pertesA += (g.initial - g.nb) * valeur(VAISSEAUX[g.unite as IdVaisseau].cout);
    ajouterDebris(debris, g);
    unitesAttaquant.push({ unite: g.unite, avant: g.initial, apres: g.nb, ...(g.converti ? { converti: true } : {}) });
  }
  cible.vaisseaux = {};
  for (const g of r.defenseur) {
    if (g.estDefense) {
      // Une partie des défenses détruites est remise en état après le combat.
      const id = g.unite as IdDefense;
      const pertes = g.initial - g.nb;
      const remises = Math.min(pertes, Math.floor(pertes * REGLES.reconstructionDefenses + m.rng.reel()));
      fixer(cible.defenses, id, g.nb + remises);
      pertesD += (pertes - remises) * valeur(DEFENSES[id].cout);
      // Le rapport montre la fin du combat ; les défenses remises en état sont listées à part.
      unitesDefenseur.push({ unite: g.unite, avant: g.initial, apres: g.nb });
      if (remises > 0) reparees[id] = remises;
    } else {
      ajouterUnites(cible.vaisseaux, { [g.unite as IdVaisseau]: g.nb });
      if (!g.converti) pertesD += (g.initial - g.nb) * valeur(VAISSEAUX[g.unite as IdVaisseau].cout);
      ajouterDebris(debris, g);
      unitesDefenseur.push({ unite: g.unite, avant: g.initial, apres: g.nb, ...(g.converti ? { converti: true } : {}) });
    }
  }
  ja.bilan.pertes += pertesA;
  jd.bilan.pertes += pertesD;
  const magie = r.magie;
  const yAEuMagie = compterMagie(m, magie);

  const cle = cleCoord(cible.coord);
  if (total(debris) > 0) {
    const champ = m.debris.get(cle) ?? res();
    crediter(champ, debris);
    m.debris.set(cle, champ);
    ja.bot?.debrisConnus.push(cle);
    jd.bot?.debrisConnus.push(cle);
  }
  const butin = r.vainqueur === 'attaquant' ? piller(f, cible, ja.recherches.soutes) : res();
  // Gagner sur la planète qui porte une relique la fait passer aussitôt à l'attaquant, sur sa planète de départ.
  const depart = m.planetes[f.origine];
  const arrivee = !depart.detruite && depart.proprietaire === ja.id ? depart : m.planetes[ja.planetes[0]];
  const reliques = r.vainqueur === 'attaquant' && arrivee ? prendreReliques(m, cible, arrivee) : [];
  m.stats.pillage += valeur(butin);
  ja.bilan.pille += valeur(butin);
  jd.bilan.pillageSubi += valeur(butin);
  if (jd.bot) jd.bot.derniereAttaqueSubie = m.t;
  // Le bilan net de l'attaque décourage, ou rassure (voir bots/cycle.ts) : pertes moins butin et crédits piratés.
  const pirates = piratage?.credits ?? 0;
  if (ja.bot) noterPertes(ja.bot, m.t, pertesA - valeur(butin) - pirates);
  if (jd.bot) noterPertes(jd.bot, m.t, pertesD + valeur(butin) + pirates);
  // Il retient aussi qui l'a attaqué, d'où, et ce que cela lui a coûté (voir bots/memoire.ts).
  if (jd.bot) noterRival(jd.bot, m.t, ja.id, f.origine, pertesD + valeur(butin) + pirates);

  const rapport = {
    type: 'combat' as const,
    coord: { ...cible.coord },
    planete: cible.nom,
    attaquant: ja.nom,
    defenseur: jd.nom,
    vainqueur: r.vainqueur,
    rounds: r.rounds,
    unitesAttaquant,
    unitesDefenseur,
    ...(Object.keys(reparees).length > 0 ? { reparees } : {}),
    butin,
    debris,
    ...(yAEuMagie ? { magie } : {}),
    ...(piratage ? { piratage } : {}),
    ...(munitions.attaquant.uranium + munitions.defenseur.uranium > 0 ? { munitions } : {}),
    ...(r.absorbeDome > 0 ? { dome: Math.round(r.absorbeDome) } : {}),
    ...(reliques.length > 0 ? { reliques } : {}),
  };
  envoyerMessage(m, ja, { ...rapport, role: 'attaquant' });
  envoyerMessage(m, jd, { ...rapport, role: 'defenseur' });

  // L'attaquant a vu la planète : il en garde un rapport complet, de quoi revenir chercher ce qui reste (deuxième
  // vague). Le combat ne montre ni bâtiments ni recherches : ceux du rapport précédent restent, sinon la planète ne
  // pourrait plus être choisie pour un réseau avant d'être sondée à nouveau.
  const ancien = ja.rapports.get(cible.id);
  const garde = ancien?.proprietaire === jd.id ? ancien : undefined;
  ja.rapports.set(cible.id, {
    t: m.t,
    planete: cible.id,
    proprietaire: jd.id,
    detail: 99,
    ressources: ressourcesVues(m, cible),
    vaisseaux: { ...cible.vaisseaux },
    defenses: { ...cible.defenses },
    agents: agentsVus(m, cible),
    ...arsenal(m, cible),
    ...(garde?.batiments ? { batiments: garde.batiments } : {}),
    ...(garde?.recherches ? { recherches: garde.recherches } : {}),
    combat: true,
  });

  // Invasion : victorieuses, les troupes au sol débarquent et occupent la colonie ; les vaisseaux rentrent.
  if (f.mission === 'invasion') {
    m.stats.invasions++;
    if (r.vainqueur === 'attaquant') debarquer(m, ja, f, cible);
  }
  if (nbUnites(f.vaisseaux) === 0) dissoudre(m, f);
  else renvoyer(m, f);
}

/** Compte les sorts d'un combat dans les statistiques. Renvoie vrai si la magie a joué (le rapport la raconte). */
function compterMagie(m: Monde, magie: JournalMagie): boolean {
  for (const c of magie.conversions) {
    m.stats.conversions += c.nb;
    m.stats.valeurConvertie += c.nb * valeurUnite(c.unite);
  }
  for (const x of magie.kamikazes) m.stats.tuesParKamikazes += x.nb;
  for (const x of magie.martyrs ?? []) m.stats.martyrs += x.nb;
  const repousses = (magie.kamikazesExorcises?.attaquant ?? 0) + (magie.kamikazesExorcises?.defenseur ?? 0);
  const annules = magie.exorcismes.attaquant + magie.exorcismes.defenseur + repousses;
  m.stats.sortsAnnules += annules;
  const degatsMagiques = (magie.degatsMagiques?.attaquant ?? 0) + (magie.degatsMagiques?.defenseur ?? 0);
  const absorbeEgide = (magie.absorbeEgide?.attaquant ?? 0) + (magie.absorbeEgide?.defenseur ?? 0);
  m.stats.degatsMagiques += degatsMagiques;
  m.stats.absorbeEgide += absorbeEgide;
  // Sorts de combat : la déflagration, l'égide et l'invocation sont lancées dès qu'un camp a ces mages.
  const sortsDeCombat = magie.degatsMagiques !== undefined || magie.egide !== undefined || magie.invocation !== undefined;
  if (magie.conversions.length + magie.kamikazes.length + annules > 0 || sortsDeCombat) m.stats.combatsMagiques++;
  return magie.conversions.length + magie.kamikazes.length + (magie.martyrs?.length ?? 0) + annules > 0 || sortsDeCombat;
}

// ── Combats sans planète : interception, garnison ───────────────────────────

interface Duel {
  vainqueur: 'attaquant' | 'defenseur' | 'nul';
  rounds: number;
  survivantsAttaquant: Vaisseaux;
  survivantsDefenseur: Vaisseaux;
  unitesAttaquant: UnitesCombat[];
  unitesDefenseur: UnitesCombat[];
  pertesAttaquant: number;
  pertesDefenseur: number;
  debris: Res;
  /** Présent si la magie a joué. */
  magie?: JournalMagie;
}

/**
 * Combat entre deux ensembles d'unités mobiles, seuls : ni défenses, ni dôme. Compte les pertes dans les
 * bilans, laisse les débris en `coord`, et renvoie les survivants de chaque camp (unités envoûtées comprises).
 */
function duel(m: Monde, ja: Joueur, jd: Joueur, attaquant: Vaisseaux, defenseur: Vaisseaux, coord: Coord): Duel {
  const r = combattre(groupesCombat(ja, attaquant), groupesCombat(jd, defenseur), REGLES.rounds, m.rng, {
    attaquant: niveauxMagie(ja),
    defenseur: niveauxMagie(jd),
  });
  m.stats.combats++;
  const debris = res();
  const camp = (groupes: readonly GroupeApresCombat[]) => {
    const survivants: Vaisseaux = {};
    const unites: UnitesCombat[] = [];
    let pertes = 0;
    for (const g of groupes) {
      ajouterUnites(survivants, { [g.unite as IdVaisseau]: g.nb });
      if (!g.converti) pertes += (g.initial - g.nb) * valeur(VAISSEAUX[g.unite as IdVaisseau].cout);
      ajouterDebris(debris, g);
      unites.push({ unite: g.unite, avant: g.initial, apres: g.nb, ...(g.converti ? { converti: true } : {}) });
    }
    return { survivants, unites, pertes };
  };
  const a = camp(r.attaquant);
  const d = camp(r.defenseur);
  ja.bilan.pertes += a.pertes;
  jd.bilan.pertes += d.pertes;
  const yAEuMagie = compterMagie(m, r.magie);
  if (total(debris) > 0) {
    const cle = cleCoord(coord);
    const champ = m.debris.get(cle) ?? res();
    crediter(champ, debris);
    m.debris.set(cle, champ);
    ja.bot?.debrisConnus.push(cle);
    jd.bot?.debrisConnus.push(cle);
  }
  return {
    vainqueur: r.vainqueur,
    rounds: r.rounds,
    survivantsAttaquant: a.survivants,
    survivantsDefenseur: d.survivants,
    unitesAttaquant: a.unites,
    unitesDefenseur: d.unites,
    pertesAttaquant: a.pertes,
    pertesDefenseur: d.pertes,
    debris,
    ...(yAEuMagie ? { magie: r.magie } : {}),
  };
}

/** Rapport d'un duel, envoyé aux deux camps. */
function rapporterDuel(m: Monde, ja: Joueur, jd: Joueur, c: Duel, coord: Coord, planete: string, butin: Res, genre: { interception: true } | { garnison: true; sortie?: true }): void {
  const rapport = {
    type: 'combat' as const,
    coord: { ...coord },
    planete,
    attaquant: ja.nom,
    defenseur: jd.nom,
    vainqueur: c.vainqueur,
    rounds: c.rounds,
    unitesAttaquant: c.unitesAttaquant,
    unitesDefenseur: c.unitesDefenseur,
    butin,
    debris: c.debris,
    ...(c.magie ? { magie: c.magie } : {}),
    ...genre,
  };
  envoyerMessage(m, ja, { ...rapport, role: 'attaquant' });
  envoyerMessage(m, jd, { ...rapport, role: 'defenseur' });
}

/**
 * L'intercepteur arrive au point où sa proie va se poser, juste avant elle. Si elle n'y est pas (rappelée,
 * détruite, déjà posée), il rentre. Sinon les deux flottes se battent seules : ni défenses, ni dôme, ni
 * unités de la planète. Vainqueur, l'intercepteur prend la cargaison que ses soutes emportent ; une proie
 * qui survit garde ce que ses soutes restantes contiennent, et poursuit sa route.
 */
function rejoindre(m: Monde, f: Flotte): void {
  const ja = m.joueurs[f.proprietaire];
  const proie = f.proie === undefined ? undefined : m.flottes.get(f.proie);
  if (
    !proie ||
    proie.proprietaire === f.proprietaire ||
    cleCoord(pointDArrivee(m, proie)) !== cleCoord(f.cible) ||
    echeance(proie) < m.t ||
    echeance(proie) - m.t > 2 * INTERCEPTION.avance
  ) {
    m.stats.interceptionsManquees++;
    const coord = `[${f.cible.g}:${f.cible.s}:${f.cible.p}]`;
    envoyerMessage(m, ja, { type: 'info', titre: 'Interception manquée', texte: `La flotte visée n'est pas en ${coord}. La vôtre fait demi-tour.` });
    return renvoyer(m, f);
  }
  const jd = m.joueurs[proie.proprietaire];
  if (jd.bot) noterAssaillants(jd.bot, f.vaisseaux);
  // Chacun suit l'autre jusqu'à ce qu'il se pose.
  f.repereePar = jd.id;
  proie.repereePar = ja.id;
  const c = duel(m, ja, jd, f.vaisseaux, proie.vaisseaux, f.cible);
  f.vaisseaux = c.survivantsAttaquant;
  proie.vaisseaux = c.survivantsDefenseur;
  m.stats.interceptions++;

  // La cargaison : au vainqueur ce que ses soutes emportent ; à la proie qui survit, ce que les siennes contiennent encore.
  const butin = res();
  if (c.vainqueur === 'attaquant') {
    const place = capaciteLibre(f.vaisseaux, ja.recherches.soutes) - total(f.cargaison);
    const t = total(proie.cargaison);
    if (place > 0 && t > 0) {
      const part = Math.min(1, place / t);
      for (const k of RESSOURCES) butin[k] = Math.floor(proie.cargaison[k] * part);
      crediter(f.cargaison, butin);
    }
    proie.cargaison = res();
    m.stats.interceptionsGagnees++;
  } else {
    const place = capaciteLibre(proie.vaisseaux, jd.recherches.soutes);
    const t = total(proie.cargaison);
    if (t > place) for (const k of RESSOURCES) proie.cargaison[k] = Math.floor((proie.cargaison[k] * place) / t);
  }
  const pris = valeur(butin);
  m.stats.butinInterception += pris;
  ja.bilan.pille += pris;
  jd.bilan.pillageSubi += pris;
  if (ja.bot) noterPertes(ja.bot, m.t, c.pertesAttaquant - pris);
  if (jd.bot) {
    noterPertes(jd.bot, m.t, c.pertesDefenseur + pris);
    noterRival(jd.bot, m.t, ja.id, f.origine, c.pertesDefenseur + pris);
  }
  rapporterDuel(m, ja, jd, c, f.cible, planeteEn(m, f.cible)?.nom ?? '', butin, { interception: true });

  // Une flotte anéantie disparaît : son arrivée ou son retour, déjà planifié, sera ignoré.
  if (nbUnites(proie.vaisseaux) === 0) dissoudre(m, proie);
  if (nbUnites(f.vaisseaux) === 0) dissoudre(m, f);
  else renvoyer(m, f);
}

// ── Planète occupée ─────────────────────────────────────────────────────────

/** L'occupation est brisée : la garnison est battue, la colonie reste à son propriétaire. */
function briserOccupation(m: Monde, p: Planete, par: Joueur): void {
  const occupant = m.joueurs[p.occupation!.occupant];
  const proprietaire = m.joueurs[p.proprietaire];
  const lieu = `${p.nom} [${p.coord.g}:${p.coord.s}:${p.coord.p}]`;
  leverOccupation(m, p, false);
  m.stats.liberations++;
  envoyerMessage(m, occupant, { type: 'info', titre: 'Occupation brisée', texte: `${par.nom} a battu votre garnison sur ${lieu}.` });
  if (par !== proprietaire) envoyerMessage(m, proprietaire, { type: 'info', titre: 'Colonie libérée', texte: `${par.nom} a battu la garnison de ${occupant.nom} sur ${lieu}.` });
}

/**
 * Attaque d'une planète occupée : la flotte ne combat que la garnison de l'occupant (les défenses et les
 * unités du propriétaire ne se battent plus). Victorieuse, elle brise l'occupation, sans pillage ; si c'est
 * une invasion menée par un tiers, ses troupes débarquent à leur tour.
 */
function attaquerGarnison(m: Monde, f: Flotte, p: Planete): void {
  const ja = m.joueurs[f.proprietaire];
  const occupant = m.joueurs[p.occupation!.occupant];
  mettreAJour(p, m.t);
  if (f.mission === 'invasion') m.stats.invasions++;
  delete f.munitions; // elles ne servent que contre une planète qui se défend : rendues au retour
  f.repereePar = occupant.id;
  const c = duel(m, ja, occupant, f.vaisseaux, p.garnison, p.coord);
  f.vaisseaux = c.survivantsAttaquant;
  p.garnison = c.survivantsDefenseur;
  if (ja.bot) noterPertes(ja.bot, m.t, c.pertesAttaquant);
  if (occupant.bot) noterPertes(occupant.bot, m.t, c.pertesDefenseur);
  rapporterDuel(m, ja, occupant, c, p.coord, p.nom, res(), { garnison: true });
  if (c.vainqueur === 'attaquant') {
    briserOccupation(m, p, ja);
    if (f.mission === 'invasion' && ja.id !== p.proprietaire) debarquer(m, ja, f, p);
  }
  if (nbUnites(f.vaisseaux) === 0) dissoudre(m, f);
  else renvoyer(m, f);
}

/**
 * Sortie : toutes les unités du propriétaire restées sur sa planète occupée (à l'abri ou en position)
 * attaquent la garnison. Les survivants restent en position. Victorieuse, la sortie brise l'occupation.
 */
export function sortie(m: Monde, p: Planete): void {
  const proprietaire = m.joueurs[p.proprietaire];
  const occupant = m.joueurs[p.occupation!.occupant];
  mettreAJour(p, m.t);
  const unites: Vaisseaux = { ...p.vaisseaux };
  ajouterUnites(unites, p.abri);
  const c = duel(m, proprietaire, occupant, unites, p.garnison, p.coord);
  p.vaisseaux = c.survivantsAttaquant;
  p.abri = {};
  p.garnison = c.survivantsDefenseur;
  if (proprietaire.bot) noterPertes(proprietaire.bot, m.t, c.pertesAttaquant);
  if (occupant.bot) noterPertes(occupant.bot, m.t, c.pertesDefenseur);
  rapporterDuel(m, proprietaire, occupant, c, p.coord, p.nom, res(), { garnison: true, sortie: true });
  if (c.vainqueur === 'attaquant') briserOccupation(m, p, proprietaire);
}

/** Débris des unités mobiles détruites (pas de celles passées à l'adversaire). */
function ajouterDebris(debris: ReturnType<typeof res>, g: GroupeApresCombat): void {
  if (g.estDefense) return;
  const perdus = g.initial - g.nb - g.perduesParMagie;
  if (perdus <= 0) return;
  ajouterDebrisDe(debris, VAISSEAUX[g.unite as IdVaisseau].cout, perdus);
}

function fixer<K extends string>(o: Partial<Record<K, number>>, id: K, n: number): void {
  if (n > 0) o[id] = n;
  else delete o[id];
}

/**
 * Emporte jusqu'à `tauxPillage` de chaque ressource pillable (pas les crédits),
 * dans la limite de la soute laissée libre par les troupes, au prorata.
 */
function piller(f: Flotte, cible: Planete, soutes: number): ReturnType<typeof res> {
  const place = capaciteLibre(f.vaisseaux, soutes) - total(f.cargaison);
  const dispo = pillable(cible.stock);
  const t = total(dispo);
  if (place <= 0 || t <= 0) return res();
  const part = Math.min(1, place / t);
  const butin = res();
  for (const k of PILLABLES) butin[k] = Math.floor(dispo[k] * part);
  debiter(cible.stock, butin);
  crediter(f.cargaison, butin);
  return butin;
}

/**
 * Munitions à l'uranium. L'attaquant brûle celles qu'il a chargées au départ.
 * Le défenseur (Armement suffisant) puise dans le stock de sa planète ; s'il
 * n'en a pas assez, son bonus est réduit d'autant.
 */
function brulerMunitions(f: Flotte, cible: Planete, jd: Joueur): Record<'attaquant' | 'defenseur', { uranium: number; bonus: number }> {
  const attaquant = { uranium: f.munitions ?? 0, bonus: (f.munitions ?? 0) > 0 ? URANIUM.bonusMunitions : 0 };
  delete f.munitions;
  const defenseur = { uranium: 0, bonus: 0 };
  if (jd.recherches.armement >= URANIUM.armementMunitions) {
    const besoin = uraniumMunitions(cible.vaisseaux, cible.defenses);
    const part = besoin > 0 ? Math.min(1, cible.stock.uranium / besoin) : 0;
    if (part > 0) {
      defenseur.uranium = Math.floor(besoin * part);
      defenseur.bonus = URANIUM.bonusMunitions * part;
      cible.stock.uranium -= defenseur.uranium;
    }
  }
  return { attaquant, defenseur };
}

/**
 * Duel de hackers : tous ceux de l'attaquant contre tous ceux du défenseur
 * (ils travaillent en réseau, d'où qu'ils soient). Plus nombreux, les
 * attaquants virent `tauxPiratage` du trésor du défenseur sur le leur ; sinon,
 * rien. Renvoie null si aucun des deux camps n'a de hacker (rien à raconter).
 */
function pirater(m: Monde, f: Flotte, cible: Planete): Piratage | null {
  const ja = m.joueurs[f.proprietaire];
  const jd = m.joueurs[cible.proprietaire];
  const hackersAttaquant = hackersDe(m, ja);
  const hackersDefenseur = hackersDe(m, jd);
  if (hackersAttaquant === 0 && hackersDefenseur === 0) return null;
  // Le rapport de combat apprend au défenseur la force des pirates.
  if (jd.bot) jd.bot.hackersHostiles = Math.max(jd.bot.hackersHostiles, hackersAttaquant);
  let credits = 0;
  if (hackersAttaquant > hackersDefenseur) {
    credits = Math.floor(Math.max(0, tresor(m, jd)) * REGLES.tauxPiratage);
    jd.credits -= credits;
    ja.credits += credits;
    m.stats.piratage += credits;
    ja.bilan.pirate += credits;
    jd.bilan.pirateSubi += credits;
  }
  return { hackersAttaquant, hackersDefenseur, credits };
}

/** Ce qu'un rapport montre de la cible : son stock et le trésor de son propriétaire. */
function ressourcesVues(m: Monde, cible: Planete): Res {
  const credits = tresor(m, m.joueurs[cible.proprietaire]);
  return { ...cible.stock, credits };
}

/** Agents qu'un rapport montre : ceux de la planète, et les hackers de tout le joueur (ils défendent ensemble). */
function agentsVus(m: Monde, cible: Planete): Agents {
  const hackers = hackersDe(m, m.joueurs[cible.proprietaire]);
  const agents: Agents = { ...cible.agents };
  if (hackers > 0) agents.hacker = hackers;
  else delete agents.hacker;
  return agents;
}

// ── Frappe de missiles ──────────────────────────────────────────────────────

/**
 * Le bouclier anti-nucléaire arrête les missiles un par un, des plus légers
 * aux plus lourds ; un missile plus fort que ce qui reste passe et le vide.
 * Ceux qui passent frappent en une salve les défenses et les unités en
 * position. Pas de riposte, pas de remise en état des défenses.
 */
function frapper(m: Monde, f: Flotte, cible: Planete | undefined): void {
  m.flottes.delete(f.id); // les missiles ne reviennent pas (et n'occupaient pas de créneau)
  if (!cible || cible.proprietaire === f.proprietaire) return; // la cible a changé de mains entre-temps
  const ja = m.joueurs[f.proprietaire];
  const jd = m.joueurs[cible.proprietaire];
  mettreAJour(cible, m.t);
  m.stats.frappes++;

  const bouclierAvant = bouclierNucleaireA(cible, m.t, rythmeEco(m.config));
  const tires: Missiles = { ...f.missiles };
  const { arretes, passants: restants, reste: bouclier } = absorberMissiles(tires, bouclierAvant);
  for (const [id, n] of entrees(tires)) {
    m.stats.missilesTires += n;
    m.stats.valeurMissilesTires += n * valeur(MISSILES[id].cout);
  }
  for (const [, n] of entrees(arretes)) m.stats.missilesArretes += n;
  cible.bouclierNucleaire = { valeur: bouclier, t: m.t };
  // Contre-batterie : les missiles qui passent détruisent ceux du silo visé.
  const places = entrees(restants).reduce((s, [id, n]) => s + n * (MISSILES[id].destruction ?? 0), 0);
  const missilesDetruits = places > 0 ? detruireMissiles(cible.missiles, places) : {};
  const pertesAvant = jd.bilan.pertes;
  for (const [id, n] of entrees(missilesDetruits)) jd.bilan.pertes += n * valeur(MISSILES[id].cout);
  const passants = entrees(restants)
    .filter(([id]) => MISSILES[id].degats > 0)
    .map(([id, nb]) => ({ nb, attaque: MISSILES[id].degats }));

  const unites: UnitesCombat[] = [];
  const debris = res();
  if (passants.length > 0) {
    const apres = salve(passants, groupesCombat(jd, cible.vaisseaux, cible.defenses));
    for (const g of apres) {
      const perdus = g.initial - g.nb;
      if (g.estDefense) {
        fixer(cible.defenses, g.unite as IdDefense, g.nb); // pas de remise en état après une frappe
        jd.bilan.pertes += perdus * valeur(DEFENSES[g.unite as IdDefense].cout);
      } else {
        fixer(cible.vaisseaux, g.unite as IdVaisseau, g.nb);
        jd.bilan.pertes += perdus * valeur(VAISSEAUX[g.unite as IdVaisseau].cout);
        ajouterDebris(debris, g);
      }
      unites.push({ unite: g.unite, avant: g.initial, apres: g.nb });
    }
  }
  if (total(debris) > 0) {
    const cle = cleCoord(cible.coord);
    const champ = m.debris.get(cle) ?? res();
    crediter(champ, debris);
    m.debris.set(cle, champ);
  }
  m.stats.valeurDetruiteParMissiles += jd.bilan.pertes - pertesAvant;
  if (jd.bot) {
    jd.bot.derniereAttaqueSubie = m.t;
    noterPertes(jd.bot, m.t, jd.bilan.pertes - pertesAvant);
  }

  const rapport = {
    type: 'frappe' as const,
    coord: { ...cible.coord },
    planete: cible.nom,
    attaquant: ja.nom,
    defenseur: jd.nom,
    tires,
    arretes,
    bouclierAvant: Math.floor(bouclierAvant),
    bouclierApres: Math.floor(bouclier),
    unites,
    ...(Object.keys(missilesDetruits).length > 0 ? { missilesDetruits } : {}),
  };
  envoyerMessage(m, ja, { ...rapport, role: 'attaquant' });
  envoyerMessage(m, jd, { ...rapport, role: 'defenseur' });
}

// ── Colonisation et recyclage ───────────────────────────────────────────────

function coloniser(m: Monde, f: Flotte, cible: Planete | undefined): void {
  const j = m.joueurs[f.proprietaire];
  const coord = `[${f.cible.g}:${f.cible.s}:${f.cible.p}]`;
  if (cible || !f.vaisseaux.colonisateur || placesPrises(j) >= maxPlanetes(j)) {
    const raison = cible ? 'la position est déjà occupée' : "l'astrophysique ne permet pas une planète de plus";
    envoyerMessage(m, j, { type: 'info', titre: 'Colonisation échouée', texte: `Échec en ${coord} : ${raison}. La flotte fait demi-tour.` });
    return renvoyer(m, f);
  }
  const p = creerPlanete(m, j, f.cible, `Colonie ${j.planetes.length}`);
  ajouterUnites(f.vaisseaux, { colonisateur: 1 }, -1); // le colonisateur devient la colonie
  ajouterUnites(p.vaisseaux, f.vaisseaux);
  crediter(p.stock, REGLES.stockColonie);
  crediter(p.stock, f.cargaison);
  m.stats.colonisations++;
  if (p.gisements.mana > 0 || p.gisements.uranium > 0) m.stats.colonisationsGisement++;
  envoyerMessage(m, j, { type: 'info', titre: 'Nouvelle colonie', texte: `Une colonie a été fondée en ${coord}.` });
  dissoudre(m, f);
}

function recycler(m: Monde, f: Flotte): void {
  const cle = cleCoord(f.cible);
  const champ = m.debris.get(cle);
  if (!champ) return;
  const soutes = m.joueurs[f.proprietaire].recherches.soutes;
  const place = Math.min(capaciteCargo({ recycleur: f.vaisseaux.recycleur ?? 0 }, soutes), capaciteCargo(f.vaisseaux, soutes) - total(f.cargaison));
  const t = total(champ);
  if (place <= 0 || t <= 0) return;
  // Chaque ressource du champ dans la même proportion, autant que la soute en prend.
  const part = Math.min(1, place / t);
  const pris = multiplier(champ, part);
  debiter(champ, pris);
  crediter(f.cargaison, pris);
  if (total(champ) < 1) m.debris.delete(cle);
  m.stats.recyclage += total(pris);
}
