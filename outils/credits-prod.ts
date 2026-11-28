// Production horaire (valeur) et crédits des planètes actives, pour calibrer la corruption.
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
import { mettreAJour, debitActuel, tresor } from '../moteur/src/economie.ts';
import { VALEUR } from '../moteur/src/contenu.ts';
import { JOUR } from '../moteur/src/temps.ts';

const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
for (const p of m.planetes) mettreAJour(p, m.t);
for (const j of m.joueurs) if (!j.supprime) tresor(m, j); // les crédits sont au trésor des joueurs
const k = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} G` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} k` : n.toFixed(0));
const q = (x: number[], f: number) => [...x].sort((a, b) => a - b)[Math.floor(x.length * f)] ?? 0;
const actives = m.planetes.filter((p) => m.joueurs[p.proprietaire].bot && !m.joueurs[p.proprietaire].bot!.inactif);
const inactives = m.planetes.filter((p) => m.joueurs[p.proprietaire].bot?.inactif);
const PILL = ['metal', 'cristal', 'hydrogene', 'nourriture', 'mana', 'uranium'] as const;
const prodValeur = (p: (typeof m.planetes)[number]) => {
  const d = debitActuel(p);
  return PILL.reduce((s, r) => s + Math.max(0, d[r]) * VALEUR[r], 0) * 3600;
};
for (const [nom, ps] of [['actives', actives], ['inactives', inactives]] as const) {
  const v = ps.map(prodValeur);
  const c = ps.map((p) => p.prodParSec.credits * 3600);
  console.log(`${nom} (${ps.length}) · production volable /h : médiane ${k(q(v, 0.5))}, 90e ${k(q(v, 0.9))} · crédits produits /h : médiane ${k(q(c, 0.5))}`);
}
const joueurs = m.joueurs.filter((j) => j.bot && !j.bot.inactif);
const credJ = joueurs.map((j) => j.planetes.reduce((s, id) => s + m.planetes[id].prodParSec.credits * 3600, 0));
const stockJ = joueurs.map((j) => j.credits);
console.log(`Par joueur actif · crédits produits /h : médiane ${k(q(credJ, 0.5))} · trésor : médiane ${k(q(stockJ, 0.5))}, 90e ${k(q(stockJ, 0.9))} · jour ${(m.t / JOUR).toFixed(0)}, ×${m.config.vitesseEco}`);
