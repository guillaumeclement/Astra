// Rejoue un réveil de bot sur des planètes en déficit d'énergie qui ne construisent rien : que choisit-il ?
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { coutNiveau, mettreAJour, peutPayer, consoEnergie, prodEnergie } from '../moteur/src/economie.ts';
import { BATIMENTS, IDS_PRODUCTEURS } from '../moteur/src/contenu.ts';
import { penser } from '../moteur/src/bots/ia.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const p of m.planetes) mettreAJour(p, m.t);
const cas = m.planetes.filter((p) => {
  const j = m.joueurs[p.proprietaire];
  return j.bot && !j.bot.inactif && !p.construction && p.energie.production < p.energie.consommation && peutPayer(p.stock, coutNiveau(BATIMENTS.centraleFusion, p.batiments.centraleFusion + 1));
});
console.log(`${cas.length} cas`);
const resultats: Record<string, number> = {};
for (const p of cas.slice(0, 60)) {
  const j = m.joueurs[p.proprietaire];
  penser(m, j, false);
  const choix = p.construction ? p.construction.batiment : 'rien';
  resultats[choix] = (resultats[choix] ?? 0) + 1;
}
console.log('Après un réveil :', resultats);
const p = cas[0];
const b = p.batiments;
console.log(
  `Exemple planète ${p.id} : énergie ${p.energie.production}/${p.energie.consommation} · solaire ${b.centraleSolaire} fusion ${b.centraleFusion} · mines ${b.mineMetal}/${b.mineCristal}/${b.extracteurH} · dômes ${b.domeBouclier} gén ${b.generateurBouclier}`,
);
console.log(`  dernière réflexion du bot il y a ? finSession ${((m.joueurs[p.proprietaire].bot!.finSession - m.t) / 3600).toFixed(1)} h`);
