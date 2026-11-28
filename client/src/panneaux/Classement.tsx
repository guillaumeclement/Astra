/** Classements des joueurs (points, militaire, économie), page par page (par défaut, celle du joueur). */
import { useEffect, useState } from 'react';
import type { VueClassement } from '@protocole';
import { api } from '../api.ts';
import { Onglets, Panneau, Statut } from '../composants.tsx';
import { coord, nombre } from '../format.ts';
import { Icone } from '../icones.tsx';
import { useJeu } from '../jeu.tsx';

type TypeClassement = VueClassement['type'];

const COLONNE: Record<TypeClassement, { libelle: string; aide?: string }> = {
  points: { libelle: 'Points' },
  militaire: { libelle: 'Points militaires', aide: 'Vaisseaux de combat, troupes, défenses et missiles' },
  economie: { libelle: 'Production/h', aide: 'Valeur : métal ×1, cristal ×1,5, hydrogène ×3, mana ×8, uranium ×6' },
};

export function Classement() {
  const { voirSysteme } = useJeu();
  const [type, setType] = useState<TypeClassement>('points');
  const [page, setPage] = useState<number | undefined>(undefined);
  const [vue, setVue] = useState<VueClassement | null>(null);

  useEffect(() => {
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
      sousTitre={vue ? `${nombre(vue.total)} joueurs` : 'Chargement…'}
      actions={
        vue && (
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
        ]}
      />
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
    </Panneau>
  );
}
