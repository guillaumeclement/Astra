// Essai d'un comportement des bots dans un même univers : il n'est donné qu'aux bots de numéro impair
// (voir `actif` dans moteur/src/bots/reglages.ts), et l'on compare les deux moitiés, profil par profil.
// Deux univers de graines différentes s'écartent bien plus qu'un comportement ne les sépare : les A/B
// entre univers changeaient souvent de signe d'une graine à l'autre. Ici, variante et témoin ont les
// mêmes voisins, la même bourse et la même histoire.
//
// Ce que l'essai mesure : l'avantage d'un bot qui a le comportement sur un bot qui ne l'a pas. Ce qu'il
// ne mesure pas : l'effet sur l'univers entier (pillage total, prix) quand tous l'ont ; pour cela, comparer
// deux univers avec `node moteur/src/headless.ts --sans <comportement>`.
//
// Une partie par graine, lancées en parallèle (un processus chacune) ; les relevés vont dans
// <sortie>/<comportement>-<graine>.json, puis le rapport réunit les graines.
// Usage : node outils/essai.ts <comportement> [--graines 1,2] [--bots 400] [--galaxies 2] [--jours 180] [--pas 30]
//              [--vitesse-eco 1] [--vitesse-flottes 1] [--sans <autres comportements coupés>] [--sortie essais]
//         node outils/essai.ts --rapport <relevés.json…> [--jour 90]
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { classement } from '../moteur/src/classement.ts';
import { VAISSEAUX } from '../moteur/src/contenu.ts';
import { sommeCouts, valeur } from '../moteur/src/economie.ts';
import { IDS_PROFILS, type IdProfil } from '../moteur/src/bots/profils.ts';
import { IA, type Comportement } from '../moteur/src/bots/reglages.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { JOUR } from '../moteur/src/temps.ts';
import { creerUnivers } from '../moteur/src/univers.ts';
import type { Monde } from '../moteur/src/types.ts';

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    graines: { type: 'string', default: '1,2' },
    graine: { type: 'string' },
    bots: { type: 'string', default: '400' },
    galaxies: { type: 'string', default: '2' },
    jours: { type: 'string', default: '180' },
    pas: { type: 'string', default: '30' },
    'vitesse-eco': { type: 'string', default: '1' },
    'vitesse-flottes': { type: 'string', default: '1' },
    sans: { type: 'string' },
    sortie: { type: 'string', default: 'essais' },
    rapport: { type: 'boolean', default: false },
    jour: { type: 'string' },
  },
});

/** Un bot à un relevé. */
interface Releve {
  id: number;
  profil: IdProfil;
  competence: number;
  /** Présent dès le premier jour (les remplaçants arrivent plus tard : ils ne se comparent pas à eux). */
  origine: boolean;
  /** Joue encore (ni découragé, ni retiré de l'univers). */
  actif: boolean;
  points: number;
  planetes: number;
  /** Valeur de sa flotte de combat et de transport, en vol comprise. */
  flotte: number;
  raids: number;
  pille: number;
  subi: number;
  pertes: number;
}
interface Fichier {
  comportement: string;
  graine: number;
  bots: number;
  sans: string[];
  releves: { jour: number; calcul: number; pillage: number; combats: number; bots: Releve[] }[];
}

const COMPORTEMENTS = Object.keys(IA.comportements) as Comportement[];

function relever(m: Monde): Releve[] {
  const points = new Map(classement(m).map((l) => [l.joueur.id, l.points]));
  const enVol = new Map<number, number>();
  for (const f of m.flottes.values()) enVol.set(f.proprietaire, (enVol.get(f.proprietaire) ?? 0) + valeur(sommeCouts(f.vaisseaux, VAISSEAUX)));
  const out: Releve[] = [];
  for (const j of m.joueurs) {
    if (!j.bot) continue;
    let flotte = enVol.get(j.id) ?? 0;
    for (const id of j.planetes) flotte += valeur(sommeCouts(m.planetes[id].vaisseaux, VAISSEAUX)) + valeur(sommeCouts(m.planetes[id].abri, VAISSEAUX));
    out.push({
      id: j.id,
      profil: j.bot.profil,
      competence: j.bot.competence,
      origine: j.arrivee < JOUR,
      actif: !j.bot.inactif && !j.supprime && j.planetes.length > 0,
      points: points.get(j.id) ?? 0,
      planetes: j.planetes.length,
      flotte,
      raids: j.bilan.raids,
      pille: j.bilan.pille,
      subi: j.bilan.pillageSubi,
      pertes: j.bilan.pertes,
    });
  }
  return out;
}

/** Une partie : l'univers d'une graine, le comportement donné aux bots de numéro impair. */
function jouer(comportement: Comportement, graine: number): void {
  const sans = o.sans ? o.sans.split(',') : [];
  for (const c of sans) {
    if (!COMPORTEMENTS.includes(c as Comportement)) throw new Error(`Comportement inconnu : ${c}`);
    IA.comportements[c as Comportement] = false;
  }
  const m = creerUnivers({
    nbBots: Number(o.bots),
    graine,
    vitesseEco: Number(o['vitesse-eco']),
    vitesseFlotte: Number(o['vitesse-flottes']),
    galaxies: Number(o.galaxies),
    avecJoueur: false,
    essai: comportement,
  });
  const jours = Number(o.jours);
  const pas = Math.max(1, Number(o.pas));
  const fichier: Fichier = { comportement, graine, bots: m.config.nbBots, sans, releves: [] };
  const chemin = join(o.sortie, `${comportement}-${graine}.json`);
  const debut = performance.now();
  for (let jour = pas; jour <= jours; jour += pas) {
    avancerJusqua(m, jour * JOUR);
    fichier.releves.push({ jour, calcul: (performance.now() - debut) / 1000, pillage: m.stats.pillage, combats: m.stats.combats, bots: relever(m) });
    // Réécrit à chaque relevé : une partie interrompue garde les siens.
    writeFileSync(chemin, JSON.stringify(fichier));
  }
}

// ── Rapport ─────────────────────────────────────────────────────────────────

const moyenne = (x: number[]): number => (x.length > 0 ? x.reduce((a, b) => a + b, 0) / x.length : 0);
const mediane = (x: number[]): number => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)] ?? 0;
const variance = (x: number[]): number => {
  const mu = moyenne(x);
  return x.length > 1 ? x.reduce((s, v) => s + (v - mu) ** 2, 0) / (x.length - 1) : 0;
};
const court = (n: number): string =>
  Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(2)} G`
  : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(2)} M`
  : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(0)} k`
  : n.toFixed(0);
const pct = (x: number): string => `${x >= 0 ? '+' : ''}${(100 * x).toFixed(0)} %`;
const colonnes = (v: string[], l: number[]): string => v.map((x, i) => (i === 0 ? x.padEnd(l[i]) : x.padStart(l[i]))).join('  ');

/** Écart entre deux groupes sur le logarithme d'une mesure positive, et sa variance (0 mesure = écartée). */
interface Ecart {
  d: number;
  v: number;
}
function ecartLog(variante: number[], temoin: number[]): Ecart | null {
  const a = variante.filter((x) => x > 0).map(Math.log);
  const b = temoin.filter((x) => x > 0).map(Math.log);
  if (a.length < 3 || b.length < 3) return null;
  return { d: moyenne(a) - moyenne(b), v: variance(a) / a.length + variance(b) / b.length };
}
/** Réunit des écarts indépendants (strates : profil × graine), chacun pesant l'inverse de sa variance. */
function reunir(ecarts: (Ecart | null)[]): Ecart | null {
  let poids = 0;
  let somme = 0;
  for (const e of ecarts) {
    if (!e || e.v <= 0) continue;
    poids += 1 / e.v;
    somme += e.d / e.v;
  }
  return poids > 0 ? { d: somme / poids, v: 1 / poids } : null;
}
/** « +12 % (de +3 à +22 %) » : l'écart et son intervalle à 90 % ; une étoile si l'intervalle exclut zéro. */
function dire(e: Ecart | null): string {
  if (!e) return '—';
  const s = Math.sqrt(e.v);
  const bas = Math.exp(e.d - 1.645 * s) - 1;
  const haut = Math.exp(e.d + 1.645 * s) - 1;
  return `${pct(Math.exp(e.d) - 1)} (${pct(bas)} à ${pct(haut)})${bas > 0 || haut < 0 ? ' *' : ''}`;
}

function rapport(fichiers: Fichier[]): void {
  const comportement = fichiers[0].comportement;
  const jourVoulu = o.jour ? Number(o.jour) : Infinity;
  const relevesDe = (f: Fichier) => f.releves.filter((r) => r.jour <= jourVoulu).at(-1);
  const jour = relevesDe(fichiers[0])?.jour;
  if (jour === undefined) throw new Error('aucun relevé');
  console.log(
    `Essai « ${comportement} » : ${fichiers[0].bots} bots, graines ${fichiers.map((f) => f.graine).join(', ')}, jour ${jour}` +
      (fichiers[0].sans.length > 0 ? `, sans ${fichiers[0].sans.join(', ')}` : ''),
  );
  console.log('Variante : bots de numéro impair (avec le comportement). Témoin : les autres. Bots présents dès le premier jour.\n');

  // Trajectoire : l'écart des points au fil des relevés, toutes strates réunies.
  const jours = fichiers[0].releves.map((r) => r.jour).filter((x) => x <= jour);
  const strates = (j: number, mesure: (b: Releve) => number, actifsSeuls = true): (Ecart | null)[] =>
    fichiers.flatMap((f) => {
      const r = f.releves.find((x) => x.jour === j);
      if (!r) return [];
      return IDS_PROFILS.map((p) => {
        const les = r.bots.filter((b) => b.origine && b.profil === p && (!actifsSeuls || b.actif));
        return ecartLog(les.filter((b) => b.id % 2 === 1).map(mesure), les.filter((b) => b.id % 2 === 0).map(mesure));
      });
    });
  console.log('Points des bots encore actifs, variante contre témoin (moyenne des logarithmes, profils et graines réunis ; * : hors du hasard à 90 %)');
  for (const j of jours) console.log(`  jour ${String(j).padStart(3)} : ${dire(reunir(strates(j, (b) => b.points)))}`);

  const L = [11, 11, 22, 24, 9, 9, 9, 9, 9];
  console.log(`\nAu jour ${jour}, par profil (médiane des points ; les autres colonnes : variante / témoin, en moyenne par bot)`);
  console.log(colonnes(['profil', 'bots v/t', 'points médians v / t', 'écart des points', 'actifs', 'pillé', 'subi', 'pertes', 'flotte'], L));
  const lignes: [string, (b: Releve) => boolean][] = [...IDS_PROFILS.map((p) => [p, (b: Releve) => b.profil === p] as [string, (b: Releve) => boolean]), ['tous', () => true]];
  for (const [nom, garde] of lignes) {
    const v: Releve[] = [];
    const t: Releve[] = [];
    const ecarts: (Ecart | null)[] = [];
    for (const f of fichiers) {
      const r = relevesDe(f)!;
      for (const p of IDS_PROFILS) {
        const les = r.bots.filter((b) => b.origine && b.profil === p && garde(b));
        const lv = les.filter((b) => b.id % 2 === 1);
        const lt = les.filter((b) => b.id % 2 === 0);
        v.push(...lv);
        t.push(...lt);
        ecarts.push(ecartLog(lv.filter((b) => b.actif).map((b) => b.points), lt.filter((b) => b.actif).map((b) => b.points)));
      }
    }
    const rapportDe = (mesure: (b: Releve) => number): string => {
      const a = moyenne(v.map(mesure));
      const b = moyenne(t.map(mesure));
      return b > 0 ? pct(a / b - 1) : '—';
    };
    const va = v.filter((b) => b.actif);
    const ta = t.filter((b) => b.actif);
    console.log(
      colonnes(
        [
          nom,
          `${v.length}/${t.length}`,
          `${court(mediane(va.map((b) => b.points)))} / ${court(mediane(ta.map((b) => b.points)))}`,
          dire(reunir(ecarts)),
          `${Math.round((100 * va.length) / Math.max(1, v.length))}/${Math.round((100 * ta.length) / Math.max(1, t.length))} %`,
          rapportDe((b) => b.pille),
          rapportDe((b) => b.subi),
          rapportDe((b) => b.pertes),
          rapportDe((b) => b.flotte),
        ],
        L,
      ),
    );
  }
  const fin = fichiers.map((f) => relevesDe(f)!);
  console.log(
    `\nUnivers : pillage ${fin.map((r) => court(r.pillage)).join(' / ')} · combats ${fin.map((r) => court(r.combats)).join(' / ')} · ` +
      `calcul ${fin.map((r) => `${(r.calcul / 60).toFixed(1)} min`).join(' / ')}`,
  );
}

// ── Lancement ───────────────────────────────────────────────────────────────

if (o.rapport) {
  rapport(positionals.map((f) => JSON.parse(readFileSync(f, 'utf8')) as Fichier));
} else {
  const comportement = positionals[0] as Comportement;
  if (!COMPORTEMENTS.includes(comportement)) throw new Error(`Usage : node outils/essai.ts <${COMPORTEMENTS.join(' | ')}> [options]`);
  mkdirSync(o.sortie, { recursive: true });
  if (o.graine !== undefined) {
    jouer(comportement, Number(o.graine));
  } else {
    // Une partie par graine, chacune dans son processus.
    const graines = o.graines.split(',').map(Number);
    const options = ['bots', 'galaxies', 'jours', 'pas', 'vitesse-eco', 'vitesse-flottes', 'sans', 'sortie'] as const;
    const args = options.flatMap((k) => (o[k] !== undefined ? [`--${k}`, String(o[k])] : []));
    const codes = await Promise.all(
      graines.map(
        (g) =>
          new Promise<number | null>((fin) => {
            spawn(process.execPath, [...process.execArgv, process.argv[1], comportement, '--graine', String(g), ...args], { stdio: 'inherit' }).on('close', fin);
          }),
      ),
    );
    if (codes.some((c) => c !== 0)) throw new Error(`Une partie a échoué (codes ${codes.join(', ')})`);
    rapport(graines.map((g) => JSON.parse(readFileSync(join(o.sortie, `${comportement}-${g}.json`), 'utf8')) as Fichier));
  }
}
