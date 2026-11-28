// Récapitulatif des coûts (niveau 1 pour bâtiments et recherches), en Markdown.
import { AGENTS, BATIMENTS, DEFENSES, RECHERCHES, RESSOURCES, VAISSEAUX, type Res } from '../moteur/src/contenu.ts';

const NOMS = ['Métal', 'Cristal', 'Hydro.', 'Nourr.', 'Crédits', 'Mana', 'Uranium'];
const n = (x: number): string => (x === 0 ? '·' : x.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' '));
const ligne = (nom: string, c: Res, extra = ''): string => `| ${nom} | ${RESSOURCES.map((r) => n(c[r])).join(' | ')} |${extra}`;
const entete = (titre: string, extra = ''): string =>
  `| ${titre} | ${NOMS.join(' | ')} |${extra ? ` ${extra} |` : ''}\n|---|${RESSOURCES.map(() => '---:').join('|')}|${extra ? '---:|' : ''}`;

const usages = new Map<string, string[]>(RESSOURCES.map((r) => [r, []]));
const noter = (nom: string, c: Res): void => {
  for (const r of RESSOURCES) if (c[r] > 0) usages.get(r)!.push(nom);
};

console.log('### Bâtiments (niveau 1)\n');
console.log(entete('Bâtiment', '×/niv.'));
for (const d of Object.values(BATIMENTS)) {
  console.log(ligne(d.nom, d.coutBase, ` ${String(d.facteur).replace('.', ',')} |`));
  noter(d.nom, d.coutBase);
}
console.log('\n### Recherches (niveau 1)\n');
console.log(entete('Recherche', '×/niv.'));
for (const d of Object.values(RECHERCHES)) {
  console.log(ligne(d.nom, d.coutBase, ` ${String(d.facteur).replace('.', ',')} |`));
  noter(d.nom, d.coutBase);
}
console.log('\n### Vaisseaux\n');
console.log(entete('Vaisseau'));
for (const d of Object.values(VAISSEAUX).filter((v) => !v.terrestre)) {
  console.log(ligne(d.nom, d.cout));
  noter(d.nom, d.cout);
}
console.log('\n### Troupes et unités magiques\n');
console.log(entete('Unité'));
for (const d of Object.values(VAISSEAUX).filter((v) => v.terrestre)) {
  console.log(ligne(d.nom, d.cout));
  noter(d.nom, d.cout);
}
console.log('\n### Défenses et agents\n');
console.log(entete('Unité'));
for (const d of [...Object.values(DEFENSES), ...Object.values(AGENTS)]) {
  console.log(ligne(d.nom, d.cout));
  noter(d.nom, d.cout);
}
console.log('\n### Usages par ressource\n');
for (const [r, noms] of usages) console.log(`- ${r} (${noms.length}) : ${noms.join(', ')}`);
