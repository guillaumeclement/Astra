/** Coalition : promettre une flotte à un appel, lancer l'assaut (chef) ou rejoindre celui qui est en route. */
import { useState } from 'react';
import {
  allurePour,
  capaciteCargo,
  COALITION,
  consommation,
  distance,
  dureeVol,
  encombrement,
  entrees,
  HEURE,
  IDS_VAISSEAUX,
  rythmeFlotte,
  sommeCouts,
  unitesDisponibles,
  uraniumMunitions,
  URANIUM,
  VAISSEAUX,
  valeur,
  vitesseFlotte,
  type IdVaisseau,
  type Vaisseaux,
} from '@moteur';
import { CompteARebours, LienCoord, Panneau, Relique, Vide } from '../composants.tsx';
import { aHeure, compact, coord, duree, nombre } from '../format.ts';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';

const DELAIS = [1, 2, 3, 6, 12, 18, 24];

export function Assaut() {
  const { etat, planete, assaut: id, commande, allerA, choisirPlanete } = useJeu();
  const t = useHorloge();
  const [nombres, setNombres] = useState<Partial<Record<IdVaisseau, string>>>({});
  const [heures, setHeures] = useState(18);
  const [munitions, setMunitions] = useState(false);

  const c = etat.coalitions.find((x) => x.id === id && x.repos === null);
  if (!c) {
    return (
      <Panneau titre="Assaut groupé" sousTitre="Coalition">
        <Vide>Cet appel est fermé.</Vide>
        <button className="bouton" onClick={() => allerA('classement')}>
          Retour au classement
        </button>
      </Panneau>
    );
  }

  const chef = c.chef.statut === 'moi';
  const enRoute = c.rendezVous !== null && c.rendezVous > t;
  const stock = stockA(etat, planete, t);
  const surPlace = unitesDisponibles(planete);
  const disponibles = IDS_VAISSEAUX.filter((v) => (surPlace[v] ?? 0) > 0);
  const envoi: Vaisseaux = {};
  for (const v of IDS_VAISSEAUX) {
    const n = Math.min(surPlace[v] ?? 0, Math.max(0, Math.floor(Number(nombres[v]) || 0)));
    if (n > 0) envoi[v] = n;
  }
  const aDesVaisseaux = entrees(envoi).some(([v]) => !VAISSEAUX[v].terrestre);
  const soutes = etat.joueur.recherches.soutes;
  const dist = distance(planete.coord, c.planete.coord);
  // Le rendez-vous : celui de l'assaut en route, ou celui que le chef s'apprête à fixer.
  const reste = enRoute ? c.rendezVous! - t : heures * HEURE;
  const rythme = rythmeFlotte(etat.config);
  const vitesse = aDesVaisseaux ? vitesseFlotte(envoi, etat.joueur) : 0;
  const trajet = aDesVaisseaux ? dureeVol(dist, vitesse, 1, rythme) : 0;
  const carburant = aDesVaisseaux ? consommation(envoi, dist, allurePour(dist, vitesse, Math.max(1, reste), rythme)) : 0;
  const munissable = etat.joueur.recherches.armement >= URANIUM.armementMunitions;
  const uranium = munitions && munissable ? uraniumMunitions(envoi) : 0;
  const engage = valeur(sommeCouts(envoi, VAISSEAUX));
  const partir = enRoute || chef;

  const probleme =
    !aDesVaisseaux ? 'Choisissez des vaisseaux.'
    : encombrement(envoi) > capaciteCargo(envoi, soutes) ? 'Pas assez de soutes pour les troupes.'
    : !partir ? null
    : etat.joueur.flottesEnVol >= etat.joueur.flottesMax ? 'Aucun créneau de flotte libre.'
    : trajet > reste ? 'Trop loin pour arriver à temps.'
    : carburant > stock.hydrogene ? 'Hydrogène insuffisant.'
    : uranium > stock.uranium ? 'Uranium insuffisant.'
    : null;

  const tous = (): void => {
    const n: Partial<Record<IdVaisseau, string>> = {};
    for (const v of disponibles) if (VAISSEAUX[v].attaque >= 20 && !VAISSEAUX[v].terrestre) n[v] = String(surPlace[v] ?? 0);
    setNombres(n);
  };

  return (
    <Panneau titre="Assaut groupé" sousTitre={`${c.detenteur.nom} · ${c.planete.nom} ${coord(c.planete.coord)}`}>
      <dl className="resume-vol">
        <div>
          <dt>Cible</dt>
          <dd>
            <LienCoord c={c.planete.coord} />{' '}
            {c.reliques.map((r) => (
              <Relique key={r} r={r} />
            ))}
          </dd>
        </div>
        <div>
          <dt>Chef</dt>
          <dd>{chef ? 'Vous' : c.chef.nom}</dd>
        </div>
        <div>
          <dt>Promis</dt>
          <dd>
            {compact(c.promis)} · {c.promesses} flotte{c.promesses > 1 ? 's' : ''}
          </dd>
        </div>
        <div>
          <dt>Sur place</dt>
          <dd>{c.rapport ? `${compact(c.rapport.valeur)} · ${aHeure(etat.origineMs, c.rapport.t)}` : '—'}</dd>
        </div>
        {enRoute && (
          <>
            <div>
              <dt>Rendez-vous</dt>
              <dd>
                {aHeure(etat.origineMs, c.rendezVous!)} · <CompteARebours fin={c.rendezVous!} t={t} />
              </dd>
            </div>
            <div>
              <dt>En route</dt>
              <dd>
                {compact(c.valeurEnRoute)} · {c.enRoute} flotte{c.enRoute > 1 ? 's' : ''}
              </dd>
            </div>
          </>
        )}
      </dl>
      <p className="note">
        Un seul combat au rendez-vous, toutes les flottes ensemble. Butin selon les soutes ; une relique par joueur, les plus engagés d'abord. La flotte part
        aussitôt et patiente en route.
      </p>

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

      <h3>
        Vaisseaux{' '}
        <button type="button" className="bouton" onClick={tous}>
          flotte de combat
        </button>
      </h3>
      {disponibles.length === 0 ? (
        <Vide>Aucune unité ici.</Vide>
      ) : (
        <div className="choix-vaisseaux">
          {disponibles.map((v) => (
            <label key={v} className={`choix-vaisseau ${VAISSEAUX[v].terrestre ? 'troupe' : ''}`}>
              <span>
                {VAISSEAUX[v].nom} <span className="texte-faible">({nombre(surPlace[v] ?? 0)})</span>
              </span>
              <span className="champ-ligne">
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={nombres[v] ?? ''}
                  placeholder="0"
                  onChange={(e) => setNombres((n) => ({ ...n, [v]: e.target.value }))}
                />
                <button type="button" className="bouton" onClick={() => setNombres((n) => ({ ...n, [v]: String(surPlace[v] ?? 0) }))}>
                  tous
                </button>
              </span>
            </label>
          ))}
        </div>
      )}

      {chef && !enRoute && (
        <label className="champ">
          Rendez-vous dans
          <select value={heures} onChange={(e) => setHeures(Number(e.target.value))}>
            {DELAIS.filter((h) => h * HEURE >= COALITION.delaiMin && h * HEURE <= COALITION.delaiMax).map((h) => (
              <option key={h} value={h}>
                {h} h
              </option>
            ))}
          </select>
        </label>
      )}
      {partir && munissable && (
        <label className="champ">
          <span>
            <input type="checkbox" checked={munitions} onChange={(e) => setMunitions(e.target.checked)} /> Munitions à l'uranium (+{Math.round(URANIUM.bonusMunitions * 100)} %)
          </span>
        </label>
      )}

      <dl className="resume-vol">
        <div>
          <dt>Engagé</dt>
          <dd>{compact(engage)}</dd>
        </div>
        {partir && (
          <>
            <div>
              <dt>Trajet au plus vite</dt>
              <dd className={trajet > reste ? 'negatif' : undefined}>{aDesVaisseaux ? duree(trajet) : '—'}</dd>
            </div>
            <div>
              <dt>Carburant</dt>
              <dd className={carburant > stock.hydrogene ? 'negatif' : undefined}>{nombre(carburant)} H</dd>
            </div>
            {uranium > 0 && (
              <div>
                <dt>Munitions</dt>
                <dd className={uranium > stock.uranium ? 'negatif' : undefined}>{nombre(uranium)} U</dd>
              </div>
            )}
          </>
        )}
      </dl>

      {probleme && <p className="probleme">{probleme}</p>}
      {!enRoute && c.detenteur.statut !== 'moi' && (
        <button
          className={`bouton bouton-large ${chef ? '' : 'bouton-principal'}`}
          disabled={!aDesVaisseaux || encombrement(envoi) > capaciteCargo(envoi, soutes)}
          onClick={async () => {
            const ok = await commande({ action: 'promesse', coalition: c.id, planete: planete.id, vaisseaux: envoi }, 'Flotte promise');
            if (ok && !chef) allerA('classement');
          }}
        >
          {c.maPromesse ? 'Changer ma promesse' : 'Promettre cette flotte'}
        </button>
      )}
      {partir && (
        <button
          className="bouton bouton-principal bouton-large"
          disabled={probleme !== null}
          onClick={async () => {
            const ok = await commande(
              { action: 'assaut', coalition: c.id, planete: planete.id, vaisseaux: envoi, ...(enRoute ? {} : { delai: heures * HEURE }), munitions },
              enRoute ? "Flotte partie pour l'assaut" : 'Assaut lancé',
            );
            if (ok) allerA('flottes');
          }}
        >
          {enRoute ? "Rejoindre l'assaut" : "Lancer l'assaut"}
        </button>
      )}
    </Panneau>
  );
}
