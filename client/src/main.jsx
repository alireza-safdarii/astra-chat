import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import './index.css';

const reportEdgeError = (payload) => {
  try {
    const raw = sessionStorage.getItem('astra_client_telemetry');
    const list = raw ? JSON.parse(raw) : [];
    list.unshift({
      id: `edge_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ...payload,
      category: 'RUNTIME_EXCEPTION',
      severity: 'HIGH',
      mitreTactic: 'TA0040 Impact',
      mitreId: 'T1499.004 (Application Crash / Memory Fault)',
      sourceIp: 'Browser Edge',
      actionTaken: 'CAPTURED_BY_SENTRY',
      occurrences: 1,
      firstSeen: Date.now(),
      lastSeen: Date.now(),
      affectedUserCount: 1
    });
    sessionStorage.setItem('astra_client_telemetry', JSON.stringify(list.slice(0, 100)));
  } catch (e) {}

  try {
    if (!window.location.hostname.endsWith('github.io')) {
      fetch('/api/admin/log-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});
    }
  } catch (e) {}
};

// Global error handlers for Sentry-like observability
window.addEventListener('error', (event) => {
  reportEdgeError({
    type: 'unhandled',
    message: event.message || 'Window Unhandled Error',
    stack: event.error?.stack || `${event.filename}:${event.lineno}:${event.colno}`,
    source: 'client-window',
    context: { url: window.location.href }
  });
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  reportEdgeError({
    type: 'unhandled',
    message: typeof reason === 'object' && reason?.message ? reason.message : String(reason),
    stack: reason?.stack || '',
    source: 'client-promise',
    context: { url: window.location.href }
  });
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
