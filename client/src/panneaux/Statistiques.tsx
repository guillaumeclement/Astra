/** Records de l'univers : stocks, armées, faits d'armes des joueurs et empires (voir `vueStatistiques`). */
import { useEffect, useState } from 'react';
import { BATIMENTS, RESSOURCES } from '@moteur';
import type { IdRecord, LigneRecord, VueStatistiques } from '@protocole';
import { api } from '../api.ts';
import { ICONE_RESSOURCE, NOM_RESSOURCE, Panneau, Statut } from '../composants.tsx';
import { coord, nombre } from '../format.ts';
import { Icone, ICONE_AGENT, ICONE_BATIMENT, type NomIcone } from '../icones.tsx';
import { useJeu } from '../jeu.tsx';

interface DefRecord {
  id: IdRecord;
  libelle: string;
  icone: NomIcone;
  classe?: string;
  /** Valeur pondérée des ressources plutôt qu'une quantité. */
  enValeur?: boolean;
}

const AIDE_VALEUR = 'Valeur : métal ×1, cristal ×1,5, hydrogène ×3, mana ×8, uranium ×6';

const GROUPES: { titre: string; records: DefRecord[] }[] = [
  {
    titre: 'Ressources',
    // Dans l'ordre de la barre du haut ; les crédits sont au trésor du joueur, pas sur une planète.
    records: RESSOURCES.map((r) => ({ id: r, libelle: NOM_RESSOURCE[r], icone: ICONE_RESSOURCE[r], classe: `res-${r}` })),
  },
  {
    titre: 'Militaire',
    records: [
      { id: 'flotte', libelle: 'Flotte de combat', icone: 'flottes', enValeur: true },
      { id: 'defense', libelle: 'Défense', icone: 'defense', enValeur: true },
      { id: 'garnison', libelle: 'Garnison', icone: 'casque', enValeur: true },
      { id: 'mages', libelle: 'Mages', icone: 'chapeau' },
      { id: 'missiles', libelle: 'Missiles', icone: 'missile' },
      { id: 'bouclierNucleaire', libelle: 'Bouclier anti-nucléaire', icone: 'bouclierNucleaire' },
      { id: 'hackers', libelle: 'Hackers', icone: ICONE_AGENT.hacker },
    ],
  },
  {
    titre: 'Faits d’armes',
    records: [
      { id: 'pille', libelle: 'Butin pillé', icone: 'caisse', enValeur: true },
      { id: 'pirate', libelle: 'Crédits piratés', icone: ICONE_RESSOURCE.credits },
      { id: 'raids', libelle: 'Raids', icone: 'cible' },
      { id: 'pertes', libelle: 'Pertes', icone: 'croix', enValeur: true },
      { id: 'corrompu', libelle: 'Corruption', icone: 'masque', enValeur: true },
    ],
  },
  {
    titre: 'Empire',
    records: [
      { id: 'planetes', libelle: 'Planètes', icone: 'globe' },
      { id: 'mine', libelle: 'Mine la plus haute', icone: ICONE_BATIMENT.mineMetal },
      { id: 'debris', libelle: 'Champ de débris', icone: 'recycler' },
    ],
  },
];

export function Statistiques() {
  const [vue, setVue] = useState<VueStatistiques | null>(null);

  useEffect(() => {
    let actif = true;
    api.statistiques().then((v) => actif && setVue(v), () => undefined);
    return () => {
      actif = false;
    };
  }, []);

  return (
    <Panneau titre="Statistiques" sousTitre={vue ? 'Records de l’univers' : 'Chargement…'}>
      <table className="tableau statistiques">
        <thead>
          <tr>
            <th>Record</th>
            <th>Planète</th>
            <th>Joueur</th>
            <th className="num">Quantité</th>
          </tr>
        </thead>
        {vue &&
          GROUPES.map((g) => (
            <tbody key={g.titre}>
              <tr className="groupe-records">
                <th colSpan={4}>{g.titre}</th>
              </tr>
              {g.records.map((d) => (
                <Ligne key={d.id} def={d} ligne={vue[d.id]} />
              ))}
            </tbody>
          ))}
      </table>
    </Panneau>
  );
}

function Ligne({ def, ligne }: { def: DefRecord; ligne: LigneRecord | null }) {
  const { voirSysteme } = useJeu();
  const libelle = (
    <td>
      <span className={`record-libelle ${def.classe ?? ''}`}>
        <Icone nom={def.icone} taille={16} /> {def.libelle}
      </span>
    </td>
  );
  if (!ligne) {
    return (
      <tr className="ligne-vide">
        {libelle}
        <td colSpan={3} className="texte-faible">
          —
        </td>
      </tr>
    );
  }
  const c = ligne.coord;
  // Record de joueur : sa planète mère, en retrait ; champ de débris sans planète : la position.
  const lieu =
    ligne.planete !== undefined ?
      <>
        {ligne.planete} <span className="texte-faible">{coord(c)}</span>
      </>
    : <span className="texte-faible" title={def.id === 'debris' ? undefined : 'Planète mère'}>
        {def.id === 'debris' ? 'Position libre ' : ''}
        {coord(c)}
      </span>;
  return (
    <tr className={ligne.joueur?.statut === 'moi' ? 'ligne-moi' : ''} onClick={() => voirSysteme(c.g, c.s)}>
      {libelle}
      <td>{lieu}</td>
      <td>
        {ligne.joueur ?
          <>
            {ligne.joueur.nom} <Statut statut={ligne.joueur.statut} />
          </>
        : <span className="texte-faible">—</span>}
        {ligne.exaequo !== undefined && <span className="texte-faible"> +{nombre(ligne.exaequo)} ex æquo</span>}
      </td>
      <td className={`num ${def.id === 'pertes' ? 'pertes' : ''}`} title={def.enValeur ? AIDE_VALEUR : undefined}>
        {ligne.batiment && <span className="texte-faible">{BATIMENTS[ligne.batiment].nom} </span>}
        {nombre(ligne.valeur)}
      </td>
    </tr>
  );
}
