/**
 * Scène de la galaxie (PixiJS / WebGL), dessinée en fond de l'interface.
 *
 * - Les systèmes sont des étoiles le long d'une spirale. Leur taille à l'écran
 *   reste lisible à tout niveau de zoom.
 * - On se déplace en glissant (souris ou doigt), on zoome à la molette ou en
 *   pinçant, et on choisit un système d'un toucher.
 * - Les flottes du joueur (cyan) et les flottes hostiles qui le visent (rouge)
 *   se déplacent en temps réel le long de trajectoires courbes.
 */
import { Application, BitmapText, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { Coord } from '@moteur';
import type { VueCarte, VueFlotte, VueMenace } from '@protocole';
import { hachage, pointSpirale, positionSysteme, RAYON_GALAXIE, teinteGalaxie } from './disposition.ts';

const TEX = 64;
const CYAN = 0x5ff4ff;
const ROUGE = 0xff4d5e;
const AMBRE = 0xffb547;

/**
 * Cadence d'images de la scène. Sans limite, elle suit l'écran (120 Hz et plus),
 * et chaque image force aussi le navigateur à recalculer le flou des panneaux
 * posés dessus : ça sature le processus GPU que Chrome partage entre tous ses
 * onglets (une vidéo Twitch à côté perdait une image sur deux).
 * - mouvement : caméra qui glisse, zoom, recentrage ;
 * - animation : flottes en vol, anneau de sélection ;
 * - arrière-plan : animations, fenêtre sans le focus ;
 * - rien à animer, ou un panneau couvre la galaxie : la boucle s'arrête
 *   jusqu'au prochain changement.
 * Pixi arrondit l'écart entre images à la milliseconde inférieure : une limite
 * pile à 60 tomberait vers 48 sur un écran 120 Hz, d'où 64 / 32 / 16.
 */
const IPS_MOUVEMENT = 64;
const IPS_ANIMATION = 32;
const IPS_ARRIERE_PLAN = 16;
/** Durée pendant laquelle on garde la cadence pleine après un changement (ms). */
const REVEIL_MS = 400;

interface Etoile {
  s: number;
  x: number;
  y: number;
  /** Diamètre à l'écran (px) au zoom d'ensemble. */
  d: number;
  moi: boolean;
  coeur: Sprite;
  halo: Sprite | null;
  inactif: Sprite | null;
  debris: Sprite | null;
  etiquette: BitmapText;
  vous: BitmapText | null;
}

function texture(taille: number, arrets: [number, number][]): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = taille;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(taille / 2, taille / 2, 0, taille / 2, taille / 2, taille / 2);
  for (const [pos, alpha] of arrets) g.addColorStop(pos, `rgba(255,255,255,${alpha})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, taille, taille);
  return Texture.from(c);
}

export class SceneGalaxie {
  /** Système touché (null : toucher dans le vide). */
  surSelection: (g: number, s: number | null) => void = () => {};

  private readonly app = new Application();
  private pret = false;
  private detruite = false;
  private readonly fond = new Container();
  private readonly monde = new Container();
  private readonly brume = new Container();
  private readonly decor = new Graphics();
  private readonly noyau = new Container();
  private readonly traces = new Graphics();
  private readonly halos = new Container();
  private readonly coeurs = new Container();
  private readonly surcouche = new Graphics();
  private readonly etiquettes = new Container();
  private texHalo: Texture = Texture.EMPTY;
  private texPoint: Texture = Texture.EMPTY;

  private galaxie = 1;
  private carte: VueCarte | null = null;
  private moi = -1;
  private flottes: VueFlotte[] = [];
  private menaces: VueMenace[] = [];
  private tJeu: () => number = () => 0;
  private selection: number | null = null;
  private selectionEnAttente: { s: number; decalagePx: number } | null = null;
  private etoiles: Etoile[] = [];
  private aConstruire = true;
  private horloge = 0;

  private cam = { x: 0, y: 0, zoom: 0.3 };
  private cibleCam: { x: number; y: number; zoom: number } | null = null;
  private readonly pointeurs = new Map<number, { x: number; y: number }>();
  private glisse = 0;
  /** Jusqu'à quand (performance.now) garder la cadence pleine. */
  private reveilJusqua = 0;
  /** Flottes et menaces dessinées à la dernière image. */
  private trajetsVisibles = 0;
  /** Faux quand un panneau couvre la galaxie : les trajets ne bougent plus (voir `animerFlottes`). */
  private flottesAnimees = true;
  private readonly surReveil = (): void => this.reveiller();

  async init(hote: HTMLElement): Promise<void> {
    await this.app.init({
      resizeTo: hote,
      background: '#04050d',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    if (this.detruite) {
      this.app.destroy(true, { children: true });
      return;
    }
    hote.appendChild(this.app.canvas);
    this.texHalo = texture(128, [[0, 1], [0.18, 0.5], [0.45, 0.12], [1, 0]]);
    this.texPoint = texture(TEX, [[0, 1], [0.55, 1], [0.8, 0.35], [1, 0]]);
    this.app.stage.addChild(this.fond, this.monde);
    this.monde.addChild(this.brume, this.decor, this.noyau, this.traces, this.halos, this.coeurs, this.surcouche, this.etiquettes);
    this.construireFond();
    this.pret = true;
    this.cam.zoom = this.zoomEnsemble();
    this.brancherEntrees(this.app.canvas);
    this.app.ticker.add((tk) => {
      this.image(tk.deltaMS);
      this.reglerCadence();
    });
    window.addEventListener('resize', this.surReveil);
    window.addEventListener('focus', this.surReveil);
    this.reveiller();
    // Demande de sélection arrivée avant que la scène soit prête.
    if (this.selectionEnAttente) {
      const { s, decalagePx } = this.selectionEnAttente;
      this.selectionEnAttente = null;
      this.selectionner(s, true, decalagePx);
    }
  }

  detruire(): void {
    this.detruite = true;
    window.removeEventListener('resize', this.surReveil);
    window.removeEventListener('focus', this.surReveil);
    if (this.pret) this.app.destroy(true, { children: true });
  }

  definirCarte(carte: VueCarte | null, moi: number): void {
    this.carte = carte;
    this.moi = moi;
    this.aConstruire = true;
    this.reveiller();
  }

  definirFlottes(flottes: VueFlotte[], menaces: VueMenace[], tJeu: () => number): void {
    this.flottes = flottes;
    this.menaces = menaces;
    this.tJeu = tJeu;
    this.reveiller();
  }

  /**
   * Hors de la vue Galaxie, la scène n'est plus qu'un fond flouté sous les panneaux : les flottes y restent
   * figées. Chaque image du fond oblige le navigateur à recalculer le flou des panneaux posés dessus, et les
   * trajets la faisaient tourner à 32 images par seconde dès qu'une flotte volait.
   */
  animerFlottes(oui: boolean): void {
    if (oui === this.flottesAnimees) return;
    this.flottesAnimees = oui;
    this.reveiller();
  }

  afficherGalaxie(g: number): void {
    if (g === this.galaxie) return;
    this.galaxie = g;
    this.aConstruire = true;
    if (this.pret) this.cibleCam = { x: 0, y: 0, zoom: this.zoomEnsemble() };
    this.reveiller();
  }

  /**
   * `decalagePx` : décalage horizontal du point de mire, pour que le système
   * choisi apparaisse dans la partie de l'écran non couverte par un panneau.
   */
  selectionner(s: number | null, centrer: boolean, decalagePx = 0): void {
    this.selection = s;
    if (!this.pret) {
      this.selectionEnAttente = s !== null && centrer ? { s, decalagePx } : null;
      return;
    }
    if (s !== null && centrer) {
      const p = positionSysteme(this.galaxie, s, this.nbSystemes());
      const zoom = Math.max(this.cam.zoom, this.zoomEnsemble() * 3);
      this.cibleCam = { x: p.x - decalagePx / zoom, y: p.y, zoom };
    }
    this.reveiller();
  }

  vueEnsemble(): void {
    if (!this.pret) return;
    this.cibleCam = { x: 0, y: 0, zoom: this.zoomEnsemble() };
    this.reveiller();
  }

  zoomer(facteur: number): void {
    if (!this.pret) return;
    const z = this.borneZoom(this.cam.zoom * facteur);
    this.cibleCam = { x: this.cam.x, y: this.cam.y, zoom: z };
    this.reveiller();
  }

  // ── Cadence ───────────────────────────────────────────────────────────────

  /** Repasse à la cadence pleine pour un moment (et relance la boucle si elle dormait). */
  private reveiller(): void {
    if (!this.pret || this.detruite) return;
    this.reveilJusqua = performance.now() + REVEIL_MS;
    const tk = this.app.ticker;
    tk.maxFPS = IPS_MOUVEMENT;
    if (!tk.started) tk.start();
  }

  /** Après chaque image : choisit la cadence de la suivante, ou arrête la boucle. */
  private reglerCadence(): void {
    const tk = this.app.ticker;
    if (this.cibleCam || this.pointeurs.size > 0 || performance.now() < this.reveilJusqua) {
      tk.maxFPS = IPS_MOUVEMENT;
    } else if (this.flottesAnimees && (this.trajetsVisibles > 0 || this.selection !== null)) {
      tk.maxFPS = document.hasFocus() ? IPS_ANIMATION : IPS_ARRIERE_PLAN;
    } else {
      tk.stop();
    }
  }

  // ── Construction ──────────────────────────────────────────────────────────

  private nbSystemes(): number {
    return this.carte?.systemes ?? 250;
  }

  /** Zoom qui fait tenir toute la galaxie à l'écran (valeur de repli tant que le rendu n'existe pas). */
  private zoomEnsemble(): number {
    if (!this.pret) return 0.3;
    const { width, height } = this.app.screen;
    return Math.min(width, height) / (2 * RAYON_GALAXIE * 1.06) || 0.3;
  }

  private borneZoom(z: number): number {
    const e = this.zoomEnsemble();
    return Math.min(e * 14, Math.max(e * 0.6, z));
  }

  private construireFond(): void {
    const ciel = new Graphics();
    for (let i = 0; i < 900; i++) {
      const x = (Math.random() - 0.5) * 5200;
      const y = (Math.random() - 0.5) * 3600;
      const bleu = Math.random() < 0.3;
      ciel.circle(x, y, 0.4 + Math.random() * 1.1).fill({ color: bleu ? 0xb9d2ff : 0xffffff, alpha: 0.15 + Math.random() * 0.6 });
    }
    this.fond.addChild(ciel);
    const nebuleuses = [0x6a3cff, 0x2a6dff, 0x16b6a8, 0xff3c8e, 0x3d5cff, 0x8a3cff];
    nebuleuses.forEach((teinte, i) => {
      const n = new Sprite(this.texHalo);
      n.anchor.set(0.5);
      n.position.set((hachage(i + 11) - 0.5) * 3000, (hachage(i + 29) - 0.5) * 2000);
      n.scale.set(9 + hachage(i + 3) * 10);
      n.tint = teinte;
      n.alpha = 0.07;
      n.blendMode = 'add';
      this.fond.addChild(n);
    });
  }

  private construireGalaxie(): void {
    const g = this.galaxie;
    const nb = this.nbSystemes();
    const teinte = teinteGalaxie(g);

    // Brume lumineuse et poussière d'étoiles le long du bras, puis noyau.
    this.brume.removeChildren().forEach((x) => x.destroy());
    for (let i = 0; i < 110; i++) {
      const u = 0.01 + (i / 110) * 0.99;
      const p = pointSpirale(g, u);
      const b = new Sprite(this.texHalo);
      b.anchor.set(0.5);
      b.position.set(p.x + (hachage(i + 501) - 0.5) * 80, p.y + (hachage(i + 907) - 0.5) * 80);
      b.scale.set(2.2 + u * 2.2 + hachage(i + 77) * 1.2);
      b.tint = hachage(i + 13) < 0.3 ? 0xffffff : teinte;
      b.alpha = 0.05 + hachage(i + 31) * 0.05;
      b.blendMode = 'add';
      this.brume.addChild(b);
    }
    this.decor.clear();
    for (let i = 0; i < 3200; i++) {
      const u = hachage(g * 7919 + i);
      const p = pointSpirale(g, u);
      const ecart = 40 + 180 * u;
      const x = p.x + (hachage(i * 3 + 1) - 0.5) * ecart * 2;
      const y = p.y + (hachage(i * 3 + 2) - 0.5) * ecart * 2;
      const blanc = hachage(i * 5 + 3) < 0.35;
      this.decor.circle(x, y, 0.8 + hachage(i * 7) * 2.6).fill({ color: blanc ? 0xffffff : teinte, alpha: 0.08 + hachage(i * 11) * 0.28 });
    }
    this.noyau.removeChildren();
    for (const [echelle, alpha, couleur] of [[11, 0.35, teinte], [5, 0.5, 0xffe6bf], [1.8, 0.75, 0xffffff]] as const) {
      const h = new Sprite(this.texHalo);
      h.anchor.set(0.5);
      h.scale.set(echelle);
      h.alpha = alpha;
      h.tint = couleur;
      h.blendMode = 'add';
      this.noyau.addChild(h);
    }

    // Occupation des systèmes de cette galaxie.
    const occ = new Map<number, { nb: number; moi: boolean; inactifs: number }>();
    const debris = new Set<number>();
    if (this.carte) {
      for (const [, pg, ps, , proprio] of this.carte.planetes) {
        if (pg !== g) continue;
        const o = occ.get(ps) ?? { nb: 0, moi: false, inactifs: 0 };
        o.nb++;
        if (proprio === this.moi) o.moi = true;
        if (this.carte.joueurs[proprio]?.statut === 'inactif') o.inactifs++;
        occ.set(ps, o);
      }
      for (const [dg, ds] of this.carte.debris) if (dg === g) debris.add(ds);
    }

    for (const c of [this.halos, this.coeurs, this.etiquettes]) c.removeChildren().forEach((x) => x.destroy());
    this.etoiles = [];
    for (let s = 1; s <= nb; s++) {
      const { x, y } = positionSysteme(g, s, nb);
      const o = occ.get(s);
      const sprite = (tex: Texture, couleur: number, alpha: number, parent: Container): Sprite => {
        const sp = new Sprite(tex);
        sp.anchor.set(0.5);
        sp.position.set(x, y);
        sp.tint = couleur;
        sp.alpha = alpha;
        parent.addChild(sp);
        return sp;
      };
      const d = o ? (o.moi ? 8 : 4.5 + Math.min(o.nb, 6) * 0.8) : 3;
      const coeur = sprite(this.texPoint, o ? (o.moi ? CYAN : 0xeaf1ff) : 0x8090b8, o ? 1 : 0.7, this.coeurs);
      let halo: Sprite | null = null;
      if (o) {
        halo = sprite(this.texHalo, o.moi ? 0x2fe6ff : teinte, o.moi ? 0.95 : 0.45, this.halos);
        halo.blendMode = 'add';
      }
      const inactif = o && o.inactifs > 0 ? sprite(this.texPoint, AMBRE, 1, this.coeurs) : null;
      const deb = debris.has(s) ? sprite(this.texPoint, 0xc79a6b, 0.95, this.coeurs) : null;
      const etiquette = new BitmapText({ text: String(s), style: { fontFamily: 'Arial', fontSize: 22, fill: 0xa9bbdd } });
      etiquette.anchor.set(0.5, 0);
      this.etiquettes.addChild(etiquette);
      let vous: BitmapText | null = null;
      if (o?.moi) {
        vous = new BitmapText({ text: 'VOUS', style: { fontFamily: 'Arial', fontSize: 22, fill: CYAN, fontWeight: 'bold', letterSpacing: 2 } });
        vous.anchor.set(0.5, 1);
        this.etiquettes.addChild(vous);
      }
      this.etoiles.push({ s, x, y, d, moi: !!o?.moi, coeur, halo, inactif, debris: deb, etiquette, vous });
    }
  }

  // ── Animation ─────────────────────────────────────────────────────────────

  private image(dtMs: number): void {
    this.horloge += dtMs;
    if (this.aConstruire) {
      this.construireGalaxie();
      this.aConstruire = false;
    }
    const cam = this.cam;
    if (this.cibleCam) {
      const k = 1 - Math.pow(0.002, dtMs / 1000);
      cam.x += (this.cibleCam.x - cam.x) * k;
      cam.y += (this.cibleCam.y - cam.y) * k;
      cam.zoom += (this.cibleCam.zoom - cam.zoom) * k;
      if (Math.abs(this.cibleCam.zoom - cam.zoom) < cam.zoom * 0.002 && Math.hypot(this.cibleCam.x - cam.x, this.cibleCam.y - cam.y) < 1) this.cibleCam = null;
    }
    cam.zoom = this.borneZoom(cam.zoom);
    const borne = RAYON_GALAXIE * 1.2;
    cam.x = Math.max(-borne, Math.min(borne, cam.x));
    cam.y = Math.max(-borne, Math.min(borne, cam.y));

    const { width: W, height: H } = this.app.screen;
    this.monde.scale.set(cam.zoom);
    this.monde.position.set(W / 2 - cam.x * cam.zoom, H / 2 - cam.y * cam.zoom);
    this.fond.position.set(W / 2 - cam.x * cam.zoom * 0.08, H / 2 - cam.y * cam.zoom * 0.08);

    // Tailles à l'écran : elles grossissent doucement avec le zoom, sans exploser.
    const relatif = cam.zoom / this.zoomEnsemble();
    const croissance = Math.pow(relatif, 0.35);
    const px = 1 / cam.zoom;
    const numeros = Math.min(1, Math.max(0, (relatif - 2.2) / 0.8));
    for (const e of this.etoiles) {
      const dpx = e.d * croissance;
      e.coeur.scale.set((dpx * px) / TEX);
      e.halo?.scale.set((dpx * (e.moi ? 7 : 4.5) * px) / 128);
      const decalage = (dpx / 2 + 3) * px;
      if (e.inactif) {
        e.inactif.position.set(e.x + decalage, e.y - decalage);
        e.inactif.scale.set((4 * croissance * px) / TEX);
      }
      if (e.debris) {
        e.debris.position.set(e.x - decalage, e.y + decalage);
        e.debris.scale.set((3.5 * croissance * px) / TEX);
      }
      e.etiquette.visible = numeros > 0;
      if (numeros > 0) {
        e.etiquette.alpha = numeros;
        e.etiquette.position.set(e.x, e.y + decalage + 2 * px);
        e.etiquette.scale.set(0.5 * px);
      }
      if (e.vous) {
        e.vous.position.set(e.x, e.y - decalage - 6 * px);
        e.vous.scale.set(0.5 * px);
      }
    }

    // Anneaux : nos systèmes, et la sélection (pulsante).
    const sc = this.surcouche;
    sc.clear();
    for (const e of this.etoiles) {
      if (e.moi) sc.circle(e.x, e.y, (e.d * croissance) / 2 * px + 6 * px).stroke({ width: 1.4 * px, color: CYAN, alpha: 0.85 });
    }
    if (this.selection !== null) {
      const e = this.etoiles[this.selection - 1];
      if (e) {
        const r = ((e.d * croissance) / 2 + 12 + Math.sin(this.horloge / 260) * 2) * px;
        sc.circle(e.x, e.y, r).stroke({ width: 1.6 * px, color: 0xffffff, alpha: 0.95 });
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + this.horloge / 2400;
          sc.moveTo(e.x + Math.cos(a) * r * 1.25, e.y + Math.sin(a) * r * 1.25)
            .lineTo(e.x + Math.cos(a) * r * 1.6, e.y + Math.sin(a) * r * 1.6)
            .stroke({ width: 1.6 * px, color: 0xffffff, alpha: 0.8 });
        }
      }
    }

    this.dessinerFlottes(px);
  }

  private dessinerFlottes(px: number): void {
    const g = this.traces;
    g.clear();
    this.trajetsVisibles = 0;
    if (this.etoiles.length === 0) return;
    const t = this.tJeu();
    const pulse = 1 + 0.35 * Math.sin(this.horloge / 140);

    for (const f of this.flottes) {
      if (f.origine.coord.g !== this.galaxie || f.cible.coord.g !== this.galaxie) continue;
      this.trajetsVisibles++;
      const allerDuree = Math.max(1, f.arrivee - f.depart);
      let u: number;
      if (!f.enRetour) {
        u = (t - f.depart) / allerDuree;
      } else {
        // Le retour commence à mi-chemin entre départ et retour (rappel compris).
        const debutRetour = (f.retour + f.depart) / 2;
        const u0 = Math.min(1, (debutRetour - f.depart) / allerDuree);
        u = u0 * (1 - (t - debutRetour) / Math.max(1, f.retour - debutRetour));
      }
      this.trajet(f.origine.coord, f.cible.coord, u, CYAN, f.enRetour ? 0.55 : 1, 1, px);
    }
    for (const m of this.menaces) {
      if (m.origine.g !== this.galaxie || m.cible.coord.g !== this.galaxie) continue;
      this.trajetsVisibles++;
      const u =(t - m.depart) / Math.max(1, m.arrivee - m.depart);
      this.trajet(m.origine, m.cible.coord, u, ROUGE, 1, pulse, px);
    }
  }

  private trajet(o: Coord, c: Coord, u: number, couleur: number, alpha: number, echelle: number, px: number): void {
    const g = this.traces;
    const a = this.etoiles[o.s - 1];
    const b = this.etoiles[c.s - 1];
    if (!a || !b) return;
    const k = Math.min(1, Math.max(0, u));
    let x: number;
    let y: number;
    if (a === b) {
      // Même système : petite orbite autour de l'étoile.
      const r = 16 * px;
      g.circle(a.x, a.y, r).stroke({ width: 1 * px, color: couleur, alpha: 0.3 * alpha });
      x = a.x + Math.cos(k * Math.PI * 2 - Math.PI / 2) * r;
      y = a.y + Math.sin(k * Math.PI * 2 - Math.PI / 2) * r;
    } else {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const cx = (a.x + b.x) / 2 - dy * 0.22;
      const cy = (a.y + b.y) / 2 + dx * 0.22;
      g.moveTo(a.x, a.y).quadraticCurveTo(cx, cy, b.x, b.y).stroke({ width: 1.3 * px, color: couleur, alpha: 0.35 * alpha });
      const v = 1 - k;
      x = v * v * a.x + 2 * v * k * cx + k * k * b.x;
      y = v * v * a.y + 2 * v * k * cy + k * k * b.y;
    }
    g.circle(x, y, 8 * px * echelle).fill({ color: couleur, alpha: 0.22 * alpha });
    g.circle(x, y, 3.2 * px).fill({ color: couleur, alpha });
  }

  // ── Entrées ───────────────────────────────────────────────────────────────

  private brancherEntrees(c: HTMLCanvasElement): void {
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointeurs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointeurs.size === 1) this.glisse = 0;
      this.cibleCam = null;
      this.reveiller();
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.pointeurs.get(e.pointerId);
      if (!p) return;
      const nx = e.offsetX;
      const ny = e.offsetY;
      if (this.pointeurs.size === 1) {
        this.cam.x -= (nx - p.x) / this.cam.zoom;
        this.cam.y -= (ny - p.y) / this.cam.zoom;
        this.glisse += Math.abs(nx - p.x) + Math.abs(ny - p.y);
      } else if (this.pointeurs.size === 2) {
        const autre = [...this.pointeurs.entries()].find(([id]) => id !== e.pointerId)?.[1];
        if (autre) {
          const avant = Math.hypot(p.x - autre.x, p.y - autre.y);
          const apres = Math.hypot(nx - autre.x, ny - autre.y);
          const mx = (nx + autre.x) / 2;
          const my = (ny + autre.y) / 2;
          if (avant > 0) this.zoomerAutour(mx, my, apres / avant);
          this.cam.x -= (nx - p.x) / 2 / this.cam.zoom;
          this.cam.y -= (ny - p.y) / 2 / this.cam.zoom;
        }
        this.glisse += 100;
      }
      p.x = nx;
      p.y = ny;
      this.reveiller();
    });
    const fin = (e: PointerEvent): void => {
      if (!this.pointeurs.delete(e.pointerId)) return;
      this.reveiller();
      if (this.pointeurs.size === 0 && this.glisse < 8 && e.type === 'pointerup') this.toucher(e.offsetX, e.offsetY);
    };
    c.addEventListener('pointerup', fin);
    c.addEventListener('pointercancel', fin);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.cibleCam = null;
        this.zoomerAutour(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015));
        this.reveiller();
      },
      { passive: false },
    );
  }

  private zoomerAutour(sx: number, sy: number, facteur: number): void {
    const { width: W, height: H } = this.app.screen;
    const z = this.cam.zoom;
    const wx = (sx - W / 2) / z + this.cam.x;
    const wy = (sy - H / 2) / z + this.cam.y;
    const nz = this.borneZoom(z * facteur);
    this.cam.x = wx - (sx - W / 2) / nz;
    this.cam.y = wy - (sy - H / 2) / nz;
    this.cam.zoom = nz;
  }

  private toucher(sx: number, sy: number): void {
    const { width: W, height: H } = this.app.screen;
    let meilleure: Etoile | null = null;
    let min = 26;
    for (const e of this.etoiles) {
      const d = Math.hypot((e.x - this.cam.x) * this.cam.zoom + W / 2 - sx, (e.y - this.cam.y) * this.cam.zoom + H / 2 - sy);
      if (d < min) {
        min = d;
        meilleure = e;
      }
    }
    this.surSelection(this.galaxie, meilleure ? meilleure.s : null);
  }
}
