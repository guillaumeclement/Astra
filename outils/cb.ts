// Missiles de contre-batterie en stock et missiles en fabrication, dans une sauvegarde.
// Usage : node cb.ts <sauvegarde.json>
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const cb =m.planetes.reduce((a, q) => a + (q.missiles.missileContreBatterie ?? 0), 0);
const enProd = m.planetes.reduce((a, q) => a + q.fileSilo.reduce((s, l) => s + l.restant, 0), 0);
console.log(`Contre-batterie en stock : ${cb} · missiles en fabrication : ${enProd}`);
