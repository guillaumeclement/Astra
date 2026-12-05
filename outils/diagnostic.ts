// Diagnostic ponctuel : pourquoi les raideurs attaquent-ils si peu ?
import { creerUnivers } from '../moteur/src/univers.ts';
import { avancerJusqua } from '../moteur/src/simulation.ts';
import { puissance } from '../moteur/src/combat.ts';
import { PROFILS } from '../moteur/src/bots/profils.ts';
import { REGLES, VAISSEAUX } from '../moteur/src/contenu.ts';
import { entrees, multiplier, total, valeur } from '../moteur/src/economie.ts';
import { maxFlottes } from '../moteur/src/monde.ts';
import { HEURE, JOUR } from '../moteur/src/temps.ts';

const m = creerUnivers({ nbBots: 1000, graine: 1, avecJoueur: false });
const raisons: Record<string, number> = {};
const compter = (r: string) => (raisons[r] = (raisons[r] ?? 0) + 1);
let ratioForce: number[] = [];

for (let h = 1; h <= 25 * 24; h++) {
  avancerJusqua(m, h * HEURE);
  if (h < 15 * 24 || h % 6 !== 0) continue;
  for (const j of m.joueurs) {
    if (j.bot?.profil !== 'raideur' || j.bot.inactif) continue;
    const profil = PROFILS.raideur;
    const pl = j.planetes.map((id) => m.planetes[id]);
    const combat: Record<string, number> = {};
    for (const p of pl) for (const [id, n] of entrees(p.vaisseaux)) if (VAISSEAUX[id].attaque >= 20) combat[id] = (combat[id] ?? 0) + n;
    const force = puissance(j, combat);
    for (const r of j.rapports.values()) {
      if (r.exploite) { compter('déjà exploité'); continue; }
      if (m.t - r.t > 3 * HEURE) { compter('périmé'); continue; }
      if (!r.vaisseaux || !r.defenses) { compter('détail insuffisant'); continue; }
      const risque = puissance(j, r.vaisseaux, r.defenses);
      if (risque > 0 && force < profil.marge * risque) {
        compter(force === 0 ? 'défendu, aucune flotte de combat' : 'défendu, trop fort');
        if (force > 0) ratioForce.push(force / risque);
        continue;
      }
      const butin = valeur(multiplier(r.ressources, REGLES.tauxPillage));
      if (butin < 400 * 14) { compter('butin sous le seuil'); continue; }
      const soute = pl.reduce((s, p) => s + (p.vaisseaux.navette ?? 0) * 4500 + (p.vaisseaux.cargo ?? 0) * 22000, 0);
      const libres = maxFlottes(j) - j.flottesEnVol;
      compter(libres <= 0 ? 'attaquable mais aucun créneau' : soute === 0 ? 'attaquable mais aucun transporteur' : soute < total(multiplier(r.ressources, REGLES.tauxPillage)) / 3 ? 'attaquable, soute < 1/3 du butin' : 'attaquable');
    }
  }
}
console.log(raisons);
ratioForce.sort((a, b) => a - b);
console.log('rapport de force (quand trop fort) — médiane :', ratioForce[Math.floor(ratioForce.length / 2)]?.toFixed(2));
