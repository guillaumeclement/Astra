// Rapport des relevés d'une partie suivie (outils/suivi.ts) : une ligne par période, section par section.
// Usage : node outils/suivi-rapport.ts <suivi.json> [jours par ligne (30)]
import { readFileSync } from 'node:fs';
import { ECHANGEABLES, IDS_MISSILES, RESSOURCES } from '../moteur/src/contenu.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

type Cumul = { raids: number; raidsSubis: number; pille: number; pillageSubi: number; pertes: number };
type Profil = Record<
  'ptsMed' | 'ptsMoy' | 'ptsMax' | 'ptsMedNouveaux' | 'nouveaux' | 'planetes' | 'deficitEnergie' | 'stockHMed' | 'missiles' | 'silos' | 'generateurs' | 'domes' | 'flotte' | 'defense',
  number
> &
  Partial<Cumul> & { cumul?: Cumul; troupes?: number; mages?: number; nourritureMed?: number };
type Marche = {
  reference: number;
  base: number;
  meilleureVente: number | null;
  meilleurAchat: number | null;
  offre: number;
  demande: number;
  vendeurs: number;
  acheteurs: number;
  echange: { quantite: number; credits: number };
};
type Releve = {
  jour: number;
  calculS: number;
  memoireMo: number;
  evenementsEnFile: number;
  flottes: number;
  planetes: number;
  debris: { champs: number; valeur: number };
  population: { actifs: number; inactifs: number; ageMed: number; ageP90: number };
  premier: { profil: string; points: number } | null;
  profils: Record<string, Profil>;
  prodJour: Record<string, number>;
  stockActifs: Record<string, number>;
  credits: { planetes: number; sequestre: number };
  bourse: Record<string, Marche>;
  ordresOuverts: number;
  missilesStock: Record<string, number>;
  missilesEnVol: number;
  magiciens: Record<string, number>;
  agents: Record<string, number>;
  reseaux: number;
  compteurs: Record<string, number>;
  valeursFinies: boolean;
};

const tous = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Releve[];
const periode = Number(process.argv[3] ?? 30);
const lignes = tous.filter((r) => r.jour % periode === 0 || r === tous.at(-1));
const precedent = (r: Releve): Releve | undefined => {
  const i = lignes.indexOf(r);
  return i > 0 ? lignes[i - 1] : undefined;
};
const jours = (r: Releve): number => r.jour - (precedent(r)?.jour ?? 0);
/** Accroissement d'un compteur sur la période de la ligne, par jour. */
const parJour = (r: Releve, f: (x: Releve) => number): number => (f(r) - (precedent(r) ? f(precedent(r)!) : 0)) / jours(r);

const k = (n: number): string => {
  const a = Math.abs(n);
  return a >= 1e12 ? `${(n / 1e12).toFixed(1)} T` : a >= 1e9 ? `${(n / 1e9).toFixed(1)} G` : a >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : a >= 1e4 ? `${(n / 1e3).toFixed(0)} k` : n.toFixed(a < 10 && a % 1 ? 2 : 0);
};
const pct = (x: number): string => `${Math.round(100 * x)} %`;
function tableau(titre: string, entetes: string[], rangee: (r: Releve) => (string | number)[]): void {
  const cellules = lignes.map((r) => [String(r.jour), ...rangee(r).map((v) => (typeof v === 'number' ? k(v) : v))]);
  const tete = ['jour', ...entetes];
  const largeurs = tete.map((t, i) => Math.max(t.length, ...cellules.map((c) => c[i].length)));
  console.log(`\n${titre}`);
  console.log(tete.map((t, i) => t.padStart(largeurs[i])).join('  '));
  for (const c of cellules) console.log(c.map((v, i) => v.padStart(largeurs[i])).join('  '));
}
const c = (r: Releve, id: string): number => r.compteurs[id] ?? 0;
/** Bilans cumulés d'un profil : tous ses bots, partis compris (les premiers relevés ne comptaient que les actifs). */
const cumul = (r: Releve, p: string): Cumul => r.profils[p].cumul ?? (r.profils[p] as unknown as Cumul);

tableau(
  'Population et calcul',
  ['calcul', 'mémoire', 'événements', 'flottes', 'planètes', 'actifs', 'inactifs', 'âge méd.', 'âge p90', 'abandons/j', 'n°1'],
  (r) => [
    `${Math.round(r.calculS / 60)} min`,
    `${r.memoireMo} Mo`,
    r.evenementsEnFile,
    r.flottes,
    r.planetes,
    r.population.actifs,
    r.population.inactifs,
    `${Math.round(r.population.ageMed)} j`,
    `${Math.round(r.population.ageP90)} j`,
    parJour(r, (x) => c(x, 'abandons')).toFixed(1),
    r.premier ? `${r.premier.profil} ${k(r.premier.points)}` : '—',
  ],
);

tableau('Points médians par profil (bots de moins de 30 jours entre parenthèses)', [...IDS_PROFILS], (r) =>
  IDS_PROFILS.map((p) => `${k(r.profils[p].ptsMed)} (${r.profils[p].nouveaux ? k(r.profils[p].ptsMedNouveaux) : '—'})`),
);
tableau('Points moyens et maximum par profil', [...IDS_PROFILS], (r) => IDS_PROFILS.map((p) => `${k(r.profils[p].ptsMoy)} / ${k(r.profils[p].ptsMax)}`));
tableau('Planètes par bot · part en déficit d’énergie · stock médian en heures de production', [...IDS_PROFILS], (r) =>
  IDS_PROFILS.map((p) => `${r.profils[p].planetes.toFixed(1)} · ${pct(r.profils[p].deficitEnergie)} · ${Math.round(r.profils[p].stockHMed)} h`),
);

tableau('Production par jour des bots actifs', [...RESSOURCES], (r) => RESSOURCES.map((x) => r.prodJour[x]));
tableau('Stock des bots actifs, en jours de production', [...RESSOURCES], (r) =>
  RESSOURCES.map((x) => (r.prodJour[x] > 0 ? (r.stockActifs[x] / r.prodJour[x]).toFixed(1) : '—')),
);
tableau('Crédits', ['en circulation', 'séquestre', 'produits/j', 'commissions/j', 'piratés/j', 'soldes/j', 'pots-de-vin/j'], (r) => [
  r.credits.planetes,
  r.credits.sequestre,
  r.prodJour.credits,
  parJour(r, (x) => c(x, 'commissions')),
  parJour(r, (x) => c(x, 'piratage')),
  parJour(r, (x) => c(x, 'soldes')),
  parJour(r, (x) => c(x, 'potsDeVin')),
]);

tableau('Bourse : prix de référence (× valeur de base)', [...ECHANGEABLES], (r) =>
  ECHANGEABLES.map((x) => `${r.bourse[x].reference.toFixed(2)} (${(r.bourse[x].reference / r.bourse[x].base).toFixed(2)}×)`),
);
tableau('Bourse : meilleur achat / meilleure vente', [...ECHANGEABLES], (r) =>
  ECHANGEABLES.map((x) => `${r.bourse[x].meilleurAchat?.toFixed(2) ?? '—'} / ${r.bourse[x].meilleureVente?.toFixed(2) ?? '—'}`),
);
tableau('Bourse : quantité échangée par jour (en % de la production des actifs)', [...ECHANGEABLES], (r) =>
  ECHANGEABLES.map((x) => {
    const q = parJour(r, (y) => y.bourse[x].echange.quantite);
    return `${k(q)} (${r.prodJour[x] > 0 ? ((100 * q) / r.prodJour[x]).toFixed(1) : '—'} %)`;
  }),
);
tableau('Bourse : offre / demande au carnet (vendeurs / acheteurs)', [...ECHANGEABLES], (r) =>
  ECHANGEABLES.map((x) => `${k(r.bourse[x].offre)} / ${k(r.bourse[x].demande)} (${r.bourse[x].vendeurs}/${r.bourse[x].acheteurs})`),
);
tableau('Bourse : activité', ['transactions/j', 'crédits/j', 'ordres ouverts'], (r) => [
  parJour(r, (x) => c(x, 'transactions')),
  parJour(r, (x) => ECHANGEABLES.reduce((a, y) => a + x.bourse[y].echange.credits, 0)),
  r.ordresOuverts,
]);

tableau('Combats (par jour)', ['combats', 'pillage', 'pertes', 'avec troupes', 'recyclage', 'champs débris', 'valeur débris', 'colonisations'], (r) => [
  parJour(r, (x) => c(x, 'combats')),
  parJour(r, (x) => c(x, 'pillage')),
  parJour(r, (x) => IDS_PROFILS.reduce((a, p) => a + cumul(x, p).pertes, 0)),
  pct(parJour(r, (x) => c(x, 'raidsAvecTroupes')) / Math.max(1, parJour(r, (x) => c(x, 'combats')))),
  parJour(r, (x) => c(x, 'recyclage')),
  r.debris.champs,
  r.debris.valeur,
  parJour(r, (x) => c(x, 'colonisations')),
]);
tableau('Par jour et par profil : raids lancés / subis · pillé / subi', [...IDS_PROFILS], (r) =>
  IDS_PROFILS.map(
    (p) =>
      `${k(parJour(r, (x) => cumul(x, p).raids))} / ${k(parJour(r, (x) => cumul(x, p).raidsSubis))} · ` +
      `${k(parJour(r, (x) => cumul(x, p).pille))} / ${k(parJour(r, (x) => cumul(x, p).pillageSubi))}`,
  ),
);

tableau(
  'Missiles (par jour, sauf stocks)',
  ['frappes', 'tirés', 'arrêtés', 'valeur tirée', 'valeur détruite', 'rendement', 'en vol', ...IDS_MISSILES.map((id) => `stock ${id}`)],
  (r) => {
    const tire = parJour(r, (x) => c(x, 'valeurMissilesTires'));
    const detruit = parJour(r, (x) => c(x, 'valeurDetruiteParMissiles'));
    return [
      parJour(r, (x) => c(x, 'frappes')),
      parJour(r, (x) => c(x, 'missilesTires')),
      pct(parJour(r, (x) => c(x, 'missilesArretes')) / Math.max(1, parJour(r, (x) => c(x, 'missilesTires')))),
      tire,
      detruit,
      tire > 0 ? (detruit / tire).toFixed(2) : '—',
      r.missilesEnVol,
      ...IDS_MISSILES.map((id) => r.missilesStock[id]),
    ];
  },
);
tableau('Missiles et boucliers par profil : valeur en stock · silos · générateurs · dômes', [...IDS_PROFILS], (r) =>
  IDS_PROFILS.map((p) => `${k(r.profils[p].missiles)} · ${r.profils[p].silos} · ${r.profils[p].generateurs} · ${r.profils[p].domes}`),
);

tableau(
  'Sorts de combat (par jour, sauf effectifs)',
  ['dégâts magiques', "arrêtés par l'égide", 'mages offensifs', 'mages défensifs', 'invocateurs'],
  (r) => [
    parJour(r, (x) => c(x, 'degatsMagiques')),
    parJour(r, (x) => c(x, 'absorbeEgide')),
    r.magiciens.mageOffensif ?? 0,
    r.magiciens.mageDefensif ?? 0,
    r.magiciens.invocateur ?? 0,
  ],
);

tableau('Siphonneurs et illusionnistes (par jour, sauf effectifs)', ['butin envoyé', 'part du pillage', 'leurres touchés', 'siphonneurs', 'illusionnistes'], (r) => [
  parJour(r, (x) => c(x, 'butinSiphonne')),
  c(r, 'pillage') > 0 ? `${((100 * c(r, 'butinSiphonne')) / c(r, 'pillage')).toFixed(1)} %` : '—',
  parJour(r, (x) => c(x, 'leurresTouches')),
  r.magiciens.siphonneur ?? 0,
  r.magiciens.illusionniste ?? 0,
]);

tableau(
  'Magie (par jour, sauf effectifs)',
  ['combats', 'envoûtées', 'valeur envoûtée', 'tuées kamikazes', 'sorts annulés', 'martyrs', 'maîtres', 'envoûteurs', 'exorcistes', 'kamikazes', 'techno-prêtres'],
  (r) => [
    parJour(r, (x) => c(x, 'combatsMagiques')),
    parJour(r, (x) => c(x, 'conversions')),
    parJour(r, (x) => c(x, 'valeurConvertie')),
    parJour(r, (x) => c(x, 'tuesParKamikazes')),
    parJour(r, (x) => c(x, 'sortsAnnules')),
    parJour(r, (x) => c(x, 'martyrs')),
    r.magiciens.maitreMagicien,
    r.magiciens.envouteur,
    r.magiciens.exorciste,
    r.magiciens.kamikaze,
    r.magiciens.technoPretre,
  ],
);

tableau('Espionnage et piratage', ['réseaux', 'corruption/j', 'espions pris/j', 'déserteurs/j', 'espions', 'contre-espions', 'hackers'], (r) => [
  r.reseaux,
  parJour(r, (x) => c(x, 'corruption')),
  parJour(r, (x) => c(x, 'espionsPris')),
  parJour(r, (x) => c(x, 'deserteurs')),
  r.agents.espion,
  r.agents.contreEspion,
  r.agents.hacker,
]);
tableau('Flotte (y compris à l’abri) et défenses par profil, en valeur', [...IDS_PROFILS], (r) =>
  IDS_PROFILS.map((p) => `${k(r.profils[p].flotte)} / ${k(r.profils[p].defense)}`),
);

if (tous.some((r) => r.profils[IDS_PROFILS[0]].troupes !== undefined)) {
  tableau('Garnison par profil, en valeur : troupes / mages · nourriture médiane par planète', [...IDS_PROFILS], (r) =>
    IDS_PROFILS.map((p) => `${k(r.profils[p].troupes ?? 0)} / ${k(r.profils[p].mages ?? 0)} · ${k(r.profils[p].nourritureMed ?? 0)}`),
  );
}

const nonFinis = tous.filter((r) => !r.valeursFinies).map((r) => r.jour);
console.log(`\nValeurs non finies : ${nonFinis.length ? `jours ${nonFinis.join(', ')}` : 'aucune'}`);
