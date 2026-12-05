/** Aperçu de la planète : identité, stocks et production, et tout ce qui est en cours. */
import { useState, type ReactNode } from 'react';
import { BATIMENTS, debitActuel, entrees, facteurEmplacement, IDS_VAISSEAUX, MISSILES, RECHERCHES, RESSOURCES, rythmeArcanes, VAISSEAUX, type LotChantier, type Planete } from '@moteur';
import type { VueFlotte } from '@protocole';
import { Astre, CompteARebours, ICONE_RESSOURCE, LienCoord, NOM_RESSOURCE, Panneau, Progression, Relique, Rendement, TexteRessources, Vide } from '../composants.tsx';
import { coord, debit, duree, nombre, nomPlanete, nomUnite, NOMS_MISSIONS } from '../format.ts';
import { Icone } from '../icones.tsx';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';
import { choisirOngletChantier, type Atelier } from './Chantier.tsx';

export function Apercu() {
  const { etat, planete, commande, allerA } = useJeu();
  const ouvrirAtelier = (a: Atelier) => () => {
    choisirOngletChantier(a);
    allerA('chantier');
  };
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const [renommer, setRenommer] = useState(false);
  const [nom, setNom] = useState(planete.nom);
  // Planète dont on confirme l'abandon (la confirmation ne suit pas un changement de planète).
  const [abandon, setAbandon] = useState<number | null>(null);
  const derniere = etat.planetes.length <= 1;
  const c = planete.construction;
  const enFile = planete.fileBatiments.length;
  const r = etat.joueur.recherche;
  const fileR = etat.joueur.fileRecherches;
  const deficit = planete.energie.production < planete.energie.consommation;
  const debitEnCours = debitActuel({ ...planete, stock });
  const mesReliques = new Set(etat.reliques.filter((x) => x.detenteur?.statut === 'moi').map((x) => x.ressource));
  // Le réacteur a vidé le stock d'uranium : il ne tourne plus qu'au rythme de l'uranium extrait.
  const reacteurAuRalenti = debitEnCours !== planete.prodParSec;

  return (
    <Panneau
      titre="Aperçu"
      sousTitre={`${etat.joueur.nom} · n° ${nombre(etat.joueur.rang)} sur ${nombre(etat.joueur.nbJoueurs)} · ${nombre(etat.joueur.points)} points`}
    >
      {/* Sur grand écran : la planète à gauche, ce qui est en cours à droite. */}
      <div className="apercu-grille">
        <div className="apercu-heros">
          <div className="apercu-astre">
            <Astre temperature={planete.temperature} graine={planete.id} taille={220} />
          </div>
          <div className="apercu-identite">
            {renommer ? (
              <form
                className="renommer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void commande({
                    action: 'renommerPlanete',
                    planete: planete.id,
                    nom,
                  }).then((ok) => ok && setRenommer(false));
                }}
              >
                <input value={nom} maxLength={24} autoFocus onChange={(e) => setNom(e.target.value)} aria-label="Nouveau nom" />
                <button className="bouton">OK</button>
              </form>
            ) : (
              <h2>
                {planete.nom}
                <button
                  className="lien-discret"
                  onClick={() => {
                    setNom(planete.nom);
                    setRenommer(true);
                  }}
                >
                  renommer
                </button>
                {!derniere && (
                  <button className="lien-discret" onClick={() => setAbandon(planete.id)}>
                    abandonner
                  </button>
                )}
              </h2>
            )}
            {abandon === planete.id && (
              <div className="confirmer-abandon">
                <span className="avertissement">Abandonner {planete.nom} ? Ressources, unités et bâtiments sont perdus.</span>
                <button
                  className="bouton bouton-danger"
                  onClick={() => void commande({ action: 'abandonnerPlanete', planete: planete.id }, `${planete.nom} abandonnée`).then((ok) => ok && setAbandon(null))}
                >
                  Abandonner
                </button>
                <button className="bouton" onClick={() => setAbandon(null)}>
                  Annuler
                </button>
              </div>
            )}
            <p className="texte-faible">
              <LienCoord c={planete.coord} /> · {planete.temperature} °C
            </p>
            {planete.occupation && (
              <div className="occupation-alerte">
                <span>
                  <Icone nom="alerte" taille={16} /> Occupée · perdue dans <CompteARebours fin={planete.occupation.fin} t={t} />
                </span>
                <span className="texte-faible">
                  Garnison :{' '}
                  {entrees(planete.garnison)
                    .map(([id, n]) => `${nombre(n)} ${VAISSEAUX[id].nom}`)
                    .join(', ')}
                </span>
                <button
                  className="bouton"
                  disabled={Object.keys(planete.vaisseaux).length + Object.keys(planete.abri).length === 0}
                  onClick={() => void commande({ action: 'sortie', planete: planete.id }, 'Sortie lancée')}
                >
                  Sortie
                </button>
              </div>
            )}
            <div className="stocks">
              {/* Seulement ce que la planète produit (ou consomme) : les stocks restent visibles dans la barre du haut. */}
              {RESSOURCES.filter((res) => Math.round(debitEnCours[res] * 3600) !== 0).map((res) => (
                <div key={res} className={`stock-ligne res-${res}`}>
                  <Icone nom={ICONE_RESSOURCE[res]} taille={16} />
                  <span className="stock-nom">
                    {NOM_RESSOURCE[res]} {mesReliques.has(res) && <Relique r={res} />}
                  </span>
                  <span className="stock-valeur">{nombre(stock[res])}</span>
                  <span className={`stock-prod ${debitEnCours[res] < 0 ? 'negatif' : ''}`}>{debit(debitEnCours[res] * 3600)}</span>
                  {/* Rendement de l'emplacement (température, gisement) : rien pour ce qui rend partout autant. */}
                  <span className="stock-rendement" title="Rendement de l'emplacement">
                    <Rendement valeur={facteurEmplacement(res, planete)} masquerUn />
                  </span>
                </div>
              ))}
            </div>
            <div className={`energie-ligne ${deficit || reacteurAuRalenti ? 'deficit' : ''}`}>
              <Icone nom="energie" taille={15} /> Énergie {nombre(planete.energie.production - planete.energie.consommation)} (
              {nombre(planete.energie.production)} produits, {nombre(planete.energie.consommation)} consommés)
              {deficit && <span className="avertissement"> · les mines tournent au ralenti</span>}
              {reacteurAuRalenti && <span className="avertissement"> · réacteur à court d'uranium</span>}
            </div>
            {planete.fuite > 0 && (
              <button className="lien-discret avertissement" onClick={() => allerA('espionnage')}>
                <Icone nom="masque" taille={15} /> Fuite : −{(planete.fuite * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} % de la production
              </button>
            )}
          </div>
        </div>

        <div className="apercu-suivi">
          <h3>En cours</h3>
          <div className="activites">
            <Activite titre="Construction" vide="Aucun bâtiment en construction" surClic={() => allerA('batiments')}>
              {c ?
                <>
                  <strong>
                    {BATIMENTS[c.batiment].nom} niveau {c.niveau}
                  </strong>
                  <CompteARebours fin={c.fin} t={t} />
                  {enFile > 0 && <span className="texte-faible">+{enFile} en file</span>}
                </>
              : enFile > 0 && (
                  <>
                    <strong>{BATIMENTS[planete.fileBatiments[0]].nom}</strong>
                    <span className="avertissement">en attente de ressources</span>
                    {enFile > 1 && <span className="texte-faible">+{enFile - 1} en file</span>}
                  </>
                )
              }
            </Activite>
            <Activite titre="Recherche" vide="Aucune recherche en cours" surClic={() => allerA('recherche')}>
              {r ?
                <>
                  <strong>
                    {RECHERCHES[r.id].nom} niveau {r.niveau}
                  </strong>
                  <CompteARebours fin={r.fin} t={t} />
                  {fileR.length > 0 && <span className="texte-faible">+{fileR.length} en file</span>}
                </>
              : fileR.length > 0 && (
                  <>
                    <strong>{RECHERCHES[fileR[0].id].nom}</strong>
                    <span className="avertissement">en attente de ressources</span>
                    {fileR.length > 1 && <span className="texte-faible">+{fileR.length - 1} en file</span>}
                  </>
                )
              }
            </Activite>
            <Activite titre="Chantier" vide="Chantier à l'arrêt" surClic={ouvrirAtelier('chantierSpatial')}>
              {planete.chantier[0] && <LotEnCours lot={planete.chantier[0]} t={t} />}
            </Activite>
            {planete.batiments.caserne > 0 && (
              <Activite titre="Caserne" vide="Caserne à l'arrêt" surClic={ouvrirAtelier('caserne')}>
                {planete.caserne[0] && <LotEnCours lot={planete.caserne[0]} t={t} />}
              </Activite>
            )}
            {planete.batiments.tourArcanes > 0 && (
              <Activite titre="Tour des arcanes" vide="Tour à l'arrêt" surClic={ouvrirAtelier('tourArcanes')}>
                {planete.fileArcanes[0] && <LotEnCours lot={lotArcanes(planete, planete.fileArcanes[0])} t={t} />}
              </Activite>
            )}
          </div>

          {etat.menaces.length > 0 && (
            <>
              <h3 className="titre-alerte">
                <Icone nom="alerte" /> Flottes hostiles en approche
              </h3>
              <ul className="liste-flottes">
                {etat.menaces.map((m) => (
                  <li key={m.id} className="flotte menace">
                    <span className="flotte-mission">{m.coalition !== undefined ? 'Assaut groupé' : NOMS_MISSIONS[m.mission]}</span>
                    <span>
                      {m.attaquant} {coord(m.origine)} → {m.cible.nom} {coord(m.cible.coord)} ·{' '}
                      {m.nbMissiles !== undefined
                        ? `${nombre(m.nbMissiles)} missiles`
                        : m.vaisseaux
                          ? entrees(m.vaisseaux)
                              .map(([id, n]) => `${nombre(n)} ${nomUnite(id)}`)
                              .join(', ')
                          : `${nombre(m.nbVaisseaux)} vaisseaux`}
                    </span>
                    <CompteARebours fin={m.arrivee} t={t} />
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3>Vos flottes</h3>
          {etat.flottes.length === 0 ? (
            <Vide>Aucune flotte en vol.</Vide>
          ) : (
            <ul className="liste-flottes">
              {etat.flottes.map((f) => (
                <LigneFlotte key={f.id} f={f} t={t} />
              ))}
            </ul>
          )}

          <h3>Unités</h3>
          <UnitesPlanete planete={planete} />
        </div>
      </div>
    </Panneau>
  );
}

/** Une de ses flottes en vol. Le chevron déroule sa composition (et sa soute, si elle est chargée). */
function LigneFlotte({ f, t }: { f: VueFlotte; t: number }) {
  const { etat } = useJeu();
  const [ouvert, setOuvert] = useState(false);
  const unites: [string, number][] = [
    ...entrees(f.vaisseaux).map(([id, n]): [string, number] => [VAISSEAUX[id].nom, n]),
    ...entrees(f.missiles ?? {}).map(([id, n]): [string, number] => [MISSILES[id].nom, n]),
  ];
  return (
    <li className={`flotte ${f.enRetour ? 'retour' : ''}`}>
      <button className={`flotte-deplier ${ouvert ? 'ouvert' : ''}`} title="Composition" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        <Icone nom="droite" taille={16} />
      </button>
      <span className="flotte-mission">{f.coalition !== undefined ? 'Assaut groupé' : NOMS_MISSIONS[f.mission]}</span>
      {/* Toujours origine puis cible, comme dans l'onglet Flottes : la flèche donne le sens du trajet. */}
      <span>
        {f.origine.nom} <LienCoord c={f.origine.coord} /> {f.enRetour ? '←' : '→'}{' '}
        {f.cible.nom ? nomPlanete(f.cible.nom, f.cible.proprietaire, etat.joueur.nom) : 'position libre'} <LienCoord c={f.cible.coord} />
      </span>
      <CompteARebours fin={f.enRetour ? f.retour : f.arrivee} t={t} />
      {ouvert && (
        <ul className="flotte-detail">
          {unites.map(([nom, n]) => (
            <li key={nom}>
              <span>{nom}</span>
              <span className="num">{nombre(n)}</span>
            </li>
          ))}
          {RESSOURCES.some((r) => f.cargaison[r] > 0) && (
            <li className="texte-faible">
              <span>Soute</span>
              <span>
                <TexteRessources r={f.cargaison} />
              </span>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

/** Vaisseaux, troupes et unités magiques de la planète : à quai (en position, ils la défendent) et à l'abri. */
function UnitesPlanete({ planete }: { planete: Planete }) {
  const ids = IDS_VAISSEAUX.filter((id) => (planete.vaisseaux[id] ?? 0) + (planete.abri[id] ?? 0) > 0);
  if (ids.length === 0) return <Vide>Aucune unité.</Vide>;
  return (
    <table className="tableau compact unites-planete">
      <thead>
        <tr>
          <th>Unité</th>
          <th className="num">À quai</th>
          <th className="num">À l'abri</th>
        </tr>
      </thead>
      <tbody>
        {ids.map((id) => {
          const quai = planete.vaisseaux[id] ?? 0;
          const abri = planete.abri[id] ?? 0;
          return (
            <tr key={id}>
              <td>{VAISSEAUX[id].nom}</td>
              <td className={`num ${quai === 0 ? 'texte-faible' : ''}`}>{nombre(quai)}</td>
              <td className={`num ${abri === 0 ? 'texte-faible' : ''}`}>{nombre(abri)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Le lot en tête d'une file : ce qu'il reste à produire, le temps restant, et l'unité en cours. */
function LotEnCours({ lot, t }: { lot: LotChantier; t: number }) {
  return (
    <>
      <strong>
        {nombre(lot.restant)} × {nomUnite(lot.unite)}
      </strong>
      <span className="compte">{duree(lot.debut + lot.restant * lot.dureeUnitaire - t)}</span>
      <Progression debut={lot.debut} fin={lot.debut + lot.dureeUnitaire} t={t} />
    </>
  );
}

/**
 * Tête de la file des arcanes, ramenée à un lot ordinaire au rythme actuel des maîtres : il a
 * « commencé » à la date où son avancement aurait été nul (comme dans le panneau Chantier).
 */
function lotArcanes(p: Planete, lot: LotChantier): LotChantier {
  const r = rythmeArcanes(p);
  return { ...lot, dureeUnitaire: lot.dureeUnitaire / r, debut: p.derniereMaj - (lot.progres ?? 0) / r };
}

function Activite({ titre, vide, surClic, children }: { titre: string; vide: string; surClic: () => void; children: ReactNode }) {
  return (
    <button className="activite" onClick={surClic}>
      <span className="activite-titre">{titre}</span>
      {children || <span className="texte-faible">{vide}</span>}
    </button>
  );
}
