/**
 * Générateur pseudo-aléatoire déterministe (sfc32).
 *
 * Tout l'aléatoire du moteur passe par lui : même graine → même univers. Les
 * parties sont rejouables et les bugs reproductibles. Chaque bot possède son
 * propre générateur, dérivé de celui du monde.
 */
export class Rng {
  private a = 0;
  private b = 0;
  private c = 0;
  private d = 0;

  constructor(graine: number) {
    let s = graine >>> 0;
    const melanger = (): number => {
      s = (s + 0x9e3779b9) >>> 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.a = melanger();
    this.b = melanger();
    this.c = melanger();
    this.d = melanger();
    for (let i = 0; i < 12; i++) this.suivant();
  }

  /** Entier non signé sur 32 bits. */
  suivant(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Réel dans [0, 1). */
  reel(): number {
    return this.suivant() / 4294967296;
  }

  /** Réel dans [min, max). */
  entre(min: number, max: number): number {
    return min + (max - min) * this.reel();
  }

  /** Entier dans [min, max], bornes incluses. */
  entier(min: number, max: number): number {
    return min + Math.floor(this.reel() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.reel() < p;
  }

  choisir<T>(liste: readonly T[]): T {
    if (liste.length === 0) throw new Error('choisir() sur une liste vide');
    return liste[Math.floor(this.reel() * liste.length)];
  }

  /** Loi normale (Box-Muller). */
  normal(moyenne = 0, ecartType = 1): number {
    const u = 1 - this.reel();
    const v = this.reel();
    return moyenne + ecartType * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** Loi exponentielle : durée aléatoire entre deux événements de fréquence donnée. */
  exponentielle(moyenne: number): number {
    return -Math.log(1 - this.reel()) * moyenne;
  }

  /** Nouveau générateur indépendant, déterminé par l'état courant et un sel. */
  deriver(sel: number): Rng {
    return new Rng(this.suivant() ^ Math.imul(sel + 1, 0x9e3779b1));
  }

  /** État interne, pour la sauvegarde. */
  exporter(): number[] {
    return [this.a, this.b, this.c, this.d];
  }

  static importer(etat: readonly number[]): Rng {
    const r = new Rng(0);
    [r.a, r.b, r.c, r.d] = etat;
    return r;
  }
}

/** Hachage déterministe d'un entier → réel dans [0, 1). */
export function hachage(n: number): number {
  let z = Math.imul(n | 0, 0x9e3779b1) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
}

export function borner(x: number, min: number, max: number): number {
  return x < min ? min : x > max ? max : x;
}
