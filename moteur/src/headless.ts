/**
 * Simulation sans interface : fait tourner l'univers à vitesse maximale et
 * affiche son évolution (activité, classement, profils, performances).
 * C'est l'outil d'équilibrage : modifier contenu.ts ou profils.ts, puis relancer.
 *
 *   node src/headless.ts --bots 1000 --jours 30 --graine 1 --sauver partie.json   (économie ×1 et flottes ×1 par défaut)
 *   node src/headless.ts --charger partie.json --rattraper      (rattrape le temps réel écoulé)
 *   node src/headless.ts --charger partie.json --jours 10       (continue 10 jours de plus)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { classement, pointsApprox } from './classement.ts';
import { ECHANGEABLES, VAISSEAUX } from './contenu.ts';
import { sommeCouts, total } from './economie.ts';
import { IDS_PROFILS, PROFILS, type IdProfil } from './bots/profils.ts';
import { IA, type Comportement } from './bots/reglages.ts';
import { deserialiser, serialiser } from './sauvegarde.ts';
import { avancerJusqua, dateDeJeu, rattraper } from './simulation.ts';
import { creerUnivers } from './univers.ts';
import { HEURE, JOUR } from './temps.ts';
import type { Monde } from './types.ts';

const { values: o } = parseArgs({
  options: {
    bots: { type: 'string', default: '2000' },
    jours: { type: 'string' },
    graine: { type: 'string', default: '1' },
    // Économie et flottes se règlent à part ; ×1 et ×1 : la référence des essais d'équilibrage.
    'vitesse-eco': { type: 'string', default: '1' },
    'vitesse-flottes': { type: 'string', default: '1' },
    galaxies: { type: 'string', default: '8' },
    systemes: { type: 'string', default: '250' },
    pas: { type: 'string', default: '5' },
    joueur: { type: 'boolean', default: false },
    charger: { type: 'string' },
    rattraper: { type: 'boolean', default: false },
    sauver: { type: 'string' },
    // Essai : ce comportement des bots n'est donné qu'à ceux de numéro impair (voir bots/reglages.ts et outils/essai.ts).
    essai: { type: 'string' },
    // Comportements des bots à couper, séparés par des virgules (« tout » : tous), ou à mettre en service.
    sans: { type: 'string' },
    avec: { type: 'string' },
  },
});

const COMPORTEMENTS = Object.keys(IA.comportements) as Comportement[];
const inconnus = [o.essai, ...(o.sans?.split(',') ?? []), ...(o.avec?.split(',') ?? [])].filter((c) => c !== undefined && c !== 'tout' && !COMPORTEMENTS.includes(c as Comportement));
if (inconnus.length > 0) throw new Error(`Comportement inconnu : ${inconnus.join(', ')} (${COMPORTEMENTS.join(', ')})`);
for (const c of COMPORTEMENTS) if (o.sans === 'tout' || o.sans?.split(',').includes(c)) IA.comportements[c] = false;
for (const c of COMPORTEMENTS) if (o.avec?.split(',').includes(c)) IA.comportements[c] = true;

const jours = Number(o.jours ?? (o.charger ? 0 : 30));
const pas = Math.max(1, Number(o.pas));

const nombre = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const pourcent = (a: number, b: number): string => `${b > 0 ? Math.round((100 * a) / b) : 0} %`;
const colonnes = (valeurs: (string | number)[], largeurs: number[]): string =>
  valeurs.map((v, i) => (typeof v === 'number' ? nombre(v) : v).padStart(largeurs[i])).join('  ');
const mo = (octets: number): string => `${(octets / 1e6).toFixed(1)} Mo`;

let m: Monde;
const debutCreation = performance.now();
if (o.charger) {
  const texte = readFileSync(o.charger, 'utf8');
  const partie = deserialiser(texte);
  m = partie.monde;
  console.log(`Partie chargée : ${o.charger} (${mo(texte.length)}, jour ${(m.t / JOUR).toFixed(2)}) en ${(performance.now() - debutCreation).toFixed(0)} ms`);
  if (o.rattraper) {
    const cible = dateDeJeu(partie.origineMs, partie.pauseMs ?? Date.now());
    const avant = m.t;
    const debut = performance.now();
    let palier = 0;
    await rattraper(m, cible, {
      progression: (fait, aFaire) => {
        const pct = Math.floor((fait / aFaire) * 4) * 25;
        if (pct > palier) console.log(`  rattrapage… ${(palier = pct)} %`);
      },
    });
    console.log(`Rattrapage : ${((m.t - avant) / HEURE).toFixed(1)} h de jeu en ${(performance.now() - debut).toFixed(0)} ms`);
  }
} else {
  m = creerUnivers({
    nbBots: Number(o.bots),
    graine: Number(o.graine),
    vitesseEco: Number(o['vitesse-eco']),
    vitesseFlotte: Number(o['vitesse-flottes']),
    galaxies: Number(o.galaxies),
    systemes: Number(o.systemes),
    avecJoueur: o.joueur,
    ...(o.essai ? { essai: o.essai } : {}),
  });
  console.log(`Univers créé en ${(performance.now() - debutCreation).toFixed(0)} ms`);
}

console.log(
  `${m.config.nbBots} bots · ${m.config.galaxies} galaxies × ${m.config.systemes} systèmes · ` +
    `économie ×${m.config.vitesseEco} · flottes ×${m.config.vitesseFlotte} · graine ${m.config.graine}\n`,
);
const L = [6, 9, 11, 11, 8, 9, 8, 9, 12];
console.log(colonnes(['jour', 'calcul', 'événements', 'réflexions', 'combats', 'actifs', 'planètes', 'flottes', 'n°1 (pts)'], L));

function afficherEtat(calcul: string): void {
  const actifs = m.joueurs.filter((j) => j.bot && !j.bot.inactif && j.planetes.length > 0).length;
  const premier = classement(m)[0];
  const etat = [m.stats.evenements, m.stats.pensees, m.stats.combats, actifs, m.planetes.length - m.planetesLibres.length, m.flottes.size];
  console.log(colonnes([(m.t / JOUR).toFixed(1), calcul, ...etat, premier ? premier.points : 0], L));
}

const depart = m.t;
const debut = performance.now();
let tranche = performance.now();
for (let jour = 1; jour <= jours; jour++) {
  avancerJusqua(m, depart + jour * JOUR);
  if (jour % pas !== 0 && jour !== jours) continue;
  afficherEtat(`${((performance.now() - tranche) / 1000).toFixed(2)} s`);
  tranche = performance.now();
}
if (jours === 0) afficherEtat('-');
const calcul = (performance.now() - debut) / 1000;

// ── Classement ──
const lignes = classement(m);
console.log('\nClassement (top 15)');
const LC = [4, 16, 9, 6, 10, 9, 9];
console.log(colonnes(['#', 'joueur', 'profil', 'comp.', 'points', 'planètes', 'statut'], LC));
lignes.slice(0, 15).forEach((l, i) => {
  const b = l.joueur.bot;
  console.log(
    colonnes(
      [
        i + 1,
        l.joueur.nom,
        b ? PROFILS[b.profil].nom : 'humain',
        b ? b.competence.toFixed(2) : '-',
        l.points,
        l.joueur.planetes.length,
        b?.inactif ? 'inactif' : 'actif',
      ],
      LC,
    ),
  );
});

// ── Par profil (moyennes par bot ; pillé / subi / pertes en milliers, valeur pondérée) ──
console.log('\nPar profil');
const LP = [9, 5, 7, 9, 9, 6, 8, 7, 8, 8, 8, 9, 8, 8, 9];
console.log(
  colonnes(['profil', 'bots', 'actifs', 'pts moy.', 'pts méd.', 'mine', 'flotte', 'raids', 'pillé', 'subi', 'pertes', 'planètes', 'piraté', 'p. subi', 'hackers'], LP),
);
const groupes: [string, typeof lignes][] = IDS_PROFILS.map((id) => [
  PROFILS[id].nom,
  lignes.filter((l) => l.joueur.bot?.profil === (id as IdProfil) && l.joueur.planetes.length > 0),
]);
groupes.push(['inactifs', lignes.filter((l) => l.joueur.bot?.inactif && l.joueur.planetes.length > 0)]);
for (const [nom, du] of groupes) {
  if (du.length === 0) continue;
  const moy = (f: (l: (typeof du)[number]) => number): number => du.reduce((a, l) => a + f(l), 0) / du.length;
  const pts = du.map((l) => l.points).sort((a, b) => a - b);
  const mine = (l: (typeof du)[number]): number => Math.max(...l.joueur.planetes.map((id) => m.planetes[id].batiments.mineMetal));
  console.log(
    colonnes(
      [
        nom,
        du.length,
        du.filter((l) => !l.joueur.bot?.inactif).length,
        moy((l) => l.points),
        pts[Math.floor(pts.length / 2)],
        moy(mine).toFixed(1),
        moy((l) => l.points - pointsApprox(m, l.joueur) + flottePoints(l.joueur)),
        moy((l) => l.joueur.bilan.raids).toFixed(1),
        moy((l) => l.joueur.bilan.pille / 1000),
        moy((l) => l.joueur.bilan.pillageSubi / 1000),
        moy((l) => l.joueur.bilan.pertes / 1000),
        moy((l) => l.joueur.planetes.length).toFixed(2),
        moy((l) => l.joueur.bilan.pirate / 1000),
        moy((l) => l.joueur.bilan.pirateSubi / 1000),
        moy((l) => l.joueur.planetes.reduce((a, id) => a + (m.planetes[id].agents.hacker ?? 0), 0)),
      ],
      LP,
    ),
  );
}

/** Points de flotte posée sur les planètes du joueur. */
function flottePoints(j: Monde['joueurs'][number]): number {
  let s = 0;
  for (const id of j.planetes) s += total(sommeCouts(m.planetes[id].vaisseaux, VAISSEAUX));
  return s / 1000;
}

// ── Activité et performances ──
const s = m.stats;
console.log(
  `\nActivité : ${nombre(s.batiments)} bâtiments · ${nombre(s.recherches)} recherches · ${nombre(s.flottes)} flottes · ` +
    `${nombre(s.espionnages)} espionnages · ${nombre(s.combats)} combats · ${nombre(s.colonisations)} colonisations\n` +
    `           pillage ${nombre(s.pillage)} (valeur) · piratage ${nombre(s.piratage)} crédits · recyclage ${nombre(s.recyclage)} · ` +
    `champs de débris ${m.debris.size}\n` +
    `           corruption ${nombre(s.corruption)} (valeur) · pots-de-vin ${nombre(s.potsDeVin)} · soldes ${nombre(s.soldes)} · ` +
    `espions pris ${nombre(s.espionsPris)} · déserteurs ${nombre(s.deserteurs)} · réseaux ${m.reseaux.size}\n` +
    `           abandons ${nombre(s.abandons)} · retirés de l'univers ${nombre(s.suppressions)} · ` +
    `inactifs en place ${nombre(m.joueurs.filter((j) => j.bot?.inactif && !j.supprime).length)}\n` +
    `           combats avec troupes ${nombre(s.raidsAvecTroupes)} (${pourcent(s.raidsAvecTroupes, s.combats)}) · ` +
    `troupes engagées ${nombre(s.troupesEngagees)} · emportés par les techno-prêtres ${nombre(s.martyrs)} · ` +
    `colonies sur gisement ${nombre(s.colonisationsGisement)} (${pourcent(s.colonisationsGisement, s.colonisations)})\n` +
    `           missiles : ${nombre(s.frappes)} frappes · ${nombre(s.missilesTires)} tirés (valeur ${nombre(s.valeurMissilesTires)}) · ` +
    `${nombre(s.missilesArretes)} arrêtés (${pourcent(s.missilesArretes, s.missilesTires)}) · valeur détruite ${nombre(s.valeurDetruiteParMissiles)}\n` +
    `           magie : ${nombre(s.combatsMagiques)} combats · ${nombre(s.conversions)} unités envoûtées (valeur ${nombre(s.valeurConvertie)}) · ` +
    `${nombre(s.tuesParKamikazes)} tuées par les kamikazes · ${nombre(s.sortsAnnules)} sorts annulés ou repoussés · ` +
    `dégâts magiques ${nombre(s.degatsMagiques)} · arrêtés par l'égide ${nombre(s.absorbeEgide)}\n` +
    `           bourse : ${nombre(s.transactions)} transactions · ${nombre(ECHANGEABLES.reduce((a, r) => a + s.echanges[r].credits, 0))} crédits échangés · ` +
    `commissions ${nombre(s.commissions)} · ${nombre(m.bourse.ordres.length)} ordres ouverts\n` +
    `           flottes des bots : ${nombre(s.rassemblements)} rassemblements · ${nombre(s.renforts)} renforts · ${nombre(s.rappels)} rappels · ` +
    `${nombre(s.ripostes)} ripostes · ${nombre(s.sondagesApresFrappe)} sondages après frappe · ` +
    `${nombre(s.recyclagesSuivis)} recyclages derrière une attaque · ${nombre(s.chasses)} chasses\n` +
    `           raids des bots : ${nombre(s.deuxiemesVagues)} deuxièmes vagues · ${nombre(s.raidsPartages)} avec une part de la flotte · ` +
    `${nombre(s.fermesSondees)} fermes sondées · ${nombre(s.raidsSansCarburant)} remis faute d'hydrogène · ` +
    `${nombre(s.fileAvantAbsence)} bâtiments en file avant une absence (${nombre(s.fileDemarree)} démarrés) · ` +
    `${nombre(s.fileRemplie)} mis en file d'avance · ` +
    `${nombre(s.alertesEspionnage)} flottes à l'abri après un espionnage\n` +
    `           jugement des bots : ${nombre(s.simulations)} combats simulés · ${nombre(s.raidsEcartes)} raids écartés · ` +
    `${nombre(s.raidsOses)} raids osés · ${nombre(s.defensesTenues)} planètes tenues · ${nombre(s.sondesRivaux)} sondes vers un rival · ` +
    `${nombre(s.objectifs)} objectifs (${nombre(s.objectifsAttaques)} attaqués)\n` +
    `           portail : ${nombre(m.planetes.filter((p) => !p.detruite && p.batiments.portail > 0).length)} planètes équipées · ` +
    `${nombre(s.sautsPortail)} sauts · valeur déplacée ${nombre(s.valeurPortail)}
` +
    `           interception : ${nombre(s.interceptions)} combats (${nombre(s.interceptionsGagnees)} gagnés) · ${nombre(s.interceptionsManquees)} manquées · ` +
    `cargaison prise ${nombre(s.butinInterception)}\n` +
    `           capture : ${nombre(s.invasions)} invasions · ${nombre(s.occupations)} occupations · ${nombre(s.liberations)} brisées · ` +
    `${nombre(s.captures)} colonies prises`,
);
if (jours > 0) {
  console.log(
    `Calcul : ${calcul.toFixed(2)} s pour ${jours} jours simulés (${((calcul / jours) * 1000).toFixed(0)} ms par jour) · ` +
      `mémoire ${(process.memoryUsage().heapUsed / 1e6).toFixed(0)} Mo`,
  );
}

// ── Sauvegarde ──
if (o.sauver) {
  const debutSauvegarde = performance.now();
  // Pour l'univers, le temps simulé est du temps déjà écoulé : t = maintenant.
  const texte = serialiser(m, Date.now() - m.t * 1000);
  writeFileSync(o.sauver, texte);
  console.log(
    `Sauvegarde : ${o.sauver} · ${mo(texte.length)} (${mo(gzipSync(texte).length)} compressée) ` +
      `en ${(performance.now() - debutSauvegarde).toFixed(0)} ms`,
  );
}
