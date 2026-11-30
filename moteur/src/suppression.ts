/**
 * Retrait d'un joueur de l'univers, au bout de `REGLES.delaiSuppressionInactif`
 * d'inactivité : ses planètes disparaissent et leurs positions redeviennent
 * libres (on peut les coloniser). Le joueur lui-même reste dans `m.joueurs`,
 * vidé, marqué `supprime` : son id ne sert plus.
 *
 * Les références aux planètes disparues sont nettoyées : réseaux adverses
 * renvoyés, rapports d'espionnage oubliés. Les flottes en route vers elles
 * trouvent une position vide et font demi-tour, comme pour toute cible absente.
 * Les emplacements libérés du tableau des planètes sont réutilisés (voir
 * `creerPlanete`) : ses anciens événements (fin de construction, rafle) sont
 * datés et deviennent caducs.
 */
import { res } from './contenu.ts';
import { zeroBatiments } from './economie.ts';
import { dissoudreReseau, evacuerReseaux } from './espions.ts';
import { cleCoord, cleSysteme } from './monde.ts';
import { leverOccupation, leverOccupationsDe } from './occupation.ts';
import { libererReliques } from './reliques.ts';
import type { Joueur, Monde, Planete } from './types.ts';

export function supprimerJoueur(m: Monde, j: Joueur): void {
  if (j.supprime) return;
  // Ses réseaux d'abord (leur butin remonte encore vers ses planètes), puis ses flottes et ses ordres.
  for (const id of [...j.reseaux]) dissoudreReseau(m, m.reseaux.get(id)!);
  leverOccupationsDe(m, j);
  for (const f of [...m.flottes.values()]) if (f.proprietaire === j.id) m.flottes.delete(f.id);
  j.flottesEnVol = 0;
  m.bourse.ordres = m.bourse.ordres.filter((o) => o.joueur !== j.id);
  // Ses reliques réapparaissent ailleurs avant que ses planètes disparaissent.
  libererReliques(m, j);
  for (const id of j.planetes) detruirePlanete(m, m.planetes[id]);
  j.planetes = [];
  j.recherche = null;
  j.fileRecherches = [];
  j.repriseRecherche = null;
  j.rapports.clear();
  j.messages = [];
  j.prochainePaie = null;
  if (j.bot) j.bot.debrisConnus = [];
  j.supprime = true;
  m.stats.suppressions++;
}

/** La planète disparaît, vidée : réseaux adverses renvoyés, rapports oubliés, position libérée. */
export function detruirePlanete(m: Monde, p: Planete): void {
  leverOccupation(m, p, true); // la garnison d'un occupant rentre chez lui
  evacuerReseaux(m, p);
  m.occupation.delete(cleCoord(p.coord));
  const cs = cleSysteme(p.coord.g, p.coord.s);
  const systeme = m.systemes.get(cs)?.filter((id) => id !== p.id);
  if (systeme && systeme.length > 0) m.systemes.set(cs, systeme);
  else m.systemes.delete(cs);
  for (const autre of m.joueurs) autre.rapports.delete(p.id);
  // L'emplacement est vidé : il attend une prochaine planète.
  Object.assign(p, {
    detruite: true,
    stock: res(),
    prodParSec: res(),
    energie: { production: 0, consommation: 0 },
    batiments: zeroBatiments(),
    vaisseaux: {},
    abri: {},
    defenses: {},
    missiles: {},
    agents: {},
    construction: null,
    fileBatiments: [],
    repriseFile: null,
    chantier: [],
    caserne: [],
    fileEspionnage: [],
    fileSilo: [],
    fileArcanes: [],
    infiltres: [],
    fuite: 0,
    prochaineRafle: null,
  });
  delete p.prodSansUranium;
  m.planetesLibres.push(p.id);
}
