/** Panneau d'un système : ses 15 positions, leurs occupants et les actions possibles. */
import { useEffect, useId, useState } from 'react';
import { distance, dureeVol, res, vitesseFlotte, type Coord, type Mission, rythmeFlotte } from '@moteur';
import type { VuePosition, VueSysteme } from '@protocole';
import { api } from '../api.ts';
import { Astre, Panneau, Relique, Rendements, Statut, teinteAstre, TexteRessources } from '../composants.tsx';
import { compact, coord as texteCoord, duree, nombre, nomPlanete } from '../format.ts';
import { Icone, type NomIcone } from '../icones.tsx';
import { useJeu } from '../jeu.tsx';

/** Nombre de sondes envoyées à chaque espionnage, retenu par le navigateur. */
const CLE_SONDES = 'astra.sondesParEspionnage';

function sondesRetenues(): number {
  try {
    const n = Number(localStorage.getItem(CLE_SONDES));
    return Number.isSafeInteger(n) && n >= 1 ? n : 3;
  } catch {
    return 3;
  }
}

export function PanneauSysteme({ g, s }: { g: number; s: number }) {
  const { etat, planete, voirSysteme, fermerSysteme, ouvrirEnvoi, preparerCorruption, carte, commande, notifier } = useJeu();
  const [vue, setVue] = useState<VueSysteme | null>(null);
  const [sondes, setSondes] = useState(sondesRetenues);
  const nbSystemes = carte?.systemes ?? etat.config.systemes;
  const sondesDispo = (planete.vaisseaux.sonde ?? 0) + (planete.abri.sonde ?? 0);

  const changerSondes = (texte: string): void => {
    const n = Math.max(1, Math.floor(Number(texte) || 1));
    setSondes(n);
    try {
      localStorage.setItem(CLE_SONDES, String(n));
    } catch {
      // Sans stockage (navigation privée…), le nombre vaut pour la session.
    }
  };

  /** Espionnage en un clic, depuis la planète choisie, sans passer par l'envoi de flotte. */
  const espionner = (pos: VuePosition): void => {
    const cible = { g, s, p: pos.p };
    const nom = pos.planete ? nomPlanete(pos.planete.nom, pos.planete.proprietaire.nom) : '';
    if (etat.joueur.flottesEnVol >= etat.joueur.flottesMax) return notifier('erreur', 'Aucun créneau de flotte libre.');
    if (sondesDispo < sondes) return notifier('erreur', `Pas assez de sondes sur ${planete.nom} : ${nombre(sondesDispo)} / ${nombre(sondes)}.`);
    const vol = dureeVol(distance(planete.coord, cible), vitesseFlotte({ sonde: sondes }, etat.joueur), 1, rythmeFlotte(etat.config));
    void commande(
      { action: 'flotte', planete: planete.id, cible, mission: 'espionnage', vaisseaux: { sonde: sondes }, cargaison: res(), vitesse: 1 },
      `${nombre(sondes)} sonde${sondes > 1 ? 's' : ''} → ${nom} ${texteCoord(cible)} · ${duree(vol)}`,
    );
  };

  useEffect(() => {
    let actif = true;
    setVue(null);
    api.systeme(g, s).then((v) => actif && setVue(v), () => undefined);
    return () => {
      actif = false;
    };
  }, [g, s, etat.version]);

  const precedent = s > 1 ? s - 1 : nbSystemes;
  const suivant = s < nbSystemes ? s + 1 : 1;
  const occupees = vue?.positions.filter((p) => p.planete).length ?? 0;

  return (
    <Panneau
      titre={`Système ${g}:${s}`}
      sousTitre={vue ? `${occupees} planète${occupees > 1 ? 's' : ''} sur ${vue.positions.length}` : 'Chargement…'}
      actions={
        <>
          <label className="sondes-espionnage" title={`Sondes envoyées à chaque espionnage (${nombre(sondesDispo)} sur ${planete.nom})`}>
            <Icone nom="oeil" taille={16} />
            <input type="number" min={1} inputMode="numeric" value={sondes} aria-label="Sondes par espionnage" onChange={(e) => changerSondes(e.target.value)} />
            <span className={sondesDispo < sondes ? 'manque' : 'texte-faible'}>/ {nombre(sondesDispo)}</span>
          </label>
          <button className="bouton-icone" aria-label="Système précédent" onClick={() => voirSysteme(g, precedent)}>
            <Icone nom="gauche" />
          </button>
          <button className="bouton-icone" aria-label="Système suivant" onClick={() => voirSysteme(g, suivant)}>
            <Icone nom="droite" />
          </button>
          <button className="bouton-icone" aria-label="Fermer" onClick={fermerSysteme}>
            <Icone nom="fermer" />
          </button>
        </>
      }
    >
      <div className="systeme">
        {vue && <BandeauSysteme positions={vue.positions} />}
        <ol className="positions">
          {vue?.positions.map((pos) => (
            <Position
              key={pos.p}
              pos={pos}
              coord={{ g, s, p: pos.p }}
              surAction={(mission) => (mission === 'espionnage' ? espionner(pos) : ouvrirEnvoi({ cible: { g, s, p: pos.p }, mission }))}
              surCorruption={() => preparerCorruption({ g, s, p: pos.p })}
            />
          ))}
        </ol>
      </div>
    </Panneau>
  );
}

/** Le système vu de profil : le soleil, puis les orbites et leurs planètes. */
function BandeauSysteme({ positions }: { positions: VuePosition[] }) {
  const id = useId().replace(/:/g, '');
  const n = positions.length;
  const x = (p: number): number => 150 + ((p - 1) * 430) / Math.max(1, n - 1);
  return (
    <svg className="bandeau-systeme" viewBox="0 0 600 72" role="img" aria-label="Vue de profil du système">
      <defs>
        <radialGradient id={`${id}s`}>
          <stop offset="0" stopColor="#fffbe8" />
          <stop offset=".22" stopColor="#ffd36b" />
          <stop offset=".42" stopColor="#ff9a3c" stopOpacity=".5" />
          <stop offset="1" stopColor="#ff6a1f" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="18" cy="30" r="110" fill={`url(#${id}s)`} />
      <line x1="125" y1="30" x2="592" y2="30" stroke="rgba(140,170,255,.28)" strokeDasharray="2 7" />
      {positions.map((pos) => {
        const c = pos.planete;
        const cx = x(pos.p);
        return (
          <g key={pos.p}>
            {c ? (
              <>
                <circle cx={cx} cy="30" r={6 + (c.id % 4)} fill={teinteAstre(c.temperature)} />
                {c.proprietaire.statut === 'moi' && <circle cx={cx} cy="30" r="14" fill="none" stroke="var(--cyan)" strokeWidth="1.5" />}
                {c.proprietaire.statut === 'inactif' && <circle cx={cx + 9} cy="20" r="3" fill="var(--ambre)" />}
              </>
            ) : (
              <circle cx={cx} cy="30" r="2.5" fill="rgba(140,170,255,.4)" />
            )}
            {pos.debris && <circle cx={cx} cy="48" r="2.5" fill="#c79a6b" />}
            {pos.gisements.mana > 0 && <circle cx={cx - 5} cy="54" r="2.5" fill="var(--mana)" />}
            {pos.gisements.uranium > 0 && <circle cx={cx + 5} cy="54" r="2.5" fill="var(--uranium)" />}
            <text x={cx} y="68" textAnchor="middle" fontSize="11" fill="#8e9abd">
              {pos.p}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

interface Action {
  mission: Mission;
  libelle: string;
  icone: NomIcone;
}

function Position({ pos, coord, surAction, surCorruption }: { pos: VuePosition; coord: Coord; surAction: (m: Mission) => void; surCorruption: () => void }) {
  const p = pos.planete;
  const moi = p?.proprietaire.statut === 'moi';
  const actions: Action[] = [];
  if (p && moi) actions.push({ mission: 'transport', libelle: 'Transporter', icone: 'caisse' }, { mission: 'stationnement', libelle: 'Stationner', icone: 'ancre' });
  // Un débutant protégé ne peut être ni espionné ni attaqué : seules restent les actions pacifiques.
  if (p && !moi && p.proprietaire.statut !== 'debutant')
    actions.push({ mission: 'espionnage', libelle: 'Espionner', icone: 'oeil' }, { mission: 'attaque', libelle: 'Attaquer', icone: 'cible' });
  if (p && !moi) actions.push({ mission: 'transport', libelle: 'Transporter', icone: 'caisse' });
  if (!p) actions.push({ mission: 'colonisation', libelle: 'Coloniser', icone: 'drapeau' });
  if (pos.debris) actions.push({ mission: 'recyclage', libelle: 'Recycler', icone: 'recycler' });

  return (
    <li className={`position ${p ? '' : 'libre'} ${moi ? 'a-moi' : ''} ${p?.proprietaire.statut === 'inactif' ? 'inactive' : ''}`}>
      <span className="position-numero">{pos.p}</span>
      <span className="position-astre">
        {p ? <Astre temperature={p.temperature} graine={p.id} taille={30} halo={false} /> : <span className="emplacement-vide" />}
      </span>
      <div className="position-infos">
        {p ? (
          <span className="position-ligne">
            <strong>{p.nom}</strong>
            {p.reliques?.map((r) => <Relique key={r} r={r} />)}
            {p.mere && <span className="etiquette-planete">mère</span>}
            {p.occupant && <span className="etiquette-planete occupee">occupée · {p.occupant}</span>}
            <span className="position-proprio">
              {p.proprietaire.nom} <Statut statut={p.proprietaire.statut} />
              <span className="rang">
                n° {nombre(p.proprietaire.rang)} · {compact(p.proprietaire.points)} pts
              </span>
            </span>
          </span>
        ) : null}
        {/* Une position libre tient sur une ligne : sa température, puis ses rendements. */}
        <span className="position-ligne">
          {!p && <span className="texte-faible">Libre · {temperature(pos.temperature)}</span>}
          <Rendements e={pos} />
          {pos.debris && (
            <span className="debris">
              <Icone nom="recycler" taille={13} /> <TexteRessources r={pos.debris} abrege />
            </span>
          )}
        </span>
      </div>
      <div className="position-actions">
        {actions.map((a) => (
          <button key={a.mission} className="bouton-icone" title={a.libelle} aria-label={`${a.libelle} [${coord.g}:${coord.s}:${coord.p}]`} onClick={() => surAction(a.mission)}>
            <Icone nom={a.icone} />
          </button>
        ))}
        {p && !moi && p.proprietaire.statut !== 'debutant' && (
          <button className="bouton-icone" title="Corrompre" aria-label={`Corrompre [${coord.g}:${coord.s}:${coord.p}]`} onClick={surCorruption}>
            <Icone nom="masque" />
          </button>
        )}
      </div>
    </li>
  );
}

function temperature(t: number): string {
  return `${t > 0 ? '+' : ''}${t} °C`;
}
