import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught app error:', error, info);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F6F4EF] p-6">
          <div className="w-full max-w-md rounded-2xl border border-[#E5E0D5] bg-white p-8 text-center shadow-sm">
            <h1 className="font-display text-2xl font-bold text-[#1D222B]">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-[#5C6470]">
              Your local progress is safely stored. Reload to continue playing Click the Coin.
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 inline-flex items-center justify-center rounded-xl bg-[#D99B1E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#B97C0A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D99B1E]"
            >
              Reload Game
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
