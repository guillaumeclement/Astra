// Analyse d'une sauvegarde simulée : joueur passif, hackers, stocks des inactifs, unités avancées.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { classement } from '../moteur/src/classement.ts';
import { mettreAJour, total, valeur } from '../moteur/src/economie.ts';
import { IDS_VAISSEAUX, RESSOURCES } from '../moteur/src/contenu.ts';
import { IDS_PROFILS } from '../moteur/src/bots/profils.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const k = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} k` : n.toFixed(0));
const lignes = classement(m);
const rang = new Map(lignes.map((l, i) => [l.joueur.id, i + 1]));

// Le joueur humain, resté passif.
const moi = m.joueurs.find((j) => !j.estBot)!;
for (const id of moi.planetes) mettreAJour(m.planetes[id], m.t);
const p = m.planetes[moi.planetes[0]];
const combats = moi.messages.filter((x) => x.type === 'combat');
const pirates = combats.filter((x) => x.type === 'combat' && (x.piratage?.credits ?? 0) > 0);
console.log(`Joueur passif : rang ${rang.get(moi.id)} / ${lignes.length}, ${combats.length} attaques subies (${pirates.length} piratages)`);
console.log(`  pillé ${k(moi.bilan.pillageSubi)} (valeur), piraté ${k(moi.bilan.pirateSubi)} crédits, espionné ${moi.messages.filter((x) => x.type === 'espionnageSubi').length} fois`);
console.log(`  stock actuel : ${RESSOURCES.map((r) => `${r} ${k(p.stock[r])}`).join(', ')}`);
const premiere = combats.at(-1);
if (premiere) console.log(`  première attaque au jour ${(premiere.t / 86400).toFixed(1)}`);

// Hackers des raideurs.
const hackers = (j: (typeof m.joueurs)[number]): number => j.planetes.reduce((a, id) => a + (m.planetes[id].agents.hacker ?? 0), 0);
for (const profil of IDS_PROFILS) {
  const h = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif).map(hackers).sort((a, b) => a - b);
  const sansCentre = m.joueurs.filter((j) => j.bot?.profil === profil && !j.bot.inactif && j.planetes.every((id) => m.planetes[id].batiments.centreEspionnage === 0)).length;
  console.log(`Hackers ${profil} actifs : médiane ${k(h[Math.floor(h.length / 2)] ?? 0)}, 90e centile ${k(h[Math.floor(h.length * 0.9)] ?? 0)}, max ${k(h.at(-1) ?? 0)} · sans centre : ${sansCentre}/${h.length}`);
}

// Stocks : planètes d'inactifs sans plafond.
const inactives = m.planetes.filter((q) => m.joueurs[q.proprietaire].bot?.inactif);
for (const q of inactives) mettreAJour(q, m.t);
const valeurs = inactives.map((q) => valeur(q.stock)).sort((a, b) => a - b);
console.log(`Planètes inactives : ${inactives.length}, stock (valeur) médian ${k(valeurs[Math.floor(valeurs.length / 2)])}, max ${k(valeurs.at(-1)!)}`);
const actives = m.planetes.filter((q) => !m.joueurs[q.proprietaire].bot?.inactif && m.joueurs[q.proprietaire].estBot);
for (const q of actives) mettreAJour(q, m.t);
const va = actives.map((q) => total(q.stock)).sort((a, b) => a - b);
console.log(`Planètes actives : stock médian ${k(va[Math.floor(va.length / 2)])}, max ${k(va.at(-1)!)}`);

// Unités avancées dans l'univers.
const parUnite = new Map<string, number>();
for (const q of m.planetes) for (const id of IDS_VAISSEAUX) parUnite.set(id, (parUnite.get(id) ?? 0) + (q.vaisseaux[id] ?? 0));
for (const f of m.flottes.values()) for (const id of IDS_VAISSEAUX) parUnite.set(id, (parUnite.get(id) ?? 0) + (f.vaisseaux[id] ?? 0));
console.log('Unités : ' + ['lancier', 'pilonneur', 'leviathan', 'cuirasse', 'char', 'charNucleaire', 'envouteur', 'exorciste', 'kamikaze'].map((id) => `${id} ${k(parUnite.get(id) ?? 0)}`).join(' · '));
const fabriques = m.planetes.filter((q) => q.batiments.fabriqueMoleculaire > 0).length;
console.log(`Fabriques moléculaires : ${fabriques} planètes · transactions bourse ${m.stats.transactions} · conversions ${m.stats.conversions}`);
console.log('Prix de référence : ' + Object.entries(m.bourse.reference).map(([r, v]) => `${r} ${v.toFixed(2)}`).join(', '));
const nan = m.planetes.some((q) => RESSOURCES.some((r) => !Number.isFinite(q.stock[r])));
console.log(`Valeurs non finies : ${nan ? 'OUI' : 'aucune'}`);
