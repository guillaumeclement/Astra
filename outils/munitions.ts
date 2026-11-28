// Attaques en vol et part de celles chargées de munitions à l'uranium, dans une sauvegarde.
// Usage : node munitions.ts <sauvegarde.json>
import { readFileSync } from 'node:fs';
import { deserialiser } from '../moteur/src/sauvegarde.ts';
const { monde: m } = deserialiser(readFileSync(process.argv[2], 'utf8'));
const attaques =[...m.flottes.values()].filter((f) => f.mission === 'attaque' && !f.enRetour);
const munies = attaques.filter((f) => (f.munitions ?? 0) > 0);
console.log(`Attaques en vol : ${attaques.length}, dont ${munies.length} avec munitions (${munies.reduce((a, f) => a + (f.munitions ?? 0), 0)} uranium)`);
