/** Icônes au trait (24 × 24), dessinées pour le jeu. */
import type { IdAgent, IdBatiment, IdDefense, IdRecherche, IdVaisseau } from '@moteur';

const TRACES = {
  apercu: 'M12 4.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15M2.5 14c3-2.2 15.5-6.7 19-5.4',
  batiments: 'M3 20h18M5 20V10l5 3V10l5 3V6h4v14M8 16h1.5M12.5 16H14M17 10h0',
  recherche: 'M9.5 3h5M10.5 3v6.2L5 18.5A1.6 1.6 0 0 0 6.4 21h11.2a1.6 1.6 0 0 0 1.4-2.5L13.5 9.2V3M7.5 15h9',
  chantier: 'M12 2.5c3 2.4 4.4 5.8 4.4 9.6l-1.9 4.4h-5l-1.9-4.4c0-3.8 1.4-7.2 4.4-9.6zM9.5 16.5 7 20.5h3M14.5 16.5l2.5 4h-3M12 9.5h0',
  defense: 'M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5c-4.3-1.3-7.5-4.9-7.5-9.5V6zM9 12l2.2 2.2L15.5 10',
  flottes: 'M3.5 12.5 20.5 4l-5 16.5-3.8-6.7zM11.7 13.8 20.5 4',
  galaxie: 'M12 12m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M12 4c-5 0-8 3.5-8 7.5M20 12.5c0 4-3 7.5-8 7.5M7.5 6.5C11 8 13 12 12 16M16.5 17.5C13 16 11 12 12 8',
  classement: 'M7 4h10v4.5a5 5 0 0 1-10 0zM7 6H4.5a2.5 2.5 0 0 0 2.6 3.4M17 6h2.5a2.5 2.5 0 0 1-2.6 3.4M12 13.5V17M8.5 20.5h7l-1-3.5h-5z',
  statistiques: 'M3.5 20.5h17M5.5 20.5V14h3v6.5M10.5 20.5V5.5h3v15M15.5 20.5V10h3v10.5',
  messages: 'M3.5 6.5h17v11h-17zM3.5 7l8.5 6.5L20.5 7',
  metal: 'M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  cristal: 'M7 3.5h10l3.5 5L12 21 3.5 8.5zM3.5 8.5h17M9 3.5 12 21l3-17.5',
  hydrogene: 'M12 3c3.5 4.6 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.4 6-11zM9 14.5a3 3 0 0 0 3 3',
  energie: 'M13 2.5 5 13.5h6l-1 8 8-11h-6z',
  alerte: 'M12 3.5 21.5 20h-19zM12 10v4.5M12 17.2v.3',
  cloche: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  fermer: 'M6 6l12 12M18 6 6 18',
  gauche: 'M14.5 5.5 8 12l6.5 6.5',
  droite: 'M9.5 5.5 16 12l-6.5 6.5',
  cible: 'M12 12m-7.5 0a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0-15 0M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5',
  oeil: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 12m-2.7 0a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0-5.4 0',
  caisse: 'M3.5 8 12 3.5 20.5 8v8.5L12 21l-8.5-4.5zM3.5 8 12 12.5 20.5 8M12 12.5V21M7.8 5.8l8.4 4.5',
  drapeau: 'M5.5 21V3.5M5.5 4h12l-2.5 4 2.5 4h-12',
  recycler: 'M7.5 9.5 10 5h4l2 3.5M18.5 12l2 3.5-2 3.5h-5M10 19H6l-2-3.5 2-3.5M16 5.5l.4 3.2-3.2.4M14 21.5l-1-2.5 2.5-1.2M3.6 12.2l2.6-1.6 1.6 2.6',
  ancre: 'M12 7.5V21M12 3.5a2 2 0 1 0 0 4a2 2 0 1 0 0-4M8 11h8M4.5 14a7.5 7.5 0 0 0 15 0',
  retour: 'M9.5 7 4.5 12l5 5M5 12h9.5a5 5 0 0 1 0 10h-1',
  engrenage:
    'M10.3 3h3.4l.5 2.3 1.6.7 2-1.3 2.4 2.4-1.3 2 .7 1.6 2.3.5v3.4l-2.3.5-.7 1.6 1.3 2-2.4 2.4-2-1.3-1.6.7-.5 2.3h-3.4l-.5-2.3-1.6-.7-2 1.3-2.4-2.4 1.3-2-.7-1.6L3 13.7v-3.4l2.3-.5.7-1.6-1.3-2 2.4-2.4 2 1.3 1.6-.7zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  horloge: 'M12 12m-8.5 0a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 7.5V12l3 2',
  avance: 'M3.5 6.5v11l8-5.5zM12.5 6.5v11l8-5.5z',
  pause: 'M7 5.5h3.5v13H7zM13.5 5.5H17v13h-3.5z',
  lecture: 'M7.5 5v14l11.5-7z',
  soleil: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8',
  puce: 'M7 7h10v10H7zM10 10h4v4h-4zM9.5 3.5V7M14.5 3.5V7M9.5 17v3.5M14.5 17v3.5M3.5 9.5H7M3.5 14.5H7M17 9.5h3.5M17 14.5h3.5',
  couches: 'M12 3.5 21 8l-9 4.5L3 8zM3 12l9 4.5 9-4.5M3 16l9 4.5 9-4.5',
  telescope: 'M4 12.5 16 6l1.8 3.5-12 6.5zM13.5 11.5 16.5 21M11 12.8 8 21M16 6l1-.5 2.6 5-1 .5',
  etoiles: 'M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  navire: 'M12 3c1.8 2 2.8 4.6 2.8 7.5l3.7 4.5v2.5l-4.2-1.5-1 2.5h-2.6l-1-2.5-4.2 1.5V15l3.7-4.5C9.2 7.6 10.2 5 12 3z',
  tourelle: 'M5 20.5h14M7 20.5v-5h10v5M9 15.5v-3h6v3M12 12.5 18.5 5',
  localiser: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5',
  atome:
    'M12 12m-1.4 0a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0M12 3.5c-2.2 0-3.5 3.8-3.5 8.5s1.3 8.5 3.5 8.5 3.5-3.8 3.5-8.5-1.3-8.5-3.5-8.5zM3.5 12c0-2.2 3.8-3.5 8.5-3.5s8.5 1.3 8.5 3.5-3.8 3.5-8.5 3.5-8.5-1.3-8.5-3.5z',
  molecule:
    'M7 7m-2.2 0a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M17 9m-2.2 0a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M10 17m-2.2 0a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M9.2 7.4l5.6 1.2M7.8 9.1l1.4 5.8M15.5 10.8l-3.8 4.6',
  globe: 'M12 12m-8.5 0a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z',
  bombe: 'M11 21a6.5 6.5 0 1 0 0-13a6.5 6.5 0 1 0 0 13zM15.6 9.9l2.4-2.4M16.5 5.5l2 2M19.5 3.5l.8.8',
  lance: 'M4 20 18 6M14.5 4.5h5v5M7 14l3 3',
  couronne: 'M4 18.5h16M4.5 18.5 3.5 8l5 4 3.5-7 3.5 7 5-4-1 10.5',
  nourriture:
    'M12 21V8M12 8c-2.5 0-4-2-4-4.5 2.5 0 4 2 4 4.5zM12 8c2.5 0 4-2 4-4.5-2.5 0-4 2-4 4.5zM12 13c-2.5 0-4-2-4-4.5 2.5 0 4 2 4 4.5zM12 13c2.5 0 4-2 4-4.5-2.5 0-4 2-4 4.5zM12 18c-2.5 0-4-2-4-4.5 2.5 0 4 2 4 4.5zM12 18c2.5 0 4-2 4-4.5-2.5 0-4 2-4 4.5z',
  credits:
    'M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.6 0-2.7.8-2.7 2 0 2.6 5.4 1.4 5.4 4 0 1.2-1.1 2-2.7 2-1.1 0-2-.4-2.5-1.2M12 6.5V8M12 16v1.5',
  mana: 'M12 2.5c1.5 3 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.2-4 2.5-5.5.3 1.8 1 3 2.2 3.5-.4-3.2.3-5.8.3-8z',
  uranium: 'M12 12m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M12 3.5v4.5M4.6 16.2l3.9-2.2M19.4 16.2l-3.9-2.2M12 12m-8.5 0a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0',
  casque: 'M4 15a8 8 0 0 1 16 0zM3 15h18M8 15v3h8v-3',
  char: 'M3.5 16.5h17a2.5 2.5 0 0 1-2.5 2.5h-12a2.5 2.5 0 0 1-2.5-2.5zM6 16.5l1-4h9l1 4M9 12.5V10h5v2.5M14 11h6.5',
  spirale: 'M12 12c0-1 1-1.5 1.8-1 1 .6.9 2.1-.1 2.9-1.4 1.1-3.5.5-4.2-1-.9-2 .4-4.4 2.5-5 2.8-.8 5.6 1 6.1 3.8.6 3.4-2 6.6-5.4 6.9-4 .4-7.3-2.6-7.4-6.5',
  croix: 'M12 3v18M6.5 8.5h11',
  bourse: 'M4 19.5h16M6 16.5v-5M10 16.5v-8M14 16.5V12M18 16.5v-10M5 9l4-3.5 4 3 6-5',
  plus: 'M12 5v14M5 12h14',
  antenne: 'M12 10a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M12 13v8M9 21h6M8.5 8a5 5 0 0 0 0 7M15.5 8a5 5 0 0 1 0 7M5.5 5a9 9 0 0 0 0 13M18.5 5a9 9 0 0 1 0 13',
  terminal: 'M3.5 4.5h17v12h-17zM7 8.5l2.5 2-2.5 2M11.5 12.5H15M12 16.5V20M9 20h6',
  boule: 'M12 10.5m-6.5 0a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M6.5 20.5h11M8.3 15.8l-1.3 4.7M15.7 15.8l1.3 4.7M9.3 8.8a3.2 3.2 0 0 1 3-2.3',
  poing: 'M7 11V7.5a1.5 1.5 0 0 1 3 0V10M10 9V6.5a1.5 1.5 0 0 1 3 0V10M13 9.5V7a1.5 1.5 0 0 1 3 0v3.5M16 10a1.5 1.5 0 0 1 3 0v3.5a6.5 6.5 0 0 1-6.5 6.5h-1A5.5 5.5 0 0 1 6 14.5V11a1.5 1.5 0 0 1 3 0',
  missile: 'M12 2.5c1.8 1.6 2.8 4 2.8 6.8v6.2l2.2 2.6v2.4l-3.2-1.6h-3.6L7 20.5v-2.4l2.2-2.6V9.3c0-2.8 1-5.2 2.8-6.8zM10.5 21.5h3M12 8.5h0',
  bouclierNucleaire: 'M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5c-4.3-1.3-7.5-4.9-7.5-9.5V6zM12 12m-1.3 0a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0M12 9.2V7.8M9.6 13.4l-1.2.7M14.4 13.4l1.2.7',
  hangar: 'M3 20.5h18M4.5 20.5V10L12 5l7.5 5v10.5M8 20.5v-6h8v6M8 17h8',
  dome: 'M2.5 19.5h19M4 19.5a8 8 0 0 1 16 0M7 19.5a5 5 0 0 1 10 0M12 11.5v-2M6.4 13.4 5 12M17.6 13.4 19 12',
  soute: 'M3 9.5h18v9H3zM3 9.5 6 5h12l3 4.5M8.5 13h7M12 13v3',
  chapeau: 'M3.5 19.5h17M6.5 19.5 11.5 3.5l6 16M8.8 12.3c2.1.9 4.4.9 6.4 0M16 4.5l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z',
  masque: 'M3 8.5c3-1.3 6-1.3 9 .3 3-1.6 6-1.6 9-.3 0 4.5-2 7.5-5 7.5-1.8 0-3-1-4-2.2-1 1.2-2.2 2.2-4 2.2-3 0-5-3-5-7.5zM6.5 11h2.5M15 11h2.5',
  espion: 'M4 10.5h16M6.5 10.5 8 5.5h8l1.5 5M8.5 14.5a2 2 0 1 0 0 .1M15.5 14.5a2 2 0 1 0 0 .1M10.5 14.5h3M12 18.5v2',
  // Silhouette encapuchonnée, un engrenage sur la poitrine.
  // Arche : deux arcs et un seuil.
  portail: 'M3 20.5h18M5 20.5V11a7 7 0 0 1 14 0v9.5M9 20.5V11.5a3 3 0 0 1 6 0v9M12 12.5v4.5',
  pretre: 'M12 3c-3.3 0-5.5 2.8-5.5 6.5v11h11v-11C17.5 5.8 15.3 3 12 3zM9.5 8.5a2.5 2.5 0 0 1 5 0M12 13.2m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0M12 10.6v.8M12 15v.8M9.4 13.2h.8M13.8 13.2h.8',
} as const;

export type NomIcone = keyof typeof TRACES;

export function Icone({ nom, taille = 20, titre }: { nom: NomIcone; taille?: number; titre?: string }) {
  return (
    <svg
      className="icone"
      width={taille}
      height={taille}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={titre ? 'img' : undefined}
      aria-hidden={titre ? undefined : true}
    >
      {titre && <title>{titre}</title>}
      <path d={TRACES[nom]} />
    </svg>
  );
}

export const ICONE_BATIMENT: Record<IdBatiment, NomIcone> = {
  mineMetal: 'metal',
  mineCristal: 'cristal',
  extracteurH: 'hydrogene',
  fermeHydroponique: 'nourriture',
  comptoir: 'credits',
  puitsMana: 'mana',
  mineUranium: 'uranium',
  centraleSolaire: 'soleil',
  centraleFusion: 'atome',
  reacteurFission: 'uranium',
  usineRobotique: 'engrenage',
  fabriqueMoleculaire: 'molecule',
  chantierSpatial: 'chantier',
  caserne: 'casque',
  tourArcanes: 'etoiles',
  centreEspionnage: 'antenne',
  siloMissiles: 'missile',
  generateurBouclier: 'bouclierNucleaire',
  domeBouclier: 'dome',
  portail: 'portail',
  laboratoire: 'recherche',
  terraformeur: 'globe',
  forageMana: 'mana',
  forageUranium: 'uranium',
  enrichissement: 'couches',
};

export const ICONE_RECHERCHE: Record<IdRecherche, NomIcone> = {
  energie: 'energie',
  informatique: 'puce',
  espionnage: 'oeil',
  propulsion: 'chantier',
  armement: 'cible',
  bouclier: 'defense',
  blindage: 'couches',
  astrophysique: 'telescope',
  soutes: 'soute',
  arcanes: 'etoiles',
  divination: 'boule',
  entrainementMystique: 'poing',
  fissionControlee: 'atome',
  ogives: 'missile',
  reseauLaboratoires: 'recherche',
  cryptographie: 'terminal',
  postcombustion: 'flottes',
  fortification: 'dome',
};

export const ICONE_VAISSEAU: Record<IdVaisseau, NomIcone> = {
  sonde: 'oeil',
  navette: 'caisse',
  cargo: 'caisse',
  chasseur: 'navire',
  fregate: 'navire',
  intercepteur: 'navire',
  croiseur: 'navire',
  cuirasse: 'navire',
  cuirasseNucleaire: 'atome',
  lancier: 'lance',
  pilonneur: 'bombe',
  leviathan: 'couronne',
  recycleur: 'recycler',
  colonisateur: 'drapeau',
  infanterie: 'casque',
  specialiste: 'cible',
  ingenieur: 'engrenage',
  char: 'char',
  charNucleaire: 'uranium',
  maitreMagicien: 'chapeau',
  envouteur: 'spirale',
  exorciste: 'croix',
  kamikaze: 'bombe',
  technoPretre: 'pretre',
  mageOffensif: 'energie',
  mageDefensif: 'defense',
  invocateur: 'etoiles',
  siphonneur: 'portail',
  illusionniste: 'masque',
};

export const ICONE_AGENT: Record<IdAgent, NomIcone> = {
  hacker: 'terminal',
  contreEspion: 'defense',
  espion: 'espion',
};

export const ICONE_DEFENSE: Record<IdDefense, NomIcone> = {
  tourelle: 'tourelle',
  laser: 'tourelle',
  canonLourd: 'tourelle',
  plasma: 'energie',
};
