import { Component, type ErrorInfo, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erreur d’affichage', error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return <section role="alert" className="mx-auto my-12 max-w-lg space-y-4 rounded-xl border bg-card p-6 text-card-foreground">
        <h1 className="text-xl font-semibold">Cette page n’a pas pu s’afficher</h1>
        <p>Rechargez la page pour réessayer. Si le problème persiste, revenez au tableau de bord.</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="rounded-md bg-primary px-4 py-2 text-primary-foreground" onClick={() => window.location.reload()}>Recharger la page</button>
          <a className="rounded-md border px-4 py-2" href="/dashboard">Tableau de bord</a>
        </div>
      </section>;
    }
    return this.props.children;
  }
}
