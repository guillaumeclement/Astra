// Bilan de la corruption et du contre-espionnage dans une partie sauvegardée.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { mettreAJour } from '../moteur/src/economie.ts';
import { JOUR } from '../moteur/src/temps.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const p of m.planetes) mettreAJour(p, m.t);
const k = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} G` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} k` : n.toFixed(0));
const s = m.stats;
console.log(`Jour ${(m.t / JOUR).toFixed(0)} · corruption ${k(s.corruption)} (pillage ${k(s.pillage)}) · pots-de-vin ${k(s.potsDeVin)} · soldes ${k(s.soldes)} · espions pris ${k(s.espionsPris)} · déserteurs ${k(s.deserteurs)}`);
const reseaux = [...m.reseaux.values()];
const installes = reseaux.filter((r) => r.retour === null && m.t >= r.arrivee);
const touchees = m.planetes.filter((p) => p.fuite > 0);
console.log(
  `Réseaux ${reseaux.length} (installés ${installes.length}) · espions moyens par réseau ${(installes.reduce((a, r) => a + r.espions, 0) / Math.max(1, installes.length)).toFixed(0)} · planètes qui fuient ${touchees.length}, fuite moyenne ${((touchees.reduce((a, p) => a + p.fuite, 0) / Math.max(1, touchees.length)) * 100).toFixed(1)} %`,
);
const inactifs = touchees.filter((p) => m.joueurs[p.proprietaire].bot?.inactif).length;
console.log(`  dont planètes d'inactifs ${inactifs}`);
for (const profil of IDS_PROFILS) {
  const js = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif);
  const somme = (f: (j: (typeof js)[number]) => number) => js.reduce((a, j) => a + f(j), 0);
  const contre = somme((j) => j.planetes.reduce((a, id) => a + (m.planetes[id].agents.contreEspion ?? 0) + (m.planetes[id].agents.espion ?? 0), 0));
  const avecReseaux = js.filter((j) => j.reseaux.length > 0).length;
  console.log(
    `  ${profil.padEnd(8)} (${js.length}) corrompu ${k(somme((j) => j.bilan.corrompu) / js.length)} / subi ${k(somme((j) => j.bilan.corruptionSubie) / js.length)} par bot · pillé ${k(somme((j) => j.bilan.pille) / js.length)} · espions chez eux ${(contre / js.length).toFixed(0)} · avec réseaux ${avecReseaux}`,
  );
}
