/**
 * File d'événements : tas binaire trié par date.
 *
 * C'est le cœur du moteur : rien ne « tourne » en continu. Tout ce qui doit
 * arriver (fin de construction, arrivée de flotte, réveil d'un bot…) est un
 * événement daté, et la simulation saute directement de l'un au suivant.
 * Insertion et extraction en O(log n).
 *
 * À date égale, l'ordre d'insertion est respecté : c'est ce qui rend la
 * simulation déterministe.
 *
 * Pas d'annulation : un événement devenu caduc (construction annulée, flotte
 * rappelée…) est simplement ignoré à son traitement, après vérification.
 */
interface Noeud<E> {
  t: number;
  seq: number;
  ev: E;
}

export interface FileExportee<E> {
  seq: number;
  /** Le tas tel quel : [numéro d'ordre, événement]. */
  evenements: [number, E][];
}

export class FileEvenements<E extends { t: number }> {
  private tas: Noeud<E>[] = [];
  private seq = 0;

  get taille(): number {
    return this.tas.length;
  }

  ajouter(ev: E): void {
    this.tas.push({ t: ev.t, seq: this.seq++, ev });
    this.monter(this.tas.length - 1);
  }

  /** Prochain événement, sans le retirer. */
  prochain(): E | undefined {
    return this.tas[0]?.ev;
  }

  retirer(): E | undefined {
    const tas = this.tas;
    if (tas.length === 0) return undefined;
    const haut = tas[0];
    const dernier = tas.pop()!;
    if (tas.length > 0) {
      tas[0] = dernier;
      this.descendre(0);
    }
    return haut.ev;
  }

  /** État complet (tas et compteur), pour la sauvegarde : l'ordre à date égale est préservé. */
  exporter(): FileExportee<E> {
    return { seq: this.seq, evenements: this.tas.map((n) => [n.seq, n.ev]) };
  }

  static importer<E extends { t: number }>(d: FileExportee<E>): FileEvenements<E> {
    const f = new FileEvenements<E>();
    f.seq = d.seq;
    f.tas = d.evenements.map(([seq, ev]) => ({ t: ev.t, seq, ev }));
    return f;
  }

  private avant(x: Noeud<E>, y: Noeud<E>): boolean {
    return x.t < y.t || (x.t === y.t && x.seq < y.seq);
  }

  private monter(i: number): void {
    const tas = this.tas;
    const noeud = tas[i];
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.avant(noeud, tas[parent])) break;
      tas[i] = tas[parent];
      i = parent;
    }
    tas[i] = noeud;
  }

  private descendre(i: number): void {
    const tas = this.tas;
    const n = tas.length;
    const noeud = tas[i];
    for (;;) {
      let enfant = 2 * i + 1;
      if (enfant >= n) break;
      if (enfant + 1 < n && this.avant(tas[enfant + 1], tas[enfant])) enfant++;
      if (!this.avant(tas[enfant], noeud)) break;
      tas[i] = tas[enfant];
      i = enfant;
    }
    tas[i] = noeud;
  }
}
