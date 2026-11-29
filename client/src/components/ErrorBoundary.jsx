import React from 'react';
import { AlertOctagon, RefreshCw, ShieldAlert } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo });
    console.error('[Astra Crash Caught by ErrorBoundary]:', error, errorInfo);

    // Report unhandled React error to Sentry-like admin monitoring
    try {
      fetch('/api/admin/log-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'unhandled',
          message: error?.message || 'React Render Crash',
          stack: error?.stack || errorInfo?.componentStack || '',
          source: 'client-react',
          context: { componentStack: errorInfo?.componentStack }
        })
      }).catch(() => {});
    } catch (e) {}
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetState = () => {
    try {
      sessionStorage.removeItem('telecrypt_active_room_id');
      window.location.reload();
    } catch (e) {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 flex flex-col items-center justify-center p-6 bg-gray-900 text-white select-none z-[9999]">
          <div className="w-16 h-16 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center mb-4 border border-rose-500/30">
            <AlertOctagon className="w-8 h-8" />
          </div>

          <h2 className="text-xl sm:text-2xl font-bold mb-2 text-center">
            Something went wrong
          </h2>

          <p className="text-xs sm:text-sm text-gray-400 max-w-md text-center mb-6 leading-relaxed">
            An unexpected error occurred during rendering. Astra Chat isolated the issue to protect your end-to-end encrypted session.
          </p>

          <div className="flex items-center gap-3">
            <button
              onClick={this.handleReload}
              className="px-4 py-2 bg-tg-blue hover:bg-blue-600 active:scale-95 text-white text-xs sm:text-sm font-semibold rounded-xl flex items-center gap-2 transition-all shadow-lg shadow-tg-blue/20"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload Application</span>
            </button>

            <button
              onClick={this.handleResetState}
              className="px-4 py-2 bg-gray-800 hover:bg-gray-700 active:scale-95 text-gray-300 text-xs sm:text-sm font-medium rounded-xl border border-gray-700 transition-all"
            >
              Reset Current View
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
