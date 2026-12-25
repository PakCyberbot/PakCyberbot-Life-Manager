import { Component, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { getApi, logError } from '@life-manager/core';
import { CopyErrorButton } from '../settings/HelpCard';
import { Button } from '../ui/Button';

/** Keeps one broken screen from taking the whole window down. Give it a `key` that changes with the
 * screen, so moving elsewhere clears the error. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    logError('screen', error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="mx-auto mt-10 max-w-md rounded-2xl border border-border bg-surface p-6 text-center">
        <AlertTriangle size={24} className="mx-auto text-amber-500" />
        <h2 className="mt-3 font-semibold">This section hit a problem</h2>
        <p className="mt-1 text-sm text-muted">Your data is safe, and the other sections still work.</p>
        <p className="mt-3 max-h-24 overflow-y-auto break-words rounded-lg bg-background p-2 text-left font-mono text-xs text-muted">
          {error.message}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button size="sm" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            Reload the app
          </Button>
          <Button size="sm" variant="outline" onClick={() => void getApi().backup.exportDatabase()}>
            Export backup
          </Button>
          <CopyErrorButton />
        </div>
      </div>
    );
  }
}
