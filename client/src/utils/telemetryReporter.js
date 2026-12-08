import { canReportTelemetryEndpoint } from './helpers';

const TELEMETRY_STORAGE_KEY = 'astra_client_telemetry';
const MAX_LOCAL_TELEMETRY = 100;
const recentReportTimestamps = new Map();

/**
 * Strip E2EE #fragment keys (invite passphrases, DM keys) and secret query params from reported URLs.
 */
export function sanitizeTelemetryUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
    parsed.hash = '';
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (['key', 'k', 'token', 'secret', 'password', 'passphrase', 'admin', 'invite', 'auth'].includes(key.toLowerCase())) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    return `${parsed.origin}${parsed.pathname}${parsed.search}`.slice(0, 250);
  } catch {
    return String(rawUrl).split('#')[0].slice(0, 250);
  }
}

function sanitizeTelemetryContext(context = {}) {
  if (!context || typeof context !== 'object') return {};
  const clean = { ...context };
  if (clean.url) clean.url = sanitizeTelemetryUrl(clean.url);
  if (clean.componentStack) clean.componentStack = String(clean.componentStack).slice(0, 800);
  return clean;
}

/**
 * Record a client/panel security or error telemetry event into sessionStorage (edge radar)
 * and forward it to `/api/admin/log-error` (Cloudflare Worker / Express server -> Telegram Bot)
 * when hosted on an environment with an active API backend.
 */
export function reportPanelTelemetry(entry = {}, { deduplicateByCategory = false, cooldownMs = 8000 } = {}) {
  const now = Date.now();
  const normalizedMessage = String(entry.message || 'Unknown panel event')
    .replace(/#[A-Za-z0-9_=&%./:+~-]{3,}/g, '#[REDACTED]')
    .slice(0, 500);
  const source = entry.source || 'client';
  const type = entry.type || 'handled';
  const cleanContext = sanitizeTelemetryContext({
    url: typeof window !== 'undefined' ? window.location.href : '',
    ...(entry.context || {})
  });

  const normalizedEntry = {
    id: entry.id || `edge_${now}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    category: entry.category || (type === 'unhandled' ? 'RUNTIME_EXCEPTION' : 'APPLICATION_LOG'),
    severity: entry.severity || (type === 'unhandled' ? 'HIGH' : 'WARNING'),
    mitreTactic: entry.mitreTactic || (type === 'unhandled' ? 'TA0040 Impact' : 'N/A'),
    mitreId: entry.mitreId || (type === 'unhandled' ? 'T1499.004 (Application Crash / Memory Fault)' : 'N/A'),
    rootCause: entry.rootCause || 'Captured automatically by Astra Edge Security & Error Radar.',
    reproduction: entry.reproduction || 'Inspect stack trace or incident metadata.',
    sourceIp: entry.sourceIp || 'Browser Edge',
    userAgent: entry.userAgent || (typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser'),
    actionTaken: entry.actionTaken || 'CAPTURED_BY_SENTRY',
    ...entry,
    message: normalizedMessage,
    stack: entry.stack ? String(entry.stack).slice(0, 2000) : '',
    source,
    occurrences: entry.occurrences || 1,
    firstSeen: entry.firstSeen || now,
    lastSeen: entry.lastSeen || now,
    affectedUserCount: entry.affectedUserCount || 1,
    context: cleanContext
  };

  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(TELEMETRY_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const recent = deduplicateByCategory
        ? list.find((item) => item.category === normalizedEntry.category && item.message === normalizedMessage)
        : null;
      if (recent) {
        recent.occurrences = (recent.occurrences || 1) + 1;
        recent.lastSeen = now;
      } else {
        list.unshift(normalizedEntry);
      }
      sessionStorage.setItem(TELEMETRY_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_LOCAL_TELEMETRY)));
    }
  } catch {}

  try {
    if (!canReportTelemetryEndpoint() || typeof fetch !== 'function') return normalizedEntry;
    const throttleKey = `${source}:${normalizedEntry.category}:${normalizedMessage}`;
    const lastSentAt = recentReportTimestamps.get(throttleKey) || 0;
    if (now - lastSentAt < cooldownMs) return normalizedEntry;

    if (recentReportTimestamps.size > 200) {
      recentReportTimestamps.clear();
    }
    recentReportTimestamps.set(throttleKey, now);

    fetch('/api/admin/log-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        type: normalizedEntry.type,
        category: normalizedEntry.category,
        severity: normalizedEntry.severity,
        mitreTactic: normalizedEntry.mitreTactic,
        mitreId: normalizedEntry.mitreId,
        actionTaken: normalizedEntry.actionTaken,
        message: normalizedEntry.message,
        stack: normalizedEntry.stack,
        source: normalizedEntry.source,
        context: cleanContext,
        userId: entry.userId || null
      })
    }).catch(() => {});
  } catch {}

  return normalizedEntry;
}
