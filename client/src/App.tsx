/** Mise en page : la galaxie en fond, la barre du haut, la navigation et le panneau actif. */
import { useState } from 'react';
import { RESSOURCES } from '@moteur';
import { Astre, ICONE_RESSOURCE, NOM_RESSOURCE } from './composants.tsx';
import { compact, debit, duree, nombre } from './format.ts';
import { ControlesGalaxie, FondGalaxie } from './galaxie/Galaxie.tsx';
import { PanneauSysteme } from './galaxie/Systeme.tsx';
import { Garde, PanneauEnErreur } from './garde.tsx';
import { Icone, type NomIcone } from './icones.tsx';
import { debitA, stockA, useHorloge, useJeu, type Vue } from './jeu.tsx';
import { Apercu } from './panneaux/Apercu.tsx';
import { Batiments, Recherche } from './panneaux/Batiments.tsx';
import { Bourse } from './panneaux/Bourse.tsx';
import { Chantier } from './panneaux/Chantier.tsx';
import { Classement } from './panneaux/Classement.tsx';
import { Espionnage } from './panneaux/Espionnage.tsx';
import { EnvoiFlotte, Flottes } from './panneaux/Flottes.tsx';
import { Simulateur } from './panneaux/Simulateur.tsx';
import { Messages } from './panneaux/Messages.tsx';
import { Interception } from './panneaux/Interception.tsx';
import { Assaut } from './panneaux/Assaut.tsx';
import { Portail } from './panneaux/Portail.tsx';
import { SectionMissiles } from './panneaux/Missiles.tsx';
import { Statistiques } from './panneaux/Statistiques.tsx';

const NAVIGATION: { vue: Vue; libelle: string; icone: NomIcone }[] = [
  { vue: 'apercu', libelle: 'Aperçu', icone: 'apercu' },
  { vue: 'batiments', libelle: 'Bâtiments', icone: 'batiments' },
  { vue: 'recherche', libelle: 'Recherche', icone: 'recherche' },
  { vue: 'chantier', libelle: 'Chantier', icone: 'chantier' },
  { vue: 'defense', libelle: 'Défense', icone: 'defense' },
  { vue: 'espionnage', libelle: 'Espionnage', icone: 'antenne' },
  { vue: 'flottes', libelle: 'Flottes', icone: 'flottes' },
  { vue: 'bourse', libelle: 'Bourse', icone: 'bourse' },
  { vue: 'galaxie', libelle: 'Galaxie', icone: 'galaxie' },
  { vue: 'classement', libelle: 'Classement', icone: 'classement' },
  { vue: 'statistiques', libelle: 'Statistiques', icone: 'statistiques' },
  { vue: 'messages', libelle: 'Messages', icone: 'messages' },
];

export function App() {
  const { vue, systeme, envoi, simulation, allerA, etat, planete, voirSysteme } = useJeu();
  // La galaxie s'ouvre sur le système de la planète choisie.
  const ouvrir = (v: Vue): void => (v === 'galaxie' && !systeme ? voirSysteme(planete.coord.g, planete.coord.s) : allerA(v));

  let contenu = null;
  switch (vue) {
    case 'apercu':
      contenu = <Apercu />;
      break;
    case 'batiments':
      contenu = <Batiments />;
      break;
    case 'recherche':
      contenu = <Recherche />;
      break;
    case 'chantier':
      contenu = <Chantier mode="unites" key="unites" />;
      break;
    case 'defense':
      contenu = <Chantier mode="defenses" key="defenses" suite={<SectionMissiles />} />;
      break;
    case 'espionnage':
      contenu = <Espionnage />;
      break;
    case 'bourse':
      contenu = <Bourse />;
      break;
    case 'flottes':
      contenu = <Flottes />;
      break;
    case 'simulateur':
      contenu = <Simulateur key={JSON.stringify(simulation)} />;
      break;
    case 'envoi':
      contenu = <EnvoiFlotte key={JSON.stringify(envoi)} />;
      break;
    case 'portail':
      // Changer de planète de départ remet le formulaire à zéro.
      contenu = <Portail key={planete.id} />;
      break;
    case 'interception':
      contenu = <Interception key={planete.id} />;
      break;
    case 'assaut':
      contenu = <Assaut key={planete.id} />;
      break;
    case 'classement':
      contenu = <Classement />;
      break;
    case 'statistiques':
      contenu = <Statistiques />;
      break;
    case 'messages':
      contenu = <Messages />;
      break;
    case 'galaxie':
      contenu = systeme ? <PanneauSysteme g={systeme.g} s={systeme.s} /> : null;
      break;
  }

  return (
    <>
      {/* Si la galaxie ne peut pas s'afficher (WebGL…), le reste du jeu reste utilisable. */}
      <Garde repli={() => null}>
        <FondGalaxie />
      </Garde>
      <div className={`interface ${contenu ? 'avec-panneau' : 'sans-panneau'} ${vue === 'galaxie' ? 'panneau-etroit' : ''}`}>
        <BarreHaute />
        <nav className="navigation" aria-label="Navigation principale">
          {NAVIGATION.map((n) => {
            const actif = vue === n.vue || ((vue === 'envoi' || vue === 'simulateur' || vue === 'portail' || vue === 'interception') && n.vue === 'flottes') || (vue === 'assaut' && n.vue === 'classement');
            const badge = n.vue === 'messages' ? etat.joueur.messagesNonLus : n.vue === 'flottes' ? etat.menaces.length : 0;
            return (
              <button key={n.vue} className={`nav-bouton ${actif ? 'actif' : ''}`} aria-current={actif ? 'page' : undefined} onClick={() => ouvrir(n.vue)}>
                <Icone nom={n.icone} taille={22} />
                <span>{n.libelle}</span>
                {badge > 0 && <span className={`pastille-nombre ${n.vue === 'flottes' ? 'rouge' : ''}`}>{badge}</span>}
              </button>
            );
          })}
        </nav>
        <main className="zone-panneau">
          {contenu && (
            <Garde key={vue} repli={(erreur, reessayer) => <PanneauEnErreur erreur={erreur} reessayer={reessayer} />}>
              {contenu}
            </Garde>
          )}
        </main>
        {vue === 'galaxie' && <ControlesGalaxie />}
        {vue === 'galaxie' && !systeme && <p className="astuce-galaxie">Touchez une étoile pour ouvrir son système</p>}
      </div>
      <Toasts />
    </>
  );
}

function BarreHaute() {
  const { etat, planete, choisirPlanete, allerA, connecte } = useJeu();
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const debitEnCours = debitA(etat, planete, t);
  const bilan = planete.energie.production - planete.energie.consommation;
  return (
    <header className="barre-haute">
      <div className="marque" aria-hidden="true">
        ASTRA
      </div>
      <label className="choix-planete">
        <Astre temperature={planete.temperature} graine={planete.id} taille={38} halo={false} />
        <select value={planete.id} onChange={(e) => choisirPlanete(Number(e.target.value))} aria-label="Planète active">
          {etat.planetes.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nom} [{p.coord.g}:{p.coord.s}:{p.coord.p}]
            </option>
          ))}
        </select>
      </label>
      <div className="ressources">
        {RESSOURCES.map((r) => (
          <div
            key={r}
            className={`ressource res-${r} ${debitEnCours[r] < 0 ? 'deficit' : ''}`}
            title={`${NOM_RESSOURCE[r]} : ${nombre(stock[r])}`}
          >
            <Icone nom={ICONE_RESSOURCE[r]} taille={18} />
            <span className="ressource-valeur">{compact(stock[r])}</span>
            <span className="ressource-prod">{debit(debitEnCours[r] * 3600)}</span>
          </div>
        ))}
        <div className={`ressource res-energie ${bilan < 0 ? 'deficit' : ''}`} title="Énergie disponible">
          <Icone nom="energie" taille={18} />
          <span className="ressource-valeur">{nombre(bilan)}</span>
          <span className="ressource-prod">énergie</span>
        </div>
      </div>
      <div className="barre-actions">
        {!connecte && <span className="hors-ligne">Hors ligne</span>}
        <span className="temps-jeu" title="Temps de jeu de la partie">
          <Icone nom="horloge" taille={16} />
          {duree(Math.floor(t))}
        </span>
        <Pause />
        <AvanceRapide />
        {etat.menaces.length > 0 && (
          <button className="alerte-menace" onClick={() => allerA('flottes')}>
            <Icone nom="alerte" taille={18} /> {etat.menaces.length}
          </button>
        )}
      </div>
    </header>
  );
}

/** Pause : le temps de jeu s'arrête ; le bouton reste allumé tant qu'elle dure. */
function Pause() {
  const { etat, avance, mettreEnPause } = useJeu();
  const pause = etat.pause;
  return (
    <button
      className={`bouton-icone ${pause ? 'pause-active' : ''}`}
      title={pause ? 'Reprendre' : 'Pause'}
      aria-pressed={pause}
      disabled={avance !== null}
      onClick={() => void mettreEnPause(!pause)}
    >
      <Icone nom={pause ? 'lecture' : 'pause'} />
      {pause && <span>Pause</span>}
    </button>
  );
}

/** Plafond accepté par le serveur (`AVANCE_MAX_HEURES`) : une semaine de jeu. */
const AVANCE_MAX = 168;

/** Avance rapide : le monde vit d'un coup le nombre d'heures choisi. */
function AvanceRapide() {
  const { avance, avancerTemps } = useJeu();
  const [ouvert, setOuvert] = useState(false);
  const [duree, setDuree] = useState(1);
  const [unite, setUnite] = useState<'min' | 'h'>('h');
  const heures = unite === 'min' ? duree / 60 : duree;
  const enCours = avance !== null;
  const valide = heures > 0 && heures <= AVANCE_MAX;
  // Le panneau reste ouvert après une avance (pour en enchaîner plusieurs) : seul le bouton le referme.
  return (
    <div className="avance">
      {enCours ?
        <span className="avance-en-cours" role="status">
          <Icone nom="avance" taille={18} /> {Math.round(avance * 100)} %
        </span>
      : <button className="bouton-icone" title="Avance rapide" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
          <Icone nom="avance" />
        </button>
      }
      {ouvert && (
        <form
          className="avance-panneau"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valide || enCours) return;
            void avancerTemps(heures);
          }}
        >
          <input
            type="number"
            min={unite === 'min' ? 1 : 0.1}
            max={unite === 'min' ? AVANCE_MAX * 60 : AVANCE_MAX}
            step="any"
            value={duree}
            onChange={(e) => setDuree(e.target.valueAsNumber)}
            aria-label="Durée à avancer"
            autoFocus
          />
          <select value={unite} onChange={(e) => setUnite(e.target.value as 'min' | 'h')} aria-label="Unité">
            <option value="min">min</option>
            <option value="h">h</option>
          </select>
          <button className="bouton bouton-principal" type="submit" disabled={!valide || enCours}>
            Avancer
          </button>
        </form>
      )}
    </div>
  );
}

function Toasts() {
  const { toasts } = useJeu();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.genre}`}>
          {t.genre === 'alerte' && <Icone nom="alerte" taille={18} />}
          {t.texte}
        </div>
      ))}
    </div>
  );
}
