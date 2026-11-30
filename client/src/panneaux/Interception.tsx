/** Interception : envoyer une flotte rejoindre une flotte adverse repérée, là où elle se pose. */
import { useState } from 'react';
import {
  allurePour,
  capaciteCargo,
  capaciteLibre,
  consommation,
  distance,
  dureeVol,
  encombrement,
  entrees,
  IDS_VAISSEAUX,
  INTERCEPTION,
  unitesDisponibles,
  VAISSEAUX,
  vitesseFlotte,
  type Coord,
  type IdVaisseau,
  type Mission,
  type Vaisseaux,
  rythmeFlotte,
} from '@moteur';
import { CompteARebours, LienCoord, Panneau, Vide } from '../composants.tsx';
import { aHeure, compact, coord, duree, nombre, NOMS_MISSIONS } from '../format.ts';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';

/** Ce que le formulaire sait de la flotte visée, qu'elle soit une menace ou une flotte repérée. */
interface Proie {
  id: number;
  mission: Mission;
  proprietaire: string;
  enRetour: boolean;
  echeance: number;
  lieu: Coord;
  nbVaisseaux: number;
  vaisseaux?: Vaisseaux;
  interceptable: boolean;
}

export function Interception() {
  const { etat, planete, proie: proieId, commande, allerA, choisirPlanete } = useJeu();
  const t = useHorloge();
  const [nombres, setNombres] = useState<Partial<Record<IdVaisseau, string>>>({});

  const menace = etat.menaces.find((x) => x.id === proieId);
  const reperee = etat.reperees.find((x) => x.id === proieId);
  const proie: Proie | null =
    reperee ? reperee
    : menace ? { ...menace, proprietaire: menace.attaquant, enRetour: false, echeance: menace.arrivee, lieu: menace.cible.coord }
    : null;

  if (!proie || proie.echeance <= t) {
    return (
      <Panneau titre="Interception" sousTitre="Flotte adverse">
        <Vide>Cette flotte s'est posée, ou n'est plus visible.</Vide>
        <button className="bouton" onClick={() => allerA('flottes')}>
          Retour aux flottes
        </button>
      </Panneau>
    );
  }

  const stock = stockA(etat, planete, t);
  const surPlace = unitesDisponibles(planete);
  const disponibles = IDS_VAISSEAUX.filter((id) => (surPlace[id] ?? 0) > 0);
  const envoi: Vaisseaux = {};
  for (const id of IDS_VAISSEAUX) {
    const n = Math.min(surPlace[id] ?? 0, Math.max(0, Math.floor(Number(nombres[id]) || 0)));
    if (n > 0) envoi[id] = n;
  }
  const aDesVaisseaux = entrees(envoi).some(([id]) => !VAISSEAUX[id].terrestre);
  const soutes = etat.joueur.recherches.soutes;
  const dist = distance(planete.coord, proie.lieu);
  const reste = proie.echeance - INTERCEPTION.avance - t;
  const vitesse = aDesVaisseaux ? vitesseFlotte(envoi, etat.joueur) : 0;
  const trajet = aDesVaisseaux ? dureeVol(dist, vitesse, 1, rythmeFlotte(etat.config)) : 0;
  const carburant = aDesVaisseaux ? consommation(envoi, dist, allurePour(dist, vitesse, Math.max(1, reste), rythmeFlotte(etat.config))) : 0;

  const probleme =
    !proie.interceptable ? "Cette flotte ne s'intercepte pas."
    : etat.joueur.flottesEnVol >= etat.joueur.flottesMax ? 'Aucun créneau de flotte libre.'
    : !aDesVaisseaux ? 'Choisissez des vaisseaux.'
    : encombrement(envoi) > capaciteCargo(envoi, soutes) ? 'Pas assez de soutes pour les troupes.'
    : trajet > reste ? 'Trop loin pour arriver à temps.'
    : carburant > stock.hydrogene ? 'Hydrogène insuffisant.'
    : null;

  return (
    <Panneau titre="Interception" sousTitre={`${proie.proprietaire} · ${NOMS_MISSIONS[proie.mission]}${proie.enRetour ? ' (retour)' : ''}`}>
      <dl className="resume-vol">
        <div>
          <dt>Rendez-vous</dt>
          <dd>
            <LienCoord c={proie.lieu} /> · {aHeure(etat.origineMs, proie.echeance)}
          </dd>
        </div>
        <div>
          <dt>Dans</dt>
          <dd>
            <CompteARebours fin={proie.echeance - INTERCEPTION.avance} t={t} />
          </dd>
        </div>
        <div>
          <dt>Flotte visée</dt>
          <dd>
            {proie.vaisseaux
              ? entrees(proie.vaisseaux)
                  .map(([id, n]) => `${nombre(n)} ${VAISSEAUX[id].nom}`)
                  .join(', ')
              : `${nombre(proie.nbVaisseaux)} vaisseaux`}
          </dd>
        </div>
      </dl>
      <p className="note">Combat de flotte à flotte, sans les défenses de la planète. Vainqueur, vous prenez la cargaison que vos soutes emportent.</p>

      {etat.planetes.length > 1 && (
        <label className="champ">
          Départ
          <select value={planete.id} onChange={(e) => choisirPlanete(Number(e.target.value))}>
            {etat.planetes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nom} {coord(p.coord)}
              </option>
            ))}
          </select>
        </label>
      )}

      <h3>Vaisseaux</h3>
      {disponibles.length === 0 ? (
        <Vide>Aucune unité ici.</Vide>
      ) : (
        <div className="choix-vaisseaux">
          {disponibles.map((id) => (
            <label key={id} className={`choix-vaisseau ${VAISSEAUX[id].terrestre ? 'troupe' : ''}`}>
              <span>
                {VAISSEAUX[id].nom} <span className="texte-faible">({nombre(surPlace[id] ?? 0)})</span>
              </span>
              <span className="champ-ligne">
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={nombres[id] ?? ''}
                  placeholder="0"
                  onChange={(e) => setNombres((n) => ({ ...n, [id]: e.target.value }))}
                />
                <button type="button" className="bouton" onClick={() => setNombres((n) => ({ ...n, [id]: String(surPlace[id] ?? 0) }))}>
                  tous
                </button>
              </span>
            </label>
          ))}
        </div>
      )}

      <dl className="resume-vol">
        <div>
          <dt>Trajet au plus vite</dt>
          <dd className={trajet > reste ? 'negatif' : undefined}>{aDesVaisseaux ? duree(trajet) : '—'}</dd>
        </div>
        <div>
          <dt>Carburant</dt>
          <dd className={carburant > stock.hydrogene ? 'negatif' : undefined}>{nombre(carburant)} H</dd>
        </div>
        <div>
          <dt>Soute libre</dt>
          <dd>{compact(capaciteLibre(envoi, soutes))}</dd>
        </div>
      </dl>

      {probleme && <p className="probleme">{probleme}</p>}
      <button
        className="bouton bouton-principal bouton-large"
        disabled={probleme !== null}
        onClick={async () => {
          const ok = await commande({ action: 'interception', planete: planete.id, flotte: proie.id, vaisseaux: envoi }, 'Flotte partie en interception');
          if (ok) allerA('flottes');
        }}
      >
        Intercepter
      </button>
    </Panneau>
  );
}
