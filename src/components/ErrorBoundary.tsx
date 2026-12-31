import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'An unexpected error occurred.';
    if (message.startsWith('{')) {
      try {
        const parsed = JSON.parse(message) as { error?: string };
        if (parsed.error) message = parsed.error;
      } catch {
        // Leave original message
      }
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught UI error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="hud-grid-bg flex min-h-screen items-center justify-center p-6">
          <div className="hud-panel-glow w-full max-w-md rounded-2xl p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[#FF5263]/40 bg-[#FF5263]/10 text-[#FF5263]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <p className="font-mono text-[11px] tracking-[0.2em] text-[#FF5263] uppercase">
              System Fault Detected
            </p>
            <h1 className="mt-2 font-display text-xl font-bold text-[#EAFBFF]">
              Interface Recovery Required
            </h1>
            <p className="mt-2 text-sm text-[#8BA8B8]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="hud-btn-primary mt-6 inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm"
            >
              <RotateCcw className="h-4 w-4" />
              Reinitialize StudyMate
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
