// Maîtres magiciens et lanceurs de sorts des bots, par profil.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { mettreAJour, unitesDisponibles } from '../moteur/src/economie.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const q of m.planetes) mettreAJour(q, m.t);
const IDS = ['maitreMagicien', 'envouteur', 'exorciste', 'kamikaze', 'technoPretre', 'mageOffensif', 'mageDefensif', 'invocateur', 'siphonneur', 'illusionniste'] as const;
for (const profil of IDS_PROFILS) {
  const js = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif);
  const somme: Record<string, number> = {};
  let avecMaitres = 0;
  let enFile = 0;
  let sansMaitre = 0;
  for (const j of js) {
    let a = 0;
    for (const id of j.planetes) {
      const p = m.planetes[id];
      const u = unitesDisponibles(p);
      for (const k of IDS) somme[k] = (somme[k] ?? 0) + (u[k] ?? 0);
      a += u.maitreMagicien ?? 0;
      enFile += p.fileArcanes.reduce((s, l) => s + l.restant, 0);
      if (p.fileArcanes.length > 0 && (p.vaisseaux.maitreMagicien ?? 0) === 0) sansMaitre++;
    }
    if (a > 0) avecMaitres++;
  }
  const moy = (k: string) => ((somme[k] ?? 0) / js.length).toFixed(1);
  const planetes = js.flatMap((j) => j.planetes.map((id) => m.planetes[id]));
  const avecTour = js.filter((j) => j.planetes.some((id) => m.planetes[id].batiments.tourArcanes > 0)).length;
  const caserne = js.filter((j) => j.planetes.some((id) => m.planetes[id].batiments.caserne > 0)).length;
  const mana = planetes.reduce((s, p) => s + p.stock.mana, 0) / js.length;
  const avecPlanetes = js.filter((j) => j.planetes.length > 0);
  const mines = avecPlanetes.reduce((s, j) => s + Math.max(...j.planetes.map((id) => m.planetes[id].batiments.mineMetal)), 0) / avecPlanetes.length;
  console.log(`${profil.padEnd(8)} caserne ${caserne} · tour ${avecTour} · mana moyen ${Math.round(mana)} · mine métal max moy. ${mines.toFixed(1)}`);
  console.log(
    `${profil.padEnd(8)} ${js.length} bots · avec maîtres ${avecMaitres} · moy. maîtres ${moy('maitreMagicien')} envoûteurs ${moy('envouteur')} exorcistes ${moy('exorciste')} kamikazes ${moy('kamikaze')} techno-prêtres ${moy('technoPretre')} mages offensifs ${moy('mageOffensif')} défensifs ${moy('mageDefensif')} invocateurs ${moy('invocateur')} · en file ${enFile} · files sans maître (×0,25) ${sansMaitre}`,
  );
}
console.log(`Prix de référence mana ${m.bourse.reference.mana.toFixed(2)}`);
