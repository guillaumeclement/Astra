/**
 * Illustrations des cartes, un fichier par identifiant du moteur (384 × 288, JPEG) :
 * - `unites/` : vaisseaux, troupes, unités magiques, défenses, missiles, agents, découpés dans
 *   la planche « Tableau des unités Astra.png » ; les mages offensif et défensif et l'invocateur,
 *   réduits depuis leurs originaux de `sprite/` (recadrage 4:3 centré) ;
 * - `batiments/` et `recherches/` : réduits depuis les originaux de `sprite/`.
 * Les identifiants ne se recoupent pas d'un dossier à l'autre. Vite leur donne une adresse à
 * empreinte, mise en cache durablement.
 */
import { Icone, type NomIcone } from './icones.tsx';

const ILLUSTRATIONS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(['./unites/*.jpg', './batiments/*.jpg', './recherches/*.jpg'], { eager: true, query: '?url', import: 'default' }),
  ).map(([chemin, url]) => [chemin.slice(chemin.lastIndexOf('/') + 1, -'.jpg'.length), url]),
);

/** Vignette d'une carte (unité, bâtiment, recherche) : son illustration, ou à défaut son icône. */
export function Vignette({ id, icone }: { id: string; icone: NomIcone }) {
  const src = ILLUSTRATIONS[id];
  if (!src) {
    return (
      <span className="carte-icone">
        <Icone nom={icone} taille={26} />
      </span>
    );
  }
  return (
    <span className="carte-icone carte-illustration">
      <img src={src} alt="" loading="lazy" decoding="async" />
    </span>
  );
}
