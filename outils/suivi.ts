// Partie suivie dans le temps : fait tourner un univers comme moteur/src/headless.ts et relève, tous les `pas` jours,
// la population, les profils, l'énergie, l'économie, la bourse, les missiles, la magie, l'espionnage et les reliques.
// Les relevés ne touchent pas à la partie (stocks calculés sans mise à jour) : la partie est la même que sans suivi.
// Ils sont réécrits dans <sortie>/suivi.json à chaque pas, si bien qu'une partie interrompue garde les siens ;
// la sauvegarde finale va dans <sortie>/partie.json. Rapport : node outils/suivi-rapport.ts <sortie>/suivi.json
// Usage : node outils/suivi.ts --sortie <dossier> [--bots 2000] [--jours 365] [--graine 1] [--pas 5] [--galaxies 8] [--vitesse-eco 1] [--vitesse-flottes 1]
//         [--sans <comportements des bots coupés, séparés par des virgules>] (voir IA.comportements)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { classement } from '../moteur/src/classement.ts';
import { DEFENSES, ECHANGEABLES, IDS_MISSILES, IDS_VAISSEAUX, MISSILES, RESSOURCES, VALEUR, VAISSEAUX, type IdEchangeable, type IdVaisseau, type Res } from '../moteur/src/contenu.ts';
import { debitActuel, sommeCouts, stockApres, valeur } from '../moteur/src/economie.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';
import { IA, type Comportement } from '../moteur/src/bots/reglages.ts';
import { serialiser } from '../moteur/src/sauvegarde.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { JOUR } from '../moteur/src/temps.ts';
import { creerUnivers } from '../moteur/src/univers.ts';
import type { Joueur, Monde, Planete, Stats } from '../moteur/src/types.ts';

const { values: o } = parseArgs({
  options: {
    sortie: { type: 'string' },
    bots: { type: 'string', default: '2000' },
    jours: { type: 'string', default: '365' },
    graine: { type: 'string', default: '1' },
    pas: { type: 'string', default: '5' },
    galaxies: { type: 'string', default: '8' },
    'vitesse-eco': { type: 'string', default: '1' },
    'vitesse-flottes': { type: 'string', default: '1' },
    sans: { type: 'string' },
  },
});
for (const c of o.sans?.split(',') ?? []) {
  if (!Object.hasOwn(IA.comportements, c)) throw new Error(`comportement inconnu : ${c}`);
  IA.comportements[c as Comportement] = false;
}
if (!o.sortie) throw new Error('--sortie <dossier> manquant');
mkdirSync(o.sortie, { recursive: true });
const jours = Number(o.jours);
const pas = Math.max(1, Number(o.pas));

const med = (x: number[]): number => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)] ?? 0;
const quantile = (x: number[], q: number): number => [...x].sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(x.length * q))] ?? 0;
const somme = (x: number[]): number => x.reduce((a, b) => a + b, 0);

/** Valeur des unités de ce groupe sur la planète, à l’abri comprises. */
function valeurDe(p: Planete, ids: readonly IdVaisseau[]): number {
  let v = 0;
  for (const id of ids) v += ((p.vaisseaux[id] ?? 0) + (p.abri[id] ?? 0)) * valeur(VAISSEAUX[id].cout);
  return v;
}
const TROUPES = IDS_VAISSEAUX.filter((id) => VAISSEAUX[id].terrestre && VAISSEAUX[id].cout.mana === 0);
const MAGES = IDS_VAISSEAUX.filter((id) => VAISSEAUX[id].terrestre && VAISSEAUX[id].cout.mana > 0);

/** Stock d'une planète à l'instant présent, sans toucher à la partie. */
function stockMaintenant(m: Monde, p: Planete): Res {
  return m.t > p.derniereMaj ? stockApres(p, m.t - p.derniereMaj) : p.stock;
}

function releve(m: Monde, calculS: number) {
  const planetes = m.planetes.filter((p) => !p.detruite);
  const stocks = new Map(planetes.map((p) => [p.id, stockMaintenant(m, p)]));
  const bots = m.joueurs.filter((j) => j.bot && !j.supprime && j.planetes.length > 0);
  const actifs = bots.filter((j) => !j.bot!.inactif);
  const points = new Map(classement(m).map((l) => [l.joueur.id, l.points]));
  const age = (j: Joueur): number => (m.t - j.arrivee) / JOUR;
  const planetesDe = (js: Joueur[]): Planete[] => js.flatMap((j) => j.planetes.map((id) => m.planetes[id]));

  // Profils (bots actifs).
  const profils: Record<string, unknown> = {};
  for (const profil of IDS_PROFILS) {
    const js = actifs.filter((j) => j.bot!.profil === profil);
    const ps = planetesDe(js);
    const pts = js.map((j) => points.get(j.id) ?? 0);
    // Stock (valeur) rapporté à la production de la planète, en heures.
    const stockH = ps
      .map((p) => {
        const d = debitActuel(p);
        const prod = RESSOURCES.reduce((a, r) => a + Math.max(0, d[r]) * VALEUR[r], 0) * 3600;
        return prod > 0 ? valeur(stocks.get(p.id)!) / prod : 0;
      })
      .filter((h) => h > 0);
    profils[profil] = {
      bots: js.length,
      ptsMed: med(pts),
      ptsMoy: js.length ? somme(pts) / js.length : 0,
      ptsMax: Math.max(0, ...pts),
      // Bots de moins de 30 jours : la progression des nouveaux venus face aux anciens.
      ptsMedNouveaux: med(js.filter((j) => age(j) < 30).map((j) => points.get(j.id) ?? 0)),
      nouveaux: js.filter((j) => age(j) < 30).length,
      planetes: js.length ? ps.length / js.length : 0,
      deficitEnergie: ps.length ? ps.filter((p) => p.energie.production < p.energie.consommation).length / ps.length : 0,
      stockHMed: med(stockH),
      // Bilans cumulés de tous les bots du profil, partis compris (un retiré garde son bilan) : ils ne font que croître.
      cumul: (() => {
        const tous = m.joueurs.filter((j) => j.bot?.profil === profil);
        return {
          raids: somme(tous.map((j) => j.bilan.raids)),
          raidsSubis: somme(tous.map((j) => j.bilan.raidsSubis)),
          pille: somme(tous.map((j) => j.bilan.pille)),
          pillageSubi: somme(tous.map((j) => j.bilan.pillageSubi)),
          pertes: somme(tous.map((j) => j.bilan.pertes)),
          // Corruption (valeur détournée par les réseaux, avant pots-de-vin) et piratage (crédits).
          corrompu: somme(tous.map((j) => j.bilan.corrompu)),
          corruptionSubie: somme(tous.map((j) => j.bilan.corruptionSubie)),
          pirate: somme(tous.map((j) => j.bilan.pirate)),
          pirateSubi: somme(tous.map((j) => j.bilan.pirateSubi)),
        };
      })(),
      missiles: somme(ps.map((p) => valeur(sommeCouts(p.missiles, MISSILES)))),
      silos: ps.filter((p) => p.batiments.siloMissiles > 0).length,
      generateurs: somme(ps.map((p) => p.batiments.generateurBouclier)),
      domes: somme(ps.map((p) => p.batiments.domeBouclier)),
      flotte: somme(ps.map((p) => valeur(sommeCouts(p.vaisseaux, VAISSEAUX)) + valeur(sommeCouts(p.abri, VAISSEAUX)))),
      defense: somme(ps.map((p) => valeur(sommeCouts(p.defenses, DEFENSES)))),
      hackers: somme(ps.map((p) => p.agents.hacker ?? 0)),
      // Réseaux de corruption en place ou en route, et espions (chez eux et en réseau).
      reseaux: somme(js.map((j) => j.reseaux.length)),
      espions: somme(ps.map((p) => p.agents.espion ?? 0)) + somme(js.flatMap((j) => j.reseaux.map((id) => m.reseaux.get(id)!.espions))),
      // Garnison : troupes (caserne) et unités magiques (tour des arcanes), comprises aussi dans `flotte`.
      troupes: somme(ps.map((p) => valeurDe(p, TROUPES))),
      mages: somme(ps.map((p) => valeurDe(p, MAGES))),
      nourritureMed: med(ps.map((p) => stockMaintenant(m, p).nourriture)),
    };
  }
  const premier = classement(m)[0];

  // Économie : production par jour et stocks des actifs, crédits en circulation (planètes et séquestre des achats).
  const pa = planetesDe(actifs);
  const prodJour = {} as Record<string, number>;
  const stockActifs = {} as Record<string, number>;
  for (const r of RESSOURCES) {
    prodJour[r] = somme(pa.map((p) => Math.max(0, debitActuel(p)[r]) * JOUR));
    stockActifs[r] = somme(pa.map((p) => stocks.get(p.id)![r]));
  }
  // Les crédits sont au trésor des joueurs ; les planètes n'en gardent que l'en-cours, versé à la prochaine lecture.
  stockActifs.credits += somme(actifs.map((j) => j.credits));
  const creditsPlanetes = somme(planetes.map((p) => stocks.get(p.id)!.credits)) + somme(m.joueurs.filter((j) => !j.supprime).map((j) => j.credits));
  const creditsSequestre = somme(m.bourse.ordres.filter((x) => x.sens === 'achat').map((x) => x.quantite * x.prix));

  // Bourse, par ressource.
  const bourse = {} as Record<IdEchangeable, unknown>;
  for (const r of ECHANGEABLES) {
    const ventes = m.bourse.ordres.filter((x) => x.ressource === r && x.sens === 'vente');
    const achats = m.bourse.ordres.filter((x) => x.ressource === r && x.sens === 'achat');
    bourse[r] = {
      reference: m.bourse.reference[r],
      base: VALEUR[r],
      dernier: m.bourse.historique[r][0]?.prix ?? null,
      meilleureVente: ventes.length ? ventes.reduce((a, x) => Math.min(a, x.prix), Infinity) : null,
      meilleurAchat: achats.length ? achats.reduce((a, x) => Math.max(a, x.prix), 0) : null,
      offre: somme(ventes.map((x) => x.quantite)),
      demande: somme(achats.map((x) => x.quantite)),
      ordresVente: ventes.length,
      ordresAchat: achats.length,
      vendeurs: new Set(ventes.map((x) => x.joueur)).size,
      acheteurs: new Set(achats.map((x) => x.joueur)).size,
      echange: { ...m.stats.echanges[r] },
    };
  }

  // Missiles en stock et en vol, magie en place, agents.
  const missilesStock = {} as Record<string, number>;
  for (const id of IDS_MISSILES) missilesStock[id] = somme(planetes.map((p) => p.missiles[id] ?? 0));
  let missilesEnVol = 0;
  for (const f of m.flottes.values()) for (const n of Object.values(f.missiles ?? {})) missilesEnVol += n ?? 0;
  const magiciens = {} as Record<string, number>;
  for (const id of ['maitreMagicien', 'envouteur', 'exorciste', 'kamikaze', 'technoPretre', 'mageOffensif', 'mageDefensif', 'invocateur', 'siphonneur', 'illusionniste'] as const) {
    magiciens[id] = somme(planetes.map((p) => (p.vaisseaux[id] ?? 0) + (p.abri[id] ?? 0)));
  }
  const agents = {} as Record<string, number>;
  for (const id of ['hacker', 'espion', 'contreEspion'] as const) agents[id] = somme(planetes.map((p) => p.agents[id] ?? 0));

  // Reliques : qui les détient (profil, rang, points) et depuis combien de jours ; appels de coalition ouverts.
  const rangs = new Map(classement(m).map((l, i) => [l.joueur.id, i + 1]));
  const reliques = RESSOURCES.map((r) => {
    const id = m.reliques[r];
    if (id === null) return { ressource: r, joueur: null };
    const j = m.joueurs[m.planetes[id].proprietaire];
    return {
      ressource: r,
      joueur: j.id,
      profil: j.bot?.profil ?? 'humain',
      inactif: j.bot?.inactif ?? false,
      rang: rangs.get(j.id) ?? 0,
      points: points.get(j.id) ?? 0,
      depuisJours: (m.t - m.reliquesDepuis[r]) / JOUR,
    };
  });

  const finis = planetes.every((p) => RESSOURCES.every((r) => Number.isFinite(stocks.get(p.id)![r])));
  const { echanges, ...compteurs } = m.stats;
  return {
    jour: Math.round(m.t / JOUR),
    calculS,
    memoireMo: Math.round(process.memoryUsage().heapUsed / 1e6),
    evenementsEnFile: m.file.taille,
    flottes: m.flottes.size,
    planetes: planetes.length,
    debris: { champs: m.debris.size, valeur: somme([...m.debris.values()].map(valeur)) },
    population: {
      actifs: actifs.length,
      inactifs: bots.length - actifs.length,
      ageMed: med(actifs.map(age)),
      ageP90: quantile(actifs.map(age), 0.9),
    },
    premier: premier ? { profil: premier.joueur.bot?.profil ?? 'humain', points: premier.points } : null,
    profils,
    prodJour,
    stockActifs,
    credits: { planetes: creditsPlanetes, sequestre: creditsSequestre },
    bourse,
    ordresOuverts: m.bourse.ordres.length,
    missilesStock,
    missilesEnVol,
    magiciens,
    agents,
    reseaux: m.reseaux.size,
    reliques,
    coalitions: m.coalitions.filter((c) => c.repos === null).length,
    compteurs: compteurs as Omit<Stats, 'echanges'>,
    valeursFinies: finis,
  };
}

const m = creerUnivers({
  nbBots: Number(o.bots),
  graine: Number(o.graine),
  vitesseEco: Number(o['vitesse-eco']),
  vitesseFlotte: Number(o['vitesse-flottes']),
  galaxies: Number(o.galaxies),
  avecJoueur: false,
});
console.log(`${m.config.nbBots} bots · ${m.config.galaxies} galaxies · économie ×${m.config.vitesseEco} · flottes ×${m.config.vitesseFlotte} · graine ${m.config.graine} · ${jours} jours, relevé tous les ${pas} jours${o.sans ? ` · sans ${o.sans}` : ''}`);
const releves: ReturnType<typeof releve>[] = [];
const debut = performance.now();
for (let jour = pas; jour <= jours; jour += pas) {
  avancerJusqua(m, jour * JOUR);
  const r = releve(m, Math.round((performance.now() - debut) / 1000));
  releves.push(r);
  writeFileSync(join(o.sortie, 'suivi.json'), JSON.stringify(releves));
  const pr = r.profils as Record<string, { ptsMed: number }>;
  console.log(
    `jour ${String(r.jour).padStart(3)} · ${Math.round(r.calculS / 60)} min · ${r.memoireMo} Mo · actifs ${r.population.actifs} · ` +
      `médianes ${IDS_PROFILS.map((p) => `${p} ${Math.round(pr[p].ptsMed / 1000)} k`).join(', ')} · ` +
      `frappes ${r.compteurs.frappes} · envoûtés ${r.compteurs.conversions} · transactions ${r.compteurs.transactions}`,
  );
}
console.log(`Calcul : ${((performance.now() - debut) / 60000).toFixed(0)} min`);
try {
  const texte = serialiser(m, Date.now() - m.t * 1000);
  writeFileSync(join(o.sortie, 'partie.json'), texte);
  console.log(`Sauvegarde : ${join(o.sortie, 'partie.json')} (${(texte.length / 1e6).toFixed(0)} Mo)`);
} catch (e) {
  // Un très grand univers peut dépasser la taille maximale d'une chaîne : les relevés restent.
  console.log(`Sauvegarde impossible : ${(e as Error).message}`);
}
