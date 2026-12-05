import React from 'react';
import { isStaticEdgeHost } from '../utils/helpers';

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

    const errPayload = {
      id: `crash_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'unhandled',
      category: 'RUNTIME_EXCEPTION',
      severity: 'HIGH',
      mitreTactic: 'TA0040 Impact',
      mitreId: 'T1499.004 (Application Crash / Memory Fault)',
      rootCause: 'Unhandled React component render exception caught by ErrorBoundary.',
      reproduction: 'Inspect stack trace in incident details.',
      message: error?.message || 'React Render Crash',
      stack: error?.stack || errorInfo?.componentStack || '',
      source: 'client-react',
      sourceIp: 'Browser Edge',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser',
      actionTaken: 'ISOLATED_BY_BOUNDARY',
      occurrences: 1,
      firstSeen: Date.now(),
      lastSeen: Date.now(),
      affectedUserCount: 1
    };

    // Always store in client edge telemetry
    try {
      const raw = sessionStorage.getItem('astra_client_telemetry');
      const list = raw ? JSON.parse(raw) : [];
      list.unshift(errPayload);
      sessionStorage.setItem('astra_client_telemetry', JSON.stringify(list.slice(0, 100)));
    } catch (e) {}

    // Report unhandled React error to server if available
    try {
      if (!isStaticEdgeHost()) {
        fetch('/api/admin/log-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'unhandled',
            message: errPayload.message,
            stack: errPayload.stack,
            source: 'client-react',
            context: { componentStack: errorInfo?.componentStack }
          })
        }).catch(() => {});
      }
    } catch (e) {}
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetState = () => {
    try {
      sessionStorage.removeItem('telecrypt_active_room_id');
      sessionStorage.removeItem('astra_troll_mode');
      sessionStorage.removeItem('astra_failed_attempts');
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
            <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>

          <h2 className="text-xl sm:text-2xl font-bold mb-2 text-center">
            Something went wrong
          </h2>

          <p className="text-xs sm:text-sm text-gray-400 max-w-md text-center mb-4 leading-relaxed">
            An unexpected error occurred during rendering. Astra Chat isolated the issue to protect your end-to-end encrypted session.
          </p>

          {this.state.error?.message && (
            <div className="max-w-md w-full mb-5 p-2.5 rounded-xl bg-gray-950 border border-rose-900/50 text-[11px] font-mono text-rose-300 break-words text-center">
              {this.state.error.message}
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              onClick={this.handleReload}
              className="px-4 py-2 bg-tg-blue hover:bg-blue-600 active:scale-95 text-white text-xs sm:text-sm font-semibold rounded-xl flex items-center gap-2 transition-all shadow-lg shadow-tg-blue/20"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
                <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                <path d="M8 16H3v5" />
              </svg>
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
