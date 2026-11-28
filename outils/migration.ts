// Vérifie la reprise d'une vraie sauvegarde comme au démarrage du serveur : migration, rattrapage du temps réel écoulé,
// vues de l'interface, valeurs aberrantes, aller-retour de sauvegarde. Travaille sur une copie : l'original n'est jamais écrit.
// Usage : node outils/migration.ts serveur/donnees/partie.json
import { copyFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Partie } from '../serveur/src/partie.ts';
import { pageDuJoueur, vueBourse, vueCarte, vueClassement, vueEtat, vueSysteme } from '../serveur/src/vues.ts';
import { deserialiser, serialiser } from '../moteur/src/sauvegarde.ts';
import { RESSOURCES } from '../moteur/src/contenu.ts';

const original = process.argv[2];
console.log('version du fichier :', JSON.parse(readFileSync(original, 'utf8')).version);
const copie = join(tmpdir(), `verification-migration-${process.pid}.json`);
copyFileSync(original, copie);
try {
  const partie = await Partie.ouvrir({ fichier: copie, nouvelle: false, config: {} });
  const m = partie.monde;
  const problemes: string[] = [];
  const fini = (x: number, ou: string): void => {
    if (!Number.isFinite(x)) problemes.push(ou);
  };
  for (const p of m.planetes) {
    if (p.detruite) continue;
    for (const r of RESSOURCES) {
      fini(p.stock[r], `stock ${r}, planète ${p.id}`);
      fini(p.prodParSec[r], `production ${r}, planète ${p.id}`);
    }
    fini(p.temperature, `température, planète ${p.id}`);
    for (const unites of [p.vaisseaux, p.abri, p.defenses, p.agents, p.missiles]) {
      for (const [id, n] of Object.entries(unites)) if (!Number.isInteger(n) || (n as number) < 0) problemes.push(`${id} = ${n}, planète ${p.id}`);
    }
  }
  for (const j of m.joueurs) if (!j.supprime) fini(j.credits, `trésor du joueur ${j.id}`);
  const bots = m.joueurs.filter((j) => j.bot && !j.supprime);
  console.log(
    `jour ${(m.t / 86400).toFixed(2)} · bots actifs ${bots.filter((j) => !j.bot!.inactif).length} (${m.config.nbBots} voulus) · ` +
      `inactifs ${bots.filter((j) => j.bot!.inactif).length} · planètes ${m.planetes.filter((p) => !p.detruite).length} · flottes ${m.flottes.size}`,
  );

  // Les vues que demande l'interface.
  const etat = vueEtat(partie);
  const moi = m.joueurs[partie.joueurId];
  for (const id of moi.planetes) {
    const p = m.planetes[id];
    const b = Object.entries(p.batiments).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ');
    console.log(`${p.nom} [${p.coord.g}:${p.coord.s}:${p.coord.p}] · ${p.temperature} °C · ${b}`);
  }
  const p0 = m.planetes[moi.planetes[0]];
  const systeme = vueSysteme(partie, p0.coord.g, p0.coord.s)!;
  if (systeme.positions.some((x) => !Number.isFinite(x.temperature))) problemes.push('température de position manquante');
  vueCarte(partie);
  vueBourse(partie);
  for (const type of ['points', 'militaire', 'economie'] as const) {
    const vue = vueClassement(partie, type, pageDuJoueur(partie, type));
    if (vue.lignes.some((l) => !Number.isFinite(l.points))) problemes.push(`classement ${type} : score invalide`);
  }
  console.log(`vues : ${etat.planetes.length} planète(s), rang ${etat.joueur.rang} sur ${etat.joueur.nbJoueurs}, trésor ${Math.round(etat.joueur.credits)}`);

  // Aller-retour de sauvegarde : identique au bit près.
  const texte = serialiser(m, partie.origineMs, 0);
  if (serialiser(deserialiser(texte).monde, partie.origineMs, 0) !== texte) problemes.push('aller-retour de sauvegarde différent');
  console.log(`re-sauvegarde : version ${JSON.parse(texte).version}, ${(texte.length / 1e6).toFixed(1)} Mo`);
  console.log(problemes.length ? `PROBLÈMES (${problemes.length}) : ${problemes.slice(0, 10).join(' ; ')}` : 'Aucun problème détecté.');
} finally {
  rmSync(copie, { force: true });
}
process.exit(0);
