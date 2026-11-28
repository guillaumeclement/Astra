// Tableau des statistiques de combat et du tir rapide (donné et subi), en Markdown.
import { DEFENSES, VAISSEAUX, type DefUnite, type IdUnite } from '../moteur/src/contenu.ts';
import { coqueUnite, valeur } from '../moteur/src/economie.ts';

const n = (x: number): string => Math.round(x).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
const tous: [IdUnite, DefUnite][] = [...Object.entries(VAISSEAUX), ...Object.entries(DEFENSES)] as [IdUnite, DefUnite][];
const nom = (id: IdUnite): string => (VAISSEAUX as Record<string, DefUnite>)[id]?.nom ?? (DEFENSES as Record<string, DefUnite>)[id].nom;

const subi = new Map<IdUnite, string[]>();
for (const [id, d] of tous) for (const [cible, r] of Object.entries(d.tirRapide ?? {})) {
  if (cible === 'sonde' && r === 4 && id !== 'leviathan') continue; // le « balayage des sondes », commun à presque tous
  const l = subi.get(cible as IdUnite) ?? [];
  l.push(`${nom(id)} ×${r}`);
  subi.set(cible as IdUnite, l);
}

const groupes: [string, (id: IdUnite, d: DefUnite) => boolean][] = [
  ['Vaisseaux', (id) => id in VAISSEAUX && !VAISSEAUX[id as keyof typeof VAISSEAUX].terrestre],
  ['Troupes au sol', (id, d) => id in VAISSEAUX && VAISSEAUX[id as keyof typeof VAISSEAUX].terrestre === true && !d.sort],
  ['Unités magiques', (_id, d) => !!d.sort],
  ['Défenses', (id) => id in DEFENSES],
];
for (const [titre, filtre] of groupes) {
  console.log(`\n### ${titre}\n`);
  console.log('| Unité | Valeur | Attaque | Bouclier | Coque | Vitesse | Soute / place | Tir rapide contre | Subit le tir rapide de |');
  console.log('|---|---:|---:|---:|---:|---:|---:|---|---|');
  for (const [id, d] of tous.filter(([id, d]) => filtre(id, d))) {
    const v = (VAISSEAUX as Record<string, (typeof VAISSEAUX)[keyof typeof VAISSEAUX]>)[id];
    const rf = Object.entries(d.tirRapide ?? {})
      .filter(([c, r]) => !(c === 'sonde' && r === 4 && id !== 'leviathan'))
      .map(([c, r]) => `${nom(c as IdUnite)} ×${r}`);
    const balaie = d.tirRapide?.sonde === 4 && id !== 'leviathan' ? ['sondes ×4'] : [];
    const soute = !v ? '—' : v.terrestre ? `place ${v.encombrement}` : n(v.cargo);
    const extra = d.immuniseMagie ? ' (insensible à la magie)' : d.sort ? ` (sort : ${d.sort})` : '';
    console.log(
      `| ${d.nom}${extra} | ${n(valeur(d.cout))} | ${n(d.attaque)} | ${n(d.bouclier)} | ${n(coqueUnite(d))} | ${v && !v.terrestre ? n(v.vitesse) : '—'} | ${soute} | ` +
        `${[...rf, ...balaie].join(', ') || '—'} | ${(subi.get(id) ?? []).join(', ') || '—'} |`,
    );
  }
}
