/**
 * Garde-fou : une erreur dans une partie de l'interface n'efface plus tout
 * l'écran. On affiche un repli (message et bouton pour recharger), et le reste
 * continue de fonctionner.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** Ce qu'on affiche à la place en cas d'erreur (par défaut : écran d'erreur complet). */
  repli?: (erreur: Error, reessayer: () => void) => ReactNode;
}

export class Garde extends Component<Props, { erreur: Error | null }> {
  state: { erreur: Error | null } = { erreur: null };

  static getDerivedStateFromError(erreur: Error): { erreur: Error } {
    return { erreur };
  }

  componentDidCatch(erreur: Error, info: ErrorInfo): void {
    console.error('Erreur dans l’interface :', erreur, info.componentStack);
  }

  render(): ReactNode {
    const { erreur } = this.state;
    if (!erreur) return this.props.children;
    const reessayer = (): void => this.setState({ erreur: null });
    return this.props.repli ? this.props.repli(erreur, reessayer) : <EcranErreur erreur={erreur} />;
  }
}

function EcranErreur({ erreur }: { erreur: Error }) {
  return (
    <div className="chargement erreur">
      <p>Une erreur inattendue est survenue.</p>
      <code>{erreur.message}</code>
      <button className="bouton bouton-principal" onClick={() => location.reload()}>
        Recharger
      </button>
    </div>
  );
}

/** Repli pour un panneau : l'erreur reste dans le panneau, la navigation fonctionne toujours. */
export function PanneauEnErreur({ erreur, reessayer }: { erreur: Error; reessayer: () => void }) {
  return (
    <section className="panneau">
      <div className="panneau-corps erreur-panneau">
        <p>Ce panneau a rencontré une erreur.</p>
        <code>{erreur.message}</code>
        <button className="bouton" onClick={reessayer}>
          Réessayer
        </button>
      </div>
    </section>
  );
}
