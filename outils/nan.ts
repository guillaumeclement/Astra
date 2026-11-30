// Trouve le premier NaN (stocks, agents, réseaux, stats) heure par heure.
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { RESSOURCES } from '../moteur/src/contenu.ts';
import { HEURE } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 400, graine: 1, vitesseEco: 1, vitesseFlotte: 1, galaxies: 2, systemes: 250, avecJoueur: false });
const verifier = (): string | null => {
  for (const [k, v] of Object.entries(m.stats)) if (!Number.isFinite(v)) return `stats.${k} = ${v}`;
  for (const p of m.planetes) {
    for (const r of RESSOURCES) if (!Number.isFinite(p.stock[r])) return `planète ${p.id} stock.${r} = ${p.stock[r]} (prod ${p.prodParSec[r]})`;
    if (p.agents.espion !== undefined && !Number.isFinite(p.agents.espion)) return `planète ${p.id} agents.espion = ${p.agents.espion}`;
    if (!Number.isFinite(p.fuite)) return `planète ${p.id} fuite = ${p.fuite}`;
  }
  for (const r of m.reseaux.values()) if (!Number.isFinite(r.espions) || !Number.isFinite(r.potsDeVin)) return `réseau ${r.id} ${JSON.stringify(r)}`;
  return null;
};
let ev: { type: string } | null = null;
for (let h = 1; h <= 15 * 24; h++) {
  avancerJusqua(m, h * HEURE, (e) => {
    if (ev === null) {
      const p = verifier();
      if (p) {
        ev = e;
        console.log(`NaN avant l'événement ${e.type} (t=${e.t}) : ${p}`);
      }
    }
  });
  const p = verifier();
  if (p) {
    console.log(`heure ${h} : ${p}`);
    break;
  }
}
