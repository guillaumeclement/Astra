/** Bâtiments et recherches : des cartes avec coût, durée, effet et prérequis. */
import { useState } from 'react';
import {
  absorptionDome,
  BATIMENTS,
  capacitePortail,
  consoEnergie,
  DOME,
  consoFusion,
  coutNiveau,
  dureeBatiment,
  dureeRecherche,
  IDS_BATIMENTS,
  IDS_PRODUCTEURS,
  IDS_RECHERCHES,
  MAGIE,
  MAX_FILE_BATIMENTS,
  MAX_FILE_RECHERCHES,
  niveauxPrevus,
  niveauxRecherchePrevus,
  PORTAIL,
  PRODUCTION as REGLES_PRODUCTION,
  peutPayer,
  prerequisOk,
  gisementRequis,
  PRODUCTEURS,
  prodEnergie,
  prodFusion,
  prodProducteur,
  rechargePortail,
  RECHERCHES,
  REGLES,
  URANIUM,
  FRAPPES,
  consoFission,
  prodFission,
  type IdBatiment,
  type IdRecherche,
  type IdRessource,
  type Planete,
  type Prerequis,
  type Res,
  rythmeEco,
  rythmeFlotte,
} from '@moteur';
import { CompteARebours, Cout, delaiAvantPaiement, ICONE_RESSOURCE, NOM_RESSOURCE, Onglets, Panneau, Progression } from '../composants.tsx';
import { compact, duree, nombre } from '../format.ts';
import { ICONE_BATIMENT, ICONE_RECHERCHE, Icone, type NomIcone } from '../icones.tsx';
import { Vignette } from '../illustrations.tsx';
import { debitA, stockA, useHorloge, useJeu } from '../jeu.tsx';

/** Seulement ce que les chiffres ne disent pas : une règle, une condition. */
const DESCRIPTION_BATIMENT: Partial<Record<IdBatiment, string>> = {
  extracteurH: 'Meilleur sur les planètes froides.',
  fermeHydroponique: 'Meilleure sur les planètes tempérées.',
  comptoir: 'Donne accès à la bourse.',
  reacteurFission: "Sans uranium en stock, il ralentit au rythme de l'uranium extrait sur place.",
  chantierSpatial: 'Vaisseaux et défenses.',
  caserne: 'Troupes au sol.',
  tourArcanes: 'Forme les maîtres magiciens, qui forment à leur tour les lanceurs de sorts.',
  centreEspionnage: 'Hackers.',
  siloMissiles: 'Stocke et fabrique les missiles.',
  generateurBouclier: 'Chaque niveau est un générateur de plus, au même prix. Bouclier : 100 × √(générateurs).',
  domeBouclier: `Chaque niveau est un dôme de plus, au même prix. À chaque round, arrête ${DOME.absorptionParDome} × √(dômes) de tirs avant vos unités. Indestructible.`,
  portail: `Saut instantané vers une autre planète à portail. Coût : ${(PORTAIL.tauxCredits * 100).toLocaleString('fr-FR')} % de la valeur déplacée, en crédits. Aucun départ si une attaque approche.`,
};

const DESCRIPTION_RECHERCHE: Partial<Record<IdRecherche, string>> = {
  energie: 'Débloque de nombreuses technologies.',
  espionnage: 'Rapports plus détaillés et mieux protégés.',
  ogives: 'Missiles moyens au niveau 3, lourds au niveau 5.',
};

/** Une ligne d'effet : ce que le niveau suivant apporte (en rouge si c'est une perte). */
interface LigneEffet {
  icone: NomIcone;
  libelle: string;
  valeur: string;
  negatif?: boolean;
}

const pct = (x: number): string => `${Math.round(x * 100)} %`;
/** Niveau de Fission contrôlée qui débloque le réacteur à fission. */
const NIVEAU_REACTEUR = BATIMENTS.reacteurFission.prerequis.recherches?.fissionControlee ?? 0;
/** Un atelier de niveau n travaille en 1 / (1 + n) : le niveau suivant raccourcit les durées de 1 / (n + 2). */
const plusRapide = (n: number, libelle: string): LigneEffet => ({ icone: 'horloge', libelle, valeur: `−${Math.round(100 / (n + 2))} %` });

function effetRecherche(id: IdRecherche, n: number): LigneEffet[] {
  const b = REGLES.bonusParNiveauTech;
  switch (id) {
    case 'energie':
      return [{ icone: 'energie', libelle: 'Énergie des centrales', valeur: `+${pct(REGLES_PRODUCTION.bonusFusionParNiveauEnergie)}` }];
    case 'informatique':
      return [{ icone: 'flottes', libelle: 'Flottes simultanées', valeur: '+1' }];
    case 'espionnage':
      return [{ icone: 'oeil', libelle: 'Détail des rapports', valeur: '+2' }];
    case 'propulsion':
      return [{ icone: 'chantier', libelle: 'Vitesse', valeur: `+${pct(b)}` }];
    case 'armement':
      return [
        { icone: 'cible', libelle: 'Attaque', valeur: `+${pct(b)}` },
        ...(n + 1 === URANIUM.armementMunitions ? [{ icone: 'uranium' as const, libelle: "Munitions à l'uranium", valeur: 'débloquées' }] : []),
      ];
    case 'bouclier':
      return [{ icone: 'defense', libelle: 'Bouclier', valeur: `+${pct(b)}` }];
    case 'blindage':
      return [{ icone: 'couches', libelle: 'Coque', valeur: `+${pct(b)}` }];
    case 'astrophysique':
      return Math.floor((n + 2) / 2) > Math.floor((n + 1) / 2) ? [{ icone: 'globe', libelle: 'Colonies', valeur: '+1' }] : [];
    case 'arcanes':
      return [{ icone: 'spirale', libelle: 'Effets des sorts', valeur: `+${pct(MAGIE.puissance)}` }];
    case 'divination':
      return [
        { icone: 'boule', libelle: 'Détail des rapports', valeur: `+${MAGIE.detailParNiveau}` },
        ...(n + 1 === MAGIE.niveauFlottesHostiles ? [{ icone: 'flottes' as const, libelle: 'Flottes hostiles', valeur: 'composition visible' }] : []),
      ];
    case 'entrainementMystique':
      return [{ icone: 'poing', libelle: 'Troupes (attaque, coque)', valeur: `+${pct(b)}` }];
    case 'fissionControlee':
      return [
        { icone: 'atome', libelle: 'Production', valeur: `+${pct(URANIUM.bonusProductionFission)}` },
        ...(n + 1 === NIVEAU_REACTEUR ? [{ icone: 'uranium' as const, libelle: 'Réacteur à fission', valeur: 'débloqué' }] : []),
      ];
    case 'soutes':
      return [{ icone: 'soute', libelle: 'Capacité des soutes', valeur: `+${pct(REGLES.bonusSoutesParNiveau)}` }];
    case 'ogives':
      return [{ icone: 'missile', libelle: 'Portée', valeur: `+${FRAPPES.porteeParNiveau} systèmes` }];
  }
}

type Categorie = 'production' | 'support';

/** Production : ressources et énergie. Support : tout le reste (usines, ateliers, laboratoire…). */
const PRODUCTION = new Set<IdBatiment>([...IDS_PRODUCTEURS, 'centraleSolaire', 'centraleFusion', 'reacteurFission']);
const CATEGORIES: Record<Categorie, IdBatiment[]> = {
  production: IDS_BATIMENTS.filter((id) => PRODUCTION.has(id)),
  support: IDS_BATIMENTS.filter((id) => !PRODUCTION.has(id)),
};

/** Onglet retenu d'une ouverture du panneau à l'autre. */
let dernierOnglet: Categorie = 'production';

export function Batiments() {
  const { etat, planete, commande } = useJeu();
  const t = useHorloge();
  const [onglet, setOnglet] = useState<Categorie>(dernierOnglet);
  const stock = stockA(etat, planete, t);
  // Les cartes montrent le niveau qui suit la file : c'est celui qu'on ajouterait.
  const prevus = niveauxPrevus(planete);
  const nbEnFile = (planete.construction ? 1 : 0) + planete.fileBatiments.length;
  const choisir = (c: Categorie): void => {
    dernierOnglet = c;
    setOnglet(c);
  };

  return (
    <Panneau titre="Bâtiments" sousTitre={planete.nom}>
      <Onglets
        valeur={onglet}
        surChoix={choisir}
        options={[
          { id: 'production', libelle: 'Production' },
          { id: 'support', libelle: 'Support' },
        ]}
      />
      <FileBatiments stock={stock} t={t} />
      <div className="grille-cartes">
        {/* Sans gisement, le puits de mana et la mine d'uranium ne seront jamais constructibles ici : on ne les montre pas. */}
        {CATEGORIES[onglet].filter((id) => gisementRequis(id, planete)).map((id) => {
          const def = BATIMENTS[id];
          const niveau = prevus[id];
          const cout = coutNiveau(def, niveau + 1);
          const ok = prerequisOk(etat.joueur, { batiments: prevus }, def.prerequis);
          return (
            <Carte
              key={id}
              id={id}
              icone={ICONE_BATIMENT[id]}
              nom={def.nom}
              niveau={planete.batiments[id]}
              niveauPrevu={niveau}
              description={DESCRIPTION_BATIMENT[id]}
              effets={effetBatiment(id, { ...planete, batiments: prevus }, rythmeEco(etat.config), etat.joueur.recherches, rythmeFlotte(etat.config))}
              cout={cout}
              stock={stock}
              prodParSec={debitA(etat, planete, t)}
              duree={dureeBatiment(etat, cout, prevus.usineRobotique, prevus.fabriqueMoleculaire)}
              manquants={ok ? [] : manquants(def.prerequis, etat.joueur.recherches, prevus)}
              occupe={nbEnFile >= MAX_FILE_BATIMENTS ? 'File pleine' : null}
              // Le paiement se fait au démarrage : on peut toujours mettre en file, même sans les ressources.
              fileDispo
              enFile={nbEnFile > 0}
              surAmeliorer={() =>
                commande(
                  { action: 'batiment', planete: planete.id, id },
                  nbEnFile > 0 || !peutPayer(stock, cout) ? `${def.nom} ${niveau + 1} : ajouté à la file` : `${def.nom} : construction lancée`,
                )
              }
            />
          );
        })}
      </div>
    </Panneau>
  );
}

export function Recherche() {
  const { etat, planete, commande } = useJeu();
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const labo = planete.batiments.laboratoire;
  // Comme pour les bâtiments, les cartes montrent le niveau qui suit la file, payé par le laboratoire de cette planète.
  const prevues = niveauxRecherchePrevus(etat.joueur);
  const batiments = niveauxPrevus(planete);
  const nbEnFile = (etat.joueur.recherche ? 1 : 0) + etat.joueur.fileRecherches.length;

  return (
    <Panneau titre="Recherche" sousTitre={labo > 0 ? `Laboratoire de ${planete.nom} (niveau ${labo})` : `${planete.nom} n'a pas de laboratoire`}>
      <FileRecherches t={t} />
      <div className="grille-cartes">
        {IDS_RECHERCHES.map((id) => {
          const def = RECHERCHES[id];
          const niveau = prevues[id];
          const cout = coutNiveau(def, niveau + 1);
          const ok = prerequisOk({ recherches: prevues }, { batiments }, def.prerequis);
          return (
            <Carte
              key={id}
              id={id}
              icone={ICONE_RECHERCHE[id]}
              nom={def.nom}
              niveau={etat.joueur.recherches[id]}
              niveauPrevu={niveau}
              description={DESCRIPTION_RECHERCHE[id]}
              effets={effetRecherche(id, niveau)}
              cout={cout}
              stock={stock}
              prodParSec={debitA(etat, planete, t)}
              duree={dureeRecherche(etat, cout, labo)}
              manquants={ok ? [] : manquants(def.prerequis, prevues, batiments)}
              occupe={nbEnFile >= MAX_FILE_RECHERCHES ? 'File pleine' : null}
              // Payée au démarrage : on peut toujours mettre en file, même sans les ressources.
              fileDispo
              enFile={nbEnFile > 0}
              surAmeliorer={() =>
                commande(
                  { action: 'recherche', planete: planete.id, id },
                  nbEnFile > 0 || !peutPayer(stock, cout) ? `${def.nom} ${niveau + 1} : ajoutée à la file` : `${def.nom} : recherche lancée`,
                )
              }
            />
          );
        })}
      </div>
    </Panneau>
  );
}

/**
 * La recherche en cours puis la file, chacune avec son laboratoire. Fins estimées en enchaînant les
 * durées ; une recherche qui manque de ressources à son tour attend en tête de file.
 */
function FileRecherches({ t }: { t: number }) {
  const { etat, commande } = useJeu();
  const enCours = etat.joueur.recherche;
  const file = etat.joueur.fileRecherches;
  if (!enCours && file.length === 0) return null;
  const labo = (id: number): Planete | undefined => etat.planetes.find((p) => p.id === id);
  const niveaux = { ...etat.joueur.recherches };
  if (enCours) niveaux[enCours.id] = enCours.niveau;
  // Rien en cours mais une file : la tête attend les ressources de son laboratoire (null : une ressource n'est pas produite).
  const tete = file[0];
  const laboTete = tete && labo(tete.planete);
  const attente =
    enCours || !tete || !laboTete ? 0 : delaiAvantPaiement(stockA(etat, laboTete, t), coutNiveau(RECHERCHES[tete.id], niveaux[tete.id] + 1), debitA(etat, laboTete, t));
  let fin = enCours ? enCours.fin : t + (attente ?? 0);
  const lignes = file.map((r, index) => {
    const p = labo(r.planete);
    fin += dureeRecherche(etat, coutNiveau(RECHERCHES[r.id], niveaux[r.id] + 1), p?.batiments.laboratoire ?? 0);
    niveaux[r.id]++;
    return { ...r, index, niveau: niveaux[r.id], fin, nomLabo: p?.nom ?? '?' };
  });
  const laboEnCours = enCours && labo(enCours.planete);
  const retirer = (id: IdRecherche, index?: number): void =>
    void commande({ action: 'annulerRecherche', id, ...(index === undefined ? {} : { index }) }, `${RECHERCHES[id].nom} : annulée`);

  return (
    <div className="file-chantier file-batiments">
      <h3>
        File de recherche{' '}
        <span className="texte-faible">
          {lignes.length + (enCours ? 1 : 0)}/{MAX_FILE_RECHERCHES}
        </span>
      </h3>
      <ul>
        {enCours && (
          <li className="en-cours">
            <span>
              <Icone nom={ICONE_RECHERCHE[enCours.id]} taille={16} />
              <span className="file-nom">
                {RECHERCHES[enCours.id].nom} → {enCours.niveau}
                <small className="texte-faible">{laboEnCours?.nom}</small>
              </span>
            </span>
            <Progression
              debut={enCours.fin - dureeRecherche(etat, coutNiveau(RECHERCHES[enCours.id], enCours.niveau), laboEnCours?.batiments.laboratoire ?? 0)}
              fin={enCours.fin}
              t={t}
            />
            <CompteARebours fin={enCours.fin} t={t} />
            <button className="bouton-icone" aria-label="Annuler (remboursé)" title="Annuler (remboursé)" onClick={() => retirer(enCours.id)}>
              <Icone nom="fermer" taille={14} />
            </button>
          </li>
        )}
        {lignes.map((e, i) => (
          <li key={`${e.index}-${e.id}`} className={i === 0 && !enCours ? 'en-attente' : undefined}>
            <span>
              <Icone nom={ICONE_RECHERCHE[e.id]} taille={16} />
              <span className="file-nom">
                {RECHERCHES[e.id].nom} → {e.niveau}
                <small className="texte-faible">{e.nomLabo}</small>
                {i === 0 && !enCours && (
                  <small className="avertissement">{attente === null ? 'Ressource non produite' : `Ressources dans ${duree(attente)}`}</small>
                )}
              </span>
            </span>
            <span className="compte">{attente === null ? '—' : duree(e.fin - t)}</span>
            <button className="bouton-icone" aria-label="Retirer de la file" title="Retirer de la file" onClick={() => retirer(e.id, e.index)}>
              <Icone nom="fermer" taille={14} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface PropsCarte {
  /** Identifiant du bâtiment ou de la recherche : son illustration (voir illustrations.tsx). */
  id: string;
  icone: NomIcone;
  nom: string;
  niveau: number;
  /** Niveau une fois la file terminée (bâtiments) : coût et effets portent sur le suivant. */
  niveauPrevu?: number;
  description?: string;
  effets: LigneEffet[];
  cout: Parameters<typeof peutPayer>[1];
  stock: Parameters<typeof peutPayer>[0];
  prodParSec: Parameters<typeof peutPayer>[0];
  duree: number;
  manquants: string[];
  occupe: string | null;
  /** Bâtiments : on peut mettre en file sans les ressources (payé au démarrage). */
  fileDispo?: boolean;
  /** Une construction est déjà en cours ou en file : le bouton ajoute à la file. */
  enFile?: boolean;
  surAmeliorer: () => void;
}

function Carte(p: PropsCarte) {
  const prevu = p.niveauPrevu ?? p.niveau;
  const payable = peutPayer(p.stock, p.cout);
  const attente = payable ? 0 : delaiAvantPaiement(p.stock, p.cout, p.prodParSec);
  const bloque = p.manquants.length > 0;
  const libelle =
    p.occupe ??
    (p.enFile ? `Ajouter à la file (niveau ${prevu + 1})`
    : payable ? `Passer au niveau ${prevu + 1}`
    : p.fileDispo ? (attente === null ? 'Mettre en file · non produit' : `Mettre en file · ${duree(attente)}`)
    : attente === null ? 'Ressource non produite'
    : `Disponible dans ${duree(attente)}`);
  return (
    <article className={`carte ${bloque ? 'bloquee' : ''}`}>
      <div className="carte-entete">
        <Vignette id={p.id} icone={p.icone} />
        <div>
          <h4>{p.nom}</h4>
          <span className="niveau">
            Niveau {p.niveau}
            {prevu > p.niveau && <span className="en-file"> → {prevu}</span>}
          </span>
        </div>
      </div>
      {p.description && <p className="carte-description">{p.description}</p>}
      {p.effets.length > 0 && (
        <ul className="carte-effets" aria-label="Au niveau suivant">
          {p.effets.map((e) => (
            <li key={e.libelle} className={e.negatif ? 'negatif' : ''}>
              <Icone nom={e.icone} taille={14} />
              <span>{e.libelle}</span>
              <strong>{e.valeur}</strong>
            </li>
          ))}
        </ul>
      )}
      {/* Le coût reste visible même quand une condition manque : on peut préparer ses ressources. */}
      <div className="carte-cout">
        <Cout cout={p.cout} stock={p.stock} />
        <span className="duree">
          <Icone nom="horloge" taille={13} /> {duree(p.duree)}
        </span>
      </div>
      {bloque ? (
        <p className="prerequis">Nécessite : {p.manquants.join(', ')}</p>
      ) : (
        <button className="bouton bouton-principal" disabled={p.occupe !== null || (!p.fileDispo && !payable)} onClick={p.surAmeliorer}>
          {libelle}
        </button>
      )}
    </article>
  );
}

/**
 * La construction en cours puis la file. Fins estimées en enchaînant les
 * durées (les usines en file accélèrent la suite) ; un bâtiment qui manque de
 * ressources à son tour attend en tête de file.
 */
function FileBatiments({ stock, t }: { stock: Res; t: number }) {
  const { etat, planete, commande } = useJeu();
  const c = planete.construction;
  if (!c && planete.fileBatiments.length === 0) return null;
  // Rien en cours mais une file : la tête attend ses ressources (null : une ressource n'est pas produite).
  const tete = planete.fileBatiments[0];
  const attente = c ? 0 : delaiAvantPaiement(stock, coutNiveau(BATIMENTS[tete], planete.batiments[tete] + 1), debitA(etat, planete, t));
  const niveaux = { ...planete.batiments };
  if (c) niveaux[c.batiment] = c.niveau;
  let fin = c ? c.fin : t + (attente ?? 0);
  const file = planete.fileBatiments.map((id, index) => {
    const cout = coutNiveau(BATIMENTS[id], niveaux[id] + 1);
    fin += dureeBatiment(etat, cout, niveaux.usineRobotique, niveaux.fabriqueMoleculaire);
    niveaux[id]++;
    return { id, index, niveau: niveaux[id], fin };
  });
  const retirer = (id: IdBatiment, index?: number): void =>
    void commande({ action: 'annulerBatiment', planete: planete.id, id, ...(index === undefined ? {} : { index }) }, `${BATIMENTS[id].nom} : annulé`);

  return (
    <div className="file-chantier file-batiments">
      <h3>
        File de construction{' '}
        <span className="texte-faible">
          {file.length + (c ? 1 : 0)}/{MAX_FILE_BATIMENTS}
        </span>
      </h3>
      <ul>
        {c && (
          <li className="en-cours">
            <span>
              <Icone nom={ICONE_BATIMENT[c.batiment]} taille={16} />
              <span className="file-nom">
                {BATIMENTS[c.batiment].nom} → {c.niveau}
              </span>
            </span>
            <Progression debut={c.fin - dureeBatiment(etat, coutNiveau(BATIMENTS[c.batiment], c.niveau), planete.batiments.usineRobotique, planete.batiments.fabriqueMoleculaire)} fin={c.fin} t={t} />
            <CompteARebours fin={c.fin} t={t} />
            <button className="bouton-icone" aria-label="Annuler (remboursé)" title="Annuler (remboursé)" onClick={() => retirer(c.batiment)}>
              <Icone nom="fermer" taille={14} />
            </button>
          </li>
        )}
        {file.map((e, i) => (
          <li key={`${e.index}-${e.id}`} className={i === 0 && !c ? 'en-attente' : undefined}>
            <span>
              <Icone nom={ICONE_BATIMENT[e.id]} taille={16} />
              <span className="file-nom">
                {BATIMENTS[e.id].nom} → {e.niveau}
                {i === 0 && !c && (
                  <small className="avertissement">{attente === null ? 'Ressource non produite' : `Ressources dans ${duree(attente)}`}</small>
                )}
              </span>
            </span>
            <span className="compte">{attente === null ? '—' : duree(e.fin - t)}</span>
            <button className="bouton-icone" aria-label="Retirer de la file" title="Retirer de la file" onClick={() => retirer(e.id, e.index)}>
              <Icone nom="fermer" taille={14} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ce que le niveau suivant apporte, une ligne par ressource (production par heure, énergie). */
function effetBatiment(id: IdBatiment, p: Planete, vitesse: number, recherches: Record<IdRecherche, number>, vitesseFlotte: number): LigneEffet[] {
  const n = p.batiments[id];
  const techEnergie = recherches.energie;
  const energie = (delta: number): LigneEffet => ({ icone: 'energie', libelle: 'Énergie', valeur: `${delta < 0 ? '−' : '+'}${nombre(Math.abs(delta))}`, negatif: delta < 0 });
  const parHeure = (r: IdRessource, delta: number): LigneEffet => ({
    icone: ICONE_RESSOURCE[r],
    libelle: NOM_RESSOURCE[r],
    valeur: `${delta < 0 ? '−' : '+'}${nombre(Math.abs(delta))}/h`,
    negatif: delta < 0,
  });
  switch (id) {
    case 'mineMetal':
    case 'mineCristal':
    case 'extracteurH':
    case 'fermeHydroponique':
    case 'comptoir':
    case 'puitsMana':
    case 'mineUranium':
      if (!gisementRequis(id, p)) return [];
      return [
        parHeure(PRODUCTEURS[id].ressource, (prodProducteur(id, n + 1, p) - prodProducteur(id, n, p)) * vitesse),
        energie(-(consoEnergie(id, n + 1) - consoEnergie(id, n))),
      ];
    case 'centraleSolaire':
      return [energie(prodEnergie(n + 1) - prodEnergie(n))];
    case 'centraleFusion':
      return [energie(prodFusion(n + 1, techEnergie) - prodFusion(n, techEnergie)), parHeure('hydrogene', -(consoFusion(n + 1) - consoFusion(n)) * vitesse)];
    case 'reacteurFission':
      return [energie(prodFission(n + 1, techEnergie) - prodFission(n, techEnergie)), parHeure('uranium', -(consoFission(n + 1) - consoFission(n)) * vitesse)];
    case 'usineRobotique':
      return [plusRapide(n, 'Durée des bâtiments')];
    case 'fabriqueMoleculaire':
      return [{ icone: 'horloge', libelle: 'Durées', valeur: '÷2' }];
    case 'chantierSpatial':
    case 'caserne':
    case 'tourArcanes':
    case 'centreEspionnage':
      return [plusRapide(n, 'Durée de fabrication')];
    case 'laboratoire':
      return [plusRapide(n, 'Durée des recherches')];
    case 'siloMissiles':
      return [{ icone: 'missile', libelle: 'Emplacements', valeur: `+${FRAPPES.placesParNiveau}` }, plusRapide(n, 'Durée de fabrication')];
    case 'generateurBouclier':
      return [
        { icone: 'bouclierNucleaire', libelle: 'Bouclier anti-nucléaire', valeur: `+${nombre(FRAPPES.bouclierParGenerateur * (Math.sqrt(n + 1) - Math.sqrt(n)))}` },
        energie(-FRAPPES.energieParGenerateur),
      ];
    case 'domeBouclier': {
      const parRound = (k: number): number => absorptionDome({ batiments: { ...p.batiments, domeBouclier: k }, energie: { production: 1, consommation: 0 } }, recherches.bouclier);
      return [{ icone: 'dome', libelle: 'Tirs arrêtés par round', valeur: `+${nombre(parRound(n + 1) - parRound(n))}` }, energie(-DOME.energieParDome)];
    }
    case 'portail': {
      const gain = rechargePortail(n, vitesseFlotte) - rechargePortail(n + 1, vitesseFlotte);
      return [
        { icone: 'portail', libelle: 'Valeur par saut', valeur: `+${compact(capacitePortail(n + 1) - capacitePortail(n))}` },
        ...(n === 0 ? [{ icone: 'horloge' as const, libelle: 'Recharge', valeur: duree(rechargePortail(1, vitesseFlotte)) }]
        : gain > 0 ? [{ icone: 'horloge' as const, libelle: 'Recharge', valeur: `−${duree(gain)}` }]
        : []),
      ];
    }
  }
}

function manquants(pr: Prerequis, recherches: Record<IdRecherche, number>, batiments: Record<IdBatiment, number>): string[] {
  const out: string[] = [];
  for (const [id, n] of Object.entries(pr.batiments ?? {}) as [IdBatiment, number][]) {
    if (batiments[id] < n) out.push(`${BATIMENTS[id].nom} ${n}`);
  }
  for (const [id, n] of Object.entries(pr.recherches ?? {}) as [IdRecherche, number][]) {
    if (recherches[id] < n) out.push(`${RECHERCHES[id].nom} ${n}`);
  }
  return out;
}

export { manquants };
