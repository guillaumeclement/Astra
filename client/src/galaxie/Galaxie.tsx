/** Fond animé de la galaxie et ses contrôles. */
import { useEffect, useRef } from 'react';
import { Icone } from '../icones.tsx';
import { useJeu } from '../jeu.tsx';
import { SceneGalaxie } from './scene.ts';

export function FondGalaxie() {
  const { carte, etat, tJeu, galaxieAffichee, systeme, voirSysteme, fermerSysteme, vue } = useJeu();
  const hote = useRef<HTMLDivElement>(null);
  const scene = useRef<SceneGalaxie | null>(null);
  const rappels = useRef({ voirSysteme, fermerSysteme });
  rappels.current = { voirSysteme, fermerSysteme };

  useEffect(() => {
    const s = new SceneGalaxie();
    scene.current = s;
    s.surSelection = (g, sys) => (sys === null ? rappels.current.fermerSysteme() : rappels.current.voirSysteme(g, sys));
    s.init(hote.current!).catch((e: unknown) => console.error('Affichage de la galaxie indisponible :', e));
    return () => s.detruire();
  }, []);

  useEffect(() => scene.current?.definirCarte(carte, etat.joueur.id), [carte, etat.joueur.id]);
  useEffect(() => scene.current?.definirFlottes(etat.flottes, etat.menaces, tJeu), [etat.flottes, etat.menaces, tJeu]);
  useEffect(() => scene.current?.afficherGalaxie(galaxieAffichee), [galaxieAffichee]);
  // Les flottes ne bougent que dans la vue Galaxie : ailleurs, la scène n'est qu'un fond sous les panneaux.
  useEffect(() => scene.current?.animerFlottes(vue === 'galaxie'), [vue]);
  useEffect(() => {
    // Sur grand écran, le panneau couvre la gauche : on vise le centre de la partie libre.
    const bord = document.querySelector('.zone-panneau .panneau')?.getBoundingClientRect().right ?? 0;
    const largeur = window.innerWidth;
    const decalage = bord > 0 && bord < largeur - 200 ? (bord + largeur) / 2 - largeur / 2 : 0;
    scene.current?.selectionner(systeme && systeme.g === galaxieAffichee ? systeme.s : null, true, decalage);
  }, [systeme, galaxieAffichee]);

  // Exposé aux contrôles (zoom, vue d'ensemble).
  useEffect(() => {
    sceneActive = scene.current;
    return () => {
      sceneActive = null;
    };
  }, []);

  return <div className="fond-galaxie" ref={hote} />;
}

let sceneActive: SceneGalaxie | null = null;

export function ControlesGalaxie() {
  const { carte, etat, galaxieAffichee, afficherGalaxie, voirSysteme, planete } = useJeu();
  const nb = carte?.galaxies ?? etat.config.galaxies;
  return (
    <div className="controles-galaxie">
      <div className="selecteur-galaxie" role="group" aria-label="Galaxie affichée">
        <button aria-label="Galaxie précédente" onClick={() => afficherGalaxie(((galaxieAffichee - 2 + nb) % nb) + 1)}>
          <Icone nom="gauche" />
        </button>
        <span>
          Galaxie <strong>{galaxieAffichee}</strong>
        </span>
        <button aria-label="Galaxie suivante" onClick={() => afficherGalaxie((galaxieAffichee % nb) + 1)}>
          <Icone nom="droite" />
        </button>
      </div>
      <div className="boutons-carte">
        <button aria-label="Zoom avant" onClick={() => sceneActive?.zoomer(1.6)}>
          <Icone nom="plus" />
        </button>
        <button aria-label="Zoom arrière" onClick={() => sceneActive?.zoomer(1 / 1.6)}>
          <span className="moins" />
        </button>
        <button aria-label="Vue d'ensemble" onClick={() => sceneActive?.vueEnsemble()}>
          <Icone nom="galaxie" />
        </button>
        <button aria-label="Centrer sur ma planète" onClick={() => voirSysteme(planete.coord.g, planete.coord.s)}>
          <Icone nom="localiser" />
        </button>
      </div>
      <div className="legende">
        <span>
          <i className="pastille cyan" /> Vous
        </span>
        <span>
          <i className="pastille blanc" /> Occupé
        </span>
        <span>
          <i className="pastille ambre" /> Inactif
        </span>
        <span>
          <i className="pastille rouge" /> Menace
        </span>
      </div>
    </div>
  );
}
