/**
 * Shared Zero-Secret Telegram Telemetry & Security Alert Engine.
 * Works identically in Cloudflare Workers (ES / CJS bundled) and Node.js Express.
 *
 * Security invariants:
 * - Never stores plaintext Telegram credentials or Chat IDs in source control.
 * - Redacts URL #fragments (E2EE room/DM invite keys), sensitive query params, and token patterns.
 * - Supports constant-time SHA-256 integrity verification (`TELEGRAM_TOKEN_SHA256`) via Web Crypto.
 */

const MAX_MESSAGE_LEN = 500;
const MAX_STACK_LEN = 600;
const MAX_URL_LEN = 250;
const MAX_TELEGRAM_TEXT_LEN = 3600;
const SENSITIVE_QUERY_KEYS = new Set([
  'key',
  'k',
  'token',
  'secret',
  'password',
  'passphrase',
  'admin',
  'invite',
  'auth'
]);

/** Strip E2EE #fragments, secret query params, and bot-token-like substrings from any text. */
function sanitizeText(value, maxLen = MAX_MESSAGE_LEN) {
  if (value === undefined || value === null) return '';
  let text = String(value);
  // Mask any accidental Telegram bot token format (<digits>:<secret> or bot<digits>:<secret>)
  text = text.replace(/(?:bot)?\d{8,12}:[A-Za-z0-9_-]{30,}/g, '[REDACTED_TOKEN]');
  // Mask URL fragments (e.g. #room=...&key=... or #dm=...)
  text = text.replace(/#[A-Za-z0-9_=&%./:+~-]{3,}/g, '#[REDACTED]');
  return text.slice(0, maxLen).trim();
}

/** Strip URL #fragment and sensitive query parameters before logging a page URL. */
function sanitizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl, 'https://localhost');
    parsed.hash = '';
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    const clean = /^https?:\/\//i.test(rawUrl)
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}`;
    return clean.slice(0, MAX_URL_LEN);
  } catch {
    return sanitizeText(rawUrl.split('#')[0], MAX_URL_LEN);
  }
}

/** Escape HTML entities for Telegram `parse_mode: "HTML"`. */
function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Compute lowercase hex SHA-256 digest using Web Crypto API (Workers + Node 20+). */
async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input || ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const normalized = String(hex || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Constant-time verification that `token` matches an expected SHA-256 hex digest.
 * Prevents storing plaintext tokens in public configuration while validating injected secrets.
 */
async function verifyTokenSha256(token, expectedHex) {
  if (!expectedHex) return true;
  if (!token) return false;
  const expectedBytes = hexToBytes(expectedHex);
  if (!expectedBytes) return false;
  const actualBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token)));
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(actualBuf, expectedBytes);
  }
  const actualBytes = new Uint8Array(actualBuf);
  let diff = 0;
  for (let i = 0; i < 32; i++) {
    diff |= actualBytes[i] ^ expectedBytes[i];
  }
  return diff === 0;
}

/** Normalize incident severity, category, and MITRE ATT&CK classification. */
function classifyEvent(event = {}) {
  const message = sanitizeText(event.message || 'Unknown panel event');
  const lower = message.toLowerCase();

  let category = event.category || 'APPLICATION_LOG';
  let severity = event.severity || (event.type === 'unhandled' ? 'HIGH' : 'INFO');
  let mitreTactic = event.mitreTactic || 'N/A';
  let mitreId = event.mitreId || 'N/A';

  if (lower.includes('honeypot') || lower.includes('troll page')) {
    category = 'DECEPTION_HONEYPOT';
    severity = 'CRITICAL';
    mitreTactic = 'TA0006 Credential Access';
    mitreId = 'T1110.001 (Password Guessing)';
  } else if (lower.includes('failed admin login') || lower.includes('invalid admin')) {
    category = 'AUTH_VIOLATION';
    severity = 'HIGH';
    mitreTactic = 'TA0001 Initial Access';
    mitreId = 'T1078 (Valid Accounts / Password Guessing)';
  } else if (lower.includes('rate limit') || lower.includes('flood')) {
    category = 'RESOURCE_ABUSE';
    severity = 'WARNING';
    mitreTactic = 'TA0040 Impact';
    mitreId = 'T1499 (Endpoint Denial of Service)';
  } else if (event.type === 'unhandled' && !event.category) {
    category = 'RUNTIME_EXCEPTION';
    severity = 'HIGH';
    mitreTactic = 'TA0040 Impact';
    mitreId = 'T1499.004 (Application Crash / Memory Fault)';
  }

  return {
    type: sanitizeText(event.type || 'handled', 32),
    category: sanitizeText(category, 64),
    severity: sanitizeText(severity, 16).toUpperCase(),
    mitreTactic: sanitizeText(mitreTactic, 80),
    mitreId: sanitizeText(mitreId, 80),
    source: sanitizeText(event.source || 'client', 40),
    actionTaken: sanitizeText(event.actionTaken || event.context?.actionTaken || 'LOGGED', 64),
    message,
    stack: sanitizeText(event.stack || '', MAX_STACK_LEN),
    url: sanitizeUrl(event.context?.url || event.url || ''),
    roomId: sanitizeText(event.context?.roomId || '', 64),
    attempts: event.context?.attempts,
    userId: sanitizeText(event.userId || '', 48)
  };
}

const SEVERITY_BADGES = {
  CRITICAL: '🚨 CRITICAL',
  HIGH: '🔴 HIGH',
  WARNING: '⚠️ WARNING',
  INFO: 'ℹ️ INFO'
};

/** Build an HTML-escaped Telegram message bounded within Bot API limits. */
async function formatTelegramAlert(event, meta = {}) {
  const normalized = classifyEvent(event);
  const badge = SEVERITY_BADGES[normalized.severity] || `📌 ${normalized.severity}`;
  const sigHash = (await sha256Hex(`${normalized.source}:${normalized.type}:${normalized.message}`)).slice(0, 12);

  const lines = [
    `<b>${escapeHtml(badge)} — Astra Chat Alert</b>`,
    `<b>Category:</b> <code>${escapeHtml(normalized.category)}</code>`,
    `<b>Source:</b> <code>${escapeHtml(normalized.source)}</code> (${escapeHtml(meta.runtime || 'server')})`
  ];

  if (meta.host) lines.push(`<b>Host:</b> <code>${escapeHtml(sanitizeText(meta.host, 80))}</code>`);
  if (normalized.mitreId !== 'N/A') {
    lines.push(`<b>MITRE:</b> <code>${escapeHtml(normalized.mitreId)}</code>`);
  }
  if (normalized.actionTaken) {
    lines.push(`<b>Action:</b> <code>${escapeHtml(normalized.actionTaken)}</code>`);
  }
  if (meta.clientIp) {
    const geo = meta.country ? ` (${meta.country})` : '';
    lines.push(`<b>Client IP:</b> <code>${escapeHtml(sanitizeText(meta.clientIp, 64))}${escapeHtml(geo)}</code>`);
  }
  if (normalized.userId) {
    lines.push(`<b>Actor:</b> <code>${escapeHtml(normalized.userId)}</code>`);
  }
  if (normalized.roomId) {
    lines.push(`<b>Room ID:</b> <code>${escapeHtml(normalized.roomId)}</code>`);
  }
  if (normalized.attempts !== undefined && normalized.attempts !== null) {
    lines.push(`<b>Failed Attempts:</b> <code>${escapeHtml(String(normalized.attempts))}</code>`);
  }
  if (normalized.url) {
    lines.push(`<b>Page:</b> <code>${escapeHtml(normalized.url)}</code>`);
  }

  lines.push('', `<b>Message:</b>\n<pre>${escapeHtml(normalized.message)}</pre>`);

  if (normalized.stack) {
    lines.push(`<b>Stack:</b>\n<pre>${escapeHtml(normalized.stack)}</pre>`);
  }

  lines.push(`<b>Signature:</b> <code>#${sigHash}</code> | <code>${new Date().toISOString()}</code>`);

  return lines.join('\n').slice(0, MAX_TELEGRAM_TEXT_LEN);
}

/**
 * Forward a telemetry/security event to Telegram Bot API.
 * Fails safely without throwing secrets into logs or throwing unhandled exceptions.
 */
async function sendTelegramAlert(
  { botToken, chatId, expectedTokenSha256 = '', fetchImpl = fetch } = {},
  event = {},
  meta = {}
) {
  const token = String(botToken || '').trim();
  const targetChatId = String(chatId || '').trim();

  if (!token) {
    return { delivered: false, reason: 'missing_bot_token' };
  }
  if (!(await verifyTokenSha256(token, expectedTokenSha256))) {
    return { delivered: false, reason: 'token_sha256_mismatch' };
  }
  if (!targetChatId) {
    return { delivered: false, reason: 'missing_chat_id' };
  }

  const text = await formatTelegramAlert(event, meta);
  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: targetChatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true
        }),
        signal: controller?.signal
      });
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (!res?.ok) {
      return { delivered: false, reason: `telegram_http_${res?.status || 'error'}` };
    }
    return { delivered: true };
  } catch (err) {
    // Strip any URL/token info before returning error summary
    return { delivered: false, reason: sanitizeText(err?.name || 'network_error', 48) };
  }
}

module.exports = {
  sanitizeText,
  sanitizeUrl,
  escapeHtml,
  sha256Hex,
  verifyTokenSha256,
  classifyEvent,
  formatTelegramAlert,
  sendTelegramAlert
};
