/** Flottes en vol, menaces, et envoi d'une nouvelle flotte. */
import { useMemo, useState } from 'react';
import {
  CAPTURE,
  capaciteCargo,
  capaciteLibre,
  cleCoord,
  consommation,
  distance,
  dureeVol,
  encombrement,
  entrees,
  IDS_VAISSEAUX,
  PILLABLES,
  res,
  RESSOURCES,
  total,
  troupesDe,
  unitesDisponibles,
  URANIUM,
  uraniumMunitions,
  MISSILES,
  VAISSEAUX,
  valeurUnites,
  vitesseFlotte,
  type Coord,
  type IdRessource,
  type IdVaisseau,
  type Mission,
  type Vaisseaux,
  rythmeFlotte,
} from '@moteur';
import { CompteARebours, LienCoord, NOM_RESSOURCE, Panneau, Progression, TexteRessources, Vide } from '../composants.tsx';
import { aHeure, compact, coord, duree, heure, nombre, nomPlanete, NOMS_MISSIONS } from '../format.ts';
import { Icone } from '../icones.tsx';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';

export function Flottes() {
  const { etat, commande, ouvrirEnvoi, ouvrirSimulateur, ouvrirInterception, allerA } = useJeu();
  const t = useHorloge();
  const notifActive = 'Notification' in window && Notification.permission === 'granted';

  return (
    <Panneau
      titre="Flottes"
      sousTitre={`${etat.joueur.flottesEnVol} / ${etat.joueur.flottesMax} créneaux utilisés`}
      actions={
        <>
          <button className="bouton" onClick={() => ouvrirSimulateur({})}>
            <Icone nom="cible" taille={16} /> Simulateur
          </button>
        </>
      }
    >
      {etat.menaces.length > 0 && (
        <>
          <h3 className="titre-alerte">
            <Icone nom="alerte" /> Flottes hostiles en approche
          </h3>
          <ul className="liste-flottes detaillee">
            {etat.menaces.map((m) => (
              <li key={m.id} className="flotte menace">
                <div className="flotte-ligne">
                  <span className="flotte-mission">{m.coalition !== undefined ? 'Assaut groupé' : NOMS_MISSIONS[m.mission]}</span>
                  <span>
                    <strong>{m.attaquant}</strong> depuis <LienCoord c={m.origine} /> vers {m.cible.nom} <LienCoord c={m.cible.coord} />
                  </span>
                </div>
                <div className="flotte-ligne">
                  <span>
                    {m.nbMissiles !== undefined ? `${nombre(m.nbMissiles)} missiles` : `${nombre(m.nbVaisseaux)} vaisseaux`} · arrivée{' '}
                    {aHeure(etat.origineMs, m.arrivee)}
                  </span>
                  <CompteARebours fin={m.arrivee} t={t} />
                  {m.interceptable && etat.planetes.length > 1 && (
                    <button className="bouton" onClick={() => ouvrirInterception(m.id)}>
                      <Icone nom="cible" taille={15} /> Intercepter
                    </button>
                  )}
                </div>
                {m.vaisseaux && (
                  <div className="flotte-ligne flotte-divination">
                    <span>
                      <Icone nom="boule" taille={14} />{' '}
                      {entrees(m.vaisseaux)
                        .map(([id, n]) => `${nombre(n)} ${VAISSEAUX[id].nom}`)
                        .join(', ')}
                    </span>
                  </div>
                )}
                <Progression debut={m.depart} fin={m.arrivee} t={t} couleur="var(--rouge)" />
              </li>
            ))}
          </ul>
          {!notifActive && 'Notification' in window && (
            <button className="bouton" onClick={() => void Notification.requestPermission()}>
              <Icone nom="cloche" taille={16} /> Me prévenir des attaques par notification
            </button>
          )}
        </>
      )}

      {etat.reperees.some((f) => f.echeance > t) && (
        <>
          <h3>Flottes repérées</h3>
          <ul className="liste-flottes detaillee">
            {etat.reperees
              .filter((f) => f.echeance > t)
              .map((f) => (
                <li key={f.id} className="flotte reperee">
                  <div className="flotte-ligne">
                    <span className="flotte-mission">
                      {NOMS_MISSIONS[f.mission]}
                      {f.enRetour ? ' (retour)' : ''}
                    </span>
                    <span>
                      <strong>{f.proprietaire}</strong> · {f.origine.nom} <LienCoord c={f.origine.coord} /> {f.enRetour ? '←' : '→'} <LienCoord c={f.cible} />
                    </span>
                  </div>
                  <div className="flotte-ligne">
                    <span className="texte-faible">
                      {f.vaisseaux
                        ? entrees(f.vaisseaux)
                            .map(([id, n]) => `${nombre(n)} ${VAISSEAUX[id].nom}`)
                            .join(', ')
                        : `${nombre(f.nbVaisseaux)} vaisseaux`}
                      {' · '}
                      {f.par === 'suivie' ? 'suivie' : 'réseau'}
                    </span>
                  </div>
                  <div className="flotte-ligne">
                    <span>
                      Se pose en <LienCoord c={f.lieu} /> {aHeure(etat.origineMs, f.echeance)}
                    </span>
                    <CompteARebours fin={f.echeance} t={t} />
                    {f.interceptable && (
                      <button className="bouton" onClick={() => ouvrirInterception(f.id)}>
                        <Icone nom="cible" taille={15} /> Intercepter
                      </button>
                    )}
                  </div>
                  <Progression debut={f.depart} fin={f.echeance} t={t} couleur="var(--ambre)" />
                </li>
              ))}
          </ul>
        </>
      )}

      {etat.occupations.length > 0 && (
        <>
          <h3>Occupations</h3>
          <ul className="liste-flottes detaillee">
            {etat.occupations.map((o) => (
              <li key={o.planete} className="flotte reperee">
                <div className="flotte-ligne">
                  <span className="flotte-mission">Occupation</span>
                  <span>
                    {o.nom} <LienCoord c={o.coord} /> · <strong>{o.proprietaire}</strong>
                  </span>
                </div>
                <div className="flotte-ligne">
                  <span className="texte-faible">
                    Garnison :{' '}
                    {entrees(o.garnison)
                      .map(([id, n]) => `${nombre(n)} ${VAISSEAUX[id].nom}`)
                      .join(', ')}
                  </span>
                </div>
                <div className="flotte-ligne">
                  <span>Capturée {aHeure(etat.origineMs, o.fin)}</span>
                  <CompteARebours fin={o.fin} t={t} />
                  <button className="bouton" onClick={() => ouvrirEnvoi({ cible: o.coord, mission: 'stationnement' })}>
                    <Icone nom="flottes" taille={15} /> Renforcer
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="envoi-flotte">
        <button className="bouton bouton-principal" onClick={() => ouvrirEnvoi({})}>
          <Icone nom="flottes" taille={16} /> Envoyer une flotte
        </button>
        {etat.planetes.some((p) => p.batiments.portail > 0) && (
          <button className="bouton" onClick={() => allerA('portail')}>
            <Icone nom="portail" taille={16} /> Portail
          </button>
        )}
      </div>
      <h3>En vol</h3>
      {etat.flottes.length === 0 ? (
        <Vide>Aucune flotte en vol.</Vide>
      ) : (
        <ul className="liste-flottes detaillee">
          {etat.flottes.map((f) => {
            const fin = f.enRetour ? f.retour : f.arrivee;
            const debut = f.enRetour ? (f.retour + f.depart) / 2 : f.depart;
            return (
              <li key={f.id} className={`flotte ${f.enRetour ? 'retour' : ''}`}>
                <div className="flotte-ligne">
                  <span className="flotte-mission">{f.coalition !== undefined ? 'Assaut groupé' : NOMS_MISSIONS[f.mission]}</span>
                  <span>
                    {f.origine.nom} <LienCoord c={f.origine.coord} /> →{' '}
                    {f.cible.nom ? nomPlanete(f.cible.nom, f.cible.proprietaire, etat.joueur.nom) : 'position libre'} <LienCoord c={f.cible.coord} />
                  </span>
                </div>
                <div className="flotte-ligne">
                  <span className="texte-faible">
                    {[...entrees(f.vaisseaux).map(([id, n]) => `${nombre(n)} ${VAISSEAUX[id].nom}`), ...entrees(f.missiles ?? {}).map(([id, n]) => `${nombre(n)} ${MISSILES[id].nom.toLowerCase()}`)].join(', ')}
                    {RESSOURCES.some((r) => f.cargaison[r] > 0) && (
                      <>
                        {' · soute : '}
                        <TexteRessources r={f.cargaison} />
                      </>
                    )}
                  </span>
                </div>
                <div className="flotte-ligne">
                  <span>
                    {f.enRetour ? 'Retour' : 'Arrivée'} {aHeure(etat.origineMs, fin)}
                  </span>
                  <CompteARebours fin={fin} t={t} />
                  {!f.enRetour && f.mission !== 'frappe' && (
                    <button className="bouton" onClick={() => void commande({ action: 'rappel', flotte: f.id }, 'Flotte rappelée')}>
                      <Icone nom="retour" taille={15} /> Rappeler
                    </button>
                  )}
                </div>
                <Progression debut={debut} fin={fin} t={t} />
              </li>
            );
          })}
        </ul>
      )}

      <Abri />
    </Panneau>
  );
}

/** Hangar et bunker : ce que le joueur expose (en position) ou protège (à l'abri) sur la planète active. */
function Abri() {
  const { planete, commande } = useJeu();
  const ids = IDS_VAISSEAUX.filter((id) => (planete.vaisseaux[id] ?? 0) + (planete.abri[id] ?? 0) > 0);
  const deplacer = (unites: Vaisseaux, versAbri: boolean, texte: string): void =>
    void commande({ action: 'abri', planete: planete.id, unites, versAbri }, texte);
  const exposees = nbUnitesListe(planete.vaisseaux);
  const abritees = nbUnitesListe(planete.abri);

  return (
    <>
      <h3>
        <Icone nom="hangar" /> Hangar et bunker · {planete.nom}
      </h3>
      <p className="note">En position : défend la planète, mais peut être détruit. À l'abri : intouchable, ne défend pas. Les ressources restent pillables.</p>
      <label className="option-munitions">
        <input
          type="checkbox"
          checked={planete.abriParDefaut}
          onChange={(e) => void commande({ action: 'abriParDefaut', planete: planete.id, valeur: e.target.checked })}
        />
        <span>Unités qui arrivent directement à l'abri</span>
      </label>
      {ids.length === 0 ? (
        <Vide>Aucune unité ici.</Vide>
      ) : (
        <>
          <div className="actions-abri">
            <button className="bouton" disabled={exposees === 0} onClick={() => deplacer({ ...planete.vaisseaux }, true, 'Tout est à l’abri')}>
              Tout mettre à l'abri
            </button>
            <button className="bouton" disabled={abritees === 0} onClick={() => deplacer({ ...planete.abri }, false, 'Tout est en position')}>
              Tout mettre en position
            </button>
          </div>
          <table className="tableau compact tableau-abri">
            <thead>
              <tr>
                <th>Unité</th>
                <th className="num">En position</th>
                <th className="num">À l'abri</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ids.map((id) => {
                const e = planete.vaisseaux[id] ?? 0;
                const a = planete.abri[id] ?? 0;
                return (
                  <tr key={id}>
                    <td>{VAISSEAUX[id].nom}</td>
                    <td className="num">{nombre(e)}</td>
                    <td className="num">{nombre(a)}</td>
                    <td className="actions-ligne">
                      <button className="bouton" disabled={e === 0} onClick={() => deplacer({ [id]: e }, true, `${VAISSEAUX[id].nom} : à l'abri`)}>
                        à l'abri
                      </button>
                      <button className="bouton" disabled={a === 0} onClick={() => deplacer({ [id]: a }, false, `${VAISSEAUX[id].nom} : en position`)}>
                        en position
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

function nbUnitesListe(v: Vaisseaux): number {
  return entrees(v).reduce((s, [, n]) => s + n, 0);
}

// ── Envoi ───────────────────────────────────────────────────────────────────

export function EnvoiFlotte() {
  const { etat, planete, envoi, commande, allerA, occupant, debrisEn, choisirPlanete } = useJeu();
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const [nombres, setNombres] = useState<Partial<Record<IdVaisseau, string>>>(() => {
    const init: Partial<Record<IdVaisseau, string>> = {};
    for (const [id, n] of entrees(envoi?.vaisseaux ?? {})) init[id] = String(n);
    return init;
  });
  const [cible, setCible] = useState<Coord>(envoi?.cible ?? { ...planete.coord });
  const [mission, setMission] = useState<Mission | null>(envoi?.mission ?? null);
  const [charge, setCharge] = useState<Partial<Record<IdRessource, string>>>({});
  const [vitesse, setVitesse] = useState(100);
  const [avecMunitions, setAvecMunitions] = useState(false);

  // En position et à l'abri : tout peut partir.
  const surPlace = unitesDisponibles(planete);
  const selection: Vaisseaux = {};
  for (const id of IDS_VAISSEAUX) {
    const n = Math.min(surPlace[id] ?? 0, Math.max(0, Math.floor(Number(nombres[id]) || 0)));
    if (n > 0) selection[id] = n;
  }
  const vide = Object.keys(selection).length === 0;
  const seulementTroupes = !vide && entrees(selection).every(([id]) => VAISSEAUX[id].terrestre);
  const pct = vitesse / 100;
  const dist = distance(planete.coord, cible);
  const volable = !vide && !seulementTroupes;
  const dureeAller = volable ? dureeVol(dist, vitesseFlotte(selection, etat.joueur), pct, rythmeFlotte(etat.config)) : 0;
  const carburant = volable ? consommation(selection, dist, pct) : 0;
  const soute = capaciteCargo(selection, etat.joueur.recherches.soutes);
  const troupes = encombrement(selection);
  const souteLibre = capaciteLibre(selection, etat.joueur.recherches.soutes);
  const cargaison = res();
  for (const r of RESSOURCES) cargaison[r] = Math.max(0, Math.floor(Number(charge[r]) || 0));
  const chargeTotale = total(cargaison);

  // Missions possibles selon ce qui se trouve à la cible.
  const occ = occupant(cible);
  const aMoi = occ?.proprietaire === etat.joueur.id;
  const occupee = etat.planetes.some((p) => p.occupation && cleCoord(p.coord) === cleCoord(cible));
  const jOccupe = etat.occupations.some((o) => cleCoord(o.coord) === cleCoord(cible));
  const missions = useMemo(() => {
    const m: Mission[] = [];
    if (occ && aMoi) m.push('transport', 'stationnement');
    // Sa planète occupée : une attaque bat la garnison et la libère.
    if (occ && aMoi && occupee) m.push('attaque');
    // Une planète qu'il occupe : le stationnement renforce la garnison.
    if (occ && !aMoi && jOccupe) m.push('stationnement');
    if (occ && !aMoi) m.push('attaque', 'invasion', 'espionnage', 'transport');
    if (!occ) m.push('colonisation');
    if (debrisEn(cible) > 0) m.push('recyclage');
    return m;
  }, [occ, aMoi, occupee, jOccupe, cible, debrisEn]);
  const missionEffective = mission && missions.includes(mission) ? mission : (missions[0] ?? null);
  // Munitions à l'uranium : en attaque, dès Armement 6.
  const munitionsPossibles = (missionEffective === 'attaque' || missionEffective === 'invasion') && etat.joueur.recherches.armement >= URANIUM.armementMunitions;
  const forceDebarquee = valeurUnites(troupesDe(selection));
  const munitions = munitionsPossibles && avecMunitions;
  const uraniumMunitionsEnvoi = munitionsPossibles ? uraniumMunitions(selection) : 0;

  const probleme =
    vide ? 'Choisissez des vaisseaux.'
    : seulementTroupes ? 'Les troupes ne volent pas seules : ajoutez des vaisseaux pour les transporter.'
    : !missionEffective ? 'Aucune mission possible sur cette cible.'
    : missionEffective === 'espionnage' && !selection.sonde ? 'L’espionnage demande des sondes.'
    : missionEffective === 'colonisation' && !selection.colonisateur ? 'La colonisation demande un colonisateur.'
    : missionEffective === 'recyclage' && !selection.recycleur ? 'Le recyclage demande des recycleurs.'
    : missionEffective === 'invasion' && forceDebarquee <= 0 ? 'L’invasion demande des troupes au sol.'
    : missionEffective === 'invasion' && etat.joueur.planetesPrises >= etat.joueur.planetesMax ? 'Aucune place de planète libre (Astrophysique).'
    : troupes > soute ? 'Pas assez de place dans les soutes pour les troupes.'
    : chargeTotale > souteLibre ? 'La cargaison dépasse la place restante dans les soutes.'
    : RESSOURCES.some((r) => cargaison[r] > stock[r]) ? 'Vous n’avez pas tout ce que vous voulez charger.'
    : stock.hydrogene < carburant + cargaison.hydrogene ? 'Pas assez d’hydrogène pour le carburant.'
    : munitions && stock.uranium < uraniumMunitionsEnvoi + cargaison.uranium ? 'Pas assez d’uranium pour les munitions.'
    : etat.joueur.flottesEnVol >= etat.joueur.flottesMax ? 'Tous vos créneaux de flotte sont occupés.'
    : null;

  /** Ce qu'on peut charger d'une ressource : le stock, moins le carburant (hydrogène) et les munitions (uranium). */
  const chargeable = (r: IdRessource): number =>
    r === 'hydrogene' ? stock.hydrogene - carburant : r === 'uranium' && munitions ? stock.uranium - uraniumMunitionsEnvoi : stock[r];

  /** Le plus possible d'une ressource, dans la place que laisse le reste de la cargaison. */
  const chargerMax = (r: IdRessource): void => {
    const q = Math.max(0, Math.floor(Math.min(chargeable(r), souteLibre - (chargeTotale - cargaison[r]))));
    setCharge({ ...charge, [r]: q > 0 ? String(q) : '' });
  };

  /** Charge au maximum, les ressources les plus précieuses d'abord. */
  const remplir = (): void => {
    let place = souteLibre;
    const nouvelle: Partial<Record<IdRessource, string>> = {};
    // (Les crédits ne se transportent pas : ils sont communs à toutes les planètes.)
    const ordre: IdRessource[] = ['mana', 'uranium', 'hydrogene', 'cristal', 'nourriture', 'metal'];
    for (const r of ordre) {
      const q = Math.max(0, Math.min(place, Math.floor(chargeable(r))));
      place -= q;
      if (q > 0) nouvelle[r] = String(q);
    }
    setCharge(nouvelle);
  };

  const disponibles = IDS_VAISSEAUX.filter((id) => (surPlace[id] ?? 0) > 0);

  return (
    <Panneau titre="Envoyer une flotte" sousTitre={`Depuis ${planete.nom} [${planete.coord.g}:${planete.coord.s}:${planete.coord.p}]`}>
      {etat.planetes.length > 1 && (
        <label className="champ">
          Planète de départ
          <select value={planete.id} onChange={(e) => choisirPlanete(Number(e.target.value))}>
            {etat.planetes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nom} [{p.coord.g}:{p.coord.s}:{p.coord.p}]
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="titre-actions">
        <h3>Vaisseaux</h3>
        {disponibles.length > 0 && (
          <>
            {/* Tous les vaisseaux ; les troupes au sol, qui prennent de la soute, se choisissent une à une. */}
            <button
              type="button"
              className="bouton"
              onClick={() => setNombres((n) => ({ ...n, ...Object.fromEntries(disponibles.filter((id) => !VAISSEAUX[id].terrestre).map((id) => [id, String(surPlace[id] ?? 0)])) }))}
            >
              Tout
            </button>
            <button type="button" className="bouton" onClick={() => setNombres({})}>
              Vider
            </button>
          </>
        )}
      </div>
      {disponibles.length === 0 ? (
        <Vide>Aucun vaisseau sur cette planète.</Vide>
      ) : (
        <div className="choix-vaisseaux">
          {disponibles.map((id) => (
            <label key={id} className={`choix-vaisseau ${VAISSEAUX[id].terrestre ? 'troupe' : ''}`}>
              <span>
                {VAISSEAUX[id].nom} <span className="texte-faible">({nombre(surPlace[id] ?? 0)})</span>
                {VAISSEAUX[id].terrestre && <span className="texte-faible"> · {VAISSEAUX[id].encombrement} de place chacun</span>}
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

      <h3>Destination</h3>
      {etat.planetes.length > 1 && (
        <div className="missions mes-planetes" role="group" aria-label="Mes planètes">
          {etat.planetes
            .filter((p) => p.id !== planete.id)
            .map((p) => {
              const choisie = cleCoord(p.coord) === cleCoord(cible);
              return (
                <button key={p.id} type="button" aria-pressed={choisie} className={`mission ${choisie ? 'active' : ''}`} onClick={() => setCible({ ...p.coord })}>
                  {p.nom} <span className="texte-faible">{coord(p.coord)}</span>
                </button>
              );
            })}
        </div>
      )}
      <div className="destination">
        {(['g', 's', 'p'] as const).map((k) => (
          <label key={k} className="champ">
            {k === 'g' ? 'Galaxie' : k === 's' ? 'Système' : 'Position'}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={k === 'g' ? etat.config.galaxies : k === 's' ? etat.config.systemes : etat.config.positions}
              value={cible[k]}
              onChange={(e) => setCible({ ...cible, [k]: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
            />
          </label>
        ))}
      </div>
      <div className="missions" role="radiogroup" aria-label="Mission">
        {missions.map((m) => (
          <button key={m} role="radio" aria-checked={m === missionEffective} className={`mission ${m === missionEffective ? 'active' : ''}`} onClick={() => setMission(m)}>
            {NOMS_MISSIONS[m]}
          </button>
        ))}
      </div>

      <h3>Cargaison et vitesse</h3>
      <div className="cargaison">
        {PILLABLES.map((r) => (
          <label key={r} className="champ">
            {NOM_RESSOURCE[r]}
            <span className="champ-ligne">
              <input type="number" min={0} inputMode="numeric" value={charge[r] ?? ''} placeholder="0" onChange={(e) => setCharge({ ...charge, [r]: e.target.value })} />
              <button type="button" className="bouton" onClick={() => chargerMax(r)} disabled={souteLibre === 0}>
                max
              </button>
            </span>
          </label>
        ))}
        <button type="button" className="bouton" onClick={remplir} disabled={souteLibre === 0}>
          Tout charger
        </button>
      </div>
      <label className="champ vitesse">
        Vitesse : {vitesse} %
        <input type="range" min={10} max={100} step={10} value={vitesse} onChange={(e) => setVitesse(Number(e.target.value))} />
      </label>
      {missionEffective === 'invasion' && (
        <p className="note">
          Victorieuses, vos troupes occupent la colonie {Math.round(CAPTURE.duree / 3600)} h. Si leur garnison tient, elle est à vous, chaque bâtiment diminué de {CAPTURE.niveauxPerdus} niveaux.
        </p>
      )}
      {munitionsPossibles && (
        <label className="option-munitions">
          <input type="checkbox" checked={avecMunitions} onChange={(e) => setAvecMunitions(e.target.checked)} />
          <span>
            <Icone nom="uranium" taille={15} /> Munitions : +{Math.round(URANIUM.bonusMunitions * 100)} % d'attaque, {nombre(uraniumMunitionsEnvoi)} uranium{' '}
            <span className="texte-faible">(rendu sans combat)</span>
          </span>
        </label>
      )}

      <dl className="resume-vol">
        <div>
          <dt>Durée (aller)</dt>
          <dd>{vide ? '—' : duree(dureeAller)}</dd>
        </div>
        <div>
          <dt>Arrivée</dt>
          <dd>{vide ? '—' : heure(etat.origineMs, t + dureeAller)}</dd>
        </div>
        <div>
          <dt>Retour</dt>
          <dd>{vide ? '—' : heure(etat.origineMs, t + 2 * dureeAller)}</dd>
        </div>
        <div>
          <dt>Carburant</dt>
          <dd>{nombre(carburant)} hydrogène</dd>
        </div>
        <div>
          <dt>Soute</dt>
          <dd>
            {nombre(chargeTotale + troupes)} / {nombre(soute)}
          </dd>
        </div>
        {missionEffective === 'invasion' && (
          <div>
            <dt>Troupes débarquées</dt>
            <dd>
              {compact(forceDebarquee)} · il faut {Math.round(CAPTURE.partForce * 100)} % des bâtiments
            </dd>
          </div>
        )}
        {troupes > 0 && (
          <div>
            <dt>Dont troupes</dt>
            <dd>{nombre(troupes)}</dd>
          </div>
        )}
      </dl>

      {probleme && <p className="probleme">{probleme}</p>}
      <button
        className="bouton bouton-principal bouton-large"
        disabled={probleme !== null}
        onClick={async () => {
          if (!missionEffective) return;
          const ok = await commande(
            { action: 'flotte', planete: planete.id, cible, mission: missionEffective, vaisseaux: selection, cargaison, vitesse: pct, munitions },
            `Flotte envoyée : ${NOMS_MISSIONS[missionEffective].toLowerCase()} vers [${cible.g}:${cible.s}:${cible.p}]`,
          );
          if (ok) allerA('flottes');
        }}
      >
        Envoyer
      </button>
    </Panneau>
  );
}
