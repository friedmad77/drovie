import { Component, ErrorInfo, ReactNode } from 'react';
import * as Sentry from '@sentry/react';
import { Card } from './ui/Card';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);

    // Capture the error in Sentry with component stack context
    Sentry.withScope((scope) => {
      scope.setTag('errorBoundary', 'true');
      scope.setLevel('error');

      // Add component stack as extra context
      if (errorInfo.componentStack) {
        scope.setExtra('componentStack', errorInfo.componentStack);
      }

      // Add the error digest if available (React 18+)
      if (errorInfo.digest) {
        scope.setExtra('digest', errorInfo.digest);
      }

      Sentry.captureException(error);
    });
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="min-h-screen bg-plex-black">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <Card className="p-8 text-center">
              <h1 className="text-2xl font-bold text-red-400 mb-4">Something went wrong</h1>
              <p className="text-gray-300 mb-4">
                {this.state.error?.message || 'An unexpected error occurred'}
              </p>
              <button 
                onClick={() => window.location.reload()}
                className="bg-plex-gold text-black px-4 py-2 rounded hover:bg-yellow-500 transition-colors"
              >
                Reload Page
              </button>
            </Card>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}