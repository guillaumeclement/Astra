/**
 * Classements des joueurs (points, militaire, économie), page par page (par défaut, celle du joueur),
 * et les sept reliques de l'univers : qui les détient, et où.
 */
import { useEffect, useState } from 'react';
import { RELIQUES, RESSOURCES } from '@moteur';
import type { VueClassement, VueEtat } from '@protocole';
import { api } from '../api.ts';
import { CompteARebours, NOM_RESSOURCE, Onglets, Panneau, Relique, Statut } from '../composants.tsx';
import { aHeure, compact, coord, duree, nombre } from '../format.ts';
import { Icone } from '../icones.tsx';
import { useHorloge, useJeu } from '../jeu.tsx';

type TypeClassement = VueClassement['type'];

const COLONNE: Record<TypeClassement, { libelle: string; aide?: string }> = {
  points: { libelle: 'Points' },
  militaire: { libelle: 'Points militaires', aide: 'Vaisseaux de combat, troupes, défenses et missiles' },
  economie: { libelle: 'Production/h', aide: 'Valeur : métal ×1, cristal ×1,5, hydrogène ×3, mana ×8, uranium ×6' },
};

export function Classement() {
  const { voirSysteme, etat } = useJeu();
  const [type, setType] = useState<TypeClassement | 'reliques'>('points');
  const [page, setPage] = useState<number | undefined>(undefined);
  const [vue, setVue] = useState<VueClassement | null>(null);

  useEffect(() => {
    if (type === 'reliques') return;
    let actif = true;
    api.classement(type, page).then((v) => actif && setVue(v), () => undefined);
    return () => {
      actif = false;
    };
  }, [type, page]);

  const pages = vue ? Math.ceil(vue.total / vue.parPage) : 1;

  return (
    <Panneau
      titre="Classement"
      sousTitre={type === 'reliques' ? undefined : vue ? `${nombre(vue.total)} joueurs` : 'Chargement…'}
      actions={
        vue &&
        type !== 'reliques' && (
          <div className="pagination">
            <button className="bouton-icone" aria-label="Page précédente" disabled={vue.page <= 1} onClick={() => setPage(vue.page - 1)}>
              <Icone nom="gauche" />
            </button>
            <span>
              {vue.page} / {pages}
            </span>
            <button className="bouton-icone" aria-label="Page suivante" disabled={vue.page >= pages} onClick={() => setPage(vue.page + 1)}>
              <Icone nom="droite" />
            </button>
          </div>
        )
      }
    >
      <Onglets
        valeur={type}
        surChoix={(t) => {
          setType(t);
          setPage(undefined);
        }}
        options={[
          { id: 'points', libelle: 'Points' },
          { id: 'militaire', libelle: 'Militaire' },
          { id: 'economie', libelle: 'Économie' },
          { id: 'reliques', libelle: 'Reliques' },
        ]}
      />
      {type === 'reliques' ? (
        <>
          <TableauReliques reliques={etat.reliques} />
          <Coalitions />
        </>
      ) : (
        <table className="tableau classement">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Joueur</th>
              <th className="num" title={COLONNE[vue?.type ?? type].aide}>
                {COLONNE[vue?.type ?? type].libelle}
              </th>
              <th>Planète mère</th>
              <th className="num">Planètes</th>
            </tr>
          </thead>
          <tbody>
            {vue?.lignes.map((l) => (
              <tr key={l.id} className={l.statut === 'moi' ? 'ligne-moi' : l.statut === 'inactif' ? 'ligne-inactif' : ''} onClick={() => voirSysteme(l.coord.g, l.coord.s)}>
                <td className="num">{nombre(l.rang)}</td>
                <td>
                  {l.nom} <Statut statut={l.statut} />
                </td>
                <td className="num">{nombre(l.points)}</td>
                <td className="texte-faible">{coord(l.coord)}</td>
                <td className="num">{l.planetes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panneau>
  );
}

/** Les sept reliques : la ressource, son détenteur, sa planète, le bonus (davantage pour qui les a toutes). */
function TableauReliques({ reliques }: { reliques: VueEtat['reliques'] }) {
  const { voirSysteme, etat, commande } = useJeu();
  // Une coalition au plus par joueur, un appel au plus par planète.
  const libre = !etat.coalitions.some((c) => c.membre && c.repos === null);
  const visees = new Set(etat.coalitions.map((c) => c.planete.id));
  const detenteurs = new Set(reliques.map((x) => x.detenteur?.id));
  const complet = reliques.length === RESSOURCES.length && detenteurs.size === 1 && !detenteurs.has(undefined);
  const bonus = Math.round(100 * (complet ? RELIQUES.bonusComplet : RELIQUES.bonus));
  return (
    <table className="tableau classement reliques">
      <thead>
        <tr>
          <th>Relique</th>
          <th>Détenteur</th>
          <th>Planète</th>
          <th className="num" title="Temps passé chez ce détenteur">
            Depuis
          </th>
          <th className="num">Production</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {reliques.map((x) => (
          <tr
            key={x.ressource}
            className={x.detenteur?.statut === 'moi' ? 'ligne-moi' : x.detenteur?.statut === 'inactif' ? 'ligne-inactif' : ''}
            onClick={x.planete ? () => voirSysteme(x.planete!.coord.g, x.planete!.coord.s) : undefined}
          >
            <td>
              <Relique r={x.ressource} /> {NOM_RESSOURCE[x.ressource]}
            </td>
            {x.detenteur && x.planete ? (
              <>
                <td>
                  {x.detenteur.nom} <Statut statut={x.detenteur.statut} />
                </td>
                <td className="texte-faible">
                  {x.planete.nom} {coord(x.planete.coord)}
                </td>
              </>
            ) : (
              <td colSpan={2} className="texte-faible">
                Pas encore apparue
              </td>
            )}
            <td className="num texte-faible">{x.planete ? duree(Math.max(0, etat.t - x.depuis)) : ''}</td>
            <td className="num">+{bonus} %</td>
            <td className="num">
              {libre && x.planete && x.detenteur && x.detenteur.statut !== 'moi' && !visees.has(x.planete.id) && (
                <button
                  className="bouton"
                  title="Ouvrir un appel : d'autres joueurs peuvent y promettre leur flotte"
                  onClick={(e) => {
                    e.stopPropagation();
                    void commande({ action: 'appel', cible: x.planete!.id }, 'Appel ouvert');
                  }}
                >
                  Appeler
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Les coalitions en cours : la cible, ce qui est promis, l'assaut en route. Publiques : leur cible les voit aussi. */
function Coalitions() {
  const { etat, commande, ouvrirAssaut, voirSysteme } = useJeu();
  const t = useHorloge();
  if (etat.coalitions.length === 0) return null;
  const engage = etat.coalitions.some((c) => c.membre && c.repos === null);
  return (
    <>
      <h3>Coalitions</h3>
      <table className="tableau classement reliques">
        <thead>
          <tr>
            <th>Cible</th>
            <th>Chef</th>
            <th className="num" title="Valeur des flottes promises">
              Promis
            </th>
            <th className="num" title="Valeur en position sur la planète, d'après le dernier rapport partagé (membres)">
              Sur place
            </th>
            <th>Assaut</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {etat.coalitions.map((c) => {
            const enRoute = c.rendezVous !== null && c.rendezVous > t;
            const contreMoi = c.detenteur.statut === 'moi';
            return (
              <tr key={c.id} className={contreMoi ? 'ligne-moi' : c.repos !== null ? 'ligne-inactif' : ''} onClick={() => voirSysteme(c.planete.coord.g, c.planete.coord.s)}>
                <td>
                  {c.reliques.map((r) => (
                    <Relique key={r} r={r} />
                  ))}
                  {c.detenteur.nom} <Statut statut={c.detenteur.statut} /> <span className="texte-faible">{coord(c.planete.coord)}</span>
                </td>
                <td>
                  {c.chef.nom} <Statut statut={c.chef.statut} />
                </td>
                <td className="num">
                  {compact(c.promis)} <span className="texte-faible">({c.promesses})</span>
                </td>
                <td className="num">{c.rapport ? compact(c.rapport.valeur) : '—'}</td>
                <td>
                  {c.repos !== null ? (
                    <span className="texte-faible">fermé</span>
                  ) : enRoute ? (
                    <>
                      <CompteARebours fin={c.rendezVous!} t={t} />{' '}
                      <span className="texte-faible">
                        {compact(c.valeurEnRoute)} ({c.enRoute})
                      </span>
                    </>
                  ) : (
                    <span className="texte-faible">expire {aHeure(etat.origineMs, c.expire)}</span>
                  )}
                </td>
                <td className="num">
                  {c.repos === null && !contreMoi && (c.membre || !engage) && (
                    <button
                      className="bouton"
                      onClick={(e) => {
                        e.stopPropagation();
                        ouvrirAssaut(c.id);
                      }}
                    >
                      {enRoute ? 'Rejoindre' : c.chef.statut === 'moi' ? 'Assaut' : c.maPromesse ? 'Ma promesse' : 'Promettre'}
                    </button>
                  )}
                  {c.repos === null && c.membre && !enRoute && (
                    <button
                      className="bouton"
                      onClick={(e) => {
                        e.stopPropagation();
                        void commande({ action: 'retraitPromesse', coalition: c.id }, 'Promesse retirée');
                      }}
                    >
                      Quitter
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
