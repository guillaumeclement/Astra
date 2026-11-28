/**
 * Disposition des systèmes : une spirale, parcourue dans l'ordre des numéros.
 * Deux systèmes de numéros voisins sont voisins à l'écran, comme dans le jeu,
 * où la distance dépend de l'écart entre numéros.
 */
export const RAYON_GALAXIE = 1300;
const TOURS = 1.7;

/** Petit hachage déterministe → [0, 1). */
export function hachage(n: number): number {
  let z = (n * 2654435761) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
}

/** Point de la spirale pour une progression u ∈ [0, 1] (espacement régulier le long de la courbe). */
export function pointSpirale(g: number, u: number): { x: number; y: number } {
  const thetaMax = TOURS * 2 * Math.PI;
  const theta = thetaMax * Math.sqrt(u);
  const r = 110 + (RAYON_GALAXIE - 110) * (theta / thetaMax);
  const angle = theta + g * 1.9;
  return { x: Math.cos(angle) * r, y: Math.sin(angle) * r * 0.9 };
}

export function positionSysteme(g: number, s: number, nbSystemes: number): { x: number; y: number } {
  const p = pointSpirale(g, (s - 0.5) / nbSystemes);
  const k = g * 100_000 + s;
  return { x: p.x + (hachage(k) - 0.5) * 26, y: p.y + (hachage(k + 7) - 0.5) * 26 };
}

/** Teinte propre à chaque galaxie (identité visuelle). */
export function teinteGalaxie(g: number): number {
  const teintes = [0x7aa2ff, 0xb48cff, 0x5fe3c8, 0xffc777, 0xff8fb1, 0x8fd3ff, 0xc3ff8f, 0xff9f6e, 0x9fa8ff];
  return teintes[(g - 1) % teintes.length];
}
