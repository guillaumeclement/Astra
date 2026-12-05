/** Recherches des bots : objectifs selon le profil, colonies voulues (Astrophysique), file de recherches. */
import { IDS_RECHERCHES, MAGIE, RECHERCHES, RESSOURCES, VAISSEAUX, VALEUR, res, type IdRecherche, type Res } from '../contenu.ts';
import { annulerRecherche, lancerRecherche, mettreRechercheEnFile } from '../commandes.ts';
import { coutNiveau, crediter, debitTresor, disponible, dureeRecherche, entrees, laboratoireDe, peutPayer, prerequisOk, valeur } from '../economie.ts';
import { IA, actif } from './reglages.ts';
import { type Ctx, RARES, meilleurePlanete, noterBesoin } from './contexte.ts';
import type { Planete } from '../types.ts';

/** Production horaire d'une planète, valorisée (métal ×1, cristal ×1,5, hydrogène ×3…). */
function productionValorisee(p: Planete): number {
  let v = 0;
  for (const r of RESSOURCES) v += Math.max(0, p.prodParSec[r]) * VALEUR[r];
  return v * 3600;
}

/**
 * Niveau d'Astrophysique visé (29/11/2026) : celui qui autorise une planète de plus, quand ses planètes
 * le valent. La plus faible doit atteindre IA.colonieDeveloppement de la médiane : une colonie fraîche est
 * toujours la plus faible, il la laisse grandir avant la suivante. Et la planète suivante doit coûter au
 * plus IA.colonieJoursMax jours de sa production : chaque planète coûte environ trois fois la précédente,
 * il s'arrête de lui-même. Sinon, il ne vise pas plus que ce qu'il a. Avant, l'objectif suivait la mine
 * de métal (mine / 2 × (0,5 + 0,5 × goût pour la colonisation)) : les bots installés plafonnaient à 6
 * (corrupteurs) à 9 planètes au jour 180 à ×8, les tortues s'arrêtant d'elles-mêmes à 7.
 */
function objectifAstrophysique(ctx: Ctx): number {
  const { j, planetes } = ctx;
  const actuel = j.recherches.astrophysique;
  const prods = planetes.map(productionValorisee).sort((a, b) => a - b);
  if (prods.length > 1 && prods[0] < IA.colonieDeveloppement * prods[Math.floor(prods.length / 2)]) return actuel;
  // maxPlanetes = 1 + ⌊(Astrophysique + 1) / 2⌋ : une planète de plus demande le niveau 2 × planètes − 1.
  const voulu = 2 * planetes.length - 1;
  if (voulu <= actuel) return actuel;
  let cout = valeur(VAISSEAUX.colonisateur.cout);
  for (let a = actuel + 1; a <= voulu; a++) cout += valeur(coutNiveau(RECHERCHES.astrophysique, a));
  const parJour = prods.reduce((s, x) => s + x, 0) * 24;
  return cout <= IA.colonieJoursMax * parJour ? voulu : actuel;
}

/** Les recherches que le bot vise, de la plus en retard sur ses objectifs à la moins, et son meilleur laboratoire. */
export function recherchesVisees(ctx: Ctx): Ctx['recherches'] {
  const { j, bot, profil, progression: n } = ctx;
  const labo = meilleurePlanete(ctx.planetes, (p) => p.batiments.laboratoire);
  if (labo.batiments.laboratoire === 0) return null;
  const offensif = profil.agressivite >= 0.3;
  // Le corrupteur : Espionnage pour voir les bâtiments et détourner davantage, Divination pour des rapports plus fins.
  const corrupteur = profil.corruption !== undefined;
  const mil = profil.rechercheMilitaire;
  const garnison = Object.keys(ctx.composition.garnison).map((id) => VAISSEAUX[id as keyof typeof VAISSEAUX]);
  const mages = garnison.some((d) => d.sort) || Object.keys(ctx.composition.magie).length > 0;
  const troupes = garnison.some((d) => !d.sort);
  const arc = profil.arcanes;
  const objectifs: Record<IdRecherche, number> = {
    energie: Math.floor(n / 3) + 1,
    // Informatique 10 ouvre la fabrique moléculaire : tous les profils y viennent.
    informatique: Math.floor(n / 3) + 1,
    espionnage: corrupteur ? Math.max(6, Math.floor(n / 1.5)) : Math.max(4, Math.floor(n / (offensif ? 2.5 : 4))),
    propulsion: Math.floor(n / 2.2) + 1,
    armement: Math.floor((n / 2.5) * mil),
    bouclier: Math.floor((n / 3) * mil),
    blindage: Math.floor((n / 2.5) * mil),
    // Les colonies : une planète de plus quand ses planètes la valent (voir `objectifAstrophysique`).
    astrophysique: objectifAstrophysique(ctx),
    // Les pillards ont besoin de soute ; les autres s'en servent pour leurs transports.
    soutes: Math.floor(n / (offensif ? 3 : 6)),
    arcanes: mages ? Math.floor(n / (arc?.pasArcanes ?? 4)) : 0,
    // Divination 3 montre la composition des flottes qui l'attaquent : tous y viennent, pour décider de tenir ou non (voir `defendre`).
    divination: Math.max(arc ? Math.floor(n / arc.pasDivination) : offensif || corrupteur ? Math.floor(n / 5) : 0, n >= IA.divinationDes && actif(ctx.m, j, 'defense') ? MAGIE.niveauFlottesHostiles : 0),
    entrainementMystique: arc ? Math.floor(n / arc.pasEntrainement) : troupes ? Math.floor(n / (profil.partGarnison >= 0.1 ? 3 : 5)) : 0,
    fissionControlee: Math.floor(n / 5),
    ogives: offensif ? Math.floor(n / 5) : 0,
    // Technologies du 3 décembre 2026, chacune derrière son interrupteur.
    // Le réseau : un niveau par colonie qui peut porter un laboratoire.
    reseauLaboratoires: actif(ctx.m, j, 'reseauLaboratoires') ? Math.min(ctx.planetes.length - 1, Math.floor(n / IA.pasReseau)) : 0,
    // La Cryptographie : d'abord ceux qui vivent de leurs hackers ; les autres, pour garder leur trésor.
    cryptographie: actif(ctx.m, j, 'cryptographie') ? Math.floor(n / (profil.partHackers >= IA.partHackersCrypto ? IA.pasCryptoHackers : IA.pasCrypto)) : 0,
    // La Postcombustion : les pillards, dont les cargos font la vitesse ; les autres, pour leurs transports.
    postcombustion: actif(ctx.m, j, 'postcombustion') ? Math.floor(n / (offensif ? IA.pasPostcombustionOffensif : IA.pasPostcombustion)) : 0,
    // La Fortification : à la mesure de ce qu'il met dans ses défenses.
    fortification: actif(ctx.m, j, 'fortification') && profil.partDefense > 0 ? Math.floor(n / (profil.partDefense >= IA.partDefenseFortification ? IA.pasFortificationDefensif : IA.pasFortification)) : 0,
  };
  // Une recherche visée mais pas encore possible transmet sa priorité (et au besoin son niveau) à ses prérequis
  // de recherche manquants, de proche en proche. Sans cela, l'Astrophysique, qui demande Espionnage 4, n'entrait
  // jamais dans la liste et l'Espionnage, peu visé, ne montait pas : la moitié des bots n'avaient qu'une planète au
  // jour 5 à ×8.
  const priorite = Object.fromEntries(IDS_RECHERCHES.map((id) => [id, objectifs[id] - j.recherches[id]])) as Record<IdRecherche, number>;
  // Une colonie voulue passe en tête : son objectif n'est qu'à un ou deux niveaux, et la condition de coût
  // (`objectifAstrophysique`) l'empêche d'accaparer longtemps le laboratoire.
  if (priorite.astrophysique > 0) priorite.astrophysique = Math.max(...IDS_RECHERCHES.map((id) => priorite[id])) + 1;
  for (let tour = 0; tour < 4; tour++) {
    for (const id of IDS_RECHERCHES) {
      if (priorite[id] <= 0) continue;
      for (const [pid, n] of entrees(RECHERCHES[id].prerequis.recherches ?? {})) {
        if (j.recherches[pid] >= n) continue;
        objectifs[pid] = Math.max(objectifs[pid], n);
        priorite[pid] = Math.max(priorite[pid], priorite[id], n - j.recherches[pid]);
      }
    }
  }
  const candidats: { id: IdRecherche; score: number }[] = [];
  for (const id of IDS_RECHERCHES) {
    const ecart = objectifs[id] - j.recherches[id];
    if (ecart <= 0 || !prerequisOk(j, labo, RECHERCHES[id].prerequis)) continue;
    candidats.push({ id, score: Math.max(ecart, priorite[id]) + bot.rng.reel() });
  }
  candidats.sort((a, b) => b.score - a.score);
  const classes = candidats.map(({ id }) => ({ id, cout: coutNiveau(RECHERCHES[id], j.recherches[id] + 1) }));
  return { labo, candidats: actif(ctx.m, j, 'recherchesCourtes') ? courtesDabord(ctx, labo, classes) : classes };
}

/**
 * Le laboratoire ne mène qu'une recherche à la fois, et chaque niveau dure deux fois plus que le précédent :
 * la plus en retard sur son objectif peut le prendre des semaines pendant que d'autres, visées elles aussi,
 * ne demanderaient que quelques heures. Une recherche longue (plus de `IA.rechercheLongue`) passe donc
 * après celles qui durent `IA.rechercheCourteFacteur` fois moins ; l'ordre du classement vaut pour le reste.
 * La comparaison se refait à chaque rang, avec la plus courte de celles qui restent.
 */
function courtesDabord<T extends { cout: Res }>(ctx: Ctx, labo: Planete, classes: readonly T[]): T[] {
  const niveau = laboratoireDe(ctx.m, ctx.j, labo);
  const restantes = classes.map((c) => ({ c, duree: dureeRecherche(ctx.m, c.cout, niveau) }));
  if (restantes.every((x) => x.duree <= IA.rechercheLongue)) return [...classes];
  const ordre: T[] = [];
  while (restantes.length > 0) {
    const courte = Math.min(...restantes.map((x) => x.duree));
    const i = restantes.findIndex((x) => x.duree <= IA.rechercheLongue || x.duree <= IA.rechercheCourteFacteur * courte);
    ordre.push(restantes.splice(i, 1)[0].c);
  }
  return ordre;
}

/**
 * Lance la meilleure recherche payable. S'il manque du mana ou de l'uranium, il
 * le fait venir au laboratoire et passe à la suivante. S'il manque autre chose
 * (souvent de l'hydrogène), il garde de côté le coût de la meilleure, fait
 * venir ce qui manque, et lance en attendant une autre recherche payable avec le
 * reste, à condition qu'elle soit finie avant que la meilleure soit payable.
 * Avant, il attendait sans rien lancer.
 */
export function choisirRecherche(ctx: Ctx): void {
  const { m, j } = ctx;
  if (!ctx.recherches || j.recherche) return;
  const { labo, candidats } = ctx.recherches;
  // Le laboratoire paie avec son stock, et les crédits avec le trésor (que toutes les planètes alimentent).
  const stock = disponible(m, labo);
  const debit = { ...labo.prodParSec, credits: debitTresor(m, j) };
  const garde = res();
  let attente = Infinity;
  let attendue = false;
  for (const { id, cout } of candidats) {
    const dispo = res();
    for (const r of RESSOURCES) dispo[r] = Math.max(0, stock[r] - garde[r]);
    if (peutPayer(dispo, cout)) {
      if (attendue && dureeRecherche(m, cout, laboratoireDe(m, j, labo)) > attente) continue;
      if (!lancerRecherche(m, j.id, labo.id, id).ok) return;
      remplirRecherches(ctx, labo, stock, garde, cout, id);
      return;
    }
    const rareManquant = RARES.some((r) => cout[r] > stock[r]);
    if (rareManquant) {
      for (const r of RARES) if (cout[r] > stock[r]) noterBesoin(ctx, labo, r, cout[r] - stock[r]);
      continue;
    }
    if (attendue) continue;
    // La meilleure recherche qui ne manque que de ressources ordinaires : il l'attend, ses autres planètes envoient le reste.
    for (const r of RESSOURCES) if (cout[r] > stock[r]) noterBesoin(ctx, labo, r, cout[r] - stock[r]);
    crediter(garde, cout);
    attendue = true;
    attente = 0;
    for (const r of RESSOURCES) {
      const manque = cout[r] - stock[r];
      if (manque > 0) attente = Math.max(attente, debit[r] > 0 ? manque / debit[r] : Infinity);
    }
  }
}

/**
 * Après la recherche lancée, il met en file les suivantes qu'il peut déjà payer (sans toucher à ce
 * qu'il garde pour la meilleure, qu'il attend), jusqu'à 1 + 4 × sa compétence en tout : son
 * laboratoire ne reste plus vide entre deux réveils (seuls 4 % des bots avaient une recherche en
 * cours, une recherche ne durant que quelques minutes à ×8). Chacune est payée à son démarrage.
 */
function remplirRecherches(ctx: Ctx, labo: Planete, stock: Res, garde: Res, coutLancee: Res, lancee: IdRecherche): void {
  const { m, j } = ctx;
  if (!ctx.recherches) return;
  const max = 1 + Math.round(4 * ctx.traits.economie);
  const pris = res();
  crediter(pris, garde);
  crediter(pris, coutLancee);
  for (const { id, cout } of ctx.recherches.candidats) {
    if (1 + j.fileRecherches.length >= max) return;
    if (id === lancee) continue;
    const dispo = res();
    for (const r of RESSOURCES) dispo[r] = Math.max(0, stock[r] - pris[r]);
    if (!peutPayer(dispo, cout)) continue;
    if (!mettreRechercheEnFile(m, j.id, labo.id, id).ok) continue;
    crediter(pris, cout);
  }
}

/** Au réveil, une file de recherches dont la tête attend ses ressources est vidée : il choisit à nouveau. */
export function reprendreRecherches(ctx: Ctx): void {
  const { m, j } = ctx;
  while (!j.recherche && j.fileRecherches.length > 0) {
    const i = j.fileRecherches.length - 1;
    annulerRecherche(m, j.id, j.fileRecherches[i].id, i);
  }
}

/**
 * Mana que le laboratoire garde pour la recherche qu'il attend (aucune en cours) : celui de la première des
 * trois meilleures qui en coûte. Les autres planètes n'en gardent pas : elles en envoient au laboratoire.
 */
export function manaPourRecherche(ctx: Ctx, p: Planete): number {
  if (ctx.j.recherche || !ctx.recherches || ctx.recherches.labo !== p) return 0;
  return ctx.recherches.candidats.slice(0, 3).find((c) => c.cout.mana > 0)?.cout.mana ?? 0;
}
