// Où les soldes restent impayées : planètes avec des espions à payer et peu de crédits.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { mettreAJour, tresor } from '../moteur/src/economie.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { JOUR } from '../moteur/src/temps.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const avant = new Map(m.joueurs.map((j) => [j.id, j.planetes.reduce((a, id) => a + (m.planetes[id].agents.espion ?? 0), 0) + j.reseaux.reduce((a, id) => a + m.reseaux.get(id)!.espions, 0)]));
const d0 = m.stats.deserteurs;
const pris0 = m.stats.espionsPris;
// Planètes sans crédits au moment des soldes : on échantillonne toutes les heures pendant 2 jours.
const pauvres: Record<string, number> = {};
const t0 = m.t;
for (let h = 1; h <= 48; h++) {
  avancerJusqua(m, t0 + h * 3600);
  for (const p of m.planetes) {
    const j = m.joueurs[p.proprietaire];
    if (!j.bot || j.bot.inactif) continue;
    mettreAJour(p, m.t);
    const aPayer = (p.agents.espion ?? 0) + j.reseaux.filter((id) => m.reseaux.get(id)!.origine === p.id).reduce((a, id) => a + m.reseaux.get(id)!.espions, 0);
    if (aPayer > 0 && tresor(m, j) < 100) pauvres[j.bot.profil] = (pauvres[j.bot.profil] ?? 0) + 1;
  }
}
console.log(`En 2 jours : déserteurs ${m.stats.deserteurs - d0}, espions pris ${m.stats.espionsPris - pris0}`);
console.log('Échantillons « espions à payer, moins de 100 crédits » par profil :', pauvres);
const apres = new Map(m.joueurs.map((j) => [j.id, j.planetes.reduce((a, id) => a + (m.planetes[id].agents.espion ?? 0), 0) + j.reseaux.reduce((a, id) => a + m.reseaux.get(id)!.espions, 0)]));
for (const profil of IDS_PROFILS) {
  const js = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif);
  console.log(`${profil} espions moyens ${(js.reduce((a, j) => a + avant.get(j.id)!, 0) / js.length).toFixed(0)} → ${(js.reduce((a, j) => a + apres.get(j.id)!, 0) / js.length).toFixed(0)}`);
}
console.log(`Jour ${(m.t / JOUR).toFixed(1)}`);
