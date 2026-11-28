/** Composants visuels réutilisables. */
import { useId, type ReactNode } from 'react';
import { facteurEmplacement, RESSOURCES, RESSOURCES_LOCALES, type Planete, type Res } from '@moteur';
import type { StatutJoueur } from '@protocole';
import { compact, duree, facteur, nombre } from './format.ts';
import { Icone, type NomIcone } from './icones.tsx';
import { useJeu } from './jeu.tsx';

// ── Astres ──────────────────────────────────────────────────────────────────

interface Palette {
  clair: string;
  moyen: string;
  sombre: string;
  atmosphere: string;
}

function palette(temperature: number): Palette {
  if (temperature > 140) return { clair: '#ffd08a', moyen: '#e2572b', sombre: '#3d0b05', atmosphere: '#ff7a3d' };
  if (temperature > 60) return { clair: '#f6e0ae', moyen: '#c38a4a', sombre: '#4a2c14', atmosphere: '#f0b46a' };
  if (temperature > -20) return { clair: '#a8f0d8', moyen: '#2c8fae', sombre: '#0c2442', atmosphere: '#67d4ff' };
  if (temperature > -80) return { clair: '#e2f1f7', moyen: '#7ea3bd', sombre: '#243a52', atmosphere: '#a8dcff' };
  return { clair: '#ffffff', moyen: '#a5d3ee', sombre: '#355e82', atmosphere: '#d6f3ff' };
}

/** Générateur déterministe minuscule : une même planète a toujours le même aspect. */
function hasard(graine: number): () => number {
  let s = (graine * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

export function Astre({ temperature, graine, taille = 48, halo = true }: { temperature: number; graine: number; taille?: number; halo?: boolean }) {
  const id = useId().replace(/:/g, '');
  const c = palette(temperature);
  const h = hasard(graine + 1);
  const bandes = Array.from({ length: 3 + Math.floor(h() * 4) }, () => ({ y: 18 + h() * 64, ry: 2 + h() * 7, o: 0.12 + h() * 0.22, clair: h() > 0.5 }));
  const taches = Array.from({ length: Math.floor(h() * 5) }, () => ({ x: 25 + h() * 50, y: 25 + h() * 50, r: 2 + h() * 6 }));
  const anneau = h() < 0.18;
  const inclinaison = -25 + h() * 50;
  return (
    <svg className="astre" width={taille} height={taille} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}c`} cx="36%" cy="32%" r="78%">
          <stop offset="0" stopColor={c.clair} />
          <stop offset=".5" stopColor={c.moyen} />
          <stop offset="1" stopColor={c.sombre} />
        </radialGradient>
        <radialGradient id={`${id}h`}>
          <stop offset=".62" stopColor={c.atmosphere} stopOpacity=".55" />
          <stop offset="1" stopColor={c.atmosphere} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}o`} cx="72%" cy="74%" r="70%">
          <stop offset=".35" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".75" />
        </radialGradient>
        <clipPath id={`${id}k`}>
          <circle cx="50" cy="50" r="34" />
        </clipPath>
      </defs>
      {halo && <circle cx="50" cy="50" r="49" fill={`url(#${id}h)`} />}
      {anneau && (
        <ellipse cx="50" cy="50" rx="47" ry="11" fill="none" stroke={c.clair} strokeOpacity=".35" strokeWidth="3" transform={`rotate(${inclinaison} 50 50)`} />
      )}
      <circle cx="50" cy="50" r="34" fill={`url(#${id}c)`} />
      <g clipPath={`url(#${id}k)`}>
        {bandes.map((b, i) => (
          <ellipse key={i} cx="50" cy={b.y} rx="44" ry={b.ry} fill={b.clair ? c.clair : c.sombre} opacity={b.o} transform={`rotate(${inclinaison / 3} 50 50)`} />
        ))}
        {taches.map((t, i) => (
          <circle key={i} cx={t.x} cy={t.y} r={t.r} fill={c.sombre} opacity=".25" />
        ))}
        <circle cx="50" cy="50" r="34" fill={`url(#${id}o)`} />
      </g>
      {anneau && (
        <path d="M3 50a47 11 0 0 0 94 0" fill="none" stroke={c.clair} strokeOpacity=".45" strokeWidth="3" transform={`rotate(${inclinaison} 50 50)`} />
      )}
    </svg>
  );
}

/** Couleur dominante d'une planète (pour les petites représentations). */
export function teinteAstre(temperature: number): string {
  return palette(temperature).moyen;
}

// ── Ressources et coûts ─────────────────────────────────────────────────────

export const ICONE_RESSOURCE = {
  metal: 'metal',
  cristal: 'cristal',
  hydrogene: 'hydrogene',
  nourriture: 'nourriture',
  credits: 'credits',
  mana: 'mana',
  uranium: 'uranium',
} as const satisfies Record<keyof Res, NomIcone>;

export const NOM_RESSOURCE: Record<keyof Res, string> = {
  metal: 'Métal',
  cristal: 'Cristal',
  hydrogene: 'Hydrogène',
  nourriture: 'Nourriture',
  credits: 'Crédits',
  mana: 'Mana',
  uranium: 'Uranium',
};

/** Relique d'une ressource : son icône, cerclée d'or. */
export function Relique({ r, taille = 13 }: { r: keyof Res; taille?: number }) {
  return (
    <span className={`relique res-${r}`} title={`Relique : ${NOM_RESSOURCE[r]}`}>
      <Icone nom={ICONE_RESSOURCE[r]} taille={taille} />
    </span>
  );
}

/** Rendement d'un emplacement pour une ressource : « ×1,21 », en vert au-dessus de 1, en rouge en dessous. `masquerUn` : rien à ×1. */
export function Rendement({ valeur, masquerUn = false }: { valeur: number; masquerUn?: boolean }) {
  const v = Math.round(valeur * 100) / 100;
  if (v === 1 && masquerUn) return null;
  const classe = v === 0 ? 'texte-faible' : v > 1 ? 'gain' : v < 1 ? 'perte' : '';
  return <span className={`rendement ${classe}`}>{facteur(v)}</span>;
}

/**
 * Rendements d'un emplacement : hydrogène et nourriture selon la température,
 * mana et uranium s'il y a un gisement. Métal, cristal et crédits rendent
 * partout autant : ils ne sont pas montrés.
 */
export function Rendements({ e }: { e: Pick<Planete, 'temperature' | 'gisements'> }) {
  return (
    <span className="rendements">
      {RESSOURCES_LOCALES.map((r) => {
        const v = facteurEmplacement(r, e);
        if (v === 0) return null;
        return (
          <span key={r} className={`rendement-ressource res-${r}`} title={NOM_RESSOURCE[r]}>
            <Icone nom={ICONE_RESSOURCE[r]} taille={13} />
            <Rendement valeur={v} />
          </span>
        );
      })}
    </span>
  );
}

/** Ressources non nulles, en texte : « 1 200 métal, 300 mana ». */
export function TexteRessources({ r, abrege = false }: { r: Res; abrege?: boolean }) {
  const parties = RESSOURCES.filter((k) => Math.round(r[k]) !== 0).map((k) => `${(abrege ? compact : nombre)(r[k])} ${NOM_RESSOURCE[k].toLowerCase()}`);
  return <>{parties.length ? parties.join(', ') : 'rien'}</>;
}

/** Coût, en rouge pour ce qui manque. */
export function Cout({ cout, stock }: { cout: Res; stock?: Res }) {
  return (
    <span className="cout">
      {RESSOURCES.filter((r) => cout[r] > 0).map((r) => (
        <span key={r} className={`cout-ligne res-${r} ${stock && stock[r] < cout[r] ? 'manque' : ''}`} title={NOM_RESSOURCE[r]}>
          <Icone nom={ICONE_RESSOURCE[r]} taille={14} />
          {compact(cout[r])}
        </span>
      ))}
    </span>
  );
}

/** Temps avant de pouvoir payer, d'après la production (null si jamais). */
export function delaiAvantPaiement(stock: Res, cout: Res, prodParSec: Res): number | null {
  let max = 0;
  for (const r of RESSOURCES) {
    const manque = cout[r] - stock[r];
    if (manque <= 0) continue;
    if (prodParSec[r] <= 0) return null;
    max = Math.max(max, manque / prodParSec[r]);
  }
  return max;
}

// ── Temps ───────────────────────────────────────────────────────────────────

export function CompteARebours({ fin, t }: { fin: number; t: number }) {
  return <span className="compte">{duree(fin - t)}</span>;
}

export function Progression({ debut, fin, t, couleur }: { debut: number; fin: number; t: number; couleur?: string }) {
  const p = fin > debut ? Math.min(1, Math.max(0, (t - debut) / (fin - debut))) : 1;
  return (
    <div className="progression" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}>
      <div style={{ width: `${p * 100}%`, ...(couleur ? { background: couleur } : {}) }} />
    </div>
  );
}

// ── Mise en page ────────────────────────────────────────────────────────────

export function Panneau({ titre, sousTitre, actions, children }: { titre: string; sousTitre?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="panneau">
      <header className="panneau-entete">
        <div>
          <h1>{titre}</h1>
          {sousTitre && <p className="sous-titre">{sousTitre}</p>}
        </div>
        {actions && <div className="panneau-actions">{actions}</div>}
      </header>
      <div className="panneau-corps">{children}</div>
    </section>
  );
}

export function Onglets<T extends string>({ valeur, options, surChoix }: { valeur: T; options: { id: T; libelle: ReactNode }[]; surChoix: (v: T) => void }) {
  return (
    <div className="onglets" role="tablist">
      {options.map((o) => (
        <button key={o.id} role="tab" aria-selected={o.id === valeur} className={o.id === valeur ? 'actif' : ''} onClick={() => surChoix(o.id)}>
          {o.libelle}
        </button>
      ))}
    </div>
  );
}

export function Statut({ statut }: { statut: StatutJoueur }) {
  if (statut === 'moi') return <span className="badge badge-moi">Vous</span>;
  if (statut === 'inactif') return <span className="badge badge-inactif">Inactif</span>;
  if (statut === 'debutant') {
    return (
      <span className="badge badge-debutant" title="Protection des débutants : moins de 20 % de vos points. Ni espionnage, ni attaque, ni missiles.">
        Débutant
      </span>
    );
  }
  return null;
}

export function Vide({ children }: { children: ReactNode }) {
  return <p className="vide">{children}</p>;
}

/** Lien vers une position de la galaxie. */
export function LienCoord({ c, libelle }: { c: { g: number; s: number; p: number }; libelle?: string }) {
  const { voirSysteme } = useJeu();
  return (
    <button className="lien-coord" onClick={() => voirSysteme(c.g, c.s)} title="Voir dans la galaxie">
      {libelle ?? `[${c.g}:${c.s}:${c.p}]`}
    </button>
  );
}

export function Nombre({ n }: { n: number }) {
  return <>{nombre(n)}</>;
}
