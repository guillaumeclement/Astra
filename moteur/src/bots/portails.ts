/**
 * Portail des bots (comportement `portail`) : ils en construisent sur leurs planètes développées
 * (voir batiments.ts) et s'en servent à la place d'un vol entre deux de leurs planètes, quand un
 * saut est possible : regroupement et envois de ressources (logistique.ts), rassemblement de la
 * flotte de combat (raids.ts), renfort d'une planète attaquée (defense.ts).
 */
import { PORTAIL, RESSOURCES, VAISSEAUX, res, type IdVaisseau, type Res } from '../contenu.ts';
import { capacitePortail, entrees, tresor, valeur } from '../economie.ts';
import { IA, actif } from './reglages.ts';
import type { Ctx } from './contexte.ts';
import type { Planete, Vaisseaux } from '../types.ts';

/** Niveau de portail qu'un bot vise sur cette planète, d'après ses mines : il suit leur coût (environ deux mines). */
export function portailVise(ctx: Ctx, mines: number): number {
  if (!actif(ctx.m, ctx.j, 'portail') || mines < IA.portailDes) return 0;
  // Un portail seul ne sert à rien : il en faut deux, bâtis ou à bâtir.
  const candidates = ctx.planetes.filter((q) => q.batiments.portail > 0 || Math.max(q.batiments.mineMetal, q.batiments.mineCristal) >= IA.portailDes);
  return candidates.length < 2 ? 0 : 1 + Math.floor((mines - IA.portailDes) * IA.portailParMine);
}

/**
 * Valeur qu'un saut de `p` vers `q` peut faire passer maintenant, 0 si le saut est impossible : deux
 * portails rechargés, pas d'attaque en approche sur `p`, la capacité du plus petit, et ce que paient
 * les crédits que le bot ne garde pas pour ses bâtiments.
 */
export function limiteSaut(ctx: Ctx, p: Planete, q: Planete): number {
  const { m, j } = ctx;
  if (!actif(m, j, 'portail') || p === q || p.batiments.portail < 1 || q.batiments.portail < 1) return 0;
  if (m.t < p.portailPret || m.t < q.portailPret) return 0;
  if (ctx.menaces.get(p.id)?.some((f) => f.mission === 'attaque' || f.mission === 'invasion')) return 0;
  const credits = Math.floor(tresor(m, j) - ctx.creditsGardes) - 1;
  if (credits <= 0) return 0;
  return Math.min(capacitePortail(Math.min(p.batiments.portail, q.batiments.portail)), Math.floor(credits / PORTAIL.tauxCredits));
}

/** Ces ressources, réduites en proportion pour ne pas dépasser cette valeur. */
export function ressourcesSousValeur(r: Res, limite: number): Res {
  const v = valeur(r);
  const out = res();
  const k = v > limite ? limite / v : 1;
  for (const id of RESSOURCES) out[id] = Math.floor(r[id] * k);
  return out;
}

/** La part de ces unités qui passe sous cette valeur, les plus chères d'abord. */
export function unitesSousValeur(unites: Vaisseaux, limite: number): Vaisseaux {
  const out: Vaisseaux = {};
  let reste = limite;
  const parValeur = entrees(unites)
    .map(([id, n]) => ({ id, n, v: valeur(VAISSEAUX[id].cout) }))
    .sort((a, b) => b.v - a.v);
  for (const { id, n, v } of parValeur) {
    const k = Math.min(n, Math.floor(reste / v));
    if (k <= 0) continue;
    out[id as IdVaisseau] = k;
    reste -= k * v;
  }
  return out;
}
