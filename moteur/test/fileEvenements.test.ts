import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FileEvenements } from '../src/fileEvenements.ts';
import { Rng } from '../src/aleatoire.ts';

test("les événements sortent dans l'ordre chronologique, et dans l'ordre d'insertion à date égale", () => {
  const file = new FileEvenements<{ t: number; n: number }>();
  const rng = new Rng(7);
  for (let i = 0; i < 2000; i++) file.ajouter({ t: rng.entier(0, 100), n: i });
  let precedent = { t: -1, n: -1 };
  let sortis = 0;
  while (file.taille > 0) {
    const e = file.retirer()!;
    assert.ok(e.t > precedent.t || (e.t === precedent.t && e.n > precedent.n));
    precedent = e;
    sortis++;
  }
  assert.equal(sortis, 2000);
  assert.equal(file.retirer(), undefined);
});

test('le générateur aléatoire est reproductible', () => {
  const a = new Rng(42);
  const b = new Rng(42);
  const c = new Rng(43);
  const suiteA = Array.from({ length: 10 }, () => a.suivant());
  assert.deepEqual(suiteA, Array.from({ length: 10 }, () => b.suivant()));
  assert.notDeepEqual(suiteA, Array.from({ length: 10 }, () => c.suivant()));
});
