import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compositionDuBot, IDS_PROFILS, PROFILS, VARIETE } from '../src/bots/profils.ts';

test('la composition d’un bot ne dépend que de la graine et de son numéro', () => {
  const p = PROFILS.raideur;
  assert.deepEqual(compositionDuBot(p, 7, 42), compositionDuBot(p, 7, 42));
  const differentes = new Set(Array.from({ length: 50 }, (_, k) => JSON.stringify(compositionDuBot(p, 7, k))));
  assert.ok(differentes.size > 40, 'des bots du même profil ont des compositions différentes');
  assert.notDeepEqual(compositionDuBot(p, 7, 42), compositionDuBot(p, 8, 42));
});

test('chaque bot garde ses transporteurs, une composition non vide, et des poids proches de son profil', () => {
  for (const id of IDS_PROFILS) {
    const profil = PROFILS[id];
    for (let k = 0; k < 300; k++) {
      const c = compositionDuBot(profil, 1, k);
      for (const t of ['navette', 'cargo'] as const) if (profil.flotte[t]) assert.ok(c.flotte[t], `${id} garde son ${t}`);
      for (const famille of ['flotte', 'defense', 'garnison'] as const) {
        const base = profil[famille] as Record<string, number>;
        const tire = c[famille] as Record<string, number>;
        if (Object.keys(base).length > 0) assert.ok(Object.keys(tire).length > 0, `${id} : ${famille} vide`);
        for (const [u, poids] of Object.entries(tire)) {
          if (!(u in base)) continue;
          assert.ok(poids >= base[u] / VARIETE.ecart - 1e-9 && poids <= base[u] * VARIETE.ecart + 1e-9);
        }
      }
    }
  }
});

test('des unités absentes du profil sont adoptées par une partie des bots', () => {
  let ingenieurs = 0;
  for (let k = 0; k < 1000; k++) if (compositionDuBot(PROFILS.raideur, 1, k).garnison.ingenieur) ingenieurs++;
  assert.ok(ingenieurs > 100 && ingenieurs < 350, `${ingenieurs} raideurs sur 1000 veulent des ingénieurs de siège`);
});
