import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('PrintSight ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center bg-[var(--ps-canvas)] text-[var(--ps-ink)] p-6">
          <div className="max-w-md w-full bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-lg p-6 text-center space-y-4">
            <AlertTriangle className="w-9 h-9 text-[var(--ps-danger)] mx-auto" />
            <div>
              <h1 className="text-[17px] font-bold">Workspace Recovery Needed</h1>
              <p className="text-[12px] text-[var(--ps-muted)] mt-1.5 break-words">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[13px] font-semibold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reload PrintSight</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
