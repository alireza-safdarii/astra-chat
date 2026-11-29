import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import './index.css';

// Global error handlers for Sentry-like observability
window.addEventListener('error', (event) => {
  try {
    fetch('/api/admin/log-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'unhandled',
        message: event.message || 'Window Unhandled Error',
        stack: event.error?.stack || `${event.filename}:${event.lineno}:${event.colno}`,
        source: 'client-window',
        context: { url: window.location.href }
      })
    }).catch(() => {});
  } catch (e) {}
});

window.addEventListener('unhandledrejection', (event) => {
  try {
    const reason = event.reason;
    fetch('/api/admin/log-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'unhandled',
        message: typeof reason === 'object' && reason?.message ? reason.message : String(reason),
        stack: reason?.stack || '',
        source: 'client-promise',
        context: { url: window.location.href }
      })
    }).catch(() => {});
  } catch (e) {}
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
