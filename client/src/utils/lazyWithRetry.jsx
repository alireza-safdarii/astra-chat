import React from 'react';

const RELOAD_GUARD_KEY = 'astra_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15000;

export function isChunkLoadError(err) {
  const msg = String(err?.message || err || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('Loading chunk') ||
    err?.name === 'ChunkLoadError'
  );
}

export async function clearClientCachesForRecovery() {
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch {}
}

/**
 * Wrap React.lazy dynamic imports with automatic exponential backoff retries
 * and a single guarded SW-cache-busting reload on post-deploy stale chunk mismatches.
 */
export function lazyWithRetry(importer, retries = 3, delayMs = 450) {
  return React.lazy(async () => {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastErr = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, delayMs * (attempt + 1)));
        }
      }
    }

    if (typeof window !== 'undefined' && isChunkLoadError(lastErr)) {
      try {
        const lastReload = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
        if (Date.now() - lastReload > RELOAD_COOLDOWN_MS) {
          sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
          await clearClientCachesForRecovery();
          window.location.reload();
          // Keep Suspense pending while browser reloads to the latest build
          return new Promise(() => {});
        }
      } catch {}
    }

    throw lastErr;
  });
}

/**
 * Isolates lazy secondary modal failures so opening a dialog never crashes active chats.
 */
export class ModalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(err) {
    console.warn('[ModalBoundary] Isolated secondary UI error:', err?.message || err);
    this.props.onError?.(err);
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && this.props.resetKey !== prevProps.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

export function LazyOverlay({ when, resetKey, children }) {
  if (!when) return null;
  return (
    <ModalErrorBoundary resetKey={resetKey ?? when}>
      <React.Suspense fallback={null}>{children}</React.Suspense>
    </ModalErrorBoundary>
  );
}
