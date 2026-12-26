import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Idea10 UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex h-full flex-col items-center justify-center p-8 text-center"
          style={{ background: 'var(--bg-canvas)', color: 'var(--ink-primary)' }}
        >
          <div
            className="max-w-md space-y-3 rounded-lg border p-6"
            style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-elevated)' }}
          >
            <h1 className="m-0 text-[16px] font-semibold">Something interrupted rendering</h1>
            <p className="m-0 font-mono-meta text-[12px]" style={{ color: 'var(--status-err)' }}>
              {this.state.message}
            </p>
            <p className="m-0 text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              Your vault files on disk were not modified.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
