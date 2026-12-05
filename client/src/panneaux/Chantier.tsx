/**
 * Production d'unités. Le panneau Chantier regroupe trois onglets : chantier
 * spatial (vaisseaux), caserne (troupes au sol) et tour des arcanes (maîtres
 * magiciens et unités à sort, tous formés par les maîtres). Le panneau Défense
 * montre les défenses du chantier spatial.
 */
import { useState, type ReactNode } from 'react';
import {
  atelierDe,
  BATIMENTS,
  capaciteCargo,
  coqueUnite,
  DEFENSES,
  dureeUnite,
  entrees,
  formeParMaitres,
  IDS_DEFENSES,
  IDS_VAISSEAUX,
  MAGIE,
  maitresEnPosition,
  multiplier,
  prerequisOk,
  RESSOURCES,
  rythmeArcanes,
  unitesDisponibles,
  VAISSEAUX,
  type DefUnite,
  type IdAgent,
  type IdMissile,
  type IdUnite,
  type LotChantier,
  type Planete,
  type Res,
  type Sort,
} from '@moteur';
import { Cout, Onglets, Panneau, Progression, Vide } from '../composants.tsx';
import { duree, dureeUnitaire, facteur, nombre, nomUnite } from '../format.ts';
import { ICONE_DEFENSE, ICONE_VAISSEAU, Icone } from '../icones.tsx';
import { Vignette } from '../illustrations.tsx';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';
import { manquants } from './Batiments.tsx';

/** `unites` : vaisseaux, troupes et unités magiques, en onglets ; `defenses` : le panneau Défense. */
type Mode = 'unites' | 'defenses';
export type Atelier = 'chantierSpatial' | 'caserne' | 'tourArcanes';

const SORTS: Record<Sort, string> = {
  envoutement: 'Avant le combat : vole pour de bon une unité mobile adverse (jamais un léviathan).',
  exorcisme: 'Avant le combat : bloque un mage kamikaze adverse, sinon un envoûteur.',
  kamikaze: 'Avant le combat : se sacrifie et détruit une unité adverse au hasard (jamais un léviathan).',
  martyre: 'Tué au combat : détruit une unité adverse au hasard (jamais une unité magique ni un léviathan).',
  deflagration: 'Chaque round : dégâts qui ignorent les boucliers, sur toutes les unités adverses (léviathan et mages compris). Seuls les dômes et l’égide les arrêtent.',
  egide: 'Chaque round : absorbe des dégâts visant son camp, comme un dôme, quelle que soit la taille des tirs.',
  invocation: 'Attaque ×(1 + log₁₀ du nombre d’invocateurs) : ×2 à 10, ×4 à 1 000.',
  illusion:
    'Au début du combat : crée des leurres. Chacun prend un tir ou un sort, puis disparaît. Les défenses ne les visent pas. En position, ils grossissent les rapports d’espionnage adverses, sauf si la Divination de l’espion dépasse votre Maîtrise des arcanes.',
  siphon: 'Après une victoire : envoie du butin sur la planète de départ, sans soute ni trajet. Reste à bord pendant le combat : jamais visé, perdu avec les soutes de la flotte.',
};

/** Ce que chaque niveau de Maîtrise des arcanes ajoute au sort (`MAGIE.puissance` par niveau, pour tous). */
const ARCANES: Record<Sort, string> = {
  envoutement: 'd’unités volées',
  exorcisme: 'de mages bloqués',
  kamikaze: 'd’unités détruites',
  martyre: 'd’unités détruites',
  deflagration: 'de dégâts magiques',
  egide: 'de dégâts absorbés',
  invocation: 'de bonus d’attaque',
  illusion: 'de leurres',
  siphon: 'de butin envoyé',
};

/** Sorts de combat : les exorcistes n’y font rien. */
const SORTS_DE_COMBAT: ReadonlySet<Sort> = new Set<Sort>(['deflagration', 'egide', 'invocation', 'illusion']);

const ONGLETS: { id: Atelier; libelle: string }[] = [
  { id: 'chantierSpatial', libelle: 'Chantier' },
  { id: 'caserne', libelle: 'Caserne' },
  { id: 'tourArcanes', libelle: 'Tour des arcanes' },
];

/** Unités produites par chaque atelier. */
const UNITES: Record<Atelier, IdUnite[]> = {
  chantierSpatial: IDS_VAISSEAUX.filter((id) => !VAISSEAUX[id].terrestre),
  caserne: IDS_VAISSEAUX.filter((id) => VAISSEAUX[id].atelier === 'caserne'),
  tourArcanes: IDS_VAISSEAUX.filter((id) => VAISSEAUX[id].atelier === 'tourArcanes'),
};

const SANS_ATELIER: Record<Atelier, string> = {
  chantierSpatial: "Construisez d'abord un chantier spatial.",
  caserne: "Construisez d'abord une caserne.",
  tourArcanes: "Construisez d'abord une tour des arcanes.",
};

/** Onglet retenu d'une ouverture du panneau à l'autre. */
let dernierOnglet: Atelier = 'chantierSpatial';

/** L'onglet sur lequel s'ouvrira le panneau (depuis l'aperçu). */
export function choisirOngletChantier(a: Atelier): void {
  dernierOnglet = a;
}

export function Chantier({ mode, suite }: { mode: Mode; suite?: ReactNode }) {
  const { etat, planete } = useJeu();
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const [onglet, setOnglet] = useState<Atelier>(dernierOnglet);
  const atelierVu: Atelier = mode === 'defenses' ? 'chantierSpatial' : onglet;
  const ids: IdUnite[] = mode === 'defenses' ? IDS_DEFENSES : UNITES[onglet];
  // La tour forme tout dans la file des arcanes ; des maîtres commandés avant le 28/11/2026 finissent dans celle de la caserne.
  const fileBrute =
    atelierVu === 'chantierSpatial' ? planete.chantier
    : atelierVu === 'caserne' || planete.caserne.some((l) => l.unite === 'maitreMagicien') ? planete.caserne
    : [];
  const sansAtelier = planete.batiments[atelierVu] === 0;
  const choisir = (a: Atelier): void => {
    dernierOnglet = a;
    setOnglet(a);
  };

  return (
    <Panneau titre={mode === 'defenses' ? 'Défense' : 'Chantier'} sousTitre={`${planete.nom} · ${BATIMENTS[atelierVu].nom} niveau ${planete.batiments[atelierVu]}`}>
      {mode === 'unites' && <Onglets valeur={onglet} surChoix={choisir} options={ONGLETS} />}
      {sansAtelier && <Vide>{SANS_ATELIER[atelierVu]}</Vide>}
      {mode === 'unites' && onglet !== 'chantierSpatial' && <p className="note">Elles défendent leur planète. Pour attaquer, elles voyagent dans les soutes.</p>}
      {atelierVu === 'tourArcanes' && !sansAtelier && <Maitres planete={planete} />}
      <FileProduction lots={fileBrute} t={t} />
      {atelierVu === 'tourArcanes' && <FileArcanes planete={planete} t={t} />}
      <div className="grille-cartes">
        {ids.map((id) => {
          const estDefense = mode === 'defenses';
          const def: DefUnite = estDefense ? DEFENSES[id as keyof typeof DEFENSES] : VAISSEAUX[id as keyof typeof VAISSEAUX];
          const possedes = estDefense
            ? (planete.defenses[id as keyof typeof planete.defenses] ?? 0)
            : (unitesDisponibles(planete)[id as keyof typeof planete.vaisseaux] ?? 0);
          const ok = prerequisOk(etat.joueur, planete, def.prerequis);
          const atelier = atelierDe(def);
          const manque = ok ? [] : manquants(def.prerequis, etat.joueur.recherches, planete.batiments);
          return (
            <CarteUnite
              key={id}
              id={id}
              def={def}
              possedes={possedes}
              stock={stock}
              duree={
                formeParMaitres(id) ?
                  dureeUnite(etat, def.cout, 0, planete.batiments.fabriqueMoleculaire) / rythmeArcanes(planete)
                : dureeUnite(etat, def.cout, planete.batiments[atelier], planete.batiments.fabriqueMoleculaire)
              }
              soutes={etat.joueur.recherches.soutes}
              manquants={manque}
            />
          );
        })}
      </div>
      {suite}
    </Panneau>
  );
}

/** Maîtres magiciens en position : ce sont eux qui forment les unités de la tour, maîtres compris (la tour seule, sans eux, forme lentement). */
function Maitres({ planete }: { planete: Planete }) {
  const n = maitresEnPosition(planete);
  const abri = planete.abri.maitreMagicien ?? 0;
  return (
    <p className={`note note-icone ${n === 0 ? 'avertissement' : ''}`}>
      <Icone nom="chapeau" />
      <span>
        {nombre(n)} maître{n > 1 ? 's' : ''} en position · formation {facteur(rythmeArcanes(planete))}
        {abri > 0 && <> · {nombre(abri)} à l'abri</>}
      </span>
    </p>
  );
}

/**
 * File des arcanes, ramenée à une file ordinaire au rythme actuel : le lot en
 * tête a « commencé » à la date où son avancement aurait été nul.
 */
function FileArcanes({ planete, t }: { planete: Planete; t: number }) {
  const lots = planete.fileArcanes;
  if (lots.length === 0) return null;
  const r = rythmeArcanes(planete);
  const equivalents = lots.map((lot, i) => ({
    ...lot,
    dureeUnitaire: lot.dureeUnitaire / r,
    debut: i === 0 ? planete.derniereMaj - (lot.progres ?? 0) / r : 0,
  }));
  return <FileProduction lots={equivalents} t={t} titre="Formation" />;
}

/** File d'un atelier : le premier lot avance, les suivants attendent. */
export function FileProduction({ lots, t, titre = 'En production' }: { lots: LotChantier[]; t: number; titre?: string }) {
  if (lots.length === 0) return null;
  let finLot = 0;
  const file = lots.map((lot, i) => {
    const debut = i === 0 ? lot.debut : finLot;
    finLot = debut + lot.restant * lot.dureeUnitaire;
    return { lot, debut, fin: finLot };
  });
  return (
    <div className="file-chantier">
      <h3>{titre}</h3>
      <ul>
        {file.map(({ lot, debut, fin }, i) => (
          <li key={i}>
            <span>
              {nombre(lot.restant)} × {nomUnite(lot.unite)}
            </span>
            {i === 0 && <Progression debut={debut} fin={debut + lot.dureeUnitaire} t={t} />}
            <span className="compte">{duree(fin - t)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Quantité à produire (avec un raccourci vers le maximum payable), son prix total et bouton de lancement. */
export function CommandeUnites(props: { id: IdUnite | IdAgent | IdMissile; nom: string; cout: Res; stock: Res; limite?: number }) {
  const { id, nom, cout, stock, limite = Infinity } = props;
  const { planete, commande } = useJeu();
  const [quantite, setQuantite] = useState('1');
  const max = Math.max(0, Math.min(limite, Math.floor(Math.min(...RESSOURCES.filter((r) => cout[r] > 0).map((r) => stock[r] / cout[r])))));
  const nb = Math.max(0, Math.floor(Number(quantite) || 0));
  return (
    <form
      className="commande-unites"
      onSubmit={(e) => {
        e.preventDefault();
        if (nb > 0) void commande({ action: 'unites', planete: planete.id, id, nb }, `${nombre(nb)} × ${nom} en production`);
      }}
    >
      {nb > 1 && (
        <div className="commande-total">
          <span>Total</span>
          <Cout cout={multiplier(cout, nb)} stock={stock} />
        </div>
      )}
      <input type="number" min={1} inputMode="numeric" value={quantite} onChange={(e) => setQuantite(e.target.value)} aria-label={`Quantité de ${nom}`} />
      <button type="button" className="bouton" onClick={() => setQuantite(String(max))} disabled={max === 0}>
        max {nombre(max)}
      </button>
      <button className="bouton bouton-principal" disabled={nb === 0 || nb > max}>
        Construire
      </button>
    </form>
  );
}

function CarteUnite(props: { id: IdUnite; def: DefUnite; possedes: number; stock: Res; duree: number; soutes: number; manquants: string[] }) {
  const { id, def, possedes, stock, duree: dureeU, soutes, manquants: manque } = props;
  const vaisseau = Object.hasOwn(VAISSEAUX, id) ? VAISSEAUX[id as keyof typeof VAISSEAUX] : null;
  const icone = vaisseau ? ICONE_VAISSEAU[id as keyof typeof ICONE_VAISSEAU] : ICONE_DEFENSE[id as keyof typeof ICONE_DEFENSE];

  return (
    <article className={`carte ${manque.length ? 'bloquee' : ''} ${def.atelier === 'tourArcanes' ? 'carte-magique' : ''}`}>
      <div className="carte-entete">
        <Vignette id={id} icone={icone} />
        <div>
          <h4>{def.nom}</h4>
          <span className="niveau">
            {nombre(possedes)} disponible{possedes > 1 ? 's' : ''}
          </span>
        </div>
      </div>
      {def.sort && (
        <p className="carte-description">
          {SORTS[def.sort]}
          {SORTS_DE_COMBAT.has(def.sort) && ' Les exorcistes n’y font rien.'}
        </p>
      )}
      {id === 'maitreMagicien' && <p className="carte-description">En position, forme les unités de la tour, maîtres compris : {facteur(MAGIE.formationParMaitre)} par maître, {facteur(MAGIE.formationSansMaitre)} sans maître.</p>}
      <dl className="stats">
        {(!def.sort || def.attaque > 0) && (
          <div>
            <dt>Attaque</dt>
            <dd>{nombre(def.attaque)}</dd>
          </div>
        )}
        {def.degatsMagiques !== undefined && (
          <div>
            <dt>Dégâts magiques</dt>
            <dd>{nombre(def.degatsMagiques)}</dd>
          </div>
        )}
        {def.egide !== undefined && (
          <div>
            <dt>Égide / round</dt>
            <dd>{nombre(def.egide)}</dd>
          </div>
        )}
        {def.leurres !== undefined && (
          <div>
            <dt>Leurres</dt>
            <dd>{nombre(def.leurres)}</dd>
          </div>
        )}
        {def.siphon !== undefined && (
          <div>
            <dt>Butin envoyé</dt>
            <dd>{nombre(def.siphon)}</dd>
          </div>
        )}
        <div>
          <dt>Bouclier</dt>
          <dd>{nombre(def.bouclier)}</dd>
        </div>
        <div>
          <dt>Coque</dt>
          <dd>{nombre(coqueUnite(def))}</dd>
        </div>
        {vaisseau && !vaisseau.terrestre && (
          <>
            <div>
              <dt>Vitesse</dt>
              <dd>{nombre(vaisseau.vitesse)}</dd>
            </div>
            <div>
              <dt>Soute</dt>
              <dd>{nombre(capaciteCargo({ [id]: 1 }, soutes))}</dd>
            </div>
          </>
        )}
        {vaisseau?.terrestre && (
          <div>
            <dt>Place en soute</dt>
            <dd>{nombre(vaisseau.encombrement ?? 0)}</dd>
          </div>
        )}
      </dl>
      {def.sort && (
        <p className="tir-rapide">
          <strong>Maîtrise des arcanes</strong> +{Math.round(MAGIE.puissance * 100)} % {ARCANES[def.sort]} par niveau
        </p>
      )}
      {def.aura && (
        <p className="tir-rapide">
          <strong>Maîtrise des arcanes</strong> +{Math.round(MAGIE.gardeParNiveau * 100)} % de bouclier par niveau. Aura : au combat, sorts de son camp +{Math.round(MAGIE.auraParNiveau * 100)} % par niveau avec un
          maître pour {MAGIE.lanceursParMaitre} lanceurs de sorts, en proportion s’il y en a moins.
        </p>
      )}
      {def.immuniseMagie && <p className="tir-rapide">Insensible à la magie.</p>}
      {def.tirRapide && (
        <p className="tir-rapide">
          <strong>Tir rapide</strong>{' '}
          {entrees(def.tirRapide)
            .map(([cible, n]) => `×${n} ${nomUnite(cible)}`)
            .join(' · ')}
        </p>
      )}
      <div className="carte-cout">
        <Cout cout={def.cout} stock={stock} />
        <span className="duree">{dureeUnitaire(dureeU)} / unité</span>
      </div>
      {manque.length > 0 ? <p className="prerequis">Nécessite : {manque.join(', ')}</p> : <CommandeUnites id={id} nom={def.nom} cout={def.cout} stock={stock} />}
    </article>
  );
}
