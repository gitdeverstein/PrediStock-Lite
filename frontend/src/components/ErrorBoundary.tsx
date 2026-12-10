import { Component, type ErrorInfo, type ReactNode } from 'react';
import i18next from 'i18next';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Render error', error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      // A class component: read the active language from the i18next instance directly.
      const t = i18next.t.bind(i18next);
      return <section role="alert" className="mx-auto my-12 max-w-lg space-y-4 rounded-xl border bg-card p-6 text-card-foreground">
        <h1 className="text-xl font-semibold">{t('errorPage.title')}</h1>
        <p>{t('errorPage.text')}</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="rounded-md bg-primary px-4 py-2 text-primary-foreground" onClick={() => window.location.reload()}>{t('errorPage.reload')}</button>
          <a className="rounded-md border px-4 py-2" href="/dashboard">{t('errorPage.home')}</a>
        </div>
      </section>;
    }
    return this.props.children;
  }
}
