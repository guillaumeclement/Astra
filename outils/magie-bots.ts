// Investissement des bots dans la magie, par profil : mana produit, puits, tour des arcanes, garnison magique.
// node outils/magie-bots.ts <sauvegarde>
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { entrees, mettreAJour, sommeCouts, valeur } from '../moteur/src/economie.ts';
import { IDS_VAISSEAUX, VAISSEAUX, type IdVaisseau } from '../moteur/src/contenu.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const q of m.planetes) mettreAJour(q, m.t);
const MAGIQUES = IDS_VAISSEAUX.filter((id) => VAISSEAUX[id].atelier === 'tourArcanes');
const TERRESTRES = IDS_VAISSEAUX.filter((id) => VAISSEAUX[id].terrestre);
const k = (x: number): string => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(0)}k` : x.toFixed(0));
const moyenne = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const mediane = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

console.log(`Jour ${(m.t / 86400).toFixed(0)}`);
for (const profil of IDS_PROFILS) {
  const js = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif);
  const manaH: number[] = [];
  const puits: number[] = [];
  const tour: number[] = [];
  const garnison: number[] = [];
  const magie: number[] = [];
  const partMana: number[] = [];
  const stockMana: number[] = [];
  const unites: Partial<Record<IdVaisseau, number>> = {};
  for (const j of js) {
    let mh = 0;
    let pm = 0;
    let tm = 0;
    let sm = 0;
    let prodTotale = 0;
    const g: Partial<Record<IdVaisseau, number>> = {};
    for (const id of j.planetes) {
      const p = m.planetes[id];
      mh += p.prodParSec.mana * 3600;
      for (const r of ['metal', 'cristal', 'hydrogene', 'nourriture', 'credits', 'mana', 'uranium'] as const) prodTotale += Math.max(0, p.prodParSec[r]) * 3600 * (r === 'mana' ? 8 : 1);
      pm = Math.max(pm, p.batiments.puitsMana);
      tm = Math.max(tm, p.batiments.tourArcanes);
      sm += p.stock.mana;
      for (const src of [p.vaisseaux, p.abri]) for (const [u, n] of entrees(src)) if (VAISSEAUX[u].terrestre) g[u] = (g[u] ?? 0) + n;
    }
    // Les garnisons en vol (raids) comptent aussi.
    for (const f of m.flottes.values()) if (f.proprietaire === j.id) for (const [u, n] of entrees(f.vaisseaux)) if (VAISSEAUX[u].terrestre) g[u] = (g[u] ?? 0) + n;
    manaH.push(mh);
    partMana.push(prodTotale > 0 ? (mh * 8) / prodTotale : 0);
    puits.push(pm);
    tour.push(tm);
    stockMana.push(sm);
    const vg = valeur(sommeCouts(g, VAISSEAUX));
    const gm: Partial<Record<IdVaisseau, number>> = {};
    for (const u of MAGIQUES) if (g[u]) gm[u] = g[u];
    garnison.push(vg);
    magie.push(valeur(sommeCouts(gm, VAISSEAUX)));
    for (const u of TERRESTRES) unites[u] = (unites[u] ?? 0) + (g[u] ?? 0);
  }
  const n = js.length;
  console.log(
    `\n${profil} (${n}) · mana/h méd ${k(mediane(manaH))} (${(100 * moyenne(partMana)).toFixed(1)} % de la prod. en valeur) · puits max méd ${mediane(puits)} · tour méd ${mediane(tour)} (≥1 : ${((100 * tour.filter((t) => t >= 1).length) / n).toFixed(0)} %, ≥2 : ${((100 * tour.filter((t) => t >= 2).length) / n).toFixed(0)} %, ≥4 : ${((100 * tour.filter((t) => t >= 4).length) / n).toFixed(0)} %)`,
  );
  console.log(
    `  garnison moy ${k(moyenne(garnison))} dont magie ${k(moyenne(magie))} (${((100 * magie.reduce((a, b) => a + b, 0)) / Math.max(1, garnison.reduce((a, b) => a + b, 0))).toFixed(0)} %) · stock mana méd ${k(mediane(stockMana))} · arcanes ${moyenne(js.map((j) => j.recherches.arcanes)).toFixed(1)}`,
  );
  console.log(
    '  par bot : ' +
      TERRESTRES.filter((u) => (unites[u] ?? 0) > 0)
        .map((u) => `${u} ${k((unites[u] ?? 0) / n)}`)
        .join(' · '),
  );
}
