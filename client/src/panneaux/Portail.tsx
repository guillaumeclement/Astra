/** Portail : saut instantané d'unités et de ressources vers une autre planète du joueur. */
import { useState } from 'react';
import {
  capacitePortail,
  coutSaut,
  IDS_VAISSEAUX,
  PILLABLES,
  rechargePortail,
  res,
  unitesDisponibles,
  VAISSEAUX,
  VALEUR,
  valeurSaut,
  type IdRessource,
  type IdVaisseau,
  type Vaisseaux,
  rythmeFlotte,
} from '@moteur';
import { CompteARebours, NOM_RESSOURCE, Panneau, Vide } from '../composants.tsx';
import { compact, coord, duree, nombre } from '../format.ts';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';

export function Portail() {
  const { etat, planete, commande, choisirPlanete } = useJeu();
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const niveau = planete.batiments.portail;
  const destinations = etat.planetes.filter((p) => p.id !== planete.id && p.batiments.portail > 0);
  const [choix, setChoix] = useState<number | null>(null);
  const [nombres, setNombres] = useState<Partial<Record<IdVaisseau, string>>>({});
  const [charge, setCharge] = useState<Partial<Record<IdRessource, string>>>({});
  const destination = destinations.find((p) => p.id === choix) ?? destinations[0] ?? null;

  const surPlace = unitesDisponibles(planete);
  const unites: Vaisseaux = {};
  for (const id of IDS_VAISSEAUX) {
    const n = Math.min(surPlace[id] ?? 0, Math.max(0, Math.floor(Number(nombres[id]) || 0)));
    if (n > 0) unites[id] = n;
  }
  const ressources = res();
  for (const r of PILLABLES) ressources[r] = Math.max(0, Math.floor(Number(charge[r]) || 0));
  const deplace = valeurSaut(unites, ressources);
  const capacite = capacitePortail(Math.min(niveau, destination?.batiments.portail ?? 0));
  const cout = coutSaut(deplace);
  const attaque = etat.menaces.some((x) => (x.mission === 'attaque' || x.mission === 'invasion') && x.cible.planete === planete.id);

  const probleme =
    !destination ? 'Aucune autre planète avec un portail.'
    : attaque ? 'Attaque en approche : aucun départ.'
    : t < planete.portailPret ? 'Portail en recharge.'
    : t < destination.portailPret ? 'Destination en recharge.'
    : deplace <= 0 ? 'Rien à envoyer.'
    : deplace > capacite ? 'Capacité dépassée.'
    : PILLABLES.some((r) => ressources[r] > stock[r]) ? 'Stock insuffisant.'
    : cout > stock.credits ? 'Crédits insuffisants.'
    : null;

  /** Le plus possible d'une ressource : le stock, dans la capacité que laisse le reste du saut. */
  const chargerMax = (r: IdRessource): void => {
    const libre = (capacite - (deplace - ressources[r] * VALEUR[r])) / VALEUR[r];
    const q = Math.max(0, Math.floor(Math.min(stock[r], libre)));
    setCharge((c) => ({ ...c, [r]: q > 0 ? String(q) : '' }));
  };

  const disponibles = IDS_VAISSEAUX.filter((id) => (surPlace[id] ?? 0) > 0);

  return (
    <Panneau titre="Portail" sousTitre={`${planete.nom} ${coord(planete.coord)} · niveau ${niveau}`}>
      {etat.planetes.length > 1 && (
        <label className="champ">
          Départ
          <select value={planete.id} onChange={(e) => choisirPlanete(Number(e.target.value))}>
            {etat.planetes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nom} {coord(p.coord)} · {p.batiments.portail > 0 ? `niveau ${p.batiments.portail}` : 'sans portail'}
              </option>
            ))}
          </select>
        </label>
      )}

      {niveau === 0 ? (
        <Vide>Pas de portail sur cette planète.</Vide>
      ) : (
        <>
          <h3>Destination</h3>
          {destinations.length === 0 ? (
            <Vide>Aucune autre planète avec un portail.</Vide>
          ) : (
            <div className="missions mes-planetes" role="radiogroup" aria-label="Destination">
              {destinations.map((p) => {
                const active = p.id === destination?.id;
                return (
                  <button key={p.id} type="button" role="radio" aria-checked={active} className={`mission ${active ? 'active' : ''}`} onClick={() => setChoix(p.id)}>
                    {p.nom} <span className="texte-faible">{coord(p.coord)} · niv. {p.batiments.portail}</span>
                    {t < p.portailPret && (
                      <>
                        {' · '}
                        <CompteARebours fin={p.portailPret} t={t} />
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <h3>Unités</h3>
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

          <h3>Ressources</h3>
          <div className="cargaison">
            {PILLABLES.map((r) => (
              <label key={r} className="champ">
                {NOM_RESSOURCE[r]}
                <span className="champ-ligne">
                  <input type="number" min={0} inputMode="numeric" value={charge[r] ?? ''} placeholder="0" onChange={(e) => setCharge((c) => ({ ...c, [r]: e.target.value }))} />
                  <button type="button" className="bouton" onClick={() => chargerMax(r)} disabled={!destination}>
                    max
                  </button>
                </span>
              </label>
            ))}
          </div>

          <dl className="resume-vol">
            <div>
              <dt>Valeur</dt>
              <dd className={deplace > capacite ? 'negatif' : undefined}>
                {compact(deplace)} / {compact(capacite)}
              </dd>
            </div>
            <div>
              <dt>Coût</dt>
              <dd className={cout > stock.credits ? 'negatif' : undefined}>{nombre(cout)} crédits</dd>
            </div>
            <div>
              <dt>Recharge</dt>
              <dd>{t < planete.portailPret ? <CompteARebours fin={planete.portailPret} t={t} /> : duree(rechargePortail(niveau, rythmeFlotte(etat.config)))}</dd>
            </div>
          </dl>

          {probleme && <p className="probleme">{probleme}</p>}
          <button
            className="bouton bouton-principal bouton-large"
            disabled={probleme !== null}
            onClick={async () => {
              if (!destination) return;
              const ok = await commande({ action: 'portail', planete: planete.id, destination: destination.id, unites, ressources }, `Saut vers ${destination.nom}`);
              if (ok) {
                setNombres({});
                setCharge({});
              }
            }}
          >
            Sauter
          </button>
        </>
      )}
    </Panneau>
  );
}
