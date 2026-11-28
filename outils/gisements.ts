// Colonies des bots et gisements : part des colonies sur un gisement, comparée à l'univers, et occupation des emplacements par tranche de positions.
// Usage : node outils/gisements.ts <sauvegarde.json>
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { cleCoord, gisementsEn } from '../moteur/src/monde.ts';
import type { Gisements } from '../moteur/src/types.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const pct = (a: number, b: number): string => `${b > 0 ? Math.round((a / b) * 100) : 0} %`;
const moyenne = (xs: number[]): string => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : '—');
const bilan = (gs: Gisements[]): string => {
  const mana = gs.filter((g) => g.mana > 0);
  const uranium = gs.filter((g) => g.uranium > 0);
  const aucun = gs.filter((g) => !g.mana && !g.uranium);
  return `${gs.length} · mana ${pct(mana.length, gs.length)} (richesse ${moyenne(mana.map((g) => g.mana))}) · uranium ${pct(uranium.length, gs.length)} (richesse ${moyenne(uranium.map((g) => g.uranium))}) · aucun ${pct(aucun.length, gs.length)}`;
};

const colonies: Gisements[] = [];
const positions = new Map<number, number>();
for (const j of m.joueurs) {
  if (!j.bot || j.supprime) continue;
  for (const id of j.planetes.slice(1)) {
    const p = m.planetes[id];
    colonies.push(p.gisements);
    positions.set(p.coord.p, (positions.get(p.coord.p) ?? 0) + 1);
  }
}
const univers: Gisements[] = [];
for (let g = 1; g <= m.config.galaxies; g++) for (let s = 1; s <= m.config.systemes; s++) for (let p = 1; p <= m.config.positions; p++) univers.push(gisementsEn(m.config.graine, { g, s, p }));
console.log('Colonies des bots :', bilan(colonies));
console.log('Univers           :', bilan(univers));
console.log('Positions des colonies :', [...positions.entries()].sort((a, b) => a[0] - b[0]).map(([p, n]) => `${p}:${n}`).join(' '));

console.log('\nOccupation des emplacements');
for (const [nom, a, b] of [['1 à 3', 1, 3], ['4 à 13', 4, 13], ['14 à 15', 14, 15]] as const) {
  let avec = 0, avecOcc = 0, sans = 0, sansOcc = 0;
  for (let g = 1; g <= m.config.galaxies; g++) for (let s = 1; s <= m.config.systemes; s++) for (let p = a; p <= b; p++) {
    const c = { g, s, p };
    const gis = gisementsEn(m.config.graine, c);
    const occupe = m.occupation.has(cleCoord(c));
    if (gis.mana || gis.uranium) {
      avec++;
      if (occupe) avecOcc++;
    } else {
      sans++;
      if (occupe) sansOcc++;
    }
  }
  console.log(`  positions ${nom.padEnd(7)} · à gisement : ${avecOcc}/${avec} occupés (${pct(avecOcc, avec)}) · sans : ${sansOcc}/${sans} (${pct(sansOcc, sans)})`);
}
